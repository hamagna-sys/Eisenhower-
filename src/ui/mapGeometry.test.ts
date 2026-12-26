// Native Node 22 test suite for odd-q flat-top hex viewport geometry, camera math,
// Semantic Zoom rules, and 100% coverage of all 94 UnitInsignia.tsx badges + FiveStarRing.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

import { INSIGNIA_CATALOG, getInsigniaSpec } from '../data/insignias.ts';
import { getNeighbors, hexDistance } from '../engine/hexMath.ts';
import { ANTWERP_HEX, MAP_COLS, MAP_ROWS, PARIS_HEX } from '../engine/types.ts';
import type { HexCoord } from '../engine/types.ts';
import {
  HEX_SIZE,
  MAP_PADDING,
  MAX_ZOOM,
  MIN_ZOOM,
  SEMANTIC_ZOOM_THRESHOLD,
  TAP_SLOP_MOUSE_PX,
  TAP_SLOP_TOUCH_PX,
  centerCameraOnHex,
  clampCamera,
  computePinchCamera,
  getHexPolygonPoints,
  getMapWorldBounds,
  getSectorCamera,
  getSharedHexEdge,
  hexToWorld,
  isTapDisplacement,
  shouldShowDivisions,
  worldToHex,
  zoomCameraAtPoint,
} from './mapGeometry.ts';
import type { Point2D } from './mapGeometry.ts';

const EPS = 1e-9;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const INSIGNIA_TSX_PATH = path.join(__dirname, 'UnitInsignia.tsx');

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

interface LoadedUnitInsigniaModule {
  readonly UnitInsignia: React.ComponentType<{
    readonly insigniaId: string;
    readonly size?: number;
    readonly className?: string;
    readonly title?: string;
  }>;
  readonly FiveStarRing: React.ComponentType<{ readonly className?: string }>;
}

function loadUnitInsigniaModule(): LoadedUnitInsigniaModule {
  const sourceText = readFileSync(INSIGNIA_TSX_PATH, 'utf8');
  const transpiled = ts.transpileModule(sourceText, {
    fileName: INSIGNIA_TSX_PATH,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const nodeRequire = createRequire(import.meta.url);
  const insigniaDataExports = { INSIGNIA_CATALOG, getInsigniaSpec };

  const customRequire = (specifier: string): unknown => {
    if (specifier === '../data/insignias.ts' || specifier === '../data/insignias') {
      return insigniaDataExports;
    }
    return nodeRequire(specifier);
  };

  const cjsModule: { exports: Record<string, unknown> } = { exports: {} };
  const evaluator = new Function('require', 'module', 'exports', transpiled.outputText) as (
    req: (spec: string) => unknown,
    mod: { exports: Record<string, unknown> },
    exp: Record<string, unknown>,
  ) => void;
  evaluator(customRequire, cjsModule, cjsModule.exports);

  const exportsObj = cjsModule.exports;
  assert.equal(typeof exportsObj.UnitInsignia, 'function', 'UnitInsignia export must be a function');
  assert.equal(typeof exportsObj.FiveStarRing, 'function', 'FiveStarRing export must be a function');
  return exportsObj as unknown as LoadedUnitInsigniaModule;
}

describe('mapGeometry — constants & odd-q flat-top hex coordinates', () => {
  it('exposes the locked contract constants', () => {
    assert.equal(HEX_SIZE, 28);
    assert.equal(MAP_PADDING, 44);
    assert.equal(MIN_ZOOM, 0.75);
    assert.equal(MAX_ZOOM, 2.2);
    assert.equal(SEMANTIC_ZOOM_THRESHOLD, 1.3);
  });

  it('round-trips worldToHex(hexToWorld(c)) for 100% of all 1,140 hexes (30x38)', () => {
    let checked = 0;
    const sqrt3 = Math.sqrt(3);

    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 0; col < MAP_COLS; col += 1) {
        const coord: HexCoord = { col, row };
        const center = hexToWorld(coord);
        const recovered = worldToHex(center);
        assert.deepEqual(recovered, coord, `Center round-trip failed for (${col},${row})`);

        // Interior points near the center must also map back to the same hex.
        const jitterOffsets: readonly Point2D[] = [
          { x: HEX_SIZE * 0.4, y: 0 },
          { x: -HEX_SIZE * 0.4, y: 0 },
          { x: 0, y: HEX_SIZE * 0.4 },
          { x: 0, y: -HEX_SIZE * 0.4 },
          { x: HEX_SIZE * 0.25, y: HEX_SIZE * 0.25 },
          { x: -HEX_SIZE * 0.25, y: -HEX_SIZE * 0.25 },
        ];
        for (const offset of jitterOffsets) {
          const hit = worldToHex({ x: center.x + offset.x, y: center.y + offset.y });
          assert.deepEqual(hit, coord, `Interior hit-test failed for (${col},${row})`);
        }

        // Verify odd-q downward parity shift for every odd column vs preceding even column.
        if (col % 2 === 1) {
          const prevEven = hexToWorld({ col: col - 1, row });
          assert.ok(
            Math.abs(center.x - prevEven.x - 1.5 * HEX_SIZE) < EPS,
            `Column spacing mismatch at (${col},${row})`,
          );
          assert.ok(
            Math.abs(center.y - prevEven.y - 0.5 * sqrt3 * HEX_SIZE) < EPS,
            `Odd-q vertical shift mismatch at (${col},${row})`,
          );
        }

        checked += 1;
      }
    }

    assert.equal(checked, 1140);

    // Custom hexSize round-trip spot checks
    for (const sample of [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 14, row: 15 },
      { col: 29, row: 37 },
    ]) {
      assert.deepEqual(worldToHex(hexToWorld(sample, 40), 40), sample);
    }
  });

  it('returns null from worldToHex for out-of-bounds and non-finite coordinates', () => {
    const bounds = getMapWorldBounds();
    const topLeft = hexToWorld({ col: 0, row: 0 });
    const bottomRight = hexToWorld({ col: MAP_COLS - 1, row: MAP_ROWS - 1 });

    const outOfBoundsPoints: readonly Point2D[] = [
      { x: 0, y: 0 },
      { x: -100, y: 200 },
      { x: bounds.width, y: bounds.height },
      { x: bounds.width + 50, y: 100 },
      { x: topLeft.x, y: MAP_PADDING - 2 },
      { x: MAP_PADDING - 2, y: topLeft.y },
      { x: bottomRight.x, y: bounds.height - MAP_PADDING + 2 },
      { x: bounds.width - MAP_PADDING + 2, y: bottomRight.y },
      { x: Number.NaN, y: 100 },
      { x: 100, y: Number.POSITIVE_INFINITY },
    ];

    for (const pt of outOfBoundsPoints) {
      assert.equal(
        worldToHex(pt),
        null,
        `Expected null out-of-bounds for (${String(pt.x)}, ${String(pt.y)})`,
      );
    }
    assert.equal(worldToHex(topLeft, 0), null);
    assert.equal(worldToHex(topLeft, -10), null);
  });
});

describe('mapGeometry — polygon vertices, shared river edges & world bounds', () => {
  it('generates 6 exact flat-top vertices at 0, 60, 120, 180, 240, 300 degrees', () => {
    const center: Point2D = { x: 200, y: 300 };
    const verts = getHexPolygonPoints(center, HEX_SIZE);
    assert.equal(verts.length, 6);

    const expectedAngles = [0, 60, 120, 180, 240, 300];
    for (let i = 0; i < 6; i += 1) {
      const v = verts[i];
      const deg = expectedAngles[i];
      assert.ok(v !== undefined && deg !== undefined);
      const rad = (deg * Math.PI) / 180;
      const ex = center.x + Math.cos(rad) * HEX_SIZE;
      const ey = center.y + Math.sin(rad) * HEX_SIZE;
      assert.ok(Math.abs(v.x - ex) < EPS, `Vertex ${i} x mismatch`);
      assert.ok(Math.abs(v.y - ey) < EPS, `Vertex ${i} y mismatch`);
    }
  });

  it('finds exact shared edge segments for every adjacent neighbor pair across all 1,140 hexes', () => {
    let pairCount = 0;

    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 0; col < MAP_COLS; col += 1) {
        const a: HexCoord = { col, row };
        const centerA = hexToWorld(a);
        const vertsA = getHexPolygonPoints(centerA);

        for (const { coord: b } of getNeighbors(a)) {
          const edge = getSharedHexEdge(a, b);
          assert.ok(edge !== null, `Missing shared edge between (${a.col},${a.row}) and (${b.col},${b.row})`);
          const [p0, p1] = edge;

          // Edge length must equal HEX_SIZE
          assert.ok(
            Math.abs(dist(p0, p1) - HEX_SIZE) < EPS,
            `Edge length mismatch between (${a.col},${a.row}) and (${b.col},${b.row})`,
          );

          // Both endpoints must belong to polygon A and polygon B
          const centerB = hexToWorld(b);
          const vertsB = getHexPolygonPoints(centerB);
          assert.ok(
            vertsA.some((v) => dist(v, p0) < EPS) && vertsA.some((v) => dist(v, p1) < EPS),
            `Edge vertices not in hex A (${a.col},${a.row})`,
          );
          assert.ok(
            vertsB.some((v) => dist(v, p0) < EPS) && vertsB.some((v) => dist(v, p1) < EPS),
            `Edge vertices not in hex B (${b.col},${b.row})`,
          );

          // Midpoint of shared edge must coincide with midpoint of hex centers
          const edgeMid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
          const centerMid = { x: (centerA.x + centerB.x) / 2, y: (centerA.y + centerB.y) / 2 };
          assert.ok(dist(edgeMid, centerMid) < EPS, 'Shared edge midpoint mismatch');

          // Reciprocal edge (b -> a) must be exact reversed vertex pair
          const rev = getSharedHexEdge(b, a);
          assert.ok(rev !== null);
          assert.ok(dist(rev[0], p1) < EPS && dist(rev[1], p0) < EPS, 'Reciprocal edge mismatch');

          pairCount += 1;
        }
      }
    }

    assert.ok(pairCount > 6000, `Expected > 6000 directed adjacent pairs, got ${pairCount}`);
  });

  it('returns null from getSharedHexEdge for non-neighbors, identical hexes, and out-of-bounds hexes', () => {
    assert.equal(getSharedHexEdge({ col: 5, row: 5 }, { col: 5, row: 5 }), null);
    assert.equal(getSharedHexEdge({ col: 5, row: 5 }, { col: 7, row: 5 }), null);
    assert.equal(getSharedHexEdge({ col: 0, row: 0 }, { col: 1, row: 1 }), null);
    assert.equal(hexDistance({ col: 10, row: 10 }, { col: 12, row: 11 }), 2);
    assert.equal(getSharedHexEdge({ col: 10, row: 10 }, { col: 12, row: 11 }), null);
    assert.equal(getSharedHexEdge({ col: -1, row: 0 }, { col: 0, row: 0 }), null);
    assert.equal(getSharedHexEdge({ col: 29, row: 37 }, { col: 30, row: 37 }), null);
  });

  it('computes exact map world bounds enclosing every vertex with MAP_PADDING on all four sides', () => {
    const bounds = getMapWorldBounds();
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 0; col < MAP_COLS; col += 1) {
        for (const v of getHexPolygonPoints(hexToWorld({ col, row }))) {
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.y < minY) minY = v.y;
          if (v.y > maxY) maxY = v.y;
        }
      }
    }

    assert.ok(Math.abs(minX - MAP_PADDING) < EPS);
    assert.ok(Math.abs(minY - MAP_PADDING) < EPS);
    assert.ok(Math.abs(bounds.width - maxX - MAP_PADDING) < EPS);
    assert.ok(Math.abs(bounds.height - maxY - MAP_PADDING) < EPS);
  });
});

describe('mapGeometry — camera clamping, focal zoom, sector jumps & semantic zoom', () => {
  const MOBILE_W = 390;
  const MOBILE_H = 736;

  it('clamps zoom strictly to [MIN_ZOOM, MAX_ZOOM] and constrains pan offsets inside bounds', () => {
    const bounds = getMapWorldBounds();

    const tooZoomedOut = clampCamera({ x: 500, y: 500, zoom: 0.1 }, MOBILE_W, MOBILE_H);
    assert.equal(tooZoomedOut.zoom, MIN_ZOOM);
    assert.equal(tooZoomedOut.x, 0);
    assert.equal(tooZoomedOut.y, 0);

    const tooZoomedIn = clampCamera({ x: -99999, y: -99999, zoom: 5.5 }, MOBILE_W, MOBILE_H);
    assert.equal(tooZoomedIn.zoom, MAX_ZOOM);
    assert.ok(Math.abs(tooZoomedIn.x - (MOBILE_W - bounds.width * MAX_ZOOM)) < EPS);
    assert.ok(Math.abs(tooZoomedIn.y - (MOBILE_H - bounds.height * MAX_ZOOM)) < EPS);

    // When viewport exceeds scaled map size, map centers cleanly along both axes.
    const centered = clampCamera({ x: -300, y: 200, zoom: MIN_ZOOM }, 2400, 2400);
    assert.ok(Math.abs(centered.x - (2400 - bounds.width * MIN_ZOOM) / 2) < EPS);
    assert.ok(Math.abs(centered.y - (2400 - bounds.height * MIN_ZOOM) / 2) < EPS);
  });

  it('keeps the focal world point fixed across zoomCameraAtPoint and enforces [0.75, 2.2] zoom limits', () => {
    const startCam = centerCameraOnHex({ col: 14, row: 14 }, MOBILE_W, MOBILE_H, 1.1);
    const focals: readonly Point2D[] = [
      { x: MOBILE_W / 2, y: MOBILE_H / 2 },
      { x: 110, y: 240 },
      { x: 315, y: 580 },
    ];

    for (const focal of focals) {
      const worldBefore: Point2D = {
        x: (focal.x - startCam.x) / startCam.zoom,
        y: (focal.y - startCam.y) / startCam.zoom,
      };

      const zoomedIn = zoomCameraAtPoint(startCam, 1.85, focal, MOBILE_W, MOBILE_H);
      assert.equal(zoomedIn.zoom, 1.85);
      const screenAfterIn: Point2D = {
        x: worldBefore.x * zoomedIn.zoom + zoomedIn.x,
        y: worldBefore.y * zoomedIn.zoom + zoomedIn.y,
      };
      assert.ok(dist(screenAfterIn, focal) < EPS, 'Focal world point drifted while zooming in');

      const zoomedOut = zoomCameraAtPoint(zoomedIn, 0.95, focal, MOBILE_W, MOBILE_H);
      assert.equal(zoomedOut.zoom, 0.95);
      const screenAfterOut: Point2D = {
        x: worldBefore.x * zoomedOut.zoom + zoomedOut.x,
        y: worldBefore.y * zoomedOut.zoom + zoomedOut.y,
      };
      assert.ok(dist(screenAfterOut, focal) < EPS, 'Focal world point drifted while zooming out');
    }

    // Strict zoom clamp check
    assert.equal(
      zoomCameraAtPoint(startCam, 0.25, { x: 195, y: 368 }, MOBILE_W, MOBILE_H).zoom,
      MIN_ZOOM,
    );
    assert.equal(
      zoomCameraAtPoint(startCam, 4.0, { x: 195, y: 368 }, MOBILE_W, MOBILE_H).zoom,
      MAX_ZOOM,
    );
  });

  it('centers accurately via centerCameraOnHex and positions north / center / south sectors cleanly', () => {
    const camParis = centerCameraOnHex(PARIS_HEX, MOBILE_W, MOBILE_H, 1.35);
    const parisWorld = hexToWorld(PARIS_HEX);
    assert.ok(Math.abs(parisWorld.x * camParis.zoom + camParis.x - MOBILE_W / 2) < EPS);
    assert.ok(Math.abs(parisWorld.y * camParis.zoom + camParis.y - MOBILE_H / 2) < EPS);

    // Corner hex still clamps safely inside bounds
    const camCorner = centerCameraOnHex({ col: 0, row: 0 }, MOBILE_W, MOBILE_H, 1.5);
    assert.ok(camCorner.x <= 0 && camCorner.y <= 0);

    const north = getSectorCamera('north', MOBILE_W, MOBILE_H);
    const center = getSectorCamera('center', MOBILE_W, MOBILE_H);
    const south = getSectorCamera('south', MOBILE_W, MOBILE_H);

    // Moving south shifts camera.y further negative
    assert.ok(north.y > center.y && center.y > south.y, 'Sector cameras must progress north -> center -> south');

    // Antwerp must appear on-screen in north sector; Paris in center sector
    const antwerpWorld = hexToWorld(ANTWERP_HEX);
    const antwerpScreenX = antwerpWorld.x * north.zoom + north.x;
    const antwerpScreenY = antwerpWorld.y * north.zoom + north.y;
    assert.ok(antwerpScreenX >= 0 && antwerpScreenX <= MOBILE_W);
    assert.ok(antwerpScreenY >= 0 && antwerpScreenY <= MOBILE_H);

    const parisScreenX = parisWorld.x * center.zoom + center.x;
    const parisScreenY = parisWorld.y * center.zoom + center.y;
    assert.ok(parisScreenX >= 0 && parisScreenX <= MOBILE_W);
    assert.ok(parisScreenY >= 0 && parisScreenY <= MOBILE_H);

    // Southern France anchor (17, 25) must appear on-screen in south sector
    const southAnchorWorld = hexToWorld({ col: 17, row: 25 });
    const southScreenX = southAnchorWorld.x * south.zoom + south.x;
    const southScreenY = southAnchorWorld.y * south.zoom + south.y;
    assert.ok(southScreenX >= 0 && southScreenX <= MOBILE_W);
    assert.ok(southScreenY >= 0 && southScreenY <= MOBILE_H);
  });

  it('implements exact shouldShowDivisions rules for auto, divisions, and corps lens modes', () => {
    // divisions mode: always true
    assert.equal(shouldShowDivisions(0.75, 'divisions', null), true);
    assert.equal(shouldShowDivisions(1.0, 'divisions', 'corps_v_us'), true);

    // corps mode: true only when a corps is selected
    assert.equal(shouldShowDivisions(2.2, 'corps', null), false);
    assert.equal(shouldShowDivisions(0.75, 'corps', 'corps_v_us'), true);

    // auto mode: true iff zoom >= SEMANTIC_ZOOM_THRESHOLD (1.3) or selectedCorpsId !== null
    assert.equal(shouldShowDivisions(0.75, 'auto', null), false);
    assert.equal(shouldShowDivisions(1.299, 'auto', null), false);
    assert.equal(shouldShowDivisions(SEMANTIC_ZOOM_THRESHOLD, 'auto', null), true);
    assert.equal(shouldShowDivisions(1.8, 'auto', null), true);
    assert.equal(shouldShowDivisions(0.85, 'auto', 'corps_vii_us'), true);
  });

  it('distinguishes coarse touch vs fine mouse tap slop and guards non-finite coordinates', () => {
    assert.equal(TAP_SLOP_TOUCH_PX, 14);
    assert.equal(TAP_SLOP_MOUSE_PX, 7);

    const origin: Point2D = { x: 100, y: 200 };
    // Normal mobile thumb wobble (10px) stays a tap for touch, but begins drag for mouse
    assert.equal(isTapDisplacement(origin, { x: 106, y: 208 }, 'touch'), true);
    assert.equal(isTapDisplacement(origin, { x: 106, y: 208 }, 'mouse'), false);
    // Boundary thresholds
    assert.equal(isTapDisplacement(origin, { x: 113.9, y: 200 }, 'touch'), true);
    assert.equal(isTapDisplacement(origin, { x: 114, y: 200 }, 'touch'), false);
    assert.equal(isTapDisplacement(origin, { x: 106.9, y: 200 }, 'mouse'), true);
    assert.equal(isTapDisplacement(origin, { x: 107, y: 200 }, 'mouse'), false);
    // Non-finite fails closed
    assert.equal(isTapDisplacement(origin, { x: Number.NaN, y: 200 }, 'touch'), false);
    assert.equal(isTapDisplacement({ x: Number.POSITIVE_INFINITY, y: 0 }, origin, 'touch'), false);
  });

  it('anchors focal world point smoothly across simultaneous pinch-zoom and midpoint pan in computePinchCamera', () => {
    const startCam = centerCameraOnHex(PARIS_HEX, MOBILE_W, MOBILE_H, 1.15);
    const prevMid: Point2D = { x: 180, y: 310 };
    const nextMid: Point2D = { x: 205, y: 340 };
    const worldUnderPrevMid: Point2D = {
      x: (prevMid.x - startCam.x) / startCam.zoom,
      y: (prevMid.y - startCam.y) / startCam.zoom,
    };

    // Spread fingers from 80px -> 120px (1.5x zoom) while moving midpoint by (+25, +30)
    const pinchedIn = computePinchCamera(startCam, prevMid, nextMid, 80, 120, MOBILE_W, MOBILE_H);
    assert.ok(Math.abs(pinchedIn.zoom - 1.15 * 1.5) < EPS);
    const screenAfter: Point2D = {
      x: worldUnderPrevMid.x * pinchedIn.zoom + pinchedIn.x,
      y: worldUnderPrevMid.y * pinchedIn.zoom + pinchedIn.y,
    };
    assert.ok(
      dist(screenAfter, nextMid) < EPS,
      `Pinch focal point drifted: expected (${nextMid.x},${nextMid.y}), got (${screenAfter.x},${screenAfter.y})`,
    );

    // Extreme pinch clamp and zero-distance NaN safety
    const extremeOut = computePinchCamera(startCam, prevMid, nextMid, 200, 0, MOBILE_W, MOBILE_H);
    assert.equal(extremeOut.zoom, MIN_ZOOM);
    assert.equal(Number.isFinite(extremeOut.x) && Number.isFinite(extremeOut.y), true);

    const extremeIn = computePinchCamera(startCam, prevMid, nextMid, 10, 500, MOBILE_W, MOBILE_H);
    assert.equal(extremeIn.zoom, MAX_ZOOM);
    assert.equal(Number.isFinite(extremeIn.x) && Number.isFinite(extremeIn.y), true);
  });
});

describe('UnitInsignia — full 94-entry catalog validation & procedural SVG rendering', () => {
  it('validates all 94 INSIGNIA_CATALOG specs and confirms explicit shape + motif handlers in UnitInsignia.tsx', () => {
    assert.equal(INSIGNIA_CATALOG.length, 94, 'Expected exactly 94 insignia catalog entries');

    const hexColorRe = /^#[0-9A-Fa-f]{6}$/;
    const forbiddenRe = /swastika|hakenkreuz|sig_rune|sieg_rune|ss_rune|totenkopf|卐|卍|ϟ/i;

    const sourceText = readFileSync(INSIGNIA_TSX_PATH, 'utf8');
    assert.equal(forbiddenRe.test(sourceText), false, 'UnitInsignia.tsx must contain zero forbidden symbols');

    // Collect every explicit string-literal `case '...':` in UnitInsignia.tsx via TypeScript AST.
    const sf = ts.createSourceFile(INSIGNIA_TSX_PATH, sourceText, ts.ScriptTarget.Latest, true);
    const handledCases = new Set<string>();
    const collectCases = (node: ts.Node): void => {
      if (ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) {
        handledCases.add(node.expression.text);
      }
      ts.forEachChild(node, collectCases);
    };
    collectCases(sf);

    const seenIds = new Set<string>();
    for (const spec of INSIGNIA_CATALOG) {
      assert.equal(seenIds.has(spec.id), false, `Duplicate insignia id: ${spec.id}`);
      seenIds.add(spec.id);
      assert.equal(getInsigniaSpec(spec.id), spec, `getInsigniaSpec lookup mismatch for ${spec.id}`);
      assert.match(spec.bgColor, hexColorRe, `Invalid bgColor on ${spec.id}`);
      assert.match(spec.accentColor, hexColorRe, `Invalid accentColor on ${spec.id}`);
      if (spec.secondaryColor !== undefined) {
        assert.match(spec.secondaryColor, hexColorRe, `Invalid secondaryColor on ${spec.id}`);
      }
      assert.equal(forbiddenRe.test(`${spec.id} ${spec.motifKey} ${spec.labelText ?? ''}`), false);
      assert.ok(handledCases.has(spec.shape), `UnitInsignia.tsx missing shape handler for '${spec.shape}' (${spec.id})`);
      assert.ok(
        handledCases.has(spec.motifKey),
        `UnitInsignia.tsx missing explicit motif handler for '${spec.motifKey}' (${spec.id})`,
      );
    }
  });

  it('renders 94 visually distinct Option C charcoal-framed 64x64 SVGs, plus fallback and FiveStarRing', () => {
    const { UnitInsignia, FiveStarRing } = loadUnitInsigniaModule();
    const visualFingerprints = new Set<string>();

    for (const spec of INSIGNIA_CATALOG) {
      const markup = renderToStaticMarkup(
        React.createElement(UnitInsignia, { insigniaId: spec.id, size: 32 }),
      );
      assert.ok(markup.startsWith('<svg '), `Expected <svg> output for ${spec.id}`);
      assert.ok(markup.includes('viewBox="0 0 64 64"'), `Missing viewBox="0 0 64 64" for ${spec.id}`);
      assert.ok(markup.includes('width="32"') && markup.includes('height="32"'), `Missing size attrs for ${spec.id}`);
      assert.ok(markup.includes(`data-insignia-id="${spec.id}"`), `Missing insignia id attr for ${spec.id}`);
      assert.ok(!markup.includes('data-insignia-fallback="true"'), `Unexpected fallback for ${spec.id}`);
      assert.ok(markup.includes('stroke="#1F2326"'), `Missing Option C charcoal frame for ${spec.id}`);
      assert.equal(
        /swastika|hakenkreuz|sig_rune|sieg_rune|ss_rune|totenkopf|卐|卍|ϟ/i.test(markup),
        false,
        `Forbidden symbol detected in rendered SVG for ${spec.id}`,
      );

      // Strip id/title/clipPath attributes so we assert all 94 entries produce distinct visual artwork.
      const normalizedVisual = markup
        .replace(/aria-label="[^"]*"/g, '')
        .replace(/data-insignia-[a-z-]+="[^"]*"/g, '')
        .replace(/<title>[^<]*<\/title>/g, '')
        .replace(/id="insig-[^"]*"/g, 'id="CLIP"')
        .replace(/url\(#insig-[^)]*\)/g, 'url(#CLIP)');
      assert.equal(
        visualFingerprints.has(normalizedVisual),
        false,
        `Visual SVG collision detected for ${spec.id} (motif=${spec.motifKey})`,
      );
      visualFingerprints.add(normalizedVisual);
    }

    assert.equal(visualFingerprints.size, 94);

    // Unknown ID renders clean Fog-of-War charcoal `?` shield fallback
    const unknownMarkup = renderToStaticMarkup(
      React.createElement(UnitInsignia, { insigniaId: 'unknown_unreconned', size: 28 }),
    );
    assert.ok(unknownMarkup.includes('viewBox="0 0 64 64"'));
    assert.ok(unknownMarkup.includes('data-insignia-fallback="true"'));
    assert.ok(unknownMarkup.includes('>?<'));

    // FiveStarRing renders exact 5-star pentagonal ring in 64x64 viewBox
    const ringMarkup = renderToStaticMarkup(
      React.createElement(FiveStarRing, { className: 'w-8 h-8' }),
    );
    assert.ok(ringMarkup.includes('viewBox="0 0 64 64"'));
    assert.ok(ringMarkup.includes('class="w-8 h-8"'));
    const polygonMatches = ringMarkup.match(/<polygon\b/g) ?? [];
    assert.equal(polygonMatches.length, 5, 'FiveStarRing must render exactly 5 star polygons');
  });
});

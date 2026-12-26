// Pure DOM-free odd-q flat-top hex geometry and camera viewport math for the 30x38 Western Front map.
// Uses explicit .ts relative imports so Node 22 executes mapGeometry.test.ts natively without a bundler.

import { axialToOddQ, getDirectionBetween, isInBounds } from '../engine/hexMath.ts';
import { MAP_COLS, MAP_ROWS } from '../engine/types.ts';
import type { HexCoord } from '../engine/types.ts';

export const HEX_SIZE = 28;
export const MAP_PADDING = 44;
export const MIN_ZOOM = 0.75;
export const MAX_ZOOM = 2.2;
export const SEMANTIC_ZOOM_THRESHOLD = 1.3;

export type MapSector = 'north' | 'center' | 'south';
export type MapLensMode = 'auto' | 'divisions' | 'corps';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface CameraState {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface MapBounds {
  readonly width: number;
  readonly height: number;
}

const SQRT3 = Math.sqrt(3);
const HALF_SQRT3 = SQRT3 / 2;

// Exact unit-circle offsets for flat-top hexagon vertices at 0, 60, 120, 180, 240, 300 degrees.
const FLAT_TOP_VERTEX_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0], // 0 deg (Right)
  [0.5, HALF_SQRT3], // 60 deg (Bottom-Right)
  [-0.5, HALF_SQRT3], // 120 deg (Bottom-Left)
  [-1, 0], // 180 deg (Left)
  [-0.5, -HALF_SQRT3], // 240 deg (Top-Left)
  [0.5, -HALF_SQRT3], // 300 deg (Top-Right)
] as const;

// Canonical theater sector focus anchors:
// - north: Antwerp (19,8) / Brussels (19,10) / Flanders / Ruhr corridor
// - center: Normandy / Paris (13,15) / Ardennes operational heart
// - south: Southern France / Dragoon / Rhone Valley / Metz corridor
const SECTOR_ANCHORS: Readonly<Record<MapSector, HexCoord>> = {
  north: { col: 19, row: 9 },
  center: { col: 14, row: 14 },
  south: { col: 17, row: 25 },
} as const;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function getGridOrigin(hexSize: number): Point2D {
  return {
    x: MAP_PADDING + hexSize,
    y: MAP_PADDING + HALF_SQRT3 * hexSize,
  };
}

/**
 * Converts odd-q flat-top hex coordinates (col 0..29, row 0..37) into world pixel coordinates.
 * Odd columns shift downward by +0.5 * sqrt(3) * hexSize to match src/engine/hexMath.ts.
 */
export function hexToWorld(coord: HexCoord, hexSize: number = HEX_SIZE): Point2D {
  const origin = getGridOrigin(hexSize);
  const oddColumnShift = (coord.col & 1) !== 0 ? 0.5 : 0;
  return {
    x: origin.x + coord.col * 1.5 * hexSize,
    y: origin.y + (coord.row + oddColumnShift) * SQRT3 * hexSize,
  };
}

/**
 * Exact cube-rounding inverse of hexToWorld.
 * Returns null if the world point is non-finite or falls outside the 30x38 hex bounds.
 */
export function worldToHex(point: Point2D, hexSize: number = HEX_SIZE): HexCoord | null {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(hexSize) ||
    hexSize <= 0
  ) {
    return null;
  }

  const origin = getGridOrigin(hexSize);
  const px = point.x - origin.x;
  const py = point.y - origin.y;

  const fq = ((2 / 3) * px) / hexSize;
  const fr = ((-1 / 3) * px + (SQRT3 / 3) * py) / hexSize;
  const fs = -fq - fr;

  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const qDiff = Math.abs(rq - fq);
  const rDiff = Math.abs(rr - fr);
  const sDiff = Math.abs(rs - fs);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }

  if (rq === 0) rq = 0;
  if (rr === 0) rr = 0;

  const coord = axialToOddQ(rq, rr);
  return isInBounds(coord.col, coord.row) ? coord : null;
}

/**
 * Returns the 6 flat-top polygon vertices around `center` at angles 0, 60, 120, 180, 240, 300 degrees.
 */
export function getHexPolygonPoints(center: Point2D, hexSize: number = HEX_SIZE): readonly Point2D[] {
  return FLAT_TOP_VERTEX_OFFSETS.map(([ux, uy]) => ({
    x: center.x + ux * hexSize,
    y: center.y + uy * hexSize,
  }));
}

/**
 * Returns the exact shared edge vertex pair between two adjacent in-bounds hexes (for river rendering),
 * or null if the hexes are not adjacent or are out of bounds.
 */
export function getSharedHexEdge(
  a: HexCoord,
  b: HexCoord,
  hexSize: number = HEX_SIZE,
): readonly [Point2D, Point2D] | null {
  const dir = getDirectionBetween(a, b);
  if (dir === null) {
    return null;
  }

  // HexDirection: 0=N (4->5), 1=NE (5->0), 2=SE (0->1), 3=S (1->2), 4=SW (2->3), 5=NW (3->4)
  const vertices = getHexPolygonPoints(hexToWorld(a, hexSize), hexSize);
  const startVertex = vertices[(dir + 4) % 6];
  const endVertex = vertices[(dir + 5) % 6];
  if (startVertex === undefined || endVertex === undefined) {
    return null;
  }

  return [startVertex, endVertex] as const;
}

/**
 * Total world-space bounding box enclosing all 30x38 flat-top hexes plus MAP_PADDING on every side.
 */
export function getMapWorldBounds(hexSize: number = HEX_SIZE): MapBounds {
  const oddRowExtension = MAP_COLS > 1 ? 0.5 : 0;
  return {
    width: MAP_PADDING * 2 + hexSize * (1.5 * (MAP_COLS - 1) + 2),
    height: MAP_PADDING * 2 + (MAP_ROWS + oddRowExtension) * SQRT3 * hexSize,
  };
}

/**
 * Clamps camera zoom to [MIN_ZOOM, MAX_ZOOM] and constrains pan offset so the padded map fills the
 * viewport (or centers cleanly along any axis where the scaled map fits inside the viewport).
 */
export function clampCamera(
  camera: CameraState,
  viewportWidth: number,
  viewportHeight: number,
  hexSize: number = HEX_SIZE,
): CameraState {
  const zoom = clamp(Number.isFinite(camera.zoom) ? camera.zoom : 1, MIN_ZOOM, MAX_ZOOM);
  const vw = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
  const vh = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;

  const bounds = getMapWorldBounds(hexSize);
  const scaledWidth = bounds.width * zoom;
  const scaledHeight = bounds.height * zoom;

  const rawX = Number.isFinite(camera.x) ? camera.x : 0;
  const rawY = Number.isFinite(camera.y) ? camera.y : 0;

  const x =
    scaledWidth <= vw ? (vw - scaledWidth) / 2 : clamp(rawX, vw - scaledWidth, 0);
  const y =
    scaledHeight <= vh ? (vh - scaledHeight) / 2 : clamp(rawY, vh - scaledHeight, 0);

  return { x, y, zoom };
}

/**
 * Zooms the camera to `nextZoom` (strictly clamped to [MIN_ZOOM, MAX_ZOOM]) while keeping the world
 * point under `screenFocal` fixed (subject to map boundary clamping).
 */
export function zoomCameraAtPoint(
  camera: CameraState,
  nextZoom: number,
  screenFocal: Point2D,
  viewportWidth: number,
  viewportHeight: number,
  hexSize: number = HEX_SIZE,
): CameraState {
  const currentZoom =
    Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const targetZoom = clamp(
    Number.isFinite(nextZoom) ? nextZoom : currentZoom,
    MIN_ZOOM,
    MAX_ZOOM,
  );

  const worldX = (screenFocal.x - camera.x) / currentZoom;
  const worldY = (screenFocal.y - camera.y) / currentZoom;

  const nextX = screenFocal.x - worldX * targetZoom;
  const nextY = screenFocal.y - worldY * targetZoom;

  return clampCamera(
    { x: nextX, y: nextY, zoom: targetZoom },
    viewportWidth,
    viewportHeight,
    hexSize,
  );
}

/**
 * Centers the viewport on `coord` at `zoom`, clamped cleanly to the map world bounds.
 */
export function centerCameraOnHex(
  coord: HexCoord,
  viewportWidth: number,
  viewportHeight: number,
  zoom: number,
  hexSize: number = HEX_SIZE,
): CameraState {
  const clampedZoom = clamp(Number.isFinite(zoom) ? zoom : 1, MIN_ZOOM, MAX_ZOOM);
  const world = hexToWorld(coord, hexSize);
  const vw = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
  const vh = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;

  return clampCamera(
    {
      x: vw / 2 - world.x * clampedZoom,
      y: vh / 2 - world.y * clampedZoom,
      zoom: clampedZoom,
    },
    vw,
    vh,
    hexSize,
  );
}

/**
 * Returns a clamped camera centered on one of the three Western Front theater sectors.
 */
export function getSectorCamera(
  sector: MapSector,
  viewportWidth: number,
  viewportHeight: number,
  zoom: number = 1,
  hexSize: number = HEX_SIZE,
): CameraState {
  return centerCameraOnHex(
    SECTOR_ANCHORS[sector],
    viewportWidth,
    viewportHeight,
    zoom,
    hexSize,
  );
}

export const TAP_SLOP_TOUCH_PX = 14;
export const TAP_SLOP_MOUSE_PX = 7;

/**
 * Evaluates Semantic Zoom visibility for individual division counters vs Corps HQ overview stacks.
 */
export function shouldShowDivisions(
  zoom: number,
  lensMode: MapLensMode,
  selectedCorpsId: string | null,
): boolean {
  if (lensMode === 'divisions') {
    return true;
  }
  if (lensMode === 'corps') {
    return selectedCorpsId !== null;
  }
  return zoom >= SEMANTIC_ZOOM_THRESHOLD || selectedCorpsId !== null;
}

/**
 * Returns true if the Euclidean displacement between pointer-down and current/up coordinates
 * stays within the tap tolerance (14px for coarse touch input, 7px for fine mouse/pen input).
 */
export function isTapDisplacement(
  start: Point2D,
  current: Point2D,
  pointerType: string,
): boolean {
  if (
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.y) ||
    !Number.isFinite(current.x) ||
    !Number.isFinite(current.y)
  ) {
    return false;
  }
  const threshold = pointerType === 'touch' ? TAP_SLOP_TOUCH_PX : TAP_SLOP_MOUSE_PX;
  return Math.hypot(current.x - start.x, current.y - start.y) < threshold;
}

/**
 * Single-pass focal pinch-zoom + midpoint pan transform.
 * Keeps the exact world point under `prevMidpoint` anchored directly beneath `nextMidpoint`
 * while scaling by `nextDistance / prevDistance`, clamping only once at the end to prevent edge jitter.
 */
export function computePinchCamera(
  camera: CameraState,
  prevMidpoint: Point2D,
  nextMidpoint: Point2D,
  prevDistance: number,
  nextDistance: number,
  viewportWidth: number,
  viewportHeight: number,
  hexSize: number = HEX_SIZE,
): CameraState {
  const currentZoom =
    Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const safePrevDist = Number.isFinite(prevDistance) ? Math.max(12, prevDistance) : 12;
  const safeNextDist = Number.isFinite(nextDistance) ? Math.max(12, nextDistance) : safePrevDist;
  const scaleFactor = safeNextDist / safePrevDist;
  const targetZoom = clamp(currentZoom * scaleFactor, MIN_ZOOM, MAX_ZOOM);

  const worldX = (prevMidpoint.x - camera.x) / currentZoom;
  const worldY = (prevMidpoint.y - camera.y) / currentZoom;

  const nextX = nextMidpoint.x - worldX * targetZoom;
  const nextY = nextMidpoint.y - worldY * targetZoom;

  return clampCamera(
    { x: nextX, y: nextY, zoom: targetZoom },
    viewportWidth,
    viewportHeight,
    hexSize,
  );
}

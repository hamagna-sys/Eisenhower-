import { MAP_COLS } from '../engine/types.ts';
import type { HexTile } from '../engine/types.ts';
import { getHex, getNeighborCoord, hexKey } from '../engine/hexMath.ts';
import {
  GIS_RAIL_POLYLINES,
  GIS_ROAD_POLYLINES,
  GIS_SETTLEMENTS,
  GIS_TILE_LEVELS,
  GIS_TILE_WORLD_HEIGHT,
  GIS_TILE_WORLD_WIDTH,
} from './gisSettlementData.ts';
import type { GisSettlement, GisTileLevelSpec } from './gisSettlementData.ts';
import { HEX_SIZE, getHexPolygonPoints, getSharedHexEdge } from './mapGeometry.ts';
import type { CameraState, Point2D } from './mapGeometry.ts';

export interface VisibleWorldRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface TileDrawRect {
  readonly z: number;
  readonly tx: number;
  readonly ty: number;
  readonly wx: number;
  readonly wy: number;
  readonly ww: number;
  readonly wh: number;
}

export interface DirectionalFrontEdge {
  readonly p1: Point2D;
  readonly p2: Point2D;
  readonly alliedCenter: Point2D;
  readonly axisCenter: Point2D;
}

interface TileCacheEntry {
  readonly img: HTMLImageElement;
  loaded: boolean;
  failed: boolean;
}

/**
 * Resolves the Vite base URL safely in both browser and Node unit-test environments.
 */
function resolveTileBaseUrl(): string {
  const meta = import.meta as ImportMeta & { readonly env?: { readonly BASE_URL?: string } };
  const rawBase = meta.env?.BASE_URL ?? './';
  return rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
}

/**
 * Selects the optimal tile pyramid level (`z = 0 | 1 | 2`) for the current effective
 * device-pixel density (`zoom * dpr`).
 */
export function chooseGisTileLevel(zoom: number, dpr: number): GisTileLevelSpec {
  const effScale = Math.max(0.25, zoom * Math.max(1, dpr));
  const z0 = GIS_TILE_LEVELS[0];
  const z1 = GIS_TILE_LEVELS[1];
  const z2 = GIS_TILE_LEVELS[2];
  if (z0 === undefined || z1 === undefined || z2 === undefined) {
    throw new Error('GIS_TILE_LEVELS must define 3 pyramid levels (z=0, 1, 2)');
  }
  if (effScale <= 1.25) return z0;
  if (effScale <= 2.45) return z1;
  return z2;
}

/**
 * Computes all tile grid cells in `level` whose world-space footprint intersects `vis`.
 */
export function getVisibleTilesForLevel(
  level: GisTileLevelSpec,
  vis: VisibleWorldRect,
): TileDrawRect[] {
  const tileWorld = level.tileSize / level.scale;
  const minTx = Math.max(0, Math.floor(vis.minX / tileWorld));
  const maxTx = Math.min(level.cols - 1, Math.floor(vis.maxX / tileWorld));
  const minTy = Math.max(0, Math.floor(vis.minY / tileWorld));
  const maxTy = Math.min(level.rows - 1, Math.floor(vis.maxY / tileWorld));

  const out: TileDrawRect[] = [];
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    const py0 = ty * level.tileSize;
    const py1 = Math.min(py0 + level.tileSize, level.height);
    const wy = (py0 / level.height) * GIS_TILE_WORLD_HEIGHT;
    const wh = ((py1 - py0) / level.height) * GIS_TILE_WORLD_HEIGHT;

    for (let tx = minTx; tx <= maxTx; tx += 1) {
      const px0 = tx * level.tileSize;
      const px1 = Math.min(px0 + level.tileSize, level.width);
      const wx = (px0 / level.width) * GIS_TILE_WORLD_WIDTH;
      const ww = ((px1 - px0) / level.width) * GIS_TILE_WORLD_WIDTH;
      out.push({ z: level.z, tx, ty, wx, wy, ww, wh });
    }
  }
  return out;
}

/**
 * Progressive offline 3-level WebP tile pyramid renderer.
 * Pre-warms z=0 (12 lightweight tiles) immediately so panning/zooming never flashes blank ocean,
 * and progressively streams visible z=1/z=2 tiles at up to 4x Retina sharpness.
 */
export class GisTilePyramidCache {
  private readonly cache = new Map<string, TileCacheEntry>();
  private readonly baseUrl: string;
  private onTileLoaded: (() => void) | null = null;

  constructor(onTileLoaded?: () => void) {
    this.baseUrl = resolveTileBaseUrl();
    this.onTileLoaded = onTileLoaded ?? null;
    this.prewarmBaseLevel();
  }

  public setOnTileLoaded(cb: (() => void) | null): void {
    this.onTileLoaded = cb;
  }

  private prewarmBaseLevel(): void {
    if (typeof Image === 'undefined') return;
    const z0 = GIS_TILE_LEVELS[0];
    if (z0 === undefined) return;
    for (let ty = 0; ty < z0.rows; ty += 1) {
      for (let tx = 0; tx < z0.cols; tx += 1) {
        this.requestTile(z0.z, tx, ty);
      }
    }
  }

  private requestTile(z: number, tx: number, ty: number): TileCacheEntry | null {
    if (typeof Image === 'undefined') return null;
    const key = `${String(z)}/${String(tx)}_${String(ty)}`;
    const existing = this.cache.get(key);
    if (existing !== undefined) return existing;

    const img = new Image();
    img.decoding = 'async';
    const entry: TileCacheEntry = { img, loaded: false, failed: false };
    this.cache.set(key, entry);

    img.onload = () => {
      entry.loaded = true;
      this.onTileLoaded?.();
    };
    img.onerror = () => {
      entry.failed = true;
    };
    img.src = `${this.baseUrl}maps/tiles/${String(z)}/${String(tx)}_${String(ty)}.webp`;
    return entry;
  }

  /**
   * Draws the real-GIS Unity of Command II terrain relief pyramid in world coordinates.
   */
  public drawBasemap(
    ctx: CanvasRenderingContext2D,
    vis: VisibleWorldRect,
    zoom: number,
    dpr: number,
  ): void {
    const target = chooseGisTileLevel(zoom, dpr);
    const z0 = GIS_TILE_LEVELS[0];
    const z1 = GIS_TILE_LEVELS[1];

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. Always paint loaded z=0 base tiles first as an instant zero-flash underlayer
    if (z0 !== undefined) {
      this.drawLevelPass(ctx, z0, vis, true);
    }

    // 2. If targeting z=2, also paint any already-loaded z=1 tiles as a crisp intermediate bridge
    if (target.z === 2 && z1 !== undefined) {
      this.drawLevelPass(ctx, z1, vis, false);
    }

    // 3. Request and draw all visible tiles for the exact target Retina level
    if (target.z > 0) {
      this.drawLevelPass(ctx, target, vis, true);
    }

    ctx.restore();
  }

  private drawLevelPass(
    ctx: CanvasRenderingContext2D,
    level: GisTileLevelSpec,
    vis: VisibleWorldRect,
    requestMissing: boolean,
  ): void {
    const tiles = getVisibleTilesForLevel(level, vis);
    // Tiny overlap in world units eliminates sub-pixel hairline seams at fractional zoom
    const bleed = 0.45 / level.scale;
    for (const tile of tiles) {
      const key = `${String(tile.z)}/${String(tile.tx)}_${String(tile.ty)}`;
      const entry = requestMissing
        ? this.requestTile(tile.z, tile.tx, tile.ty)
        : (this.cache.get(key) ?? null);
      if (entry === null || !entry.loaded || entry.failed) continue;
      ctx.drawImage(
        entry.img,
        tile.wx - bleed,
        tile.wy - bleed,
        tile.ww + bleed * 2,
        tile.wh + bleed * 2,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Adaptive Zoom Hex Grid (Borderless HOI4 theater view -> whisper-thin operational hexes)
// ---------------------------------------------------------------------------

export function drawAdaptiveHexGrid(
  ctx: CanvasRenderingContext2D,
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
  polygons: readonly (readonly Point2D[])[],
  vis: VisibleWorldRect,
  zoom: number,
): void {
  if (zoom < 0.70) return;
  const alpha = Math.min(0.17, Math.max(0, (zoom - 0.70) / 0.62) * 0.16);
  if (alpha < 0.01) return;

  ctx.save();
  ctx.strokeStyle = `rgba(18, 30, 24, ${alpha.toFixed(3)})`;
  ctx.lineWidth = Math.max(0.45, 0.85 / zoom);
  ctx.beginPath();

  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const center = centers[i];
    const poly = polygons[i];
    if (tile === undefined || center === undefined || poly === undefined) continue;
    if (tile.terrain === 'border_neutral') continue;
    if (
      center.x < vis.minX ||
      center.x > vis.maxX ||
      center.y < vis.minY ||
      center.y > vis.maxY
    ) {
      continue;
    }
    const first = poly[0];
    if (first === undefined) continue;
    ctx.moveTo(first.x, first.y);
    for (let k = 1; k < poly.length; k += 1) {
      const pt = poly[k];
      if (pt !== undefined) ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Bold Always-Prominent Operational Network (Roads & Cross-Tied Railways)
// ---------------------------------------------------------------------------

function traceSmoothPolyline(ctx: CanvasRenderingContext2D, pts: readonly Point2D[]): void {
  const first = pts[0];
  if (first === undefined || pts.length < 2) return;
  ctx.moveTo(first.x, first.y);
  if (pts.length === 2) {
    const second = pts[1];
    if (second !== undefined) ctx.lineTo(second.x, second.y);
    return;
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const cur = pts[i];
    const nxt = pts[i + 1];
    if (cur === undefined || nxt === undefined) continue;
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + nxt.x) * 0.5, (cur.y + nxt.y) * 0.5);
  }
  const last = pts[pts.length - 1];
  if (last !== undefined) ctx.lineTo(last.x, last.y);
}

function sampleSmoothPolyline(pts: readonly Point2D[], stepsPerCurve = 10): Point2D[] {
  const first = pts[0];
  if (first === undefined || pts.length < 2) return [];
  if (pts.length === 2) {
    const second = pts[1];
    return second !== undefined ? [first, second] : [first];
  }
  const out: Point2D[] = [first];
  let prevX = first.x;
  let prevY = first.y;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const ctrl = pts[i];
    const nxt = pts[i + 1];
    if (ctrl === undefined || nxt === undefined) continue;
    const endX = (ctrl.x + nxt.x) * 0.5;
    const endY = (ctrl.y + nxt.y) * 0.5;
    for (let s = 1; s <= stepsPerCurve; s += 1) {
      const t = s / stepsPerCurve;
      const mt = 1 - t;
      out.push({
        x: mt * mt * prevX + 2 * mt * t * ctrl.x + t * t * endX,
        y: mt * mt * prevY + 2 * mt * t * ctrl.y + t * t * endY,
      });
    }
    prevX = endX;
    prevY = endY;
  }
  const last = pts[pts.length - 1];
  if (last !== undefined) out.push(last);
  return out;
}

function drawRailCrossties(
  ctx: CanvasRenderingContext2D,
  polylines: readonly (readonly Point2D[])[],
  spacing: number,
  tieHalfLen: number,
): void {
  ctx.beginPath();
  for (const rawPts of polylines) {
    const pts = sampleSmoothPolyline(rawPts, 10);
    let carry = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a === undefined || b === undefined) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const nx = -dy / len;
      const ny = dx / len;
      let d = carry;
      while (d <= len) {
        const t = d / len;
        const px = a.x + dx * t;
        const py = a.y + dy * t;
        ctx.moveTo(px - nx * tieHalfLen, py - ny * tieHalfLen);
        ctx.lineTo(px + nx * tieHalfLen, py + ny * tieHalfLen);
        d += spacing;
      }
      carry = d - len;
    }
  }
  ctx.stroke();
}

export function getGisLandTransportPolylines(): {
  readonly roadPolylines: readonly (readonly Point2D[])[];
  readonly railPolylines: readonly (readonly Point2D[])[];
} {
  return {
    roadPolylines: GIS_ROAD_POLYLINES.map((line) => line.map(([x, y]) => ({ x, y }))),
    railPolylines: GIS_RAIL_POLYLINES.map((line) => line.map(([x, y]) => ({ x, y }))),
  };
}

export function drawBoldOperationalNetwork(
  ctx: CanvasRenderingContext2D,
  roadPolylines: readonly (readonly Point2D[])[],
  railPolylines: readonly (readonly Point2D[])[],
  zoom: number,
): void {
  const zRoot = Math.sqrt(Math.max(0.45, zoom));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Strategic Highways (hasRoad) — bold warm-charcoal casing + luminous ivory-ochre core
  ctx.strokeStyle = 'rgba(38, 30, 20, 0.84)';
  ctx.lineWidth = Math.max(2.5, 3.6 / zRoot);
  ctx.beginPath();
  for (const line of roadPolylines) traceSmoothPolyline(ctx, line);
  ctx.stroke();

  ctx.strokeStyle = '#F6E8C6';
  ctx.lineWidth = Math.max(1.35, 2.0 / zRoot);
  ctx.beginPath();
  for (const line of roadPolylines) traceSmoothPolyline(ctx, line);
  ctx.stroke();

  // 2. Strategic Railways (hasRail) — bold charcoal double-cased track + dashed cream center + crossties
  ctx.strokeStyle = 'rgba(18, 23, 30, 0.92)';
  ctx.lineWidth = Math.max(2.1, 2.8 / zRoot);
  ctx.beginPath();
  for (const line of railPolylines) traceSmoothPolyline(ctx, line);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(241, 245, 249, 0.86)';
  ctx.lineWidth = Math.max(0.7, 1.0 / zRoot);
  ctx.setLineDash([4.5, 4.5]);
  ctx.beginPath();
  for (const line of railPolylines) traceSmoothPolyline(ctx, line);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(18, 23, 30, 0.90)';
  ctx.lineWidth = Math.max(0.85, 1.05 / zRoot);
  drawRailCrossties(
    ctx,
    railPolylines,
    Math.max(5.5, 7.5 / zRoot),
    Math.max(2.3, 3.1 / zRoot),
  );

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Siegfried Line / Westwall Concrete Dragon's-Teeth Belt & Atlantic Wall Markers
// ---------------------------------------------------------------------------

export function drawWestwallAndFortifications(
  ctx: CanvasRenderingContext2D,
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
  vis: VisibleWorldRect,
  zoom: number,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const beltEdges: Array<{
    readonly p1: Point2D;
    readonly p2: Point2D;
    readonly cx: number;
    readonly cy: number;
  }> = [];

  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const center = centers[i];
    if (tile === undefined || center === undefined) continue;
    if (
      center.x < vis.minX - 40 ||
      center.x > vis.maxX + 40 ||
      center.y < vis.minY - 40 ||
      center.y > vis.maxY + 40
    ) {
      continue;
    }

    if (tile.terrain === 'westwall') {
      const verts = getHexPolygonPoints(center, HEX_SIZE);
      for (let dir = 0; dir < 6; dir += 1) {
        const nCoord = getNeighborCoord(tile, dir as 0 | 1 | 2 | 3 | 4 | 5);
        if (nCoord === null) continue;
        const nb = getHex(hexes, nCoord.col, nCoord.row);
        if (nb === undefined) continue;
        // Mark the outer western/southern defensive frontier of the Westwall belt
        if (nb.terrain !== 'westwall' && nb.terrain !== 'sea' && nb.col <= tile.col) {
          const p1 = verts[(dir + 4) % 6];
          const p2 = verts[(dir + 5) % 6];
          if (p1 !== undefined && p2 !== undefined) {
            beltEdges.push({ p1, p2, cx: center.x, cy: center.y });
          }
        }
      }
    } else if (tile.fortLevel > 0 && tile.portCapacity > 0 && zoom >= 0.85) {
      // Subtle Atlantic Wall coastal battery marker at fortified ports
      ctx.fillStyle = 'rgba(28, 34, 42, 0.82)';
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(center.x - 11, center.y - 8, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (beltEdges.length > 0) {
    // Warm fortified zone shading behind the concrete belt
    ctx.strokeStyle = 'rgba(92, 62, 34, 0.36)';
    ctx.lineWidth = 7.2;
    ctx.beginPath();
    for (const e of beltEdges) {
      ctx.moveTo(e.p1.x, e.p1.y);
      ctx.lineTo(e.p2.x, e.p2.y);
    }
    ctx.stroke();

    // Concrete barrier spine
    ctx.strokeStyle = '#332B24';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    for (const e of beltEdges) {
      ctx.moveTo(e.p1.x, e.p1.y);
      ctx.lineTo(e.p2.x, e.p2.y);
    }
    ctx.stroke();

    // Dragon's-teeth concrete chevrons facing west
    if (zoom >= 0.72) {
      for (const e of beltEdges) {
        const dx = e.p2.x - e.p1.x;
        const dy = e.p2.y - e.p1.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const ux = dx / len;
        const uy = dy / len;
        let nx = -uy;
        let ny = ux;
        const mx = (e.p1.x + e.p2.x) * 0.5;
        const my = (e.p1.y + e.p2.y) * 0.5;
        if (
          (mx + nx - e.cx) ** 2 + (my + ny - e.cy) ** 2 <
          (mx - nx - e.cx) ** 2 + (my - ny - e.cy) ** 2
        ) {
          nx = -nx;
          ny = -ny;
        }
        for (const frac of [0.22, 0.50, 0.78]) {
          const bx = e.p1.x + dx * frac;
          const by = e.p1.y + dy * frac;
          ctx.beginPath();
          ctx.moveTo(bx - ux * 2.4, by - uy * 2.4);
          ctx.lineTo(bx + nx * 4.2, by + ny * 4.2);
          ctx.lineTo(bx + ux * 2.4, by + uy * 2.4);
          ctx.closePath();
          ctx.fillStyle = '#4B443D';
          ctx.fill();
          ctx.strokeStyle = '#E8E2D6';
          ctx.lineWidth = 0.55;
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Crisp Painted Frontline Ribbon + Soft Directional Allied/Axis Edge Glow
// ---------------------------------------------------------------------------

export function collectDirectionalFrontEdges(
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
): DirectionalFrontEdge[] {
  const edges: DirectionalFrontEdge[] = [];
  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const aCenter = centers[i];
    if (
      tile === undefined ||
      aCenter === undefined ||
      tile.owner !== 'allies' ||
      tile.terrain === 'sea' ||
      tile.terrain === 'border_neutral'
    ) {
      continue;
    }
    for (let dir = 0; dir < 6; dir += 1) {
      const nCoord = getNeighborCoord(tile, dir as 0 | 1 | 2 | 3 | 4 | 5);
      if (nCoord === null) continue;
      const nb = getHex(hexes, nCoord.col, nCoord.row);
      if (
        nb === undefined ||
        nb.owner !== 'axis' ||
        nb.terrain === 'sea' ||
        nb.terrain === 'border_neutral'
      ) {
        continue;
      }
      const bCenter = centers[nb.row * MAP_COLS + nb.col];
      const shared = getSharedHexEdge(tile, nCoord, HEX_SIZE);
      if (shared !== null && bCenter !== undefined) {
        edges.push({
          p1: shared[0],
          p2: shared[1],
          alliedCenter: aCenter,
          axisCenter: bCenter,
        });
      }
    }
  }
  return edges;
}

export function drawPaintedFrontlineRibbon(
  ctx: CanvasRenderingContext2D,
  edges: readonly DirectionalFrontEdge[],
): void {
  if (edges.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const e of edges) {
    const dx = e.p2.x - e.p1.x;
    const dy = e.p2.y - e.p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    let nx = -dy / len;
    let ny = dx / len;
    const mx = (e.p1.x + e.p2.x) * 0.5;
    const my = (e.p1.y + e.p2.y) * 0.5;
    // Ensure normal points toward Allied territory
    if (
      (mx + nx - e.alliedCenter.x) ** 2 + (my + ny - e.alliedCenter.y) ** 2 >
      (mx - nx - e.alliedCenter.x) ** 2 + (my - ny - e.alliedCenter.y) ** 2
    ) {
      nx = -nx;
      ny = -ny;
    }

    // Soft Allied-blue inner directional glow
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.30)';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(e.p1.x + nx * 3.5, e.p1.y + ny * 3.5);
    ctx.lineTo(e.p2.x + nx * 3.5, e.p2.y + ny * 3.5);
    ctx.stroke();

    // Soft Axis-crimson outer directional glow
    ctx.strokeStyle = 'rgba(200, 35, 51, 0.32)';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(e.p1.x - nx * 3.5, e.p1.y - ny * 3.5);
    ctx.lineTo(e.p2.x - nx * 3.5, e.p2.y - ny * 3.5);
    ctx.stroke();

    // Crisp painted frontline core
    ctx.strokeStyle = '#C81E2B';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(e.p1.x, e.p1.y);
    ctx.lineTo(e.p2.x, e.p2.y);
    ctx.stroke();

    // Fine bright Allied-edge highlight for contrast over dark forests
    ctx.strokeStyle = 'rgba(255, 245, 245, 0.72)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(e.p1.x + nx * 1.1, e.p1.y + ny * 1.1);
    ctx.lineTo(e.p2.x + nx * 1.1, e.p2.y + ny * 1.1);
    ctx.stroke();
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Screen-Space Retina 4-Tier Settlements (HOI4/UoC2 Dark Translucent City Pills + Towns & Villages)
// ---------------------------------------------------------------------------

interface ScreenBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawGisSettlementOverlay(
  ctx: CanvasRenderingContext2D,
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
  occupiedHexKeys: ReadonlySet<string>,
  camera: CameraState,
  vw: number,
  vh: number,
  settlements: readonly GisSettlement[] = GIS_SETTLEMENTS,
): void {
  const z = camera.zoom;
  const placed: ScreenBox[] = [];

  const collides = (x: number, y: number, w: number, h: number, pad = 2.5): boolean => {
    for (const b of placed) {
      if (
        x - pad < b.x + b.w &&
        x + w + pad > b.x &&
        y - pad < b.y + b.h &&
        y + h + pad > b.y
      ) {
        return true;
      }
    }
    return false;
  };
  const reserve = (x: number, y: number, w: number, h: number): void => {
    placed.push({ x, y, w, h });
  };

  // Reserve approximate DOM NATO counter footprints so minor towns/villages never crowd behind counters
  const estCounterW = Math.max(30, Math.min(48, 28 * z));
  const estCounterH = estCounterW * 1.12;
  for (const key of occupiedHexKeys) {
    const comma = key.indexOf(',');
    const col = Number(key.slice(0, comma));
    const row = Number(key.slice(comma + 1));
    const center = centers[row * MAP_COLS + col];
    if (center === undefined) continue;
    const sx = center.x * z + camera.x;
    const sy = center.y * z + camera.y;
    if (sx < -60 || sx > vw + 60 || sy < -60 || sy > vh + 60) continue;
    reserve(sx - estCounterW * 0.54, sy - estCounterH * 0.54, estCounterW * 1.08, estCounterH * 1.08);
  }

  ctx.save();

  for (const p of settlements) {
    if (p.tier === 2 && z < 0.60) continue;
    if (p.tier === 3 && z < 0.92) continue;
    if (p.tier === 4 && z < 1.28) continue;

    const sx = p.wx * z + camera.x;
    const sy = p.wy * z + camera.y;
    if (sx < -90 || sx > vw + 90 || sy < -40 || sy > vh + 40) continue;

    if (p.tier === 1) {
      // Live gameplay tile state for VP ownership & active port indicator
      const liveTile =
        p.col !== undefined && p.row !== undefined ? getHex(hexes, p.col, p.row) : undefined;
      const vpVal = liveTile?.vpValue ?? p.vp ?? 0;
      const isVp = vpVal > 0;
      const isPort = (liveTile?.portCapacity ?? p.port ?? 0) > 0;
      const isAllied = liveTile?.owner === 'allies';
      const isPortActive = liveTile?.portActive ?? false;

      const label = p.name.toUpperCase();
      const vpStr = isVp ? ` ${String(vpVal)}VP` : '';
      const fontSize = z >= 1.3 ? 11.2 : z >= 0.8 ? 10.2 : 9.0;
      ctx.font = `700 ${String(fontSize)}px Oswald, "Barlow Condensed", system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const vpW = vpStr ? ctx.measureText(vpStr).width + 3 : 0;
      const iconW = isVp || isPort ? 12.5 : 0;
      const pw = tw + vpW + iconW + 13;
      const ph = fontSize + 6.5;

      const occKey = p.col !== undefined && p.row !== undefined ? hexKey(p.col, p.row) : '';
      const isOccupied = occKey !== '' && occupiedHexKeys.has(occKey);

      let px = sx - pw * 0.5;
      let py = sy + 9;
      if (isOccupied) {
        py = sy + estCounterH * 0.54 + 4;
        if (collides(px, py, pw, ph, 1)) {
          py = sy - estCounterH * 0.54 - ph - 4;
        }
      } else if (collides(px, py, pw, ph, 1)) {
        py = sy - ph - 9;
      }
      if (collides(px, py, pw, ph, 1) && z < 1.0) continue;

      // Strategic city dot on map
      ctx.fillStyle = isVp ? (isAllied ? '#2563EB' : '#DC2626') : '#F8FAFC';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(sx, sy, isVp ? 4.6 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // High-contrast dark translucent HOI4/UoC2 nameplate pill
      drawRoundedRectPath(ctx, px, py, pw, ph, 3);
      ctx.fillStyle = isAllied && isVp ? 'rgba(18, 36, 66, 0.90)' : 'rgba(13, 20, 30, 0.88)';
      ctx.fill();
      ctx.strokeStyle = isVp
        ? isAllied
          ? 'rgba(96, 165, 250, 0.85)'
          : 'rgba(234, 179, 8, 0.82)'
        : 'rgba(203, 213, 225, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      let curX = px + 6;
      const cyText = py + ph * 0.5 + 0.5;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      if (isVp) {
        ctx.fillStyle = isAllied ? '#93C5FD' : '#FACC15';
        ctx.font = `700 ${String(fontSize)}px sans-serif`;
        ctx.fillText('★', curX, cyText);
        curX += 11.5;
      } else if (isPort) {
        ctx.fillStyle = isPortActive ? '#4ADE80' : isAllied ? '#F87171' : '#7DD3FC';
        ctx.font = `700 ${String(fontSize - 1)}px sans-serif`;
        ctx.fillText('⚓', curX, cyText);
        curX += 11.5;
      }

      ctx.font = `700 ${String(fontSize)}px Oswald, "Barlow Condensed", system-ui, sans-serif`;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(label, curX, cyText);

      if (vpStr) {
        ctx.fillStyle = isAllied ? '#93C5FD' : '#FCA5A5';
        ctx.fillText(vpStr, curX + tw + 2, cyText);
      }

      reserve(px, py, pw, ph);
    } else if (p.tier === 2) {
      // Secondary City: Compact dark translucent nameplate pill
      const label = p.name.toUpperCase();
      const fontSize = z >= 1.3 ? 9.8 : 8.7;
      ctx.font = `600 ${String(fontSize)}px Oswald, "Barlow Condensed", system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const pw = tw + 10;
      const ph = fontSize + 5;
      let px = sx - pw * 0.5;
      let py = sy + 6.5;
      if (collides(px, py, pw, ph, 2)) py = sy - ph - 6.5;
      if (collides(px, py, pw, ph, 2)) continue;

      ctx.fillStyle = '#E2E8F0';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      drawRoundedRectPath(ctx, px, py, pw, ph, 2.5);
      ctx.fillStyle = 'rgba(17, 25, 36, 0.80)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      ctx.fillStyle = '#E2E8F0';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(label, px + pw * 0.5, py + ph * 0.5 + 0.5);
      reserve(px, py, pw, ph);
    } else if (p.tier === 3) {
      // Minor Cities & Towns: crisp white-rimmed dot + haloed legible label
      const label = p.name;
      const fontSize = z >= 1.45 ? 9.4 : 8.5;
      ctx.font = `600 ${String(fontSize)}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const pw = tw + 4;
      const ph = fontSize + 2.5;
      let px = sx + 5.5;
      let py = sy - ph * 0.5;
      if (collides(px, py, pw, ph, 3)) px = sx - pw - 5.5;
      if (collides(px, py, pw, ph, 3)) {
        px = sx - pw * 0.5;
        py = sy + 6;
      }
      if (collides(px, py, pw, ph, 3)) continue;

      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.9;
      ctx.strokeStyle = 'rgba(244, 241, 232, 0.88)';
      ctx.strokeText(label, px + 2, py + ph * 0.5);
      ctx.fillStyle = '#1E293B';
      ctx.fillText(label, px + 2, py + ph * 0.5);
      reserve(px, py, pw, ph);
    } else {
      // Tier 4 Historic Villages & Crossroads
      const label = p.name;
      const fontSize = 8.3;
      ctx.font = `500 ${String(fontSize)}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const pw = tw + 4;
      const ph = fontSize + 2;
      let px = sx + 4.5;
      let py = sy - ph * 0.5;
      if (collides(px, py, pw, ph, 3)) px = sx - pw - 4.5;
      if (collides(px, py, pw, ph, 3)) {
        px = sx - pw * 0.5;
        py = sy + 5;
      }
      if (collides(px, py, pw, ph, 3)) continue;

      ctx.fillStyle = '#334155';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(244, 241, 232, 0.82)';
      ctx.strokeText(label, px + 2, py + ph * 0.5);
      ctx.fillStyle = '#334155';
      ctx.fillText(label, px + 2, py + ph * 0.5);
      reserve(px, py, pw, ph);
    }
  }

  // Dynamic Mulberry Artificial Harbor badge (when built on a non-city landing hex)
  if (z >= 0.90) {
    for (let i = 0; i < hexes.length; i += 1) {
      const tile = hexes[i];
      const center = centers[i];
      if (tile === undefined || center === undefined) continue;
      if (tile.cityName !== undefined || tile.portCapacity <= 0) continue;
      const sx = center.x * z + camera.x;
      const sy = center.y * z + camera.y;
      if (sx < -60 || sx > vw + 60 || sy < -30 || sy > vh + 30) continue;
      const label = '⚓ MULBERRY';
      ctx.font = '700 8.5px Oswald, "Barlow Condensed", system-ui, sans-serif';
      const pw = ctx.measureText(label).width + 10;
      const ph = 14;
      const px = sx - pw * 0.5;
      let py = sy - estCounterH * 0.54 - ph - 3;
      if (collides(px, py, pw, ph, 1)) {
        py = sy + estCounterH * 0.54 + 3;
      }
      if (collides(px, py, pw, ph, 1)) continue;
      drawRoundedRectPath(ctx, px, py, pw, ph, 2.5);
      ctx.fillStyle = tile.portActive ? 'rgba(22, 68, 42, 0.88)' : 'rgba(110, 28, 28, 0.88)';
      ctx.fill();
      ctx.strokeStyle = tile.portActive ? '#4ADE80' : '#FCA5A5';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(label, px + pw * 0.5, py + ph * 0.5 + 0.5);
      reserve(px, py, pw, ph);
    }
  }

  ctx.restore();
}

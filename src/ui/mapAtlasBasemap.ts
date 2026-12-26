// Option 3 — Pure-Vector Classic GMT Boardgame Print Basemap & Live Retina Cartographic Renderer.
// Pure presentation layer for MapViewport.tsx (zero engine mutations, zero Math.random(), 100% offline, zero raster blur).

import {
  RAIL_CORRIDORS,
  ROAD_ONLY_CORRIDORS,
} from '../data/mapWesternFront.ts';
import type { HexTuple } from '../data/mapWesternFront.ts';
import {
  getHex,
  getNeighbors,
  isPassableTerrain,
} from '../engine/hexMath.ts';
import {
  MAP_COLS,
  MAP_HEX_COUNT,
} from '../engine/types.ts';
import type {
  HexCoord,
  HexTile,
  OverlordPlan,
} from '../engine/types.ts';
import { GMT_VECTOR_BASEMAP } from './gmtVectorBasemapData.ts';
import type { FlatVectorPolygon } from './gmtVectorBasemapData.ts';
import {
  HEX_SIZE,
  MAP_PADDING,
  getMapWorldBounds,
  hexToWorld,
} from './mapGeometry.ts';
import type { Point2D } from './mapGeometry.ts';

const SQRT3 = Math.sqrt(3);
const HALF_SQRT3 = SQRT3 / 2;

export interface Segment2D {
  readonly p1: Point2D;
  readonly p2: Point2D;
}

export interface PolylineChain {
  readonly pts: readonly Point2D[];
  readonly closed: boolean;
}

export interface SecondaryTownDef {
  readonly name: string;
  readonly col: number;
  readonly row: number;
  readonly neutral?: boolean;
}

interface RegionLabelDef {
  readonly text: string;
  readonly col: number;
  readonly row: number;
  readonly size: number;
  readonly neutral?: boolean;
}

interface SeaLabelDef {
  readonly text: string;
  readonly col: number;
  readonly row: number;
  readonly rot: number;
  readonly size: number;
}

interface RiverLabelDef {
  readonly text: string;
  readonly col: number;
  readonly row: number;
  readonly rot: number;
  readonly major?: boolean;
}

export interface AtlasVectorGeometry {
  readonly mainland: readonly Point2D[];
  readonly britain: readonly Point2D[];
  readonly denmark: readonly Point2D[];
  readonly islands: readonly (readonly Point2D[])[];
  readonly allLandPolys: readonly (readonly Point2D[])[];
  readonly neutralPolys: readonly (readonly Point2D[])[];
  readonly intlBorders: readonly (readonly Point2D[])[];
  readonly rivers: Readonly<Record<string, readonly Point2D[]>>;
  readonly biomes: {
    readonly bocage: readonly (readonly Point2D[])[];
    readonly forest: readonly (readonly Point2D[])[];
    readonly rough: readonly (readonly Point2D[])[];
    readonly polder: readonly (readonly Point2D[])[];
  };
}

// ---------------------------------------------------------------------------
// Pure Deterministic Geometry & Smoothing Helpers (DOM-free, unit-tested)
// ---------------------------------------------------------------------------

/**
 * Maps continuous (un-staggered) fractional (col, row) atlas coordinates into world pixels
 * aligned to the odd-q flat-top 30x38 hex coordinate system.
 */
export function geoToWorld(col: number, row: number, hexSize: number = HEX_SIZE): Point2D {
  const ox = MAP_PADDING + hexSize;
  const oy = MAP_PADDING + HALF_SQRT3 * hexSize;
  return {
    x: ox + col * 1.5 * hexSize,
    y: oy + (row + 0.25) * SQRT3 * hexSize,
  };
}

/**
 * Deterministic 2D hash returning [0, 1) for procedural cartographic micro-detail.
 */
export function deterministicHash2D(col: number, row: number, salt: number = 0): number {
  let n = Math.imul(col * 374761393 + row * 668265263 + salt * 1442695041, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  return (n % 10000) / 10000;
}

/**
 * Corner-cutting Chaikin polyline/polygon smoothing.
 */
export function chaikinSmooth(
  points: readonly Point2D[],
  iterations: number = 2,
  closed: boolean = false,
): Point2D[] {
  let cur: Point2D[] = points.map((p) => ({ x: p.x, y: p.y }));
  for (let it = 0; it < iterations; it += 1) {
    if (cur.length < 3) break;
    const next: Point2D[] = [];
    if (!closed) {
      const first = cur[0];
      if (first !== undefined) next.push(first);
    }
    const limit = closed ? cur.length : cur.length - 1;
    for (let i = 0; i < limit; i += 1) {
      const a = cur[i];
      const b = cur[(i + 1) % cur.length];
      if (a === undefined || b === undefined) continue;
      if (!closed && i === cur.length - 1) break;
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    if (!closed) {
      const last = cur[cur.length - 1];
      if (last !== undefined) next.push(last);
    }
    cur = next;
  }
  return cur;
}

/**
 * Chains unordered 2D edge segments (e.g., frontline hex edges) into continuous ordered polylines.
 */
export function chainEdgeSegments(segments: readonly Segment2D[]): PolylineChain[] {
  const ptKey = (p: Point2D): string => `${String(Math.round(p.x * 4))},${String(Math.round(p.y * 4))}`;
  interface MutableSeg {
    readonly p1: Point2D;
    readonly p2: Point2D;
    used: boolean;
  }
  const adj = new Map<string, MutableSeg[]>();
  const segs: MutableSeg[] = segments.map((s) => ({ p1: s.p1, p2: s.p2, used: false }));

  for (const seg of segs) {
    const k1 = ptKey(seg.p1);
    const k2 = ptKey(seg.p2);
    const l1 = adj.get(k1);
    if (l1 !== undefined) l1.push(seg);
    else adj.set(k1, [seg]);
    const l2 = adj.get(k2);
    if (l2 !== undefined) l2.push(seg);
    else adj.set(k2, [seg]);
  }

  const degreeOneKeys: string[] = [];
  for (const [k, list] of adj.entries()) {
    if (list.length === 1) degreeOneKeys.push(k);
  }
  const startKeys = [...degreeOneKeys, ...adj.keys()];
  const chains: PolylineChain[] = [];

  for (const startKey of startKeys) {
    const list = adj.get(startKey);
    if (list === undefined) continue;
    for (const first of list) {
      if (first.used) continue;
      first.used = true;
      const k1 = ptKey(first.p1);
      const pts: Point2D[] = k1 === startKey ? [first.p1, first.p2] : [first.p2, first.p1];
      let lastPt = pts[pts.length - 1];
      if (lastPt === undefined) continue;
      let curKey = ptKey(lastPt);

      while (true) {
        const candidates = adj.get(curKey);
        const nextSeg = candidates?.find((s) => !s.used);
        if (nextSeg === undefined) break;
        nextSeg.used = true;
        const nk1 = ptKey(nextSeg.p1);
        const nextPt = nk1 === curKey ? nextSeg.p2 : nextSeg.p1;
        pts.push(nextPt);
        lastPt = nextPt;
        curKey = ptKey(nextPt);
      }

      const firstPt = pts[0];
      const closed =
        pts.length > 3 &&
        firstPt !== undefined &&
        lastPt !== undefined &&
        ptKey(firstPt) === ptKey(lastPt);
      chains.push({ pts, closed });
    }
  }

  return chains;
}

/**
 * Returns a concise Option C editorial sector caption based on the center hex of the current viewport.
 */
export function getAtlasSectorCaption(centerHex: HexCoord, zoom: number): string {
  const scaleTag =
    zoom >= 1.65 ? '1:200K' : zoom >= 1.25 ? '1:300K' : zoom >= 0.95 ? '1:500K' : '1:1M';
  if (zoom < 0.9) {
    return `${scaleTag} · WESTERN FRONT`;
  }
  const { col, row } = centerHex;
  if (row <= 10 && col >= 13) return `${scaleTag} · BENELUX / RUHR`;
  if (row >= 10 && row <= 16 && col <= 11) return `${scaleTag} · NORMANDY`;
  if (row >= 15 && row <= 21 && col <= 7) return `${scaleTag} · BRITTANY`;
  if (row >= 11 && row <= 19 && col >= 19) return `${scaleTag} · ARDENNES / RHINE`;
  if (row >= 22 && col >= 15) return `${scaleTag} · RHÔNE / DRAGOON`;
  if (row >= 22 && col < 15) return `${scaleTag} · S. FRANCE`;
  return `${scaleTag} · N. FRANCE`;
}

// ---------------------------------------------------------------------------
// Calibrated Real-Coastline Western Europe Vector Data
// ---------------------------------------------------------------------------

function ptsFromGeo(
  pairs: readonly (readonly [number, number])[],
  smoothIter: number,
  closed: boolean,
  hexSize: number = HEX_SIZE,
): readonly Point2D[] {
  const raw = pairs.map(([c, r]) => geoToWorld(c, r, hexSize));
  return smoothIter > 0 ? chaikinSmooth(raw, smoothIter, closed) : raw;
}

const RAW_MAINLAND: readonly (readonly [number, number])[] = [
  // North Sea / Netherlands / Frisian coast -> east edge
  [30.8, 1.3], [27.0, 1.4], [25.6, 1.8], [24.7, 2.5], [23.6, 3.0],
  // IJsselmeer / North Holland peninsula
  [22.4, 3.4], [21.3, 3.6], [20.5, 4.1], [20.1, 4.9], [19.7, 5.8],
  // Rhine-Meuse-Scheldt delta & Walcheren indentation
  [19.2, 6.4], [19.8, 6.9], [19.0, 7.2], [18.3, 7.0],
  [18.8, 7.9], [18.0, 7.8], [17.4, 7.1],
  // Belgian & Pas-de-Calais coast (Ostend -> Dunkirk -> Calais -> Cap Gris-Nez -> Boulogne)
  [16.3, 7.2], [15.2, 7.3], [14.2, 7.5], [13.5, 7.9], [13.1, 8.6],
  // Somme Bay -> Dieppe -> Fecamp -> Le Havre
  [12.7, 9.4], [12.1, 9.8], [11.6, 10.6], [10.9, 11.2], [10.1, 11.7],
  // Baie de la Seine -> Sword/Juno/Gold/Omaha beaches -> Carentan estuary
  [10.4, 12.1], [9.7, 12.2], [9.1, 12.4], [8.4, 12.2], [7.8, 12.0],
  // Utah Beach -> Barfleur -> Cherbourg -> Cap de la Hague (Cotentin Peninsula)
  [7.6, 11.4], [7.5, 10.7], [6.8, 10.6], [6.2, 10.9], [6.1, 11.7], [6.0, 12.7], [6.1, 13.7],
  // Mont-Saint-Michel Bay -> Saint-Malo -> Northern Brittany
  [5.9, 14.4], [5.1, 14.5], [4.1, 14.6], [3.1, 14.9], [2.2, 15.2],
  // Finistere / Brest Rade -> Pointe du Raz
  [1.6, 15.6], [2.2, 16.0], [1.5, 16.5], [1.7, 17.3], [2.4, 18.0],
  // Southern Brittany -> Quiberon -> Loire mouth (St-Nazaire)
  [3.3, 18.7], [4.1, 19.3], [4.8, 19.8], [5.4, 20.4], [5.0, 20.9],
  // Vendee -> La Rochelle -> Gironde Estuary (Bordeaux)
  [5.5, 21.8], [5.9, 22.8], [6.1, 24.0], [6.5, 25.0], [7.1, 25.8], [6.5, 25.6],
  // Landes straight Atlantic beach -> Bayonne -> Basque corner
  [6.5, 27.0], [6.5, 28.5], [6.5, 30.2], [6.4, 31.6], [5.8, 32.8],
  // Cantabrian coast of Northern Spain
  [4.5, 33.1], [2.8, 33.4], [1.0, 33.6], [-0.8, 33.8],
  // Bottom of Spain
  [-0.8, 38.8], [13.9, 38.8],
  // Spanish Catalan coast -> Perpignan -> Gulf of Lion -> Marseille -> Toulon -> Nice
  [13.8, 36.6], [13.9, 34.8], [14.1, 33.6], [14.7, 32.8], [15.9, 32.2],
  [17.3, 32.0], [18.5, 32.3], [19.5, 32.8], [20.5, 33.2], [21.5, 32.7], [22.4, 32.4],
  // Italian Riviera / Liguria -> Tyrrhenian coast
  [23.1, 33.2], [23.3, 34.8], [23.4, 36.8], [23.6, 38.8],
  // East map edge back up to Denmark
  [30.8, 38.8],
];

const RAW_BRITAIN: readonly (readonly [number, number])[] = [
  [-0.8, -0.8], [13.6, -0.8], [13.4, 0.8], [12.9, 1.5], [13.5, 2.3], [13.2, 3.0],
  [12.3, 3.4], [11.2, 3.7], [10.2, 4.1], [9.2, 4.0], [8.3, 4.3],
  [7.1, 4.4], [6.0, 4.4], [5.0, 3.8], [3.8, 3.3], [2.5, 2.8],
  [1.3, 2.6], [0.9, 1.9], [1.1, 0.9], [0.6, -0.2],
];

const RAW_DENMARK: readonly (readonly [number, number])[] = [
  [26.8, -0.8], [30.8, -0.8], [30.8, 1.5], [27.3, 1.5], [26.8, 0.7],
];

const RAW_ISLANDS: readonly (readonly (readonly [number, number])[])[] = [
  [[8.7, 4.15], [9.25, 4.15], [9.1, 4.48], [8.65, 4.38]], // Isle of Wight
  [[5.2, 12.55], [5.6, 12.5], [5.55, 12.82], [5.18, 12.8]], // Jersey
  [[4.75, 11.65], [5.05, 11.62], [5.02, 11.9], [4.72, 11.88]], // Guernsey
  [[17.95, 6.55], [18.45, 6.42], [18.55, 6.82], [18.02, 6.88]], // Walcheren
  [[18.75, 5.95], [19.3, 5.88], [19.25, 6.28], [18.72, 6.25]], // Schouwen
  [[5.65, 23.25], [5.9, 23.3], [5.85, 23.85], [5.6, 23.72]], // Ile d'Oleron
];

const RAW_SWITZERLAND: readonly (readonly [number, number])[] = [
  [22.3, 22.9], [23.8, 22.7], [25.3, 22.9], [26.4, 23.7], [26.7, 25.2],
  [25.5, 25.8], [23.6, 25.8], [22.0, 25.3], [21.7, 24.0],
];

const RAW_SPAIN: readonly (readonly [number, number])[] = [
  [-0.8, 33.4], [6.0, 32.9], [8.5, 32.8], [11.2, 32.8], [13.9, 33.3], [14.2, 38.8], [-0.8, 38.8],
];

const RAW_ITALY: readonly (readonly [number, number])[] = [
  [22.1, 25.6], [24.2, 25.8], [26.6, 25.5], [30.8, 25.6], [30.8, 38.8], [23.3, 38.8],
  [23.1, 33.0], [22.1, 32.2], [21.8, 29.5], [21.7, 27.2],
];

const RAW_INTL_BORDERS: readonly (readonly (readonly [number, number])[])[] = [
  // France - Belgium
  [[15.7, 7.6], [16.5, 8.7], [17.4, 9.7], [18.5, 10.9], [19.8, 12.1], [20.9, 13.7], [21.7, 14.9]],
  // Belgium - Netherlands
  [[17.8, 7.4], [19.0, 7.7], [20.1, 8.2], [21.3, 9.2], [21.8, 10.5]],
  // Netherlands - Germany
  [[24.6, 2.6], [24.1, 4.1], [23.6, 5.7], [22.6, 6.8], [22.2, 8.4], [21.9, 10.5]],
  // Belgium / Luxembourg / France - Germany
  [[21.9, 10.5], [22.0, 12.2], [22.2, 13.8], [22.6, 15.6], [23.6, 17.5], [24.3, 19.3], [24.3, 21.5], [23.6, 22.7]],
  // France - Switzerland - Italy
  [[23.6, 22.7], [22.1, 23.1], [21.7, 24.4], [22.0, 25.7], [21.8, 27.6], [21.9, 29.9], [22.2, 32.3]],
  // France - Spain (Pyrenees)
  [[6.2, 32.7], [8.5, 32.7], [11.2, 32.7], [14.2, 33.2]],
];

const RAW_RIVERS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  rhine: [
    [19.4, 6.2], [20.4, 5.8], [21.5, 5.8], [22.6, 6.0], [23.3, 6.7], [24.2, 7.5],
    [24.5, 8.6], [24.6, 10.0], [24.4, 11.2], [24.6, 12.6], [24.5, 14.0], [24.7, 15.3],
    [24.5, 16.8], [24.6, 18.4], [24.5, 20.0], [24.4, 21.6], [24.2, 22.8],
  ],
  seine: [
    [10.2, 12.1], [10.9, 12.4], [11.4, 12.9], [12.1, 13.6], [12.7, 14.2], [13.2, 14.9],
    [13.9, 15.5], [14.7, 16.1], [15.5, 16.9], [16.4, 17.7],
  ],
  loire: [
    [5.2, 20.5], [6.2, 20.5], [7.4, 20.5], [8.7, 20.5], [9.9, 20.5], [11.0, 19.9],
    [12.3, 19.6], [13.5, 19.9], [14.7, 20.5], [15.6, 20.9],
  ],
  rhone: [
    [21.6, 24.3], [20.3, 24.6], [19.1, 24.7], [18.5, 25.4], [18.6, 26.8], [18.5, 28.4],
    [18.6, 30.0], [18.5, 31.4], [18.7, 32.3],
  ],
  meuse: [
    [20.5, 16.3], [20.6, 14.9], [20.5, 13.5], [20.6, 12.1], [20.5, 10.6],
    [20.6, 9.1], [20.6, 7.6], [21.0, 6.4],
  ],
  moselle: [
    [22.5, 19.3], [22.6, 17.8], [22.5, 16.2], [22.6, 14.7], [22.9, 13.3], [23.8, 12.7], [24.4, 12.8],
  ],
  // Secondary rivers & tributaries (ordered downstream/confluence -> upstream for natural tapering)
  scheldt: [[18.1, 7.2], [18.8, 7.9], [18.6, 8.8], [17.7, 9.8], [16.9, 10.9]],
  waal: [[19.9, 6.2], [21.3, 6.6], [22.7, 6.7], [23.3, 6.7]],
  vire: [[7.5, 11.95], [7.65, 12.6], [7.75, 13.3], [7.95, 14.1]],
  aure: [[8.1, 12.2], [8.5, 12.5], [8.85, 12.7]],
  orne: [[9.2, 12.2], [9.25, 13.0], [9.15, 13.9], [9.4, 14.7]],
  dives: [[9.65, 12.25], [9.75, 13.1], [9.85, 13.9], [10.1, 14.5]],
  touques: [[10.15, 12.15], [10.4, 12.9], [10.6, 13.7]],
  risle: [[10.55, 12.2], [10.95, 13.0], [11.15, 13.9]],
  selune: [[6.4, 14.2], [7.1, 14.4], [7.8, 14.7]],
  somme: [[12.2, 9.8], [13.4, 10.8], [14.8, 11.3]],
  oise: [[12.9, 14.4], [13.8, 13.5], [14.9, 12.7], [16.2, 12.2]],
  aisne: [[14.5, 13.2], [15.9, 13.3], [17.4, 13.6], [18.6, 14.2]],
  marne: [[13.6, 15.1], [15.2, 14.9], [17.0, 15.3], [18.5, 16.5]],
  yonne: [[14.5, 16.0], [15.0, 17.5], [15.4, 19.1], [16.0, 20.4]],
  lys: [[17.9, 8.7], [17.1, 9.0], [16.3, 9.5], [15.5, 9.9]],
  sambre: [[20.5, 11.3], [19.6, 11.5], [18.7, 11.8], [17.9, 12.2]],
  ourthe: [[20.7, 11.2], [21.0, 12.0], [21.3, 12.9], [21.7, 13.6]],
  roer: [[21.1, 8.8], [21.7, 9.4], [22.2, 10.2], [22.4, 11.1]],
  saar: [[23.0, 14.3], [23.4, 15.6], [23.4, 17.0], [23.6, 18.2]],
  ruhr: [[24.5, 8.5], [25.6, 8.4], [26.8, 8.6], [27.9, 9.0]],
  lippe: [[24.4, 7.6], [25.7, 7.5], [27.0, 7.7]],
  allier: [[15.3, 21.1], [15.2, 22.8], [15.0, 24.8], [15.3, 26.6], [15.8, 28.2]],
  isere: [[18.5, 27.0], [19.4, 26.8], [20.3, 26.4], [21.2, 25.8]],
  durance: [[18.5, 30.2], [19.5, 30.0], [20.5, 29.4], [21.3, 28.5]],
  garonne: [[6.8, 25.5], [7.8, 26.8], [9.3, 28.5], [11.0, 30.8], [11.5, 32.3]],
  dordogne: [[7.1, 25.4], [8.5, 25.6], [10.3, 25.9], [12.1, 26.2]],
  thames: [[12.6, 1.5], [10.8, 1.5], [9.2, 1.4], [7.8, 1.2]],
  saone: [[18.5, 25.2], [18.7, 23.2], [19.1, 21.2], [20.1, 19.5]],
  main: [[25.1, 15.4], [26.3, 15.3], [27.5, 15.9], [28.7, 15.6]],
  neckar: [[24.8, 17.5], [25.8, 18.2], [26.4, 19.5], [25.9, 20.8]],
  weser: [[26.1, 2.5], [26.3, 4.1], [26.6, 6.2], [27.1, 8.6], [27.3, 10.6]],
};

const MINOR_TRIBUTARIES = new Set<string>([
  'scheldt', 'waal', 'vire', 'aure', 'orne', 'dives', 'touques', 'risle', 'selune',
  'somme', 'oise', 'aisne', 'marne', 'yonne', 'lys', 'sambre', 'ourthe', 'roer',
  'saar', 'ruhr', 'lippe', 'allier', 'isere', 'durance', 'garonne', 'dordogne',
  'thames', 'saone', 'main', 'neckar', 'weser',
]);

const RAW_BIOMES = {
  bocage: [
    [[6.2, 11.6], [8.2, 12.1], [9.8, 12.8], [10.6, 14.5], [9.2, 16.5], [8.5, 19.4], [4.3, 19.5], [2.3, 17.5], [2.4, 15.3], [5.8, 14.6]],
  ],
  forest: [
    [[19.6, 11.6], [21.8, 11.5], [22.6, 13.6], [22.1, 15.4], [19.9, 14.9], [19.4, 13.3]], // Ardennes
    [[21.7, 17.6], [23.6, 17.7], [23.8, 22.4], [22.1, 22.4], [21.6, 19.9]], // Vosges
    [[24.6, 19.5], [26.7, 19.6], [27.1, 22.5], [24.7, 22.4]], // Black Forest
  ],
  rough: [
    [[11.8, 22.7], [17.8, 22.6], [18.1, 29.5], [11.9, 29.5]], // Massif Central
    [[24.7, 12.7], [25.6, 12.8], [25.6, 15.6], [24.6, 15.4]], // Eifel / Taunus
    [[6.2, 31.6], [13.8, 31.7], [13.8, 32.9], [6.1, 32.8]], // Pyrenees
    [[19.7, 25.6], [22.2, 25.6], [22.3, 31.8], [20.7, 31.6], [19.7, 29.2]], // Western Alps
  ],
  polder: [
    [[20.4, 3.8], [24.5, 3.8], [24.1, 5.3], [21.8, 6.7], [19.9, 8.4], [15.2, 7.9], [15.2, 6.9], [19.6, 6.1]],
  ],
} as const;

export const SECONDARY_TOWNS: readonly SecondaryTownDef[] = [
  { name: 'Carentan', col: 7.45, row: 12.15 },
  { name: 'Saint-Lô', col: 7.65, row: 13.05 },
  { name: 'Bayeux', col: 8.65, row: 12.55 },
  { name: 'Falaise', col: 9.2, row: 14.1 },
  { name: 'Avranches', col: 6.7, row: 14.3 },
  { name: 'St-Malo', col: 5.5, row: 14.7 },
  { name: 'Rennes', col: 5.8, row: 16.7 },
  { name: 'Nantes', col: 6.1, row: 19.8 },
  { name: 'Le Havre', col: 10.2, row: 11.9 },
  { name: 'Rouen', col: 11.4, row: 12.9 },
  { name: 'Dieppe', col: 12.0, row: 10.6 },
  { name: 'Amiens', col: 13.4, row: 11.2 },
  { name: 'Lille', col: 16.5, row: 9.3 },
  { name: 'Dunkirk', col: 15.6, row: 7.5 },
  { name: 'Reims', col: 17.2, row: 14.2 },
  { name: 'Verdun', col: 20.1, row: 15.1 },
  { name: 'Nancy', col: 21.8, row: 17.8 },
  { name: 'Strasbourg', col: 24.1, row: 19.1 },
  { name: 'Colmar', col: 23.6, row: 20.9 },
  { name: 'Belfort', col: 22.3, row: 22.2 },
  { name: 'Dijon', col: 18.6, row: 20.6 },
  { name: 'Orléans', col: 12.5, row: 18.7 },
  { name: 'Tours', col: 9.8, row: 20.3 },
  { name: 'Le Mans', col: 9.5, row: 17.2 },
  { name: 'Limoges', col: 11.6, row: 24.4 },
  { name: 'Clermont', col: 14.8, row: 25.4 },
  { name: 'Avignon', col: 18.3, row: 30.1 },
  { name: 'Nice', col: 22.0, row: 32.1 },
  { name: 'Liège', col: 20.7, row: 11.1 },
  { name: 'Luxembourg', col: 21.6, row: 14.6 },
  { name: 'Eindhoven', col: 20.5, row: 7.6 },
  { name: 'Nijmegen', col: 21.4, row: 6.9 },
  { name: 'Rotterdam', col: 19.6, row: 6.1 },
  { name: 'Bremen', col: 26.2, row: 3.8 },
  { name: 'Münster', col: 25.4, row: 6.3 },
  { name: 'Koblenz', col: 24.2, row: 13.4 },
  { name: 'Remagen', col: 24.15, row: 12.2 },
  { name: 'Mainz', col: 25.1, row: 15.4 },
  { name: 'Karlsruhe', col: 24.9, row: 18.7 },
  { name: 'Freiburg', col: 24.7, row: 21.6 },
  { name: 'Ulm', col: 27.1, row: 22.0 },
  { name: 'Nuremberg', col: 28.4, row: 18.6 },
  // Southern England staging ports
  { name: 'Portsmouth', col: 9.2, row: 3.6, neutral: true },
  { name: 'Plymouth', col: 4.5, row: 3.1, neutral: true },
  { name: 'Dover', col: 12.6, row: 2.7, neutral: true },
  { name: 'London', col: 10.6, row: 1.4, neutral: true },
];

const REGION_LABELS: readonly RegionLabelDef[] = [
  { text: 'GREAT BRITAIN', col: 7.2, row: 1.5, size: 13, neutral: true },
  { text: 'NORMANDY', col: 8.6, row: 13.7, size: 11 },
  { text: 'BRITTANY', col: 4.3, row: 17.4, size: 10 },
  { text: 'FLANDERS', col: 16.5, row: 8.6, size: 9.5 },
  { text: 'NETHERLANDS', col: 21.8, row: 5.0, size: 9.5 },
  { text: 'ARDENNES', col: 20.6, row: 12.8, size: 10 },
  { text: 'LORRAINE', col: 20.7, row: 16.8, size: 10 },
  { text: 'ALSACE', col: 23.6, row: 20.1, size: 9 },
  { text: 'CHAMPAGNE', col: 16.8, row: 16.2, size: 10 },
  { text: 'BURGUNDY', col: 17.5, row: 21.4, size: 10 },
  { text: 'MASSIF CENTRAL', col: 14.8, row: 26.8, size: 11 },
  { text: 'AQUITAINE', col: 9.2, row: 27.6, size: 10.5 },
  { text: 'PROVENCE', col: 20.5, row: 30.8, size: 9.5 },
  { text: 'PYRENEES', col: 10.2, row: 32.2, size: 9.5 },
  { text: 'WESTPHALIA', col: 27.0, row: 6.8, size: 10 },
  { text: 'RHINELAND', col: 23.4, row: 14.1, size: 9.5 },
  { text: 'BAVARIA', col: 28.0, row: 21.5, size: 10.5 },
  { text: 'BLACK FOREST', col: 25.5, row: 21.2, size: 8.5 },
  { text: 'SWITZERLAND', col: 24.4, row: 24.6, size: 10, neutral: true },
  { text: 'SPAIN', col: 6.5, row: 35.2, size: 13, neutral: true },
  { text: 'ITALY', col: 26.5, row: 31.0, size: 13, neutral: true },
];

const SEA_LABELS: readonly SeaLabelDef[] = [
  { text: 'ENGLISH CHANNEL', col: 8.8, row: 7.8, rot: -0.18, size: 12 },
  { text: 'BAIE DE LA SEINE', col: 8.8, row: 10.9, rot: 0, size: 8.5 },
  { text: 'STRAIT OF DOVER', col: 13.7, row: 5.7, rot: -0.52, size: 8.5 },
  { text: 'NORTH SEA', col: 17.0, row: 2.5, rot: 0, size: 13 },
  { text: 'BAY OF BISCAY', col: 2.6, row: 24.8, rot: 0.12, size: 12 },
  { text: 'MEDITERRANEAN SEA', col: 18.0, row: 35.4, rot: 0, size: 11 },
];

const RIVER_LABELS: readonly RiverLabelDef[] = [
  { text: 'RHINE', col: 24.95, row: 17.4, rot: 1.54, major: true },
  { text: 'RHINE', col: 24.95, row: 10.2, rot: 1.54, major: true },
  { text: 'SEINE', col: 11.7, row: 13.7, rot: 0.72 },
  { text: 'LOIRE', col: 8.6, row: 20.85, rot: 0.02 },
  { text: 'RHÔNE', col: 18.2, row: 28.4, rot: 1.54 },
  { text: 'MEUSE', col: 20.15, row: 11.7, rot: -1.52 },
  { text: 'MOSELLE', col: 22.9, row: 17.4, rot: -1.45 },
  { text: 'SCHELDT', col: 17.65, row: 9.7, rot: -0.92 },
  { text: 'SAÔNE', col: 18.95, row: 22.6, rot: 1.45 },
  { text: 'GARONNE', col: 8.6, row: 27.6, rot: 0.85 },
];

// Smaller historic European market towns & staging centers (zoom-gated >= 1.25x, subordinate to major/secondary cities)
export const MARKET_TOWNS: readonly SecondaryTownDef[] = [
  // Benelux
  { name: 'Bruges', col: 16.9, row: 7.9 },
  { name: 'Ghent', col: 17.8, row: 8.4 },
  { name: 'Mons', col: 18.0, row: 10.7 },
  { name: 'Charleroi', col: 18.9, row: 11.1 },
  { name: 'Namur', col: 19.7, row: 11.2 },
  { name: 'Louvain', col: 19.6, row: 9.8 },
  { name: 'Maastricht', col: 21.1, row: 10.3 },
  { name: 'Venlo', col: 21.7, row: 8.5 },
  { name: 'Tilburg', col: 20.1, row: 7.3 },
  { name: 'Breda', col: 19.5, row: 7.2 },
  { name: 'Utrecht', col: 20.7, row: 5.5 },
  { name: 'Zwolle', col: 22.4, row: 4.9 },
  { name: 'Groningen', col: 23.4, row: 3.4 },
  { name: 'Enschede', col: 23.4, row: 6.2 },
  // Northern & Central France
  { name: 'Arras', col: 15.1, row: 10.3 },
  { name: 'Cambrai', col: 16.1, row: 10.6 },
  { name: 'St-Quentin', col: 16.1, row: 11.7 },
  { name: 'Soissons', col: 15.8, row: 13.4 },
  { name: 'Compiègne', col: 14.8, row: 13.2 },
  { name: 'Beauvais', col: 13.5, row: 12.8 },
  { name: 'Évreux', col: 11.3, row: 14.2 },
  { name: 'Chartres', col: 12.1, row: 16.2 },
  { name: 'Alençon', col: 9.5, row: 15.6 },
  { name: 'Laval', col: 7.7, row: 16.9 },
  { name: 'Angers', col: 8.1, row: 19.1 },
  { name: 'Poitiers', col: 9.7, row: 22.4 },
  { name: 'Bourges', col: 13.8, row: 20.9 },
  { name: 'Nevers', col: 15.5, row: 21.0 },
  { name: 'Auxerre', col: 15.9, row: 18.6 },
  { name: 'Troyes', col: 16.9, row: 17.2 },
  { name: 'Châlons', col: 17.8, row: 15.3 },
  { name: 'Bar-le-Duc', col: 19.5, row: 16.4 },
  { name: 'Épinal', col: 22.0, row: 19.6 },
  { name: 'Besançon', col: 20.9, row: 21.6 },
  { name: 'Mâcon', col: 18.4, row: 23.3 },
  { name: 'Moulins', col: 15.4, row: 22.9 },
  { name: 'Roanne', col: 16.8, row: 24.2 },
  { name: 'Châteauroux', col: 12.1, row: 21.9 },
  { name: 'La Rochelle', col: 6.4, row: 23.0 },
  { name: 'Angoulême', col: 9.2, row: 24.9 },
  { name: 'Périgueux', col: 10.3, row: 26.2 },
  { name: 'Brive', col: 11.9, row: 26.9 },
  // Southern France
  { name: 'St-Étienne', col: 17.4, row: 26.2 },
  { name: 'Valence', col: 18.5, row: 27.6 },
  { name: 'Grenoble', col: 20.2, row: 26.7 },
  { name: 'Chambéry', col: 20.5, row: 25.5 },
  { name: 'Gap', col: 20.9, row: 28.8 },
  { name: 'Nîmes', col: 17.5, row: 30.8 },
  { name: 'Montpellier', col: 16.4, row: 31.3 },
  { name: 'Toulouse', col: 11.7, row: 30.8 },
  { name: 'Pau', col: 8.3, row: 31.4 },
  { name: 'Bayonne', col: 6.5, row: 31.2 },
  { name: 'Perpignan', col: 14.7, row: 32.9 },
  // Germany
  { name: 'Dortmund', col: 25.2, row: 8.2 },
  { name: 'Düsseldorf', col: 23.9, row: 8.9 },
  { name: 'Bonn', col: 24.2, row: 11.4 },
  { name: 'Trier', col: 22.8, row: 14.3 },
  { name: 'Kaiserslautern', col: 24.1, row: 16.6 },
  { name: 'Mannheim', col: 25.2, row: 16.9 },
  { name: 'Heidelberg', col: 25.6, row: 17.4 },
  { name: 'Heilbronn', col: 26.3, row: 18.6 },
  { name: 'Würzburg', col: 27.2, row: 16.6 },
  { name: 'Paderborn', col: 26.6, row: 7.7 },
  { name: 'Kassel', col: 27.3, row: 9.8 },
  { name: 'Osnabrück', col: 25.6, row: 5.5 },
  { name: 'Hanover', col: 27.7, row: 5.7 },
  { name: 'Hamburg', col: 28.1, row: 2.8 },
  { name: 'Augsburg', col: 28.3, row: 22.2 },
  { name: 'Regensburg', col: 29.4, row: 20.3 },
  // Neutral Borderlands (Britain, Switzerland, Italy, Spain)
  { name: 'Southampton', col: 8.6, row: 3.3, neutral: true },
  { name: 'Bristol', col: 6.2, row: 2.0, neutral: true },
  { name: 'Exeter', col: 5.4, row: 2.9, neutral: true },
  { name: 'Oxford', col: 8.6, row: 1.3, neutral: true },
  { name: 'Brighton', col: 10.6, row: 3.5, neutral: true },
  { name: 'Canterbury', col: 12.1, row: 2.4, neutral: true },
  { name: 'Geneva', col: 21.5, row: 24.3, neutral: true },
  { name: 'Basel', col: 23.7, row: 22.5, neutral: true },
  { name: 'Bern', col: 23.4, row: 24.0, neutral: true },
  { name: 'Zurich', col: 25.1, row: 23.4, neutral: true },
  { name: 'Turin', col: 23.2, row: 28.9, neutral: true },
  { name: 'Milan', col: 25.8, row: 28.3, neutral: true },
  { name: 'Genoa', col: 24.9, row: 31.1, neutral: true },
  { name: 'Bilbao', col: 4.2, row: 33.4, neutral: true },
  { name: 'Zaragoza', col: 7.5, row: 35.8, neutral: true },
];

const DDAY_BEACH_LABELS: readonly { readonly text: string; readonly col: number; readonly row: number }[] = [
  { text: 'UTAH', col: 7.78, row: 11.45 },
  { text: 'OMAHA', col: 8.38, row: 11.68 },
  { text: 'GOLD', col: 8.92, row: 11.78 },
  { text: 'JUNO', col: 9.32, row: 11.86 },
  { text: 'SWORD', col: 9.62, row: 11.96 },
];

// Iconic European Lakes (drawn with crisp GMT water fill & dark ink shoreline)
const RAW_LAKES: readonly (readonly (readonly [number, number])[])[] = [
  // Lake Geneva (Lac Leman)
  [[21.55, 24.3], [21.95, 24.05], [22.55, 24.05], [22.85, 24.25], [22.45, 24.38], [21.8, 24.4]],
  // Lake Constance (Bodensee)
  [[25.85, 22.65], [26.35, 22.72], [26.75, 22.98], [26.45, 23.15], [25.95, 22.92]],
  // Lake Neuchatel
  [[22.15, 23.55], [22.5, 23.35], [22.6, 23.48], [22.25, 23.7]],
  // Etang de Berre (near Marseille)
  [[18.75, 32.0], [19.05, 31.95], [19.1, 32.22], [18.8, 32.25]],
  // Bassin d'Arcachon (near Bordeaux)
  [[6.45, 26.6], [6.78, 26.55], [6.82, 26.85], [6.48, 26.88]],
];

// Historic European Navigational Canals (visually distinct thin teal-blue dashed-lock linework)
const RAW_CANALS: readonly (readonly (readonly [number, number])[])[] = [
  // Albert Canal (Antwerp -> Liege)
  [[18.9, 8.2], [19.7, 8.8], [20.5, 9.6], [20.7, 11.1]],
  // Canal de l'Escaut / Ghent-Bruges-Ostend
  [[16.5, 7.6], [17.1, 7.9], [17.8, 8.4], [18.8, 8.2]],
  // Canal du Nord / Saint-Quentin
  [[16.1, 10.6], [16.1, 11.7], [15.8, 12.8], [15.0, 13.4]],
  // Rhine-Marne Canal (Nancy -> Strasbourg)
  [[21.8, 17.8], [22.8, 18.2], [23.6, 18.6], [24.1, 19.1]],
  // Canal de Bourgogne (Yonne -> Dijon -> Saone)
  [[16.0, 18.6], [17.3, 19.6], [18.6, 20.6], [19.1, 21.1]],
  // Canal du Midi (Toulouse -> Mediterranean)
  [[11.7, 30.8], [13.5, 31.5], [15.4, 31.6]],
  // Mittelland Canal (Weser -> Rhine/Ems)
  [[24.5, 6.4], [25.6, 5.6], [26.8, 5.6], [27.9, 5.7]],
];

// Soft borderless alluvial river-valley meadow washes (eliminates flat monochrome cream plains)
const RAW_VALLEY_WASHES: readonly { readonly color: string; readonly width: number; readonly pts: readonly (readonly [number, number])[] }[] = [
  { color: 'rgba(196, 214, 162, 0.22)', width: 52, pts: [[10.4, 12.2], [12.0, 13.5], [13.6, 15.1], [15.6, 16.8]] }, // Seine Basin
  { color: 'rgba(198, 216, 166, 0.22)', width: 56, pts: [[5.8, 20.3], [8.5, 20.3], [11.5, 19.7], [14.5, 20.3]] },    // Loire Valley
  { color: 'rgba(194, 212, 162, 0.21)', width: 48, pts: [[19.1, 20.5], [18.7, 23.5], [18.5, 27.5], [18.6, 31.5]] }, // Saone-Rhone Corridor
  { color: 'rgba(194, 214, 168, 0.24)', width: 58, pts: [[16.2, 8.2], [18.4, 8.2], [20.5, 7.6], [22.8, 6.6]] },     // Flanders & Brabant Lowlands
  { color: 'rgba(196, 212, 166, 0.22)', width: 54, pts: [[24.3, 7.0], [24.5, 11.5], [24.6, 16.5], [24.4, 21.5]] },  // Rhine Rift Valley
  { color: 'rgba(198, 214, 164, 0.2)', width: 52, pts: [[7.4, 26.2], [9.2, 28.4], [11.4, 30.6]] },                  // Garonne / Aquitaine
  { color: 'rgba(222, 206, 168, 0.2)', width: 64, pts: [[15.6, 14.6], [17.8, 15.6], [19.8, 16.8], [21.5, 18.2]] },  // Champagne & Lorraine Chalk
  { color: 'rgba(220, 204, 168, 0.19)', width: 62, pts: [[26.2, 6.2], [27.4, 9.2], [27.8, 15.5], [28.2, 21.2]] },   // Westphalia & Bavaria Uplands
];

// Subtle maritime depth bathymetry contours (English Channel, North Sea, Bay of Biscay, Gulf of Lion)
const RAW_BATHYMETRY: readonly (readonly (readonly [number, number])[])[] = [
  [[1.5, 6.2], [4.8, 6.9], [8.5, 7.2], [11.8, 6.6], [14.6, 5.2], [16.5, 3.8]],
  [[1.2, 9.4], [4.2, 9.8], [7.6, 9.6], [10.8, 9.2], [13.2, 7.6]],
  [[15.8, 1.2], [17.8, 2.2], [20.2, 2.4], [22.8, 1.9], [25.2, 1.0]],
  [[0.8, 19.6], [2.4, 22.0], [3.6, 25.4], [4.0, 29.2], [3.2, 32.0]],
  [[15.2, 34.4], [17.4, 33.8], [19.8, 34.2], [21.8, 34.0]],
];

// Subtle hairline regional country links (visually subordinate to bold cased gameplay supply highways)
const RAW_RURAL_LANES: readonly (readonly (readonly [number, number])[])[] = [
  [[16.5, 9.3], [17.8, 8.4], [18.9, 8.2], [20.5, 7.6], [21.7, 8.5]],
  [[15.1, 10.3], [16.1, 11.7], [17.2, 14.2], [19.5, 16.4], [21.8, 17.8]],
  [[11.4, 12.9], [13.5, 12.8], [14.8, 13.2], [15.8, 13.4], [17.2, 14.2]],
  [[9.5, 15.6], [11.3, 14.2], [12.1, 16.2], [12.5, 18.7], [15.9, 18.6], [18.6, 20.6]],
  [[6.1, 19.8], [8.1, 19.1], [9.8, 20.3], [13.8, 20.9], [15.5, 21.0], [18.4, 23.3]],
  [[9.7, 22.4], [11.6, 24.4], [14.8, 25.4], [17.4, 26.2], [18.4, 25.1]],
  [[6.4, 23.0], [9.2, 24.9], [10.3, 26.2], [11.9, 26.9], [11.7, 30.8]],
  [[25.4, 6.3], [26.6, 7.7], [27.3, 9.8], [27.2, 16.6], [28.4, 18.6], [28.3, 22.2]],
];

const CHANNEL_SUPPLY_LANES: Readonly<
  Record<OverlordPlan['landingSite'], readonly (readonly [number, number])[]>
> = {
  normandy: [[9.2, 3.8], [8.8, 6.5], [8.5, 9.6], [8.6, 11.7]],
  pas_de_calais: [[12.6, 3.0], [13.2, 5.0], [13.7, 6.8], [13.9, 7.6]],
  brittany: [[4.5, 3.3], [3.6, 8.2], [2.8, 13.5], [3.4, 18.3]],
  flanders: [[12.6, 3.0], [14.3, 4.4], [15.9, 5.9], [16.8, 6.9]],
};

const DRAGOON_SUPPLY_LANE: readonly (readonly [number, number])[] = [
  [18.8, 36.8], [19.1, 35.2], [19.3, 33.7], [19.4, 33.0],
];

export function buildAtlasVectorGeometry(hexSize: number = HEX_SIZE): AtlasVectorGeometry {
  const mainland = ptsFromGeo(RAW_MAINLAND, 2, true, hexSize);
  const britain = ptsFromGeo(RAW_BRITAIN, 2, true, hexSize);
  const denmark = ptsFromGeo(RAW_DENMARK, 1, true, hexSize);
  const islands = RAW_ISLANDS.map((p) => ptsFromGeo(p, 1, true, hexSize));
  const allLandPolys = [mainland, britain, denmark, ...islands];
  const neutralPolys = [
    britain,
    denmark,
    ptsFromGeo(RAW_SWITZERLAND, 2, true, hexSize),
    ptsFromGeo(RAW_SPAIN, 1, true, hexSize),
    ptsFromGeo(RAW_ITALY, 2, true, hexSize),
  ];
  const intlBorders = RAW_INTL_BORDERS.map((b) => ptsFromGeo(b, 2, false, hexSize));
  const rivers: Record<string, readonly Point2D[]> = {};
  for (const [name, pts] of Object.entries(RAW_RIVERS)) {
    rivers[name] = ptsFromGeo(pts, 2, false, hexSize);
  }
  const biomes = {
    bocage: RAW_BIOMES.bocage.map((p) => ptsFromGeo(p, 2, true, hexSize)),
    forest: RAW_BIOMES.forest.map((p) => ptsFromGeo(p, 2, true, hexSize)),
    rough: RAW_BIOMES.rough.map((p) => ptsFromGeo(p, 2, true, hexSize)),
    polder: RAW_BIOMES.polder.map((p) => ptsFromGeo(p, 2, true, hexSize)),
  };

  return {
    mainland,
    britain,
    denmark,
    islands,
    allLandPolys,
    neutralPolys,
    intlBorders,
    rivers,
    biomes,
  };
}

// ---------------------------------------------------------------------------
// Ordered Corridor Polylines (Eliminates Hex-Triangulation Road Spiderwebs)
// ---------------------------------------------------------------------------

function findShortestPassablePath(
  hexes: readonly HexTile[],
  start: HexTuple,
  end: HexTuple,
): HexCoord[] {
  const startIdx = start[1] * MAP_COLS + start[0];
  const endIdx = end[1] * MAP_COLS + end[0];
  if (startIdx === endIdx) {
    return [{ col: start[0], row: start[1] }];
  }
  const visited = new Uint8Array(MAP_HEX_COUNT);
  const parent = new Int32Array(MAP_HEX_COUNT).fill(-1);
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;

  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head];
    if (cur === undefined) break;
    if (cur === endIdx) break;
    const curRow = Math.floor(cur / MAP_COLS);
    const curCol = cur - curRow * MAP_COLS;
    for (const { coord: nb } of getNeighbors({ col: curCol, row: curRow })) {
      const nIdx = nb.row * MAP_COLS + nb.col;
      if (visited[nIdx] === 1) continue;
      const nTile = getHex(hexes, nb.col, nb.row);
      if (nTile === undefined || !isPassableTerrain(nTile.terrain)) continue;
      visited[nIdx] = 1;
      parent[nIdx] = cur;
      queue.push(nIdx);
    }
  }

  if (parent[endIdx] === -1) {
    return [{ col: start[0], row: start[1] }, { col: end[0], row: end[1] }];
  }

  const reversed: HexCoord[] = [];
  let trace = endIdx;
  while (trace !== -1) {
    const row = Math.floor(trace / MAP_COLS);
    const col = trace - row * MAP_COLS;
    reversed.push({ col, row });
    trace = parent[trace] ?? -1;
  }
  return reversed.reverse();
}

export function buildOrderedCorridorPolylines(
  hexes: readonly HexTile[],
  corridors: readonly (readonly HexTuple[])[],
  hexSize: number = HEX_SIZE,
): readonly (readonly Point2D[])[] {
  const out: (readonly Point2D[])[] = [];
  for (const waypoints of corridors) {
    const pts: Point2D[] = [];
    for (let i = 0; i < waypoints.length - 1; i += 1) {
      const from = waypoints[i];
      const to = waypoints[i + 1];
      if (from === undefined || to === undefined) continue;
      const seg = findShortestPassablePath(hexes, from, to);
      for (let j = i === 0 ? 0 : 1; j < seg.length; j += 1) {
        const coord = seg[j];
        if (coord !== undefined) {
          pts.push(hexToWorld(coord, hexSize));
        }
      }
    }
    if (pts.length >= 2) {
      out.push(chaikinSmooth(pts, 1, false));
    }
  }
  return out;
}

export interface CanonicalTransportPolylines {
  readonly roadPolylines: readonly (readonly Point2D[])[];
  readonly railPolylines: readonly (readonly Point2D[])[];
}

export function buildCanonicalTransportPolylines(
  hexes: readonly HexTile[],
  hexSize: number = HEX_SIZE,
): CanonicalTransportPolylines {
  return {
    roadPolylines: buildOrderedCorridorPolylines(hexes, ROAD_ONLY_CORRIDORS, hexSize),
    railPolylines: buildOrderedCorridorPolylines(hexes, RAIL_CORRIDORS, hexSize),
  };
}

// ---------------------------------------------------------------------------
// Canvas Rendering & Live Retina Cartographic Overlay
// ---------------------------------------------------------------------------

function tracePolyPath(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point2D[],
  closed: boolean,
): void {
  const first = pts[0];
  if (first === undefined) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < pts.length; i += 1) {
    const pt = pts[i];
    if (pt !== undefined) ctx.lineTo(pt.x, pt.y);
  }
  if (closed) ctx.closePath();
}

let cachedLandPath: Path2D | null = null;

function appendSmoothFlatPolyToPath2D(path: Path2D, coords: FlatVectorPolygon): void {
  const n = Math.floor(coords.length / 2);
  if (n < 3) return;
  const lastX = coords[(n - 1) * 2] ?? 0;
  const lastY = coords[(n - 1) * 2 + 1] ?? 0;
  const firstX = coords[0] ?? 0;
  const firstY = coords[1] ?? 0;
  path.moveTo((lastX + firstX) * 0.5, (lastY + firstY) * 0.5);
  for (let i = 0; i < n; i += 1) {
    const cx = coords[i * 2] ?? 0;
    const cy = coords[i * 2 + 1] ?? 0;
    const ni = (i + 1) % n;
    const nx = coords[ni * 2] ?? 0;
    const ny = coords[ni * 2 + 1] ?? 0;
    path.quadraticCurveTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
  }
  path.closePath();
}

function getGmtLandPath(): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  if (cachedLandPath === null) {
    const p = new Path2D();
    for (const poly of GMT_VECTOR_BASEMAP.land) {
      appendSmoothFlatPolyToPath2D(p, poly);
    }
    cachedLandPath = p;
  }
  return cachedLandPath;
}

/**
 * Clips the active Canvas 2D context strictly inside the high-precision Western Europe landmasses & islands
 * so dynamic hex overlays (Allied tint, Supply, Air/Recon) never spill awkwardly into the sea.
 */
export function clipToAtlasLandmass(
  ctx: CanvasRenderingContext2D,
  atlasGeo: AtlasVectorGeometry,
): void {
  const landPath = getGmtLandPath();
  if (landPath !== null) {
    ctx.clip(landPath, 'evenodd');
    return;
  }
  ctx.beginPath();
  for (const poly of atlasGeo.allLandPolys) {
    const first = poly[0];
    if (first === undefined) continue;
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < poly.length; i += 1) {
      const pt = poly[i];
      if (pt !== undefined) ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
  }
  ctx.clip();
}

function drawCrossTiedRailSpline(ctx: CanvasRenderingContext2D, pts: readonly Point2D[]): void {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Pale parchment casing for contrast over terrain
  ctx.strokeStyle = 'rgba(248, 244, 234, 0.8)';
  ctx.lineWidth = 2.9;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();

  // Main railway track
  ctx.strokeStyle = 'rgba(46, 44, 40, 0.78)';
  ctx.lineWidth = 1.2;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();

  // Miniature perpendicular railroad cross-ties every 9px
  ctx.strokeStyle = 'rgba(46, 44, 40, 0.6)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  let accum = 4.5;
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
    let d = accum;
    while (d < len) {
      const px = a.x + (dx / len) * d;
      const py = a.y + (dy / len) * d;
      ctx.moveTo(px - nx * 2.4, py - ny * 2.4);
      ctx.lineTo(px + nx * 2.4, py + ny * 2.4);
      d += 9.0;
    }
    accum = d - len;
  }
  ctx.stroke();
  ctx.restore();
}

function drawCasedRoadSpline(ctx: CanvasRenderingContext2D, pts: readonly Point2D[]): void {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(136, 110, 74, 0.44)';
  ctx.lineWidth = 1.85;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(250, 245, 232, 0.88)';
  ctx.lineWidth = 0.8;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();
  ctx.restore();
}

function drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(44, 68, 86, 0.48)';
  ctx.fillStyle = 'rgba(44, 68, 86, 0.44)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.rotate((Math.PI / 2) * i);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.16, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(-r * 0.16, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  ctx.font = '700 9px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, -r - 4);
  ctx.restore();
}

/**
 * Draws the live sea-lane shipping arrow from southern England to the active Overlord beachhead
 * (and optional Mediterranean Dragoon lane if Marseille/Toulon are Allied-held).
 */
export function drawAlliedSeaSupplyLanes(
  ctx: CanvasRenderingContext2D,
  landingSite: OverlordPlan['landingSite'],
  dragoonLanded: boolean,
  hexSize: number = HEX_SIZE,
): void {
  const drawLane = (rawPts: readonly (readonly [number, number])[]) => {
    const pts = ptsFromGeo(rawPts, 2, false, hexSize);
    if (pts.length < 2) return;
    const tip = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    if (tip === undefined || prev === undefined) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(28, 53, 94, 0.36)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    tracePolyPath(ctx, pts, false);
    ctx.stroke();
    ctx.setLineDash([]);

    const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    ctx.fillStyle = 'rgba(28, 53, 94, 0.5)';
    ctx.beginPath();
    ctx.moveTo(tip.x + Math.cos(angle) * 3, tip.y + Math.sin(angle) * 3);
    ctx.lineTo(tip.x - 6.5 * Math.cos(angle - Math.PI / 6), tip.y - 6.5 * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(tip.x - 6.5 * Math.cos(angle + Math.PI / 6), tip.y - 6.5 * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawLane(CHANNEL_SUPPLY_LANES[landingSite]);
  if (dragoonLanded) {
    drawLane(DRAGOON_SUPPLY_LANE);
  }
}

export interface ViewportWorldRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Draws a crisp miniature geometric European city street-block footprint beneath a city or town marker.
 */
export function drawUrbanCityFootprint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  isMajor: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  const r = isMajor ? 8.4 : 4.2;
  ctx.fillStyle = 'rgba(182, 148, 114, 0.42)';
  ctx.strokeStyle = 'rgba(112, 82, 58, 0.52)';
  ctx.lineWidth = 0.6;
  const blocks: readonly (readonly [number, number, number, number])[] = isMajor
    ? [
        [-6.6, -4.0, 4.3, 3.3],
        [1.0, -5.8, 4.8, 3.0],
        [-4.8, 1.0, 3.9, 4.0],
        [2.0, 0.0, 5.0, 3.5],
        [-2.0, -6.6, 3.3, 2.4],
      ]
    : [
        [-3.2, -2.2, 2.8, 2.0],
        [0.6, -1.6, 2.6, 2.2],
        [-1.8, 0.8, 3.1, 1.9],
      ];
  for (const [bx, by, bw, bh] of blocks) {
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
  }
  ctx.strokeStyle = 'rgba(112, 82, 58, 0.34)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.lineTo(r, 0);
  ctx.moveTo(0, -r * 0.85);
  ctx.lineTo(0, r * 0.85);
  ctx.stroke();
  ctx.restore();
}

interface EuropeanPeakDef {
  readonly elev: string;
  readonly col: number;
  readonly row: number;
}

const EUROPEAN_PEAKS: readonly EuropeanPeakDef[] = [
  { elev: '362m', col: 8.85, row: 14.15 },   // Mont Pincon (Normandy)
  { elev: '694m', col: 21.35, row: 12.35 },  // Signal de Botrange (Ardennes)
  { elev: '1424m', col: 23.05, row: 21.05 }, // Grand Ballon (Vosges)
  { elev: '1493m', col: 25.35, row: 21.85 }, // Feldberg (Black Forest)
  { elev: '1885m', col: 15.32, row: 25.92 }, // Puy de Sancy (Massif Central)
  { elev: '1855m', col: 15.25, row: 27.25 }, // Plomb du Cantal
  { elev: '1699m', col: 16.25, row: 27.75 }, // Mont Lozere (Cevennes)
  { elev: '2341m', col: 20.95, row: 26.45 }, // Grand Veymont (Vercors / Alps)
  { elev: '3404m', col: 9.85, row: 32.35 },  // Pico de Aneto (Pyrenees)
  { elev: '4808m', col: 22.15, row: 25.15 }, // Mont Blanc (Alps)
];

/**
 * Draws zoom-gated secondary historical towns (Carentan, Saint-Lo, Bayeux, Falaise, Remagen, etc.)
 * and European peak spot-heights directly in world space at native Retina DPI.
 */
export function drawSecondaryHistoricalTowns(
  ctx: CanvasRenderingContext2D,
  vis: ViewportWorldRect,
  zoom: number,
  hexSize: number = HEX_SIZE,
): void {
  if (zoom < 1.15) return;
  const alpha = Math.min(1, (zoom - 1.15) / 0.25);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  for (const town of SECONDARY_TOWNS) {
    const pt = geoToWorld(town.col, town.row, hexSize);
    if (pt.x < vis.minX - 50 || pt.x > vis.maxX + 50 || pt.y < vis.minY - 25 || pt.y > vis.maxY + 25) {
      continue;
    }
    if (!town.neutral) {
      drawUrbanCityFootprint(ctx, pt.x, pt.y, false);
    }
    ctx.fillStyle = town.neutral ? '#EDE6D4' : '#FAF7EE';
    ctx.strokeStyle = town.neutral ? 'rgba(62, 58, 52, 0.72)' : '#1F2326';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 7.4px Oswald, "Barlow Condensed", system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(250, 246, 234, 0.96)';
    ctx.lineWidth = 2.8;
    ctx.fillStyle = town.neutral ? 'rgba(56, 52, 46, 0.78)' : '#1F2326';
    const label = town.name.toUpperCase();
    ctx.strokeText(label, pt.x, pt.y + 4);
    ctx.fillText(label, pt.x, pt.y + 4);
  }

  // Classic European topographic peak elevation triangles
  for (const pk of EUROPEAN_PEAKS) {
    const pt = geoToWorld(pk.col, pk.row, hexSize);
    if (pt.x < vis.minX - 30 || pt.x > vis.maxX + 30 || pt.y < vis.minY - 20 || pt.y > vis.maxY + 20) {
      continue;
    }
    ctx.fillStyle = '#5E3D1E';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y - 3.0);
    ctx.lineTo(pt.x + 2.8, pt.y + 2.0);
    ctx.lineTo(pt.x - 2.8, pt.y + 2.0);
    ctx.closePath();
    ctx.fill();

    ctx.font = 'italic 700 5.6px Georgia, "Times New Roman", serif';
    ctx.strokeStyle = 'rgba(250, 246, 234, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.fillStyle = '#5A3A1C';
    ctx.strokeText(pk.elev, pt.x, pt.y + 3.0);
    ctx.fillText(pk.elev, pt.x, pt.y + 3.0);
  }

  // Smaller historic European market towns (zoom >= 1.25x, clearly subordinate to major & secondary cities)
  if (zoom >= 1.25) {
    const marketAlpha = Math.min(0.88, ((zoom - 1.25) / 0.3) * 0.88) * alpha;
    ctx.globalAlpha = marketAlpha;
    ctx.font = '600 6.1px Oswald, "Barlow Condensed", system-ui, sans-serif';
    for (const town of MARKET_TOWNS) {
      const pt = geoToWorld(town.col, town.row, hexSize);
      if (pt.x < vis.minX - 45 || pt.x > vis.maxX + 45 || pt.y < vis.minY - 20 || pt.y > vis.maxY + 20) {
        continue;
      }
      ctx.fillStyle = town.neutral ? '#EAE3D0' : '#FAF7EE';
      ctx.strokeStyle = town.neutral ? 'rgba(68, 64, 58, 0.6)' : 'rgba(42, 46, 50, 0.72)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(250, 246, 234, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.fillStyle = town.neutral ? 'rgba(68, 64, 58, 0.68)' : 'rgba(42, 44, 46, 0.82)';
      const label = town.name.toUpperCase();
      ctx.strokeText(label, pt.x, pt.y + 2.8);
      ctx.fillText(label, pt.x, pt.y + 2.8);
    }
  }

  // Historic D-Day landing beach callouts along Baie de la Seine (zoom >= 1.45x)
  if (zoom >= 1.45) {
    const beachAlpha = Math.min(0.82, ((zoom - 1.45) / 0.25) * 0.82);
    ctx.globalAlpha = beachAlpha;
    ctx.font = '700 5.4px "JetBrains Mono", ui-monospace, monospace';
    ctx.strokeStyle = 'rgba(220, 238, 248, 0.92)';
    ctx.lineWidth = 2.1;
    ctx.fillStyle = '#1C355E';
    for (const b of DDAY_BEACH_LABELS) {
      const pt = geoToWorld(b.col, b.row, hexSize);
      if (pt.x < vis.minX - 30 || pt.x > vis.maxX + 30 || pt.y < vis.minY - 20 || pt.y > vis.maxY + 20) {
        continue;
      }
      ctx.strokeText(b.text, pt.x, pt.y);
      ctx.fillText(b.text, pt.x, pt.y);
    }
  }
  ctx.restore();
}

function polylineIntersectsRect(pts: readonly Point2D[], vis: ViewportWorldRect): boolean {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return !(maxX < vis.minX || minX > vis.maxX || maxY < vis.minY || minY > vis.maxY);
}

// ---------------------------------------------------------------------------
// Zero-Blob Engraved Terrain Engine (Woodland Tree Clusters, Concave Peaks,
// Feathered Bocage, Cultivated Plains, Alpine Lakes, Canals & Tapered Rivers)
// ---------------------------------------------------------------------------

interface EngravedTree {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly color: string;
}

interface WoodlandMossSpot {
  readonly x: number;
  readonly y: number;
  readonly rad: number;
}

interface EngravedPeak {
  readonly x: number;
  readonly y: number;
  readonly hw: number;
  readonly ph: number;
  readonly seed: number;
  readonly wt: number;
}

interface ClearRollingCurl {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

interface EngravedTerrainCache {
  readonly hexCount: number;
  readonly trees: readonly EngravedTree[];
  readonly mossSpots: readonly WoodlandMossSpot[];
  readonly peaks: readonly EngravedPeak[];
  readonly bocageCenters: readonly Point2D[];
  readonly polderCenters: readonly Point2D[];
  readonly clearCopses: readonly EngravedTree[];
  readonly clearCurls: readonly ClearRollingCurl[];
  readonly lakes: readonly (readonly Point2D[])[];
  readonly canals: readonly (readonly Point2D[])[];
  readonly valleyWashes: readonly { readonly color: string; readonly width: number; readonly pts: readonly Point2D[] }[];
  readonly bathymetry: readonly (readonly Point2D[])[];
  readonly ruralLanes: readonly (readonly Point2D[])[];
}

interface CartographicPatterns {
  readonly bocagePat: CanvasPattern | null;
  readonly clearFarmPat: CanvasPattern | null;
  readonly paperPat: CanvasPattern | null;
}

let cachedEngravedTerrain: EngravedTerrainCache | null = null;
let cachedPatterns: CartographicPatterns | null = null;

const TREE_PALETTE: readonly string[] = ['#86AA66', '#91B470', '#7BA05B', '#98BA78', '#749954'];

// Curated historic European background woodland groves (supplements all 22 engine 'forest' hexes)
const HISTORIC_WOODLAND_GROVES: readonly (readonly [number, number, number, number])[] = [
  // Normandy & Northern France historic forests
  [8.32, 12.95, 16, 22],  // Foret de Cerisy
  [9.05, 14.72, 20, 30],  // Foret d'Andaines
  [9.85, 14.95, 19, 26],  // Foret d'Ecouves
  [10.95, 12.75, 17, 24], // Foret de Brotonne
  [11.75, 12.65, 16, 22], // Foret de Lyons
  [14.2, 16.3, 18, 24],   // Foret de Fontainebleau
  [14.5, 13.4, 17, 22],   // Foret de Compiegne
  [12.9, 18.2, 18, 24],   // Foret d'Orleans
  [17.9, 14.7, 17, 22],   // Foret d'Argonne
  [19.2, 17.6, 17, 22],   // Foret de Haye / Lorraine woods
  // Benelux & Rhineland historic woods
  [19.25, 10.42, 15, 20], // Foret de Soignes (Brussels)
  [21.15, 6.55, 19, 26],  // Veluwe (Arnhem)
  [22.45, 10.45, 22, 34], // Hurtgen Forest
  [20.2, 8.15, 16, 20],   // Kempen pines
  [22.9, 7.6, 17, 22],    // Reichswald
  // Burgundy, Jura, Alps, Germany woods
  [17.35, 21.65, 24, 34], // Morvan
  [19.35, 22.85, 22, 30], // Jura
  [20.25, 26.55, 24, 34], // Vercors
  [26.6, 15.6, 22, 30],   // Spessart
  [27.5, 10.8, 22, 30],   // Harz / Teutoburg
  [27.8, 19.6, 22, 28],   // Franconian woods
  [7.4, 28.4, 24, 30],    // Landes pine forest (Aquitaine)
  [7.6, 29.8, 22, 26],    // Landes south
  [10.2, 23.8, 17, 20],   // Charente woods
];

// Gentle decorative hills & neutral Alpine/Pyrenees spines (supplements all 64 engine 'rough' hexes)
const SUPPLEMENTAL_MOUNTAIN_CHAINS: readonly {
  readonly width: number;
  readonly weight: number;
  readonly pts: readonly (readonly [number, number])[];
}[] = [
  // Gentle Suisse Normande / Perche hills in Normandy
  { width: 11, weight: 0.36, pts: [[8.3, 14.0], [8.9, 14.2], [9.55, 14.5]] },
  { width: 10, weight: 0.34, pts: [[10.4, 15.2], [11.1, 15.4]] },
  // Gentle English Downs & Cotswolds (neutral Britain)
  { width: 10, weight: 0.32, pts: [[5.2, 2.2], [7.2, 2.4], [9.4, 2.7], [11.2, 2.5]] },
  // Neutral Swiss & Italian Alps
  { width: 22, weight: 0.92, pts: [[22.1, 25.0], [23.3, 24.6], [24.8, 24.4], [26.3, 24.6], [27.9, 25.2], [29.4, 25.4]] },
  { width: 20, weight: 0.85, pts: [[22.4, 26.4], [23.6, 26.0], [25.2, 25.8], [26.8, 26.1], [28.6, 26.4]] },
  { width: 18, weight: 0.78, pts: [[21.8, 27.6], [22.2, 29.2], [22.6, 30.8], [23.4, 32.0]] },
  // Neutral Spanish Pyrenees & Cantabrian Mountains
  { width: 18, weight: 0.84, pts: [[6.5, 33.2], [8.5, 33.0], [10.8, 33.0], [13.2, 33.4]] },
  { width: 16, weight: 0.72, pts: [[1.2, 34.4], [3.5, 34.2], [5.8, 34.0]] },
];

function getEngravedTerrainCache(
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
): EngravedTerrainCache {
  if (cachedEngravedTerrain !== null && cachedEngravedTerrain.hexCount === hexes.length) {
    return cachedEngravedTerrain;
  }

  const trees: EngravedTree[] = [];
  const mossSpots: WoodlandMossSpot[] = [];
  const peaks: EngravedPeak[] = [];
  const bocageCenters: Point2D[] = [];
  const polderCenters: Point2D[] = [];
  const clearCopses: EngravedTree[] = [];
  const clearCurls: ClearRollingCurl[] = [];

  const addGrove = (cx: number, cy: number, rad: number, count: number, seedBase: number) => {
    mossSpots.push({ x: cx, y: cy, rad });
    for (let k = 0; k < count; k += 1) {
      const u1 = deterministicHash2D(seedBase + k * 3, k * 31, 1);
      const u2 = deterministicHash2D(seedBase + k * 5, k * 47, 2);
      const u3 = deterministicHash2D(seedBase + k * 7, k * 59, 3);
      const angle = u1 * Math.PI * 2;
      const normDist = (u2 + u3) * 0.5 * 0.96;
      const dist = normDist * rad;
      const tx = cx + Math.cos(angle) * dist * 1.16;
      const ty = cy + Math.sin(angle) * dist * 0.88;
      const edgeFactor = 1.14 - normDist * 0.44;
      const r = (2.6 + deterministicHash2D(seedBase, k, 7) * 2.5) * edgeFactor;
      const color = TREE_PALETTE[Math.floor(deterministicHash2D(seedBase, k, 13) * TREE_PALETTE.length)] ?? '#86AA66';
      trees.push({ x: tx, y: ty, r, color });
    }
  };

  // 1. Generate gameplay-faithful terrain features directly from the 30x38 hex map
  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const c = centers[i];
    if (tile === undefined || c === undefined) continue;
    const seed = tile.row * 97 + tile.col * 31;

    if (tile.terrain === 'forest') {
      // Dense overlapping scalloped woodland cluster covering every engine forest hex (Ardennes, Vosges, Black Forest)
      addGrove(c.x, c.y, 26, 36, seed + 1000);
    } else if (tile.terrain === 'rough') {
      // 2-3 staggered concave engraved peaks on every engine rough/mountain hex (Massif Central, Alps, Pyrenees, Eifel)
      const isHighAlpsOrPyr = tile.row >= 25 && (tile.col >= 19 || tile.row >= 31);
      const wt = isHighAlpsOrPyr ? 0.9 : tile.row >= 22 ? 0.78 : 0.56;
      const peakCount = wt >= 0.75 ? 3 : 2;
      for (let p = 0; p < peakCount; p += 1) {
        const ox = (deterministicHash2D(tile.col, tile.row, 11 + p * 7) - 0.5) * 28;
        const oy = (deterministicHash2D(tile.col, tile.row, 23 + p * 11) - 0.5) * 24;
        const ph = (6.2 + wt * 8.2) * (0.78 + deterministicHash2D(tile.col, tile.row, 37 + p) * 0.42);
        const hw = ph * (1.06 + deterministicHash2D(tile.col, tile.row, 53 + p) * 0.26);
        peaks.push({
          x: c.x + ox,
          y: c.y + oy,
          hw,
          ph,
          seed: seed * 13 + p * 19,
          wt,
        });
      }
    } else if (tile.terrain === 'bocage') {
      bocageCenters.push(c);
    } else if (tile.terrain === 'polder') {
      polderCenters.push(c);
    } else if (tile.terrain === 'clear') {
      // Delicate European countryside accents on clear plains (unmistakably lighter than forest/rough hexes)
      const hCopse = deterministicHash2D(tile.col, tile.row, 211);
      if (hCopse > 0.54) {
        const bx = c.x + (deterministicHash2D(tile.col, tile.row, 223) - 0.5) * 24;
        const by = c.y + (deterministicHash2D(tile.col, tile.row, 227) - 0.5) * 22;
        const cnt = hCopse > 0.8 ? 3 : 2;
        for (let k = 0; k < cnt; k += 1) {
          const ang = deterministicHash2D(tile.col + k, tile.row, 229) * Math.PI * 2;
          const dist = k === 0 ? 0 : 2.3 + deterministicHash2D(tile.col, tile.row + k, 233) * 2.2;
          clearCopses.push({
            x: bx + Math.cos(ang) * dist,
            y: by + Math.sin(ang) * dist,
            r: 1.65 + deterministicHash2D(tile.col, tile.row, 239 + k) * 0.8,
            color: TREE_PALETTE[(seed + k) % TREE_PALETTE.length] ?? '#86AA66',
          });
        }
      }
      const hCurl = deterministicHash2D(tile.col, tile.row, 251);
      if (hCurl > 0.52) {
        clearCurls.push({
          x: c.x + (deterministicHash2D(tile.col, tile.row, 257) - 0.5) * 20,
          y: c.y + (deterministicHash2D(tile.col, tile.row, 263) - 0.5) * 18,
          w: 7.5 + deterministicHash2D(tile.col, tile.row, 269) * 6.5,
          h: 2.2 + deterministicHash2D(tile.col, tile.row, 271) * 1.8,
          rot: (deterministicHash2D(tile.col, tile.row, 277) - 0.5) * 0.45,
        });
      }
    }
  }

  // 2. Add curated historic European background groves
  for (let g = 0; g < HISTORIC_WOODLAND_GROVES.length; g += 1) {
    const entry = HISTORIC_WOODLAND_GROVES[g];
    if (entry === undefined) continue;
    const pt = geoToWorld(entry[0], entry[1], HEX_SIZE);
    addGrove(pt.x, pt.y, entry[2], entry[3], 8000 + g * 53);
  }

  // 3. Add gentle Suisse Normande hills & neutral Swiss/Italian Alps + Pyrenees chains
  for (let rIdx = 0; rIdx < SUPPLEMENTAL_MOUNTAIN_CHAINS.length; rIdx += 1) {
    const chain = SUPPLEMENTAL_MOUNTAIN_CHAINS[rIdx];
    if (chain === undefined) continue;
    const pts = ptsFromGeo(chain.pts, 2, false, HEX_SIZE);
    const spacing = chain.weight > 0.7 ? 15 : 18;
    let walked = 0;
    let nextPos = spacing * 0.35;
    let pIdx = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a === undefined || b === undefined) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.01) continue;
      const tx = (b.x - a.x) / len;
      const ty = (b.y - a.y) / len;
      while (nextPos <= walked + len) {
        const d = nextPos - walked;
        const px = a.x + tx * d;
        const py = a.y + ty * d;
        const ph = (6.0 + chain.weight * 8.5) * (0.82 + deterministicHash2D(rIdx, pIdx, 3) * 0.36);
        const hw = ph * (1.08 + deterministicHash2D(rIdx, pIdx, 5) * 0.26);
        const jx = (deterministicHash2D(rIdx, pIdx, 7) - 0.5) * chain.width * 0.45;
        const jy = (deterministicHash2D(rIdx, pIdx, 9) - 0.5) * chain.width * 0.35;
        peaks.push({
          x: px + jx,
          y: py + jy,
          hw,
          ph,
          seed: 15000 + rIdx * 131 + pIdx * 17,
          wt: chain.weight,
        });
        pIdx += 1;
        nextPos += spacing * (0.85 + deterministicHash2D(rIdx, pIdx, 11) * 0.3);
      }
      walked += len;
    }
  }

  // Painter-sort peaks North -> South so foreground southern slopes naturally overlap northern peaks!
  peaks.sort((a, b) => a.y - b.y);

  const lakes = RAW_LAKES.map((poly) => ptsFromGeo(poly, 2, true, HEX_SIZE));
  const canals = RAW_CANALS.map((pts) => ptsFromGeo(pts, 1, false, HEX_SIZE));
  const valleyWashes = RAW_VALLEY_WASHES.map((v) => ({
    color: v.color,
    width: v.width,
    pts: ptsFromGeo(v.pts, 2, false, HEX_SIZE),
  }));
  const bathymetry = RAW_BATHYMETRY.map((pts) => ptsFromGeo(pts, 2, false, HEX_SIZE));
  const ruralLanes = RAW_RURAL_LANES.map((pts) => ptsFromGeo(pts, 2, false, HEX_SIZE));

  cachedEngravedTerrain = {
    hexCount: hexes.length,
    trees,
    mossSpots,
    peaks,
    bocageCenters,
    polderCenters,
    clearCopses,
    clearCurls,
    lakes,
    canals,
    valleyWashes,
    bathymetry,
    ruralLanes,
  };
  return cachedEngravedTerrain;
}

function getCartographicPatterns(ctx: CanvasRenderingContext2D): CartographicPatterns {
  if (cachedPatterns !== null) return cachedPatterns;
  if (typeof document === 'undefined') {
    cachedPatterns = { bocagePat: null, clearFarmPat: null, paperPat: null };
    return cachedPatterns;
  }

  // 1. 3x HiDPI Normandy/Brittany Bocage patchwork hedgerow tile
  const bCan = document.createElement('canvas');
  bCan.width = 108;
  bCan.height = 108;
  const bc = bCan.getContext('2d');
  let bocagePat: CanvasPattern | null = null;
  if (bc !== null) {
    bc.scale(3, 3);
    bc.strokeStyle = 'rgba(76, 106, 46, 0.28)';
    bc.lineWidth = 0.6;
    bc.lineCap = 'round';
    bc.beginPath();
    bc.moveTo(2, 7); bc.lineTo(14, 5); bc.lineTo(16, 17); bc.lineTo(4, 19);
    bc.moveTo(14, 5); bc.lineTo(29, 9); bc.lineTo(27, 21); bc.lineTo(16, 17);
    bc.moveTo(4, 19); bc.lineTo(13, 31); bc.lineTo(26, 30); bc.lineTo(27, 21);
    bc.moveTo(21, 1); bc.lineTo(22, 8);
    bc.moveTo(29, 9); bc.lineTo(35, 8);
    bc.moveTo(1, 27); bc.lineTo(9, 26);
    bc.stroke();

    bc.fillStyle = 'rgba(62, 92, 38, 0.34)';
    const pips: readonly (readonly [number, number])[] = [
      [7, 6], [15, 11], [22, 7], [28, 15], [20, 19], [8, 25], [18, 30], [27, 26],
    ];
    for (const [px, py] of pips) {
      bc.beginPath();
      bc.arc(px, py, 0.85, 0, Math.PI * 2);
      bc.fill();
    }
    bocagePat = ctx.createPattern(bCan, 'repeat');
    if (bocagePat !== null && typeof DOMMatrix !== 'undefined' && 'setTransform' in bocagePat) {
      bocagePat.setTransform(new DOMMatrix().scale(1 / 3));
    }
  }

  // 2. Ultra-subtle 3x HiDPI European open-countryside agricultural field-parcel texture (for clear plains)
  const fCan = document.createElement('canvas');
  fCan.width = 168;
  fCan.height = 168;
  const fc = fCan.getContext('2d');
  let clearFarmPat: CanvasPattern | null = null;
  if (fc !== null) {
    fc.scale(3, 3);
    // Faint warm/sage crop-field washes (barely-there European patchwork!)
    fc.fillStyle = 'rgba(208, 214, 174, 0.16)';
    fc.fillRect(3, 4, 18, 13);
    fc.fillRect(30, 26, 20, 15);
    fc.fillStyle = 'rgba(226, 210, 172, 0.16)';
    fc.fillRect(25, 6, 22, 14);
    fc.fillRect(6, 32, 19, 17);

    // Delicate pale field-boundary hairlines
    fc.strokeStyle = 'rgba(148, 136, 102, 0.15)';
    fc.lineWidth = 0.45;
    fc.beginPath();
    fc.moveTo(2, 18); fc.lineTo(26, 16); fc.lineTo(24, 3);
    fc.moveTo(26, 16); fc.lineTo(52, 22);
    fc.moveTo(14, 17); fc.lineTo(17, 36); fc.lineTo(4, 41);
    fc.moveTo(17, 36); fc.lineTo(44, 44); fc.lineTo(49, 24);
    fc.moveTo(31, 41); fc.lineTo(34, 54);
    fc.stroke();

    clearFarmPat = ctx.createPattern(fCan, 'repeat');
    if (clearFarmPat !== null && typeof DOMMatrix !== 'undefined' && 'setTransform' in clearFarmPat) {
      clearFarmPat.setTransform(new DOMMatrix().scale(1 / 3));
    }
  }

  // 3. Native 1:1 device-pixel matte GMT cardstock linen weave (applied in screen-space, never upscaled)
  const pCan = document.createElement('canvas');
  pCan.width = 64;
  pCan.height = 64;
  const pc = pCan.getContext('2d');
  let paperPat: CanvasPattern | null = null;
  if (pc !== null) {
    const img = pc.createImageData(64, 64);
    let seed = 19440606;
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const n = (seed >>> 24) - 128;
        const linen = (x % 4 === 0 ? 8 : 0) + (y % 4 === 0 ? 8 : 0);
        const i = (y * 64 + x) * 4;
        const bright = n + linen > 0;
        img.data[i] = bright ? 255 : 80;
        img.data[i + 1] = bright ? 250 : 70;
        img.data[i + 2] = bright ? 236 : 54;
        img.data[i + 3] = Math.min(16, Math.round(Math.abs(n) * 0.065 + linen * 0.36));
      }
    }
    pc.putImageData(img, 0, 0);
    paperPat = ctx.createPattern(pCan, 'repeat');
  }

  cachedPatterns = { bocagePat, clearFarmPat, paperPat };
  return cachedPatterns;
}

/**
 * Applies subtle 1:1 native-pixel matte GMT cardstock linen grain in screen space (never upscaled).
 */
export function drawScreenSpacePaperLinen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const { paperPat } = getCartographicPatterns(ctx);
  if (paperPat === null) return;
  ctx.save();
  ctx.fillStyle = paperPat;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawSingleMountainPeak(
  ctx: CanvasRenderingContext2D,
  p: EngravedPeak,
): void {
  const { x: cx, y: cy, hw: halfW, ph: peakH, seed, wt } = p;
  const lean = (deterministicHash2D(seed, 3, 17) - 0.5) * halfW * 0.28;
  const apexX = cx + lean;
  const apexY = cy - peakH;
  const leftX = cx - halfW;
  const rightX = cx + halfW;
  const ridgeMidX = apexX + (deterministicHash2D(seed, 5, 29) - 0.35) * halfW * 0.25;
  const ridgeMidY = cy - peakH * 0.36;
  const ridgeBaseX = cx + (deterministicHash2D(seed, 7, 31) - 0.4) * halfW * 0.35;
  const ridgeBaseY = cy + peakH * 0.08;

  const leftCtrlX = apexX - halfW * 0.34;
  const leftCtrlY = cy - peakH * 0.24;
  const rightCtrlX = apexX + halfW * 0.36;
  const rightCtrlY = cy - peakH * 0.22;

  // 1. Sunlit NW left slope (warm parchment-cream tint, open base)
  ctx.fillStyle = wt > 0.65 ? 'rgba(246, 238, 214, 0.88)' : 'rgba(244, 236, 214, 0.72)';
  ctx.beginPath();
  ctx.moveTo(leftX, cy);
  ctx.quadraticCurveTo(leftCtrlX, leftCtrlY, apexX, apexY);
  ctx.lineTo(ridgeMidX, ridgeMidY);
  ctx.lineTo(ridgeBaseX, ridgeBaseY);
  ctx.closePath();
  ctx.fill();

  // 2. Shaded SE right slope (crisp warm sienna-sepia tint, open base)
  ctx.fillStyle = wt > 0.65 ? 'rgba(176, 138, 92, 0.62)' : 'rgba(190, 156, 112, 0.45)';
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.quadraticCurveTo(rightCtrlX, rightCtrlY, rightX, cy);
  ctx.lineTo(ridgeBaseX, ridgeBaseY);
  ctx.lineTo(ridgeMidX, ridgeMidY);
  ctx.closePath();
  ctx.fill();

  // 3. Fine engraved slope hachure strokes strictly on shaded SE slope
  const lines = wt > 0.65 ? 4 : 2;
  ctx.strokeStyle = `rgba(92, 58, 26, ${(0.38 * wt + 0.16).toFixed(3)})`;
  ctx.lineWidth = 0.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let k = 1; k <= lines; k += 1) {
    const t = k / (lines + 0.9);
    const sx = apexX + (ridgeBaseX - apexX) * t * 0.82;
    const sy = apexY + (ridgeBaseY - apexY) * t * 0.82;
    const ex = apexX + (rightX - apexX) * Math.min(0.94, t + 0.18);
    const ey = apexY + (cy - apexY) * Math.min(0.96, t + 0.22);
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
  }
  ctx.stroke();

  // 4. Crisp hand-inked concave mountain silhouette (open base)
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(96, 64, 32, ${(0.52 * wt + 0.22).toFixed(3)})`;
  ctx.lineWidth = wt > 0.65 ? 0.76 : 0.6;
  ctx.beginPath();
  ctx.moveTo(leftX, cy);
  ctx.quadraticCurveTo(leftCtrlX, leftCtrlY, apexX, apexY);
  ctx.quadraticCurveTo(rightCtrlX, rightCtrlY, rightX, cy);
  ctx.stroke();

  // 5. Crisp central summit-to-foothill ridge divide
  ctx.strokeStyle = `rgba(82, 52, 24, ${(0.48 * wt + 0.16).toFixed(3)})`;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.lineTo(ridgeMidX, ridgeMidY);
  ctx.lineTo(ridgeBaseX, ridgeBaseY);
  ctx.stroke();
}

function drawTaperedRiver(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point2D[],
  startW: number,
  endW: number,
  coreColor: string,
  casingColor: string | null,
): void {
  if (pts.length < 2) return;
  const segs = pts.length - 1;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (casingColor !== null) {
    ctx.strokeStyle = casingColor;
    for (let i = 0; i < segs; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a === undefined || b === undefined) continue;
      const t = i / Math.max(1, segs - 1);
      ctx.lineWidth = startW + (endW - startW) * t + 1.05;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = coreColor;
  for (let i = 0; i < segs; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a === undefined || b === undefined) continue;
    const t = i / Math.max(1, segs - 1);
    ctx.lineWidth = startW + (endW - startW) * t;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Pure-vector Zero-Blob Engraved GMT Boardgame basemap rendered live at native Retina DPI (up to 3x DPR * zoom).
 * Combines exact traced Western Europe coastlines, maritime bathymetry, copperplate water-lining,
 * alluvial valley grading, cultivated European plains, feathered bocage, Alpine lakes & canals,
 * painter-sorted concave alpine peaks, cohesive scalloped woodland clusters, and 37 tapered rivers.
 */
export function drawGmtVectorBasemap(
  ctx: CanvasRenderingContext2D,
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
  atlasGeo: AtlasVectorGeometry,
  vis: ViewportWorldRect,
  zoom: number,
): void {
  const bounds = getMapWorldBounds(HEX_SIZE);
  const landPath = getGmtLandPath();
  const terrain = getEngravedTerrainCache(hexes, centers);
  const patterns = getCartographicPatterns(ctx);

  // 1. Classic GMT sky-blue sea
  ctx.fillStyle = '#A4C8DE';
  ctx.fillRect(0, 0, bounds.width, bounds.height);

  // 2. Subtle maritime graticule, compass rhumb bearings & engraved bathymetry depth contours over sea
  ctx.save();
  ctx.strokeStyle = 'rgba(40, 74, 98, 0.16)';
  ctx.lineWidth = 0.55 / Math.max(1, zoom * 0.65);
  const stepX = HEX_SIZE * 5;
  const stepY = HEX_SIZE * SQRT3 * 3.5;
  const startGX = Math.max(0, Math.floor(vis.minX / stepX) * stepX);
  const startGY = Math.max(0, Math.floor(vis.minY / stepY) * stepY);
  const endGX = Math.min(bounds.width, vis.maxX);
  const endGY = Math.min(bounds.height, vis.maxY);
  ctx.beginPath();
  for (let gx = startGX; gx <= endGX; gx += stepX) {
    ctx.moveTo(gx, Math.max(0, vis.minY));
    ctx.lineTo(gx, endGY);
  }
  for (let gy = startGY; gy <= endGY; gy += stepY) {
    ctx.moveTo(Math.max(0, vis.minX), gy);
    ctx.lineTo(endGX, gy);
  }
  ctx.stroke();

  // Faint compass rhumb lines radiating from Bay of Biscay compass rose
  const compassPt = geoToWorld(2.4, 21.8, HEX_SIZE);
  ctx.strokeStyle = 'rgba(44, 78, 102, 0.09)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let k = 0; k < 16; k += 1) {
    const a = (Math.PI / 8) * k;
    ctx.moveTo(compassPt.x + Math.cos(a) * 28, compassPt.y + Math.sin(a) * 28);
    ctx.lineTo(compassPt.x + Math.cos(a) * 460, compassPt.y + Math.sin(a) * 460);
  }
  ctx.stroke();

  // Engraved pale maritime fathom/bathymetry contours
  ctx.strokeStyle = 'rgba(62, 106, 134, 0.28)';
  ctx.lineWidth = 0.65;
  ctx.setLineDash([5, 4]);
  for (const bath of terrain.bathymetry) {
    if (!polylineIntersectsRect(bath, vis)) continue;
    tracePolyPath(ctx, bath, false);
    ctx.stroke();
  }
  ctx.restore();

  if (landPath === null) return;

  // 3. Copperplate concentric coastal water-lining (strict outer-to-inner painter's order)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const waterRings: readonly (readonly [string, number])[] = [
    ['#87B4D1', 11.5],
    ['#B5D5E8', 8.6],
    ['#6A9CBE', 6.0],
    ['#C7E1EF', 3.8],
    ['#4A7EA4', 2.0],
  ];
  for (const [color, width] of waterRings) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(landPath);
  }
  ctx.restore();

  // 4. Warm cream-ivory GMT landmass fill + clipped interior engraved geography
  ctx.save();
  ctx.fillStyle = '#F5EFE0';
  ctx.fill(landPath, 'evenodd');
  ctx.clip(landPath, 'evenodd');

  // 4a. Subtle European cultivated farmland patchwork texture across open plains
  if (patterns.clearFarmPat !== null) {
    ctx.fillStyle = patterns.clearFarmPat;
    ctx.fillRect(vis.minX, vis.minY, vis.maxX - vis.minX, vis.maxY - vis.minY);
  }

  // 4b. Soft borderless river-valley meadow & chalk upland tonal grading (eliminates flat cream)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const wash of terrain.valleyWashes) {
    if (!polylineIntersectsRect(wash.pts, vis)) continue;
    ctx.strokeStyle = wash.color;
    ctx.lineWidth = wash.width;
    tracePolyPath(ctx, wash.pts, false);
    ctx.stroke();
  }
  ctx.restore();

  // 4c. Crisp sunlit inner coastal shore gleam
  ctx.strokeStyle = 'rgba(255, 253, 244, 0.82)';
  ctx.lineWidth = 2.8;
  ctx.stroke(landPath);

  // 4d. Subtle neutral-country paper tint (Britain, Denmark, Switzerland, Spain, Italy)
  ctx.fillStyle = 'rgba(206, 202, 188, 0.32)';
  for (const poly of atlasGeo.neutralPolys) {
    tracePolyPath(ctx, poly, true);
    ctx.fill();
  }

  // 4e. Delicate open-countryside rolling contour curls & tiny roadside copses on clear plains
  const clearAlpha = Math.min(1, Math.max(0.35, (zoom - 0.75) / 0.55));
  ctx.save();
  ctx.strokeStyle = `rgba(148, 122, 82, ${(0.24 * clearAlpha).toFixed(3)})`;
  ctx.lineWidth = 0.52;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const curl of terrain.clearCurls) {
    if (curl.x < vis.minX - 15 || curl.x > vis.maxX + 15 || curl.y < vis.minY - 15 || curl.y > vis.maxY + 15) {
      continue;
    }
    const cos = Math.cos(curl.rot);
    const sin = Math.sin(curl.rot);
    const lx = curl.x - curl.w * 0.5 * cos;
    const ly = curl.y - curl.w * 0.5 * sin;
    const rx = curl.x + curl.w * 0.5 * cos;
    const ry = curl.y + curl.w * 0.5 * sin;
    const cx = curl.x + curl.h * sin;
    const cy = curl.y - curl.h * cos;
    ctx.moveTo(lx, ly);
    ctx.quadraticCurveTo(cx, cy, rx, ry);
  }
  ctx.stroke();

  // Tiny 2-3 tree roadside copses on clear hexes (visually distinct from 36-tree forest hexes)
  const visCopses: EngravedTree[] = [];
  for (const cp of terrain.clearCopses) {
    if (cp.x < vis.minX - 6 || cp.x > vis.maxX + 6 || cp.y < vis.minY - 6 || cp.y > vis.maxY + 6) continue;
    visCopses.push(cp);
  }
  if (visCopses.length > 0) {
    ctx.globalAlpha = 0.62 * clearAlpha;
    for (const t of visCopses) {
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(48, 76, 36, 0.45)';
    ctx.lineWidth = 0.42;
    ctx.beginPath();
    for (const t of visCopses) {
      ctx.moveTo(t.x + Math.cos(-0.2) * t.r, t.y + Math.sin(-0.2) * t.r);
      ctx.arc(t.x, t.y, t.r, -0.2, Math.PI * 0.88);
    }
    ctx.stroke();
  }
  ctx.restore();

  // 4f. Seamless feathered Normandy & Brittany bocage + crisp 3x HiDPI hedgerow patchwork
  if (terrain.bocageCenters.length > 0) {
    const visibleBocage: Point2D[] = [];
    for (const c of terrain.bocageCenters) {
      if (c.x < vis.minX - 55 || c.x > vis.maxX + 55 || c.y < vis.minY - 55 || c.y > vis.maxY + 55) {
        continue;
      }
      visibleBocage.push(c);
    }
    if (visibleBocage.length > 0) {
      ctx.save();
      for (const c of visibleBocage) {
        const grad = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, 38);
        grad.addColorStop(0, 'rgba(196, 212, 156, 0.38)');
        grad.addColorStop(0.65, 'rgba(196, 212, 156, 0.18)');
        grad.addColorStop(1, 'rgba(196, 212, 156, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 38, 0, Math.PI * 2);
        ctx.fill();
      }
      if (patterns.bocagePat !== null) {
        ctx.beginPath();
        for (const c of visibleBocage) {
          ctx.moveTo(c.x + 30, c.y);
          ctx.arc(c.x, c.y, 30, 0, Math.PI * 2);
        }
        ctx.clip();
        ctx.fillStyle = patterns.bocagePat;
        ctx.fillRect(vis.minX, vis.minY, vis.maxX - vis.minX, vis.maxY - vis.minY);
      }
      ctx.restore();
    }
  }

  // 4g. Dutch & Flemish polder wetland drainage ticks
  if (terrain.polderCenters.length > 0) {
    const polderAlpha = Math.min(1, Math.max(0.4, (zoom - 0.7) / 0.6));
    ctx.save();
    ctx.strokeStyle = `rgba(54, 108, 138, ${(0.38 * polderAlpha).toFixed(3)})`;
    ctx.lineWidth = 0.65;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const rows: readonly (readonly [number, number, number])[] = [
      [-9, -6, 6], [2, -6, 8], [-12, 0, 9], [1, 0, 10], [-7, 6, 8], [4, 6, 6],
    ];
    for (const c of terrain.polderCenters) {
      if (c.x < vis.minX || c.x > vis.maxX || c.y < vis.minY || c.y > vis.maxY) continue;
      for (const [rx, ry, len] of rows) {
        ctx.moveTo(c.x + rx, c.y + ry);
        ctx.lineTo(c.x + rx + len, c.y + ry);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4h. Faint hairline rural lanes (visually subordinate to bold cased gameplay supply highways)
  if (zoom >= 1.1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(146, 126, 94, 0.25)';
    ctx.lineWidth = 0.62;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const lane of terrain.ruralLanes) {
      if (!polylineIntersectsRect(lane, vis)) continue;
      tracePolyPath(ctx, lane, false);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4i. Painter-sorted Hand-Engraved Concave Alpine Peaks & Hills (zero blobs!)
  ctx.save();
  for (const pk of terrain.peaks) {
    if (pk.x < vis.minX - 30 || pk.x > vis.maxX + 30 || pk.y < vis.minY - 30 || pk.y > vis.maxY + 30) {
      continue;
    }
    drawSingleMountainPeak(ctx, pk);
  }
  ctx.restore();

  // 4j. Cohesive Overlapping Scalloped Tree-Cluster Woodlands (zero jellybean blobs!)
  ctx.save();
  for (const spot of terrain.mossSpots) {
    if (
      spot.x < vis.minX - spot.rad * 1.4 ||
      spot.x > vis.maxX + spot.rad * 1.4 ||
      spot.y < vis.minY - spot.rad * 1.4 ||
      spot.y > vis.maxY + spot.rad * 1.4
    ) {
      continue;
    }
    const grad = ctx.createRadialGradient(spot.x, spot.y, spot.rad * 0.15, spot.x, spot.y, spot.rad * 1.28);
    grad.addColorStop(0, 'rgba(154, 184, 118, 0.4)');
    grad.addColorStop(0.68, 'rgba(164, 192, 128, 0.2)');
    grad.addColorStop(1, 'rgba(164, 192, 128, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(spot.x, spot.y, spot.rad * 1.32, spot.rad * 1.04, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const visTrees: EngravedTree[] = [];
  for (const t of terrain.trees) {
    if (t.x < vis.minX - 10 || t.x > vis.maxX + 10 || t.y < vis.minY - 10 || t.y > vis.maxY + 10) {
      continue;
    }
    visTrees.push(t);
  }
  if (visTrees.length > 0) {
    ctx.fillStyle = 'rgba(42, 68, 30, 0.21)';
    ctx.beginPath();
    for (const t of visTrees) {
      ctx.moveTo(t.x + 0.9 + t.r, t.y + 1.1);
      ctx.arc(t.x + 0.9, t.y + 1.1, t.r, 0, Math.PI * 2);
    }
    ctx.fill();

    for (const t of visTrees) {
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(46, 76, 34, 0.54)';
    ctx.lineWidth = 0.56;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const t of visTrees) {
      ctx.moveTo(t.x + Math.cos(-0.2) * t.r, t.y + Math.sin(-0.2) * t.r);
      ctx.arc(t.x, t.y, t.r, -0.2, Math.PI * 0.88);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(218, 236, 168, 0.46)';
    ctx.beginPath();
    for (const t of visTrees) {
      const hx = t.x - t.r * 0.34;
      const hy = t.y - t.r * 0.34;
      const hr = t.r * 0.34;
      ctx.moveTo(hx + hr, hy);
      ctx.arc(hx, hy, hr, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();

  // 4k. Historic European Canals (thin teal-blue dashed-lock hydrography)
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 118, 152, 0.56)';
  ctx.lineWidth = 0.88;
  ctx.setLineDash([4.5, 2.0]);
  for (const canal of terrain.canals) {
    if (!polylineIntersectsRect(canal, vis)) continue;
    tracePolyPath(ctx, canal, false);
    ctx.stroke();
  }
  ctx.restore();

  // 4l. 37 Razor-sharp tapered Western European rivers & tributaries
  for (const [name, pts] of Object.entries(atlasGeo.rivers)) {
    if (!polylineIntersectsRect(pts, vis)) continue;
    const isMinor = MINOR_TRIBUTARIES.has(name);
    const isRhine = name === 'rhine';
    if (isMinor) {
      drawTaperedRiver(ctx, pts, 1.32, 0.62, '#4A89B6', 'rgba(24, 62, 92, 0.4)');
    } else if (isRhine) {
      drawTaperedRiver(ctx, pts, 3.3, 1.85, '#64A3D0', '#204A6B');
    } else {
      const reverseTaper = name === 'meuse' || name === 'moselle' || name === 'rhone';
      drawTaperedRiver(
        ctx,
        pts,
        reverseTaper ? 1.05 : 2.15,
        reverseTaper ? 2.15 : 1.05,
        '#5E9CC9',
        '#204A6B',
      );
    }
  }

  // 4m. Major European Alpine & Coastal Lakes (Lake Geneva, Constance, Neuchatel, etc.)
  ctx.save();
  ctx.fillStyle = '#7DB4D6';
  ctx.strokeStyle = '#244F70';
  ctx.lineWidth = 0.85;
  for (const lake of terrain.lakes) {
    if (!polylineIntersectsRect(lake, vis)) continue;
    tracePolyPath(ctx, lake, true);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  ctx.restore();

  // 5. Razor-sharp engraved ink coastline around every landmass & island
  ctx.save();
  ctx.strokeStyle = '#1E3342';
  ctx.lineWidth = 1.18;
  ctx.lineJoin = 'round';
  ctx.stroke(landPath);
  ctx.restore();
}

/**
 * Draws all high-frequency cartographic ink & typography LIVE at native Retina DPR (dpr * zoom)
 * with viewport culling so every hex line, hex coordinate, railway cross-tie, border dash, and
 * label stays 100% razor-sharp at any zoom level with zero bitmap blur.
 */
export function drawLiveCartographicOverlay(
  ctx: CanvasRenderingContext2D,
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
  polygons: readonly (readonly Point2D[])[],
  atlasGeo: AtlasVectorGeometry,
  roadPolylines: readonly (readonly Point2D[])[],
  railPolylines: readonly (readonly Point2D[])[],
  vis: ViewportWorldRect,
  zoom: number,
): void {
  // 1. Crisp translucent GMT tactical hex grid on visible playable land hexes only
  ctx.save();
  ctx.strokeStyle = 'rgba(34, 42, 46, 0.19)';
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const center = centers[i];
    const poly = polygons[i];
    if (tile === undefined || center === undefined || poly === undefined) continue;
    if (!isPassableTerrain(tile.terrain)) continue;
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

  // 1b. Subtle classic GMT 4-digit hex coordinates (e.g. 0813) at tactical zoom >= 1.5x
  if (zoom >= 1.5) {
    const coordAlpha = Math.min(0.36, ((zoom - 1.5) / 0.3) * 0.36);
    ctx.font = '600 4.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = `rgba(46, 52, 54, ${coordAlpha.toFixed(3)})`;
    for (let i = 0; i < hexes.length; i += 1) {
      const tile = hexes[i];
      const center = centers[i];
      if (tile === undefined || center === undefined || !isPassableTerrain(tile.terrain)) continue;
      if (
        center.x < vis.minX ||
        center.x > vis.maxX ||
        center.y < vis.minY ||
        center.y > vis.maxY
      ) {
        continue;
      }
      const code = `${String(tile.col).padStart(2, '0')}${String(tile.row).padStart(2, '0')}`;
      ctx.fillText(code, center.x, center.y - HEX_SIZE * 0.78);
    }
  }
  ctx.restore();

  // 3. Siegfried Line / Westwall fortified belt drafting symbols on visible westwall hexes
  ctx.save();
  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const center = centers[i];
    if (tile === undefined || center === undefined || tile.terrain !== 'westwall') continue;
    if (
      center.x < vis.minX ||
      center.x > vis.maxX ||
      center.y < vis.minY ||
      center.y > vis.maxY
    ) {
      continue;
    }
    const { x, y } = center;
    ctx.strokeStyle = 'rgba(158, 36, 38, 0.26)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(x, y - 18);
    ctx.lineTo(x, y + 18);
    ctx.stroke();

    ctx.strokeStyle = '#25292D';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - 9, y + 4);
    ctx.lineTo(x - 5, y - 4);
    ctx.lineTo(x - 1, y + 4);
    ctx.lineTo(x + 3, y - 4);
    ctx.lineTo(x + 7, y + 4);
    ctx.lineTo(x + 11, y - 4);
    ctx.stroke();

    ctx.fillStyle = '#9E2A2B';
    ctx.fillRect(x - 2.5, y - 9.5, 5, 3.2);
  }
  ctx.restore();

  // 4. International dash-dot borders
  ctx.save();
  ctx.strokeStyle = 'rgba(128, 36, 36, 0.56)';
  ctx.lineWidth = 1.35;
  ctx.setLineDash([7, 3, 1.5, 3]);
  for (const border of atlasGeo.intlBorders) {
    if (!polylineIntersectsRect(border, vis)) continue;
    tracePolyPath(ctx, border, false);
    ctx.stroke();
  }
  ctx.restore();

  // 5. Ordered cased supply highways & cross-tied military railways (native Retina sharpness!)
  for (const road of roadPolylines) {
    if (!polylineIntersectsRect(road, vis)) continue;
    drawCasedRoadSpline(ctx, road);
  }
  for (const rail of railPolylines) {
    if (!polylineIntersectsRect(rail, vis)) continue;
    drawCrossTiedRailSpline(ctx, rail);
  }

  // 6. Sea watermarks
  ctx.save();
  ctx.fillStyle = 'rgba(34, 68, 92, 0.62)';
  ctx.strokeStyle = 'rgba(224, 240, 248, 0.52)';
  ctx.lineWidth = 1.8;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const mark of SEA_LABELS) {
    const pt = geoToWorld(mark.col, mark.row, HEX_SIZE);
    if (pt.x < vis.minX - 110 || pt.x > vis.maxX + 110 || pt.y < vis.minY - 50 || pt.y > vis.maxY + 50) {
      continue;
    }
    ctx.save();
    ctx.translate(pt.x, pt.y);
    if (mark.rot !== 0) ctx.rotate(mark.rot);
    ctx.font = `italic 600 ${String(mark.size)}px Georgia, "Times New Roman", serif`;
    const txt = mark.text.split('').join('\u200A');
    ctx.strokeText(txt, 0, 0);
    ctx.fillText(txt, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // 7. Wide-tracked regional & neutral country typography
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const region of REGION_LABELS) {
    const pt = geoToWorld(region.col, region.row, HEX_SIZE);
    if (pt.x < vis.minX - 110 || pt.x > vis.maxX + 110 || pt.y < vis.minY - 40 || pt.y > vis.maxY + 40) {
      continue;
    }
    ctx.font = region.neutral
      ? `700 ${String(region.size)}px Oswald, "Barlow Condensed", system-ui, sans-serif`
      : `600 ${String(region.size)}px Oswald, "Barlow Condensed", system-ui, sans-serif`;
    ctx.strokeStyle = 'rgba(250, 246, 234, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.fillStyle = region.neutral ? 'rgba(54, 52, 48, 0.56)' : 'rgba(64, 56, 44, 0.48)';
    const spaced = region.text.split('').join(' ');
    ctx.strokeText(spaced, pt.x, pt.y);
    ctx.fillText(spaced, pt.x, pt.y);
  }
  ctx.restore();

  // 8. Curved italic river labels
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const rl of RIVER_LABELS) {
    const pt = geoToWorld(rl.col, rl.row, HEX_SIZE);
    if (pt.x < vis.minX - 60 || pt.x > vis.maxX + 60 || pt.y < vis.minY - 40 || pt.y > vis.maxY + 40) {
      continue;
    }
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(rl.rot);
    ctx.font = rl.major
      ? 'italic 700 8.5px Georgia, "Times New Roman", serif'
      : 'italic 600 7.5px Georgia, "Times New Roman", serif';
    ctx.strokeStyle = 'rgba(250, 246, 234, 0.92)';
    ctx.lineWidth = 2.6;
    ctx.fillStyle = '#1B527A';
    ctx.strokeText(rl.text, 0, 0);
    ctx.fillText(rl.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // 9. Siegfried Line drafting label
  const wwPt = geoToWorld(23.55, 16.5, HEX_SIZE);
  if (wwPt.x >= vis.minX - 80 && wwPt.x <= vis.maxX + 80 && wwPt.y >= vis.minY - 120 && wwPt.y <= vis.maxY + 120) {
    ctx.save();
    ctx.translate(wwPt.x, wwPt.y);
    ctx.rotate(1.48);
    ctx.font = '700 7.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(250, 246, 234, 0.95)';
    ctx.lineWidth = 2.8;
    ctx.fillStyle = '#8A1F21';
    ctx.strokeText('W E S T W A L L   /   S I E G F R I E D   L I N E', 0, 0);
    ctx.fillText('W E S T W A L L   /   S I E G F R I E D   L I N E', 0, 0);
    ctx.restore();
  }

  // 10. Compass rose in the Bay of Biscay
  const compassPt = geoToWorld(2.4, 21.8, HEX_SIZE);
  if (compassPt.x >= vis.minX - 40 && compassPt.x <= vis.maxX + 40 && compassPt.y >= vis.minY - 40 && compassPt.y <= vis.maxY + 40) {
    drawCompassRose(ctx, compassPt.x, compassPt.y, 26);
  }
}

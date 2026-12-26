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
  // Secondary rivers & tributaries for authentic European hydrography
  scheldt: [[18.1, 7.2], [18.8, 7.9], [18.6, 8.8], [17.7, 9.8], [16.9, 10.9]],
  waal: [[19.9, 6.2], [21.3, 6.6], [22.7, 6.7], [23.3, 6.7]],
  orne: [[9.2, 12.2], [9.25, 13.0], [9.15, 13.9], [9.4, 14.7]],
  somme: [[12.2, 9.8], [13.4, 10.8], [14.8, 11.3]],
  marne: [[13.6, 15.1], [15.2, 14.9], [17.0, 15.3], [18.5, 16.5]],
  garonne: [[6.8, 25.5], [7.8, 26.8], [9.3, 28.5], [11.0, 30.8], [11.5, 32.3]],
  dordogne: [[7.1, 25.4], [8.5, 25.6], [10.3, 25.9], [12.1, 26.2]],
  thames: [[12.6, 1.5], [10.8, 1.5], [9.2, 1.4], [7.8, 1.2]],
  saone: [[18.5, 25.2], [18.7, 23.2], [19.1, 21.2], [20.1, 19.5]],
  main: [[25.1, 15.4], [26.3, 15.3], [27.5, 15.9], [28.7, 15.6]],
  neckar: [[24.8, 17.5], [25.8, 18.2], [26.4, 19.5], [25.9, 20.8]],
  weser: [[26.1, 2.5], [26.3, 4.1], [26.6, 6.2], [27.1, 8.6], [27.3, 10.6]],
};

const MINOR_TRIBUTARIES = new Set<string>([
  'scheldt',
  'waal',
  'orne',
  'somme',
  'marne',
  'garonne',
  'dordogne',
  'thames',
  'saone',
  'main',
  'neckar',
  'weser',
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

interface GmtVectorPathCache {
  readonly land: Path2D;
  readonly bocage: Path2D;
  readonly hill1: Path2D;
  readonly hill2: Path2D;
  readonly hill3: Path2D;
  readonly forest: Path2D;
}

let cachedGmtPaths: GmtVectorPathCache | null = null;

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

function buildCompositePath2D(polys: readonly FlatVectorPolygon[]): Path2D {
  const p = new Path2D();
  for (const poly of polys) {
    appendSmoothFlatPolyToPath2D(p, poly);
  }
  return p;
}

function getGmtVectorPaths(): GmtVectorPathCache | null {
  if (typeof Path2D === 'undefined') return null;
  if (cachedGmtPaths === null) {
    cachedGmtPaths = {
      land: buildCompositePath2D(GMT_VECTOR_BASEMAP.land),
      bocage: buildCompositePath2D(GMT_VECTOR_BASEMAP.bocage),
      hill1: buildCompositePath2D(GMT_VECTOR_BASEMAP.hill1),
      hill2: buildCompositePath2D(GMT_VECTOR_BASEMAP.hill2),
      hill3: buildCompositePath2D(GMT_VECTOR_BASEMAP.hill3),
      forest: buildCompositePath2D(GMT_VECTOR_BASEMAP.forest),
    };
  }
  return cachedGmtPaths;
}

/**
 * Clips the active Canvas 2D context strictly inside the high-precision Western Europe landmasses & islands
 * so dynamic hex overlays (Allied tint, Supply, Air/Recon) never spill awkwardly into the sea.
 */
export function clipToAtlasLandmass(
  ctx: CanvasRenderingContext2D,
  atlasGeo: AtlasVectorGeometry,
): void {
  const paths = getGmtVectorPaths();
  if (paths !== null) {
    ctx.clip(paths.land, 'evenodd');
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
  ctx.strokeStyle = 'rgba(248, 244, 234, 0.78)';
  ctx.lineWidth = 3.0;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();

  // Main railway track
  ctx.strokeStyle = 'rgba(48, 46, 42, 0.78)';
  ctx.lineWidth = 1.25;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();

  // Miniature perpendicular railroad cross-ties every 9px
  ctx.strokeStyle = 'rgba(48, 46, 42, 0.62)';
  ctx.lineWidth = 0.9;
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
      ctx.moveTo(px - nx * 2.5, py - ny * 2.5);
      ctx.lineTo(px + nx * 2.5, py + ny * 2.5);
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
  ctx.strokeStyle = 'rgba(136, 114, 82, 0.48)';
  ctx.lineWidth = 2.0;
  tracePolyPath(ctx, pts, false);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(248, 243, 231, 0.88)';
  ctx.lineWidth = 0.85;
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
 * Draws zoom-gated secondary historical towns (Carentan, Saint-Lo, Bayeux, Falaise, Remagen, etc.)
 * directly in world space at native Retina DPI when zoomed in enough for tactical clarity.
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

/**
 * Draws crisp viewport-culled GMT boardgame micro-symbology (bocage hedgerows, forest tree-crown clusters,
 * mountain ridge hachures, and Dutch polder drainage canals) directly at native Retina DPI.
 */
function drawGmtTerrainMicroSymbols(
  ctx: CanvasRenderingContext2D,
  hexes: readonly HexTile[],
  centers: readonly Point2D[],
  vis: ViewportWorldRect,
  zoom: number,
): void {
  const detailAlpha = Math.min(1, Math.max(0.4, (zoom - 0.7) / 0.6));
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    const c = centers[i];
    if (tile === undefined || c === undefined) continue;
    if (c.x < vis.minX || c.x > vis.maxX || c.y < vis.minY || c.y > vis.maxY) continue;

    if (tile.terrain === 'bocage') {
      // Classic GMT Normandy/Brittany bocage: delicate olive hedgerow field dividers + separate shrub pips
      const h1 = deterministicHash2D(tile.col, tile.row, 11);
      const h2 = deterministicHash2D(tile.col, tile.row, 23);
      const rot = (h1 - 0.5) * 0.45;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(rot);
      ctx.strokeStyle = `rgba(76, 102, 48, ${(0.38 * detailAlpha).toFixed(3)})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-11, -5);
      ctx.lineTo(-2, -5);
      ctx.lineTo(-2, 3);
      ctx.moveTo(3, -8);
      ctx.lineTo(3, 1);
      ctx.lineTo(11, 1);
      ctx.moveTo(-8, 7);
      ctx.lineTo(4, 7);
      ctx.stroke();

      // Separate circular shrub clusters (explicit moveTo before each arc so no chord lines appear)
      ctx.fillStyle = `rgba(68, 96, 44, ${(0.44 * detailAlpha).toFixed(3)})`;
      const ox = (h2 - 0.5) * 2.5;
      const shrubs: readonly (readonly [number, number, number])[] = [
        [-8 + ox, -5, 1.35],
        [-2, -1, 1.15],
        [3, -4, 1.3],
        [8.5, 1, 1.35],
        [-3, 7, 1.25],
      ];
      ctx.beginPath();
      for (const [sx, sy, sr] of shrubs) {
        ctx.moveTo(sx + sr, sy);
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    } else if (tile.terrain === 'forest') {
      // Subtle GMT woodland tree-crown stipple inside Ardennes, Vosges, Black Forest
      ctx.save();
      ctx.fillStyle = `rgba(64, 96, 46, ${(0.24 * detailAlpha).toFixed(3)})`;
      ctx.strokeStyle = `rgba(46, 74, 34, ${(0.4 * detailAlpha).toFixed(3)})`;
      ctx.lineWidth = 0.65;
      for (let t = 0; t < 3; t += 1) {
        const hx = deterministicHash2D(tile.col, tile.row, 31 + t * 7) - 0.5;
        const hy = deterministicHash2D(tile.col, tile.row, 53 + t * 11) - 0.5;
        const tx = c.x + hx * 20;
        const ty = c.y + hy * 18;
        const r = 2.6 + deterministicHash2D(tile.col, tile.row, 71 + t) * 1.1;
        ctx.beginPath();
        ctx.arc(tx, ty, r, Math.PI * 0.9, Math.PI * 2.1);
        ctx.arc(tx + r * 0.6, ty + r * 0.12, r * 0.68, Math.PI * 1.15, Math.PI * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else if (tile.terrain === 'rough') {
      // Refined cartographic spot-elevation triangle on select ridge crests (lets the 3-tier contours shine)
      const h = deterministicHash2D(tile.col, tile.row, 97);
      if (h > 0.55) {
        const ox = (deterministicHash2D(tile.col, tile.row, 103) - 0.5) * 10;
        const oy = (deterministicHash2D(tile.col, tile.row, 109) - 0.5) * 10;
        const px = c.x + ox;
        const py = c.y + oy;
        ctx.save();
        ctx.fillStyle = `rgba(104, 70, 36, ${(0.42 * detailAlpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(px, py - 2.6);
        ctx.lineTo(px + 2.5, py + 2.0);
        ctx.lineTo(px - 2.5, py + 2.0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (tile.terrain === 'polder') {
      // Classic horizontal cartographic marsh/polder drainage ticks (Netherlands & Flanders lowlands)
      ctx.save();
      ctx.strokeStyle = `rgba(54, 108, 138, ${(0.36 * detailAlpha).toFixed(3)})`;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      const rows: readonly (readonly [number, number, number])[] = [
        [-9, -6, 6],
        [2, -6, 8],
        [-12, 0, 9],
        [1, 0, 10],
        [-7, 6, 8],
        [4, 6, 6],
      ];
      for (const [rx, ry, len] of rows) {
        ctx.moveTo(c.x + rx, c.y + ry);
        ctx.lineTo(c.x + rx + len, c.y + ry);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Pure-vector Classic GMT Boardgame Print basemap rendered live at native Retina DPI (up to 3x DPR * zoom).
 * Uses pre-compiled smooth quadratic Bezier Path2D layers for 60fps performance and infinite sharpness.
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
  const paths = getGmtVectorPaths();

  // 1. Classic GMT sky-blue sea
  ctx.fillStyle = '#A4C8DE';
  ctx.fillRect(0, 0, bounds.width, bounds.height);

  // 2. Subtle maritime graticule over sea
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
  ctx.restore();

  if (paths === null) return;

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
    ctx.stroke(paths.land);
  }
  ctx.restore();

  // 4. Bright cream-ivory GMT open-terrain landmass fill
  ctx.save();
  ctx.fillStyle = '#F4EEDB';
  ctx.fill(paths.land, 'evenodd');

  // 5. Clip all interior terrain layers & rivers strictly inside the exact vector coastline
  ctx.clip(paths.land, 'evenodd');

  // 5a. Light-olive bocage / rolling countryside
  ctx.fillStyle = 'rgba(213, 222, 178, 0.74)';
  ctx.fill(paths.bocage, 'evenodd');

  // 5b. 3-tier stepped topographic hypsometric elevation contours (Foothills -> Highlands -> Peaks)
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(229, 210, 166, 0.78)';
  ctx.fill(paths.hill1, 'evenodd');
  ctx.strokeStyle = 'rgba(176, 144, 92, 0.62)';
  ctx.lineWidth = 0.58;
  ctx.stroke(paths.hill1);

  ctx.fillStyle = 'rgba(207, 174, 120, 0.82)';
  ctx.fill(paths.hill2, 'evenodd');
  ctx.strokeStyle = 'rgba(146, 108, 60, 0.68)';
  ctx.lineWidth = 0.62;
  ctx.stroke(paths.hill2);

  ctx.fillStyle = 'rgba(181, 138, 84, 0.84)';
  ctx.fill(paths.hill3, 'evenodd');
  ctx.strokeStyle = 'rgba(120, 82, 42, 0.72)';
  ctx.lineWidth = 0.68;
  ctx.stroke(paths.hill3);

  // 5c. Rich GMT woodland canopies (Ardennes, Vosges, Black Forest, Normandy/Germany woods)
  ctx.fillStyle = 'rgba(144, 176, 114, 0.85)';
  ctx.fill(paths.forest, 'evenodd');
  ctx.strokeStyle = 'rgba(72, 104, 52, 0.76)';
  ctx.lineWidth = 0.78;
  ctx.stroke(paths.forest);

  // 5d. Subtle neutral-country paper tint (Britain, Denmark, Switzerland, Spain, Italy)
  ctx.fillStyle = 'rgba(206, 202, 188, 0.34)';
  for (const poly of atlasGeo.neutralPolys) {
    tracePolyPath(ctx, poly, true);
    ctx.fill();
  }

  // 5e. Native Retina GMT terrain micro-symbols (bocage hedgerows, woodland crowns, hachures, polders)
  drawGmtTerrainMicroSymbols(ctx, hexes, centers, vis, zoom);

  // 5f. Razor-sharp vector rivers & tributaries (Rhine, Meuse, Moselle, Seine, Loire, Rhone, Scheldt, etc.)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [name, pts] of Object.entries(atlasGeo.rivers)) {
    if (!polylineIntersectsRect(pts, vis)) continue;
    const isMinor = MINOR_TRIBUTARIES.has(name);
    const isRhine = name === 'rhine';
    if (isMinor) {
      ctx.strokeStyle = '#3B749E';
      ctx.lineWidth = 1.25;
      tracePolyPath(ctx, pts, false);
      ctx.stroke();
    } else {
      // Crisp dark-slate casing + bright GMT cobalt river core
      ctx.strokeStyle = '#214A6A';
      ctx.lineWidth = isRhine ? 4.2 : 2.6;
      tracePolyPath(ctx, pts, false);
      ctx.stroke();

      ctx.strokeStyle = isRhine ? '#64A3D0' : '#5D9BC8';
      ctx.lineWidth = isRhine ? 2.5 : 1.45;
      tracePolyPath(ctx, pts, false);
      ctx.stroke();
    }
  }

  ctx.restore();

  // 6. Razor-sharp engraved ink coastline around every landmass & island
  ctx.save();
  ctx.strokeStyle = '#203442';
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke(paths.land);
  ctx.restore();
}

/**
 * Draws all high-frequency cartographic ink & typography LIVE at native Retina DPR (dpr * zoom)
 * with viewport culling so every hex line, railway cross-tie, border dash, and label stays
 * 100% razor-sharp at any zoom level with zero bitmap blur.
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
  _zoom: number,
): void {
  // 1. Crisp translucent GMT tactical hex grid on visible playable land hexes only
  ctx.save();
  ctx.strokeStyle = 'rgba(36, 44, 48, 0.21)';
  ctx.lineWidth = 0.62;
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

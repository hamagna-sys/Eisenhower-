// Layer 2 — Declarative 30x38 Western Front Hex Map Data Pack.
// Imports ONLY from ../engine/types.ts (strict zero-cycle Layer 2 DAG, DOM-free & deterministic).

import {
  ANTWERP_HEX,
  MAP_COLS,
  MAP_HEX_COUNT,
  MAP_ROWS,
  SCHELDT_ESTUARY_HEXES,
} from '../engine/types.ts';
import type {
  HexCoord,
  HexDirection,
  HexTile,
  RiverName,
  SectorAnchor,
  TerrainType,
} from '../engine/types.ts';

export { ANTWERP_HEX, MAP_COLS, MAP_HEX_COUNT, MAP_ROWS, SCHELDT_ESTUARY_HEXES };

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    const nested = (value as Record<string, unknown>)[key];
    if (nested !== null && typeof nested === 'object' && !Object.isFrozen(nested)) {
      deepFreeze(nested);
    }
  }
  return value;
}

export type HexTuple = readonly [number, number];
export type RiverHexPair = readonly [HexTuple, HexTuple];

export interface CityAnchorDef {
  readonly name: string;
  readonly col: number;
  readonly row: number;
  readonly country: 'France' | 'Belgium' | 'Netherlands' | 'Germany';
  readonly portCapacity: number;
  readonly vpValue: number;
  readonly fortLevel: 0 | 1 | 2;
  readonly supplySource?: 'axis';
}

// Clockwise flat-top axial direction deltas: 0=N, 1=NE, 2=SE, 3=S, 4=SW, 5=NW
const AXIAL_DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
] as const;

const HEX_DIRECTIONS: readonly HexDirection[] = [0, 1, 2, 3, 4, 5] as const;

const ASCII_TO_TERRAIN: Readonly<Record<string, TerrainType>> = {
  '.': 'clear',
  b: 'bocage',
  f: 'forest',
  r: 'rough',
  U: 'urban',
  p: 'polder',
  W: 'westwall',
  '~': 'sea',
  '#': 'border_neutral',
};

// Exact 38-row x 30-col declarative Western Front terrain mask (1,140 hexes; 578 passable land hexes)
const TERRAIN_ROWS: readonly string[] = [
  '~############~~~~~~~~~~~~~~###', // 00
  '~############~~~~~~~~~~~~~~###', // 01
  '~#############~~~~~~~~~~~.....', // 02
  '~~~###########~~~~~~~~~~......', // 03
  '~~~~~#######~~~~~~~~~pppp.....', // 04
  '~~~~~~~~~~~~~~~~~~~~ppp.......', // 05
  '~~~~~~~~~~~~~~~~~~~~pU........', // 06
  '~~~~~~~~~~~~~~~ppUppp..W......', // 07
  '~~~~~~~~~~~~~.U.pppU...W.U....', // 08
  '~~~~~~~~~~~~...........W......', // 09
  '~~~~~~~~~~~........U...W......', // 10
  '~~~~~~~U~~............UWU.....', // 11
  '~~~~~~bb............ffWW......', // 12
  '~~~~~~bbbUb.........fUfWr.....', // 13
  '~~~~~..bbbb.........fffWr.....', // 14
  '~~~bbbbbb....U.......f.Wr.U...', // 15
  '~~Ubbbbbb.............UW......', // 16
  '~~bbbbbbb...............W.....', // 17
  '~~~bbbbbb.............ffW.....', // 18
  '~~~~Ubbbb.............ffW.....', // 19
  '~~~~~.................ffWfU...', // 20
  '~~~~~.................ffWff...', // 21
  '~~~~~~.................fWff...', // 22
  '~~~~~~......rrrrrr....####....', // 23
  '~~~~~~......rrrrrr....#####.U.', // 24
  '~~~~~~~.....rrrrrrU...#####...', // 25
  '~~~~~~~U....rrrrrr..rr########', // 26
  '~~~~~~~.....rrrrrr..rr########', // 27
  '~~~~~~~.....rrrrrr..rr########', // 28
  '~~~~~~~.....rrrrrr..rr########', // 29
  '~~~~~~~..............r########', // 30
  '~~~~~~~....U.........r########', // 31
  '~~~~~~rrrrrrrr.....U..r#######', // 32
  '~~~~~~########~~~~~~U~~#######', // 33
  '##############~~~~~~~~~#######', // 34
  '##############~~~~~~~~~#######', // 35
  '##############~~~~~~~~~#######', // 36
  '##############~~~~~~~~~#######', // 37
] as const;

export const CITY_ANCHORS: readonly CityAnchorDef[] = deepFreeze([
  { name: 'Brest', col: 2, row: 16, country: 'France', portCapacity: 20, vpValue: 0, fortLevel: 1 },
  {
    name: 'Quiberon / Lorient',
    col: 4,
    row: 19,
    country: 'France',
    portCapacity: 15,
    vpValue: 0,
    fortLevel: 0,
  },
  {
    name: 'Cherbourg',
    col: 7,
    row: 11,
    country: 'France',
    portCapacity: 25,
    vpValue: 0,
    fortLevel: 1,
  },
  {
    name: 'Caen / Bayeux',
    col: 9,
    row: 13,
    country: 'France',
    portCapacity: 10,
    vpValue: 0,
    fortLevel: 0,
  },
  { name: 'Paris', col: 13, row: 15, country: 'France', portCapacity: 0, vpValue: 10, fortLevel: 0 },
  {
    name: 'Bordeaux',
    col: 7,
    row: 26,
    country: 'France',
    portCapacity: 15,
    vpValue: 0,
    fortLevel: 0,
  },
  {
    name: 'Toulouse',
    col: 11,
    row: 31,
    country: 'France',
    portCapacity: 0,
    vpValue: 0,
    fortLevel: 0,
  },
  { name: 'Lyon', col: 18, row: 25, country: 'France', portCapacity: 0, vpValue: 0, fortLevel: 0 },
  {
    name: 'Marseille',
    col: 19,
    row: 32,
    country: 'France',
    portCapacity: 25,
    vpValue: 0,
    fortLevel: 0,
  },
  {
    name: 'Toulon',
    col: 20,
    row: 33,
    country: 'France',
    portCapacity: 15,
    vpValue: 0,
    fortLevel: 1,
  },
  {
    name: 'Calais / Boulogne',
    col: 14,
    row: 8,
    country: 'France',
    portCapacity: 20,
    vpValue: 0,
    fortLevel: 1,
  },
  {
    name: 'Ostend / Zeebrugge',
    col: 17,
    row: 7,
    country: 'Belgium',
    portCapacity: 15,
    vpValue: 0,
    fortLevel: 1,
  },
  {
    name: 'Antwerp',
    col: 19,
    row: 8,
    country: 'Belgium',
    portCapacity: 60,
    vpValue: 15,
    fortLevel: 0,
  },
  {
    name: 'Brussels',
    col: 19,
    row: 10,
    country: 'Belgium',
    portCapacity: 0,
    vpValue: 5,
    fortLevel: 0,
  },
  {
    name: 'Arnhem',
    col: 21,
    row: 6,
    country: 'Netherlands',
    portCapacity: 0,
    vpValue: 10,
    fortLevel: 0,
  },
  {
    name: 'Bastogne',
    col: 21,
    row: 13,
    country: 'Belgium',
    portCapacity: 0,
    vpValue: 5,
    fortLevel: 0,
  },
  { name: 'Metz', col: 22, row: 16, country: 'France', portCapacity: 0, vpValue: 5, fortLevel: 1 },
  {
    name: 'Aachen',
    col: 22,
    row: 11,
    country: 'Germany',
    portCapacity: 0,
    vpValue: 10,
    fortLevel: 2,
  },
  {
    name: 'Cologne / Bonn',
    col: 24,
    row: 11,
    country: 'Germany',
    portCapacity: 0,
    vpValue: 15,
    fortLevel: 0,
  },
  {
    name: 'Ruhr (Essen/Dortmund)',
    col: 25,
    row: 8,
    country: 'Germany',
    portCapacity: 0,
    vpValue: 25,
    fortLevel: 0,
    supplySource: 'axis',
  },
  {
    name: 'Frankfurt',
    col: 26,
    row: 15,
    country: 'Germany',
    portCapacity: 0,
    vpValue: 0,
    fortLevel: 0,
    supplySource: 'axis',
  },
  {
    name: 'Stuttgart',
    col: 26,
    row: 20,
    country: 'Germany',
    portCapacity: 0,
    vpValue: 0,
    fortLevel: 0,
    supplySource: 'axis',
  },
  {
    name: 'Munich',
    col: 28,
    row: 24,
    country: 'Germany',
    portCapacity: 0,
    vpValue: 0,
    fortLevel: 0,
    supplySource: 'axis',
  },
] as const);

// Exact 41 airtight Rhine pairs forming a single continuous hex-edge cut matching isEastOfRhine
// (Lower Rhine past Arnhem -> Wesel/Ruhr -> Cologne/Bonn -> Remagen -> Koblenz -> Mainz -> Swiss border)
export const RHINE_RIVER_PAIRS: readonly RiverHexPair[] = deepFreeze([
  // Lower Rhine (North Sea mouth past Arnhem to Wesel)
  [
    [20, 6],
    [20, 5],
  ],
  [
    [20, 6],
    [21, 5],
  ],
  [
    [21, 6],
    [21, 5],
  ],
  [
    [22, 6],
    [21, 5],
  ],
  [
    [22, 6],
    [22, 5],
  ],
  [
    [22, 6],
    [23, 5],
  ],
  [
    [22, 6],
    [23, 6],
  ],
  [
    [22, 7],
    [23, 6],
  ],
  [
    [23, 7],
    [23, 6],
  ],
  [
    [23, 7],
    [24, 7],
  ],
  // Main Rhine (N-S, West Bank col 24 <-> East Bank col 25)
  [
    [24, 8],
    [24, 7],
  ],
  [
    [24, 8],
    [25, 7],
  ],
  [
    [24, 8],
    [25, 8],
  ],
  [
    [24, 9],
    [25, 8],
  ],
  [
    [24, 9],
    [25, 9],
  ],
  [
    [24, 10],
    [25, 9],
  ],
  [
    [24, 10],
    [25, 10],
  ],
  [
    [24, 11],
    [25, 10],
  ],
  [
    [24, 11],
    [25, 11],
  ],
  [
    [24, 12],
    [25, 11],
  ],
  [
    [24, 12],
    [25, 12],
  ],
  [
    [24, 13],
    [25, 12],
  ],
  [
    [24, 13],
    [25, 13],
  ],
  [
    [24, 14],
    [25, 13],
  ],
  [
    [24, 14],
    [25, 14],
  ],
  [
    [24, 15],
    [25, 14],
  ],
  [
    [24, 15],
    [25, 15],
  ],
  [
    [24, 16],
    [25, 15],
  ],
  [
    [24, 16],
    [25, 16],
  ],
  [
    [24, 17],
    [25, 16],
  ],
  [
    [24, 17],
    [25, 17],
  ],
  [
    [24, 18],
    [25, 17],
  ],
  [
    [24, 18],
    [25, 18],
  ],
  [
    [24, 19],
    [25, 18],
  ],
  [
    [24, 19],
    [25, 19],
  ],
  [
    [24, 20],
    [25, 19],
  ],
  [
    [24, 20],
    [25, 20],
  ],
  [
    [24, 21],
    [25, 20],
  ],
  [
    [24, 21],
    [25, 21],
  ],
  [
    [24, 22],
    [25, 21],
  ],
  [
    [24, 22],
    [25, 22],
  ],
] as const);

export const RIVER_NETWORKS: Readonly<Record<RiverName, readonly RiverHexPair[]>> = deepFreeze({
  rhine: RHINE_RIVER_PAIRS,
  // Continuous 17-pair Seine polyline (Le Havre -> Rouen -> Paris -> Upper Seine)
  seine: [
    [
      [10, 12],
      [10, 13],
    ],
    [
      [11, 12],
      [10, 13],
    ],
    [
      [11, 12],
      [11, 13],
    ],
    [
      [12, 13],
      [11, 13],
    ],
    [
      [12, 13],
      [12, 14],
    ],
    [
      [13, 13],
      [12, 14],
    ],
    [
      [13, 14],
      [12, 14],
    ],
    [
      [13, 14],
      [12, 15],
    ],
    [
      [13, 14],
      [13, 15],
    ],
    [
      [14, 15],
      [13, 15],
    ],
    [
      [14, 15],
      [14, 16],
    ],
    [
      [15, 15],
      [14, 16],
    ],
    [
      [15, 16],
      [14, 16],
    ],
    [
      [15, 16],
      [14, 17],
    ],
    [
      [15, 16],
      [15, 17],
    ],
    [
      [16, 17],
      [15, 17],
    ],
    [
      [16, 17],
      [16, 18],
    ],
  ],
  // Continuous 21-pair Loire polyline (St-Nazaire -> Tours -> Orleans -> Nevers)
  loire: [
    [
      [5, 20],
      [5, 21],
    ],
    [
      [5, 20],
      [6, 21],
    ],
    [
      [6, 20],
      [6, 21],
    ],
    [
      [7, 20],
      [6, 21],
    ],
    [
      [7, 20],
      [7, 21],
    ],
    [
      [7, 20],
      [8, 21],
    ],
    [
      [8, 20],
      [8, 21],
    ],
    [
      [9, 20],
      [8, 21],
    ],
    [
      [9, 20],
      [9, 21],
    ],
    [
      [9, 20],
      [10, 21],
    ],
    [
      [10, 20],
      [10, 21],
    ],
    [
      [10, 20],
      [11, 20],
    ],
    [
      [11, 19],
      [11, 20],
    ],
    [
      [11, 19],
      [12, 20],
    ],
    [
      [12, 19],
      [12, 20],
    ],
    [
      [13, 19],
      [12, 20],
    ],
    [
      [13, 19],
      [13, 20],
    ],
    [
      [14, 20],
      [13, 20],
    ],
    [
      [14, 20],
      [14, 21],
    ],
    [
      [15, 20],
      [14, 21],
    ],
    [
      [15, 20],
      [15, 21],
    ],
  ],
  rhone: [
    [
      [21, 24],
      [20, 25],
    ],
    [
      [20, 24],
      [20, 25],
    ],
    [
      [19, 24],
      [20, 25],
    ],
    [
      [19, 24],
      [19, 25],
    ],
    [
      [18, 25],
      [19, 25],
    ],
    [
      [18, 26],
      [19, 25],
    ],
    [
      [18, 26],
      [19, 26],
    ],
    [
      [18, 27],
      [19, 26],
    ],
    [
      [18, 27],
      [19, 27],
    ],
    [
      [18, 28],
      [19, 27],
    ],
    [
      [18, 28],
      [19, 28],
    ],
    [
      [18, 29],
      [19, 28],
    ],
    [
      [18, 29],
      [19, 29],
    ],
    [
      [18, 30],
      [19, 29],
    ],
    [
      [18, 30],
      [19, 30],
    ],
    [
      [18, 31],
      [19, 30],
    ],
    [
      [18, 31],
      [19, 31],
    ],
    [
      [18, 32],
      [19, 31],
    ],
    [
      [18, 32],
      [19, 32],
    ],
  ],
  meuse: [
    [
      [20, 16],
      [21, 16],
    ],
    [
      [20, 16],
      [21, 15],
    ],
    [
      [20, 15],
      [21, 15],
    ],
    [
      [20, 15],
      [21, 14],
    ],
    [
      [20, 14],
      [21, 14],
    ],
    [
      [20, 14],
      [21, 13],
    ],
    [
      [20, 13],
      [21, 13],
    ],
    [
      [20, 13],
      [21, 12],
    ],
    [
      [20, 12],
      [21, 12],
    ],
    [
      [20, 12],
      [21, 11],
    ],
    [
      [20, 11],
      [21, 11],
    ],
    [
      [20, 11],
      [21, 10],
    ],
    [
      [20, 10],
      [21, 10],
    ],
    [
      [20, 10],
      [21, 9],
    ],
    [
      [20, 9],
      [21, 9],
    ],
    [
      [20, 9],
      [21, 8],
    ],
    [
      [20, 8],
      [21, 8],
    ],
    [
      [20, 8],
      [21, 7],
    ],
    [
      [20, 7],
      [21, 7],
    ],
    [
      [21, 6],
      [21, 7],
    ],
  ],
  // Continuous 16-pair Moselle polyline (Vosges -> Metz -> Trier -> Koblenz Rhine confluence)
  moselle: [
    [
      [22, 19],
      [23, 19],
    ],
    [
      [22, 19],
      [23, 18],
    ],
    [
      [22, 18],
      [23, 18],
    ],
    [
      [22, 18],
      [23, 17],
    ],
    [
      [22, 17],
      [23, 17],
    ],
    [
      [22, 17],
      [23, 16],
    ],
    [
      [22, 16],
      [23, 16],
    ],
    [
      [22, 16],
      [23, 15],
    ],
    [
      [22, 15],
      [23, 15],
    ],
    [
      [22, 15],
      [23, 14],
    ],
    [
      [22, 14],
      [23, 14],
    ],
    [
      [22, 14],
      [23, 13],
    ],
    [
      [22, 13],
      [23, 13],
    ],
    [
      [23, 12],
      [23, 13],
    ],
    [
      [23, 12],
      [24, 13],
    ],
    [
      [24, 12],
      [24, 13],
    ],
  ],
} as const);

export const RAIL_CORRIDORS: readonly (readonly HexTuple[])[] = deepFreeze([
  // 1. Normandy Trunk: Cherbourg -> Caen -> Paris
  [
    [7, 11],
    [8, 12],
    [9, 13],
    [11, 14],
    [13, 15],
  ],
  // 2. Brittany Trunk & Quiberon branch: Brest/Quiberon -> Paris
  [
    [2, 16],
    [4, 17],
    [6, 17],
    [9, 16],
    [13, 15],
  ],
  [
    [4, 19],
    [6, 17],
  ],
  // 3. Pas-de-Calais Trunk: Calais -> Amiens -> Paris
  [
    [14, 8],
    [13, 10],
    [13, 12],
    [13, 15],
  ],
  // 4. North Sea / Benelux Coastal Trunk: Calais -> Ostend -> Scheldt -> Antwerp -> Arnhem
  [
    [14, 8],
    [15, 7],
    [16, 7],
    [17, 7],
    [18, 8],
    [19, 8],
    [20, 7],
    [21, 6],
  ],
  // 5. Paris-Brussels-Antwerp
  [
    [13, 15],
    [16, 13],
    [19, 10],
    [19, 8],
  ],
  // 6. Brussels-Aachen-Cologne-Ruhr
  [
    [19, 10],
    [21, 11],
    [22, 11],
    [24, 11],
    [25, 8],
  ],
  // 7. Paris-Metz-Frankfurt
  [
    [13, 15],
    [17, 15],
    [22, 16],
    [24, 16],
    [26, 15],
  ],
  // 8. SW & Southern Trunk: Bordeaux <-> Paris, Bordeaux <-> Toulouse <-> Marseille <-> Toulon
  [
    [7, 26],
    [9, 21],
    [11, 18],
    [13, 15],
  ],
  [
    [7, 26],
    [9, 29],
    [11, 31],
    [15, 32],
    [19, 32],
    [20, 33],
  ],
  // 9. Rhone-Lorraine Trunk & Burgundy branch: Marseille -> Lyon -> Metz / Paris
  [
    [19, 32],
    [19, 29],
    [18, 25],
    [19, 21],
    [21, 18],
    [22, 16],
  ],
  [
    [19, 21],
    [16, 18],
    [13, 15],
  ],
  // 10. German Railhead Backbone: Arnhem -> Ruhr -> Cologne -> Frankfurt -> Stuttgart -> Munich
  [
    [21, 6],
    [23, 7],
    [25, 8],
    [25, 11],
    [24, 11],
    [25, 13],
    [26, 15],
    [26, 18],
    [26, 20],
    [27, 22],
    [28, 24],
  ],
  // 11. Ardennes Spur: Brussels -> Bastogne -> Metz
  [
    [19, 10],
    [20, 12],
    [21, 13],
    [22, 16],
  ],
] as const);

export const ROAD_ONLY_CORRIDORS: readonly (readonly HexTuple[])[] = deepFreeze([
  // Beachhead feeders
  [
    [12, 9],
    [13, 8],
    [14, 8],
  ],
  [
    [3, 18],
    [4, 19],
  ],
  [
    [9, 12],
    [9, 13],
  ],
  [
    [8, 12],
    [8, 13],
    [9, 13],
    [10, 13],
  ],
  // Western Cotentin coastal road (Cherbourg -> La Haye-du-Puits -> Coutances -> Avranches -> Brittany trunk)
  [
    [7, 11],
    [6, 12],
    [6, 13],
    [6, 14],
    [7, 14],
    [7, 16],
  ],
  // Scheldt coastal road
  [
    [17, 7],
    [18, 7],
    [18, 8],
  ],
  // Ardennes / Eifel / Remagen roads
  [
    [21, 13],
    [23, 13],
    [24, 12],
    [24, 11],
  ],
  [
    [21, 13],
    [22, 11],
  ],
  // Alsace-Stuttgart road
  [
    [22, 16],
    [24, 19],
    [26, 20],
  ],
] as const);

export const SECTOR_ANCHORS: readonly SectorAnchor[] = deepFreeze([
  { id: 'NORTH', label: 'North (Benelux / Ruhr)', coord: { col: 19, row: 9 } },
  { id: 'CENTER', label: 'Center (France / Lorraine)', coord: { col: 15, row: 15 } },
  { id: 'SOUTH', label: 'South (Rhone / Dragoon)', coord: { col: 18, row: 28 } },
] as const);

// ---------------------------------------------------------------------------
// Internal Odd-q Geometry & Deterministic Map Builders (No Layer 1 Imports)
// ---------------------------------------------------------------------------

function isInBounds(col: number, row: number): boolean {
  return (
    Number.isInteger(col) &&
    Number.isInteger(row) &&
    col >= 0 &&
    col < MAP_COLS &&
    row >= 0 &&
    row < MAP_ROWS
  );
}

function tileIndex(col: number, row: number): number {
  return row * MAP_COLS + col;
}

function isPassable(terrain: TerrainType): boolean {
  return terrain !== 'sea' && terrain !== 'border_neutral';
}

function oddQToAxial(col: number, row: number): { readonly q: number; readonly r: number } {
  return {
    q: col,
    r: row - (col - (col & 1)) / 2,
  };
}

function axialToOddQ(q: number, r: number): HexCoord {
  return {
    col: q,
    row: r + (q - (q & 1)) / 2,
  };
}

function oppositeDirection(dir: HexDirection): HexDirection {
  return ((dir + 3) % 6) as HexDirection;
}

function getEdgeDirection(a: HexTuple, b: HexTuple): HexDirection | -1 {
  const aa = oddQToAxial(a[0], a[1]);
  const bb = oddQToAxial(b[0], b[1]);
  const dq = bb.q - aa.q;
  const dr = bb.r - aa.r;
  for (const dir of HEX_DIRECTIONS) {
    const delta = AXIAL_DIRECTIONS[dir];
    if (delta !== undefined && delta[0] === dq && delta[1] === dr) {
      return dir;
    }
  }
  return -1;
}

function getNeighborCoord(col: number, row: number, dir: HexDirection): HexCoord | null {
  const delta = AXIAL_DIRECTIONS[dir];
  if (delta === undefined) {
    return null;
  }
  const axial = oddQToAxial(col, row);
  const neighbor = axialToOddQ(axial.q + delta[0], axial.r + delta[1]);
  return isInBounds(neighbor.col, neighbor.row) ? neighbor : null;
}

function getMaskTerrain(col: number, row: number): TerrainType {
  const rowStr = TERRAIN_ROWS[row];
  if (rowStr === undefined) {
    throw new Error(`Invalid terrain row ${String(row)}`);
  }
  const ch = rowStr[col];
  if (ch === undefined) {
    throw new Error(`Invalid terrain col ${String(col)} at row ${String(row)}`);
  }
  const terrain = ASCII_TO_TERRAIN[ch];
  if (terrain === undefined) {
    throw new Error(`Unknown terrain symbol '${ch}' at (${String(col)},${String(row)})`);
  }
  return terrain;
}

export function isEastOfRhine(col: number, row: number): boolean {
  if (!isInBounds(col, row)) {
    return false;
  }
  if (!isPassable(getMaskTerrain(col, row))) {
    return false;
  }
  if (row <= 5) {
    return true;
  }
  if (row === 6) {
    return col >= 23;
  }
  if (row === 7) {
    return col >= 24;
  }
  if (row >= 8 && row <= 25) {
    return col >= 25;
  }
  return false;
}

function addRiverBorder(
  tiles: HexTile[],
  a: HexTuple,
  b: HexTuple,
  riverName: RiverName,
): void {
  if (!isInBounds(a[0], a[1]) || !isInBounds(b[0], b[1])) {
    throw new Error(
      `River '${riverName}' pair out of bounds: (${String(a[0])},${String(a[1])})-(${String(b[0])},${String(b[1])})`,
    );
  }
  const dirAB = getEdgeDirection(a, b);
  if (dirAB === -1) {
    throw new Error(
      `River '${riverName}' pair is not adjacent: (${String(a[0])},${String(a[1])})-(${String(b[0])},${String(b[1])})`,
    );
  }
  const tileA = tiles[tileIndex(a[0], a[1])];
  const tileB = tiles[tileIndex(b[0], b[1])];
  if (tileA === undefined || tileB === undefined) {
    throw new Error(`River '${riverName}' references missing tile`);
  }
  if (!isPassable(tileA.terrain) || !isPassable(tileB.terrain)) {
    throw new Error(
      `River '${riverName}' touches impassable terrain: (${String(a[0])},${String(a[1])})[${tileA.terrain}]-(${String(b[0])},${String(b[1])})[${tileB.terrain}]`,
    );
  }

  const dirBA = oppositeDirection(dirAB);
  if (!tileA.riverEdges.includes(dirAB)) {
    tileA.riverEdges.push(dirAB);
    tileA.riverEdges.sort((x, y) => x - y);
  }
  if (!tileB.riverEdges.includes(dirBA)) {
    tileB.riverEdges.push(dirBA);
    tileB.riverEdges.sort((x, y) => x - y);
  }

  tileA.riverNames ??= {};
  tileB.riverNames ??= {};

  const existingA = tileA.riverNames[dirAB];
  if (existingA !== undefined && existingA !== riverName) {
    throw new Error(
      `Conflicting river names '${existingA}' vs '${riverName}' on (${String(a[0])},${String(a[1])}) dir ${String(dirAB)}`,
    );
  }
  const existingB = tileB.riverNames[dirBA];
  if (existingB !== undefined && existingB !== riverName) {
    throw new Error(
      `Conflicting river names '${existingB}' vs '${riverName}' on (${String(b[0])},${String(b[1])}) dir ${String(dirBA)}`,
    );
  }

  tileA.riverNames[dirAB] = riverName;
  tileB.riverNames[dirBA] = riverName;
}

function findShortestLandBfsPath(
  tiles: readonly HexTile[],
  start: HexTuple,
  end: HexTuple,
): HexCoord[] {
  const startIdx = tileIndex(start[0], start[1]);
  const endIdx = tileIndex(end[0], end[1]);
  const startTile = tiles[startIdx];
  const endTile = tiles[endIdx];
  if (
    startTile === undefined ||
    endTile === undefined ||
    !isPassable(startTile.terrain) ||
    !isPassable(endTile.terrain)
  ) {
    throw new Error(
      `Corridor endpoint impassable or out of bounds: (${String(start[0])},${String(start[1])})->(${String(end[0])},${String(end[1])})`,
    );
  }
  if (startIdx === endIdx) {
    return [{ col: start[0], row: start[1] }];
  }

  const visited = new Uint8Array(MAP_HEX_COUNT);
  const parent = new Int32Array(MAP_HEX_COUNT);
  parent.fill(-1);

  const queue: number[] = [startIdx];
  visited[startIdx] = 1;
  let head = 0;

  while (head < queue.length) {
    const curIdx = queue[head];
    head += 1;
    if (curIdx === undefined) break;
    if (curIdx === endIdx) {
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

    const curRow = Math.floor(curIdx / MAP_COLS);
    const curCol = curIdx - curRow * MAP_COLS;
    for (const dir of HEX_DIRECTIONS) {
      const neighbor = getNeighborCoord(curCol, curRow, dir);
      if (neighbor === null) continue;
      const nIdx = tileIndex(neighbor.col, neighbor.row);
      if (visited[nIdx] === 1) continue;
      const nTile = tiles[nIdx];
      if (nTile === undefined || !isPassable(nTile.terrain)) continue;
      visited[nIdx] = 1;
      parent[nIdx] = curIdx;
      queue.push(nIdx);
    }
  }

  throw new Error(
    `No passable land path between (${String(start[0])},${String(start[1])}) and (${String(end[0])},${String(end[1])})`,
  );
}

function rasterizeCorridor(
  tiles: HexTile[],
  waypoints: readonly HexTuple[],
  kind: 'rail' | 'road',
): void {
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const from = waypoints[i];
    const to = waypoints[i + 1];
    if (from === undefined || to === undefined) continue;
    const segment = findShortestLandBfsPath(tiles, from, to);
    for (const coord of segment) {
      const tile = tiles[tileIndex(coord.col, coord.row)];
      if (tile === undefined) continue;
      tile.hasRoad = true;
      if (kind === 'rail') {
        tile.hasRail = true;
      }
    }
  }
}

function buildCanonicalMapTiles(): HexTile[] {
  if (TERRAIN_ROWS.length !== MAP_ROWS) {
    throw new Error(
      `TERRAIN_ROWS length mismatch: expected ${String(MAP_ROWS)}, got ${String(TERRAIN_ROWS.length)}`,
    );
  }

  const tiles: HexTile[] = [];
  for (let row = 0; row < MAP_ROWS; row += 1) {
    const rowStr = TERRAIN_ROWS[row];
    if (rowStr === undefined || rowStr.length !== MAP_COLS) {
      throw new Error(
        `TERRAIN_ROWS[${String(row)}] width mismatch: expected ${String(MAP_COLS)}, got ${String(rowStr?.length ?? 0)}`,
      );
    }
    for (let col = 0; col < MAP_COLS; col += 1) {
      const terrain = getMaskTerrain(col, row);
      const passable = isPassable(terrain);
      tiles.push({
        col,
        row,
        terrain,
        owner: passable ? 'axis' : 'neutral',
        vpValue: 0,
        portCapacity: 0,
        portActive: false,
        hasRoad: false,
        hasRail: false,
        railDamaged: false,
        riverEdges: [],
        isEastOfRhine: isEastOfRhine(col, row),
        interdictedTurns: 0,
        carpetBombedTurn: null,
        fortLevel: terrain === 'westwall' ? 2 : 0,
      });
    }
  }

  if (tiles.length !== MAP_HEX_COUNT) {
    throw new Error(`Expected ${String(MAP_HEX_COUNT)} tiles, built ${String(tiles.length)}`);
  }

  for (const city of CITY_ANCHORS) {
    const tile = tiles[tileIndex(city.col, city.row)];
    if (tile === undefined) {
      throw new Error(`City '${city.name}' out of bounds`);
    }
    if (tile.terrain !== 'urban') {
      throw new Error(
        `City '${city.name}' at (${String(city.col)},${String(city.row)}) expected terrain 'urban', got '${tile.terrain}'`,
      );
    }
    tile.cityName = city.name;
    tile.portCapacity = city.portCapacity;
    tile.portActive = false;
    tile.vpValue = city.vpValue;
    tile.fortLevel = city.fortLevel;
    if (city.supplySource !== undefined) {
      tile.supplySource = city.supplySource;
    }
  }

  const riverOrder: readonly RiverName[] = ['rhine', 'seine', 'loire', 'rhone', 'meuse', 'moselle'];
  for (const riverName of riverOrder) {
    for (const [a, b] of RIVER_NETWORKS[riverName]) {
      addRiverBorder(tiles, a, b, riverName);
    }
  }

  for (const corridor of RAIL_CORRIDORS) {
    rasterizeCorridor(tiles, corridor, 'rail');
  }
  for (const corridor of ROAD_ONLY_CORRIDORS) {
    rasterizeCorridor(tiles, corridor, 'road');
  }

  return tiles;
}

function cloneHexTile(tile: HexTile): HexTile {
  return {
    ...tile,
    riverEdges: [...tile.riverEdges],
    ...(tile.riverNames !== undefined ? { riverNames: { ...tile.riverNames } } : {}),
  };
}

const CANONICAL_WESTERN_FRONT_HEXES: readonly HexTile[] = deepFreeze(buildCanonicalMapTiles());

export const WESTERN_FRONT_HEXES: readonly HexTile[] = CANONICAL_WESTERN_FRONT_HEXES;

export function buildWesternFrontMap(): HexTile[] {
  return CANONICAL_WESTERN_FRONT_HEXES.map(cloneHexTile);
}

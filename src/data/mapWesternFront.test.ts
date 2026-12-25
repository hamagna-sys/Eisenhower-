import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  crossesRhine,
  crossesRiver,
  getHex,
  getNeighbors,
  hexDistance,
  hexIndex,
  hexKey,
  isPassableTerrain,
  oddQToAxial,
  updateAntwerpPortStatus,
  validateRiverSymmetry,
} from '../engine/hexMath.ts';
import {
  ANTWERP_HEX,
  MAP_COLS,
  MAP_HEX_COUNT,
  MAP_ROWS,
  SCHELDT_ESTUARY_HEXES,
} from '../engine/types.ts';
import type { HexTile, RiverName, TerrainType } from '../engine/types.ts';
import {
  CITY_ANCHORS,
  RAIL_CORRIDORS,
  RHINE_RIVER_PAIRS,
  RIVER_NETWORKS,
  ROAD_ONLY_CORRIDORS,
  SECTOR_ANCHORS,
  WESTERN_FRONT_HEXES,
  buildWesternFrontMap,
  isEastOfRhine,
} from './mapWesternFront.ts';
import type { RiverHexPair } from './mapWesternFront.ts';

const AXIAL_DELTAS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
];

function canonicalPairKey(a: readonly [number, number], b: readonly [number, number]): string {
  const ka = hexKey(a[0], a[1]);
  const kb = hexKey(b[0], b[1]);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function vertexTripleKey(hexes3: readonly (readonly [number, number])[]): string {
  return hexes3
    .map(([q, r]) => `${String(q)},${String(r)}`)
    .sort()
    .join('|');
}

function getSharedHexEdgeVertices(
  a: readonly [number, number],
  b: readonly [number, number],
): readonly [string, string] {
  const aa = oddQToAxial(a[0], a[1]);
  const bb = oddQToAxial(b[0], b[1]);
  const dq = bb.q - aa.q;
  const dr = bb.r - aa.r;
  const dir = AXIAL_DELTAS.findIndex(([x, y]) => x === dq && y === dr);
  assert.notEqual(dir, -1, `Hexes (${String(a[0])},${String(a[1])}) and (${String(b[0])},${String(b[1])}) are not adjacent`);
  const prev = AXIAL_DELTAS[(dir + 5) % 6];
  const next = AXIAL_DELTAS[(dir + 1) % 6];
  assert.ok(prev !== undefined && next !== undefined);
  return [
    vertexTripleKey([
      [aa.q, aa.r],
      [bb.q, bb.r],
      [aa.q + prev[0], aa.r + prev[1]],
    ]),
    vertexTripleKey([
      [aa.q, aa.r],
      [bb.q, bb.r],
      [aa.q + next[0], aa.r + next[1]],
    ]),
  ];
}

function analyzeRiverDualGraph(pairs: readonly RiverHexPair[]): {
  readonly components: number;
  readonly deg1: number;
  readonly degGt2: number;
  readonly bankOverlap: number;
  readonly bankLeaks: number;
} {
  const adj = new Map<string, Set<string>>();
  const edgeByVerts = new Map<string, RiverHexPair>();
  for (const pair of pairs) {
    const [v1, v2] = getSharedHexEdgeVertices(pair[0], pair[1]);
    let s1 = adj.get(v1);
    if (s1 === undefined) {
      s1 = new Set<string>();
      adj.set(v1, s1);
    }
    let s2 = adj.get(v2);
    if (s2 === undefined) {
      s2 = new Set<string>();
      adj.set(v2, s2);
    }
    s1.add(v2);
    s2.add(v1);
    edgeByVerts.set(`${v1}::${v2}`, pair);
    edgeByVerts.set(`${v2}::${v1}`, pair);
  }

  const endpoints: string[] = [];
  let degGt2 = 0;
  for (const [v, neighbors] of adj.entries()) {
    if (neighbors.size === 1) {
      endpoints.push(v);
    } else if (neighbors.size > 2) {
      degGt2 += 1;
    }
  }

  const seen = new Set<string>();
  let components = 0;
  for (const v of adj.keys()) {
    if (seen.has(v)) continue;
    components += 1;
    const queue: string[] = [v];
    seen.add(v);
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head];
      head += 1;
      if (cur === undefined) break;
      for (const n of adj.get(cur) ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
  }

  let bankOverlap = 0;
  let bankLeaks = 0;
  if (components === 1 && endpoints.length === 2 && degGt2 === 0) {
    const ordered: RiverHexPair[] = [];
    let cur: string | undefined = endpoints[0];
    let prev: string | undefined;
    while (cur !== undefined) {
      const next = [...(adj.get(cur) ?? [])].find((n) => n !== prev);
      if (next === undefined) break;
      const edge = edgeByVerts.get(`${cur}::${next}`);
      assert.ok(edge !== undefined);
      ordered.push(edge);
      prev = cur;
      cur = next;
    }

    const riverEdgeKeys = new Set(ordered.map(([a, b]) => canonicalPairKey(a, b)));
    const bankL = new Set<string>();
    const bankR = new Set<string>();
    const first = ordered[0];
    assert.ok(first !== undefined);
    let prevA = first[0];
    let prevB = first[1];
    bankL.add(hexKey(prevA[0], prevA[1]));
    bankR.add(hexKey(prevB[0], prevB[1]));

    for (let i = 1; i < ordered.length; i += 1) {
      const pair = ordered[i];
      assert.ok(pair !== undefined);
      let [a, b] = pair;
      const ka = hexKey(a[0], a[1]);
      const kb = hexKey(b[0], b[1]);
      const pka = hexKey(prevA[0], prevA[1]);
      const pkb = hexKey(prevB[0], prevB[1]);
      if (ka === pkb || kb === pka) {
        [a, b] = [b, a];
      }
      bankL.add(hexKey(a[0], a[1]));
      bankR.add(hexKey(b[0], b[1]));
      prevA = a;
      prevB = b;
    }

    for (const kL of bankL) {
      if (bankR.has(kL)) {
        bankOverlap += 1;
      }
      const [colStr, rowStr] = kL.split(',');
      const col = Number(colStr);
      const row = Number(rowStr);
      for (const { coord } of getNeighbors({ col, row })) {
        const kR = hexKey(coord.col, coord.row);
        if (bankR.has(kR) && !riverEdgeKeys.has(canonicalPairKey([col, row], [coord.col, coord.row]))) {
          bankLeaks += 1;
        }
      }
    }
  }

  return {
    components,
    deg1: endpoints.length,
    degGt2,
    bankOverlap,
    bankLeaks,
  };
}

describe('src/data/mapWesternFront.ts — 30x38 Western Front map invariants', () => {
  it('builds exact 1,140 row-major tiles with all 9 terrains and 1 single connected land component', () => {
    assert.equal(WESTERN_FRONT_HEXES.length, MAP_HEX_COUNT);
    assert.equal(WESTERN_FRONT_HEXES.length, MAP_COLS * MAP_ROWS);

    const expectedTerrains: readonly TerrainType[] = [
      'clear',
      'bocage',
      'forest',
      'rough',
      'urban',
      'polder',
      'westwall',
      'sea',
      'border_neutral',
    ];
    const terrainCounts = new Map<TerrainType, number>();
    const seenCoords = new Set<string>();
    const passableTiles: HexTile[] = [];

    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 0; col < MAP_COLS; col += 1) {
        const idx = hexIndex(col, row);
        const tile = WESTERN_FRONT_HEXES[idx];
        assert.ok(tile !== undefined, `Missing tile at index ${String(idx)}`);
        assert.equal(tile.col, col);
        assert.equal(tile.row, row);

        const key = hexKey(col, row);
        assert.equal(seenCoords.has(key), false, `Duplicate coordinate ${key}`);
        seenCoords.add(key);

        terrainCounts.set(tile.terrain, (terrainCounts.get(tile.terrain) ?? 0) + 1);

        if (isPassableTerrain(tile.terrain)) {
          assert.equal(tile.owner, 'axis');
          passableTiles.push(tile);
        } else {
          assert.equal(tile.owner, 'neutral');
          assert.equal(tile.hasRoad, false);
          assert.equal(tile.hasRail, false);
          assert.equal(tile.riverEdges.length, 0);
        }
      }
    }

    for (const terrain of expectedTerrains) {
      assert.ok((terrainCounts.get(terrain) ?? 0) >= 1, `Missing terrain type: ${terrain}`);
    }
    assert.equal(terrainCounts.get('urban'), 23);
    assert.equal(terrainCounts.get('westwall'), 17);
    assert.equal(passableTiles.length, 578);

    // Western Cotentin coast (6,12) & (6,13) are passable bocage connected by coastal road
    for (const [col, row] of [
      [6, 12],
      [6, 13],
    ] as const) {
      const tile = getHex(WESTERN_FRONT_HEXES, col, row);
      assert.ok(tile !== undefined);
      assert.equal(tile.terrain, 'bocage');
      assert.equal(tile.hasRoad, true);
    }

    // BFS across all passable land hexes confirms 1 single connected component
    const start = passableTiles[0];
    assert.ok(start !== undefined);
    const visited = new Set<string>([hexKey(start.col, start.row)]);
    const queue = [start];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head];
      head += 1;
      if (cur === undefined) break;
      for (const { coord } of getNeighbors(cur)) {
        const nextTile = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
        if (nextTile === undefined || !isPassableTerrain(nextTile.terrain)) continue;
        const nKey = hexKey(nextTile.col, nextTile.row);
        if (!visited.has(nKey)) {
          visited.add(nKey);
          queue.push(nextTile);
        }
      }
    }

    assert.equal(
      visited.size,
      passableTiles.length,
      `Expected single connected land component of ${String(passableTiles.length)} hexes, reached ${String(visited.size)}`,
    );
  });

  it('anchors exact 23 cities, 9 VP cities summing to 100 VP, 4 Axis supply sources, and continuous Westwall barrier', () => {
    assert.equal(CITY_ANCHORS.length, 23);

    const cityTiles = WESTERN_FRONT_HEXES.filter((t) => t.cityName !== undefined);
    assert.equal(cityTiles.length, 23);

    let totalVP = 0;
    const vpCities: HexTile[] = [];
    for (const anchor of CITY_ANCHORS) {
      const tile = getHex(WESTERN_FRONT_HEXES, anchor.col, anchor.row);
      assert.ok(tile !== undefined, `City ${anchor.name} out of bounds`);
      assert.equal(tile.cityName, anchor.name);
      assert.equal(tile.terrain, 'urban');
      assert.equal(tile.hasRoad, true, `${anchor.name} must have road`);
      assert.equal(tile.hasRail, true, `${anchor.name} must have rail`);
      assert.equal(tile.portCapacity, anchor.portCapacity);
      assert.equal(tile.portActive, false, `${anchor.name} must start with portActive=false`);
      assert.equal(tile.vpValue, anchor.vpValue);
      assert.equal(tile.fortLevel, anchor.fortLevel);
      if (tile.vpValue > 0) {
        vpCities.push(tile);
        totalVP += tile.vpValue;
      }
    }

    assert.equal(vpCities.length, 9);
    assert.equal(totalVP, 100);

    // Exact 4 Axis supply sources: Ruhr, Frankfurt, Stuttgart, Munich
    const axisSupplyHexes = WESTERN_FRONT_HEXES.filter((t) => t.supplySource === 'axis');
    assert.deepEqual(
      axisSupplyHexes.map((t) => [t.col, t.row]),
      [
        [25, 8],
        [26, 15],
        [26, 20],
        [28, 24],
      ],
    );

    // Every Westwall hex (17, including (22,12) & (23,12)) and Aachen (22,11) have fortLevel === 2
    const westwallHexes = WESTERN_FRONT_HEXES.filter((t) => t.terrain === 'westwall');
    assert.equal(westwallHexes.length, 17);
    for (const tile of westwallHexes) {
      assert.equal(tile.fortLevel, 2);
    }
    const aachen = getHex(WESTERN_FRONT_HEXES, 22, 11);
    assert.equal(aachen?.fortLevel, 2);
    assert.equal(getHex(WESTERN_FRONT_HEXES, 22, 12)?.terrain, 'westwall');
    assert.equal(getHex(WESTERN_FRONT_HEXES, 23, 12)?.terrain, 'westwall');
    assert.equal(getHex(WESTERN_FRONT_HEXES, 23, 12)?.fortLevel, 2);

    // Westwall (17) + Aachen (1) = 18 fortified hexes in 1 single connected barrier component
    const siegfriedHexes = [...westwallHexes, aachen].filter((t): t is HexTile => t !== undefined);
    assert.equal(siegfriedHexes.length, 18);
    const siegfriedSet = new Set(siegfriedHexes.map((t) => hexKey(t.col, t.row)));
    const firstFort = siegfriedHexes[0];
    assert.ok(firstFort !== undefined);
    const fortVisited = new Set<string>([hexKey(firstFort.col, firstFort.row)]);
    const fortQueue = [firstFort];
    let fortHead = 0;
    while (fortHead < fortQueue.length) {
      const cur = fortQueue[fortHead];
      fortHead += 1;
      if (cur === undefined) break;
      for (const { coord } of getNeighbors(cur)) {
        const k = hexKey(coord.col, coord.row);
        if (siegfriedSet.has(k) && !fortVisited.has(k)) {
          fortVisited.add(k);
          const next = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
          if (next !== undefined) fortQueue.push(next);
        }
      }
    }
    assert.equal(
      fortVisited.size,
      siegfriedHexes.length,
      `Westwall + Aachen must form 1 connected component of 18 hexes, got ${String(fortVisited.size)}`,
    );

    // No fortLevel===0 bypass path exists from Bastogne (21,13) to Cologne (24,11) staying west of Rhine in rows 7..25
    const bypassVisited = new Set<string>(['21,13']);
    const bypassQueue = [{ col: 21, row: 13 }];
    let bypassHead = 0;
    while (bypassHead < bypassQueue.length) {
      const cur = bypassQueue[bypassHead];
      bypassHead += 1;
      if (cur === undefined) break;
      for (const { coord } of getNeighbors(cur)) {
        const tile = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
        if (
          tile === undefined ||
          !isPassableTerrain(tile.terrain) ||
          tile.fortLevel >= 2 ||
          tile.isEastOfRhine ||
          tile.row <= 6
        ) {
          continue;
        }
        const k = hexKey(coord.col, coord.row);
        if (!bypassVisited.has(k)) {
          bypassVisited.add(k);
          bypassQueue.push(coord);
        }
      }
    }
    assert.equal(
      bypassVisited.has('24,11'),
      false,
      'Cologne (24,11) must not be reachable from Bastogne (21,13) via fortLevel<2 Westwall gap',
    );

    const fort1Cities: readonly (readonly [number, number])[] = [
      [2, 16], // Brest
      [7, 11], // Cherbourg
      [14, 8], // Calais
      [17, 7], // Ostend
      [20, 33], // Toulon
      [22, 16], // Metz
    ];
    for (const [col, row] of fort1Cities) {
      assert.equal(getHex(WESTERN_FRONT_HEXES, col, row)?.fortLevel, 1);
    }
  });

  it('enforces Antwerp super-port (60 cap, 15 VP) and Scheldt Estuary geometry & activation gate', () => {
    const antwerp = getHex(WESTERN_FRONT_HEXES, ANTWERP_HEX.col, ANTWERP_HEX.row);
    assert.ok(antwerp !== undefined);
    assert.equal(antwerp.cityName, 'Antwerp');
    assert.equal(antwerp.portCapacity, 60);
    assert.equal(antwerp.vpValue, 15);
    assert.equal(antwerp.portActive, false);

    assert.equal(hexDistance(SCHELDT_ESTUARY_HEXES[0], ANTWERP_HEX), 2);
    assert.equal(hexDistance(SCHELDT_ESTUARY_HEXES[1], ANTWERP_HEX), 1);

    for (const coord of SCHELDT_ESTUARY_HEXES) {
      const tile = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
      assert.ok(tile !== undefined);
      assert.equal(tile.terrain, 'polder');
      assert.equal(isPassableTerrain(tile.terrain), true);
    }

    // Verify dynamic Antwerp port activation requires Antwerp + BOTH Scheldt hexes
    const clonedHexes = buildWesternFrontMap();
    const clonedAntwerp = getHex(clonedHexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    const walcheren = getHex(clonedHexes, 18, 7);
    const southScheldt = getHex(clonedHexes, 18, 8);
    assert.ok(clonedAntwerp !== undefined && walcheren !== undefined && southScheldt !== undefined);

    clonedAntwerp.owner = 'allies';
    assert.equal(updateAntwerpPortStatus({ hexes: clonedHexes, corps: [] }), false);

    southScheldt.owner = 'allies';
    assert.equal(updateAntwerpPortStatus({ hexes: clonedHexes, corps: [] }), false);

    walcheren.owner = 'allies';
    assert.equal(updateAntwerpPortStatus({ hexes: clonedHexes, corps: [] }), true);
    assert.equal(clonedAntwerp.portActive, true);
  });

  it('connects all 23 cities within a single rail subgraph where every rail hex also has a road', () => {
    assert.ok(RAIL_CORRIDORS.length > 0);
    assert.ok(ROAD_ONLY_CORRIDORS.length > 0);

    const railHexes = WESTERN_FRONT_HEXES.filter((t) => t.hasRail);
    const roadHexes = WESTERN_FRONT_HEXES.filter((t) => t.hasRoad);
    assert.ok(railHexes.length >= 100);
    assert.ok(roadHexes.length >= railHexes.length);

    for (const tile of railHexes) {
      assert.equal(tile.hasRoad, true, `Rail hex (${String(tile.col)},${String(tile.row)}) missing road`);
    }

    const startCity = CITY_ANCHORS[0];
    assert.ok(startCity !== undefined);
    const visited = new Set<string>([hexKey(startCity.col, startCity.row)]);
    const queue = [{ col: startCity.col, row: startCity.row }];
    let head = 0;

    while (head < queue.length) {
      const cur = queue[head];
      head += 1;
      if (cur === undefined) break;
      for (const { coord } of getNeighbors(cur)) {
        const tile = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
        if (tile === undefined || !tile.hasRail) continue;
        const key = hexKey(tile.col, tile.row);
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ col: tile.col, row: tile.row });
        }
      }
    }

    for (const city of CITY_ANCHORS) {
      assert.equal(
        visited.has(hexKey(city.col, city.row)),
        true,
        `City ${city.name} (${String(city.col)},${String(city.row)}) is disconnected from rail subgraph`,
      );
    }
    assert.equal(visited.size, railHexes.length, 'Rail network must be a single connected component');
  });

  it('enforces continuous leak-free 6-river polylines, airtight Rhine/isEastOfRhine equivalence, and zero Paris-to-East bypass', () => {
    const violations = validateRiverSymmetry(WESTERN_FRONT_HEXES);
    assert.deepEqual(violations, []);

    const expectedCounts: Record<RiverName, number> = {
      rhine: 41,
      seine: 17,
      loire: 21,
      rhone: 19,
      meuse: 20,
      moselle: 16,
    };

    const globalEdgeOwner = new Map<string, RiverName>();
    let totalPairs = 0;
    for (const [name, expectedCount] of Object.entries(expectedCounts) as [RiverName, number][]) {
      const pairs = RIVER_NETWORKS[name];
      assert.equal(pairs.length, expectedCount, `River ${name} pair count mismatch`);
      totalPairs += pairs.length;
      for (const [a, b] of pairs) {
        const pairKey = canonicalPairKey(a, b);
        assert.equal(
          globalEdgeOwner.has(pairKey),
          false,
          `Edge ${pairKey} shared between '${String(globalEdgeOwner.get(pairKey))}' and '${name}'`,
        );
        globalEdgeOwner.set(pairKey, name);

        const coordA = { col: a[0], row: a[1] };
        const coordB = { col: b[0], row: b[1] };
        assert.equal(hexDistance(coordA, coordB), 1);
        assert.equal(crossesRiver(WESTERN_FRONT_HEXES, coordA, coordB), true);
        if (name === 'rhine') {
          assert.equal(crossesRhine(WESTERN_FRONT_HEXES, coordA, coordB), true);
        } else {
          assert.equal(crossesRhine(WESTERN_FRONT_HEXES, coordA, coordB), false);
        }
      }

      // Dual hex-edge vertex graph must be 1 continuous polyline with 0 branches & 0 opposite-bank leaks
      const dual = analyzeRiverDualGraph(pairs);
      assert.equal(dual.components, 1, `River '${name}' fractured into ${String(dual.components)} components`);
      assert.equal(dual.deg1, 2, `River '${name}' expected 2 endpoints, got ${String(dual.deg1)}`);
      assert.equal(dual.degGt2, 0, `River '${name}' has ${String(dual.degGt2)} branch vertices`);
      assert.equal(dual.bankOverlap, 0, `River '${name}' has hexes on both banks`);
      assert.equal(dual.bankLeaks, 0, `River '${name}' has ${String(dual.bankLeaks)} opposite-bank leaks`);
    }
    assert.equal(totalPairs, 134);
    assert.equal(RHINE_RIVER_PAIRS.length, 41);

    // Regression checks for previously leaked / broken river crossings
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 21, row: 6 }, { col: 21, row: 5 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 8 }, { col: 25, row: 8 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 8 }, { col: 25, row: 7 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 11 }, { col: 25, row: 11 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 12 }, { col: 25, row: 12 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 15 }, { col: 25, row: 14 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 25, row: 14 }, { col: 25, row: 15 }), false);
    assert.equal(crossesRiver(WESTERN_FRONT_HEXES, { col: 11, row: 13 }, { col: 12, row: 13 }), true);
    assert.equal(crossesRiver(WESTERN_FRONT_HEXES, { col: 11, row: 13 }, { col: 12, row: 14 }), false);
    assert.equal(crossesRiver(WESTERN_FRONT_HEXES, { col: 10, row: 20 }, { col: 11, row: 20 }), true);
    assert.equal(crossesRiver(WESTERN_FRONT_HEXES, { col: 15, row: 20 }, { col: 14, row: 21 }), true);
    assert.equal(crossesRiver(WESTERN_FRONT_HEXES, { col: 22, row: 14 }, { col: 23, row: 13 }), true);

    // isEastOfRhine geographic anchors
    assert.equal(isEastOfRhine(21, 6), false); // Arnhem (South Bank)
    assert.equal(isEastOfRhine(21, 5), true); // North of Arnhem (North Bank)
    assert.equal(isEastOfRhine(23, 7), false); // Westwall Lower Rhine West Bank
    assert.equal(isEastOfRhine(24, 11), false); // Cologne (West Bank)
    assert.equal(isEastOfRhine(24, 12), false); // Remagen West Bank
    assert.equal(isEastOfRhine(25, 12), true); // Remagen East Bank
    assert.equal(isEastOfRhine(25, 8), true); // Ruhr
    assert.equal(isEastOfRhine(26, 15), true); // Frankfurt
    assert.equal(isEastOfRhine(26, 20), true); // Stuttgart
    assert.equal(isEastOfRhine(28, 24), true); // Munich
    assert.equal(isEastOfRhine(25, 24), false); // Switzerland neutral border
    assert.equal(isEastOfRhine(28, 0), false); // Denmark neutral border
    assert.equal(isEastOfRhine(0, 0), false); // Sea

    // Exact 100% equivalence on EVERY adjacent passable pair across the 1,140-hex grid
    for (const tile of WESTERN_FRONT_HEXES) {
      assert.equal(tile.isEastOfRhine, isEastOfRhine(tile.col, tile.row));
      if (!isPassableTerrain(tile.terrain)) continue;
      for (const { coord } of getNeighbors(tile)) {
        const nb = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
        if (nb === undefined || !isPassableTerrain(nb.terrain)) continue;
        const crosses: boolean = crossesRhine(WESTERN_FRONT_HEXES, tile, nb);
        const bankDiffers: boolean = Boolean(tile.isEastOfRhine) !== Boolean(nb.isEastOfRhine);
        assert.equal(
          crosses,
          bankDiffers,
          `Rhine/isEastOfRhine mismatch on (${String(tile.col)},${String(tile.row)})[${String(tile.isEastOfRhine)}]<->(${String(nb.col)},${String(nb.row)})[${String(nb.isEastOfRhine)}]: crossesRhine=${String(crosses)}`,
        );
      }
    }

    // BFS from Paris (13,15) forbidding all crossesRhine edges must reach ZERO isEastOfRhine hexes
    const westSeen = new Set<string>(['13,15']);
    const westQueue = [{ col: 13, row: 15 }];
    let westHead = 0;
    while (westHead < westQueue.length) {
      const cur = westQueue[westHead];
      westHead += 1;
      if (cur === undefined) break;
      for (const { coord } of getNeighbors(cur)) {
        const nb = getHex(WESTERN_FRONT_HEXES, coord.col, coord.row);
        if (
          nb === undefined ||
          !isPassableTerrain(nb.terrain) ||
          crossesRhine(WESTERN_FRONT_HEXES, cur, coord)
        ) {
          continue;
        }
        const k = hexKey(coord.col, coord.row);
        if (!westSeen.has(k)) {
          westSeen.add(k);
          westQueue.push(coord);
        }
      }
    }
    const leakedEastHexes = WESTERN_FRONT_HEXES.filter(
      (t) => t.isEastOfRhine && westSeen.has(hexKey(t.col, t.row)),
    );
    assert.equal(
      leakedEastHexes.length,
      0,
      `Rhine barrier leaked from Paris to ${String(leakedEastHexes.length)} isEastOfRhine hexes`,
    );
  });

  it('exports deep-frozen canonical constants and returns deterministic, deep-cloned fresh map instances', () => {
    assert.deepEqual(
      SECTOR_ANCHORS.map((s) => [s.id, s.coord.col, s.coord.row]),
      [
        ['NORTH', 19, 9],
        ['CENTER', 15, 15],
        ['SOUTH', 18, 28],
      ],
    );

    // Canonical exports must be deeply frozen so direct mutation throws TypeError and never poisons builders
    assert.equal(Object.isFrozen(WESTERN_FRONT_HEXES), true);
    assert.equal(Object.isFrozen(WESTERN_FRONT_HEXES[0]), true);
    assert.equal(Object.isFrozen(CITY_ANCHORS), true);
    assert.equal(Object.isFrozen(CITY_ANCHORS[0]), true);
    assert.equal(Object.isFrozen(RHINE_RIVER_PAIRS), true);
    assert.equal(Object.isFrozen(RHINE_RIVER_PAIRS[0]), true);
    assert.equal(Object.isFrozen(RIVER_NETWORKS), true);
    assert.equal(Object.isFrozen(SECTOR_ANCHORS), true);
    assert.equal(Object.isFrozen(SECTOR_ANCHORS[0]?.coord), true);

    const baselineJson = JSON.stringify(buildWesternFrontMap());
    assert.throws(() => {
      const tile0 = WESTERN_FRONT_HEXES[0];
      assert.ok(tile0 !== undefined);
      tile0.owner = 'allies';
    }, TypeError);
    assert.throws(() => {
      const remagen = getHex(WESTERN_FRONT_HEXES, 24, 12);
      assert.ok(remagen !== undefined);
      remagen.riverEdges.push(0);
    }, TypeError);
    assert.equal(JSON.stringify(buildWesternFrontMap()), baselineJson);

    const mapA = buildWesternFrontMap();
    const mapB = buildWesternFrontMap();
    assert.equal(JSON.stringify(mapA), JSON.stringify(mapB));
    assert.equal(JSON.stringify(mapA), JSON.stringify(WESTERN_FRONT_HEXES));

    // Mutating mapA must not leak into mapB or WESTERN_FRONT_HEXES
    const tileA = getHex(mapA, 24, 12);
    const tileB = getHex(mapB, 24, 12);
    const tileCanonical = getHex(WESTERN_FRONT_HEXES, 24, 12);
    assert.ok(tileA !== undefined && tileB !== undefined && tileCanonical !== undefined);
    tileA.owner = 'allies';
    tileA.riverEdges.push(0);
    if (tileA.riverNames !== undefined) {
      tileA.riverNames[0] = 'seine';
    }

    assert.equal(tileB.owner, 'axis');
    assert.equal(tileCanonical.owner, 'axis');
    assert.notDeepEqual(tileA.riverEdges, tileB.riverEdges);
    assert.deepEqual(tileB.riverEdges, tileCanonical.riverEdges);
  });
});

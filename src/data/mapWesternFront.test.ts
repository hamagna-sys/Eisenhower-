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
    assert.equal(terrainCounts.get('westwall'), 16);
    assert.equal(passableTiles.length, 576);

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

  it('anchors exact 23 cities, 9 VP cities summing to 100 VP, 4 Axis supply sources, and Westwall/city forts', () => {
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

    // Every Westwall hex and Aachen have fortLevel === 2
    const westwallHexes = WESTERN_FRONT_HEXES.filter((t) => t.terrain === 'westwall');
    assert.equal(westwallHexes.length, 16);
    for (const tile of westwallHexes) {
      assert.equal(tile.fortLevel, 2);
    }
    const aachen = getHex(WESTERN_FRONT_HEXES, 22, 11);
    assert.equal(aachen?.fortLevel, 2);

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

  it('enforces symmetric 6-river network (121 pairs, 0 validateRiverSymmetry violations) and isEastOfRhine', () => {
    const violations = validateRiverSymmetry(WESTERN_FRONT_HEXES);
    assert.deepEqual(violations, []);

    const expectedCounts: Record<RiverName, number> = {
      rhine: 36,
      seine: 13,
      loire: 20,
      rhone: 19,
      meuse: 20,
      moselle: 13,
    };

    let totalPairs = 0;
    for (const [name, expectedCount] of Object.entries(expectedCounts) as [RiverName, number][]) {
      const pairs = RIVER_NETWORKS[name];
      assert.equal(pairs.length, expectedCount, `River ${name} pair count mismatch`);
      totalPairs += pairs.length;
      for (const [a, b] of pairs) {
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
    }
    assert.equal(totalPairs, 121);
    assert.equal(RHINE_RIVER_PAIRS.length, 36);

    // Key Rhine crossing checks (Arnhem, Ruhr, Cologne/Bonn, Remagen)
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 21, row: 6 }, { col: 21, row: 5 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 8 }, { col: 25, row: 8 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 11 }, { col: 25, row: 11 }), true);
    assert.equal(crossesRhine(WESTERN_FRONT_HEXES, { col: 24, row: 12 }, { col: 25, row: 12 }), true);

    // isEastOfRhine geographic accuracy & HexTile field consistency
    assert.equal(isEastOfRhine(24, 11), false); // Cologne (West Bank)
    assert.equal(isEastOfRhine(24, 12), false); // Remagen West Bank
    assert.equal(isEastOfRhine(25, 12), true); // Remagen East Bank
    assert.equal(isEastOfRhine(25, 8), true); // Ruhr
    assert.equal(isEastOfRhine(26, 15), true); // Frankfurt
    assert.equal(isEastOfRhine(26, 20), true); // Stuttgart
    assert.equal(isEastOfRhine(28, 24), true); // Munich
    assert.equal(isEastOfRhine(21, 6), false); // Arnhem
    assert.equal(isEastOfRhine(25, 24), false); // Switzerland neutral border
    assert.equal(isEastOfRhine(28, 0), false); // Denmark neutral border

    for (const tile of WESTERN_FRONT_HEXES) {
      assert.equal(tile.isEastOfRhine, isEastOfRhine(tile.col, tile.row));
    }
  });

  it('exports exact sector anchors and returns deterministic, deep-cloned fresh map instances', () => {
    assert.deepEqual(
      SECTOR_ANCHORS.map((s) => [s.id, s.coord.col, s.coord.row]),
      [
        ['NORTH', 19, 9],
        ['CENTER', 15, 15],
        ['SOUTH', 18, 28],
      ],
    );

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

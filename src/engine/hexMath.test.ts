import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyPocketAttrition,
  axialToOddQ,
  canAddDivisionToCorps,
  canStackCorpsHQAt,
  canStackDivisionAt,
  classifySupplyStatus,
  computeSupplyDistances,
  crossesRhine,
  crossesRiver,
  findShortestPath,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getDirectionBetween,
  getEffectiveCorpsHQMP,
  getEffectiveDivisionMP,
  getHex,
  getMovementStepCost,
  getNeighborCoord,
  getNeighbors,
  getReachableHQHexes,
  getReachableHexes,
  getSupplyStepCost,
  getSupplyTraceRange,
  hexDistance,
  hexIndex,
  hexKey,
  isArmoredClass,
  isDivisionCommandExempt,
  isDivisionInCommandRadius,
  isInBounds,
  isInEnemyZOC,
  isPassableTerrain,
  isScheldtCleared,
  oddQToAxial,
  oppositeDirection,
  opposingSide,
  refreshCommandRadius,
  updateAntwerpPortStatus,
  updateSupplyNetwork,
  validateRiverSymmetry,
} from './hexMath.ts';
import {
  ANTWERP_HEX,
  BASE_SUPPLY_RANGE,
  DEFAULT_CORPS_COMMAND_RADIUS,
  HISTORICAL_DEFAULT_STAFF,
  INITIAL_COALITION_COHESION,
  INITIAL_HIDDEN_RELATIONSHIPS,
  MAP_COLS,
  MAP_HEX_COUNT,
  MAP_ROWS,
  SCHELDT_ESTUARY_HEXES,
  SCHEMA_VERSION,
} from './types.ts';
import type {
  CampaignState,
  CommandStakeholderId,
  CommanderRelationship,
  Corps,
  Division,
  HexCoord,
  HexDirection,
  HexTile,
  RiverName,
  TerrainType,
} from './types.ts';

function buildClearGrid(defaultOwner: 'allies' | 'axis' = 'allies'): HexTile[] {
  const hexes: HexTile[] = [];
  for (let row = 0; row < MAP_ROWS; row += 1) {
    for (let col = 0; col < MAP_COLS; col += 1) {
      hexes.push({
        col,
        row,
        terrain: 'clear',
        owner: defaultOwner,
        vpValue: 0,
        portCapacity: 0,
        portActive: false,
        hasRoad: false,
        hasRail: false,
        railDamaged: false,
        riverEdges: [],
        interdictedTurns: 0,
        carpetBombedTurn: null,
        fortLevel: 0,
      });
    }
  }
  return hexes;
}

function makeDivision(overrides: Partial<Division> = {}): Division {
  return {
    id: 'div_test_1',
    name: 'Test Inf Div',
    corpsId: 'corps_test_1',
    insigniaId: 'div_1_inf_us',
    side: 'allies',
    type: 'infantry',
    nationality: 'US',
    col: 10,
    row: 10,
    strength: 100,
    maxStrength: 100,
    experience: 3,
    fatigue: 0,
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    fuelNeed: 2,
    supplyStatus: 'supplied',
    inCommandRadius: true,
    hasMoved: false,
    hasAttacked: false,
    mpSpent: 0,
    inTransitTurns: 0,
    airborneDropSupplyTurns: 0,
    hasUsedAirborneDrop: false,
    recentlyReinforcedTurns: 0,
    pershingUpgraded: false,
    ...overrides,
  };
}

function makeCorps(overrides: Partial<Corps> = {}): Corps {
  return {
    id: 'corps_test_1',
    name: 'Test Corps',
    side: 'allies',
    armyGroup: 'ag_12us',
    commanderId: 'collins',
    commanderName: 'J. Lawton Collins',
    nationality: 'US',
    insigniaId: 'corps_vii_us',
    col: 10,
    row: 10,
    commandRadius: DEFAULT_CORPS_COMMAND_RADIUS,
    divisions: [],
    posture: 'standard',
    fuelPriority: 'normal',
    supplyStatus: 'supplied',
    attachedAirWings: 0,
    standingOrder: 'manual',
    revealedToPlayer: true,
    revealedTurnsRemaining: 0,
    hasMoved: false,
    hasAttacked: false,
    hqMpSpent: 0,
    crossNationalTransferTurns: 0,
    crisisAuthorizedTransfer: false,
    luftwaffeShielded: false,
    commanderVisitedThisTurn: false,
    ...overrides,
  };
}

function cloneInitialCommanders(): Record<CommandStakeholderId, CommanderRelationship> {
  return {
    bradley: { ...INITIAL_HIDDEN_RELATIONSHIPS.bradley },
    patton: { ...INITIAL_HIDDEN_RELATIONSHIPS.patton },
    montgomery: { ...INITIAL_HIDDEN_RELATIONSHIPS.montgomery },
    devers: { ...INITIAL_HIDDEN_RELATIONSHIPS.devers },
    de_lattre: { ...INITIAL_HIDDEN_RELATIONSHIPS.de_lattre },
    airBarons: { ...INITIAL_HIDDEN_RELATIONSHIPS.airBarons },
    washington: { ...INITIAL_HIDDEN_RELATIONSHIPS.washington },
  };
}

function makeTestState(overrides: Partial<CampaignState> = {}): CampaignState {
  return {
    schemaVersion: SCHEMA_VERSION,
    playableSide: 'allies',
    seed: 42,
    rngState: 42,
    turn: 1,
    maxTurns: 48,
    dateISO: '1944-06-06',
    phase: 'OPERATIONAL',
    weather: 'clear',
    overlordPlan: {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-06',
    },
    staff: { ...HISTORICAL_DEFAULT_STAFF, g4_logistics: 'g4_port_first' },
    lastStaffSwapTurn: null,
    hqPolicies: {
      shippingMix: { fuelAmmo: 70, winterGear: 20, civilianRelief: 10 },
      activeRequisitionId: null,
      requisitionProgress: {
        rhino_cutters: 0,
        firefly_76mm: 0,
        artillery_reserve: 0,
        bailey_bridges: 0,
        m26_pershing: 0,
      },
      unlockedRequisitions: [],
      artilleryReserveCharges: 0,
      pershingUpgradePending: false,
      pershingRushed: false,
      strategicBombingTarget: 'oil',
      pressPosture: 'open',
      pressPostureChangedThisTurn: false,
    },
    fuelPool: 80,
    winterReadiness: 20,
    replacementPoints: 40,
    rearAreaStability: 80,
    airWingsTotal: 10,
    airStrategicBombingWings: 10,
    activeAirMissions: [],
    commanderVisitUsedThisTurn: false,
    pendingCommanderVisit: null,
    armyGroupVisitBonus: null,
    hiddenRelationships: {
      commanders: cloneInitialCommanders(),
      coalitionCohesion: INITIAL_COALITION_COHESION,
      obWestExploitBonus: 0,
      corpsTempoModifiers: {},
      corpsExecutionDelayHours: {},
    },
    axisInternal: {
      fuelPool: 70,
      luftwaffeReadiness: 60,
      doctrine: 'mobile_delay',
      panzerSurpriseLockTurns: 0,
      bodenplatteTriggered: false,
      earlyAssaultAlert: false,
      g2SurpriseDelay: false,
      readinessBonusTurns: 0,
    },
    hexes: buildClearGrid('allies'),
    corps: [],
    destroyedDivisions: [],
    pendingAttacks: [],
    dispatches: [],
    dispatchSenderCooldowns: {},
    activeEventsTriggered: [],
    rhineBridges: [],
    remagenChecked: false,
    remagenIntactHex: null,
    flandersAirPenaltyTurns: 0,
    dragoonFuelTaxTurns: 0,
    earlyFuelBonusTurns: 0,
    earlyFuelBonusMult: 1.0,
    mulberryStormTurnsRemaining: 0,
    bodenplatteTurnsRemaining: 0,
    bomberAutonomyLockTurns: 0,
    extraFuelWaveTurns: 0,
    shellRationModTurns: 0,
    shellRationAttackDelta: 0,
    consecutiveLowStratBombTurns: 0,
    montyConsecutiveLowFuelTurns: 0,
    pattonPushedEastLowFuel: false,
    lastTransferredUsCorpsId: null,
    marshallOffensiveDeadlineTurn: null,
    vpAtMarshallAssurance: null,
    pendingUsDraft: null,
    combRearDraftActive: false,
    winterAlertIgnored: false,
    finalPushSupplyBuffer: false,
    berlinPrestigeBonus: false,
    alliedHexesCapturedThisTurn: 0,
    alliedStrengthLostThisTurn: 0,
    battleLog: [],
    outcome: {
      status: 'in_progress',
      reason: '',
      finalVP: 0,
      turn: 1,
      dateISO: '1944-06-06',
    },
    ...overrides,
  };
}

function addSymmetricRiver(
  hexes: HexTile[],
  a: HexCoord,
  b: HexCoord,
  riverName?: RiverName,
): HexDirection {
  const dir = getDirectionBetween(a, b);
  assert.notEqual(dir, null, `Hexes (${a.col},${a.row}) and (${b.col},${b.row}) must be adjacent`);
  const validDir = dir as HexDirection;
  const opp = oppositeDirection(validDir);
  const tileA = getHex(hexes, a.col, a.row);
  const tileB = getHex(hexes, b.col, b.row);
  assert.ok(tileA && tileB);
  if (!tileA.riverEdges.includes(validDir)) tileA.riverEdges.push(validDir);
  if (!tileB.riverEdges.includes(opp)) tileB.riverEdges.push(opp);
  if (riverName !== undefined) {
    tileA.riverNames = { ...(tileA.riverNames ?? {}), [validDir]: riverName };
    tileB.riverNames = { ...(tileB.riverNames ?? {}), [opp]: riverName };
  }
  return validDir;
}

describe('odd-q <-> axial coordinates, indexing, bounds, and 6-direction symmetry', () => {
  it('round-trips every single coordinate across all 1,140 grid hexes and satisfies metric axioms', () => {
    const hexes = buildClearGrid();
    assert.equal(hexes.length, MAP_HEX_COUNT);
    const seenIndices = new Set<number>();

    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 0; col < MAP_COLS; col += 1) {
        assert.equal(isInBounds(col, row), true);
        const idx = hexIndex(col, row);
        seenIndices.add(idx);
        const tile = getHex(hexes, col, row);
        assert.ok(tile);
        assert.equal(tile.col, col);
        assert.equal(tile.row, row);

        const axial = oddQToAxial(col, row);
        const roundTripped = axialToOddQ(axial.q, axial.r);
        assert.deepEqual(roundTripped, { col, row });
        assert.equal(hexDistance(roundTripped, { col, row }), 0);
      }
    }
    assert.equal(seenIndices.size, MAP_HEX_COUNT);

    // Out-of-bounds guards
    for (const [c, r] of [
      [-1, 0],
      [MAP_COLS, 0],
      [0, -1],
      [0, MAP_ROWS],
      [1.5, 2],
      [Number.NaN, 0],
    ] as const) {
      assert.equal(isInBounds(c, r), false);
      assert.equal(getHex(hexes, c, r), undefined);
      assert.equal(getNeighborCoord({ col: c, row: r }, 0), null);
      assert.deepEqual(getNeighbors({ col: c, row: r }), []);
    }

    // Scheldt vs Antwerp odd-q geometry verification
    assert.equal(hexDistance({ col: 18, row: 8 }, ANTWERP_HEX), 1);
    assert.equal(hexDistance({ col: 18, row: 7 }, ANTWERP_HEX), 2);
    assert.equal(hexDistance({ col: 18, row: 7 }, { col: 18, row: 8 }), 1);

    // Basic scalar helpers
    assert.equal(opposingSide('allies'), 'axis');
    assert.equal(opposingSide('axis'), 'allies');
    assert.equal(isPassableTerrain('clear'), true);
    assert.equal(isPassableTerrain('westwall'), true);
    assert.equal(isPassableTerrain('sea'), false);
    assert.equal(isPassableTerrain('border_neutral'), false);
    assert.equal(isArmoredClass('armored'), true);
    assert.equal(isArmoredClass('mechanized'), true);
    assert.equal(isArmoredClass('ss_panzer'), true);
    assert.equal(isArmoredClass('infantry'), false);
    assert.equal(isArmoredClass('airborne'), false);
  });

  it('implements clockwise 0..5 flat-top directions with exact even/odd-col offsets and opposite involution', () => {
    const dirs: readonly HexDirection[] = [0, 1, 2, 3, 4, 5];
    for (const dir of dirs) {
      assert.equal(oppositeDirection(oppositeDirection(dir)), dir);
    }
    assert.equal(oppositeDirection(0), 3);
    assert.equal(oppositeDirection(1), 4);
    assert.equal(oppositeDirection(2), 5);

    // Even col (18, 8): N(18,7), NE(19,7), SE(19,8), S(18,9), SW(17,8), NW(17,7)
    const evenCenter: HexCoord = { col: 18, row: 8 };
    assert.deepEqual(
      getNeighbors(evenCenter).map((n) => [n.dir, n.coord.col, n.coord.row]),
      [
        [0, 18, 7],
        [1, 19, 7],
        [2, 19, 8],
        [3, 18, 9],
        [4, 17, 8],
        [5, 17, 7],
      ],
    );

    // Odd col (19, 8): N(19,7), NE(20,8), SE(20,9), S(19,9), SW(18,9), NW(18,8)
    const oddCenter: HexCoord = { col: 19, row: 8 };
    assert.deepEqual(
      getNeighbors(oddCenter).map((n) => [n.dir, n.coord.col, n.coord.row]),
      [
        [0, 19, 7],
        [1, 20, 8],
        [2, 20, 9],
        [3, 19, 9],
        [4, 18, 9],
        [5, 18, 8],
      ],
    );

    // Reciprocity across every neighbor on the entire 30x38 grid
    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 0; col < MAP_COLS; col += 1) {
        const origin = { col, row };
        for (const { dir, coord } of getNeighbors(origin)) {
          assert.equal(hexDistance(origin, coord), 1);
          assert.equal(getDirectionBetween(origin, coord), dir);
          assert.equal(getDirectionBetween(coord, origin), oppositeDirection(dir));
          assert.deepEqual(getNeighborCoord(coord, oppositeDirection(dir)), origin);
        }
      }
    }

    // Corner clipping & non-adjacent direction check
    assert.equal(getNeighbors({ col: 0, row: 0 }).length, 2);
    assert.equal(getDirectionBetween({ col: 0, row: 0 }, { col: 2, row: 2 }), null);
  });
});

describe('river symmetry validation and river/Rhine crossing checks', () => {
  it('validates symmetric river edges and detects asymmetric, impassable, out-of-bounds, and mismatched edges', () => {
    const hexes = buildClearGrid();
    addSymmetricRiver(hexes, { col: 24, row: 12 }, { col: 25, row: 12 }, 'rhine');
    addSymmetricRiver(hexes, { col: 13, row: 14 }, { col: 13, row: 15 }, 'seine');

    assert.deepEqual(validateRiverSymmetry(hexes), []);
    assert.equal(crossesRiver(hexes, { col: 24, row: 12 }, { col: 25, row: 12 }), true);
    assert.equal(crossesRiver(hexes, { col: 25, row: 12 }, { col: 24, row: 12 }), true);
    assert.equal(crossesRhine(hexes, { col: 24, row: 12 }, { col: 25, row: 12 }), true);
    assert.equal(crossesRhine(hexes, { col: 25, row: 12 }, { col: 24, row: 12 }), true);
    assert.equal(crossesRiver(hexes, { col: 13, row: 14 }, { col: 13, row: 15 }), true);
    assert.equal(crossesRhine(hexes, { col: 13, row: 14 }, { col: 13, row: 15 }), false);
    assert.equal(crossesRiver(hexes, { col: 10, row: 10 }, { col: 12, row: 12 }), false);

    // 1. Asymmetric edge
    const tile10 = getHex(hexes, 10, 10);
    assert.ok(tile10);
    tile10.riverEdges.push(0);

    // 2. Out-of-bounds edge
    const topEdge = getHex(hexes, 5, 0);
    assert.ok(topEdge);
    topEdge.riverEdges.push(0);

    // 3. Impassable terrain with river edge
    const seaTile = getHex(hexes, 1, 1);
    const landTile = getHex(hexes, 1, 2);
    assert.ok(seaTile && landTile);
    seaTile.terrain = 'sea';
    addSymmetricRiver(hexes, { col: 1, row: 1 }, { col: 1, row: 2 });

    // 4. Mismatched river name
    const rhineWest = getHex(hexes, 24, 12);
    assert.ok(rhineWest && rhineWest.riverNames);
    const rhineDir = getDirectionBetween({ col: 24, row: 12 }, { col: 25, row: 12 });
    assert.notEqual(rhineDir, null);
    rhineWest.riverNames[rhineDir as HexDirection] = 'moselle';

    const violations = validateRiverSymmetry(hexes);
    const reasons = new Set(violations.map((v) => v.reason));
    assert.ok(reasons.has('missing_reciprocal_edge'));
    assert.ok(reasons.has('out_of_bounds'));
    assert.ok(reasons.has('impassable_hex'));
    assert.ok(reasons.has('mismatched_river_name'));
  });
});

describe('stacking limits, 3-hex Corps HQ command radius, and ZOC rules', () => {
  it('enforces max 2 divisions + 1 HQ per hex, max 5 divisions per Corps, and zero mixed-side stacking', () => {
    const state = makeTestState();
    const div1 = makeDivision({ id: 'd1', col: 10, row: 10 });
    const div2 = makeDivision({ id: 'd2', col: 10, row: 10 });
    const div3 = makeDivision({ id: 'd3', col: 10, row: 11 });
    const transitDiv = makeDivision({ id: 'd_transit', col: 10, row: 10, inTransitTurns: 1 });
    const corps1 = makeCorps({
      id: 'c1',
      col: 10,
      row: 10,
      divisions: [div1, div2, transitDiv],
    });
    const corps2 = makeCorps({ id: 'c2', col: 10, row: 11, divisions: [div3] });
    const axisSoloHq = makeCorps({
      id: 'c_axis_hq',
      side: 'axis',
      armyGroup: 'ag_b',
      col: 12,
      row: 12,
      divisions: [],
    });
    state.corps = [corps1, corps2, axisSoloHq];

    // Transit division is excluded from active division queries.
    assert.equal(getActiveDivisionsAt(state, { col: 10, row: 10 }, 'allies').length, 2);
    assert.equal(getCorpsHQsAt(state, { col: 10, row: 10 }, 'allies').length, 1);

    // 3rd friendly division rejected; existing division on hex allowed.
    assert.equal(canStackDivisionAt(state, { col: 10, row: 10 }, div3), false);
    assert.equal(canStackDivisionAt(state, { col: 10, row: 10 }, div1), true);

    // 2nd friendly HQ rejected; existing HQ allowed; HQ on 2-div hex without HQ allowed.
    assert.equal(canStackCorpsHQAt(state, { col: 10, row: 10 }, corps2), false);
    assert.equal(canStackCorpsHQAt(state, { col: 10, row: 10 }, corps1), true);
    corps1.col = 9;
    corps1.row = 10;
    assert.equal(canStackCorpsHQAt(state, { col: 10, row: 10 }, corps2), true);

    // Mixed-side rejected even against solo enemy HQ.
    assert.equal(canStackDivisionAt(state, { col: 12, row: 12 }, div3), false);
    assert.equal(canStackCorpsHQAt(state, { col: 12, row: 12 }, corps2), false);

    // Sea / border_neutral rejected.
    const seaHex = getHex(state.hexes, 15, 15);
    assert.ok(seaHex);
    seaHex.terrain = 'sea';
    assert.equal(canStackDivisionAt(state, { col: 15, row: 15 }, div3), false);
    assert.equal(canStackCorpsHQAt(state, { col: 15, row: 15 }, corps2), false);

    // Max 5 divisions per Corps
    assert.equal(canAddDivisionToCorps({ divisions: [div1, div2, div3, transitDiv] }), true);
    assert.equal(
      canAddDivisionToCorps({
        divisions: [div1, div2, div3, transitDiv, makeDivision({ id: 'd5' })],
      }),
      false,
    );
  });

  it('tracks 3-hex Corps HQ command radius and airborne drop exemption accurately', () => {
    const state = makeTestState();
    const inCmd = makeDivision({ id: 'd_in', col: 10, row: 13, moveBase: 5 }); // dist 3
    const outCmd = makeDivision({ id: 'd_out', col: 10, row: 14, moveBase: 5 }); // dist 4
    const airborne = makeDivision({
      id: 'd_ab',
      type: 'airborne',
      col: 10,
      row: 16, // dist 6
      moveBase: 5,
      airborneDropSupplyTurns: 3,
    });
    const corps = makeCorps({ id: 'c1', col: 10, row: 10, divisions: [inCmd, outCmd, airborne] });
    state.corps = [corps];

    refreshCommandRadius(state);
    assert.equal(isDivisionInCommandRadius(inCmd, corps), true);
    assert.equal(inCmd.inCommandRadius, true);
    assert.equal(outCmd.inCommandRadius, false);
    assert.equal(airborne.inCommandRadius, false);
    assert.equal(isDivisionCommandExempt(airborne), true);
    assert.equal(isDivisionCommandExempt(outCmd), false);

    // Effective MP reflects -20% out-of-command penalty (5 -> 4), except airborne drop exempt!
    assert.equal(getEffectiveDivisionMP(state, inCmd, corps), 5);
    assert.equal(getEffectiveDivisionMP(state, outCmd, corps), 4);
    assert.equal(getEffectiveDivisionMP(state, airborne, corps), 5);

    // Once airborne drop timer expires, out-of-command penalty applies.
    airborne.airborneDropSupplyTurns = 0;
    assert.equal(isDivisionCommandExempt(airborne), false);
    assert.equal(getEffectiveDivisionMP(state, airborne, corps), 4);
  });

  it('exerts ZOC only from active combat divisions into passable hexes (not solo HQs or inactive divs)', () => {
    const state = makeTestState();
    const seaNeighbor = getHex(state.hexes, 15, 14);
    assert.ok(seaNeighbor);
    seaNeighbor.terrain = 'sea';

    const axisActive = makeDivision({
      id: 'ax_active',
      side: 'axis',
      corpsId: 'c_ax',
      col: 15,
      row: 15,
    });
    const axisTransit = makeDivision({
      id: 'ax_transit',
      side: 'axis',
      corpsId: 'c_ax',
      col: 5,
      row: 5,
      inTransitTurns: 1,
    });
    const axisCorps = makeCorps({
      id: 'c_ax',
      side: 'axis',
      armyGroup: 'ag_b',
      col: 20,
      row: 20, // Solo HQ far from divisions
      divisions: [axisActive, axisTransit],
    });
    state.corps = [axisCorps];

    // Adjacent passable hex to active Axis div is in ZOC; sea neighbor is NOT.
    assert.equal(isInEnemyZOC(state, { col: 15, row: 16 }, 'allies'), true);
    assert.equal(isInEnemyZOC(state, { col: 15, row: 14 }, 'allies'), false);
    // Solo enemy Corps HQ does NOT exert ZOC.
    assert.equal(isInEnemyZOC(state, { col: 20, row: 21 }, 'allies'), false);
    // In-transit enemy division does NOT exert ZOC.
    assert.equal(isInEnemyZOC(state, { col: 5, row: 6 }, 'allies'), false);
  });
});

describe('movement costs, effective MP, and deterministic Dijkstra reachability', () => {
  it('computes terrain, road, rail, weather, interdiction, and blown Rhine movement step costs', () => {
    const state = makeTestState();
    const terrains: readonly [TerrainType, number, number][] = [
      ['clear', 1, 1],
      ['bocage', 2, 2],
      ['forest', 2, 3],
      ['rough', 2, 2],
      ['urban', 1, 2],
      ['polder', 2, 3],
      ['westwall', 2, 3],
      ['sea', Infinity, Infinity],
      ['border_neutral', Infinity, Infinity],
    ];

    for (const [terrain, expectedInf, expectedArm] of terrains) {
      const target = getHex(state.hexes, 10, 11);
      assert.ok(target);
      target.terrain = terrain;
      target.hasRoad = false;
      target.hasRail = false;
      target.interdictedTurns = 0;

      assert.equal(
        getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'inf'),
        expectedInf,
      );
      assert.equal(
        getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'arm'),
        expectedArm,
      );
    }

    // Road overrides forest to 1.0; undamaged friendly rail overrides to 0.5; mud adds +1 off-road only.
    const tile = getHex(state.hexes, 10, 11);
    assert.ok(tile);
    tile.terrain = 'forest';
    state.weather = 'rain_mud';
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'arm'),
      4, // 3 + 1 mud
    );
    tile.hasRoad = true;
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'arm'),
      1, // Road ignores mud
    );
    tile.hasRail = true;
    tile.owner = 'allies';
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'arm'),
      0.5, // Strategic rail
    );
    tile.interdictedTurns = 1;
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'arm'),
      2, // Interdiction disables rail 0.5 -> road 1.0 + 1 interdiction
    );

    // Blown Rhine adds +1 without Bailey Bridges, waived once Bailey Bridges unlocked.
    tile.interdictedTurns = 0;
    tile.hasRail = false;
    tile.hasRoad = true;
    const rhineDir = addSymmetricRiver(
      state.hexes,
      { col: 10, row: 10 },
      { col: 10, row: 11 },
      'rhine',
    );
    state.rhineBridges = [
      { col: 10, row: 10, edge: rhineDir, status: 'blown', repairTurnsRemaining: 2 },
    ];
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'inf'),
      2,
    );
    state.hqPolicies.unlockedRequisitions = ['bailey_bridges'];
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 10 }, { col: 10, row: 11 }, 'allies', 'inf'),
      1,
    );
  });

  it('enforces posture, supply, and Axis panzer lock in getEffectiveDivisionMP & getEffectiveCorpsHQMP', () => {
    const state = makeTestState();
    const div = makeDivision({ moveBase: 5, supplyStatus: 'supplied' });
    const corps = makeCorps({ divisions: [div], posture: 'standard', supplyStatus: 'supplied' });

    assert.equal(getEffectiveDivisionMP(state, div, corps), 5);
    assert.equal(getEffectiveCorpsHQMP(state, corps), 4);

    div.supplyStatus = 'low_fuel';
    corps.supplyStatus = 'low_fuel';
    assert.equal(getEffectiveDivisionMP(state, div, corps), 4);
    assert.equal(getEffectiveCorpsHQMP(state, corps), 3);

    div.supplyStatus = 'out_of_supply';
    corps.supplyStatus = 'out_of_supply';
    assert.equal(getEffectiveDivisionMP(state, div, corps), 3);
    assert.equal(getEffectiveCorpsHQMP(state, corps), 2);

    corps.posture = 'hold';
    assert.equal(getEffectiveDivisionMP(state, div, corps), 1);
    assert.equal(getEffectiveCorpsHQMP(state, corps), 1);

    corps.posture = 'refit';
    assert.equal(getEffectiveDivisionMP(state, div, corps), 0);
    assert.equal(getEffectiveCorpsHQMP(state, corps), 0);

    // Axis panzer surprise lock immobilizes Axis armored/ss_panzer divs & pure-armored HQ.
    state.axisInternal.panzerSurpriseLockTurns = 1;
    const pzDiv = makeDivision({
      id: 'pz1',
      side: 'axis',
      type: 'ss_panzer',
      moveBase: 5,
    });
    const pzCorps = makeCorps({
      id: 'c_pz',
      side: 'axis',
      armyGroup: 'ag_b',
      divisions: [pzDiv],
    });
    assert.equal(getEffectiveDivisionMP(state, pzDiv, pzCorps), 0);
    assert.equal(getEffectiveCorpsHQMP(state, pzCorps), 0);
  });

  it('stops movement on entering enemy ZOC, forbids ZOC-to-ZOC, passes through full friendly hexes, and finds optimal rail paths', () => {
    const state = makeTestState();
    const mover = makeDivision({ id: 'mover', col: 10, row: 10, moveBase: 5 });
    const allyA = makeDivision({ id: 'a1', col: 10, row: 9 });
    const allyB = makeDivision({ id: 'a2', col: 10, row: 9 });
    const corps = makeCorps({ id: 'c1', col: 10, row: 10, divisions: [mover, allyA, allyB] });

    // Axis enemy at (10, 13) exerts ZOC onto (10, 12) and (11, 12).
    const enemy = makeDivision({
      id: 'en1',
      side: 'axis',
      corpsId: 'c_en',
      col: 10,
      row: 13,
    });
    const enemyCorps = makeCorps({
      id: 'c_en',
      side: 'axis',
      armyGroup: 'ag_b',
      col: 10,
      row: 14,
      divisions: [enemy],
    });
    state.corps = [corps, enemyCorps];

    const reachable = getReachableHexes(state, mover, corps);

    // Can pass through full-stacked (10,9) to reach (10,8), but cannot STOP at (10,9).
    assert.equal(reachable.has(hexKey(10, 9)), false);
    assert.equal(reachable.has(hexKey(10, 8)), true);

    // Can enter enemy ZOC at (10,12), which sets entersEnemyZOC=true, and CANNOT continue past it into (11,13).
    const zocEntry = reachable.get(hexKey(10, 12));
    assert.ok(zocEntry);
    assert.equal(zocEntry.entersEnemyZOC, true);

    // Starting IN enemy ZOC at (10,12): direct ZOC-to-ZOC move to (11,12) or (9,12) is forbidden!
    mover.col = 10;
    mover.row = 12;
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 12 }, { col: 11, row: 12 }, 'allies', 'inf'),
      Infinity,
    );
    assert.equal(
      getMovementStepCost(state, { col: 10, row: 12 }, { col: 9, row: 12 }, 'allies', 'inf'),
      Infinity,
    );

    // With 1 MP remaining, division CANNOT move ZOC-to-ZOC, CAN disengage north to non-ZOC (10,11).
    const fromZocOneMp = getReachableHexes(state, mover, corps, 1);
    assert.equal(fromZocOneMp.has(hexKey(11, 12)), false);
    assert.equal(fromZocOneMp.has(hexKey(9, 12)), false);
    assert.equal(fromZocOneMp.has(hexKey(10, 11)), true);

    // With full MP, reaching (11,12) MUST detour out of ZOC through non-ZOC (11,11) (cost 2, never direct step cost 1).
    assert.equal(isInEnemyZOC(state, { col: 11, row: 11 }, 'allies'), false);
    const fromZocFull = getReachableHexes(state, mover, corps);
    const detourEntry = fromZocFull.get(hexKey(11, 12));
    assert.ok(detourEntry);
    assert.equal(detourEntry.cost, 2);
    assert.deepEqual(detourEntry.path, [
      { col: 10, row: 12 },
      { col: 11, row: 11 },
      { col: 11, row: 12 },
    ]);

    // HQ reachability allows stopping on 2-division friendly hex (10,9) if no other friendly HQ is there.
    const hqReach = getReachableHQHexes(state, corps);
    assert.equal(hqReach.has(hexKey(10, 9)), true);

    // findShortestPath takes cheap rail corridor over expensive forest direct line.
    const forestHex = getHex(state.hexes, 4, 4);
    const railA = getHex(state.hexes, 3, 3);
    const railB = getHex(state.hexes, 3, 4);
    const railC = getHex(state.hexes, 4, 5);
    assert.ok(forestHex && railA && railB && railC);
    forestHex.terrain = 'forest'; // arm cost 3
    railA.hasRail = true;
    railB.hasRail = true;
    railC.hasRail = true;

    const shortest = findShortestPath(
      state,
      { col: 4, row: 3 },
      { col: 4, row: 5 },
      'allies',
      'arm',
    );
    assert.ok(shortest);
    assert.equal(shortest.cost, 1.5); // (4,3)->(3,3)[0.5]->(3,4)[0.5]->(4,5)[0.5] beats forest (3+0.5=3.5)
    assert.deepEqual(shortest.path, [
      { col: 4, row: 3 },
      { col: 3, row: 3 },
      { col: 3, row: 4 },
      { col: 4, row: 5 },
    ]);
  });
});

describe('Scheldt clearance gate -> Antwerp activation, Dijkstra supply trace, and pocket attrition', () => {
  it('activates Antwerp (19,8) strictly when Antwerp AND both Scheldt hexes (18,7) & (18,8) are Allied and Axis-free', () => {
    const state = makeTestState({ hexes: buildClearGrid('axis') });
    const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    const walcheren = getHex(
      state.hexes,
      SCHELDT_ESTUARY_HEXES[0].col,
      SCHELDT_ESTUARY_HEXES[0].row,
    );
    const southScheldt = getHex(
      state.hexes,
      SCHELDT_ESTUARY_HEXES[1].col,
      SCHELDT_ESTUARY_HEXES[1].row,
    );
    assert.ok(antwerp && walcheren && southScheldt);
    antwerp.portCapacity = 60;
    antwerp.portActive = false;

    // 1. Axis owns Antwerp -> false
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);

    // 2. Allies capture Antwerp and adjacent (18,8), but Walcheren (18,7) [odd-q dist 2] is still Axis -> MUST STAY FALSE!
    antwerp.owner = 'allies';
    southScheldt.owner = 'allies';
    assert.equal(isScheldtCleared(state), false);
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);

    // 3. Allies also own (18,7), but an active Axis division still sits on (18,8) -> MUST STAY FALSE!
    walcheren.owner = 'allies';
    const axisHoldout = makeDivision({
      id: 'ax_scheldt',
      side: 'axis',
      corpsId: 'c_scheldt',
      col: 18,
      row: 8,
    });
    state.corps = [
      makeCorps({
        id: 'c_scheldt',
        side: 'axis',
        armyGroup: 'ag_b',
        col: 18,
        row: 8,
        divisions: [axisHoldout],
      }),
    ];
    assert.equal(isScheldtCleared(state), false);
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);

    // 4. Axis holdout division eliminated, but solo Axis Corps HQ still sits on (18,8) -> MUST STAY FALSE!
    axisHoldout.strength = 0;
    assert.equal(isScheldtCleared(state), false);
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);

    // 5. Displace Axis Corps HQ off Scheldt -> BOTH Scheldt hexes cleared -> Antwerp flips portActive = true!
    const scheldtCorps = state.corps[0];
    assert.ok(scheldtCorps);
    scheldtCorps.col = 20;
    scheldtCorps.row = 8;
    assert.equal(isScheldtCleared(state), true);
    assert.equal(updateAntwerpPortStatus(state), true);
    assert.equal(antwerp.portActive, true);

    // 6. Solo Axis Corps HQ on Walcheren (18,7) or Antwerp (19,8) closes Antwerp again.
    scheldtCorps.col = 18;
    scheldtCorps.row = 7;
    assert.equal(isScheldtCleared(state), false);
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);

    scheldtCorps.col = ANTWERP_HEX.col;
    scheldtCorps.row = ANTWERP_HEX.row;
    assert.equal(isScheldtCleared(state), true);
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);

    // 7. If Axis recaptures Walcheren (18,7) even with HQ gone, Antwerp stays closed.
    scheldtCorps.col = 20;
    scheldtCorps.row = 8;
    assert.equal(updateAntwerpPortStatus(state), true);
    walcheren.owner = 'axis';
    assert.equal(updateAntwerpPortStatus(state), false);
    assert.equal(antwerp.portActive, false);
  });

  it('traces Dijkstra supply from active ports/railheads, applies finalPushSupplyBuffer, enforces ZOC supply rules, and honors airborne drop override', () => {
    const state = makeTestState({ hexes: buildClearGrid('allies') });
    // Port at (2, 10)
    const port = getHex(state.hexes, 2, 10);
    assert.ok(port);
    port.portCapacity = 20;
    port.portActive = true;

    // Axis railhead at (28, 10) on Axis-owned eastern strip (cols 24..29)
    for (let row = 0; row < MAP_ROWS; row += 1) {
      for (let col = 24; col < MAP_COLS; col += 1) {
        const t = getHex(state.hexes, col, row);
        if (t) t.owner = 'axis';
      }
    }
    const axisRailhead = getHex(state.hexes, 28, 10);
    assert.ok(axisRailhead);
    axisRailhead.supplySource = 'axis';

    // 1. Distance bands: clear cost = 1.0/hex, BASE_SUPPLY_RANGE = 10.0
    const suppliedDiv = makeDivision({ id: 'sup', col: 11, row: 10 }); // dist 9 <= 10 -> supplied
    const stretchedDiv = makeDivision({ id: 'low', col: 13, row: 10 }); // dist 11 in (10, 15] -> low_fuel
    const distantDiv = makeDivision({ id: 'oos', col: 20, row: 10 }); // dist 18 > 15 -> out_of_supply
    const airborneDrop = makeDivision({
      id: 'ab_drop',
      type: 'airborne',
      col: 22,
      row: 10, // dist 20 > 15, but emergency drop supply active!
      airborneDropSupplyTurns: 2,
    });
    const alliedCorps = makeCorps({
      id: 'c_allies',
      col: 5,
      row: 10,
      divisions: [suppliedDiv, stretchedDiv, distantDiv, airborneDrop],
    });

    const axisDiv = makeDivision({
      id: 'ax_sup',
      side: 'axis',
      corpsId: 'c_axis',
      col: 25,
      row: 10,
    });
    const axisCorps = makeCorps({
      id: 'c_axis',
      side: 'axis',
      armyGroup: 'ag_b',
      col: 26,
      row: 10,
      divisions: [axisDiv],
    });
    state.corps = [alliedCorps, axisCorps];

    assert.equal(getSupplyTraceRange(state, 'allies'), BASE_SUPPLY_RANGE);
    updateSupplyNetwork(state);

    assert.equal(suppliedDiv.supplyStatus, 'supplied');
    assert.equal(stretchedDiv.supplyStatus, 'low_fuel');
    assert.equal(distantDiv.supplyStatus, 'out_of_supply');
    assert.equal(airborneDrop.supplyStatus, 'supplied'); // Airborne drop override
    assert.equal(axisDiv.supplyStatus, 'supplied');

    // G-4 J.C.H. Lee carries no staff range buff; finalPushSupplyBuffer (+1.0 -> 11.0) brings dist 11 into supplied!
    state.staff.g4_logistics = 'g4_lee';
    assert.equal(getSupplyTraceRange(state, 'allies'), BASE_SUPPLY_RANGE);
    state.finalPushSupplyBuffer = true;
    assert.equal(getSupplyTraceRange(state, 'allies'), BASE_SUPPLY_RANGE + 1.0);
    updateSupplyNetwork(state);
    assert.equal(stretchedDiv.supplyStatus, 'supplied');

    // Airborne drop expiry drops it to out_of_supply.
    airborneDrop.airborneDropSupplyTurns = 0;
    updateSupplyNetwork(state);
    assert.equal(airborneDrop.supplyStatus, 'out_of_supply');

    // classifySupplyStatus helper checks
    assert.equal(classifySupplyStatus(10, 10), 'supplied');
    assert.equal(classifySupplyStatus(15, 10), 'low_fuel');
    assert.equal(classifySupplyStatus(15.5, 10), 'out_of_supply');
    assert.equal(classifySupplyStatus(Infinity, 10), 'out_of_supply');
  });

  it('blocks supply through empty enemy-ZOC hexes while allowing friendly-occupied hexes to negate enemy ZOC', () => {
    // Construct a 1-hex-wide land causeway surrounded by sea from port (5,10) -> (6,10) -> (7,10) -> (8,10),
    // with an Axis unit at (6,11) projecting ZOC onto (6,10) and (7,10).
    const state = makeTestState({ hexes: buildClearGrid('allies') });
    for (const tile of state.hexes) {
      tile.terrain = 'sea';
    }
    for (const [c, r, owner] of [
      [5, 10, 'allies'],
      [6, 10, 'allies'],
      [7, 10, 'allies'],
      [8, 10, 'allies'],
      [6, 11, 'axis'],
    ] as const) {
      const t = getHex(state.hexes, c, r);
      assert.ok(t);
      t.terrain = 'clear';
      t.owner = owner;
    }
    const port = getHex(state.hexes, 5, 10);
    assert.ok(port);
    port.portCapacity = 20;
    port.portActive = true;

    const frontlineDiv = makeDivision({ id: 'front', col: 7, row: 10 });
    const pocketedDiv = makeDivision({ id: 'pocket', col: 8, row: 10 });
    const alliedCorps = makeCorps({
      id: 'c_allies',
      col: 5,
      row: 10,
      divisions: [frontlineDiv, pocketedDiv],
    });
    const axisRaider = makeDivision({
      id: 'ax_raider',
      side: 'axis',
      corpsId: 'c_ax',
      col: 6,
      row: 11,
    });
    const axisCorps = makeCorps({
      id: 'c_ax',
      side: 'axis',
      armyGroup: 'ag_b',
      col: 6,
      row: 11,
      divisions: [axisRaider],
    });
    state.corps = [alliedCorps, axisCorps];

    // Empty (6,10) is in Axis ZOC -> blocks supply to BOTH (7,10) and (8,10)!
    assert.equal(isInEnemyZOC(state, { col: 6, row: 10 }, 'allies'), true);
    assert.equal(getSupplyStepCost(state, { col: 5, row: 10 }, { col: 6, row: 10 }, 'allies'), Infinity);
    updateSupplyNetwork(state);
    assert.equal(frontlineDiv.supplyStatus, 'out_of_supply');
    assert.equal(pocketedDiv.supplyStatus, 'out_of_supply');

    // Place a friendly garrison division on (6,10): friendly occupation negates enemy ZOC for reception AND pass-through!
    const screenDiv = makeDivision({ id: 'screen', col: 6, row: 10 });
    alliedCorps.divisions.push(screenDiv);
    const distances = computeSupplyDistances(state, 'allies');
    assert.equal(distances.get(hexKey(6, 10)), 1);
    assert.equal(distances.get(hexKey(7, 10)), 2);
    assert.equal(distances.get(hexKey(8, 10)), 3);
    updateSupplyNetwork(state);
    assert.equal(screenDiv.supplyStatus, 'supplied');
    assert.equal(frontlineDiv.supplyStatus, 'supplied');
    assert.equal(pocketedDiv.supplyStatus, 'supplied');
  });

  it('applies +20 fatigue pocket attrition, -10 strength when already at 100 fatigue, and surrenders at 0 strength', () => {
    const state = makeTestState();
    const okDiv = makeDivision({
      id: 'ok',
      supplyStatus: 'supplied',
      fatigue: 30,
      strength: 100,
    });
    const freshPocket = makeDivision({
      id: 'p_fresh',
      supplyStatus: 'out_of_supply',
      fatigue: 80,
      strength: 50,
    });
    const exhaustedPocket = makeDivision({
      id: 'p_exhausted',
      supplyStatus: 'out_of_supply',
      fatigue: 100,
      strength: 10,
    });
    const corps = makeCorps({
      id: 'c1',
      divisions: [okDiv, freshPocket, exhaustedPocket],
    });
    state.corps = [corps];

    // Tick 1: p_fresh climbs 80 -> 100 (no str loss yet); p_exhausted drops 10 -> 0 and surrenders!
    const res1 = applyPocketAttrition(state);
    assert.deepEqual(res1.attritedDivisionIds, ['p_fresh', 'p_exhausted']);
    assert.deepEqual(res1.surrenderedDivisionIds, ['p_exhausted']);
    assert.equal(okDiv.fatigue, 30);
    assert.equal(okDiv.strength, 100);
    assert.equal(freshPocket.fatigue, 100);
    assert.equal(freshPocket.strength, 50);
    assert.equal(corps.divisions.map((d) => d.id).join(','), 'ok,p_fresh');
    assert.equal(state.destroyedDivisions.length, 1);
    assert.equal(state.destroyedDivisions[0]?.id, 'p_exhausted');
    assert.equal(state.destroyedDivisions[0]?.strength, 0);

    // Tick 2: p_fresh is now already at fatigue 100 -> takes -10 strength (50 -> 40).
    const res2 = applyPocketAttrition(state);
    assert.deepEqual(res2.attritedDivisionIds, ['p_fresh']);
    assert.deepEqual(res2.surrenderedDivisionIds, []);
    assert.equal(freshPocket.fatigue, 100);
    assert.equal(freshPocket.strength, 40);
  });
});

describe('defensive fail-closed guards, riverNames integrity, and solo enemy HQ supply sources', () => {
  it('guards getDirectionBetween, step costs, effective MP, reachability, and findShortestPath against OOB, impassable, and non-finite inputs', () => {
    const state = makeTestState();
    const seaTile = getHex(state.hexes, 0, 0);
    assert.ok(seaTile);
    seaTile.terrain = 'sea';

    // getDirectionBetween rejects out-of-bounds and fractional coordinates; oddQToAxial/axialToOddQ/hexDistance still support arbitrary integers.
    assert.equal(getDirectionBetween({ col: -1, row: 0 }, { col: 0, row: 0 }), null);
    assert.equal(getDirectionBetween({ col: 0, row: -1 }, { col: 0, row: 0 }), null);
    assert.equal(getDirectionBetween({ col: 0, row: 0 }, { col: -1, row: 0 }), null);
    assert.equal(getDirectionBetween({ col: 0.5, row: 0 }, { col: 0.5, row: 1 }), null);
    const negAxial = oddQToAxial(-5, -3);
    assert.deepEqual(axialToOddQ(negAxial.q, negAxial.r), { col: -5, row: -3 });
    assert.equal(hexDistance({ col: -1, row: 0 }, { col: 0, row: 0 }), 1);

    // getMovementStepCost & getSupplyStepCost fail closed on OOB or impassable `from`.
    assert.equal(
      getMovementStepCost(state, { col: -1, row: 0 }, { col: 0, row: 1 }, 'allies', 'inf'),
      Infinity,
    );
    assert.equal(
      getMovementStepCost(state, { col: 0, row: 0 }, { col: 0, row: 1 }, 'allies', 'inf'),
      Infinity,
    );
    assert.equal(
      getSupplyStepCost(state, { col: -1, row: 0 }, { col: 0, row: 1 }, 'allies'),
      Infinity,
    );
    assert.equal(
      getSupplyStepCost(state, { col: 0, row: 0 }, { col: 0, row: 1 }, 'allies'),
      Infinity,
    );

    // Non-finite moveBase / MP budgets fail closed to 0 / empty Map.
    const div = makeDivision({ col: 5, row: 5, moveBase: Number.NaN });
    const corps = makeCorps({ col: 5, row: 5, divisions: [div] });
    state.corps = [corps];
    assert.equal(getEffectiveDivisionMP(state, div, corps), 0);
    div.moveBase = Number.POSITIVE_INFINITY;
    assert.equal(getEffectiveDivisionMP(state, div, corps), 0);
    div.moveBase = Number.NEGATIVE_INFINITY;
    assert.equal(getEffectiveDivisionMP(state, div, corps), 0);

    div.moveBase = 4;
    assert.equal(getReachableHexes(state, div, corps, Number.NaN).size, 0);
    assert.equal(getReachableHexes(state, div, corps, Number.POSITIVE_INFINITY).size, 0);
    assert.equal(getReachableHexes(state, div, corps, -1).size, 0);
    assert.equal(getReachableHQHexes(state, corps, Number.NaN).size, 0);
    assert.equal(getReachableHQHexes(state, corps, Number.POSITIVE_INFINITY).size, 0);

    div.mpSpent = Number.NaN;
    assert.equal(getReachableHexes(state, div, corps).size, 0);
    div.mpSpent = 0;

    // Impassable sea start fails closed in getReachableHexes.
    div.col = 0;
    div.row = 0;
    assert.equal(getReachableHexes(state, div, corps, 4).size, 0);

    // findShortestPath fails closed on NaN maxCost, negative maxCost, or impassable start/target.
    assert.equal(
      findShortestPath(state, { col: 5, row: 5 }, { col: 8, row: 5 }, 'allies', 'inf', Number.NaN),
      null,
    );
    assert.equal(
      findShortestPath(state, { col: 5, row: 5 }, { col: 5, row: 5 }, 'allies', 'inf', -1),
      null,
    );
    assert.equal(
      findShortestPath(state, { col: 0, row: 0 }, { col: 0, row: 0 }, 'allies', 'inf'),
      null,
    );
    assert.equal(
      findShortestPath(state, { col: 0, row: 0 }, { col: 0, row: 1 }, 'allies', 'inf'),
      null,
    );
    assert.deepEqual(
      findShortestPath(state, { col: 5, row: 5 }, { col: 5, row: 5 }, 'allies', 'inf', 0),
      { path: [{ col: 5, row: 5 }], cost: 0 },
    );
  });

  it('detects one-sided riverNames and orphaned riverNames keys in validateRiverSymmetry', () => {
    const hexes = buildClearGrid();

    // 1. One-sided riverNames on an otherwise symmetric river edge.
    const dir = addSymmetricRiver(hexes, { col: 14, row: 14 }, { col: 14, row: 15 });
    const northTile = getHex(hexes, 14, 14);
    assert.ok(northTile);
    northTile.riverNames = { [dir]: 'rhine' };

    const oneSidedViolations = validateRiverSymmetry(hexes);
    assert.ok(
      oneSidedViolations.some(
        (v) => v.col === 14 && v.row === 14 && v.dir === dir && v.reason === 'mismatched_river_name',
      ),
    );
    assert.ok(
      oneSidedViolations.some(
        (v) =>
          v.col === 14 &&
          v.row === 15 &&
          v.dir === oppositeDirection(dir) &&
          v.reason === 'mismatched_river_name',
      ),
    );

    // 2. Orphaned riverNames entry whose direction is absent from tile.riverEdges.
    const cleanHexes = buildClearGrid();
    const orphanTile = getHex(cleanHexes, 20, 20);
    assert.ok(orphanTile);
    orphanTile.riverNames = { 3: 'rhine' };

    const orphanViolations = validateRiverSymmetry(cleanHexes);
    assert.deepEqual(orphanViolations, [
      { col: 20, row: 20, dir: 3, reason: 'orphaned_river_name' },
    ]);
  });

  it('excludes supply sources occupied by a solo enemy Corps HQ in computeSupplyDistances', () => {
    const state = makeTestState({ hexes: buildClearGrid('allies') });
    const port = getHex(state.hexes, 5, 10);
    assert.ok(port);
    port.portCapacity = 20;
    port.portActive = true;

    const soloAxisHq = makeCorps({
      id: 'c_axis_raider',
      side: 'axis',
      armyGroup: 'ag_b',
      col: 5,
      row: 10,
      divisions: [],
    });
    state.corps = [soloAxisHq];

    // Solo Axis Corps HQ sitting on the Allied port prevents supply source seeding.
    const blockedDistances = computeSupplyDistances(state, 'allies');
    assert.equal(blockedDistances.size, 0);

    // Once the solo Axis HQ moves away, the port seeds normally.
    soloAxisHq.col = 25;
    soloAxisHq.row = 25;
    const openDistances = computeSupplyDistances(state, 'allies');
    assert.equal(openDistances.get(hexKey(5, 10)), 0);
  });
});


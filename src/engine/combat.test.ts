import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  COMBAT_BAND_TABLE,
  EXPERIENCE_MOD,
  SEASON_WEATHER_WEIGHTS,
  TERRAIN_DEFENSE_MOD,
  WEATHER_AIR_SCALE,
  checkRemagenBridgeCrossing,
  classifyCombatOutcome,
  computeAttackContribution,
  computeDefenseContribution,
  computeRawDivisionPower,
  findBestRetreatHex,
  getHexDefenseMultiplier,
  getSeasonForDate,
  isIntactRhineBridgeEdge,
  previewCombatOdds,
  resolveCombat,
  rollWeather,
  validateAttackOrder,
} from './combat.ts';
import {
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getDirectionBetween,
  getHex,
  oppositeDirection,
  refreshCommandRadius,
} from './hexMath.ts';
import { SeededRNG, computeStateHash } from './rng.ts';
import {
  ANTWERP_HEX,
  BRUSSELS_HEX,
  DEFAULT_CORPS_COMMAND_RADIUS,
  HISTORICAL_DEFAULT_STAFF,
  INITIAL_COALITION_COHESION,
  INITIAL_HIDDEN_RELATIONSHIPS,
  MAP_COLS,
  MAP_ROWS,
  PARIS_HEX,
  SCHELDT_ESTUARY_HEXES,
  SCHEMA_VERSION,
} from './types.ts';
import type {
  CampaignState,
  CommandStakeholderId,
  CommanderRelationship,
  Corps,
  Division,
  ExperienceTier,
  HexCoord,
  HexTile,
  RiverName,
  TerrainType,
  WeatherType,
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

function addRiverBetween(
  hexes: HexTile[],
  a: HexCoord,
  b: HexCoord,
  riverName?: RiverName,
): void {
  const dir = getDirectionBetween(a, b);
  assert.notEqual(dir, null, 'Hexes must be adjacent to place a river edge');
  if (dir === null) return;
  const opp = oppositeDirection(dir);
  const tileA = getHex(hexes, a.col, a.row);
  const tileB = getHex(hexes, b.col, b.row);
  assert.ok(tileA && tileB);
  if (!tileA.riverEdges.includes(dir)) tileA.riverEdges.push(dir);
  if (!tileB.riverEdges.includes(opp)) tileB.riverEdges.push(opp);
  if (riverName !== undefined) {
    tileA.riverNames = { ...(tileA.riverNames ?? {}), [dir]: riverName };
    tileB.riverNames = { ...(tileB.riverNames ?? {}), [opp]: riverName };
  }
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

function makeDivision(overrides: Partial<Division> = {}): Division {
  return {
    id: 'div_test_1',
    name: 'Test Infantry Div',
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
    army: '1st_us',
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

function makeNeutralState(overrides: Partial<CampaignState> = {}): CampaignState {
  const commanders = cloneInitialCommanders();
  // Set neutral trust (60) so cooperative >70 bonus does not fire unless explicitly tested.
  commanders.bradley.trustLevel = 60;
  commanders.patton.trustLevel = 60;
  commanders.montgomery.trustLevel = 60;
  commanders.devers.trustLevel = 60;
  commanders.de_lattre.trustLevel = 60;
  commanders.washington.trustLevel = 60;

  return {
    schemaVersion: SCHEMA_VERSION,
    playableSide: 'allies',
    seed: 101,
    rngState: 101,
    turn: 5,
    maxTurns: 48,
    dateISO: '1944-07-04',
    phase: 'RESOLUTION',
    weather: 'clear',
    overlordPlan: {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-06',
    },
    staff: { ...HISTORICAL_DEFAULT_STAFF },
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
    fuelPool: 75,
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
      commanders,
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
    earlyFuelBonusMult: 1,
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
      turn: 5,
      dateISO: '1944-07-04',
    },
    ...overrides,
  };
}

function makeFixedRng(fixedFloat: number): SeededRNG {
  const rng = new SeededRNG(1);
  // Deterministic mock implementing RngLike via subclass-free object override
  Object.defineProperty(rng, 'nextFloat', {
    value: () => fixedFloat,
  });
  return rng;
}

describe('Seasonal Weather Model', () => {
  it('freezes WEATHER_AIR_SCALE & SEASON_WEATHER_WEIGHTS and sums each season to 1.00', () => {
    assert.equal(Object.isFrozen(WEATHER_AIR_SCALE), true);
    assert.equal(Object.isFrozen(SEASON_WEATHER_WEIGHTS), true);
    assert.deepEqual(WEATHER_AIR_SCALE, {
      clear: 1.0,
      rain_mud: 0.5,
      overcast: 0.3,
      snow_freeze: 0.2,
    });

    for (const season of ['summer', 'autumn', 'winter', 'spring'] as const) {
      const weights = SEASON_WEATHER_WEIGHTS[season];
      assert.equal(Object.isFrozen(weights), true);
      const sum = weights.clear + weights.overcast + weights.rain_mud + weights.snow_freeze;
      assert.ok(Math.abs(sum - 1.0) < 1e-12, `Expected ${season} weights to sum to 1.0, got ${sum}`);
    }
  });

  it('maps all 12 calendar months to seasons and rejects malformed dates', () => {
    assert.equal(getSeasonForDate('1944-06-06'), 'summer');
    assert.equal(getSeasonForDate('1944-07-15'), 'summer');
    assert.equal(getSeasonForDate('1944-08-31'), 'summer');
    assert.equal(getSeasonForDate('1944-09-01'), 'autumn');
    assert.equal(getSeasonForDate('1944-10-12'), 'autumn');
    assert.equal(getSeasonForDate('1944-11-30'), 'autumn');
    assert.equal(getSeasonForDate('1944-12-16'), 'winter');
    assert.equal(getSeasonForDate('1945-01-01'), 'winter');
    assert.equal(getSeasonForDate('1945-02-28'), 'winter');
    assert.equal(getSeasonForDate('1945-03-07'), 'spring');
    assert.equal(getSeasonForDate('1945-04-15'), 'spring');
    assert.equal(getSeasonForDate('1945-05-08'), 'spring');

    assert.throws(() => getSeasonForDate('1944-00-01'), RangeError);
    assert.throws(() => getSeasonForDate('1944-13-01'), RangeError);
    assert.throws(() => getSeasonForDate('invalid-date'), RangeError);
  });

  it('rolls weather deterministically matching seasonal distributions with zero snow outside winter', () => {
    const rngA = new SeededRNG('weather-seed-1944');
    const rngB = new SeededRNG('weather-seed-1944');
    for (let i = 0; i < 50; i += 1) {
      assert.equal(rollWeather('1944-12-20', rngA), rollWeather('1944-12-20', rngB));
    }

    const sampleCount = 4000;
    const winterRng = new SeededRNG(9001);
    const winterCounts: Record<WeatherType, number> = {
      clear: 0,
      overcast: 0,
      rain_mud: 0,
      snow_freeze: 0,
    };
    for (let i = 0; i < sampleCount; i += 1) {
      winterCounts[rollWeather('1944-12-20', winterRng)] += 1;
    }
    assert.ok(Math.abs(winterCounts.clear / sampleCount - 0.15) < 0.03);
    assert.ok(Math.abs(winterCounts.overcast / sampleCount - 0.4) < 0.03);
    assert.ok(Math.abs(winterCounts.rain_mud / sampleCount - 0.1) < 0.03);
    assert.ok(Math.abs(winterCounts.snow_freeze / sampleCount - 0.35) < 0.03);

    for (const dateISO of ['1944-07-01', '1944-10-01', '1945-04-01']) {
      const nonWinterRng = new SeededRNG(dateISO);
      for (let i = 0; i < 2000; i += 1) {
        assert.notEqual(rollWeather(dateISO, nonWinterRng), 'snow_freeze');
      }
    }
  });
});

describe('Effective Division Power & Hex Terrain/Fort Modifiers', () => {
  it('computes raw power across Experience 1..5, strength, fatigue, and inactive guards', () => {
    const expectedMods: Record<ExperienceTier, number> = {
      1: 0.85,
      2: 0.95,
      3: 1.0,
      4: 1.1,
      5: 1.2,
    };
    for (const tier of [1, 2, 3, 4, 5] as const) {
      assert.equal(EXPERIENCE_MOD[tier], expectedMods[tier]);
      const div = makeDivision({
        attackBase: 20,
        defenseBase: 10,
        strength: 80,
        fatigue: 50,
        experience: tier,
      });
      // 20 * 0.8 * (1 - 50/200) * expMod = 12 * expMod
      assert.ok(Math.abs(computeRawDivisionPower(div, 'attack') - 12 * expectedMods[tier]) < 1e-9);
      assert.ok(Math.abs(computeRawDivisionPower(div, 'defense') - 6 * expectedMods[tier]) < 1e-9);
    }

    assert.equal(computeRawDivisionPower(makeDivision({ strength: 0 }), 'attack'), 0);
    assert.equal(computeRawDivisionPower(makeDivision({ inTransitTurns: 1 }), 'attack'), 0);
  });

  it('applies all 7 passable terrains, avoids Westwall fort double-counting, and handles Carpet Bombing & Rhino Cutters', () => {
    const state = makeNeutralState();
    const expectedTerrains: ReadonlyArray<readonly [TerrainType, number]> = [
      ['clear', 1.0],
      ['rough', 1.2],
      ['polder', 1.25],
      ['forest', 1.3],
      ['bocage', 1.35],
      ['urban', 1.45],
      ['westwall', 1.55],
    ];
    const infDiv = makeDivision({ type: 'infantry', nationality: 'US' });

    for (const [terrain, expected] of expectedTerrains) {
      assert.equal(TERRAIN_DEFENSE_MOD[terrain], expected);
      const hex = getHex(state.hexes, 12, 12);
      assert.ok(hex);
      hex.terrain = terrain;
      hex.fortLevel = terrain === 'westwall' ? 2 : 0;
      hex.carpetBombedTurn = null;
      assert.ok(
        Math.abs(getHexDefenseMultiplier(state, hex, 'allies', [infDiv]) - expected) < 1e-9,
        `Terrain ${terrain} expected ${expected}`,
      );
    }

    // Westwall fortLevel=2 does NOT double-count (1.55, not 1.86)
    const wwHex = getHex(state.hexes, 12, 12);
    assert.ok(wwHex);
    wwHex.terrain = 'westwall';
    wwHex.fortLevel = 2;
    assert.ok(Math.abs(getHexDefenseMultiplier(state, wwHex, 'allies', [infDiv]) - 1.55) < 1e-9);

    // Carpet Bombing Prep on Westwall: g2_strong -> x0.82 (1.271), g2_ultra -> x0.80 (1.24)
    wwHex.carpetBombedTurn = state.turn;
    state.staff.g2_intel = 'g2_strong';
    assert.ok(Math.abs(getHexDefenseMultiplier(state, wwHex, 'allies', [infDiv]) - 1.55 * 0.82) < 1e-9);

    state.staff.g2_intel = 'g2_ultra';
    assert.ok(Math.abs(getHexDefenseMultiplier(state, wwHex, 'allies', [infDiv]) - 1.55 * 0.8) < 1e-9);

    // Carpet Bombing floor clamped >= 1.00 on fortified clear hex (1.10 * 0.80 = 0.88 -> 1.00)
    wwHex.terrain = 'clear';
    wwHex.fortLevel = 1;
    assert.equal(getHexDefenseMultiplier(state, wwHex, 'allies', [infDiv]), 1.0);

    // Rhino Cutters cuts Bocage 1.35 -> 1.15 ONLY for US/UK armored/mechanized Allies
    wwHex.terrain = 'bocage';
    wwHex.fortLevel = 0;
    wwHex.carpetBombedTurn = null;
    state.hqPolicies.unlockedRequisitions.push('rhino_cutters');
    const usArmor = makeDivision({ type: 'armored', nationality: 'US' });
    const frArmor = makeDivision({ type: 'armored', nationality: 'FR' });
    assert.equal(getHexDefenseMultiplier(state, wwHex, 'allies', [infDiv]), 1.35);
    assert.equal(getHexDefenseMultiplier(state, wwHex, 'allies', [frArmor]), 1.35);
    assert.equal(getHexDefenseMultiplier(state, wwHex, 'allies', [usArmor]), 1.15);
    assert.equal(getHexDefenseMultiplier(state, wwHex, 'axis', [usArmor]), 1.35);
  });
});

describe('Attacker/Defender Modifiers, River Crossing & Mixed Converging Attacks', () => {
  it('applies river 1.25x, Bailey 1.12x, intact Remagen 1.00x, and accurate mixed converging attack', () => {
    const state = makeNeutralState();
    const targetCoord: HexCoord = { col: 11, row: 10 };
    const riverAttackerCoord: HexCoord = { col: 10, row: 10 };
    const dryAttackerCoord: HexCoord = { col: 11, row: 9 };

    addRiverBetween(state.hexes, riverAttackerCoord, targetCoord, 'rhine');

    const divRiver = makeDivision({
      id: 'div_river',
      corpsId: 'corps_us',
      col: riverAttackerCoord.col,
      row: riverAttackerCoord.row,
      attackBase: 10,
    });
    const divDry = makeDivision({
      id: 'div_dry',
      corpsId: 'corps_us',
      col: dryAttackerCoord.col,
      row: dryAttackerCoord.row,
      attackBase: 10,
    });
    const alliedCorps = makeCorps({
      id: 'corps_us',
      col: 10,
      row: 10,
      divisions: [divRiver, divDry],
    });
    const defDiv = makeDivision({
      id: 'div_de',
      corpsId: 'corps_de',
      side: 'axis',
      nationality: 'DE',
      col: targetCoord.col,
      row: targetCoord.row,
      defenseBase: 10,
    });
    const axisCorps = makeCorps({
      id: 'corps_de',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: targetCoord.col,
      row: targetCoord.row,
      divisions: [defDiv],
    });
    state.corps = [alliedCorps, axisCorps];
    const targetHex = getHex(state.hexes, targetCoord.col, targetCoord.row);
    assert.ok(targetHex);
    targetHex.owner = 'axis';

    // Standard river crossing: 10 / 1.25 = 8.0; dry flank: 10.0; combined = 18.0
    const riverPow = computeAttackContribution(state, divRiver, alliedCorps, targetHex, [defDiv]);
    const dryPow = computeAttackContribution(state, divDry, alliedCorps, targetHex, [defDiv]);
    assert.ok(Math.abs(riverPow - 8.0) < 1e-9);
    assert.ok(Math.abs(dryPow - 10.0) < 1e-9);

    const previewMixed = previewCombatOdds(state, ['div_river', 'div_dry'], targetCoord);
    assert.ok(Math.abs(previewMixed.totalAttackPower - 18.0) < 1e-9);
    assert.ok(Math.abs(previewMixed.expectedOdds - 1.8) < 1e-9);

    // Bailey Bridges reduces river divisor to 1.12
    state.hqPolicies.unlockedRequisitions.push('bailey_bridges');
    const baileyPow = computeAttackContribution(state, divRiver, alliedCorps, targetHex, [defDiv]);
    assert.ok(Math.abs(baileyPow - 10 / 1.12) < 1e-9);

    // Intact Remagen bridge cancels river penalty completely (1.00)
    const dir = getDirectionBetween(riverAttackerCoord, targetCoord);
    assert.notEqual(dir, null);
    if (dir !== null) {
      state.rhineBridges.push({
        col: riverAttackerCoord.col,
        row: riverAttackerCoord.row,
        edge: dir,
        status: 'intact',
        repairTurnsRemaining: 0,
      });
    }
    assert.equal(isIntactRhineBridgeEdge(state, riverAttackerCoord, targetCoord), true);
    const remagenPow = computeAttackContribution(state, divRiver, alliedCorps, targetHex, [defDiv]);
    assert.ok(Math.abs(remagenPow - 10.0) < 1e-9);
  });

  it('applies CAS, Luftwaffe shield, out-of-command exclusion, airborne exemption, 5th-div friction, staff, requisitions & trust modifiers', () => {
    const state = makeNeutralState();
    const targetCoord: HexCoord = { col: 11, row: 10 };
    const targetHex = getHex(state.hexes, targetCoord.col, targetCoord.row);
    assert.ok(targetHex);
    targetHex.owner = 'axis';

    const atkDiv = makeDivision({
      id: 'div_arm',
      corpsId: 'corps_us',
      type: 'armored',
      col: 10,
      row: 10,
      attackBase: 20,
      recentlyReinforcedTurns: 1,
    });
    const atkCorps = makeCorps({
      id: 'corps_us',
      col: 10,
      row: 10,
      posture: 'assault',
      attachedAirWings: 2,
      divisions: [atkDiv],
    });
    const defDiv = makeDivision({
      id: 'div_ss',
      corpsId: 'corps_de',
      side: 'axis',
      nationality: 'DE',
      type: 'ss_panzer',
      col: 11,
      row: 10,
      strength: 50,
      defenseBase: 16,
    });
    const defCorps = makeCorps({
      id: 'corps_de',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 11,
      row: 10,
      divisions: [defDiv],
    });
    state.corps = [atkCorps, defCorps];

    // Baseline with HISTORICAL_DEFAULT_STAFF (cos_bedell_smith -5% assault, g1_balanced -5% newly reinforced)
    // 20 * 1.25 (assault) * 1.30 (2 CAS) * 0.95 (bedell) * 0.95 (g1 newly reinforced)
    const baseExpected = 20 * 1.25 * 1.3 * 0.95 * 0.95;
    assert.ok(
      Math.abs(computeAttackContribution(state, atkDiv, atkCorps, targetHex, [defDiv]) - baseExpected) <
        1e-9,
    );

    // Luftwaffe shield halves CAS (+30% -> +15%)
    defCorps.luftwaffeShielded = true;
    const shieldedExpected = 20 * 1.25 * 1.15 * 0.95 * 0.95;
    assert.ok(
      Math.abs(
        computeAttackContribution(state, atkDiv, atkCorps, targetHex, [defDiv]) - shieldedExpected,
      ) < 1e-9,
    );
    defCorps.luftwaffeShielded = false;

    // Out-of-command loses CAS AND incurs 0.80x
    atkCorps.col = 5;
    atkCorps.row = 5;
    refreshCommandRadius(state);
    assert.equal(atkDiv.inCommandRadius, false);
    const oocExpected = 20 * 1.25 * 0.8 * 0.95 * 0.95;
    assert.ok(
      Math.abs(computeAttackContribution(state, atkDiv, atkCorps, targetHex, [defDiv]) - oocExpected) <
        1e-9,
    );

    // Airborne drop exemption restores both command radius and CAS eligibility
    const abDiv = makeDivision({
      id: 'div_ab',
      corpsId: 'corps_us',
      type: 'airborne',
      col: 10,
      row: 10,
      attackBase: 20,
      inCommandRadius: false,
      airborneDropSupplyTurns: 2,
    });
    atkCorps.divisions = [abDiv];
    const abExpected = 20 * 1.25 * 1.3 * 0.95;
    assert.ok(
      Math.abs(computeAttackContribution(state, abDiv, atkCorps, targetHex, [defDiv]) - abExpected) <
        1e-9,
    );

    // Restore HQ, add 4 extra active divs (total 5) -> 5th-div Corps friction 0.90x
    atkCorps.col = 10;
    atkCorps.row = 10;
    atkDiv.recentlyReinforcedTurns = 0;
    atkCorps.divisions = [
      atkDiv,
      makeDivision({ id: 'd2', corpsId: 'corps_us' }),
      makeDivision({ id: 'd3', corpsId: 'corps_us' }),
      makeDivision({ id: 'd4', corpsId: 'corps_us' }),
      makeDivision({ id: 'd5', corpsId: 'corps_us' }),
    ];
    refreshCommandRadius(state);

    // Stack aggressive staff + requisitions + trust + visit + cross-national + shell ration + tempo
    state.staff = {
      cos: 'cos_hard_charging', // +10% US assault
      g1_personnel: 'g1_veteran',
      g2_intel: 'g2_ultra', // +10% vs weakened defender (strength 50 < 60)
      g3_ops: 'g3_spearhead', // +15% armored/mech
      g4_logistics: 'g4_lee',
      g5_civilAffairs: 'g5_grasett',
    };
    state.hqPolicies.unlockedRequisitions.push('firefly_76mm', 'artillery_reserve');
    state.hqPolicies.artilleryReserveCharges = 3;
    state.hiddenRelationships.commanders.bradley.trustLevel = 80; // >70 -> x1.10
    state.armyGroupVisitBonus = 'bradley'; // x1.05
    atkCorps.crossNationalTransferTurns = 2; // x0.95
    state.shellRationModTurns = 2;
    state.shellRationAttackDelta = 0.1; // +10% on assault
    state.hiddenRelationships.corpsTempoModifiers['corps_us'] = 1.5; // clamped to 1.20

    const stackedExpected =
      20 *
      1.25 * // assault
      0.9 * // 5th div friction
      1.3 * // 2 CAS
      1.1 * // cos_hard_charging US assault
      1.1 * // g2_ultra vs weakened
      1.15 * // g3_spearhead armor
      1.1 * // firefly vs ss_panzer
      1.1 * // artillery_reserve
      1.1 * // bradley trust > 70
      1.05 * // armyGroupVisitBonus
      0.95 * // crossNationalTransferTurns
      1.1 * // shellRation +10% assault
      1.2; // tempo clamped to 1.20
    assert.ok(
      Math.abs(
        computeAttackContribution(state, atkDiv, atkCorps, targetHex, [defDiv]) - stackedExpected,
      ) < 1e-9,
    );

    // Crisis US->UK defense coordination (+10%) & Axis readinessBonusTurns (+15%)
    const ukDefDiv = makeDivision({ id: 'div_crisis', corpsId: 'corps_crisis', defenseBase: 10 });
    const ukDefCorps = makeCorps({
      id: 'corps_crisis',
      armyGroup: 'ag_21uk',
      posture: 'hold',
      crisisAuthorizedTransfer: true,
      divisions: [ukDefDiv],
    });
    assert.ok(Math.abs(computeDefenseContribution(state, ukDefDiv, ukDefCorps) - 10 * 1.2 * 1.1) < 1e-9);

    state.axisInternal.readinessBonusTurns = 2;
    state.hiddenRelationships.obWestExploitBonus = 0.15;
    defCorps.posture = 'standard';
    const axisAtkPow = computeAttackContribution(
      state,
      makeDivision({
        id: 'div_axis_atk',
        corpsId: 'corps_de',
        side: 'axis',
        nationality: 'DE',
        col: 11,
        row: 10,
        attackBase: 10,
      }),
      defCorps,
      getHex(state.hexes, 10, 10) as HexTile,
      [atkDiv],
    );
    assert.ok(Math.abs(axisAtkPow - 10 * 1.15 * 1.15) < 1e-9);
  });
});

describe('Pure Preview, Unopposed Guard, 5 Outcome Bands & Retreats/Capture/Remagen', () => {
  it('validates attack orders and keeps previewCombatOdds 100% pure with zero mutation', () => {
    const state = makeNeutralState();
    const atkDiv = makeDivision({ id: 'div_atk', corpsId: 'corps_atk', col: 10, row: 10 });
    const atkCorps = makeCorps({ id: 'corps_atk', col: 10, row: 10, posture: 'assault', divisions: [atkDiv] });
    const defDiv = makeDivision({
      id: 'div_def',
      corpsId: 'corps_def',
      side: 'axis',
      nationality: 'DE',
      col: 11,
      row: 10,
    });
    const defCorps = makeCorps({
      id: 'corps_def',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 11,
      row: 10,
      divisions: [defDiv],
    });
    state.corps = [atkCorps, defCorps];
    state.hqPolicies.unlockedRequisitions.push('artillery_reserve');
    state.hqPolicies.artilleryReserveCharges = 4;

    assert.equal(validateAttackOrder(state, [], { col: 11, row: 10 }).ok, false);
    assert.equal(validateAttackOrder(state, ['div_atk', 'div_atk'], { col: 11, row: 10 }).ok, false);
    assert.equal(validateAttackOrder(state, ['div_atk'], { col: 15, row: 15 }).ok, false);

    atkCorps.posture = 'hold';
    assert.equal(validateAttackOrder(state, ['div_atk'], { col: 11, row: 10 }).ok, false);
    atkCorps.posture = 'assault';

    const beforeHash = computeStateHash(state);
    const preview = previewCombatOdds(state, ['div_atk'], { col: 11, row: 10 });
    const afterHash = computeStateHash(state);

    assert.equal(afterHash, beforeHash);
    assert.equal(state.hqPolicies.artilleryReserveCharges, 4);
    assert.equal(preview.unopposed, false);
    assert.ok(preview.minOdds < preview.expectedOdds && preview.expectedOdds < preview.maxOdds);
  });

  it('handles unopposed / solo enemy HQ capture without divide-by-zero and zero mixed-side hexes', () => {
    const state = makeNeutralState();
    const atkDiv1 = makeDivision({ id: 'a1', corpsId: 'c_a', col: 10, row: 10 });
    const atkDiv2 = makeDivision({ id: 'a2', corpsId: 'c_a', col: 10, row: 10 });
    const atkDiv3 = makeDivision({ id: 'a3', corpsId: 'c_a', col: 10, row: 11 });
    const atkCorps = makeCorps({ id: 'c_a', col: 10, row: 10, divisions: [atkDiv1, atkDiv2, atkDiv3] });
    const soloEnemyHQ = makeCorps({
      id: 'c_enemy_hq',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 11,
      row: 10,
      divisions: [],
    });
    state.corps = [atkCorps, soloEnemyHQ];
    const targetHex = getHex(state.hexes, 11, 10);
    assert.ok(targetHex);
    targetHex.owner = 'axis';
    const eastHex = getHex(state.hexes, 12, 10);
    assert.ok(eastHex);
    eastHex.owner = 'axis';

    const result = resolveCombat(state, ['a1', 'a2', 'a3'], { col: 11, row: 10 }, new SeededRNG(7));
    assert.equal(result.unopposed, true);
    assert.equal(result.outcome, 'overrun');
    assert.equal(result.odds, 99);
    assert.equal(result.hexCaptured, true);
    assert.equal(targetHex.owner, 'allies');
    // Max 2 divisions advance into captured hex; 3rd remains behind
    assert.equal(getActiveDivisionsAt(state, { col: 11, row: 10 }, 'allies').length, 2);
    // Solo enemy HQ displaced away from (11,10) -> zero mixed-side hexes
    assert.equal(getCorpsHQsAt(state, { col: 11, row: 10 }, 'axis').length, 0);
    assert.ok(soloEnemyHQ.col !== 11 || soloEnemyHQ.row !== 10);
    assert.ok(result.events.some((e) => e.type === 'CORPS_HQ_DISPLACED'));
    assert.ok(result.events.some((e) => e.type === 'HEX_CAPTURED'));
    // Canonical state hash succeeds (proves zero NaN/Infinity)
    assert.equal(computeStateHash(state).length, 64);
  });

  it('classifies all 5 continuous outcome bands with zero gap at 1.195', () => {
    assert.equal(classifyCombatOutcome(0.69), 'repulsed');
    assert.equal(classifyCombatOutcome(0.7), 'stalemate');
    assert.equal(classifyCombatOutcome(1.195), 'stalemate');
    assert.equal(classifyCombatOutcome(1.2), 'breakthrough');
    assert.equal(classifyCombatOutcome(1.799), 'breakthrough');
    assert.equal(classifyCombatOutcome(1.8), 'decisive_retreat');
    assert.equal(classifyCombatOutcome(2.5), 'decisive_retreat');
    assert.equal(classifyCombatOutcome(2.501), 'overrun');
    assert.equal(Object.keys(COMBAT_BAND_TABLE).length, 5);
  });

  it('resolves all 5 bands cleanly, avoids double-counting same-Corps CAS fatigue, applies g3_bull & g3_spearhead, and shatters <= 15 on overrun', () => {
    // 1. Repulsed + same-Corps CAS fatigue check (2 divs in 1 Corps with 2 wings -> +20, NOT +40)
    {
      const state = makeNeutralState();
      const a1 = makeDivision({ id: 'a1', corpsId: 'ca', col: 10, row: 10, attackBase: 4 });
      const a2 = makeDivision({ id: 'a2', corpsId: 'ca', col: 10, row: 10, attackBase: 4 });
      const ca = makeCorps({
        id: 'ca',
        col: 10,
        row: 10,
        posture: 'assault',
        attachedAirWings: 2,
        divisions: [a1, a2],
      });
      const d1 = makeDivision({
        id: 'd1',
        corpsId: 'cd',
        side: 'axis',
        nationality: 'DE',
        col: 11,
        row: 10,
        defenseBase: 30,
      });
      const cd = makeCorps({
        id: 'cd',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 11,
        row: 10,
        divisions: [d1],
      });
      state.corps = [ca, cd];

      // fixedFloat 0.5 -> variance 1.00
      const res = resolveCombat(state, ['a1', 'a2'], { col: 11, row: 10 }, makeFixedRng(0.5));
      assert.equal(res.outcome, 'repulsed');
      assert.equal(res.hexCaptured, false);
      assert.equal(a1.strength, 82);
      // Assault adds +5 extra fatigue: 20 + 5 = 25
      assert.equal(a1.fatigue, 25);
      // Defender: base 8 fatigue + 2 CAS wings * 10 = 28 (NOT 48!)
      assert.equal(d1.fatigue, 28);
      assert.equal(state.alliedStrengthLostThisTurn, 36);
    }

    // 2. Breakthrough with g3_bull on Armored lead: defender loss 16 -> 14
    {
      const state = makeNeutralState();
      state.staff.g3_ops = 'g3_bull';
      const a1 = makeDivision({
        id: 'a_arm',
        corpsId: 'ca',
        type: 'armored',
        col: 10,
        row: 10,
        attackBase: 15,
      });
      const ca = makeCorps({ id: 'ca', col: 10, row: 10, divisions: [a1] });
      const d1 = makeDivision({
        id: 'd1',
        corpsId: 'cd',
        side: 'axis',
        nationality: 'DE',
        col: 11,
        row: 10,
        defenseBase: 10,
      });
      const cd = makeCorps({
        id: 'cd',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 11,
        row: 10,
        divisions: [d1],
      });
      state.corps = [ca, cd];
      for (const tile of state.hexes) {
        if (tile.col >= 11) tile.owner = 'axis';
      }

      const res = resolveCombat(state, ['a_arm'], { col: 11, row: 10 }, makeFixedRng(0.5));
      assert.equal(res.outcome, 'breakthrough');
      assert.equal(res.hexCaptured, true);
      assert.equal(d1.strength, 86); // 100 - round(16 * 0.9) = 86
      assert.equal(res.retreatedDefenderIds.includes('d1'), true);
      assert.equal(a1.col, 11);
      assert.equal(a1.row, 10);
      // HQ displaced cleanly away from (11,10)
      assert.equal(getCorpsHQsAt(state, { col: 11, row: 10 }, 'axis').length, 0);
    }

    // 3. Decisive retreat with g3_spearhead grants +1 exploitation MP & retreats defender 2 hexes
    {
      const state = makeNeutralState();
      state.staff.g3_ops = 'g3_spearhead';
      const a1 = makeDivision({
        id: 'a_arm',
        corpsId: 'ca',
        type: 'armored',
        col: 10,
        row: 10,
        attackBase: 18,
        mpSpent: 3,
        hasMoved: true,
      });
      const ca = makeCorps({ id: 'ca', col: 10, row: 10, divisions: [a1] });
      const d1 = makeDivision({
        id: 'd1',
        corpsId: 'cd',
        side: 'axis',
        nationality: 'DE',
        col: 11,
        row: 10,
        defenseBase: 10,
      });
      const cd = makeCorps({
        id: 'cd',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 11,
        row: 10,
        divisions: [d1],
      });
      state.corps = [ca, cd];
      for (const tile of state.hexes) {
        if (tile.col >= 11) tile.owner = 'axis';
      }
      const supplyTile = getHex(state.hexes, 25, 10);
      assert.ok(supplyTile);
      supplyTile.supplySource = 'axis';

      // odds = (18 * 1.15) / 10 = 2.07 -> decisive_retreat
      const res = resolveCombat(state, ['a_arm'], { col: 11, row: 10 }, makeFixedRng(0.5));
      assert.equal(res.outcome, 'decisive_retreat');
      assert.equal(d1.strength, 75);
      // Retreated 2 hexes east toward (25,10)
      assert.equal(Math.abs(d1.col - 11) + Math.abs(d1.row - 10) >= 2, true);
      assert.equal(a1.mpSpent, 2); // 3 - 1 = 2 (+1 exploitation MP!)
      assert.equal(a1.hasMoved, false);
      assert.ok(res.events.some((e) => e.type === 'EXPLOITATION_BONUS_GRANTED'));
    }

    // 4. Overrun shatters defender whose post-loss strength <= 15
    {
      const state = makeNeutralState();
      const a1 = makeDivision({ id: 'a1', corpsId: 'ca', col: 10, row: 10, attackBase: 30 });
      const ca = makeCorps({ id: 'ca', col: 10, row: 10, divisions: [a1] });
      const d1 = makeDivision({
        id: 'd_fragile',
        corpsId: 'cd',
        side: 'axis',
        nationality: 'DE',
        col: 11,
        row: 10,
        strength: 52, // 52 - 40 = 12 <= 15 -> shatters!
        defenseBase: 10,
      });
      const cd = makeCorps({
        id: 'cd',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 11,
        row: 10,
        divisions: [d1],
      });
      state.corps = [ca, cd];

      const res = resolveCombat(state, ['a1'], { col: 11, row: 10 }, makeFixedRng(0.5));
      assert.equal(res.outcome, 'overrun');
      assert.deepEqual(res.shatteredDefenderIds, ['d_fragile']);
      assert.equal(cd.divisions.length, 0);
      assert.equal(state.destroyedDivisions.some((d) => d.id === 'd_fragile'), true);
      assert.ok(res.events.some((e) => e.type === 'DIVISION_SHATTERED'));
    }
  });

  it('surrenders encircled defenders when step 1 retreat is blocked, and stops safely if step 2 is blocked', () => {
    // Encircled defender: all 6 neighbors around (12,12) are impassable sea except attacker hex (11,12)
    const state = makeNeutralState();
    const target: HexCoord = { col: 12, row: 12 };
    for (const tile of state.hexes) {
      if (
        (tile.col !== 11 || tile.row !== 12) &&
        (tile.col !== 12 || tile.row !== 12)
      ) {
        tile.terrain = 'sea';
      }
    }
    const a1 = makeDivision({ id: 'a1', corpsId: 'ca', col: 11, row: 12, attackBase: 25 });
    const ca = makeCorps({ id: 'ca', col: 11, row: 12, divisions: [a1] });
    const d1 = makeDivision({
      id: 'd_trapped',
      corpsId: 'cd',
      side: 'axis',
      nationality: 'DE',
      col: 12,
      row: 12,
      defenseBase: 10,
    });
    const cd = makeCorps({
      id: 'cd',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 12,
      row: 12,
      divisions: [d1],
    });
    state.corps = [ca, cd];
    assert.equal(findBestRetreatHex(state, d1, target), null);

    const res = resolveCombat(state, ['a1'], target, makeFixedRng(0.5));
    assert.equal(res.outcome, 'decisive_retreat');
    assert.deepEqual(res.surrenderedDefenderIds, ['d_trapped']);
    assert.equal(state.destroyedDivisions.some((d) => d.id === 'd_trapped'), true);
    assert.ok(res.events.some((e) => e.type === 'DIVISION_SURRENDERED'));

    // Step 1 open (13,12), step 2 blocked (all neighbors of (13,12) sea except (12,12)) -> stops safely at (13,12)!
    const state2 = makeNeutralState();
    for (const tile of state2.hexes) {
      if (
        !(tile.col === 11 && tile.row === 12) &&
        !(tile.col === 12 && tile.row === 12) &&
        !(tile.col === 13 && tile.row === 12)
      ) {
        tile.terrain = 'sea';
      }
    }
    const step1Tile = getHex(state2.hexes, 13, 12);
    assert.ok(step1Tile);
    step1Tile.owner = 'axis';
    const a2 = makeDivision({ id: 'a2', corpsId: 'ca2', col: 11, row: 12, attackBase: 22 });
    const ca2 = makeCorps({ id: 'ca2', col: 11, row: 12, divisions: [a2] });
    const d2 = makeDivision({
      id: 'd_step1',
      corpsId: 'cd2',
      side: 'axis',
      nationality: 'DE',
      col: 12,
      row: 12,
      defenseBase: 10,
    });
    const cd2 = makeCorps({
      id: 'cd2',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 12,
      row: 12,
      divisions: [d2],
    });
    state2.corps = [ca2, cd2];

    const res2 = resolveCombat(state2, ['a2'], { col: 12, row: 12 }, makeFixedRng(0.5));
    assert.equal(res2.outcome, 'decisive_retreat');
    assert.deepEqual(res2.surrenderedDefenderIds, []);
    assert.deepEqual(res2.retreatedDefenderIds, ['d_step1']);
    assert.equal(d2.col, 13);
    assert.equal(d2.row, 12);
  });

  it('triggers Paris/Brussels/Antwerp capture hooks, Scheldt port activation, and 1-time 15% Remagen check (intact & blown)', () => {
    // Paris liberation with g5_grasett (+10 + 5 = +15 Washington Trust, railDamaged = false)
    const state = makeNeutralState();
    state.staff.g5_civilAffairs = 'g5_grasett';
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    const brussels = getHex(state.hexes, BRUSSELS_HEX.col, BRUSSELS_HEX.row);
    const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    assert.ok(paris && brussels && antwerp);
    paris.owner = 'axis';
    paris.cityName = 'Paris';
    paris.vpValue = 10;
    paris.railDamaged = true;
    brussels.owner = 'axis';
    brussels.cityName = 'Brussels';
    brussels.vpValue = 5;
    antwerp.owner = 'axis';
    antwerp.cityName = 'Antwerp';
    antwerp.vpValue = 15;
    antwerp.portCapacity = 60;
    antwerp.portActive = false;

    for (const sHex of SCHELDT_ESTUARY_HEXES) {
      const tile = getHex(state.hexes, sHex.col, sHex.row);
      assert.ok(tile);
      tile.owner = 'axis';
    }

    const divParis = makeDivision({ id: 'div_p', corpsId: 'c_p', col: PARIS_HEX.col - 1, row: PARIS_HEX.row });
    const corpsParis = makeCorps({ id: 'c_p', col: PARIS_HEX.col - 1, row: PARIS_HEX.row, divisions: [divParis] });
    state.corps = [corpsParis];

    const parisRes = resolveCombat(state, ['div_p'], PARIS_HEX, new SeededRNG(1));
    assert.equal(paris.owner, 'allies');
    assert.equal(paris.railDamaged, false);
    assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, 75); // 60 + 15
    assert.ok(parisRes.events.some((e) => e.type === 'PARIS_LIBERATED'));

    // Brussels capture (+5 Washington Trust with g5_grasett)
    const divBr = makeDivision({ id: 'div_b', corpsId: 'c_b', col: BRUSSELS_HEX.col - 1, row: BRUSSELS_HEX.row });
    const corpsBr = makeCorps({ id: 'c_b', col: BRUSSELS_HEX.col - 1, row: BRUSSELS_HEX.row, divisions: [divBr] });
    state.corps.push(corpsBr);
    const brRes = resolveCombat(state, ['div_b'], BRUSSELS_HEX, new SeededRNG(2));
    assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, 80); // 75 + 5
    assert.ok(brRes.events.some((e) => e.type === 'CITY_CAPTURED'));

    // Antwerp capture keeps portActive=false while Scheldt (18,7)+(18,8) remain Axis
    const divAnt = makeDivision({ id: 'div_a', corpsId: 'c_a', col: ANTWERP_HEX.col, row: ANTWERP_HEX.row + 1 });
    const corpsAnt = makeCorps({ id: 'c_a', col: ANTWERP_HEX.col, row: ANTWERP_HEX.row + 1, divisions: [divAnt] });
    state.corps.push(corpsAnt);
    resolveCombat(state, ['div_a'], ANTWERP_HEX, new SeededRNG(3));
    assert.equal(antwerp.owner, 'allies');
    assert.equal(antwerp.portActive, false);

    // Clear both Scheldt hexes -> Antwerp flips portActive=true
    const sch1 = getHex(state.hexes, SCHELDT_ESTUARY_HEXES[0].col, SCHELDT_ESTUARY_HEXES[0].row);
    const sch2 = getHex(state.hexes, SCHELDT_ESTUARY_HEXES[1].col, SCHELDT_ESTUARY_HEXES[1].row);
    assert.ok(sch1 && sch2);
    sch1.owner = 'allies';
    const divSch = makeDivision({ id: 'div_s', corpsId: 'c_s', col: 17, row: 8 });
    const corpsSch = makeCorps({ id: 'c_s', col: 17, row: 8, divisions: [divSch] });
    state.corps.push(corpsSch);
    resolveCombat(state, ['div_s'], SCHELDT_ESTUARY_HEXES[1], new SeededRNG(4));
    assert.equal(antwerp.portActive, true);

    // Remagen 15% intact outcome (< 0.15) fires strictly once
    const rhineWest: HexCoord = { col: 23, row: 11 };
    const rhineEast: HexCoord = { col: 24, row: 11 };
    addRiverBetween(state.hexes, rhineWest, rhineEast, 'rhine');
    const intactEvents = checkRemagenBridgeCrossing(state, rhineWest, rhineEast, makeFixedRng(0.05));
    assert.equal(state.remagenChecked, true);
    assert.deepEqual(state.remagenIntactHex, rhineEast);
    assert.equal(state.rhineBridges[0]?.status, 'intact');
    assert.equal(intactEvents[0]?.type, 'REMAGEN_BRIDGE_INTACT');
    // Second crossing does NOT re-trigger
    assert.deepEqual(checkRemagenBridgeCrossing(state, rhineWest, rhineEast, makeFixedRng(0.01)), []);

    // Remagen blown outcome (>= 0.15) with winterGear >= 60 -> 1 turn repair vs < 60 -> 2 turns
    const blownState = makeNeutralState();
    addRiverBetween(blownState.hexes, rhineWest, rhineEast, 'rhine');
    blownState.hqPolicies.shippingMix = { fuelAmmo: 30, winterGear: 60, civilianRelief: 10 };
    const blownEvents = checkRemagenBridgeCrossing(
      blownState,
      rhineWest,
      rhineEast,
      makeFixedRng(0.5),
    );
    assert.equal(blownEvents[0]?.type, 'REMAGEN_BRIDGE_BLOWN');
    assert.equal(blownState.rhineBridges[0]?.status, 'blown');
    assert.equal(blownState.rhineBridges[0]?.repairTurnsRemaining, 1);

    // Zero numeric Trust leaks in battleLog
    for (const line of [...state.battleLog, ...blownState.battleLog]) {
      assert.equal(/trust\s*[+-]?\d|[+-]\d+\s*trust/i.test(line), false, `Trust leak in log: ${line}`);
    }
  });

  it('resolves stalemate with artillery reserve charge consumption, clamps zero-defense finite odds, checks shell ration asymmetry, retreat tie-break & Rhine advance Remagen', () => {
    // 1. Stalemate on Westwall in standard posture consumes 1 artilleryReserveCharge & applies -12/+15 vs -10/+12
    const state = makeNeutralState();
    const ww = getHex(state.hexes, 11, 10);
    assert.ok(ww);
    ww.terrain = 'westwall';
    ww.fortLevel = 2;
    ww.owner = 'axis';
    state.hqPolicies.unlockedRequisitions.push('artillery_reserve');
    state.hqPolicies.artilleryReserveCharges = 4;

    const a1 = makeDivision({ id: 'a_st', corpsId: 'ca', col: 10, row: 10, attackBase: 14 });
    const ca = makeCorps({ id: 'ca', col: 10, row: 10, posture: 'standard', divisions: [a1] });
    const d1 = makeDivision({
      id: 'd_st',
      corpsId: 'cd',
      side: 'axis',
      nationality: 'DE',
      col: 11,
      row: 10,
      defenseBase: 10,
    });
    const cd = makeCorps({
      id: 'cd',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 11,
      row: 10,
      divisions: [d1],
    });
    state.corps = [ca, cd];

    // Attack: 14 * 1.1 (artillery_reserve on westwall) = 15.4; Defense: 10 * 1.55 = 15.5 -> odds ~0.9935 -> stalemate
    const stRes = resolveCombat(state, ['a_st'], { col: 11, row: 10 }, makeFixedRng(0.5));
    assert.equal(stRes.outcome, 'stalemate');
    assert.equal(stRes.hexCaptured, false);
    assert.equal(a1.strength, 88);
    assert.equal(a1.fatigue, 15);
    assert.equal(d1.strength, 90);
    assert.equal(d1.fatigue, 12);
    assert.equal(state.hqPolicies.artilleryReserveCharges, 3);

    // 2. Shell ration asymmetry: negative delta applies to standard posture; positive applies ONLY to assault
    state.shellRationModTurns = 2;
    state.shellRationAttackDelta = -0.1;
    const negStd = computeAttackContribution(state, a1, ca, ww, [d1]);
    state.shellRationAttackDelta = 0.1;
    const posStd = computeAttackContribution(state, a1, ca, ww, [d1]);
    assert.ok(negStd < posStd);
    // Positive delta on standard equals baseline (0 delta)
    state.shellRationModTurns = 0;
    const baseStd = computeAttackContribution(state, a1, ca, ww, [d1]);
    assert.ok(Math.abs(posStd - baseStd) < 1e-9);

    // 3. Zero-defense defender yields strictly finite odds <= 99 (zero NaN/Infinity)
    const zeroDefState = makeNeutralState();
    const za = makeDivision({ id: 'za', corpsId: 'cza', col: 10, row: 10, attackBase: 12 });
    const cza = makeCorps({ id: 'cza', col: 10, row: 10, divisions: [za] });
    const zd = makeDivision({
      id: 'zd',
      corpsId: 'czd',
      side: 'axis',
      nationality: 'DE',
      col: 11,
      row: 10,
      defenseBase: 0,
    });
    const czd = makeCorps({
      id: 'czd',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 11,
      row: 10,
      divisions: [zd],
    });
    zeroDefState.corps = [cza, czd];
    const zeroPreview = previewCombatOdds(zeroDefState, ['za'], { col: 11, row: 10 });
    assert.equal(Number.isFinite(zeroPreview.expectedOdds), true);
    assert.equal(zeroPreview.expectedOdds, 99);
    const zeroRes = resolveCombat(zeroDefState, ['za'], { col: 11, row: 10 }, makeFixedRng(0.5));
    assert.equal(Number.isFinite(zeroRes.odds), true);
    assert.equal(zeroRes.odds, 99);
    assert.equal(computeStateHash(zeroDefState).length, 64);

    // 4. findBestRetreatHex tie-breaks strictly on (ownedRank, distToSupply, row, col) & skips full stacks
    const retState = makeNeutralState();
    for (const tile of retState.hexes) {
      tile.owner = 'axis';
    }
    const axisSupply = getHex(retState.hexes, 20, 12);
    assert.ok(axisSupply);
    axisSupply.supplySource = 'axis';
    // Occupy (13,11) with 2 Axis divisions so it's stacked full
    const filler1 = makeDivision({ id: 'f1', corpsId: 'cf', side: 'axis', nationality: 'DE', col: 13, row: 11 });
    const filler2 = makeDivision({ id: 'f2', corpsId: 'cf', side: 'axis', nationality: 'DE', col: 13, row: 11 });
    const retreater = makeDivision({ id: 'ret', corpsId: 'cf', side: 'axis', nationality: 'DE', col: 12, row: 12 });
    retState.corps = [
      makeCorps({ id: 'cf', side: 'axis', armyGroup: 'ag_b', nationality: 'DE', col: 13, row: 11, divisions: [filler1, filler2, retreater] }),
    ];
    // Neighbors of (12,12) closest to (20,12): (13,11) [full] and (13,12) [open] -> must pick (13,12)!
    const chosenRetreat = findBestRetreatHex(retState, retreater, { col: 12, row: 12 });
    assert.deepEqual(chosenRetreat, { col: 13, row: 12 });

    // 5. End-to-end resolveCombat advancing across Rhine triggers Remagen 15% check
    const rhineState = makeNeutralState();
    const west: HexCoord = { col: 23, row: 11 };
    const east: HexCoord = { col: 24, row: 11 };
    addRiverBetween(rhineState.hexes, west, east, 'rhine');
    const eastTile = getHex(rhineState.hexes, east.col, east.row);
    assert.ok(eastTile);
    eastTile.owner = 'axis';
    const rAtk = makeDivision({ id: 'r_atk', corpsId: 'cr', col: west.col, row: west.row, attackBase: 20 });
    rhineState.corps = [makeCorps({ id: 'cr', col: west.col, row: west.row, divisions: [rAtk] })];
    const rCombat = resolveCombat(rhineState, ['r_atk'], east, makeFixedRng(0.05));
    assert.equal(rhineState.remagenChecked, true);
    assert.deepEqual(rhineState.remagenIntactHex, east);
    assert.ok(rCombat.events.some((e) => e.type === 'REMAGEN_BRIDGE_INTACT'));
  });

  it('enforces attack validation (empty friendly hex & hasAttacked), flips enemy-owned retreat/HQ displacement hexes, accounts full shatter/surrender Allied losses & validates exact calendar days', () => {
    // 1. Strict calendar day-of-month validation (incl. leap year 1944 vs non-leap 1945)
    assert.equal(getSeasonForDate('1944-02-29'), 'winter');
    assert.throws(() => getSeasonForDate('1945-02-29'), RangeError);
    assert.throws(() => getSeasonForDate('1944-02-30'), RangeError);
    assert.throws(() => getSeasonForDate('1944-04-31'), RangeError);

    // 2. validateAttackOrder rejects empty friendly-owned hexes and divisions with hasAttacked === true
    {
      const state = makeNeutralState();
      const atkDiv = makeDivision({ id: 'a_val', corpsId: 'c_val', col: 10, row: 10 });
      state.corps = [makeCorps({ id: 'c_val', col: 10, row: 10, divisions: [atkDiv] })];
      const friendlyTarget = getHex(state.hexes, 11, 10);
      assert.ok(friendlyTarget);
      friendlyTarget.owner = 'allies';

      const emptyFriendlyRes = validateAttackOrder(state, ['a_val'], { col: 11, row: 10 });
      assert.equal(emptyFriendlyRes.ok, false);

      // Flipping hex to enemy-owned allows unopposed advance
      friendlyTarget.owner = 'axis';
      assert.equal(validateAttackOrder(state, ['a_val'], { col: 11, row: 10 }).ok, true);

      // Already-attacked division is rejected
      atkDiv.hasAttacked = true;
      const alreadyAttackedRes = validateAttackOrder(state, ['a_val'], { col: 11, row: 10 });
      assert.equal(alreadyAttackedRes.ok, false);
    }

    // 3. Fallback retreat onto Allied-owned Scheldt hex flips tile.owner to 'axis' & closes Antwerp port;
    //    tier-2 HQ displacement onto Allied-owned hex also flips tile.owner & refreshes Antwerp status
    {
      const state = makeNeutralState();
      for (const tile of state.hexes) {
        if (
          !(tile.col === 17 && tile.row === 8) &&
          !(tile.col === 18 && tile.row === 8) &&
          !(tile.col === 18 && tile.row === 7) &&
          !(tile.col === 19 && tile.row === 8)
        ) {
          tile.terrain = 'sea';
        }
      }
      const attHex = getHex(state.hexes, 17, 8);
      const targetHex = getHex(state.hexes, 18, 8);
      const schNorth = getHex(state.hexes, 18, 7);
      const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
      assert.ok(attHex && targetHex && schNorth && antwerp);
      attHex.owner = 'allies';
      targetHex.owner = 'axis';
      schNorth.owner = 'allies';
      antwerp.owner = 'allies';
      antwerp.portCapacity = 60;
      antwerp.portActive = true;

      // Axis defender at (18,8) can only retreat to (18,7) [Allied-owned] or (19,8) [Allied-owned]
      const a1 = makeDivision({ id: 'a_ant', corpsId: 'c_a', col: 17, row: 8, attackBase: 25 });
      const ca = makeCorps({ id: 'c_a', col: 17, row: 8, divisions: [a1] });
      const d1 = makeDivision({
        id: 'd_ant',
        corpsId: 'c_d',
        side: 'axis',
        nationality: 'DE',
        col: 18,
        row: 8,
        defenseBase: 10,
      });
      const cd = makeCorps({
        id: 'c_d',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 18,
        row: 8,
        divisions: [d1],
      });
      state.corps = [ca, cd];

      const res = resolveCombat(state, ['a_ant'], { col: 18, row: 8 }, makeFixedRng(0.5));
      assert.equal(res.outcome, 'decisive_retreat');
      assert.deepEqual(res.retreatedDefenderIds, ['d_ant']);
      const landingTile = getHex(state.hexes, d1.col, d1.row);
      assert.ok(landingTile);
      assert.equal(landingTile.owner, 'axis');
      assert.equal(antwerp.portActive, false);

      // Displaced Axis HQ also flipped its tier-2 Allied-owned destination hex to 'axis'
      const hqTile = getHex(state.hexes, cd.col, cd.row);
      assert.ok(hqTile);
      assert.equal(hqTile.owner, 'axis');
    }

    // 4. alliedStrengthLostThisTurn records full division strength on shatter & surrender, zero double-count on normal KO
    {
      // 4a. Allied defender surrenders when encircled (strength 80 -> 40 overrun + 40 surrender = 80)
      const surState = makeNeutralState();
      for (const tile of surState.hexes) {
        if (!(tile.col === 11 && tile.row === 12) && !(tile.col === 12 && tile.row === 12)) {
          tile.terrain = 'sea';
        }
      }
      const axisAtk = makeDivision({
        id: 'de_atk_s',
        corpsId: 'c_de_s',
        side: 'axis',
        nationality: 'DE',
        col: 11,
        row: 12,
        attackBase: 30,
      });
      const axisCorps = makeCorps({
        id: 'c_de_s',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 11,
        row: 12,
        divisions: [axisAtk],
      });
      const alliedDef = makeDivision({
        id: 'us_def_s',
        corpsId: 'c_us_s',
        col: 12,
        row: 12,
        strength: 80,
        defenseBase: 10,
      });
      const alliedCorps = makeCorps({
        id: 'c_us_s',
        col: 12,
        row: 12,
        divisions: [alliedDef],
      });
      surState.corps = [axisCorps, alliedCorps];

      const surRes = resolveCombat(surState, ['de_atk_s'], { col: 12, row: 12 }, makeFixedRng(0.5));
      assert.equal(surRes.outcome, 'overrun');
      assert.deepEqual(surRes.surrenderedDefenderIds, ['us_def_s']);
      assert.equal(surState.alliedStrengthLostThisTurn, 80);

      // 4b. Allied defender shatters on overrun (strength 52 -> 40 overrun + 12 shatter = 52)
      const shState = makeNeutralState();
      const axisAtk2 = makeDivision({
        id: 'de_atk_sh',
        corpsId: 'c_de_sh',
        side: 'axis',
        nationality: 'DE',
        col: 10,
        row: 10,
        attackBase: 30,
      });
      const axisCorps2 = makeCorps({
        id: 'c_de_sh',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 10,
        row: 10,
        divisions: [axisAtk2],
      });
      const alliedFragile = makeDivision({
        id: 'us_fragile',
        corpsId: 'c_us_sh',
        col: 11,
        row: 10,
        strength: 52,
        defenseBase: 10,
      });
      const alliedCorps2 = makeCorps({
        id: 'c_us_sh',
        col: 11,
        row: 10,
        divisions: [alliedFragile],
      });
      shState.corps = [axisCorps2, alliedCorps2];

      const shRes = resolveCombat(shState, ['de_atk_sh'], { col: 11, row: 10 }, makeFixedRng(0.5));
      assert.equal(shRes.outcome, 'overrun');
      assert.deepEqual(shRes.shatteredDefenderIds, ['us_fragile']);
      assert.equal(shState.alliedStrengthLostThisTurn, 52);

      // 4c. Normal destruction (strength 30 -> 0) does NOT double-count (remains 30)
      const koState = makeNeutralState();
      const axisAtk3 = makeDivision({
        id: 'de_atk_ko',
        corpsId: 'c_de_ko',
        side: 'axis',
        nationality: 'DE',
        col: 10,
        row: 10,
        attackBase: 30,
      });
      const axisCorps3 = makeCorps({
        id: 'c_de_ko',
        side: 'axis',
        armyGroup: 'ag_b',
        nationality: 'DE',
        col: 10,
        row: 10,
        divisions: [axisAtk3],
      });
      const alliedKo = makeDivision({
        id: 'us_ko',
        corpsId: 'c_us_ko',
        col: 11,
        row: 10,
        strength: 30,
        defenseBase: 10,
      });
      const alliedCorps3 = makeCorps({
        id: 'c_us_ko',
        col: 11,
        row: 10,
        divisions: [alliedKo],
      });
      koState.corps = [axisCorps3, alliedCorps3];

      resolveCombat(koState, ['de_atk_ko'], { col: 11, row: 10 }, makeFixedRng(0.5));
      assert.equal(koState.alliedStrengthLostThisTurn, 30);
    }
  });
});



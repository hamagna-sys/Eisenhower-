import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DISPATCH_CANONICAL_ORDER,
  REQUISITION_CATALOG,
  adjustStakeholderTrust,
  advanceRequisitionProgress,
  applyDispatchReply,
  applyLuftwaffeShield,
  applyPershingUpgrade,
  applyPressPostureTurnEffects,
  applyStrategicBombingTick,
  assignCorpsAirWings,
  assignStrategicAirMission,
  computeWeeklyAirWings,
  deriveCommandClimateCues,
  evaluateDispatches,
  executeCommanderVisit,
  getCorpsStakeholder,
  reassignArmyGroup,
  recomputeStrategicBombingWings,
  resolvePendingCommanderVisit,
  runCorpsCommandAiChecks,
  selectRequisition,
  setPressPosture,
  setShippingMix,
  transferDivision,
  trimExcessAirAllocations,
  tryTriggerBodenplatte,
  validateShippingMix,
} from './dispatches.ts';
import { getHex } from './hexMath.ts';
import { SeededRNG, computeStateHash } from './rng.ts';
import {
  ANTWERP_HEX,
  DEFAULT_CORPS_COMMAND_RADIUS,
  HISTORICAL_DEFAULT_STAFF,
  INITIAL_COALITION_COHESION,
  INITIAL_HIDDEN_RELATIONSHIPS,
  MAP_COLS,
  MAP_ROWS,
  PARIS_HEX,
  SCHEMA_VERSION,
  toPublicCampaignView,
} from './types.ts';
import type {
  CampaignState,
  CommandStakeholderId,
  CommanderRelationship,
  Corps,
  DispatchId,
  DispatchMessage,
  Division,
  HexTile,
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
    id: 'div_us_1',
    name: '1st Infantry Div',
    corpsId: 'corps_vii_us',
    insigniaId: 'div_1_inf_us',
    side: 'allies',
    type: 'infantry',
    nationality: 'US',
    col: 9,
    row: 13,
    strength: 100,
    maxStrength: 100,
    experience: 3,
    fatigue: 20,
    attackBase: 14,
    defenseBase: 15,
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
    id: 'corps_vii_us',
    name: 'VII US Corps',
    side: 'allies',
    armyGroup: 'ag_12us',
    army: '1st_us',
    commanderId: 'collins',
    commanderName: 'J. Lawton Collins',
    nationality: 'US',
    insigniaId: 'corps_vii_us',
    col: 9,
    row: 13,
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

function makeState(overrides: Partial<CampaignState> = {}): CampaignState {
  const hexes = buildClearGrid('allies');
  const mulberry = getHex(hexes, 8, 12);
  const caen = getHex(hexes, 9, 13);
  if (mulberry) {
    mulberry.portCapacity = 10;
    mulberry.portActive = true;
    mulberry.hasRoad = true;
  }
  if (caen) {
    caen.portCapacity = 10;
    caen.portActive = true;
    caen.hasRoad = true;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    playableSide: 'allies',
    seed: 1944,
    rngState: 1944,
    turn: 5,
    maxTurns: 48,
    dateISO: '1944-07-04',
    phase: 'COMMAND_LOGISTICS',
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
    fuelPool: 70,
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
    hexes,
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

function assertNoNumericTrustLeak(text: string, contextLabel: string): void {
  assert.equal(
    /trust\s*[:=]?\s*[+-]?\d|[+-]?\d+\s*(?:%|\s*x)?\s*(?:washington|montgomery|monty|patton|bradley|devers|air\s*barons|de\s*gaulle)?\s*trust/i.test(
      text,
    ),
    false,
    `Numeric Trust leak detected in ${contextLabel}: "${text}"`,
  );
  assert.equal(
    /\b(?:trustLevel|personalFriction|politicalLoyalty|cpArbitrationCost|coalitionCohesion)\b/.test(
      text,
    ),
    false,
    `Internal relationship field leaked in ${contextLabel}: "${text}"`,
  );
}

describe('3-Bucket Allied Air Model & AI Luftwaffe Hooks', () => {
  it('computes weekly air wings across trust, weather, Flanders penalty, Bodenplatte & min floor 1', () => {
    const state = makeState();
    state.hiddenRelationships.commanders.washington.trustLevel = 70;
    state.weather = 'clear';
    assert.equal(computeWeeklyAirWings(state), 10);

    state.hiddenRelationships.commanders.washington.trustLevel = 75;
    assert.equal(computeWeeklyAirWings(state), 11);

    state.hiddenRelationships.commanders.washington.trustLevel = 25;
    assert.equal(computeWeeklyAirWings(state), 8);

    state.hiddenRelationships.commanders.washington.trustLevel = 70;
    state.weather = 'rain_mud';
    assert.equal(computeWeeklyAirWings(state), 5);
    state.weather = 'overcast';
    assert.equal(computeWeeklyAirWings(state), 3);
    state.weather = 'snow_freeze';
    assert.equal(computeWeeklyAirWings(state), 2);

    state.weather = 'clear';
    state.flandersAirPenaltyTurns = 2;
    assert.equal(computeWeeklyAirWings(state), 5);

    state.bodenplatteTurnsRemaining = 2;
    assert.equal(computeWeeklyAirWings(state), 3);

    // Minimum floor of 1 even in worst winter + Flanders + Bodenplatte + low trust
    state.weather = 'snow_freeze';
    state.hiddenRelationships.commanders.washington.trustLevel = 10;
    assert.equal(computeWeeklyAirWings(state), 1);
  });

  it('enforces 3-bucket invariant, Bomber Autonomy lock, all 4 strategic missions, bombing tick & Luftwaffe hooks', () => {
    const state = makeState({ airWingsTotal: 6, airStrategicBombingWings: 6 });
    const usCorps = makeCorps({ id: 'corps_vii_us', col: 10, row: 10 });
    const pocketDiv = makeDivision({
      id: 'div_pocket',
      corpsId: 'corps_vii_us',
      col: 12,
      row: 12,
      supplyStatus: 'out_of_supply',
    });
    usCorps.divisions = [pocketDiv];

    const axisDiv = makeDivision({
      id: 'div_de_1',
      corpsId: 'corps_de_1',
      side: 'axis',
      nationality: 'DE',
      col: 15,
      row: 15,
      fatigue: 10,
    });
    const axisCorps = makeCorps({
      id: 'corps_de_1',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 15,
      row: 15,
      revealedToPlayer: false,
      revealedTurnsRemaining: 0,
      divisions: [axisDiv],
    });
    state.corps = [usCorps, axisCorps];

    // Attach 2 CAS wings
    assert.equal(assignCorpsAirWings(state, 'corps_vii_us', 2).ok, true);
    assert.equal(state.airStrategicBombingWings, 4);

    // Bomber Autonomy Lock (reserves 2 wings for Strat Bombing -> max 2 more assignable)
    state.bomberAutonomyLockTurns = 3;
    assert.equal(assignStrategicAirMission(state, 'deep_recon', 15, 13, 2).ok, false); // deep_recon strictly 1 wing
    assert.equal(assignStrategicAirMission(state, 'deep_recon', 15, 13, 1).ok, true);
    assert.equal(axisCorps.revealedToPlayer, true);
    assert.equal(axisCorps.revealedTurnsRemaining, 2);
    assert.equal(state.airStrategicBombingWings, 3);

    // Carpet bombing with 2 wings would leave only 1 strat wing (< 2 lock) -> rejected!
    assert.equal(assignStrategicAirMission(state, 'carpet_bombing', 15, 15, 2).ok, false);

    // Carpet bombing with 1 wing succeeds -> leaves 2 strat wings; g2_strong gives +9 fatigue
    state.staff.g2_intel = 'g2_strong';
    assert.equal(assignStrategicAirMission(state, 'carpet_bombing', 15, 15, 1).ok, true);
    assert.equal(getHex(state.hexes, 15, 15)?.carpetBombedTurn, state.turn);
    assert.equal(axisDiv.fatigue, 19); // 10 + 9
    assert.equal(state.airStrategicBombingWings, 2);

    // Verify g2_ultra carpet bombing gives +10 fatigue
    state.bomberAutonomyLockTurns = 0;
    state.staff.g2_intel = 'g2_ultra';
    assert.equal(assignStrategicAirMission(state, 'carpet_bombing', 15, 15, 1).ok, true);
    assert.equal(axisDiv.fatigue, 29); // 19 + 10

    // Rail interdiction & airborne supply cover
    state.airWingsTotal = 10;
    recomputeStrategicBombingWings(state);
    assert.equal(assignStrategicAirMission(state, 'rail_interdiction', 16, 15, 2).ok, true);
    assert.equal(getHex(state.hexes, 16, 15)?.interdictedTurns, 2);
    assert.equal(assignStrategicAirMission(state, 'airborne_supply_cover', 12, 12, 1).ok, true);
    assert.equal(pocketDiv.supplyStatus, 'supplied');

    // Trim when pool shrinks under bomber autonomy lock
    state.bomberAutonomyLockTurns = 2;
    state.airWingsTotal = 3;
    trimExcessAirAllocations(state);
    const attachedSum = state.corps
      .filter((c) => c.side === 'allies')
      .reduce((acc, c) => acc + c.attachedAirWings, 0);
    const missionSum = state.activeAirMissions.reduce((acc, m) => acc + m.wingsCommitted, 0);
    assert.equal(attachedSum + missionSum + state.airStrategicBombingWings, state.airWingsTotal);
    assert.ok(state.airStrategicBombingWings >= 2);

    // Strategic bombing tick: 'oil' & 'rail_flak' + Air Barons appeasement
    state.activeAirMissions = [];
    usCorps.attachedAirWings = 0;
    state.airWingsTotal = 10;
    recomputeStrategicBombingWings(state); // 10/10 = 100% (>= 30%)
    const prevAirBarons = state.hiddenRelationships.commanders.airBarons.trustLevel;
    const prevWash = state.hiddenRelationships.commanders.washington.trustLevel;
    state.hqPolicies.strategicBombingTarget = 'oil';
    applyStrategicBombingTick(state);
    assert.equal(state.axisInternal.fuelPool, 50); // 70 - 20
    assert.equal(state.hiddenRelationships.commanders.airBarons.trustLevel, prevAirBarons + 2);
    assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, prevWash + 1);

    state.hqPolicies.strategicBombingTarget = 'rail_flak';
    applyStrategicBombingTick(state);
    assert.equal(state.axisInternal.luftwaffeReadiness, 40); // 60 - 20

    // Low share (< 20%) increments consecutiveLowStratBombTurns & decays Air Barons
    state.bomberAutonomyLockTurns = 0;
    state.airWingsTotal = 10;
    usCorps.attachedAirWings = 2;
    assignStrategicAirMission(state, 'rail_interdiction', 14, 14, 2);
    assignStrategicAirMission(state, 'rail_interdiction', 14, 15, 2);
    assignStrategicAirMission(state, 'rail_interdiction', 14, 16, 2);
    assignStrategicAirMission(state, 'rail_interdiction', 14, 17, 1);
    recomputeStrategicBombingWings(state); // 1 / 10 = 10% < 20%
    const beforeLowAirBarons = state.hiddenRelationships.commanders.airBarons.trustLevel;
    applyStrategicBombingTick(state);
    assert.equal(state.consecutiveLowStratBombTurns, 1);
    assert.equal(state.hiddenRelationships.commanders.airBarons.trustLevel, beforeLowAirBarons - 3);

    // Luftwaffe Shield costs 15 readiness
    state.axisInternal.luftwaffeReadiness = 20;
    assert.equal(applyLuftwaffeShield(state, 'corps_de_1').ok, true);
    assert.equal(axisCorps.luftwaffeShielded, true);
    assert.equal(state.axisInternal.luftwaffeReadiness, 5);
    assert.equal(applyLuftwaffeShield(state, 'corps_de_1').ok, false);

    // Bodenplatte 1-time trigger (Turns 23..28, winter_counterstroke, readiness >= 70)
    state.turn = 22;
    state.axisInternal.doctrine = 'winter_counterstroke';
    state.axisInternal.luftwaffeReadiness = 75;
    assert.equal(tryTriggerBodenplatte(state).triggered, false);

    state.turn = 24;
    const bpRes = tryTriggerBodenplatte(state);
    assert.equal(bpRes.triggered, true);
    assert.equal(state.axisInternal.bodenplatteTriggered, true);
    assert.equal(state.bodenplatteTurnsRemaining, 2);
    assert.equal(state.axisInternal.luftwaffeReadiness, 0);
    // Cannot fire twice
    state.axisInternal.luftwaffeReadiness = 100;
    assert.equal(tryTriggerBodenplatte(state).triggered, false);
  });
});

describe('Living HQ Policies: Shipping Mix, 5 Requisitions, Transfers, Commander Flight & Press Posture', () => {
  it('validates Red Ball Shipping Mix (10% snaps, integer 0..100, sum 100)', () => {
    const state = makeState();
    assert.equal(validateShippingMix({ fuelAmmo: 60, winterGear: 30, civilianRelief: 10 }).valid, true);
    assert.equal(validateShippingMix({ fuelAmmo: 65, winterGear: 25, civilianRelief: 10 }).valid, false);
    assert.equal(validateShippingMix({ fuelAmmo: 60, winterGear: 30, civilianRelief: 20 }).valid, false);
    assert.equal(validateShippingMix({ fuelAmmo: -10, winterGear: 100, civilianRelief: 10 }).valid, false);

    assert.equal(setShippingMix(state, { fuelAmmo: 50, winterGear: 30, civilianRelief: 20 }).ok, true);
    assert.deepEqual(state.hqPolicies.shippingMix, {
      fuelAmmo: 50,
      winterGear: 30,
      civilianRelief: 20,
    });
    assert.equal(setShippingMix(state, { fuelAmmo: 55, winterGear: 35, civilianRelief: 10 }).ok, false);
  });

  it('handles all 5 requisitions, Turn 22 Pershing gate, rush cost, excess fuel bonus, artillery refill & Pershing upgrade', () => {
    assert.equal(Object.keys(REQUISITION_CATALOG).length, 5);
    const state = makeState({ turn: 21, fuelPool: 85 });

    // M26 Pershing rejected before Turn 22
    assert.equal(selectRequisition(state, 'm26_pershing').ok, false);

    // Artillery reserve progress: 25 + 5 (fuelPool > 80) = 30/turn -> completes in 4 turns
    assert.equal(selectRequisition(state, 'artillery_reserve').ok, true);
    advanceRequisitionProgress(state);
    assert.equal(state.hqPolicies.requisitionProgress.artillery_reserve, 30);
    advanceRequisitionProgress(state);
    advanceRequisitionProgress(state);
    advanceRequisitionProgress(state);
    assert.equal(state.hqPolicies.unlockedRequisitions.includes('artillery_reserve'), true);
    assert.equal(state.hqPolicies.artilleryReserveCharges, 4);
    assert.equal(state.hqPolicies.activeRequisitionId, null);

    // Cannot refill artillery_reserve while charges > 0; CAN refill once charges === 0
    assert.equal(selectRequisition(state, 'artillery_reserve').ok, false);
    state.hqPolicies.artilleryReserveCharges = 0;
    assert.equal(selectRequisition(state, 'artillery_reserve').ok, true);
    assert.equal(state.hqPolicies.requisitionProgress.artillery_reserve, 0);

    // Turn 22 Pershing with rush costs -5 Washington Trust once and progresses +34 (+5 fuel = +39)
    state.turn = 22;
    const prevWash = state.hiddenRelationships.commanders.washington.trustLevel;
    assert.equal(selectRequisition(state, 'm26_pershing', true).ok, true);
    assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, prevWash - 5);
    assert.equal(state.hqPolicies.pershingRushed, true);
    // Re-selecting with rush does NOT charge Washington Trust a second time
    assert.equal(selectRequisition(state, 'm26_pershing', true).ok, true);
    assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, prevWash - 5);

    advanceRequisitionProgress(state); // 39
    advanceRequisitionProgress(state); // 78
    advanceRequisitionProgress(state); // 100 -> completed, pershingUpgradePending = true
    assert.equal(state.hqPolicies.pershingUpgradePending, true);

    const usInf = makeDivision({ id: 'div_inf', corpsId: 'c1', type: 'infantry', nationality: 'US' });
    const ukArm = makeDivision({ id: 'div_uk_arm', corpsId: 'c1', type: 'armored', nationality: 'UK' });
    const usArm = makeDivision({
      id: 'div_us_arm',
      corpsId: 'c1',
      type: 'armored',
      nationality: 'US',
      attackBase: 16,
      defenseBase: 14,
    });
    state.corps = [makeCorps({ id: 'c1', divisions: [usInf, ukArm, usArm] })];

    assert.equal(applyPershingUpgrade(state, 'div_inf').ok, false);
    assert.equal(applyPershingUpgrade(state, 'div_uk_arm').ok, false);
    assert.equal(applyPershingUpgrade(state, 'div_us_arm').ok, true);
    assert.equal(usArm.attackBase, 20);
    assert.equal(usArm.defenseBase, 16);
    assert.equal(usArm.pershingUpgraded, true);
    assert.equal(state.hqPolicies.pershingUpgradePending, false);
    assert.equal(applyPershingUpgrade(state, 'div_us_arm').ok, false);
  });

  it('enforces Army Group Dragoon gate, crisis vs non-crisis transfer friction & CoS Bedell Smith transfer fatigue', () => {
    const state = makeState({ turn: 8 });
    const usDiv = makeDivision({ id: 'd_us', corpsId: 'c_us', fatigue: 10 });
    const usCorps = makeCorps({
      id: 'c_us',
      armyGroup: 'ag_12us',
      nationality: 'US',
      col: 10,
      row: 10,
      divisions: [usDiv],
    });
    const ukCorps = makeCorps({
      id: 'c_uk',
      armyGroup: 'ag_21uk',
      nationality: 'UK',
      col: 12,
      row: 10,
      divisions: [],
    });
    state.corps = [usCorps, ukCorps];

    // Dragoon Turn 9 gate blocks ag_6us on Turn 8
    assert.equal(reassignArmyGroup(state, 'c_us', 'ag_6us').ok, false);
    state.turn = 9;
    assert.equal(reassignArmyGroup(state, 'c_us', 'ag_6us').ok, true);
    assert.equal(reassignArmyGroup(state, 'c_us', 'ag_12us').ok, true);

    // Non-crisis US -> 21st UK: -10 Bradley, -10 Patton, crossNationalTransferTurns = 2
    const brad0 = state.hiddenRelationships.commanders.bradley.trustLevel;
    const pat0 = state.hiddenRelationships.commanders.patton.trustLevel;
    assert.equal(reassignArmyGroup(state, 'c_us', 'ag_21uk').ok, true);
    assert.equal(state.hiddenRelationships.commanders.bradley.trustLevel, brad0 - 10);
    assert.equal(state.hiddenRelationships.commanders.patton.trustLevel, pat0 - 10);
    assert.equal(state.lastTransferredUsCorpsId, 'c_us');
    assert.equal(usCorps.crossNationalTransferTurns, 2);
    assert.equal(usCorps.crisisAuthorizedTransfer, false);

    // Crisis authorization during winter_counterstroke sets crisisAuthorizedTransfer=true & 0 friction
    assert.equal(reassignArmyGroup(state, 'c_us', 'ag_12us').ok, true);
    state.axisInternal.doctrine = 'winter_counterstroke';
    assert.equal(reassignArmyGroup(state, 'c_us', 'ag_21uk').ok, true);
    assert.equal(usCorps.crisisAuthorizedTransfer, true);
    assert.equal(usCorps.crossNationalTransferTurns, 0);

    // Division transfer: cos_bedell_smith adds +12 fatigue, cos_hard_charging adds +15
    state.staff.cos = 'cos_bedell_smith';
    assert.equal(transferDivision(state, 'd_us', 'c_uk').ok, true);
    assert.equal(usDiv.corpsId, 'c_uk');
    assert.equal(usDiv.col, 12);
    assert.equal(usDiv.row, 10);
    assert.equal(usDiv.inTransitTurns, 1);
    assert.equal(usDiv.fatigue, 22); // 10 + 12

    // Second transfer with cos_hard_charging after transit completes
    usDiv.inTransitTurns = 0;
    state.staff.cos = 'cos_hard_charging';
    assert.equal(transferDivision(state, 'd_us', 'c_us').ok, true);
    assert.equal(usDiv.fatigue, 37); // 22 + 15
  });

  it('executes Commander Flight 1/1, delays distant overcast/snow visits (>6 road hops), applies CoS drift & Press Posture', () => {
    const state = makeState({ weather: 'overcast' });
    // Build a 5-hex road chain east from Caen (9,13) to (14,13) -> within 6 hops
    for (let col = 9; col <= 14; col += 1) {
      const tile = getHex(state.hexes, col, 13);
      if (tile) tile.hasRoad = true;
    }

    const nearDiv = makeDivision({ id: 'd_near', corpsId: 'c_near', col: 14, row: 13, fatigue: 35 });
    const nearCorps = makeCorps({
      id: 'c_near',
      armyGroup: 'ag_12us',
      col: 14,
      row: 13,
      divisions: [nearDiv],
    });
    const farCorps = makeCorps({
      id: 'c_far',
      armyGroup: 'ag_21uk',
      nationality: 'UK',
      col: 22,
      row: 13,
      divisions: [],
    });
    const adjAxis = makeCorps({
      id: 'c_axis_adj',
      side: 'axis',
      armyGroup: 'ag_b',
      nationality: 'DE',
      col: 15,
      row: 13,
      revealedToPlayer: false,
      revealedTurnsRemaining: 0,
      divisions: [],
    });
    state.corps = [nearCorps, farCorps, adjAxis];

    // Near corps (5 road hops <= 6) resolves immediately even in overcast!
    state.staff.cos = 'cos_hard_charging';
    const montyBefore = state.hiddenRelationships.commanders.montgomery.trustLevel;
    const visitNear = executeCommanderVisit(state, { kind: 'frontline_corps', corpsId: 'c_near' });
    assert.equal(visitNear.ok, true);
    assert.equal(nearDiv.fatigue, 20); // 35 - 15
    assert.equal(adjAxis.revealedToPlayer, true);
    assert.equal(adjAxis.revealedTurnsRemaining, 2);
    // Unvisited Monty suffered -2 drift under cos_hard_charging
    assert.equal(state.hiddenRelationships.commanders.montgomery.trustLevel, montyBefore - 2);
    // 1/1 limit rejects second visit on same turn
    assert.equal(executeCommanderVisit(state, { kind: 'rear_hq', stakeholder: 'washington' }).ok, false);

    // Distant corps (>6 road hops) in snow_freeze queues pendingCommanderVisit
    state.commanderVisitUsedThisTurn = false;
    state.weather = 'snow_freeze';
    const delayRes = executeCommanderVisit(state, { kind: 'army_group', commander: 'montgomery' });
    assert.equal(delayRes.ok, true);
    assert.deepEqual(state.pendingCommanderVisit, { kind: 'army_group', commander: 'montgomery' });

    // Resolving pending visit next turn grants +10 Monty Trust & armyGroupVisitBonus
    const montyPrePending = state.hiddenRelationships.commanders.montgomery.trustLevel;
    state.commanderVisitUsedThisTurn = false;
    state.staff.cos = 'cos_bedell_smith';
    const pendingEvents = resolvePendingCommanderVisit(state);
    assert.ok(pendingEvents.some((e) => e.type === 'COMMANDER_VISIT_EXECUTED'));
    assert.equal(state.pendingCommanderVisit, null);
    assert.equal(state.hiddenRelationships.commanders.montgomery.trustLevel, montyPrePending + 10);
    assert.equal(state.armyGroupVisitBonus, 'montgomery');
    assert.equal(state.commanderVisitUsedThisTurn, false); // New turn's 1/1 allowance preserved!

    // Press Posture max 1 change/turn + effects
    assert.equal(setPressPosture(state, 'spotlight_monty').ok, true);
    assert.equal(setPressPosture(state, 'blackout').ok, false);
    const m0 = state.hiddenRelationships.commanders.montgomery.trustLevel;
    const p0 = state.hiddenRelationships.commanders.patton.trustLevel;
    const b0 = state.hiddenRelationships.commanders.bradley.trustLevel;
    applyPressPostureTurnEffects(state, new SeededRNG(42));
    assert.equal(state.hiddenRelationships.commanders.montgomery.trustLevel, m0 + 5);
    assert.equal(state.hiddenRelationships.commanders.patton.trustLevel, p0 - 5);
    assert.equal(state.hiddenRelationships.commanders.bradley.trustLevel, b0 - 5);

    state.hqPolicies.pressPostureChangedThisTurn = false;
    assert.equal(setPressPosture(state, 'blackout').ok, true);
    state.alliedHexesCapturedThisTurn = 0;
    const w0 = state.hiddenRelationships.commanders.washington.trustLevel;
    applyPressPostureTurnEffects(state, new SeededRNG(43));
    assert.equal(state.axisInternal.g2SurpriseDelay, true);
    assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, w0 - 2);
  });
});

describe('Hidden Relationships, 6 Seeded Corps Command AI Modifiers & Diegetic Climate Cues', () => {
  it('maps stakeholders accurately, enforces 2x Monty starvation decay under cos_hard_charging, runs 6 deterministic Corps AI checks & emits zero-number cues', () => {
    const state = makeState();
    const corpsMonty = makeCorps({ id: 'c_uk', armyGroup: 'ag_21uk', nationality: 'UK', posture: 'hold' });
    const corpsBrad = makeCorps({ id: 'c_brad', armyGroup: 'ag_12us', army: '1st_us', nationality: 'US' });
    const corpsPatton = makeCorps({ id: 'c_pat', armyGroup: 'ag_12us', army: '3rd_us', nationality: 'US' });
    const corpsDevers = makeCorps({ id: 'c_dev', armyGroup: 'ag_6us', army: '7th_us', nationality: 'US' });
    const corpsFrench = makeCorps({ id: 'c_fr', armyGroup: 'ag_6us', army: '1st_fr', nationality: 'FR' });
    const corpsAxis = makeCorps({ id: 'c_de', side: 'axis', armyGroup: 'ag_b', nationality: 'DE' });
    state.corps = [corpsMonty, corpsBrad, corpsPatton, corpsDevers, corpsFrench, corpsAxis];

    assert.equal(getCorpsStakeholder(corpsMonty), 'montgomery');
    assert.equal(getCorpsStakeholder(corpsBrad), 'bradley');
    assert.equal(getCorpsStakeholder(corpsPatton), 'patton');
    assert.equal(getCorpsStakeholder(corpsDevers), 'devers');
    assert.equal(getCorpsStakeholder(corpsFrench), 'de_lattre');
    assert.equal(getCorpsStakeholder(corpsAxis), null);

    // 2x Monty decay under cos_hard_charging on fuel_starvation
    state.staff.cos = 'cos_hard_charging';
    const mStart = state.hiddenRelationships.commanders.montgomery.trustLevel;
    adjustStakeholderTrust(state, 'montgomery', -10, { reason: 'fuel_starvation' });
    assert.equal(state.hiddenRelationships.commanders.montgomery.trustLevel, mStart - 20);

    // Determinism of all 6 Corps Command AI checks on identical seed
    const cloneA = structuredClone(state);
    const cloneB = structuredClone(state);
    const aiA = runCorpsCommandAiChecks(cloneA, new SeededRNG(777), {
      overrideCorpsIds: ['c_uk', 'c_fr'],
    });
    const aiB = runCorpsCommandAiChecks(cloneB, new SeededRNG(777), {
      overrideCorpsIds: ['c_uk', 'c_fr'],
    });

    assert.deepEqual(aiA.reports, aiB.reports);
    assert.equal(computeStateHash(cloneA), computeStateHash(cloneB));
    assert.equal(aiA.reports.length, 5);
    assert.ok(cloneA.hiddenRelationships.obWestExploitBonus >= 0);
    assert.ok(cloneA.hiddenRelationships.obWestExploitBonus <= 0.2);

    for (const report of aiA.reports) {
      assert.ok(report.executionDelayHours >= 0 && report.executionDelayHours <= 72);
      assert.ok(report.cpArbitrationSurcharge >= 0 && report.cpArbitrationSurcharge <= 4);
      assert.ok(report.fuelAllocationDrift >= -0.25 && report.fuelAllocationDrift <= 0.15);
      assert.ok(report.tacticalTempoModifier >= 0.85 && report.tacticalTempoModifier <= 1.2);
    }

    // Qualitative cues contain ZERO digits and ZERO internal relationship field names
    cloneA.hiddenRelationships.commanders.washington.trustLevel = 20;
    cloneA.hiddenRelationships.commanders.patton.trustLevel = 30;
    cloneA.hiddenRelationships.coalitionCohesion = 40;
    const cues = deriveCommandClimateCues(cloneA);
    assert.ok(cues.length >= 3);
    for (const cue of cues) {
      assert.equal(/\d/.test(cue), false, `Digit found in command climate cue: "${cue}"`);
      assertNoNumericTrustLeak(cue, 'commandClimateCue');
    }

    // Public view strictly strips hiddenRelationships
    const publicView = toPublicCampaignView(cloneA);
    assert.equal('hiddenRelationships' in publicView, false);
  });
});

describe('All 14 Reactive Teleprinter Dispatches, Anti-Spam Rules & Zero Trust Leak Audit', () => {
  it('triggers and resolves EVERY ONE of the 14 dispatches with exact rules and zero numeric Trust leaks', () => {
    const triggeredIds = new Set<DispatchId>();
    const allGeneratedMessages: DispatchMessage[] = [];

    // #1 monty_fuel_low (incl. cos_hard_charging 2x decay on hold_broad_front & reprimand)
    {
      const state = makeState({ montyConsecutiveLowFuelTurns: 2 });
      const ukCorps = makeCorps({ id: 'c_uk', armyGroup: 'ag_21uk', nationality: 'UK' });
      state.corps = [ukCorps];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(1));
      assert.equal(dispatches[0]?.id, 'monty_fuel_low');
      triggeredIds.add('monty_fuel_low');
      allGeneratedMessages.push(...dispatches);

      // Test prioritize_north
      const clone1 = structuredClone(state);
      assert.equal(applyDispatchReply(clone1, dispatches[0]!.instanceId, 'prioritize_north').ok, true);
      assert.equal(clone1.corps[0]?.fuelPriority, 'priority');
      assert.equal(
        clone1.hiddenRelationships.commanders.montgomery.trustLevel,
        INITIAL_HIDDEN_RELATIONSHIPS.montgomery.trustLevel + 15,
      );

      // Test reprimand under cos_hard_charging (-36 Monty, +5 Washington)
      state.staff.cos = 'cos_hard_charging';
      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'reprimand').ok, true);
      assert.equal(
        state.hiddenRelationships.commanders.montgomery.trustLevel,
        INITIAL_HIDDEN_RELATIONSHIPS.montgomery.trustLevel - 36,
      );
      assert.equal(
        state.hiddenRelationships.commanders.washington.trustLevel,
        INITIAL_HIDDEN_RELATIONSHIPS.washington.trustLevel + 5,
      );
    }

    // #2 patton_fuel_low
    {
      const state = makeState({ pattonPushedEastLowFuel: true, fuelPool: 50 });
      const patCorps = makeCorps({ id: 'c_xii', armyGroup: 'ag_12us', army: '3rd_us' });
      state.corps = [patCorps];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(2));
      assert.equal(dispatches[0]?.id, 'patton_fuel_low');
      triggeredIds.add('patton_fuel_low');
      allGeneratedMessages.push(...dispatches);

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'hold_line').ok, true);
      assert.equal(state.fuelPool, 60);
      assert.equal(state.pattonPushedEastLowFuel, false);
    }

    // #3 bradley_transfer
    {
      const state = makeState({ lastTransferredUsCorpsId: 'c_us' });
      const usCorps = makeCorps({ id: 'c_us', armyGroup: 'ag_21uk', nationality: 'US' });
      state.corps = [usCorps];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(3));
      assert.equal(dispatches[0]?.id, 'bradley_transfer');
      triggeredIds.add('bradley_transfer');
      allGeneratedMessages.push(...dispatches);

      const cloneRet = structuredClone(state);
      assert.equal(applyDispatchReply(cloneRet, dispatches[0]!.instanceId, 'return_to_bradley').ok, true);
      assert.equal(cloneRet.corps[0]?.armyGroup, 'ag_12us');

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'confirm_temporary').ok, true);
      assert.deepEqual(usCorps.temporaryTransferReturn, {
        originalArmyGroup: 'ag_12us',
        turnsRemaining: 4,
      });
    }

    // #4 air_barons_protest
    {
      const state = makeState({ consecutiveLowStratBombTurns: 3, airWingsTotal: 6, airStrategicBombingWings: 0 });
      const usCorps = makeCorps({ id: 'c_us', attachedAirWings: 2 });
      state.corps = [usCorps];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(4));
      assert.equal(dispatches[0]?.id, 'air_barons_protest');
      triggeredIds.add('air_barons_protest');
      allGeneratedMessages.push(...dispatches);

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'restore_autonomy').ok, true);
      assert.equal(state.bomberAutonomyLockTurns, 3);
      assert.ok(state.airStrategicBombingWings >= 2);
    }

    // #5 washington_slow (FLASH priority)
    {
      const state = makeState({ turn: 18 });
      const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
      const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
      assert.ok(paris && antwerp);
      paris.owner = 'axis';
      antwerp.owner = 'axis';
      const { dispatches } = evaluateDispatches(state, new SeededRNG(5));
      assert.equal(dispatches[0]?.id, 'washington_slow');
      assert.equal(dispatches[0]?.priority, 'FLASH');
      triggeredIds.add('washington_slow');
      allGeneratedMessages.push(...dispatches);

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'assure_offensive').ok, true);
      assert.equal(state.marshallOffensiveDeadlineTurn, 22);
      assert.equal(state.vpAtMarshallAssurance, 0);
    }

    // #6 de_gaulle_paris (1-time)
    {
      const state = makeState({ turn: 10 });
      const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
      assert.ok(paris);
      paris.owner = 'axis';
      const nearCorps = makeCorps({
        id: 'c_us_p',
        col: PARIS_HEX.col - 2,
        row: PARIS_HEX.row,
        divisions: [makeDivision({ id: 'd_p', corpsId: 'c_us_p', col: PARIS_HEX.col - 2, row: PARIS_HEX.row })],
      });
      state.corps = [nearCorps];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(6));
      assert.equal(dispatches[0]?.id, 'de_gaulle_paris');
      triggeredIds.add('de_gaulle_paris');
      allGeneratedMessages.push(...dispatches);

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'commit_liberate').ok, true);
      assert.equal(nearCorps.hasMoved, true);
      assert.equal(state.rearAreaStability, 90);
    }

    // #7 shell_ration
    {
      const state = makeState({ turn: 16, fuelPool: 60 });
      state.corps = [
        makeCorps({ id: 'c1', posture: 'assault' }),
        makeCorps({ id: 'c2', posture: 'assault' }),
        makeCorps({ id: 'c3', posture: 'assault' }),
      ];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(7));
      assert.equal(dispatches[0]?.id, 'shell_ration');
      triggeredIds.add('shell_ration');
      allGeneratedMessages.push(...dispatches);

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'ration_front').ok, true);
      assert.equal(state.shellRationModTurns, 2);
      assert.equal(state.shellRationAttackDelta, -0.1);
      assert.equal(state.fuelPool, 75);
    }

    // #8 winter_alert (incl. divert_coats when fuelAmmo < 30 preserving sum 100 & 10% multiples!)
    {
      const state = makeState({ turn: 22, fuelPool: 50 });
      state.hqPolicies.shippingMix = { fuelAmmo: 10, winterGear: 0, civilianRelief: 90 };
      const { dispatches } = evaluateDispatches(state, new SeededRNG(8));
      const winterMsg = dispatches.find((d) => d.id === 'winter_alert');
      assert.ok(winterMsg);
      triggeredIds.add('winter_alert');
      allGeneratedMessages.push(winterMsg);

      assert.equal(applyDispatchReply(state, winterMsg.instanceId, 'divert_coats').ok, true);
      assert.deepEqual(state.hqPolicies.shippingMix, {
        fuelAmmo: 0,
        winterGear: 30,
        civilianRelief: 70,
      });
      assert.equal(validateShippingMix(state.hqPolicies.shippingMix).valid, true);
      assert.equal(state.fuelPool, 40);
    }

    // #9 infantry_shortage (incl. exact -10 Washington Trust cost on request_us_draft)
    {
      const state = makeState({ turn: 12 });
      state.corps = [
        makeCorps({
          id: 'c1',
          divisions: [makeDivision({ id: 'd1', corpsId: 'c1', strength: 60 })],
        }),
      ];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(9));
      assert.equal(dispatches[0]?.id, 'infantry_shortage');
      triggeredIds.add('infantry_shortage');
      allGeneratedMessages.push(...dispatches);

      const wash0 = state.hiddenRelationships.commanders.washington.trustLevel;
      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'request_us_draft').ok, true);
      assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, wash0 - 10);
      assert.deepEqual(state.pendingUsDraft, { turnsRemaining: 3, points: 50, minExp: 2 });
    }

    // #10 mulberry_storm (STRICT normandy && 1944-06-06 && turn 2..4 guard!)
    {
      // Must NOT fire for Brittany or June 19 or Turn 1 or Turn 5
      for (const badState of [
        makeState({ turn: 3, overlordPlan: { landingSite: 'brittany', commitDragoon: true, launchDate: '1944-06-06' } }),
        makeState({ turn: 3, overlordPlan: { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-19' } }),
        makeState({ turn: 1 }),
        makeState({ turn: 5 }),
      ]) {
        const res = evaluateDispatches(badState, new SeededRNG(10));
        assert.equal(res.dispatches.some((d) => d.id === 'mulberry_storm'), false);
      }

      const goodState = makeState({ turn: 3 });
      const { dispatches } = evaluateDispatches(goodState, new SeededRNG(10));
      const storm = dispatches.find((d) => d.id === 'mulberry_storm');
      assert.ok(storm);
      assert.equal(storm.requiresReply, false);
      assert.equal(goodState.mulberryStormTurnsRemaining, 1);
      assert.equal(getHex(goodState.hexes, 8, 12)?.portCapacity, 0);
      triggeredIds.add('mulberry_storm');
      allGeneratedMessages.push(storm);
    }

    // #11 ultra_panzer_buildup (Turn 22 early warning ONLY under g2_strong!)
    {
      const stateUltra = makeState({ turn: 22 });
      stateUltra.staff.g2_intel = 'g2_ultra';
      assert.equal(
        evaluateDispatches(stateUltra, new SeededRNG(11)).dispatches.some(
          (d) => d.id === 'ultra_panzer_buildup',
        ),
        false,
      );

      const stateStrong = makeState({ turn: 22 });
      stateStrong.staff.g2_intel = 'g2_strong';
      const pzCorps = makeCorps({
        id: 'corps_lviii_pz',
        side: 'axis',
        armyGroup: 'ag_5pz',
        army: '5th_pz_de',
        nationality: 'DE',
        col: 24,
        row: 13,
        revealedToPlayer: false,
        revealedTurnsRemaining: 0,
      });
      stateStrong.corps = [pzCorps];
      const { dispatches } = evaluateDispatches(stateStrong, new SeededRNG(11));
      const ultra = dispatches.find((d) => d.id === 'ultra_panzer_buildup');
      assert.ok(ultra);
      assert.equal(pzCorps.revealedToPlayer, true);
      assert.equal(pzCorps.revealedTurnsRemaining, 2);
      triggeredIds.add('ultra_panzer_buildup');
      allGeneratedMessages.push(ultra);
    }

    // #12 bodenplatte_strike
    {
      const state = makeState({ turn: 24 });
      state.axisInternal.bodenplatteTriggered = true;
      const { dispatches } = evaluateDispatches(state, new SeededRNG(12));
      const bp = dispatches.find((d) => d.id === 'bodenplatte_strike');
      assert.ok(bp);
      assert.equal(state.bodenplatteTurnsRemaining, 2);
      assert.equal(state.axisInternal.luftwaffeReadiness, 0);
      triggeredIds.add('bodenplatte_strike');
      allGeneratedMessages.push(bp);
    }

    // #13 westwall_alert
    {
      const state = makeState({ turn: 15 });
      const ww = getHex(state.hexes, 23, 12);
      assert.ok(ww);
      ww.terrain = 'westwall';
      state.corps = [
        makeCorps({
          id: 'c1',
          col: 21,
          row: 12,
          divisions: [makeDivision({ id: 'd1', corpsId: 'c1', col: 21, row: 12 })],
        }),
      ];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(13));
      const wwMsg = dispatches.find((d) => d.id === 'westwall_alert');
      assert.ok(wwMsg);
      triggeredIds.add('westwall_alert');
      allGeneratedMessages.push(wwMsg);
    }

    // #14 final_push_berlin (1-time)
    {
      const state = makeState({ turn: 36, fuelPool: 50 });
      const eastHex = getHex(state.hexes, 25, 11);
      assert.ok(eastHex);
      eastHex.isEastOfRhine = true;
      const usDiv = makeDivision({ id: 'd_east', corpsId: 'c_east', col: 25, row: 11, fatigue: 15 });
      state.corps = [makeCorps({ id: 'c_east', col: 25, row: 11, divisions: [usDiv] })];
      const { dispatches } = evaluateDispatches(state, new SeededRNG(14));
      assert.equal(dispatches[0]?.id, 'final_push_berlin');
      triggeredIds.add('final_push_berlin');
      allGeneratedMessages.push(...dispatches);

      const cloneDrive = structuredClone(state);
      assert.equal(applyDispatchReply(cloneDrive, dispatches[0]!.instanceId, 'drive_hard_east').ok, true);
      assert.equal(cloneDrive.berlinPrestigeBonus, true);
      assert.equal(cloneDrive.corps[0]?.divisions[0]?.fatigue, 25);

      assert.equal(applyDispatchReply(state, dispatches[0]!.instanceId, 'push_ruhr_elbe').ok, true);
      assert.equal(state.finalPushSupplyBuffer, true);
      assert.equal(state.fuelPool, 60);
    }

    // Verify all 14 canonical dispatches were exercised & audit EVERY string for zero numeric Trust leaks
    assert.equal(triggeredIds.size, 14);
    for (const id of DISPATCH_CANONICAL_ORDER) {
      assert.equal(triggeredIds.has(id), true, `Missing dispatch test coverage for '${id}'`);
    }
    for (const msg of allGeneratedMessages) {
      assertNoNumericTrustLeak(msg.subject, `${msg.id}.subject`);
      assertNoNumericTrustLeak(msg.body, `${msg.id}.body`);
      for (const opt of msg.options ?? []) {
        assertNoNumericTrustLeak(opt.label, `${msg.id}.${opt.id}.label`);
        assertNoNumericTrustLeak(opt.effectSummary, `${msg.id}.${opt.id}.effectSummary`);
      }
    }
  });

  it('enforces max 1 actionable dispatch per turn, priority ordering (FLASH > URGENT), 4-turn sender cooldown, and non-blocking info flashes', () => {
    const state = makeState({
      turn: 18,
      montyConsecutiveLowFuelTurns: 2,
      pattonPushedEastLowFuel: true,
    });
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    const ww = getHex(state.hexes, 11, 13);
    assert.ok(paris && antwerp && ww);
    paris.owner = 'axis';
    antwerp.owner = 'axis';
    ww.terrain = 'westwall';
    state.corps = [
      makeCorps({
        id: 'c1',
        col: 9,
        row: 13,
        divisions: [makeDivision({ id: 'd1', corpsId: 'c1', col: 9, row: 13 })],
      }),
    ];

    // Info flash (westwall_alert) fires alongside 1 actionable dispatch; FLASH washington_slow beats URGENT monty/patton!
    const res18 = evaluateDispatches(state, new SeededRNG(50));
    const infoMsgs = res18.dispatches.filter((d) => !d.requiresReply);
    const actionableMsgs = res18.dispatches.filter((d) => d.requiresReply);
    assert.equal(infoMsgs.length, 1);
    assert.equal(infoMsgs[0]?.id, 'westwall_alert');
    assert.equal(actionableMsgs.length, 1);
    assert.equal(actionableMsgs[0]?.id, 'washington_slow');

    // Resolve washington_slow; on Turn 19 GEN. MARSHALL is on 4-turn cooldown -> monty_fuel_low wins tie over patton_fuel_low!
    applyDispatchReply(state, actionableMsgs[0]!.instanceId, 'request_extra_wave');
    state.turn = 19;
    const res19 = evaluateDispatches(state, new SeededRNG(51));
    assert.equal(res19.dispatches.length, 1);
    assert.equal(res19.dispatches[0]?.id, 'monty_fuel_low');

    // Resolve monty_fuel_low; on Turn 21 GEN. MONTGOMERY & GEN. MARSHALL are BOTH still on cooldown (< +4) -> patton_fuel_low fires
    applyDispatchReply(state, res19.dispatches[0]!.instanceId, 'hold_broad_front');
    state.montyConsecutiveLowFuelTurns = 2;
    state.turn = 21;
    const res21 = evaluateDispatches(state, new SeededRNG(52));
    assert.equal(res21.dispatches.length, 1);
    assert.equal(res21.dispatches[0]?.id, 'patton_fuel_low');

    // On Turn 22 (18 + 4), GEN. MARSHALL cooldown expires -> washington_slow can fire again!
    applyDispatchReply(state, res21.dispatches[0]!.instanceId, 'hold_line');
    state.turn = 22;
    const res22 = evaluateDispatches(state, new SeededRNG(53));
    assert.equal(res22.dispatches.some((d) => d.id === 'washington_slow'), true);
  });

  it('softens active grievance on Army Group visit, tests open/spotlight_patton Press Posture, triggers Political Bypass cohesion shock & guards invalid replies', () => {
    // 1. Army Group visit softens unresolved grievance from that commander
    const visitState = makeState({ pattonPushedEastLowFuel: true });
    visitState.corps = [makeCorps({ id: 'c_pat', armyGroup: 'ag_12us', army: '3rd_us', col: 9, row: 13 })];
    const { dispatches } = evaluateDispatches(visitState, new SeededRNG(100));
    assert.equal(dispatches[0]?.id, 'patton_fuel_low');
    assert.equal(dispatches[0]?.resolved, false);

    const visitRes = executeCommanderVisit(visitState, { kind: 'army_group', commander: 'patton' });
    assert.equal(visitRes.ok, true);
    assert.equal(dispatches[0]?.resolved, true);
    assert.equal(dispatches[0]?.chosenOptionId, 'commander_visit_resolved');
    assert.ok(visitRes.events.some((e) => e.type === 'DISPATCH_SOFTENED_BY_VISIT'));

    // Guard invalid applyDispatchReply calls
    assert.equal(applyDispatchReply(visitState, 'nonexistent_t1', 'hold_line').ok, false);
    assert.equal(applyDispatchReply(visitState, dispatches[0]!.instanceId, 'hold_line').ok, false); // already resolved

    // Invalid optionId rejected cleanly on an unresolved dispatch
    const optState = makeState({ montyConsecutiveLowFuelTurns: 2 });
    const montyEval = evaluateDispatches(optState, new SeededRNG(101));
    assert.equal(applyDispatchReply(optState, montyEval.dispatches[0]!.instanceId, 'invalid_opt').ok, false);

    // 2. Open Briefing (+1 Washington on capture, casualty hit halved, seeded 20% earlyAssaultAlert) & spotlight_patton
    const pressState = makeState({ alliedHexesCapturedThisTurn: 2 });
    const w0 = pressState.hiddenRelationships.commanders.washington.trustLevel;
    // Casualty hit halved under 'open': -10 -> -5
    adjustStakeholderTrust(pressState, 'washington', -10, { reason: 'casualty' });
    assert.equal(pressState.hiddenRelationships.commanders.washington.trustLevel, w0 - 5);

    let sawEarlyAlert = false;
    for (let seed = 1; seed <= 40; seed += 1) {
      const s = makeState({ alliedHexesCapturedThisTurn: 1 });
      const prevW = s.hiddenRelationships.commanders.washington.trustLevel;
      applyPressPostureTurnEffects(s, new SeededRNG(seed));
      assert.equal(s.hiddenRelationships.commanders.washington.trustLevel, prevW + 1);
      if (s.axisInternal.earlyAssaultAlert) {
        sawEarlyAlert = true;
        break;
      }
    }
    assert.equal(sawEarlyAlert, true, 'Expected open press posture 20% leak to fire on at least one seed');

    const patPress = makeState();
    assert.equal(setPressPosture(patPress, 'spotlight_patton').ok, true);
    const p0 = patPress.hiddenRelationships.commanders.patton.trustLevel;
    const m0 = patPress.hiddenRelationships.commanders.montgomery.trustLevel;
    applyPressPostureTurnEffects(patPress, new SeededRNG(200));
    assert.equal(patPress.hiddenRelationships.commanders.patton.trustLevel, p0 + 5);
    assert.equal(patPress.hiddenRelationships.commanders.montgomery.trustLevel, m0 - 5);

    // 3. Political Bypass triggers for low politicalLoyalty (< 65) under override and NEVER for Bradley (loyalty 95)
    let sawBypass = false;
    for (let seed = 1; seed <= 50; seed += 1) {
      const bypassState = makeState();
      bypassState.corps = [
        makeCorps({ id: 'c_monty', armyGroup: 'ag_21uk', nationality: 'UK', posture: 'hold' }),
        makeCorps({ id: 'c_brad', armyGroup: 'ag_12us', army: '1st_us', nationality: 'US', posture: 'hold' }),
      ];
      const preCohesion = bypassState.hiddenRelationships.coalitionCohesion;
      const aiRes = runCorpsCommandAiChecks(bypassState, new SeededRNG(seed), {
        overrideCorpsIds: ['c_monty', 'c_brad'],
        territorialYieldCorpsIds: ['c_monty', 'c_brad'],
      });
      const bradRep = aiRes.reports.find((r) => r.corpsId === 'c_brad');
      const montyRep = aiRes.reports.find((r) => r.corpsId === 'c_monty');
      assert.equal(bradRep?.politicalBypassTriggered, false);
      if (montyRep?.politicalBypassTriggered) {
        sawBypass = true;
        assert.ok(montyRep.cohesionShock >= 2 && montyRep.cohesionShock <= 8);
        assert.equal(bypassState.hiddenRelationships.coalitionCohesion, preCohesion - montyRep.cohesionShock);
        assert.ok(aiRes.events.some((e) => e.type === 'POLITICAL_BYPASS_ESCALATION'));
        break;
      }
    }
    assert.equal(sawBypass, true, 'Expected low-loyalty override to trigger Political Bypass on at least one seed');

    // 4. Complete remaining requisitions (rhino_cutters, firefly_76mm, bailey_bridges)
    const reqState = makeState({ fuelPool: 70 });
    for (const reqId of ['rhino_cutters', 'firefly_76mm', 'bailey_bridges'] as const) {
      assert.equal(selectRequisition(reqState, reqId).ok, true);
      for (let t = 0; t < 6 && reqState.hqPolicies.activeRequisitionId !== null; t += 1) {
        advanceRequisitionProgress(reqState);
      }
      assert.equal(reqState.hqPolicies.unlockedRequisitions.includes(reqId), true);
      assert.equal(selectRequisition(reqState, reqId).ok, false); // non-repeatable
    }
  });

  it('gates Devers Commander Flight on Dragoon Turn 9, allows depth-0 port-adjacent overcast visits without roads & deactivates fallback Caen port on mulberry_storm', () => {
    // 1. Devers visit rejected when commitDragoon=false or turn < 9; succeeds once Dragoon active (turn >= 9)
    {
      const noDragoon = makeState({
        turn: 12,
        weather: 'snow_freeze',
        overlordPlan: { landingSite: 'normandy', commitDragoon: false, launchDate: '1944-06-06' },
      });
      const devTrust0 = noDragoon.hiddenRelationships.commanders.devers.trustLevel;
      const r1 = executeCommanderVisit(noDragoon, { kind: 'army_group', commander: 'devers' });
      assert.equal(r1.ok, false);
      assert.equal(noDragoon.commanderVisitUsedThisTurn, false);
      assert.equal(noDragoon.hiddenRelationships.commanders.devers.trustLevel, devTrust0);

      const preTurn9 = makeState({ turn: 8, weather: 'clear' });
      const r2 = executeCommanderVisit(preTurn9, { kind: 'army_group', commander: 'devers' });
      assert.equal(r2.ok, false);
      assert.equal(preTurn9.commanderVisitUsedThisTurn, false);

      const activeDragoon = makeState({ turn: 9, weather: 'clear' });
      activeDragoon.corps = [
        makeCorps({ id: 'corps_vi_us', armyGroup: 'ag_6us', army: '7th_us', col: 19, row: 32 }),
      ];
      const r3 = executeCommanderVisit(activeDragoon, { kind: 'army_group', commander: 'devers' });
      assert.equal(r3.ok, true);
      assert.equal(activeDragoon.armyGroupVisitBonus, 'devers');
    }

    // 2. Depth-0 non-road hex directly adjacent to active port (9,13) resolves immediately in overcast,
    //    while a non-road hex at distance 2 still delays
    {
      const state = makeState({ weather: 'overcast' });
      const adjTile = getHex(state.hexes, 10, 13); // odd-q distance 1 from port (9,13)
      const dist2Tile = getHex(state.hexes, 11, 13); // odd-q distance 2 from port (9,13)
      assert.ok(adjTile && dist2Tile);
      adjTile.hasRoad = false;
      dist2Tile.hasRoad = false;

      const adjCorps = makeCorps({
        id: 'c_adj_noroad',
        col: 10,
        row: 13,
        divisions: [makeDivision({ id: 'd_adj', corpsId: 'c_adj_noroad', col: 10, row: 13, fatigue: 30 })],
      });
      const farNoRoad = makeCorps({
        id: 'c_dist2_noroad',
        col: 11,
        row: 13,
        divisions: [],
      });
      state.corps = [adjCorps, farNoRoad];

      const adjRes = executeCommanderVisit(state, { kind: 'frontline_corps', corpsId: 'c_adj_noroad' });
      assert.equal(adjRes.ok, true);
      assert.equal(state.pendingCommanderVisit, null);
      assert.equal(adjCorps.divisions[0]?.fatigue, 15);

      state.commanderVisitUsedThisTurn = false;
      const dist2Res = executeCommanderVisit(state, { kind: 'frontline_corps', corpsId: 'c_dist2_noroad' });
      assert.equal(dist2Res.ok, true);
      assert.deepEqual(state.pendingCommanderVisit, { kind: 'frontline_corps', corpsId: 'c_dist2_noroad' });
    }

    // 3. mulberry_storm fallback caenHex sets portActive = false when portCapacity drops to 0
    {
      const state = makeState({ turn: 3 });
      const mulberry = getHex(state.hexes, 8, 12);
      const caen = getHex(state.hexes, 9, 13);
      assert.ok(mulberry && caen);
      mulberry.portCapacity = 0;
      mulberry.portActive = false;
      caen.portCapacity = 10;
      caen.portActive = true;

      const { dispatches } = evaluateDispatches(state, new SeededRNG(30));
      assert.equal(dispatches.some((d) => d.id === 'mulberry_storm'), true);
      assert.equal(caen.portCapacity, 0);
      assert.equal(caen.portActive, false);
    }
  });
});



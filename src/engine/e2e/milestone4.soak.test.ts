import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';

import {
  ANTWERP_HEX,
  BRUSSELS_HEX,
  COLOGNE_HEX,
  HISTORICAL_DEFAULT_STAFF,
  MAP_HEX_COUNT,
  MAX_DIVISIONS_PER_CORPS,
  MAX_DIVISIONS_PER_HEX,
  MAX_HQS_PER_HEX,
  PARIS_HEX,
  RUHR_HEX,
  SCHELDT_ESTUARY_HEXES,
} from '../types.ts';
import type {
  AxisDoctrine,
  VictoryStatus,
  CampaignState,
  Corps,
  GameEvent,
  HexCoord,
  LandingSite,
  LaunchDate,
  OrderPacket,
  OverlordPlan,
  Side,
  StrategicBombingTarget,
} from '../types.ts';
import { computeStateHash } from '../rng.ts';
import {
  getHex,
  hexDistance,
  hexKey,
  isActiveDivision,
  isArmoredClass,
  isInBounds,
  isPassableTerrain,
} from '../hexMath.ts';
import {
  applyOrder,
  computeAlliedVictoryPoints,
  createCampaignState,
  endTurn,
  previewCombatOdds,
  toPublicCampaignView,
} from '../turnLoop.ts';

// ---------------------------------------------------------------------------
// Constants, Forbidden Trust Tokens & Operational Anchors
// ---------------------------------------------------------------------------

const METZ_HEX: HexCoord = { col: 22, row: 16 };
const BASTOGNE_HEX: HexCoord = { col: 21, row: 13 };
const VE_DAY_ISO = '1945-05-08';

const TERMINAL_OUTCOMES: ReadonlySet<VictoryStatus> = new Set([
  'decisive_victory',
  'operational_victory',
  'draw',
  'strategic_defeat',
  'sudden_victory',
  'sudden_defeat',
]);

const PANZER_CORPS_IDS: ReadonlySet<string> = new Set([
  'corps_iss_pz',
  'corps_iiss_pz',
  'corps_xlvii_pz',
  'corps_lviii_pz',
]);

const FORBIDDEN_TRUST_KEYS: readonly string[] = [
  'hiddenRelationships',
  'trustLevel',
  'personalFriction',
  'politicalLoyalty',
  'cpArbitrationCost',
  'coalitionCohesion',
  'obWestExploitBonus',
  'corpsTempoModifiers',
  'corpsExecutionDelayHours',
];

const NUMERIC_TRUST_LEAK_RE = /\btrust\b[^.\n]*\d|\d[^.\n]*\btrust\b|\btrust\s*[:=]/i;

interface SoakVariantSpec {
  readonly label: string;
  readonly landingSite: LandingSite;
  readonly commitDragoon: boolean;
  readonly launchDate: LaunchDate;
  readonly strategicBombingTarget: StrategicBombingTarget;
  readonly offensiveStyle: 'broad_front' | 'rhine_spearhead';
}

/**
 * Official Milestone 4 Gate Matrix:
 * All 8 Turn-0 variants = 4 landing sites x Dragoon (on/off), exercising BOTH
 * Jun 6 (48-turn) and Jun 19 (46-turn) timelines, both Strategic Bombing targets,
 * and both historical broad-front & aggressive Rhine spearhead pressure.
 */
const ALL_EIGHT_VARIANTS: readonly SoakVariantSpec[] = [
  {
    label: 'normandy-dragoon-on-jun6',
    landingSite: 'normandy',
    commitDragoon: true,
    launchDate: '1944-06-06',
    strategicBombingTarget: 'rail_flak',
    offensiveStyle: 'broad_front',
  },
  {
    label: 'normandy-dragoon-off-jun19',
    landingSite: 'normandy',
    commitDragoon: false,
    launchDate: '1944-06-19',
    strategicBombingTarget: 'oil',
    offensiveStyle: 'rhine_spearhead',
  },
  {
    label: 'pas_de_calais-dragoon-on-jun6',
    landingSite: 'pas_de_calais',
    commitDragoon: true,
    launchDate: '1944-06-06',
    strategicBombingTarget: 'rail_flak',
    offensiveStyle: 'broad_front',
  },
  {
    label: 'pas_de_calais-dragoon-off-jun19',
    landingSite: 'pas_de_calais',
    commitDragoon: false,
    launchDate: '1944-06-19',
    strategicBombingTarget: 'oil',
    offensiveStyle: 'rhine_spearhead',
  },
  {
    label: 'brittany-dragoon-on-jun6',
    landingSite: 'brittany',
    commitDragoon: true,
    launchDate: '1944-06-06',
    strategicBombingTarget: 'rail_flak',
    offensiveStyle: 'broad_front',
  },
  {
    label: 'brittany-dragoon-off-jun19',
    landingSite: 'brittany',
    commitDragoon: false,
    launchDate: '1944-06-19',
    strategicBombingTarget: 'oil',
    offensiveStyle: 'broad_front',
  },
  {
    label: 'flanders-dragoon-on-jun6',
    landingSite: 'flanders',
    commitDragoon: true,
    launchDate: '1944-06-06',
    strategicBombingTarget: 'rail_flak',
    offensiveStyle: 'broad_front',
  },
  {
    label: 'flanders-dragoon-off-jun19',
    landingSite: 'flanders',
    commitDragoon: false,
    launchDate: '1944-06-19',
    strategicBombingTarget: 'oil',
    offensiveStyle: 'rhine_spearhead',
  },
];

interface SoakVariantSummary {
  readonly label: string;
  readonly launchDate: LaunchDate;
  readonly maxTurns: number;
  readonly turnsExecuted: number;
  readonly finalTurn: number;
  readonly finalDoctrine: AxisDoctrine;
  readonly doctrinesSeen: readonly AxisDoctrine[];
  readonly finalVP: number;
  readonly outcomeStatus: VictoryStatus;
  readonly axisDivMoves: number;
  readonly axisHqMoves: number;
  readonly axisCounterattacks: number;
  readonly luftwaffeShields: number;
  readonly lxiiStartRow: number;
  readonly lxiiMinRow: number;
  readonly scheldtHeldInWestwall: boolean;
  readonly durationMs: number;
}

// ---------------------------------------------------------------------------
// Strict Per-Turn Invariant & Hidden-Trust Firewall Validators
// ---------------------------------------------------------------------------

function assertFiniteRange(
  value: number,
  min: number,
  max: number,
  fieldLabel: string,
  contextLabel: string,
): void {
  assert.equal(
    typeof value === 'number' && Number.isFinite(value),
    true,
    `${contextLabel}: ${fieldLabel} is non-finite (${String(value)})`,
  );
  assert.ok(
    value >= min && value <= max,
    `${contextLabel}: ${fieldLabel}=${String(value)} outside [${String(min)}, ${String(max)}]`,
  );
}

function assertAllNumbersFinite(value: unknown, pathLabel: string): void {
  if (typeof value === 'number') {
    assert.equal(
      Number.isFinite(value),
      true,
      `Non-finite numeric value (${String(value)}) at ${pathLabel}`,
    );
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertAllNumbersFinite(value[i], `${pathLabel}[${String(i)}]`);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      assertAllNumbersFinite(nested, `${pathLabel}.${key}`);
    }
  }
}

function assertPublicTrustFirewall(
  state: CampaignState,
  label: string,
  fullJsonCheck: boolean,
): void {
  const publicView = toPublicCampaignView(state);
  assert.equal(
    'hiddenRelationships' in publicView,
    false,
    `${label}: hiddenRelationships key leaked onto PublicCampaignView`,
  );
  assert.ok(
    Array.isArray(publicView.commandClimateCues) && publicView.commandClimateCues.length >= 1,
    `${label}: PublicCampaignView must expose qualitative commandClimateCues`,
  );

  for (const cue of publicView.commandClimateCues) {
    assert.equal(/\d/.test(cue), false, `${label}: digit leaked inside commandClimateCue '${cue}'`);
    assert.equal(
      NUMERIC_TRUST_LEAK_RE.test(cue),
      false,
      `${label}: numeric Trust text in commandClimateCue '${cue}'`,
    );
  }

  for (const line of publicView.battleLog) {
    assert.equal(
      NUMERIC_TRUST_LEAK_RE.test(line),
      false,
      `${label}: numeric Trust text leaked in battleLog '${line}'`,
    );
  }
  assert.equal(
    NUMERIC_TRUST_LEAK_RE.test(publicView.outcome.reason),
    false,
    `${label}: numeric Trust text leaked in outcome.reason '${publicView.outcome.reason}'`,
  );
  for (const dispatch of publicView.dispatches) {
    assert.equal(
      NUMERIC_TRUST_LEAK_RE.test(dispatch.subject),
      false,
      `${label}: numeric Trust text in dispatch subject '${dispatch.subject}'`,
    );
    assert.equal(
      NUMERIC_TRUST_LEAK_RE.test(dispatch.body),
      false,
      `${label}: numeric Trust text in dispatch body '${dispatch.body}'`,
    );
    if (dispatch.options !== undefined) {
      for (const opt of dispatch.options) {
        assert.equal(
          NUMERIC_TRUST_LEAK_RE.test(opt.label) || NUMERIC_TRUST_LEAK_RE.test(opt.effectSummary),
          false,
          `${label}: numeric Trust text in dispatch option '${opt.id}'`,
        );
      }
    }
  }

  if (fullJsonCheck) {
    const serialized = JSON.stringify(publicView);
    for (const forbidden of FORBIDDEN_TRUST_KEYS) {
      assert.equal(
        serialized.includes(forbidden),
        false,
        `${label}: PublicCampaignView JSON leaked internal key '${forbidden}'`,
      );
    }
  }
}

function assertEveryTurnInvariants(
  state: CampaignState,
  events: readonly GameEvent[],
  label: string,
  fullPublicJsonCheck: boolean,
): void {
  assert.equal(
    state.hexes.length,
    MAP_HEX_COUNT,
    `${label}: expected ${String(MAP_HEX_COUNT)} map hexes`,
  );

  // Explicit numeric finiteness & valid domain bounds on all core campaign gauges
  assertFiniteRange(state.fuelPool, 0, 100, 'fuelPool', label);
  assertFiniteRange(state.winterReadiness, 0, 100, 'winterReadiness', label);
  assertFiniteRange(state.replacementPoints, 0, 100000, 'replacementPoints', label);
  assertFiniteRange(state.rearAreaStability, 0, 100, 'rearAreaStability', label);
  assertFiniteRange(state.axisInternal.fuelPool, 0, 100, 'axisInternal.fuelPool', label);
  assertFiniteRange(
    state.axisInternal.luftwaffeReadiness,
    0,
    100,
    'axisInternal.luftwaffeReadiness',
    label,
  );
  assertFiniteRange(state.airWingsTotal, 0, 50, 'airWingsTotal', label);
  assertFiniteRange(
    state.airStrategicBombingWings,
    0,
    state.airWingsTotal,
    'airStrategicBombingWings',
    label,
  );

  // Direct zero-allocation finiteness check across all 1,140 hexes on every turn
  for (const tile of state.hexes) {
    assert.equal(
      Number.isFinite(tile.vpValue) &&
        Number.isFinite(tile.portCapacity) &&
        Number.isFinite(tile.interdictedTurns) &&
        Number.isFinite(tile.fortLevel),
      true,
      `${label}: non-finite numeric field on hex (${String(tile.col)},${String(tile.row)})`,
    );
  }

  // Deep recursive Object.entries check over entire state on sampled & terminal turns
  if (fullPublicJsonCheck) {
    assertAllNumbersFinite(state, label);
  }

  // Board geometry, ownership, mixed-side exclusion & stacking caps
  const sideOccupancy = new Map<string, Side>();
  const hqCounts = new Map<string, number>();
  const divCounts = new Map<string, number>();

  for (const corps of state.corps) {
    assertFiniteRange(corps.hqMpSpent, -10, 50, `${corps.id}.hqMpSpent`, label);
    assertFiniteRange(corps.attachedAirWings, 0, 2, `${corps.id}.attachedAirWings`, label);
    assert.ok(
      corps.divisions.length <= MAX_DIVISIONS_PER_CORPS,
      `${label}: ${corps.id} exceeds MAX_DIVISIONS_PER_CORPS (${String(corps.divisions.length)})`,
    );

    assert.equal(
      isInBounds(corps.col, corps.row),
      true,
      `${label}: Corps HQ ${corps.id} out of bounds (${String(corps.col)},${String(corps.row)})`,
    );
    const hqTile = getHex(state.hexes, corps.col, corps.row);
    assert.ok(
      hqTile !== undefined && isPassableTerrain(hqTile.terrain),
      `${label}: Corps HQ ${corps.id} on impassable/sea tile (${String(corps.col)},${String(corps.row)})`,
    );
    assert.equal(
      hqTile.owner,
      corps.side,
      `${label}: Corps HQ ${corps.id} (${corps.side}) rests on '${hqTile.owner}'-owned tile (${String(corps.col)},${String(corps.row)})`,
    );

    const hqKey = hexKey(corps.col, corps.row);
    const existingHqSide = sideOccupancy.get(hqKey);
    assert.ok(
      existingHqSide === undefined || existingHqSide === corps.side,
      `${label}: mixed-side hex at ${hqKey} involving HQ ${corps.id}`,
    );
    sideOccupancy.set(hqKey, corps.side);

    const hqStack = (hqCounts.get(hqKey) ?? 0) + 1;
    assert.ok(
      hqStack <= MAX_HQS_PER_HEX,
      `${label}: HQ stacking cap exceeded (${String(hqStack)}) at ${hqKey}`,
    );
    hqCounts.set(hqKey, hqStack);

    for (const div of corps.divisions) {
      assert.equal(div.corpsId, corps.id, `${label}: division ${div.id} corpsId mismatch`);
      assert.equal(div.side, corps.side, `${label}: division ${div.id} side mismatch`);
      assertFiniteRange(div.strength, 0, div.maxStrength, `${div.id}.strength`, label);
      assertFiniteRange(div.fatigue, 0, 100, `${div.id}.fatigue`, label);
      // Derived combat efficiency (100 - fatigue) must stay strictly within [0, 100]
      assertFiniteRange(100 - div.fatigue, 0, 100, `${div.id}.efficiency`, label);
      assertFiniteRange(div.mpSpent, -10, 50, `${div.id}.mpSpent`, label);

      if (!isActiveDivision(div)) continue;

      assert.equal(
        isInBounds(div.col, div.row),
        true,
        `${label}: division ${div.id} out of bounds (${String(div.col)},${String(div.row)})`,
      );
      const divTile = getHex(state.hexes, div.col, div.row);
      assert.ok(
        divTile !== undefined && isPassableTerrain(divTile.terrain),
        `${label}: division ${div.id} on impassable/sea tile (${String(div.col)},${String(div.row)})`,
      );
      assert.equal(
        divTile.owner,
        div.side,
        `${label}: division ${div.id} (${div.side}) rests on '${divTile.owner}'-owned tile (${String(div.col)},${String(div.row)})`,
      );

      const dKey = hexKey(div.col, div.row);
      const existingDivSide = sideOccupancy.get(dKey);
      assert.ok(
        existingDivSide === undefined || existingDivSide === div.side,
        `${label}: mixed-side hex at ${dKey} involving division ${div.id}`,
      );
      sideOccupancy.set(dKey, div.side);

      const divStack = (divCounts.get(dKey) ?? 0) + 1;
      assert.ok(
        divStack <= MAX_DIVISIONS_PER_HEX,
        `${label}: division stacking cap exceeded (${String(divStack)}) at ${dKey}`,
      );
      divCounts.set(dKey, divStack);
    }
  }

  // 3-bucket Allied Air conservation invariant
  const attachedWings = state.corps
    .filter((c) => c.side === 'allies')
    .reduce((sum, c) => sum + c.attachedAirWings, 0);
  const missionWings = state.activeAirMissions.reduce((sum, m) => sum + m.wingsCommitted, 0);
  assert.equal(
    attachedWings + missionWings + state.airStrategicBombingWings,
    state.airWingsTotal,
    `${label}: 3-bucket Allied air sum violated (${String(attachedWings)} + ${String(missionWings)} + ${String(state.airStrategicBombingWings)} !== ${String(state.airWingsTotal)})`,
  );

  // Zero illegal Axis teleportation in emitted OB West movement events
  for (const ev of events) {
    if (
      (ev.type === 'DIVISION_MOVED' || ev.type === 'CORPS_HQ_MOVED') &&
      ev.payload.side === 'axis'
    ) {
      const from = ev.payload.from as HexCoord;
      const to = ev.payload.to as HexCoord;
      const cost = ev.payload.cost as number;
      assert.equal(
        typeof cost === 'number' && Number.isFinite(cost) && cost > 0,
        true,
        `${label}: Axis move emitted invalid cost (${String(cost)})`,
      );
      const dist = hexDistance(from, to);
      assert.ok(
        dist >= 1 && dist <= 10,
        `${label}: illegal Axis move distance ${String(dist)} from (${String(from.col)},${String(from.row)}) to (${String(to.col)},${String(to.row)})`,
      );
      assert.equal(isInBounds(to.col, to.row), true, `${label}: Axis move target out of bounds`);
      const destTile = getHex(state.hexes, to.col, to.row);
      assert.ok(
        destTile !== undefined && isPassableTerrain(destTile.terrain),
        `${label}: Axis moved onto impassable/sea hex (${String(to.col)},${String(to.row)})`,
      );
    }
  }

  // Hidden-Trust firewall
  assertPublicTrustFirewall(state, label, fullPublicJsonCheck);
}

function assertTerminalScoring(state: CampaignState, label: string): void {
  assert.equal(
    TERMINAL_OUTCOMES.has(state.outcome.status),
    true,
    `${label}: expected valid terminal status, got '${state.outcome.status}'`,
  );

  const computedVP = computeAlliedVictoryPoints(state);
  assert.equal(
    state.outcome.finalVP,
    computedVP,
    `${label}: outcome.finalVP (${String(state.outcome.finalVP)}) must match computeAlliedVictoryPoints (${String(computedVP)})`,
  );
  assertFiniteRange(computedVP, 0, 100, 'finalVP', label);

  if (state.turn > state.maxTurns) {
    assert.equal(state.dateISO, VE_DAY_ISO, `${label}: VE Day terminal run must end on ${VE_DAY_ISO}`);
    const expectedVeStatus: VictoryStatus =
      computedVP >= 75
        ? 'decisive_victory'
        : computedVP >= 55
          ? 'operational_victory'
          : computedVP >= 40
            ? 'draw'
            : 'strategic_defeat';
    assert.equal(
      state.outcome.status,
      expectedVeStatus,
      `${label}: VE Day VP (${String(computedVP)}) must map to '${expectedVeStatus}', got '${state.outcome.status}'`,
    );
  }
}

// ---------------------------------------------------------------------------
// Realistic Allied Operational Pressure Driver (Strictly Legal Public API)
// ---------------------------------------------------------------------------

function chooseAlliedCorpsObjective(
  state: CampaignState,
  variant: SoakVariantSpec,
  corps: Corps,
): HexCoord {
  const parisOwned = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row)?.owner === 'allies';
  const antwerpOwned = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row)?.owner === 'allies';
  const cologneOwned = getHex(state.hexes, COLOGNE_HEX.col, COLOGNE_HEX.row)?.owner === 'allies';

  if (variant.offensiveStyle === 'rhine_spearhead') {
    if (!antwerpOwned && (variant.landingSite === 'flanders' || variant.landingSite === 'pas_de_calais' || corps.armyGroup === 'ag_21uk')) {
      return ANTWERP_HEX;
    }
    if (!parisOwned && variant.landingSite === 'normandy') {
      return PARIS_HEX;
    }
    if (!cologneOwned) {
      return COLOGNE_HEX;
    }
    return RUHR_HEX;
  }

  if (state.turn <= 20) {
    if (corps.armyGroup === 'ag_6us') {
      return METZ_HEX;
    }
    if (
      variant.landingSite === 'flanders' ||
      variant.landingSite === 'pas_de_calais' ||
      corps.armyGroup === 'ag_21uk'
    ) {
      return antwerpOwned ? BRUSSELS_HEX : ANTWERP_HEX;
    }
    return parisOwned ? ANTWERP_HEX : PARIS_HEX;
  }

  if (state.turn <= 29) {
    return corps.armyGroup === 'ag_6us' ? METZ_HEX : BASTOGNE_HEX;
  }

  return corps.armyGroup === 'ag_21uk' ? RUHR_HEX : COLOGNE_HEX;
}

function executeRealisticAlliedTurn(
  initialState: CampaignState,
  variant: SoakVariantSpec,
): { readonly state: CampaignState; readonly events: readonly GameEvent[]; readonly stateHash: string } {
  let state = initialState;

  const tryApply = (order: OrderPacket): boolean => {
    const res = applyOrder(state, order);
    if (res.ok) {
      state = res.state;
    }
    return res.ok;
  };

  // Phase 1: BRIEFING — resolve any actionable teleprinter dispatches deterministically
  if (state.phase === 'BRIEFING') {
    const actionable = state.dispatches.filter(
      (d) => d.requiresReply && !d.resolved && d.turnReceived === state.turn,
    );
    for (const msg of actionable) {
      const choice = msg.options?.[0];
      assert.ok(choice !== undefined, `Dispatch ${msg.instanceId} missing reply options`);
      const replied = tryApply({
        type: 'REPLY_DISPATCH',
        side: 'allies',
        instanceId: msg.instanceId,
        optionId: choice.id,
      });
      assert.equal(replied, true, `Failed to resolve dispatch ${msg.instanceId}`);
      if (state.outcome.status !== 'in_progress') {
        return { state, events: [], stateHash: computeStateHash(state) };
      }
    }
    assert.equal(tryApply({ type: 'ADVANCE_PHASE', side: 'allies' }), true);
  }

  // Phase 2: COMMAND_LOGISTICS — Red Ball mix, bombing target, requisitions, CAS, visits
  if (state.phase === 'COMMAND_LOGISTICS') {
    if (state.turn === 1) {
      tryApply({
        type: 'SET_SHIPPING_MIX',
        side: 'allies',
        mix: { fuelAmmo: 60, winterGear: 20, civilianRelief: 20 },
      });
      tryApply({
        type: 'SET_STRATEGIC_BOMBING_TARGET',
        side: 'allies',
        target: variant.strategicBombingTarget,
      });
      tryApply({
        type: 'SELECT_REQUISITION',
        side: 'allies',
        requisitionId: 'rhino_cutters',
      });
    } else if (state.turn === 16) {
      tryApply({
        type: 'SET_SHIPPING_MIX',
        side: 'allies',
        mix: { fuelAmmo: 50, winterGear: 30, civilianRelief: 20 },
      });
      if (
        state.hqPolicies.activeRequisitionId === null &&
        !state.hqPolicies.unlockedRequisitions.includes('bailey_bridges')
      ) {
        tryApply({
          type: 'SELECT_REQUISITION',
          side: 'allies',
          requisitionId: 'bailey_bridges',
        });
      }
    }

    // Attach 1 CAS wing to a frontline Corps when pool allows
    if (state.turn === 2 || state.turn === 12) {
      const lead = state.corps.find(
        (c) => c.side === 'allies' && c.divisions.some(isActiveDivision) && c.attachedAirWings === 0,
      );
      if (lead !== undefined && state.airStrategicBombingWings >= 2) {
        tryApply({
          type: 'ASSIGN_AIR',
          side: 'allies',
          corpsId: lead.id,
          wings: 1,
        });
      }
    }

    // Periodic Bucket 2 Strategic Air Mission (Deep Recon) to exercise 3-bucket air transitions
    if (state.turn === 10 || state.turn === 24 || state.turn === state.maxTurns) {
      if (state.airStrategicBombingWings >= 2) {
        tryApply({
          type: 'ASSIGN_STRATEGIC_AIR_MISSION',
          side: 'allies',
          missionType: 'deep_recon',
          targetCol: BASTOGNE_HEX.col,
          targetRow: BASTOGNE_HEX.row,
          wings: 1,
        });
      }
    }

    // Periodic Commander's Flight to Washington to maintain coalition alignment
    if (state.turn % 7 === 0 && !state.commanderVisitUsedThisTurn) {
      tryApply({
        type: 'COMMANDER_VISIT',
        side: 'allies',
        target: { kind: 'rear_hq', stakeholder: 'washington' },
      });
    }

    assert.equal(tryApply({ type: 'ADVANCE_PHASE', side: 'allies' }), true);
  }

  // Phase 3: OPERATIONAL — Standing Corps Orders toward theater objectives + converging attacks
  if (state.phase === 'OPERATIONAL') {
    const isSpearhead = variant.offensiveStyle === 'rhine_spearhead';
    const winterConsolidation = !isSpearhead && state.turn >= 22 && state.turn <= 28;
    const shouldRefreshStandingOrders = isSpearhead
      ? state.turn === 1 || state.turn % 3 === 0
      : state.turn === 1 ||
        state.turn === 7 ||
        state.turn === 13 ||
        state.turn === 22 ||
        state.turn === 30 ||
        state.turn === 38;

    if (shouldRefreshStandingOrders) {
      const alliedCorps = state.corps.filter(
        (c) => c.side === 'allies' && c.divisions.some(isActiveDivision),
      );
      const maxSpearheads = winterConsolidation
        ? 0
        : isSpearhead
          ? alliedCorps.length
          : state.turn <= 20
            ? 2
            : 2;
      const spearheadIds = new Set(
        [...alliedCorps]
          .sort(
            (a, b) =>
              hexDistance(a, chooseAlliedCorpsObjective(state, variant, a)) -
                hexDistance(b, chooseAlliedCorpsObjective(state, variant, b)) ||
              a.id.localeCompare(b.id),
          )
          .slice(0, maxSpearheads)
          .map((c) => c.id),
      );

      for (const corps of alliedCorps) {
        const target = chooseAlliedCorpsObjective(state, variant, corps);
        if (spearheadIds.has(corps.id)) {
          tryApply({
            type: 'SET_CORPS_STANDING_ORDER',
            side: 'allies',
            corpsId: corps.id,
            standingOrder: 'advance_to_hex',
            target,
          });
          if (
            state.fuelPool >= (isSpearhead ? 30 : 40) &&
            corps.posture !== 'assault' &&
            (isSpearhead || state.turn <= 15 || state.turn >= 30)
          ) {
            tryApply({
              type: 'SET_POSTURE',
              side: 'allies',
              corpsId: corps.id,
              posture: 'assault',
            });
          } else if (state.fuelPool < 25 && corps.posture === 'assault') {
            tryApply({
              type: 'SET_POSTURE',
              side: 'allies',
              corpsId: corps.id,
              posture: 'standard',
            });
          }
        } else {
          if (corps.standingOrder !== 'manual') {
            tryApply({
              type: 'SET_CORPS_STANDING_ORDER',
              side: 'allies',
              corpsId: corps.id,
              standingOrder: 'manual',
            });
          }
          if (corps.posture === 'assault') {
            tryApply({
              type: 'SET_POSTURE',
              side: 'allies',
              corpsId: corps.id,
              posture: 'standard',
            });
          }
        }
      }
    }

    // Queue favorable converging attacks (aggressive spearhead pushes straight into Germany)
    if (!winterConsolidation) {
      const axisHexMap = new Map<string, HexCoord>();
      for (const c of state.corps) {
        if (c.side !== 'axis') continue;
        for (const d of c.divisions) {
          if (!isActiveDivision(d)) continue;
          const tile = getHex(state.hexes, d.col, d.row);
          if (!isSpearhead && state.turn < 31 && (tile?.isEastOfRhine === true || d.col >= 23)) {
            continue;
          }
          axisHexMap.set(hexKey(d.col, d.row), { col: d.col, row: d.row });
        }
      }

      const sortedAxisTargets = [...axisHexMap.values()].sort(
        (a, b) => a.row - b.row || a.col - b.col,
      );
      const committedDivs = new Set<string>();
      const maxAttacks = isSpearhead ? 4 : 2;
      const minOdds = isSpearhead ? 1.1 : 1.2;
      let attacksQueued = 0;

      for (const targetCoord of sortedAxisTargets) {
        if (attacksQueued >= maxAttacks) break;
        const adjIds: string[] = [];
        for (const c of state.corps) {
          if (c.side !== 'allies' || c.posture === 'hold' || c.posture === 'refit') continue;
          for (const d of c.divisions) {
            if (
              isActiveDivision(d) &&
              !d.hasAttacked &&
              !committedDivs.has(d.id) &&
              hexDistance(d, targetCoord) === 1
            ) {
              adjIds.push(d.id);
            }
          }
        }
        if (adjIds.length === 0) continue;
        adjIds.sort();

        const preview = previewCombatOdds(state, adjIds, targetCoord);
        if (preview.expectedOdds >= minOdds) {
          const queued = tryApply({
            type: 'ATTACK_HEX',
            side: 'allies',
            attackerDivisionIds: adjIds,
            targetCol: targetCoord.col,
            targetRow: targetCoord.row,
          });
          if (queued) {
            for (const id of adjIds) committedDivs.add(id);
            attacksQueued += 1;
          }
        }
      }
    }

    // Execute live default endTurn -> uses live M4 runObWestAi (NOT defaultM1AxisAiRunner)
    const endRes = endTurn(state);
    return { state: endRes.state, events: endRes.events, stateHash: endRes.stateHash };
  }

  return { state, events: [], stateHash: computeStateHash(state) };
}

function capturePanzerPositions(state: CampaignState): ReadonlyMap<string, HexCoord> {
  const snapshot = new Map<string, HexCoord>();
  for (const corps of state.corps) {
    if (corps.side !== 'axis') continue;
    if (PANZER_CORPS_IDS.has(corps.id)) {
      snapshot.set(`hq:${corps.id}`, { col: corps.col, row: corps.row });
    }
    for (const div of corps.divisions) {
      if (isActiveDivision(div) && isArmoredClass(div.type)) {
        snapshot.set(`div:${div.id}`, { col: div.col, row: div.row });
      }
    }
  }
  return snapshot;
}

// ---------------------------------------------------------------------------
// Suite 1: Official Milestone 4 Gate — 8-Variant Full-Campaign OB West Soak
// ---------------------------------------------------------------------------

describe('Milestone 4 Gate — 8-Variant Full-Campaign Headless OB West AI Soak', () => {
  it('completes full 48/46-turn headless campaigns across all 8 Turn-0 variants with live runObWestAi, zero crashes/NaN/leaks, verified scoring, and all 4 doctrines active', (t) => {
    const summaries: SoakVariantSummary[] = [];
    const globalDoctrines = new Set<AxisDoctrine>();
    let totalAxisCounterattacks = 0;
    let jun6Full48Completed = 0;
    let jun19Full46Completed = 0;

    for (const variant of ALL_EIGHT_VARIANTS) {
      const startMs = performance.now();
      const plan: OverlordPlan = {
        landingSite: variant.landingSite,
        commitDragoon: variant.commitDragoon,
        launchDate: variant.launchDate,
      };
      let state = createCampaignState(
        plan,
        HISTORICAL_DEFAULT_STAFF,
        `M4-SOAK-GATE-${variant.label}`,
      );

      assertEveryTurnInvariants(state, [], `${variant.label}:t1-init`, true);

      const lxiiInit = state.corps.find((c) => c.id === 'corps_lxii_de');
      const lxiiStartRow = lxiiInit?.row ?? 31;
      let lxiiMinRow = lxiiStartRow;

      const doctrinesSeen = new Set<AxisDoctrine>([state.axisInternal.doctrine]);
      globalDoctrines.add(state.axisInternal.doctrine);

      let turnsExecuted = 0;
      let axisDivMoves = 0;
      let axisHqMoves = 0;
      let axisCounterattacks = 0;
      let luftwaffeShields = 0;
      let scheldtHeldInWestwall = false;

      const expectedMaxTurns = variant.launchDate === '1944-06-06' ? 48 : 46;
      assert.equal(state.maxTurns, expectedMaxTurns, `${variant.label}: unexpected maxTurns`);

      while (state.outcome.status === 'in_progress' && turnsExecuted < expectedMaxTurns + 2) {
        const preTurn = state.turn;
        const wasPanzerLocked = state.axisInternal.panzerSurpriseLockTurns > 0;
        const lockedPanzerIds = wasPanzerLocked ? capturePanzerPositions(state) : null;

        const turnRes = executeRealisticAlliedTurn(state, variant);
        state = turnRes.state;
        turnsExecuted += 1;

        assert.equal(
          turnRes.stateHash,
          computeStateHash(state),
          `${variant.label}:t${String(preTurn)} stateHash mismatch`,
        );

        // Verify obWestExploitBonus resets to 0 after every Step 4 OB West tick
        if (turnRes.events.some((e) => e.type === 'TURN_COMPLETED')) {
          assert.equal(
            state.hiddenRelationships.obWestExploitBonus,
            0,
            `${variant.label}:t${String(preTurn)} obWestExploitBonus failed to reset to 0`,
          );
        }

        // Verify strict panzerSurpriseLockTurns compliance on Jun 6 Turn 1
        if (wasPanzerLocked && lockedPanzerIds !== null) {
          for (const ev of turnRes.events) {
            if (ev.phase !== 'AI_AND_ADVANCE') continue;
            if (ev.type === 'CORPS_HQ_MOVED' && ev.payload.side === 'axis') {
              const corpsId = ev.payload.corpsId as string;
              assert.equal(
                PANZER_CORPS_IDS.has(corpsId),
                false,
                `${variant.label}: locked Panzer HQ ${corpsId} illegally moved on Turn ${String(preTurn)}`,
              );
            }
            if (ev.type === 'DIVISION_MOVED' && ev.payload.side === 'axis') {
              const divId = ev.payload.divisionId as string;
              assert.equal(
                lockedPanzerIds.has(`div:${divId}`),
                false,
                `${variant.label}: locked armored division ${divId} illegally moved on Turn ${String(preTurn)}`,
              );
            }
            if (ev.type === 'COMBAT_RESOLVED') {
              const attackerIds = ev.payload.attackerIds as readonly string[];
              for (const aid of attackerIds) {
                assert.equal(
                  lockedPanzerIds.has(`div:${aid}`),
                  false,
                  `${variant.label}: locked armored division ${aid} illegally attacked on Turn ${String(preTurn)}`,
                );
              }
            }
          }
          assert.equal(
            state.axisInternal.panzerSurpriseLockTurns,
            0,
            `${variant.label}: panzerSurpriseLockTurns should decrement 1 -> 0 after Turn 1`,
          );
        }

        const isSampledOrTerminal =
          turnsExecuted === 1 ||
          turnsExecuted % 8 === 0 ||
          state.outcome.status !== 'in_progress';
        assertEveryTurnInvariants(
          state,
          turnRes.events,
          `${variant.label}:t${String(state.turn)}`,
          isSampledOrTerminal,
        );

        doctrinesSeen.add(state.axisInternal.doctrine);
        globalDoctrines.add(state.axisInternal.doctrine);

        const lxiiNow = state.corps.find((c) => c.id === 'corps_lxii_de');
        if (lxiiNow !== undefined && lxiiNow.row < lxiiMinRow) {
          lxiiMinRow = lxiiNow.row;
        }
        if (state.axisInternal.doctrine === 'westwall_defense') {
          const s0 = getHex(state.hexes, SCHELDT_ESTUARY_HEXES[0].col, SCHELDT_ESTUARY_HEXES[0].row);
          const s1 = getHex(state.hexes, SCHELDT_ESTUARY_HEXES[1].col, SCHELDT_ESTUARY_HEXES[1].row);
          if (s0?.owner === 'axis' || s1?.owner === 'axis') {
            scheldtHeldInWestwall = true;
          }
        }

        for (const ev of turnRes.events) {
          if (ev.phase !== 'AI_AND_ADVANCE') continue;
          if (ev.type === 'DIVISION_MOVED' && ev.payload.side === 'axis') {
            axisDivMoves += 1;
          } else if (ev.type === 'CORPS_HQ_MOVED' && ev.payload.side === 'axis') {
            axisHqMoves += 1;
          } else if (ev.type === 'COMBAT_RESOLVED') {
            axisCounterattacks += 1;
          } else if (ev.type === 'LUFTWAFFE_SHIELD_APPLIED') {
            luftwaffeShields += 1;
          }
        }
      }

      // Terminal campaign scoring & VE Day timeline verification
      assertTerminalScoring(state, variant.label);
      if (variant.launchDate === '1944-06-06' && turnsExecuted === 48) {
        jun6Full48Completed += 1;
      }
      if (variant.launchDate === '1944-06-19' && turnsExecuted === 46) {
        jun19Full46Completed += 1;
      }

      // Per-variant live OB West AI activity assertions
      assert.ok(axisDivMoves > 0, `${variant.label}: OB West divisions must maneuver across turns`);
      assert.ok(axisHqMoves > 0, `${variant.label}: OB West Corps HQs must maneuver across turns`);
      assert.ok(luftwaffeShields > 0, `${variant.label}: OB West must deploy Luftwaffe shields`);
      assert.ok(
        doctrinesSeen.size >= 2,
        `${variant.label}: OB West must execute doctrine transitions (saw only ${[...doctrinesSeen].join(', ')})`,
      );
      assert.equal(
        scheldtHeldInWestwall,
        true,
        `${variant.label}: OB West should actively contest/garrison Scheldt estuary during westwall_defense`,
      );
      if (variant.commitDragoon) {
        assert.ok(
          lxiiMinRow < lxiiStartRow,
          `${variant.label}: Army Group G (LXII Corps) must withdraw north up the Rhone on Dragoon (start row ${String(lxiiStartRow)}, min row ${String(lxiiMinRow)})`,
        );
      }

      totalAxisCounterattacks += axisCounterattacks;
      const summary: SoakVariantSummary = {
        label: variant.label,
        launchDate: variant.launchDate,
        maxTurns: expectedMaxTurns,
        turnsExecuted,
        finalTurn: state.turn,
        finalDoctrine: state.axisInternal.doctrine,
        doctrinesSeen: [...doctrinesSeen],
        finalVP: state.outcome.finalVP,
        outcomeStatus: state.outcome.status,
        axisDivMoves,
        axisHqMoves,
        axisCounterattacks,
        luftwaffeShields,
        lxiiStartRow,
        lxiiMinRow,
        scheldtHeldInWestwall,
        durationMs: Math.round(performance.now() - startMs),
      };
      summaries.push(summary);
      t.diagnostic(
        `SOAK ${summary.label} | turns=${String(summary.turnsExecuted)}/${String(summary.maxTurns)} (finalT=${String(summary.finalTurn)}) | doc=${summary.finalDoctrine} [${summary.doctrinesSeen.join(',')}] | VP=${String(summary.finalVP)} | outcome=${summary.outcomeStatus} | axMv=${String(summary.axisDivMoves)} axHq=${String(summary.axisHqMoves)} axAtk=${String(summary.axisCounterattacks)} shld=${String(summary.luftwaffeShields)} | ${String(summary.durationMs)}ms`,
      );
    }

    // Theater-wide assertions across all 8 Turn-0 variants
    assert.equal(summaries.length, 8, 'Expected all 8 Turn-0 variants to complete');
    assert.ok(jun6Full48Completed >= 1, 'Expected at least one full 48-turn Jun 6 VE Day run');
    assert.ok(jun19Full46Completed >= 1, 'Expected at least one full 46-turn Jun 19 VE Day run');
    assert.ok(
      totalAxisCounterattacks > 0,
      'OB West must execute real coordinated counterattacks across the 8-variant soak',
    );
    for (const expectedDoctrine of [
      'mobile_delay',
      'westwall_defense',
      'winter_counterstroke',
      'collapse',
    ] as const) {
      assert.equal(
        globalDoctrines.has(expectedDoctrine),
        true,
        `Expected OB West doctrine '${expectedDoctrine}' to occur live across the 8-variant soak (saw: ${[...globalDoctrines].join(', ')})`,
      );
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 2: Bit-Exact Multi-Variant Replay Determinism (Live runObWestAi)
// ---------------------------------------------------------------------------

describe('Milestone 4 Gate — Bit-Exact 8-Variant Replay Determinism (Live OB West AI)', () => {
  it('produces bit-identical computeStateHash across two identical multi-turn runs for all 8 variants and diverges cleanly on different seeds', () => {
    const runEightVariantFingerprint = (seedPrefix: string): readonly string[] => {
      const hashes: string[] = [];
      for (const variant of ALL_EIGHT_VARIANTS) {
        let state = createCampaignState(
          {
            landingSite: variant.landingSite,
            commitDragoon: variant.commitDragoon,
            launchDate: variant.launchDate,
          },
          HISTORICAL_DEFAULT_STAFF,
          `${seedPrefix}-${variant.label}`,
        );
        const turn1Hash = computeStateHash(state);
        for (let step = 0; step < 2 && state.outcome.status === 'in_progress'; step += 1) {
          const res = executeRealisticAlliedTurn(state, variant);
          state = res.state;
        }
        hashes.push(`${variant.label}:${turn1Hash}:${computeStateHash(state)}`);
      }
      return hashes;
    };

    const runA = runEightVariantFingerprint('M4-DET-SEED-A');
    const runB = runEightVariantFingerprint('M4-DET-SEED-A');
    const runC = runEightVariantFingerprint('M4-DET-SEED-B');

    assert.deepEqual(
      runA,
      runB,
      'Identical seeds & orders across all 8 variants must produce bit-identical stateHashes with live runObWestAi',
    );
    for (let i = 0; i < runA.length; i += 1) {
      assert.notEqual(
        runA[i],
        runC[i],
        `Variant ${String(i)} must diverge cleanly on a different seed`,
      );
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 3: End-to-End OB West Operational Contracts (Bodenplatte, Blackout, Remagen)
// ---------------------------------------------------------------------------

describe('Milestone 4 Gate — Live End-to-End OB West Operational Contracts', () => {
  it('fires one-time Operation Bodenplatte via live endTurn during winter_counterstroke, cuts Allied air sorties for 2 turns, and never re-triggers', () => {
    let state = createCampaignState(
      { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-19' },
      HISTORICAL_DEFAULT_STAFF,
      'M4-BODENPLATTE-E2E',
    );

    // Keep Paris Allied & shift I SS Panzer east of Paris so campaign is in late-autumn winter window
    const parisTile = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    assert.ok(parisTile !== undefined);
    parisTile.owner = 'allies';
    const iss = state.corps.find((c) => c.id === 'corps_iss_pz');
    assert.ok(iss !== undefined);
    iss.col = 23;
    iss.row = 12;
    for (const d of iss.divisions) {
      d.col = 23;
      d.row = 12;
    }

    state.turn = 24;
    state.dateISO = '1944-11-27';
    state.weather = 'overcast';
    state.axisInternal.fuelPool = 70;
    state.axisInternal.luftwaffeReadiness = 78;
    state.hiddenRelationships.obWestExploitBonus = 0.15;

    const adv1 = applyOrder(state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv1.ok, true, adv1.error);
    const adv2 = applyOrder(adv1.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv2.ok, true, adv2.error);

    const t25 = endTurn(adv2.state);
    assertEveryTurnInvariants(t25.state, t25.events, 'bodenplatte-t25', true);
    assert.equal(t25.state.axisInternal.doctrine, 'winter_counterstroke');
    assert.equal(t25.state.axisInternal.bodenplatteTriggered, true);
    assert.equal(t25.state.axisInternal.luftwaffeReadiness, 0);
    assert.equal(t25.state.bodenplatteTurnsRemaining, 2);
    assert.equal(t25.state.hiddenRelationships.obWestExploitBonus, 0);
    assert.equal(
      t25.events.some((e) => e.type === 'BODENPLATTE_TRIGGERED'),
      true,
    );
    assert.equal(
      t25.state.dispatches.some((d) => d.id === 'bodenplatte_strike'),
      true,
    );

    // Step two more turns: Bodenplatte counts down 2 -> 1 -> 0 and NEVER re-triggers
    let cur = t25.state;
    cur.axisInternal.luftwaffeReadiness = 90;
    const adv3 = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv3.ok, true);
    const adv4 = applyOrder(adv3.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv4.ok, true);
    const t26 = endTurn(adv4.state);
    assertEveryTurnInvariants(t26.state, t26.events, 'bodenplatte-t26', true);
    assert.equal(t26.state.bodenplatteTurnsRemaining, 1);
    assert.equal(
      t26.events.some((e) => e.type === 'BODENPLATTE_TRIGGERED'),
      false,
      'Operation Bodenplatte must trigger at most once per campaign',
    );

    const adv5 = applyOrder(t26.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv5.ok, true);
    const adv6 = applyOrder(adv5.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv6.ok, true);
    const t27 = endTurn(adv6.state);
    assertEveryTurnInvariants(t27.state, t27.events, 'bodenplatte-t27', true);
    assert.equal(t27.state.bodenplatteTurnsRemaining, 0);
  });

  it('never triggers Allied Remagen bridge check from OB West movement or counterattacks across the Rhine', () => {
    const state = createCampaignState(
      { landingSite: 'normandy', commitDragoon: false, launchDate: '1944-06-19' },
      HISTORICAL_DEFAULT_STAFF,
      'M4-NO-AXIS-REMAGEN',
    );
    state.weather = 'overcast';
    state.axisInternal.fuelPool = 80;
    state.remagenChecked = false;

    // Position Cologne (24,11, west bank) with a weak low_fuel Allied unit and Axis Panzer east of Rhine at (25,11)
    const cologne = getHex(state.hexes, COLOGNE_HEX.col, COLOGNE_HEX.row);
    const eastBank = getHex(state.hexes, 25, 11);
    assert.ok(cologne !== undefined && eastBank !== undefined);
    cologne.owner = 'allies';
    eastBank.owner = 'axis';

    const alliedCorps = state.corps.find((c) => c.id === 'corps_vii_us');
    const axisCorps = state.corps.find((c) => c.id === 'corps_iss_pz');
    assert.ok(alliedCorps !== undefined && axisCorps !== undefined);

    const weakAllied = alliedCorps.divisions[0];
    assert.ok(weakAllied !== undefined);
    weakAllied.col = COLOGNE_HEX.col;
    weakAllied.row = COLOGNE_HEX.row;
    weakAllied.strength = 35;
    weakAllied.supplyStatus = 'low_fuel';

    axisCorps.col = 25;
    axisCorps.row = 11;
    const pz0 = axisCorps.divisions[0];
    const pz1 = axisCorps.divisions[1];
    assert.ok(pz0 !== undefined && pz1 !== undefined);
    pz0.col = 25;
    pz0.row = 11;
    pz1.col = 25;
    pz1.row = 10;
    const eastNorth = getHex(state.hexes, 25, 10);
    if (eastNorth !== undefined) eastNorth.owner = 'axis';

    const adv1 = applyOrder(state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv1.ok, true);
    const adv2 = applyOrder(adv1.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv2.ok, true);

    const res = endTurn(adv2.state);
    assertEveryTurnInvariants(res.state, res.events, 'axis-rhine-no-remagen', true);
    assert.equal(
      res.state.remagenChecked,
      false,
      'OB West movement/counterattack across Rhine must NEVER consume Allied Remagen bridge check',
    );
    assert.equal(
      res.events.some(
        (e) => e.type === 'REMAGEN_BRIDGE_INTACT' || e.type === 'REMAGEN_BRIDGE_BLOWN',
      ),
      false,
    );
  });
});

import assert from 'node:assert/strict';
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
  SCHEMA_VERSION,
} from '../types.ts';
import type {
  CampaignDataPack,
  CampaignState,
  Corps,
  HexCoord,
  HexTile,
  LandingSite,
  LaunchDate,
  OrderPacket,
  OverlordPlan,
  Side,
} from '../types.ts';
import { computeStateHash } from '../rng.ts';
import {
  getActiveDivisionsAt,
  getHex,
  hexDistance,
  hexKey,
  isActiveDivision,
  isInBounds,
  isPassableTerrain,
} from '../hexMath.ts';
import {
  applyOrder,
  applyOrders,
  buildDefaultCampaignDataPack,
  createCampaignState,
  deserializeSave,
  endTurn,
  evaluateVictoryConditions,
  previewCombatOdds,
  serializeSave,
  stepTurn,
  toPublicCampaignView,
} from '../turnLoop.ts';

// ---------------------------------------------------------------------------
// Opaque-Box Invariant & Firewall Helpers
// ---------------------------------------------------------------------------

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

function assertAllNumbersFinite(value: unknown, pathLabel = 'state'): void {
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
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertAllNumbersFinite(v, `${pathLabel}.${k}`);
    }
  }
}

function assertZeroTrustLeaks(state: CampaignState, label: string): void {
  const publicView = toPublicCampaignView(state);
  assert.equal(
    'hiddenRelationships' in publicView,
    false,
    `${label}: hiddenRelationships key present on PublicCampaignView`,
  );
  assert.ok(
    Array.isArray(publicView.commandClimateCues) && publicView.commandClimateCues.length >= 1,
    `${label}: PublicCampaignView must contain qualitative commandClimateCues`,
  );

  const serialized = JSON.stringify(publicView);
  for (const forbidden of FORBIDDEN_TRUST_KEYS) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `${label}: PublicCampaignView JSON leaked internal key '${forbidden}'`,
    );
  }

  for (const cue of publicView.commandClimateCues) {
    assert.equal(/\d/.test(cue), false, `${label}: digit leaked inside commandClimateCue '${cue}'`);
  }

  const playerText: string[] = [
    ...publicView.battleLog,
    publicView.outcome.reason,
    ...publicView.commandClimateCues,
    ...publicView.dispatches.flatMap((d) => [
      d.subject,
      d.body,
      ...(d.options?.flatMap((o) => [o.label, o.effectSummary]) ?? []),
    ]),
  ];
  for (const line of playerText) {
    assert.equal(
      NUMERIC_TRUST_LEAK_RE.test(line),
      false,
      `${label}: numeric Trust text leaked in player-facing prose '${line}'`,
    );
  }
}

function assertTurnInvariants(state: CampaignState, label: string): void {
  assert.equal(state.hexes.length, MAP_HEX_COUNT, `${label}: expected ${String(MAP_HEX_COUNT)} hexes`);
  assertAllNumbersFinite(state, label);

  const sideOccupancy = new Map<string, Side>();
  const hqCounts = new Map<string, number>();
  const divCounts = new Map<string, number>();

  for (const corps of state.corps) {
    assert.ok(
      corps.divisions.length <= MAX_DIVISIONS_PER_CORPS,
      `${label}: ${corps.id} exceeds max divisions per corps (${String(corps.divisions.length)})`,
    );
    assert.equal(
      isInBounds(corps.col, corps.row),
      true,
      `${label}: Corps HQ ${corps.id} out of bounds (${String(corps.col)},${String(corps.row)})`,
    );

    const hqTile = getHex(state.hexes, corps.col, corps.row);
    assert.ok(
      hqTile !== undefined && isPassableTerrain(hqTile.terrain),
      `${label}: Corps HQ ${corps.id} on impassable/sea hex (${String(corps.col)},${String(corps.row)})`,
    );
    assert.equal(
      hqTile.owner,
      corps.side,
      `${label}: Corps HQ ${corps.id} (${corps.side}) sits on '${hqTile.owner}'-owned hex (${String(corps.col)},${String(corps.row)})`,
    );

    const hqCoordKey = hexKey(corps.col, corps.row);
    const existingHqSide = sideOccupancy.get(hqCoordKey);
    assert.ok(
      existingHqSide === undefined || existingHqSide === corps.side,
      `${label}: mixed-side hex at ${hqCoordKey} (${corps.id})`,
    );
    sideOccupancy.set(hqCoordKey, corps.side);

    const hqCount = (hqCounts.get(hqCoordKey) ?? 0) + 1;
    assert.ok(
      hqCount <= MAX_HQS_PER_HEX,
      `${label}: HQ stacking cap exceeded (${String(hqCount)}) at ${hqCoordKey}`,
    );
    hqCounts.set(hqCoordKey, hqCount);

    for (const div of corps.divisions) {
      assert.equal(div.corpsId, corps.id, `${label}: division ${div.id} corpsId mismatch`);
      assert.equal(div.side, corps.side, `${label}: division ${div.id} side mismatch`);
      if (!isActiveDivision(div)) continue;

      assert.equal(
        isInBounds(div.col, div.row),
        true,
        `${label}: division ${div.id} out of bounds (${String(div.col)},${String(div.row)})`,
      );
      const divTile = getHex(state.hexes, div.col, div.row);
      assert.ok(
        divTile !== undefined && isPassableTerrain(divTile.terrain),
        `${label}: division ${div.id} on impassable/sea hex (${String(div.col)},${String(div.row)})`,
      );
      assert.equal(
        divTile.owner,
        div.side,
        `${label}: division ${div.id} (${div.side}) sits on '${divTile.owner}'-owned hex (${String(div.col)},${String(div.row)})`,
      );

      const divCoordKey = hexKey(div.col, div.row);
      const existingDivSide = sideOccupancy.get(divCoordKey);
      assert.ok(
        existingDivSide === undefined || existingDivSide === div.side,
        `${label}: mixed-side hex at ${divCoordKey} (${div.id})`,
      );
      sideOccupancy.set(divCoordKey, div.side);

      const divCount = (divCounts.get(divCoordKey) ?? 0) + 1;
      assert.ok(
        divCount <= MAX_DIVISIONS_PER_HEX,
        `${label}: division stacking cap exceeded (${String(divCount)}) at ${divCoordKey}`,
      );
      divCounts.set(divCoordKey, divCount);
    }
  }

  // 3-bucket Allied Air conservation invariant
  const attached = state.corps
    .filter((c) => c.side === 'allies')
    .reduce((sum, c) => sum + c.attachedAirWings, 0);
  const missions = state.activeAirMissions.reduce((sum, m) => sum + m.wingsCommitted, 0);
  assert.equal(
    attached + missions + state.airStrategicBombingWings,
    state.airWingsTotal,
    `${label}: 3-bucket air invariant violated (attached=${String(attached)}, missions=${String(missions)}, strat=${String(state.airStrategicBombingWings)}, total=${String(state.airWingsTotal)})`,
  );

  // Strict zero-Trust-leak check on PublicCampaignView every turn
  assertZeroTrustLeaks(state, label);
}

/**
 * Builds an opaque-box CampaignDataPack variant where Paris (13,15) starts liberated
 * (and I SS Panzer HQ/17th SS shift 1 hex east to clear hex (14,15)), allowing
 * full 46/48-turn VE Day soak runs without hitting Dec 1944 Stalled Overlord early.
 */
function buildFullCampaignSoakPack(
  landingSite: LandingSite,
  launchDate: LaunchDate,
): CampaignDataPack {
  const base = buildDefaultCampaignDataPack(landingSite, launchDate);
  const baseHexes: HexTile[] = base.baseHexes.map((t) =>
    t.col === PARIS_HEX.col && t.row === PARIS_HEX.row ? { ...t, owner: 'allies' } : { ...t },
  );

  const shiftIssPz = (corpsList: readonly Corps[]): Corps[] =>
    corpsList.map((c) => {
      if (c.id !== 'corps_iss_pz') return c;
      return {
        ...c,
        col: 14,
        row: 15,
        divisions: c.divisions.map((d) =>
          d.col === PARIS_HEX.col && d.row === PARIS_HEX.row ? { ...d, col: 14, row: 15 } : d,
        ),
      };
    });

  const landingDeployments =
    base.landingDeployments !== undefined
      ? {
          normandy: {
            ...base.landingDeployments.normandy,
            axisTurn1Corps: shiftIssPz(base.landingDeployments.normandy.axisTurn1Corps),
          },
          pas_de_calais: {
            ...base.landingDeployments.pas_de_calais,
            axisTurn1Corps: shiftIssPz(base.landingDeployments.pas_de_calais.axisTurn1Corps),
          },
          brittany: {
            ...base.landingDeployments.brittany,
            axisTurn1Corps: shiftIssPz(base.landingDeployments.brittany.axisTurn1Corps),
          },
          flanders: {
            ...base.landingDeployments.flanders,
            axisTurn1Corps: shiftIssPz(base.landingDeployments.flanders.axisTurn1Corps),
          },
        }
      : undefined;

  return {
    ...base,
    baseHexes,
    axisTurn1Corps: shiftIssPz(base.axisTurn1Corps),
    ...(landingDeployments !== undefined ? { landingDeployments } : {}),
  };
}

/**
 * Generates and applies a deterministic, purely public-API sequence of orders for one Allied turn,
 * covering BRIEFING replies, COMMAND_LOGISTICS HQ policies/air/visits, and OPERATIONAL orders.
 */
function playDeterministicAlliedTurn(
  initialState: CampaignState,
  advanceTarget: HexCoord,
  dataPack?: CampaignDataPack,
): { readonly state: CampaignState; readonly stateHash: string; readonly ordersApplied: OrderPacket[] } {
  let state = initialState;
  const applied: OrderPacket[] = [];

  const tryApply = (order: OrderPacket): boolean => {
    const res = applyOrder(state, order, dataPack !== undefined ? { dataPack } : undefined);
    if (res.ok) {
      state = res.state;
      applied.push(order);
    }
    return res.ok;
  };

  // Phase 1: BRIEFING — reply to any actionable dispatches received this turn
  if (state.phase === 'BRIEFING') {
    const unresolved = state.dispatches.filter(
      (d) => d.requiresReply && !d.resolved && d.turnReceived === state.turn,
    );
    for (const msg of unresolved) {
      const firstOption = msg.options?.[0];
      assert.ok(firstOption !== undefined, `Dispatch ${msg.instanceId} missing options`);
      const ok = tryApply({
        type: 'REPLY_DISPATCH',
        side: 'allies',
        instanceId: msg.instanceId,
        optionId: firstOption.id,
      });
      assert.equal(ok, true, `Failed to reply to dispatch ${msg.instanceId}`);
      if (state.outcome.status !== 'in_progress') {
        return { state, stateHash: computeStateHash(state), ordersApplied: applied };
      }
    }
    assert.equal(tryApply({ type: 'ADVANCE_PHASE', side: 'allies' }), true);
  }

  // Phase 2: COMMAND_LOGISTICS — cycle shipping mix, requisitions, air buckets, press posture & flight
  if (state.phase === 'COMMAND_LOGISTICS') {
    if (state.turn === 1) {
      tryApply({
        type: 'SET_SHIPPING_MIX',
        side: 'allies',
        mix: { fuelAmmo: 60, winterGear: 30, civilianRelief: 10 },
      });
      tryApply({
        type: 'SELECT_REQUISITION',
        side: 'allies',
        requisitionId: 'rhino_cutters',
      });
    } else if (
      state.hqPolicies.activeRequisitionId === null &&
      !state.hqPolicies.unlockedRequisitions.includes('bailey_bridges')
    ) {
      tryApply({
        type: 'SELECT_REQUISITION',
        side: 'allies',
        requisitionId: 'bailey_bridges',
      });
    }

    // Issue Bucket 2 Strategic Air Mission periodically AND on the final turn (Turn maxTurns)
    if (state.turn % 6 === 1 || state.turn === state.maxTurns) {
      tryApply({
        type: 'ASSIGN_STRATEGIC_AIR_MISSION',
        side: 'allies',
        missionType: 'deep_recon',
        targetCol: advanceTarget.col,
        targetRow: advanceTarget.row,
        wings: 1,
      });
    }

    // Attach 1 tactical CAS wing to lead Allied Corps when pool allows
    const leadCorps = state.corps.find((c) => c.side === 'allies' && c.divisions.some(isActiveDivision));
    if (leadCorps !== undefined && state.airStrategicBombingWings >= 3 && leadCorps.attachedAirWings === 0) {
      tryApply({
        type: 'ASSIGN_AIR',
        side: 'allies',
        corpsId: leadCorps.id,
        wings: 1,
      });
    }

    // Periodic Commander's Flight to Washington to maintain coalition goodwill
    if (state.turn % 8 === 0 && !state.commanderVisitUsedThisTurn) {
      tryApply({
        type: 'COMMANDER_VISIT',
        side: 'allies',
        target: { kind: 'rear_hq', stakeholder: 'washington' },
      });
    }

    assert.equal(tryApply({ type: 'ADVANCE_PHASE', side: 'allies' }), true);
  }

  // Phase 3: OPERATIONAL — assign Standing Corps Orders & execute opportunistic favorable attacks
  if (state.phase === 'OPERATIONAL') {
    const manualAlliedCorps = state.corps
      .filter((c) => c.side === 'allies' && c.standingOrder === 'manual')
      .map((c) => c.id);
    for (const corpsId of manualAlliedCorps) {
      tryApply({
        type: 'SET_CORPS_STANDING_ORDER',
        side: 'allies',
        corpsId,
        standingOrder: 'advance_to_hex',
        target: advanceTarget,
      });
    }

    // Opportunistically queue up to 1 favorable converging attack per turn
    const axisOccupied = new Map<string, HexCoord>();
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (isActiveDivision(d)) {
          axisOccupied.set(hexKey(d.col, d.row), { col: d.col, row: d.row });
        }
      }
    }
    const sortedAxisHexes = [...axisOccupied.values()].sort(
      (a, b) => a.row - b.row || a.col - b.col,
    );

    for (const targetCoord of sortedAxisHexes) {
      const adjAlliedIds: string[] = [];
      for (const c of state.corps) {
        if (c.side !== 'allies' || c.posture === 'hold' || c.posture === 'refit') continue;
        for (const d of c.divisions) {
          if (isActiveDivision(d) && !d.hasAttacked && hexDistance(d, targetCoord) === 1) {
            adjAlliedIds.push(d.id);
          }
        }
      }
      if (adjAlliedIds.length === 0) continue;
      adjAlliedIds.sort();
      const preview = previewCombatOdds(state, adjAlliedIds, targetCoord);
      if (preview.expectedOdds >= 1.2) {
        const queued = tryApply({
          type: 'ATTACK_HEX',
          side: 'allies',
          attackerDivisionIds: adjAlliedIds,
          targetCol: targetCoord.col,
          targetRow: targetCoord.row,
        });
        if (queued) break;
      }
    }

    const endRes = endTurn(state, dataPack !== undefined ? { dataPack } : undefined);
    applied.push({ type: 'END_TURN', side: 'allies' });
    return { state: endRes.state, stateHash: endRes.stateHash, ordersApplied: applied };
  }

  return { state, stateHash: computeStateHash(state), ordersApplied: applied };
}

function advanceThroughBriefingAndLogistics(state: CampaignState): CampaignState {
  let cur = state;
  if (cur.phase === 'BRIEFING') {
    for (const msg of cur.dispatches) {
      if (msg.requiresReply && !msg.resolved && msg.turnReceived === cur.turn) {
        const firstOpt = msg.options?.[0];
        assert.ok(firstOpt !== undefined);
        const r = applyOrder(cur, {
          type: 'REPLY_DISPATCH',
          side: 'allies',
          instanceId: msg.instanceId,
          optionId: firstOpt.id,
        });
        assert.equal(r.ok, true, r.error);
        cur = r.state;
      }
    }
    const adv1 = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv1.ok, true, adv1.error);
    cur = adv1.state;
  }
  if (cur.phase === 'COMMAND_LOGISTICS') {
    const adv2 = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(adv2.ok, true, adv2.error);
    cur = adv2.state;
  }
  return cur;
}

// ---------------------------------------------------------------------------
// E2E Suite 1: Full-Campaign Multi-Variant Soak Runs & Zero-Trust Firewall
// ---------------------------------------------------------------------------

describe('E2E Suite 1: Full-Campaign Multi-Variant Soak Runs & Zero-Trust Firewall', () => {
  it('soaks all 4 Turn-0 variants to VE Day (Turn 48 / Turn 46) with zero throws, zero NaN/Infinity, valid stacking/ownership/air invariants, and zero Trust leaks on every turn', () => {
    const variants: readonly {
      readonly label: string;
      readonly plan: OverlordPlan;
      readonly target: HexCoord;
    }[] = [
      {
        label: 'normandy-jun6-dragoon-on',
        plan: { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-06' },
        target: PARIS_HEX,
      },
      {
        label: 'pas_de_calais-jun19-dragoon-off',
        plan: { landingSite: 'pas_de_calais', commitDragoon: false, launchDate: '1944-06-19' },
        target: ANTWERP_HEX,
      },
      {
        label: 'brittany-jun6-dragoon-on',
        plan: { landingSite: 'brittany', commitDragoon: true, launchDate: '1944-06-06' },
        target: PARIS_HEX,
      },
      {
        label: 'flanders-jun19-dragoon-off',
        plan: { landingSite: 'flanders', commitDragoon: false, launchDate: '1944-06-19' },
        target: ANTWERP_HEX,
      },
    ];

    for (const variant of variants) {
      const pack = buildFullCampaignSoakPack(variant.plan.landingSite, variant.plan.launchDate);
      let state = createCampaignState(
        {
          overlordPlan: variant.plan,
          staff: HISTORICAL_DEFAULT_STAFF,
          seed: `E2E-SOAK-${variant.label}`,
        },
        pack,
      );

      assertTurnInvariants(state, `${variant.label}:t1-init`);

      let turnsExecuted = 0;
      const expectedMaxTurns = variant.plan.launchDate === '1944-06-06' ? 48 : 46;

      while (state.outcome.status === 'in_progress' && turnsExecuted < expectedMaxTurns + 2) {
        const res = playDeterministicAlliedTurn(state, variant.target, pack);
        state = res.state;
        turnsExecuted += 1;
        assert.equal(res.stateHash, computeStateHash(state));
        assertTurnInvariants(state, `${variant.label}:t${String(state.turn)}`);
      }

      assert.notEqual(
        state.outcome.status,
        'in_progress',
        `${variant.label}: campaign did not terminate within max turns`,
      );
      assert.equal(
        turnsExecuted,
        expectedMaxTurns,
        `${variant.label}: expected full ${String(expectedMaxTurns)}-turn run to VE Day`,
      );
      assert.equal(state.dateISO, '1945-05-08', `${variant.label}: expected VE Day date`);
    }
  });

  it('soaks unmodified Turn-0 campaigns to natural terminal outcome with strict invariants on every turn', () => {
    const naturalPlans: readonly OverlordPlan[] = [
      { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-06' },
      { landingSite: 'flanders', commitDragoon: false, launchDate: '1944-06-19' },
    ];

    for (const plan of naturalPlans) {
      const pack = buildDefaultCampaignDataPack(plan.landingSite, plan.launchDate);
      let state = createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, `NATURAL-${plan.landingSite}`, pack);
      assertTurnInvariants(state, `natural-${plan.landingSite}:t1`);

      let guard = 0;
      while (state.outcome.status === 'in_progress' && guard < 50) {
        const target = plan.landingSite === 'flanders' ? ANTWERP_HEX : PARIS_HEX;
        const res = playDeterministicAlliedTurn(state, target, pack);
        state = res.state;
        guard += 1;
        assertTurnInvariants(state, `natural-${plan.landingSite}:t${String(state.turn)}`);
      }

      assert.notEqual(state.outcome.status, 'in_progress');
    }
  });
});

// ---------------------------------------------------------------------------
// E2E Suite 2: Bit-Exact Replay Determinism & Seed Divergence
// ---------------------------------------------------------------------------

describe('E2E Suite 2: Bit-Exact Determinism & Seed Divergence', () => {
  it('produces bit-identical computeStateHash at Turn 1, mid-campaign, and final turn for identical seed + orders, and diverges cleanly on a different seed', () => {
    const runScenario = (seed: string): { turn1: string; mid: string; final: string; finalTurn: number } => {
      const plan: OverlordPlan = {
        landingSite: 'normandy',
        commitDragoon: true,
        launchDate: '1944-06-19',
      };
      const pack = buildDefaultCampaignDataPack(plan.landingSite, plan.launchDate);
      let state = createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, seed, pack);
      const turn1 = computeStateHash(state);
      let mid = '';

      for (let t = 1; t <= 16 && state.outcome.status === 'in_progress'; t += 1) {
        const res = playDeterministicAlliedTurn(state, PARIS_HEX, pack);
        state = res.state;
        if (t === 8) {
          mid = res.stateHash;
        }
      }

      return {
        turn1,
        mid,
        final: computeStateHash(state),
        finalTurn: state.turn,
      };
    };

    const runA = runScenario('DETERMINISM-SEED-1944');
    const runB = runScenario('DETERMINISM-SEED-1944');
    const runC = runScenario('DETERMINISM-SEED-1945');

    assert.equal(runA.finalTurn, 17);
    assert.equal(runA.turn1, runB.turn1);
    assert.equal(runA.mid, runB.mid);
    assert.equal(runA.final, runB.final);

    assert.notEqual(runA.turn1, runC.turn1);
    assert.notEqual(runA.mid, runC.mid);
    assert.notEqual(runA.final, runC.final);
  });
});

// ---------------------------------------------------------------------------
// E2E Suite 3: Mid-Campaign Save Round-Trip & Adversarial Input Rejection
// ---------------------------------------------------------------------------

describe('E2E Suite 3: Mid-Campaign Save/Deserialize Round-Trip & Security', () => {
  it('round-trips mid-campaign serializeSave/deserializeSave and continues with bit-identical stateHash to an uninterrupted run', () => {
    const plan: OverlordPlan = {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-06',
    };
    const pack = buildDefaultCampaignDataPack(plan.landingSite, plan.launchDate);

    // Uninterrupted run: Turns 1..18, capturing save snapshot at Turn 8
    let uninterrupted = createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, 20260606, pack);
    let midSaveJson = '';
    let savedOrderCount = 0;
    const orderHistory: OrderPacket[] = [];
    const uninterruptedPostSaveHashes: string[] = [];

    for (let t = 1; t <= 18 && uninterrupted.outcome.status === 'in_progress'; t += 1) {
      const res = playDeterministicAlliedTurn(uninterrupted, PARIS_HEX, pack);
      uninterrupted = res.state;
      orderHistory.push(...res.ordersApplied);

      if (t === 8) {
        midSaveJson = serializeSave(uninterrupted, orderHistory);
        savedOrderCount = orderHistory.length;
      } else if (t > 8) {
        uninterruptedPostSaveHashes.push(res.stateHash);
      }
    }

    assert.ok(midSaveJson.length > 0, 'Expected mid-campaign save JSON at Turn 8');
    assert.ok(savedOrderCount > 0, 'Expected non-empty saved orderHistory at Turn 8');
    assert.ok(uninterruptedPostSaveHashes.length >= 10);

    // Resume from deserialized mid-campaign save and continue to Turn 18
    const loaded = deserializeSave(midSaveJson);
    assert.equal(loaded.schemaVersion, SCHEMA_VERSION);
    assert.equal(loaded.rngState, loaded.state.rngState);
    assert.equal(loaded.stateHash, computeStateHash(loaded.state));
    assert.equal(loaded.orderHistory?.length, savedOrderCount);

    let resumed = loaded.state;
    const resumedPostSaveHashes: string[] = [];
    for (let t = 9; t <= 18 && resumed.outcome.status === 'in_progress'; t += 1) {
      const res = playDeterministicAlliedTurn(resumed, PARIS_HEX, pack);
      resumed = res.state;
      resumedPostSaveHashes.push(res.stateHash);
    }

    assert.deepEqual(resumedPostSaveHashes, uninterruptedPostSaveHashes);
    assert.equal(computeStateHash(resumed), computeStateHash(uninterrupted));
  });

  it('rejects malformed JSON, wrong schemaVersion, tampered hashes, and prototype-pollution (__proto__/constructor) payloads safely', () => {
    const baseState = createCampaignState(
      { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-06' },
      HISTORICAL_DEFAULT_STAFF,
      9001,
    );
    const validOrders: readonly OrderPacket[] = [{ type: 'ADVANCE_PHASE', side: 'allies' }];
    const validJson = serializeSave(baseState, validOrders);

    // 1. Malformed & non-object JSON
    assert.throws(() => deserializeSave(''));
    assert.throws(() => deserializeSave('   '));
    assert.throws(() => deserializeSave('{unterminated'));
    assert.throws(() => deserializeSave('null'));
    assert.throws(() => deserializeSave('[]'));
    assert.throws(() => deserializeSave('12345'));

    // 2. Wrong schemaVersion & tampered stateHash
    const validObj = JSON.parse(validJson) as Record<string, unknown>;
    assert.throws(() => deserializeSave(JSON.stringify({ ...validObj, schemaVersion: 2 })));
    assert.throws(() => deserializeSave(JSON.stringify({ ...validObj, schemaVersion: '1' })));
    assert.throws(() => deserializeSave(JSON.stringify({ ...validObj, stateHash: '0'.repeat(64) })));

    // 3. Prototype-pollution payloads: standalone, top-level spliced, orderHistory, and nested state with recomputed hash
    const standaloneProto = '{"__proto__":{"e2ePolluted":true}}';
    assert.throws(() => deserializeSave(standaloneProto));

    const topLevelProto = validJson.replace(/^\{/, '{"__proto__":{"e2ePolluted":true},');
    assert.throws(
      () => deserializeSave(topLevelProto),
      /proto|pollut|forbidden|invalid|unexpected/i,
      'deserializeSave must reject top-level __proto__ payload',
    );

    const topLevelConstructor = validJson.replace(
      /^\{/,
      '{"constructor":{"prototype":{"e2ePolluted":true}},',
    );
    assert.throws(
      () => deserializeSave(topLevelConstructor),
      /constructor|proto|pollut|forbidden|invalid|unexpected/i,
      'deserializeSave must reject top-level constructor payload',
    );

    const orderHistoryProto = validJson.replace(
      '"orderHistory":[{',
      '"orderHistory":[{"__proto__":{"e2ePolluted":true},',
    );
    assert.throws(
      () => deserializeSave(orderHistoryProto),
      /proto|pollut|forbidden|invalid|unexpected/i,
      'deserializeSave must reject __proto__ inside orderHistory',
    );

    const nestedTarget = JSON.parse(validJson) as {
      schemaVersion: number;
      rngState: number;
      state: CampaignState;
      stateHash: string;
    };
    const pollutedMap = JSON.parse('{"__proto__":{"e2ePolluted":true}}') as Record<string, number>;
    nestedTarget.state.dispatchSenderCooldowns = pollutedMap;
    nestedTarget.stateHash = computeStateHash(nestedTarget.state);
    assert.throws(
      () => deserializeSave(JSON.stringify(nestedTarget)),
      /proto|pollut|forbidden|invalid|unexpected/i,
      'deserializeSave must reject nested __proto__ keys even with recomputed stateHash',
    );

    // Verify Object.prototype remained completely untainted
    assert.equal('e2ePolluted' in Object.prototype, false);
    assert.equal(({} as Record<string, unknown>).e2ePolluted, undefined);
  });
});

// ---------------------------------------------------------------------------
// E2E Suite 4: Milestone 1 Mechanics (Phases, Reinforcements, Ports, Storm, Victory)
// ---------------------------------------------------------------------------

describe('E2E Suite 4: End-to-End Milestone 1 Mechanics', () => {
  it('exercises full 5-phase OrderPacket gameplay, carried negative-mpSpent multi-step movement, and immutable invalid-order rejection', () => {
    const plan: OverlordPlan = {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-19',
    };
    let state = createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, 7777);

    // Reject OPERATIONAL order in BRIEFING without mutating input state
    const initHash = computeStateHash(state);
    const badPhaseOrder = applyOrder(state, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_50_inf_uk',
      targetCol: 10,
      targetRow: 12,
    });
    assert.equal(badPhaseOrder.ok, false);
    assert.equal(badPhaseOrder.state, state);
    assert.equal(computeStateHash(state), initHash);

    // Phase 1 -> Phase 2 -> Phase 3 with full HQ policy + air + press + flight + ops batch
    const turn1Batch: readonly OrderPacket[] = [
      { type: 'ADVANCE_PHASE', side: 'allies' },
      {
        type: 'SET_SHIPPING_MIX',
        side: 'allies',
        mix: { fuelAmmo: 60, winterGear: 30, civilianRelief: 10 },
      },
      { type: 'SELECT_REQUISITION', side: 'allies', requisitionId: 'rhino_cutters' },
      { type: 'SET_PRESS_POSTURE', side: 'allies', posture: 'blackout' },
      { type: 'SET_STRATEGIC_BOMBING_TARGET', side: 'allies', target: 'rail_flak' },
      { type: 'ASSIGN_AIR', side: 'allies', corpsId: 'corps_vii_us', wings: 2 },
      {
        type: 'ASSIGN_STRATEGIC_AIR_MISSION',
        side: 'allies',
        missionType: 'carpet_bombing',
        targetCol: 8,
        targetRow: 14,
        wings: 1,
      },
      {
        type: 'COMMANDER_VISIT',
        side: 'allies',
        target: { kind: 'army_group', commander: 'bradley' },
      },
      { type: 'ADVANCE_PHASE', side: 'allies' },
      { type: 'SET_POSTURE', side: 'allies', corpsId: 'corps_vii_us', posture: 'assault' },
      { type: 'SET_FUEL_PRIORITY', side: 'allies', corpsId: 'corps_vii_us', priority: 'priority' },
      {
        type: 'SET_CORPS_STANDING_ORDER',
        side: 'allies',
        corpsId: 'corps_xxx_uk',
        standingOrder: 'advance_to_hex',
        target: { col: 12, row: 12 },
      },
      {
        type: 'MOVE_DIVISION',
        side: 'allies',
        divisionId: 'div_50_inf_uk',
        targetCol: 10,
        targetRow: 12,
      },
      {
        type: 'ATTACK_HEX',
        side: 'allies',
        attackerDivisionIds: ['div_9_inf_us', 'div_2_arm_us'],
        targetCol: 8,
        targetRow: 14,
      },
    ];

    const batchRes = applyOrders(state, turn1Batch);
    assert.equal(batchRes.ok, true, batchRes.error);
    state = batchRes.state;
    assertTurnInvariants(state, 'mechanics-post-batch');

    // Pure odds preview must not mutate state or RNG
    const prePreviewHash = computeStateHash(state);
    const preview = previewCombatOdds(state, ['div_3_inf_uk'], { col: 9, row: 14 });
    assert.equal(Number.isFinite(preview.expectedOdds), true);
    assert.equal(computeStateHash(state), prePreviewHash);

    // End turn via END_TURN OrderPacket
    const endOrder = applyOrder(state, { type: 'END_TURN', side: 'allies' });
    assert.equal(endOrder.ok, true, endOrder.error);
    assert.equal(endOrder.state.turn, 2);
    assert.equal(endOrder.state.phase, 'BRIEFING');
    assert.equal(endOrder.state.axisInternal.g2SurpriseDelay, true);
    assertTurnInvariants(endOrder.state, 'mechanics-turn2');

    // Verify armored division starting with mpSpent = -1 can move MULTIPLE steps
    // (step 1 moves mpSpent from -1 -> 0; step 2 must NOT be falsely blocked as De Gaulle directive!)
    const spearPack = buildDefaultCampaignDataPack('normandy', '1944-06-19');
    const spearState0 = createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, 4242, spearPack);
    const spearOps = advanceThroughBriefingAndLogistics(spearState0);
    // Use div_2_arm_us (moveBase 5): simulate negative mpSpent carry
    const spearClone = deserializeSave(serializeSave(spearOps)).state;
    const vCorps = spearClone.corps.find((c) => c.id === 'corps_v_us');
    const armDiv = vCorps?.divisions.find((d) => d.id === 'div_2_arm_us');
    assert.ok(vCorps !== undefined && armDiv !== undefined);
    // Place on open friendly corridor away from enemy ZOC
    armDiv.col = 10;
    armDiv.row = 12;
    armDiv.mpSpent = -1;
    armDiv.hasMoved = false;
    const h1012 = getHex(spearClone.hexes, 10, 12);
    const h1011 = getHex(spearClone.hexes, 10, 11);
    const h1111 = getHex(spearClone.hexes, 11, 11);
    assert.ok(h1012 !== undefined && h1011 !== undefined && h1111 !== undefined);
    h1012.owner = 'allies';
    h1011.owner = 'allies';
    h1111.owner = 'allies';

    const step1 = applyOrder(spearClone, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_2_arm_us',
      targetCol: 10,
      targetRow: 11,
    });
    assert.equal(step1.ok, true, step1.error);

    const step2 = applyOrder(step1.state, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_2_arm_us',
      targetCol: 11,
      targetRow: 11,
    });
    assert.equal(
      step2.ok,
      true,
      `Armored division with 5 MP left must not be blocked after 1-MP move from mpSpent=-1: ${step2.error ?? ''}`,
    );
  });

  it('spawns Turn 9 Dragoon (ON vs OFF), Turn 14 IX Corps, and Turn 22 III Corps reinforcements with Dragoon Turn 9 command gate', () => {
    // 1. Dragoon ON: Turn 9 spawns VI US + I FR in ag_6us, Turn 14 spawns IX US, Turn 22 spawns III US
    const packOn = buildFullCampaignSoakPack('normandy', '1944-06-06');
    let stateOn = createCampaignState(
      { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-06' },
      HISTORICAL_DEFAULT_STAFF,
      5150,
      packOn,
    );

    // Before Turn 9: Devers visit & ag_6us reassignment must reject
    const cmdT1 = applyOrder(stateOn, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(cmdT1.ok, true);
    assert.equal(
      applyOrder(cmdT1.state, {
        type: 'COMMANDER_VISIT',
        side: 'allies',
        target: { kind: 'army_group', commander: 'devers' },
      }).ok,
      false,
    );
    assert.equal(
      applyOrder(cmdT1.state, {
        type: 'REASSIGN_ARMY_GROUP',
        side: 'allies',
        corpsId: 'corps_vii_us',
        targetArmyGroup: 'ag_6us',
      }).ok,
      false,
    );

    let verifiedTurn9 = false;
    let verifiedTurn14 = false;
    let verifiedTurn22 = false;

    for (let t = 1; t < 23; t += 1) {
      const ops = advanceThroughBriefingAndLogistics(stateOn);
      stateOn = stepTurn(ops, { dataPack: packOn }).state;
      assertTurnInvariants(stateOn, `reinf-on-t${String(stateOn.turn)}`);

      if (stateOn.turn === 9) {
        assert.ok(stateOn.corps.some((c) => c.id === 'corps_vi_us' && c.armyGroup === 'ag_6us'));
        assert.ok(stateOn.corps.some((c) => c.id === 'corps_i_fr' && c.armyGroup === 'ag_6us'));
        assert.equal(getHex(stateOn.hexes, 19, 32)?.portActive, true, 'Marseille port must open on Turn 9');
        assert.equal(getHex(stateOn.hexes, 20, 33)?.portActive, true, 'Toulon port must open on Turn 9');

        // Turn 9 unlocks Devers Commander's Flight & ag_6us reassignment
        let t9Ready = stateOn;
        for (const msg of t9Ready.dispatches) {
          if (msg.requiresReply && !msg.resolved && msg.turnReceived === t9Ready.turn) {
            const firstOpt = msg.options?.[0];
            assert.ok(firstOpt !== undefined);
            const rep = applyOrder(t9Ready, {
              type: 'REPLY_DISPATCH',
              side: 'allies',
              instanceId: msg.instanceId,
              optionId: firstOpt.id,
            });
            assert.equal(rep.ok, true, rep.error);
            t9Ready = rep.state;
          }
        }
        const cmdT9 = applyOrder(t9Ready, { type: 'ADVANCE_PHASE', side: 'allies' });
        assert.equal(cmdT9.ok, true, cmdT9.error);
        assert.equal(
          applyOrder(cmdT9.state, {
            type: 'COMMANDER_VISIT',
            side: 'allies',
            target: { kind: 'army_group', commander: 'devers' },
          }).ok,
          true,
        );
        assert.equal(
          applyOrder(cmdT9.state, {
            type: 'REASSIGN_ARMY_GROUP',
            side: 'allies',
            corpsId: 'corps_vii_us',
            targetArmyGroup: 'ag_6us',
          }).ok,
          true,
        );
        verifiedTurn9 = true;
      }

      if (stateOn.turn === 14) {
        const ixUs = stateOn.corps.find((c) => c.id === 'corps_ix_us');
        assert.ok(ixUs !== undefined, 'Turn 14 must spawn corps_ix_us');
        assert.equal(
          ixUs.divisions.some((d) => d.id === 'div_26_inf_us'),
          true,
          'corps_ix_us must arrive with div_26_inf_us',
        );
        verifiedTurn14 = true;
      }

      if (stateOn.turn === 22) {
        const iiiUs = stateOn.corps.find((c) => c.id === 'corps_iii_us');
        assert.ok(iiiUs !== undefined, 'Turn 22 must spawn corps_iii_us');
        assert.equal(iiiUs.divisions.some((d) => d.id === 'div_6_arm_us'), true);
        assert.equal(iiiUs.divisions.some((d) => d.id === 'div_87_inf_us'), true);
        verifiedTurn22 = true;
      }
    }

    assert.equal(verifiedTurn9, true);
    assert.equal(verifiedTurn14, true);
    assert.equal(verifiedTurn22, true);

    // 2. Dragoon OFF: Turn 5 spawns VI US early in ag_12us; Turn 9 never spawns I FR
    const packOff = buildFullCampaignSoakPack('normandy', '1944-06-06');
    let stateOff = createCampaignState(
      { landingSite: 'normandy', commitDragoon: false, launchDate: '1944-06-06' },
      HISTORICAL_DEFAULT_STAFF,
      5150,
      packOff,
    );
    for (let t = 1; t < 10; t += 1) {
      const ops = advanceThroughBriefingAndLogistics(stateOff);
      stateOff = stepTurn(ops, { dataPack: packOff }).state;
      if (stateOff.turn === 5) {
        assert.ok(stateOff.corps.some((c) => c.id === 'corps_vi_us' && c.armyGroup === 'ag_12us'));
      }
    }
    assert.equal(stateOff.corps.some((c) => c.id === 'corps_i_fr'), false);
  });

  it('unlocks Antwerp (19,8) only after clearing both Scheldt hexes and recovers Normandy Mulberry storm capacity after 1 turn', () => {
    // 1. Scheldt -> Antwerp port unlock via public MOVE_DIVISION order
    const basePack = buildDefaultCampaignDataPack('flanders', '1944-06-19');
    // Prepare a custom opaque-box scenario pack: Antwerp (19,8) & Walcheren (18,7) Allied,
    // South Beveland (18,8) Axis & undefended, Allied division positioned at Antwerp (19,8)
    const scheldtHexes = basePack.baseHexes.map((t) => {
      if (
        (t.col === ANTWERP_HEX.col && t.row === ANTWERP_HEX.row) ||
        (t.col === SCHELDT_ESTUARY_HEXES[0].col && t.row === SCHELDT_ESTUARY_HEXES[0].row)
      ) {
        return { ...t, owner: 'allies' as const };
      }
      return { ...t };
    });
    const flandersSpec = basePack.landingDeployments?.flanders;
    assert.ok(flandersSpec !== undefined);
    const customAxis = flandersSpec.axisTurn1Corps.map((c) =>
      c.id === 'corps_lxxxix_de'
        ? {
            ...c,
            col: 21,
            row: 7,
            divisions: c.divisions.map((d, idx) => ({ ...d, col: 21, row: 7 + idx })),
          }
        : c,
    );
    const customAllies = flandersSpec.alliedTurn1Corps.map((c) =>
      c.id === 'corps_xxx_uk'
        ? {
            ...c,
            col: ANTWERP_HEX.col,
            row: ANTWERP_HEX.row,
            divisions: c.divisions.map((d) => ({
              ...d,
              col: ANTWERP_HEX.col,
              row: ANTWERP_HEX.row,
            })),
          }
        : c,
    );
    const scheldtPack: CampaignDataPack = {
      ...basePack,
      baseHexes: scheldtHexes,
      alliedTurn1Corps: customAllies,
      axisTurn1Corps: customAxis,
      landingDeployments: {
        ...basePack.landingDeployments!,
        flanders: {
          ...flandersSpec,
          alliedTurn1Corps: customAllies,
          axisTurn1Corps: customAxis,
        },
      },
    };

    let scheldtState = createCampaignState(
      { landingSite: 'flanders', commitDragoon: false, launchDate: '1944-06-19' },
      HISTORICAL_DEFAULT_STAFF,
      3001,
      scheldtPack,
    );
    const antwerpBefore = getHex(scheldtState.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    assert.equal(antwerpBefore?.owner, 'allies');
    assert.equal(antwerpBefore?.portCapacity, 60);
    assert.equal(
      antwerpBefore?.portActive,
      false,
      'Antwerp must remain closed while Scheldt hex (18,8) is Axis-held',
    );

    scheldtState = advanceThroughBriefingAndLogistics(scheldtState);
    const clearScheldt = applyOrder(scheldtState, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_50_inf_uk',
      targetCol: SCHELDT_ESTUARY_HEXES[1].col,
      targetRow: SCHELDT_ESTUARY_HEXES[1].row,
    });
    assert.equal(clearScheldt.ok, true, clearScheldt.error);
    const antwerpAfter = getHex(clearScheldt.state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    assert.equal(
      antwerpAfter?.portActive,
      true,
      'Antwerp super-port must activate immediately once both Scheldt hexes are Allied',
    );
    assert.ok(
      getActiveDivisionsAt(clearScheldt.state, SCHELDT_ESTUARY_HEXES[1], 'allies').length === 1,
    );

    // 2. Normandy Jun 6 Mulberry storm drop (10 -> 0) and 1-turn recovery (0 -> 10)
    const normPack = buildDefaultCampaignDataPack('normandy', '1944-06-06');
    let stormState = createCampaignState(
      { landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-06' },
      HISTORICAL_DEFAULT_STAFF,
      194406,
      normPack,
    );
    assert.equal(getHex(stormState.hexes, 8, 12)?.portCapacity, 10);
    assert.equal(getHex(stormState.hexes, 8, 12)?.portActive, true);

    let stormTurn: number | null = null;
    for (let step = 0; step < 5; step += 1) {
      const ops = advanceThroughBriefingAndLogistics(stormState);
      stormState = endTurn(ops, { dataPack: normPack }).state;
      if (stormState.mulberryStormTurnsRemaining === 1) {
        stormTurn = stormState.turn;
        assert.equal(getHex(stormState.hexes, 8, 12)?.portCapacity, 0);
        assert.equal(getHex(stormState.hexes, 8, 12)?.portActive, false);
        break;
      }
    }
    assert.ok(
      stormTurn !== null && stormTurn >= 2 && stormTurn <= 4,
      'Mulberry storm must strike Normandy Jun 6 between Turns 2 and 4',
    );

    const nextOps = advanceThroughBriefingAndLogistics(stormState);
    const recovered = endTurn(nextOps, { dataPack: normPack });
    assert.equal(recovered.state.mulberryStormTurnsRemaining, 0);
    assert.equal(getHex(recovered.state.hexes, 8, 12)?.portCapacity, 10);
    assert.equal(getHex(recovered.state.hexes, 8, 12)?.portActive, true);
    assert.equal(
      recovered.events.some((e) => e.type === 'MULBERRY_PORT_RESTORED'),
      true,
    );
  });

  it('evaluates Sudden Victory, Sudden Defeat (Washington collapse & Dec 1944 stalled), and all 4 VE Day VP bands on both 48-turn and 46-turn timelines', () => {
    // Helper to configure VP city owners through a fresh CampaignDataPack (opaque-box)
    const makeStateWithVpCities = (
      launchDate: LaunchDate,
      ownedCities: readonly HexCoord[],
    ): CampaignState => {
      const base = buildDefaultCampaignDataPack('normandy', launchDate);
      const ownedKeys = new Set(ownedCities.map((c) => hexKey(c.col, c.row)));
      const hexes = base.baseHexes.map((t) => {
        if (t.vpValue <= 0) return { ...t };
        return { ...t, owner: ownedKeys.has(hexKey(t.col, t.row)) ? ('allies' as const) : ('axis' as const) };
      });
      const pack: CampaignDataPack = { ...base, baseHexes: hexes };
      return createCampaignState(
        { landingSite: 'normandy', commitDragoon: true, launchDate },
        HISTORICAL_DEFAULT_STAFF,
        888,
        pack,
      );
    };

    // 1. Sudden Victory before April 1945 vs in_progress on/after April 1, 1945
    const svState = makeStateWithVpCities('1944-06-06', [RUHR_HEX, ANTWERP_HEX, COLOGNE_HEX]);
    svState.turn = 42;
    svState.dateISO = '1945-03-20';
    assert.equal(evaluateVictoryConditions(svState).status, 'sudden_victory');

    svState.turn = 44;
    svState.dateISO = '1945-04-03';
    assert.equal(evaluateVictoryConditions(svState).status, 'in_progress');

    // 2. Sudden Defeat: Stalled Overlord (Dec 1944 without Paris or Antwerp)
    for (const [launchDate, preDecDate, decDate] of [
      ['1944-06-06', '1944-11-28', '1944-12-05'],
      ['1944-06-19', '1944-11-27', '1944-12-04'],
    ] as const) {
      const stalled = makeStateWithVpCities(launchDate, []);
      stalled.dateISO = preDecDate;
      assert.equal(evaluateVictoryConditions(stalled).status, 'in_progress');
      stalled.dateISO = decDate;
      assert.equal(evaluateVictoryConditions(stalled).status, 'sudden_defeat');
    }

    // 3. Sudden Defeat: Washington Political Collapse (via REPLY_DISPATCH dropping Washington to 0; REPLACE_STAFF rejected)
    const collapseState = makeStateWithVpCities('1944-06-06', [PARIS_HEX]);
    collapseState.hiddenRelationships.commanders.washington.trustLevel = 10;
    const cmdCollapse = applyOrder(collapseState, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(cmdCollapse.ok, true);
    const staffSwapBlocked = applyOrder(cmdCollapse.state, {
      type: 'REPLACE_STAFF',
      side: 'allies',
      slot: 'g3_ops',
      optionId: 'g3_spearhead',
    });
    assert.equal(staffSwapBlocked.ok, false);

    collapseState.dispatches.push({
      instanceId: 'e2e_inf_shortage_collapse',
      id: 'infantry_shortage',
      turnReceived: collapseState.turn,
      dateISO: collapseState.dateISO,
      from: 'G-1 PERSONNEL',
      priority: 'URGENT',
      subject: 'RIFLE COMPANY STRENGTH BELOW SUSTAINABLE FLOOR',
      body: 'Average active Allied divisional strength has fallen below 65%.',
      requiresReply: true,
      resolved: false,
      options: [
        {
          id: 'request_us_draft',
          label: 'HOLD & REQUEST US DRAFT',
          effectSummary: 'Schedules emergency levy; draws down political goodwill in Washington.',
          applyEffectKey: 'infantry_shortage:request_us_draft',
        },
      ],
    });
    const collapseRes = applyOrder(collapseState, {
      type: 'REPLY_DISPATCH',
      side: 'allies',
      instanceId: 'e2e_inf_shortage_collapse',
      optionId: 'request_us_draft',
    });
    assert.equal(collapseRes.ok, true, collapseRes.error);
    assert.equal(collapseRes.state.outcome.status, 'sudden_defeat');
    assertZeroTrustLeaks(collapseRes.state, 'sudden-defeat-collapse');

    // 4. VE Day VP band classification across BOTH 48-turn (Jun 6) and 46-turn (Jun 19) campaigns
    const aachen: HexCoord = { col: 22, row: 11 };
    const arnhem: HexCoord = { col: 21, row: 6 };
    const vpBandCases: readonly {
      readonly cities: readonly HexCoord[];
      readonly expectedVP: number;
      readonly expectedStatus:
        | 'strategic_defeat'
        | 'draw'
        | 'operational_victory'
        | 'decisive_victory';
    }[] = [
      { cities: [PARIS_HEX, ANTWERP_HEX], expectedVP: 25, expectedStatus: 'strategic_defeat' },
      { cities: [PARIS_HEX, ANTWERP_HEX, BRUSSELS_HEX, aachen], expectedVP: 40, expectedStatus: 'draw' },
      {
        cities: [PARIS_HEX, ANTWERP_HEX, BRUSSELS_HEX, aachen, COLOGNE_HEX],
        expectedVP: 55,
        expectedStatus: 'operational_victory',
      },
      {
        cities: [PARIS_HEX, ANTWERP_HEX, BRUSSELS_HEX, arnhem, COLOGNE_HEX, RUHR_HEX],
        expectedVP: 80,
        expectedStatus: 'decisive_victory',
      },
    ];

    for (const launchDate of ['1944-06-06', '1944-06-19'] as const) {
      for (const band of vpBandCases) {
        const ve = makeStateWithVpCities(launchDate, band.cities);
        ve.turn = ve.maxTurns;
        ve.dateISO = launchDate === '1944-06-06' ? '1945-05-01' : '1945-04-30';
        const ops = advanceThroughBriefingAndLogistics(ve);
        const finished = endTurn(ops, { axisAiRunner: () => [] });
        assert.equal(finished.state.dateISO, '1945-05-08');
        assert.equal(finished.state.outcome.finalVP, band.expectedVP);
        assert.equal(finished.state.outcome.status, band.expectedStatus);
        assertZeroTrustLeaks(finished.state, `ve-day-${launchDate}-${band.expectedStatus}`);
      }
    }
  });
});

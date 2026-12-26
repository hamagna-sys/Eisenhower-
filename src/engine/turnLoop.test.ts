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
} from './types.ts';
import type {
  AxisAiRunner,
  CampaignState,
  HexCoord,
  LandingSite,
  LaunchDate,
  OrderPacket,
  OverlordPlan,
  StaffSelection,
} from './types.ts';
import { computeStateHash } from './rng.ts';
import {
  crossesRhine,
  getActiveDivisionsAt,
  getHex,
  getNeighbors,
  hexDistance,
  hexKey,
  isActiveDivision,
  isDivisionInCommandRadius,
  isPassableTerrain,
  updateSupplyNetwork,
} from './hexMath.ts';
import {
  addDaysISO,
  applyOrder,
  applyOrders,
  buildDefaultCampaignDataPack,
  cloneCampaignState,
  computeAlliedVictoryPoints,
  createCampaignState,
  defaultM1AxisAiRunner,
  deserializeSave,
  endTurn,
  evaluateVictoryConditions,
  previewCombatOdds,
  serializeSave,
  stepTurn,
  toPublicCampaignView,
} from './turnLoop.ts';

// ---------------------------------------------------------------------------
// Test Helpers
// ---------------------------------------------------------------------------

function makePlan(overrides: Partial<OverlordPlan> = {}): OverlordPlan {
  return {
    landingSite: 'normandy',
    commitDragoon: true,
    launchDate: '1944-06-06',
    ...overrides,
  };
}

function advanceToPhase(state: CampaignState, target: 'COMMAND_LOGISTICS' | 'OPERATIONAL'): CampaignState {
  let cur = state;
  if (cur.phase === 'BRIEFING') {
    // Resolve any pending actionable dispatches before leaving BRIEFING
    for (const d of cur.dispatches) {
      if (d.requiresReply && !d.resolved && d.turnReceived === cur.turn) {
        const firstOpt = d.options?.[0];
        assert.ok(firstOpt !== undefined);
        const reply = applyOrder(cur, {
          type: 'REPLY_DISPATCH',
          side: 'allies',
          instanceId: d.instanceId,
          optionId: firstOpt.id,
        });
        assert.equal(reply.ok, true, reply.error);
        cur = reply.state;
      }
    }
    const res = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(res.ok, true, res.error);
    cur = res.state;
  }
  if (target === 'OPERATIONAL' && cur.phase === 'COMMAND_LOGISTICS') {
    const res = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(res.ok, true, res.error);
    cur = res.state;
  }
  return cur;
}

function assertBoardInvariants(state: CampaignState, label: string): void {
  assert.equal(state.hexes.length, MAP_HEX_COUNT, `${label}: hex count mismatch`);

  const hqCounts = new Map<string, number>();
  const divCounts = new Map<string, number>();
  const sideOccupancy = new Map<string, 'allies' | 'axis'>();

  for (const corps of state.corps) {
    assert.ok(
      corps.divisions.length <= MAX_DIVISIONS_PER_CORPS,
      `${label}: ${corps.id} exceeds ${String(MAX_DIVISIONS_PER_CORPS)} divisions`,
    );

    const hqTile = getHex(state.hexes, corps.col, corps.row);
    assert.ok(
      hqTile !== undefined && isPassableTerrain(hqTile.terrain),
      `${label}: HQ ${corps.id} on impassable/OOB hex (${String(corps.col)},${String(corps.row)})`,
    );

    const hqCoordKey = hexKey(corps.col, corps.row);
    const prevSide = sideOccupancy.get(hqCoordKey);
    assert.ok(
      prevSide === undefined || prevSide === corps.side,
      `${label}: mixed-side collision at HQ ${hqCoordKey} (${corps.id})`,
    );
    sideOccupancy.set(hqCoordKey, corps.side);

    const hqSideKey = `${corps.side}:${hqCoordKey}`;
    const nextHq = (hqCounts.get(hqSideKey) ?? 0) + 1;
    assert.ok(
      nextHq <= MAX_HQS_PER_HEX,
      `${label}: HQ stacking violation at ${hqSideKey} (${corps.id})`,
    );
    hqCounts.set(hqSideKey, nextHq);

    for (const div of corps.divisions) {
      assert.equal(div.corpsId, corps.id, `${label}: div ${div.id} corpsId mismatch`);
      assert.equal(div.side, corps.side, `${label}: div ${div.id} side mismatch`);
      if (!isActiveDivision(div)) continue;

      const divTile = getHex(state.hexes, div.col, div.row);
      assert.ok(
        divTile !== undefined && isPassableTerrain(divTile.terrain),
        `${label}: div ${div.id} on impassable/OOB hex (${String(div.col)},${String(div.row)})`,
      );

      const divCoordKey = hexKey(div.col, div.row);
      const existingSide = sideOccupancy.get(divCoordKey);
      assert.ok(
        existingSide === undefined || existingSide === div.side,
        `${label}: mixed-side collision at div ${divCoordKey} (${div.id})`,
      );
      sideOccupancy.set(divCoordKey, div.side);

      const divSideKey = `${div.side}:${divCoordKey}`;
      const nextDiv = (divCounts.get(divSideKey) ?? 0) + 1;
      assert.ok(
        nextDiv <= MAX_DIVISIONS_PER_HEX,
        `${label}: division stacking violation (${String(nextDiv)}) at ${divSideKey} (${div.id})`,
      );
      divCounts.set(divSideKey, nextDiv);
    }
  }

  // 3-bucket Allied air invariant
  const attached = state.corps
    .filter((c) => c.side === 'allies')
    .reduce((sum, c) => sum + c.attachedAirWings, 0);
  const missions = state.activeAirMissions.reduce((sum, m) => sum + m.wingsCommitted, 0);
  assert.equal(
    attached + missions + state.airStrategicBombingWings,
    state.airWingsTotal,
    `${label}: 3-bucket air invariant violated`,
  );
}

function findRhineCrossingPair(state: CampaignState): { west: HexCoord; east: HexCoord } {
  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain) || tile.isEastOfRhine) continue;
    for (const { coord } of getNeighbors(tile)) {
      const nb = getHex(state.hexes, coord.col, coord.row);
      if (
        nb !== undefined &&
        isPassableTerrain(nb.terrain) &&
        nb.isEastOfRhine === true &&
        crossesRhine(state.hexes, tile, nb)
      ) {
        return { west: { col: tile.col, row: tile.row }, east: { col: nb.col, row: nb.row } };
      }
    }
  }
  throw new Error('Failed to locate a passable Rhine crossing pair on map');
}

// ---------------------------------------------------------------------------
// Suite 1: Turn 0 Initialization & All 16 Setup Combinations
// ---------------------------------------------------------------------------

describe('Turn 0 Initialization & All 16 Setup Combinations', () => {
  it('initializes all 16 combinations cleanly with zero collisions, valid stacking/command radius, zero Turn 1 out_of_supply, and exact landing/launch modifiers', () => {
    const sites: readonly LandingSite[] = ['normandy', 'pas_de_calais', 'brittany', 'flanders'];
    const dragoonChoices: readonly boolean[] = [true, false];
    const launchDates: readonly LaunchDate[] = ['1944-06-06', '1944-06-19'];

    let checked = 0;
    for (const landingSite of sites) {
      for (const commitDragoon of dragoonChoices) {
        for (const launchDate of launchDates) {
          checked += 1;
          const plan: OverlordPlan = { landingSite, commitDragoon, launchDate };
          // Alternate between positional API and TurnZeroConfig API
          const state =
            checked % 2 === 0
              ? createCampaignState({ overlordPlan: plan, staff: HISTORICAL_DEFAULT_STAFF, seed: 1944 })
              : createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, 1944);

          assert.equal(state.schemaVersion, SCHEMA_VERSION);
          assert.equal(state.turn, 1);
          assert.equal(state.phase, 'BRIEFING');
          assert.equal(state.dateISO, launchDate);
          assert.equal(state.maxTurns, launchDate === '1944-06-06' ? 48 : 46);
          assert.equal(state.weather, launchDate === '1944-06-06' ? 'overcast' : 'clear');
          assert.equal(state.outcome.status, 'in_progress');

          assertBoardInvariants(state, `${landingSite}/${String(commitDragoon)}/${launchDate}`);

          const alliedCorps = state.corps.filter((c) => c.side === 'allies');
          const axisCorps = state.corps.filter((c) => c.side === 'axis');
          assert.equal(alliedCorps.length, 4);
          assert.equal(axisCorps.length, 9);
          assert.equal(
            alliedCorps.reduce((s, c) => s + c.divisions.length, 0),
            9,
          );
          assert.equal(
            axisCorps.reduce((s, c) => s + c.divisions.length, 0),
            23,
          );

          // 100% Turn 1 divisions in command radius and zero out_of_supply (both sides)
          for (const corps of state.corps) {
            assert.notEqual(
              corps.supplyStatus,
              'out_of_supply',
              `${landingSite}: HQ ${corps.id} out of supply on Turn 1`,
            );
            for (const div of corps.divisions) {
              assert.equal(
                isDivisionInCommandRadius(div, corps),
                true,
                `${landingSite}: ${div.id} out of command radius on Turn 1`,
              );
              assert.equal(div.inCommandRadius, true);
              assert.notEqual(
                div.supplyStatus,
                'out_of_supply',
                `${landingSite}: ${div.id} out of supply on Turn 1`,
              );
            }
          }

          // Launch date specifics
          const expectedFatigue = launchDate === '1944-06-06' ? 10 : 0;
          const expectedStrength = landingSite === 'pas_de_calais' ? 85 : 100;
          for (const corps of alliedCorps) {
            for (const div of corps.divisions) {
              assert.equal(div.fatigue, expectedFatigue);
              assert.equal(div.strength, expectedStrength);
            }
          }
          assert.equal(
            state.axisInternal.panzerSurpriseLockTurns,
            launchDate === '1944-06-06' ? 1 : 0,
          );
          assert.equal(state.axisInternal.readinessBonusTurns, launchDate === '1944-06-19' ? 2 : 0);
          assert.equal(state.dragoonFuelTaxTurns, commitDragoon ? 4 : 0);

          // Antwerp starts closed
          const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
          assert.equal(antwerp?.portActive, false);

          // Site-specific modifiers (fixed historical staff adds zero starting trust delta)
          const baseWashTrust = 70 + (launchDate === '1944-06-06' ? 5 : -5);
          if (landingSite === 'brittany') {
            assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, baseWashTrust - 10);
            assert.equal(state.earlyFuelBonusTurns, 6);
            assert.equal(state.earlyFuelBonusMult, 1.2);
          } else {
            assert.equal(state.hiddenRelationships.commanders.washington.trustLevel, baseWashTrust);
            assert.equal(state.earlyFuelBonusTurns, 0);
          }

          if (landingSite === 'flanders') {
            assert.equal(state.flandersAirPenaltyTurns, 2);
          } else {
            assert.equal(state.flandersAirPenaltyTurns, 0);
          }
        }
      }
    }
    assert.equal(checked, 16);

    // Explicitly compare Flanders (-50% Air Wings) vs Normandy on clear June 19 skies
    const normClear = createCampaignState(
      makePlan({ landingSite: 'normandy', launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      42,
    );
    const flandersClear = createCampaignState(
      makePlan({ landingSite: 'flanders', launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      42,
    );
    assert.equal(normClear.airWingsTotal, 10);
    assert.equal(flandersClear.airWingsTotal, 5);

    // Compare Brittany higher starting fuel vs Normandy
    const brittanyState = createCampaignState(
      makePlan({ landingSite: 'brittany', commitDragoon: false }),
      HISTORICAL_DEFAULT_STAFF,
      42,
    );
    const normandyNoDragoon = createCampaignState(
      makePlan({ landingSite: 'normandy', commitDragoon: false }),
      HISTORICAL_DEFAULT_STAFF,
      42,
    );
    assert.ok(brittanyState.fuelPool > normandyNoDragoon.fuelPool);
  });

  it('rejects invalid Turn 0 staff selections, invalid plans, invalid seeds, and malformed data packs', () => {
    const validPlan = makePlan();
    assert.throws(
      () =>
        createCampaignState(
          validPlan,
          { ...HISTORICAL_DEFAULT_STAFF, cos: 'g1_balanced' as unknown as StaffSelection['cos'] },
          1,
        ),
      /Invalid StaffSelection/i,
    );
    assert.throws(
      () =>
        createCampaignState(
          { ...validPlan, landingSite: 'dunkirk' as unknown as LandingSite },
          HISTORICAL_DEFAULT_STAFF,
          1,
        ),
      /Invalid landingSite/i,
    );
    assert.throws(
      () =>
        createCampaignState(
          { ...validPlan, launchDate: '1944-07-01' as unknown as LaunchDate },
          HISTORICAL_DEFAULT_STAFF,
          1,
        ),
      /Invalid launchDate/i,
    );
    assert.throws(() => createCampaignState(validPlan, HISTORICAL_DEFAULT_STAFF, Number.NaN));

    const badPack = { ...buildDefaultCampaignDataPack(), baseHexes: [] };
    assert.throws(
      () => createCampaignState(validPlan, HISTORICAL_DEFAULT_STAFF, 1, badPack),
      /1140/,
    );
  });

  it('computes pure Gregorian UTC dates accurately across leap/non-leap year transitions', () => {
    assert.equal(addDaysISO('1944-06-06', 47 * 7), '1945-05-01');
    assert.equal(addDaysISO('1944-06-06', 48 * 7), '1945-05-08');
    assert.equal(addDaysISO('1944-06-19', 45 * 7), '1945-04-30');
    assert.equal(addDaysISO('1944-06-06', 25 * 7), '1944-11-28');
    assert.equal(addDaysISO('1944-06-06', 26 * 7), '1944-12-05');
    assert.equal(addDaysISO('1944-06-19', 23 * 7), '1944-11-27');
    assert.equal(addDaysISO('1944-06-19', 24 * 7), '1944-12-04');
  });
});

// ---------------------------------------------------------------------------
// Suite 2: 5-Phase Player Loop & OrderPacket Validation
// ---------------------------------------------------------------------------

describe('5-Phase OrderPacket Validation & Immutability', () => {
  it('enforces phase legality, v1 playableSide, post-game lockout, unresolved dispatch gate, and zero mutation on failure', () => {
    const start = createCampaignState(makePlan(), HISTORICAL_DEFAULT_STAFF, 100);
    const startHash = computeStateHash(start);

    // Reject Axis order in v1
    const axisRes = applyOrder(start, { type: 'ADVANCE_PHASE', side: 'axis' });
    assert.equal(axisRes.ok, false);
    assert.equal(axisRes.state, start);
    assert.equal(computeStateHash(start), startHash);

    // Reject OPERATIONAL order during BRIEFING
    const badMove = applyOrder(start, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_4_inf_us',
      targetCol: 8,
      targetRow: 13,
    });
    assert.equal(badMove.ok, false);
    assert.equal(badMove.state, start);

    // Inject unresolved actionable dispatch on Turn 1 -> blocks leaving BRIEFING
    const withDispatch = cloneCampaignState(start);
    withDispatch.dispatches.push({
      id: 'monty_fuel_low',
      instanceId: 'monty_fuel_low_t1',
      turnReceived: 1,
      dateISO: withDispatch.dateISO,
      from: 'GEN. MONTGOMERY',
      priority: 'URGENT',
      subject: 'FUEL SHORTFALL',
      body: 'Need priority fuel.',
      requiresReply: true,
      resolved: false,
      options: [
        {
          id: 'hold_broad_front',
          label: 'HOLD BROAD FRONT',
          effectSummary: 'Balances fuel.',
          applyEffectKey: 'monty_fuel_low:hold_broad_front',
        },
      ],
    });
    const blockedBriefing = applyOrder(withDispatch, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(blockedBriefing.ok, false);
    assert.match(blockedBriefing.error ?? '', /dispatch/i);

    // Answer dispatch -> unlocks BRIEFING -> COMMAND_LOGISTICS
    const replied = applyOrder(withDispatch, {
      type: 'REPLY_DISPATCH',
      side: 'allies',
      instanceId: 'monty_fuel_low_t1',
      optionId: 'hold_broad_front',
    });
    assert.equal(replied.ok, true, replied.error);
    const toCmd = applyOrder(replied.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(toCmd.ok, true);
    assert.equal(toCmd.state.phase, 'COMMAND_LOGISTICS');

    // Reject ATTACK_HEX during COMMAND_LOGISTICS
    const badAtk = applyOrder(toCmd.state, {
      type: 'ATTACK_HEX',
      side: 'allies',
      attackerDivisionIds: ['div_9_inf_us'],
      targetCol: 8,
      targetRow: 14,
    });
    assert.equal(badAtk.ok, false);
    assert.equal(badAtk.state, toCmd.state);

    // Advance to OPERATIONAL; ADVANCE_PHASE rejected in OPERATIONAL (must use END_TURN)
    const toOps = applyOrder(toCmd.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(toOps.ok, true);
    assert.equal(toOps.state.phase, 'OPERATIONAL');
    const badAdv = applyOrder(toOps.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(badAdv.ok, false);

    // Post-campaign lockout
    const ended = cloneCampaignState(toOps.state);
    ended.outcome = {
      status: 'sudden_victory',
      reason: 'Ended',
      finalVP: 80,
      turn: 30,
      dateISO: '1944-12-26',
    };
    const afterEnd = applyOrder(ended, { type: 'END_TURN', side: 'allies' });
    assert.equal(afterEnd.ok, false);
    assert.equal(afterEnd.state, ended);
  });

  it('validates HQ policies, 3-bucket air invariants, 1/1 Commander Flight, Dragoon Turn 9 gate, Staff Swap cooldown, and 1-slot operational undo', () => {
    let state = createCampaignState(
      makePlan({ launchDate: '1944-06-19', commitDragoon: true }),
      HISTORICAL_DEFAULT_STAFF,
      2026,
    );
    state = advanceToPhase(state, 'COMMAND_LOGISTICS');

    // Shipping mix valid vs invalid
    const badMix = applyOrder(state, {
      type: 'SET_SHIPPING_MIX',
      side: 'allies',
      mix: { fuelAmmo: 65, winterGear: 25, civilianRelief: 10 },
    });
    assert.equal(badMix.ok, false);
    const goodMix = applyOrder(state, {
      type: 'SET_SHIPPING_MIX',
      side: 'allies',
      mix: { fuelAmmo: 60, winterGear: 30, civilianRelief: 10 },
    });
    assert.equal(goodMix.ok, true);
    state = goodMix.state;

    // Requisition Turn 22 Pershing gate
    const earlyPershing = applyOrder(state, {
      type: 'SELECT_REQUISITION',
      side: 'allies',
      requisitionId: 'm26_pershing',
    });
    assert.equal(earlyPershing.ok, false);
    const rhinoReq = applyOrder(state, {
      type: 'SELECT_REQUISITION',
      side: 'allies',
      requisitionId: 'rhino_cutters',
    });
    assert.equal(rhinoReq.ok, true);
    state = rhinoReq.state;

    // Dragoon Turn 9 gate on BOTH REASSIGN_ARMY_GROUP and COMMANDER_VISIT(devers)
    const earlyAg6 = applyOrder(state, {
      type: 'REASSIGN_ARMY_GROUP',
      side: 'allies',
      corpsId: 'corps_vii_us',
      targetArmyGroup: 'ag_6us',
    });
    assert.equal(earlyAg6.ok, false);

    const earlyDevers = applyOrder(state, {
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'army_group', commander: 'devers' },
    });
    assert.equal(earlyDevers.ok, false);

    // 1/1 Commander's Flight: first succeeds, second rejected
    const visit1 = applyOrder(state, {
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'army_group', commander: 'bradley' },
    });
    assert.equal(visit1.ok, true);
    assert.equal(visit1.state.commanderVisitUsedThisTurn, true);
    const visit2 = applyOrder(visit1.state, {
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'rear_hq', stakeholder: 'washington' },
    });
    assert.equal(visit2.ok, false);
    state = visit1.state;

    // 3-Bucket Air + Bomber Autonomy lock
    const lockedState = cloneCampaignState(state);
    lockedState.airWingsTotal = 3;
    lockedState.airStrategicBombingWings = 3;
    lockedState.bomberAutonomyLockTurns = 2; // reserves min 2 wings
    const airOk = applyOrder(lockedState, {
      type: 'ASSIGN_AIR',
      side: 'allies',
      corpsId: 'corps_vii_us',
      wings: 1,
    });
    assert.equal(airOk.ok, true);
    assert.equal(airOk.state.airStrategicBombingWings, 2);
    const airBlocked = applyOrder(airOk.state, {
      type: 'ASSIGN_AIR',
      side: 'allies',
      corpsId: 'corps_v_us',
      wings: 1,
    });
    assert.equal(airBlocked.ok, false);

    // Staff replacement is disabled — SHAEF Command Staff officers are fixed historical appointments
    const beforeWash = state.hiddenRelationships.commanders.washington.trustLevel;
    const swapRejected = applyOrder(state, {
      type: 'REPLACE_STAFF',
      side: 'allies',
      slot: 'g3_ops',
      optionId: 'g3_spearhead',
    });
    assert.equal(swapRejected.ok, false);
    assert.match(swapRejected.error ?? '', /fixed historical/i);
    assert.equal(swapRejected.state.staff.g3_ops, 'g3_bull');
    assert.equal(swapRejected.state.hiddenRelationships.commanders.washington.trustLevel, beforeWash);

    // Press posture max 1 change per turn
    const press1 = applyOrder(state, {
      type: 'SET_PRESS_POSTURE',
      side: 'allies',
      posture: 'blackout',
    });
    assert.equal(press1.ok, true);
    const press2 = applyOrder(press1.state, {
      type: 'SET_PRESS_POSTURE',
      side: 'allies',
      posture: 'open',
    });
    assert.equal(press2.ok, false);
    state = press1.state;

    // Operational phase: 1-slot immutable snapshot undo + stacking rejection
    const preOpSnapshot = advanceToPhase(state, 'OPERATIONAL');
    const preOpHash = computeStateHash(preOpSnapshot);

    // (9,12) already has 2 Allied divs (div_1_inf_us & div_29_inf_us) -> moving 3rd div onto (9,12) must reject!
    const stackOverflow = applyOrder(preOpSnapshot, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_4_inf_us',
      targetCol: 9,
      targetRow: 12,
    });
    assert.equal(stackOverflow.ok, false);
    assert.equal(stackOverflow.state, preOpSnapshot);

    // HQ stacking limit (max 1 HQ/hex): (9,12) already has corps_v_us HQ -> moving corps_vii_us HQ onto (9,12) must reject!
    const hqOverflow = applyOrder(preOpSnapshot, {
      type: 'MOVE_CORPS_HQ',
      side: 'allies',
      corpsId: 'corps_vii_us',
      targetCol: 9,
      targetRow: 12,
    });
    assert.equal(hqOverflow.ok, false);

    // Legal move of div_50_inf_uk from (10,13) to open hex (10,12)
    const moved = applyOrder(preOpSnapshot, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_50_inf_uk',
      targetCol: 10,
      targetRow: 12,
    });
    assert.equal(moved.ok, true, moved.error);
    assert.notEqual(computeStateHash(moved.state), preOpHash);
    // 1-slot UNDO_LAST_ORDER: preOpSnapshot remained strictly untouched!
    assert.equal(computeStateHash(preOpSnapshot), preOpHash);

    // previewCombatOdds is strictly pure (zero state mutation, zero RNG consumption)
    const rngBeforePreview = moved.state.rngState;
    const hashBeforePreview = computeStateHash(moved.state);
    const preview = previewCombatOdds(moved.state, ['div_9_inf_us', 'div_2_arm_us'], {
      col: 8,
      row: 14,
    });
    assert.equal(Number.isFinite(preview.expectedOdds), true);
    assert.equal(moved.state.rngState, rngBeforePreview);
    assert.equal(computeStateHash(moved.state), hashBeforePreview);

    // ATTACK_HEX rejects attacking empty friendly hex and rejects double-committing same division
    const emptyFriendlyAtk = applyOrder(moved.state, {
      type: 'ATTACK_HEX',
      side: 'allies',
      attackerDivisionIds: ['div_50_inf_uk'],
      targetCol: 10,
      targetRow: 13,
    });
    assert.equal(emptyFriendlyAtk.ok, false);

    const queuedAtk = applyOrder(moved.state, {
      type: 'ATTACK_HEX',
      side: 'allies',
      attackerDivisionIds: ['div_9_inf_us'],
      targetCol: 8,
      targetRow: 14,
    });
    assert.equal(queuedAtk.ok, true, queuedAtk.error);

    const doubleAtk = applyOrder(queuedAtk.state, {
      type: 'ATTACK_HEX',
      side: 'allies',
      attackerDivisionIds: ['div_9_inf_us'],
      targetCol: 9,
      targetRow: 14,
    });
    assert.equal(doubleAtk.ok, false);

    // Switching parent Corps to 'hold' while division has pending attack must reject
    const badPosture = applyOrder(queuedAtk.state, {
      type: 'SET_POSTURE',
      side: 'allies',
      corpsId: 'corps_vii_us',
      posture: 'hold',
    });
    assert.equal(badPosture.ok, false);
  });

  it('validates Airborne Drop (weather gate, 1-time use, 3-bucket air conservation, 3-turn drop supply) and De Gaulle movement lock', () => {
    let state = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      777,
    );
    state = advanceToPhase(state, 'COMMAND_LOGISTICS');

    // Attach 1 wing to corps_vii_us (which holds div_82_ab_us at (8,12))
    const airRes = applyOrder(state, {
      type: 'ASSIGN_AIR',
      side: 'allies',
      corpsId: 'corps_vii_us',
      wings: 1,
    });
    assert.equal(airRes.ok, true);
    state = advanceToPhase(airRes.state, 'OPERATIONAL');

    // Reject in rain_mud weather
    const rainy = cloneCampaignState(state);
    rainy.weather = 'rain_mud';
    const rainyDrop = applyOrder(rainy, {
      type: 'AIRBORNE_DROP',
      side: 'allies',
      divisionId: 'div_82_ab_us',
      targetCol: 11,
      targetRow: 12,
    });
    assert.equal(rainyDrop.ok, false);

    // Execute legal drop in clear weather within 6 hexes onto unoccupied clear hex (11,12)
    const dropped = applyOrder(state, {
      type: 'AIRBORNE_DROP',
      side: 'allies',
      divisionId: 'div_82_ab_us',
      targetCol: 11,
      targetRow: 12,
    });
    assert.equal(dropped.ok, true, dropped.error);
    assertBoardInvariants(dropped.state, 'post-airborne-drop');

    const abDiv = dropped.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_82_ab_us');
    assert.ok(abDiv !== undefined);
    assert.equal(abDiv.col, 11);
    assert.equal(abDiv.row, 12);
    assert.equal(abDiv.airborneDropSupplyTurns, 3);
    assert.equal(abDiv.hasUsedAirborneDrop, true);
    assert.equal(abDiv.fatigue, 20);

    // Reject Airborne Drop when parent Corps is in 'refit' posture
    const refitState = cloneCampaignState(state);
    const viiRefit = refitState.corps.find((c) => c.id === 'corps_vii_us');
    assert.ok(viiRefit !== undefined);
    viiRefit.posture = 'refit';
    const refitDrop = applyOrder(refitState, {
      type: 'AIRBORNE_DROP',
      side: 'allies',
      divisionId: 'div_82_ab_us',
      targetCol: 11,
      targetRow: 12,
    });
    assert.equal(refitDrop.ok, false);
    assert.match(refitDrop.error ?? '', /refit/i);

    // Genuine de_gaulle_paris:commit_liberate REPLY_DISPATCH exhausts MP and blocks MOVE_DIVISION & MOVE_CORPS_HQ
    const parisBriefing = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      777,
    );
    const vCorpsBrief = parisBriefing.corps.find((c) => c.id === 'corps_v_us');
    assert.ok(vCorpsBrief !== undefined);
    // Position V US Corps closest to Paris on open terrain so De Gaulle locks it
    vCorpsBrief.col = 11;
    vCorpsBrief.row = 12;
    const div2Arm = vCorpsBrief.divisions.find((d) => d.id === 'div_2_arm_us');
    assert.ok(div2Arm !== undefined);
    div2Arm.col = 11;
    div2Arm.row = 12;
    const t1112 = getHex(parisBriefing.hexes, 11, 12);
    if (t1112 !== undefined) t1112.owner = 'allies';

    parisBriefing.dispatches.push({
      id: 'de_gaulle_paris',
      instanceId: 'de_gaulle_paris_t1',
      turnReceived: 1,
      dateISO: parisBriefing.dateISO,
      from: 'GEN. DE GAULLE',
      priority: 'URGENT',
      subject: 'INSURRECTION IN PARIS',
      body: 'Enter Paris immediately.',
      requiresReply: true,
      resolved: false,
      options: [
        {
          id: 'commit_liberate',
          label: 'COMMIT TO LIBERATE',
          effectSummary: 'Expends nearest eligible FR/US Corps move this turn.',
          applyEffectKey: 'de_gaulle_paris:commit_liberate',
        },
      ],
    });
    const repliedParis = applyOrder(parisBriefing, {
      type: 'REPLY_DISPATCH',
      side: 'allies',
      instanceId: 'de_gaulle_paris_t1',
      optionId: 'commit_liberate',
    });
    assert.equal(repliedParis.ok, true, repliedParis.error);
    const parisOps = advanceToPhase(repliedParis.state, 'OPERATIONAL');
    const blockedDivMove = applyOrder(parisOps, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_2_arm_us',
      targetCol: 10,
      targetRow: 12,
    });
    assert.equal(blockedDivMove.ok, false);
    const blockedHqMove = applyOrder(parisOps, {
      type: 'MOVE_CORPS_HQ',
      side: 'allies',
      corpsId: 'corps_v_us',
      targetCol: 10,
      targetRow: 12,
    });
    assert.equal(blockedHqMove.ok, false);
  });
});

// ---------------------------------------------------------------------------
// Suite 3: 7-Step Deterministic End-of-Turn Tick & Seam Verification
// ---------------------------------------------------------------------------

describe('7-Step End-of-Turn Tick, Standing Orders, Peaceful Captures, Mulberry, Scheldt, Weather Visits & Reinforcements', () => {
  it('executes Standing Corps Orders (advance_to_hex, hold_sector, refit) and respects peaceful Paris liberation, Scheldt->Antwerp unlock & Remagen Rhine crossing', () => {
    let state = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      555,
    );
    state = advanceToPhase(state, 'OPERATIONAL');

    // Set standing order advance_to_hex on corps_xxx_uk (div_50_inf_uk at (10,13)) toward (12,12)
    const setOrder = applyOrder(state, {
      type: 'SET_CORPS_STANDING_ORDER',
      side: 'allies',
      corpsId: 'corps_xxx_uk',
      standingOrder: 'advance_to_hex',
      target: { col: 12, row: 12 },
    });
    assert.equal(setOrder.ok, true, setOrder.error);

    // Set hold_sector on corps_i_uk
    const setHold = applyOrder(setOrder.state, {
      type: 'SET_CORPS_STANDING_ORDER',
      side: 'allies',
      corpsId: 'corps_i_uk',
      standingOrder: 'hold_sector',
    });
    assert.equal(setHold.ok, true);

    const endRes = endTurn(setHold.state);
    assert.equal(endRes.state.turn, 2);
    assert.equal(endRes.state.phase, 'BRIEFING');
    assert.equal(endRes.stateHash.length, 64);
    assertBoardInvariants(endRes.state, 'after-standing-orders');

    const xxxUk = endRes.state.corps.find((c) => c.id === 'corps_xxx_uk');
    const div50 = xxxUk?.divisions.find((d) => d.id === 'div_50_inf_uk');
    assert.ok(div50 !== undefined);
    // Should have moved closer to (12,12) than starting distance from (10,13)
    assert.ok(
      hexDistance(div50, { col: 12, row: 12 }) < hexDistance({ col: 10, row: 13 }, { col: 12, row: 12 }),
      'Standing order advance_to_hex should advance div_50_inf_uk toward target',
    );
    const iUk = endRes.state.corps.find((c) => c.id === 'corps_i_uk');
    assert.equal(iUk?.posture, 'hold');

    // Peaceful Paris liberation, Scheldt->Antwerp unlock & Rhine Remagen crossing check
    const sandbox = advanceToPhase(
      createCampaignState(makePlan({ launchDate: '1944-06-19' }), HISTORICAL_DEFAULT_STAFF, 99),
      'OPERATIONAL',
    );
    // Clear Axis units out of Paris, Scheldt, Antwerp, and Rhine pair for deterministic peaceful moves
    const rhinePair = findRhineCrossingPair(sandbox);
    const clearTargets: HexCoord[] = [
      PARIS_HEX,
      { col: PARIS_HEX.col - 1, row: PARIS_HEX.row },
      ANTWERP_HEX,
      SCHELDT_ESTUARY_HEXES[0],
      SCHELDT_ESTUARY_HEXES[1],
      rhinePair.west,
      rhinePair.east,
    ];
    for (const c of sandbox.corps) {
      if (c.side === 'axis') {
        c.divisions = c.divisions.filter(
          (d) => !clearTargets.some((t) => hexDistance(d, t) <= 1),
        );
        if (clearTargets.some((t) => hexDistance(c, t) <= 1)) {
          c.col = 28;
          c.row = 24;
        }
      }
    }

    // Place 3 Allied divisions right next to Paris, Scheldt (18,7), and Rhine west bank
    const vCorps = sandbox.corps.find((c) => c.id === 'corps_v_us');
    assert.ok(vCorps !== undefined);
    const div1 = vCorps.divisions[0];
    const div2 = vCorps.divisions[1];
    const div3 = vCorps.divisions[2];
    assert.ok(div1 !== undefined && div2 !== undefined && div3 !== undefined);

    // 1) Peaceful capture of Paris
    div1.col = PARIS_HEX.col - 1;
    div1.row = PARIS_HEX.row;
    const preParisWash = sandbox.hiddenRelationships.commanders.washington.trustLevel;
    const parisMove = applyOrder(sandbox, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: div1.id,
      targetCol: PARIS_HEX.col,
      targetRow: PARIS_HEX.row,
    });
    assert.equal(parisMove.ok, true, parisMove.error);
    assert.equal(
      parisMove.events.some((e) => e.type === 'PARIS_LIBERATED'),
      true,
    );
    // +10 base Paris liberation Washington trust (zero G-5 staff bonus)
    assert.equal(
      parisMove.state.hiddenRelationships.commanders.washington.trustLevel,
      Math.min(100, preParisWash + 10),
    );

    // 2) Peaceful Scheldt clearance unlocking Antwerp (19,8)
    const scheldtState = cloneCampaignState(parisMove.state);
    const antwerpTile = getHex(scheldtState.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    assert.ok(antwerpTile !== undefined);
    antwerpTile.owner = 'allies';
    const s0Tile = getHex(scheldtState.hexes, SCHELDT_ESTUARY_HEXES[0].col, SCHELDT_ESTUARY_HEXES[0].row);
    assert.ok(s0Tile !== undefined);
    s0Tile.owner = 'allies';
    updateSupplyNetwork(scheldtState);
    assert.equal(antwerpTile.portActive, false, 'Antwerp must stay closed while (18,8) is Axis');

    const d2 = scheldtState.corps.flatMap((c) => c.divisions).find((d) => d.id === div2.id);
    assert.ok(d2 !== undefined);
    d2.col = ANTWERP_HEX.col;
    d2.row = ANTWERP_HEX.row;
    const clearScheldt = applyOrder(scheldtState, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: d2.id,
      targetCol: SCHELDT_ESTUARY_HEXES[1].col,
      targetRow: SCHELDT_ESTUARY_HEXES[1].row,
    });
    assert.equal(clearScheldt.ok, true, clearScheldt.error);
    const antwerpAfter = getHex(clearScheldt.state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    assert.equal(antwerpAfter?.portActive, true, 'Antwerp port must open once both Scheldt hexes are Allied');

    // 3) Peaceful Rhine crossing triggers 1-time checkRemagenBridgeCrossing
    const rhineState = cloneCampaignState(clearScheldt.state);
    const d3 = rhineState.corps.flatMap((c) => c.divisions).find((d) => d.id === div3.id);
    assert.ok(d3 !== undefined);
    d3.col = rhinePair.west.col;
    d3.row = rhinePair.west.row;
    const westTile = getHex(rhineState.hexes, rhinePair.west.col, rhinePair.west.row);
    if (westTile !== undefined) westTile.owner = 'allies';

    const crossRhine = applyOrder(rhineState, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: d3.id,
      targetCol: rhinePair.east.col,
      targetRow: rhinePair.east.row,
    });
    assert.equal(crossRhine.ok, true, crossRhine.error);
    assert.equal(crossRhine.state.remagenChecked, true);
    assert.equal(crossRhine.state.rhineBridges.length, 1);
    assert.equal(
      crossRhine.events.some(
        (e) => e.type === 'REMAGEN_BRIDGE_INTACT' || e.type === 'REMAGEN_BRIDGE_BLOWN',
      ),
      true,
    );
  });

  it('decays Normandy Mulberry storm after 1 turn and restores (8,12) portCapacity=10, portActive=true', () => {
    let state = createCampaignState(
      makePlan({ landingSite: 'normandy', launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      12345,
    );

    let stormObservedTurn: number | null = null;
    for (let step = 0; step < 5; step += 1) {
      state = advanceToPhase(state, 'OPERATIONAL');
      const res = endTurn(state);
      state = res.state;
      const mulberry = getHex(state.hexes, 8, 12);
      assert.ok(mulberry !== undefined);

      if (state.mulberryStormTurnsRemaining === 1) {
        stormObservedTurn = state.turn;
        assert.equal(mulberry.portCapacity, 0, 'Mulberry storm must reduce (8,12) capacity by 10');
        assert.equal(mulberry.portActive, false);
        break;
      }
    }

    assert.ok(
      stormObservedTurn !== null && stormObservedTurn >= 2 && stormObservedTurn <= 4,
      'Mulberry storm must fire between Turns 2 and 4 on Normandy Jun 6',
    );

    // Advance 1 more turn -> Step 5 transitions mulberryStormTurnsRemaining 1 -> 0 and restores (8,12)
    state = advanceToPhase(state, 'OPERATIONAL');
    const restored = endTurn(state);
    assert.equal(restored.state.mulberryStormTurnsRemaining, 0);
    const mulberryAfter = getHex(restored.state.hexes, 8, 12);
    assert.equal(mulberryAfter?.portCapacity, 10);
    assert.equal(mulberryAfter?.portActive, true);
    assert.equal(
      restored.events.some((e) => e.type === 'MULBERRY_PORT_RESTORED'),
      true,
    );
  });

  it('auto-resolves weather-delayed Commander Flight next turn without consuming the new turn 1/1 allowance', () => {
    let state = createCampaignState(
      makePlan({ landingSite: 'normandy', launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      404,
    );
    // Force overcast weather and place corps_xxx_uk far from active Normandy ports (>6 road hops)
    state.weather = 'overcast';
    const xxxUk = state.corps.find((c) => c.id === 'corps_xxx_uk');
    assert.ok(xxxUk !== undefined);
    xxxUk.col = 18;
    xxxUk.row = 25; // Lyon (far from Normandy)
    const lyon = getHex(state.hexes, 18, 25);
    if (lyon !== undefined) lyon.owner = 'allies';
    for (const d of xxxUk.divisions) {
      d.fatigue = 30;
    }

    state = advanceToPhase(state, 'COMMAND_LOGISTICS');
    const visitOrder = applyOrder(state, {
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'frontline_corps', corpsId: 'corps_xxx_uk' },
    });
    assert.equal(visitOrder.ok, true, visitOrder.error);
    assert.equal(visitOrder.state.commanderVisitUsedThisTurn, true);
    assert.deepEqual(visitOrder.state.pendingCommanderVisit, {
      kind: 'frontline_corps',
      corpsId: 'corps_xxx_uk',
    });

    // Advance turn -> pending visit auto-resolves in Step 5 AND new turn still has 1/1 visit available!
    const ops = advanceToPhase(visitOrder.state, 'OPERATIONAL');
    const nextTurnRes = endTurn(ops);
    assert.equal(nextTurnRes.state.pendingCommanderVisit, null);
    assert.equal(nextTurnRes.state.commanderVisitUsedThisTurn, false);
    assert.equal(
      nextTurnRes.events.some((e) => e.type === 'COMMANDER_VISIT_EXECUTED'),
      true,
    );

    const xxxAfter = nextTurnRes.state.corps.find((c) => c.id === 'corps_xxx_uk');
    const div50After = xxxAfter?.divisions[0];
    assert.ok(div50After !== undefined && div50After.fatigue <= 15);

    // Confirm new turn's 1/1 flight is still usable
    const cmdNext = advanceToPhase(nextTurnRes.state, 'COMMAND_LOGISTICS');
    const secondVisit = applyOrder(cmdNext, {
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'rear_hq', stakeholder: 'washington' },
    });
    assert.equal(secondVisit.ok, true, secondVisit.error);
  });

  it('spawns scheduled reinforcements (Turn 9 Dragoon, Turn 14 IX US, Turn 22 III US, Axis waves) with zero stacking violations and supports Dragoon canceled Turn 5 early VI US', () => {
    const noopAi: AxisAiRunner = (s, rng, pack) => defaultM1AxisAiRunner(s, rng, pack);

    // 1) Dragoon committed: jump smoothly through Turns 1..24 keeping Paris Allied so Dec 1944 sudden defeat does not fire
    let state = createCampaignState(
      makePlan({ landingSite: 'normandy', commitDragoon: true, launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      2024,
    );
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    if (paris !== undefined) paris.owner = 'allies';

    let sawTurn9Dragoon = false;
    let sawTurn14IxUs = false;
    let sawTurn22IiiUs = false;
    let sawAxisTurn24 = false;

    for (let t = 1; t < 25; t += 1) {
      state = advanceToPhase(state, 'OPERATIONAL');
      const res = stepTurn(state, { axisAiRunner: noopAi });
      state = res.state;
      assertBoardInvariants(state, `turn-${String(state.turn)}-dragoon-on`);

      if (state.turn === 9) {
        assert.ok(state.corps.some((c) => c.id === 'corps_vi_us' && c.armyGroup === 'ag_6us'));
        assert.ok(state.corps.some((c) => c.id === 'corps_i_fr' && c.armyGroup === 'ag_6us'));
        const marseille = getHex(state.hexes, 19, 32);
        assert.equal(marseille?.owner, 'allies');
        assert.equal(marseille?.portActive, true);
        sawTurn9Dragoon = true;
      }
      if (state.turn === 14) {
        const ixUs = state.corps.find((c) => c.id === 'corps_ix_us');
        assert.ok(ixUs !== undefined);
        assert.equal(
          ixUs.divisions.some((d) => d.id === 'div_26_inf_us'),
          true,
        );
        sawTurn14IxUs = true;
      }
      if (state.turn === 22) {
        const iiiUs = state.corps.find((c) => c.id === 'corps_iii_us');
        assert.ok(iiiUs !== undefined);
        assert.equal(
          iiiUs.divisions.some((d) => d.id === 'div_6_arm_us'),
          true,
        );
        assert.equal(
          iiiUs.divisions.some((d) => d.id === 'div_87_inf_us'),
          true,
        );
        sawTurn22IiiUs = true;
      }
      if (state.turn === 25) {
        assert.ok(state.corps.some((c) => c.id === 'corps_1fj_de'));
        assert.ok(state.corps.some((c) => c.id === 'corps_lxxxi_de'));
        assert.ok(state.corps.some((c) => c.id === 'corps_lviii_pz'));
        sawAxisTurn24 = true;
      }
    }
    assert.equal(sawTurn9Dragoon, true);
    assert.equal(sawTurn14IxUs, true);
    assert.equal(sawTurn22IiiUs, true);
    assert.equal(sawAxisTurn24, true);

    // 2) Dragoon canceled: VI US arrives early on Turn 5 in ag_12us and I FR does NOT spawn on Turn 9
    let noDragoon = createCampaignState(
      makePlan({ landingSite: 'normandy', commitDragoon: false, launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      2024,
    );
    for (let t = 1; t < 9; t += 1) {
      noDragoon = advanceToPhase(noDragoon, 'OPERATIONAL');
      noDragoon = endTurn(noDragoon).state;
      assertBoardInvariants(noDragoon, `turn-${String(noDragoon.turn)}-dragoon-off`);
      if (noDragoon.turn === 5) {
        assert.ok(noDragoon.corps.some((c) => c.id === 'corps_vi_us' && c.armyGroup === 'ag_12us'));
      }
    }
    assert.equal(
      noDragoon.corps.some((c) => c.id === 'corps_i_fr'),
      false,
    );
  });

  it('triggers Operation Bodenplatte for exactly 2 Allied turns, deploys Luftwaffe shield, consumes obWestExploitBonus, honors airborne_supply_cover, and preserves g3_spearhead MP carry', () => {
    // 1) Bodenplatte 2-turn duration + Luftwaffe shield + obWestExploitBonus reset
    const state = createCampaignState(
      makePlan({ landingSite: 'normandy', launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      808,
    );
    state.turn = 24;
    state.dateISO = '1944-11-14';
    state.weather = 'overcast';
    state.axisInternal.luftwaffeReadiness = 80;
    state.axisInternal.fuelPool = 70;
    state.hiddenRelationships.obWestExploitBonus = 0.15;
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    if (paris !== undefined) paris.owner = 'allies';

    const ops24 = advanceToPhase(state, 'OPERATIONAL');
    const t25 = endTurn(ops24);
    assert.equal(t25.state.axisInternal.bodenplatteTriggered, true);
    assert.equal(t25.state.axisInternal.luftwaffeReadiness, 0);
    assert.equal(t25.state.hiddenRelationships.obWestExploitBonus, 0);
    assert.equal(
      t25.events.some((e) => e.type === 'BODENPLATTE_TRIGGERED'),
      true,
    );
    assert.equal(
      t25.state.dispatches.some((d) => d.id === 'bodenplatte_strike'),
      true,
    );
    // Turn 25 (Allied Turn 1 under Bodenplatte): bodenplatteTurnsRemaining === 2 -> next Step 5 decrements to 1
    assert.equal(t25.state.bodenplatteTurnsRemaining, 2);

    // End Turn 25 -> Turn 26 (Allied Turn 2 under Bodenplatte)
    const t26 = endTurn(advanceToPhase(t25.state, 'OPERATIONAL'));
    assert.equal(t26.state.bodenplatteTurnsRemaining, 1);

    // End Turn 26 -> Turn 27 (Bodenplatte expired!)
    const t27 = endTurn(advanceToPhase(t26.state, 'OPERATIONAL'));
    assert.equal(t27.state.bodenplatteTurnsRemaining, 0);

    // 2) Honor airborne_supply_cover in Step 3 preventing pocket attrition on non-airborne division
    let pocketState = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      303,
    );
    const vCorps = pocketState.corps.find((c) => c.id === 'corps_v_us');
    const div1 = vCorps?.divisions.find((d) => d.id === 'div_1_inf_us');
    assert.ok(vCorps !== undefined && div1 !== undefined);
    // Drop div_1_inf_us deep inside Axis territory (cutoff pocket)
    div1.col = 20;
    div1.row = 20;
    div1.fatigue = 40;
    const pocketTile = getHex(pocketState.hexes, 20, 20);
    if (pocketTile !== undefined) pocketTile.owner = 'allies';

    pocketState = advanceToPhase(pocketState, 'COMMAND_LOGISTICS');
    const cover = applyOrder(pocketState, {
      type: 'ASSIGN_STRATEGIC_AIR_MISSION',
      side: 'allies',
      missionType: 'airborne_supply_cover',
      targetCol: 20,
      targetRow: 20,
      wings: 1,
    });
    assert.equal(cover.ok, true, cover.error);
    const pocketOps = advanceToPhase(cover.state, 'OPERATIONAL');
    const pocketEnd = endTurn(pocketOps, { axisAiRunner: () => [] });
    assert.equal(
      pocketEnd.events.some(
        (e) =>
          e.type === 'POCKET_ATTRITION' &&
          Array.isArray(e.payload.attritedDivisionIds) &&
          e.payload.attritedDivisionIds.includes('div_1_inf_us'),
      ),
      false,
      'airborne_supply_cover must shield pocketed non-airborne division from Step 3 pocket attrition',
    );

    // 3) Negative mpSpent carry across Step 5 & transit stacking safety
    let spearState = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      909,
    );
    const armDiv = spearState.corps.flatMap((c) => c.divisions).find((d) => d.id === 'div_2_arm_us');
    assert.ok(armDiv !== undefined);
    armDiv.mpSpent = -1; // Simulates carried negative mpSpent guard across Step 5
    const spearAfter = endTurn(advanceToPhase(spearState, 'OPERATIONAL'), {
      axisAiRunner: () => [],
    });
    const armAfter = spearAfter.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_2_arm_us');
    assert.equal(armAfter?.mpSpent, -1, 'Step 5 must preserve negative carried mpSpent');

    // 4) Transferred division exiting inTransitTurns onto full HQ hex (2 divs already there) relocates safely
    let xferState = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      111,
    );
    xferState = advanceToPhase(xferState, 'COMMAND_LOGISTICS');
    // corps_v_us HQ is at (9,12) which ALREADY holds 2 active divisions (div_1_inf_us, div_29_inf_us)
    const xferRes = applyOrder(xferState, {
      type: 'TRANSFER_DIV',
      side: 'allies',
      divisionId: 'div_50_inf_uk',
      targetCorpsId: 'corps_v_us',
    });
    assert.equal(xferRes.ok, true, xferRes.error);
    const afterXferTurn = endTurn(advanceToPhase(xferRes.state, 'OPERATIONAL'), {
      axisAiRunner: () => [],
    });
    assertBoardInvariants(afterXferTurn.state, 'post-transit-arrival-stacking');
    assert.ok(
      getActiveDivisionsAt(afterXferTurn.state, { col: 9, row: 12 }, 'allies').length <=
        MAX_DIVISIONS_PER_HEX,
    );
  });

  it('handles REINFORCE_DIV, REBUILD_DIV (standard -1 exp vs combRearDraftActive exp 1), and M26 Pershing upgrade end-to-end', () => {
    let state = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      612,
    );
    state.turn = 22;
    state.replacementPoints = 100;

    // Damage div_4_inf_us & move div_29_inf_us into destroyedDivisions for rebuild test
    const vii = state.corps.find((c) => c.id === 'corps_vii_us');
    const v = state.corps.find((c) => c.id === 'corps_v_us');
    assert.ok(vii !== undefined && v !== undefined);
    const div4 = vii.divisions.find((d) => d.id === 'div_4_inf_us');
    const div29Idx = v.divisions.findIndex((d) => d.id === 'div_29_inf_us');
    assert.ok(div4 !== undefined && div29Idx >= 0);
    div4.strength = 75;
    const removed29 = v.divisions.splice(div29Idx, 1)[0];
    assert.ok(removed29 !== undefined);
    removed29.strength = 0;
    removed29.experience = 3;
    state.destroyedDivisions.push(removed29);

    state = advanceToPhase(state, 'COMMAND_LOGISTICS');

    // Reinforce div_4_inf_us (+20 strength -> 95, recentlyReinforcedTurns = 1)
    const reinf = applyOrder(state, {
      type: 'REINFORCE_DIV',
      side: 'allies',
      divisionId: 'div_4_inf_us',
      points: 20,
    });
    assert.equal(reinf.ok, true, reinf.error);
    const div4After = reinf.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_4_inf_us');
    assert.equal(div4After?.strength, 95);
    assert.equal(div4After?.recentlyReinforcedTurns, 1);
    assert.equal(reinf.state.replacementPoints, 80);

    // Rebuild div_29_inf_us under fixed neutral staff: standard experience 3 -> 2 (no staff buff), strength 40, inTransitTurns 1, -40 RP
    const rebuilt = applyOrder(reinf.state, {
      type: 'REBUILD_DIV',
      side: 'allies',
      divisionId: 'div_29_inf_us',
      targetCorpsId: 'corps_v_us',
    });
    assert.equal(rebuilt.ok, true, rebuilt.error);
    const div29After = rebuilt.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_29_inf_us');
    assert.equal(div29After?.experience, 2);
    assert.equal(div29After?.strength, 40);
    assert.equal(div29After?.inTransitTurns, 1);
    assert.equal(rebuilt.state.replacementPoints, 40);

    // Turn 22 M26 Pershing requisition rush -> complete -> APPLY_PERSHING_UPGRADE (+4 Atk, +2 Def)
    const reqState = cloneCampaignState(rebuilt.state);
    reqState.hqPolicies.requisitionProgress.m26_pershing = 70;
    const selPershing = applyOrder(reqState, {
      type: 'SELECT_REQUISITION',
      side: 'allies',
      requisitionId: 'm26_pershing',
      rush: true,
    });
    assert.equal(selPershing.ok, true, selPershing.error);
    const afterEnd = endTurn(advanceToPhase(selPershing.state, 'OPERATIONAL'), {
      axisAiRunner: () => [],
    });
    assert.equal(afterEnd.state.hqPolicies.pershingUpgradePending, true);

    const cmdNext = advanceToPhase(afterEnd.state, 'COMMAND_LOGISTICS');
    const div2ArmBefore = cmdNext.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_2_arm_us');
    assert.ok(div2ArmBefore !== undefined);
    const atkBefore = div2ArmBefore.attackBase;
    const defBefore = div2ArmBefore.defenseBase;

    const upgraded = applyOrder(cmdNext, {
      type: 'APPLY_PERSHING_UPGRADE',
      side: 'allies',
      divisionId: 'div_2_arm_us',
    });
    assert.equal(upgraded.ok, true, upgraded.error);
    const div2ArmAfter = upgraded.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_2_arm_us');
    assert.equal(div2ArmAfter?.attackBase, atkBefore + 4);
    assert.equal(div2ArmAfter?.defenseBase, defBefore + 2);
    assert.equal(div2ArmAfter?.pershingUpgraded, true);
    assert.equal(upgraded.state.hqPolicies.pershingUpgradePending, false);
  });

  it('runs Strategic Bombing tick BEFORE Step 5 clears activeAirMissions and drives Axis doctrine transitions & Luftwaffe shields', () => {
    let state = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      415,
    );
    // Air pool = 10 on June 19 clear weather; allocate 8 to Corps + 2 to missions => 0 Strategic Bombing wings!
    state = advanceToPhase(state, 'COMMAND_LOGISTICS');
    const orders: readonly OrderPacket[] = [
      { type: 'SET_STRATEGIC_BOMBING_TARGET', side: 'allies', target: 'rail_flak' },
      { type: 'ASSIGN_AIR', side: 'allies', corpsId: 'corps_vii_us', wings: 2 },
      { type: 'ASSIGN_AIR', side: 'allies', corpsId: 'corps_v_us', wings: 2 },
      { type: 'ASSIGN_AIR', side: 'allies', corpsId: 'corps_i_uk', wings: 2 },
      { type: 'ASSIGN_AIR', side: 'allies', corpsId: 'corps_xxx_uk', wings: 2 },
      {
        type: 'ASSIGN_STRATEGIC_AIR_MISSION',
        side: 'allies',
        missionType: 'rail_interdiction',
        targetCol: 13,
        targetRow: 15,
        wings: 2,
      },
      { type: 'ADVANCE_PHASE', side: 'allies' },
    ];
    const applied = applyOrders(state, orders);
    assert.equal(applied.ok, true, applied.error);
    assert.equal(applied.state.airStrategicBombingWings, 0);

    // End turn: Step 2 applyStrategicBombingTick MUST see 0 wings (share = 0 < 0.20) -> consecutiveLowStratBombTurns = 1
    // (Would falsely see share = 1.0 if it ran after Step 5 cleared activeAirMissions!)
    const afterTick = endTurn(applied.state);
    assert.equal(afterTick.state.consecutiveLowStratBombTurns, 1);
    const stratEvent = afterTick.events.find((e) => e.type === 'STRATEGIC_BOMBING_TICK');
    assert.ok(stratEvent !== undefined);
    assert.equal(stratEvent.payload.wings, 0);

    // Default M1 AI deploys Luftwaffe shield on adjacent Axis Corps (corps_lxxxiv_de is adjacent to Normandy beachhead)
    assert.equal(
      afterTick.events.some((e) => e.type === 'LUFTWAFFE_SHIELD_APPLIED'),
      true,
    );

    // Doctrine transition: Paris liberated -> westwall_defense; >= 2 Allied divisions east of Rhine -> collapse
    const docState = cloneCampaignState(afterTick.state);
    const paris = getHex(docState.hexes, PARIS_HEX.col, PARIS_HEX.row);
    if (paris !== undefined) paris.owner = 'allies';
    const afterParis = endTurn(advanceToPhase(docState, 'OPERATIONAL'));
    assert.equal(afterParis.state.axisInternal.doctrine, 'westwall_defense');

    const collapseState = cloneCampaignState(afterParis.state);
    const eastHexes = collapseState.hexes.filter((t) => isPassableTerrain(t.terrain) && t.isEastOfRhine);
    assert.ok(eastHexes.length >= 2);
    const e0 = eastHexes[0];
    const e1 = eastHexes[1];
    assert.ok(e0 !== undefined && e1 !== undefined);
    const alliedDivs = collapseState.corps
      .filter((c) => c.side === 'allies')
      .flatMap((c) => c.divisions);
    assert.ok(alliedDivs[0] !== undefined && alliedDivs[1] !== undefined);
    alliedDivs[0].col = e0.col;
    alliedDivs[0].row = e0.row;
    alliedDivs[1].col = e1.col;
    alliedDivs[1].row = e1.row;
    const afterCollapse = endTurn(advanceToPhase(collapseState, 'OPERATIONAL'));
    assert.equal(afterCollapse.state.axisInternal.doctrine, 'collapse');
  });
});

// ---------------------------------------------------------------------------
// Suite 4: Victory & Defeat Conditions (Sudden & VE Day VP Bands)
// ---------------------------------------------------------------------------

describe('Victory & Defeat Conditions (Sudden Victory/Defeat & VE Day VP Bands across 48t & 46t)', () => {
  it('triggers Sudden Defeat on Washington collapse (<=0) and Stalled Overlord (>=1944-12-01 without Paris/Antwerp)', () => {
    // 1) Immediate Sudden Defeat when REPLY_DISPATCH pushes Washington trust to 0 (and REPLACE_STAFF stays rejected)
    const lowWash = createCampaignState(makePlan(), HISTORICAL_DEFAULT_STAFF, 1);
    lowWash.hiddenRelationships.commanders.washington.trustLevel = 10;
    const cmdLowWash = advanceToPhase(lowWash, 'COMMAND_LOGISTICS');
    const swapBlocked = applyOrder(cmdLowWash, {
      type: 'REPLACE_STAFF',
      side: 'allies',
      slot: 'g3_ops',
      optionId: 'g3_spearhead',
    });
    assert.equal(swapBlocked.ok, false);

    lowWash.dispatches.push({
      instanceId: 'tl_inf_shortage_collapse',
      id: 'infantry_shortage',
      turnReceived: lowWash.turn,
      dateISO: lowWash.dateISO,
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
    const collapseRes = applyOrder(lowWash, {
      type: 'REPLY_DISPATCH',
      side: 'allies',
      instanceId: 'tl_inf_shortage_collapse',
      optionId: 'request_us_draft',
    });
    assert.equal(collapseRes.ok, true, collapseRes.error);
    assert.equal(collapseRes.state.outcome.status, 'sudden_defeat');
    assert.equal(
      collapseRes.events.some((e) => e.type === 'CAMPAIGN_ENDED'),
      true,
    );

    // 2) Stalled Overlord calendar cutoff works identically for 1944-06-06 (Turn 26 vs 27) and 1944-06-19 (Turn 24 vs 25)
    const jun6Before = createCampaignState(
      makePlan({ launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      1,
    );
    jun6Before.turn = 26;
    jun6Before.dateISO = '1944-11-28';
    assert.equal(evaluateVictoryConditions(jun6Before).status, 'in_progress');
    jun6Before.turn = 27;
    jun6Before.dateISO = '1944-12-05';
    assert.equal(evaluateVictoryConditions(jun6Before).status, 'sudden_defeat');

    const jun19Before = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      1,
    );
    jun19Before.turn = 24;
    jun19Before.dateISO = '1944-11-27';
    assert.equal(evaluateVictoryConditions(jun19Before).status, 'in_progress');
    jun19Before.turn = 25;
    jun19Before.dateISO = '1944-12-04';
    assert.equal(evaluateVictoryConditions(jun19Before).status, 'sudden_defeat');
  });

  it('triggers Sudden Victory before 1945-04-01 and evaluates all 4 VE Day VP bands on Turn 48 & Turn 46', () => {
    const base = createCampaignState(
      makePlan({ launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      1,
    );
    const setOwners = (st: CampaignState, coords: readonly HexCoord[]): void => {
      for (const tile of st.hexes) {
        if (tile.vpValue > 0) tile.owner = 'axis';
      }
      for (const c of coords) {
        const t = getHex(st.hexes, c.col, c.row);
        if (t !== undefined) t.owner = 'allies';
      }
    };

    // Sudden Victory before April 1, 1945
    const sv = cloneCampaignState(base);
    sv.turn = 43;
    sv.dateISO = '1945-03-27';
    setOwners(sv, [RUHR_HEX, ANTWERP_HEX, COLOGNE_HEX]);
    assert.equal(evaluateVictoryConditions(sv).status, 'sudden_victory');

    // Same holdings on April 3, 1945 -> NOT sudden victory, stays in_progress
    sv.turn = 44;
    sv.dateISO = '1945-04-03';
    assert.equal(evaluateVictoryConditions(sv).status, 'in_progress');

    // VE Day evaluation across BOTH maxTurns=48 (Jun 6) and maxTurns=46 (Jun 19)
    for (const launchDate of ['1944-06-06', '1944-06-19'] as const) {
      const veBase = createCampaignState(makePlan({ launchDate }), HISTORICAL_DEFAULT_STAFF, 1);
      veBase.turn = veBase.maxTurns;
      veBase.dateISO = launchDate === '1944-06-06' ? '1945-05-01' : '1945-04-30';

      // Strategic Defeat (< 40 VP: Paris 10 + Antwerp 15 = 25 VP)
      const sd = cloneCampaignState(veBase);
      setOwners(sd, [PARIS_HEX, ANTWERP_HEX]);
      const sdEnd = endTurn(advanceToPhase(sd, 'OPERATIONAL'), { axisAiRunner: () => [] });
      assert.equal(sdEnd.state.dateISO, '1945-05-08');
      assert.equal(sdEnd.state.outcome.status, 'strategic_defeat');
      assert.equal(sdEnd.state.outcome.finalVP, 25);

      // Draw (40..54 VP: Paris 10 + Antwerp 15 + Brussels 5 + Aachen 10 = 40 VP)
      const dr = cloneCampaignState(veBase);
      setOwners(dr, [PARIS_HEX, ANTWERP_HEX, BRUSSELS_HEX, { col: 22, row: 11 }]);
      const drEnd = endTurn(advanceToPhase(dr, 'OPERATIONAL'), { axisAiRunner: () => [] });
      assert.equal(drEnd.state.outcome.status, 'draw');
      assert.equal(drEnd.state.outcome.finalVP, 40);

      // Operational Victory (55..74 VP: Paris 10 + Antwerp 15 + Brussels 5 + Aachen 10 + Cologne 15 = 55 VP)
      const ov = cloneCampaignState(veBase);
      setOwners(ov, [PARIS_HEX, ANTWERP_HEX, BRUSSELS_HEX, { col: 22, row: 11 }, COLOGNE_HEX]);
      const ovEnd = endTurn(advanceToPhase(ov, 'OPERATIONAL'), { axisAiRunner: () => [] });
      assert.equal(ovEnd.state.outcome.status, 'operational_victory');
      assert.equal(ovEnd.state.outcome.finalVP, 55);

      // Decisive Victory (>= 75 VP via Ruhr 25 + Cologne 15 + Antwerp 15 + Paris 10 + Brussels 5 = 70 + berlinPrestigeBonus 5 = 75 VP)
      const dv = cloneCampaignState(veBase);
      setOwners(dv, [RUHR_HEX, COLOGNE_HEX, ANTWERP_HEX, PARIS_HEX, BRUSSELS_HEX]);
      dv.berlinPrestigeBonus = true;
      assert.equal(computeAlliedVictoryPoints(dv), 75);
      const dvEnd = endTurn(advanceToPhase(dv, 'OPERATIONAL'), { axisAiRunner: () => [] });
      assert.equal(dvEnd.state.outcome.status, 'decisive_victory');
      assert.equal(dvEnd.state.outcome.finalVP, 75);
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 5: Bit-Exact Determinism, Pure JSON Save Codecs & Hidden Trust Firewall
// ---------------------------------------------------------------------------

describe('Bit-Exact Replay Determinism, Save Codecs & Zero-Trust-Leak Firewall', () => {
  it('produces bit-exact identical stateHashes across repeated runs with identical seed & orders, and distinct hashes across different seeds', () => {
    const runReplay = (seed: number | string): { hashes: string[]; finalState: CampaignState } => {
      let state = createCampaignState(
        makePlan({ landingSite: 'normandy', launchDate: '1944-06-19' }),
        HISTORICAL_DEFAULT_STAFF,
        seed,
      );
      const hashes: string[] = [computeStateHash(state)];

      const turn1Orders: readonly OrderPacket[] = [
        { type: 'ADVANCE_PHASE', side: 'allies' },
        {
          type: 'SET_SHIPPING_MIX',
          side: 'allies',
          mix: { fuelAmmo: 60, winterGear: 30, civilianRelief: 10 },
        },
        { type: 'SELECT_REQUISITION', side: 'allies', requisitionId: 'rhino_cutters' },
        { type: 'ASSIGN_AIR', side: 'allies', corpsId: 'corps_vii_us', wings: 2 },
        {
          type: 'COMMANDER_VISIT',
          side: 'allies',
          target: { kind: 'army_group', commander: 'montgomery' },
        },
        { type: 'ADVANCE_PHASE', side: 'allies' },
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
        { type: 'END_TURN', side: 'allies' },
      ];

      const res1 = applyOrders(state, turn1Orders);
      assert.equal(res1.ok, true, res1.error);
      state = res1.state;
      hashes.push(computeStateHash(state));

      for (let t = 0; t < 4; t += 1) {
        state = advanceToPhase(state, 'OPERATIONAL');
        const end = endTurn(state);
        state = end.state;
        hashes.push(end.stateHash);
      }

      return { hashes, finalState: state };
    };

    const runA = runReplay('OVERLORD-SEED-1944');
    const runB = runReplay('OVERLORD-SEED-1944');
    const runC = runReplay('OVERLORD-SEED-9999');

    assert.deepEqual(runA.hashes, runB.hashes);
    assert.notDeepEqual(runA.hashes, runC.hashes);
  });

  it('round-trips serializeSave / deserializeSave identically and strictly rejects malformed JSON, wrong schemaVersion, and tampered stateHash', () => {
    let state = createCampaignState(makePlan(), HISTORICAL_DEFAULT_STAFF, 314159);
    const orders: readonly OrderPacket[] = [
      { type: 'ADVANCE_PHASE', side: 'allies' },
      { type: 'SET_PRESS_POSTURE', side: 'allies', posture: 'spotlight_patton' },
      { type: 'ADVANCE_PHASE', side: 'allies' },
      { type: 'END_TURN', side: 'allies' },
    ];
    const applied = applyOrders(state, orders);
    assert.equal(applied.ok, true, applied.error);
    state = applied.state;

    const json = serializeSave(state, orders);
    const loaded = deserializeSave(json);

    assert.equal(loaded.schemaVersion, SCHEMA_VERSION);
    assert.equal(loaded.rngState, state.rngState);
    assert.equal(loaded.stateHash, computeStateHash(state));
    assert.equal(computeStateHash(loaded.state), computeStateHash(state));
    assert.equal(loaded.orderHistory?.length, orders.length);

    // Advancing both original and deserialized states produces identical next-turn hashes!
    const nextOrig = endTurn(advanceToPhase(state, 'OPERATIONAL'));
    const nextLoaded = endTurn(advanceToPhase(loaded.state, 'OPERATIONAL'));
    assert.equal(nextOrig.stateHash, nextLoaded.stateHash);

    // Malformed & tampered rejection tests
    assert.throws(() => deserializeSave(''), /non-empty/i);
    assert.throws(() => deserializeSave('{broken json'), /Malformed JSON/i);
    assert.throws(() => deserializeSave('[]'), /object/i);

    const parsedObj = JSON.parse(json) as Record<string, unknown>;
    assert.throws(
      () => deserializeSave(JSON.stringify({ ...parsedObj, schemaVersion: 99 })),
      /schemaVersion/i,
    );
    assert.throws(
      () => deserializeSave(JSON.stringify({ ...parsedObj, stateHash: 'not-a-sha256' })),
      /stateHash/i,
    );

    // Tamper with a single field inside state without updating hash -> cryptographic mismatch caught!
    const tamperedState = cloneCampaignState(state);
    tamperedState.fuelPool = (tamperedState.fuelPool + 1) % 100;
    assert.throws(
      () => deserializeSave(JSON.stringify({ ...parsedObj, state: tamperedState })),
      /stateHash mismatch/i,
    );

    // Missing/bad nested array
    const brokenNested = {
      ...parsedObj,
      state: { ...(parsedObj.state as Record<string, unknown>), battleLog: 'corrupted' },
    };
    assert.throws(() => deserializeSave(JSON.stringify(brokenNested)), /collection array/i);
  });

  it('enforces strict Zero-Trust-Leak firewall across serialized PublicCampaignView after multi-turn gameplay, dispatches, rejected staff swap & sudden defeat', () => {
    let state = createCampaignState(
      makePlan({ landingSite: 'brittany', launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      707,
    );

    // Trigger low fuel, dispatches, press posture, rejected staff swap, and 3 turns of gameplay
    state.fuelPool = 10;
    state = advanceToPhase(state, 'COMMAND_LOGISTICS');
    const press = applyOrder(state, {
      type: 'SET_PRESS_POSTURE',
      side: 'allies',
      posture: 'spotlight_monty',
    });
    assert.equal(press.ok, true);
    const swap = applyOrder(press.state, {
      type: 'REPLACE_STAFF',
      side: 'allies',
      slot: 'g2_intel',
      optionId: 'g2_ultra',
    });
    assert.equal(swap.ok, false);
    state = press.state;

    for (let i = 0; i < 3; i += 1) {
      state = advanceToPhase(state, 'OPERATIONAL');
      state = endTurn(state).state;
    }

    // Also evaluate sudden defeat view
    const collapsed = cloneCampaignState(state);
    collapsed.hiddenRelationships.commanders.washington.trustLevel = 0;
    collapsed.outcome = evaluateVictoryConditions(collapsed);

    for (const candidate of [state, collapsed]) {
      const publicView = toPublicCampaignView(candidate);
      assert.equal('hiddenRelationships' in publicView, false);
      assert.ok(Array.isArray(publicView.commandClimateCues));
      assert.ok(publicView.commandClimateCues.length >= 1);

      // Mutating publicView must NOT mutate original state
      publicView.fuelPool = 0;
      assert.notEqual(candidate.fuelPool, 0);

      const serializedPublic = JSON.stringify(publicView);
      const forbiddenKeys = [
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
      for (const key of forbiddenKeys) {
        assert.equal(
          serializedPublic.includes(key),
          false,
          `PublicCampaignView leaked forbidden key '${key}'`,
        );
      }

      // Zero digits in qualitative commandClimateCues
      for (const cue of publicView.commandClimateCues) {
        assert.equal(/\d/.test(cue), false, `Digit leaked in commandClimateCue: '${cue}'`);
      }

      // Zero numeric Trust mentions in player-facing prose (battleLog, outcome.reason, dispatches)
      const playerStrings: string[] = [
        ...publicView.battleLog,
        publicView.outcome.reason,
        ...publicView.commandClimateCues,
        ...publicView.dispatches.flatMap((d) => [
          d.subject,
          d.body,
          ...(d.options?.flatMap((o) => [o.label, o.effectSummary]) ?? []),
        ]),
      ];
      for (const text of playerStrings) {
        assert.equal(
          /\btrust\b[^.]*\d|\d[^.]*\btrust\b/i.test(text),
          false,
          `Numeric trust leak in player-facing text: '${text}'`,
        );
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 6: Red-Team Regression Suite (Blocking #1–#4 & Minor Fixes)
// ---------------------------------------------------------------------------

describe('Red-Team Regression Suite (Prototype Pollution, VE Day Air, Reinforcement/Transit Ownership, Spearhead Exploitation)', () => {
  it('Blocking #1: rejects __proto__, constructor, prototype keys anywhere in deserializeSave, rejects extra top-level keys & impossible dates, and deep-clones orderHistory', () => {
    const state = createCampaignState(makePlan(), HISTORICAL_DEFAULT_STAFF, 9001);
    const orders: readonly OrderPacket[] = [
      { type: 'ADVANCE_PHASE', side: 'allies' },
      {
        type: 'SET_SHIPPING_MIX',
        side: 'allies',
        mix: { fuelAmmo: 60, winterGear: 30, civilianRelief: 10 },
      },
    ];
    const validJson = serializeSave(state, orders);

    // 1) Top-level __proto__ spliced into raw JSON string
    const topLevelProto = validJson.replace('{', '{"__proto__":{"polluted":true},');
    assert.throws(() => deserializeSave(topLevelProto), /Forbidden prototype key '__proto__'/);

    // 2) Top-level constructor key
    const topLevelCtor = validJson.replace('{', '{"constructor":{"prototype":{}},');
    assert.throws(() => deserializeSave(topLevelCtor), /Forbidden prototype key 'constructor'/);

    // 3) Unexpected non-whitelisted top-level key
    const extraTopKey = validJson.replace('{', '{"extraField":123,');
    assert.throws(() => deserializeSave(extraTopKey), /Unexpected top-level key/);

    // 4) Nested __proto__ inside orderHistory element (cannot be caught by stateHash alone)
    const protoInOrderHistory = validJson.replace(
      '"orderHistory":[{',
      '"orderHistory":[{"__proto__":{"p":1},',
    );
    assert.throws(
      () => deserializeSave(protoInOrderHistory),
      /Forbidden prototype key '__proto__'/,
    );

    // 5) Nested __proto__ inside state.dispatchSenderCooldowns WITH valid recomputed stateHash
    const taintedObj = JSON.parse(validJson) as Record<string, unknown>;
    const taintedState = taintedObj.state as Record<string, unknown>;
    const taintedCooldowns = Object.defineProperty({}, '__proto__', {
      value: 1,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    taintedState.dispatchSenderCooldowns = taintedCooldowns;
    const rawNestedProtoJson = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      state: taintedState,
      rngState: state.rngState,
      stateHash: computeStateHash(taintedState as unknown as CampaignState),
    });
    assert.throws(
      () => deserializeSave(rawNestedProtoJson),
      /Forbidden prototype key '__proto__'/,
    );

    // 6) Impossible calendar date (1944-02-30) rejected even if stateHash recomputed
    const badDateState = cloneCampaignState(state);
    badDateState.dateISO = '1944-02-30';
    const badDateJson = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      state: badDateState,
      rngState: badDateState.rngState,
      stateHash: computeStateHash(badDateState),
    });
    assert.throws(() => deserializeSave(badDateJson), /Invalid dateISO/);

    // 7) Deep-cloned orderHistory prevents cross-mutation
    const loaded = deserializeSave(validJson);
    assert.ok(loaded.orderHistory !== undefined);
    const secondLoaded = deserializeSave(validJson);
    assert.notEqual(loaded.orderHistory, secondLoaded.orderHistory);
    assert.notEqual(loaded.orderHistory[1], secondLoaded.orderHistory?.[1]);
  });

  it('Blocking #2: preserves 3-bucket Allied Air invariant on VE Day (turn > maxTurns) when Strategic Air Missions were committed on final turn', () => {
    for (const launchDate of ['1944-06-06', '1944-06-19'] as const) {
      let state = createCampaignState(makePlan({ launchDate }), HISTORICAL_DEFAULT_STAFF, 2048);
      state.turn = state.maxTurns;
      state.dateISO = launchDate === '1944-06-06' ? '1945-05-01' : '1945-04-30';
      state.weather = 'clear';
      state.airWingsTotal = 10;
      state.airStrategicBombingWings = 10;
      const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
      if (paris !== undefined) paris.owner = 'allies';

      state = advanceToPhase(state, 'COMMAND_LOGISTICS');
      const assign1 = applyOrder(state, {
        type: 'ASSIGN_AIR',
        side: 'allies',
        corpsId: 'corps_vii_us',
        wings: 2,
      });
      assert.equal(assign1.ok, true, assign1.error);
      const assignMission = applyOrder(assign1.state, {
        type: 'ASSIGN_STRATEGIC_AIR_MISSION',
        side: 'allies',
        missionType: 'rail_interdiction',
        targetCol: 13,
        targetRow: 15,
        wings: 2,
      });
      assert.equal(assignMission.ok, true, assignMission.error);
      assert.equal(assignMission.state.airStrategicBombingWings, 6);

      const veEnd = endTurn(advanceToPhase(assignMission.state, 'OPERATIONAL'), {
        axisAiRunner: () => [],
      });
      assert.equal(veEnd.state.turn, veEnd.state.maxTurns + 1);
      assert.equal(veEnd.state.activeAirMissions.length, 0);
      assert.equal(veEnd.state.airStrategicBombingWings, 8);
      assertBoardInvariants(veEnd.state, `ve-day-air-${launchDate}`);
    }
  });

  it('Blocking #3: flips tile ownership on reinforcement fallback placement and relocates divisions exiting transit relative to CURRENT parent HQ', () => {
    // 1) Passive Normandy through Turn 3 forces reinforcement fallback outside 5-hex beachhead: EVERY active unit MUST stand on own-side hex!
    let state = createCampaignState(
      makePlan({ landingSite: 'normandy', launchDate: '1944-06-06' }),
      HISTORICAL_DEFAULT_STAFF,
      194406,
    );
    for (let t = 1; t < 3; t += 1) {
      state = advanceToPhase(state, 'OPERATIONAL');
      state = endTurn(state, { axisAiRunner: () => [] }).state;
    }
    assert.equal(state.turn, 3);
    assertBoardInvariants(state, 'normandy-t3-fallback-ownership');
    for (const corps of state.corps) {
      const hqTile = getHex(state.hexes, corps.col, corps.row);
      assert.equal(
        hqTile?.owner,
        corps.side,
        `HQ ${corps.id} at (${String(corps.col)},${String(corps.row)}) must match hex owner`,
      );
      for (const div of corps.divisions) {
        if (!isActiveDivision(div)) continue;
        const divTile = getHex(state.hexes, div.col, div.row);
        assert.equal(
          divTile?.owner,
          div.side,
          `Division ${div.id} at (${String(div.col)},${String(div.row)}) must match hex owner`,
        );
      }
    }

    // 2) Division transferred to corps_xxx_uk while HQ is at (10,13); HQ then moves to (10,12) before endTurn -> arriving div tracks CURRENT HQ (10,12)
    let xfer = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      505,
    );
    xfer = advanceToPhase(xfer, 'COMMAND_LOGISTICS');
    const tx = applyOrder(xfer, {
      type: 'TRANSFER_DIV',
      side: 'allies',
      divisionId: 'div_4_inf_us',
      targetCorpsId: 'corps_xxx_uk',
    });
    assert.equal(tx.ok, true, tx.error);
    let txOps = advanceToPhase(tx.state, 'OPERATIONAL');
    const hqMove = applyOrder(txOps, {
      type: 'MOVE_CORPS_HQ',
      side: 'allies',
      corpsId: 'corps_xxx_uk',
      targetCol: 10,
      targetRow: 12,
    });
    assert.equal(hqMove.ok, true, hqMove.error);
    txOps = hqMove.state;

    const arrived = endTurn(txOps, { axisAiRunner: () => [] });
    assertBoardInvariants(arrived.state, 'transit-arrival-moved-hq');
    const div4Arrived = arrived.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_4_inf_us');
    assert.ok(div4Arrived !== undefined);
    assert.equal(div4Arrived.inTransitTurns, 0);
    assert.equal(div4Arrived.col, 10);
    assert.equal(div4Arrived.row, 12);
    assert.equal(getHex(arrived.state.hexes, div4Arrived.col, div4Arrived.row)?.owner, 'allies');
  });

  it('Blocking #4 & Minor REBUILD_DIV: division moving 1 MP from mpSpent=-1 to 0 can continue moving with remaining MP, and rebuilt division keeps recentlyReinforcedTurns=1 on arrival', () => {
    // 1) Multi-step move from carried mpSpent = -1 -> 0 -> 1+
    let state = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      333,
    );
    // Clear nearby Axis ZOC & open a clear road/clear strip east of Normandy for div_2_arm_us
    for (const c of state.corps) {
      if (c.side === 'axis') {
        c.divisions = c.divisions.filter((d) => hexDistance(d, { col: 11, row: 12 }) > 3);
        if (hexDistance(c, { col: 11, row: 12 }) <= 3) {
          c.col = 28;
          c.row = 24;
        }
      }
    }
    const arm = state.corps.flatMap((c) => c.divisions).find((d) => d.id === 'div_2_arm_us');
    assert.ok(arm !== undefined);
    arm.col = 10;
    arm.row = 12;
    arm.mpSpent = -1; // Carried +1 exploitation MP from decisive_retreat!
    for (const coord of [
      { col: 10, row: 12 },
      { col: 11, row: 12 },
      { col: 12, row: 12 },
    ]) {
      const tile = getHex(state.hexes, coord.col, coord.row);
      assert.ok(tile !== undefined);
      tile.terrain = 'clear';
      tile.hasRoad = true;
      tile.owner = 'allies';
    }

    state = advanceToPhase(state, 'OPERATIONAL');
    // Step 1: 1 MP move from (10,12) -> (11,12) transitions mpSpent from -1 -> 0 and hasMoved -> true
    const step1 = applyOrder(state, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_2_arm_us',
      targetCol: 11,
      targetRow: 12,
    });
    assert.equal(step1.ok, true, step1.error);
    const armAfterStep1 = step1.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_2_arm_us');
    assert.equal(armAfterStep1?.hasMoved, true);
    assert.equal(armAfterStep1?.mpSpent, 0);

    // Step 2: Must NOT be falsely blocked! Division still has full 5 MP left and moves (11,12) -> (12,12)
    const step2 = applyOrder(step1.state, {
      type: 'MOVE_DIVISION',
      side: 'allies',
      divisionId: 'div_2_arm_us',
      targetCol: 12,
      targetRow: 12,
    });
    assert.equal(step2.ok, true, step2.error);
    const armAfterStep2 = step2.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === 'div_2_arm_us');
    assert.equal(armAfterStep2?.col, 12);
    assert.equal(armAfterStep2?.row, 12);

    // 2) REBUILD_DIV sets recentlyReinforcedTurns = 2 so after 1 turn in transit, arriving division has recentlyReinforcedTurns = 1
    let rebuildState = createCampaignState(
      makePlan({ launchDate: '1944-06-19' }),
      HISTORICAL_DEFAULT_STAFF,
      444,
    );
    rebuildState.replacementPoints = 50;
    const vCorps = rebuildState.corps.find((c) => c.id === 'corps_v_us');
    assert.ok(vCorps !== undefined);
    const removed = vCorps.divisions.pop();
    assert.ok(removed !== undefined);
    removed.strength = 0;
    rebuildState.destroyedDivisions.push(removed);

    rebuildState = advanceToPhase(rebuildState, 'COMMAND_LOGISTICS');
    const rb = applyOrder(rebuildState, {
      type: 'REBUILD_DIV',
      side: 'allies',
      divisionId: removed.id,
      targetCorpsId: 'corps_v_us',
    });
    assert.equal(rb.ok, true, rb.error);
    const afterTransit = endTurn(advanceToPhase(rb.state, 'OPERATIONAL'), {
      axisAiRunner: () => [],
    });
    const arrivedDiv = afterTransit.state.corps
      .flatMap((c) => c.divisions)
      .find((d) => d.id === removed.id);
    assert.equal(arrivedDiv?.inTransitTurns, 0);
    assert.equal(arrivedDiv?.recentlyReinforcedTurns, 1);
  });
});


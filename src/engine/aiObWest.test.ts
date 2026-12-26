import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ANTWERP_HEX,
  COLOGNE_HEX,
  HISTORICAL_DEFAULT_STAFF,
  MAP_HEX_COUNT,
  MAX_DIVISIONS_PER_CORPS,
  MAX_DIVISIONS_PER_HEX,
  MAX_HQS_PER_HEX,
  PARIS_HEX,
  RUHR_HEX,
  SCHELDT_ESTUARY_HEXES,
} from './types.ts';
import type {
  CampaignState,
  Corps,
  Division,
  GameEvent,
  HexCoord,
  OverlordPlan,
  Side,
} from './types.ts';
import { SeededRNG, computeStateHash } from './rng.ts';
import {
  getActiveDivisionsAt,
  getHex,
  hexDistance,
  hexKey,
  isActiveDivision,
  isArmoredClass,
  isInBounds,
  isPassableTerrain,
  isScheldtCleared,
  refreshCommandRadius,
  updateAntwerpPortStatus,
} from './hexMath.ts';
import {
  OB_WEST_UTILITY_WEIGHTS,
  evaluateObWestDoctrine,
  planObWestCorpsAnchors,
  runObWestAi,
  scoreAxisDivisionHex,
} from './aiObWest.ts';
import {
  applyOrder,
  cloneCampaignState,
  createCampaignState,
  endTurn,
  toPublicCampaignView,
} from './turnLoop.ts';

// ---------------------------------------------------------------------------
// Test Helpers & Strict Invariant Assertions
// ---------------------------------------------------------------------------

const BASTOGNE_HEX: HexCoord = { col: 21, row: 13 };
const ARDENNES_HEX: HexCoord = { col: 20, row: 12 };
const METZ_HEX: HexCoord = { col: 22, row: 16 };
const BELFORT_HEX: HexCoord = { col: 23, row: 20 };

const FORBIDDEN_TRUST_TOKENS: readonly string[] = [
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

function makeState(
  planOverrides: Partial<OverlordPlan> = {},
  seed: number | string = 1944,
): CampaignState {
  const plan: OverlordPlan = {
    landingSite: 'normandy',
    commitDragoon: true,
    launchDate: '1944-06-06',
    ...planOverrides,
  };
  return createCampaignState(plan, HISTORICAL_DEFAULT_STAFF, seed);
}

function advanceToOperational(state: CampaignState): CampaignState {
  let cur = state;
  if (cur.phase === 'BRIEFING') {
    for (const msg of cur.dispatches) {
      if (msg.requiresReply && !msg.resolved && msg.turnReceived === cur.turn) {
        const opt = msg.options?.[0];
        assert.ok(opt !== undefined);
        const r = applyOrder(cur, {
          type: 'REPLY_DISPATCH',
          side: 'allies',
          instanceId: msg.instanceId,
          optionId: opt.id,
        });
        assert.equal(r.ok, true, r.error);
        cur = r.state;
      }
    }
    const r1 = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(r1.ok, true, r1.error);
    cur = r1.state;
  }
  if (cur.phase === 'COMMAND_LOGISTICS') {
    const r2 = applyOrder(cur, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(r2.ok, true, r2.error);
    cur = r2.state;
  }
  return cur;
}

function resetAxisActionFlags(state: CampaignState): void {
  for (const corps of state.corps) {
    if (corps.side !== 'axis') continue;
    corps.hasMoved = false;
    corps.hasAttacked = false;
    corps.hqMpSpent = 0;
    corps.luftwaffeShielded = false;
    for (const div of corps.divisions) {
      div.hasMoved = false;
      div.hasAttacked = false;
      div.mpSpent = 0;
    }
  }
}

function assertBoardAndTrustInvariants(
  state: CampaignState,
  events: readonly GameEvent[],
  label: string,
): void {
  assert.equal(state.hexes.length, MAP_HEX_COUNT, `${label}: hex count mismatch`);

  const sideOccupancy = new Map<string, Side>();
  const hqCounts = new Map<string, number>();
  const divCounts = new Map<string, number>();

  for (const corps of state.corps) {
    assert.ok(
      corps.divisions.length <= MAX_DIVISIONS_PER_CORPS,
      `${label}: ${corps.id} exceeds max divisions per corps`,
    );
    assert.equal(isInBounds(corps.col, corps.row), true, `${label}: HQ ${corps.id} OOB`);
    const hqTile = getHex(state.hexes, corps.col, corps.row);
    assert.ok(
      hqTile !== undefined && isPassableTerrain(hqTile.terrain),
      `${label}: HQ ${corps.id} on impassable hex`,
    );
    assert.equal(
      hqTile.owner,
      corps.side,
      `${label}: HQ ${corps.id} (${corps.side}) sits on ${hqTile.owner} tile (${String(corps.col)},${String(corps.row)})`,
    );

    const hqKey = hexKey(corps.col, corps.row);
    const existingHqSide = sideOccupancy.get(hqKey);
    assert.ok(
      existingHqSide === undefined || existingHqSide === corps.side,
      `${label}: mixed-side collision at HQ ${hqKey}`,
    );
    sideOccupancy.set(hqKey, corps.side);

    const hqCount = (hqCounts.get(hqKey) ?? 0) + 1;
    assert.ok(hqCount <= MAX_HQS_PER_HEX, `${label}: HQ stacking violation at ${hqKey}`);
    hqCounts.set(hqKey, hqCount);

    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      assert.equal(isInBounds(div.col, div.row), true, `${label}: div ${div.id} OOB`);
      const divTile = getHex(state.hexes, div.col, div.row);
      assert.ok(
        divTile !== undefined && isPassableTerrain(divTile.terrain),
        `${label}: div ${div.id} on impassable hex`,
      );
      assert.equal(
        divTile.owner,
        div.side,
        `${label}: div ${div.id} (${div.side}) sits on ${divTile.owner} tile (${String(div.col)},${String(div.row)})`,
      );

      const dKey = hexKey(div.col, div.row);
      const existingDivSide = sideOccupancy.get(dKey);
      assert.ok(
        existingDivSide === undefined || existingDivSide === div.side,
        `${label}: mixed-side collision at div ${dKey}`,
      );
      sideOccupancy.set(dKey, div.side);

      const dCount = (divCounts.get(dKey) ?? 0) + 1;
      assert.ok(dCount <= MAX_DIVISIONS_PER_HEX, `${label}: div stacking violation at ${dKey}`);
      divCounts.set(dKey, dCount);
    }
  }

  // Hidden-Trust firewall across events, battleLog, and PublicCampaignView
  const eventJson = JSON.stringify(events);
  for (const token of FORBIDDEN_TRUST_TOKENS) {
    assert.equal(
      eventJson.includes(token),
      false,
      `${label}: GameEvent payload leaked internal key '${token}'`,
    );
  }
  const numericTrustRe = /\btrust\b[^.\n]*\d|\d[^.\n]*\btrust\b|\btrust\s*[:=]/i;
  for (const line of state.battleLog) {
    for (const token of FORBIDDEN_TRUST_TOKENS) {
      assert.equal(
        line.includes(token),
        false,
        `${label}: battleLog leaked internal key '${token}' in '${line}'`,
      );
    }
    assert.equal(numericTrustRe.test(line), false, `${label}: battleLog leaked numeric trust '${line}'`);
  }
  const pub = toPublicCampaignView(state);
  const pubJson = JSON.stringify(pub);
  for (const token of FORBIDDEN_TRUST_TOKENS) {
    assert.equal(pubJson.includes(token), false, `${label}: PublicCampaignView leaked '${token}'`);
  }
}

function setHexOwner(state: CampaignState, coord: HexCoord, owner: Side): void {
  const tile = getHex(state.hexes, coord.col, coord.row);
  assert.ok(tile !== undefined);
  tile.owner = owner;
}

function getCorps(state: CampaignState, corpsId: string): Corps {
  const corps = state.corps.find((c) => c.id === corpsId);
  assert.ok(corps !== undefined, `Expected corps '${corpsId}'`);
  return corps;
}

function getDivision(state: CampaignState, divId: string): { corps: Corps; division: Division } {
  for (const corps of state.corps) {
    const division = corps.divisions.find((d) => d.id === divId);
    if (division !== undefined) {
      return { corps, division };
    }
  }
  throw new Error(`Expected division '${divId}'`);
}

// ---------------------------------------------------------------------------
// Suite 1: 4-Doctrine State Machine (`evaluateObWestDoctrine`)
// ---------------------------------------------------------------------------

describe('OB West AI — 4-Doctrine State Machine', () => {
  it('exposes exact frozen Doc 05 utility weights', () => {
    assert.equal(Object.isFrozen(OB_WEST_UTILITY_WEIGHTS), true);
    assert.deepEqual(OB_WEST_UTILITY_WEIGHTS, {
      holdThreatenedVpOrScheldt: 40,
      escapeEncirclement: 30,
      defendFortUrbanRiverInCmd: 25,
      counterattackWeakAllied: 20,
      outOfCommandPenalty: -25,
      exposedClearInClearWeather: -35,
    });
  });

  it('defaults to mobile_delay in Turns 1..12 while Paris & Belgium/Westwall hold across landing sites', () => {
    for (const landingSite of ['normandy', 'pas_de_calais', 'brittany', 'flanders'] as const) {
      const state = makeState({ landingSite });
      assert.equal(
        evaluateObWestDoctrine(state),
        'mobile_delay',
        `${landingSite} Turn 1 should start in mobile_delay`,
      );
    }
  });

  it('transitions to westwall_defense on Paris fall, Belgium/Westwall proximity, or turn > 12', () => {
    // 1) Paris Allied-owned
    const parisFall = makeState();
    setHexOwner(parisFall, PARIS_HEX, 'allies');
    assert.equal(evaluateObWestDoctrine(parisFall), 'westwall_defense');

    // 2) Allied division enters Belgium (col >= 18 && row <= 13)
    const belgium = makeState();
    const alliedDiv = getDivision(belgium, 'div_4_inf_us').division;
    alliedDiv.col = 18;
    alliedDiv.row = 10;
    assert.equal(evaluateObWestDoctrine(belgium), 'westwall_defense');

    // 3) Allied division within <= 3 hexes of a westwall hex (even south of row 13)
    const nearWestwall = makeState();
    const southDiv = getDivision(nearWestwall, 'div_4_inf_us').division;
    southDiv.col = 21;
    southDiv.row = 16; // within 2 hexes of Westwall (23,16)
    assert.equal(evaluateObWestDoctrine(nearWestwall), 'westwall_defense');

    // 4) Turn > 12 even if Paris still Axis-owned
    const lateTurn = makeState();
    lateTurn.turn = 13;
    assert.equal(evaluateObWestDoctrine(lateTurn), 'westwall_defense');
  });

  it('transitions to winter_counterstroke on Turns 23..28 only under bad weather with ready Panzer reserves and fuel >= 20', () => {
    const base = makeState();
    base.turn = 24;
    base.weather = 'overcast';
    base.axisInternal.fuelPool = 40;
    assert.equal(evaluateObWestDoctrine(base), 'winter_counterstroke');

    // Snow freeze also qualifies
    const snow = cloneCampaignState(base);
    snow.weather = 'snow_freeze';
    assert.equal(evaluateObWestDoctrine(snow), 'winter_counterstroke');

    // Clear weather blocks counterstroke -> falls back to westwall_defense (turn > 12)
    const clear = cloneCampaignState(base);
    clear.weather = 'clear';
    assert.equal(evaluateObWestDoctrine(clear), 'westwall_defense');

    // Rain/mud blocks counterstroke
    const rain = cloneCampaignState(base);
    rain.weather = 'rain_mud';
    assert.equal(evaluateObWestDoctrine(rain), 'westwall_defense');

    // Outside turns 23..28 blocks counterstroke
    const tooEarly = cloneCampaignState(base);
    tooEarly.turn = 22;
    assert.equal(evaluateObWestDoctrine(tooEarly), 'westwall_defense');

    const tooLate = cloneCampaignState(base);
    tooLate.turn = 29;
    assert.equal(evaluateObWestDoctrine(tooLate), 'westwall_defense');

    // Low fuel (< 20) blocks counterstroke
    const lowFuel = cloneCampaignState(base);
    lowFuel.axisInternal.fuelPool = 19;
    assert.equal(evaluateObWestDoctrine(lowFuel), 'westwall_defense');

    // Panzer avg strength < 50 blocks counterstroke
    const weakPanzers = cloneCampaignState(base);
    for (const c of weakPanzers.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.type === 'armored' || d.type === 'ss_panzer') {
          d.strength = 45;
        }
      }
    }
    assert.equal(evaluateObWestDoctrine(weakPanzers), 'westwall_defense');

    // Fewer than 2 active Panzer divisions blocks counterstroke
    const onePanzer = cloneCampaignState(base);
    let kept = 0;
    for (const c of onePanzer.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.type === 'armored' || d.type === 'ss_panzer') {
          if (kept < 1) {
            kept += 1;
          } else {
            d.strength = 0;
          }
        }
      }
    }
    assert.equal(evaluateObWestDoctrine(onePanzer), 'westwall_defense');
  });

  it('transitions to collapse on Rhine crossing (>= 2 Allied divs), Cologne/Ruhr capture, or Axis avg strength < 35% (overriding winter_counterstroke)', () => {
    // 1) >= 2 Allied divisions east of Rhine (even during winter_counterstroke window!)
    const rhineCrossed = makeState();
    rhineCrossed.turn = 24;
    rhineCrossed.weather = 'snow_freeze';
    rhineCrossed.axisInternal.fuelPool = 60;
    const eastHexes = rhineCrossed.hexes.filter(
      (t) => isPassableTerrain(t.terrain) && t.isEastOfRhine === true,
    );
    assert.ok(eastHexes.length >= 2);
    const d1 = getDivision(rhineCrossed, 'div_4_inf_us').division;
    const d2 = getDivision(rhineCrossed, 'div_9_inf_us').division;
    d1.col = eastHexes[0]!.col;
    d1.row = eastHexes[0]!.row;
    d2.col = eastHexes[1]!.col;
    d2.row = eastHexes[1]!.row;
    assert.equal(evaluateObWestDoctrine(rhineCrossed), 'collapse');

    // 2) Cologne Allied-owned
    const cologneFall = makeState();
    setHexOwner(cologneFall, COLOGNE_HEX, 'allies');
    assert.equal(evaluateObWestDoctrine(cologneFall), 'collapse');

    // 3) Ruhr Allied-owned
    const ruhrFall = makeState();
    setHexOwner(ruhrFall, RUHR_HEX, 'allies');
    assert.equal(evaluateObWestDoctrine(ruhrFall), 'collapse');

    // 4) Axis average strength < 35%
    const depleted = makeState();
    for (const c of depleted.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        d.strength = 34;
      }
    }
    assert.equal(evaluateObWestDoctrine(depleted), 'collapse');

    // 5) 0 active Axis divisions
    const zeroAxis = makeState();
    for (const c of zeroAxis.corps) {
      if (c.side === 'axis') {
        c.divisions = [];
      }
    }
    assert.equal(evaluateObWestDoctrine(zeroAxis), 'collapse');
  });
});

// ---------------------------------------------------------------------------
// Suite 2: Corps-First Anchor Planning & Operational Campaigns
// ---------------------------------------------------------------------------

describe('OB West AI — Corps-First Planning (Rhone Withdrawal, Scheldt, Ardennes, Collapse)', () => {
  it('withdraws Army Group G northward up the Rhone Valley toward Metz/Belfort when Dragoon lands or northern front passes Seine', () => {
    // Baseline Normandy Turn 1: no Dragoon & northern front west of Seine (col <= 10) -> AG G stays south
    const earlyState = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    const earlyAnchors = planObWestCorpsAnchors(earlyState, 'mobile_delay');
    assert.ok((earlyAnchors.corps_lxii_de?.row ?? 0) >= 24, 'LXII Corps stays south before Dragoon/Seine');
    assert.ok((earlyAnchors.corps_iv_lw?.row ?? 0) >= 24, 'IV Lw Corps stays south before Dragoon/Seine');

    // Trigger A: Operation Dragoon lands (active Allied division in Southern France row >= 24)
    const dragoonState = cloneCampaignState(earlyState);
    const southernAllied = getDivision(dragoonState, 'div_4_inf_us').division;
    southernAllied.col = 19;
    southernAllied.row = 32;
    setHexOwner(dragoonState, { col: 19, row: 32 }, 'allies');
    // Move LXII div off (19,32) so there is no mixed-side hex
    const div242 = getDivision(dragoonState, 'div_242_inf_de').division;
    div242.col = 19;
    div242.row = 30;

    const dragoonAnchors = planObWestCorpsAnchors(dragoonState, 'mobile_delay');
    assert.ok(dragoonAnchors.corps_lxii_de !== undefined);
    assert.ok(dragoonAnchors.corps_iv_lw !== undefined);
    assert.ok(
      hexDistance(dragoonAnchors.corps_lxii_de, BELFORT_HEX) <= 2 ||
        hexDistance(dragoonAnchors.corps_lxii_de, METZ_HEX) <= 2,
      'LXII Corps must anchor toward Metz/Belfort after Dragoon lands',
    );
    assert.ok(
      hexDistance(dragoonAnchors.corps_iv_lw, METZ_HEX) <= 2 ||
        hexDistance(dragoonAnchors.corps_iv_lw, BELFORT_HEX) <= 2,
      'IV Luftwaffe Corps must anchor toward Metz/Belfort after Dragoon lands',
    );

    // Execute 3 AI turns and verify Army Group G physically marches north (lower row, closer to Metz/Belfort)
    const lxiiStartRow = getCorps(dragoonState, 'corps_lxii_de').row;
    const ivLwStartRow = getCorps(dragoonState, 'corps_iv_lw').row;
    const div159StartRow = getDivision(dragoonState, 'div_159_inf_de').division.row;
    const div242StartRow = getDivision(dragoonState, 'div_242_inf_de').division.row;
    const rng = SeededRNG.fromState(dragoonState.rngState);

    for (let step = 0; step < 3; step += 1) {
      resetAxisActionFlags(dragoonState);
      const events = runObWestAi(dragoonState, rng);
      assertBoardAndTrustInvariants(dragoonState, events, `dragoon-withdraw-step-${String(step)}`);
    }

    assert.ok(
      getCorps(dragoonState, 'corps_lxii_de').row < lxiiStartRow,
      'LXII Corps HQ should move northward up the Rhone Valley',
    );
    assert.ok(
      getCorps(dragoonState, 'corps_iv_lw').row < ivLwStartRow,
      'IV Luftwaffe Corps HQ should withdraw northward toward Metz',
    );
    assert.ok(
      getDivision(dragoonState, 'div_242_inf_de').division.row < div242StartRow,
      '242nd Inf Div should march north up the Rhone Valley',
    );
    assert.ok(
      getDivision(dragoonState, 'div_159_inf_de').division.row < div159StartRow,
      '159th Inf Div should march north toward Metz',
    );

    // Trigger B: Northern front breaks past Seine (col >= 14, Dragoon OFF)
    const seineState = makeState({
      landingSite: 'normandy',
      commitDragoon: false,
      launchDate: '1944-06-19',
    });
    const spearhead = getDivision(seineState, 'div_2_arm_us').division;
    spearhead.col = 14;
    spearhead.row = 12;
    setHexOwner(seineState, { col: 14, row: 12 }, 'allies');
    const seineAnchors = planObWestCorpsAnchors(seineState, 'mobile_delay');
    assert.ok((seineAnchors.corps_lxii_de?.row ?? 99) <= 20, 'LXII withdraws north on Seine break');
    assert.ok((seineAnchors.corps_iv_lw?.row ?? 99) <= 20, 'IV Lw withdraws north on Seine break');
  });

  it('actively garrisons BOTH Scheldt estuary hexes (18,7) and (18,8) under westwall_defense to keep Antwerp closed', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    setHexOwner(state, PARIS_HEX, 'allies');
    // Shift I SS Panzer off Paris to avoid ownership collision
    const iss = getCorps(state, 'corps_iss_pz');
    iss.col = 15;
    iss.row = 15;
    for (const d of iss.divisions) {
      d.col = 15;
      d.row = 15;
    }
    // Position LXXXIX Corps just east of Scheldt so both divisions can legally move into (18,7) & (18,8)
    const lxxxix = getCorps(state, 'corps_lxxxix_de');
    lxxxix.col = 20;
    lxxxix.row = 8;
    const div712 = getDivision(state, 'div_712_inf_de').division;
    const div70 = getDivision(state, 'div_70_inf_de').division;
    div712.col = 19;
    div712.row = 7;
    div70.col = 19;
    div70.row = 9;
    setHexOwner(state, { col: 19, row: 7 }, 'axis');
    setHexOwner(state, { col: 19, row: 9 }, 'axis');
    setHexOwner(state, { col: 20, row: 8 }, 'axis');
    refreshCommandRadius(state);

    // Give Allies Antwerp (19,8) while leaving Scheldt (18,7) & (18,8) initially empty and Allied
    setHexOwner(state, ANTWERP_HEX, 'allies');
    setHexOwner(state, SCHELDT_ESTUARY_HEXES[0], 'allies');
    setHexOwner(state, SCHELDT_ESTUARY_HEXES[1], 'allies');
    updateAntwerpPortStatus(state);
    assert.equal(isScheldtCleared(state), true);
    assert.equal(getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row)?.portActive, true);

    const anchors = planObWestCorpsAnchors(state, 'westwall_defense');
    assert.ok(anchors.corps_lxxxix_de !== undefined);
    assert.ok(
      hexDistance(anchors.corps_lxxxix_de, SCHELDT_ESTUARY_HEXES[0]) <= 3 &&
        hexDistance(anchors.corps_lxxxix_de, SCHELDT_ESTUARY_HEXES[1]) <= 3,
      'LXXXIX Corps anchor must keep both Scheldt hexes inside 3-hex command radius',
    );

    const rng = SeededRNG.fromState(state.rngState);
    for (let step = 0; step < 2; step += 1) {
      resetAxisActionFlags(state);
      const events = runObWestAi(state, rng);
      assertBoardAndTrustInvariants(state, events, `scheldt-garrison-step-${String(step)}`);
    }

    assert.equal(state.axisInternal.doctrine, 'westwall_defense');
    const occ0 = getActiveDivisionsAt(state, SCHELDT_ESTUARY_HEXES[0], 'axis');
    const occ1 = getActiveDivisionsAt(state, SCHELDT_ESTUARY_HEXES[1], 'axis');
    assert.ok(occ0.length >= 1, 'Scheldt estuary hex (18,7) must be actively garrisoned by Axis');
    assert.ok(occ1.length >= 1, 'Scheldt estuary hex (18,8) must be actively garrisoned by Axis');
    assert.equal(isScheldtCleared(state), false);
    assert.equal(
      getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row)?.portActive,
      false,
      'Antwerp port must close once OB West garrisons Scheldt estuary',
    );
  });

  it('concentrates 5th/6th Panzer Armies toward Ardennes/Bastogne in assault posture and fires one-time Bodenplatte when readiness >= 70', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    state.turn = 24;
    state.weather = 'snow_freeze';
    state.axisInternal.fuelPool = 75;
    state.axisInternal.luftwaffeReadiness = 72;

    // Assign I SS and II SS to 6th Panzer Army and stage them near the Eifel/Ardennes
    const iss = getCorps(state, 'corps_iss_pz');
    iss.armyGroup = 'ag_6pz';
    iss.col = 23;
    iss.row = 12;
    iss.divisions[0]!.col = 23;
    iss.divisions[0]!.row = 12;
    iss.divisions[1]!.col = 23;
    iss.divisions[1]!.row = 13;
    iss.divisions[2]!.col = 24;
    iss.divisions[2]!.row = 12;

    const iiss = getCorps(state, 'corps_iiss_pz');
    iiss.armyGroup = 'ag_6pz';
    iiss.col = 24;
    iiss.row = 11;
    iiss.divisions[0]!.col = 24;
    iiss.divisions[0]!.row = 11;
    iiss.divisions[1]!.col = 24;
    iiss.divisions[1]!.row = 10;

    const xlvii = getCorps(state, 'corps_xlvii_pz');
    xlvii.armyGroup = 'ag_5pz';
    xlvii.col = 23;
    xlvii.row = 14;
    xlvii.divisions[0]!.col = 23;
    xlvii.divisions[0]!.row = 14;
    xlvii.divisions[1]!.col = 23;
    xlvii.divisions[1]!.row = 15;
    xlvii.divisions[2]!.col = 24;
    xlvii.divisions[2]!.row = 14;

    refreshCommandRadius(state);

    const anchors = planObWestCorpsAnchors(state, 'winter_counterstroke');
    for (const pzId of ['corps_iss_pz', 'corps_iiss_pz', 'corps_xlvii_pz'] as const) {
      const a = anchors[pzId];
      assert.ok(a !== undefined);
      assert.ok(
        hexDistance(a, BASTOGNE_HEX) <= 2 || hexDistance(a, ARDENNES_HEX) <= 2,
        `${pzId} anchor (${String(a.col)},${String(a.row)}) must target Ardennes/Bastogne`,
      );
    }

    const startDistIss = hexDistance(iss.divisions[0]!, BASTOGNE_HEX);
    const rng = SeededRNG.fromState(state.rngState);
    const events1 = runObWestAi(state, rng);
    assertBoardAndTrustInvariants(state, events1, 'winter-counterstroke-t24');

    assert.equal(state.axisInternal.doctrine, 'winter_counterstroke');
    assert.equal(iss.posture, 'assault');
    assert.equal(iiss.posture, 'assault');
    assert.equal(xlvii.posture, 'assault');
    assert.ok(
      hexDistance(iss.divisions[0]!, BASTOGNE_HEX) < startDistIss,
      '1st SS Panzer should advance toward Ardennes/Bastogne under winter_counterstroke',
    );

    // One-time Operation Bodenplatte verification
    assert.equal(state.axisInternal.bodenplatteTriggered, true);
    assert.equal(state.bodenplatteTurnsRemaining, 2);
    assert.equal(state.axisInternal.luftwaffeReadiness, 0);
    assert.equal(
      events1.some((e) => e.type === 'BODENPLATTE_TRIGGERED'),
      true,
    );

    // Must NOT trigger a second time even if readiness were manually boosted back above 70
    state.axisInternal.luftwaffeReadiness = 85;
    resetAxisActionFlags(state);
    const events2 = runObWestAi(state, rng);
    assert.equal(
      events2.some((e) => e.type === 'BODENPLATTE_TRIGGERED'),
      false,
      'Bodenplatte must only fire once per campaign',
    );
    assert.ok(
      state.axisInternal.luftwaffeReadiness > 0,
      'Readiness must not be drained to 0 by a second Bodenplatte trigger',
    );

    // Readiness < 70 does NOT trigger Bodenplatte
    const lowReadiness = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    lowReadiness.turn = 24;
    lowReadiness.weather = 'overcast';
    lowReadiness.axisInternal.fuelPool = 60;
    lowReadiness.axisInternal.luftwaffeReadiness = 65;
    const lowEvents = runObWestAi(lowReadiness, SeededRNG.fromState(lowReadiness.rngState));
    assert.equal(lowReadiness.axisInternal.bodenplatteTriggered, false);
    assert.equal(
      lowEvents.some((e) => e.type === 'BODENPLATTE_TRIGGERED'),
      false,
    );
  });

  it('anchors all surviving Axis Corps to screen Cologne and the Ruhr under collapse and halts fuel recovery', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    setHexOwner(state, COLOGNE_HEX, 'allies');
    // Move II SS Panzer near Rhine so it can enter hold screen cleanly
    const iiss = getCorps(state, 'corps_iiss_pz');
    iiss.col = 25;
    iiss.row = 8;
    iiss.divisions[0]!.col = 25;
    iiss.divisions[0]!.row = 8;
    iiss.divisions[1]!.col = 24;
    iiss.divisions[1]!.row = 8;
    refreshCommandRadius(state);

    const anchors = planObWestCorpsAnchors(state, 'collapse');
    for (const corps of state.corps) {
      if (corps.side !== 'axis') continue;
      const anchor = anchors[corps.id];
      assert.ok(anchor !== undefined);
      assert.ok(
        hexDistance(anchor, RUHR_HEX) <= 3 || hexDistance(anchor, COLOGNE_HEX) <= 3,
        `${corps.id} collapse anchor (${String(anchor.col)},${String(anchor.row)}) must screen Ruhr/Cologne`,
      );
    }

    state.axisInternal.fuelPool = 40;
    const rng = SeededRNG.fromState(state.rngState);
    const events = runObWestAi(state, rng);
    assertBoardAndTrustInvariants(state, events, 'collapse-screen');

    assert.equal(state.axisInternal.doctrine, 'collapse');
    assert.equal(iiss.posture, 'hold', 'Seated Ruhr screener must dig into hold posture');
    assert.equal(
      state.axisInternal.fuelPool,
      40,
      'Collapse doctrine must NOT grant weekly Axis fuel recovery',
    );
  });
});

// ---------------------------------------------------------------------------
// Suite 3: All 6 Doc 05 Per-Division Utility Scoring Weights (`scoreAxisDivisionHex`)
// ---------------------------------------------------------------------------

describe('OB West AI — Per-Division Utility Scoring (All 6 Doc 05 Weights)', () => {
  it('applies exact +40 holdThreatenedVpOrScheldt weight for threatened VP cities and Scheldt hexes without mutating state', () => {
    // 1) Threatened Axis VP city vs equidistant non-VP urban hex (both urban, same dist to anchor, both in cmd)
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    state.weather = 'overcast';
    const corps = getCorps(state, 'corps_iss_pz');
    const div = corps.divisions[0]!;
    // Paris (13,15) is urban 10 VP; place HQ at (13,15) and synthetic non-VP urban hex at (14,15)
    corps.col = 13;
    corps.row = 15;
    div.col = 13;
    div.row = 14;
    // Clear other friendly divisions away so stacking spread is 0 on both test candidates
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.id !== div.id) {
          d.col = 26;
          d.row = 15;
        }
      }
    }
    const parisTile = getHex(state.hexes, 13, 15)!;
    const peerUrban = getHex(state.hexes, 14, 15)!;
    parisTile.riverEdges = [];
    peerUrban.terrain = 'urban';
    peerUrban.vpValue = 0;
    peerUrban.riverEdges = [];
    // Place Allied division within 4 hexes of Paris so Paris is threatened
    const allied = getDivision(state, 'div_4_inf_us').division;
    allied.col = 11;
    allied.row = 15;
    allied.supplyStatus = 'supplied';
    // Choose anchor equidistant from (13,15) and (14,15): odd-q (13,14) has dist 1 to both
    const anchor: HexCoord = { col: 13, row: 14 };
    assert.equal(hexDistance(PARIS_HEX, anchor), hexDistance({ col: 14, row: 15 }, anchor));

    const preHash = computeStateHash(state);
    const vpScore = scoreAxisDivisionHex(state, corps, div, PARIS_HEX, anchor, 'mobile_delay');
    const nonVpScore = scoreAxisDivisionHex(
      state,
      corps,
      div,
      { col: 14, row: 15 },
      anchor,
      'mobile_delay',
    );
    assert.equal(computeStateHash(state), preHash, 'scoreAxisDivisionHex must be 100% pure');
    assert.equal(vpScore - nonVpScore, OB_WEST_UTILITY_WEIGHTS.holdThreatenedVpOrScheldt);

    // 2) Scheldt estuary (18,8) vs equidistant non-Scheldt polder hex (19,7)
    const scheldtState = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    scheldtState.weather = 'overcast';
    const lxxxix = getCorps(scheldtState, 'corps_lxxxix_de');
    const div712 = getDivision(scheldtState, 'div_712_inf_de').division;
    lxxxix.col = 19;
    lxxxix.row = 8;
    div712.col = 20;
    div712.row = 8;
    for (const c of scheldtState.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.id !== div712.id) {
          d.col = 26;
          d.row = 15;
        }
      }
    }
    const tScheldt = getHex(scheldtState.hexes, 18, 8)!;
    const tPolder = getHex(scheldtState.hexes, 19, 7)!;
    assert.equal(tScheldt.terrain, 'polder');
    assert.equal(tPolder.terrain, 'polder');
    const scheldtAnchor: HexCoord = { col: 19, row: 8 };
    assert.equal(hexDistance({ col: 18, row: 8 }, scheldtAnchor), hexDistance({ col: 19, row: 7 }, scheldtAnchor));

    const scheldtScore = scoreAxisDivisionHex(
      scheldtState,
      lxxxix,
      div712,
      { col: 18, row: 8 },
      scheldtAnchor,
      'westwall_defense',
    );
    const nonScheldtScore = scoreAxisDivisionHex(
      scheldtState,
      lxxxix,
      div712,
      { col: 19, row: 7 },
      scheldtAnchor,
      'westwall_defense',
    );
    assert.equal(scheldtScore - nonScheldtScore, OB_WEST_UTILITY_WEIGHTS.holdThreatenedVpOrScheldt);
  });

  it('applies exact +30 escapeEncirclement weight when current hex has <= 1 open supply neighbor', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    state.weather = 'overcast';
    const corps = getCorps(state, 'corps_iss_pz');
    const div = corps.divisions[0]!;

    // Place all other Axis divisions far away so they don't open extra supply paths
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      c.col = 26;
      c.row = 15;
      for (const d of c.divisions) {
        if (d.id !== div.id) {
          d.col = 26;
          d.row = 15;
        }
      }
    }
    // Place test division at clear hex (15,14), HQ at (16,14)
    corps.col = 16;
    corps.row = 14;
    div.col = 15;
    div.row = 14;
    // Surround (15,14) with Allied divisions on 5 neighbors, leaving ONLY (16,14) open -> 1 open supply neighbor!
    // Odd col 15 neighbors: (15,13), (16,14), (16,15), (15,15), (14,15), (14,14)
    const surroundCoords: readonly HexCoord[] = [
      { col: 15, row: 13 },
      { col: 16, row: 15 },
      { col: 15, row: 15 },
      { col: 14, row: 15 },
      { col: 14, row: 14 },
    ];
    const alliedDivs = state.corps
      .filter((c) => c.side === 'allies')
      .flatMap((c) => c.divisions);
    assert.ok(alliedDivs.length >= surroundCoords.length);
    for (let i = 0; i < surroundCoords.length; i += 1) {
      const ad = alliedDivs[i]!;
      const sc = surroundCoords[i]!;
      ad.col = sc.col;
      ad.row = sc.row;
      ad.supplyStatus = 'supplied';
      setHexOwner(state, sc, 'allies');
    }
    // Strip river edges & ensure both (15,14) and open escape hex (17,13) are clear
    // (16,14) is inside Allied pincer ZOC bottleneck (only 1 open neighbor), while (17,13) has >= 4 open neighbors!
    getHex(state.hexes, 15, 14)!.terrain = 'clear';
    getHex(state.hexes, 15, 14)!.riverEdges = [];
    getHex(state.hexes, 17, 13)!.terrain = 'clear';
    getHex(state.hexes, 17, 13)!.riverEdges = [];

    // Anchor (16,14) has odd-q distance 1 to both (15,14) and (17,13)
    const anchor: HexCoord = { col: 16, row: 14 };
    assert.equal(hexDistance({ col: 15, row: 14 }, anchor), 1);
    assert.equal(hexDistance({ col: 17, row: 13 }, anchor), 1);

    const stayScore = scoreAxisDivisionHex(state, corps, div, { col: 15, row: 14 }, anchor, 'mobile_delay');
    const escapeScore = scoreAxisDivisionHex(state, corps, div, { col: 17, row: 13 }, anchor, 'mobile_delay');
    assert.equal(escapeScore - stayScore, OB_WEST_UTILITY_WEIGHTS.escapeEncirclement);
  });

  it('applies exact +25 defendFortUrbanRiverInCmd weight for westwall, urban, and behind-river hexes inside HQ command radius', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    state.weather = 'overcast';
    const corps = getCorps(state, 'corps_iiss_pz');
    const div = corps.divisions[0]!;
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.id !== div.id) {
          d.col = 28;
          d.row = 24;
        }
      }
    }
    // Put HQ at (24,10), div at (24,10)
    corps.col = 24;
    corps.row = 10;
    div.col = 24;
    div.row = 10;

    // 1) Westwall (23,10) vs clear (24,9), both distance 1 from HQ (24,10) and anchor (24,10)
    const wwTile = getHex(state.hexes, 23, 10)!;
    const clearTile = getHex(state.hexes, 24, 9)!;
    assert.equal(wwTile.terrain, 'westwall');
    assert.equal(clearTile.terrain, 'clear');
    wwTile.riverEdges = [];
    clearTile.riverEdges = [];
    const anchor: HexCoord = { col: 24, row: 10 };
    assert.equal(hexDistance({ col: 23, row: 10 }, anchor), 1);
    assert.equal(hexDistance({ col: 24, row: 9 }, anchor), 1);

    const wwScore = scoreAxisDivisionHex(state, corps, div, { col: 23, row: 10 }, anchor, 'westwall_defense');
    const clearScore = scoreAxisDivisionHex(state, corps, div, { col: 24, row: 9 }, anchor, 'westwall_defense');
    assert.equal(wwScore - clearScore, OB_WEST_UTILITY_WEIGHTS.defendFortUrbanRiverInCmd);

    // 2) Behind-river Rhine east bank (25,10) facing west vs non-river clear (26,10)
    corps.col = 25;
    corps.row = 9;
    const riverTile = getHex(state.hexes, 25, 10)!;
    const plainTile = getHex(state.hexes, 26, 10)!;
    assert.equal(riverTile.terrain, 'clear');
    assert.ok(riverTile.riverEdges.length > 0);
    assert.equal(plainTile.terrain, 'clear');
    assert.equal(plainTile.riverEdges.length, 0);
    const rhineAnchor: HexCoord = { col: 25, row: 9 };
    assert.equal(hexDistance({ col: 25, row: 10 }, rhineAnchor), hexDistance({ col: 26, row: 10 }, rhineAnchor));

    const riverScore = scoreAxisDivisionHex(
      state,
      corps,
      div,
      { col: 25, row: 10 },
      rhineAnchor,
      'westwall_defense',
    );
    const plainScore = scoreAxisDivisionHex(
      state,
      corps,
      div,
      { col: 26, row: 10 },
      rhineAnchor,
      'westwall_defense',
    );
    assert.equal(riverScore - plainScore, OB_WEST_UTILITY_WEIGHTS.defendFortUrbanRiverInCmd);
  });

  it('applies exact +20 counterattackWeakAllied weight only when adjacent to low_fuel/out_of_supply Allies at >= 1.2:1 odds', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    state.weather = 'overcast';
    const corps = getCorps(state, 'corps_iss_pz');
    corps.posture = 'standard';
    const div = getDivision(state, 'div_1ss_pz_de').division; // 18 atk, exp 5
    corps.col = 16;
    corps.row = 14;
    div.col = 16;
    div.row = 14;
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.id !== div.id) {
          d.col = 28;
          d.row = 24;
        }
      }
    }

    // Place a weakened low_fuel Allied infantry division at clear hex (15,13)
    const targetAllied = getDivision(state, 'div_29_inf_us').division;
    targetAllied.col = 15;
    targetAllied.row = 13;
    targetAllied.strength = 45;
    targetAllied.supplyStatus = 'low_fuel';
    getHex(state.hexes, 15, 13)!.terrain = 'clear';
    getHex(state.hexes, 15, 13)!.riverEdges = [];
    getHex(state.hexes, 16, 13)!.terrain = 'clear';
    getHex(state.hexes, 16, 13)!.riverEdges = [];
    getHex(state.hexes, 16, 15)!.terrain = 'clear';
    getHex(state.hexes, 16, 15)!.riverEdges = [];

    // Compare (16,13) [adjacent to weak Allied (15,13)] vs (16,15) [not adjacent to Allied]
    // Both dist 1 from HQ (16,14) and anchor (16,14)
    const anchor: HexCoord = { col: 16, row: 14 };
    assert.equal(hexDistance({ col: 16, row: 13 }, { col: 15, row: 13 }), 1);
    assert.ok(hexDistance({ col: 16, row: 15 }, { col: 15, row: 13 }) > 1);
    assert.equal(hexDistance({ col: 16, row: 13 }, anchor), hexDistance({ col: 16, row: 15 }, anchor));

    const weakScore = scoreAxisDivisionHex(state, corps, div, { col: 16, row: 13 }, anchor, 'mobile_delay');
    const quietScore = scoreAxisDivisionHex(state, corps, div, { col: 16, row: 15 }, anchor, 'mobile_delay');
    assert.equal(weakScore - quietScore, OB_WEST_UTILITY_WEIGHTS.counterattackWeakAllied);

    // If Allied division is fully supplied -> NO +20 bonus
    targetAllied.supplyStatus = 'supplied';
    const suppliedScore = scoreAxisDivisionHex(state, corps, div, { col: 16, row: 13 }, anchor, 'mobile_delay');
    assert.equal(suppliedScore - quietScore, 0);

    // If low_fuel Allied division is far too strong (odds < 1.2:1) -> NO +20 bonus
    targetAllied.supplyStatus = 'low_fuel';
    targetAllied.strength = 100;
    div.strength = 10; // severely battered attacker -> odds << 1.2:1
    const lowOddsScore = scoreAxisDivisionHex(state, corps, div, { col: 16, row: 13 }, anchor, 'mobile_delay');
    // Note: div.strength < 40 also triggers -4 ZOC caution on (16,13), strictly < quietScore
    assert.ok(lowOddsScore <= quietScore);
  });

  it('applies exact -25 outOfCommandPenalty beyond 3-hex HQ radius and -35 exposedClearInClearWeather', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    state.weather = 'overcast';
    const corps = getCorps(state, 'corps_iss_pz');
    const div = corps.divisions[0]!;
    corps.col = 16;
    corps.row = 17;
    div.col = 16;
    div.row = 17;
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      for (const d of c.divisions) {
        if (d.id !== div.id) {
          d.col = 28;
          d.row = 24;
        }
      }
    }

    // Two clear river-free hexes equidistant from anchor (16,20):
    // (16,20) is dist 3 from HQ (16,17) [IN CMD]; (16,21) is dist 4 from HQ [OUT OF CMD]
    // Use anchor (17,20): check dist((16,20), (17,20)) === 1 and dist((16,21), (17,20)) === 1
    const inCmdHex: HexCoord = { col: 16, row: 20 };
    const outCmdHex: HexCoord = { col: 16, row: 21 };
    const anchor: HexCoord = { col: 17, row: 20 };
    getHex(state.hexes, inCmdHex.col, inCmdHex.row)!.terrain = 'clear';
    getHex(state.hexes, inCmdHex.col, inCmdHex.row)!.riverEdges = [];
    getHex(state.hexes, outCmdHex.col, outCmdHex.row)!.terrain = 'clear';
    getHex(state.hexes, outCmdHex.col, outCmdHex.row)!.riverEdges = [];
    assert.equal(hexDistance(inCmdHex, corps), 3);
    assert.equal(hexDistance(outCmdHex, corps), 4);
    assert.equal(hexDistance(inCmdHex, anchor), hexDistance(outCmdHex, anchor));

    const scoreInCmd = scoreAxisDivisionHex(state, corps, div, inCmdHex, anchor, 'mobile_delay');
    const scoreOutCmd = scoreAxisDivisionHex(state, corps, div, outCmdHex, anchor, 'mobile_delay');
    assert.equal(scoreOutCmd - scoreInCmd, OB_WEST_UTILITY_WEIGHTS.outOfCommandPenalty);

    // Clear weather air exposure penalty (-35) on open clear hex
    const clearState = cloneCampaignState(state);
    clearState.weather = 'clear';
    const scoreClearWeather = scoreAxisDivisionHex(
      clearState,
      getCorps(clearState, 'corps_iss_pz'),
      getDivision(clearState, 'div_1ss_pz_de').division,
      inCmdHex,
      anchor,
      'mobile_delay',
    );
    assert.equal(
      scoreClearWeather - scoreInCmd,
      OB_WEST_UTILITY_WEIGHTS.exposedClearInClearWeather,
    );
  });
});

// ---------------------------------------------------------------------------
// Suite 4: Locks, Blackout, Exploit Bonus, Early Alert, Shield, Counterattacks & Determinism
// ---------------------------------------------------------------------------

describe('OB West AI — Locks, Blackout, Exploit Window, Counterattacks, Waves & Determinism', () => {
  it('strictly enforces panzerSurpriseLockTurns on Turn 1 June 6 and unlocks Panzers after decrement', () => {
    const state = makeState({ landingSite: 'normandy', launchDate: '1944-06-06' });
    assert.equal(state.axisInternal.panzerSurpriseLockTurns, 1);

    const beforePositions = new Map<string, HexCoord>();
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      if (c.id === 'corps_iss_pz' || c.id === 'corps_xlvii_pz' || c.id === 'corps_iiss_pz') {
        beforePositions.set(`hq:${c.id}`, { col: c.col, row: c.row });
      }
      for (const d of c.divisions) {
        if (isArmoredClass(d.type)) {
          beforePositions.set(d.id, { col: d.col, row: d.row });
        }
      }
    }

    const rng = SeededRNG.fromState(state.rngState);
    const events1 = runObWestAi(state, rng);
    assertBoardAndTrustInvariants(state, events1, 'panzer-lock-t1');

    // Zero Panzer HQs or armored/ss_panzer/mechanized divisions moved or attacked while locked
    for (const c of state.corps) {
      if (c.side !== 'axis') continue;
      const prevHq = beforePositions.get(`hq:${c.id}`);
      if (prevHq !== undefined) {
        assert.deepEqual({ col: c.col, row: c.row }, prevHq, `Locked Panzer HQ ${c.id} moved!`);
      }
      for (const d of c.divisions) {
        const prev = beforePositions.get(d.id);
        if (prev !== undefined) {
          assert.deepEqual({ col: d.col, row: d.row }, prev, `Locked armored div ${d.id} moved!`);
          assert.equal(d.hasAttacked, false, `Locked armored div ${d.id} attacked!`);
        }
      }
    }
    assert.equal(state.axisInternal.panzerSurpriseLockTurns, 0, 'Panzer lock must decrement to 0');

    // On the following turn (lock === 0), Panzer reserves CAN move toward the Normandy front!
    resetAxisActionFlags(state);
    const events2 = runObWestAi(state, rng);
    assertBoardAndTrustInvariants(state, events2, 'panzer-unlocked-t2');
    const anyPanzerMoved = state.corps
      .filter((c) => c.side === 'axis')
      .flatMap((c) => c.divisions)
      .some((d) => isArmoredClass(d.type) && d.hasMoved);
    assert.equal(anyPanzerMoved, true, 'Unlocked Panzer divisions should maneuver on Turn 2');
  });

  it('honors g2SurpriseDelay (Strict Blackout), executes coordinated converging counterattacks, and consumes/resets obWestExploitBonus', () => {
    const setupCounterattackState = (): CampaignState => {
      const s = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
      s.weather = 'overcast';
      s.axisInternal.fuelPool = 60;
      s.hiddenRelationships.obWestExploitBonus = 0.18;

      // Stage weak Allied infantry division at clear hex (14,13), surrounded on 2 sides by I SS Panzer
      const weakAllied = getDivision(s, 'div_29_inf_us').division;
      weakAllied.col = 14;
      weakAllied.row = 13;
      weakAllied.strength = 40;
      weakAllied.supplyStatus = 'low_fuel';
      setHexOwner(s, { col: 14, row: 13 }, 'allies');
      getHex(s.hexes, 14, 13)!.terrain = 'clear';
      getHex(s.hexes, 14, 13)!.riverEdges = [];

      const iss = getCorps(s, 'corps_iss_pz');
      iss.posture = 'standard';
      iss.col = 15;
      iss.row = 13;
      const d1 = getDivision(s, 'div_1ss_pz_de').division;
      const d2 = getDivision(s, 'div_12ss_pz_de').division;
      d1.col = 15;
      d1.row = 13;
      d2.col = 15;
      d2.row = 14;
      setHexOwner(s, { col: 15, row: 13 }, 'axis');
      setHexOwner(s, { col: 15, row: 14 }, 'axis');
      refreshCommandRadius(s);
      return s;
    };

    // 1) Strict Blackout (g2SurpriseDelay = true) blocks counterattacks completely
    const blackout = setupCounterattackState();
    blackout.axisInternal.g2SurpriseDelay = true;
    const blackoutEvents = runObWestAi(blackout, SeededRNG.fromState(blackout.rngState));
    assert.equal(
      blackoutEvents.some((e) => e.type === 'COMBAT_RESOLVED'),
      false,
      'g2SurpriseDelay must block OB West counterattacks',
    );
    assert.equal(
      blackout.hiddenRelationships.obWestExploitBonus,
      0,
      'obWestExploitBonus must still reset to 0 after Step 4',
    );

    // 2) Without Blackout, OB West executes a coordinated converging counterattack and resets obWestExploitBonus
    const active = setupCounterattackState();
    active.axisInternal.g2SurpriseDelay = false;
    active.axisInternal.earlyAssaultAlert = true;
    const activeEvents = runObWestAi(active, SeededRNG.fromState(active.rngState));
    assertBoardAndTrustInvariants(active, activeEvents, 'coordinated-counterattack');

    const combatEvent = activeEvents.find((e) => e.type === 'COMBAT_RESOLVED');
    assert.ok(combatEvent !== undefined, 'OB West must counterattack exposed weak Allied division');
    const attackerIds = combatEvent.payload.attackerIds as readonly string[];
    assert.ok(
      attackerIds.length >= 2,
      `Expected converging multi-division counterattack (>=2 divs), got ${String(attackerIds.length)}`,
    );
    assert.equal(active.hiddenRelationships.obWestExploitBonus, 0);
    assert.equal(
      activeEvents.some((e) => e.type === 'LUFTWAFFE_SHIELD_APPLIED'),
      true,
      'OB West should deploy Luftwaffe shield on threatened frontline Corps',
    );
    assert.equal(
      active.remagenChecked,
      false,
      'Axis moves/captures must NEVER trigger Allied Remagen Rhine bridge check',
    );
  });

  it('spawns scheduled Axis waves cleanly via default endTurn (runObWestAi) with zero duplication and bit-exact determinism', () => {
    const runShortCampaign = (seed: string): { hash: string; state: CampaignState } => {
      let state = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' }, seed);
      // Keep Paris Allied so campaign runs past Turn 14 cleanly without Dec 1 sudden defeat
      setHexOwner(state, PARIS_HEX, 'allies');
      const iss = getCorps(state, 'corps_iss_pz');
      iss.col = 14;
      iss.row = 15;
      for (const d of iss.divisions) {
        if (d.col === PARIS_HEX.col && d.row === PARIS_HEX.row) {
          d.col = 14;
          d.row = 15;
        }
      }

      // Jump cleanly across Turns 12 -> 15 and Turn 24 -> 25 checking scheduled Axis waves
      state.turn = 12;
      state.dateISO = '1944-09-04';
      for (let i = 0; i < 3; i += 1) {
        const res = endTurn(advanceToOperational(state));
        assertBoardAndTrustInvariants(res.state, res.events, `wave-turn-${String(res.state.turn)}`);
        state = res.state;
      }

      // Verify Turn 12 (1st FJ) and Turn 14 (LXXXI) spawned exactly once
      assert.equal(state.corps.filter((c) => c.id === 'corps_1fj_de').length, 1);
      assert.equal(state.corps.filter((c) => c.id === 'corps_lxxxi_de').length, 1);

      state.turn = 24;
      state.dateISO = '1944-11-27';
      state.weather = 'overcast';
      const t25 = endTurn(advanceToOperational(state));
      assertBoardAndTrustInvariants(t25.state, t25.events, 'wave-turn-25');
      state = t25.state;

      // Verify Turn 24 wave (LVIII Pz, 2nd SS Pz, 6th Pz Army) spawned exactly once
      assert.equal(state.corps.filter((c) => c.id === 'corps_lviii_pz').length, 1);
      assert.equal(getCorps(state, 'corps_iss_pz').armyGroup, 'ag_6pz');
      assert.equal(getCorps(state, 'corps_iiss_pz').armyGroup, 'ag_6pz');

      // Re-running another turn must NOT duplicate any wave corps
      const t26 = endTurn(advanceToOperational(state));
      assertBoardAndTrustInvariants(t26.state, t26.events, 'wave-turn-26');
      assert.equal(t26.state.corps.filter((c) => c.id === 'corps_1fj_de').length, 1);
      assert.equal(t26.state.corps.filter((c) => c.id === 'corps_lxxxi_de').length, 1);
      assert.equal(t26.state.corps.filter((c) => c.id === 'corps_lviii_pz').length, 1);

      return { hash: t26.stateHash, state: t26.state };
    };

    const runA = runShortCampaign('OB-WEST-DETERMINISM-44');
    const runB = runShortCampaign('OB-WEST-DETERMINISM-44');
    const runC = runShortCampaign('OB-WEST-DETERMINISM-45');

    assert.equal(runA.hash, runB.hash, 'Identical seed must yield bit-exact identical stateHash');
    assert.notEqual(runA.hash, runC.hash, 'Different seeds must produce distinct stateHashes');
  });

  it('assigns fallback northern Scheldt Corps if LXXXIX is wiped out, factors earlyAssaultAlert, escapes encirclement live, and never teleports units', () => {
    // 1) Fallback Scheldt Corps when corps_lxxxix_de has 0 active divisions
    const fallbackState = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    getCorps(fallbackState, 'corps_lxxxix_de').divisions = [];
    const fallbackAnchors = planObWestCorpsAnchors(fallbackState, 'westwall_defense');
    const designatedScheldt = Object.entries(fallbackAnchors).find(
      ([corpsId, coord]) =>
        corpsId !== 'corps_lxxxix_de' &&
        (hexDistance(coord, SCHELDT_ESTUARY_HEXES[0]) <= 2 ||
          hexDistance(coord, SCHELDT_ESTUARY_HEXES[1]) <= 2),
    );
    assert.ok(
      designatedScheldt !== undefined,
      'Nearest surviving northern Corps must take over Scheldt priority when LXXXIX Corps is eliminated',
    );

    // 2) Live encirclement escape + zero-teleportation legality audit
    const escapeState = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
    escapeState.weather = 'overcast';
    const iss = getCorps(escapeState, 'corps_iss_pz');
    const trappedDiv = getDivision(escapeState, 'div_1ss_pz_de').division;
    iss.col = 17;
    iss.row = 13;
    trappedDiv.col = 15;
    trappedDiv.row = 14;
    // Move other I SS divisions away so they don't alter pocket neighbors
    getDivision(escapeState, 'div_12ss_pz_de').division.col = 18;
    getDivision(escapeState, 'div_12ss_pz_de').division.row = 13;
    getDivision(escapeState, 'div_17ss_pzg_de').division.col = 18;
    getDivision(escapeState, 'div_17ss_pzg_de').division.row = 14;

    const pocketWalls: readonly HexCoord[] = [
      { col: 15, row: 13 },
      { col: 16, row: 15 },
      { col: 15, row: 15 },
      { col: 14, row: 15 },
      { col: 14, row: 14 },
    ];
    const alliedDivs = escapeState.corps
      .filter((c) => c.side === 'allies')
      .flatMap((c) => c.divisions);
    for (let i = 0; i < pocketWalls.length; i += 1) {
      alliedDivs[i]!.col = pocketWalls[i]!.col;
      alliedDivs[i]!.row = pocketWalls[i]!.row;
      alliedDivs[i]!.supplyStatus = 'supplied';
      setHexOwner(escapeState, pocketWalls[i]!, 'allies');
    }
    refreshCommandRadius(escapeState);

    const escapeEvents = runObWestAi(escapeState, SeededRNG.fromState(escapeState.rngState));
    assertBoardAndTrustInvariants(escapeState, escapeEvents, 'encirclement-escape-live');
    assert.ok(
      trappedDiv.col !== 15 || trappedDiv.row !== 14,
      'Encircled division should retreat out of the pocket via escapeEncirclement utility',
    );

    // Every emitted move event must have legal positive finite cost and passable destination
    for (const ev of escapeEvents) {
      if (ev.type === 'DIVISION_MOVED' || ev.type === 'CORPS_HQ_MOVED') {
        const cost = ev.payload.cost as number;
        const from = ev.payload.from as HexCoord;
        const to = ev.payload.to as HexCoord;
        assert.ok(Number.isFinite(cost) && cost > 0, `Invalid move cost ${String(cost)}`);
        assert.ok(hexDistance(from, to) >= 1 && hexDistance(from, to) <= 10, 'Illegal teleport distance');
        const destTile = getHex(escapeState.hexes, to.col, to.row);
        assert.ok(destTile !== undefined && isPassableTerrain(destTile.terrain));
      }
    }

    // 3) earlyAssaultAlert (Open Briefing leak) enables borderline supplied counterattack
    const buildBorderlineState = (earlyAlert: boolean): CampaignState => {
      const s = makeState({ landingSite: 'normandy', launchDate: '1944-06-19' });
      s.weather = 'overcast';
      s.axisInternal.fuelPool = 60;
      s.axisInternal.readinessBonusTurns = 0;
      s.axisInternal.earlyAssaultAlert = earlyAlert;
      s.axisInternal.g2SurpriseDelay = false;
      s.hiddenRelationships.obWestExploitBonus = 0;

      // Clear all other units far from (15,13)
      for (const c of s.corps) {
        if (c.side === 'allies') {
          c.col = 8;
          c.row = 12;
          for (const d of c.divisions) {
            d.col = 8;
            d.row = 12;
            d.supplyStatus = 'supplied';
          }
        } else {
          c.col = 25;
          c.row = 15;
          for (const d of c.divisions) {
            d.col = 25;
            d.row = 15;
          }
        }
      }

      // Single supplied Allied division at (14,13) with defBase 14, exp 3, strength 100 -> def power 14.0
      // Single Axis 1st SS Panzer at (15,13) with atkBase 18, exp 5 (1.2x), strength 88 -> atk power ~19.01 -> odds ~1.358:1
      // Standard mobile_delay threshold is 1.40; earlyAssaultAlert drops it to 1.30!
      const defAllied = getDivision(s, 'div_4_inf_us').division;
      const defCorps = getCorps(s, 'corps_vii_us');
      defCorps.col = 14;
      defCorps.row = 13;
      defCorps.posture = 'standard';
      defAllied.col = 14;
      defAllied.row = 13;
      defAllied.strength = 100;
      defAllied.fatigue = 0;
      defAllied.supplyStatus = 'supplied';
      setHexOwner(s, { col: 14, row: 13 }, 'allies');
      getHex(s.hexes, 14, 13)!.terrain = 'clear';
      getHex(s.hexes, 14, 13)!.riverEdges = [];

      const atkCorps = getCorps(s, 'corps_iss_pz');
      const atkDiv = getDivision(s, 'div_1ss_pz_de').division;
      atkCorps.col = 15;
      atkCorps.row = 13;
      atkCorps.posture = 'standard';
      atkDiv.col = 15;
      atkDiv.row = 13;
      atkDiv.strength = 88;
      atkDiv.fatigue = 0;
      atkDiv.supplyStatus = 'supplied';
      atkDiv.hasMoved = true;
      setHexOwner(s, { col: 15, row: 13 }, 'axis');
      getHex(s.hexes, 15, 13)!.terrain = 'clear';
      getHex(s.hexes, 15, 13)!.riverEdges = [];
      // Remove other divisions in corps_iss_pz so only div_1ss_pz_de attacks
      atkCorps.divisions = [atkDiv];
      refreshCommandRadius(s);
      return s;
    };

    const quietS = buildBorderlineState(false);
    const quietEv = runObWestAi(quietS, SeededRNG.fromState(quietS.rngState));
    const alertS = buildBorderlineState(true);
    const alertEv = runObWestAi(alertS, SeededRNG.fromState(alertS.rngState));

    assert.equal(
      quietEv.some((e) => e.type === 'COMBAT_RESOLVED'),
      false,
      'Without earlyAssaultAlert, ~1.36:1 against supplied Allies stays below 1.40 threshold',
    );
    assert.equal(
      alertEv.some((e) => e.type === 'COMBAT_RESOLVED'),
      true,
      'With earlyAssaultAlert, OB West launches counterattack at ~1.36:1 (>= 1.30 alert threshold)',
    );
  });
});

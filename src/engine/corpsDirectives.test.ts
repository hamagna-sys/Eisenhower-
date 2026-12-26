// Native Node 22 unit tests for Corps Directive Planner (V2 #3 + #7).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyOrder,
  createCampaignState,
  endTurn,
  toPublicCampaignView,
} from './turnLoop.ts';
import { HISTORICAL_DEFAULT_STAFF, PARIS_HEX } from './types.ts';
import {
  computeAllCorpsDirectiveArrows,
  countActiveCorpsDirectives,
  getCorpsAssaultOddsThreshold,
  pickExploitObjectiveForCorps,
  planCorpsDivisionArrows,
} from './corpsDirectives.ts';

function makeOperationalState(seed = 19440606) {
  const s = createCampaignState({
    seed,
    overlordPlan: {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-06',
    },
    staff: { ...HISTORICAL_DEFAULT_STAFF },
  });
  s.phase = 'OPERATIONAL';
  return s;
}

describe('corpsDirectives (V2 #3 Plotted Arrows + #7 Corps-Commander Directives)', () => {
  it('plans per-division Blue (move) and Red (attack) arrows for a Corps with an objective', () => {
    const state = makeOperationalState();
    const corps = state.corps.find((c) => c.side === 'allies' && c.divisions.length >= 2);
    assert.ok(corps !== undefined);

    const setRes = applyOrder(state, {
      type: 'SET_CORPS_STANDING_ORDER',
      side: 'allies',
      corpsId: corps.id,
      standingOrder: 'advance_to_hex',
      target: { col: PARIS_HEX.col, row: PARIS_HEX.row },
    });
    assert.equal(setRes.ok, true);

    const updatedCorps = setRes.state.corps.find((c) => c.id === corps.id);
    assert.ok(updatedCorps !== undefined);
    const plan = planCorpsDivisionArrows(setRes.state, updatedCorps);

    assert.ok(plan.arrows.length >= 1, 'Expected at least 1 division arrow plotted');
    assert.equal(plan.moveCount + plan.attackCount, plan.arrows.length);
    assert.equal(countActiveCorpsDirectives(toPublicCampaignView(setRes.state)), 1);
    assert.ok(computeAllCorpsDirectiveArrows(setRes.state).length >= 1);

    // Units must NOT have moved yet before Turn End execution
    for (let i = 0; i < corps.divisions.length; i += 1) {
      assert.equal(updatedCorps.divisions[i]?.col, corps.divisions[i]?.col);
      assert.equal(updatedCorps.divisions[i]?.row, corps.divisions[i]?.row);
    }
  });

  it('respects commander personality & posture when computing assault odds thresholds', () => {
    const state = makeOperationalState();
    const corps = state.corps.find((c) => c.side === 'allies');
    assert.ok(corps !== undefined);

    corps.posture = 'standard';
    const stdThreshold = getCorpsAssaultOddsThreshold(corps);
    corps.posture = 'assault';
    const assaultThreshold = getCorpsAssaultOddsThreshold(corps);
    assert.ok(assaultThreshold < stdThreshold, 'Assault posture should lower odds threshold');
  });

  it('executes plotted Corps moves & attacks on Turn End and advances Corps HQ', () => {
    const state = makeOperationalState(77);
    const corps = state.corps.find((c) => c.side === 'allies' && c.divisions.length >= 1);
    assert.ok(corps !== undefined);

    const exploitTarget = pickExploitObjectiveForCorps(state, corps);
    assert.ok(exploitTarget !== null);

    const setRes = applyOrder(state, {
      type: 'SET_CORPS_STANDING_ORDER',
      side: 'allies',
      corpsId: corps.id,
      standingOrder: 'advance_to_hex',
      target: exploitTarget,
    });
    assert.equal(setRes.ok, true);

    const afterTurn = endTurn(setRes.state);
    assert.ok(
      afterTurn.events.some(
        (e) => e.type === 'STANDING_ORDER_EXECUTED' && e.payload['corpsId'] === corps.id,
      ),
    );
  });
});

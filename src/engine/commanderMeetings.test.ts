// Native Node 22 unit tests for Army Group Commander Meetings (Joint Conferences + 1-on-1 Sit-Downs).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getHex } from './hexMath.ts';
import {
  applyOrder,
  createCampaignState,
  endTurn,
  toPublicCampaignView,
} from './turnLoop.ts';
import { ANTWERP_HEX, HISTORICAL_DEFAULT_STAFF, PARIS_HEX } from './types.ts';
import {
  buildJointConferenceView,
  buildOneOnOneSitDownCards,
  getScheduledCommanderConference,
} from './commanderMeetings.ts';

function makeState(seed = 19440606) {
  return createCampaignState({
    seed,
    overlordPlan: {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-06',
    },
    staff: { ...HISTORICAL_DEFAULT_STAFF },
  });
}

describe('commanderMeetings (Army Group Commander Meetings + 1-on-1 Sit-Downs)', () => {
  it('schedules Joint Conferences on Turn 2, then every 4 turns (T2, T6, T10) and on Paris/Antwerp milestones', () => {
    const t1 = makeState();
    assert.equal(getScheduledCommanderConference(toPublicCampaignView(t1)), null);

    const t2 = endTurn(t1).state;
    const conf2 = getScheduledCommanderConference(toPublicCampaignView(t2));
    assert.ok(conf2 !== null);
    assert.equal(conf2.conferenceKey, 'ag_conf_t2');
    assert.equal(conf2.reason, 'scheduled');

    // Turn 3 has no scheduled conference
    t2.turn = 3;
    assert.equal(getScheduledCommanderConference(toPublicCampaignView(t2)), null);

    // Turn 6 has scheduled conference
    t2.turn = 6;
    const conf6 = getScheduledCommanderConference(toPublicCampaignView(t2));
    assert.ok(conf6 !== null);
    assert.equal(conf6.conferenceKey, 'ag_conf_t6');

    // Paris liberation triggers milestone conference immediately
    t2.turn = 5;
    const paris = getHex(t2.hexes, PARIS_HEX.col, PARIS_HEX.row);
    assert.ok(paris !== undefined);
    paris.owner = 'allies';
    const confParis = getScheduledCommanderConference(toPublicCampaignView(t2));
    assert.ok(confParis !== null);
    assert.equal(confParis.conferenceKey, 'ag_conf_milestone_paris');
    assert.equal(confParis.reason, 'milestone');
  });

  it('builds a dynamic 5-topic agenda with live URGENT tags and resolves 2 chosen topics + skipped simmer', () => {
    const t1 = makeState(42);
    const t2 = endTurn(t1).state;
    // Advance to COMMAND_LOGISTICS so applyOrder accepts conference
    t2.phase = 'COMMAND_LOGISTICS';
    t2.fuelPool = 35;
    const antwerp = getHex(t2.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    if (antwerp !== undefined) {
      antwerp.owner = 'allies';
      antwerp.portActive = false;
    }

    const view = toPublicCampaignView(t2);
    const conf = buildJointConferenceView(view);
    assert.ok(conf !== null);
    assert.equal(conf.topics.length, 5);
    assert.equal(conf.attendees.length, 3); // Monty, Bradley, Patton (Devers lands Turn 9)
    assert.equal(conf.topics.find((t) => t.id === 'fuel_main_effort')?.urgent, true);

    const montyBefore = t2.hiddenRelationships.commanders.montgomery.trustLevel;
    const pattonBefore = t2.hiddenRelationships.commanders.patton.trustLevel;
    const rpBefore = t2.replacementPoints;

    const res = applyOrder(t2, {
      type: 'RESOLVE_COMMANDER_CONFERENCE',
      side: 'allies',
      conferenceKey: conf.info.conferenceKey,
      decisions: [
        { topicId: 'fuel_main_effort', optionId: 'patton_breakout' },
        { topicId: 'reinforcements_ports', optionId: 'priority_replacements' },
      ],
      skippedUrgentTopics: ['objectives_tempo'],
    });

    assert.equal(res.ok, true);
    assert.equal(res.state.armyGroupVisitBonus, 'patton');
    assert.equal(res.state.replacementPoints, rpBefore + 12);
    // Patton got +8 from breakout and -3 from skipped objectives_tempo = +5 net
    assert.equal(res.state.hiddenRelationships.commanders.patton.trustLevel, pattonBefore + 5);
    assert.ok(res.state.hiddenRelationships.commanders.montgomery.trustLevel < montyBefore);
    assert.ok(res.state.activeEventsTriggered.includes(conf.info.conferenceKey));

    // Re-resolving the same conference key is rejected
    const dup = applyOrder(res.state, {
      type: 'RESOLVE_COMMANDER_CONFERENCE',
      side: 'allies',
      conferenceKey: conf.info.conferenceKey,
      decisions: [
        { topicId: 'fuel_main_effort', optionId: 'broad_front' },
        { topicId: 'air_support', optionId: 'tactical_cas' },
      ],
      skippedUrgentTopics: [],
    });
    assert.equal(dup.ok, false);
  });

  it('supports upgraded 1-on-1 COMMANDER_VISIT refit directive (fatigue relief + extra Trust)', () => {
    const state = makeState(77);
    state.phase = 'COMMAND_LOGISTICS';
    // Give 21st AG divisions some fatigue to verify refit relief
    for (const c of state.corps) {
      if (c.side === 'allies' && c.armyGroup === 'ag_21uk') {
        for (const d of c.divisions) {
          d.fatigue = 30;
        }
      }
    }

    const cards = buildOneOnOneSitDownCards(toPublicCampaignView(state));
    assert.equal(cards.length, 4);
    assert.equal(cards.find((c) => c.commander === 'devers')?.available, false);

    const cohesionBefore = state.hiddenRelationships.coalitionCohesion;
    const res = applyOrder(state, {
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'army_group', commander: 'montgomery' },
      directive: 'refit',
    });

    assert.equal(res.ok, true);
    assert.equal(res.state.armyGroupVisitBonus, null);
    assert.ok(res.state.hiddenRelationships.coalitionCohesion >= cohesionBefore + 4);
    const montyDiv = res.state.corps
      .filter((c) => c.side === 'allies' && c.armyGroup === 'ag_21uk')
      .flatMap((c) => c.divisions)[0];
    assert.ok(montyDiv !== undefined);
    assert.equal(montyDiv.fatigue, 20);
  });

  it('strictly enforces zero numeric Trust leakage in conference and 1-on-1 views', () => {
    const t2 = endTurn(makeState(99)).state;
    const view = toPublicCampaignView(t2);
    const serialized = JSON.stringify({
      conf: buildJointConferenceView(view),
      oneOnOne: buildOneOnOneSitDownCards(view),
    });

    assert.doesNotMatch(serialized, /hiddenRelationships/i);
    assert.doesNotMatch(
      serialized,
      /montyTrust|bradleyTrust|pattonTrust|churchillTrust|marshallTrust|tedderTrust|trustLevel/i,
    );
    assert.doesNotMatch(serialized, /\btrust\s*[:=]\s*\d+/i);
  });
});

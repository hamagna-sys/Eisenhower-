// Native Node 22 unit tests for the 6-officer SHAEF Morning Staff Meeting digest (V2 #1 + #6).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getHex } from '../engine/hexMath.ts';
import { createCampaignState, endTurn, toPublicCampaignView } from '../engine/turnLoop.ts';
import { ANTWERP_HEX, HISTORICAL_DEFAULT_STAFF, PARIS_HEX } from '../engine/types.ts';
import type { DispatchMessage } from '../engine/types.ts';
import {
  buildMorningBriefingDigest,
  humanizeLogEntry,
  resolveDispatchMapJump,
} from './sitrepBriefing.ts';

function makeDefaultConfig(overrides?: {
  seed?: number;
  landingSite?: 'normandy' | 'pas_de_calais' | 'brittany' | 'flanders';
  commitDragoon?: boolean;
  launchDate?: '1944-06-06' | '1944-06-19';
}) {
  return {
    seed: overrides?.seed ?? 19440606,
    overlordPlan: {
      landingSite: overrides?.landingSite ?? 'normandy',
      commitDragoon: overrides?.commitDragoon ?? true,
      launchDate: overrides?.launchDate ?? '1944-06-06',
    },
    staff: { ...HISTORICAL_DEFAULT_STAFF },
  };
}

describe('sitrepBriefing (V2 #1 + #6 Morning SHAEF Staff Meeting)', () => {
  it('populates all 6 fixed historical SHAEF officer seats with D-Day Turn 1 assessments', () => {
    const state = createCampaignState(makeDefaultConfig());
    const view = toPublicCampaignView(state);
    const digest = buildMorningBriefingDigest(view, []);

    assert.equal(digest.isOpeningTurn, true);
    assert.deepEqual(
      digest.officers.map((o) => o.seatId),
      ['bedell_smith', 'bull', 'strong', 'lee', 'tedder', 'grasett'],
    );
    assert.deepEqual(
      digest.officers.map((o) => o.portraitId),
      ['bedell_smith', 'h_bull', 'k_strong', 'jch_lee', 'tedder', 'grasett'],
    );
    assert.equal(digest.overnightHeadlines.length, 3);
    assert.ok(digest.overnightHeadlines.some((h) => h.text.includes('Normandy')));

    const bull = digest.officers.find((o) => o.seatId === 'bull');
    assert.ok(bull !== undefined);
    assert.ok(bull.narrative.includes('Cherbourg'));
    assert.ok(bull.highlights.some((h) => h.mapJump !== undefined));
  });

  it('routes last-turn events to the right staff officer and humanizes raw corps IDs', () => {
    const state = createCampaignState(makeDefaultConfig({ seed: 42 }));
    const afterTurn1 = endTurn(state).state;
    const view = toPublicCampaignView(afterTurn1);

    const corpsMap = new Map(view.corps.map((c) => [c.id, c.name]));
    const firstCorps = view.corps[0];
    assert.ok(firstCorps !== undefined);
    assert.ok(
      humanizeLogEntry(`Reinforcements arrived (${firstCorps.id}).`, corpsMap).includes(
        firstCorps.name,
      ),
    );

    const sampleLogs = [
      'G-2 intelligence indicates OB West has shifted to Mobile Defense posture.',
      'Brussels liberated by Allied forces.',
      `US reinforcements arrived in theater (${firstCorps.id}).`,
      'Channel storm halves Mulberry capacity.',
      'Luftwaffe Bodenplatte strike hits Allied airfields.',
    ];
    const digest = buildMorningBriefingDigest(view, sampleLogs);

    assert.equal(digest.isOpeningTurn, false);
    const bySeat = new Map(digest.officers.map((o) => [o.seatId, o]));

    assert.ok(bySeat.get('strong')?.events.some((e) => e.category === 'AXIS'));
    assert.ok(bySeat.get('bull')?.events.some((e) => e.category === 'CAPTURE'));
    assert.ok(bySeat.get('lee')?.events.some((e) => e.category === 'LOGISTICS'));
    assert.ok(bySeat.get('tedder')?.events.some((e) => e.category === 'AIR'));
    assert.ok(bySeat.get('grasett')?.events.some((e) => e.category === 'REINFORCEMENTS'));

    // Raw internal corps ID must be humanized
    assert.equal(
      digest.allRecentEvents.some((e) => e.text.includes(firstCorps.id)),
      false,
    );
    assert.equal(
      digest.allRecentEvents.some((e) => e.text.includes(firstCorps.name)),
      true,
    );
  });

  it('explains ground and air weather impact in plain English across all 4 weather types', () => {
    const state = createCampaignState(makeDefaultConfig({ seed: 7 }));
    const cases: Array<{
      weather: 'clear' | 'overcast' | 'rain_mud' | 'snow_freeze';
      sortieText: string;
      groundText: string;
    }> = [
      { weather: 'clear', sortieText: '100%', groundText: 'Dry ground' },
      { weather: 'overcast', sortieText: '30%', groundText: 'does not slow' },
      { weather: 'rain_mud', sortieText: '10%', groundText: '+1 MP' },
      { weather: 'snow_freeze', sortieText: '20%', groundText: 'Winter Readiness' },
    ];

    for (const tc of cases) {
      state.weather = tc.weather;
      const digest = buildMorningBriefingDigest(toPublicCampaignView(state), []);
      const lee = digest.officers.find((o) => o.seatId === 'lee');
      const tedder = digest.officers.find((o) => o.seatId === 'tedder');
      assert.ok(lee !== undefined && tedder !== undefined);
      assert.ok(
        lee.highlights.some((h) => h.detail.includes(tc.groundText)),
        `Expected Lee ground weather to mention "${tc.groundText}" for ${tc.weather}`,
      );
      assert.ok(
        tedder.headline.includes(tc.sortieText),
        `Expected Tedder headline to mention "${tc.sortieText}" for ${tc.weather}`,
      );
    }
  });

  it('flags Lee as URGENT with a Scheldt map jump when Antwerp is blocked & fuel is low', () => {
    const state = createCampaignState(makeDefaultConfig({ seed: 99 }));
    state.turn = 18;
    state.fuelPool = 25;
    state.winterReadiness = 30;
    const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    if (antwerp !== undefined) {
      antwerp.owner = 'allies';
      antwerp.portActive = false;
    }

    const digest = buildMorningBriefingDigest(toPublicCampaignView(state), []);
    const lee = digest.officers.find((o) => o.seatId === 'lee');
    assert.ok(lee !== undefined);
    assert.equal(lee.status, 'URGENT');
    assert.ok(
      lee.highlights.some((h) => h.id === 'scheldt_blockade' && h.mapJump !== undefined),
    );
    assert.ok(lee.highlights.some((h) => h.id === 'winter_readiness' && h.hqTab === 'supply'));
  });

  it('resolves map jump targets for dispatches mentioning Antwerp or Paris', () => {
    const state = createCampaignState(makeDefaultConfig({ seed: 11 }));
    const view = toPublicCampaignView(state);
    const baseDispatch: DispatchMessage = {
      instanceId: 'test_1',
      id: 'shell_ration',
      turnReceived: 12,
      dateISO: '1944-08-22',
      priority: 'FLASH',
      from: 'Lt. Gen. John C. H. Lee',
      subject: 'Antwerp Port Blocked by Scheldt Batteries',
      body: 'Clear the Scheldt Estuary immediately.',
      requiresReply: false,
      resolved: false,
    };

    const antwerpJump = resolveDispatchMapJump(baseDispatch, view);
    assert.deepEqual(antwerpJump, {
      col: ANTWERP_HEX.col,
      row: ANTWERP_HEX.row,
      label: 'Antwerp & Scheldt',
    });

    const parisJump = resolveDispatchMapJump(
      { ...baseDispatch, subject: 'Paris Uprising', body: 'Free French forces rising in Paris.' },
      view,
    );
    assert.deepEqual(parisJump, {
      col: PARIS_HEX.col,
      row: PARIS_HEX.row,
      label: 'Paris',
    });
  });

  it('strictly enforces the Hidden Command Trust firewall (zero Trust leaks)', () => {
    const state = createCampaignState(makeDefaultConfig({ seed: 1234 }));
    const digest = buildMorningBriefingDigest(toPublicCampaignView(state), [
      'Allied assault repulsed near Caen.',
    ]);
    const serialized = JSON.stringify(digest);

    assert.doesNotMatch(serialized, /hiddenRelationships/i);
    assert.doesNotMatch(
      serialized,
      /montyTrust|bradleyTrust|pattonTrust|churchillTrust|marshallTrust|tedderTrust/i,
    );
    assert.doesNotMatch(serialized, /\btrust\s*[:=]\s*\d+/i);
  });
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import {
  SeededRNG,
  canonicalStringify,
  computeStateHash,
  normalizeSeed,
  sha256Hex,
} from './rng.ts';
import {
  HISTORICAL_DEFAULT_STAFF,
  INITIAL_COALITION_COHESION,
  INITIAL_HIDDEN_RELATIONSHIPS,
  SCHEMA_VERSION,
  toPublicCampaignView,
} from './types.ts';
import type { CampaignState, CommandStakeholderId, CommanderRelationship } from './types.ts';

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

function makeMinimalCampaignState(overrides: Partial<CampaignState> = {}): CampaignState {
  return {
    schemaVersion: SCHEMA_VERSION,
    playableSide: 'allies',
    seed: 19440606,
    rngState: 19440606,
    turn: 1,
    maxTurns: 48,
    dateISO: '1944-06-06',
    phase: 'BRIEFING',
    weather: 'overcast',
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
    fuelPool: 80,
    winterReadiness: 20,
    replacementPoints: 40,
    rearAreaStability: 80,
    airWingsTotal: 3,
    airStrategicBombingWings: 3,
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
      panzerSurpriseLockTurns: 1,
      bodenplatteTriggered: false,
      earlyAssaultAlert: false,
      g2SurpriseDelay: false,
      readinessBonusTurns: 0,
    },
    hexes: [],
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
    dragoonFuelTaxTurns: 4,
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

describe('normalizeSeed & Mulberry32 SeededRNG', () => {
  it('normalizes numeric and string seeds deterministically to uint32', () => {
    assert.equal(normalizeSeed(0), 0);
    assert.equal(normalizeSeed(42.9), 42);
    assert.equal(normalizeSeed(-1), 0xffffffff);
    assert.equal(normalizeSeed(''), 0x811c9dc5);
    assert.equal(normalizeSeed('overlord-1944'), normalizeSeed('overlord-1944'));
    assert.notEqual(normalizeSeed('overlord-1944'), normalizeSeed('overlord-1945'));

    assert.throws(() => normalizeSeed(Number.NaN), RangeError);
    assert.throws(() => normalizeSeed(Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => normalizeSeed(Number.NEGATIVE_INFINITY), RangeError);
  });

  it('produces bit-exact reproducible streams for identical numeric or string seeds', () => {
    const a = new SeededRNG('d-day-normandy');
    const b = new SeededRNG('d-day-normandy');
    const c = new SeededRNG('d-day-calais');

    const streamA: number[] = [];
    const streamB: number[] = [];
    const streamC: number[] = [];

    for (let i = 0; i < 200; i += 1) {
      streamA.push(a.nextUint32());
      streamB.push(b.nextUint32());
      streamC.push(c.nextUint32());
    }

    assert.deepEqual(streamA, streamB);
    assert.notDeepEqual(streamA, streamC);
    assert.equal(a.getState(), b.getState());
  });

  it('persists and restores mid-stream state via getState/fromState and isolates clones', () => {
    const original = new SeededRNG(19440606);
    for (let i = 0; i < 37; i += 1) {
      original.nextFloat();
    }

    const savedState = original.getState();
    const restored = SeededRNG.fromState(savedState);
    const cloned = original.clone();

    for (let i = 0; i < 150; i += 1) {
      const v1 = original.nextUint32();
      const v2 = restored.nextUint32();
      const v3 = cloned.nextUint32();
      assert.equal(v1, v2);
      assert.equal(v1, v3);
    }

    // Mutating original does not advance an already-taken clone.
    const branch = original.clone();
    original.nextUint32();
    assert.notEqual(original.getState(), branch.getState());

    // Invalid fromState inputs throw RangeError.
    assert.throws(() => SeededRNG.fromState(-1), RangeError);
    assert.throws(() => SeededRNG.fromState(0x100000000), RangeError);
    assert.throws(() => SeededRNG.fromState(12.5), RangeError);
    assert.throws(() => SeededRNG.fromState(Number.NaN), RangeError);
  });

  it('enforces bounds, uniform stream consumption, and RangeError guards across sampling APIs', () => {
    const rng = new SeededRNG(987654321);

    // nextFloat strictly in [0, 1)
    for (let i = 0; i < 1000; i += 1) {
      const f = rng.nextFloat();
      assert.ok(f >= 0 && f < 1, `Expected float in [0, 1), got ${String(f)}`);
    }

    // nextInt inclusive coverage and negative bounds
    const seenDie = new Set<number>();
    for (let i = 0; i < 300; i += 1) {
      const roll = rng.nextInt(1, 6);
      assert.ok(Number.isInteger(roll) && roll >= 1 && roll <= 6);
      seenDie.add(roll);
    }
    assert.equal(seenDie.size, 6);

    for (let i = 0; i < 100; i += 1) {
      const neg = rng.nextInt(-5, -2);
      assert.ok(Number.isInteger(neg) && neg >= -5 && neg <= -2);
    }
    assert.equal(rng.nextInt(7, 7), 7);

    // range() in [0.90, 1.10) and consumes state even when min === max
    for (let i = 0; i < 500; i += 1) {
      const v = rng.range(0.9, 1.1);
      assert.ok(v >= 0.9 && v < 1.1);
    }
    const beforeDegenerateRange = rng.getState();
    assert.equal(rng.range(1.0, 1.0), 1.0);
    assert.notEqual(rng.getState(), beforeDegenerateRange);

    // chance() always advances stream and respects p <= 0 / p >= 1
    const beforeZeroChance = rng.getState();
    assert.equal(rng.chance(0), false);
    assert.notEqual(rng.getState(), beforeZeroChance);

    const beforeNegChance = rng.getState();
    assert.equal(rng.chance(-0.25), false);
    assert.notEqual(rng.getState(), beforeNegChance);

    const beforeOneChance = rng.getState();
    assert.equal(rng.chance(1), true);
    assert.notEqual(rng.getState(), beforeOneChance);

    let heads = 0;
    for (let i = 0; i < 2000; i += 1) {
      if (rng.chance(0.5)) heads += 1;
    }
    assert.ok(heads > 900 && heads < 1100, `Unexpected binomial count for p=0.5: ${String(heads)}`);

    // pick()
    const options = ['alpha', 'bravo', 'charlie'] as const;
    const picked = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const choice = rng.pick(options);
      assert.ok(options.includes(choice));
      picked.add(choice);
    }
    assert.equal(picked.size, 3);
    assert.equal(rng.pick(['solo']), 'solo');

    // Invalid argument guards
    assert.throws(() => rng.nextInt(5, 4), RangeError);
    assert.throws(() => rng.nextInt(1.2, 5), RangeError);
    assert.throws(() => rng.nextInt(1, 5.5), RangeError);
    assert.throws(() => rng.range(2, 1), RangeError);
    assert.throws(() => rng.range(Number.NaN, 1), RangeError);
    assert.throws(() => rng.range(0, Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => rng.chance(Number.NaN), RangeError);
    assert.throws(() => rng.chance(Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => rng.pick([]), RangeError);
  });

  it('rejects unsafe integer endpoints in nextInt and enforces strict half-open < max in range on sub-ULP intervals', () => {
    const rng = new SeededRNG(20261225);

    // Unsafe integer endpoints (>= 2^53 or <= -2^53) must throw RangeError even if span is small.
    const unsafeHigh = 2 ** 53;
    const unsafeLow = -(2 ** 53);
    assert.throws(() => rng.nextInt(unsafeHigh, unsafeHigh + 2), RangeError);
    assert.throws(() => rng.nextInt(unsafeLow - 2, unsafeLow), RangeError);
    assert.throws(() => rng.nextInt(0, Number.MAX_SAFE_INTEGER), RangeError); // span = 2^53

    // Exact safe-integer degenerate bounds remain valid.
    assert.equal(rng.nextInt(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
    assert.equal(rng.nextInt(Number.MIN_SAFE_INTEGER, Number.MIN_SAFE_INTEGER), Number.MIN_SAFE_INTEGER);

    // Sub-ULP interval [1, 1 + Number.EPSILON): IEEE-754 `1 + u * EPSILON` rounds to `max` whenever u >= 0.5;
    // range() must strictly guarantee min <= v < max across all draws.
    const min = 1.0;
    const max = 1.0 + Number.EPSILON;
    let highUCount = 0;
    const mirror = rng.clone();
    for (let i = 0; i < 200; i += 1) {
      const u = mirror.nextFloat();
      if (u >= 0.5) highUCount += 1;
      const value = rng.range(min, max);
      assert.ok(value >= min && value < max, `Expected [${min}, ${max}), got ${String(value)}`);
    }
    assert.ok(highUCount > 50, 'Expected test stream to exercise IEEE-754 round-to-max draws');
  });
});

describe('canonicalStringify & Pure-TS FIPS 180-4 sha256Hex', () => {
  it('sorts object keys lexicographically, normalizes -0, omits undefined keys, and maps undefined array entries to null', () => {
    const a = { z: 1, a: { d: -0, b: undefined, c: [1, undefined, 'ok'] } };
    const b = { a: { c: [1, undefined, 'ok'], d: 0 }, z: 1 };

    assert.equal(canonicalStringify(a), '{"a":{"c":[1,null,"ok"],"d":0},"z":1}');
    assert.equal(canonicalStringify(a), canonicalStringify(b));

    // Shared non-circular DAG reference is permitted.
    const shared = { col: 19, row: 8 };
    assert.equal(canonicalStringify([shared, shared]), '[{"col":19,"row":8},{"col":19,"row":8}]');
  });

  it('rejects NaN, Infinity, -Infinity, top-level undefined, and circular references', () => {
    assert.throws(() => canonicalStringify(Number.NaN), /Non-finite/);
    assert.throws(() => canonicalStringify(Number.POSITIVE_INFINITY), /Non-finite/);
    assert.throws(() => canonicalStringify(Number.NEGATIVE_INFINITY), /Non-finite/);
    assert.throws(() => canonicalStringify({ nested: [1, Number.NaN] }), /Non-finite/);
    assert.throws(() => canonicalStringify(undefined), TypeError);

    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic['cycle'] = cyclic;
    assert.throws(() => canonicalStringify(cyclic), TypeError);
  });

  it('matches official NIST FIPS 180-4 SHA-256 test vectors and Node crypto oracle across block boundaries and UTF-8', () => {
    // Official NIST FIPS 180-4 vectors
    assert.equal(
      sha256Hex(''),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    assert.equal(
      sha256Hex('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    assert.equal(
      sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
    assert.equal(
      sha256Hex(
        'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
      ),
      'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
    );

    // Block-boundary lengths (55, 56, 63, 64, 65, 128, 2000) & multi-byte UTF-8 + emoji + lone surrogates
    const probes = [
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(63),
      'a'.repeat(64),
      'a'.repeat(65),
      'x'.repeat(128),
      'SHAEF-1944-'.repeat(200),
      'Saint-Lô — Fallschirmjäger — Rhône — ⚔️ — 西部戦線',
      'lone-high-\uD800-and-low-\uDC00-surrogates',
    ];

    for (const sample of probes) {
      const expected = createHash('sha256').update(sample, 'utf8').digest('hex');
      assert.equal(sha256Hex(sample), expected, `SHA-256 mismatch on sample length ${String(sample.length)}`);
    }
  });
});

function reverseKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(reverseKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const reversed: Record<string, unknown> = {};
    for (const key of Object.keys(record).reverse()) {
      reversed[key] = reverseKeysDeep(record[key]);
    }
    return reversed;
  }
  return value;
}

describe('computeStateHash & toPublicCampaignView', () => {
  it('computes identical 64-hex state hash regardless of key order and detects state mutations or NaN', () => {
    const stateA = makeMinimalCampaignState();
    const reordered = reverseKeysDeep(stateA) as CampaignState;

    const hashA = computeStateHash(stateA);
    const hashB = computeStateHash(reordered);

    assert.match(hashA, /^[0-9a-f]{64}$/);
    assert.equal(hashA, hashB);

    const mutated = makeMinimalCampaignState({ fuelPool: 79 });
    assert.notEqual(computeStateHash(mutated), hashA);

    const poisoned = makeMinimalCampaignState({ fuelPool: Number.NaN });
    assert.throws(() => computeStateHash(poisoned), /Non-finite/);
  });

  it('strips all hidden numeric trust metrics in toPublicCampaignView and surfaces qualitative cues only', () => {
    const state = makeMinimalCampaignState();
    state.hiddenRelationships.commanders.montgomery.trustLevel = 25;
    state.hiddenRelationships.commanders.washington.trustLevel = 30;
    state.hiddenRelationships.coalitionCohesion = 40;

    const publicView = toPublicCampaignView(state);

    assert.equal('hiddenRelationships' in publicView, false);
    const serialized = JSON.stringify(publicView);
    assert.equal(serialized.includes('hiddenRelationships'), false);
    assert.equal(serialized.includes('trustLevel'), false);
    assert.equal(serialized.includes('personalFriction'), false);
    assert.equal(serialized.includes('politicalLoyalty'), false);
    assert.equal(serialized.includes('cpArbitrationCost'), false);
    assert.equal(serialized.includes('coalitionCohesion'), false);

    assert.ok(publicView.commandClimateCues.length >= 3);
    for (const cue of publicView.commandClimateCues) {
      assert.equal(/\d/.test(cue), false, `Cue must contain zero numeric scores: "${cue}"`);
    }

    // Calm state emits steady default cue without digits.
    const calmState = makeMinimalCampaignState();
    calmState.hiddenRelationships.commanders.montgomery.personalFriction = 40;
    const calmView = toPublicCampaignView(calmState);
    assert.equal(calmView.commandClimateCues.length, 1);
    assert.equal(/\d/.test(calmView.commandClimateCues[0] ?? ''), false);
  });
});

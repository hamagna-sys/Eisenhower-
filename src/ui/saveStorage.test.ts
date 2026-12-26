// Native Node 22 test suite for src/ui/saveStorage.ts (localStorage & JSON save/load helpers).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  HISTORICAL_DEFAULT_STAFF,
  PARIS_HEX,
  SAVE_STORAGE_KEY,
} from '../engine/types.ts';
import type { CampaignState, OrderPacket, StaffSelection } from '../engine/types.ts';
import { computeStateHash } from '../engine/rng.ts';
import { getHex } from '../engine/hexMath.ts';
import {
  applyOrder,
  cloneCampaignState,
  computeAlliedVictoryPoints,
  createCampaignState,
  endTurn,
} from '../engine/turnLoop.ts';
import {
  clearSavedCampaign,
  exportCampaignJson,
  importCampaignJson,
  loadCampaignFromStorage,
  peekSavedCampaignSummary,
  saveCampaignToStorage,
} from './saveStorage.ts';
import type { StorageLike } from './saveStorage.ts';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  keys(): string[] {
    return [...this.store.keys()];
  }
}

function createSampleCampaign(): {
  readonly state: CampaignState;
  readonly orderHistory: readonly OrderPacket[];
} {
  let state = createCampaignState(
    {
      overlordPlan: {
        landingSite: 'normandy',
        commitDragoon: true,
        launchDate: '1944-06-06',
      },
      staff: { ...HISTORICAL_DEFAULT_STAFF },
      seed: 19440606,
    },
  );

  const history: OrderPacket[] = [];

  // Advance BRIEFING -> COMMAND_LOGISTICS
  const step1: OrderPacket = { type: 'ADVANCE_PHASE', side: 'allies' };
  const r1 = applyOrder(state, step1);
  assert.equal(r1.ok, true, r1.error);
  state = r1.state;
  history.push(step1);

  // Set shipping mix and press posture in COMMAND_LOGISTICS
  const step2: OrderPacket = {
    type: 'SET_SHIPPING_MIX',
    side: 'allies',
    mix: { fuelAmmo: 70, winterGear: 20, civilianRelief: 10 },
  };
  const r2 = applyOrder(state, step2);
  assert.equal(r2.ok, true, r2.error);
  state = r2.state;
  history.push(step2);

  const step3: OrderPacket = {
    type: 'SET_PRESS_POSTURE',
    side: 'allies',
    posture: 'spotlight_monty',
  };
  const r3 = applyOrder(state, step3);
  assert.equal(r3.ok, true, r3.error);
  state = r3.state;
  history.push(step3);

  // Advance COMMAND_LOGISTICS -> OPERATIONAL
  const step4: OrderPacket = { type: 'ADVANCE_PHASE', side: 'allies' };
  const r4 = applyOrder(state, step4);
  assert.equal(r4.ok, true, r4.error);
  state = r4.state;
  history.push(step4);

  return { state, orderHistory: history };
}

describe('saveStorage — localStorage persistence & canonical JSON codecs', () => {
  it('saves and loads a campaign round-trip with exact stateHash and orderHistory preserved', () => {
    const storage = new MemoryStorage();
    const { state, orderHistory } = createSampleCampaign();
    const expectedHash = computeStateHash(state);

    const saveRes = saveCampaignToStorage(state, orderHistory, storage);
    assert.equal(saveRes.ok, true, saveRes.error);
    assert.deepEqual(storage.keys(), [SAVE_STORAGE_KEY]);
    assert.equal(SAVE_STORAGE_KEY, 'eisenhower_save_v1');

    const loadRes = loadCampaignFromStorage(storage);
    assert.equal(loadRes.ok, true);
    assert.equal(loadRes.stateHash, expectedHash);
    assert.equal(computeStateHash(loadRes.state), expectedHash);
    assert.deepEqual(loadRes.state, state);
    assert.deepEqual(loadRes.orderHistory, orderHistory);
  });

  it('defaults orderHistory to an empty array when saved without orderHistory', () => {
    const storage = new MemoryStorage();
    const { state } = createSampleCampaign();
    const expectedHash = computeStateHash(state);

    const saveRes = saveCampaignToStorage(state, undefined, storage);
    assert.equal(saveRes.ok, true);

    const loadRes = loadCampaignFromStorage(storage);
    assert.equal(loadRes.ok, true);
    assert.equal(loadRes.stateHash, expectedHash);
    assert.deepEqual(loadRes.orderHistory, []);
    assert.deepEqual(loadRes.state, state);
  });

  it('returns ok: false when loading from empty storage', () => {
    const storage = new MemoryStorage();
    const loadRes = loadCampaignFromStorage(storage);
    assert.equal(loadRes.ok, false);
  });

  it('peeks accurate SavedCampaignSummary across Turn 0 variants, turn progression, and VP changes', () => {
    const storage = new MemoryStorage();
    assert.equal(peekSavedCampaignSummary(storage), null);

    const customStaff: StaffSelection = {
      cos: 'cos_hard_charging',
      g1_personnel: 'g1_veteran',
      g2_intel: 'g2_ultra',
      g3_ops: 'g3_spearhead',
      g4_logistics: 'g4_port_first',
      g5_civilAffairs: 'g5_total_war',
    };

    let state = createCampaignState({
      overlordPlan: {
        landingSite: 'pas_de_calais',
        commitDragoon: false,
        launchDate: '1944-06-19',
      },
      staff: customStaff,
      seed: 19440619,
    });

    // Advance to OPERATIONAL and end Turn 1 so turn advances to 2
    const a1 = applyOrder(state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(a1.ok, true);
    const a2 = applyOrder(a1.state, { type: 'ADVANCE_PHASE', side: 'allies' });
    assert.equal(a2.ok, true);
    const turn2 = endTurn(a2.state);
    state = cloneCampaignState(turn2.state);

    // Flip Paris to Allied ownership to confirm VP computation is reflected in summary
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    assert.ok(paris !== undefined);
    paris.owner = 'allies';

    const expectedVp = computeAlliedVictoryPoints(state);
    assert.ok(expectedVp >= 10);
    const expectedHash = computeStateHash(state);

    assert.equal(saveCampaignToStorage(state, [], storage).ok, true);

    const summary = peekSavedCampaignSummary(storage);
    assert.ok(summary !== null);
    assert.deepEqual(summary, {
      turn: state.turn,
      maxTurns: 46,
      dateISO: state.dateISO,
      landingSite: 'pas_de_calais',
      commitDragoon: false,
      launchDate: '1944-06-19',
      vp: expectedVp,
      stateHash: expectedHash,
    });
  });

  it('clears saved campaign under SAVE_STORAGE_KEY without disturbing unrelated keys', () => {
    const storage = new MemoryStorage();
    const { state } = createSampleCampaign();

    storage.setItem('unrelated_setting', 'keep-me');
    assert.equal(saveCampaignToStorage(state, [], storage).ok, true);
    assert.ok(peekSavedCampaignSummary(storage) !== null);

    clearSavedCampaign(storage);

    assert.equal(peekSavedCampaignSummary(storage), null);
    assert.equal(loadCampaignFromStorage(storage).ok, false);
    assert.equal(storage.getItem('unrelated_setting'), 'keep-me');
  });

  it('exports and imports canonical JSON deterministically with full parity', () => {
    const { state, orderHistory } = createSampleCampaign();
    const expectedHash = computeStateHash(state);

    const jsonA = exportCampaignJson(state, orderHistory);
    const jsonB = exportCampaignJson(cloneCampaignState(state), [...orderHistory]);
    assert.equal(jsonA, jsonB);

    const imported = importCampaignJson(jsonA);
    assert.equal(imported.ok, true);
    assert.equal(imported.stateHash, expectedHash);
    assert.deepEqual(imported.state, state);
    assert.deepEqual(imported.orderHistory, orderHistory);
  });

  it('rejects malformed, tampered, schema-invalid, and prototype-polluted JSON payloads cleanly', () => {
    const { state, orderHistory } = createSampleCampaign();
    const validJson = exportCampaignJson(state, orderHistory);

    // 1. Empty / malformed JSON
    for (const bad of ['', '   ', '{not-json', 'null', '[]', '"hello"']) {
      const res = importCampaignJson(bad);
      assert.equal(res.ok, false);
      assert.ok(res.error.length > 0);
    }

    // 2. Tampered state field -> SHA-256 stateHash mismatch
    const tampered = validJson.replace(`"fuelPool":${String(state.fuelPool)}`, `"fuelPool":${String(state.fuelPool === 50 ? 49 : 50)}`);
    assert.notEqual(tampered, validJson);
    const tamperedRes = importCampaignJson(tampered);
    assert.equal(tamperedRes.ok, false);
    assert.match(tamperedRes.error, /integrity|stateHash/i);

    // 3. Prototype pollution at top-level and nested inside state
    const topProto = validJson.replace('{', '{"__proto__":{"polluted":true},');
    const topProtoRes = importCampaignJson(topProto);
    assert.equal(topProtoRes.ok, false);
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);

    const nestedConstructor = validJson.replace(
      `"fuelPool":${String(state.fuelPool)}`,
      `"constructor":{"prototype":{"polluted":true}},"fuelPool":${String(state.fuelPool)}`,
    );
    const nestedRes = importCampaignJson(nestedConstructor);
    assert.equal(nestedRes.ok, false);
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);

    // 4. Unexpected top-level key & invalid schemaVersion
    const extraKey = validJson.replace('{', '{"unexpectedField":123,');
    assert.equal(importCampaignJson(extraKey).ok, false);

    const wrongVersion = validJson.replace('"schemaVersion":1', '"schemaVersion":99');
    assert.equal(importCampaignJson(wrongVersion).ok, false);

    // 5. Corrupted payload in storage -> loadCampaignFromStorage returns ok:false & peek returns null
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, topProto);
    assert.equal(loadCampaignFromStorage(storage).ok, false);
    assert.equal(peekSavedCampaignSummary(storage), null);
  });

  it('falls back gracefully without throwing when storage is null or throws SecurityError/QuotaExceededError', () => {
    const { state, orderHistory } = createSampleCampaign();

    // Explicit null storage
    const nullSave = saveCampaignToStorage(state, orderHistory, null);
    assert.equal(nullSave.ok, false);
    assert.ok(typeof nullSave.error === 'string' && nullSave.error.length > 0);

    const nullLoad = loadCampaignFromStorage(null);
    assert.equal(nullLoad.ok, false);

    assert.equal(peekSavedCampaignSummary(null), null);
    assert.doesNotThrow(() => clearSavedCampaign(null));

    // Throwing StorageLike implementation
    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError: storage access denied');
      },
      setItem() {
        throw new Error('QuotaExceededError: storage full');
      },
      removeItem() {
        throw new Error('SecurityError: cannot clear storage');
      },
    };

    const errSave = saveCampaignToStorage(state, orderHistory, throwingStorage);
    assert.equal(errSave.ok, false);
    assert.match(errSave.error ?? '', /QuotaExceededError/);

    const errLoad = loadCampaignFromStorage(throwingStorage);
    assert.equal(errLoad.ok, false);
    assert.match(errLoad.error ?? '', /SecurityError/);

    assert.equal(peekSavedCampaignSummary(throwingStorage), null);
    assert.doesNotThrow(() => clearSavedCampaign(throwingStorage));
  });

  it('never throws when globalThis.localStorage getter itself throws (sandboxed iframe)', () => {
    const { state } = createSampleCampaign();
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: Failed to read localStorage from sandboxed iframe');
      },
    });

    try {
      const saveRes = saveCampaignToStorage(state);
      assert.equal(saveRes.ok, false);

      const loadRes = loadCampaignFromStorage();
      assert.equal(loadRes.ok, false);

      assert.equal(peekSavedCampaignSummary(), null);
      assert.doesNotThrow(() => clearSavedCampaign());
    } finally {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});

// Browser localStorage persistence & canonical JSON save/load helpers for Eisenhower!.
// Strictly pure with injectable StorageLike so Node 22 tests run headless without DOM,
// and wrapped in try/catch so sandboxed iframes or quota limits never throw uncaught errors.

import { SAVE_STORAGE_KEY } from '../engine/types.ts';
import type {
  CampaignState,
  LandingSite,
  LaunchDate,
  OrderPacket,
} from '../engine/types.ts';
import {
  computeAlliedVictoryPoints,
  deserializeSave,
  serializeSave,
} from '../engine/turnLoop.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedCampaignSummary {
  readonly turn: number;
  readonly maxTurns: 46 | 48;
  readonly dateISO: string;
  readonly landingSite: LandingSite;
  readonly commitDragoon: boolean;
  readonly launchDate: LaunchDate;
  readonly vp: number;
  readonly stateHash: string;
}

export type SaveCampaignResult = {
  readonly ok: boolean;
  readonly error?: string;
};

export type LoadCampaignResult =
  | {
      readonly ok: true;
      readonly state: CampaignState;
      readonly orderHistory: readonly OrderPacket[];
      readonly stateHash: string;
    }
  | {
      readonly ok: false;
      readonly error?: string;
    };

export type ImportCampaignResult =
  | {
      readonly ok: true;
      readonly state: CampaignState;
      readonly orderHistory: readonly OrderPacket[];
      readonly stateHash: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

function isStorageLike(value: unknown): value is StorageLike {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<StorageLike>;
  return (
    typeof candidate.getItem === 'function' &&
    typeof candidate.setItem === 'function' &&
    typeof candidate.removeItem === 'function'
  );
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage === null) {
    return null;
  }
  if (storage !== undefined) {
    return isStorageLike(storage) ? storage : null;
  }
  try {
    const candidate: unknown = (globalThis as { readonly localStorage?: unknown }).localStorage;
    return isStorageLike(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err;
  }
  return fallback;
}

/**
 * Serializes a CampaignState into canonical JSON with SHA-256 stateHash integrity stamp.
 */
export function exportCampaignJson(
  state: CampaignState,
  orderHistory?: readonly OrderPacket[],
): string {
  return serializeSave(state, orderHistory);
}

/**
 * Validates and imports a canonical JSON save payload without throwing.
 * Rejects malformed JSON, prototype-pollution keys, invalid schema fields, or SHA-256 hash mismatches.
 */
export function importCampaignJson(json: string): ImportCampaignResult {
  try {
    const parsed = deserializeSave(json);
    return {
      ok: true,
      state: parsed.state,
      orderHistory: parsed.orderHistory ?? [],
      stateHash: parsed.stateHash,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatErrorMessage(err, 'Invalid campaign save JSON.'),
    };
  }
}

/**
 * Persists a serialized CampaignState under SAVE_STORAGE_KEY ('eisenhower_save_v1').
 * Never throws when storage is unavailable, sandboxed, or out of quota.
 */
export function saveCampaignToStorage(
  state: CampaignState,
  orderHistory?: readonly OrderPacket[],
  storage?: StorageLike | null,
): SaveCampaignResult {
  const target = resolveStorage(storage);
  if (target === null) {
    return { ok: false, error: 'Browser localStorage is unavailable.' };
  }
  try {
    const payload = serializeSave(state, orderHistory);
    target.setItem(SAVE_STORAGE_KEY, payload);
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatErrorMessage(err, 'Failed to write campaign save to localStorage.'),
    };
  }
}

/**
 * Loads and verifies the saved CampaignState stored under SAVE_STORAGE_KEY ('eisenhower_save_v1').
 * Never throws on missing storage, SecurityError, or corrupted payloads.
 */
export function loadCampaignFromStorage(storage?: StorageLike | null): LoadCampaignResult {
  const target = resolveStorage(storage);
  if (target === null) {
    return { ok: false, error: 'Browser localStorage is unavailable.' };
  }
  let raw: string | null;
  try {
    raw = target.getItem(SAVE_STORAGE_KEY);
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatErrorMessage(err, 'Failed to read campaign save from localStorage.'),
    };
  }
  if (raw === null) {
    return { ok: false, error: 'No saved campaign found.' };
  }
  const imported = importCampaignJson(raw);
  if (!imported.ok) {
    return { ok: false, error: imported.error };
  }
  return imported;
}

/**
 * Returns a UI-safe summary of the currently saved campaign (zero hidden Trust fields),
 * or null if no valid save exists or storage is inaccessible.
 */
export function peekSavedCampaignSummary(
  storage?: StorageLike | null,
): SavedCampaignSummary | null {
  const loaded = loadCampaignFromStorage(storage);
  if (!loaded.ok) {
    return null;
  }
  const { state, stateHash } = loaded;
  return {
    turn: state.turn,
    maxTurns: state.maxTurns,
    dateISO: state.dateISO,
    landingSite: state.overlordPlan.landingSite,
    commitDragoon: state.overlordPlan.commitDragoon,
    launchDate: state.overlordPlan.launchDate,
    vp: computeAlliedVictoryPoints(state),
    stateHash,
  };
}

/**
 * Removes SAVE_STORAGE_KEY ('eisenhower_save_v1') from storage safely without throwing.
 */
export function clearSavedCampaign(storage?: StorageLike | null): void {
  const target = resolveStorage(storage);
  if (target === null) {
    return;
  }
  try {
    target.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Sandboxed or read-only storage: ignore gracefully.
  }
}

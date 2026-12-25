// Layer 1 — Deterministic Mulberry32 PRNG, Canonical JSON & Pure-TS FIPS 180-4 SHA-256.
// Imports ONLY types from ./types.ts (zero node:crypto, zero TextEncoder, zero Buffer, zero Math.random).

import type { CampaignState, RngLike } from './types.ts';

/**
 * Normalizes a numeric or string seed into an unsigned 32-bit integer.
 * String seeds are hashed deterministically with 32-bit FNV-1a over UTF-16 code units.
 */
export function normalizeSeed(seed: number | string): number {
  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) {
      throw new RangeError('Seed must be a finite number');
    }
    return Math.trunc(seed) >>> 0;
  }

  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Deterministic Mulberry32 PRNG with explicit uint32 state persistence.
 */
export class SeededRNG implements RngLike {
  private state: number;

  constructor(seed: number | string) {
    this.state = normalizeSeed(seed);
  }

  static fromState(rngState: number): SeededRNG {
    if (!Number.isInteger(rngState) || rngState < 0 || rngState > 0xffffffff) {
      throw new RangeError(
        `Invalid uint32 RNG state: expected integer in [0, 4294967295], received ${String(rngState)}`,
      );
    }
    const rng = new SeededRNG(0);
    rng.state = rngState >>> 0;
    return rng;
  }

  getState(): number {
    return this.state >>> 0;
  }

  nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  nextFloat(): number {
    return this.nextUint32() / 4294967296;
  }

  nextInt(minInclusive: number, maxInclusive: number): number {
    if (
      !Number.isSafeInteger(minInclusive) ||
      !Number.isSafeInteger(maxInclusive) ||
      maxInclusive < minInclusive
    ) {
      throw new RangeError(
        `Invalid integer range [${String(minInclusive)}, ${String(maxInclusive)}]`,
      );
    }
    const span = maxInclusive - minInclusive + 1;
    if (!Number.isSafeInteger(span)) {
      throw new RangeError(
        `Integer range span exceeds safe integer limit: [${String(minInclusive)}, ${String(maxInclusive)}]`,
      );
    }
    return minInclusive + Math.floor(this.nextFloat() * span);
  }

  range(min: number, max: number): number {
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
      throw new RangeError(`Invalid float range [${String(min)}, ${String(max)}]`);
    }
    // Always advance the PRNG stream uniformly even when min === max.
    const u = this.nextFloat();
    if (min === max) {
      return min;
    }
    const span = max - min;
    const result = Number.isFinite(span) ? min + u * span : min * (1 - u) + max * u;
    return result >= max ? min : result;
  }

  chance(probability: number): boolean {
    if (!Number.isFinite(probability)) {
      throw new RangeError(`Invalid probability: ${String(probability)}`);
    }
    // Always draw from the stream so probability clamping never shifts downstream rolls.
    const roll = this.nextFloat();
    return roll < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new RangeError('Cannot pick an element from an empty array');
    }
    const idx = this.nextInt(0, items.length - 1);
    return items[idx] as T;
  }

  clone(): SeededRNG {
    return SeededRNG.fromState(this.getState());
  }
}

// ---------------------------------------------------------------------------
// Canonical JSON Serialization (key-sorted, NaN/Infinity-rejecting)
// ---------------------------------------------------------------------------

function serializeCanonical(value: unknown, seen: Set<object>): string {
  if (value === null) {
    return 'null';
  }

  const valueType = typeof value;
  if (valueType === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (valueType === 'number') {
    const num = value as number;
    if (!Number.isFinite(num)) {
      throw new Error(`Non-finite number in canonical state: ${String(num)}`);
    }
    return Object.is(num, -0) ? '0' : String(num);
  }
  if (valueType === 'string') {
    return JSON.stringify(value);
  }
  if (valueType === 'undefined') {
    throw new TypeError('Cannot canonicalize top-level undefined value');
  }
  if (valueType !== 'object') {
    throw new TypeError(`Unsupported value type in canonical state: ${valueType}`);
  }

  const obj = value as object;
  if (seen.has(obj)) {
    throw new TypeError('Circular reference detected in canonical state');
  }

  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const parts: string[] = [];
      for (let i = 0; i < obj.length; i += 1) {
        const item = obj[i];
        parts.push(item === undefined ? 'null' : serializeCanonical(item, seen));
      }
      return `[${parts.join(',')}]`;
    }

    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const entry = record[key];
      if (entry === undefined) {
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${serializeCanonical(entry, seen)}`);
    }
    return `{${parts.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

/**
 * Produces a deterministic canonical JSON string:
 * - Object keys sorted lexicographically (UTF-16 code unit order), undefined properties omitted
 * - Array undefined entries serialized as `null` (JSON parity)
 * - `-0` normalized to `0`
 * - Throws Error on NaN / Infinity / -Infinity
 */
export function canonicalStringify(value: unknown): string {
  return serializeCanonical(value, new Set<object>());
}

// ---------------------------------------------------------------------------
// Pure-TS FIPS 180-4 SHA-256 (zero node:crypto, zero TextEncoder, zero Buffer)
// ---------------------------------------------------------------------------

const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const;

function encodeUtf8Bytes(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let codePoint = input.charCodeAt(i);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = ((codePoint - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      } else {
        codePoint = 0xfffd;
      }
    } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function toHexWord(word: number): string {
  return (word >>> 0).toString(16).padStart(8, '0');
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 producing a 64-char lowercase hex digest.
 */
export function sha256Hex(input: string): string {
  const msg = encodeUtf8Bytes(input);
  const msgLen = msg.length;
  const totalLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(msg, 0);
  padded[msgLen] = 0x80;

  const bitLen = msgLen * 8;
  const bitLenHigh = Math.floor(bitLen / 0x100000000) >>> 0;
  const bitLenLow = bitLen >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, bitLenHigh, false);
  view.setUint32(totalLen - 4, bitLenLow, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15] ?? 0;
      const w2 = w[i - 2] ?? 0;
      const w16 = w[i - 16] ?? 0;
      const w7 = w[i - 7] ?? 0;
      const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
      w[i] = (w16 + s0 + w7 + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const ki = SHA256_K[i] ?? 0;
      const wi = w[i] ?? 0;
      const temp1 = (h + S1 + ch + ki + wi) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return (
    toHexWord(h0) +
    toHexWord(h1) +
    toHexWord(h2) +
    toHexWord(h3) +
    toHexWord(h4) +
    toHexWord(h5) +
    toHexWord(h6) +
    toHexWord(h7)
  );
}

/**
 * Computes the deterministic 64-hex SHA-256 replay hash of a CampaignState.
 */
export function computeStateHash(state: CampaignState): string {
  return sha256Hex(canonicalStringify(state));
}

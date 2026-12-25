import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

type Side = 'allies' | 'axis';

interface SmokeHexCoord {
  readonly col: number;
  readonly row: number;
}

interface SmokeOrderEnvelope<TPayload> {
  readonly turn: number;
  readonly side: Side;
  readonly payload: TPayload;
}

const THEATER_GRID = {
  cols: 30,
  rows: 38,
} as const;

function isInsideGrid(coord: SmokeHexCoord): boolean {
  return (
    Number.isInteger(coord.col) &&
    Number.isInteger(coord.row) &&
    coord.col >= 0 &&
    coord.col < THEATER_GRID.cols &&
    coord.row >= 0 &&
    coord.row < THEATER_GRID.rows
  );
}

function createOrderEnvelope<TPayload>(
  turn: number,
  side: Side,
  payload: TPayload,
): SmokeOrderEnvelope<TPayload> {
  return { turn, side, payload };
}

describe('M0-A headless Node 22 TypeScript test harness', () => {
  it('runs strictly without browser DOM or Web Storage globals', () => {
    assert.equal(typeof Reflect.get(globalThis, 'window'), 'undefined');
    assert.equal(typeof Reflect.get(globalThis, 'document'), 'undefined');
    assert.equal(typeof Reflect.get(globalThis, 'localStorage'), 'undefined');
  });

  it('executes under Node.js >= 22.18 with native erasable TypeScript stripping', () => {
    const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
    assert.ok(
      major > 22 || (major === 22 && minor >= 18),
      `Expected Node >= 22.18.0 for default TS strip-types, got ${process.versions.node}`,
    );

    const antwerp: SmokeHexCoord = { col: 19, row: 8 };
    const outOfBounds: SmokeHexCoord = { col: 30, row: -1 };
    assert.equal(isInsideGrid(antwerp), true);
    assert.equal(isInsideGrid(outOfBounds), false);

    const envelope = createOrderEnvelope(1, 'allies', antwerp);
    assert.deepEqual(envelope, {
      turn: 1,
      side: 'allies',
      payload: { col: 19, row: 8 },
    });
  });
});

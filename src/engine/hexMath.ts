// Layer 1 — Flat-Top Odd-q Hex Math, ZOC, Stacking, Command Radius, Dijkstra Movement & Supply.
// Imports ONLY from ./types.ts (zero circular dependencies, strictly DOM-free & deterministic).

import {
  ANTWERP_HEX,
  BASE_SUPPLY_RANGE,
  HQ_MOVE_BASE,
  MAP_COLS,
  MAP_ROWS,
  MAX_DIVISIONS_PER_CORPS,
  MAX_DIVISIONS_PER_HEX,
  MAX_HQS_PER_HEX,
  SCHELDT_ESTUARY_HEXES,
  TERRAIN_MOVE_COST,
  TERRAIN_SUPPLY_COST,
} from './types.ts';
import type {
  ArmyGroupHq,
  AxialCoord,
  CampaignState,
  Corps,
  Division,
  DivisionType,
  HexCoord,
  HexDirection,
  HexTile,
  Side,
  SupplyStatus,
  TerrainType,
} from './types.ts';

// Clockwise flat-top hex axial direction deltas: 0=N, 1=NE, 2=SE, 3=S, 4=SW, 5=NW
const AXIAL_DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, -1], // 0: N
  [1, -1], // 1: NE
  [1, 0], // 2: SE
  [0, 1], // 3: S
  [-1, 1], // 4: SW
  [-1, 0], // 5: NW
] as const;

const HEX_DIRECTIONS: readonly HexDirection[] = [0, 1, 2, 3, 4, 5] as const;

export interface NeighborEntry {
  readonly dir: HexDirection;
  readonly coord: HexCoord;
}

export interface RiverSymmetryViolation {
  readonly col: number;
  readonly row: number;
  readonly dir: HexDirection;
  readonly reason:
    | 'out_of_bounds'
    | 'missing_reciprocal_edge'
    | 'impassable_hex'
    | 'mismatched_river_name'
    | 'orphaned_river_name';
}

export interface ReachableHexEntry {
  readonly coord: HexCoord;
  readonly cost: number;
  readonly entersEnemyZOC: boolean;
  readonly path: readonly HexCoord[];
}

export interface ShortestPathResult {
  readonly path: readonly HexCoord[];
  readonly cost: number;
}

export interface SupplyUpdateResult {
  readonly alliesDistances?: Map<string, number>;
  readonly axisDistances?: Map<string, number>;
}

export interface PocketAttritionResult {
  readonly attritedDivisionIds: readonly string[];
  readonly surrenderedDivisionIds: readonly string[];
}

// ---------------------------------------------------------------------------
// Deterministic (cost, row, col) Min-Heap for Dijkstra
// ---------------------------------------------------------------------------

interface QueueNode {
  readonly coord: HexCoord;
  readonly cost: number;
}

function compareQueueNodes(a: QueueNode, b: QueueNode): number {
  if (a.cost !== b.cost) return a.cost - b.cost;
  if (a.coord.row !== b.coord.row) return a.coord.row - b.coord.row;
  return a.coord.col - b.coord.col;
}

class DeterministicMinHeap {
  private readonly items: QueueNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: QueueNode): void {
    this.items.push(node);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): QueueNode | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last !== undefined) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(index: number): void {
    let idx = index;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const current = this.items[idx];
      const parent = this.items[parentIdx];
      if (current === undefined || parent === undefined) break;
      if (compareQueueNodes(current, parent) >= 0) break;
      this.items[idx] = parent;
      this.items[parentIdx] = current;
      idx = parentIdx;
    }
  }

  private sinkDown(index: number): void {
    let idx = index;
    const len = this.items.length;
    while (true) {
      const leftIdx = idx * 2 + 1;
      const rightIdx = leftIdx + 1;
      let smallestIdx = idx;

      const smallestNode = this.items[smallestIdx];
      const leftNode = leftIdx < len ? this.items[leftIdx] : undefined;
      if (
        leftNode !== undefined &&
        smallestNode !== undefined &&
        compareQueueNodes(leftNode, smallestNode) < 0
      ) {
        smallestIdx = leftIdx;
      }

      const bestSoFar = this.items[smallestIdx];
      const rightNode = rightIdx < len ? this.items[rightIdx] : undefined;
      if (
        rightNode !== undefined &&
        bestSoFar !== undefined &&
        compareQueueNodes(rightNode, bestSoFar) < 0
      ) {
        smallestIdx = rightIdx;
      }

      if (smallestIdx === idx) break;
      const current = this.items[idx];
      const next = this.items[smallestIdx];
      if (current === undefined || next === undefined) break;
      this.items[idx] = next;
      this.items[smallestIdx] = current;
      idx = smallestIdx;
    }
  }
}

// ---------------------------------------------------------------------------
// Bounds, Indexing, Terrain & Unit Class Helpers
// ---------------------------------------------------------------------------

export function isInBounds(col: number, row: number): boolean {
  return (
    Number.isInteger(col) &&
    Number.isInteger(row) &&
    col >= 0 &&
    col < MAP_COLS &&
    row >= 0 &&
    row < MAP_ROWS
  );
}

export function hexIndex(col: number, row: number): number {
  return row * MAP_COLS + col;
}

export function getHex(hexes: readonly HexTile[], col: number, row: number): HexTile | undefined {
  if (!isInBounds(col, row)) {
    return undefined;
  }
  return hexes[hexIndex(col, row)];
}

export function hexKey(col: number, row: number): string {
  return `${String(col)},${String(row)}`;
}

export function opposingSide(side: Side): Side {
  return side === 'allies' ? 'axis' : 'allies';
}

export function isPassableTerrain(terrain: TerrainType): boolean {
  return terrain !== 'sea' && terrain !== 'border_neutral';
}

export function isArmoredClass(type: DivisionType): boolean {
  return type === 'armored' || type === 'mechanized' || type === 'ss_panzer';
}

// ---------------------------------------------------------------------------
// Odd-q <-> Axial Coordinate Conversion & 6-Direction Flat-Top Neighbors
// ---------------------------------------------------------------------------

export function oddQToAxial(col: number, row: number): AxialCoord {
  return {
    q: col,
    r: row - (col - (col & 1)) / 2,
  };
}

export function axialToOddQ(q: number, r: number): HexCoord {
  return {
    col: q,
    row: r + (q - (q & 1)) / 2,
  };
}

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const aa = oddQToAxial(a.col, a.row);
  const bb = oddQToAxial(b.col, b.row);
  const dq = aa.q - bb.q;
  const dr = aa.r - bb.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

export function oppositeDirection(dir: HexDirection): HexDirection {
  return ((dir + 3) % 6) as HexDirection;
}

export function getNeighborCoord(coord: HexCoord, dir: HexDirection): HexCoord | null {
  if (!isInBounds(coord.col, coord.row)) {
    return null;
  }
  const delta = AXIAL_DIRECTIONS[dir];
  if (delta === undefined) {
    return null;
  }
  const axial = oddQToAxial(coord.col, coord.row);
  const neighbor = axialToOddQ(axial.q + delta[0], axial.r + delta[1]);
  return isInBounds(neighbor.col, neighbor.row) ? neighbor : null;
}

export function getNeighbors(coord: HexCoord): NeighborEntry[] {
  if (!isInBounds(coord.col, coord.row)) {
    return [];
  }
  const results: NeighborEntry[] = [];
  for (const dir of HEX_DIRECTIONS) {
    const neighbor = getNeighborCoord(coord, dir);
    if (neighbor !== null) {
      results.push({ dir, coord: neighbor });
    }
  }
  return results;
}

export function getDirectionBetween(from: HexCoord, to: HexCoord): HexDirection | null {
  if (!isInBounds(from.col, from.row) || !isInBounds(to.col, to.row)) {
    return null;
  }
  const a = oddQToAxial(from.col, from.row);
  const b = oddQToAxial(to.col, to.row);
  const dq = b.q - a.q;
  const dr = b.r - a.r;
  for (const dir of HEX_DIRECTIONS) {
    const delta = AXIAL_DIRECTIONS[dir];
    if (delta !== undefined && delta[0] === dq && delta[1] === dr) {
      return dir;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// River Helpers & Opposite-Edge Symmetry Validation
// ---------------------------------------------------------------------------

export function validateRiverSymmetry(hexes: readonly HexTile[]): RiverSymmetryViolation[] {
  const violations: RiverSymmetryViolation[] = [];
  for (const tile of hexes) {
    for (const dir of tile.riverEdges) {
      const neighborCoord = getNeighborCoord(tile, dir);
      if (neighborCoord === null) {
        violations.push({
          col: tile.col,
          row: tile.row,
          dir,
          reason: 'out_of_bounds',
        });
        continue;
      }
      const neighbor = getHex(hexes, neighborCoord.col, neighborCoord.row);
      if (neighbor === undefined) {
        violations.push({
          col: tile.col,
          row: tile.row,
          dir,
          reason: 'out_of_bounds',
        });
        continue;
      }
      if (!isPassableTerrain(tile.terrain) || !isPassableTerrain(neighbor.terrain)) {
        violations.push({
          col: tile.col,
          row: tile.row,
          dir,
          reason: 'impassable_hex',
        });
      }
      const opp = oppositeDirection(dir);
      if (!neighbor.riverEdges.includes(opp)) {
        violations.push({
          col: tile.col,
          row: tile.row,
          dir,
          reason: 'missing_reciprocal_edge',
        });
      } else {
        const nameA = tile.riverNames?.[dir];
        const nameB = neighbor.riverNames?.[opp];
        if ((nameA !== undefined || nameB !== undefined) && nameA !== nameB) {
          violations.push({
            col: tile.col,
            row: tile.row,
            dir,
            reason: 'mismatched_river_name',
          });
        }
      }
    }

    if (tile.riverNames !== undefined) {
      for (const dir of HEX_DIRECTIONS) {
        if (tile.riverNames[dir] !== undefined && !tile.riverEdges.includes(dir)) {
          violations.push({
            col: tile.col,
            row: tile.row,
            dir,
            reason: 'orphaned_river_name',
          });
        }
      }
    }
  }
  return violations;
}

export function crossesRiver(hexes: readonly HexTile[], from: HexCoord, to: HexCoord): boolean {
  const dir = getDirectionBetween(from, to);
  if (dir === null) {
    return false;
  }
  const fromHex = getHex(hexes, from.col, from.row);
  const toHex = getHex(hexes, to.col, to.row);
  const opp = oppositeDirection(dir);
  return Boolean(fromHex?.riverEdges.includes(dir) || toHex?.riverEdges.includes(opp));
}

export function crossesRhine(hexes: readonly HexTile[], from: HexCoord, to: HexCoord): boolean {
  const dir = getDirectionBetween(from, to);
  if (dir === null) {
    return false;
  }
  const fromHex = getHex(hexes, from.col, from.row);
  const toHex = getHex(hexes, to.col, to.row);
  const opp = oppositeDirection(dir);
  return Boolean(fromHex?.riverNames?.[dir] === 'rhine' || toHex?.riverNames?.[opp] === 'rhine');
}

function isBlownRhineEdge(state: CampaignState, from: HexCoord, to: HexCoord): boolean {
  if (!crossesRhine(state.hexes, from, to)) {
    return false;
  }
  const dir = getDirectionBetween(from, to);
  if (dir === null) {
    return false;
  }
  const opp = oppositeDirection(dir);
  return state.rhineBridges.some(
    (bridge) =>
      bridge.status === 'blown' &&
      ((bridge.col === from.col && bridge.row === from.row && bridge.edge === dir) ||
        (bridge.col === to.col && bridge.row === to.row && bridge.edge === opp)),
  );
}

// ---------------------------------------------------------------------------
// Active Unit Queries, Stacking & 3-Hex Corps HQ Command Radius
// ---------------------------------------------------------------------------

export function isActiveDivision(
  division: Pick<Division, 'strength' | 'inTransitTurns'>,
): boolean {
  return division.strength > 0 && division.inTransitTurns === 0;
}

export function getActiveDivisionsAt(
  state: Pick<CampaignState, 'corps'>,
  coord: HexCoord,
  side?: Side,
): Division[] {
  const result: Division[] = [];
  for (const corps of state.corps) {
    if (side !== undefined && corps.side !== side) continue;
    for (const div of corps.divisions) {
      if (isActiveDivision(div) && div.col === coord.col && div.row === coord.row) {
        result.push(div);
      }
    }
  }
  return result;
}

export function getCorpsHQsAt(
  state: Pick<CampaignState, 'corps'>,
  coord: HexCoord,
  side?: Side,
): Corps[] {
  const result: Corps[] = [];
  for (const corps of state.corps) {
    if (side !== undefined && corps.side !== side) continue;
    if (corps.col === coord.col && corps.row === coord.row) {
      result.push(corps);
    }
  }
  return result;
}

export function canStackDivisionAt(
  state: Pick<CampaignState, 'hexes' | 'corps'>,
  coord: HexCoord,
  division: Pick<Division, 'id' | 'side'>,
): boolean {
  const tile = getHex(state.hexes, coord.col, coord.row);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) {
    return false;
  }
  const enemy = opposingSide(division.side);
  if (
    getActiveDivisionsAt(state, coord, enemy).length > 0 ||
    getCorpsHQsAt(state, coord, enemy).length > 0
  ) {
    return false;
  }
  const existingFriendly = getActiveDivisionsAt(state, coord, division.side).filter(
    (d) => d.id !== division.id,
  );
  return existingFriendly.length < MAX_DIVISIONS_PER_HEX;
}

export function canStackCorpsHQAt(
  state: Pick<CampaignState, 'hexes' | 'corps'>,
  coord: HexCoord,
  corps: Pick<Corps, 'id' | 'side'>,
): boolean {
  const tile = getHex(state.hexes, coord.col, coord.row);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) {
    return false;
  }
  const enemy = opposingSide(corps.side);
  if (
    getActiveDivisionsAt(state, coord, enemy).length > 0 ||
    getCorpsHQsAt(state, coord, enemy).length > 0
  ) {
    return false;
  }
  const existingFriendlyHQs = getCorpsHQsAt(state, coord, corps.side).filter(
    (c) => c.id !== corps.id,
  );
  return existingFriendlyHQs.length < MAX_HQS_PER_HEX;
}

export function canAddDivisionToCorps(corps: Pick<Corps, 'divisions'>): boolean {
  return corps.divisions.length < MAX_DIVISIONS_PER_CORPS;
}

export function isDivisionCommandExempt(
  division: Pick<Division, 'type' | 'airborneDropSupplyTurns'>,
): boolean {
  return division.type === 'airborne' && division.airborneDropSupplyTurns > 0;
}

export function isDivisionInCommandRadius(
  division: Pick<Division, 'col' | 'row'>,
  corps: Pick<Corps, 'col' | 'row' | 'commandRadius'>,
): boolean {
  return hexDistance(division, corps) <= corps.commandRadius;
}

export function refreshCommandRadius(state: Pick<CampaignState, 'corps'>): void {
  for (const corps of state.corps) {
    for (const div of corps.divisions) {
      div.inCommandRadius = isDivisionInCommandRadius(div, corps);
    }
  }
}

// ---------------------------------------------------------------------------
// Zone of Control (ZOC)
// ---------------------------------------------------------------------------

/**
 * Returns true iff `coord` is a passable land hex adjacent to at least one
 * active enemy combat division. Solo enemy Corps HQs do NOT exert ZOC.
 */
export function isInEnemyZOC(
  state: Pick<CampaignState, 'hexes' | 'corps'>,
  coord: HexCoord,
  side: Side,
): boolean {
  const tile = getHex(state.hexes, coord.col, coord.row);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) {
    return false;
  }
  const enemy = opposingSide(side);
  for (const { coord: neighborCoord } of getNeighbors(coord)) {
    if (getActiveDivisionsAt(state, neighborCoord, enemy).length > 0) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Movement Costs, Effective MP & Deterministic Dijkstra Reachability
// ---------------------------------------------------------------------------

export function getMovementStepCost(
  state: CampaignState,
  from: HexCoord,
  to: HexCoord,
  side: Side,
  moveClass: 'inf' | 'arm',
): number {
  if (!isInBounds(from.col, from.row) || getDirectionBetween(from, to) === null) {
    return Infinity;
  }
  const fromHex = getHex(state.hexes, from.col, from.row);
  const toHex = getHex(state.hexes, to.col, to.row);
  if (
    fromHex === undefined ||
    !isPassableTerrain(fromHex.terrain) ||
    toHex === undefined ||
    !isPassableTerrain(toHex.terrain)
  ) {
    return Infinity;
  }
  const enemy = opposingSide(side);
  if (
    getActiveDivisionsAt(state, to, enemy).length > 0 ||
    getCorpsHQsAt(state, to, enemy).length > 0
  ) {
    return Infinity;
  }

  const fromInZOC = isInEnemyZOC(state, from, side);
  const toInZOC = isInEnemyZOC(state, to, side);
  // No direct ZOC-to-ZOC movement.
  if (fromInZOC && toInZOC) {
    return Infinity;
  }

  let cost: number;
  if (
    toHex.hasRail &&
    !toHex.railDamaged &&
    toHex.owner === side &&
    toHex.interdictedTurns === 0 &&
    !fromInZOC &&
    !toInZOC
  ) {
    cost = 0.5;
  } else if (toHex.hasRoad) {
    cost = 1.0;
  } else {
    const baseTerrainCost = TERRAIN_MOVE_COST[toHex.terrain][moveClass];
    const weatherPenalty =
      state.weather === 'rain_mud' || state.weather === 'snow_freeze' ? 1 : 0;
    cost = baseTerrainCost + weatherPenalty;
  }

  if (toHex.interdictedTurns > 0) {
    cost += 1;
  }
  if (
    side === 'allies' &&
    !state.hqPolicies.unlockedRequisitions.includes('bailey_bridges') &&
    isBlownRhineEdge(state, from, to)
  ) {
    cost += 1;
  }

  return cost;
}

export function getEffectiveDivisionMP(
  state: CampaignState,
  division: Division,
  parentCorps: Corps,
): number {
  if (!isActiveDivision(division)) {
    return 0;
  }
  if (
    division.side === 'axis' &&
    state.axisInternal.panzerSurpriseLockTurns > 0 &&
    isArmoredClass(division.type)
  ) {
    return 0;
  }
  if (parentCorps.posture === 'refit') {
    return 0;
  }
  if (!Number.isFinite(division.moveBase) || division.moveBase <= 0) {
    return 0;
  }

  let mp = division.moveBase;
  if (division.supplyStatus === 'low_fuel') {
    mp -= 1;
  } else if (division.supplyStatus === 'out_of_supply') {
    mp -= 2;
  }

  if (!division.inCommandRadius && !isDivisionCommandExempt(division)) {
    mp = Math.floor(mp * 0.8);
  }

  if (parentCorps.posture === 'hold') {
    mp = Math.min(mp, 1);
  }

  return Math.max(1, mp);
}

export function getEffectiveCorpsHQMP(state: CampaignState, corps: Corps): number {
  if (corps.posture === 'refit') {
    return 0;
  }
  if (corps.side === 'axis' && state.axisInternal.panzerSurpriseLockTurns > 0) {
    const activeDivs = corps.divisions.filter(isActiveDivision);
    if (activeDivs.length > 0 && activeDivs.every((d) => isArmoredClass(d.type))) {
      return 0;
    }
  }
  let mp: number = HQ_MOVE_BASE;
  if (corps.supplyStatus === 'low_fuel') {
    mp -= 1;
  } else if (corps.supplyStatus === 'out_of_supply') {
    mp -= 2;
  }
  if (corps.posture === 'hold') {
    mp = Math.min(mp, 1);
  }
  return Math.max(1, mp);
}

function reconstructPath(prev: Map<string, HexCoord | null>, target: HexCoord): HexCoord[] {
  const reversed: HexCoord[] = [];
  let cur: HexCoord | null = target;
  while (cur !== null) {
    reversed.push({ col: cur.col, row: cur.row });
    cur = prev.get(hexKey(cur.col, cur.row)) ?? null;
  }
  return reversed.reverse();
}

function runMovementDijkstra(
  state: CampaignState,
  start: HexCoord,
  side: Side,
  moveClass: 'inf' | 'arm',
  maxMp: number,
  canStopAt: (coord: HexCoord) => boolean,
): Map<string, ReachableHexEntry> {
  const results = new Map<string, ReachableHexEntry>();
  if (!Number.isFinite(maxMp) || maxMp <= 0 || !isInBounds(start.col, start.row)) {
    return results;
  }
  const startHex = getHex(state.hexes, start.col, start.row);
  if (startHex === undefined || !isPassableTerrain(startHex.terrain)) {
    return results;
  }

  const startKey = hexKey(start.col, start.row);
  const bestCost = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, HexCoord | null>([[startKey, null]]);
  const heap = new DeterministicMinHeap();
  heap.push({ coord: { col: start.col, row: start.row }, cost: 0 });

  while (heap.size > 0) {
    const current = heap.pop();
    if (current === undefined) break;
    const uKey = hexKey(current.coord.col, current.coord.row);
    const knownBest = bestCost.get(uKey);
    if (knownBest === undefined || current.cost > knownBest) {
      continue;
    }

    const isStart = uKey === startKey;
    const uInZOC = isInEnemyZOC(state, current.coord, side);
    // Entering an enemy ZOC hex immediately stops movement; do not expand further.
    if (!isStart && uInZOC) {
      continue;
    }

    for (const { coord: nextCoord } of getNeighbors(current.coord)) {
      const stepCost = getMovementStepCost(state, current.coord, nextCoord, side, moveClass);
      if (!Number.isFinite(stepCost)) {
        continue;
      }
      const nextCost = current.cost + stepCost;
      if (nextCost > maxMp) {
        continue;
      }
      const vKey = hexKey(nextCoord.col, nextCoord.row);
      const prevBest = bestCost.get(vKey);
      if (prevBest === undefined || nextCost < prevBest) {
        bestCost.set(vKey, nextCost);
        prev.set(vKey, current.coord);
        heap.push({ coord: nextCoord, cost: nextCost });
      }
    }
  }

  // Emit legal destination hexes in deterministic (cost, row, col) order.
  const entries: ReachableHexEntry[] = [];
  for (const [key, cost] of bestCost.entries()) {
    if (key === startKey) continue;
    const path = reconstructPath(prev, parseHexKey(key));
    const dest = path[path.length - 1];
    if (dest === undefined || !canStopAt(dest)) continue;
    entries.push({
      coord: dest,
      cost,
      entersEnemyZOC: isInEnemyZOC(state, dest, side),
      path,
    });
  }

  entries.sort(
    (a, b) => a.cost - b.cost || a.coord.row - b.coord.row || a.coord.col - b.coord.col,
  );
  for (const entry of entries) {
    results.set(hexKey(entry.coord.col, entry.coord.row), entry);
  }
  return results;
}

function parseHexKey(key: string): HexCoord {
  const comma = key.indexOf(',');
  return {
    col: Number(key.slice(0, comma)),
    row: Number(key.slice(comma + 1)),
  };
}

export function getReachableHexes(
  state: CampaignState,
  division: Division,
  parentCorps: Corps,
  remainingMpOverride?: number,
): Map<string, ReachableHexEntry> {
  if (!isActiveDivision(division)) {
    return new Map<string, ReachableHexEntry>();
  }
  const effectiveMp = getEffectiveDivisionMP(state, division, parentCorps);
  const maxMp =
    remainingMpOverride !== undefined ? remainingMpOverride : Math.max(0, effectiveMp - division.mpSpent);
  const moveClass = isArmoredClass(division.type) ? 'arm' : 'inf';
  return runMovementDijkstra(
    state,
    { col: division.col, row: division.row },
    division.side,
    moveClass,
    maxMp,
    (coord) => canStackDivisionAt(state, coord, division),
  );
}

export function getReachableHQHexes(
  state: CampaignState,
  corps: Corps,
  remainingMpOverride?: number,
): Map<string, ReachableHexEntry> {
  const effectiveMp = getEffectiveCorpsHQMP(state, corps);
  const maxMp =
    remainingMpOverride !== undefined ? remainingMpOverride : Math.max(0, effectiveMp - corps.hqMpSpent);
  return runMovementDijkstra(
    state,
    { col: corps.col, row: corps.row },
    corps.side,
    'inf',
    maxMp,
    (coord) => canStackCorpsHQAt(state, coord, corps),
  );
}

export function canPlaceArmyGroupHQAt(
  state: Pick<CampaignState, 'hexes' | 'corps' | 'armyGroupHqs'>,
  coord: HexCoord,
  movingHq?: ArmyGroupHq,
): boolean {
  if (!isInBounds(coord.col, coord.row)) return false;
  const tile = getHex(state.hexes, coord.col, coord.row);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) return false;
  if (tile.owner !== 'allies') return false;

  // Cannot share a hex with enemy units or enemy HQs
  for (const c of state.corps) {
    if (c.side !== 'axis') continue;
    if (c.col === coord.col && c.row === coord.row) return false;
    for (const d of c.divisions) {
      if (isActiveDivision(d) && d.col === coord.col && d.row === coord.row) {
        return false;
      }
    }
  }

  // Cannot stack two active Army Group HQs on the same hex
  for (const other of state.armyGroupHqs ?? []) {
    if (!other.active) continue;
    if (movingHq !== undefined && other.id === movingHq.id) continue;
    if (other.col === coord.col && other.row === coord.row) {
      return false;
    }
  }

  return true;
}

export function getReachableArmyGroupHQHexes(
  state: CampaignState,
  agHq: ArmyGroupHq,
  remainingMpOverride?: number,
): Map<string, ReachableHexEntry> {
  if (!agHq.active) {
    return new Map<string, ReachableHexEntry>();
  }
  const maxMp =
    remainingMpOverride !== undefined
      ? remainingMpOverride
      : Math.max(0, HQ_MOVE_BASE - agHq.mpSpent);
  return runMovementDijkstra(
    state,
    { col: agHq.col, row: agHq.row },
    'allies',
    'inf',
    maxMp,
    (coord) => canPlaceArmyGroupHQAt(state, coord, agHq),
  );
}

export function findShortestPath(
  state: CampaignState,
  start: HexCoord,
  target: HexCoord,
  side: Side,
  moveClass: 'inf' | 'arm',
  maxCost = Infinity,
): ShortestPathResult | null {
  if (
    Number.isNaN(maxCost) ||
    maxCost < 0 ||
    !isInBounds(start.col, start.row) ||
    !isInBounds(target.col, target.row)
  ) {
    return null;
  }
  const startHex = getHex(state.hexes, start.col, start.row);
  const targetHex = getHex(state.hexes, target.col, target.row);
  if (
    startHex === undefined ||
    !isPassableTerrain(startHex.terrain) ||
    targetHex === undefined ||
    !isPassableTerrain(targetHex.terrain)
  ) {
    return null;
  }
  if (start.col === target.col && start.row === target.row) {
    return { path: [{ col: start.col, row: start.row }], cost: 0 };
  }

  const startKey = hexKey(start.col, start.row);
  const targetKey = hexKey(target.col, target.row);
  const bestCost = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, HexCoord | null>([[startKey, null]]);
  const heap = new DeterministicMinHeap();
  heap.push({ coord: { col: start.col, row: start.row }, cost: 0 });

  while (heap.size > 0) {
    const current = heap.pop();
    if (current === undefined) break;
    const uKey = hexKey(current.coord.col, current.coord.row);
    const knownBest = bestCost.get(uKey);
    if (knownBest === undefined || current.cost > knownBest) {
      continue;
    }
    if (uKey === targetKey) {
      return {
        path: reconstructPath(prev, target),
        cost: current.cost,
      };
    }

    const isStart = uKey === startKey;
    if (!isStart && isInEnemyZOC(state, current.coord, side)) {
      continue;
    }

    for (const { coord: nextCoord } of getNeighbors(current.coord)) {
      const stepCost = getMovementStepCost(state, current.coord, nextCoord, side, moveClass);
      if (!Number.isFinite(stepCost)) {
        continue;
      }
      const nextCost = current.cost + stepCost;
      if (nextCost > maxCost) {
        continue;
      }
      const vKey = hexKey(nextCoord.col, nextCoord.row);
      const prevBest = bestCost.get(vKey);
      if (prevBest === undefined || nextCost < prevBest) {
        bestCost.set(vKey, nextCost);
        prev.set(vKey, current.coord);
        heap.push({ coord: nextCoord, cost: nextCost });
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Scheldt Clearance Gate -> Antwerp Port Activation
// ---------------------------------------------------------------------------

/**
 * Checks explicit canonical Scheldt Estuary hexes [(18,7), (18,8)] rather than
 * getNeighbors(ANTWERP_HEX), because Walcheren (18,7) is at odd-q distance 2 from (19,8).
 */
export function isScheldtCleared(state: Pick<CampaignState, 'hexes' | 'corps'>): boolean {
  return SCHELDT_ESTUARY_HEXES.every((coord) => {
    const tile = getHex(state.hexes, coord.col, coord.row);
    return Boolean(
      tile !== undefined &&
        tile.owner === 'allies' &&
        getActiveDivisionsAt(state, coord, 'axis').length === 0 &&
        getCorpsHQsAt(state, coord, 'axis').length === 0,
    );
  });
}

/**
 * Re-evaluates Antwerp (19,8) portActive status based on Antwerp ownership
 * and explicit Scheldt Estuary clearance [(18,7), (18,8)].
 */
export function updateAntwerpPortStatus(state: Pick<CampaignState, 'hexes' | 'corps'>): boolean {
  const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
  if (antwerp === undefined) {
    return false;
  }
  const active =
    antwerp.owner === 'allies' &&
    getActiveDivisionsAt(state, ANTWERP_HEX, 'axis').length === 0 &&
    getCorpsHQsAt(state, ANTWERP_HEX, 'axis').length === 0 &&
    isScheldtCleared(state);
  antwerp.portActive = active;
  return active;
}

// ---------------------------------------------------------------------------
// Dijkstra Supply Trace & Pocket Attrition
// ---------------------------------------------------------------------------

export function getSupplyStepCost(
  state: CampaignState,
  from: HexCoord,
  to: HexCoord,
  side: Side,
): number {
  if (!isInBounds(from.col, from.row) || getDirectionBetween(from, to) === null) {
    return Infinity;
  }
  const fromHex = getHex(state.hexes, from.col, from.row);
  const toHex = getHex(state.hexes, to.col, to.row);
  if (
    fromHex === undefined ||
    !isPassableTerrain(fromHex.terrain) ||
    toHex === undefined ||
    !isPassableTerrain(toHex.terrain)
  ) {
    return Infinity;
  }

  const enemy = opposingSide(side);
  if (
    getActiveDivisionsAt(state, to, enemy).length > 0 ||
    getCorpsHQsAt(state, to, enemy).length > 0
  ) {
    return Infinity;
  }

  // Friendly-occupied hexes negate enemy ZOC for supply reception & pass-through.
  const friendlyOccupied =
    getActiveDivisionsAt(state, to, side).length > 0 || getCorpsHQsAt(state, to, side).length > 0;

  if (!friendlyOccupied && isInEnemyZOC(state, to, side)) {
    return Infinity;
  }
  if (!friendlyOccupied && toHex.owner !== side) {
    return Infinity;
  }

  let cost: number;
  if (toHex.hasRail && !toHex.railDamaged && toHex.owner === side && toHex.interdictedTurns === 0) {
    cost = 0.5;
  } else if (toHex.terrain === 'urban' && toHex.owner === side) {
    cost = toHex.interdictedTurns > 0 ? 1.0 : 0.5;
  } else if (toHex.hasRoad) {
    cost = 1.0 + (toHex.interdictedTurns > 0 ? 0.5 : 0);
  } else {
    const baseTerrain = TERRAIN_SUPPLY_COST[toHex.terrain];
    const weatherPenalty =
      state.weather === 'rain_mud' || state.weather === 'snow_freeze' ? 0.5 : 0;
    const interdictionPenalty = toHex.interdictedTurns > 0 ? 0.5 : 0;
    cost = baseTerrain + weatherPenalty + interdictionPenalty;
  }

  if (
    side === 'allies' &&
    !state.hqPolicies.unlockedRequisitions.includes('bailey_bridges') &&
    isBlownRhineEdge(state, from, to)
  ) {
    cost += 2.0;
  }

  return cost;
}

export function getSupplyTraceRange(state: CampaignState, side: Side): number {
  let range: number = BASE_SUPPLY_RANGE;
  if (side === 'allies' && state.finalPushSupplyBuffer) {
    range += 1.0;
  }
  return range;
}

export function classifySupplyStatus(
  cost: number,
  traceRange: number,
  division?: Pick<Division, 'type' | 'airborneDropSupplyTurns'>,
): SupplyStatus {
  if (division !== undefined && isDivisionCommandExempt(division)) {
    return 'supplied';
  }
  if (!Number.isFinite(cost)) {
    return 'out_of_supply';
  }
  if (cost <= traceRange) {
    return 'supplied';
  }
  if (cost <= traceRange * 1.5) {
    return 'low_fuel';
  }
  return 'out_of_supply';
}

export function computeSupplyDistances(state: CampaignState, side: Side): Map<string, number> {
  const bestCost = new Map<string, number>();
  const heap = new DeterministicMinHeap();
  const enemy = opposingSide(side);

  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain)) continue;
    if (tile.owner !== side) continue;
    if (
      getActiveDivisionsAt(state, tile, enemy).length > 0 ||
      getCorpsHQsAt(state, tile, enemy).length > 0
    ) {
      continue;
    }

    const isSource =
      side === 'allies'
        ? tile.portCapacity > 0 && tile.portActive
        : tile.supplySource === 'axis';

    if (isSource) {
      const key = hexKey(tile.col, tile.row);
      bestCost.set(key, 0);
      heap.push({ coord: { col: tile.col, row: tile.row }, cost: 0 });
    }
  }

  while (heap.size > 0) {
    const current = heap.pop();
    if (current === undefined) break;
    const uKey = hexKey(current.coord.col, current.coord.row);
    const knownBest = bestCost.get(uKey);
    if (knownBest === undefined || current.cost > knownBest) {
      continue;
    }

    for (const { coord: nextCoord } of getNeighbors(current.coord)) {
      const stepCost = getSupplyStepCost(state, current.coord, nextCoord, side);
      if (!Number.isFinite(stepCost)) {
        continue;
      }
      const nextCost = current.cost + stepCost;
      const vKey = hexKey(nextCoord.col, nextCoord.row);
      const prevBest = bestCost.get(vKey);
      if (prevBest === undefined || nextCost < prevBest) {
        bestCost.set(vKey, nextCost);
        heap.push({ coord: nextCoord, cost: nextCost });
      }
    }
  }

  return bestCost;
}

export function updateSupplyNetwork(state: CampaignState, side?: Side): SupplyUpdateResult {
  updateAntwerpPortStatus(state);

  const sidesToUpdate: readonly Side[] = side !== undefined ? [side] : ['allies', 'axis'];
  let alliesDistances: Map<string, number> | undefined;
  let axisDistances: Map<string, number> | undefined;

  for (const currentSide of sidesToUpdate) {
    const distances = computeSupplyDistances(state, currentSide);
    const traceRange = getSupplyTraceRange(state, currentSide);

    if (currentSide === 'allies') {
      alliesDistances = distances;
    } else {
      axisDistances = distances;
    }

    for (const corps of state.corps) {
      if (corps.side !== currentSide) continue;
      const hqCost = distances.get(hexKey(corps.col, corps.row)) ?? Infinity;
      corps.supplyStatus = classifySupplyStatus(hqCost, traceRange);

      for (const div of corps.divisions) {
        if (!isActiveDivision(div)) {
          continue;
        }
        const divCost = distances.get(hexKey(div.col, div.row)) ?? Infinity;
        div.supplyStatus = classifySupplyStatus(divCost, traceRange, div);
      }
    }
  }

  return {
    ...(alliesDistances !== undefined ? { alliesDistances } : {}),
    ...(axisDistances !== undefined ? { axisDistances } : {}),
  };
}

/**
 * Applies pocket attrition to all active out-of-supply divisions:
 * - +20 Fatigue per turn (clamped <= 100)
 * - If already at fatigue >= 100 before attrition, loses 10 strength
 * - Surrenders into state.destroyedDivisions if strength reaches 0
 */
export function applyPocketAttrition(state: CampaignState): PocketAttritionResult {
  const attritedDivisionIds: string[] = [];
  const surrenderedDivisionIds: string[] = [];

  for (const corps of state.corps) {
    const surviving: Division[] = [];
    for (const div of corps.divisions) {
      if (isActiveDivision(div) && div.supplyStatus === 'out_of_supply') {
        attritedDivisionIds.push(div.id);
        const alreadyExhausted = div.fatigue >= 100;
        div.fatigue = Math.min(100, div.fatigue + 20);
        if (alreadyExhausted) {
          div.strength = Math.max(0, div.strength - 10);
        }
        if (div.strength <= 0) {
          div.strength = 0;
          state.destroyedDivisions.push(div);
          surrenderedDivisionIds.push(div.id);
          continue;
        }
      }
      surviving.push(div);
    }
    corps.divisions = surviving;
  }

  return {
    attritedDivisionIds,
    surrenderedDivisionIds,
  };
}

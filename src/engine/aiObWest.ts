// Layer 3.5 — OB West Operational AI: 4-Doctrine Theater State Machine,
// Corps-First Sector Anchor Planning, Doc 05 Per-Division Utility Scoring,
// Legal HQ/Division Movement, Luftwaffe Shield, Bodenplatte & Coordinated Counterattacks.
// Strictly DOM-free, browser-free, React-free, Node-builtin-free & deterministic.
// Zero-cycle DAG: imports ONLY ./types.ts, ./hexMath.ts, ./combat.ts, ./dispatches.ts.

import {
  ANTWERP_HEX,
  BRUSSELS_HEX,
  COLOGNE_HEX,
  PARIS_HEX,
  RUHR_HEX,
  SCHELDT_ESTUARY_HEXES,
} from './types.ts';
import type {
  AxisAiRunner,
  AxisDoctrine,
  CampaignDataPack,
  CampaignState,
  Corps,
  Division,
  GameEvent,
  HexCoord,
  HexTile,
  PostureType,
  RngLike,
} from './types.ts';
import {
  canStackCorpsHQAt,
  canStackDivisionAt,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getEffectiveCorpsHQMP,
  getEffectiveDivisionMP,
  getHex,
  getNeighborCoord,
  getNeighbors,
  getReachableHQHexes,
  getReachableHexes,
  hexDistance,
  hexKey,
  isActiveDivision,
  isArmoredClass,
  isDivisionCommandExempt,
  isInBounds,
  isInEnemyZOC,
  isPassableTerrain,
  refreshCommandRadius,
  updateAntwerpPortStatus,
} from './hexMath.ts';
import {
  computeAttackContribution,
  computeDefenseContribution,
  getHexDefenseMultiplier,
  handleHexCapture,
  previewCombatOdds,
  resolveCombat,
  validateAttackOrder,
} from './combat.ts';
import { applyLuftwaffeShield, tryTriggerBodenplatte } from './dispatches.ts';

// ---------------------------------------------------------------------------
// Frozen Doc 05 Per-Division Utility Weights & Key Theater Anchors
// ---------------------------------------------------------------------------

export const OB_WEST_UTILITY_WEIGHTS = Object.freeze({
  holdThreatenedVpOrScheldt: 40,
  escapeEncirclement: 30,
  defendFortUrbanRiverInCmd: 25,
  counterattackWeakAllied: 20,
  outOfCommandPenalty: -25,
  exposedClearInClearWeather: -35,
} as const);

const ARNHEM_HEX: HexCoord = Object.freeze({ col: 21, row: 6 });
const ARDENNES_HEX: HexCoord = Object.freeze({ col: 20, row: 12 });
const BASTOGNE_HEX: HexCoord = Object.freeze({ col: 21, row: 13 });
const METZ_HEX: HexCoord = Object.freeze({ col: 22, row: 16 });
const BELFORT_HEX: HexCoord = Object.freeze({ col: 23, row: 20 });
const FRANKFURT_HEX: HexCoord = Object.freeze({ col: 26, row: 15 });

const NORMANDY_LINE_ANCHOR: HexCoord = Object.freeze({ col: 9, row: 14 });
const PAS_DE_CALAIS_ANCHOR: HexCoord = Object.freeze({ col: 14, row: 9 });
const BRITTANY_ANCHOR: HexCoord = Object.freeze({ col: 5, row: 17 });
const MARSEILLE_ANCHOR: HexCoord = Object.freeze({ col: 19, row: 31 });
const BORDEAUX_ANCHOR: HexCoord = Object.freeze({ col: 8, row: 27 });
const BELGIUM_RESERVE_ANCHOR: HexCoord = Object.freeze({ col: 19, row: 11 });

const WESTWALL_SECTOR_ANCHORS: Readonly<Record<string, HexCoord>> = Object.freeze({
  corps_1fj_de: Object.freeze({ col: 22, row: 7 }),
  corps_xv_static: Object.freeze({ col: 23, row: 9 }),
  corps_iiss_pz: Object.freeze({ col: 23, row: 10 }),
  corps_lxxxi_de: Object.freeze({ col: 23, row: 11 }),
  corps_lxxxiv_de: Object.freeze({ col: 23, row: 12 }),
  corps_iss_pz: Object.freeze({ col: 23, row: 13 }),
  corps_lviii_pz: Object.freeze({ col: 23, row: 13 }),
  corps_xlvii_pz: Object.freeze({ col: 23, row: 14 }),
  corps_xxv_de: Object.freeze({ col: 23, row: 15 }),
  corps_iv_lw: METZ_HEX,
  corps_iv_lw_de: METZ_HEX,
  corps_lxii_de: Object.freeze({ col: 24, row: 19 }),
});

const WINTER_PANZER_ANCHORS: Readonly<Record<string, HexCoord>> = Object.freeze({
  corps_iiss_pz: Object.freeze({ col: 21, row: 12 }),
  corps_iss_pz: ARDENNES_HEX,
  corps_xlvii_pz: BASTOGNE_HEX,
  corps_lviii_pz: Object.freeze({ col: 22, row: 13 }),
});

const RUHR_SCREEN_HEXES: readonly HexCoord[] = Object.freeze([
  RUHR_HEX,
  Object.freeze({ col: 24, row: 8 }),
  Object.freeze({ col: 25, row: 7 }),
  Object.freeze({ col: 24, row: 9 }),
  Object.freeze({ col: 25, row: 9 }),
  Object.freeze({ col: 23, row: 8 }),
]);

const COLOGNE_SCREEN_HEXES: readonly HexCoord[] = Object.freeze([
  COLOGNE_HEX,
  Object.freeze({ col: 25, row: 10 }),
  Object.freeze({ col: 25, row: 11 }),
  Object.freeze({ col: 24, row: 10 }),
  Object.freeze({ col: 23, row: 11 }),
  Object.freeze({ col: 24, row: 12 }),
  Object.freeze({ col: 25, row: 12 }),
]);

const PANZER_CORPS_IDS: ReadonlySet<string> = new Set([
  'corps_iss_pz',
  'corps_iiss_pz',
  'corps_xlvii_pz',
  'corps_lviii_pz',
]);

const ARMY_GROUP_G_CORPS_IDS: ReadonlySet<string> = new Set([
  'corps_lxii_de',
  'corps_iv_lw',
  'corps_iv_lw_de',
]);

// ---------------------------------------------------------------------------
// Internal Precomputed Context & Pure Helpers
// ---------------------------------------------------------------------------

interface UnitWithCorps {
  readonly division: Division;
  readonly corps: Corps;
}

interface ScoringContext {
  readonly activeAlliedDivs: readonly UnitWithCorps[];
  readonly alliedDivsByHex: ReadonlyMap<string, UnitWithCorps[]>;
  readonly alliedHqsByHex: ReadonlyMap<string, Corps[]>;
  readonly axisDivsByHex: ReadonlyMap<string, UnitWithCorps[]>;
  readonly axisHqsByHex: ReadonlyMap<string, Corps[]>;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}

function coordsEqual(a: HexCoord, b: HexCoord): boolean {
  return a.col === b.col && a.row === b.row;
}

function isScheldtEstuaryHex(coord: HexCoord): boolean {
  return (
    coordsEqual(coord, SCHELDT_ESTUARY_HEXES[0]) || coordsEqual(coord, SCHELDT_ESTUARY_HEXES[1])
  );
}

function isPanzerDivision(div: Pick<Division, 'type'>): boolean {
  return div.type === 'armored' || div.type === 'ss_panzer';
}

function isPanzerCorps(corps: Corps): boolean {
  if (
    corps.armyGroup === 'ag_5pz' ||
    corps.armyGroup === 'ag_6pz' ||
    PANZER_CORPS_IDS.has(corps.id)
  ) {
    return true;
  }
  return corps.divisions.some((d) => isActiveDivision(d) && isPanzerDivision(d));
}

function isArmyGroupGCorps(corps: Corps): boolean {
  return corps.armyGroup === 'ag_g' || ARMY_GROUP_G_CORPS_IDS.has(corps.id);
}

function isPanzerLockedHQ(state: CampaignState, corps: Corps): boolean {
  if (state.axisInternal.panzerSurpriseLockTurns <= 0) {
    return false;
  }
  if (
    corps.armyGroup === 'ag_5pz' ||
    corps.armyGroup === 'ag_6pz' ||
    PANZER_CORPS_IDS.has(corps.id)
  ) {
    return true;
  }
  const activeDivs = corps.divisions.filter(isActiveDivision);
  return activeDivs.length > 0 && activeDivs.every((d) => isArmoredClass(d.type));
}

function buildScoringContext(state: CampaignState): ScoringContext {
  const activeAlliedDivs: UnitWithCorps[] = [];
  const alliedDivsByHex = new Map<string, UnitWithCorps[]>();
  const alliedHqsByHex = new Map<string, Corps[]>();
  const axisDivsByHex = new Map<string, UnitWithCorps[]>();
  const axisHqsByHex = new Map<string, Corps[]>();

  for (const corps of state.corps) {
    const hqKey = hexKey(corps.col, corps.row);
    const hqMap = corps.side === 'allies' ? alliedHqsByHex : axisHqsByHex;
    const hqList = hqMap.get(hqKey);
    if (hqList === undefined) {
      hqMap.set(hqKey, [corps]);
    } else {
      hqList.push(corps);
    }

    for (const division of corps.divisions) {
      if (!isActiveDivision(division)) continue;
      const entry: UnitWithCorps = { division, corps };
      const dKey = hexKey(division.col, division.row);
      if (corps.side === 'allies') {
        activeAlliedDivs.push(entry);
        const list = alliedDivsByHex.get(dKey);
        if (list === undefined) {
          alliedDivsByHex.set(dKey, [entry]);
        } else {
          list.push(entry);
        }
      } else {
        const list = axisDivsByHex.get(dKey);
        if (list === undefined) {
          axisDivsByHex.set(dKey, [entry]);
        } else {
          list.push(entry);
        }
      }
    }
  }

  return {
    activeAlliedDivs,
    alliedDivsByHex,
    alliedHqsByHex,
    axisDivsByHex,
    axisHqsByHex,
  };
}

function isInAlliedZocFast(
  state: CampaignState,
  coord: HexCoord,
  ctx: ScoringContext,
): boolean {
  const tile = getHex(state.hexes, coord.col, coord.row);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) {
    return false;
  }
  for (const { coord: nb } of getNeighbors(coord)) {
    const enemies = ctx.alliedDivsByHex.get(hexKey(nb.col, nb.row));
    if (enemies !== undefined && enemies.length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Counts open supply neighbors of `coord` for an Axis unit, matching hexMath.ts
 * supply pass-through rules (passable land, no Allied unit, and either friendly-occupied
 * or Axis-owned outside Allied ZOC).
 */
function countAxisOpenSupplyNeighbors(
  state: CampaignState,
  coord: HexCoord,
  ctx: ScoringContext,
  excludeDivisionId?: string,
): number {
  let openCount = 0;
  for (const { coord: nb } of getNeighbors(coord)) {
    const nbTile = getHex(state.hexes, nb.col, nb.row);
    if (nbTile === undefined || !isPassableTerrain(nbTile.terrain)) {
      continue;
    }
    const nbKey = hexKey(nb.col, nb.row);
    const alliedDivs = ctx.alliedDivsByHex.get(nbKey);
    const alliedHqs = ctx.alliedHqsByHex.get(nbKey);
    if (
      (alliedDivs !== undefined && alliedDivs.length > 0) ||
      (alliedHqs !== undefined && alliedHqs.length > 0)
    ) {
      continue;
    }
    const axisDivs = ctx.axisDivsByHex.get(nbKey);
    const axisHqs = ctx.axisHqsByHex.get(nbKey);
    const hasOtherFriendlyDiv =
      axisDivs !== undefined &&
      axisDivs.some((entry) => entry.division.id !== excludeDivisionId);
    const hasFriendlyHq = axisHqs !== undefined && axisHqs.length > 0;
    const friendlyOccupied = hasOtherFriendlyDiv || hasFriendlyHq;

    if (friendlyOccupied || (nbTile.owner === 'axis' && !isInAlliedZocFast(state, nb, ctx))) {
      openCount += 1;
    }
  }
  return openCount;
}

function hasAlliedDivisionWithin(
  activeAlliedDivs: readonly UnitWithCorps[],
  coord: HexCoord,
  maxDist: number,
): boolean {
  for (const entry of activeAlliedDivs) {
    if (hexDistance(entry.division, coord) <= maxDist) {
      return true;
    }
  }
  return false;
}

function findNearestAlliedDivision(
  activeAlliedDivs: readonly UnitWithCorps[],
  coord: HexCoord,
): { readonly entry: UnitWithCorps; readonly dist: number } | null {
  let best: UnitWithCorps | null = null;
  let bestDist = Infinity;
  for (const entry of activeAlliedDivs) {
    const dist = hexDistance(entry.division, coord);
    if (
      dist < bestDist ||
      (dist === bestDist &&
        best !== null &&
        (entry.division.row < best.division.row ||
          (entry.division.row === best.division.row && entry.division.col < best.division.col)))
    ) {
      best = entry;
      bestDist = dist;
    }
  }
  return best !== null ? { entry: best, dist: bestDist } : null;
}

function isBehindRiverForAxis(
  tile: HexTile,
  activeAlliedDivs: readonly UnitWithCorps[],
): boolean {
  if (tile.riverEdges.length === 0) {
    return false;
  }
  const nearest = findNearestAlliedDivision(activeAlliedDivs, tile);
  for (const dir of tile.riverEdges) {
    const nb = getNeighborCoord(tile, dir);
    if (nb === null) continue;
    if (nearest !== null && nearest.dist <= 8) {
      if (
        hexDistance(nb, nearest.entry.division) < nearest.dist ||
        (nb.col === nearest.entry.division.col && nb.row === nearest.entry.division.row)
      ) {
        return true;
      }
    } else if (nb.col < tile.col || tile.isEastOfRhine === true) {
      return true;
    }
  }
  return false;
}

function computeEstimatedCounterattackOdds(
  state: CampaignState,
  corps: Corps,
  division: Division,
  candidate: HexCoord,
  targetHex: HexTile,
  defenders: readonly UnitWithCorps[],
  ctx: ScoringContext,
): number {
  if (corps.posture === 'refit') {
    return 0;
  }
  if (division.supplyStatus === 'out_of_supply') {
    return 0;
  }
  if (state.axisInternal.panzerSurpriseLockTurns > 0 && isArmoredClass(division.type)) {
    return 0;
  }
  if (defenders.length === 0) {
    return 99;
  }

  const virtualInCmd = hexDistance(candidate, corps) <= corps.commandRadius;
  const virtualDiv: Division = {
    ...division,
    col: candidate.col,
    row: candidate.row,
    inCommandRadius: virtualInCmd,
  };
  const virtualCorps: Corps =
    corps.posture === 'hold' ? { ...corps, posture: 'standard' } : corps;

  const defenderDivs = defenders.map((d) => d.division);
  const attackerDivs: Division[] = [virtualDiv];
  const attackerCorpsList: Corps[] = [virtualCorps];

  let totalAttack = computeAttackContribution(
    state,
    virtualDiv,
    virtualCorps,
    targetHex,
    defenderDivs,
  );

  // Include other eligible adjacent friendly Axis divisions for combined odds
  for (const { coord: adjCoord } of getNeighbors(targetHex)) {
    const adjAxis = ctx.axisDivsByHex.get(hexKey(adjCoord.col, adjCoord.row));
    if (adjAxis === undefined) continue;
    for (const other of adjAxis) {
      if (other.division.id === division.id) continue;
      if (other.division.hasAttacked || other.division.supplyStatus === 'out_of_supply') continue;
      if (state.axisInternal.panzerSurpriseLockTurns > 0 && isArmoredClass(other.division.type)) {
        continue;
      }
      if (other.corps.posture === 'refit') continue;
      const otherCorps =
        other.corps.id === corps.id
          ? virtualCorps
          : other.corps.posture === 'hold'
            ? null
            : other.corps;
      if (otherCorps === null) continue;

      const contrib = computeAttackContribution(
        state,
        other.division,
        otherCorps,
        targetHex,
        defenderDivs,
      );
      if (contrib > 0) {
        totalAttack += contrib;
        attackerDivs.push(other.division);
        attackerCorpsList.push(otherCorps);
      }
    }
  }

  let rawDefenseSum = 0;
  for (const defEntry of defenders) {
    rawDefenseSum += computeDefenseContribution(
      state,
      defEntry.division,
      defEntry.corps,
      attackerCorpsList,
    );
  }
  const hexMult = getHexDefenseMultiplier(state, targetHex, 'axis', attackerDivs);
  const totalDefense = rawDefenseSum * hexMult;

  if (!Number.isFinite(totalDefense) || totalDefense <= 0) {
    return 0;
  }
  return Math.min(99, Math.max(0, totalAttack / Math.max(0.01, totalDefense)));
}

function clampToPassableAnchor(state: CampaignState, desired: HexCoord): HexCoord {
  const direct = getHex(state.hexes, desired.col, desired.row);
  if (direct !== undefined && isPassableTerrain(direct.terrain)) {
    return { col: direct.col, row: direct.row };
  }
  let best: HexCoord = { col: COLOGNE_HEX.col, row: COLOGNE_HEX.row };
  let bestDist = Infinity;
  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain)) continue;
    const dist = hexDistance(desired, tile);
    if (
      dist < bestDist ||
      (dist === bestDist && (tile.row < best.row || (tile.row === best.row && tile.col < best.col)))
    ) {
      best = { col: tile.col, row: tile.row };
      bestDist = dist;
    }
  }
  return best;
}

function findNearestFriendlyHex(
  state: CampaignState,
  target: HexCoord,
  preferWestwallOrEastRhine: boolean,
): HexCoord {
  let best: HexCoord | null = null;
  let bestRank = Infinity;
  let bestDist = Infinity;

  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain)) continue;
    if (tile.owner !== 'axis') continue;
    const coord: HexCoord = { col: tile.col, row: tile.row };
    const rank = preferWestwallOrEastRhine
      ? tile.terrain === 'westwall'
        ? 0
        : tile.isEastOfRhine === true
          ? 1
          : 2
      : 0;
    const dist = hexDistance(coord, target);
    if (
      rank < bestRank ||
      (rank === bestRank &&
        (dist < bestDist ||
          (dist === bestDist &&
            best !== null &&
            (coord.row < best.row || (coord.row === best.row && coord.col < best.col)))))
    ) {
      best = coord;
      bestRank = rank;
      bestDist = dist;
    }
  }

  return best ?? clampToPassableAnchor(state, target);
}

function pickBlockingHexEastOf(
  state: CampaignState,
  threat: HexCoord,
  fallbackTarget: HexCoord,
): HexCoord {
  let best: HexCoord | null = null;
  let bestScore = -Infinity;

  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain)) continue;
    const distThreat = hexDistance(tile, threat);
    if (distThreat < 1 || distThreat > 2) continue;
    if (getActiveDivisionsAt(state, tile, 'allies').length > 0) continue;

    let score = 0;
    if (tile.owner === 'axis') score += 20;
    if (tile.col >= threat.col) score += 12;
    if (distThreat === 1) score += 6;
    if (tile.terrain === 'bocage' || tile.terrain === 'forest' || tile.terrain === 'urban') {
      score += 5;
    }
    score -= hexDistance(tile, fallbackTarget) * 0.5;

    if (
      score > bestScore ||
      (score === bestScore &&
        best !== null &&
        (tile.row < best.row || (tile.row === best.row && tile.col < best.col)))
    ) {
      bestScore = score;
      best = { col: tile.col, row: tile.row };
    }
  }

  return best ?? clampToPassableAnchor(state, fallbackTarget);
}

function syncPortStatusesAfterAxisAction(state: CampaignState): void {
  for (const tile of state.hexes) {
    if (tile.portCapacity <= 0) continue;
    if (coordsEqual(tile, ANTWERP_HEX)) continue;
    const axisPresent =
      getActiveDivisionsAt(state, tile, 'axis').length > 0 ||
      getCorpsHQsAt(state, tile, 'axis').length > 0;
    if (tile.owner !== 'allies' || axisPresent) {
      tile.portActive = false;
    }
  }
  updateAntwerpPortStatus(state);
}

function pathCrossesAlliedParis(state: CampaignState, path: readonly HexCoord[]): boolean {
  const parisTile = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
  if (parisTile === undefined || parisTile.owner !== 'allies') {
    return false;
  }
  for (let i = 1; i < path.length; i += 1) {
    const step = path[i];
    if (step !== undefined && coordsEqual(step, PARIS_HEX)) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// 1. 4-Doctrine State Machine (`evaluateObWestDoctrine`)
// ---------------------------------------------------------------------------

/**
 * Evaluates OB West's theater-level operational doctrine in strict priority order:
 * 1. `collapse` — >= 2 active Allied divisions east of Rhine OR Cologne/Ruhr Allied-owned
 *    OR Axis active division avg strength < 35% (or 0 active Axis divisions).
 * 2. `winter_counterstroke` — Turns 23..28 AND overcast/snow_freeze weather AND
 *    Panzer reserves ready (>= 2 active Panzer/Armored Axis divs, avg strength >= 50, fuel >= 20).
 * 3. `westwall_defense` — Paris Allied-owned OR Allies in Belgium / within <= 3 hexes
 *    of any Westwall hex OR turn > 12.
 * 4. `mobile_delay` — Default early-campaign defense while Paris/Seine holds.
 */
export function evaluateObWestDoctrine(state: CampaignState): AxisDoctrine {
  let alliedEastOfRhineCount = 0;
  let axisActiveCount = 0;
  let axisStrengthSum = 0;
  let panzerActiveCount = 0;
  let panzerStrengthSum = 0;

  const activeAlliedDivs: Division[] = [];

  for (const corps of state.corps) {
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      if (corps.side === 'allies') {
        activeAlliedDivs.push(div);
        const tile = getHex(state.hexes, div.col, div.row);
        if (tile?.isEastOfRhine === true) {
          alliedEastOfRhineCount += 1;
        }
      } else {
        axisActiveCount += 1;
        axisStrengthSum += div.strength;
        if (isPanzerDivision(div)) {
          panzerActiveCount += 1;
          panzerStrengthSum += div.strength;
        }
      }
    }
  }

  // 1. Collapse
  const cologne = getHex(state.hexes, COLOGNE_HEX.col, COLOGNE_HEX.row);
  const ruhr = getHex(state.hexes, RUHR_HEX.col, RUHR_HEX.row);
  if (
    alliedEastOfRhineCount >= 2 ||
    cologne?.owner === 'allies' ||
    ruhr?.owner === 'allies' ||
    axisActiveCount === 0 ||
    axisStrengthSum / axisActiveCount < 35
  ) {
    return 'collapse';
  }

  // 2. Winter Counterstroke
  if (
    state.turn >= 23 &&
    state.turn <= 28 &&
    (state.weather === 'overcast' || state.weather === 'snow_freeze') &&
    state.axisInternal.fuelPool >= 20 &&
    panzerActiveCount >= 2 &&
    panzerStrengthSum / panzerActiveCount >= 50
  ) {
    return 'winter_counterstroke';
  }

  // 3. Westwall Defense
  const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
  if (paris?.owner === 'allies' || state.turn > 12) {
    return 'westwall_defense';
  }

  const westwallHexes: HexCoord[] = [];
  for (const tile of state.hexes) {
    if (tile.terrain === 'westwall') {
      westwallHexes.push({ col: tile.col, row: tile.row });
    }
  }

  for (const div of activeAlliedDivs) {
    if (
      (div.col >= 18 && div.row <= 13) ||
      westwallHexes.some((ww) => hexDistance(div, ww) <= 3)
    ) {
      return 'westwall_defense';
    }
  }

  // 4. Mobile Delay (default early-campaign doctrine)
  return 'mobile_delay';
}

// ---------------------------------------------------------------------------
// 2. Corps-First Sector Anchor Planning (`planObWestCorpsAnchors`)
// ---------------------------------------------------------------------------

function pickScheldtGarrisonCorpsId(axisCorps: readonly Corps[]): string | null {
  const lxxxix = axisCorps.find(
    (c) => c.id === 'corps_lxxxix_de' && c.divisions.some(isActiveDivision),
  );
  if (lxxxix !== undefined) {
    return lxxxix.id;
  }

  const candidates = axisCorps
    .filter((c) => c.divisions.some(isActiveDivision))
    .sort((a, b) => {
      const panzerRankA = isPanzerCorps(a) ? 1 : 0;
      const panzerRankB = isPanzerCorps(b) ? 1 : 0;
      if (panzerRankA !== panzerRankB) return panzerRankA - panzerRankB;
      const distA = hexDistance(a, SCHELDT_ESTUARY_HEXES[1]);
      const distB = hexDistance(b, SCHELDT_ESTUARY_HEXES[1]);
      return distA - distB || a.id.localeCompare(b.id);
    });

  return candidates[0]?.id ?? null;
}

function chooseScheldtAnchor(state: CampaignState): HexCoord {
  const preferredOrder: readonly HexCoord[] = [
    SCHELDT_ESTUARY_HEXES[1], // (18,8) — distance 1 to (18,7) and (19,8)
    ANTWERP_HEX, // (19,8) — distance 1 to (18,8) and distance 2 to (18,7)
    SCHELDT_ESTUARY_HEXES[0], // (18,7)
    { col: 20, row: 8 }, // distance 2 to both Scheldt hexes if Antwerp fell
  ];

  for (const coord of preferredOrder) {
    const tile = getHex(state.hexes, coord.col, coord.row);
    if (
      tile !== undefined &&
      isPassableTerrain(tile.terrain) &&
      getActiveDivisionsAt(state, coord, 'allies').length === 0 &&
      getCorpsHQsAt(state, coord, 'allies').length === 0
    ) {
      return { col: coord.col, row: coord.row };
    }
  }

  return clampToPassableAnchor(state, { col: 20, row: 8 });
}

function selectOverextendedAlliedSpearhead(
  activeAlliedDivs: readonly Division[],
  preferNorthern: boolean,
): Division | null {
  const pool = preferNorthern
    ? activeAlliedDivs.filter((d) => d.row < 24)
    : activeAlliedDivs;
  const effectivePool = pool.length > 0 ? pool : activeAlliedDivs;
  if (effectivePool.length === 0) {
    return null;
  }

  const sorted = [...effectivePool].sort((a, b) => {
    const weakRankA = a.supplyStatus === 'out_of_supply' ? 0 : a.supplyStatus === 'low_fuel' ? 1 : 2;
    const weakRankB = b.supplyStatus === 'out_of_supply' ? 0 : b.supplyStatus === 'low_fuel' ? 1 : 2;
    if (weakRankA !== weakRankB) return weakRankA - weakRankB;
    // Prefer easternmost overextended spearhead
    if (a.col !== b.col) return b.col - a.col;
    return a.row - b.row || a.id.localeCompare(b.id);
  });

  return sorted[0] ?? null;
}

/**
 * Computes deterministic sector anchor HexCoords for every Axis Corps according
 * to the active theater doctrine (`mobile_delay`, `westwall_defense`,
 * `winter_counterstroke`, or `collapse`).
 */
export function planObWestCorpsAnchors(
  state: CampaignState,
  doctrine: AxisDoctrine,
): Readonly<Record<string, HexCoord>> {
  const anchors: Record<string, HexCoord> = {};
  const axisCorps = state.corps
    .filter((c) => c.side === 'axis')
    .sort((a, b) => a.id.localeCompare(b.id));

  const activeAlliedDivs: Division[] = [];
  for (const c of state.corps) {
    if (c.side !== 'allies') continue;
    for (const d of c.divisions) {
      if (isActiveDivision(d)) activeAlliedDivs.push(d);
    }
  }

  const scheldtCorpsId = pickScheldtGarrisonCorpsId(axisCorps);
  const scheldtAnchor = chooseScheldtAnchor(state);

  if (doctrine === 'collapse') {
    const ruhrOwned = getHex(state.hexes, RUHR_HEX.col, RUHR_HEX.row)?.owner === 'axis';
    const cologneOwned = getHex(state.hexes, COLOGNE_HEX.col, COLOGNE_HEX.row)?.owner === 'axis';

    let ruhrSlot = 0;
    let cologneSlot = 0;

    for (const corps of axisCorps) {
      let desired: HexCoord;
      if (ruhrOwned && cologneOwned) {
        const assignRuhr = corps.row <= 10 || ruhrSlot <= cologneSlot;
        if (assignRuhr) {
          desired = RUHR_SCREEN_HEXES[ruhrSlot % RUHR_SCREEN_HEXES.length] ?? RUHR_HEX;
          ruhrSlot += 1;
        } else {
          desired = COLOGNE_SCREEN_HEXES[cologneSlot % COLOGNE_SCREEN_HEXES.length] ?? COLOGNE_HEX;
          cologneSlot += 1;
        }
      } else if (ruhrOwned) {
        desired = RUHR_SCREEN_HEXES[ruhrSlot % RUHR_SCREEN_HEXES.length] ?? RUHR_HEX;
        ruhrSlot += 1;
      } else if (cologneOwned) {
        desired = COLOGNE_SCREEN_HEXES[cologneSlot % COLOGNE_SCREEN_HEXES.length] ?? COLOGNE_HEX;
        cologneSlot += 1;
      } else {
        desired =
          cologneSlot % 2 === 0
            ? { col: 25, row: 11 }
            : FRANKFURT_HEX;
        cologneSlot += 1;
      }

      const tile = getHex(state.hexes, desired.col, desired.row);
      anchors[corps.id] =
        tile !== undefined && isPassableTerrain(tile.terrain) && tile.owner === 'axis'
          ? { col: desired.col, row: desired.row }
          : findNearestFriendlyHex(state, desired, true);
    }

    return Object.freeze(anchors);
  }

  if (doctrine === 'winter_counterstroke') {
    for (const corps of axisCorps) {
      if (
        corps.armyGroup === 'ag_5pz' ||
        corps.armyGroup === 'ag_6pz' ||
        PANZER_CORPS_IDS.has(corps.id)
      ) {
        const winterAnchor = WINTER_PANZER_ANCHORS[corps.id] ?? ARDENNES_HEX;
        anchors[corps.id] = clampToPassableAnchor(state, winterAnchor);
      } else if (corps.id === scheldtCorpsId) {
        anchors[corps.id] = scheldtAnchor;
      } else {
        const desired = WESTWALL_SECTOR_ANCHORS[corps.id] ?? { col: 23, row: 12 };
        const desiredTile = getHex(state.hexes, desired.col, desired.row);
        anchors[corps.id] =
          desiredTile !== undefined &&
          isPassableTerrain(desiredTile.terrain) &&
          desiredTile.owner === 'axis'
            ? { col: desired.col, row: desired.row }
            : findNearestFriendlyHex(state, desired, true);
      }
    }
    return Object.freeze(anchors);
  }

  if (doctrine === 'westwall_defense') {
    for (const corps of axisCorps) {
      if (corps.id === scheldtCorpsId) {
        anchors[corps.id] = scheldtAnchor;
        continue;
      }

      if (corps.id === 'corps_1fj_de') {
        const arnhemTile = getHex(state.hexes, ARNHEM_HEX.col, ARNHEM_HEX.row);
        const preferred =
          arnhemTile !== undefined && arnhemTile.owner === 'axis'
            ? { col: 22, row: 7 }
            : { col: 23, row: 7 };
        anchors[corps.id] = findNearestFriendlyHex(state, preferred, true);
        continue;
      }

      const desired = WESTWALL_SECTOR_ANCHORS[corps.id] ?? { col: 23, row: 12 };
      const desiredTile = getHex(state.hexes, desired.col, desired.row);
      anchors[corps.id] =
        desiredTile !== undefined &&
        isPassableTerrain(desiredTile.terrain) &&
        desiredTile.owner === 'axis'
          ? { col: desired.col, row: desired.row }
          : findNearestFriendlyHex(state, desired, true);
    }
    return Object.freeze(anchors);
  }

  // Doctrine: mobile_delay
  const dragoonLanded =
    activeAlliedDivs.some((d) => d.row >= 24) ||
    state.corps.some((c) => c.side === 'allies' && c.row >= 24);
  const northernFrontPastSeine = activeAlliedDivs.some((d) => d.col >= 14 && d.row < 24);
  const agGShouldWithdrawNorth = dragoonLanded || northernFrontPastSeine;

  const primarySpearhead = selectOverextendedAlliedSpearhead(activeAlliedDivs, true);
  const northernAlliedDivs = activeAlliedDivs.filter((d) => d.col >= 12 && d.row <= 11);

  for (const corps of axisCorps) {
    // Army Group G: withdraw north up the Rhone Valley toward Metz / Belfort when Dragoon lands or Seine breaks
    if (isArmyGroupGCorps(corps)) {
      if (agGShouldWithdrawNorth) {
        const target = corps.id === 'corps_lxii_de' ? BELFORT_HEX : METZ_HEX;
        anchors[corps.id] = clampToPassableAnchor(state, target);
      } else {
        const holdSouth = corps.id === 'corps_lxii_de' ? MARSEILLE_ANCHOR : BORDEAUX_ANCHOR;
        anchors[corps.id] = clampToPassableAnchor(state, holdSouth);
      }
      continue;
    }

    // Scheldt / Antwerp northern flank garrison
    if (corps.id === 'corps_lxxxix_de') {
      anchors[corps.id] = scheldtAnchor;
      continue;
    }

    // Mobile Panzer reserves: I SS & XLVII intercept overextended / low_fuel Allied spearheads
    if (corps.id === 'corps_iss_pz' || corps.id === 'corps_xlvii_pz') {
      if (primarySpearhead !== null) {
        const fallback = corps.id === 'corps_iss_pz' ? PARIS_HEX : { col: 15, row: 13 };
        anchors[corps.id] = pickBlockingHexEastOf(state, primarySpearhead, fallback);
      } else {
        anchors[corps.id] = clampToPassableAnchor(
          state,
          corps.id === 'corps_iss_pz' ? PARIS_HEX : { col: 16, row: 13 },
        );
      }
      continue;
    }

    if (corps.id === 'corps_iiss_pz') {
      const northTarget =
        northernAlliedDivs.length > 0
          ? selectOverextendedAlliedSpearhead(northernAlliedDivs, false)
          : null;
      if (northTarget !== null) {
        anchors[corps.id] = pickBlockingHexEastOf(state, northTarget, BRUSSELS_HEX);
      } else {
        anchors[corps.id] = clampToPassableAnchor(state, BELGIUM_RESERVE_ANCHOR);
      }
      continue;
    }

    // Coastal / regional Infantry Corps block nearest local Allied landing or hold assigned line
    const nearestAllied = activeAlliedDivs.reduce<{
      readonly div: Division;
      readonly dist: number;
    } | null>((acc, div) => {
      const dist = hexDistance(corps, div);
      if (
        acc === null ||
        dist < acc.dist ||
        (dist === acc.dist && (div.row < acc.div.row || (div.row === acc.div.row && div.col < acc.div.col)))
      ) {
        return { div, dist };
      }
      return acc;
    }, null);

    if (corps.id === 'corps_lxxxiv_de') {
      if (nearestAllied !== null && nearestAllied.dist <= 5) {
        anchors[corps.id] = pickBlockingHexEastOf(state, nearestAllied.div, PARIS_HEX);
      } else {
        anchors[corps.id] = clampToPassableAnchor(state, NORMANDY_LINE_ANCHOR);
      }
      continue;
    }

    if (corps.id === 'corps_xv_static') {
      if (nearestAllied !== null && nearestAllied.dist <= 5) {
        anchors[corps.id] = pickBlockingHexEastOf(state, nearestAllied.div, ANTWERP_HEX);
      } else {
        anchors[corps.id] = clampToPassableAnchor(state, PAS_DE_CALAIS_ANCHOR);
      }
      continue;
    }

    if (corps.id === 'corps_xxv_de') {
      if (nearestAllied !== null && nearestAllied.dist <= 5) {
        anchors[corps.id] = pickBlockingHexEastOf(state, nearestAllied.div, PARIS_HEX);
      } else {
        anchors[corps.id] = clampToPassableAnchor(state, BRITTANY_ANCHOR);
      }
      continue;
    }

    // Fallback for any reinforcement or custom Axis Corps during mobile_delay
    if (nearestAllied !== null && nearestAllied.dist <= 6) {
      anchors[corps.id] = pickBlockingHexEastOf(state, nearestAllied.div, COLOGNE_HEX);
    } else {
      const defaultAnchor = WESTWALL_SECTOR_ANCHORS[corps.id] ?? { col: corps.col, row: corps.row };
      anchors[corps.id] = clampToPassableAnchor(state, defaultAnchor);
    }
  }

  return Object.freeze(anchors);
}

// ---------------------------------------------------------------------------
// 3. Per-Division Utility Scoring (`scoreAxisDivisionHex`)
// ---------------------------------------------------------------------------

function scoreAxisDivisionHexInternal(
  state: CampaignState,
  corps: Corps,
  division: Division,
  candidate: HexCoord,
  sectorAnchor: HexCoord,
  doctrine: AxisDoctrine,
  ctx: ScoringContext,
  currentOpenSupplyNeighbors: number,
): number {
  if (!isInBounds(candidate.col, candidate.row)) {
    return -10000;
  }
  const tile = getHex(state.hexes, candidate.col, candidate.row);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) {
    return -10000;
  }

  let score = 0;

  const distToHq = hexDistance(candidate, corps);
  const inCommand = distToHq <= corps.commandRadius || isDivisionCommandExempt(division);

  // Weight 1: +40 Hold threatened VP city or Scheldt estuary hex
  const isScheldt = isScheldtEstuaryHex(candidate);
  const isAxisVpCity = tile.vpValue > 0 && tile.owner === 'axis';
  const isThreatenedVp =
    isAxisVpCity &&
    (hasAlliedDivisionWithin(ctx.activeAlliedDivs, candidate, 4) ||
      (doctrine === 'collapse' &&
        (coordsEqual(candidate, COLOGNE_HEX) || coordsEqual(candidate, RUHR_HEX))));
  const isPriorityScheldt =
    isScheldt &&
    (tile.owner === 'axis' ||
      doctrine === 'westwall_defense' ||
      hasAlliedDivisionWithin(ctx.activeAlliedDivs, candidate, 5));

  if (isThreatenedVp || isPriorityScheldt) {
    score += OB_WEST_UTILITY_WEIGHTS.holdThreatenedVpOrScheldt;
  }

  // Weight 2: +30 Retreat out of imminent encirclement (<= 1 open supply neighbor)
  const isStay = candidate.col === division.col && candidate.row === division.row;
  if (!isStay && currentOpenSupplyNeighbors <= 1) {
    const candidateOpenSupplyNeighbors = countAxisOpenSupplyNeighbors(
      state,
      candidate,
      ctx,
      division.id,
    );
    if (candidateOpenSupplyNeighbors >= 2) {
      score += OB_WEST_UTILITY_WEIGHTS.escapeEncirclement;
    }
  }

  // Weight 3: +25 Occupy westwall, urban, or behind-river hex within 3 hexes of Corps HQ
  const isFortUrbanOrRiver =
    tile.terrain === 'westwall' ||
    tile.terrain === 'urban' ||
    isBehindRiverForAxis(tile, ctx.activeAlliedDivs);
  if (inCommand && isFortUrbanOrRiver) {
    score += OB_WEST_UTILITY_WEIGHTS.defendFortUrbanRiverInCmd;
  }

  // Weight 4: +20 Counterattack adjacent low_fuel / out_of_supply Allied division at >= 1.2:1 odds
  let hasFavorableWeakCounterattack = false;
  for (const { coord: nbCoord } of getNeighbors(candidate)) {
    const nbAllies = ctx.alliedDivsByHex.get(hexKey(nbCoord.col, nbCoord.row));
    if (nbAllies === undefined || nbAllies.length === 0) continue;
    const hasWeakAllied = nbAllies.some(
      (entry) =>
        entry.division.supplyStatus === 'low_fuel' ||
        entry.division.supplyStatus === 'out_of_supply',
    );
    if (!hasWeakAllied) continue;
    const nbTile = getHex(state.hexes, nbCoord.col, nbCoord.row);
    if (nbTile === undefined || !isPassableTerrain(nbTile.terrain)) continue;

    const combinedOdds = computeEstimatedCounterattackOdds(
      state,
      corps,
      division,
      candidate,
      nbTile,
      nbAllies,
      ctx,
    );
    if (combinedOdds >= 1.2) {
      hasFavorableWeakCounterattack = true;
      break;
    }
  }
  if (hasFavorableWeakCounterattack) {
    score += OB_WEST_UTILITY_WEIGHTS.counterattackWeakAllied;
  }

  // Weight 5: -25 Move outside own Corps HQ's 3-hex command radius
  if (!inCommand) {
    score += OB_WEST_UTILITY_WEIGHTS.outOfCommandPenalty;
  }

  // Weight 6: -35 Move into open clear hex under Clear weather (Allied air interdiction exposure)
  if (state.weather === 'clear' && tile.terrain === 'clear') {
    score += OB_WEST_UTILITY_WEIGHTS.exposedClearInClearWeather;
  }

  // Deterministic tactical tie-breakers (strictly subordinate to the 6 Doc 05 weights):
  // 1. Sector anchor pull: 10/hex for winter_counterstroke assault spearheads,
  //    12/hex for long-range strategic withdrawals (> 8 hexes from sector anchor), 4/hex tactically
  const originDistToAnchor = hexDistance({ col: division.col, row: division.row }, sectorAnchor);
  const anchorPullPerHex =
    doctrine === 'winter_counterstroke' && corps.posture === 'assault'
      ? 10
      : originDistToAnchor > 8
        ? 12
        : 4;
  score -= hexDistance(candidate, sectorAnchor) * anchorPullPerHex;

  // 2. Natural frontline spread (-5 per other friendly division already on candidate hex)
  // Ensures Scheldt garrison covers BOTH (18,7) and (18,8) and Westwall covers adjacent forts
  const existingAxisOnHex = ctx.axisDivsByHex.get(hexKey(candidate.col, candidate.row));
  if (existingAxisOnHex !== undefined) {
    let otherCount = 0;
    for (const entry of existingAxisOnHex) {
      if (entry.division.id !== division.id) {
        otherCount += 1;
      }
    }
    if (otherCount > 0) {
      score -= otherCount * 5;
    }
  }

  // 3. Modest cover preference on non-clear terrain when not already earning fort/urban/river
  if (
    !isFortUrbanOrRiver &&
    (tile.terrain === 'bocage' ||
      tile.terrain === 'forest' ||
      tile.terrain === 'rough' ||
      tile.terrain === 'polder')
  ) {
    score += 1;
  }

  // 4. Battered divisions avoid needlessly stepping into Allied ZOC on non-critical hexes
  if (
    division.strength < 40 &&
    !isThreatenedVp &&
    !isPriorityScheldt &&
    !hasFavorableWeakCounterattack &&
    isInAlliedZocFast(state, candidate, ctx)
  ) {
    score -= 4;
  }

  return score;
}

/**
 * Pure per-division hex utility scorer implementing all 6 Doc 05 Sec 4 weights
 * plus deterministic sector-anchor and frontage tie-breakers. Zero state mutation.
 */
export function scoreAxisDivisionHex(
  state: CampaignState,
  corps: Corps,
  division: Division,
  candidate: HexCoord,
  sectorAnchor: HexCoord,
  doctrine: AxisDoctrine,
): number {
  const ctx = buildScoringContext(state);
  const currentOpen = countAxisOpenSupplyNeighbors(
    state,
    { col: division.col, row: division.row },
    ctx,
    division.id,
  );
  return scoreAxisDivisionHexInternal(
    state,
    corps,
    division,
    candidate,
    sectorAnchor,
    doctrine,
    ctx,
    currentOpen,
  );
}

// ---------------------------------------------------------------------------
// 4. Posture, Legal HQ/Division Movement, Shield & Coordinated Counterattacks
// ---------------------------------------------------------------------------

function chooseInitialCorpsPosture(
  state: CampaignState,
  corps: Corps,
  anchor: HexCoord,
  doctrine: AxisDoctrine,
  scheldtCorpsId: string | null,
  activeAlliedDivs: readonly UnitWithCorps[],
): PostureType {
  const activeDivs = corps.divisions.filter(isActiveDivision);
  if (activeDivs.length === 0) {
    return 'hold';
  }

  const panzer = isPanzerCorps(corps);
  const distToAnchor = hexDistance(corps, anchor);

  if (doctrine === 'winter_counterstroke' && panzer) {
    return 'assault';
  }

  // Marching Corps stay in 'standard' so getEffectiveDivisionMP / getEffectiveCorpsHQMP allow full MP
  if (distToAnchor > 2) {
    return 'standard';
  }

  if (doctrine === 'collapse') {
    return 'hold';
  }

  if (doctrine === 'westwall_defense') {
    if (corps.id === scheldtCorpsId) {
      return 'hold';
    }
    if (!panzer) {
      const holdsDefense = activeDivs.some((d) => {
        const t = getHex(state.hexes, d.col, d.row);
        return (
          t !== undefined &&
          (t.terrain === 'westwall' ||
            t.terrain === 'urban' ||
            t.vpValue > 0 ||
            isScheldtEstuaryHex(d))
        );
      });
      if (holdsDefense) {
        return 'hold';
      }
    }
    return 'standard';
  }

  // mobile_delay: active mobile Panzer Corps & engaged frontline Corps use 'standard';
  // quiet static coastal/rear garrisons seated at anchor hold in place
  if (corps.id === 'corps_lxxxix_de') {
    return 'hold';
  }
  const engagedLocally = activeDivs.some((d) => hasAlliedDivisionWithin(activeAlliedDivs, d, 3));
  if (isArmyGroupGCorps(corps) && !engagedLocally) {
    return 'hold';
  }
  if (panzer || engagedLocally) {
    return 'standard';
  }
  return 'hold';
}

function refinePostMoveCorpsPosture(
  state: CampaignState,
  corps: Corps,
  anchor: HexCoord,
  doctrine: AxisDoctrine,
  scheldtCorpsId: string | null,
): void {
  const activeDivs = corps.divisions.filter(isActiveDivision);
  if (activeDivs.length === 0) {
    return;
  }

  const panzer = isPanzerCorps(corps);
  const distToAnchor = hexDistance(corps, anchor);

  if (doctrine === 'winter_counterstroke' && panzer) {
    corps.posture = 'assault';
    return;
  }

  if (doctrine === 'collapse' && distToAnchor <= 2) {
    corps.posture = 'hold';
    return;
  }

  if (doctrine === 'westwall_defense') {
    if (corps.id === scheldtCorpsId && distToAnchor <= 2) {
      corps.posture = 'hold';
      return;
    }
    if (!panzer && distToAnchor <= 2) {
      const holdsStrongpoint = activeDivs.some((d) => {
        const t = getHex(state.hexes, d.col, d.row);
        return (
          t !== undefined &&
          (t.terrain === 'westwall' ||
            t.terrain === 'urban' ||
            t.vpValue > 0 ||
            isScheldtEstuaryHex(d))
        );
      });
      if (holdsStrongpoint) {
        corps.posture = 'hold';
      }
    }
  }
}

function moveAxisCorpsHQ(
  state: CampaignState,
  corps: Corps,
  anchor: HexCoord,
  doctrine: AxisDoctrine,
  events: GameEvent[],
): void {
  if (corps.hasMoved || corps.posture === 'refit') return;
  if (isPanzerLockedHQ(state, corps)) return;

  const activeDivs = corps.divisions.filter(isActiveDivision);
  if (activeDivs.length === 0) return;

  const origin: HexCoord = { col: corps.col, row: corps.row };
  const originInZoc = isInEnemyZOC(state, origin, 'axis');
  if (coordsEqual(origin, anchor) && !originInZoc) {
    return;
  }

  const reachable = getReachableHQHexes(state, corps);
  if (reachable.size === 0) return;

  const scoreHqCoord = (coord: HexCoord, inEnemyZoc: boolean): number => {
    let score = -hexDistance(coord, anchor) * 10;
    if (inEnemyZoc) {
      score -= 25;
    }
    // Keep attached divisions within command reach (3-hex radius + modest march slack)
    let supportedCount = 0;
    for (const div of activeDivs) {
      const d = hexDistance(coord, div);
      if (d <= corps.commandRadius) {
        supportedCount += 2;
      } else if (d <= corps.commandRadius + 2) {
        supportedCount += 1;
      }
    }
    score += supportedCount * 2;
    const tile = getHex(state.hexes, coord.col, coord.row);
    if (tile !== undefined && tile.owner === 'axis') {
      score += 2;
    }
    return score;
  };

  const originScore = scoreHqCoord(origin, originInZoc);
  let bestScore = originScore;
  let bestDist = hexDistance(origin, anchor);
  let bestEntry: ReturnType<typeof reachable.get> = undefined;

  for (const entry of reachable.values()) {
    if (doctrine === 'westwall_defense' && pathCrossesAlliedParis(state, entry.path)) {
      continue;
    }

    const candScore = scoreHqCoord(entry.coord, entry.entersEnemyZOC);
    if (candScore <= originScore) continue;
    const candDist = hexDistance(entry.coord, anchor);

    const isStrictlyBetter =
      candScore > bestScore ||
      (candScore === bestScore &&
        bestEntry !== undefined &&
        (candDist < bestDist ||
          (candDist === bestDist &&
            (entry.cost < bestEntry.cost ||
              (entry.cost === bestEntry.cost &&
                (entry.coord.row < bestEntry.coord.row ||
                  (entry.coord.row === bestEntry.coord.row &&
                    entry.coord.col < bestEntry.coord.col)))))));

    if (isStrictlyBetter) {
      bestScore = candScore;
      bestDist = candDist;
      bestEntry = entry;
    }
  }

  if (bestEntry === undefined || !canStackCorpsHQAt(state, bestEntry.coord, corps)) {
    return;
  }

  for (let i = 1; i < bestEntry.path.length; i += 1) {
    const step = bestEntry.path[i];
    if (step === undefined) continue;
    const stepTile = getHex(state.hexes, step.col, step.row);
    if (stepTile !== undefined && stepTile.owner !== 'axis') {
      stepTile.owner = 'axis';
      syncPortStatusesAfterAxisAction(state);
      handleHexCapture(state, stepTile, 'axis', events);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'HEX_CAPTURED',
        payload: {
          col: step.col,
          row: step.row,
          newOwner: 'axis',
          unopposed: true,
        },
      });
    }
  }

  corps.col = bestEntry.coord.col;
  corps.row = bestEntry.coord.row;
  corps.hasMoved = true;
  if (bestEntry.entersEnemyZOC) {
    const effectiveMp = getEffectiveCorpsHQMP(state, corps);
    corps.hqMpSpent = Math.max(corps.hqMpSpent + bestEntry.cost, effectiveMp);
  } else {
    corps.hqMpSpent += bestEntry.cost;
  }

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'CORPS_HQ_MOVED',
    payload: {
      corpsId: corps.id,
      side: 'axis',
      from: origin,
      to: { col: bestEntry.coord.col, row: bestEntry.coord.row },
      cost: bestEntry.cost,
    },
  });
}

function moveAxisDivision(
  state: CampaignState,
  corps: Corps,
  division: Division,
  sectorAnchor: HexCoord,
  doctrine: AxisDoctrine,
  ctx: ScoringContext,
  events: GameEvent[],
): boolean {
  if (!isActiveDivision(division) || division.hasMoved) return false;
  if (corps.posture === 'refit') return false;
  if (state.axisInternal.panzerSurpriseLockTurns > 0 && isArmoredClass(division.type)) {
    return false;
  }

  const reachable = getReachableHexes(state, division, corps);
  if (reachable.size === 0) return false;

  const origin: HexCoord = { col: division.col, row: division.row };
  const currentOpen = countAxisOpenSupplyNeighbors(state, origin, ctx, division.id);

  const stayScore = scoreAxisDivisionHexInternal(
    state,
    corps,
    division,
    origin,
    sectorAnchor,
    doctrine,
    ctx,
    currentOpen,
  );

  let bestScore = stayScore;
  let bestDist = hexDistance(origin, sectorAnchor);
  let bestEntry: ReturnType<typeof reachable.get> = undefined;

  for (const entry of reachable.values()) {
    if (doctrine === 'westwall_defense' && pathCrossesAlliedParis(state, entry.path)) {
      continue;
    }

    const candScore = scoreAxisDivisionHexInternal(
      state,
      corps,
      division,
      entry.coord,
      sectorAnchor,
      doctrine,
      ctx,
      currentOpen,
    );
    if (candScore <= stayScore) continue;
    const candDist = hexDistance(entry.coord, sectorAnchor);

    const betterThanBest =
      candScore > bestScore ||
      (candScore === bestScore &&
        bestEntry !== undefined &&
        (candDist < bestDist ||
          (candDist === bestDist &&
            (entry.cost < bestEntry.cost ||
              (entry.cost === bestEntry.cost &&
                (entry.coord.row < bestEntry.coord.row ||
                  (entry.coord.row === bestEntry.coord.row &&
                    entry.coord.col < bestEntry.coord.col)))))));

    if (betterThanBest) {
      bestScore = candScore;
      bestDist = candDist;
      bestEntry = entry;
    }
  }

  if (bestEntry === undefined || !canStackDivisionAt(state, bestEntry.coord, division)) {
    return false;
  }

  for (let i = 1; i < bestEntry.path.length; i += 1) {
    const step = bestEntry.path[i];
    if (step === undefined) continue;
    const stepTile = getHex(state.hexes, step.col, step.row);
    if (stepTile !== undefined && stepTile.owner !== 'axis') {
      stepTile.owner = 'axis';
      syncPortStatusesAfterAxisAction(state);
      handleHexCapture(state, stepTile, 'axis', events);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'HEX_CAPTURED',
        payload: {
          col: step.col,
          row: step.row,
          newOwner: 'axis',
          unopposed: true,
        },
      });
    }
  }

  division.col = bestEntry.coord.col;
  division.row = bestEntry.coord.row;
  division.hasMoved = true;
  if (bestEntry.entersEnemyZOC) {
    const effectiveMp = getEffectiveDivisionMP(state, division, corps);
    division.mpSpent = Math.max(division.mpSpent + bestEntry.cost, effectiveMp);
  } else {
    division.mpSpent += bestEntry.cost;
  }

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'DIVISION_MOVED',
    payload: {
      divisionId: division.id,
      side: 'axis',
      from: origin,
      to: { col: bestEntry.coord.col, row: bestEntry.coord.row },
      cost: bestEntry.cost,
      enteredEnemyZOC: bestEntry.entersEnemyZOC,
    },
  });
  return true;
}

function deployLuftwaffeShield(
  state: CampaignState,
  doctrine: AxisDoctrine,
  events: GameEvent[],
): void {
  if (state.axisInternal.luftwaffeReadiness < 15) {
    return;
  }

  const activeAlliedDivs: Division[] = [];
  const casAlliedHqs: Corps[] = [];
  for (const c of state.corps) {
    if (c.side !== 'allies') continue;
    if (c.attachedAirWings > 0) {
      casAlliedHqs.push(c);
    }
    for (const d of c.divisions) {
      if (isActiveDivision(d)) activeAlliedDivs.push(d);
    }
  }

  if (activeAlliedDivs.length === 0) {
    return;
  }

  interface ShieldCandidate {
    readonly corps: Corps;
    readonly priority: number;
  }

  const candidates: ShieldCandidate[] = [];

  for (const corps of state.corps) {
    if (corps.side !== 'axis' || corps.luftwaffeShielded) continue;
    const activeDivs = corps.divisions.filter(isActiveDivision);
    if (activeDivs.length === 0) continue;

    let minAlliedDist = Infinity;
    let vpHeld = 0;
    let holdsScheldt = false;

    for (const div of activeDivs) {
      const tile = getHex(state.hexes, div.col, div.row);
      if (tile !== undefined && tile.vpValue > 0) {
        vpHeld += tile.vpValue;
      }
      if (isScheldtEstuaryHex(div)) {
        holdsScheldt = true;
      }
      for (const ad of activeAlliedDivs) {
        const dist = hexDistance(div, ad);
        if (dist < minAlliedDist) {
          minAlliedDist = dist;
        }
      }
    }

    if (minAlliedDist > 2) continue;

    let priority = minAlliedDist <= 1 ? 40 : 15;
    priority += vpHeld * 4;
    if (holdsScheldt) {
      priority += 50;
    }
    if (isPanzerCorps(corps)) {
      priority += doctrine === 'winter_counterstroke' ? 40 : 20;
    }
    if (
      casAlliedHqs.some((hq) => activeDivs.some((d) => hexDistance(d, hq) <= hq.commandRadius + 1))
    ) {
      priority += 25;
    }

    candidates.push({ corps, priority });
  }

  candidates.sort((a, b) => b.priority - a.priority || a.corps.id.localeCompare(b.corps.id));

  const best = candidates[0];
  if (best !== undefined) {
    const res = applyLuftwaffeShield(state, best.corps.id);
    if (res.ok) {
      events.push(...res.events);
    }
  }
}

function executeCoordinatedCounterattacks(
  state: CampaignState,
  doctrine: AxisDoctrine,
  rng: RngLike,
  events: GameEvent[],
): void {
  if (state.axisInternal.g2SurpriseDelay) {
    return;
  }
  const minFuelToAttack = doctrine === 'winter_counterstroke' ? 10 : 15;
  if (state.axisInternal.fuelPool < minFuelToAttack) {
    return;
  }

  const exploitBonus = state.hiddenRelationships.obWestExploitBonus;
  const earlyAlert = state.axisInternal.earlyAssaultAlert;

  let standardThreshold = doctrine === 'collapse' ? 1.55 : 1.4;
  if (doctrine === 'winter_counterstroke') {
    standardThreshold = 1.15;
  }
  if (exploitBonus > 0) {
    standardThreshold = Math.max(1.15, standardThreshold - 0.15);
  }
  if (earlyAlert) {
    standardThreshold = Math.max(1.15, standardThreshold - 0.1);
  }

  let maxAttacks =
    doctrine === 'winter_counterstroke' ? 4 : doctrine === 'collapse' ? 1 : 2;
  if (earlyAlert || exploitBonus >= 0.1) {
    maxAttacks += 1;
  }

  let executed = 0;

  while (executed < maxAttacks && state.axisInternal.fuelPool >= minFuelToAttack) {
    const alliedHexMap = new Map<string, HexCoord>();
    for (const c of state.corps) {
      if (c.side !== 'allies') continue;
      for (const d of c.divisions) {
        if (isActiveDivision(d)) {
          alliedHexMap.set(hexKey(d.col, d.row), { col: d.col, row: d.row });
        }
      }
    }

    if (alliedHexMap.size === 0) break;

    interface AttackCandidate {
      readonly targetCoord: HexCoord;
      readonly attackerIds: readonly string[];
      readonly expectedOdds: number;
      readonly priority: number;
    }

    const candidates: AttackCandidate[] = [];
    const sortedTargets = [...alliedHexMap.values()].sort(
      (a, b) => a.row - b.row || a.col - b.col,
    );

    for (const targetCoord of sortedTargets) {
      const targetTile = getHex(state.hexes, targetCoord.col, targetCoord.row);
      if (targetTile === undefined || !isPassableTerrain(targetTile.terrain)) continue;

      const eligibleIds: string[] = [];
      for (const corps of state.corps) {
        if (corps.side !== 'axis') continue;
        if (corps.posture === 'hold' || corps.posture === 'refit') continue;
        for (const div of corps.divisions) {
          if (!isActiveDivision(div) || div.hasAttacked) continue;
          if (div.supplyStatus === 'out_of_supply') continue;
          if (state.axisInternal.panzerSurpriseLockTurns > 0 && isArmoredClass(div.type)) {
            continue;
          }
          if (hexDistance(div, targetCoord) === 1) {
            eligibleIds.push(div.id);
          }
        }
      }

      if (eligibleIds.length === 0) continue;
      eligibleIds.sort();

      const validation = validateAttackOrder(state, eligibleIds, targetCoord);
      if (!validation.ok) continue;

      const preview = previewCombatOdds(state, eligibleIds, targetCoord);
      const defenders = getActiveDivisionsAt(state, targetCoord, 'allies');
      const hasWeakAllied = defenders.some(
        (d) => d.supplyStatus === 'low_fuel' || d.supplyStatus === 'out_of_supply',
      );

      const threshold = hasWeakAllied ? 1.2 : standardThreshold;
      if (preview.expectedOdds < threshold) continue;

      let priority = Math.min(60, preview.expectedOdds * 15);
      if (hasWeakAllied) {
        priority += 100;
      }
      if (
        doctrine === 'winter_counterstroke' &&
        (coordsEqual(targetCoord, BASTOGNE_HEX) || hexDistance(targetCoord, ARDENNES_HEX) <= 2)
      ) {
        priority += 60;
      }
      if (targetTile.vpValue > 0 || isScheldtEstuaryHex(targetCoord)) {
        priority += 40;
      }
      if (eligibleIds.length >= 2) {
        priority += 10;
      }

      candidates.push({
        targetCoord,
        attackerIds: eligibleIds,
        expectedOdds: preview.expectedOdds,
        priority,
      });
    }

    if (candidates.length === 0) break;

    candidates.sort(
      (a, b) =>
        b.priority - a.priority ||
        b.expectedOdds - a.expectedOdds ||
        a.targetCoord.row - b.targetCoord.row ||
        a.targetCoord.col - b.targetCoord.col,
    );

    const best = candidates[0];
    if (best === undefined) break;

    const finalCheck = validateAttackOrder(state, best.attackerIds, best.targetCoord);
    if (!finalCheck.ok) break;

    const result = resolveCombat(state, best.attackerIds, best.targetCoord, rng);
    events.push(...result.events);
    syncPortStatusesAfterAxisAction(state);
    state.axisInternal.fuelPool = clampInt(state.axisInternal.fuelPool - 3, 0, 100);
    executed += 1;
  }
}

// ---------------------------------------------------------------------------
// 5. Primary OB West AI Runner (`runObWestAi`)
// ---------------------------------------------------------------------------

/**
 * Full Milestone 4 OB West AI Runner (`AxisAiRunner`):
 * 1. Evaluates the 4-state Doctrine State Machine (`mobile_delay` / `westwall_defense` /
 *    `winter_counterstroke` / `collapse`).
 * 2. Triggers one-time Operation Bodenplatte during `winter_counterstroke` if readiness >= 70.
 * 3. Plans Corps-first sector anchors (Rhone withdrawal, Scheldt priority, Ardennes massing,
 *    Ruhr/Cologne screen) and assigns doctrine-aware postures.
 * 4. Executes legal Corps HQ movement and refreshes 3-hex command radius.
 * 5. Executes legal per-division movement scored via all 6 Doc 05 utility weights.
 * 6. Refines defensive dig-in postures and deploys Luftwaffe shield on highest-priority Corps.
 * 7. Executes legal, coordinated multi-division counterattacks (respecting Panzer lock,
 *    Strict Blackout `g2SurpriseDelay`, Open Briefing `earlyAssaultAlert`, and `obWestExploitBonus`).
 * 8. Consumes & resets `obWestExploitBonus`, decrements Axis locks, applies modest weekly
 *    recovery, and syncs ports + command radius.
 */
export const runObWestAi: AxisAiRunner = (
  state: CampaignState,
  rng: RngLike,
  _dataPack?: CampaignDataPack,
): GameEvent[] => {
  const events: GameEvent[] = [];

  // 1. Evaluate 4-state Theater Doctrine transition
  const previousDoctrine = state.axisInternal.doctrine;
  const doctrine = evaluateObWestDoctrine(state);
  if (doctrine !== previousDoctrine) {
    state.axisInternal.doctrine = doctrine;
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'AXIS_DOCTRINE_CHANGED',
      payload: { from: previousDoctrine, to: doctrine },
    });
    const doctrineLabel =
      doctrine === 'winter_counterstroke'
        ? 'Winter Counterstroke'
        : doctrine === 'westwall_defense'
          ? 'Westwall Defense'
          : doctrine === 'collapse'
            ? 'Rhine-Ruhr Screening Defense'
            : 'Mobile Delay';
    state.battleLog.push(`G-2 intelligence indicates OB West has shifted to ${doctrineLabel} posture.`);
  }

  // 2. One-time Operation Bodenplatte surge (before shield spends readiness)
  const bodenplatte = tryTriggerBodenplatte(state);
  events.push(...bodenplatte.events);

  // 3. Corps-first anchor planning & initial movement-capable postures
  const anchors = planObWestCorpsAnchors(state, doctrine);
  const axisCorps = state.corps
    .filter((c) => c.side === 'axis')
    .sort((a, b) => a.id.localeCompare(b.id));
  const scheldtCorpsId = pickScheldtGarrisonCorpsId(axisCorps);

  const initialCtx = buildScoringContext(state);
  for (const corps of axisCorps) {
    const anchor = anchors[corps.id] ?? { col: corps.col, row: corps.row };
    corps.posture = chooseInitialCorpsPosture(
      state,
      corps,
      anchor,
      doctrine,
      scheldtCorpsId,
      initialCtx.activeAlliedDivs,
    );
  }

  // 4. Legal Corps HQ movement & command-radius refresh
  for (const corps of axisCorps) {
    const anchor = anchors[corps.id];
    if (anchor === undefined) continue;
    moveAxisCorpsHQ(state, corps, anchor, doctrine, events);
  }
  refreshCommandRadius(state);

  // 5. Legal per-division movement via Doc 05 utility scoring
  let moveCtx = buildScoringContext(state);
  for (const corps of axisCorps) {
    const anchor = anchors[corps.id] ?? { col: corps.col, row: corps.row };
    const sortedDivs = [...corps.divisions].sort((a, b) => a.id.localeCompare(b.id));
    for (const div of sortedDivs) {
      const moved = moveAxisDivision(state, corps, div, anchor, doctrine, moveCtx, events);
      if (moved) {
        moveCtx = buildScoringContext(state);
      }
    }
  }
  refreshCommandRadius(state);

  // 6. Post-movement dig-in refinement & Luftwaffe shield deployment
  for (const corps of axisCorps) {
    const anchor = anchors[corps.id] ?? { col: corps.col, row: corps.row };
    refinePostMoveCorpsPosture(state, corps, anchor, doctrine, scheldtCorpsId);
  }
  deployLuftwaffeShield(state, doctrine, events);

  // 7. Legal, coordinated Corps counterattacks
  executeCoordinatedCounterattacks(state, doctrine, rng, events);

  // 8. Consume & reset OB West exploit window, decrement Axis locks, modest weekly recovery
  state.hiddenRelationships.obWestExploitBonus = 0;
  state.axisInternal.panzerSurpriseLockTurns = Math.max(
    0,
    state.axisInternal.panzerSurpriseLockTurns - 1,
  );
  state.axisInternal.readinessBonusTurns = Math.max(
    0,
    state.axisInternal.readinessBonusTurns - 1,
  );

  if (state.axisInternal.doctrine !== 'collapse') {
    state.axisInternal.fuelPool = clampInt(state.axisInternal.fuelPool + 2, 0, 100);
  }
  if (!state.axisInternal.bodenplatteTriggered) {
    state.axisInternal.luftwaffeReadiness = clampInt(
      state.axisInternal.luftwaffeReadiness + 3,
      0,
      100,
    );
  }

  syncPortStatusesAfterAxisAction(state);
  refreshCommandRadius(state);
  return events;
};

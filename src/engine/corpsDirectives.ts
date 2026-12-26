// Layer 3 — Pure, DOM-free & Deterministic Corps Directive Planner (V2 #3 + #7).
// Computes personality- and posture-aware per-division Blue (movement) and Red (attack)
// preview arrows for Allied Corps with assigned objectives, AND suggests smart targets
// for the "EXPLOIT" directive.
//
// Shared by MapViewport (live arrow preview during Phase 2) and turnLoop.ts (execution on Turn End)
// so plotted arrows match actual Corps Commander execution.

import type { CampaignState, Corps, HexCoord, PublicCampaignView } from './types.ts';
import {
  findShortestPath,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getEffectiveDivisionMP,
  getNeighbors,
  getReachableHexes,
  hexDistance,
  hexKey,
  isActiveDivision,
  isArmoredClass,
  isPassableTerrain,
} from './hexMath.ts';
import { previewCombatOdds, validateAttackOrder } from './combat.ts';

export type PlottedArrowKind = 'move' | 'attack';

export interface CorpsDivisionArrow {
  readonly corpsId: string;
  readonly divisionId: string;
  readonly divisionName: string;
  readonly kind: PlottedArrowKind;
  readonly from: HexCoord;
  readonly to: HexCoord;
}

export interface CorpsDirectiveSummary {
  readonly corpsId: string;
  readonly target?: HexCoord;
  readonly moveCount: number;
  readonly attackCount: number;
  readonly arrows: readonly CorpsDivisionArrow[];
}

/**
 * Returns the minimum odds ratio a Corps Commander will willingly assault at based on
 * Corps posture and commander personality (aggressive vs. methodical).
 */
export function getCorpsAssaultOddsThreshold(corps: Corps): number {
  const nameLower = `${corps.commanderName} ${corps.name}`.toLowerCase();
  const isAggressiveCommander =
    nameLower.includes('collins') ||
    nameLower.includes('walker') ||
    nameLower.includes('eddy') ||
    nameLower.includes('patton') ||
    nameLower.includes('horrocks') ||
    nameLower.includes('harmon');
  const isCautiousCommander =
    nameLower.includes('dempsey') ||
    nameLower.includes('crocker') ||
    nameLower.includes('crerar') ||
    nameLower.includes('o\'connor');

  let threshold = 1.35;
  if (corps.posture === 'assault') threshold -= 0.35;
  if (isAggressiveCommander) threshold -= 0.25;
  if (isCautiousCommander) threshold += 0.35;

  return Math.max(0.85, Math.min(2.2, threshold));
}

function hasAxisTargetAt(state: CampaignState | PublicCampaignView, coord: HexCoord): boolean {
  return (
    getActiveDivisionsAt(state, coord, 'axis').length > 0 ||
    getCorpsHQsAt(state, coord, 'axis').length > 0
  );
}

/**
 * Plans the exact per-division Blue (movement) and Red (attack) arrows for one Allied Corps
 * given its current `standingOrder` & `standingOrderTarget`.
 */
export function planCorpsDivisionArrows(
  state: CampaignState,
  corps: Corps,
  mpPenalty = 0,
): CorpsDirectiveSummary {
  if (
    corps.side !== 'allies' ||
    corps.standingOrder !== 'advance_to_hex' ||
    corps.standingOrderTarget === undefined
  ) {
    return {
      corpsId: corps.id,
      moveCount: 0,
      attackCount: 0,
      arrows: [],
    };
  }

  const target = corps.standingOrderTarget;
  const canAssault = corps.posture !== 'hold' && corps.posture !== 'refit';
  const oddsThreshold = getCorpsAssaultOddsThreshold(corps);
  const sortedDivs = [...corps.divisions].sort((a, b) => a.id.localeCompare(b.id));

  const arrows: CorpsDivisionArrow[] = [];
  let moveCount = 0;
  let attackCount = 0;

  for (const div of sortedDivs) {
    if (!isActiveDivision(div)) continue;
    if (div.hasMoved || div.hasAttacked) continue;

    // 1. Check if division is already adjacent to an enemy hex on/toward the objective -> RED attack arrow
    if (canAssault) {
      const curDist = hexDistance(div, target);
      const adjacentEnemyCandidates: Array<{ coord: HexCoord; distToTarget: number; ratio: number }> = [];

      for (const { coord } of getNeighbors(div)) {
        if (!hasAxisTargetAt(state, coord)) continue;
        const distToTarget = hexDistance(coord, target);
        // Only attack enemy hexes that are the objective itself or lie along the approach
        if (distToTarget > curDist) continue;
        const check = validateAttackOrder(state, [div.id], coord);
        if (!check.ok) continue;
        const odds = previewCombatOdds(state, [div.id], coord);
        if (
          odds.expectedOdds >= oddsThreshold ||
          (coord.col === target.col && coord.row === target.row && odds.expectedOdds >= 0.85)
        ) {
          adjacentEnemyCandidates.push({ coord, distToTarget, ratio: odds.expectedOdds });
        }
      }

      if (adjacentEnemyCandidates.length > 0) {
        adjacentEnemyCandidates.sort(
          (a, b) =>
            a.distToTarget - b.distToTarget ||
            b.ratio - a.ratio ||
            a.coord.row - b.coord.row ||
            a.coord.col - b.coord.col,
        );
        const bestAtk = adjacentEnemyCandidates[0];
        if (bestAtk !== undefined) {
          arrows.push({
            corpsId: corps.id,
            divisionId: div.id,
            divisionName: div.name,
            kind: 'attack',
            from: { col: div.col, row: div.row },
            to: bestAtk.coord,
          });
          attackCount += 1;
          continue;
        }
      }
    }

    // 2. Otherwise plan a BLUE movement arrow advancing toward the Corps objective
    if (div.col === target.col && div.row === target.row) continue;

    const baseMp = getEffectiveDivisionMP(state, div, corps);
    const remainingMp = Math.max(0, baseMp - div.mpSpent - mpPenalty);
    if (remainingMp <= 0) continue;

    const reachable = getReachableHexes(state, div, corps, remainingMp);
    if (reachable.size === 0) continue;

    const moveClass = isArmoredClass(div.type) ? 'arm' : 'inf';
    const fullPath = findShortestPath(state, div, target, 'allies', moveClass);

    let chosenDest: HexCoord | undefined;
    if (fullPath !== null) {
      for (let i = fullPath.path.length - 1; i >= 1; i -= 1) {
        const stepCoord = fullPath.path[i];
        if (stepCoord === undefined) continue;
        const match = reachable.get(hexKey(stepCoord.col, stepCoord.row));
        if (match !== undefined) {
          chosenDest = match.coord;
          break;
        }
      }
    }

    if (chosenDest === undefined) {
      const curDist = hexDistance(div, target);
      const closer = [...reachable.values()]
        .filter((entry) => hexDistance(entry.coord, target) < curDist)
        .sort(
          (a, b) =>
            hexDistance(a.coord, target) - hexDistance(b.coord, target) ||
            a.cost - b.cost ||
            a.coord.row - b.coord.row ||
            a.coord.col - b.coord.col,
        );
      chosenDest = closer[0]?.coord;
    }

    if (chosenDest !== undefined) {
      arrows.push({
        corpsId: corps.id,
        divisionId: div.id,
        divisionName: div.name,
        kind: 'move',
        from: { col: div.col, row: div.row },
        to: chosenDest,
      });
      moveCount += 1;
    }
  }

  return {
    corpsId: corps.id,
    target,
    moveCount,
    attackCount,
    arrows,
  };
}

/**
 * Computes all per-division Blue & Red preview arrows across every Allied Corps on the map.
 */
export function computeAllCorpsDirectiveArrows(
  state: CampaignState,
): readonly CorpsDivisionArrow[] {
  const result: CorpsDivisionArrow[] = [];
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    const summary = planCorpsDivisionArrows(state, corps);
    result.push(...summary.arrows);
  }
  return result;
}

/**
 * Picks a smart forward objective hex for a Corps when the player taps "EXPLOIT"
 * (nearest uncaptured VP city or Axis-held hex east/ahead of the Corps).
 */
export function pickExploitObjectiveForCorps(
  state: CampaignState,
  corps: Corps,
): HexCoord | null {
  const origin: HexCoord = { col: corps.col, row: corps.row };

  // Prefer nearest enemy-owned VP city within 12 hexes
  const vpCandidates: Array<{ coord: HexCoord; dist: number; vp: number }> = [];
  for (const hex of state.hexes) {
    if (hex.owner === 'allies' || !isPassableTerrain(hex.terrain)) continue;
    if (hex.vpValue > 0) {
      const dist = hexDistance(origin, hex);
      vpCandidates.push({ coord: { col: hex.col, row: hex.row }, dist, vp: hex.vpValue });
    }
  }
  vpCandidates.sort((a, b) => a.dist - b.dist || b.vp - a.vp);
  if (vpCandidates[0] !== undefined) {
    return vpCandidates[0].coord;
  }

  // Fallback: nearest passable Axis hex
  let bestHex: HexCoord | null = null;
  let bestDist = Infinity;
  for (const hex of state.hexes) {
    if (hex.owner === 'allies' || !isPassableTerrain(hex.terrain)) continue;
    const dist = hexDistance(origin, hex);
    if (dist < bestDist) {
      bestDist = dist;
      bestHex = { col: hex.col, row: hex.row };
    }
  }
  return bestHex;
}

/**
 * Counts how many Allied Corps currently have an active non-manual directive plotted.
 */
export function countActiveCorpsDirectives(
  view: Pick<PublicCampaignView, 'corps'>,
): number {
  return view.corps.filter((c) => c.side === 'allies' && c.standingOrder !== 'manual').length;
}

// Layer 3 — 3-Bucket Allied Air, AI Luftwaffe Hooks, Living HQ Policies, Commander's Flight,
// SHAEF Press Posture, Hidden Command Relationships/Corps AI & All 14 Reactive Dispatches.
// Mutually independent from ./combat.ts. Imports ONLY ./types.ts, ./hexMath.ts,
// and ../data/staffRoster.ts (strictly DOM-free, Node-builtin-free & deterministic).

import {
  ANTWERP_HEX,
  PARIS_HEX,
  WEATHER_AIR_SCALE,
} from './types.ts';
import type {
  AlliedArmyGroupId,
  CampaignState,
  CommandStakeholderId,
  CommanderVisitTarget,
  Corps,
  DispatchId,
  DispatchMessage,
  DispatchPriority,
  DispatchReplyOption,
  Division,
  GameEvent,
  HexCoord,
  PressPosture,
  RequisitionId,
  RngLike,
  ShippingMix,
  StrategicAirMission,
  StrategicAirMissionType,
} from './types.ts';
import {
  canAddDivisionToCorps,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getHex,
  getNeighbors,
  hexDistance,
  hexKey,
  isActiveDivision,
  isInBounds,
  isPassableTerrain,
} from './hexMath.ts';
import { resolveStaffModifiers } from '../data/staffRoster.ts';

// ---------------------------------------------------------------------------
// Public Types & Frozen Constants
// ---------------------------------------------------------------------------

export interface ActionResult {
  readonly ok: boolean;
  readonly events: readonly GameEvent[];
  readonly error?: string;
}

export interface ShippingMixValidation {
  readonly valid: boolean;
  readonly error?: string;
}

export interface RequisitionDef {
  readonly id: RequisitionId;
  readonly name: string;
  readonly progressPerTurn: number;
  readonly rushProgressPerTurn?: number;
  readonly minTurn: number;
  readonly repeatable: boolean;
  readonly fuelInflowPenalty: number;
  readonly rpInflowPenalty: number;
}

export const REQUISITION_CATALOG: Readonly<Record<RequisitionId, RequisitionDef>> = Object.freeze({
  rhino_cutters: Object.freeze({
    id: 'rhino_cutters',
    name: 'Culin Hedgerow ("Rhino") Cutters',
    progressPerTurn: 34,
    minTurn: 1,
    repeatable: false,
    fuelInflowPenalty: 0.1,
    rpInflowPenalty: 0,
  }),
  firefly_76mm: Object.freeze({
    id: 'firefly_76mm',
    name: '76mm / Sherman Firefly Allocation',
    progressPerTurn: 20,
    minTurn: 1,
    repeatable: false,
    fuelInflowPenalty: 0,
    rpInflowPenalty: 0.1,
  }),
  artillery_reserve: Object.freeze({
    id: 'artillery_reserve',
    name: 'Artillery Shell Reserve',
    progressPerTurn: 25,
    minTurn: 1,
    repeatable: true,
    fuelInflowPenalty: 0,
    rpInflowPenalty: 0,
  }),
  bailey_bridges: Object.freeze({
    id: 'bailey_bridges',
    name: 'Bailey Bridge & Engineer Kits',
    progressPerTurn: 25,
    minTurn: 1,
    repeatable: false,
    fuelInflowPenalty: 0.1,
    rpInflowPenalty: 0,
  }),
  m26_pershing: Object.freeze({
    id: 'm26_pershing',
    name: 'Early M26 Pershing Field Batch',
    progressPerTurn: 17,
    rushProgressPerTurn: 34,
    minTurn: 22,
    repeatable: false,
    fuelInflowPenalty: 0,
    rpInflowPenalty: 0,
  }),
});

export interface TrustAdjustmentContext {
  readonly reason?: 'fuel_starvation' | 'casualty' | 'general';
}

export interface CorpsCommandAiOptions {
  readonly overrideCorpsIds?: readonly string[];
  readonly territorialYieldCorpsIds?: readonly string[];
}

export interface CorpsCommandAiReport {
  readonly corpsId: string;
  readonly stakeholder: CommandStakeholderId;
  readonly executionDelayHours: number;
  readonly standingOrderMpPenalty: number;
  readonly cpArbitrationSurcharge: number;
  readonly fuelAllocationDrift: number;
  readonly tacticalTempoModifier: number;
  readonly politicalBypassTriggered: boolean;
  readonly cohesionShock: number;
  readonly obWestExploitAdded: number;
}

export interface CorpsCommandAiResult {
  readonly reports: readonly CorpsCommandAiReport[];
  readonly fuelAllocationDrifts: Readonly<Record<string, number>>;
  readonly totalObWestExploitBonus: number;
  readonly events: readonly GameEvent[];
}

export interface CommanderVisitOptions {
  readonly bypassWeatherDelay?: boolean;
}

export interface BodenplatteTriggerResult {
  readonly triggered: boolean;
  readonly events: readonly GameEvent[];
}

export interface EvaluateDispatchesResult {
  readonly dispatches: readonly DispatchMessage[];
  readonly events: readonly GameEvent[];
}

export const DISPATCH_CANONICAL_ORDER: readonly DispatchId[] = Object.freeze([
  'monty_fuel_low',
  'patton_fuel_low',
  'bradley_transfer',
  'air_barons_protest',
  'washington_slow',
  'de_gaulle_paris',
  'shell_ration',
  'winter_alert',
  'infantry_shortage',
  'mulberry_storm',
  'ultra_panzer_buildup',
  'bodenplatte_strike',
  'westwall_alert',
  'final_push_berlin',
] as const);

const PRIORITY_RANK: Readonly<Record<DispatchPriority, number>> = Object.freeze({
  FLASH: 3,
  URGENT: 2,
  ROUTINE: 1,
});

const MAJOR_FIELD_COMMANDERS: readonly ('montgomery' | 'bradley' | 'patton' | 'devers')[] =
  Object.freeze(['montgomery', 'bradley', 'patton', 'devers'] as const);

const VALID_ALLIED_AGS: readonly AlliedArmyGroupId[] = Object.freeze([
  'ag_12us',
  'ag_21uk',
  'ag_6us',
] as const);

const VALID_PRESS_POSTURES: readonly PressPosture[] = Object.freeze([
  'open',
  'blackout',
  'spotlight_monty',
  'spotlight_patton',
] as const);

// ---------------------------------------------------------------------------
// Internal Pure Helpers
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}

function getBomberAutonomyMinimum(state: CampaignState): number {
  return state.bomberAutonomyLockTurns > 0 ? Math.min(2, state.airWingsTotal) : 0;
}

function sumAttachedAirWings(state: CampaignState): number {
  let total = 0;
  for (const corps of state.corps) {
    if (corps.side === 'allies') {
      total += corps.attachedAirWings;
    }
  }
  return total;
}

function sumMissionAirWings(state: CampaignState): number {
  let total = 0;
  for (const mission of state.activeAirMissions) {
    total += mission.wingsCommitted;
  }
  return total;
}

function computeAlliedVP(state: CampaignState): number {
  let vp = 0;
  for (const tile of state.hexes) {
    if (tile.owner === 'allies' && tile.vpValue > 0) {
      vp += tile.vpValue;
    }
  }
  return vp;
}

function findDivisionAndCorps(
  state: CampaignState,
  divisionId: string,
): { readonly division: Division; readonly corps: Corps } | null {
  for (const corps of state.corps) {
    for (const division of corps.divisions) {
      if (division.id === divisionId) {
        return { division, corps };
      }
    }
  }
  return null;
}

function isRoadLinkedWithinHops(
  state: Pick<CampaignState, 'hexes' | 'corps'>,
  targetCoord: HexCoord,
  maxHops: number,
): boolean {
  const targetKey = hexKey(targetCoord.col, targetCoord.row);
  const visited = new Set<string>();
  const queue: Array<{ readonly coord: HexCoord; readonly depth: number }> = [];

  for (const tile of state.hexes) {
    if (
      tile.owner === 'allies' &&
      tile.portCapacity > 0 &&
      tile.portActive &&
      isPassableTerrain(tile.terrain)
    ) {
      const k = hexKey(tile.col, tile.row);
      if (k === targetKey) {
        return true;
      }
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ coord: { col: tile.col, row: tile.row }, depth: 0 });
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) break;
    if (current.depth >= maxHops) continue;

    for (const { coord: nextCoord } of getNeighbors(current.coord)) {
      const nextKey = hexKey(nextCoord.col, nextCoord.row);
      if (visited.has(nextKey)) continue;

      const tile = getHex(state.hexes, nextCoord.col, nextCoord.row);
      if (tile === undefined || !isPassableTerrain(tile.terrain)) continue;
      if (tile.owner !== 'allies') continue;
      if (
        getActiveDivisionsAt(state as CampaignState, nextCoord, 'axis').length > 0 ||
        getCorpsHQsAt(state as CampaignState, nextCoord, 'axis').length > 0
      ) {
        continue;
      }

      if (nextKey === targetKey && (current.depth === 0 || tile.hasRoad)) {
        return true;
      }
      if (!tile.hasRoad) continue;

      visited.add(nextKey);
      queue.push({ coord: nextCoord, depth: current.depth + 1 });
    }
  }

  return false;
}

function findArmyGroupVisitCoord(
  state: Pick<CampaignState, 'corps' | 'armyGroupHqs'>,
  commander: 'montgomery' | 'bradley' | 'patton' | 'devers',
): HexCoord | null {
  // Prefer physical Army Group HQ location on the map when present and active
  if (commander !== 'patton' && state.armyGroupHqs !== undefined) {
    const physicalHq = state.armyGroupHqs.find(
      (hq) => hq.commander === commander && hq.active,
    );
    if (physicalHq !== undefined) {
      return { col: physicalHq.col, row: physicalHq.row };
    }
  }

  const matchingCorps = state.corps
    .filter((c) => {
      if (c.side !== 'allies') return false;
      if (commander === 'montgomery') return c.armyGroup === 'ag_21uk';
      if (commander === 'patton') return c.army === '3rd_us';
      if (commander === 'devers') return c.armyGroup === 'ag_6us';
      return c.armyGroup === 'ag_12us' && c.army !== '3rd_us';
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  if (matchingCorps.length > 0) {
    const first = matchingCorps[0];
    if (first !== undefined) {
      return { col: first.col, row: first.row };
    }
  }

  // Fallback for Bradley/Patton if only generic ag_12us Corps exist
  if (commander === 'bradley' || commander === 'patton') {
    const ag12 = state.corps
      .filter((c) => c.side === 'allies' && c.armyGroup === 'ag_12us')
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (ag12 !== undefined) {
      return { col: ag12.col, row: ag12.row };
    }
  }

  return null;
}

export interface CommanderVisitCostInfo {
  readonly fuelCost: number;
  readonly distanceHexes: number;
  readonly coord: HexCoord | null;
  readonly weatherDelayed: boolean;
}

export function getDistanceToNearestActiveAlliedPort(
  state: Pick<CampaignState, 'hexes'>,
  coord: HexCoord,
): number {
  let minDist = Infinity;
  for (const tile of state.hexes) {
    if (
      tile.owner === 'allies' &&
      tile.portCapacity > 0 &&
      tile.portActive &&
      isPassableTerrain(tile.terrain)
    ) {
      const dist = hexDistance(coord, tile);
      if (dist < minDist) {
        minDist = dist;
      }
    }
  }
  return Number.isFinite(minDist) ? minDist : 0;
}

export function computeVisitFuelCostFromDistance(distanceHexes: number): number {
  if (distanceHexes <= 3) return 2;
  if (distanceHexes <= 7) return 4;
  if (distanceHexes <= 12) return 6;
  return 8;
}

/**
 * Computes physical map coordinates, distance from nearest active Allied port,
 * fuel cost, and bad-weather delay status for a Commander's Flight destination.
 */
export function getCommanderVisitCost(
  state: Pick<CampaignState, 'hexes' | 'corps' | 'armyGroupHqs' | 'weather'>,
  target: CommanderVisitTarget,
): CommanderVisitCostInfo {
  if (target.kind === 'rear_hq') {
    return {
      fuelCost: 1,
      distanceHexes: 0,
      coord: null,
      weatherDelayed: false,
    };
  }

  let coord: HexCoord | null = null;
  if (target.kind === 'frontline_corps') {
    const corps = state.corps.find((c) => c.id === target.corpsId && c.side === 'allies');
    if (corps !== undefined) {
      coord = { col: corps.col, row: corps.row };
    }
  } else {
    coord = findArmyGroupVisitCoord(state, target.commander);
  }

  if (coord === null) {
    return {
      fuelCost: 2,
      distanceHexes: 0,
      coord: null,
      weatherDelayed: false,
    };
  }

  const distanceHexes = getDistanceToNearestActiveAlliedPort(state, coord);
  const fuelCost = computeVisitFuelCostFromDistance(distanceHexes);
  const weatherDelayed =
    (state.weather === 'overcast' || state.weather === 'snow_freeze') &&
    !isRoadLinkedWithinHops(state, coord, 6);

  return {
    fuelCost,
    distanceHexes,
    coord,
    weatherDelayed,
  };
}

function senderNameForArmyGroupCommander(
  commander: 'montgomery' | 'bradley' | 'patton' | 'devers',
): string {
  if (commander === 'montgomery') return 'GEN. MONTGOMERY';
  if (commander === 'patton') return 'GEN. PATTON';
  if (commander === 'bradley') return 'GEN. BRADLEY';
  return 'GEN. DEVERS';
}

// ---------------------------------------------------------------------------
// 1. Hidden Command Relationships, Stakeholder Mapping & Diegetic Climate Cues
// ---------------------------------------------------------------------------

/**
 * Maps an Allied Corps to its canonical hidden CommandStakeholderId.
 * Returns null for Axis Corps.
 */
export function getCorpsStakeholder(
  corps: Pick<Corps, 'side' | 'armyGroup' | 'army' | 'nationality'>,
): CommandStakeholderId | null {
  if (corps.side !== 'allies') {
    return null;
  }
  if (corps.armyGroup === 'ag_21uk') {
    return 'montgomery';
  }
  if (corps.armyGroup === 'ag_6us') {
    if (corps.army === '1st_fr' || corps.nationality === 'FR') {
      return 'de_lattre';
    }
    return 'devers';
  }
  if (corps.armyGroup === 'ag_12us') {
    if (corps.army === '3rd_us') {
      return 'patton';
    }
    return 'bradley';
  }
  return null;
}

/**
 * Adjusts a stakeholder's strictly internal `trustLevel` (clamped 0..100).
 * Applies CoS `cos_hard_charging` 2x Montgomery decay on fuel starvation / refusal
 * and Open Briefing casualty trust cushioning for Washington.
 */
export function adjustStakeholderTrust(
  state: CampaignState,
  stakeholder: CommandStakeholderId,
  delta: number,
  context?: TrustAdjustmentContext,
): number {
  const relationship = state.hiddenRelationships.commanders[stakeholder];
  let effectiveDelta = delta;

  if (
    stakeholder === 'montgomery' &&
    delta < 0 &&
    context?.reason === 'fuel_starvation'
  ) {
    const staffMods = resolveStaffModifiers(state.staff);
    effectiveDelta = Math.round(delta * staffMods.montyStarvedDecayMult);
  } else if (
    stakeholder === 'washington' &&
    delta < 0 &&
    context?.reason === 'casualty' &&
    state.hqPolicies.pressPosture === 'open'
  ) {
    effectiveDelta = Math.trunc(delta / 2);
  }

  relationship.trustLevel = clampInt(relationship.trustLevel + effectiveDelta, 0, 100);
  return relationship.trustLevel;
}

/**
 * Executes all 6 seeded stochastic Corps Command AI modifiers strictly via `rng`:
 * 1. Order Execution Delay (0..24h low friction | 6..72h high friction; >=48h -> -1 MP)
 * 2. CP Arbitration Override Variance (0..1 low | 1..4 high friction >= 75)
 * 3. Supply & Fuel Allocation Drift (-10%..+5% compliant | -25%..+15% friction >= 70)
 * 4. Tactical Tempo / Aggression Drift (-15%..+10% strained | -5%..+20% high trust)
 * 5. Political Bypass & Cohesion Check (politicalLoyalty < 65 + override -> -2..-8 cohesion)
 * 6. OB West AI Exploitable Window (+5%..+20%, clamped <= 0.20)
 */
export function runCorpsCommandAiChecks(
  state: CampaignState,
  rng: RngLike,
  options?: CorpsCommandAiOptions,
): CorpsCommandAiResult {
  const reports: CorpsCommandAiReport[] = [];
  const fuelAllocationDrifts: Record<string, number> = {};
  const events: GameEvent[] = [];

  const alliedCorps = state.corps
    .filter((c) => c.side === 'allies')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const corps of alliedCorps) {
    const stakeholder = getCorpsStakeholder(corps);
    if (stakeholder === null) continue;

    const rel = state.hiddenRelationships.commanders[stakeholder];

    // 1. Order Execution Delay
    const lowDelayFriction = rel.personalFriction < 70 && rel.trustLevel >= 50;
    const executionDelayHours = lowDelayFriction ? rng.nextInt(0, 24) : rng.nextInt(6, 72);
    state.hiddenRelationships.corpsExecutionDelayHours[corps.id] = executionDelayHours;
    const standingOrderMpPenalty = executionDelayHours >= 48 ? 1 : 0;

    if (executionDelayHours >= 48) {
      state.battleLog.push(
        `${corps.name} headquarters reports awaiting recon and methodical buildup before advancing.`,
      );
    }

    // 2. CP Arbitration Override Variance
    const cpArbitrationSurcharge =
      rel.personalFriction < 75 ? rng.nextInt(0, 1) : rng.nextInt(1, 4);

    // 3. Supply & Fuel Allocation Drift
    const compliantSupply = rel.personalFriction < 70 && rel.politicalLoyalty >= 65;
    const fuelAllocationDrift = compliantSupply
      ? rng.range(-0.1, 0.05)
      : rng.range(-0.25, 0.15);
    fuelAllocationDrifts[corps.id] = fuelAllocationDrift;

    // 4. Tactical Tempo / Aggression Drift
    let tempoDrift: number;
    if (rel.trustLevel < 50 || rel.personalFriction >= 70) {
      tempoDrift = rng.range(-0.15, 0.1);
    } else if (rel.trustLevel >= 70 && rel.personalFriction < 70) {
      tempoDrift = rng.range(-0.05, 0.2);
    } else {
      tempoDrift = rng.range(-0.05, 0.05);
    }
    const tacticalTempoModifier = clamp(1 + tempoDrift, 0.85, 1.2);
    state.hiddenRelationships.corpsTempoModifiers[corps.id] = tacticalTempoModifier;

    // 5. Political Bypass & Cohesion Check
    const isAggressiveCommander =
      stakeholder === 'patton' || stakeholder === 'montgomery' || stakeholder === 'de_lattre';
    const isHoldOverride = corps.posture === 'hold' && isAggressiveCommander;
    const isCrossNationalOverride = corps.crossNationalTransferTurns > 0;
    const isExplicitOverride = Boolean(options?.overrideCorpsIds?.includes(corps.id));
    const isTerritorialYield = Boolean(options?.territorialYieldCorpsIds?.includes(corps.id));
    const hasOverride =
      isHoldOverride || isCrossNationalOverride || isExplicitOverride || isTerritorialYield;

    let politicalBypassTriggered = false;
    let cohesionShock = 0;

    if (rel.politicalLoyalty < 65 && hasOverride) {
      let triggerProb = 0.05 + ((65 - rel.politicalLoyalty) / 65) * 0.3;
      if (corps.posture === 'hold' || isTerritorialYield) {
        triggerProb += 0.15;
      }
      triggerProb = clamp(triggerProb, 0, 0.95);

      if (rng.chance(triggerProb)) {
        politicalBypassTriggered = true;
        cohesionShock = rng.nextInt(2, 8);
        state.hiddenRelationships.coalitionCohesion = clampInt(
          state.hiddenRelationships.coalitionCohesion - cohesionShock,
          0,
          100,
        );
        state.battleLog.push(
          `Liaison officers report back-channel diplomatic escalations following SHAEF directives to ${corps.name}.`,
        );
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'POLITICAL_BYPASS_ESCALATION',
          payload: {
            corpsId: corps.id,
            stakeholder,
          },
        });
      }
    }

    // 6. OB West AI Exploitable Window
    let obWestExploitAdded = 0;
    if (executionDelayHours >= 36 || fuelAllocationDrift < 0 || tempoDrift < 0) {
      obWestExploitAdded = rng.range(0.05, 0.2);
      state.hiddenRelationships.obWestExploitBonus = clamp(
        state.hiddenRelationships.obWestExploitBonus + obWestExploitAdded,
        0,
        0.2,
      );
    }

    reports.push({
      corpsId: corps.id,
      stakeholder,
      executionDelayHours,
      standingOrderMpPenalty,
      cpArbitrationSurcharge,
      fuelAllocationDrift,
      tacticalTempoModifier,
      politicalBypassTriggered,
      cohesionShock,
      obWestExploitAdded,
    });
  }

  return {
    reports,
    fuelAllocationDrifts,
    totalObWestExploitBonus: state.hiddenRelationships.obWestExploitBonus,
    events,
  };
}

/**
 * Produces strictly qualitative diegetic command-climate observations for the player.
 * Contains ZERO digits, ZERO numeric scores, and ZERO internal relationship field names.
 */
export function deriveCommandClimateCues(state: CampaignState): string[] {
  const { commanders, coalitionCohesion, corpsExecutionDelayHours } = state.hiddenRelationships;
  const cues: string[] = [];

  if (commanders.washington.trustLevel < 35) {
    cues.push('Washington cables reflect mounting impatience over theater momentum.');
  } else if (commanders.washington.trustLevel >= 75) {
    cues.push('Combined Chiefs cables convey steady confidence in SHAEF direction.');
  }

  if (commanders.montgomery.trustLevel < 45 || commanders.montgomery.personalFriction >= 85) {
    cues.push(
      'Northern Army Group dispatches carry clipped, formal reservations over logistics priority.',
    );
  } else if (commanders.montgomery.trustLevel >= 75) {
    cues.push('Northern Army Group reports brisk cooperation along the Channel flank.');
  }

  if (commanders.patton.trustLevel < 45) {
    cues.push('Third Army headquarters is openly chafing under operational restraints.');
  } else if (commanders.patton.trustLevel >= 80) {
    cues.push('Third Army staff reports keen readiness for rapid mobile exploitation.');
  }

  if (commanders.bradley.trustLevel < 55) {
    cues.push('Central Army Group staff expresses quiet unease over recent command arrangements.');
  } else if (commanders.bradley.trustLevel >= 85) {
    cues.push('Central Army Group liaison reports smooth, unhurried staff alignment.');
  }

  if (commanders.devers.trustLevel < 45 || commanders.de_lattre.trustLevel < 45) {
    cues.push('Southern Army Group liaison notes friction over supply and operational autonomy.');
  }

  if (commanders.airBarons.trustLevel < 45) {
    cues.push(
      'Allied Air Command warns that tactical diversions are straining strategic bomber morale.',
    );
  } else if (commanders.airBarons.trustLevel >= 75) {
    cues.push('Strategic air commanders express satisfaction with current theater bombing weight.');
  }

  if (coalitionCohesion < 50) {
    cues.push('Inter-Allied staff coordination shows visible coalition strain.');
  }

  const hasMarkedDelays = Object.values(corpsExecutionDelayHours).some((hours) => hours >= 48);
  if (hasMarkedDelays) {
    cues.push('Several forward headquarters cite methodical buildup and recon checks.');
  }

  if (cues.length === 0) {
    cues.push('SHAEF senior command climate remains steady and businesslike.');
  }

  return cues;
}

// ---------------------------------------------------------------------------
// 2. 3-Bucket Allied Air Model & AI Luftwaffe Hooks
// ---------------------------------------------------------------------------

/**
 * Computes weekly weather- and circumstance-scaled Allied Air Wings (minimum 1).
 */
export function computeWeeklyAirWings(state: CampaignState): number {
  const washTrust = state.hiddenRelationships.commanders.washington.trustLevel;
  const base = 10 + (washTrust > 70 ? 1 : washTrust < 30 ? -2 : 0);
  let scaled = base * WEATHER_AIR_SCALE[state.weather];

  if (state.flandersAirPenaltyTurns > 0) {
    scaled *= 0.5;
  }
  if (state.bodenplatteTurnsRemaining > 0) {
    scaled *= 0.6;
  }

  return Math.max(1, Math.floor(scaled));
}

/**
 * Recomputes Bucket 3 (Strategic Bombing) so the 3-bucket invariant holds:
 * sum(attached) + sum(activeAirMissions) + airStrategicBombingWings === airWingsTotal.
 */
export function recomputeStrategicBombingWings(state: CampaignState): number {
  const attached = sumAttachedAirWings(state);
  const missions = sumMissionAirWings(state);
  state.airStrategicBombingWings = Math.max(0, state.airWingsTotal - attached - missions);
  return state.airStrategicBombingWings;
}

/**
 * Deterministically trims excess tactical/strategic air allocations whenever the weekly
 * pool shrinks or Bomber Autonomy locks wings to Strategic Bombing.
 */
export function trimExcessAirAllocations(state: CampaignState): GameEvent[] {
  const minStrat = getBomberAutonomyMinimum(state);
  const maxAllowedNonStrat = Math.max(0, state.airWingsTotal - minStrat);
  let currentNonStrat = sumAttachedAirWings(state) + sumMissionAirWings(state);

  const trimmedCorpsIds: string[] = [];
  const trimmedMissionIds: string[] = [];

  if (currentNonStrat > maxAllowedNonStrat) {
    const alliedCorps = state.corps
      .filter((c) => c.side === 'allies' && c.attachedAirWings > 0)
      .sort((a, b) => b.id.localeCompare(a.id));

    let madeProgress = true;
    while (currentNonStrat > maxAllowedNonStrat && madeProgress) {
      madeProgress = false;
      for (const corps of alliedCorps) {
        if (currentNonStrat <= maxAllowedNonStrat) break;
        if (corps.attachedAirWings > 0) {
          corps.attachedAirWings -= 1;
          currentNonStrat -= 1;
          trimmedCorpsIds.push(corps.id);
          madeProgress = true;
        }
      }
    }

    while (currentNonStrat > maxAllowedNonStrat && state.activeAirMissions.length > 0) {
      const removed = state.activeAirMissions.pop();
      if (removed === undefined) break;
      currentNonStrat -= removed.wingsCommitted;
      trimmedMissionIds.push(removed.id);
    }
  }

  recomputeStrategicBombingWings(state);

  if (trimmedCorpsIds.length === 0 && trimmedMissionIds.length === 0) {
    return [];
  }

  return [
    {
      turn: state.turn,
      phase: state.phase,
      type: 'AIR_ALLOCATIONS_TRIMMED',
      payload: {
        airWingsTotal: state.airWingsTotal,
        airStrategicBombingWings: state.airStrategicBombingWings,
        trimmedCorpsIds,
        trimmedMissionIds,
      },
    },
  ];
}

/**
 * Bucket 1: Attaches 0..2 tactical CAS air wings to an Allied Corps while preserving
 * pool capacity and Bomber Autonomy lock.
 */
export function assignCorpsAirWings(
  state: CampaignState,
  corpsId: string,
  wings: 0 | 1 | 2,
): ActionResult {
  if (!Number.isInteger(wings) || wings < 0 || wings > 2) {
    return { ok: false, events: [], error: 'Corps air attachment must be 0, 1, or 2 wings' };
  }
  const corps = state.corps.find((c) => c.id === corpsId);
  if (corps === undefined || corps.side !== 'allies') {
    return { ok: false, events: [], error: `Allied Corps '${corpsId}' not found` };
  }

  recomputeStrategicBombingWings(state);
  const delta = wings - corps.attachedAirWings;
  const projectedStrat = state.airStrategicBombingWings - delta;
  const minStrat = getBomberAutonomyMinimum(state);

  if (projectedStrat < 0) {
    return { ok: false, events: [], error: 'Insufficient available Allied air wings' };
  }
  if (projectedStrat < minStrat) {
    return {
      ok: false,
      events: [],
      error: 'Bomber autonomy directive reserves minimum wings for strategic bombing',
    };
  }

  corps.attachedAirWings = wings;
  recomputeStrategicBombingWings(state);

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'AIR_ASSIGNED_TO_CORPS',
        payload: {
          corpsId: corps.id,
          wings,
          airStrategicBombingWings: state.airStrategicBombingWings,
        },
      },
    ],
  };
}

/**
 * Bucket 2: Commits 1..2 wings (strictly 1 for deep_recon) to a targeted strategic air mission
 * and applies its immediate operational map effects.
 */
export function assignStrategicAirMission(
  state: CampaignState,
  missionType: StrategicAirMissionType,
  targetCol: number,
  targetRow: number,
  wings: 1 | 2,
): ActionResult {
  if (wings !== 1 && wings !== 2) {
    return { ok: false, events: [], error: 'Strategic air mission requires 1 or 2 wings' };
  }
  if (missionType === 'deep_recon' && wings !== 1) {
    return { ok: false, events: [], error: 'Deep recon mission requires strictly 1 wing' };
  }
  if (!isInBounds(targetCol, targetRow)) {
    return { ok: false, events: [], error: 'Strategic air mission target is out of bounds' };
  }
  const tile = getHex(state.hexes, targetCol, targetRow);
  if (tile === undefined || !isPassableTerrain(tile.terrain)) {
    return { ok: false, events: [], error: 'Strategic air mission target hex is impassable' };
  }

  recomputeStrategicBombingWings(state);
  const projectedStrat = state.airStrategicBombingWings - wings;
  const minStrat = getBomberAutonomyMinimum(state);

  if (projectedStrat < 0) {
    return { ok: false, events: [], error: 'Insufficient available Allied air wings' };
  }
  if (projectedStrat < minStrat) {
    return {
      ok: false,
      events: [],
      error: 'Bomber autonomy directive reserves minimum wings for strategic bombing',
    };
  }

  const mission: StrategicAirMission = {
    id: `air_${missionType}_${String(targetCol)}_${String(targetRow)}_t${String(state.turn)}_${String(state.activeAirMissions.length + 1)}`,
    type: missionType,
    targetCol,
    targetRow,
    wingsCommitted: wings,
  };
  state.activeAirMissions.push(mission);
  recomputeStrategicBombingWings(state);

  const targetCoord: HexCoord = { col: targetCol, row: targetRow };
  if (missionType === 'rail_interdiction') {
    tile.interdictedTurns = Math.max(tile.interdictedTurns, wings);
  } else if (missionType === 'carpet_bombing') {
    tile.carpetBombedTurn = state.turn;
    const staffMods = resolveStaffModifiers(state.staff);
    const fatigueHit = Math.round(10 * staffMods.strategicMissionMult);
    for (const enemyDiv of getActiveDivisionsAt(state, targetCoord, 'axis')) {
      enemyDiv.fatigue = clampInt(enemyDiv.fatigue + fatigueHit, 0, 100);
    }
  } else if (missionType === 'airborne_supply_cover') {
    for (const friendlyDiv of getActiveDivisionsAt(state, targetCoord, 'allies')) {
      if (friendlyDiv.supplyStatus !== 'supplied') {
        friendlyDiv.supplyStatus = 'supplied';
      }
      if (friendlyDiv.type === 'airborne') {
        friendlyDiv.airborneDropSupplyTurns = Math.max(friendlyDiv.airborneDropSupplyTurns, 1);
      }
    }
  } else {
    // deep_recon: reveal all Axis Corps within <= 3 hexes for 2 turns
    for (const corps of state.corps) {
      if (corps.side !== 'axis') continue;
      const hqInRange = hexDistance(corps, targetCoord) <= 3;
      const divInRange = corps.divisions.some(
        (d) => isActiveDivision(d) && hexDistance(d, targetCoord) <= 3,
      );
      if (hqInRange || divInRange) {
        corps.revealedToPlayer = true;
        corps.revealedTurnsRemaining = Math.max(corps.revealedTurnsRemaining, 2);
      }
    }
  }

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'STRATEGIC_AIR_MISSION_ASSIGNED',
        payload: {
          missionId: mission.id,
          missionType,
          targetCol,
          targetRow,
          wingsCommitted: wings,
          airStrategicBombingWings: state.airStrategicBombingWings,
        },
      },
    ],
  };
}

/**
 * Bucket 3 weekly tick (Step 6): applies Strategic Bombing strain to OB West
 * ('oil' -> fuelPool, 'rail_flak' -> luftwaffeReadiness) and Air Barons/Washington appeasement.
 */
export function applyStrategicBombingTick(state: CampaignState): GameEvent[] {
  const stratWings = recomputeStrategicBombingWings(state);
  const target = state.hqPolicies.strategicBombingTarget;

  if (target === 'oil') {
    state.axisInternal.fuelPool = clampInt(state.axisInternal.fuelPool - stratWings * 2, 0, 100);
  } else {
    state.axisInternal.luftwaffeReadiness = clampInt(
      state.axisInternal.luftwaffeReadiness - stratWings * 2,
      0,
      100,
    );
  }

  const share = stratWings / Math.max(1, state.airWingsTotal);
  if (share < 0.2) {
    state.consecutiveLowStratBombTurns += 1;
    adjustStakeholderTrust(state, 'airBarons', -3);
  } else {
    state.consecutiveLowStratBombTurns = 0;
    adjustStakeholderTrust(state, 'airBarons', 2);
    if (share >= 0.3) {
      adjustStakeholderTrust(state, 'washington', 1);
    }
  }

  return [
    {
      turn: state.turn,
      phase: state.phase,
      type: 'STRATEGIC_BOMBING_TICK',
      payload: {
        target,
        wings: stratWings,
        share: Math.round(share * 1000) / 1000,
      },
    },
  ];
}

/**
 * AI Luftwaffe hook: spends 15 luftwaffeReadiness to shield 1 Axis Corps for the turn,
 * halving Allied CAS bonuses against it.
 */
export function applyLuftwaffeShield(state: CampaignState, corpsId: string): ActionResult {
  const corps = state.corps.find((c) => c.id === corpsId);
  if (corps === undefined || corps.side !== 'axis') {
    return { ok: false, events: [], error: `Axis Corps '${corpsId}' not found` };
  }
  if (corps.luftwaffeShielded) {
    return { ok: false, events: [], error: `Axis Corps '${corpsId}' is already Luftwaffe-shielded` };
  }
  if (state.axisInternal.luftwaffeReadiness < 15) {
    return { ok: false, events: [], error: 'Insufficient Luftwaffe readiness to deploy shield' };
  }

  state.axisInternal.luftwaffeReadiness = clampInt(
    state.axisInternal.luftwaffeReadiness - 15,
    0,
    100,
  );
  corps.luftwaffeShielded = true;

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'LUFTWAFFE_SHIELD_APPLIED',
        payload: {
          corpsId: corps.id,
          luftwaffeReadiness: state.axisInternal.luftwaffeReadiness,
        },
      },
    ],
  };
}

/**
 * AI Luftwaffe one-time Operation Bodenplatte trigger (Turns 23..28 during winter_counterstroke
 * when luftwaffeReadiness >= 70). Cuts Allied air sorties -40% for 2 turns & drains readiness to 0.
 */
export function tryTriggerBodenplatte(state: CampaignState): BodenplatteTriggerResult {
  if (
    state.axisInternal.bodenplatteTriggered ||
    state.turn < 23 ||
    state.turn > 28 ||
    state.axisInternal.doctrine !== 'winter_counterstroke' ||
    state.axisInternal.luftwaffeReadiness < 70
  ) {
    return { triggered: false, events: [] };
  }

  state.axisInternal.bodenplatteTriggered = true;
  state.bodenplatteTurnsRemaining = 2;
  state.axisInternal.luftwaffeReadiness = 0;

  state.airWingsTotal = computeWeeklyAirWings(state);
  const trimEvents = trimExcessAirAllocations(state);

  state.battleLog.push(
    'FLASH: Luftwaffe launches Operation Bodenplatte against forward Allied airfields; sortie availability sharply curtailed.',
  );

  return {
    triggered: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'BODENPLATTE_TRIGGERED',
        payload: {
          turn: state.turn,
          bodenplatteTurnsRemaining: state.bodenplatteTurnsRemaining,
        },
      },
      ...trimEvents,
    ],
  };
}

// ---------------------------------------------------------------------------
// 3. Living HQ Policies: Red Ball Shipping Mix, 5 Requisitions, Transfers,
//    Commander's Flight (1/1) & SHAEF Press Posture
// ---------------------------------------------------------------------------

export function validateShippingMix(mix: ShippingMix): ShippingMixValidation {
  const channels: readonly [string, number][] = [
    ['fuelAmmo', mix.fuelAmmo],
    ['winterGear', mix.winterGear],
    ['civilianRelief', mix.civilianRelief],
  ];

  for (const [label, value] of channels) {
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      return { valid: false, error: `Shipping mix '${label}' must be an integer in [0, 100]` };
    }
    if (value % 10 !== 0) {
      return { valid: false, error: `Shipping mix '${label}' must snap to 10% increments` };
    }
  }

  const total = mix.fuelAmmo + mix.winterGear + mix.civilianRelief;
  if (total !== 100) {
    return { valid: false, error: `Shipping mix channels must sum to 100 (received ${String(total)})` };
  }

  return { valid: true };
}

export function setShippingMix(state: CampaignState, mix: ShippingMix): ActionResult {
  const check = validateShippingMix(mix);
  if (!check.valid) {
    return { ok: false, events: [], error: check.error ?? 'Invalid shipping mix' };
  }

  state.hqPolicies.shippingMix = {
    fuelAmmo: mix.fuelAmmo,
    winterGear: mix.winterGear,
    civilianRelief: mix.civilianRelief,
  };

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'SHIPPING_MIX_UPDATED',
        payload: { ...state.hqPolicies.shippingMix },
      },
    ],
  };
}

export function selectRequisition(
  state: CampaignState,
  requisitionId: RequisitionId | null,
  rush = false,
): ActionResult {
  if (requisitionId === null) {
    state.hqPolicies.activeRequisitionId = null;
    return {
      ok: true,
      events: [
        {
          turn: state.turn,
          phase: state.phase,
          type: 'REQUISITION_CLEARED',
          payload: {},
        },
      ],
    };
  }

  const def = REQUISITION_CATALOG[requisitionId] as RequisitionDef | undefined;
  if (def === undefined) {
    return { ok: false, events: [], error: `Unknown requisition ID '${String(requisitionId)}'` };
  }
  if (state.turn < def.minTurn) {
    return {
      ok: false,
      events: [],
      error: `${def.name} is not available until Turn ${String(def.minTurn)}`,
    };
  }
  if (rush && requisitionId !== 'm26_pershing') {
    return {
      ok: false,
      events: [],
      error: 'Rush requisition priority is only available for M26 Pershing',
    };
  }

  const alreadyUnlocked = state.hqPolicies.unlockedRequisitions.includes(requisitionId);
  if (alreadyUnlocked) {
    if (requisitionId === 'artillery_reserve') {
      if (state.hqPolicies.artilleryReserveCharges > 0) {
        return {
          ok: false,
          events: [],
          error: 'Artillery Shell Reserve still has active charges remaining',
        };
      }
      if ((state.hqPolicies.requisitionProgress.artillery_reserve ?? 0) >= 100) {
        state.hqPolicies.requisitionProgress.artillery_reserve = 0;
      }
    } else {
      return {
        ok: false,
        events: [],
        error: `${def.name} has already been completed`,
      };
    }
  }

  if (requisitionId === 'm26_pershing' && rush && !state.hqPolicies.pershingRushed) {
    state.hqPolicies.pershingRushed = true;
    adjustStakeholderTrust(state, 'washington', -5);
  }

  state.hqPolicies.activeRequisitionId = requisitionId;

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'REQUISITION_SELECTED',
        payload: {
          requisitionId,
          rushed: requisitionId === 'm26_pershing' && state.hqPolicies.pershingRushed,
        },
      },
    ],
  };
}

export function advanceRequisitionProgress(state: CampaignState): GameEvent[] {
  const reqId = state.hqPolicies.activeRequisitionId;
  if (reqId === null) {
    return [];
  }

  const def = REQUISITION_CATALOG[reqId];
  let gain =
    reqId === 'm26_pershing' &&
    state.hqPolicies.pershingRushed &&
    def.rushProgressPerTurn !== undefined
      ? def.rushProgressPerTurn
      : def.progressPerTurn;

  if (state.fuelPool > 80) {
    gain += 5;
  }

  const nextProgress = Math.min(100, (state.hqPolicies.requisitionProgress[reqId] ?? 0) + gain);
  state.hqPolicies.requisitionProgress[reqId] = nextProgress;

  if (nextProgress >= 100) {
    if (!state.hqPolicies.unlockedRequisitions.includes(reqId)) {
      state.hqPolicies.unlockedRequisitions.push(reqId);
    }
    if (reqId === 'artillery_reserve') {
      state.hqPolicies.artilleryReserveCharges = 4;
    } else if (reqId === 'm26_pershing') {
      state.hqPolicies.pershingUpgradePending = true;
    }
    state.hqPolicies.activeRequisitionId = null;

    state.battleLog.push(`Ordnance requisition completed: ${def.name} ready for theater issue.`);
    return [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'REQUISITION_COMPLETED',
        payload: {
          requisitionId: reqId,
          progress: 100,
        },
      },
    ];
  }

  return [
    {
      turn: state.turn,
      phase: state.phase,
      type: 'REQUISITION_PROGRESSED',
      payload: {
        requisitionId: reqId,
        progress: nextProgress,
      },
    },
  ];
}

export function applyPershingUpgrade(state: CampaignState, divisionId: string): ActionResult {
  if (!state.hqPolicies.pershingUpgradePending) {
    return { ok: false, events: [], error: 'No pending M26 Pershing batch awaiting assignment' };
  }

  const found = findDivisionAndCorps(state, divisionId);
  if (found === null || found.division.side !== 'allies') {
    return { ok: false, events: [], error: `Allied division '${divisionId}' not found` };
  }
  const { division } = found;
  if (!isActiveDivision(division)) {
    return { ok: false, events: [], error: 'Target division must be active and not in transit' };
  }
  if (division.nationality !== 'US' || division.type !== 'armored') {
    return {
      ok: false,
      events: [],
      error: 'M26 Pershing upgrade can only be applied to a US Armored division',
    };
  }
  if (division.pershingUpgraded) {
    return {
      ok: false,
      events: [],
      error: `Division '${division.name}' has already received an M26 Pershing upgrade`,
    };
  }

  division.attackBase += 4;
  division.defenseBase += 2;
  division.pershingUpgraded = true;
  state.hqPolicies.pershingUpgradePending = false;

  state.battleLog.push(
    `M26 Pershing heavy tank batch issued to ${division.name} (+4 Atk, +2 Def).`,
  );

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'PERSHING_UPGRADE_APPLIED',
        payload: {
          divisionId: division.id,
          attackBase: division.attackBase,
          defenseBase: division.defenseBase,
        },
      },
    ],
  };
}

export function reassignArmyGroup(
  state: CampaignState,
  corpsId: string,
  targetArmyGroup: AlliedArmyGroupId,
): ActionResult {
  if (!VALID_ALLIED_AGS.includes(targetArmyGroup)) {
    return { ok: false, events: [], error: `Invalid Allied Army Group '${String(targetArmyGroup)}'` };
  }
  const corps = state.corps.find((c) => c.id === corpsId);
  if (corps === undefined || corps.side !== 'allies') {
    return { ok: false, events: [], error: `Allied Corps '${corpsId}' not found` };
  }
  if (targetArmyGroup === 'ag_6us' && (!state.overlordPlan.commitDragoon || state.turn < 9)) {
    return {
      ok: false,
      events: [],
      error: '6th US Army Group is not active prior to Operation Dragoon (Turn 9)',
    };
  }
  if (corps.armyGroup === targetArmyGroup) {
    return {
      ok: false,
      events: [],
      error: `Corps '${corps.name}' is already assigned to '${targetArmyGroup}'`,
    };
  }

  const previousArmyGroup = corps.armyGroup;
  const isCrisis = state.axisInternal.doctrine === 'winter_counterstroke';

  if (corps.nationality === 'US' && targetArmyGroup === 'ag_21uk') {
    adjustStakeholderTrust(state, 'bradley', -10);
    adjustStakeholderTrust(state, 'patton', -10);
    state.lastTransferredUsCorpsId = corps.id;
    if (isCrisis) {
      corps.crisisAuthorizedTransfer = true;
      corps.crossNationalTransferTurns = 0;
    } else {
      corps.crisisAuthorizedTransfer = false;
      corps.crossNationalTransferTurns = 2;
    }
  } else if (
    (corps.nationality === 'UK' || corps.nationality === 'CA') &&
    (targetArmyGroup === 'ag_12us' || targetArmyGroup === 'ag_6us')
  ) {
    adjustStakeholderTrust(state, 'montgomery', -5);
    if (isCrisis) {
      corps.crisisAuthorizedTransfer = true;
      corps.crossNationalTransferTurns = 0;
    } else {
      corps.crisisAuthorizedTransfer = false;
      corps.crossNationalTransferTurns = 2;
    }
  } else {
    corps.crisisAuthorizedTransfer = false;
    corps.crossNationalTransferTurns = 0;
    delete corps.temporaryTransferReturn;
    if (state.lastTransferredUsCorpsId === corps.id && targetArmyGroup !== 'ag_21uk') {
      state.lastTransferredUsCorpsId = null;
    }
  }

  corps.armyGroup = targetArmyGroup;

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'ARMY_GROUP_REASSIGNED',
        payload: {
          corpsId: corps.id,
          fromArmyGroup: previousArmyGroup,
          toArmyGroup: targetArmyGroup,
          crisisAuthorized: corps.crisisAuthorizedTransfer,
        },
      },
    ],
  };
}

export function transferDivision(
  state: CampaignState,
  divisionId: string,
  targetCorpsId: string,
): ActionResult {
  const found = findDivisionAndCorps(state, divisionId);
  if (found === null || found.corps.side !== 'allies') {
    return { ok: false, events: [], error: `Allied division '${divisionId}' not found` };
  }
  const { division, corps: sourceCorps } = found;
  const targetCorps = state.corps.find((c) => c.id === targetCorpsId);
  if (targetCorps === undefined || targetCorps.side !== 'allies') {
    return { ok: false, events: [], error: `Target Allied Corps '${targetCorpsId}' not found` };
  }
  if (sourceCorps.id === targetCorps.id) {
    return { ok: false, events: [], error: 'Division is already assigned to target Corps' };
  }
  if (!isActiveDivision(division)) {
    return { ok: false, events: [], error: 'Cannot transfer an inactive or in-transit division' };
  }
  if (sourceCorps.supplyStatus === 'out_of_supply') {
    return { ok: false, events: [], error: 'Source Corps is out of supply and cannot transfer units' };
  }
  if (targetCorps.supplyStatus === 'out_of_supply') {
    return { ok: false, events: [], error: 'Target Corps is out of supply and cannot receive units' };
  }
  if (!canAddDivisionToCorps(targetCorps)) {
    return { ok: false, events: [], error: 'Target Corps already holds the maximum of 5 divisions' };
  }

  const sourceIdx = sourceCorps.divisions.findIndex((d) => d.id === division.id);
  if (sourceIdx >= 0) {
    sourceCorps.divisions.splice(sourceIdx, 1);
  }
  targetCorps.divisions.push(division);

  const staffMods = resolveStaffModifiers(state.staff);
  const fatigueAdded = Math.round(15 * staffMods.transferFatigueMult);

  division.corpsId = targetCorps.id;
  division.col = targetCorps.col;
  division.row = targetCorps.row;
  division.inTransitTurns = 1;
  division.inCommandRadius = true;
  division.fatigue = clampInt(division.fatigue + fatigueAdded, 0, 100);

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'DIVISION_TRANSFERRED',
        payload: {
          divisionId: division.id,
          fromCorpsId: sourceCorps.id,
          toCorpsId: targetCorps.id,
          fatigueAdded,
          inTransitTurns: division.inTransitTurns,
        },
      },
    ],
  };
}

/**
 * Commander's Flight (1/1 per turn): travels to an Army Group HQ, frontline Corps, or Rear HQ.
 * Under overcast/snow_freeze, trips beyond 6 road-linked hexes from an active Allied port
 * are queued into `state.pendingCommanderVisit` for automatic resolution next turn.
 */
export function executeCommanderVisit(
  state: CampaignState,
  target: CommanderVisitTarget,
  options?: CommanderVisitOptions,
): ActionResult {
  const bypassDelay = Boolean(options?.bypassWeatherDelay);
  if (!bypassDelay && state.commanderVisitUsedThisTurn) {
    return { ok: false, events: [], error: "Commander's Flight has already been used this turn" };
  }

  let targetCoord: HexCoord | null = null;
  let frontlineCorps: Corps | undefined;

  if (target.kind === 'frontline_corps') {
    frontlineCorps = state.corps.find((c) => c.id === target.corpsId && c.side === 'allies');
    if (frontlineCorps === undefined) {
      return { ok: false, events: [], error: `Allied Corps '${target.corpsId}' not found` };
    }
    targetCoord = { col: frontlineCorps.col, row: frontlineCorps.row };
  } else if (target.kind === 'army_group') {
    if (
      target.commander === 'devers' &&
      (!state.overlordPlan.commitDragoon || state.turn < 9)
    ) {
      return {
        ok: false,
        events: [],
        error: '6th US Army Group (Gen. Devers) is not active prior to Operation Dragoon (Turn 9)',
      };
    }
    targetCoord = findArmyGroupVisitCoord(state, target.commander);
  }

  const costInfo = getCommanderVisitCost(state, target);
  if (!bypassDelay) {
    if (state.fuelPool < costInfo.fuelCost) {
      return {
        ok: false,
        events: [],
        error: `Insufficient fuel for Commander's Flight (requires ${String(costInfo.fuelCost)} Fuel, available ${String(state.fuelPool)})`,
      };
    }
    state.fuelPool = clampInt(state.fuelPool - costInfo.fuelCost, 0, 100);
  }

  // Weather delay check for overcast / snow_freeze
  if (
    !bypassDelay &&
    (state.weather === 'overcast' || state.weather === 'snow_freeze') &&
    targetCoord !== null &&
    !isRoadLinkedWithinHops(state, targetCoord, 6)
  ) {
    state.commanderVisitUsedThisTurn = true;
    state.pendingCommanderVisit = target;
    state.battleLog.push(
      `Poor flying weather delayed Commander's Flight (-${String(costInfo.fuelCost)} Fuel); staff itinerary rescheduled for next turn.`,
    );
    return {
      ok: true,
      events: [
        {
          turn: state.turn,
          phase: state.phase,
          type: 'COMMANDER_VISIT_DELAYED',
          payload: {
            target,
            weather: state.weather,
            fuelCost: costInfo.fuelCost,
            distanceHexes: costInfo.distanceHexes,
          },
        },
      ],
    };
  }

  const events: GameEvent[] = [];
  if (!bypassDelay) {
    state.commanderVisitUsedThisTurn = true;
  }

  let visitedMajorCommander: 'montgomery' | 'bradley' | 'patton' | 'devers' | null = null;

  if (target.kind === 'army_group') {
    visitedMajorCommander = target.commander;
    adjustStakeholderTrust(state, target.commander, 10);
    state.armyGroupVisitBonus = target.commander;

    const senderName = senderNameForArmyGroupCommander(target.commander);
    for (let i = state.dispatches.length - 1; i >= 0; i -= 1) {
      const msg = state.dispatches[i];
      if (msg !== undefined && msg.requiresReply && !msg.resolved && msg.from === senderName) {
        msg.resolved = true;
        msg.chosenOptionId = 'commander_visit_resolved';
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'DISPATCH_SOFTENED_BY_VISIT',
          payload: {
            instanceId: msg.instanceId,
            dispatchId: msg.id,
            commander: target.commander,
          },
        });
        break;
      }
    }
  } else if (target.kind === 'frontline_corps' && frontlineCorps !== undefined) {
    frontlineCorps.commanderVisitedThisTurn = true;
    const stakeholder = getCorpsStakeholder(frontlineCorps);
    if (
      stakeholder === 'montgomery' ||
      stakeholder === 'bradley' ||
      stakeholder === 'patton' ||
      stakeholder === 'devers'
    ) {
      visitedMajorCommander = stakeholder;
    } else if (stakeholder === 'de_lattre') {
      visitedMajorCommander = 'devers';
    }

    const friendlyCoords: HexCoord[] = [{ col: frontlineCorps.col, row: frontlineCorps.row }];
    for (const div of frontlineCorps.divisions) {
      if (isActiveDivision(div)) {
        div.fatigue = clampInt(div.fatigue - 15, 0, 100);
        friendlyCoords.push({ col: div.col, row: div.row });
      }
    }

    for (const axisCorps of state.corps) {
      if (axisCorps.side !== 'axis') continue;
      const adjacent = friendlyCoords.some(
        (fc) =>
          hexDistance(fc, axisCorps) <= 1 ||
          axisCorps.divisions.some((ad) => isActiveDivision(ad) && hexDistance(fc, ad) <= 1),
      );
      if (adjacent) {
        axisCorps.revealedToPlayer = true;
        axisCorps.revealedTurnsRemaining = Math.max(axisCorps.revealedTurnsRemaining, 2);
      }
    }
  } else if (target.kind === 'rear_hq') {
    adjustStakeholderTrust(state, target.stakeholder, 8);
  }

  // CoS continuity tie-in: cos_hard_charging incurs unvisited-commander drift (-2)
  const staffMods = resolveStaffModifiers(state.staff);
  if (staffMods.unvisitedCommanderTrustDrift !== 0) {
    for (const commander of MAJOR_FIELD_COMMANDERS) {
      if (commander !== visitedMajorCommander) {
        adjustStakeholderTrust(state, commander, staffMods.unvisitedCommanderTrustDrift);
      }
    }
  }

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'COMMANDER_VISIT_EXECUTED',
    payload: {
      target,
      delayedResolution: bypassDelay,
      fuelCost: bypassDelay ? 0 : costInfo.fuelCost,
      distanceHexes: costInfo.distanceHexes,
    },
  });

  return { ok: true, events };
}

/**
 * Resolves a weather-delayed Commander's Flight at the start of the next turn without
 * consuming the new turn's 1/1 visit allowance.
 */
export function resolvePendingCommanderVisit(state: CampaignState): GameEvent[] {
  const pending = state.pendingCommanderVisit;
  if (pending === null) {
    return [];
  }
  state.pendingCommanderVisit = null;
  const result = executeCommanderVisit(state, pending, { bypassWeatherDelay: true });
  return [...result.events];
}

export function setPressPosture(state: CampaignState, posture: PressPosture): ActionResult {
  if (!VALID_PRESS_POSTURES.includes(posture)) {
    return { ok: false, events: [], error: `Invalid SHAEF press posture '${String(posture)}'` };
  }
  if (state.hqPolicies.pressPostureChangedThisTurn) {
    return {
      ok: false,
      events: [],
      error: 'SHAEF press posture may only be changed once per turn',
    };
  }

  state.hqPolicies.pressPosture = posture;
  state.hqPolicies.pressPostureChangedThisTurn = true;

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'PRESS_POSTURE_UPDATED',
        payload: { posture },
      },
    ],
  };
}

export function applyPressPostureTurnEffects(state: CampaignState, rng: RngLike): GameEvent[] {
  const events: GameEvent[] = [];
  const posture = state.hqPolicies.pressPosture;

  state.axisInternal.earlyAssaultAlert = false;
  state.axisInternal.g2SurpriseDelay = false;

  if (posture === 'open') {
    if (state.alliedHexesCapturedThisTurn >= 1) {
      adjustStakeholderTrust(state, 'washington', 1);
    }
    if (rng.chance(0.2)) {
      state.axisInternal.earlyAssaultAlert = true;
      state.battleLog.push(
        'SHAEF G-2 warns that open press dispatches may have tipped off OB West to forward buildups.',
      );
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'PRESS_LEAK_DETECTED',
        payload: { posture },
      });
    }
  } else if (posture === 'blackout') {
    state.axisInternal.g2SurpriseDelay = true;
    if (state.alliedHexesCapturedThisTurn === 0 || state.alliedStrengthLostThisTurn > 40) {
      adjustStakeholderTrust(state, 'washington', -2);
    }
  } else if (posture === 'spotlight_monty') {
    adjustStakeholderTrust(state, 'montgomery', 5);
    adjustStakeholderTrust(state, 'patton', -5);
    adjustStakeholderTrust(state, 'bradley', -5);
  } else {
    adjustStakeholderTrust(state, 'patton', 5);
    adjustStakeholderTrust(state, 'montgomery', -5);
  }

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'PRESS_POSTURE_APPLIED',
    payload: { posture },
  });

  return events;
}

// ---------------------------------------------------------------------------
// 4. All 14 Reactive Teleprinter Dispatches (Evaluate & Reply)
// ---------------------------------------------------------------------------

interface DispatchTemplate {
  readonly id: DispatchId;
  readonly canonicalOrder: number;
  readonly from: string;
  readonly priority: DispatchPriority;
  readonly requiresReply: boolean;
  readonly oneTime: boolean;
  readonly subject: string;
  readonly body: string;
  readonly options?: readonly DispatchReplyOption[];
}

// STRICT HIDDEN-TRUST AUDIT: Zero numeric Trust values, deltas, or multipliers anywhere below.
const DISPATCH_TEMPLATES: Readonly<Record<DispatchId, DispatchTemplate>> = Object.freeze({
  monty_fuel_low: Object.freeze({
    id: 'monty_fuel_low',
    canonicalOrder: 1,
    from: 'GEN. MONTGOMERY',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: '21ST ARMY GROUP POL SHORTFALL',
    body: 'Forward Corps in 21st Army Group have entered a second consecutive week on curtailed fuel stocks. Request immediate northern fuel priority to sustain our thrust toward the Channel ports and the Ruhr.',
    options: Object.freeze([
      Object.freeze({
        id: 'prioritize_north',
        label: 'PRIORITIZE NORTH',
        effectSummary:
          'Sets 21st Army Group Corps to Priority fuel; earns Montgomery backing while straining Third Army relations.',
        applyEffectKey: 'monty_fuel_low:prioritize_north',
      }),
      Object.freeze({
        id: 'hold_broad_front',
        label: 'HOLD BROAD FRONT',
        effectSummary:
          'Balances Allied Corps at Normal fuel priority; tests Montgomery patience along the northern wing.',
        applyEffectKey: 'monty_fuel_low:hold_broad_front',
      }),
      Object.freeze({
        id: 'reprimand',
        label: 'REPRIMAND',
        effectSummary:
          'Rebukes 21st Army Group over theater discipline; sharpens northern friction while reassuring Washington.',
        applyEffectKey: 'monty_fuel_low:reprimand',
      }),
    ]),
  }),

  patton_fuel_low: Object.freeze({
    id: 'patton_fuel_low',
    canonicalOrder: 2,
    from: 'GEN. PATTON',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: 'THIRD ARMY TANKS DRY IN EASTWARD DRIVE',
    body: 'My spearheads have German rear guards on the run, yet our armored columns are running dry at the tip of the advance. Give Third Army gas now and we will tear the front wide open.',
    options: Object.freeze([
      Object.freeze({
        id: 'feed_third_army',
        label: 'FEED THIRD ARMY',
        effectSummary:
          'Sets Third Army Corps to Priority fuel; energizes Patton while irritating 21st Army Group HQ.',
        applyEffectKey: 'patton_fuel_low:feed_third_army',
      }),
      Object.freeze({
        id: 'hold_line',
        label: 'HOLD LINE',
        effectSummary:
          'Conserves +10% theater Fuel Pool and normalizes Third Army fuel priority; provokes Patton frustration.',
        applyEffectKey: 'patton_fuel_low:hold_line',
      }),
    ]),
  }),

  bradley_transfer: Object.freeze({
    id: 'bradley_transfer',
    canonicalOrder: 3,
    from: 'GEN. BRADLEY',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: 'COMMAND BOUNDARY — US CORPS UNDER 21ST AG',
    body: 'Transferring American formations under British Army Group command is causing grave concern across 12th Army Group staff. Request confirmation that this boundary shift is strictly temporary.',
    options: Object.freeze([
      Object.freeze({
        id: 'confirm_temporary',
        label: 'CONFIRM TEMPORARY',
        effectSummary:
          'Keeps the Corps under 21st Army Group for 4 turns before automatic return; reassures Montgomery while testing Bradley.',
        applyEffectKey: 'bradley_transfer:confirm_temporary',
      }),
      Object.freeze({
        id: 'return_to_bradley',
        label: 'RETURN TO BRADLEY',
        effectSummary:
          'Immediately restores the Corps to 12th US Army Group; relieves Bradley while antagonizing Montgomery.',
        applyEffectKey: 'bradley_transfer:return_to_bradley',
      }),
    ]),
  }),

  air_barons_protest: Object.freeze({
    id: 'air_barons_protest',
    canonicalOrder: 4,
    from: 'MARSHAL HARRIS / GEN. SPAATZ',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: 'STRATEGIC BOMBER DIVERSION PROTEST',
    body: 'Heavy bomber strength has remained below minimal strategic allocations for three consecutive weeks. Continued diversion to tactical ground tasks undermines the Combined Bomber Offensive.',
    options: Object.freeze([
      Object.freeze({
        id: 'restore_autonomy',
        label: 'RESTORE AUTONOMY',
        effectSummary:
          'Reserves 2 wings for Strategic Bombing over the next 3 turns; restores Air Command and Washington goodwill.',
        applyEffectKey: 'air_barons_protest:restore_autonomy',
      }),
      Object.freeze({
        id: 'override_ground_push',
        label: 'OVERRIDE FOR GROUND PUSH',
        effectSummary:
          'Retains full tactical air flexibility for ground operations; deepens friction with Air Command and Washington.',
        applyEffectKey: 'air_barons_protest:override_ground_push',
      }),
    ]),
  }),

  washington_slow: Object.freeze({
    id: 'washington_slow',
    canonicalOrder: 5,
    from: 'GEN. MARSHALL',
    priority: 'FLASH',
    requiresReply: true,
    oneTime: false,
    subject: 'COMBINED CHIEFS CONCERN OVER THEATER PACE',
    body: 'Neither Paris nor Antwerp has been secured as autumn deepens. The Combined Chiefs request an immediate assessment of supply bottlenecks and your timetable for decisive operational gains.',
    options: Object.freeze([
      Object.freeze({
        id: 'request_extra_wave',
        label: 'REQUEST EXTRA WAVE',
        effectSummary:
          'Secures +20% Fuel inflow for 2 turns via emergency shipping; strains Washington confidence.',
        applyEffectKey: 'washington_slow:request_extra_wave',
      }),
      Object.freeze({
        id: 'assure_offensive',
        label: 'ASSURE OFFENSIVE',
        effectSummary:
          'Reassures Washington immediately, committing SHAEF to capture a VP city within 4 turns or face severe political blowback.',
        applyEffectKey: 'washington_slow:assure_offensive',
      }),
    ]),
  }),

  de_gaulle_paris: Object.freeze({
    id: 'de_gaulle_paris',
    canonicalOrder: 6,
    from: 'GEN. DE GAULLE',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: true,
    subject: 'INSURRECTION IN PARIS — IMMEDIATE LIBERATION',
    body: 'Resistance forces have risen inside Paris as Allied spearheads close within two hexes of the capital. France insists Allied troops enter immediately to prevent German demolition of the city.',
    options: Object.freeze([
      Object.freeze({
        id: 'commit_liberate',
        label: 'COMMIT TO LIBERATE',
        effectSummary:
          'Boosts Rear Stability (+10) and strengthens Allied diplomatic standing; expends nearest eligible FR/US Corps move this turn.',
        applyEffectKey: 'de_gaulle_paris:commit_liberate',
      }),
      Object.freeze({
        id: 'bypass_north',
        label: 'BYPASS NORTH',
        effectSummary:
          'Preserves Corps movement for the eastward pursuit; drops Rear Stability (-10) across liberated France.',
        applyEffectKey: 'de_gaulle_paris:bypass_north',
      }),
    ]),
  }),

  shell_ration: Object.freeze({
    id: 'shell_ration',
    canonicalOrder: 7,
    from: 'G-4 COM-Z',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: 'HEAVY ARTILLERY AMMUNITION EXPENDITURE ALERT',
    body: 'Sustained Assault postures across multiple Corps are consuming heavy artillery shells faster than forward depots can replenish. Recommend theater rationing or an emergency truck lift from fuel reserves.',
    options: Object.freeze([
      Object.freeze({
        id: 'ration_front',
        label: 'RATION ACROSS FRONT',
        effectSummary:
          'Imposes -10% Allied attack for 2 turns while recovering +15% theater Fuel Pool.',
        applyEffectKey: 'shell_ration:ration_front',
      }),
      Object.freeze({
        id: 'emergency_lift',
        label: 'EMERGENCY LIFT',
        effectSummary:
          'Grants +10% Assault attack for 2 turns at the cost of -10% theater Fuel Pool.',
        applyEffectKey: 'shell_ration:emergency_lift',
      }),
    ]),
  }),

  winter_alert: Object.freeze({
    id: 'winter_alert',
    canonicalOrder: 8,
    from: 'G-4 COM-Z',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: 'WINTER GREATCOATS & COLD-WEATHER STORES SHORT',
    body: 'Freezing conditions are approaching while Winter Gear shipping remains critically under-allocated. Frontline rifle divisions risk severe trench-foot and cold-weather fatigue unless tonnage is diverted now.',
    options: Object.freeze([
      Object.freeze({
        id: 'divert_coats',
        label: 'DIVERT TRUCKS TO COATS',
        effectSummary:
          'Shifts Red Ball shipping mix to 30% Winter Gear and deducts -10% theater Fuel Pool this turn.',
        applyEffectKey: 'winter_alert:divert_coats',
      }),
      Object.freeze({
        id: 'stay_on_ammo',
        label: 'STAY ON AMMO',
        effectSummary:
          'Leaves current shipping mix untouched; accepts elevated cold-weather fatigue risk in winter.',
        applyEffectKey: 'winter_alert:stay_on_ammo',
      }),
    ]),
  }),

  infantry_shortage: Object.freeze({
    id: 'infantry_shortage',
    canonicalOrder: 9,
    from: 'G-1 PERSONNEL',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: false,
    subject: 'RIFLE COMPANY STRENGTH BELOW SUSTAINABLE FLOOR',
    body: 'Average active Allied divisional strength has fallen below 65%. Immediate drafts from rear-area service units or an emergency continental reinforcement levy from Washington are required.',
    options: Object.freeze([
      Object.freeze({
        id: 'comb_rear_area',
        label: 'COMB REAR-AREA TROOPS',
        effectSummary:
          'Immediately adds +40 Replacement Points (Exp 1 draftees) and lowers Rear Stability (-5).',
        applyEffectKey: 'infantry_shortage:comb_rear_area',
      }),
      Object.freeze({
        id: 'request_us_draft',
        label: 'HOLD & REQUEST US DRAFT',
        effectSummary:
          'Schedules +50 Replacement Points (Exp 2) arriving in 3 turns; draws down political goodwill in Washington.',
        applyEffectKey: 'infantry_shortage:request_us_draft',
      }),
    ]),
  }),

  mulberry_storm: Object.freeze({
    id: 'mulberry_storm',
    canonicalOrder: 10,
    from: 'ADMIRAL RAMSAY',
    priority: 'FLASH',
    requiresReply: false,
    oneTime: true,
    subject: 'CHANNEL GALE DAMAGES MULBERRY HARBOR',
    body: 'Severe Channel gale has wrecked offshore caissons off Normandy, cutting Mulberry unloading capacity by 10 points for this turn. Securing Cherbourg deep-water berths is now imperative.',
  }),

  ultra_panzer_buildup: Object.freeze({
    id: 'ultra_panzer_buildup',
    canonicalOrder: 11,
    from: 'G-2 ULTRA',
    priority: 'FLASH',
    requiresReply: false,
    oneTime: true,
    subject: 'ULTRA INTERCEPT — ARDENNES PANZER CONCENTRATION',
    body: 'Special intelligence confirms heavy German Panzer formations massing behind the Eifel opposite the Ardennes. Ardennes-facing Axis Corps revealed for 2 turns; watch for Overcast weather masking a counterstroke.',
  }),

  bodenplatte_strike: Object.freeze({
    id: 'bodenplatte_strike',
    canonicalOrder: 12,
    from: 'SHAEF AIR HQ',
    priority: 'FLASH',
    requiresReply: false,
    oneTime: true,
    subject: 'OPERATION BODENPLATTE — AIRFIELD RAID',
    body: 'Massed Luftwaffe fighter-bombers struck forward Allied airfields at dawn. Allied Air Wings are reduced by 40% for 2 turns, though Luftwaffe operational readiness is now utterly exhausted.',
  }),

  westwall_alert: Object.freeze({
    id: 'westwall_alert',
    canonicalOrder: 13,
    from: 'G-2 INTEL',
    priority: 'ROUTINE',
    requiresReply: false,
    oneTime: true,
    subject: 'SIEGFRIED LINE FORTIFICATIONS CONTACTED',
    body: 'Leading Allied patrols have closed within two hexes of the Westwall belt (1.55x defensive strength). G-2 recommends Artillery Shell Reserve or Carpet Bombing Prep prior to deliberate assaults.',
  }),

  final_push_berlin: Object.freeze({
    id: 'final_push_berlin',
    canonicalOrder: 14,
    from: 'GEN. MARSHALL',
    priority: 'URGENT',
    requiresReply: true,
    oneTime: true,
    subject: 'EAST OF THE RHINE — FINAL CAMPAIGN DIRECTIVE',
    body: 'Allied spearheads are established east of the Rhine. Confirm whether SHAEF will concentrate cleanly on enveloping the Ruhr and Elbe or press an all-out eastern prestige drive toward Berlin.',
    options: Object.freeze([
      Object.freeze({
        id: 'push_ruhr_elbe',
        label: 'PUSH STRAIGHT FOR RUHR/ELBE',
        effectSummary:
          'Adds +10% Fuel Pool and expands Allied supply trace buffer (+1.0); wins strong backing in Washington.',
        applyEffectKey: 'final_push_berlin:push_ruhr_elbe',
      }),
      Object.freeze({
        id: 'drive_hard_east',
        label: 'DRIVE HARD EAST',
        effectSummary:
          'Adds +10 Fatigue on frontline US Corps and unlocks a +5 VP Ruhr/Cologne prestige bonus at VE Day; rubs Washington the wrong way.',
        applyEffectKey: 'final_push_berlin:drive_hard_east',
      }),
    ]),
  }),
});

function hasUnresolvedDispatch(state: CampaignState, id: DispatchId): boolean {
  return state.dispatches.some((d) => d.id === id && d.requiresReply && !d.resolved);
}

function isSenderOnCooldown(state: CampaignState, sender: string): boolean {
  const lastTurn = state.dispatchSenderCooldowns[sender];
  return lastTurn !== undefined && state.turn < lastTurn + 4;
}

function createDispatchInstance(
  state: CampaignState,
  template: DispatchTemplate,
): DispatchMessage {
  const baseInstanceId = `${template.id}_t${String(state.turn)}`;
  let instanceId = baseInstanceId;
  let suffix = 2;
  while (state.dispatches.some((d) => d.instanceId === instanceId)) {
    instanceId = `${baseInstanceId}_${String(suffix)}`;
    suffix += 1;
  }

  return {
    id: template.id,
    instanceId,
    turnReceived: state.turn,
    dateISO: state.dateISO,
    from: template.from,
    priority: template.priority,
    subject: template.subject,
    body: template.body,
    requiresReply: template.requiresReply,
    resolved: !template.requiresReply,
    ...(template.options !== undefined
      ? { options: template.options.map((o) => ({ ...o })) }
      : {}),
  };
}

function isWithinDistanceOfWestwall(state: CampaignState, maxDist: number): boolean {
  const westwallHexes: HexCoord[] = [];
  for (const tile of state.hexes) {
    if (tile.terrain === 'westwall') {
      westwallHexes.push({ col: tile.col, row: tile.row });
    }
  }
  if (westwallHexes.length === 0) {
    return false;
  }
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      for (const ww of westwallHexes) {
        if (hexDistance(div, ww) <= maxDist) {
          return true;
        }
      }
    }
  }
  return false;
}

function getAverageActiveAlliedStrength(state: CampaignState): number | null {
  let sum = 0;
  let count = 0;
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    for (const div of corps.divisions) {
      if (isActiveDivision(div)) {
        sum += div.strength;
        count += 1;
      }
    }
  }
  return count === 0 ? null : sum / count;
}

function hasAlliedUnitNearParis(state: CampaignState, maxDist: number): boolean {
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    if (hexDistance(corps, PARIS_HEX) <= maxDist) {
      return true;
    }
    for (const div of corps.divisions) {
      if (isActiveDivision(div) && hexDistance(div, PARIS_HEX) <= maxDist) {
        return true;
      }
    }
  }
  return false;
}

function hasAlliedDivisionEastOfRhine(state: CampaignState): boolean {
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      const tile = getHex(state.hexes, div.col, div.row);
      if (tile?.isEastOfRhine === true) {
        return true;
      }
    }
  }
  return false;
}

function applyInformationalFlashEffect(state: CampaignState, id: DispatchId): void {
  if (id === 'mulberry_storm') {
    state.mulberryStormTurnsRemaining = 1;
    const mulberryHex = getHex(state.hexes, 8, 12);
    if (mulberryHex !== undefined && mulberryHex.portCapacity > 0) {
      mulberryHex.portCapacity = Math.max(0, mulberryHex.portCapacity - 10);
      if (mulberryHex.portCapacity === 0) {
        mulberryHex.portActive = false;
      }
    } else {
      const caenHex = getHex(state.hexes, 9, 13);
      if (caenHex !== undefined && caenHex.portCapacity > 0) {
        caenHex.portCapacity = Math.max(0, caenHex.portCapacity - 10);
        if (caenHex.portCapacity === 0) {
          caenHex.portActive = false;
        }
      }
    }
  } else if (id === 'ultra_panzer_buildup') {
    for (const corps of state.corps) {
      if (corps.side !== 'axis') continue;
      const isArdennesPanzer =
        corps.armyGroup === 'ag_5pz' ||
        corps.armyGroup === 'ag_6pz' ||
        corps.army === '5th_pz_de' ||
        corps.army === '6th_pz_de' ||
        corps.id === 'corps_iss_pz' ||
        corps.id === 'corps_iiss_pz' ||
        corps.id === 'corps_xlvii_pz' ||
        corps.id === 'corps_lviii_pz' ||
        (corps.col >= 19 && corps.col <= 26 && corps.row >= 10 && corps.row <= 17);
      if (isArdennesPanzer) {
        corps.revealedToPlayer = true;
        corps.revealedTurnsRemaining = Math.max(corps.revealedTurnsRemaining, 2);
      }
    }
  } else if (id === 'bodenplatte_strike') {
    state.bodenplatteTurnsRemaining = Math.max(state.bodenplatteTurnsRemaining, 2);
    state.axisInternal.luftwaffeReadiness = 0;
  }
}

function isActionableDispatchTriggered(state: CampaignState, id: DispatchId): boolean {
  if (id === 'monty_fuel_low') {
    return state.montyConsecutiveLowFuelTurns >= 2;
  }
  if (id === 'patton_fuel_low') {
    return state.pattonPushedEastLowFuel;
  }
  if (id === 'bradley_transfer') {
    if (state.lastTransferredUsCorpsId === null) {
      return false;
    }
    const transferred = state.corps.find((c) => c.id === state.lastTransferredUsCorpsId);
    return transferred !== undefined && transferred.armyGroup === 'ag_21uk';
  }
  if (id === 'air_barons_protest') {
    return state.consecutiveLowStratBombTurns >= 3;
  }
  if (id === 'washington_slow') {
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    return state.turn >= 18 && paris?.owner !== 'allies' && antwerp?.owner !== 'allies';
  }
  if (id === 'de_gaulle_paris') {
    const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
    return paris?.owner === 'axis' && hasAlliedUnitNearParis(state, 2);
  }
  if (id === 'shell_ration') {
    const assaultCorpsCount = state.corps.filter(
      (c) => c.side === 'allies' && c.posture === 'assault',
    ).length;
    return state.turn >= 16 && assaultCorpsCount >= 3;
  }
  if (id === 'winter_alert') {
    return state.turn >= 22 && state.hqPolicies.shippingMix.winterGear < 20;
  }
  if (id === 'infantry_shortage') {
    const avgStrength = getAverageActiveAlliedStrength(state);
    return avgStrength !== null && avgStrength < 65;
  }
  if (id === 'final_push_berlin') {
    return state.turn >= 36 && hasAlliedDivisionEastOfRhine(state);
  }
  return false;
}

/**
 * Evaluates all 14 reactive teleprinter dispatches against live board state.
 * - Informational flashes (#10..#13) fire once per campaign and do NOT consume the 1-actionable/turn slot.
 * - Actionable dispatches (#1..#9, #14) obey max 1/turn, 4-turn per-sender cooldown,
 *   and strict priority + canonical order tie-breaking (FLASH > URGENT > ROUTINE, then #1..#14).
 */
export function evaluateDispatches(
  state: CampaignState,
  rng: RngLike,
): EvaluateDispatchesResult {
  const emittedDispatches: DispatchMessage[] = [];
  const events: GameEvent[] = [];

  // Phase A: 1-time Informational Flashes (#10..#13) — do NOT consume 1-actionable slot
  const infoChecks: readonly { readonly id: DispatchId; readonly check: () => boolean }[] = [
    {
      id: 'mulberry_storm',
      check: () =>
        state.overlordPlan.landingSite === 'normandy' &&
        state.overlordPlan.launchDate === '1944-06-06' &&
        state.turn >= 2 &&
        state.turn <= 4 &&
        (state.turn >= 3 || rng.chance(0.5)),
    },
    {
      id: 'ultra_panzer_buildup',
      check: () => {
        if (state.axisInternal.doctrine === 'winter_counterstroke') {
          return true;
        }
        const staffMods = resolveStaffModifiers(state.staff);
        return (
          staffMods.panzerWarningTurnsEarlier > 0 &&
          state.turn === 23 - staffMods.panzerWarningTurnsEarlier
        );
      },
    },
    {
      id: 'bodenplatte_strike',
      check: () => state.axisInternal.bodenplatteTriggered,
    },
    {
      id: 'westwall_alert',
      check: () => isWithinDistanceOfWestwall(state, 2),
    },
  ];

  for (const item of infoChecks) {
    if (state.activeEventsTriggered.includes(item.id)) {
      continue;
    }
    if (!item.check()) {
      continue;
    }
    const template = DISPATCH_TEMPLATES[item.id];
    state.activeEventsTriggered.push(item.id);
    applyInformationalFlashEffect(state, item.id);

    const msg = createDispatchInstance(state, template);
    state.dispatches.push(msg);
    emittedDispatches.push(msg);
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'DISPATCH_RECEIVED',
      payload: {
        dispatchId: msg.id,
        instanceId: msg.instanceId,
        from: msg.from,
        priority: msg.priority,
        requiresReply: msg.requiresReply,
      },
    });
  }

  // Phase B: Actionable Dispatches — max 1 actionable dispatch per turn
  const alreadyHasActionableThisTurn = state.dispatches.some(
    (d) => d.requiresReply && d.turnReceived === state.turn,
  );

  if (!alreadyHasActionableThisTurn) {
    const qualifying: DispatchTemplate[] = [];

    for (const id of DISPATCH_CANONICAL_ORDER) {
      const template = DISPATCH_TEMPLATES[id];
      if (!template.requiresReply) continue;
      if (template.oneTime && state.activeEventsTriggered.includes(id)) continue;
      if (hasUnresolvedDispatch(state, id)) continue;
      if (isSenderOnCooldown(state, template.from)) continue;
      if (!isActionableDispatchTriggered(state, id)) continue;
      qualifying.push(template);
    }

    if (qualifying.length > 0) {
      qualifying.sort(
        (a, b) =>
          PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
          a.canonicalOrder - b.canonicalOrder,
      );

      const chosen = qualifying[0];
      if (chosen !== undefined) {
        if (chosen.oneTime) {
          state.activeEventsTriggered.push(chosen.id);
        }
        state.dispatchSenderCooldowns[chosen.from] = state.turn;
        const msg = createDispatchInstance(state, chosen);
        state.dispatches.push(msg);
        emittedDispatches.push(msg);
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'DISPATCH_RECEIVED',
          payload: {
            dispatchId: msg.id,
            instanceId: msg.instanceId,
            from: msg.from,
            priority: msg.priority,
            requiresReply: msg.requiresReply,
          },
        });
      }
    }
  }

  return { dispatches: emittedDispatches, events };
}

/**
 * Applies the player's chosen reply option to an actionable dispatch and marks it resolved.
 */
export function applyDispatchReply(
  state: CampaignState,
  instanceId: string,
  optionId: string,
): ActionResult {
  const dispatch = state.dispatches.find((d) => d.instanceId === instanceId);
  if (dispatch === undefined) {
    return { ok: false, events: [], error: `Dispatch '${instanceId}' not found` };
  }
  if (!dispatch.requiresReply) {
    return { ok: false, events: [], error: 'Informational dispatch does not accept replies' };
  }
  if (dispatch.resolved) {
    return { ok: false, events: [], error: `Dispatch '${instanceId}' has already been resolved` };
  }

  const chosenOption = dispatch.options?.find((opt) => opt.id === optionId);
  if (chosenOption === undefined) {
    return {
      ok: false,
      events: [],
      error: `Invalid reply option '${optionId}' for dispatch '${dispatch.id}'`,
    };
  }

  const extraEvents: GameEvent[] = [];

  switch (chosenOption.applyEffectKey) {
    case 'monty_fuel_low:prioritize_north': {
      adjustStakeholderTrust(state, 'montgomery', 15);
      adjustStakeholderTrust(state, 'patton', -10);
      for (const corps of state.corps) {
        if (corps.side === 'allies' && corps.armyGroup === 'ag_21uk') {
          corps.fuelPriority = 'priority';
        }
      }
      state.montyConsecutiveLowFuelTurns = 0;
      break;
    }
    case 'monty_fuel_low:hold_broad_front': {
      adjustStakeholderTrust(state, 'montgomery', -10, { reason: 'fuel_starvation' });
      for (const corps of state.corps) {
        if (corps.side === 'allies') {
          corps.fuelPriority = 'normal';
        }
      }
      state.montyConsecutiveLowFuelTurns = 0;
      break;
    }
    case 'monty_fuel_low:reprimand': {
      adjustStakeholderTrust(state, 'montgomery', -18, { reason: 'fuel_starvation' });
      adjustStakeholderTrust(state, 'washington', 5);
      state.montyConsecutiveLowFuelTurns = 0;
      break;
    }

    case 'patton_fuel_low:feed_third_army': {
      adjustStakeholderTrust(state, 'patton', 15);
      adjustStakeholderTrust(state, 'montgomery', -10);
      const thirdArmyCorps = state.corps.filter(
        (c) => c.side === 'allies' && c.army === '3rd_us',
      );
      const targets =
        thirdArmyCorps.length > 0
          ? thirdArmyCorps
          : state.corps.filter((c) => c.side === 'allies' && c.armyGroup === 'ag_12us');
      for (const corps of targets) {
        corps.fuelPriority = 'priority';
      }
      state.pattonPushedEastLowFuel = false;
      break;
    }
    case 'patton_fuel_low:hold_line': {
      adjustStakeholderTrust(state, 'patton', -12);
      state.fuelPool = clampInt(state.fuelPool + 10, 0, 100);
      for (const corps of state.corps) {
        if (
          corps.side === 'allies' &&
          (corps.army === '3rd_us' ||
            (corps.armyGroup === 'ag_12us' && corps.supplyStatus === 'low_fuel'))
        ) {
          corps.fuelPriority = 'normal';
        }
      }
      state.pattonPushedEastLowFuel = false;
      break;
    }

    case 'bradley_transfer:confirm_temporary': {
      adjustStakeholderTrust(state, 'bradley', -5);
      adjustStakeholderTrust(state, 'montgomery', 10);
      const targetCorps =
        state.corps.find((c) => c.id === state.lastTransferredUsCorpsId) ??
        state.corps.find(
          (c) => c.side === 'allies' && c.nationality === 'US' && c.armyGroup === 'ag_21uk',
        );
      if (targetCorps !== undefined) {
        targetCorps.temporaryTransferReturn = {
          originalArmyGroup: 'ag_12us',
          turnsRemaining: 4,
        };
      }
      state.lastTransferredUsCorpsId = null;
      break;
    }
    case 'bradley_transfer:return_to_bradley': {
      adjustStakeholderTrust(state, 'bradley', 10);
      adjustStakeholderTrust(state, 'montgomery', -10);
      const targetCorps =
        state.corps.find((c) => c.id === state.lastTransferredUsCorpsId) ??
        state.corps.find(
          (c) => c.side === 'allies' && c.nationality === 'US' && c.armyGroup === 'ag_21uk',
        );
      if (targetCorps !== undefined) {
        targetCorps.armyGroup = 'ag_12us';
        targetCorps.crisisAuthorizedTransfer = false;
        targetCorps.crossNationalTransferTurns = 0;
        delete targetCorps.temporaryTransferReturn;
      }
      state.lastTransferredUsCorpsId = null;
      break;
    }

    case 'air_barons_protest:restore_autonomy': {
      state.bomberAutonomyLockTurns = 3;
      state.consecutiveLowStratBombTurns = 0;
      adjustStakeholderTrust(state, 'airBarons', 15);
      adjustStakeholderTrust(state, 'washington', 5);
      extraEvents.push(...trimExcessAirAllocations(state));
      break;
    }
    case 'air_barons_protest:override_ground_push': {
      adjustStakeholderTrust(state, 'airBarons', -15);
      adjustStakeholderTrust(state, 'washington', -5);
      state.consecutiveLowStratBombTurns = 0;
      break;
    }

    case 'washington_slow:request_extra_wave': {
      state.extraFuelWaveTurns = 2;
      adjustStakeholderTrust(state, 'washington', -10);
      break;
    }
    case 'washington_slow:assure_offensive': {
      adjustStakeholderTrust(state, 'washington', 5);
      state.marshallOffensiveDeadlineTurn = state.turn + 4;
      state.vpAtMarshallAssurance = computeAlliedVP(state);
      break;
    }

    case 'de_gaulle_paris:commit_liberate': {
      state.rearAreaStability = clampInt(state.rearAreaStability + 10, 0, 100);
      adjustStakeholderTrust(state, 'washington', 10);
      adjustStakeholderTrust(state, 'de_lattre', 10);

      const eligibleCorps = state.corps
        .filter(
          (c) =>
            c.side === 'allies' &&
            (c.nationality === 'FR' || c.nationality === 'US') &&
            !c.hasMoved,
        )
        .sort((a, b) => {
          const frRankA = a.nationality === 'FR' ? 0 : 1;
          const frRankB = b.nationality === 'FR' ? 0 : 1;
          const distA = hexDistance(a, PARIS_HEX);
          const distB = hexDistance(b, PARIS_HEX);
          return distA - distB || frRankA - frRankB || a.id.localeCompare(b.id);
        });

      const chosenCorps = eligibleCorps[0];
      if (chosenCorps !== undefined) {
        chosenCorps.hasMoved = true;
        for (const div of chosenCorps.divisions) {
          if (isActiveDivision(div)) {
            div.hasMoved = true;
          }
        }
      }
      break;
    }
    case 'de_gaulle_paris:bypass_north': {
      state.rearAreaStability = clampInt(state.rearAreaStability - 10, 0, 100);
      break;
    }

    case 'shell_ration:ration_front': {
      state.shellRationModTurns = 2;
      state.shellRationAttackDelta = -0.1;
      state.fuelPool = clampInt(state.fuelPool + 15, 0, 100);
      break;
    }
    case 'shell_ration:emergency_lift': {
      state.shellRationModTurns = 2;
      state.shellRationAttackDelta = 0.1;
      state.fuelPool = clampInt(state.fuelPool - 10, 0, 100);
      break;
    }

    case 'winter_alert:divert_coats': {
      const cur = state.hqPolicies.shippingMix;
      const targetWinter = Math.max(30, cur.winterGear);
      const needed = targetWinter - cur.winterGear;
      const fromFuel = Math.min(cur.fuelAmmo, needed);
      const fromRelief = Math.min(cur.civilianRelief, needed - fromFuel);
      state.hqPolicies.shippingMix = {
        fuelAmmo: cur.fuelAmmo - fromFuel,
        winterGear: cur.winterGear + fromFuel + fromRelief,
        civilianRelief: cur.civilianRelief - fromRelief,
      };
      state.fuelPool = clampInt(state.fuelPool - 10, 0, 100);
      break;
    }
    case 'winter_alert:stay_on_ammo': {
      state.winterAlertIgnored = true;
      break;
    }

    case 'infantry_shortage:comb_rear_area': {
      state.replacementPoints += 40;
      state.combRearDraftActive = true;
      state.rearAreaStability = clampInt(state.rearAreaStability - 5, 0, 100);
      break;
    }
    case 'infantry_shortage:request_us_draft': {
      adjustStakeholderTrust(state, 'washington', -10);
      state.pendingUsDraft = {
        turnsRemaining: 3,
        points: 50,
        minExp: 2,
      };
      break;
    }

    case 'final_push_berlin:push_ruhr_elbe': {
      adjustStakeholderTrust(state, 'washington', 10);
      state.fuelPool = clampInt(state.fuelPool + 10, 0, 100);
      state.finalPushSupplyBuffer = true;
      break;
    }
    case 'final_push_berlin:drive_hard_east': {
      adjustStakeholderTrust(state, 'washington', -5);
      state.berlinPrestigeBonus = true;

      const usCorps = state.corps.filter((c) => c.side === 'allies' && c.nationality === 'US');
      const axisDivs: Division[] = [];
      for (const c of state.corps) {
        if (c.side !== 'axis') continue;
        for (const d of c.divisions) {
          if (isActiveDivision(d)) axisDivs.push(d);
        }
      }

      const frontlineUs = usCorps.filter((c) =>
        c.divisions.some((d) => {
          if (!isActiveDivision(d)) return false;
          const tile = getHex(state.hexes, d.col, d.row);
          if (tile?.isEastOfRhine === true) return true;
          return axisDivs.some((ad) => hexDistance(d, ad) <= 2);
        }),
      );
      const affectedUs = frontlineUs.length > 0 ? frontlineUs : usCorps;
      for (const corps of affectedUs) {
        for (const div of corps.divisions) {
          if (isActiveDivision(div)) {
            div.fatigue = clampInt(div.fatigue + 10, 0, 100);
          }
        }
      }
      break;
    }

    default: {
      return {
        ok: false,
        events: [],
        error: `Unhandled dispatch reply effect '${chosenOption.applyEffectKey}'`,
      };
    }
  }

  dispatch.resolved = true;
  dispatch.chosenOptionId = chosenOption.id;

  return {
    ok: true,
    events: [
      ...extraEvents,
      {
        turn: state.turn,
        phase: state.phase,
        type: 'DISPATCH_REPLIED',
        payload: {
          dispatchId: dispatch.id,
          instanceId: dispatch.instanceId,
          optionId: chosenOption.id,
          from: dispatch.from,
        },
      },
    ],
  };
}

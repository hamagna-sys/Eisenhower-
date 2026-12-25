// Layer 3 — Seasonal Weather, Effective Division Power, Converging Combat Resolution,
// Deterministic Retreats, City Capture Hooks & Remagen Bridge Check.
// Mutually independent from ./dispatches.ts. Imports ONLY ./types.ts, ./hexMath.ts,
// and ../data/staffRoster.ts (strictly DOM-free, Node-builtin-free & deterministic).

import {
  ANTWERP_HEX,
  BRUSSELS_HEX,
  EXPERIENCE_MOD as BASE_EXPERIENCE_MOD,
  MAP_COLS,
  MAX_DIVISIONS_PER_CORPS,
  MAX_DIVISIONS_PER_HEX,
  PARIS_HEX,
  TERRAIN_DEFENSE_MOD as BASE_TERRAIN_DEFENSE_MOD,
  WEATHER_AIR_SCALE as BASE_WEATHER_AIR_SCALE,
} from './types.ts';
import type {
  CampaignState,
  CombatOddsPreview,
  CombatOutcomeBand,
  CombatResult,
  CommandStakeholderId,
  Corps,
  Division,
  ExperienceTier,
  GameEvent,
  HexCoord,
  HexTile,
  RngLike,
  SeasonType,
  Side,
  TerrainType,
  WeatherType,
} from './types.ts';
import {
  canStackCorpsHQAt,
  crossesRhine,
  crossesRiver,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getDirectionBetween,
  getHex,
  getNeighbors,
  hexDistance,
  hexKey,
  isActiveDivision,
  isArmoredClass,
  isDivisionCommandExempt,
  isDivisionInCommandRadius,
  isInBounds,
  isInEnemyZOC,
  isPassableTerrain,
  oppositeDirection,
  opposingSide,
  refreshCommandRadius,
  updateAntwerpPortStatus,
} from './hexMath.ts';
import { resolveStaffModifiers } from '../data/staffRoster.ts';

// ---------------------------------------------------------------------------
// Frozen Combat & Weather Constants
// ---------------------------------------------------------------------------

export interface WeatherWeights {
  readonly clear: number;
  readonly overcast: number;
  readonly rain_mud: number;
  readonly snow_freeze: number;
}

export const WEATHER_AIR_SCALE: Readonly<Record<WeatherType, number>> = Object.freeze({
  clear: BASE_WEATHER_AIR_SCALE.clear,
  rain_mud: BASE_WEATHER_AIR_SCALE.rain_mud,
  overcast: BASE_WEATHER_AIR_SCALE.overcast,
  snow_freeze: BASE_WEATHER_AIR_SCALE.snow_freeze,
});

export const SEASON_WEATHER_WEIGHTS: Readonly<Record<SeasonType, WeatherWeights>> = Object.freeze({
  summer: Object.freeze({ clear: 0.65, overcast: 0.25, rain_mud: 0.1, snow_freeze: 0.0 }),
  autumn: Object.freeze({ clear: 0.25, overcast: 0.35, rain_mud: 0.4, snow_freeze: 0.0 }),
  winter: Object.freeze({ clear: 0.15, overcast: 0.4, rain_mud: 0.1, snow_freeze: 0.35 }),
  spring: Object.freeze({ clear: 0.45, overcast: 0.35, rain_mud: 0.2, snow_freeze: 0.0 }),
});

export const EXPERIENCE_MOD: Readonly<Record<ExperienceTier, number>> = Object.freeze({
  1: BASE_EXPERIENCE_MOD[1],
  2: BASE_EXPERIENCE_MOD[2],
  3: BASE_EXPERIENCE_MOD[3],
  4: BASE_EXPERIENCE_MOD[4],
  5: BASE_EXPERIENCE_MOD[5],
});

export const TERRAIN_DEFENSE_MOD: Readonly<Record<TerrainType, number>> = Object.freeze({
  clear: BASE_TERRAIN_DEFENSE_MOD.clear,
  rough: BASE_TERRAIN_DEFENSE_MOD.rough,
  polder: BASE_TERRAIN_DEFENSE_MOD.polder,
  forest: BASE_TERRAIN_DEFENSE_MOD.forest,
  bocage: BASE_TERRAIN_DEFENSE_MOD.bocage,
  urban: BASE_TERRAIN_DEFENSE_MOD.urban,
  westwall: BASE_TERRAIN_DEFENSE_MOD.westwall,
  sea: BASE_TERRAIN_DEFENSE_MOD.sea,
  border_neutral: BASE_TERRAIN_DEFENSE_MOD.border_neutral,
});

export interface CombatBandSpec {
  readonly band: CombatOutcomeBand;
  readonly attackerStrengthLoss: number;
  readonly attackerFatigueGain: number;
  readonly defenderStrengthLoss: number;
  readonly defenderFatigueGain: number;
  readonly retreatHexes: 0 | 1 | 2;
  readonly shatterThreshold: number;
}

export const COMBAT_BAND_TABLE: Readonly<Record<CombatOutcomeBand, CombatBandSpec>> = Object.freeze(
  {
    repulsed: Object.freeze({
      band: 'repulsed',
      attackerStrengthLoss: 18,
      attackerFatigueGain: 20,
      defenderStrengthLoss: 6,
      defenderFatigueGain: 8,
      retreatHexes: 0,
      shatterThreshold: 0,
    }),
    stalemate: Object.freeze({
      band: 'stalemate',
      attackerStrengthLoss: 12,
      attackerFatigueGain: 15,
      defenderStrengthLoss: 10,
      defenderFatigueGain: 12,
      retreatHexes: 0,
      shatterThreshold: 0,
    }),
    breakthrough: Object.freeze({
      band: 'breakthrough',
      attackerStrengthLoss: 8,
      attackerFatigueGain: 12,
      defenderStrengthLoss: 16,
      defenderFatigueGain: 18,
      retreatHexes: 1,
      shatterThreshold: 0,
    }),
    decisive_retreat: Object.freeze({
      band: 'decisive_retreat',
      attackerStrengthLoss: 5,
      attackerFatigueGain: 10,
      defenderStrengthLoss: 25,
      defenderFatigueGain: 25,
      retreatHexes: 2,
      shatterThreshold: 0,
    }),
    overrun: Object.freeze({
      band: 'overrun',
      attackerStrengthLoss: 2,
      attackerFatigueGain: 6,
      defenderStrengthLoss: 40,
      defenderFatigueGain: 30,
      retreatHexes: 2,
      shatterThreshold: 15,
    }),
  },
);

export interface ValidatedUnitEntry {
  readonly division: Division;
  readonly corps: Corps;
}

export type AttackValidationResult =
  | {
      readonly ok: true;
      readonly attackerSide: Side;
      readonly targetHex: HexTile;
      readonly attackers: readonly ValidatedUnitEntry[];
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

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

function countActiveDivisions(corps: Corps): number {
  let count = 0;
  for (const div of corps.divisions) {
    if (isActiveDivision(div)) {
      count += 1;
    }
  }
  return count;
}

function isEffectiveInCommand(division: Division, parentCorps: Corps): boolean {
  if (isDivisionCommandExempt(division)) {
    return true;
  }
  return division.inCommandRadius && isDivisionInCommandRadius(division, parentCorps);
}

function resolveCombatCorpsStakeholder(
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

function matchesArmyGroupVisitBonus(
  corps: Pick<Corps, 'side' | 'armyGroup' | 'army'>,
  visitBonus: CampaignState['armyGroupVisitBonus'],
): boolean {
  if (visitBonus === null || corps.side !== 'allies') {
    return false;
  }
  if (visitBonus === 'montgomery') {
    return corps.armyGroup === 'ag_21uk';
  }
  if (visitBonus === 'patton') {
    return corps.army === '3rd_us';
  }
  if (visitBonus === 'bradley') {
    return corps.armyGroup === 'ag_12us';
  }
  return corps.armyGroup === 'ag_6us';
}

function findDivisionWithCorps(
  state: Pick<CampaignState, 'corps'>,
  divisionId: string,
): ValidatedUnitEntry | null {
  for (const corps of state.corps) {
    for (const division of corps.divisions) {
      if (division.id === divisionId) {
        return { division, corps };
      }
    }
  }
  return null;
}

function getActiveDefenderEntriesAt(
  state: Pick<CampaignState, 'corps'>,
  coord: HexCoord,
  defenderSide: Side,
): ValidatedUnitEntry[] {
  const entries: ValidatedUnitEntry[] = [];
  for (const corps of state.corps) {
    if (corps.side !== defenderSide) continue;
    for (const division of corps.divisions) {
      if (isActiveDivision(division) && division.col === coord.col && division.row === coord.row) {
        entries.push({ division, corps });
      }
    }
  }
  entries.sort((a, b) => a.division.id.localeCompare(b.division.id));
  return entries;
}

function removeDivisionFromCorps(corps: Corps, divisionId: string): void {
  const idx = corps.divisions.findIndex((d) => d.id === divisionId);
  if (idx >= 0) {
    corps.divisions.splice(idx, 1);
  }
}

function moveDivisionToDestroyed(
  state: CampaignState,
  corps: Corps,
  division: Division,
): void {
  if (division.side === 'allies' && division.strength > 0) {
    state.alliedStrengthLostThisTurn += division.strength;
  }
  division.strength = 0;
  removeDivisionFromCorps(corps, division.id);
  if (!state.destroyedDivisions.some((d) => d.id === division.id)) {
    state.destroyedDivisions.push(division);
  }
}

// ---------------------------------------------------------------------------
// 1. Seasonal Weather Model
// ---------------------------------------------------------------------------

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Maps an ISO date string (YYYY-MM-DD) to its canonical Western Front season.
 * Validates month integer in 1..12 and exact calendar day-of-month bounds (incl. leap years).
 */
export function getSeasonForDate(dateISO: string): SeasonType {
  const match = ISO_DATE_RE.exec(dateISO);
  if (match === null) {
    throw new RangeError(`Invalid ISO date string: '${dateISO}' (expected YYYY-MM-DD)`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Invalid month '${String(match[2])}' in ISO date '${dateISO}'`);
  }
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth: readonly number[] = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  const maxDay = daysInMonth[month - 1] ?? 31;
  if (!Number.isInteger(day) || day < 1 || day > maxDay) {
    throw new RangeError(`Invalid day '${String(match[3])}' in ISO date '${dateISO}'`);
  }
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  if (month === 12 || month === 1 || month === 2) return 'winter';
  return 'spring';
}

/**
 * Deterministic single-draw seasonal weather roll using injected SeededRNG.
 */
export function rollWeather(dateISO: string, rng: RngLike): WeatherType {
  const season = getSeasonForDate(dateISO);
  const weights = SEASON_WEATHER_WEIGHTS[season];
  const roll = rng.nextFloat();

  if (roll < weights.clear) {
    return 'clear';
  }
  if (roll < weights.clear + weights.overcast) {
    return 'overcast';
  }
  if (weights.snow_freeze <= 0 || roll < weights.clear + weights.overcast + weights.rain_mud) {
    return 'rain_mud';
  }
  return 'snow_freeze';
}

// ---------------------------------------------------------------------------
// 2. Effective Division Power & Complete Modifier Stack
// ---------------------------------------------------------------------------

/**
 * Base effective division power before operational, terrain, staff, or air modifiers.
 * Returns 0 for inactive (strength <= 0 or in-transit) divisions.
 */
export function computeRawDivisionPower(
  division: Pick<
    Division,
    'strength' | 'inTransitTurns' | 'fatigue' | 'experience' | 'attackBase' | 'defenseBase'
  >,
  role: 'attack' | 'defense',
): number {
  if (!isActiveDivision(division)) {
    return 0;
  }
  const baseStat = role === 'attack' ? division.attackBase : division.defenseBase;
  if (!Number.isFinite(baseStat) || baseStat <= 0) {
    return 0;
  }
  const strengthRatio = clamp(division.strength, 0, 100) / 100;
  const fatigueFactor = 1 - clamp(division.fatigue, 0, 100) / 200;
  const expMod = EXPERIENCE_MOD[division.experience];
  return baseStat * strengthRatio * fatigueFactor * expMod;
}

/**
 * Returns true iff the directed or reciprocal edge between `from` and `to`
 * is an intact or repaired Rhine bridge (cancelling river crossing penalties).
 */
export function isIntactRhineBridgeEdge(
  state: Pick<CampaignState, 'hexes' | 'rhineBridges'>,
  from: HexCoord,
  to: HexCoord,
): boolean {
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
      (bridge.status === 'intact' || bridge.status === 'repaired') &&
      ((bridge.col === from.col && bridge.row === from.row && bridge.edge === dir) ||
        (bridge.col === to.col && bridge.row === to.row && bridge.edge === opp)),
  );
}

/**
 * Computes target hex terrain + fort multiplier with Rhino Cutters override,
 * zero Westwall double-counting, and Carpet Bombing Prep reduction (floor 1.00).
 */
export function getHexDefenseMultiplier(
  state: CampaignState,
  targetHex: HexTile,
  attackerSide: Side,
  attackers: readonly Division[],
): number {
  if (!isPassableTerrain(targetHex.terrain)) {
    return Infinity;
  }

  let terrainMod = TERRAIN_DEFENSE_MOD[targetHex.terrain];

  if (
    targetHex.terrain === 'bocage' &&
    attackerSide === 'allies' &&
    state.hqPolicies.unlockedRequisitions.includes('rhino_cutters') &&
    attackers.some(
      (div) =>
        isActiveDivision(div) &&
        (div.nationality === 'US' || div.nationality === 'UK') &&
        (div.type === 'armored' || div.type === 'mechanized'),
    )
  ) {
    terrainMod = 1.15;
  }

  // Westwall 1.55x already embeds fortLevel=2 bunkers; never double-count fortMod on westwall.
  const fortMod = targetHex.terrain === 'westwall' ? 1.0 : 1 + targetHex.fortLevel * 0.1;

  if (
    targetHex.carpetBombedTurn === state.turn &&
    (targetHex.fortLevel > 0 || targetHex.terrain === 'westwall')
  ) {
    const staffMods = resolveStaffModifiers(state.staff);
    const reductionFactor = Math.round((1 - 0.2 * staffMods.strategicMissionMult) * 1000) / 1000;
    return Math.max(1.0, terrainMod * fortMod * reductionFactor);
  }

  return terrainMod * fortMod;
}

interface InternalAttackEval {
  readonly power: number;
  readonly artilleryReserveApplied: boolean;
  readonly casEligible: boolean;
}

function evaluateAttackContributionInternal(
  state: CampaignState,
  division: Division,
  parentCorps: Corps,
  targetHex: HexTile,
  defenders: readonly ValidatedUnitEntry[],
): InternalAttackEval {
  if (!isActiveDivision(division)) {
    return { power: 0, artilleryReserveApplied: false, casEligible: false };
  }
  if (parentCorps.posture === 'hold' || parentCorps.posture === 'refit') {
    return { power: 0, artilleryReserveApplied: false, casEligible: false };
  }

  let power = computeRawDivisionPower(division, 'attack');
  if (power <= 0) {
    return { power: 0, artilleryReserveApplied: false, casEligible: false };
  }

  // 1. Posture
  if (parentCorps.posture === 'assault') {
    power *= 1.25;
  }

  // 2. Supply
  if (division.supplyStatus === 'low_fuel') {
    power *= 0.75;
  } else if (division.supplyStatus === 'out_of_supply') {
    power *= 0.6;
  }

  // 3. Out-of-command (airborne drop supply exempt)
  const inCommand = isEffectiveInCommand(division, parentCorps);
  if (!inCommand) {
    power *= 0.8;
  }

  // 4. 5th-division Corps friction
  if (countActiveDivisions(parentCorps) >= MAX_DIVISIONS_PER_CORPS) {
    power *= 0.9;
  }

  // 5. Tactical Air (CAS)
  const anyDefenderShielded = defenders.some((d) => d.corps.luftwaffeShielded);
  const casEligible = inCommand && parentCorps.attachedAirWings > 0;
  if (casEligible) {
    const casPerWing = anyDefenderShielded ? 0.075 : 0.15;
    power *= 1 + parentCorps.attachedAirWings * casPerWing;
  }

  // 6. Per-attacker river crossing (cancelled by intact/repaired Rhine bridge)
  const fromCoord: HexCoord = { col: division.col, row: division.row };
  const toCoord: HexCoord = { col: targetHex.col, row: targetHex.row };
  if (
    crossesRiver(state.hexes, fromCoord, toCoord) &&
    !isIntactRhineBridgeEdge(state, fromCoord, toCoord)
  ) {
    const riverDivisor =
      division.side === 'allies' &&
      state.hqPolicies.unlockedRequisitions.includes('bailey_bridges')
        ? 1.12
        : 1.25;
    power /= riverDivisor;
  }

  let artilleryReserveApplied = false;

  if (division.side === 'allies') {
    // 7. Allied General Staff modifiers (via live staffRoster)
    const staffMods = resolveStaffModifiers(state.staff);
    if (parentCorps.posture === 'assault' && staffMods.assaultAttackMod !== 0) {
      power *= 1 + staffMods.assaultAttackMod;
    }
    if (
      parentCorps.posture === 'assault' &&
      parentCorps.nationality === 'US' &&
      staffMods.usAssaultAttackMod !== 0
    ) {
      power *= 1 + staffMods.usAssaultAttackMod;
    }
    if (division.recentlyReinforcedTurns > 0 && staffMods.newlyReinforcedAttackMod !== 0) {
      power *= 1 + staffMods.newlyReinforcedAttackMod;
    }
    if (
      staffMods.attackVsWeakenedMod !== 0 &&
      defenders.some(
        (d) => d.division.strength < 60 || d.division.supplyStatus !== 'supplied',
      )
    ) {
      power *= 1 + staffMods.attackVsWeakenedMod;
    }
    if (
      staffMods.armorAttackMod !== 0 &&
      (division.type === 'armored' || division.type === 'mechanized')
    ) {
      power *= 1 + staffMods.armorAttackMod;
    }

    // 8. Allied Ordnance Requisitions
    if (
      state.hqPolicies.unlockedRequisitions.includes('firefly_76mm') &&
      (division.type === 'armored' || division.type === 'mechanized') &&
      defenders.some((d) => isArmoredClass(d.division.type))
    ) {
      power *= 1.1;
    }
    if (
      state.hqPolicies.unlockedRequisitions.includes('artillery_reserve') &&
      state.hqPolicies.artilleryReserveCharges > 0 &&
      (parentCorps.posture === 'assault' || targetHex.terrain === 'westwall')
    ) {
      power *= 1.1;
      artilleryReserveApplied = true;
    }

    // 9. Command Trust, Commander's Flight Visit, Cross-National Transfer, Shell Ration, Tempo
    const stakeholder = resolveCombatCorpsStakeholder(parentCorps);
    if (
      stakeholder !== null &&
      state.hiddenRelationships.commanders[stakeholder].trustLevel > 70
    ) {
      power *= 1.1;
    }
    if (matchesArmyGroupVisitBonus(parentCorps, state.armyGroupVisitBonus)) {
      power *= 1.05;
    }
    if (parentCorps.crossNationalTransferTurns > 0 && !parentCorps.crisisAuthorizedTransfer) {
      power *= 0.95;
    }
    if (state.shellRationModTurns > 0) {
      if (state.shellRationAttackDelta < 0) {
        power *= 1 + state.shellRationAttackDelta;
      } else if (state.shellRationAttackDelta > 0 && parentCorps.posture === 'assault') {
        power *= 1 + state.shellRationAttackDelta;
      }
    }
    const rawTempo = state.hiddenRelationships.corpsTempoModifiers[parentCorps.id];
    if (rawTempo !== undefined && Number.isFinite(rawTempo)) {
      power *= clamp(rawTempo, 0.85, 1.2);
    }
  } else {
    // Axis attacker modifiers (side-agnostic combat support)
    if (state.axisInternal.readinessBonusTurns > 0) {
      power *= 1.15;
    }
    if (state.hiddenRelationships.obWestExploitBonus > 0) {
      power *= 1 + clamp(state.hiddenRelationships.obWestExploitBonus, 0, 0.2);
    }
  }

  return { power, artilleryReserveApplied, casEligible };
}

/**
 * Computes a single attacking division's full effective attack power contribution
 * against `targetHex` (including per-attacker river crossing, CAS, staff, and requisitions).
 */
export function computeAttackContribution(
  state: CampaignState,
  division: Division,
  parentCorps: Corps,
  targetHex: HexTile,
  defenders?: readonly Division[],
): number {
  const defenderSide = opposingSide(division.side);
  let defenderEntries: ValidatedUnitEntry[];
  if (defenders !== undefined) {
    defenderEntries = [];
    for (const defDiv of defenders) {
      const found = findDivisionWithCorps(state, defDiv.id);
      if (found !== null) {
        defenderEntries.push(found);
      } else {
        const fallbackCorps = state.corps.find((c) => c.id === defDiv.corpsId);
        if (fallbackCorps !== undefined) {
          defenderEntries.push({ division: defDiv, corps: fallbackCorps });
        }
      }
    }
  } else {
    defenderEntries = getActiveDefenderEntriesAt(state, targetHex, defenderSide);
  }
  return evaluateAttackContributionInternal(
    state,
    division,
    parentCorps,
    targetHex,
    defenderEntries,
  ).power;
}

/**
 * Computes a single defending division's effective defense power contribution
 * (before multiplying the hex defense sum by `getHexDefenseMultiplier`).
 */
export function computeDefenseContribution(
  state: CampaignState,
  division: Division,
  parentCorps: Corps,
  attackerCorpsList?: readonly Corps[],
): number {
  let power = computeRawDivisionPower(division, 'defense');
  if (power <= 0) {
    return 0;
  }

  // 1. Posture
  if (parentCorps.posture === 'hold') {
    power *= 1.2;
  } else if (parentCorps.posture === 'assault') {
    power *= 0.85;
  } else if (parentCorps.posture === 'refit') {
    power *= 0.75;
  }

  // 2. Supply (low_fuel stays 1.00 on defense; out_of_supply is 0.75)
  if (division.supplyStatus === 'out_of_supply') {
    power *= 0.75;
  }

  // 3. Out-of-command (airborne drop exempt)
  const inCommand = isEffectiveInCommand(division, parentCorps);
  if (!inCommand) {
    power *= 0.8;
  }

  // 4. 5th-division Corps friction
  if (countActiveDivisions(parentCorps) >= MAX_DIVISIONS_PER_CORPS) {
    power *= 0.9;
  }

  // 5. Defensive CAS (eligible only if in-command)
  if (inCommand && parentCorps.attachedAirWings > 0) {
    const anyAttackerShielded = Boolean(attackerCorpsList?.some((c) => c.luftwaffeShielded));
    const casPerWing = anyAttackerShielded ? 0.075 : 0.15;
    power *= 1 + parentCorps.attachedAirWings * casPerWing;
  }

  // 6. Crisis US->UK defensive coordination (+10%)
  if (
    division.side === 'allies' &&
    parentCorps.crisisAuthorizedTransfer &&
    parentCorps.armyGroup === 'ag_21uk'
  ) {
    power *= 1.1;
  }

  // 7. Axis June 19 readiness window (+15%)
  if (division.side === 'axis' && state.axisInternal.readinessBonusTurns > 0) {
    power *= 1.15;
  }

  return power;
}

// ---------------------------------------------------------------------------
// 3. Continuous Outcome Band Classification & Attack Validation
// ---------------------------------------------------------------------------

/**
 * Classifies combat odds across 5 continuous bands with zero gaps:
 * < 0.70 repulsed | [0.70, 1.20) stalemate | [1.20, 1.80) breakthrough |
 * [1.80, 2.50] decisive_retreat | > 2.50 overrun
 */
export function classifyCombatOutcome(odds: number): CombatOutcomeBand {
  if (!Number.isFinite(odds) || odds < 0.7) {
    return 'repulsed';
  }
  if (odds < 1.2) {
    return 'stalemate';
  }
  if (odds < 1.8) {
    return 'breakthrough';
  }
  if (odds <= 2.5) {
    return 'decisive_retreat';
  }
  return 'overrun';
}

/**
 * Validates that a multi-division attack declaration is legal on the current board.
 */
export function validateAttackOrder(
  state: CampaignState,
  attackerDivisionIds: readonly string[],
  targetCoord: HexCoord,
): AttackValidationResult {
  if (attackerDivisionIds.length === 0) {
    return { ok: false, error: 'At least one attacking division is required' };
  }

  const seenIds = new Set<string>();
  for (const id of attackerDivisionIds) {
    if (seenIds.has(id)) {
      return { ok: false, error: `Duplicate attacker division ID: '${id}'` };
    }
    seenIds.add(id);
  }

  if (!isInBounds(targetCoord.col, targetCoord.row)) {
    return {
      ok: false,
      error: `Target hex (${String(targetCoord.col)},${String(targetCoord.row)}) is out of bounds`,
    };
  }
  const targetHex = getHex(state.hexes, targetCoord.col, targetCoord.row);
  if (targetHex === undefined || !isPassableTerrain(targetHex.terrain)) {
    return {
      ok: false,
      error: `Target hex (${String(targetCoord.col)},${String(targetCoord.row)}) is impassable`,
    };
  }

  const attackers: ValidatedUnitEntry[] = [];
  let attackerSide: Side | null = null;

  for (const id of attackerDivisionIds) {
    const entry = findDivisionWithCorps(state, id);
    if (entry === null) {
      return { ok: false, error: `Attacking division '${id}' not found` };
    }
    if (!isActiveDivision(entry.division)) {
      return {
        ok: false,
        error: `Attacking division '${id}' is inactive (strength 0 or in transit)`,
      };
    }
    if (entry.division.hasAttacked) {
      return {
        ok: false,
        error: `Attacking division '${id}' has already attacked this turn`,
      };
    }
    if (attackerSide === null) {
      attackerSide = entry.division.side;
    } else if (entry.division.side !== attackerSide) {
      return { ok: false, error: 'All attacking divisions must belong to the same side' };
    }
    if (entry.corps.posture === 'hold' || entry.corps.posture === 'refit') {
      return {
        ok: false,
        error: `Division '${id}' cannot attack while parent Corps '${entry.corps.id}' is in '${entry.corps.posture}' posture`,
      };
    }
    if (hexDistance(entry.division, targetCoord) !== 1) {
      return {
        ok: false,
        error: `Attacking division '${id}' is not adjacent to target hex (${String(targetCoord.col)},${String(targetCoord.row)})`,
      };
    }
    attackers.push(entry);
  }

  if (attackerSide === null) {
    return { ok: false, error: 'Unable to determine attacking side' };
  }

  if (
    getActiveDivisionsAt(state, targetCoord, attackerSide).length > 0 ||
    getCorpsHQsAt(state, targetCoord, attackerSide).length > 0
  ) {
    return {
      ok: false,
      error: `Target hex (${String(targetCoord.col)},${String(targetCoord.row)}) is already occupied by friendly units`,
    };
  }

  const enemySide = opposingSide(attackerSide);
  if (
    targetHex.owner === attackerSide &&
    getActiveDivisionsAt(state, targetCoord, enemySide).length === 0 &&
    getCorpsHQsAt(state, targetCoord, enemySide).length === 0
  ) {
    return {
      ok: false,
      error: `Target hex (${String(targetCoord.col)},${String(targetCoord.row)}) is already friendly-owned with no enemy units`,
    };
  }

  return {
    ok: true,
    attackerSide,
    targetHex,
    attackers,
  };
}

// ---------------------------------------------------------------------------
// 4. Pure Odds Preview (Zero State Mutation, Zero RNG Consumption)
// ---------------------------------------------------------------------------

export function previewCombatOdds(
  state: CampaignState,
  attackerDivisionIds: readonly string[],
  targetCoord: HexCoord,
): CombatOddsPreview {
  const validation = validateAttackOrder(state, attackerDivisionIds, targetCoord);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const { attackerSide, targetHex, attackers } = validation;
  const defenderSide = opposingSide(attackerSide);
  const defenders = getActiveDefenderEntriesAt(state, targetCoord, defenderSide);

  let totalAttackPower = 0;
  for (const entry of attackers) {
    totalAttackPower += evaluateAttackContributionInternal(
      state,
      entry.division,
      entry.corps,
      targetHex,
      defenders,
    ).power;
  }

  if (defenders.length === 0) {
    return {
      expectedOdds: 99,
      minOdds: 99,
      maxOdds: 99,
      expectedBand: 'overrun',
      totalAttackPower,
      totalDefensePower: 0,
      unopposed: true,
    };
  }

  const attackerCorpsList = attackers.map((a) => a.corps);
  const attackerDivs = attackers.map((a) => a.division);
  let rawDefenseSum = 0;
  for (const defEntry of defenders) {
    rawDefenseSum += computeDefenseContribution(
      state,
      defEntry.division,
      defEntry.corps,
      attackerCorpsList,
    );
  }
  const hexMult = getHexDefenseMultiplier(state, targetHex, attackerSide, attackerDivs);
  const totalDefensePower = rawDefenseSum * hexMult;

  const safeDefense = Math.max(0.01, totalDefensePower);
  const expectedOdds = Math.min(99, Math.max(0, totalAttackPower / safeDefense));
  const minOdds = Math.min(99, expectedOdds * 0.9);
  const maxOdds = Math.min(99, expectedOdds * 1.1);
  const expectedBand = classifyCombatOutcome(expectedOdds);

  return {
    expectedOdds,
    minOdds,
    maxOdds,
    expectedBand,
    totalAttackPower,
    totalDefensePower,
    unopposed: false,
  };
}

// ---------------------------------------------------------------------------
// 5. Deterministic Retreats, HQ Displacement, Capture Hooks & Remagen Check
// ---------------------------------------------------------------------------

function getFriendlySupplySources(state: CampaignState, side: Side): HexCoord[] {
  const sources: HexCoord[] = [];
  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain) || tile.owner !== side) continue;
    const isSource =
      side === 'allies'
        ? tile.portCapacity > 0 && tile.portActive
        : tile.supplySource === 'axis';
    if (isSource) {
      sources.push({ col: tile.col, row: tile.row });
    }
  }
  return sources;
}

function minDistanceToSupply(coord: HexCoord, sources: readonly HexCoord[], side: Side): number {
  if (sources.length === 0) {
    return side === 'axis' ? MAP_COLS - 1 - coord.col : coord.col;
  }
  let best = Infinity;
  for (const src of sources) {
    const dist = hexDistance(coord, src);
    if (dist < best) {
      best = dist;
    }
  }
  return best;
}

/**
 * Deterministically selects the best legal 1-hex retreat destination for `division`
 * from `fromCoord`: adjacent passable hex, not enemy-occupied, not in enemy ZOC,
 * < 2 friendly active divisions, preferring friendly-owned hexes closest to nearest
 * friendly supply source with strict tie-break `(isFriendlyOwned ? 0 : 1, distToSupply, row, col)`.
 */
export function findBestRetreatHex(
  state: CampaignState,
  division: Pick<Division, 'id' | 'side'>,
  fromCoord: HexCoord,
  excludedCoords: readonly HexCoord[] = [],
): HexCoord | null {
  const enemy = opposingSide(division.side);
  const supplySources = getFriendlySupplySources(state, division.side);
  const excludedKeys = new Set(excludedCoords.map((c) => hexKey(c.col, c.row)));

  interface RetreatCandidate {
    readonly coord: HexCoord;
    readonly ownedRank: number;
    readonly distToSupply: number;
  }

  const candidates: RetreatCandidate[] = [];
  for (const { coord } of getNeighbors(fromCoord)) {
    if (excludedKeys.has(hexKey(coord.col, coord.row))) {
      continue;
    }
    const tile = getHex(state.hexes, coord.col, coord.row);
    if (tile === undefined || !isPassableTerrain(tile.terrain)) {
      continue;
    }
    if (
      getActiveDivisionsAt(state, coord, enemy).length > 0 ||
      getCorpsHQsAt(state, coord, enemy).length > 0
    ) {
      continue;
    }
    if (isInEnemyZOC(state, coord, division.side)) {
      continue;
    }
    const friendlyActive = getActiveDivisionsAt(state, coord, division.side).filter(
      (d) => d.id !== division.id,
    );
    if (friendlyActive.length >= MAX_DIVISIONS_PER_HEX) {
      continue;
    }

    candidates.push({
      coord,
      ownedRank: tile.owner === division.side ? 0 : 1,
      distToSupply: minDistanceToSupply(coord, supplySources, division.side),
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort(
    (a, b) =>
      a.ownedRank - b.ownedRank ||
      a.distToSupply - b.distToSupply ||
      a.coord.row - b.coord.row ||
      a.coord.col - b.coord.col,
  );

  const chosen = candidates[0];
  return chosen !== undefined ? chosen.coord : null;
}

function displaceEnemyCorpsHQ(
  state: CampaignState,
  hq: Corps,
  fromCoord: HexCoord,
  events: GameEvent[],
): void {
  const supplySources = getFriendlySupplySources(state, hq.side);

  interface DisplacementCandidate {
    readonly coord: HexCoord;
    readonly tier: number; // 0: friendly & non-ZOC, 1: friendly & ZOC, 2: any legal non-enemy hex
    readonly distFromOrigin: number;
    readonly distToSupply: number;
  }

  const candidates: DisplacementCandidate[] = [];
  for (const tile of state.hexes) {
    if (tile.col === fromCoord.col && tile.row === fromCoord.row) continue;
    if (!isPassableTerrain(tile.terrain)) continue;
    const coord: HexCoord = { col: tile.col, row: tile.row };
    if (!canStackCorpsHQAt(state, coord, hq)) continue;

    const isOwned = tile.owner === hq.side;
    const inZoc = isInEnemyZOC(state, coord, hq.side);
    const tier = isOwned ? (inZoc ? 1 : 0) : 2;
    candidates.push({
      coord,
      tier,
      distFromOrigin: hexDistance(fromCoord, coord),
      distToSupply: minDistanceToSupply(coord, supplySources, hq.side),
    });
  }

  candidates.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.distFromOrigin - b.distFromOrigin ||
      a.distToSupply - b.distToSupply ||
      a.coord.row - b.coord.row ||
      a.coord.col - b.coord.col,
  );

  const dest = candidates[0];
  if (dest !== undefined) {
    hq.col = dest.coord.col;
    hq.row = dest.coord.row;
    const destTile = getHex(state.hexes, dest.coord.col, dest.coord.row);
    if (destTile !== undefined && destTile.owner !== hq.side) {
      destTile.owner = hq.side;
      updateAntwerpPortStatus(state);
    }
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'CORPS_HQ_DISPLACED',
      payload: {
        corpsId: hq.id,
        side: hq.side,
        from: { col: fromCoord.col, row: fromCoord.row },
        to: { col: dest.coord.col, row: dest.coord.row },
      },
    });
  }
}

/**
 * Executes the one-time 15% Remagen bridge intact check the first time an Allied unit
 * crosses a Rhine river edge. Records an intact or blown RhineBridgeRecord.
 */
export function checkRemagenBridgeCrossing(
  state: CampaignState,
  fromCoord: HexCoord,
  toCoord: HexCoord,
  rng: RngLike,
): GameEvent[] {
  if (state.remagenChecked) {
    return [];
  }
  if (!crossesRhine(state.hexes, fromCoord, toCoord)) {
    return [];
  }
  const edge = getDirectionBetween(fromCoord, toCoord);
  if (edge === null) {
    return [];
  }

  state.remagenChecked = true;
  const intact = rng.chance(0.15);

  if (intact) {
    state.rhineBridges.push({
      col: fromCoord.col,
      row: fromCoord.row,
      edge,
      status: 'intact',
      repairTurnsRemaining: 0,
    });
    state.remagenIntactHex = { col: toCoord.col, row: toCoord.row };
    state.battleLog.push(
      `Rhine crossing at (${String(toCoord.col)},${String(toCoord.row)}): bridge seized intact before demolition!`,
    );
    return [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'REMAGEN_BRIDGE_INTACT',
        payload: {
          from: { col: fromCoord.col, row: fromCoord.row },
          to: { col: toCoord.col, row: toCoord.row },
          edge,
        },
      },
    ];
  }

  const repairTurnsRemaining = state.hqPolicies.shippingMix.winterGear >= 60 ? 1 : 2;
  state.rhineBridges.push({
    col: fromCoord.col,
    row: fromCoord.row,
    edge,
    status: 'blown',
    repairTurnsRemaining,
  });
  state.battleLog.push(
    `Rhine crossing at (${String(toCoord.col)},${String(toCoord.row)}): OB West demolished the span; engineer bridging underway.`,
  );
  return [
    {
      turn: state.turn,
      phase: state.phase,
      type: 'REMAGEN_BRIDGE_BLOWN',
      payload: {
        from: { col: fromCoord.col, row: fromCoord.row },
        to: { col: toCoord.col, row: toCoord.row },
        edge,
        repairTurnsRemaining,
      },
    },
  ];
}

/**
 * Runs city liberation, Antwerp/Scheldt port evaluation, and Remagen crossing hooks
 * when `targetHex` changes hands to `capturingSide`.
 */
export function handleHexCapture(
  state: CampaignState,
  targetHex: HexTile,
  capturingSide: Side,
  events: GameEvent[],
  advanceOrigins?: readonly HexCoord[],
  rng?: RngLike,
): void {
  if (capturingSide === 'allies') {
    const staffMods = resolveStaffModifiers(state.staff);

    if (
      targetHex.col === PARIS_HEX.col &&
      targetHex.row === PARIS_HEX.row &&
      !state.activeEventsTriggered.includes('paris_liberated')
    ) {
      state.activeEventsTriggered.push('paris_liberated');
      const wash = state.hiddenRelationships.commanders.washington;
      wash.trustLevel = clampInt(wash.trustLevel + 10 + staffMods.liberationTrustBonus, 0, 100);
      targetHex.railDamaged = false;
      state.battleLog.push(
        'Paris liberated! Major rail junctions restored and Allied coalition morale surges.',
      );
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'PARIS_LIBERATED',
        payload: {
          col: targetHex.col,
          row: targetHex.row,
          cityName: targetHex.cityName ?? 'Paris',
          vpValue: targetHex.vpValue,
        },
      });
    } else if (
      targetHex.col === BRUSSELS_HEX.col &&
      targetHex.row === BRUSSELS_HEX.row &&
      !state.activeEventsTriggered.includes('brussels_liberated')
    ) {
      state.activeEventsTriggered.push('brussels_liberated');
      if (staffMods.liberationTrustBonus > 0) {
        const wash = state.hiddenRelationships.commanders.washington;
        wash.trustLevel = clampInt(wash.trustLevel + staffMods.liberationTrustBonus, 0, 100);
      }
      state.battleLog.push('Brussels liberated by Allied forces.');
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'CITY_CAPTURED',
        payload: {
          col: targetHex.col,
          row: targetHex.row,
          cityName: targetHex.cityName ?? 'Brussels',
          vpValue: targetHex.vpValue,
        },
      });
    } else if (
      targetHex.col === ANTWERP_HEX.col &&
      targetHex.row === ANTWERP_HEX.row &&
      !state.activeEventsTriggered.includes('antwerp_captured')
    ) {
      state.activeEventsTriggered.push('antwerp_captured');
      updateAntwerpPortStatus(state);
      state.battleLog.push(
        targetHex.portActive
          ? 'Antwerp captured with Scheldt approaches cleared — major port facilities active.'
          : 'Antwerp captured; port remains closed until Scheldt estuary approaches are cleared.',
      );
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'CITY_CAPTURED',
        payload: {
          col: targetHex.col,
          row: targetHex.row,
          cityName: targetHex.cityName ?? 'Antwerp',
          vpValue: targetHex.vpValue,
          portActive: targetHex.portActive,
        },
      });
    } else if (targetHex.vpValue > 0) {
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'CITY_CAPTURED',
        payload: {
          col: targetHex.col,
          row: targetHex.row,
          cityName: targetHex.cityName ?? 'Objective',
          vpValue: targetHex.vpValue,
        },
      });
    }

    // Always re-evaluate Scheldt -> Antwerp port status in case (18,7) or (18,8) just flipped.
    updateAntwerpPortStatus(state);

    if (rng !== undefined && advanceOrigins !== undefined && !state.remagenChecked) {
      for (const origin of advanceOrigins) {
        if (crossesRhine(state.hexes, origin, targetHex)) {
          const remagenEvents = checkRemagenBridgeCrossing(state, origin, targetHex, rng);
          events.push(...remagenEvents);
          break;
        }
      }
    }
  } else {
    updateAntwerpPortStatus(state);
  }
}

// ---------------------------------------------------------------------------
// 6. Full Combat Resolution (`resolveCombat`)
// ---------------------------------------------------------------------------

/**
 * Resolves a single converging multi-division battle against `targetCoord`,
 * mutating `state` deterministically via `rng`.
 */
export function resolveCombat(
  state: CampaignState,
  attackerDivisionIds: readonly string[],
  targetCoord: HexCoord,
  rng: RngLike,
): CombatResult {
  const validation = validateAttackOrder(state, attackerDivisionIds, targetCoord);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const { attackerSide, targetHex, attackers } = validation;
  const defenderSide = opposingSide(attackerSide);
  const defenders = getActiveDefenderEntriesAt(state, targetCoord, defenderSide);
  const events: GameEvent[] = [];

  const attackerIds = attackers.map((a) => a.division.id);
  const defenderIds = defenders.map((d) => d.division.id);

  // Unopposed / solo-HQ target guard — zero division by zero!
  if (defenders.length === 0) {
    for (const entry of attackers) {
      entry.division.hasAttacked = true;
      entry.corps.hasAttacked = true;
    }

    const enemyHQs = getCorpsHQsAt(state, targetCoord, defenderSide);
    for (const hq of enemyHQs) {
      displaceEnemyCorpsHQ(state, hq, targetCoord, events);
    }

    const advanceOrigins: HexCoord[] = [];
    let advancedCount = 0;
    for (const entry of attackers) {
      if (advancedCount >= MAX_DIVISIONS_PER_HEX) break;
      advanceOrigins.push({ col: entry.division.col, row: entry.division.row });
      entry.division.col = targetCoord.col;
      entry.division.row = targetCoord.row;
      advancedCount += 1;
    }

    const wasCapturedFromOther = targetHex.owner !== attackerSide;
    targetHex.owner = attackerSide;
    if (attackerSide === 'allies' && wasCapturedFromOther) {
      state.alliedHexesCapturedThisTurn += 1;
    }

    handleHexCapture(state, targetHex, attackerSide, events, advanceOrigins, rng);
    refreshCommandRadius(state);

    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'HEX_CAPTURED',
      payload: {
        col: targetCoord.col,
        row: targetCoord.row,
        newOwner: attackerSide,
        unopposed: true,
      },
    });
    state.battleLog.push(
      `Unopposed advance into (${String(targetCoord.col)},${String(targetCoord.row)})${targetHex.cityName !== undefined ? ` [${targetHex.cityName}]` : ''}.`,
    );

    return {
      outcome: 'overrun',
      odds: 99,
      variance: 1,
      unopposed: true,
      targetHex: { col: targetCoord.col, row: targetCoord.row },
      hexCaptured: true,
      attackerIds,
      defenderIds: [],
      retreatedDefenderIds: [],
      surrenderedDefenderIds: [],
      shatteredDefenderIds: [],
      events,
    };
  }

  // Opposed combat calculation
  let totalAttackPower = 0;
  let artilleryReserveApplied = false;
  const casEligibleCorps = new Map<string, Corps>();

  for (const entry of attackers) {
    const evaluated = evaluateAttackContributionInternal(
      state,
      entry.division,
      entry.corps,
      targetHex,
      defenders,
    );
    totalAttackPower += evaluated.power;
    if (evaluated.artilleryReserveApplied) {
      artilleryReserveApplied = true;
    }
    if (evaluated.casEligible) {
      casEligibleCorps.set(entry.corps.id, entry.corps);
    }
  }

  const attackerCorpsList = attackers.map((a) => a.corps);
  const attackerDivs = attackers.map((a) => a.division);
  let rawDefenseSum = 0;
  for (const defEntry of defenders) {
    rawDefenseSum += computeDefenseContribution(
      state,
      defEntry.division,
      defEntry.corps,
      attackerCorpsList,
    );
  }
  const hexMult = getHexDefenseMultiplier(state, targetHex, attackerSide, attackerDivs);
  const totalDefensePower = rawDefenseSum * hexMult;

  const safeDefense = Math.max(0.01, totalDefensePower);
  const baseOdds = Math.min(99, Math.max(0, totalAttackPower / safeDefense));
  const variance = rng.range(0.9, 1.1);
  const finalOdds = Math.min(99, baseOdds * variance);
  const outcome = classifyCombatOutcome(finalOdds);
  const bandSpec = COMBAT_BAND_TABLE[outcome];

  const staffMods = resolveStaffModifiers(state.staff);
  let defenderStrengthLoss = bandSpec.defenderStrengthLoss;

  // G-3 Harold Bull (-10% Armored Corps breakthrough bonus) on breakthrough/decisive/overrun
  const hasArmoredLead = attackers.some((a) => a.division.type === 'armored');
  if (
    attackerSide === 'allies' &&
    staffMods.armoredBreakthroughMod < 0 &&
    hasArmoredLead &&
    (outcome === 'breakthrough' || outcome === 'decisive_retreat' || outcome === 'overrun')
  ) {
    defenderStrengthLoss = Math.round(
      defenderStrengthLoss * (1 + staffMods.armoredBreakthroughMod),
    );
  }

  // Unique attacking Corps CAS fatigue applied to surviving defenders (never double-counted per Corps)
  const anyDefenderShielded = defenders.some((d) => d.corps.luftwaffeShielded);
  let totalCasWings = 0;
  for (const corps of casEligibleCorps.values()) {
    totalCasWings += corps.attachedAirWings;
  }
  const casFatiguePerWing = anyDefenderShielded ? 5 : 10;
  const casBonusFatigue = totalCasWings * casFatiguePerWing;

  // Decrement Artillery Reserve charges once per battle if applied
  if (artilleryReserveApplied) {
    state.hqPolicies.artilleryReserveCharges = Math.max(
      0,
      state.hqPolicies.artilleryReserveCharges - 1,
    );
  }

  // Apply losses & fatigue to attackers
  const survivingAttackers: ValidatedUnitEntry[] = [];
  for (const entry of attackers) {
    const prevStrength = entry.division.strength;
    entry.division.strength = clampInt(
      entry.division.strength - bandSpec.attackerStrengthLoss,
      0,
      100,
    );
    const lost = prevStrength - entry.division.strength;
    if (entry.division.side === 'allies') {
      state.alliedStrengthLostThisTurn += lost;
    }
    const assaultExtraFatigue = entry.corps.posture === 'assault' ? 5 : 0;
    entry.division.fatigue = clampInt(
      entry.division.fatigue + bandSpec.attackerFatigueGain + assaultExtraFatigue,
      0,
      100,
    );
    entry.division.hasAttacked = true;
    entry.corps.hasAttacked = true;

    if (entry.division.strength <= 0) {
      moveDivisionToDestroyed(state, entry.corps, entry.division);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'DIVISION_DESTROYED',
        payload: { divisionId: entry.division.id, side: entry.division.side },
      });
    } else {
      survivingAttackers.push(entry);
    }
  }

  // Apply losses, fatigue & shatter check to defenders
  const retreatedDefenderIds: string[] = [];
  const surrenderedDefenderIds: string[] = [];
  const shatteredDefenderIds: string[] = [];
  const survivingDefenders: ValidatedUnitEntry[] = [];

  for (const defEntry of defenders) {
    const prevStrength = defEntry.division.strength;
    defEntry.division.strength = clampInt(
      defEntry.division.strength - defenderStrengthLoss,
      0,
      100,
    );
    const lost = prevStrength - defEntry.division.strength;
    if (defEntry.division.side === 'allies') {
      state.alliedStrengthLostThisTurn += lost;
    }
    defEntry.division.fatigue = clampInt(
      defEntry.division.fatigue + bandSpec.defenderFatigueGain + casBonusFatigue,
      0,
      100,
    );

    if (defEntry.division.strength <= 0) {
      moveDivisionToDestroyed(state, defEntry.corps, defEntry.division);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'DIVISION_DESTROYED',
        payload: { divisionId: defEntry.division.id, side: defEntry.division.side },
      });
    } else if (
      bandSpec.shatterThreshold > 0 &&
      defEntry.division.strength <= bandSpec.shatterThreshold
    ) {
      moveDivisionToDestroyed(state, defEntry.corps, defEntry.division);
      shatteredDefenderIds.push(defEntry.division.id);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'DIVISION_SHATTERED',
        payload: { divisionId: defEntry.division.id, side: defEntry.division.side },
      });
    } else {
      survivingDefenders.push(defEntry);
    }
  }

  // Execute retreats & capture when outcome forces defender displacement
  let hexCaptured = false;
  if (bandSpec.retreatHexes > 0) {
    for (const defEntry of survivingDefenders) {
      const step1 = findBestRetreatHex(state, defEntry.division, targetCoord);
      if (step1 === null) {
        moveDivisionToDestroyed(state, defEntry.corps, defEntry.division);
        surrenderedDefenderIds.push(defEntry.division.id);
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'DIVISION_SURRENDERED',
          payload: {
            divisionId: defEntry.division.id,
            side: defEntry.division.side,
            coord: { col: targetCoord.col, row: targetCoord.row },
          },
        });
        continue;
      }

      defEntry.division.col = step1.col;
      defEntry.division.row = step1.row;
      const step1Tile = getHex(state.hexes, step1.col, step1.row);
      if (step1Tile !== undefined && step1Tile.owner !== defEntry.division.side) {
        step1Tile.owner = defEntry.division.side;
        handleHexCapture(state, step1Tile, defEntry.division.side, events);
      }

      if (bandSpec.retreatHexes === 2) {
        const step2 = findBestRetreatHex(state, defEntry.division, step1, [targetCoord]);
        if (step2 !== null) {
          defEntry.division.col = step2.col;
          defEntry.division.row = step2.row;
          const step2Tile = getHex(state.hexes, step2.col, step2.row);
          if (step2Tile !== undefined && step2Tile.owner !== defEntry.division.side) {
            step2Tile.owner = defEntry.division.side;
            handleHexCapture(state, step2Tile, defEntry.division.side, events);
          }
        }
      }

      retreatedDefenderIds.push(defEntry.division.id);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'DIVISION_RETREATED',
        payload: {
          divisionId: defEntry.division.id,
          side: defEntry.division.side,
          from: { col: targetCoord.col, row: targetCoord.row },
          to: { col: defEntry.division.col, row: defEntry.division.row },
        },
      });
    }

    // Displace any remaining enemy Corps HQ(s) on targetHex so zero mixed-side hexes ever exist
    const remainingEnemyHQs = getCorpsHQsAt(state, targetCoord, defenderSide);
    for (const hq of remainingEnemyHQs) {
      displaceEnemyCorpsHQ(state, hq, targetCoord, events);
    }

    // Advance up to MAX_DIVISIONS_PER_HEX surviving attackers into captured hex
    const advanceOrigins: HexCoord[] = [];
    let advancedCount = 0;
    const grantSpearheadExploit =
      outcome === 'decisive_retreat' &&
      attackerSide === 'allies' &&
      staffMods.decisiveBreakthroughBonusHex > 0;

    for (const entry of survivingAttackers) {
      if (advancedCount >= MAX_DIVISIONS_PER_HEX) break;
      advanceOrigins.push({ col: entry.division.col, row: entry.division.row });
      entry.division.col = targetCoord.col;
      entry.division.row = targetCoord.row;
      advancedCount += 1;

      if (
        grantSpearheadExploit &&
        (entry.division.type === 'armored' || entry.division.type === 'mechanized')
      ) {
        entry.division.mpSpent = Math.max(
          -staffMods.decisiveBreakthroughBonusHex,
          entry.division.mpSpent - staffMods.decisiveBreakthroughBonusHex,
        );
        entry.division.hasMoved = false;
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'EXPLOITATION_BONUS_GRANTED',
          payload: {
            divisionId: entry.division.id,
            bonusMp: staffMods.decisiveBreakthroughBonusHex,
          },
        });
      }
    }

    if (survivingAttackers.length > 0) {
      hexCaptured = true;
      targetHex.owner = attackerSide;
      if (attackerSide === 'allies') {
        state.alliedHexesCapturedThisTurn += 1;
      }

      handleHexCapture(state, targetHex, attackerSide, events, advanceOrigins, rng);

      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'HEX_CAPTURED',
        payload: {
          col: targetCoord.col,
          row: targetCoord.row,
          newOwner: attackerSide,
          unopposed: false,
        },
      });
    }
  }

  refreshCommandRadius(state);

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'COMBAT_RESOLVED',
    payload: {
      targetHex: { col: targetCoord.col, row: targetCoord.row },
      outcome,
      odds: Math.round(finalOdds * 100) / 100,
      hexCaptured,
      attackerIds,
      defenderIds,
      retreatedDefenderIds,
      surrenderedDefenderIds,
      shatteredDefenderIds,
    },
  });

  state.battleLog.push(
    `Combat at (${String(targetCoord.col)},${String(targetCoord.row)})${targetHex.cityName !== undefined ? ` [${targetHex.cityName}]` : ''}: ${outcome.toUpperCase()} (${finalOdds.toFixed(2)}:1)${hexCaptured ? ' — hex captured' : ''}.`,
  );

  return {
    outcome,
    odds: finalOdds,
    variance,
    unopposed: false,
    targetHex: { col: targetCoord.col, row: targetCoord.row },
    hexCaptured,
    attackerIds,
    defenderIds,
    retreatedDefenderIds,
    surrenderedDefenderIds,
    shatteredDefenderIds,
    events,
  };
}

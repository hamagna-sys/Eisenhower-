// Layer 4 — Turn 0 Initialization, 5-Phase Order Validation, 7-Step Deterministic End-of-Turn Tick,
// M1 Default OB West AI Hook, Victory/Defeat Evaluation, Pure JSON Save Codecs & Public UI View.
// Imports ONLY Layers 0–3 with explicit .ts extensions (strictly DOM-free, React-free, Node-builtin-free).

import {
  ANTWERP_HEX,
  COLOGNE_HEX,
  HISTORICAL_DEFAULT_STAFF,
  INITIAL_COALITION_COHESION,
  INITIAL_HIDDEN_RELATIONSHIPS,
  MAP_HEX_COUNT,
  MAX_DIVISIONS_PER_HEX,
  PARIS_HEX,
  RUHR_HEX,
  SCHEMA_VERSION,
} from './types.ts';
import type {
  ApplyOrderResult,
  ArmyGroupHq,
  AxisAiRunner,
  AxisDoctrine,
  CampaignDataPack,
  CampaignOutcome,
  CampaignState,
  CommandStakeholderId,
  CommanderRelationship,
  Corps,
  Division,
  ExperienceTier,
  FuelPriority,
  GameEvent,
  HexCoord,
  HexTile,
  LandingDeploymentSpec,
  LandingSite,
  LaunchDate,
  OrderPacket,
  OverlordPlan,
  PostureType,
  PublicCampaignView,
  ReinforcementWave,
  RngLike,
  SerializedCampaignSave,
  Side,
  StaffSelection,
  StandingOrderType,
  TurnExecutionOptions,
  TurnPhase,
  WeatherType,
} from './types.ts';
import { SeededRNG, canonicalStringify, computeStateHash } from './rng.ts';
import {
  applyPocketAttrition,
  canAddDivisionToCorps,
  canPlaceArmyGroupHQAt,
  canStackCorpsHQAt,
  canStackDivisionAt,
  crossesRhine,
  findShortestPath,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getEffectiveCorpsHQMP,
  getEffectiveDivisionMP,
  getHex,
  getReachableArmyGroupHQHexes,
  getReachableHQHexes,
  getReachableHexes,
  hexDistance,
  hexKey,
  isActiveDivision,
  isArmoredClass,
  isInBounds,
  isInEnemyZOC,
  isPassableTerrain,
  opposingSide,
  refreshCommandRadius,
  updateAntwerpPortStatus,
  updateSupplyNetwork,
} from './hexMath.ts';
import {
  checkRemagenBridgeCrossing,
  getSeasonForDate,
  handleHexCapture,
  previewCombatOdds,
  resolveCombat,
  rollWeather,
  validateAttackOrder,
} from './combat.ts';
import {
  REQUISITION_CATALOG,
  adjustStakeholderTrust,
  advanceRequisitionProgress,
  applyDispatchReply,
  applyLuftwaffeShield,
  applyPershingUpgrade,
  applyPressPostureTurnEffects,
  applyStrategicBombingTick,
  assignCorpsAirWings,
  assignStrategicAirMission,
  computeWeeklyAirWings,
  deriveCommandClimateCues,
  evaluateDispatches,
  executeCommanderVisit,
  reassignArmyGroup,
  recomputeStrategicBombingWings,
  resolvePendingCommanderVisit,
  runCorpsCommandAiChecks,
  selectRequisition,
  setPressPosture,
  setShippingMix,
  transferDivision,
  trimExcessAirAllocations,
  tryTriggerBodenplatte,
  validateShippingMix,
} from './dispatches.ts';
import { runObWestAi } from './aiObWest.ts';
import { buildWesternFrontMap } from '../data/mapWesternFront.ts';
import {
  ALLIED_LANDING_DEPLOYMENTS,
  LAUNCH_DATE_MODIFIERS,
  buildAlliedLandingDeployment,
  buildAlliedReinforcementWaves,
} from '../data/oobAllies.ts';
import { buildAxisReinforcementWaves, buildAxisTurn1Corps } from '../data/oobAxis.ts';
import {
  isValidStaffSelection,
  resolveStaffModifiers,
} from '../data/staffRoster.ts';

export { previewCombatOdds, runObWestAi };

// ---------------------------------------------------------------------------
// Public Interfaces & Constants
// ---------------------------------------------------------------------------

export interface TurnZeroConfig {
  readonly overlordPlan: OverlordPlan;
  readonly staff: StaffSelection;
  readonly seed: number | string;
}

export interface EndTurnResult {
  readonly state: CampaignState;
  readonly events: readonly GameEvent[];
  readonly stateHash: string;
}

const VALID_LANDING_SITES: readonly LandingSite[] = Object.freeze([
  'normandy',
  'pas_de_calais',
  'brittany',
  'flanders',
] as const);

const VALID_LAUNCH_DATES: readonly LaunchDate[] = Object.freeze([
  '1944-06-06',
  '1944-06-19',
] as const);

const VALID_PHASES: readonly TurnPhase[] = Object.freeze([
  'BRIEFING',
  'COMMAND_LOGISTICS',
  'OPERATIONAL',
  'RESOLUTION',
  'AI_AND_ADVANCE',
] as const);

const VALID_WEATHERS: readonly WeatherType[] = Object.freeze([
  'clear',
  'overcast',
  'rain_mud',
  'snow_freeze',
] as const);

const VALID_POSTURES: readonly PostureType[] = Object.freeze([
  'assault',
  'standard',
  'hold',
  'refit',
] as const);

const VALID_FUEL_PRIORITIES: readonly FuelPriority[] = Object.freeze([
  'low',
  'normal',
  'priority',
] as const);

const VALID_STANDING_ORDERS: readonly StandingOrderType[] = Object.freeze([
  'manual',
  'advance_to_hex',
  'hold_sector',
  'refit',
] as const);

const ALL_STAKEHOLDERS: readonly CommandStakeholderId[] = Object.freeze([
  'montgomery',
  'bradley',
  'devers',
  'de_lattre',
  'patton',
  'airBarons',
  'washington',
] as const);

const VALID_VICTORY_STATUSES: ReadonlySet<string> = new Set([
  'in_progress',
  'sudden_victory',
  'decisive_victory',
  'operational_victory',
  'draw',
  'strategic_defeat',
  'sudden_defeat',
]);

const MAJOR_CHANNEL_PORTS: readonly HexCoord[] = Object.freeze([
  { col: 2, row: 16 }, // Brest
  { col: 7, row: 11 }, // Cherbourg
  { col: 14, row: 8 }, // Calais / Boulogne
  { col: 17, row: 7 }, // Ostend / Zeebrugge
  { col: 19, row: 8 }, // Antwerp
] as const);

const MULBERRY_HEX: HexCoord = Object.freeze({ col: 8, row: 12 });
const VE_DAY_ISO = '1945-05-08' as const;
const STALLED_OVERLORD_CUTOFF_ISO = '1944-12-01' as const;
const EARLY_COLLAPSE_CUTOFF_ISO = '1945-04-01' as const;
const REBUILD_DIVISION_RP_COST = 40 as const;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Phase legality matrix for all 23 OrderPacket variants
const BRIEFING_ORDER_TYPES: ReadonlySet<OrderPacket['type']> = new Set([
  'REPLY_DISPATCH',
  'ADVANCE_PHASE',
]);

const COMMAND_LOGISTICS_ORDER_TYPES: ReadonlySet<OrderPacket['type']> = new Set([
  'SET_SHIPPING_MIX',
  'SELECT_REQUISITION',
  'APPLY_PERSHING_UPGRADE',
  'SET_PRESS_POSTURE',
  'SET_STRATEGIC_BOMBING_TARGET',
  'ASSIGN_AIR',
  'ASSIGN_STRATEGIC_AIR_MISSION',
  'COMMANDER_VISIT',
  'TRANSFER_DIV',
  'REINFORCE_DIV',
  'REBUILD_DIV',
  'REASSIGN_ARMY_GROUP',
  'REPLACE_STAFF',
  'SET_POSTURE',
  'SET_FUEL_PRIORITY',
  'MOVE_ARMY_GROUP_HQ',
  'ADVANCE_PHASE',
]);

const OPERATIONAL_ORDER_TYPES: ReadonlySet<OrderPacket['type']> = new Set([
  'MOVE_DIVISION',
  'MOVE_CORPS_HQ',
  'MOVE_ARMY_GROUP_HQ',
  'SET_CORPS_STANDING_ORDER',
  'SET_POSTURE',
  'SET_FUEL_PRIORITY',
  'ATTACK_HEX',
  'AIRBORNE_DROP',
  'END_TURN',
]);

// ---------------------------------------------------------------------------
// Internal Pure Helpers (Cloners, Calendar Math, Clamping, Validation)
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

/**
 * Pure Gregorian UTC calendar addition without relying on locale or system timezone.
 */
export function addDaysISO(dateISO: string, days: number): string {
  const match = ISO_DATE_RE.exec(dateISO);
  if (match === null) {
    throw new RangeError(`Invalid ISO date string: '${dateISO}'`);
  }
  if (!Number.isInteger(days)) {
    throw new RangeError(`Days offset must be an integer: ${String(days)}`);
  }
  let year = Number(match[1]);
  let month = Number(match[2]);
  let day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Calendar date out of range: '${dateISO}'`);
  }

  let remaining = days;
  while (remaining > 0) {
    const dim = daysInMonth(year, month);
    const leftInMonth = dim - day;
    if (remaining <= leftInMonth) {
      day += remaining;
      remaining = 0;
    } else {
      remaining -= leftInMonth + 1;
      day = 1;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }
  while (remaining < 0) {
    if (-remaining < day) {
      day += remaining;
      remaining = 0;
    } else {
      remaining += day;
      month -= 1;
      if (month < 1) {
        month = 12;
        year -= 1;
      }
      day = daysInMonth(year, month);
    }
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function cloneHexTile(tile: HexTile): HexTile {
  return {
    ...tile,
    riverEdges: [...tile.riverEdges],
    ...(tile.riverNames !== undefined ? { riverNames: { ...tile.riverNames } } : {}),
  };
}

function cloneDivision(div: Division): Division {
  return { ...div };
}

function cloneCorps(corps: Corps): Corps {
  return {
    ...corps,
    ...(corps.standingOrderTarget !== undefined
      ? { standingOrderTarget: { ...corps.standingOrderTarget } }
      : {}),
    ...(corps.temporaryTransferReturn !== undefined
      ? { temporaryTransferReturn: { ...corps.temporaryTransferReturn } }
      : {}),
    divisions: corps.divisions.map(cloneDivision),
  };
}

/**
 * Pure deep clone of CampaignState preserving exact property structure for canonical hashing.
 */
export function cloneCampaignState(state: CampaignState): CampaignState {
  const commanders = {} as Record<CommandStakeholderId, CommanderRelationship>;
  for (const key of ALL_STAKEHOLDERS) {
    commanders[key] = { ...state.hiddenRelationships.commanders[key] };
  }

  return {
    ...state,
    overlordPlan: { ...state.overlordPlan },
    staff: { ...state.staff },
    hqPolicies: {
      ...state.hqPolicies,
      shippingMix: { ...state.hqPolicies.shippingMix },
      requisitionProgress: { ...state.hqPolicies.requisitionProgress },
      unlockedRequisitions: [...state.hqPolicies.unlockedRequisitions],
    },
    activeAirMissions: state.activeAirMissions.map((m) => ({ ...m })),
    pendingCommanderVisit:
      state.pendingCommanderVisit !== null ? { ...state.pendingCommanderVisit } : null,
    hiddenRelationships: {
      commanders,
      coalitionCohesion: state.hiddenRelationships.coalitionCohesion,
      obWestExploitBonus: state.hiddenRelationships.obWestExploitBonus,
      corpsTempoModifiers: { ...state.hiddenRelationships.corpsTempoModifiers },
      corpsExecutionDelayHours: { ...state.hiddenRelationships.corpsExecutionDelayHours },
    },
    axisInternal: { ...state.axisInternal },
    hexes: state.hexes.map(cloneHexTile),
    corps: state.corps.map(cloneCorps),
    ...(state.armyGroupHqs !== undefined
      ? { armyGroupHqs: state.armyGroupHqs.map((hq) => ({ ...hq })) }
      : {}),
    destroyedDivisions: state.destroyedDivisions.map(cloneDivision),
    pendingAttacks: state.pendingAttacks.map((pa) => ({
      attackerDivisionIds: [...pa.attackerDivisionIds],
      targetCol: pa.targetCol,
      targetRow: pa.targetRow,
    })),
    dispatches: state.dispatches.map((d) => ({
      ...d,
      ...(d.options !== undefined ? { options: d.options.map((o) => ({ ...o })) } : {}),
    })),
    dispatchSenderCooldowns: { ...state.dispatchSenderCooldowns },
    activeEventsTriggered: [...state.activeEventsTriggered],
    rhineBridges: state.rhineBridges.map((b) => ({ ...b })),
    remagenIntactHex: state.remagenIntactHex !== null ? { ...state.remagenIntactHex } : null,
    pendingUsDraft: state.pendingUsDraft !== null ? { ...state.pendingUsDraft } : null,
    battleLog: [...state.battleLog],
    outcome: { ...state.outcome },
  };
}

function validateOverlordPlan(plan: unknown): asserts plan is OverlordPlan {
  if (!isPlainObject(plan)) {
    throw new Error('Invalid OverlordPlan: expected plain object');
  }
  if (
    typeof plan.landingSite !== 'string' ||
    !VALID_LANDING_SITES.includes(plan.landingSite as LandingSite)
  ) {
    throw new Error(`Invalid landingSite: '${String(plan.landingSite)}'`);
  }
  if (typeof plan.commitDragoon !== 'boolean') {
    throw new Error('Invalid commitDragoon: expected boolean');
  }
  if (
    typeof plan.launchDate !== 'string' ||
    !VALID_LAUNCH_DATES.includes(plan.launchDate as LaunchDate)
  ) {
    throw new Error(`Invalid launchDate: '${String(plan.launchDate)}'`);
  }
}

function isTurnZeroConfig(value: unknown): value is TurnZeroConfig {
  return (
    isPlainObject(value) &&
    'overlordPlan' in value &&
    'staff' in value &&
    'seed' in value &&
    !('landingSite' in value)
  );
}

// ---------------------------------------------------------------------------
// Default Campaign Data Pack Builder (Layer 2 -> Layer 4 Bridge)
// ---------------------------------------------------------------------------

/**
 * Builds a fresh, mutable default Western Front CampaignDataPack combining the
 * 30x38 map, all 4 landing deployment specs (Allied + Axis), and all scripted waves.
 */
export function buildDefaultCampaignDataPack(
  landingSite: LandingSite = 'normandy',
  launchDate?: LaunchDate,
): CampaignDataPack {
  const buildSpec = (site: LandingSite): LandingDeploymentSpec => {
    const allied = buildAlliedLandingDeployment(site, launchDate);
    return {
      ...allied,
      axisTurn1Corps: buildAxisTurn1Corps(site),
    };
  };

  const landingDeployments: Record<LandingSite, LandingDeploymentSpec> = {
    normandy: buildSpec('normandy'),
    pas_de_calais: buildSpec('pas_de_calais'),
    brittany: buildSpec('brittany'),
    flanders: buildSpec('flanders'),
  };

  const chosen = landingDeployments[landingSite];

  return {
    baseHexes: buildWesternFrontMap(),
    alliedTurn1Corps: chosen.alliedTurn1Corps.map(cloneCorps),
    axisTurn1Corps: chosen.axisTurn1Corps.map(cloneCorps),
    landingDeployments,
    reinforcementWaves: [
      ...buildAlliedReinforcementWaves(landingSite),
      ...buildAxisReinforcementWaves(),
    ],
  };
}

const DEFAULT_DATA_PACK_CACHE = new Map<string, CampaignDataPack>();

function getCachedDefaultDataPack(
  landingSite: LandingSite = 'normandy',
  launchDate?: LaunchDate,
): CampaignDataPack {
  const key = `${landingSite}:${launchDate ?? 'none'}`;
  let cached = DEFAULT_DATA_PACK_CACHE.get(key);
  if (cached === undefined) {
    cached = buildDefaultCampaignDataPack(landingSite, launchDate);
    DEFAULT_DATA_PACK_CACHE.set(key, cached);
  }
  return cached;
}

// ---------------------------------------------------------------------------
// Port Synchronization, Fog of War & Safe Unit Placement Helpers
// ---------------------------------------------------------------------------

function syncCapturedPortStatuses(state: CampaignState): void {
  for (const tile of state.hexes) {
    if (tile.portCapacity <= 0) continue;
    if (tile.col === ANTWERP_HEX.col && tile.row === ANTWERP_HEX.row) {
      continue;
    }
    if (
      tile.col === MULBERRY_HEX.col &&
      tile.row === MULBERRY_HEX.row &&
      state.mulberryStormTurnsRemaining > 0
    ) {
      tile.portActive = tile.owner === 'allies' && tile.portCapacity > 0;
      continue;
    }
    const axisPresent =
      getActiveDivisionsAt(state, tile, 'axis').length > 0 ||
      getCorpsHQsAt(state, tile, 'axis').length > 0;
    tile.portActive = tile.owner === 'allies' && !axisPresent;
  }
  updateAntwerpPortStatus(state);
}

function ensureTileOwnedByUnitSide(
  state: CampaignState,
  coord: HexCoord,
  side: Side,
  events: GameEvent[],
): void {
  const tile = getHex(state.hexes, coord.col, coord.row);
  if (tile !== undefined && tile.owner !== side) {
    tile.owner = side;
    if (side === 'allies') {
      state.alliedHexesCapturedThisTurn += 1;
    }
    syncCapturedPortStatuses(state);
    handleHexCapture(state, tile, side, events);
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'HEX_CAPTURED',
      payload: {
        col: coord.col,
        row: coord.row,
        newOwner: side,
        unopposed: true,
      },
    });
  }
}

function refreshFogOfWar(state: CampaignState): void {
  const staffMods = resolveStaffModifiers(state.staff);
  const reconRadius = 2 + staffMods.reconRangeBonus;

  const alliedCorps = state.corps.filter((c) => c.side === 'allies');
  const alliedActiveDivCoords: HexCoord[] = [];
  const alliedSuppliedHqCoords: HexCoord[] = [];
  const alliedAirHqCoords: HexCoord[] = [];

  for (const c of alliedCorps) {
    if (c.supplyStatus !== 'out_of_supply') {
      alliedSuppliedHqCoords.push({ col: c.col, row: c.row });
    }
    if (c.attachedAirWings > 0) {
      alliedAirHqCoords.push({ col: c.col, row: c.row });
    }
    for (const d of c.divisions) {
      if (isActiveDivision(d)) {
        alliedActiveDivCoords.push({ col: d.col, row: d.row });
      }
    }
  }

  for (const corps of state.corps) {
    if (corps.side === 'allies') {
      corps.revealedToPlayer = true;
      continue;
    }
    if (corps.revealedTurnsRemaining > 0) {
      corps.revealedToPlayer = true;
      continue;
    }

    const axisCoords: HexCoord[] = [{ col: corps.col, row: corps.row }];
    for (const d of corps.divisions) {
      if (isActiveDivision(d)) {
        axisCoords.push({ col: d.col, row: d.row });
      }
    }

    let visible = false;
    for (const ac of axisCoords) {
      // Adjacent to any Allied division or Corps HQ
      if (
        alliedActiveDivCoords.some((fc) => hexDistance(ac, fc) <= 1) ||
        alliedCorps.some((fc) => hexDistance(ac, fc) <= 1)
      ) {
        visible = true;
        break;
      }
      // Within G-2 recon radius of supplied Allied Corps HQ
      if (alliedSuppliedHqCoords.some((hq) => hexDistance(ac, hq) <= reconRadius)) {
        visible = true;
        break;
      }
      // Within 2 hexes of Allied Corps with attached CAS Air Wings
      if (alliedAirHqCoords.some((hq) => hexDistance(ac, hq) <= 2)) {
        visible = true;
        break;
      }
    }

    corps.revealedToPlayer = visible;
  }
}

function findSafeHexForHQ(
  state: CampaignState,
  corps: Corps,
  anchor: HexCoord,
  preferOwned = true,
): HexCoord | null {
  interface Candidate {
    readonly coord: HexCoord;
    readonly ownerRank: number;
    readonly dist: number;
  }
  const candidates: Candidate[] = [];
  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain)) continue;
    const coord: HexCoord = { col: tile.col, row: tile.row };
    if (!canStackCorpsHQAt(state, coord, corps)) continue;
    const ownerRank = tile.owner === corps.side ? 0 : 1;
    if (preferOwned && ownerRank > 0) continue;
    candidates.push({
      coord,
      ownerRank,
      dist: hexDistance(anchor, coord),
    });
  }
  candidates.sort(
    (a, b) =>
      a.ownerRank - b.ownerRank ||
      a.dist - b.dist ||
      a.coord.row - b.coord.row ||
      a.coord.col - b.coord.col,
  );
  const chosen = candidates[0];
  if (chosen !== undefined) return chosen.coord;
  if (preferOwned) return findSafeHexForHQ(state, corps, anchor, false);
  return null;
}

function findSafeHexForDivision(
  state: CampaignState,
  division: Division,
  hqCoord: HexCoord,
  commandRadius: number,
  preferOwned = true,
): HexCoord | null {
  interface Candidate {
    readonly coord: HexCoord;
    readonly ownerRank: number;
    readonly radiusRank: number;
    readonly dist: number;
  }
  const candidates: Candidate[] = [];
  for (const tile of state.hexes) {
    if (!isPassableTerrain(tile.terrain)) continue;
    const coord: HexCoord = { col: tile.col, row: tile.row };
    if (!canStackDivisionAt(state, coord, division)) continue;
    const ownerRank = tile.owner === division.side ? 0 : 1;
    if (preferOwned && ownerRank > 0) continue;
    const dist = hexDistance(hqCoord, coord);
    candidates.push({
      coord,
      ownerRank,
      radiusRank: dist <= commandRadius ? 0 : 1,
      dist,
    });
  }
  candidates.sort(
    (a, b) =>
      a.ownerRank - b.ownerRank ||
      a.radiusRank - b.radiusRank ||
      a.dist - b.dist ||
      a.coord.row - b.coord.row ||
      a.coord.col - b.coord.col,
  );
  const chosen = candidates[0];
  if (chosen !== undefined) return chosen.coord;
  if (preferOwned) return findSafeHexForDivision(state, division, hqCoord, commandRadius, false);
  return null;
}

function displaceEnemyUnitsFromHexes(
  state: CampaignState,
  hexCoords: readonly HexCoord[],
  invadingSide: Side,
  events: GameEvent[],
): void {
  const enemySide = opposingSide(invadingSide);
  const reservedKeys = new Set(hexCoords.map((h) => hexKey(h.col, h.row)));

  // First displace enemy divisions off landing/capture hexes
  for (const corps of state.corps) {
    if (corps.side !== enemySide) continue;
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      if (!reservedKeys.has(hexKey(div.col, div.row))) continue;

      const origin: HexCoord = { col: div.col, row: div.row };
      interface DispCand {
        readonly coord: HexCoord;
        readonly dist: number;
      }
      const cands: DispCand[] = [];
      for (const tile of state.hexes) {
        if (!isPassableTerrain(tile.terrain)) continue;
        const coord: HexCoord = { col: tile.col, row: tile.row };
        if (reservedKeys.has(hexKey(coord.col, coord.row))) continue;
        if (tile.owner !== enemySide) continue;
        if (!canStackDivisionAt(state, coord, div)) continue;
        cands.push({ coord, dist: hexDistance(origin, coord) });
      }
      cands.sort(
        (a, b) => a.dist - b.dist || a.coord.row - b.coord.row || a.coord.col - b.coord.col,
      );
      const dest = cands[0];
      if (dest !== undefined) {
        div.col = dest.coord.col;
        div.row = dest.coord.row;
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'DIVISION_DISPLACED',
          payload: {
            divisionId: div.id,
            side: div.side,
            from: origin,
            to: dest.coord,
          },
        });
      }
    }
  }

  // Then displace enemy Corps HQs off landing/capture hexes
  for (const corps of state.corps) {
    if (corps.side !== enemySide) continue;
    if (!reservedKeys.has(hexKey(corps.col, corps.row))) continue;

    const origin: HexCoord = { col: corps.col, row: corps.row };
    interface HqCand {
      readonly coord: HexCoord;
      readonly dist: number;
    }
    const cands: HqCand[] = [];
    for (const tile of state.hexes) {
      if (!isPassableTerrain(tile.terrain)) continue;
      const coord: HexCoord = { col: tile.col, row: tile.row };
      if (reservedKeys.has(hexKey(coord.col, coord.row))) continue;
      if (tile.owner !== enemySide) continue;
      if (!canStackCorpsHQAt(state, coord, corps)) continue;
      cands.push({ coord, dist: hexDistance(origin, coord) });
    }
    cands.sort(
      (a, b) => a.dist - b.dist || a.coord.row - b.coord.row || a.coord.col - b.coord.col,
    );
    const dest = cands[0];
    if (dest !== undefined) {
      corps.col = dest.coord.col;
      corps.row = dest.coord.row;
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'CORPS_HQ_DISPLACED',
        payload: {
          corpsId: corps.id,
          side: corps.side,
          from: origin,
          to: dest.coord,
        },
      });
    }
  }
}

function shouldSpawnWave(state: CampaignState, wave: ReinforcementWave, side: Side): boolean {
  if (wave.side !== side) return false;
  if (wave.turn > state.turn) return false;
  if (wave.condition === 'dragoon_committed' && !state.overlordPlan.commitDragoon) {
    return false;
  }
  if (wave.condition === 'dragoon_canceled' && state.overlordPlan.commitDragoon) {
    return false;
  }
  const waveKey = `wave:${wave.id ?? `${wave.side}_t${String(wave.turn)}_${String(wave.spawnAnchor.col)}_${String(wave.spawnAnchor.row)}`}`;
  return !state.activeEventsTriggered.includes(waveKey);
}

function applyReinforcementWave(
  state: CampaignState,
  wave: ReinforcementWave,
  events: GameEvent[],
): void {
  const waveKey = `wave:${wave.id ?? `${wave.side}_t${String(wave.turn)}_${String(wave.spawnAnchor.col)}_${String(wave.spawnAnchor.row)}`}`;
  if (state.activeEventsTriggered.includes(waveKey)) {
    return;
  }
  state.activeEventsTriggered.push(waveKey);

  // 1. Capture hexes & port overrides (e.g., Operation Dragoon Marseille/Toulon beachhead)
  if (wave.captureHexes !== undefined && wave.captureHexes.length > 0) {
    displaceEnemyUnitsFromHexes(state, wave.captureHexes, wave.side, events);
    for (const coord of wave.captureHexes) {
      const tile = getHex(state.hexes, coord.col, coord.row);
      if (tile !== undefined && isPassableTerrain(tile.terrain)) {
        tile.owner = wave.side;
      }
    }
  }
  if (wave.portOverrides !== undefined) {
    for (const override of wave.portOverrides) {
      const tile = getHex(state.hexes, override.col, override.row);
      if (tile !== undefined) {
        tile.portCapacity = override.portCapacity;
        tile.portActive = override.portActive;
      }
    }
  }

  // 2. Fuel bonus (e.g., Dragoon canceled Turn 5 shipping surge)
  if (wave.side === 'allies') {
    if (wave.fuelBonus !== undefined && wave.fuelBonus > 0) {
      state.fuelPool = clampInt(state.fuelPool + wave.fuelBonus, 0, 100);
    }
    if (wave.fuelBonusTurns !== undefined && wave.fuelBonusTurns > 0) {
      state.extraFuelWaveTurns = Math.max(state.extraFuelWaveTurns, wave.fuelBonusTurns);
    }
  }

  // 3. Reassign existing Corps Army Groups (e.g., Axis Turn 24 6th Panzer Army)
  if (wave.reassignCorpsArmyGroup !== undefined) {
    for (const spec of wave.reassignCorpsArmyGroup) {
      const existing = state.corps.find((c) => c.id === spec.corpsId);
      if (existing !== undefined) {
        existing.armyGroup = spec.armyGroup;
      }
    }
  }

  // 4. Spawn new Corps safely with zero stacking or mixed-side collisions
  const spawnedCorpsIds: string[] = [];
  for (const rawCorps of wave.corps) {
    if (state.corps.some((c) => c.id === rawCorps.id)) {
      continue;
    }
    const incoming = cloneCorps(rawCorps);
    const preferredHq: HexCoord = { col: incoming.col, row: incoming.row };
    const preferredTile = getHex(state.hexes, preferredHq.col, preferredHq.row);
    const hqCoord =
      preferredTile !== undefined &&
      preferredTile.owner === incoming.side &&
      canStackCorpsHQAt(state, preferredHq, incoming)
        ? preferredHq
        : findSafeHexForHQ(state, incoming, wave.spawnAnchor);

    if (hqCoord === null) {
      continue;
    }
    ensureTileOwnedByUnitSide(state, hqCoord, incoming.side, events);
    incoming.col = hqCoord.col;
    incoming.row = hqCoord.row;

    // Place incoming HQ first with empty divisions, then seat each division safely
    const pendingDivisions = incoming.divisions;
    incoming.divisions = [];
    state.corps.push(incoming);

    for (const div of pendingDivisions) {
      const prefDiv: HexCoord = { col: div.col, row: div.row };
      const prefDivTile = getHex(state.hexes, prefDiv.col, prefDiv.row);
      const divCoord =
        prefDivTile !== undefined &&
        prefDivTile.owner === div.side &&
        hexDistance(prefDiv, hqCoord) <= incoming.commandRadius &&
        canStackDivisionAt(state, prefDiv, div)
          ? prefDiv
          : findSafeHexForDivision(state, div, hqCoord, incoming.commandRadius);

      if (divCoord === null) {
        continue;
      }
      ensureTileOwnedByUnitSide(state, divCoord, div.side, events);
      div.corpsId = incoming.id;
      div.col = divCoord.col;
      div.row = divCoord.row;
      div.inCommandRadius = hexDistance(divCoord, hqCoord) <= incoming.commandRadius;
      incoming.divisions.push(div);
    }

    spawnedCorpsIds.push(incoming.id);

    if (incoming.side === 'allies' && incoming.armyGroup === 'ag_6us' && state.armyGroupHqs !== undefined) {
      const ag6 = state.armyGroupHqs.find((hq) => hq.id === 'ag_6us');
      if (ag6 !== undefined && !ag6.active) {
        ag6.active = true;
        ag6.col = incoming.col;
        ag6.row = incoming.row;
        ag6.mpSpent = 0;
      }
    }
  }

  // 5. Attach new divisions to existing Corps (e.g., Turn 24 2nd SS Panzer -> II SS Panzer)
  if (wave.attachDivisions !== undefined) {
    for (const att of wave.attachDivisions) {
      const targetCorps = state.corps.find((c) => c.id === att.targetCorpsId);
      if (targetCorps === undefined || !canAddDivisionToCorps(targetCorps)) continue;
      const alreadyExists = state.corps.some((c) =>
        c.divisions.some((d) => d.id === att.division.id),
      );
      if (alreadyExists) continue;

      const div = cloneDivision(att.division);
      const pref: HexCoord = { col: div.col, row: div.row };
      const prefTile = getHex(state.hexes, pref.col, pref.row);
      const coord =
        prefTile !== undefined &&
        prefTile.owner === div.side &&
        hexDistance(pref, targetCorps) <= targetCorps.commandRadius &&
        canStackDivisionAt(state, pref, div)
          ? pref
          : findSafeHexForDivision(state, div, targetCorps, targetCorps.commandRadius);

      if (coord === null) continue;
      ensureTileOwnedByUnitSide(state, coord, div.side, events);
      div.corpsId = targetCorps.id;
      div.col = coord.col;
      div.row = coord.row;
      div.inCommandRadius = hexDistance(coord, targetCorps) <= targetCorps.commandRadius;
      targetCorps.divisions.push(div);
    }
  }

  // 6. Reconstitute / refit divisions (e.g., Turn 24 1st SS & 9th SS Panzer)
  if (wave.reconstituteDivisions !== undefined) {
    for (const spec of wave.reconstituteDivisions) {
      let existingDiv: Division | undefined;
      for (const c of state.corps) {
        const found = c.divisions.find((d) => d.id === spec.divisionId);
        if (found !== undefined) {
          existingDiv = found;
          break;
        }
      }
      if (existingDiv !== undefined) {
        if (spec.strengthBoost !== undefined) {
          existingDiv.strength = clampInt(existingDiv.strength + spec.strengthBoost, 0, 100);
        }
        if (existingDiv.strength < spec.minStrength) {
          existingDiv.strength = clampInt(spec.minStrength, 0, 100);
        }
        if (spec.fatigueReduction !== undefined) {
          existingDiv.fatigue = clampInt(existingDiv.fatigue - spec.fatigueReduction, 0, 100);
        }
        continue;
      }

      const destroyedIdx = state.destroyedDivisions.findIndex((d) => d.id === spec.divisionId);
      if (destroyedIdx >= 0) {
        const targetCorps = state.corps.find((c) => c.id === spec.targetCorpsId);
        const restored = state.destroyedDivisions[destroyedIdx];
        if (
          targetCorps !== undefined &&
          restored !== undefined &&
          canAddDivisionToCorps(targetCorps)
        ) {
          const coord = findSafeHexForDivision(
            state,
            restored,
            targetCorps,
            targetCorps.commandRadius,
          );
          if (coord !== null) {
            state.destroyedDivisions.splice(destroyedIdx, 1);
            ensureTileOwnedByUnitSide(state, coord, restored.side, events);
            restored.corpsId = targetCorps.id;
            restored.col = coord.col;
            restored.row = coord.row;
            restored.strength = clampInt(spec.minStrength, 1, 100);
            restored.fatigue = clampInt(
              Math.max(0, restored.fatigue - (spec.fatigueReduction ?? 30)),
              0,
              100,
            );
            restored.inTransitTurns = 0;
            restored.inCommandRadius = hexDistance(coord, targetCorps) <= targetCorps.commandRadius;
            targetCorps.divisions.push(restored);
          }
        }
      }
    }
  }

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'REINFORCEMENT_WAVE_ARRIVED',
    payload: {
      waveId: wave.id ?? waveKey,
      side: wave.side,
      turn: state.turn,
      spawnedCorpsIds,
    },
  });

  if (wave.id === 'allies_t9_dragoon_committed') {
    state.battleLog.push(
      'Operation Dragoon lands in southern France: 6th US Army Group secures Marseille and Toulon.',
    );
  } else if (spawnedCorpsIds.length > 0) {
    const label = wave.side === 'allies' ? 'Allied' : 'OB West';
    state.battleLog.push(`${label} reinforcements arrived in theater (${spawnedCorpsIds.join(', ')}).`);
  }
}

function spawnScheduledWavesForSide(
  state: CampaignState,
  dataPack: CampaignDataPack,
  side: Side,
  events: GameEvent[],
): void {
  const waves = dataPack.reinforcementWaves
    .filter((w) => shouldSpawnWave(state, w, side))
    .sort((a, b) => a.turn - b.turn || (a.id ?? '').localeCompare(b.id ?? ''));

  for (const wave of waves) {
    applyReinforcementWave(state, wave, events);
  }
}

function buildInitialArmyGroupHqs(
  alliedTurn1: readonly Corps[],
  hexes: readonly HexTile[],
): ArmyGroupHq[] {
  const ag21Corps = alliedTurn1
    .filter((c) => c.side === 'allies' && c.armyGroup === 'ag_21uk')
    .sort((a, b) => a.id.localeCompare(b.id));
  const ag12Corps = alliedTurn1
    .filter((c) => c.side === 'allies' && c.armyGroup === 'ag_12us')
    .sort((a, b) => a.id.localeCompare(b.id));

  const fallbackAlliedTile =
    hexes.find((h) => h.owner === 'allies' && isPassableTerrain(h.terrain)) ?? { col: 8, row: 12 };

  const ag21Coord: HexCoord =
    ag21Corps[0] !== undefined
      ? { col: ag21Corps[0].col, row: ag21Corps[0].row }
      : { col: fallbackAlliedTile.col, row: fallbackAlliedTile.row };

  const ag12Distinct = ag12Corps.find(
    (c) => c.col !== ag21Coord.col || c.row !== ag21Coord.row,
  );
  const ag12Coord: HexCoord =
    ag12Distinct !== undefined
      ? { col: ag12Distinct.col, row: ag12Distinct.row }
      : ag12Corps[0] !== undefined
        ? { col: ag12Corps[0].col, row: ag12Corps[0].row }
        : { col: fallbackAlliedTile.col, row: fallbackAlliedTile.row };

  return [
    {
      id: 'ag_21uk',
      name: '21st Army Group',
      shortLabel: '21st AG',
      commander: 'montgomery',
      commanderName: 'FM Bernard Montgomery',
      portraitId: 'montgomery',
      insigniaId: 'ag_21uk',
      col: ag21Coord.col,
      row: ag21Coord.row,
      active: true,
      mpSpent: 0,
    },
    {
      id: 'ag_12us',
      name: '12th US Army Group',
      shortLabel: '12th AG',
      commander: 'bradley',
      commanderName: 'Gen. Omar Bradley',
      portraitId: 'bradley',
      insigniaId: 'ag_12us',
      col: ag12Coord.col,
      row: ag12Coord.row,
      active: true,
      mpSpent: 0,
    },
    {
      id: 'ag_6us',
      name: '6th US Army Group',
      shortLabel: '6th AG',
      commander: 'devers',
      commanderName: 'Gen. Jacob Devers',
      portraitId: 'devers',
      insigniaId: 'ag_6us',
      col: 20,
      row: 34,
      active: false,
      mpSpent: 0,
    },
  ];
}

function ensureSafeArmyGroupHqs(state: CampaignState): void {
  if (state.armyGroupHqs === undefined) return;
  for (const hq of state.armyGroupHqs) {
    if (!hq.active) continue;
    if (canPlaceArmyGroupHQAt(state, { col: hq.col, row: hq.row }, hq)) {
      continue;
    }
    // Displace safely to nearest subordinate Corps HQ or active Allied port
    const candidates: HexCoord[] = [];
    for (const c of state.corps) {
      if (c.side === 'allies' && c.armyGroup === hq.id) {
        candidates.push({ col: c.col, row: c.row });
      }
    }
    for (const tile of state.hexes) {
      if (tile.owner === 'allies' && tile.portCapacity > 0 && tile.portActive && isPassableTerrain(tile.terrain)) {
        candidates.push({ col: tile.col, row: tile.row });
      }
    }
    for (const tile of state.hexes) {
      if (tile.owner === 'allies' && isPassableTerrain(tile.terrain)) {
        candidates.push({ col: tile.col, row: tile.row });
      }
    }
    candidates.sort(
      (a, b) =>
        hexDistance(hq, a) - hexDistance(hq, b) || a.row - b.row || a.col - b.col,
    );
    const safe = candidates.find((coord) => canPlaceArmyGroupHQAt(state, coord, hq));
    if (safe !== undefined) {
      hq.col = safe.col;
      hq.row = safe.row;
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Turn 0 / Campaign Initialization (`createCampaignState`)
// ---------------------------------------------------------------------------

export function createCampaignState(
  config: TurnZeroConfig,
  dataPack?: CampaignDataPack,
): CampaignState;
export function createCampaignState(
  plan: OverlordPlan,
  staff: StaffSelection,
  seed: number | string,
  dataPack?: CampaignDataPack,
): CampaignState;
export function createCampaignState(
  planOrConfig: OverlordPlan | TurnZeroConfig,
  staffOrDataPack?: StaffSelection | CampaignDataPack,
  seedArg?: number | string,
  dataPackArg?: CampaignDataPack,
): CampaignState {
  let plan: OverlordPlan;
  let staff: StaffSelection;
  let seedInput: number | string;
  let dataPack: CampaignDataPack | undefined;

  if (isTurnZeroConfig(planOrConfig)) {
    plan = planOrConfig.overlordPlan;
    staff = planOrConfig.staff;
    seedInput = planOrConfig.seed;
    dataPack = staffOrDataPack as CampaignDataPack | undefined;
  } else {
    plan = planOrConfig;
    staff = staffOrDataPack as StaffSelection;
    seedInput = seedArg as number | string;
    dataPack = dataPackArg;
  }

  validateOverlordPlan(plan);
  if (!isValidStaffSelection(staff)) {
    throw new Error('Invalid StaffSelection: all 6 General Staff slots must hold valid officer IDs');
  }
  if (typeof seedInput !== 'number' && typeof seedInput !== 'string') {
    throw new TypeError('Campaign seed must be a finite number or string');
  }

  const rng = new SeededRNG(seedInput);
  const resolvedPack = dataPack ?? getCachedDefaultDataPack(plan.landingSite, plan.launchDate);

  if (resolvedPack.baseHexes.length !== MAP_HEX_COUNT) {
    throw new Error(
      `Invalid CampaignDataPack: expected ${String(MAP_HEX_COUNT)} hexes, received ${String(resolvedPack.baseHexes.length)}`,
    );
  }

  const hexes = resolvedPack.baseHexes.map(cloneHexTile);
  const launchMod = LAUNCH_DATE_MODIFIERS[plan.launchDate];
  const staffMods = resolveStaffModifiers(staff);
  const canonicalLanding = ALLIED_LANDING_DEPLOYMENTS[plan.landingSite];
  const specLanding = resolvedPack.landingDeployments?.[plan.landingSite];

  const alliedTurn1 = (specLanding?.alliedTurn1Corps ?? resolvedPack.alliedTurn1Corps).map(
    cloneCorps,
  );
  const axisTurn1 = (specLanding?.axisTurn1Corps ?? resolvedPack.axisTurn1Corps).map(cloneCorps);

  const alliedStartingStrength =
    specLanding?.alliedStartingStrength ?? canonicalLanding.alliedStartingStrength;
  const washingtonSiteTrustDelta =
    specLanding?.washingtonTrustDelta ?? canonicalLanding.washingtonTrustDelta;
  const earlyFuelMult = specLanding?.earlyFuelMult ?? canonicalLanding.earlyFuelMult;
  const earlyFuelTurns = specLanding?.earlyFuelTurns ?? canonicalLanding.earlyFuelTurns;
  const airWingsPenaltyTurns =
    specLanding?.airWingsPenaltyTurns ?? canonicalLanding.airWingsPenaltyTurns;

  // Apply landing-site starting strength and launch-date beachhead fatigue to Turn 1 Allied divisions
  for (const corps of alliedTurn1) {
    for (const div of corps.divisions) {
      div.strength = clampInt(alliedStartingStrength, 1, div.maxStrength);
      div.fatigue = clampInt(launchMod.turn1AlliedFatigue, 0, 100);
    }
  }

  // Flip beachhead & Allied-occupied hexes to 'allies'
  const beachheadHexes = specLanding?.beachheadHexes ?? canonicalLanding.beachheadHexes;
  for (const coord of beachheadHexes) {
    const tile = getHex(hexes, coord.col, coord.row);
    if (tile !== undefined && isPassableTerrain(tile.terrain)) {
      tile.owner = 'allies';
    }
  }
  for (const corps of alliedTurn1) {
    const hqTile = getHex(hexes, corps.col, corps.row);
    if (hqTile !== undefined && isPassableTerrain(hqTile.terrain)) {
      hqTile.owner = 'allies';
    }
    for (const div of corps.divisions) {
      const divTile = getHex(hexes, div.col, div.row);
      if (divTile !== undefined && isPassableTerrain(divTile.terrain)) {
        divTile.owner = 'allies';
      }
    }
  }

  // Apply landing-site port overrides
  const portOverrides = specLanding?.portOverrides ?? canonicalLanding.portOverrides;
  for (const override of portOverrides) {
    const tile = getHex(hexes, override.col, override.row);
    if (tile !== undefined) {
      tile.portCapacity = override.portCapacity;
      tile.portActive = override.portActive;
    }
  }

  // Initialize hidden command relationships from canonical baselines + staff + launch + site modifiers
  const commanders = {} as Record<CommandStakeholderId, CommanderRelationship>;
  for (const key of ALL_STAKEHOLDERS) {
    const base = INITIAL_HIDDEN_RELATIONSHIPS[key];
    commanders[key] = {
      trustLevel: clampInt(base.trustLevel + staffMods.startingTrustDelta, 0, 100),
      personalFriction: base.personalFriction,
      politicalLoyalty: base.politicalLoyalty,
      cpArbitrationCost: base.cpArbitrationCost,
    };
  }
  commanders.washington.trustLevel = clampInt(
    commanders.washington.trustLevel + launchMod.washingtonTrustDelta + washingtonSiteTrustDelta,
    0,
    100,
  );

  // Compute starting fuel pool with Brittany early fuel, G-4/G-5 staff & Dragoon diversion
  let startingFuel = 80;
  if (earlyFuelTurns > 0 && earlyFuelMult !== 1) {
    startingFuel = Math.round(startingFuel * earlyFuelMult);
  }
  startingFuel = Math.round(
    startingFuel * staffMods.preAntwerpFuelMult * staffMods.fuelReserveMult,
  );
  if (plan.commitDragoon) {
    startingFuel = Math.round(startingFuel * 0.9);
  }

  const isDelayedLaunch = plan.launchDate === '1944-06-19';

  const state: CampaignState = {
    schemaVersion: SCHEMA_VERSION,
    playableSide: 'allies',
    seed: rng.getState(),
    rngState: rng.getState(),
    turn: 1,
    maxTurns: launchMod.maxTurns,
    dateISO: plan.launchDate,
    phase: 'BRIEFING',
    weather: launchMod.turn1Weather,
    overlordPlan: {
      landingSite: plan.landingSite,
      commitDragoon: plan.commitDragoon,
      launchDate: plan.launchDate,
    },
    staff: { ...staff },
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
    fuelPool: clampInt(startingFuel, 0, 100),
    winterReadiness: 20,
    replacementPoints: 30,
    rearAreaStability: clampInt(80 + staffMods.stabilityPenalty, 0, 100),
    airWingsTotal: 1,
    airStrategicBombingWings: 1,
    activeAirMissions: [],
    commanderVisitUsedThisTurn: false,
    pendingCommanderVisit: null,
    armyGroupVisitBonus: null,
    hiddenRelationships: {
      commanders,
      coalitionCohesion: INITIAL_COALITION_COHESION,
      obWestExploitBonus: 0,
      corpsTempoModifiers: {},
      corpsExecutionDelayHours: {},
    },
    axisInternal: {
      fuelPool: isDelayedLaunch ? 85 : 75,
      luftwaffeReadiness: isDelayedLaunch ? 75 : 60,
      doctrine: 'mobile_delay',
      panzerSurpriseLockTurns: launchMod.panzerSurpriseLockTurns,
      bodenplatteTriggered: false,
      earlyAssaultAlert: false,
      g2SurpriseDelay: false,
      readinessBonusTurns: launchMod.axisReadinessBonus > 0 ? 2 : 0,
    },
    hexes,
    corps: [...alliedTurn1, ...axisTurn1],
    armyGroupHqs: buildInitialArmyGroupHqs(alliedTurn1, hexes),
    destroyedDivisions: [],
    pendingAttacks: [],
    dispatches: [],
    dispatchSenderCooldowns: {},
    activeEventsTriggered: [],
    rhineBridges: [],
    remagenChecked: false,
    remagenIntactHex: null,
    flandersAirPenaltyTurns: airWingsPenaltyTurns,
    dragoonFuelTaxTurns: plan.commitDragoon ? 4 : 0,
    earlyFuelBonusTurns: earlyFuelTurns,
    earlyFuelBonusMult: earlyFuelMult,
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
    battleLog: [
      `Operation Overlord launched at ${canonicalLanding.label} (${plan.launchDate}). Weather: ${launchMod.turn1Weather.replace('_', ' ')}.`,
    ],
    outcome: {
      status: 'in_progress',
      reason: 'Campaign in progress.',
      finalVP: 0,
      turn: 1,
      dateISO: plan.launchDate,
    },
  };

  // Defensively displace any colliding Axis units if a custom dataPack placed overlapping forces
  const alliedOccupiedCoords: HexCoord[] = [];
  for (const c of alliedTurn1) {
    alliedOccupiedCoords.push({ col: c.col, row: c.row });
    for (const d of c.divisions) {
      alliedOccupiedCoords.push({ col: d.col, row: d.row });
    }
  }
  displaceEnemyUnitsFromHexes(state, alliedOccupiedCoords, 'allies', []);

  // Finalize initial air pool, ports, command radii, supply trace, Fog of War & VP
  state.airWingsTotal = computeWeeklyAirWings(state);
  recomputeStrategicBombingWings(state);
  syncCapturedPortStatuses(state);
  refreshCommandRadius(state);
  updateSupplyNetwork(state);
  refreshFogOfWar(state);
  state.outcome.finalVP = computeAlliedVictoryPoints(state);

  return state;
}

// ---------------------------------------------------------------------------
// 2. Victory / Defeat Evaluation
// ---------------------------------------------------------------------------

/**
 * Computes current Allied Victory Points (0..100 across the 9 VP cities, plus
 * +5 prestige bonus at VE Day if `berlinPrestigeBonus` is active and Ruhr + Cologne are held).
 */
export function computeAlliedVictoryPoints(state: CampaignState): number {
  let vp = 0;
  for (const tile of state.hexes) {
    if (tile.owner === 'allies' && tile.vpValue > 0) {
      vp += tile.vpValue;
    }
  }
  if (state.berlinPrestigeBonus) {
    const ruhr = getHex(state.hexes, RUHR_HEX.col, RUHR_HEX.row);
    const cologne = getHex(state.hexes, COLOGNE_HEX.col, COLOGNE_HEX.row);
    if (ruhr?.owner === 'allies' && cologne?.owner === 'allies') {
      vp += 5;
    }
  }
  return vp;
}

/**
 * Evaluates Sudden Defeat, Sudden Victory, and VE Day (Turn 46/48) VP bands
 * in strict canonical priority order. Contains ZERO numeric Trust leaks.
 */
export function evaluateVictoryConditions(state: CampaignState): CampaignOutcome {
  const finalVP = computeAlliedVictoryPoints(state);
  const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
  const antwerp = getHex(state.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
  const ruhr = getHex(state.hexes, RUHR_HEX.col, RUHR_HEX.row);
  const cologne = getHex(state.hexes, COLOGNE_HEX.col, COLOGNE_HEX.row);

  // 1. Sudden Defeat: Political Collapse (Washington confidence exhausted)
  if (state.hiddenRelationships.commanders.washington.trustLevel <= 0) {
    return {
      status: 'sudden_defeat',
      reason: 'SHAEF relieved of command following complete collapse of confidence in Washington.',
      finalVP,
      turn: state.turn,
      dateISO: state.dateISO,
    };
  }

  // 2. Sudden Defeat: Stalled Overlord (Dec 1944 without Paris OR Antwerp)
  if (
    state.dateISO >= STALLED_OVERLORD_CUTOFF_ISO &&
    paris?.owner !== 'allies' &&
    antwerp?.owner !== 'allies'
  ) {
    return {
      status: 'sudden_defeat',
      reason: 'Operation Overlord stalled: neither Paris nor Antwerp secured by December 1944.',
      finalVP,
      turn: state.turn,
      dateISO: state.dateISO,
    };
  }

  // 3. Sudden Victory: Early Collapse of the Reich (Ruhr + Antwerp + Cologne before Apr 1945)
  if (
    state.dateISO < EARLY_COLLAPSE_CUTOFF_ISO &&
    ruhr?.owner === 'allies' &&
    antwerp?.owner === 'allies' &&
    cologne?.owner === 'allies'
  ) {
    return {
      status: 'sudden_victory',
      reason: 'Early collapse of the Reich: Ruhr, Cologne, and Antwerp secured before April 1945.',
      finalVP,
      turn: state.turn,
      dateISO: state.dateISO,
    };
  }

  // 4. End-of-Campaign VE Day Evaluation (Turn > maxTurns)
  if (state.turn > state.maxTurns) {
    if (finalVP >= 75) {
      return {
        status: 'decisive_victory',
        reason: `VE Day Decisive Victory: Allies hold ${String(finalVP)} VP across Western Europe.`,
        finalVP,
        turn: state.turn,
        dateISO: state.dateISO,
      };
    }
    if (finalVP >= 55) {
      return {
        status: 'operational_victory',
        reason: `VE Day Operational Victory: Allies hold ${String(finalVP)} VP across Western Europe.`,
        finalVP,
        turn: state.turn,
        dateISO: state.dateISO,
      };
    }
    if (finalVP >= 40) {
      return {
        status: 'draw',
        reason: `VE Day Strategic Draw: Allies hold ${String(finalVP)} VP at war's end.`,
        finalVP,
        turn: state.turn,
        dateISO: state.dateISO,
      };
    }
    return {
      status: 'strategic_defeat',
      reason: `VE Day Strategic Defeat: Allies hold only ${String(finalVP)} VP at war's end.`,
      finalVP,
      turn: state.turn,
      dateISO: state.dateISO,
    };
  }

  return {
    status: 'in_progress',
    reason: 'Campaign in progress.',
    finalVP,
    turn: state.turn,
    dateISO: state.dateISO,
  };
}

// ---------------------------------------------------------------------------
// 3. Movement Execution Helper (Shared by Manual Move & Standing Orders)
// ---------------------------------------------------------------------------

function executePeacefulDivisionPath(
  state: CampaignState,
  division: Division,
  parentCorps: Corps,
  path: readonly HexCoord[],
  cost: number,
  entersEnemyZOC: boolean,
  rng: RngLike,
  events: GameEvent[],
): void {
  const origin: HexCoord = { col: division.col, row: division.row };
  const dest = path[path.length - 1];
  if (dest === undefined) return;

  for (let i = 1; i < path.length; i += 1) {
    const prev = path[i - 1];
    const step = path[i];
    if (prev === undefined || step === undefined) continue;
    const tile = getHex(state.hexes, step.col, step.row);
    if (tile === undefined) continue;

    if (tile.owner !== division.side) {
      tile.owner = division.side;
      if (division.side === 'allies') {
        state.alliedHexesCapturedThisTurn += 1;
      }
      syncCapturedPortStatuses(state);
      handleHexCapture(state, tile, division.side, events, [prev], rng);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'HEX_CAPTURED',
        payload: {
          col: step.col,
          row: step.row,
          newOwner: division.side,
          unopposed: true,
        },
      });
    } else if (
      division.side === 'allies' &&
      !state.remagenChecked &&
      crossesRhine(state.hexes, prev, step)
    ) {
      events.push(...checkRemagenBridgeCrossing(state, prev, step, rng));
    }
  }

  // Track Patton pushing east while on low fuel
  if (
    division.side === 'allies' &&
    (parentCorps.army === '3rd_us' || parentCorps.armyGroup === 'ag_12us') &&
    division.supplyStatus === 'low_fuel' &&
    dest.col > origin.col
  ) {
    state.pattonPushedEastLowFuel = true;
  }

  division.col = dest.col;
  division.row = dest.row;
  division.hasMoved = true;
  if (entersEnemyZOC) {
    const effectiveMp = getEffectiveDivisionMP(state, division, parentCorps);
    division.mpSpent = Math.max(division.mpSpent + cost, effectiveMp);
  } else {
    division.mpSpent += cost;
  }

  refreshCommandRadius(state);
  refreshFogOfWar(state);

  events.push({
    turn: state.turn,
    phase: state.phase,
    type: 'DIVISION_MOVED',
    payload: {
      divisionId: division.id,
      side: division.side,
      from: origin,
      to: { col: dest.col, row: dest.row },
      cost,
      enteredEnemyZOC: entersEnemyZOC,
    },
  });
}

// ---------------------------------------------------------------------------
// 4. 5-Phase Order Validation & Immutable OrderPacket Application (`applyOrder`)
// ---------------------------------------------------------------------------

function isOrderLegalInPhase(phase: TurnPhase, type: OrderPacket['type']): boolean {
  if (phase === 'BRIEFING') return BRIEFING_ORDER_TYPES.has(type);
  if (phase === 'COMMAND_LOGISTICS') return COMMAND_LOGISTICS_ORDER_TYPES.has(type);
  if (phase === 'OPERATIONAL') return OPERATIONAL_ORDER_TYPES.has(type);
  return false;
}

function hasUnresolvedCurrentTurnDispatch(state: CampaignState): boolean {
  return state.dispatches.some(
    (d) => d.requiresReply && !d.resolved && d.turnReceived === state.turn,
  );
}

function findDivisionAndParentCorps(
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

function isDivisionInPendingAttacks(state: CampaignState, divisionId: string): boolean {
  return state.pendingAttacks.some((pa) => pa.attackerDivisionIds.includes(divisionId));
}

function finalizeImmediateOutcomeIfCollapsed(state: CampaignState, events: GameEvent[]): void {
  if (state.hiddenRelationships.commanders.washington.trustLevel <= 0) {
    state.outcome = evaluateVictoryConditions(state);
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'CAMPAIGN_ENDED',
      payload: {
        status: state.outcome.status,
        reason: state.outcome.reason,
        finalVP: state.outcome.finalVP,
        turn: state.turn,
        dateISO: state.dateISO,
      },
    });
  }
}

/**
 * Pure, immutable single-order dispatcher enforcing phase legality, v1 side guardrails,
 * stacking/ZOC/air/Dragoon/flight invariants, and zero state mutation on failure.
 */
export function applyOrder(
  state: CampaignState,
  order: OrderPacket,
  options?: TurnExecutionOptions,
): ApplyOrderResult {
  if (state.outcome.status !== 'in_progress') {
    return { ok: false, state, events: [], error: 'Campaign has already ended' };
  }
  if (order.side !== state.playableSide) {
    return { ok: false, state, events: [], error: `Side '${order.side}' is not playable in v1` };
  }
  if (!isOrderLegalInPhase(state.phase, order.type)) {
    return {
      ok: false,
      state,
      events: [],
      error: `Order '${order.type}' is not allowed during '${state.phase}' phase`,
    };
  }

  // END_TURN runs the complete 7-step deterministic tick
  if (order.type === 'END_TURN') {
    if (hasUnresolvedCurrentTurnDispatch(state)) {
      return {
        ok: false,
        state,
        events: [],
        error: 'Unresolved actionable dispatch must be answered before ending turn',
      };
    }
    const result = endTurn(state, options);
    return {
      ok: true,
      state: result.state,
      events: result.events,
    };
  }

  const next = cloneCampaignState(state);
  const rng = SeededRNG.fromState(next.rngState);
  const events: GameEvent[] = [];

  switch (order.type) {
    case 'REPLY_DISPATCH': {
      const previouslyMovedCorpsIds = new Set(
        next.corps.filter((c) => c.hasMoved).map((c) => c.id),
      );
      const previouslyMovedDivIds = new Set(
        next.corps.flatMap((c) => c.divisions.filter((d) => d.hasMoved).map((d) => d.id)),
      );
      const res = applyDispatchReply(next, order.instanceId, order.optionId);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Dispatch reply failed' };
      }
      // If a dispatch directive (e.g. de_gaulle_paris:commit_liberate) expended movement, exhaust MP cleanly
      for (const corps of next.corps) {
        if (corps.side !== 'allies') continue;
        if (corps.hasMoved && !previouslyMovedCorpsIds.has(corps.id)) {
          corps.hqMpSpent = Math.max(corps.hqMpSpent, getEffectiveCorpsHQMP(next, corps));
        }
        for (const div of corps.divisions) {
          if (div.hasMoved && !previouslyMovedDivIds.has(div.id)) {
            div.mpSpent = Math.max(div.mpSpent, getEffectiveDivisionMP(next, div, corps));
          }
        }
      }
      events.push(...res.events);
      finalizeImmediateOutcomeIfCollapsed(next, events);
      break;
    }

    case 'ADVANCE_PHASE': {
      if (next.phase === 'BRIEFING') {
        if (hasUnresolvedCurrentTurnDispatch(next)) {
          return {
            ok: false,
            state,
            events: [],
            error: 'Unresolved actionable dispatch must be answered before leaving BRIEFING phase',
          };
        }
        next.phase = 'COMMAND_LOGISTICS';
        events.push({
          turn: next.turn,
          phase: next.phase,
          type: 'PHASE_ADVANCED',
          payload: { from: 'BRIEFING', to: 'COMMAND_LOGISTICS' },
        });
      } else if (next.phase === 'COMMAND_LOGISTICS') {
        next.phase = 'OPERATIONAL';
        events.push({
          turn: next.turn,
          phase: next.phase,
          type: 'PHASE_ADVANCED',
          payload: { from: 'COMMAND_LOGISTICS', to: 'OPERATIONAL' },
        });
      } else {
        return {
          ok: false,
          state,
          events: [],
          error: `Cannot ADVANCE_PHASE from '${next.phase}'`,
        };
      }
      break;
    }

    case 'SET_SHIPPING_MIX': {
      const res = setShippingMix(next, order.mix);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Invalid shipping mix' };
      }
      events.push(...res.events);
      break;
    }

    case 'SELECT_REQUISITION': {
      const res = selectRequisition(next, order.requisitionId, order.rush ?? false);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Invalid requisition order' };
      }
      events.push(...res.events);
      finalizeImmediateOutcomeIfCollapsed(next, events);
      break;
    }

    case 'APPLY_PERSHING_UPGRADE': {
      const res = applyPershingUpgrade(next, order.divisionId);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Pershing upgrade failed' };
      }
      events.push(...res.events);
      break;
    }

    case 'SET_PRESS_POSTURE': {
      const res = setPressPosture(next, order.posture);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Invalid press posture' };
      }
      events.push(...res.events);
      break;
    }

    case 'SET_STRATEGIC_BOMBING_TARGET': {
      if (order.target !== 'oil' && order.target !== 'rail_flak') {
        return {
          ok: false,
          state,
          events: [],
          error: `Invalid strategic bombing target '${String(order.target)}'`,
        };
      }
      next.hqPolicies.strategicBombingTarget = order.target;
      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'STRATEGIC_BOMBING_TARGET_UPDATED',
        payload: { target: order.target },
      });
      break;
    }

    case 'ASSIGN_AIR': {
      const res = assignCorpsAirWings(next, order.corpsId, order.wings);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Air assignment failed' };
      }
      events.push(...res.events);
      refreshFogOfWar(next);
      break;
    }

    case 'ASSIGN_STRATEGIC_AIR_MISSION': {
      const res = assignStrategicAirMission(
        next,
        order.missionType,
        order.targetCol,
        order.targetRow,
        order.wings,
      );
      if (!res.ok) {
        return {
          ok: false,
          state,
          events: [],
          error: res.error ?? 'Strategic air mission failed',
        };
      }
      events.push(...res.events);
      break;
    }

    case 'COMMANDER_VISIT': {
      if (
        order.target.kind === 'army_group' &&
        order.target.commander === 'devers' &&
        (!next.overlordPlan.commitDragoon || next.turn < 9)
      ) {
        return {
          ok: false,
          state,
          events: [],
          error: '6th US Army Group (Gen. Devers) is not active prior to Operation Dragoon (Turn 9)',
        };
      }
      const res = executeCommanderVisit(next, order.target);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? "Commander's Flight failed" };
      }
      events.push(...res.events);
      finalizeImmediateOutcomeIfCollapsed(next, events);
      break;
    }

    case 'TRANSFER_DIV': {
      const res = transferDivision(next, order.divisionId, order.targetCorpsId);
      if (!res.ok) {
        return { ok: false, state, events: [], error: res.error ?? 'Division transfer failed' };
      }
      refreshCommandRadius(next);
      events.push(...res.events);
      break;
    }

    case 'REINFORCE_DIV': {
      if (!Number.isInteger(order.points) || order.points <= 0) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Reinforcement points must be a positive integer',
        };
      }
      if (order.points > next.replacementPoints) {
        return { ok: false, state, events: [], error: 'Insufficient replacement points available' };
      }
      const found = findDivisionAndParentCorps(next, order.divisionId);
      if (found === null || found.division.side !== 'allies') {
        return {
          ok: false,
          state,
          events: [],
          error: `Allied division '${order.divisionId}' not found`,
        };
      }
      const { division } = found;
      if (!isActiveDivision(division)) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Cannot reinforce an inactive or in-transit division',
        };
      }
      if (division.supplyStatus === 'out_of_supply') {
        return {
          ok: false,
          state,
          events: [],
          error: 'Out-of-supply divisions cannot receive replacements',
        };
      }
      if (division.strength >= division.maxStrength) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' is already at maximum strength`,
        };
      }

      const applied = Math.min(order.points, division.maxStrength - division.strength);
      division.strength = clampInt(division.strength + applied, 0, division.maxStrength);
      next.replacementPoints -= applied;
      division.recentlyReinforcedTurns = Math.max(division.recentlyReinforcedTurns, 1);

      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'DIVISION_REINFORCED',
        payload: {
          divisionId: division.id,
          pointsSpent: applied,
          newStrength: division.strength,
          replacementPoints: next.replacementPoints,
        },
      });
      break;
    }

    case 'REBUILD_DIV': {
      if (next.replacementPoints < REBUILD_DIVISION_RP_COST) {
        return {
          ok: false,
          state,
          events: [],
          error: `Rebuilding a destroyed division requires ${String(REBUILD_DIVISION_RP_COST)} replacement points`,
        };
      }
      const destroyedIdx = next.destroyedDivisions.findIndex(
        (d) => d.id === order.divisionId && d.side === 'allies',
      );
      if (destroyedIdx < 0) {
        return {
          ok: false,
          state,
          events: [],
          error: `Destroyed Allied division '${order.divisionId}' not found`,
        };
      }
      const targetCorps = next.corps.find(
        (c) => c.id === order.targetCorpsId && c.side === 'allies',
      );
      if (targetCorps === undefined) {
        return {
          ok: false,
          state,
          events: [],
          error: `Target Allied Corps '${order.targetCorpsId}' not found`,
        };
      }
      if (targetCorps.supplyStatus === 'out_of_supply') {
        return {
          ok: false,
          state,
          events: [],
          error: 'Target Corps is out of supply and cannot rebuild divisions',
        };
      }
      if (!canAddDivisionToCorps(targetCorps)) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Target Corps already holds the maximum of 5 divisions',
        };
      }

      const rebuilt = next.destroyedDivisions[destroyedIdx];
      if (rebuilt === undefined) {
        return { ok: false, state, events: [], error: 'Destroyed division lookup failed' };
      }
      next.destroyedDivisions.splice(destroyedIdx, 1);
      next.replacementPoints -= REBUILD_DIVISION_RP_COST;

      const staffMods = resolveStaffModifiers(next.staff);
      let newExp: ExperienceTier;
      if (next.combRearDraftActive) {
        newExp = 1;
      } else if (staffMods.rebuildExpBonus > 0) {
        newExp = clampInt(rebuilt.experience + staffMods.rebuildExpBonus, 1, 5) as ExperienceTier;
      } else {
        newExp = clampInt(rebuilt.experience - 1, 1, 5) as ExperienceTier;
      }

      rebuilt.corpsId = targetCorps.id;
      rebuilt.col = targetCorps.col;
      rebuilt.row = targetCorps.row;
      rebuilt.strength = 40;
      rebuilt.fatigue = 15;
      rebuilt.experience = newExp;
      rebuilt.supplyStatus = targetCorps.supplyStatus;
      rebuilt.inCommandRadius = true;
      rebuilt.hasMoved = false;
      rebuilt.hasAttacked = false;
      rebuilt.mpSpent = 0;
      rebuilt.inTransitTurns = 1;
      rebuilt.recentlyReinforcedTurns = 2;
      targetCorps.divisions.push(rebuilt);

      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'DIVISION_REBUILT',
        payload: {
          divisionId: rebuilt.id,
          targetCorpsId: targetCorps.id,
          strength: rebuilt.strength,
          experience: rebuilt.experience,
          inTransitTurns: rebuilt.inTransitTurns,
        },
      });
      break;
    }

    case 'REASSIGN_ARMY_GROUP': {
      const res = reassignArmyGroup(next, order.corpsId, order.targetArmyGroup);
      if (!res.ok) {
        return {
          ok: false,
          state,
          events: [],
          error: res.error ?? 'Army Group reassignment failed',
        };
      }
      events.push(...res.events);
      finalizeImmediateOutcomeIfCollapsed(next, events);
      break;
    }

    case 'REPLACE_STAFF': {
      return {
        ok: false,
        state,
        events: [],
        error: 'SHAEF General Staff appointments are fixed historical officers and cannot be swapped.',
      };
    }

    case 'SET_POSTURE': {
      if (!VALID_POSTURES.includes(order.posture)) {
        return { ok: false, state, events: [], error: `Invalid posture '${String(order.posture)}'` };
      }
      const corps = next.corps.find((c) => c.id === order.corpsId && c.side === 'allies');
      if (corps === undefined) {
        return { ok: false, state, events: [], error: `Allied Corps '${order.corpsId}' not found` };
      }
      if (order.posture === 'hold' || order.posture === 'refit') {
        const hasPendingAttack = corps.divisions.some((d) => isDivisionInPendingAttacks(next, d.id));
        if (hasPendingAttack) {
          return {
            ok: false,
            state,
            events: [],
            error: `Cannot switch Corps '${corps.name}' to '${order.posture}' while divisions have pending attacks`,
          };
        }
      }
      if (order.posture === 'refit') {
        const acted =
          corps.hasMoved ||
          corps.hasAttacked ||
          corps.divisions.some((d) => d.hasMoved || d.hasAttacked);
        if (acted) {
          return {
            ok: false,
            state,
            events: [],
            error: `Cannot switch Corps '${corps.name}' to refit after units acted this turn`,
          };
        }
      }

      corps.posture = order.posture;
      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'POSTURE_UPDATED',
        payload: { corpsId: corps.id, posture: order.posture },
      });
      break;
    }

    case 'SET_FUEL_PRIORITY': {
      if (!VALID_FUEL_PRIORITIES.includes(order.priority)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Invalid fuel priority '${String(order.priority)}'`,
        };
      }
      const corps = next.corps.find((c) => c.id === order.corpsId && c.side === 'allies');
      if (corps === undefined) {
        return { ok: false, state, events: [], error: `Allied Corps '${order.corpsId}' not found` };
      }
      corps.fuelPriority = order.priority;
      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'FUEL_PRIORITY_UPDATED',
        payload: { corpsId: corps.id, priority: order.priority },
      });
      break;
    }

    case 'MOVE_DIVISION': {
      const found = findDivisionAndParentCorps(next, order.divisionId);
      if (found === null || found.division.side !== 'allies') {
        return {
          ok: false,
          state,
          events: [],
          error: `Allied division '${order.divisionId}' not found`,
        };
      }
      const { division, corps } = found;
      if (!isActiveDivision(division)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' is inactive or in transit`,
        };
      }
      if (isDivisionInPendingAttacks(next, division.id)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' is already committed to a pending attack`,
        };
      }
      const parisDirectiveActive = next.dispatches.some(
        (d) =>
          d.id === 'de_gaulle_paris' &&
          d.turnReceived === next.turn &&
          d.chosenOptionId === 'commit_liberate',
      );
      if (
        parisDirectiveActive &&
        corps.hasMoved &&
        corps.hqMpSpent === 0 &&
        division.hasMoved &&
        division.mpSpent === 0
      ) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' movement was expended by theater directive this turn`,
        };
      }
      if (division.hasMoved && isInEnemyZOC(next, division, 'allies')) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' already halted upon entering enemy ZOC this turn`,
        };
      }
      if (!isInBounds(order.targetCol, order.targetRow)) {
        return { ok: false, state, events: [], error: 'Target hex is out of bounds' };
      }
      const targetCoord: HexCoord = { col: order.targetCol, row: order.targetRow };
      if (!canStackDivisionAt(next, targetCoord, division)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Cannot stack division '${division.name}' at (${String(order.targetCol)},${String(order.targetRow)})`,
        };
      }

      const reachable = getReachableHexes(next, division, corps);
      const entry = reachable.get(hexKey(order.targetCol, order.targetRow));
      if (entry === undefined) {
        return {
          ok: false,
          state,
          events: [],
          error: `Target hex (${String(order.targetCol)},${String(order.targetRow)}) is not reachable by '${division.name}'`,
        };
      }

      executePeacefulDivisionPath(
        next,
        division,
        corps,
        entry.path,
        entry.cost,
        entry.entersEnemyZOC,
        rng,
        events,
      );
      break;
    }

    case 'MOVE_CORPS_HQ': {
      const corps = next.corps.find((c) => c.id === order.corpsId && c.side === 'allies');
      if (corps === undefined) {
        return { ok: false, state, events: [], error: `Allied Corps '${order.corpsId}' not found` };
      }
      const parisDirectiveActive = next.dispatches.some(
        (d) =>
          d.id === 'de_gaulle_paris' &&
          d.turnReceived === next.turn &&
          d.chosenOptionId === 'commit_liberate',
      );
      if (parisDirectiveActive && corps.hasMoved && corps.hqMpSpent === 0) {
        return {
          ok: false,
          state,
          events: [],
          error: `Corps HQ '${corps.name}' movement was expended by theater directive this turn`,
        };
      }
      if (corps.hasMoved && isInEnemyZOC(next, corps, 'allies')) {
        return {
          ok: false,
          state,
          events: [],
          error: `Corps HQ '${corps.name}' already halted upon entering enemy ZOC this turn`,
        };
      }
      if (!isInBounds(order.targetCol, order.targetRow)) {
        return { ok: false, state, events: [], error: 'Target hex is out of bounds' };
      }
      const targetCoord: HexCoord = { col: order.targetCol, row: order.targetRow };
      if (!canStackCorpsHQAt(next, targetCoord, corps)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Cannot stack Corps HQ '${corps.name}' at (${String(order.targetCol)},${String(order.targetRow)})`,
        };
      }

      const reachable = getReachableHQHexes(next, corps);
      const entry = reachable.get(hexKey(order.targetCol, order.targetRow));
      if (entry === undefined) {
        return {
          ok: false,
          state,
          events: [],
          error: `Target hex (${String(order.targetCol)},${String(order.targetRow)}) is not reachable by Corps HQ '${corps.name}'`,
        };
      }

      const origin: HexCoord = { col: corps.col, row: corps.row };
      for (let i = 1; i < entry.path.length; i += 1) {
        const prev = entry.path[i - 1];
        const step = entry.path[i];
        if (prev === undefined || step === undefined) continue;
        const tile = getHex(next.hexes, step.col, step.row);
        if (tile === undefined) continue;
        if (tile.owner !== 'allies') {
          tile.owner = 'allies';
          next.alliedHexesCapturedThisTurn += 1;
          syncCapturedPortStatuses(next);
          handleHexCapture(next, tile, 'allies', events, [prev], rng);
          events.push({
            turn: next.turn,
            phase: next.phase,
            type: 'HEX_CAPTURED',
            payload: {
              col: step.col,
              row: step.row,
              newOwner: 'allies',
              unopposed: true,
            },
          });
        } else if (!next.remagenChecked && crossesRhine(next.hexes, prev, step)) {
          events.push(...checkRemagenBridgeCrossing(next, prev, step, rng));
        }
      }

      corps.col = order.targetCol;
      corps.row = order.targetRow;
      corps.hasMoved = true;
      if (entry.entersEnemyZOC) {
        const effectiveMp = getEffectiveCorpsHQMP(next, corps);
        corps.hqMpSpent = Math.max(corps.hqMpSpent + entry.cost, effectiveMp);
      } else {
        corps.hqMpSpent += entry.cost;
      }

      refreshCommandRadius(next);
      refreshFogOfWar(next);

      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'CORPS_HQ_MOVED',
        payload: {
          corpsId: corps.id,
          from: origin,
          to: targetCoord,
          cost: entry.cost,
        },
      });
      break;
    }

    case 'MOVE_ARMY_GROUP_HQ': {
      const agHq = next.armyGroupHqs?.find((hq) => hq.id === order.armyGroupId);
      if (agHq === undefined || !agHq.active) {
        return {
          ok: false,
          state,
          events: [],
          error: `Active Army Group HQ '${order.armyGroupId}' not found`,
        };
      }
      if (!isInBounds(order.targetCol, order.targetRow)) {
        return { ok: false, state, events: [], error: 'Target hex is out of bounds' };
      }
      const targetCoord: HexCoord = { col: order.targetCol, row: order.targetRow };
      if (!canPlaceArmyGroupHQAt(next, targetCoord, agHq)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Cannot relocate ${agHq.name} HQ to (${String(order.targetCol)},${String(order.targetRow)})`,
        };
      }

      const reachable = getReachableArmyGroupHQHexes(next, agHq);
      const entry = reachable.get(hexKey(order.targetCol, order.targetRow));
      if (entry === undefined) {
        return {
          ok: false,
          state,
          events: [],
          error: `Target hex (${String(order.targetCol)},${String(order.targetRow)}) is not reachable by ${agHq.name} HQ`,
        };
      }

      const origin: HexCoord = { col: agHq.col, row: agHq.row };
      agHq.col = order.targetCol;
      agHq.row = order.targetRow;
      agHq.mpSpent += entry.cost;

      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'ARMY_GROUP_HQ_MOVED',
        payload: {
          armyGroupId: agHq.id,
          from: origin,
          to: targetCoord,
          cost: entry.cost,
        },
      });
      break;
    }

    case 'SET_CORPS_STANDING_ORDER': {
      if (!VALID_STANDING_ORDERS.includes(order.standingOrder)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Invalid standing order '${String(order.standingOrder)}'`,
        };
      }
      const corps = next.corps.find((c) => c.id === order.corpsId && c.side === 'allies');
      if (corps === undefined) {
        return { ok: false, state, events: [], error: `Allied Corps '${order.corpsId}' not found` };
      }

      if (order.standingOrder === 'advance_to_hex') {
        if (order.target === undefined || !isInBounds(order.target.col, order.target.row)) {
          return {
            ok: false,
            state,
            events: [],
            error: 'advance_to_hex standing order requires a valid in-bounds target coordinate',
          };
        }
        const targetTile = getHex(next.hexes, order.target.col, order.target.row);
        if (targetTile === undefined || !isPassableTerrain(targetTile.terrain)) {
          return {
            ok: false,
            state,
            events: [],
            error: 'advance_to_hex target hex must be passable land',
          };
        }
        corps.standingOrder = 'advance_to_hex';
        corps.standingOrderTarget = { col: order.target.col, row: order.target.row };
      } else {
        corps.standingOrder = order.standingOrder;
        delete corps.standingOrderTarget;
      }

      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'STANDING_ORDER_UPDATED',
        payload: {
          corpsId: corps.id,
          standingOrder: corps.standingOrder,
          target: corps.standingOrderTarget ?? null,
        },
      });
      break;
    }

    case 'ATTACK_HEX': {
      const targetCoord: HexCoord = { col: order.targetCol, row: order.targetRow };
      const validation = validateAttackOrder(next, order.attackerDivisionIds, targetCoord);
      if (!validation.ok) {
        return { ok: false, state, events: [], error: validation.error };
      }
      if (validation.attackerSide !== order.side) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Attacking divisions must belong to the ordering side',
        };
      }
      for (const entry of validation.attackers) {
        if (entry.division.hasAttacked || isDivisionInPendingAttacks(next, entry.division.id)) {
          return {
            ok: false,
            state,
            events: [],
            error: `Division '${entry.division.name}' has already been committed to an attack this turn`,
          };
        }
      }

      const enemySide = opposingSide(order.side);
      const hasEnemyPresent =
        getActiveDivisionsAt(next, targetCoord, enemySide).length > 0 ||
        getCorpsHQsAt(next, targetCoord, enemySide).length > 0;
      if (validation.targetHex.owner === order.side && !hasEnemyPresent) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Cannot declare an attack against an unoccupied friendly hex',
        };
      }

      next.pendingAttacks.push({
        attackerDivisionIds: [...order.attackerDivisionIds],
        targetCol: order.targetCol,
        targetRow: order.targetRow,
      });

      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'ATTACK_QUEUED',
        payload: {
          attackerDivisionIds: [...order.attackerDivisionIds],
          targetCol: order.targetCol,
          targetRow: order.targetRow,
        },
      });
      break;
    }

    case 'AIRBORNE_DROP': {
      const found = findDivisionAndParentCorps(next, order.divisionId);
      if (found === null || found.division.side !== 'allies') {
        return {
          ok: false,
          state,
          events: [],
          error: `Allied division '${order.divisionId}' not found`,
        };
      }
      const { division, corps } = found;
      if (division.type !== 'airborne') {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' is not an airborne division`,
        };
      }
      if (!isActiveDivision(division)) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' is inactive or in transit`,
        };
      }
      if (corps.posture === 'refit') {
        return {
          ok: false,
          state,
          events: [],
          error: `Cannot execute Airborne Drop while parent Corps '${corps.name}' is in refit posture`,
        };
      }
      if (division.hasUsedAirborneDrop) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' has already expended its one-time Airborne Drop`,
        };
      }
      if (
        division.hasMoved ||
        division.hasAttacked ||
        isDivisionInPendingAttacks(next, division.id)
      ) {
        return {
          ok: false,
          state,
          events: [],
          error: `Division '${division.name}' has already acted this turn`,
        };
      }
      if (next.weather !== 'clear' && next.weather !== 'overcast') {
        return {
          ok: false,
          state,
          events: [],
          error: `Airborne drops require clear or overcast weather (current: '${next.weather}')`,
        };
      }

      const targetCoord: HexCoord = { col: order.targetCol, row: order.targetRow };
      if (!isInBounds(targetCoord.col, targetCoord.row)) {
        return { ok: false, state, events: [], error: 'Airborne drop target is out of bounds' };
      }
      const targetTile = getHex(next.hexes, targetCoord.col, targetCoord.row);
      if (targetTile === undefined || !isPassableTerrain(targetTile.terrain)) {
        return { ok: false, state, events: [], error: 'Airborne drop target hex is impassable' };
      }
      const validDropTerrain =
        targetTile.terrain === 'clear' ||
        targetTile.terrain === 'urban' ||
        targetTile.riverEdges.length > 0;
      if (!validDropTerrain) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Airborne drop target must be clear, urban, or a river-bridge hex',
        };
      }

      const dist = hexDistance(division, targetCoord);
      if (dist < 1 || dist > 6) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Airborne drop target must be within 1 to 6 hexes of the division',
        };
      }
      if (!canStackDivisionAt(next, targetCoord, division)) {
        return {
          ok: false,
          state,
          events: [],
          error: 'Airborne drop target is occupied by enemy units or exceeds friendly stacking limit',
        };
      }

      const hasDedicatedCover = next.activeAirMissions.some(
        (m) =>
          m.type === 'airborne_supply_cover' &&
          m.targetCol === targetCoord.col &&
          m.targetRow === targetCoord.row,
      );
      if (!hasDedicatedCover) {
        if (corps.attachedAirWings < 1) {
          return {
            ok: false,
            state,
            events: [],
            error:
              'Airborne drop requires at least 1 attached Corps Air Wing or an Airborne Supply Cover mission on the target hex',
          };
        }
        // Convert 1 attached CAS wing into an active drop-cover sortie so 3-bucket total stays exact
        corps.attachedAirWings -= 1;
        next.activeAirMissions.push({
          id: `air_drop_cover_${String(targetCoord.col)}_${String(targetCoord.row)}_t${String(next.turn)}_${String(next.activeAirMissions.length + 1)}`,
          type: 'airborne_supply_cover',
          targetCol: targetCoord.col,
          targetRow: targetCoord.row,
          wingsCommitted: 1,
        });
        recomputeStrategicBombingWings(next);
      }

      const origin: HexCoord = { col: division.col, row: division.row };
      division.col = targetCoord.col;
      division.row = targetCoord.row;
      division.fatigue = clampInt(division.fatigue + 20, 0, 100);
      division.airborneDropSupplyTurns = 3;
      division.hasUsedAirborneDrop = true;
      division.hasMoved = true;
      division.mpSpent = getEffectiveDivisionMP(next, division, corps);
      division.supplyStatus = 'supplied';

      if (targetTile.owner !== 'allies') {
        targetTile.owner = 'allies';
        next.alliedHexesCapturedThisTurn += 1;
        syncCapturedPortStatuses(next);
        handleHexCapture(next, targetTile, 'allies', events, [origin], rng);
        events.push({
          turn: next.turn,
          phase: next.phase,
          type: 'HEX_CAPTURED',
          payload: {
            col: targetCoord.col,
            row: targetCoord.row,
            newOwner: 'allies',
            unopposed: true,
          },
        });
      }

      refreshCommandRadius(next);
      refreshFogOfWar(next);

      next.battleLog.push(
        `Airborne drop executed: ${division.name} landed at (${String(targetCoord.col)},${String(targetCoord.row)}) with 3 turns of emergency air supply.`,
      );
      events.push({
        turn: next.turn,
        phase: next.phase,
        type: 'AIRBORNE_DROP_EXECUTED',
        payload: {
          divisionId: division.id,
          from: origin,
          to: targetCoord,
          airborneDropSupplyTurns: division.airborneDropSupplyTurns,
        },
      });
      break;
    }
  }

  next.rngState = rng.getState();
  return { ok: true, state: next, events };
}

/**
 * Applies a sequence of OrderPackets deterministically, stopping cleanly on the first error.
 */
export function applyOrders(
  state: CampaignState,
  orders: readonly OrderPacket[],
  options?: TurnExecutionOptions,
): ApplyOrderResult {
  let current = state;
  const allEvents: GameEvent[] = [];

  for (const order of orders) {
    const res = applyOrder(current, order, options);
    if (!res.ok) {
      return {
        ok: false,
        state: current,
        events: allEvents,
        ...(res.error !== undefined ? { error: res.error } : {}),
      };
    }
    current = res.state;
    allEvents.push(...res.events);
  }

  return {
    ok: true,
    state: current,
    events: allEvents,
  };
}

// ---------------------------------------------------------------------------
// 5. Default M1 OB West AI Runner (Clean Seam for M4 src/engine/aiObWest.ts)
// ---------------------------------------------------------------------------

function evaluateAxisDoctrine(state: CampaignState): AxisDoctrine {
  // 1. Collapse: Allies east of Rhine in force (>= 2 active divs) OR Axis avg strength < 35%
  let alliedEastOfRhineCount = 0;
  let axisStrengthSum = 0;
  let axisActiveCount = 0;

  for (const corps of state.corps) {
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      if (corps.side === 'allies') {
        const tile = getHex(state.hexes, div.col, div.row);
        if (tile?.isEastOfRhine === true) {
          alliedEastOfRhineCount += 1;
        }
      } else {
        axisStrengthSum += div.strength;
        axisActiveCount += 1;
      }
    }
  }

  if (alliedEastOfRhineCount >= 2 || (axisActiveCount > 0 && axisStrengthSum / axisActiveCount < 35)) {
    return 'collapse';
  }

  // 2. Winter Counterstroke: Turns 23..28, overcast/snow_freeze, Panzer reserves ready
  if (
    state.turn >= 23 &&
    state.turn <= 28 &&
    (state.weather === 'overcast' || state.weather === 'snow_freeze') &&
    state.axisInternal.fuelPool >= 20
  ) {
    const hasReadyPanzer = state.corps.some(
      (c) =>
        c.side === 'axis' &&
        c.divisions.some(
          (d) =>
            isActiveDivision(d) &&
            (d.type === 'armored' || d.type === 'ss_panzer') &&
            d.strength >= 50,
        ),
    );
    if (hasReadyPanzer) {
      return 'winter_counterstroke';
    }
  }

  // 3. Westwall Defense: Paris fallen OR Allies within 3 hexes of Westwall / Antwerp / Brussels
  const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
  if (paris?.owner === 'allies') {
    return 'westwall_defense';
  }

  const westwallHexes: HexCoord[] = [];
  for (const tile of state.hexes) {
    if (tile.terrain === 'westwall') {
      westwallHexes.push({ col: tile.col, row: tile.row });
    }
  }

  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      if (
        hexDistance(div, ANTWERP_HEX) <= 3 ||
        westwallHexes.some((ww) => hexDistance(div, ww) <= 3)
      ) {
        return 'westwall_defense';
      }
    }
  }

  return 'mobile_delay';
}

/**
 * Deterministic Milestone 1 OB West AI baseline:
 * - Updates 4-state Axis doctrine state machine
 * - Spawns scripted Axis reinforcements (Turns 12, 14, 24)
 * - Triggers Operation Bodenplatte (Turns 23..28, winter_counterstroke, readiness >= 70)
 * - Deploys Luftwaffe shield on key threatened Axis Corps
 * - Executes legal deterministic defensive postures & opportunistic counterattacks
 *   (respecting panzerSurpriseLockTurns & g2SurpriseDelay, consuming & resetting obWestExploitBonus)
 */
export const defaultM1AxisAiRunner: AxisAiRunner = (
  state: CampaignState,
  rng: RngLike,
  dataPack?: CampaignDataPack,
): GameEvent[] => {
  const events: GameEvent[] = [];

  // 1. Doctrine transition
  const previousDoctrine = state.axisInternal.doctrine;
  const nextDoctrine = evaluateAxisDoctrine(state);
  if (nextDoctrine !== previousDoctrine) {
    state.axisInternal.doctrine = nextDoctrine;
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'AXIS_DOCTRINE_CHANGED',
      payload: { from: previousDoctrine, to: nextDoctrine },
    });
  }

  // 2. Scripted Axis reinforcements
  const resolvedPack =
    dataPack ?? getCachedDefaultDataPack(state.overlordPlan.landingSite, state.overlordPlan.launchDate);
  spawnScheduledWavesForSide(state, resolvedPack, 'axis', events);

  // 3. One-time Operation Bodenplatte trigger
  const bodenplatte = tryTriggerBodenplatte(state);
  events.push(...bodenplatte.events);

  // 4. Deploy Luftwaffe shield on highest-priority threatened Axis Corps
  if (state.axisInternal.luftwaffeReadiness >= 15) {
    const activeAlliedDivs: Division[] = [];
    for (const c of state.corps) {
      if (c.side !== 'allies') continue;
      for (const d of c.divisions) {
        if (isActiveDivision(d)) activeAlliedDivs.push(d);
      }
    }

    const shieldCandidates = state.corps
      .filter(
        (c) =>
          c.side === 'axis' &&
          !c.luftwaffeShielded &&
          c.divisions.some(isActiveDivision),
      )
      .map((corps) => {
        const isAdjacentToAllies = corps.divisions.some(
          (d) => isActiveDivision(d) && activeAlliedDivs.some((ad) => hexDistance(d, ad) <= 1),
        );
        const vpHeld = corps.divisions.reduce((acc, d) => {
          if (!isActiveDivision(d)) return acc;
          const t = getHex(state.hexes, d.col, d.row);
          return acc + (t?.vpValue ?? 0);
        }, 0);
        return { corps, isAdjacentToAllies, vpHeld };
      })
      .filter((item) => item.isAdjacentToAllies)
      .sort(
        (a, b) =>
          b.vpHeld - a.vpHeld || a.corps.id.localeCompare(b.corps.id),
      );

    const bestTarget = shieldCandidates[0];
    if (bestTarget !== undefined) {
      const shieldRes = applyLuftwaffeShield(state, bestTarget.corps.id);
      if (shieldRes.ok) {
        events.push(...shieldRes.events);
      }
    }
  }

  // 5. Deterministic posture assignment by doctrine
  for (const corps of state.corps) {
    if (corps.side !== 'axis') continue;
    const activeDivs = corps.divisions.filter(isActiveDivision);
    if (activeDivs.length === 0) continue;

    const isPanzerCorps = activeDivs.some((d) => isArmoredClass(d.type));
    const holdsFortOrCity = activeDivs.some((d) => {
      const tile = getHex(state.hexes, d.col, d.row);
      return (
        tile !== undefined &&
        (tile.terrain === 'westwall' || tile.terrain === 'urban' || tile.vpValue > 0)
      );
    });

    if (state.axisInternal.doctrine === 'winter_counterstroke' && isPanzerCorps) {
      corps.posture = 'assault';
    } else if (
      state.axisInternal.doctrine === 'collapse' ||
      (state.axisInternal.doctrine === 'westwall_defense' && holdsFortOrCity)
    ) {
      corps.posture = 'hold';
    } else if (corps.id === 'corps_lxxxix_de') {
      corps.posture = 'hold';
    } else {
      corps.posture = 'standard';
    }
  }

  // 6. Opportunistic legal counterattacks (bounded to max 2/turn, respecting locks & Blackout)
  refreshCommandRadius(state);
  if (!state.axisInternal.g2SurpriseDelay && state.axisInternal.fuelPool >= 15) {
    const oddsThreshold =
      state.hiddenRelationships.obWestExploitBonus > 0 ||
      state.axisInternal.doctrine === 'winter_counterstroke'
        ? 1.2
        : 1.35;

    const alliedOccupiedHexMap = new Map<string, HexCoord>();
    for (const c of state.corps) {
      if (c.side !== 'allies') continue;
      for (const d of c.divisions) {
        if (isActiveDivision(d)) {
          alliedOccupiedHexMap.set(hexKey(d.col, d.row), { col: d.col, row: d.row });
        }
      }
    }

    const alliedTargets = [...alliedOccupiedHexMap.values()].sort(
      (a, b) => a.row - b.row || a.col - b.col,
    );

    let counterattacksExecuted = 0;
    for (const targetCoord of alliedTargets) {
      if (counterattacksExecuted >= 2) break;

      const eligibleAxisDivs: string[] = [];
      for (const corps of state.corps) {
        if (corps.side !== 'axis') continue;
        if (corps.posture === 'hold' || corps.posture === 'refit') continue;
        for (const div of corps.divisions) {
          if (!isActiveDivision(div) || div.hasAttacked) continue;
          if (state.axisInternal.panzerSurpriseLockTurns > 0 && isArmoredClass(div.type)) {
            continue;
          }
          if (div.supplyStatus === 'out_of_supply') continue;
          if (hexDistance(div, targetCoord) === 1) {
            eligibleAxisDivs.push(div.id);
          }
        }
      }

      if (eligibleAxisDivs.length === 0) continue;
      eligibleAxisDivs.sort();

      const check = validateAttackOrder(state, eligibleAxisDivs, targetCoord);
      if (!check.ok) continue;
      const preview = previewCombatOdds(state, eligibleAxisDivs, targetCoord);
      if (preview.expectedOdds >= oddsThreshold) {
        const res = resolveCombat(state, eligibleAxisDivs, targetCoord, rng);
        events.push(...res.events);
        state.axisInternal.fuelPool = clampInt(state.axisInternal.fuelPool - 3, 0, 100);
        counterattacksExecuted += 1;
      }
    }
  }

  // 7. Consume & reset OB West exploit window, decrement Axis locks, modest weekly recovery
  state.hiddenRelationships.obWestExploitBonus = 0;
  state.axisInternal.panzerSurpriseLockTurns = Math.max(
    0,
    state.axisInternal.panzerSurpriseLockTurns - 1,
  );
  state.axisInternal.readinessBonusTurns = Math.max(0, state.axisInternal.readinessBonusTurns - 1);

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

  syncCapturedPortStatuses(state);
  refreshCommandRadius(state);
  return events;
};

// ---------------------------------------------------------------------------
// 6. 7-Step Deterministic End-of-Turn Tick (`endTurn` / `stepTurn`)
// ---------------------------------------------------------------------------

function executeStandingOrdersStep(
  state: CampaignState,
  standingOrderMpPenaltyByCorps: ReadonlyMap<string, number>,
  rng: RngLike,
  events: GameEvent[],
): void {
  const alliedCorps = state.corps
    .filter((c) => c.side === 'allies')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const corps of alliedCorps) {
    if (corps.standingOrder === 'manual') continue;

    if (corps.standingOrder === 'hold_sector') {
      const hasAttack =
        corps.hasAttacked ||
        corps.divisions.some((d) => d.hasAttacked || isDivisionInPendingAttacks(state, d.id));
      if (!hasAttack) {
        corps.posture = 'hold';
      }
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'STANDING_ORDER_EXECUTED',
        payload: { corpsId: corps.id, standingOrder: 'hold_sector' },
      });
      continue;
    }

    if (corps.standingOrder === 'refit') {
      const acted =
        corps.hasMoved ||
        corps.hasAttacked ||
        corps.divisions.some(
          (d) => d.hasMoved || d.hasAttacked || isDivisionInPendingAttacks(state, d.id),
        );
      if (!acted) {
        corps.posture = 'refit';
      }
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'STANDING_ORDER_EXECUTED',
        payload: { corpsId: corps.id, standingOrder: 'refit' },
      });
      continue;
    }

    if (corps.standingOrder === 'advance_to_hex' && corps.standingOrderTarget !== undefined) {
      const target = corps.standingOrderTarget;
      const mpPenalty = standingOrderMpPenaltyByCorps.get(corps.id) ?? 0;

      const sortedDivs = [...corps.divisions].sort((a, b) => a.id.localeCompare(b.id));
      let movedAny = false;

      for (const div of sortedDivs) {
        if (!isActiveDivision(div)) continue;
        if (div.hasMoved || div.hasAttacked || isDivisionInPendingAttacks(state, div.id)) {
          continue;
        }
        if (div.col === target.col && div.row === target.row) continue;

        const baseMp = getEffectiveDivisionMP(state, div, corps);
        const remainingMp = Math.max(0, baseMp - div.mpSpent - mpPenalty);
        if (remainingMp <= 0) continue;

        const reachable = getReachableHexes(state, div, corps, remainingMp);
        if (reachable.size === 0) continue;

        const moveClass = isArmoredClass(div.type) ? 'arm' : 'inf';
        const fullPath = findShortestPath(state, div, target, 'allies', moveClass);

        let chosenEntry = undefined;
        if (fullPath !== null) {
          for (let i = fullPath.path.length - 1; i >= 1; i -= 1) {
            const stepCoord = fullPath.path[i];
            if (stepCoord === undefined) continue;
            const match = reachable.get(hexKey(stepCoord.col, stepCoord.row));
            if (match !== undefined) {
              chosenEntry = match;
              break;
            }
          }
        }

        if (chosenEntry === undefined) {
          const curDist = hexDistance(div, target);
          const closerEntries = [...reachable.values()]
            .filter((entry) => hexDistance(entry.coord, target) < curDist)
            .sort(
              (a, b) =>
                hexDistance(a.coord, target) - hexDistance(b.coord, target) ||
                a.cost - b.cost ||
                a.coord.row - b.coord.row ||
                a.coord.col - b.coord.col,
            );
          chosenEntry = closerEntries[0];
        }

        if (chosenEntry !== undefined) {
          executePeacefulDivisionPath(
            state,
            div,
            corps,
            chosenEntry.path,
            chosenEntry.cost,
            chosenEntry.entersEnemyZOC,
            rng,
            events,
          );
          movedAny = true;
        }
      }

      // Advance Corps HQ to keep pace with advancing divisions
      if (!corps.hasMoved) {
        const hqBaseMp = getEffectiveCorpsHQMP(state, corps);
        const hqRemainingMp = Math.max(0, hqBaseMp - corps.hqMpSpent - mpPenalty);
        if (hqRemainingMp > 0) {
          const hqReachable = getReachableHQHexes(state, corps, hqRemainingMp);
          const curHqDist = hexDistance(corps, target);
          const bestHq = [...hqReachable.values()]
            .filter((entry) => !entry.entersEnemyZOC && hexDistance(entry.coord, target) < curHqDist)
            .sort(
              (a, b) =>
                hexDistance(a.coord, target) - hexDistance(b.coord, target) ||
                a.cost - b.cost ||
                a.coord.row - b.coord.row ||
                a.coord.col - b.coord.col,
            )[0];
          if (bestHq !== undefined) {
            const origin: HexCoord = { col: corps.col, row: corps.row };
            for (let i = 1; i < bestHq.path.length; i += 1) {
              const prev = bestHq.path[i - 1];
              const step = bestHq.path[i];
              if (prev === undefined || step === undefined) continue;
              const tile = getHex(state.hexes, step.col, step.row);
              if (tile === undefined) continue;
              if (tile.owner !== 'allies') {
                tile.owner = 'allies';
                state.alliedHexesCapturedThisTurn += 1;
                syncCapturedPortStatuses(state);
                handleHexCapture(state, tile, 'allies', events, [prev], rng);
                events.push({
                  turn: state.turn,
                  phase: state.phase,
                  type: 'HEX_CAPTURED',
                  payload: {
                    col: step.col,
                    row: step.row,
                    newOwner: 'allies',
                    unopposed: true,
                  },
                });
              } else if (!state.remagenChecked && crossesRhine(state.hexes, prev, step)) {
                events.push(...checkRemagenBridgeCrossing(state, prev, step, rng));
              }
            }
            corps.col = bestHq.coord.col;
            corps.row = bestHq.coord.row;
            corps.hasMoved = true;
            corps.hqMpSpent += bestHq.cost;
            events.push({
              turn: state.turn,
              phase: state.phase,
              type: 'CORPS_HQ_MOVED',
              payload: {
                corpsId: corps.id,
                from: origin,
                to: bestHq.coord,
                cost: bestHq.cost,
              },
            });
          }
        }
      }

      refreshCommandRadius(state);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'STANDING_ORDER_EXECUTED',
        payload: {
          corpsId: corps.id,
          standingOrder: 'advance_to_hex',
          target,
          mpPenalty,
          movedAny,
        },
      });
    }
  }
}

function resolvePlayerCombatStep(
  state: CampaignState,
  rng: RngLike,
  events: GameEvent[],
): number {
  let vpCityAttritionThisTurn = 0;

  if (state.pendingAttacks.length > 0) {
    refreshCommandRadius(state);
    // Group converging attacks by target hex sorted strictly by (targetRow, targetCol)
    const grouped = new Map<
      string,
      { readonly target: HexCoord; readonly attackerIds: string[] }
    >();

    for (const pending of state.pendingAttacks) {
      const key = hexKey(pending.targetCol, pending.targetRow);
      let group = grouped.get(key);
      if (group === undefined) {
        group = {
          target: { col: pending.targetCol, row: pending.targetRow },
          attackerIds: [],
        };
        grouped.set(key, group);
      }
      for (const divId of pending.attackerDivisionIds) {
        if (!group.attackerIds.includes(divId)) {
          group.attackerIds.push(divId);
        }
      }
    }

    const sortedGroups = [...grouped.values()].sort(
      (a, b) => a.target.row - b.target.row || a.target.col - b.target.col,
    );

    for (const group of sortedGroups) {
      const validIds = group.attackerIds.filter((id) => {
        const found = findDivisionAndParentCorps(state, id);
        return (
          found !== null &&
          isActiveDivision(found.division) &&
          !found.division.hasAttacked &&
          hexDistance(found.division, group.target) === 1 &&
          found.corps.posture !== 'hold' &&
          found.corps.posture !== 'refit'
        );
      });
      if (validIds.length === 0) continue;

      const check = validateAttackOrder(state, validIds, group.target);
      if (!check.ok) continue;

      const targetTile = getHex(state.hexes, group.target.col, group.target.row);
      const isVpCity = (targetTile?.vpValue ?? 0) > 0;
      const beforeAlliedLost = state.alliedStrengthLostThisTurn;

      const res = resolveCombat(state, validIds, group.target, rng);
      events.push(...res.events);

      if (isVpCity) {
        vpCityAttritionThisTurn += state.alliedStrengthLostThisTurn - beforeAlliedLost;
      }
    }

    state.pendingAttacks = [];
  }

  // Clear Axis Luftwaffe shields after player combat resolves (freshly set during Step 4 AI)
  for (const corps of state.corps) {
    if (corps.side === 'axis') {
      corps.luftwaffeShielded = false;
    }
  }

  // Apply this turn's Bucket 3 Strategic Bombing tick while active air allocations are intact
  events.push(...applyStrategicBombingTick(state));
  syncCapturedPortStatuses(state);

  return vpCityAttritionThisTurn;
}

function updateSupplyAndLogisticsPoolStep(
  state: CampaignState,
  fuelAllocationDrifts: Readonly<Record<string, number>>,
  events: GameEvent[],
): void {
  syncCapturedPortStatuses(state);
  updateSupplyNetwork(state);

  // Honor active Airborne / Supply Drop Cover missions for pocketed friendly units (1-turn emergency supply)
  const airCoveredHexKeys = new Set<string>();
  for (const mission of state.activeAirMissions) {
    if (mission.type !== 'airborne_supply_cover') continue;
    const targetCoord: HexCoord = { col: mission.targetCol, row: mission.targetRow };
    airCoveredHexKeys.add(hexKey(targetCoord.col, targetCoord.row));
    for (const corps of getCorpsHQsAt(state, targetCoord, 'allies')) {
      corps.supplyStatus = 'supplied';
    }
    for (const div of getActiveDivisionsAt(state, targetCoord, 'allies')) {
      div.supplyStatus = 'supplied';
    }
  }

  const staffMods = resolveStaffModifiers(state.staff);
  const mix = state.hqPolicies.shippingMix;

  // 1. Allied Port Throughput -> Weekly Fuel Inflow
  let rawPortCapacity = 0;
  let majorPortOpen = false;
  for (const tile of state.hexes) {
    if (tile.owner === 'allies' && tile.portCapacity > 0 && tile.portActive) {
      rawPortCapacity += tile.portCapacity;
      if (MAJOR_CHANNEL_PORTS.some((p) => p.col === tile.col && p.row === tile.row)) {
        majorPortOpen = true;
      }
    }
  }

  let effectivePortCap = rawPortCapacity;
  if (majorPortOpen) {
    effectivePortCap *= staffMods.portCapacityMult;
  }
  effectivePortCap *= staffMods.rearThroughputMult * staffMods.fuelReserveMult;

  let fuelInflow = effectivePortCap * 0.65 * (mix.fuelAmmo / 70);
  if (state.earlyFuelBonusTurns > 0) {
    fuelInflow *= state.earlyFuelBonusMult;
  }
  if (state.dragoonFuelTaxTurns > 0) {
    fuelInflow *= 0.9;
  }
  if (state.extraFuelWaveTurns > 0) {
    fuelInflow *= 1.2;
  }
  const activeReqId = state.hqPolicies.activeRequisitionId;
  if (activeReqId !== null) {
    const reqPenalty = REQUISITION_CATALOG[activeReqId].fuelInflowPenalty;
    if (reqPenalty > 0) {
      fuelInflow *= 1 - reqPenalty;
    }
  }
  if (state.rearAreaStability < 40) {
    fuelInflow *= 0.9;
  }
  fuelInflow = Math.min(45, fuelInflow);

  // 2. Weekly Allied Fuel Consumption
  const activeAgSet = new Set<string>();
  let rawDemand = 0;
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    const postureMult =
      corps.posture === 'assault'
        ? 1.5 * staffMods.assaultFuelMult
        : corps.posture === 'hold'
          ? 0.5
          : corps.posture === 'refit'
            ? 0.35
            : 1.0;
    if (corps.posture === 'assault' || corps.posture === 'standard') {
      if (corps.divisions.some(isActiveDivision)) {
        activeAgSet.add(corps.armyGroup);
      }
    }
    for (const div of corps.divisions) {
      if (isActiveDivision(div)) {
        rawDemand += div.fuelNeed * postureMult;
      }
    }
  }
  if (activeAgSet.size >= 2) {
    rawDemand *= staffMods.multiAgFuelMult;
  }
  const fuelConsumption = rawDemand * 0.35;

  state.fuelPool = clampInt(state.fuelPool + Math.round(fuelInflow - fuelConsumption), 0, 100);

  // 3. Apply Fuel Priority & Hidden Corps Command AI Fuel Allocation Drifts
  const priorityBonusMap: Readonly<Record<FuelPriority, number>> = {
    priority: 15,
    normal: 0,
    low: -15,
  };

  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    const drift = fuelAllocationDrifts[corps.id] ?? 0;
    const effectiveScore =
      state.fuelPool + priorityBonusMap[corps.fuelPriority] + Math.round(drift * 40);

    const fuelStarved =
      (mix.fuelAmmo < 20 && corps.fuelPriority !== 'priority') ||
      (state.fuelPool < 35 && effectiveScore < 25) ||
      (state.fuelPool < 55 && corps.fuelPriority === 'low' && drift < -0.15);

    if (fuelStarved) {
      if (
        corps.supplyStatus === 'supplied' &&
        !airCoveredHexKeys.has(hexKey(corps.col, corps.row))
      ) {
        corps.supplyStatus = 'low_fuel';
      }
      for (const div of corps.divisions) {
        if (
          isActiveDivision(div) &&
          div.supplyStatus === 'supplied' &&
          !(div.type === 'airborne' && div.airborneDropSupplyTurns > 0) &&
          !airCoveredHexKeys.has(hexKey(div.col, div.row))
        ) {
          div.supplyStatus = 'low_fuel';
        }
      }
    }
  }

  // 4. Update Montgomery & Patton low-fuel dispatch triggers
  const montyLowFuel = state.corps.some(
    (c) =>
      c.side === 'allies' &&
      c.armyGroup === 'ag_21uk' &&
      c.divisions.some(isActiveDivision) &&
      (c.supplyStatus === 'low_fuel' || c.supplyStatus === 'out_of_supply'),
  );
  if (montyLowFuel) {
    state.montyConsecutiveLowFuelTurns += 1;
    adjustStakeholderTrust(state, 'montgomery', -2, { reason: 'fuel_starvation' });
  } else {
    state.montyConsecutiveLowFuelTurns = 0;
  }

  const pattonAssaultLowFuel = state.corps.some(
    (c) =>
      c.side === 'allies' &&
      c.army === '3rd_us' &&
      c.posture === 'assault' &&
      c.divisions.some((d) => isActiveDivision(d) && d.supplyStatus === 'low_fuel'),
  );
  if (pattonAssaultLowFuel) {
    state.pattonPushedEastLowFuel = true;
  }

  // 5. Refresh command radius & apply pocket attrition
  refreshCommandRadius(state);
  const attrition = applyPocketAttrition(state);
  if (attrition.attritedDivisionIds.length > 0) {
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'POCKET_ATTRITION',
      payload: {
        attritedDivisionIds: [...attrition.attritedDivisionIds],
        surrenderedDivisionIds: [...attrition.surrenderedDivisionIds],
      },
    });
  }
  for (const divId of attrition.surrenderedDivisionIds) {
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'DIVISION_SURRENDERED',
      payload: { divisionId: divId, reason: 'pocket_exhaustion' },
    });
  }
}

function advanceCalendarAndWeatherStep(
  state: CampaignState,
  dataPack: CampaignDataPack,
  rng: RngLike,
  events: GameEvent[],
): void {
  // 1. Advance turn & calendar date (+7 UTC days, capped at 1945-05-08 after maxTurns)
  state.turn += 1;
  if (state.turn > state.maxTurns) {
    state.dateISO = VE_DAY_ISO;
  } else {
    state.dateISO = addDaysISO(state.dateISO, 7);
  }

  // 2. Mulberry storm countdown & Normandy (8,12) port restoration when 1 -> 0
  if (state.mulberryStormTurnsRemaining > 0) {
    state.mulberryStormTurnsRemaining -= 1;
    if (state.mulberryStormTurnsRemaining === 0) {
      const mulberry = getHex(state.hexes, MULBERRY_HEX.col, MULBERRY_HEX.row);
      if (mulberry !== undefined && mulberry.owner === 'allies') {
        mulberry.portCapacity = Math.max(mulberry.portCapacity, 10);
        mulberry.portActive = true;
        state.battleLog.push(
          'Normandy Mulberry harbor caissons repaired; full beachhead unloading capacity restored.',
        );
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'MULBERRY_PORT_RESTORED',
          payload: {
            col: MULBERRY_HEX.col,
            row: MULBERRY_HEX.row,
            portCapacity: mulberry.portCapacity,
          },
        });
      }
    }
  }

  // 3. Decrement timed operational & dispatch counters
  state.flandersAirPenaltyTurns = Math.max(0, state.flandersAirPenaltyTurns - 1);
  state.dragoonFuelTaxTurns = Math.max(0, state.dragoonFuelTaxTurns - 1);
  state.earlyFuelBonusTurns = Math.max(0, state.earlyFuelBonusTurns - 1);
  state.bodenplatteTurnsRemaining = Math.max(0, state.bodenplatteTurnsRemaining - 1);
  state.bomberAutonomyLockTurns = Math.max(0, state.bomberAutonomyLockTurns - 1);
  state.extraFuelWaveTurns = Math.max(0, state.extraFuelWaveTurns - 1);
  state.shellRationModTurns = Math.max(0, state.shellRationModTurns - 1);
  if (state.shellRationModTurns === 0) {
    state.shellRationAttackDelta = 0;
  }

  // 4. Decrement map tile interdiction & expired carpet bombing
  for (const tile of state.hexes) {
    if (tile.interdictedTurns > 0) {
      tile.interdictedTurns -= 1;
    }
    if (tile.carpetBombedTurn !== null && tile.carpetBombedTurn < state.turn) {
      tile.carpetBombedTurn = null;
    }
  }

  // 5. Advance blown Rhine bridge engineering repairs
  for (const bridge of state.rhineBridges) {
    if (bridge.status === 'blown' && bridge.repairTurnsRemaining > 0) {
      bridge.repairTurnsRemaining -= 1;
      if (bridge.repairTurnsRemaining === 0) {
        bridge.status = 'repaired';
        state.battleLog.push(
          `Engineers completed Rhine bridge repair at (${String(bridge.col)},${String(bridge.row)}).`,
        );
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'RHINE_BRIDGE_REPAIRED',
          payload: { col: bridge.col, row: bridge.row, edge: bridge.edge },
        });
      }
    }
  }

  // 6. Advance pending US infantry draft
  if (state.pendingUsDraft !== null) {
    state.pendingUsDraft.turnsRemaining -= 1;
    if (state.pendingUsDraft.turnsRemaining <= 0) {
      const arrivedPoints = state.pendingUsDraft.points;
      const arrivedExp = state.pendingUsDraft.minExp;
      state.replacementPoints += arrivedPoints;
      state.combRearDraftActive = false;
      state.pendingUsDraft = null;
      state.battleLog.push(`Emergency US replacement draft arrived (+${String(arrivedPoints)} RP).`);
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'US_DRAFT_ARRIVED',
        payload: { points: arrivedPoints, minExp: arrivedExp },
      });
    }
  }

  // 7. Decrement Corps & Division timers, handle temporary AG transfer returns, reset action flags
  for (const corps of state.corps) {
    corps.hasMoved = false;
    corps.hasAttacked = false;
    corps.hqMpSpent = 0;
    corps.commanderVisitedThisTurn = false;
    if (corps.revealedTurnsRemaining > 0) {
      corps.revealedTurnsRemaining -= 1;
    }
    if (corps.crossNationalTransferTurns > 0) {
      corps.crossNationalTransferTurns -= 1;
    }
    if (corps.temporaryTransferReturn !== undefined) {
      corps.temporaryTransferReturn.turnsRemaining -= 1;
      if (corps.temporaryTransferReturn.turnsRemaining <= 0) {
        corps.armyGroup = corps.temporaryTransferReturn.originalArmyGroup;
        corps.crisisAuthorizedTransfer = false;
        corps.crossNationalTransferTurns = 0;
        delete corps.temporaryTransferReturn;
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'TEMPORARY_TRANSFER_RETURNED',
          payload: { corpsId: corps.id, armyGroup: corps.armyGroup },
        });
      }
    }

    for (const div of corps.divisions) {
      div.hasMoved = false;
      div.hasAttacked = false;
      // Preserve negative mpSpent earned by G-3 Spearhead Planner exploitation bonus
      div.mpSpent = div.mpSpent < 0 ? div.mpSpent : 0;
      if (div.inTransitTurns > 0) {
        div.inTransitTurns -= 1;
        if (div.inTransitTurns === 0 && div.strength > 0) {
          // Target current parent Corps HQ hex and ensure legal friendly-owned stacking
          const hqCoord: HexCoord = { col: corps.col, row: corps.row };
          div.col = hqCoord.col;
          div.row = hqCoord.row;
          const hqTile = getHex(state.hexes, hqCoord.col, hqCoord.row);
          if (
            hqTile === undefined ||
            hqTile.owner !== div.side ||
            !canStackDivisionAt(state, hqCoord, div)
          ) {
            const safeCoord = findSafeHexForDivision(state, div, corps, corps.commandRadius);
            if (safeCoord !== null) {
              div.col = safeCoord.col;
              div.row = safeCoord.row;
            }
          }
          ensureTileOwnedByUnitSide(state, { col: div.col, row: div.row }, div.side, events);
          div.inCommandRadius = hexDistance(div, corps) <= corps.commandRadius;
        }
      }
      if (div.airborneDropSupplyTurns > 0) {
        div.airborneDropSupplyTurns -= 1;
      }
      if (div.recentlyReinforcedTurns > 0) {
        div.recentlyReinforcedTurns -= 1;
      }
    }
  }

  // 8. Reset per-turn HQ flags & expired strategic air missions (maintain 3-bucket invariant on VE Day too)
  if (state.armyGroupHqs !== undefined) {
    for (const agHq of state.armyGroupHqs) {
      agHq.mpSpent = 0;
    }
    ensureSafeArmyGroupHqs(state);
  }
  state.commanderVisitUsedThisTurn = false;
  state.armyGroupVisitBonus = null;
  state.hqPolicies.pressPostureChangedThisTurn = false;
  state.activeAirMissions = [];
  recomputeStrategicBombingWings(state);

  if (state.turn <= state.maxTurns) {
    // 9. Spawn scheduled Allied reinforcements (Turn 3, 5, 6, 8, 9 Dragoon, 14, 22)
    spawnScheduledWavesForSide(state, dataPack, 'allies', events);

    // 10. Roll weekly seasonal weather
    state.weather = rollWeather(state.dateISO, rng);
    events.push({
      turn: state.turn,
      phase: state.phase,
      type: 'WEATHER_ROLLED',
      payload: { turn: state.turn, dateISO: state.dateISO, weather: state.weather },
    });

    // 11. Recompute weekly Allied air wings & trim excess allocations deterministically
    state.airWingsTotal = computeWeeklyAirWings(state);
    events.push(...trimExcessAirAllocations(state));

    // 12. Auto-resolve weather-delayed Commander's Flight without consuming new turn's 1/1 flag
    events.push(...resolvePendingCommanderVisit(state));

    // 13. Refresh ports, command radius & supply network for newly arrived units
    syncCapturedPortStatuses(state);
    refreshCommandRadius(state);
    updateSupplyNetwork(state);
  }
}

function computeLogisticsAndPolicyEffectsStep(
  state: CampaignState,
  vpCityAttritionThisTurn: number,
  rng: RngLike,
  events: GameEvent[],
): void {
  const staffMods = resolveStaffModifiers(state.staff);
  const mix = state.hqPolicies.shippingMix;

  // 1. SHAEF Press Posture weekly effects (must run BEFORE clearing turn capture/loss counters)
  events.push(...applyPressPostureTurnEffects(state, rng));
  state.alliedHexesCapturedThisTurn = 0;
  state.alliedStrengthLostThisTurn = 0;

  // 2. Red Ball Winter Gear & Winter/Snow Fatigue
  if (mix.winterGear >= 60) {
    state.winterReadiness = clampInt(state.winterReadiness + 10, 0, 100);
  } else if (mix.winterGear >= 20) {
    state.winterReadiness = clampInt(state.winterReadiness + 5, 0, 100);
  } else {
    state.winterReadiness = clampInt(state.winterReadiness - 5, 0, 100);
  }

  if (state.turn <= state.maxTurns) {
    const season = getSeasonForDate(state.dateISO);
    if (season === 'winter') {
      const axisCoords: HexCoord[] = [];
      for (const c of state.corps) {
        if (c.side !== 'axis') continue;
        for (const d of c.divisions) {
          if (isActiveDivision(d)) axisCoords.push({ col: d.col, row: d.row });
        }
      }

      const snowFatigue =
        state.weather === 'snow_freeze'
          ? Math.round(10 * (1 - (0.5 * state.winterReadiness) / 100))
          : 0;

      for (const corps of state.corps) {
        if (corps.side !== 'allies') continue;
        for (const div of corps.divisions) {
          if (!isActiveDivision(div)) continue;
          let extraFatigue = snowFatigue;
          if (mix.winterGear < 20) {
            const isFrontline =
              axisCoords.length === 0 || axisCoords.some((ac) => hexDistance(div, ac) <= 3);
            if (isFrontline) {
              extraFatigue += 10;
            }
          }
          if (extraFatigue > 0) {
            div.fatigue = clampInt(div.fatigue + extraFatigue, 0, 100);
          }
        }
      }
    }
  }

  // 3. Red Ball Civilian Relief & G-5 Rail Repair
  let railRepairBudget = 0;
  if (mix.civilianRelief >= 60) {
    state.rearAreaStability = clampInt(state.rearAreaStability + 4, 0, 100);
    railRepairBudget = 2;
  } else if (mix.civilianRelief >= 20) {
    state.rearAreaStability = clampInt(state.rearAreaStability + 1, 0, 100);
    railRepairBudget = 1;
  } else if (mix.civilianRelief >= 10) {
    railRepairBudget = state.turn % 2 === 0 ? 1 : 0;
  } else {
    state.rearAreaStability = clampInt(state.rearAreaStability - 2, 0, 100);
    adjustStakeholderTrust(state, 'washington', -1);
  }

  const effectiveRailRepairs = Math.round(railRepairBudget * staffMods.railRepairMult);
  if (effectiveRailRepairs > 0) {
    let repaired = 0;
    for (const tile of state.hexes) {
      if (repaired >= effectiveRailRepairs) break;
      if (tile.owner === 'allies' && tile.hasRail && tile.railDamaged) {
        tile.railDamaged = false;
        repaired += 1;
        events.push({
          turn: state.turn,
          phase: state.phase,
          type: 'RAIL_REPAIRED',
          payload: { col: tile.col, row: tile.row },
        });
      }
    }
    if (repaired > 0 && state.turn <= state.maxTurns) {
      updateSupplyNetwork(state);
    }
  }

  // 4. Weekly Replacement Points Inflow & Division Refit / Rest Fatigue Recovery
  let rpGain = 15 * staffMods.rpMult;
  const activeReqId = state.hqPolicies.activeRequisitionId;
  if (activeReqId !== null) {
    const rpPenalty = REQUISITION_CATALOG[activeReqId].rpInflowPenalty;
    if (rpPenalty > 0) {
      rpGain *= 1 - rpPenalty;
    }
  }
  state.replacementPoints += Math.max(1, Math.round(rpGain));

  for (const corps of state.corps) {
    for (const div of corps.divisions) {
      if (!isActiveDivision(div) || div.supplyStatus === 'out_of_supply') continue;
      if (corps.posture === 'refit') {
        const recovery = 25 + (corps.side === 'allies' ? staffMods.refitBonusFatigue : 0);
        div.fatigue = clampInt(div.fatigue - recovery, 0, 100);
      } else if (corps.posture === 'hold') {
        div.fatigue = clampInt(div.fatigue - 10, 0, 100);
      } else {
        div.fatigue = clampInt(div.fatigue - 5, 0, 100);
      }
    }
  }

  // 5. Advance Active Ordnance Requisition Progress
  events.push(...advanceRequisitionProgress(state));

  // 6. Paris Bypass Drift, Marshall Offensive Deadline & G-5 Urban Attrition Check
  const paris = getHex(state.hexes, PARIS_HEX.col, PARIS_HEX.row);
  if (paris !== undefined && paris.owner === 'axis') {
    const bypassedParis = state.corps.some(
      (c) =>
        c.side === 'allies' &&
        c.divisions.some((d) => isActiveDivision(d) && d.col > PARIS_HEX.col),
    );
    if (bypassedParis) {
      adjustStakeholderTrust(state, 'washington', -2);
    }
  }

  if (
    state.marshallOffensiveDeadlineTurn !== null &&
    state.turn >= state.marshallOffensiveDeadlineTurn
  ) {
    const currentVP = computeAlliedVictoryPoints(state);
    if (currentVP <= (state.vpAtMarshallAssurance ?? 0)) {
      adjustStakeholderTrust(state, 'washington', -15);
      state.battleLog.push(
        'Combined Chiefs note that promised offensive gains failed to materialize on schedule.',
      );
    }
    state.marshallOffensiveDeadlineTurn = null;
    state.vpAtMarshallAssurance = null;
  }

  if (staffMods.urbanAttritionTrustHit < 0 && vpCityAttritionThisTurn >= 25) {
    adjustStakeholderTrust(state, 'washington', staffMods.urbanAttritionTrustHit, {
      reason: 'casualty',
    });
    state.battleLog.push(
      'Heavy urban battle damage across liberated objectives drew stern cables from Washington.',
    );
  }

  // 7. Refresh Fog of War & G-2 Ultra Informational False-Positive Alert (0.15)
  refreshFogOfWar(state);
  if (staffMods.falseAlertChance > 0) {
    const maskedAxis = state.corps
      .filter((c) => c.side === 'axis' && !c.revealedToPlayer && c.divisions.some(isActiveDivision))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (maskedAxis.length > 0 && rng.chance(staffMods.falseAlertChance)) {
      const picked = rng.pick(maskedAxis);
      state.battleLog.push(
        `G-2 Ultra unverified intercept: possible reserve buildup reported near (${String(picked.col)},${String(picked.row)}).`,
      );
      events.push({
        turn: state.turn,
        phase: state.phase,
        type: 'G2_FALSE_POSITIVE_ALERT',
        payload: { approxCol: picked.col, approxRow: picked.row },
      });
    }
  }
}

/**
 * Executes the complete 7-step deterministic end-of-turn pipeline without mutating input state.
 */
export function endTurn(state: CampaignState, options?: TurnExecutionOptions): EndTurnResult {
  const next = cloneCampaignState(state);
  if (next.outcome.status !== 'in_progress') {
    return { state: next, events: [], stateHash: computeStateHash(next) };
  }

  const rng = SeededRNG.fromState(next.rngState);
  const events: GameEvent[] = [];
  const dataPack =
    options?.dataPack ??
    getCachedDefaultDataPack(next.overlordPlan.landingSite, next.overlordPlan.launchDate);

  // Step 1: EXECUTE_STANDING_CORPS_ORDERS (+ Hidden Corps Command AI stochastic checks)
  next.phase = 'RESOLUTION';
  const commandAiResult = runCorpsCommandAiChecks(next, rng);
  events.push(...commandAiResult.events);
  const standingOrderMpPenaltyByCorps = new Map<string, number>();
  for (const report of commandAiResult.reports) {
    standingOrderMpPenaltyByCorps.set(report.corpsId, report.standingOrderMpPenalty);
  }
  executeStandingOrdersStep(next, standingOrderMpPenaltyByCorps, rng, events);

  // Step 2: RESOLVE_PLAYER_COMBAT (+ Bucket 3 Strategic Bombing tick)
  const vpCityAttritionThisTurn = resolvePlayerCombatStep(next, rng, events);

  // Step 3: UPDATE_SUPPLY_AND_POCKETS (Scheldt/Antwerp, Dijkstra BFS, fuel drifts, pockets)
  updateSupplyAndLogisticsPoolStep(next, commandAiResult.fuelAllocationDrifts, events);

  // Step 4: RUN_OB_WEST_AI (injectable AxisAiRunner, defaulting to M4 runObWestAi)
  next.phase = 'AI_AND_ADVANCE';
  const aiRunner = options?.axisAiRunner ?? runObWestAi;
  if (aiRunner === runObWestAi) {
    spawnScheduledWavesForSide(next, dataPack, 'axis', events);
  }
  events.push(...aiRunner(next, rng, dataPack));

  // Step 5: ADVANCE_CALENDAR_AND_WEATHER (calendar, Mulberry restoration, waves, weather, air, delayed visit)
  advanceCalendarAndWeatherStep(next, dataPack, rng, events);

  // Step 6: COMPUTE_LOGISTICS_AND_TRUST (Press Posture, Winter/Relief, RP/Refit, Requisitions, FoW)
  computeLogisticsAndPolicyEffectsStep(next, vpCityAttritionThisTurn, rng, events);

  // Step 7: CHECK_VICTORY_AND_AUTOSAVE (+ Evaluate Reactive Dispatches if still in progress)
  next.outcome = evaluateVictoryConditions(next);
  if (next.outcome.status === 'in_progress') {
    const dispatchResult = evaluateDispatches(next, rng);
    events.push(...dispatchResult.events);

    if (dispatchResult.dispatches.some((d) => d.id === 'mulberry_storm')) {
      syncCapturedPortStatuses(next);
      updateSupplyNetwork(next);
    }
    if (dispatchResult.dispatches.some((d) => d.id === 'bodenplatte_strike')) {
      next.airWingsTotal = computeWeeklyAirWings(next);
      events.push(...trimExcessAirAllocations(next));
    }

    next.phase = 'BRIEFING';
  } else {
    events.push({
      turn: next.turn,
      phase: next.phase,
      type: 'CAMPAIGN_ENDED',
      payload: {
        status: next.outcome.status,
        reason: next.outcome.reason,
        finalVP: next.outcome.finalVP,
        turn: next.turn,
        dateISO: next.dateISO,
      },
    });
  }

  next.rngState = rng.getState();
  const stateHash = computeStateHash(next);

  events.push({
    turn: next.turn,
    phase: next.phase,
    type: 'TURN_COMPLETED',
    payload: {
      turn: next.turn,
      dateISO: next.dateISO,
      stateHash,
      outcome: { ...next.outcome },
    },
  });

  return { state: next, events, stateHash };
}

/**
 * Alias for `endTurn` matching the M1 engine turn-pipeline contract.
 */
export const stepTurn = endTurn;

// ---------------------------------------------------------------------------
// 7. Pure JSON Save Serialization & Strict Malformed-Input Validation
// ---------------------------------------------------------------------------

const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const ALLOWED_SAVE_TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'state',
  'rngState',
  'stateHash',
  'orderHistory',
]);

const VALID_TERRAINS: ReadonlySet<string> = new Set([
  'clear',
  'bocage',
  'forest',
  'rough',
  'urban',
  'polder',
  'westwall',
  'sea',
  'border_neutral',
]);

const VALID_HEX_OWNERS: ReadonlySet<string> = new Set(['allies', 'axis', 'neutral']);

function assertNoForbiddenPrototypeKeys(value: unknown, pathLabel = 'save'): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoForbiddenPrototypeKeys(value[i], `${pathLabel}[${String(i)}]`);
    }
    return;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) {
      throw new Error(`Forbidden prototype key '${key}' detected at ${pathLabel}`);
    }
    assertNoForbiddenPrototypeKeys(
      (value as Record<string, unknown>)[key],
      `${pathLabel}.${key}`,
    );
  }
}

function cloneSafeJsonValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => cloneSafeJsonValue(entry)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) {
      throw new Error(`Forbidden prototype key '${key}' during clone`);
    }
    out[key] = cloneSafeJsonValue((value as Record<string, unknown>)[key]);
  }
  return out as T;
}

function isValidCalendarDateISO(dateISO: string): boolean {
  const match = ISO_DATE_RE.exec(dateISO);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

/**
 * Serializes a CampaignState into a deterministic canonical JSON save payload
 * with schemaVersion and SHA-256 stateHash integrity stamp (ZERO localStorage).
 */
export function serializeSave(
  state: CampaignState,
  orderHistory?: readonly OrderPacket[],
): string {
  if (state.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported schemaVersion: ${String(state.schemaVersion)}`);
  }
  if (!Number.isInteger(state.rngState) || state.rngState < 0 || state.rngState > 0xffffffff) {
    throw new RangeError(`Invalid rngState in CampaignState: ${String(state.rngState)}`);
  }
  const stateHash = computeStateHash(state);
  const payload: SerializedCampaignSave = {
    schemaVersion: SCHEMA_VERSION,
    state: cloneCampaignState(state),
    rngState: state.rngState >>> 0,
    stateHash,
    ...(orderHistory !== undefined ? { orderHistory: cloneSafeJsonValue([...orderHistory]) } : {}),
  };
  return canonicalStringify(payload);
}

function validateDeserializedState(candidate: unknown, expectedRngState: number): CampaignState {
  if (!isPlainObject(candidate)) {
    throw new Error('Invalid save state: expected object');
  }
  if (candidate.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(
      `Unsupported state schemaVersion: expected ${String(SCHEMA_VERSION)}, received ${String(candidate.schemaVersion)}`,
    );
  }
  if (candidate.playableSide !== 'allies' && candidate.playableSide !== 'axis') {
    throw new Error(`Invalid playableSide: '${String(candidate.playableSide)}'`);
  }
  if (
    typeof candidate.seed !== 'number' ||
    !Number.isInteger(candidate.seed) ||
    candidate.seed < 0 ||
    candidate.seed > 0xffffffff
  ) {
    throw new Error('Invalid seed in saved CampaignState');
  }
  if (
    typeof candidate.rngState !== 'number' ||
    !Number.isInteger(candidate.rngState) ||
    candidate.rngState < 0 ||
    candidate.rngState > 0xffffffff ||
    candidate.rngState !== expectedRngState
  ) {
    throw new Error('Inconsistent or invalid rngState in saved CampaignState');
  }
  if (typeof candidate.turn !== 'number' || !Number.isInteger(candidate.turn) || candidate.turn < 1) {
    throw new Error('Invalid turn counter in saved CampaignState');
  }
  if (candidate.maxTurns !== 46 && candidate.maxTurns !== 48) {
    throw new Error('Invalid maxTurns in saved CampaignState');
  }
  if (typeof candidate.dateISO !== 'string' || !isValidCalendarDateISO(candidate.dateISO)) {
    throw new Error('Invalid dateISO in saved CampaignState');
  }
  if (
    typeof candidate.phase !== 'string' ||
    !VALID_PHASES.includes(candidate.phase as TurnPhase)
  ) {
    throw new Error('Invalid phase in saved CampaignState');
  }
  if (
    typeof candidate.weather !== 'string' ||
    !VALID_WEATHERS.includes(candidate.weather as WeatherType)
  ) {
    throw new Error('Invalid weather in saved CampaignState');
  }

  validateOverlordPlan(candidate.overlordPlan);

  if (!isValidStaffSelection(candidate.staff)) {
    throw new Error('Invalid staff selection in saved CampaignState');
  }

  if (!isPlainObject(candidate.hqPolicies) || !isPlainObject(candidate.hqPolicies.shippingMix)) {
    throw new Error('Invalid hqPolicies in saved CampaignState');
  }
  const mixCheck = validateShippingMix({
    fuelAmmo: Number(candidate.hqPolicies.shippingMix.fuelAmmo),
    winterGear: Number(candidate.hqPolicies.shippingMix.winterGear),
    civilianRelief: Number(candidate.hqPolicies.shippingMix.civilianRelief),
  });
  if (!mixCheck.valid) {
    throw new Error(`Invalid shippingMix in saved CampaignState: ${mixCheck.error ?? ''}`);
  }

  if (!Array.isArray(candidate.hexes) || candidate.hexes.length !== MAP_HEX_COUNT) {
    throw new Error(
      `Invalid hexes array in saved CampaignState: expected ${String(MAP_HEX_COUNT)} tiles`,
    );
  }
  for (let i = 0; i < candidate.hexes.length; i += 1) {
    const tile = candidate.hexes[i];
    if (
      !isPlainObject(tile) ||
      typeof tile.col !== 'number' ||
      typeof tile.row !== 'number' ||
      !isInBounds(tile.col, tile.row) ||
      typeof tile.terrain !== 'string' ||
      !VALID_TERRAINS.has(tile.terrain) ||
      typeof tile.owner !== 'string' ||
      !VALID_HEX_OWNERS.has(tile.owner) ||
      !Array.isArray(tile.riverEdges) ||
      typeof tile.vpValue !== 'number' ||
      !Number.isFinite(tile.vpValue) ||
      typeof tile.portCapacity !== 'number' ||
      !Number.isFinite(tile.portCapacity) ||
      typeof tile.portActive !== 'boolean'
    ) {
      throw new Error(`Malformed HexTile entry at hexes[${String(i)}] in saved CampaignState`);
    }
  }

  if (!Array.isArray(candidate.corps)) {
    throw new Error('Invalid corps array in saved CampaignState');
  }
  for (let i = 0; i < candidate.corps.length; i += 1) {
    const corps = candidate.corps[i];
    if (
      !isPlainObject(corps) ||
      typeof corps.id !== 'string' ||
      corps.id.length === 0 ||
      (corps.side !== 'allies' && corps.side !== 'axis') ||
      typeof corps.col !== 'number' ||
      typeof corps.row !== 'number' ||
      !isInBounds(corps.col, corps.row) ||
      !Array.isArray(corps.divisions)
    ) {
      throw new Error(`Malformed Corps entry at corps[${String(i)}] in saved CampaignState`);
    }
    for (let j = 0; j < corps.divisions.length; j += 1) {
      const div = corps.divisions[j];
      if (
        !isPlainObject(div) ||
        typeof div.id !== 'string' ||
        div.id.length === 0 ||
        (div.side !== 'allies' && div.side !== 'axis') ||
        typeof div.col !== 'number' ||
        typeof div.row !== 'number' ||
        !isInBounds(div.col, div.row) ||
        typeof div.strength !== 'number' ||
        !Number.isFinite(div.strength) ||
        typeof div.fatigue !== 'number' ||
        !Number.isFinite(div.fatigue)
      ) {
        throw new Error(
          `Malformed Division entry at corps[${String(i)}].divisions[${String(j)}] in saved CampaignState`,
        );
      }
    }
  }

  if (candidate.armyGroupHqs !== undefined) {
    if (!Array.isArray(candidate.armyGroupHqs)) {
      throw new Error('Malformed armyGroupHqs array in saved CampaignState');
    }
    for (let i = 0; i < candidate.armyGroupHqs.length; i += 1) {
      const hq = candidate.armyGroupHqs[i];
      if (
        !isPlainObject(hq) ||
        (hq.id !== 'ag_21uk' && hq.id !== 'ag_12us' && hq.id !== 'ag_6us') ||
        typeof hq.col !== 'number' ||
        typeof hq.row !== 'number' ||
        !Number.isInteger(hq.col) ||
        !Number.isInteger(hq.row) ||
        !isInBounds(hq.col, hq.row) ||
        typeof hq.active !== 'boolean' ||
        typeof hq.mpSpent !== 'number' ||
        !Number.isFinite(hq.mpSpent)
      ) {
        throw new Error(`Malformed ArmyGroupHq entry at armyGroupHqs[${String(i)}] in saved CampaignState`);
      }
    }
  }

  if (
    !Array.isArray(candidate.destroyedDivisions) ||
    !Array.isArray(candidate.pendingAttacks) ||
    !Array.isArray(candidate.dispatches) ||
    !Array.isArray(candidate.activeAirMissions) ||
    !Array.isArray(candidate.activeEventsTriggered) ||
    !Array.isArray(candidate.rhineBridges) ||
    !Array.isArray(candidate.battleLog)
  ) {
    throw new Error('Missing or malformed collection array in saved CampaignState');
  }
  if (
    !isPlainObject(candidate.axisInternal) ||
    !isPlainObject(candidate.dispatchSenderCooldowns) ||
    !isPlainObject(candidate.hqPolicies.requisitionProgress) ||
    !Array.isArray(candidate.hqPolicies.unlockedRequisitions)
  ) {
    throw new Error('Malformed nested policy or Axis state in saved CampaignState');
  }
  if (
    typeof candidate.fuelPool !== 'number' ||
    !Number.isFinite(candidate.fuelPool) ||
    typeof candidate.winterReadiness !== 'number' ||
    !Number.isFinite(candidate.winterReadiness) ||
    typeof candidate.replacementPoints !== 'number' ||
    !Number.isFinite(candidate.replacementPoints) ||
    typeof candidate.rearAreaStability !== 'number' ||
    !Number.isFinite(candidate.rearAreaStability) ||
    typeof candidate.airWingsTotal !== 'number' ||
    !Number.isInteger(candidate.airWingsTotal) ||
    candidate.airWingsTotal < 0 ||
    typeof candidate.airStrategicBombingWings !== 'number' ||
    !Number.isInteger(candidate.airStrategicBombingWings) ||
    candidate.airStrategicBombingWings < 0
  ) {
    throw new Error('Invalid numeric theater resource or air pool in saved CampaignState');
  }

  // Validate hiddenRelationships structure
  if (
    !isPlainObject(candidate.hiddenRelationships) ||
    !isPlainObject(candidate.hiddenRelationships.commanders) ||
    !isPlainObject(candidate.hiddenRelationships.corpsTempoModifiers) ||
    !isPlainObject(candidate.hiddenRelationships.corpsExecutionDelayHours) ||
    typeof candidate.hiddenRelationships.coalitionCohesion !== 'number' ||
    !Number.isFinite(candidate.hiddenRelationships.coalitionCohesion) ||
    typeof candidate.hiddenRelationships.obWestExploitBonus !== 'number' ||
    !Number.isFinite(candidate.hiddenRelationships.obWestExploitBonus)
  ) {
    throw new Error('Invalid hiddenRelationships in saved CampaignState');
  }
  for (const stakeholder of ALL_STAKEHOLDERS) {
    const rel = candidate.hiddenRelationships.commanders[stakeholder];
    if (
      !isPlainObject(rel) ||
      typeof rel.trustLevel !== 'number' ||
      !Number.isFinite(rel.trustLevel) ||
      typeof rel.personalFriction !== 'number' ||
      !Number.isFinite(rel.personalFriction) ||
      typeof rel.politicalLoyalty !== 'number' ||
      !Number.isFinite(rel.politicalLoyalty) ||
      typeof rel.cpArbitrationCost !== 'number' ||
      !Number.isFinite(rel.cpArbitrationCost)
    ) {
      throw new Error(`Invalid stakeholder relationship '${stakeholder}' in saved CampaignState`);
    }
  }

  if (
    !isPlainObject(candidate.outcome) ||
    typeof candidate.outcome.status !== 'string' ||
    !VALID_VICTORY_STATUSES.has(candidate.outcome.status)
  ) {
    throw new Error('Invalid outcome in saved CampaignState');
  }

  return candidate as unknown as CampaignState;
}

/**
 * Deserializes and strictly validates a JSON campaign save string, verifying
 * prototype safety, top-level schema keys, schemaVersion, structural invariants,
 * and cryptographic SHA-256 stateHash.
 */
export function deserializeSave(json: string): SerializedCampaignSave {
  if (typeof json !== 'string' || json.trim().length === 0) {
    throw new Error('Save payload must be a non-empty JSON string');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Malformed JSON in campaign save');
  }

  // Reject prototype-pollution keys (__proto__, constructor, prototype) anywhere in payload
  assertNoForbiddenPrototypeKeys(parsed);

  if (!isPlainObject(parsed)) {
    throw new Error('Invalid campaign save: top-level JSON must be an object');
  }
  for (const key of Object.getOwnPropertyNames(parsed)) {
    if (!ALLOWED_SAVE_TOP_LEVEL_KEYS.has(key)) {
      throw new Error(`Unexpected top-level key '${key}' in campaign save`);
    }
  }
  if (parsed.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(
      `Unsupported save schemaVersion: expected ${String(SCHEMA_VERSION)}, received ${String(parsed.schemaVersion)}`,
    );
  }
  if (
    typeof parsed.rngState !== 'number' ||
    !Number.isInteger(parsed.rngState) ||
    parsed.rngState < 0 ||
    parsed.rngState > 0xffffffff
  ) {
    throw new Error('Invalid rngState in campaign save');
  }
  if (typeof parsed.stateHash !== 'string' || !SHA256_HEX_RE.test(parsed.stateHash)) {
    throw new Error('Invalid or missing stateHash in campaign save');
  }

  const validatedState = validateDeserializedState(parsed.state, parsed.rngState);

  let clonedOrderHistory: OrderPacket[] | undefined;
  if (parsed.orderHistory !== undefined) {
    if (!Array.isArray(parsed.orderHistory)) {
      throw new Error('Invalid orderHistory in campaign save: expected array');
    }
    for (const item of parsed.orderHistory) {
      if (
        !isPlainObject(item) ||
        typeof item.type !== 'string' ||
        (item.side !== 'allies' && item.side !== 'axis')
      ) {
        throw new Error('Invalid OrderPacket entry inside saved orderHistory');
      }
    }
    clonedOrderHistory = cloneSafeJsonValue(parsed.orderHistory as OrderPacket[]);
  }

  // Verify cryptographic SHA-256 state integrity
  const computedHash = computeStateHash(validatedState);
  if (computedHash !== parsed.stateHash) {
    throw new Error(
      `Campaign save integrity check failed: stateHash mismatch (expected ${parsed.stateHash}, computed ${computedHash})`,
    );
  }

  const clonedState = cloneCampaignState(validatedState);
  return {
    schemaVersion: SCHEMA_VERSION,
    state: clonedState,
    rngState: parsed.rngState,
    stateHash: computedHash,
    ...(clonedOrderHistory !== undefined ? { orderHistory: clonedOrderHistory } : {}),
  };
}

// ---------------------------------------------------------------------------
// 8. Strictly Hidden-Trust-Stripped Public UI Projection (`toPublicCampaignView`)
// ---------------------------------------------------------------------------

/**
 * Projects internal CampaignState into a UI-safe PublicCampaignView.
 * Deep-clones public state, completely strips `hiddenRelationships` (zero numeric
 * Trust scores or internal relationship keys), and populates qualitative-only
 * `commandClimateCues` via `deriveCommandClimateCues`.
 */
export function toPublicCampaignView(state: CampaignState): PublicCampaignView {
  const cloned = cloneCampaignState(state);
  const { hiddenRelationships: _stripped, ...publicRest } = cloned;
  const cues = deriveCommandClimateCues(state);
  return {
    ...publicRest,
    commandClimateCues: cues,
  };
}

// Re-export historical staff constant for convenience in callers using turnLoop as entrypoint
export { HISTORICAL_DEFAULT_STAFF, MAX_DIVISIONS_PER_HEX };

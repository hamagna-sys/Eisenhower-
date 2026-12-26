// Layer 0 — Canonical Constants, Erasable Domain Types & Public Projection Helpers.
// Strictly 0 internal imports (cycle-free DAG root for src/engine/ and src/data/).

export const SCHEMA_VERSION = 1 as const;
export const SAVE_STORAGE_KEY = 'eisenhower_save_v1' as const;

export const MAP_COLS = 30 as const;
export const MAP_ROWS = 38 as const;
export const MAP_HEX_COUNT = 1140 as const; // 30 * 38

export const DEFAULT_CORPS_COMMAND_RADIUS = 3 as const;
export const MAX_DIVISIONS_PER_HEX = 2 as const;
export const MAX_HQS_PER_HEX = 1 as const;
export const MAX_DIVISIONS_PER_CORPS = 5 as const;
export const HQ_MOVE_BASE = 4 as const;
export const BASE_SUPPLY_RANGE = 10.0 as const;

export const INITIAL_COALITION_COHESION = 75 as const;

// ---------------------------------------------------------------------------
// Core Scalar & Union Types (Strictly Erasable Syntax — no enum / namespace)
// ---------------------------------------------------------------------------

export type Side = 'allies' | 'axis';
export type HexOwner = Side | 'neutral';
export type Nationality = 'US' | 'UK' | 'CA' | 'FR' | 'DE';
export type InsigniaNationality = 'SHAEF' | Nationality;

export type HexDirection = 0 | 1 | 2 | 3 | 4 | 5; // 0=N, 1=NE, 2=SE, 3=S, 4=SW, 5=NW

export type RiverName = 'seine' | 'loire' | 'rhone' | 'meuse' | 'moselle' | 'rhine';

export type TerrainType =
  | 'clear'
  | 'bocage'
  | 'forest'
  | 'rough'
  | 'urban'
  | 'polder'
  | 'westwall'
  | 'sea'
  | 'border_neutral';

export type WeatherType = 'clear' | 'overcast' | 'rain_mud' | 'snow_freeze';
export type SeasonType = 'summer' | 'autumn' | 'winter' | 'spring';

export type PostureType = 'assault' | 'standard' | 'hold' | 'refit';
export type FuelPriority = 'low' | 'normal' | 'priority';
export type SupplyStatus = 'supplied' | 'low_fuel' | 'out_of_supply';
export type StandingOrderType = 'manual' | 'advance_to_hex' | 'hold_sector' | 'refit';

export type DivisionType =
  | 'infantry'
  | 'armored'
  | 'mechanized'
  | 'airborne'
  | 'volksgrenadier'
  | 'ss_panzer'
  | 'static';

export type ExperienceTier = 1 | 2 | 3 | 4 | 5;

export type AlliedArmyGroupId = 'ag_12us' | 'ag_21uk' | 'ag_6us';
export type AxisArmyGroupId = 'ag_b' | 'ag_g' | 'ag_5pz' | 'ag_6pz';
export type ArmyGroupId = AlliedArmyGroupId | AxisArmyGroupId;
export type TheaterHqId = 'ag_shaef' | 'ag_air' | 'ag_obwest';

export type ArmyId =
  | '1st_us'
  | '3rd_us'
  | '7th_us'
  | '9th_us'
  | '2nd_uk'
  | '1st_ca'
  | '1st_fr'
  | '1st_ab'
  | '7th_de'
  | '15th_de'
  | '19th_de'
  | '1st_de'
  | '5th_pz_de'
  | '6th_pz_de'
  | 'ob_west_res_de';

export type AxisDoctrine =
  | 'mobile_delay'
  | 'westwall_defense'
  | 'winter_counterstroke'
  | 'collapse';

export type TurnPhase =
  | 'BRIEFING'
  | 'COMMAND_LOGISTICS'
  | 'OPERATIONAL'
  | 'RESOLUTION'
  | 'AI_AND_ADVANCE';

export type LandingSite = 'normandy' | 'pas_de_calais' | 'brittany' | 'flanders';
export type LaunchDate = '1944-06-06' | '1944-06-19';

export type PressPosture = 'open' | 'blackout' | 'spotlight_monty' | 'spotlight_patton';
export type StrategicBombingTarget = 'oil' | 'rail_flak';
export type StrategicAirMissionType =
  | 'rail_interdiction'
  | 'carpet_bombing'
  | 'airborne_supply_cover'
  | 'deep_recon';

export type RequisitionId =
  | 'rhino_cutters'
  | 'firefly_76mm'
  | 'artillery_reserve'
  | 'bailey_bridges'
  | 'm26_pershing';

export type DispatchId =
  | 'monty_fuel_low'
  | 'patton_fuel_low'
  | 'bradley_transfer'
  | 'air_barons_protest'
  | 'washington_slow'
  | 'de_gaulle_paris'
  | 'shell_ration'
  | 'winter_alert'
  | 'infantry_shortage'
  | 'mulberry_storm'
  | 'ultra_panzer_buildup'
  | 'bodenplatte_strike'
  | 'westwall_alert'
  | 'final_push_berlin';

export type DispatchPriority = 'ROUTINE' | 'URGENT' | 'FLASH';

export type StaffSlotKey =
  | 'cos'
  | 'g1_personnel'
  | 'g2_intel'
  | 'g3_ops'
  | 'g4_logistics'
  | 'g5_civilAffairs';

export type CosOptionId = 'cos_bedell_smith' | 'cos_hard_charging';
export type G1OptionId = 'g1_balanced' | 'g1_veteran';
export type G2OptionId = 'g2_strong' | 'g2_ultra';
export type G3OptionId = 'g3_bull' | 'g3_spearhead';
export type G4OptionId = 'g4_lee' | 'g4_port_first';
export type G5OptionId = 'g5_grasett' | 'g5_total_war';

export type StaffOptionId =
  | CosOptionId
  | G1OptionId
  | G2OptionId
  | G3OptionId
  | G4OptionId
  | G5OptionId;

export type CombatOutcomeBand =
  | 'repulsed'
  | 'stalemate'
  | 'breakthrough'
  | 'decisive_retreat'
  | 'overrun';

export type VictoryStatus =
  | 'in_progress'
  | 'sudden_victory'
  | 'decisive_victory'
  | 'operational_victory'
  | 'draw'
  | 'strategic_defeat'
  | 'sudden_defeat';

export type InsigniaShape =
  | 'shield'
  | 'pointed_shield'
  | 'circle'
  | 'square'
  | 'rectangle'
  | 'diamond'
  | 'triangle'
  | 'pentagon'
  | 'hexagon'
  | 'oval'
  | 'arrowhead'
  | 'caltrop';

export type InsigniaEchelon = 'theater' | 'army_group' | 'corps' | 'division';

export type SectorId = 'NORTH' | 'CENTER' | 'SOUTH';

export type CommandStakeholderId =
  | 'bradley'
  | 'patton'
  | 'montgomery'
  | 'devers'
  | 'de_lattre'
  | 'airBarons'
  | 'washington';

export type CommanderPortraitId =
  | 'eisenhower'
  | 'bradley'
  | 'patton'
  | 'montgomery'
  | 'marshall'
  | 'bedell_smith'
  | 'devers'
  | 'harris'
  | 'spaatz'
  | 'de_gaulle'
  | 'jch_lee'
  | 'k_strong'
  | 'h_bull'
  | 'ramsay'
  | 'tedder'
  | 'gerow'
  | 'collins'
  | 'horrocks'
  | 'hodges'
  | 'dempsey'
  | 'crerar'
  | 'simpson'
  | 'patch'
  | 'de_lattre'
  | 'leigh_mallory'
  | 'grasett'
  | 'brereton'
  | 'doolittle'
  | 'vandenberg'
  | 'coningham'
  | 'von_rundstedt'
  | 'model'
  | 'ob_west_hq';

// ---------------------------------------------------------------------------
// Coordinates, Map, Unit & Insignia Interfaces
// ---------------------------------------------------------------------------

export interface HexCoord {
  readonly col: number; // 0..29
  readonly row: number; // 0..37
}

export interface AxialCoord {
  readonly q: number;
  readonly r: number;
}

export const ANTWERP_HEX: HexCoord = { col: 19, row: 8 } as const;
export const SCHELDT_ESTUARY_HEXES: readonly [HexCoord, HexCoord] = [
  { col: 18, row: 7 },
  { col: 18, row: 8 },
] as const;
export const PARIS_HEX: HexCoord = { col: 13, row: 15 } as const;
export const BRUSSELS_HEX: HexCoord = { col: 19, row: 10 } as const;
export const COLOGNE_HEX: HexCoord = { col: 24, row: 11 } as const;
export const RUHR_HEX: HexCoord = { col: 25, row: 8 } as const;

export const EXPERIENCE_MOD: Readonly<Record<ExperienceTier, number>> = {
  1: 0.85,
  2: 0.95,
  3: 1.0,
  4: 1.1,
  5: 1.2,
} as const;

export const WEATHER_AIR_SCALE: Readonly<Record<WeatherType, number>> = {
  clear: 1.0,
  rain_mud: 0.5,
  overcast: 0.3,
  snow_freeze: 0.2,
} as const;

export const TERRAIN_MOVE_COST: Readonly<
  Record<TerrainType, { readonly inf: number; readonly arm: number }>
> = {
  clear: { inf: 1, arm: 1 },
  bocage: { inf: 2, arm: 2 },
  forest: { inf: 2, arm: 3 },
  rough: { inf: 2, arm: 2 },
  urban: { inf: 1, arm: 2 },
  polder: { inf: 2, arm: 3 },
  westwall: { inf: 2, arm: 3 },
  sea: { inf: Infinity, arm: Infinity },
  border_neutral: { inf: Infinity, arm: Infinity },
} as const;

export const TERRAIN_DEFENSE_MOD: Readonly<Record<TerrainType, number>> = {
  clear: 1.0,
  rough: 1.2,
  polder: 1.25,
  forest: 1.3,
  bocage: 1.35,
  urban: 1.45,
  westwall: 1.55,
  sea: Infinity,
  border_neutral: Infinity,
} as const;

export const TERRAIN_SUPPLY_COST: Readonly<Record<TerrainType, number>> = {
  clear: 1.0,
  westwall: 1.0,
  urban: 0.5,
  bocage: 1.5,
  forest: 1.5,
  rough: 1.5,
  polder: 1.5,
  sea: Infinity,
  border_neutral: Infinity,
} as const;

export interface HexTile {
  col: number;
  row: number;
  terrain: TerrainType;
  owner: HexOwner;
  cityName?: string;
  vpValue: number; // 0 if non-VP; total across map = 100
  portCapacity: number; // 0..60 (Antwerp = 60)
  portActive: boolean; // Antwerp stays false until Scheldt (18,7)+(18,8) cleared
  hasRoad: boolean;
  hasRail: boolean;
  railDamaged: boolean;
  riverEdges: HexDirection[]; // 0..5 symmetric edge indices
  riverNames?: Partial<Record<HexDirection, RiverName>>;
  isEastOfRhine?: boolean;
  interdictedTurns: number; // 0..2
  carpetBombedTurn: number | null;
  fortLevel: 0 | 1 | 2; // Westwall = 2
  supplySource?: Side; // 'axis' on German railheads; Allied supply derives from active ports
}

export interface Division {
  id: string;
  name: string;
  corpsId: string;
  insigniaId: string;
  side: Side;
  type: DivisionType;
  nationality: Nationality;
  col: number;
  row: number;
  strength: number; // 0..100 (integer)
  maxStrength: number; // 100
  experience: ExperienceTier; // 1..5
  fatigue: number; // 0..100 (integer)
  attackBase: number;
  defenseBase: number;
  moveBase: number;
  fuelNeed: number;
  supplyStatus: SupplyStatus;
  inCommandRadius: boolean;
  hasMoved: boolean;
  hasAttacked: boolean;
  mpSpent: number;
  inTransitTurns: number;
  airborneDropSupplyTurns: number; // 0..3
  hasUsedAirborneDrop: boolean;
  recentlyReinforcedTurns: number;
  pershingUpgraded: boolean;
  sectorTag?: string;
}

export interface TemporaryTransferReturn {
  originalArmyGroup: AlliedArmyGroupId;
  turnsRemaining: number;
}

export interface Corps {
  id: string;
  name: string;
  side: Side;
  armyGroup: ArmyGroupId;
  army?: ArmyId;
  commanderId: string;
  commanderName: string;
  nationality: Nationality;
  insigniaId: string;
  col: number;
  row: number;
  commandRadius: number; // Default: 3
  divisions: Division[]; // Single source of truth; max 5
  posture: PostureType;
  fuelPriority: FuelPriority;
  supplyStatus: SupplyStatus;
  attachedAirWings: number; // 0..2
  standingOrder: StandingOrderType;
  standingOrderTarget?: HexCoord;
  revealedToPlayer: boolean;
  revealedTurnsRemaining: number;
  hasMoved: boolean;
  hasAttacked: boolean;
  hqMpSpent: number;
  crossNationalTransferTurns: number;
  crisisAuthorizedTransfer: boolean;
  temporaryTransferReturn?: TemporaryTransferReturn;
  luftwaffeShielded: boolean;
  commanderVisitedThisTurn: boolean;
}

export interface InsigniaSpec {
  readonly id: string;
  readonly echelon: InsigniaEchelon;
  readonly nationality: InsigniaNationality;
  readonly shape: InsigniaShape;
  readonly bgColor: string;
  readonly secondaryColor?: string;
  readonly accentColor: string;
  readonly motifKey: string;
  readonly labelText?: string;
  readonly topTabText?: string;
  readonly bottomTabText?: string;
}

// ---------------------------------------------------------------------------
// Strictly Hidden Command Relationships vs. Public UI View
// ---------------------------------------------------------------------------

export interface CommanderRelationship {
  trustLevel: number; // 0..100 — STRICTLY HIDDEN FROM UI
  personalFriction: number; // 0..100 — STRICTLY HIDDEN FROM UI
  politicalLoyalty: number; // 0..100 — STRICTLY HIDDEN FROM UI
  cpArbitrationCost: number; // >= 0 — STRICTLY HIDDEN FROM UI
}

export interface HiddenRelationshipState {
  commanders: Record<CommandStakeholderId, CommanderRelationship>;
  coalitionCohesion: number; // 0..100 — STRICTLY HIDDEN FROM UI
  obWestExploitBonus: number; // 0..0.20 — Corps AI friction window consumed in Step 4
  corpsTempoModifiers: Record<string, number>;
  corpsExecutionDelayHours: Record<string, number>;
}

export const INITIAL_HIDDEN_RELATIONSHIPS: Readonly<
  Record<CommandStakeholderId, Readonly<CommanderRelationship>>
> = {
  montgomery: {
    trustLevel: 62,
    personalFriction: 85,
    politicalLoyalty: 55,
    cpArbitrationCost: 2,
  },
  bradley: {
    trustLevel: 92,
    personalFriction: 15,
    politicalLoyalty: 95,
    cpArbitrationCost: 0,
  },
  devers: {
    trustLevel: 68,
    personalFriction: 35,
    politicalLoyalty: 80,
    cpArbitrationCost: 0,
  },
  de_lattre: {
    trustLevel: 58,
    personalFriction: 80,
    politicalLoyalty: 60,
    cpArbitrationCost: 2,
  },
  patton: {
    trustLevel: 72,
    personalFriction: 75,
    politicalLoyalty: 65,
    cpArbitrationCost: 1,
  },
  airBarons: {
    trustLevel: 65,
    personalFriction: 70,
    politicalLoyalty: 60,
    cpArbitrationCost: 1,
  },
  washington: {
    trustLevel: 70,
    personalFriction: 20,
    politicalLoyalty: 100,
    cpArbitrationCost: 0,
  },
} as const;

// ---------------------------------------------------------------------------
// General Staff, Turn 0 Plan, HQ Policies, Air, Dispatches & CampaignState
// ---------------------------------------------------------------------------

export interface StaffSelection {
  cos: CosOptionId;
  g1_personnel: G1OptionId;
  g2_intel: G2OptionId;
  g3_ops: G3OptionId;
  g4_logistics: G4OptionId;
  g5_civilAffairs: G5OptionId;
}

export const HISTORICAL_DEFAULT_STAFF: Readonly<StaffSelection> = {
  cos: 'cos_bedell_smith',
  g1_personnel: 'g1_balanced',
  g2_intel: 'g2_strong',
  g3_ops: 'g3_bull',
  g4_logistics: 'g4_lee',
  g5_civilAffairs: 'g5_grasett',
} as const;

export interface OverlordPlan {
  landingSite: LandingSite;
  commitDragoon: boolean;
  launchDate: LaunchDate;
}

export interface ShippingMix {
  fuelAmmo: number; // 0..100, multiple of 10
  winterGear: number; // 0..100, multiple of 10
  civilianRelief: number; // 0..100, multiple of 10; invariant sum === 100
}

export interface HQPolicies {
  shippingMix: ShippingMix;
  activeRequisitionId: RequisitionId | null;
  requisitionProgress: Record<RequisitionId, number>; // 0..100
  unlockedRequisitions: RequisitionId[];
  artilleryReserveCharges: number; // 0..4
  pershingUpgradePending: boolean;
  pershingRushed: boolean;
  strategicBombingTarget: StrategicBombingTarget;
  pressPosture: PressPosture;
  pressPostureChangedThisTurn: boolean;
}

export interface StrategicAirMission {
  id: string;
  type: StrategicAirMissionType;
  targetCol: number;
  targetRow: number;
  wingsCommitted: 1 | 2;
}

export type CommanderVisitTarget =
  | {
      readonly kind: 'army_group';
      readonly commander: 'montgomery' | 'bradley' | 'patton' | 'devers';
    }
  | { readonly kind: 'frontline_corps'; readonly corpsId: string }
  | { readonly kind: 'rear_hq'; readonly stakeholder: 'airBarons' | 'washington' };

export type CommanderAgendaTopicId =
  | 'fuel_main_effort'
  | 'objectives_tempo'
  | 'air_support'
  | 'coalition_press'
  | 'reinforcements_ports';

export interface DispatchReplyOption {
  id: string;
  label: string;
  effectSummary: string; // Diegetic operational summary — ZERO numeric Trust scores!
  applyEffectKey: string;
}

export interface DispatchMessage {
  id: DispatchId;
  instanceId: string;
  turnReceived: number;
  dateISO: string;
  from: string;
  priority: DispatchPriority;
  subject: string;
  body: string;
  requiresReply: boolean;
  resolved: boolean;
  chosenOptionId?: string;
  options?: DispatchReplyOption[];
}

export interface PendingAttackOrder {
  readonly attackerDivisionIds: readonly string[];
  readonly targetCol: number;
  readonly targetRow: number;
}

export interface RhineBridgeRecord {
  readonly col: number;
  readonly row: number;
  readonly edge: HexDirection;
  status: 'intact' | 'blown' | 'repaired';
  repairTurnsRemaining: number;
}

export interface CampaignOutcome {
  status: VictoryStatus;
  reason: string;
  finalVP: number;
  turn: number;
  dateISO: string;
}

export interface AxisInternalState {
  fuelPool: number; // 0..100
  luftwaffeReadiness: number; // 0..100
  doctrine: AxisDoctrine;
  panzerSurpriseLockTurns: number;
  bodenplatteTriggered: boolean;
  earlyAssaultAlert: boolean;
  g2SurpriseDelay: boolean;
  readinessBonusTurns: number;
}

export interface CampaignState {
  schemaVersion: typeof SCHEMA_VERSION;
  playableSide: Side; // 'allies' in v1; schemas remain side-agnostic
  seed: number; // Initial uint32 seed
  rngState: number; // Live uint32 Mulberry32 internal state
  turn: number; // 1..maxTurns (maxTurns + 1 upon VE Day finish)
  maxTurns: 46 | 48; // 48 (1944-06-06) | 46 (1944-06-19)
  dateISO: string; // YYYY-MM-DD (UTC)
  phase: TurnPhase;
  weather: WeatherType;
  overlordPlan: OverlordPlan;
  staff: StaffSelection;
  lastStaffSwapTurn: number | null;
  hqPolicies: HQPolicies;
  fuelPool: number; // 0..100
  winterReadiness: number; // 0..100
  replacementPoints: number; // >= 0
  rearAreaStability: number; // 0..100
  airWingsTotal: number;
  airStrategicBombingWings: number;
  activeAirMissions: StrategicAirMission[];
  commanderVisitUsedThisTurn: boolean;
  pendingCommanderVisit: CommanderVisitTarget | null;
  armyGroupVisitBonus: 'montgomery' | 'bradley' | 'patton' | 'devers' | null;
  hiddenRelationships: HiddenRelationshipState; // STRICTLY STRIPPED in PublicCampaignView
  axisInternal: AxisInternalState;
  hexes: HexTile[]; // Exactly 1,140 entries, row-major index = row * 30 + col
  corps: Corps[];
  destroyedDivisions: Division[];
  pendingAttacks: PendingAttackOrder[];
  dispatches: DispatchMessage[];
  dispatchSenderCooldowns: Record<string, number>;
  activeEventsTriggered: string[];
  rhineBridges: RhineBridgeRecord[];
  remagenChecked: boolean;
  remagenIntactHex: HexCoord | null;
  // Timed operational & dispatch counters
  flandersAirPenaltyTurns: number;
  dragoonFuelTaxTurns: number;
  earlyFuelBonusTurns: number;
  earlyFuelBonusMult: number;
  mulberryStormTurnsRemaining: number;
  bodenplatteTurnsRemaining: number;
  bomberAutonomyLockTurns: number;
  extraFuelWaveTurns: number;
  shellRationModTurns: number;
  shellRationAttackDelta: number;
  consecutiveLowStratBombTurns: number;
  montyConsecutiveLowFuelTurns: number;
  pattonPushedEastLowFuel: boolean;
  lastTransferredUsCorpsId: string | null;
  marshallOffensiveDeadlineTurn: number | null;
  vpAtMarshallAssurance: number | null;
  pendingUsDraft: { turnsRemaining: number; points: number; minExp: ExperienceTier } | null;
  combRearDraftActive: boolean;
  winterAlertIgnored: boolean;
  finalPushSupplyBuffer: boolean;
  berlinPrestigeBonus: boolean;
  alliedHexesCapturedThisTurn: number;
  alliedStrengthLostThisTurn: number;
  battleLog: string[];
  outcome: CampaignOutcome;
}

export type PublicCampaignView = Omit<CampaignState, 'hiddenRelationships'> & {
  readonly commandClimateCues: readonly string[]; // Qualitative diegetic cues ONLY — zero numeric Trust scores
};

export interface GameEvent {
  readonly turn: number;
  readonly phase: TurnPhase;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type OrderPacket =
  | {
      readonly type: 'REPLY_DISPATCH';
      readonly side: Side;
      readonly instanceId: string;
      readonly optionId: string;
    }
  | { readonly type: 'ADVANCE_PHASE'; readonly side: Side }
  | { readonly type: 'SET_SHIPPING_MIX'; readonly side: Side; readonly mix: ShippingMix }
  | {
      readonly type: 'SELECT_REQUISITION';
      readonly side: Side;
      readonly requisitionId: RequisitionId | null;
      readonly rush?: boolean;
    }
  | { readonly type: 'APPLY_PERSHING_UPGRADE'; readonly side: Side; readonly divisionId: string }
  | { readonly type: 'SET_PRESS_POSTURE'; readonly side: Side; readonly posture: PressPosture }
  | {
      readonly type: 'SET_STRATEGIC_BOMBING_TARGET';
      readonly side: Side;
      readonly target: StrategicBombingTarget;
    }
  | {
      readonly type: 'ASSIGN_AIR';
      readonly side: Side;
      readonly corpsId: string;
      readonly wings: 0 | 1 | 2;
    }
  | {
      readonly type: 'ASSIGN_STRATEGIC_AIR_MISSION';
      readonly side: Side;
      readonly missionType: StrategicAirMissionType;
      readonly targetCol: number;
      readonly targetRow: number;
      readonly wings: 1 | 2;
    }
  | {
      readonly type: 'COMMANDER_VISIT';
      readonly side: Side;
      readonly target: CommanderVisitTarget;
      readonly directive?: 'push' | 'refit';
    }
  | {
      readonly type: 'RESOLVE_COMMANDER_CONFERENCE';
      readonly side: Side;
      readonly conferenceKey: string;
      readonly decisions: readonly {
        readonly topicId: CommanderAgendaTopicId;
        readonly optionId: string;
      }[];
      readonly skippedUrgentTopics: readonly CommanderAgendaTopicId[];
    }
  | {
      readonly type: 'TRANSFER_DIV';
      readonly side: Side;
      readonly divisionId: string;
      readonly targetCorpsId: string;
    }
  | {
      readonly type: 'REINFORCE_DIV';
      readonly side: Side;
      readonly divisionId: string;
      readonly points: number;
    }
  | {
      readonly type: 'REBUILD_DIV';
      readonly side: Side;
      readonly divisionId: string;
      readonly targetCorpsId: string;
    }
  | {
      readonly type: 'REASSIGN_ARMY_GROUP';
      readonly side: Side;
      readonly corpsId: string;
      readonly targetArmyGroup: AlliedArmyGroupId;
    }
  | {
      readonly type: 'REPLACE_STAFF';
      readonly side: Side;
      readonly slot: StaffSlotKey;
      readonly optionId: StaffOptionId;
    }
  | {
      readonly type: 'SET_POSTURE';
      readonly side: Side;
      readonly corpsId: string;
      readonly posture: PostureType;
    }
  | {
      readonly type: 'SET_FUEL_PRIORITY';
      readonly side: Side;
      readonly corpsId: string;
      readonly priority: FuelPriority;
    }
  | {
      readonly type: 'MOVE_DIVISION';
      readonly side: Side;
      readonly divisionId: string;
      readonly targetCol: number;
      readonly targetRow: number;
    }
  | {
      readonly type: 'MOVE_CORPS_HQ';
      readonly side: Side;
      readonly corpsId: string;
      readonly targetCol: number;
      readonly targetRow: number;
    }
  | {
      readonly type: 'SET_CORPS_STANDING_ORDER';
      readonly side: Side;
      readonly corpsId: string;
      readonly standingOrder: StandingOrderType;
      readonly target?: HexCoord;
    }
  | {
      readonly type: 'ATTACK_HEX';
      readonly side: Side;
      readonly attackerDivisionIds: readonly string[];
      readonly targetCol: number;
      readonly targetRow: number;
    }
  | {
      readonly type: 'AIRBORNE_DROP';
      readonly side: Side;
      readonly divisionId: string;
      readonly targetCol: number;
      readonly targetRow: number;
    }
  | { readonly type: 'END_TURN'; readonly side: Side };

export interface ApplyOrderResult {
  readonly ok: boolean;
  readonly state: CampaignState; // Unchanged reference on validation failure
  readonly events: readonly GameEvent[];
  readonly error?: string;
}

export interface SerializedCampaignSave {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly state: CampaignState;
  readonly rngState: number;
  readonly stateHash: string;
  readonly orderHistory?: readonly OrderPacket[];
}

export interface CombatOddsPreview {
  readonly expectedOdds: number;
  readonly minOdds: number;
  readonly maxOdds: number;
  readonly expectedBand: CombatOutcomeBand;
  readonly totalAttackPower: number;
  readonly totalDefensePower: number;
  readonly unopposed: boolean;
}

export interface CombatResult {
  readonly outcome: CombatOutcomeBand;
  readonly odds: number;
  readonly variance: number;
  readonly unopposed: boolean;
  readonly targetHex: HexCoord;
  readonly hexCaptured: boolean;
  readonly attackerIds: readonly string[];
  readonly defenderIds: readonly string[];
  readonly retreatedDefenderIds: readonly string[];
  readonly surrenderedDefenderIds: readonly string[];
  readonly shatteredDefenderIds: readonly string[];
  readonly events: readonly GameEvent[];
}

// ---------------------------------------------------------------------------
// Deterministic RNG Interface & AI Turn Hook (keeps Layer 0 import-free)
// ---------------------------------------------------------------------------

export interface RngLike {
  getState(): number;
  nextUint32(): number;
  nextFloat(): number;
  nextInt(minInclusive: number, maxInclusive: number): number;
  range(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  clone(): RngLike;
}

export type AxisAiRunner = (
  state: CampaignState,
  rng: RngLike,
  dataPack?: CampaignDataPack,
) => GameEvent[];

export interface TurnExecutionOptions {
  readonly axisAiRunner?: AxisAiRunner;
  readonly dataPack?: CampaignDataPack;
}

// ---------------------------------------------------------------------------
// Declarative Data-Pack Schemas (consumed by M1-B src/data/* & M1-D turnLoop)
// ---------------------------------------------------------------------------

export interface SectorAnchor {
  readonly id: SectorId;
  readonly label: string;
  readonly coord: HexCoord;
}

export interface PortOverride {
  readonly col: number;
  readonly row: number;
  readonly portCapacity: number;
  readonly portActive: boolean;
}

export interface LandingDeploymentSpec {
  readonly landingSite: LandingSite;
  readonly label: string;
  readonly anchorHexes: readonly HexCoord[];
  readonly beachheadHexes: readonly HexCoord[];
  readonly portOverrides: readonly PortOverride[];
  readonly alliedTurn1Corps: readonly Corps[];
  readonly axisTurn1Corps: readonly Corps[];
  readonly alliedStartingStrength: number;
  readonly washingtonTrustDelta: number;
  readonly earlyFuelMult: number;
  readonly earlyFuelTurns: number;
  readonly airWingsPenaltyTurns: number;
}

export interface DivisionAttachmentSpec {
  readonly targetCorpsId: string;
  readonly division: Division;
}

export interface CorpsArmyGroupReassignmentSpec {
  readonly corpsId: string;
  readonly armyGroup: ArmyGroupId;
}

export interface DivisionReconstitutionSpec {
  readonly divisionId: string;
  readonly targetCorpsId: string;
  readonly minStrength: number;
  readonly strengthBoost?: number;
  readonly fatigueReduction?: number;
}

export interface ReinforcementWave {
  readonly id?: string;
  readonly turn: number;
  readonly side: Side;
  readonly condition?: 'always' | 'dragoon_committed' | 'dragoon_canceled';
  readonly spawnAnchor: HexCoord;
  readonly captureHexes?: readonly HexCoord[];
  readonly portOverrides?: readonly PortOverride[];
  readonly corps: readonly Corps[];
  readonly attachDivisions?: readonly DivisionAttachmentSpec[];
  readonly reassignCorpsArmyGroup?: readonly CorpsArmyGroupReassignmentSpec[];
  readonly reconstituteDivisions?: readonly DivisionReconstitutionSpec[];
  readonly fuelBonus?: number;
  readonly fuelBonusTurns?: number;
}

export interface ArmyGroupDef {
  readonly id: ArmyGroupId | TheaterHqId;
  readonly insigniaId: string;
  readonly name: string;
  readonly side: Side;
  readonly echelon: 'theater' | 'army_group';
  readonly role: string;
  readonly commanderName: string;
  readonly portraitId: CommanderPortraitId;
  readonly secondaryPortraitId?: CommanderPortraitId;
  readonly trustKey?: CommandStakeholderId;
  readonly activeTurn: number;
  readonly notes?: string;
}

export interface StaffModifierBundle {
  readonly startingTrustDelta?: number;
  readonly transferFatigueMult?: number;
  readonly unvisitedCommanderTrustDrift?: number;
  readonly assaultAttackMod?: number;
  readonly usAssaultAttackMod?: number;
  readonly montyStarvedDecayMult?: number;
  readonly rpMult?: number;
  readonly refitBonusFatigue?: number;
  readonly newlyReinforcedAttackMod?: number;
  readonly rebuildExpBonus?: number;
  readonly reconRangeBonus?: number;
  readonly panzerWarningTurnsEarlier?: number;
  readonly strategicMissionMult?: number;
  readonly revealEnemySupply?: boolean;
  readonly attackVsWeakenedMod?: number;
  readonly falseAlertChance?: number;
  readonly multiAgFuelMult?: number;
  readonly armoredBreakthroughMod?: number;
  readonly armorAttackMod?: number;
  readonly decisiveBreakthroughBonusHex?: number;
  readonly assaultFuelMult?: number;
  readonly roadSupplyRangeMult?: number;
  readonly portCapacityMult?: number;
  readonly preAntwerpFuelMult?: number;
  readonly railRepairMult?: number;
  readonly liberationTrustBonus?: number;
  readonly fuelReserveMult?: number;
  readonly rearThroughputMult?: number;
  readonly stabilityPenalty?: number;
  readonly urbanAttritionTrustHit?: number;
}

export interface StaffOfficerDef {
  readonly id: StaffOptionId;
  readonly slot: StaffSlotKey;
  readonly option: 'A' | 'B';
  readonly name: string;
  readonly roleTitle: string;
  readonly portraitId: CommanderPortraitId;
  readonly historicalDefault: boolean;
  readonly buffSummary: string;
  readonly nerfSummary: string;
  readonly modifiers: StaffModifierBundle;
}

export interface CampaignDataPack {
  readonly baseHexes: readonly HexTile[];
  readonly alliedTurn1Corps: readonly Corps[];
  readonly axisTurn1Corps: readonly Corps[];
  readonly landingDeployments?: Readonly<Record<LandingSite, LandingDeploymentSpec>>;
  readonly reinforcementWaves: readonly ReinforcementWave[];
}

// ---------------------------------------------------------------------------
// Public UI Projection Helper (Strictly Strips All Hidden Numeric Trust Data)
// ---------------------------------------------------------------------------

/**
 * Projects internal CampaignState into a UI-safe PublicCampaignView.
 * Strips `hiddenRelationships` completely and translates internal trust/friction
 * into qualitative editorial diegetic cues containing zero numeric scores.
 */
export function toPublicCampaignView(state: CampaignState): PublicCampaignView {
  const { hiddenRelationships, ...publicRest } = state;
  const { commanders, coalitionCohesion } = hiddenRelationships;
  const cues: string[] = [];

  if (commanders.washington.trustLevel < 35) {
    cues.push('Washington cables reflect mounting impatience over theater progress.');
  } else if (commanders.washington.trustLevel >= 75) {
    cues.push('Washington expresses steady confidence in SHAEF leadership.');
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
  }

  if (commanders.devers.trustLevel < 45 || commanders.de_lattre.trustLevel < 45) {
    cues.push('Southern Army Group liaison notes friction over supply and operational autonomy.');
  }

  if (commanders.airBarons.trustLevel < 45) {
    cues.push(
      'Allied Air Command warns that tactical diversions are straining strategic bomber morale.',
    );
  }

  if (coalitionCohesion < 50) {
    cues.push('Inter-Allied staff coordination shows visible coalition strain.');
  }

  if (cues.length === 0) {
    cues.push('SHAEF senior command climate remains steady and businesslike.');
  }

  return {
    ...publicRest,
    commandClimateCues: cues,
  };
}

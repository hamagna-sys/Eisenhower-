// Layer 2 — Declarative Allied (SHAEF) Order of Battle, Turn 0 Landings & Reinforcement Waves.
// Imports ONLY from ../engine/types.ts (strict zero-cycle Layer 2 DAG, DOM-free & deterministic).

import { DEFAULT_CORPS_COMMAND_RADIUS } from '../engine/types.ts';
import type {
  AlliedArmyGroupId,
  ArmyGroupDef,
  ArmyId,
  CommanderPortraitId,
  Corps,
  Division,
  DivisionType,
  ExperienceTier,
  HexCoord,
  LandingDeploymentSpec,
  LandingSite,
  LaunchDate,
  Nationality,
  PortOverride,
  ReinforcementWave,
  WeatherType,
} from '../engine/types.ts';

export type AlliedLandingDeployment = Omit<LandingDeploymentSpec, 'axisTurn1Corps'>;

export interface AlliedCorpsRosterEntry {
  readonly id: string;
  readonly insigniaId: string;
  readonly name: string;
  readonly defaultArmyGroup: AlliedArmyGroupId;
  readonly army: ArmyId;
  readonly commanderId: CommanderPortraitId;
  readonly commanderName: string;
  readonly nationality: Exclude<Nationality, 'DE'>;
  readonly arrivalTurn: number;
}

export interface AlliedDivisionRosterEntry {
  readonly id: string;
  readonly insigniaId: string;
  readonly name: string;
  readonly defaultCorpsId: string;
  readonly nationality: Exclude<Nationality, 'DE'>;
  readonly type: DivisionType;
  readonly attackBase: number;
  readonly defenseBase: number;
  readonly moveBase: number;
  readonly experience: ExperienceTier;
  readonly fuelNeed: number;
  readonly arrivalTurn: number;
}

export interface LaunchDateModifierSpec {
  readonly launchDate: LaunchDate;
  readonly maxTurns: 46 | 48;
  readonly turn1Weather: WeatherType;
  readonly turn1AlliedFatigue: number;
  readonly panzerSurpriseLockTurns: number;
  readonly axisReadinessBonus: number;
  readonly washingtonTrustDelta: number;
}

export const ALLIED_THEATER_AND_ARMY_GROUPS: readonly ArmyGroupDef[] = [
  {
    id: 'ag_shaef',
    insigniaId: 'ag_shaef',
    name: 'SHAEF',
    side: 'allies',
    echelon: 'theater',
    role: 'Supreme Allied Headquarters',
    commanderName: 'Gen. Dwight D. Eisenhower',
    portraitId: 'eisenhower',
    activeTurn: 1,
    notes: 'Supreme Headquarters Allied Expeditionary Force',
  },
  {
    id: 'ag_12us',
    insigniaId: 'ag_12us',
    name: '12th US Army Group',
    side: 'allies',
    echelon: 'army_group',
    role: 'Central US Axis',
    commanderName: 'Gen. Omar Bradley',
    portraitId: 'bradley',
    secondaryPortraitId: 'patton',
    trustKey: 'bradley',
    activeTurn: 1,
    notes: 'First, Third, and Ninth US Armies',
  },
  {
    id: 'ag_21uk',
    insigniaId: 'ag_21uk',
    name: '21st Army Group',
    side: 'allies',
    echelon: 'army_group',
    role: 'Northern UK/CA Axis',
    commanderName: 'Field Marshal Bernard Montgomery',
    portraitId: 'montgomery',
    trustKey: 'montgomery',
    activeTurn: 1,
    notes: 'Second British and First Canadian Armies',
  },
  {
    id: 'ag_6us',
    insigniaId: 'ag_6us',
    name: '6th US Army Group',
    side: 'allies',
    echelon: 'army_group',
    role: 'Southern Axis (Operation Dragoon)',
    commanderName: 'Gen. Jacob Devers',
    portraitId: 'devers',
    secondaryPortraitId: 'de_lattre',
    trustKey: 'devers',
    activeTurn: 9,
    notes: 'Seventh US and First French Armies; activates Turn 9 if Dragoon committed',
  },
  {
    id: 'ag_air',
    insigniaId: 'ag_air',
    name: 'Allied Air Command',
    side: 'allies',
    echelon: 'theater',
    role: 'Strategic & Tactical Air Command',
    commanderName: 'Air Chief Marshal Arthur Harris / Gen. Carl Spaatz',
    portraitId: 'harris',
    secondaryPortraitId: 'spaatz',
    trustKey: 'airBarons',
    activeTurn: 1,
    notes: '3-Bucket Allied Air Command (CAS, Strategic Missions, Strategic Bombing)',
  },
] as const;

export const LAUNCH_DATE_MODIFIERS: Readonly<Record<LaunchDate, LaunchDateModifierSpec>> = {
  '1944-06-06': {
    launchDate: '1944-06-06',
    maxTurns: 48,
    turn1Weather: 'overcast',
    turn1AlliedFatigue: 10,
    panzerSurpriseLockTurns: 1,
    axisReadinessBonus: 0,
    washingtonTrustDelta: 5,
  },
  '1944-06-19': {
    launchDate: '1944-06-19',
    maxTurns: 46,
    turn1Weather: 'clear',
    turn1AlliedFatigue: 0,
    panzerSurpriseLockTurns: 0,
    axisReadinessBonus: 15,
    washingtonTrustDelta: -5,
  },
} as const;

export const ALLIED_CORPS_ROSTER: readonly AlliedCorpsRosterEntry[] = [
  {
    id: 'corps_vii_us',
    insigniaId: 'corps_vii_us',
    name: 'VII US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '1st_us',
    commanderId: 'collins',
    commanderName: 'Maj. Gen. J. Lawton Collins',
    nationality: 'US',
    arrivalTurn: 1,
  },
  {
    id: 'corps_v_us',
    insigniaId: 'corps_v_us',
    name: 'V US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '1st_us',
    commanderId: 'gerow',
    commanderName: 'Maj. Gen. Leonard T. Gerow',
    nationality: 'US',
    arrivalTurn: 1,
  },
  {
    id: 'corps_i_uk',
    insigniaId: 'corps_i_uk',
    name: 'I UK Corps',
    defaultArmyGroup: 'ag_21uk',
    army: '2nd_uk',
    commanderId: 'dempsey',
    commanderName: 'Lt. Gen. Sir Miles Dempsey / Lt. Gen. Sir John T. Crocker',
    nationality: 'UK',
    arrivalTurn: 1,
  },
  {
    id: 'corps_xxx_uk',
    insigniaId: 'corps_xxx_uk',
    name: 'XXX UK Corps',
    defaultArmyGroup: 'ag_21uk',
    army: '2nd_uk',
    commanderId: 'horrocks',
    commanderName: 'Lt. Gen. Sir Brian Horrocks',
    nationality: 'UK',
    arrivalTurn: 1,
  },
  {
    id: 'corps_xii_us',
    insigniaId: 'corps_xii_us',
    name: 'XII US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '3rd_us',
    commanderId: 'patton',
    commanderName: 'Gen. George S. Patton / Maj. Gen. Manton Eddy',
    nationality: 'US',
    arrivalTurn: 3,
  },
  {
    id: 'corps_ii_ca',
    insigniaId: 'corps_ii_ca',
    name: 'II Canadian Corps',
    defaultArmyGroup: 'ag_21uk',
    army: '1st_ca',
    commanderId: 'crerar',
    commanderName: 'Gen. Harry Crerar / Lt. Gen. Guy Simonds',
    nationality: 'CA',
    arrivalTurn: 3,
  },
  {
    id: 'corps_xix_us',
    insigniaId: 'corps_xix_us',
    name: 'XIX US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '1st_us',
    commanderId: 'hodges',
    commanderName: 'Gen. Courtney Hodges / Maj. Gen. Charles Corlett',
    nationality: 'US',
    arrivalTurn: 5,
  },
  {
    id: 'corps_viii_uk',
    insigniaId: 'corps_viii_uk',
    name: 'VIII UK Corps',
    defaultArmyGroup: 'ag_21uk',
    army: '2nd_uk',
    commanderId: 'dempsey',
    commanderName: "Lt. Gen. Sir Miles Dempsey / Lt. Gen. Richard O'Connor",
    nationality: 'UK',
    arrivalTurn: 6,
  },
  {
    id: 'corps_xviii_ab',
    insigniaId: 'corps_xviii_ab',
    name: 'XVIII Airborne Corps',
    defaultArmyGroup: 'ag_12us',
    army: '1st_ab',
    commanderId: 'brereton',
    commanderName: 'Lt. Gen. Lewis Brereton / Maj. Gen. Matthew Ridgway',
    nationality: 'US',
    arrivalTurn: 8,
  },
  {
    id: 'corps_vi_us',
    insigniaId: 'corps_vi_us',
    name: 'VI US Corps',
    defaultArmyGroup: 'ag_6us',
    army: '7th_us',
    commanderId: 'patch',
    commanderName: 'Lt. Gen. Alexander Patch / Maj. Gen. Lucian Truscott',
    nationality: 'US',
    arrivalTurn: 9,
  },
  {
    id: 'corps_i_fr',
    insigniaId: 'corps_i_fr',
    name: 'I French Corps',
    defaultArmyGroup: 'ag_6us',
    army: '1st_fr',
    commanderId: 'de_lattre',
    commanderName: 'Gen. Jean de Lattre / Gen. Emile Bethouart',
    nationality: 'FR',
    arrivalTurn: 9,
  },
  {
    id: 'corps_xv_us',
    insigniaId: 'corps_xv_us',
    name: 'XV US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '3rd_us',
    commanderId: 'patton',
    commanderName: 'Gen. George S. Patton / Maj. Gen. Wade H. Haislip',
    nationality: 'US',
    arrivalTurn: 14,
  },
  {
    id: 'corps_ix_us',
    insigniaId: 'corps_ix_us',
    name: 'IX US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '9th_us',
    commanderId: 'simpson',
    commanderName: 'Lt. Gen. William H. Simpson',
    nationality: 'US',
    arrivalTurn: 14,
  },
  {
    id: 'corps_iii_us',
    insigniaId: 'corps_iii_us',
    name: 'III US Corps',
    defaultArmyGroup: 'ag_12us',
    army: '3rd_us',
    commanderId: 'bradley',
    commanderName: 'Gen. Omar Bradley / Maj. Gen. John Millikin',
    nationality: 'US',
    arrivalTurn: 22,
  },
] as const;

export const ALLIED_DIVISION_ROSTER: readonly AlliedDivisionRosterEntry[] = [
  // Turn 1 — VII US Corps (3 divs)
  {
    id: 'div_4_inf_us',
    insigniaId: 'div_4_inf_us',
    name: '4th Infantry Div',
    defaultCorpsId: 'corps_vii_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_9_inf_us',
    insigniaId: 'div_9_inf_us',
    name: '9th Infantry Div',
    defaultCorpsId: 'corps_vii_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_82_ab_us',
    insigniaId: 'div_82_ab_us',
    name: '82nd Airborne Div',
    defaultCorpsId: 'corps_vii_us',
    nationality: 'US',
    type: 'airborne',
    attackBase: 11,
    defenseBase: 12,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  // Turn 1 — V US Corps (3 divs)
  {
    id: 'div_1_inf_us',
    insigniaId: 'div_1_inf_us',
    name: '1st Infantry Div',
    defaultCorpsId: 'corps_v_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 14,
    defenseBase: 15,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_29_inf_us',
    insigniaId: 'div_29_inf_us',
    name: '29th Infantry Div',
    defaultCorpsId: 'corps_v_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 11,
    defenseBase: 13,
    moveBase: 3,
    experience: 2,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_2_arm_us',
    insigniaId: 'div_2_arm_us',
    name: '2nd Armored Div',
    defaultCorpsId: 'corps_v_us',
    nationality: 'US',
    type: 'armored',
    attackBase: 16,
    defenseBase: 12,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  // Turn 1 — I UK Corps (2 divs)
  {
    id: 'div_3_inf_uk',
    insigniaId: 'div_3_inf_uk',
    name: '3rd Infantry Div',
    defaultCorpsId: 'corps_i_uk',
    nationality: 'UK',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_6_ab_uk',
    insigniaId: 'div_6_ab_uk',
    name: '6th Airborne Div',
    defaultCorpsId: 'corps_i_uk',
    nationality: 'UK',
    type: 'airborne',
    attackBase: 10,
    defenseBase: 11,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  // Turn 1 — XXX UK Corps (1 div)
  {
    id: 'div_50_inf_uk',
    insigniaId: 'div_50_inf_uk',
    name: '50th (Northumbrian) Inf',
    defaultCorpsId: 'corps_xxx_uk',
    nationality: 'UK',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  // Turn 3 — XII US Corps (3 divs)
  {
    id: 'div_4_arm_us',
    insigniaId: 'div_4_arm_us',
    name: '4th Armored Div',
    defaultCorpsId: 'corps_xii_us',
    nationality: 'US',
    type: 'armored',
    attackBase: 16,
    defenseBase: 12,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 3,
  },
  {
    id: 'div_35_inf_us',
    insigniaId: 'div_35_inf_us',
    name: '35th Infantry Div',
    defaultCorpsId: 'corps_xii_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 2,
    fuelNeed: 2,
    arrivalTurn: 3,
  },
  {
    id: 'div_80_inf_us',
    insigniaId: 'div_80_inf_us',
    name: '80th Infantry Div',
    defaultCorpsId: 'corps_xii_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 3,
  },
  // Turn 3 — II Canadian Corps (3 divs)
  {
    id: 'div_2_inf_ca',
    insigniaId: 'div_2_inf_ca',
    name: '2nd Canadian Infantry',
    defaultCorpsId: 'corps_ii_ca',
    nationality: 'CA',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 3,
  },
  {
    id: 'div_3_inf_ca',
    insigniaId: 'div_3_inf_ca',
    name: '3rd Canadian Infantry',
    defaultCorpsId: 'corps_ii_ca',
    nationality: 'CA',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 3,
  },
  {
    id: 'div_4_arm_ca',
    insigniaId: 'div_4_arm_ca',
    name: '4th Canadian Armoured',
    defaultCorpsId: 'corps_ii_ca',
    nationality: 'CA',
    type: 'armored',
    attackBase: 15,
    defenseBase: 12,
    moveBase: 5,
    experience: 3,
    fuelNeed: 4,
    arrivalTurn: 3,
  },
  // Turn 5 — XIX US Corps (2 divs)
  {
    id: 'div_3_arm_us',
    insigniaId: 'div_3_arm_us',
    name: '3rd Armored Div',
    defaultCorpsId: 'corps_xix_us',
    nationality: 'US',
    type: 'armored',
    attackBase: 16,
    defenseBase: 12,
    moveBase: 5,
    experience: 3,
    fuelNeed: 4,
    arrivalTurn: 5,
  },
  {
    id: 'div_30_inf_us',
    insigniaId: 'div_30_inf_us',
    name: '30th Infantry Div',
    defaultCorpsId: 'corps_xix_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 13,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 5,
  },
  // Turn 6 — VIII UK Corps (3 divs)
  {
    id: 'div_7_arm_uk',
    insigniaId: 'div_7_arm_uk',
    name: '7th Armoured Div',
    defaultCorpsId: 'corps_viii_uk',
    nationality: 'UK',
    type: 'armored',
    attackBase: 15,
    defenseBase: 12,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 6,
  },
  {
    id: 'div_11_arm_uk',
    insigniaId: 'div_11_arm_uk',
    name: '11th Armoured Div',
    defaultCorpsId: 'corps_viii_uk',
    nationality: 'UK',
    type: 'armored',
    attackBase: 15,
    defenseBase: 12,
    moveBase: 5,
    experience: 3,
    fuelNeed: 4,
    arrivalTurn: 6,
  },
  {
    id: 'div_51_inf_uk',
    insigniaId: 'div_51_inf_uk',
    name: '51st (Highland) Inf',
    defaultCorpsId: 'corps_viii_uk',
    nationality: 'UK',
    type: 'infantry',
    attackBase: 13,
    defenseBase: 15,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 6,
  },
  // Turn 8 — XVIII Airborne Corps (2 divs)
  {
    id: 'div_101_ab_us',
    insigniaId: 'div_101_ab_us',
    name: '101st Airborne Div',
    defaultCorpsId: 'corps_xviii_ab',
    nationality: 'US',
    type: 'airborne',
    attackBase: 11,
    defenseBase: 12,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 8,
  },
  {
    id: 'div_17_ab_us',
    insigniaId: 'div_17_ab_us',
    name: '17th Airborne Div',
    defaultCorpsId: 'corps_xviii_ab',
    nationality: 'US',
    type: 'airborne',
    attackBase: 10,
    defenseBase: 12,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 8,
  },
  // Turn 9 (or Turn 5 if Dragoon canceled) — VI US Corps (3 divs)
  {
    id: 'div_3_inf_us',
    insigniaId: 'div_3_inf_us',
    name: '3rd Infantry Div',
    defaultCorpsId: 'corps_vi_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 13,
    defenseBase: 15,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 9,
  },
  {
    id: 'div_36_inf_us',
    insigniaId: 'div_36_inf_us',
    name: '36th Infantry Div',
    defaultCorpsId: 'corps_vi_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 9,
  },
  {
    id: 'div_45_inf_us',
    insigniaId: 'div_45_inf_us',
    name: '45th Infantry Div',
    defaultCorpsId: 'corps_vi_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 9,
  },
  // Turn 9 (Dragoon committed only) — I French Corps (2 divs)
  {
    id: 'div_1_arm_fr',
    insigniaId: 'div_1_arm_fr',
    name: '1st French Armoured',
    defaultCorpsId: 'corps_i_fr',
    nationality: 'FR',
    type: 'armored',
    attackBase: 14,
    defenseBase: 11,
    moveBase: 5,
    experience: 3,
    fuelNeed: 4,
    arrivalTurn: 9,
  },
  {
    id: 'div_3_alg_fr',
    insigniaId: 'div_3_alg_fr',
    name: '3rd Algerian Infantry',
    defaultCorpsId: 'corps_i_fr',
    nationality: 'FR',
    type: 'infantry',
    attackBase: 13,
    defenseBase: 14,
    moveBase: 3,
    experience: 4,
    fuelNeed: 2,
    arrivalTurn: 9,
  },
  // Turn 14 — XV US Corps (2 divs)
  {
    id: 'div_2_arm_fr',
    insigniaId: 'div_2_arm_fr',
    name: '2nd French Armoured',
    defaultCorpsId: 'corps_xv_us',
    nationality: 'FR',
    type: 'armored',
    attackBase: 15,
    defenseBase: 12,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 14,
  },
  {
    id: 'div_79_inf_us',
    insigniaId: 'div_79_inf_us',
    name: '79th Infantry Div',
    defaultCorpsId: 'corps_xv_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 12,
    defenseBase: 14,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 14,
  },
  // Turn 14 — IX US Corps (1 div — reconciled per Sep 7, 1944 Cherbourg arrival)
  {
    id: 'div_26_inf_us',
    insigniaId: 'div_26_inf_us',
    name: '26th Infantry Div',
    defaultCorpsId: 'corps_ix_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 11,
    defenseBase: 13,
    moveBase: 3,
    experience: 2,
    fuelNeed: 2,
    arrivalTurn: 14,
  },
  // Turn 22 — III US Corps (2 divs — winter reserve)
  {
    id: 'div_6_arm_us',
    insigniaId: 'div_6_arm_us',
    name: '6th Armored Div',
    defaultCorpsId: 'corps_iii_us',
    nationality: 'US',
    type: 'armored',
    attackBase: 15,
    defenseBase: 12,
    moveBase: 5,
    experience: 3,
    fuelNeed: 4,
    arrivalTurn: 22,
  },
  {
    id: 'div_87_inf_us',
    insigniaId: 'div_87_inf_us',
    name: '87th Infantry Div',
    defaultCorpsId: 'corps_iii_us',
    nationality: 'US',
    type: 'infantry',
    attackBase: 11,
    defenseBase: 13,
    moveBase: 3,
    experience: 2,
    fuelNeed: 2,
    arrivalTurn: 22,
  },
] as const;

const ALLIED_CORPS_BY_ID: Readonly<Record<string, AlliedCorpsRosterEntry>> = Object.fromEntries(
  ALLIED_CORPS_ROSTER.map((entry) => [entry.id, entry]),
);

const ALLIED_DIV_BY_ID: Readonly<Record<string, AlliedDivisionRosterEntry>> = Object.fromEntries(
  ALLIED_DIVISION_ROSTER.map((entry) => [entry.id, entry]),
);

function makeAlliedDivision(
  divId: string,
  corpsId: string,
  col: number,
  row: number,
  strength = 100,
  fatigue = 0,
): Division {
  const spec = ALLIED_DIV_BY_ID[divId];
  if (spec === undefined) {
    throw new Error(`Unknown Allied division ID: ${divId}`);
  }
  return {
    id: spec.id,
    name: spec.name,
    corpsId,
    insigniaId: spec.insigniaId,
    side: 'allies',
    type: spec.type,
    nationality: spec.nationality,
    col,
    row,
    strength,
    maxStrength: 100,
    experience: spec.experience,
    fatigue,
    attackBase: spec.attackBase,
    defenseBase: spec.defenseBase,
    moveBase: spec.moveBase,
    fuelNeed: spec.fuelNeed,
    supplyStatus: 'supplied',
    inCommandRadius: true,
    hasMoved: false,
    hasAttacked: false,
    mpSpent: 0,
    inTransitTurns: 0,
    airborneDropSupplyTurns: 0,
    hasUsedAirborneDrop: false,
    recentlyReinforcedTurns: 0,
    pershingUpgraded: false,
  };
}

function makeAlliedCorps(
  corpsId: string,
  col: number,
  row: number,
  divisions: Division[],
  armyGroupOverride?: AlliedArmyGroupId,
): Corps {
  const spec = ALLIED_CORPS_BY_ID[corpsId];
  if (spec === undefined) {
    throw new Error(`Unknown Allied corps ID: ${corpsId}`);
  }
  return {
    id: spec.id,
    name: spec.name,
    side: 'allies',
    armyGroup: armyGroupOverride ?? spec.defaultArmyGroup,
    army: spec.army,
    commanderId: spec.commanderId,
    commanderName: spec.commanderName,
    nationality: spec.nationality,
    insigniaId: spec.insigniaId,
    col,
    row,
    commandRadius: DEFAULT_CORPS_COMMAND_RADIUS,
    divisions,
    posture: 'standard',
    fuelPriority: 'normal',
    supplyStatus: 'supplied',
    attachedAirWings: 0,
    standingOrder: 'manual',
    revealedToPlayer: true,
    revealedTurnsRemaining: 0,
    hasMoved: false,
    hasAttacked: false,
    hqMpSpent: 0,
    crossNationalTransferTurns: 0,
    crisisAuthorizedTransfer: false,
    luftwaffeShielded: false,
    commanderVisitedThisTurn: false,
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

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    const nested = (value as Record<string, unknown>)[key];
    if (nested !== null && typeof nested === 'object' && !Object.isFrozen(nested)) {
      deepFreeze(nested);
    }
  }
  return value;
}

deepFreeze(ALLIED_THEATER_AND_ARMY_GROUPS);
deepFreeze(LAUNCH_DATE_MODIFIERS);
deepFreeze(ALLIED_CORPS_ROSTER);
deepFreeze(ALLIED_DIVISION_ROSTER);

interface NorthernWaveSlotCoords {
  readonly spawnAnchor: HexCoord;
  readonly westHq: HexCoord;
  readonly westOverflow: HexCoord;
  readonly centerHq: HexCoord;
  readonly eastHq: HexCoord;
  readonly eastOverflow: HexCoord;
}

interface Turn1LandingTemplate {
  readonly landingSite: LandingSite;
  readonly label: string;
  readonly anchorHexes: readonly HexCoord[];
  readonly beachheadHexes: readonly HexCoord[];
  readonly portOverrides: readonly PortOverride[];
  readonly alliedStartingStrength: number;
  readonly washingtonTrustDelta: number;
  readonly earlyFuelMult: number;
  readonly earlyFuelTurns: number;
  readonly airWingsPenaltyTurns: number;
  readonly northernWaveSlots: NorthernWaveSlotCoords;
  readonly corpsPlacements: readonly {
    readonly corpsId: string;
    readonly hq: HexCoord;
    readonly divs: readonly { readonly divId: string; readonly coord: HexCoord }[];
  }[];
}

const TURN1_LANDING_TEMPLATES: Readonly<Record<LandingSite, Turn1LandingTemplate>> = deepFreeze({
  normandy: {
    landingSite: 'normandy',
    label: 'Normandy (Historical)',
    anchorHexes: [
      { col: 8, row: 12 },
      { col: 9, row: 13 },
    ],
    beachheadHexes: [
      { col: 8, row: 12 },
      { col: 8, row: 13 },
      { col: 9, row: 12 },
      { col: 9, row: 13 },
      { col: 10, row: 13 },
    ],
    portOverrides: [
      { col: 8, row: 12, portCapacity: 10, portActive: true },
      { col: 9, row: 13, portCapacity: 10, portActive: true },
    ],
    alliedStartingStrength: 100,
    washingtonTrustDelta: 0,
    earlyFuelMult: 1.0,
    earlyFuelTurns: 0,
    airWingsPenaltyTurns: 0,
    northernWaveSlots: {
      spawnAnchor: { col: 9, row: 13 },
      westHq: { col: 8, row: 12 },
      westOverflow: { col: 8, row: 13 },
      centerHq: { col: 9, row: 12 },
      eastHq: { col: 9, row: 13 },
      eastOverflow: { col: 10, row: 13 },
    },
    corpsPlacements: [
      {
        corpsId: 'corps_vii_us',
        hq: { col: 8, row: 12 },
        divs: [
          { divId: 'div_4_inf_us', coord: { col: 8, row: 12 } },
          { divId: 'div_82_ab_us', coord: { col: 8, row: 12 } },
          { divId: 'div_9_inf_us', coord: { col: 8, row: 13 } },
        ],
      },
      {
        corpsId: 'corps_v_us',
        hq: { col: 9, row: 12 },
        divs: [
          { divId: 'div_1_inf_us', coord: { col: 9, row: 12 } },
          { divId: 'div_29_inf_us', coord: { col: 9, row: 12 } },
          { divId: 'div_2_arm_us', coord: { col: 8, row: 13 } },
        ],
      },
      {
        corpsId: 'corps_i_uk',
        hq: { col: 9, row: 13 },
        divs: [
          { divId: 'div_3_inf_uk', coord: { col: 9, row: 13 } },
          { divId: 'div_6_ab_uk', coord: { col: 9, row: 13 } },
        ],
      },
      {
        corpsId: 'corps_xxx_uk',
        hq: { col: 10, row: 13 },
        divs: [{ divId: 'div_50_inf_uk', coord: { col: 10, row: 13 } }],
      },
    ],
  },
  pas_de_calais: {
    landingSite: 'pas_de_calais',
    label: 'Pas-de-Calais (High Risk)',
    anchorHexes: [
      { col: 13, row: 8 },
      { col: 14, row: 8 },
    ],
    beachheadHexes: [
      { col: 12, row: 9 },
      { col: 13, row: 8 },
      { col: 13, row: 9 },
      { col: 14, row: 8 },
      { col: 15, row: 7 },
      { col: 15, row: 8 },
    ],
    portOverrides: [{ col: 14, row: 8, portCapacity: 15, portActive: true }],
    alliedStartingStrength: 85,
    washingtonTrustDelta: 0,
    earlyFuelMult: 1.0,
    earlyFuelTurns: 0,
    airWingsPenaltyTurns: 0,
    northernWaveSlots: {
      spawnAnchor: { col: 14, row: 8 },
      westHq: { col: 13, row: 8 },
      westOverflow: { col: 12, row: 9 },
      centerHq: { col: 13, row: 9 },
      eastHq: { col: 14, row: 8 },
      eastOverflow: { col: 15, row: 8 },
    },
    corpsPlacements: [
      {
        corpsId: 'corps_vii_us',
        hq: { col: 13, row: 8 },
        divs: [
          { divId: 'div_4_inf_us', coord: { col: 13, row: 8 } },
          { divId: 'div_82_ab_us', coord: { col: 13, row: 8 } },
          { divId: 'div_9_inf_us', coord: { col: 12, row: 9 } },
        ],
      },
      {
        corpsId: 'corps_v_us',
        hq: { col: 14, row: 8 },
        divs: [
          { divId: 'div_1_inf_us', coord: { col: 14, row: 8 } },
          { divId: 'div_29_inf_us', coord: { col: 14, row: 8 } },
          { divId: 'div_2_arm_us', coord: { col: 13, row: 9 } },
        ],
      },
      {
        corpsId: 'corps_i_uk',
        hq: { col: 15, row: 7 },
        divs: [
          { divId: 'div_3_inf_uk', coord: { col: 15, row: 7 } },
          { divId: 'div_6_ab_uk', coord: { col: 15, row: 7 } },
        ],
      },
      {
        corpsId: 'corps_xxx_uk',
        hq: { col: 15, row: 8 },
        divs: [{ divId: 'div_50_inf_uk', coord: { col: 15, row: 8 } }],
      },
    ],
  },
  brittany: {
    landingSite: 'brittany',
    label: 'Brittany (Cautious)',
    anchorHexes: [
      { col: 3, row: 18 },
      { col: 4, row: 19 },
    ],
    beachheadHexes: [
      { col: 3, row: 17 },
      { col: 3, row: 18 },
      { col: 4, row: 18 },
      { col: 4, row: 19 },
      { col: 5, row: 19 },
      { col: 5, row: 20 },
    ],
    portOverrides: [{ col: 4, row: 19, portCapacity: 15, portActive: true }],
    alliedStartingStrength: 100,
    washingtonTrustDelta: -10,
    earlyFuelMult: 1.2,
    earlyFuelTurns: 6,
    airWingsPenaltyTurns: 0,
    northernWaveSlots: {
      spawnAnchor: { col: 4, row: 19 },
      westHq: { col: 3, row: 18 },
      westOverflow: { col: 3, row: 17 },
      centerHq: { col: 4, row: 18 },
      eastHq: { col: 4, row: 19 },
      eastOverflow: { col: 5, row: 19 },
    },
    corpsPlacements: [
      {
        corpsId: 'corps_vii_us',
        hq: { col: 3, row: 18 },
        divs: [
          { divId: 'div_4_inf_us', coord: { col: 3, row: 18 } },
          { divId: 'div_82_ab_us', coord: { col: 3, row: 18 } },
          { divId: 'div_9_inf_us', coord: { col: 3, row: 17 } },
        ],
      },
      {
        corpsId: 'corps_v_us',
        hq: { col: 4, row: 19 },
        divs: [
          { divId: 'div_1_inf_us', coord: { col: 4, row: 19 } },
          { divId: 'div_29_inf_us', coord: { col: 4, row: 19 } },
          { divId: 'div_2_arm_us', coord: { col: 4, row: 18 } },
        ],
      },
      {
        corpsId: 'corps_i_uk',
        hq: { col: 5, row: 19 },
        divs: [
          { divId: 'div_3_inf_uk', coord: { col: 5, row: 19 } },
          { divId: 'div_6_ab_uk', coord: { col: 5, row: 19 } },
        ],
      },
      {
        corpsId: 'corps_xxx_uk',
        hq: { col: 5, row: 20 },
        divs: [{ divId: 'div_50_inf_uk', coord: { col: 5, row: 20 } }],
      },
    ],
  },
  flanders: {
    landingSite: 'flanders',
    label: 'Flanders / Belgian Coast (Bold)',
    anchorHexes: [
      { col: 16, row: 7 },
      { col: 17, row: 7 },
    ],
    beachheadHexes: [
      { col: 15, row: 7 },
      { col: 15, row: 8 },
      { col: 16, row: 7 },
      { col: 16, row: 8 },
      { col: 17, row: 7 },
      { col: 17, row: 8 },
    ],
    portOverrides: [{ col: 17, row: 7, portCapacity: 15, portActive: true }],
    alliedStartingStrength: 100,
    washingtonTrustDelta: 0,
    earlyFuelMult: 1.0,
    earlyFuelTurns: 0,
    airWingsPenaltyTurns: 2,
    northernWaveSlots: {
      spawnAnchor: { col: 17, row: 7 },
      westHq: { col: 16, row: 7 },
      westOverflow: { col: 15, row: 7 },
      centerHq: { col: 16, row: 8 },
      eastHq: { col: 17, row: 7 },
      eastOverflow: { col: 17, row: 8 },
    },
    corpsPlacements: [
      {
        corpsId: 'corps_vii_us',
        hq: { col: 16, row: 7 },
        divs: [
          { divId: 'div_4_inf_us', coord: { col: 16, row: 7 } },
          { divId: 'div_82_ab_us', coord: { col: 16, row: 7 } },
          { divId: 'div_9_inf_us', coord: { col: 15, row: 7 } },
        ],
      },
      {
        corpsId: 'corps_v_us',
        hq: { col: 16, row: 8 },
        divs: [
          { divId: 'div_1_inf_us', coord: { col: 16, row: 8 } },
          { divId: 'div_29_inf_us', coord: { col: 16, row: 8 } },
          { divId: 'div_2_arm_us', coord: { col: 15, row: 8 } },
        ],
      },
      {
        corpsId: 'corps_i_uk',
        hq: { col: 17, row: 7 },
        divs: [
          { divId: 'div_3_inf_uk', coord: { col: 17, row: 7 } },
          { divId: 'div_6_ab_uk', coord: { col: 17, row: 7 } },
        ],
      },
      {
        corpsId: 'corps_xxx_uk',
        hq: { col: 17, row: 8 },
        divs: [{ divId: 'div_50_inf_uk', coord: { col: 17, row: 8 } }],
      },
    ],
  },
} as const);

export function buildAlliedTurn1Corps(site: LandingSite, launchDate?: LaunchDate): Corps[] {
  const tpl = TURN1_LANDING_TEMPLATES[site];
  const fatigue = launchDate !== undefined ? LAUNCH_DATE_MODIFIERS[launchDate].turn1AlliedFatigue : 0;
  return tpl.corpsPlacements.map((entry) =>
    makeAlliedCorps(
      entry.corpsId,
      entry.hq.col,
      entry.hq.row,
      entry.divs.map((d) =>
        makeAlliedDivision(
          d.divId,
          entry.corpsId,
          d.coord.col,
          d.coord.row,
          tpl.alliedStartingStrength,
          fatigue,
        ),
      ),
    ),
  );
}

/**
 * Returns a fresh, mutable Allied landing deployment snapshot for the requested Turn 0 site
 * with optional launch-date fatigue applied to Turn 1 Allied divisions.
 */
export function buildAlliedLandingDeployment(
  site: LandingSite,
  launchDate?: LaunchDate,
): AlliedLandingDeployment {
  const tpl = TURN1_LANDING_TEMPLATES[site];
  return {
    landingSite: tpl.landingSite,
    label: tpl.label,
    anchorHexes: tpl.anchorHexes.map((h) => ({ ...h })),
    beachheadHexes: tpl.beachheadHexes.map((h) => ({ ...h })),
    portOverrides: tpl.portOverrides.map((p) => ({ ...p })),
    alliedTurn1Corps: buildAlliedTurn1Corps(site, launchDate),
    alliedStartingStrength: tpl.alliedStartingStrength,
    washingtonTrustDelta: tpl.washingtonTrustDelta,
    earlyFuelMult: tpl.earlyFuelMult,
    earlyFuelTurns: tpl.earlyFuelTurns,
    airWingsPenaltyTurns: tpl.airWingsPenaltyTurns,
  };
}

/**
 * Deep-frozen canonical reference snapshot of all 4 landing sites (baseline fatigue = 0).
 * Engine initialization should call `buildAlliedLandingDeployment(site, launchDate)` or
 * `buildAlliedTurn1Corps(site, launchDate)` for fresh mutable instances with launch-date fatigue.
 */
export const ALLIED_LANDING_DEPLOYMENTS: Readonly<Record<LandingSite, AlliedLandingDeployment>> =
  deepFreeze({
    normandy: buildAlliedLandingDeployment('normandy'),
    pas_de_calais: buildAlliedLandingDeployment('pas_de_calais'),
    brittany: buildAlliedLandingDeployment('brittany'),
    flanders: buildAlliedLandingDeployment('flanders'),
  });

function buildCanonicalAlliedReinforcementWaves(landingSite: LandingSite): ReinforcementWave[] {
  const slots = TURN1_LANDING_TEMPLATES[landingSite].northernWaveSlots;
  const { spawnAnchor, westHq, westOverflow, centerHq, eastHq, eastOverflow } = slots;

  return [
    {
      id: 'allies_t3_patton_canada',
      turn: 3,
      side: 'allies',
      condition: 'always',
      spawnAnchor: { ...spawnAnchor },
      corps: [
        makeAlliedCorps('corps_xii_us', westHq.col, westHq.row, [
          makeAlliedDivision('div_4_arm_us', 'corps_xii_us', westHq.col, westHq.row),
          makeAlliedDivision('div_35_inf_us', 'corps_xii_us', westHq.col, westHq.row),
          makeAlliedDivision('div_80_inf_us', 'corps_xii_us', westOverflow.col, westOverflow.row),
        ]),
        makeAlliedCorps('corps_ii_ca', eastHq.col, eastHq.row, [
          makeAlliedDivision('div_2_inf_ca', 'corps_ii_ca', eastHq.col, eastHq.row),
          makeAlliedDivision('div_3_inf_ca', 'corps_ii_ca', eastHq.col, eastHq.row),
          makeAlliedDivision('div_4_arm_ca', 'corps_ii_ca', eastOverflow.col, eastOverflow.row),
        ]),
      ],
    },
    {
      id: 'allies_t5_xix_us',
      turn: 5,
      side: 'allies',
      condition: 'always',
      spawnAnchor: { ...spawnAnchor },
      corps: [
        makeAlliedCorps('corps_xix_us', westHq.col, westHq.row, [
          makeAlliedDivision('div_3_arm_us', 'corps_xix_us', westHq.col, westHq.row),
          makeAlliedDivision('div_30_inf_us', 'corps_xix_us', westHq.col, westHq.row),
        ]),
      ],
    },
    {
      id: 'allies_t5_dragoon_canceled',
      turn: 5,
      side: 'allies',
      condition: 'dragoon_canceled',
      spawnAnchor: { ...spawnAnchor },
      fuelBonus: 15,
      fuelBonusTurns: 4,
      corps: [
        makeAlliedCorps(
          'corps_vi_us',
          centerHq.col,
          centerHq.row,
          [
            makeAlliedDivision('div_3_inf_us', 'corps_vi_us', centerHq.col, centerHq.row),
            makeAlliedDivision('div_36_inf_us', 'corps_vi_us', centerHq.col, centerHq.row),
            makeAlliedDivision('div_45_inf_us', 'corps_vi_us', eastHq.col, eastHq.row),
          ],
          'ag_12us',
        ),
      ],
    },
    {
      id: 'allies_t6_viii_uk',
      turn: 6,
      side: 'allies',
      condition: 'always',
      spawnAnchor: { ...spawnAnchor },
      corps: [
        makeAlliedCorps('corps_viii_uk', eastHq.col, eastHq.row, [
          makeAlliedDivision('div_7_arm_uk', 'corps_viii_uk', eastHq.col, eastHq.row),
          makeAlliedDivision('div_11_arm_uk', 'corps_viii_uk', eastHq.col, eastHq.row),
          makeAlliedDivision('div_51_inf_uk', 'corps_viii_uk', eastOverflow.col, eastOverflow.row),
        ]),
      ],
    },
    {
      id: 'allies_t8_xviii_ab',
      turn: 8,
      side: 'allies',
      condition: 'always',
      spawnAnchor: { ...spawnAnchor },
      corps: [
        makeAlliedCorps('corps_xviii_ab', westHq.col, westHq.row, [
          makeAlliedDivision('div_101_ab_us', 'corps_xviii_ab', westHq.col, westHq.row),
          makeAlliedDivision('div_17_ab_us', 'corps_xviii_ab', westHq.col, westHq.row),
        ]),
      ],
    },
    {
      id: 'allies_t9_dragoon_committed',
      turn: 9,
      side: 'allies',
      condition: 'dragoon_committed',
      spawnAnchor: { col: 19, row: 32 },
      captureHexes: [
        { col: 19, row: 32 },
        { col: 20, row: 32 },
        { col: 20, row: 33 },
      ],
      portOverrides: [
        { col: 19, row: 32, portCapacity: 25, portActive: true },
        { col: 20, row: 33, portCapacity: 15, portActive: true },
      ],
      corps: [
        makeAlliedCorps(
          'corps_vi_us',
          19,
          32,
          [
            makeAlliedDivision('div_3_inf_us', 'corps_vi_us', 19, 32),
            makeAlliedDivision('div_36_inf_us', 'corps_vi_us', 19, 32),
            makeAlliedDivision('div_45_inf_us', 'corps_vi_us', 20, 32),
          ],
          'ag_6us',
        ),
        makeAlliedCorps(
          'corps_i_fr',
          20,
          33,
          [
            makeAlliedDivision('div_1_arm_fr', 'corps_i_fr', 20, 33),
            makeAlliedDivision('div_3_alg_fr', 'corps_i_fr', 20, 33),
          ],
          'ag_6us',
        ),
      ],
    },
    {
      id: 'allies_t14_xv_ix_us',
      turn: 14,
      side: 'allies',
      condition: 'always',
      spawnAnchor: { ...spawnAnchor },
      corps: [
        makeAlliedCorps('corps_xv_us', westHq.col, westHq.row, [
          makeAlliedDivision('div_2_arm_fr', 'corps_xv_us', westHq.col, westHq.row),
          makeAlliedDivision('div_79_inf_us', 'corps_xv_us', westHq.col, westHq.row),
        ]),
        makeAlliedCorps('corps_ix_us', eastHq.col, eastHq.row, [
          makeAlliedDivision('div_26_inf_us', 'corps_ix_us', eastHq.col, eastHq.row),
        ]),
      ],
    },
    {
      id: 'allies_t22_iii_us',
      turn: 22,
      side: 'allies',
      condition: 'always',
      spawnAnchor: { ...spawnAnchor },
      corps: [
        makeAlliedCorps('corps_iii_us', westHq.col, westHq.row, [
          makeAlliedDivision('div_6_arm_us', 'corps_iii_us', westHq.col, westHq.row),
          makeAlliedDivision('div_87_inf_us', 'corps_iii_us', westHq.col, westHq.row),
        ]),
      ],
    },
  ];
}

function cloneWave(wave: ReinforcementWave): ReinforcementWave {
  return {
    ...wave,
    spawnAnchor: { ...wave.spawnAnchor },
    ...(wave.captureHexes !== undefined
      ? { captureHexes: wave.captureHexes.map((h) => ({ ...h })) }
      : {}),
    ...(wave.portOverrides !== undefined
      ? { portOverrides: wave.portOverrides.map((p) => ({ ...p })) }
      : {}),
    corps: wave.corps.map(cloneCorps),
    ...(wave.attachDivisions !== undefined
      ? {
          attachDivisions: wave.attachDivisions.map((att) => ({
            targetCorpsId: att.targetCorpsId,
            division: cloneDivision(att.division),
          })),
        }
      : {}),
    ...(wave.reassignCorpsArmyGroup !== undefined
      ? { reassignCorpsArmyGroup: wave.reassignCorpsArmyGroup.map((r) => ({ ...r })) }
      : {}),
    ...(wave.reconstituteDivisions !== undefined
      ? { reconstituteDivisions: wave.reconstituteDivisions.map((r) => ({ ...r })) }
      : {}),
  };
}

const CANONICAL_ALLIED_WAVES_BY_SITE: Readonly<Record<LandingSite, readonly ReinforcementWave[]>> =
  deepFreeze({
    normandy: buildCanonicalAlliedReinforcementWaves('normandy'),
    pas_de_calais: buildCanonicalAlliedReinforcementWaves('pas_de_calais'),
    brittany: buildCanonicalAlliedReinforcementWaves('brittany'),
    flanders: buildCanonicalAlliedReinforcementWaves('flanders'),
  });

const CANONICAL_ALLIED_WAVES: readonly ReinforcementWave[] = CANONICAL_ALLIED_WAVES_BY_SITE.normandy;

export const ALLIED_REINFORCEMENT_WAVES: readonly ReinforcementWave[] = CANONICAL_ALLIED_WAVES;

export function buildAlliedReinforcementWaves(
  landingSite: LandingSite = 'normandy',
): ReinforcementWave[] {
  return CANONICAL_ALLIED_WAVES_BY_SITE[landingSite].map(cloneWave);
}

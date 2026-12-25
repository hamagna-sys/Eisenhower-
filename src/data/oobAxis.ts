// Layer 2 — Declarative Axis (OB West) Order of Battle, Turn-0-Aware Deployments & Reinforcements.
// Imports ONLY from ../engine/types.ts (strict zero-cycle Layer 2 DAG, DOM-free & deterministic).
// Display names follow the store-safe Truppenkennzeichen policy in docs/04_unit_insignias.md.

import { DEFAULT_CORPS_COMMAND_RADIUS } from '../engine/types.ts';
import type {
  ArmyGroupDef,
  ArmyId,
  AxisArmyGroupId,
  CommanderPortraitId,
  Corps,
  Division,
  DivisionType,
  ExperienceTier,
  HexCoord,
  LandingSite,
  PostureType,
  ReinforcementWave,
} from '../engine/types.ts';

export type AxisTemplateId = 'div_vg_template' | 'div_fj_template';

export interface AxisCorpsRosterEntry {
  readonly id: string;
  readonly insigniaId: string;
  readonly name: string;
  readonly defaultArmyGroup: AxisArmyGroupId;
  readonly army: ArmyId;
  readonly commanderId: CommanderPortraitId;
  readonly commanderName: string;
  readonly defaultPosture: PostureType;
  readonly arrivalTurn: number;
}

export interface AxisDivisionRosterEntry {
  readonly id: string;
  readonly insigniaId: string;
  readonly name: string;
  readonly defaultCorpsId: string;
  readonly type: DivisionType;
  readonly attackBase: number;
  readonly defenseBase: number;
  readonly moveBase: number;
  readonly experience: ExperienceTier;
  readonly fuelNeed: number;
  readonly arrivalTurn: number;
}

export interface AxisDivisionTemplateSpec {
  readonly id: AxisTemplateId;
  readonly insigniaId: AxisTemplateId;
  readonly label: string;
  readonly type: DivisionType;
  readonly attackBase: number;
  readonly defenseBase: number;
  readonly moveBase: number;
  readonly defaultExperience: ExperienceTier;
  readonly fuelNeed: number;
}

export const AXIS_THEATER_AND_ARMY_GROUPS: readonly ArmyGroupDef[] = [
  {
    id: 'ag_obwest',
    insigniaId: 'ag_obwest',
    name: 'OB West',
    side: 'axis',
    echelon: 'theater',
    role: 'Western Theater Command',
    commanderName: 'Field Marshal Gerd von Rundstedt',
    portraitId: 'von_rundstedt',
    activeTurn: 1,
    notes: 'Oberbefehlshaber West theater headquarters',
  },
  {
    id: 'ag_b',
    insigniaId: 'ag_b',
    name: 'Army Group B',
    side: 'axis',
    echelon: 'army_group',
    role: 'North / Atlantic Wall / Westwall',
    commanderName: 'Field Marshal Walter Model',
    portraitId: 'model',
    activeTurn: 1,
    notes: 'Northern France, Benelux, Scheldt, and Westwall sector',
  },
  {
    id: 'ag_g',
    insigniaId: 'ag_g',
    name: 'Army Group G',
    side: 'axis',
    echelon: 'army_group',
    role: 'South / Rhone / SW France',
    commanderName: 'Gen. Johannes Blaskowitz',
    portraitId: 'ob_west_hq',
    activeTurn: 1,
    notes: 'Southern France, Rhone valley, and Bordeaux garrisons',
  },
  {
    id: 'ag_5pz',
    insigniaId: 'ag_5pz',
    name: '5th Panzer Army',
    side: 'axis',
    echelon: 'army_group',
    role: 'Winter Counterstroke (South Shoulder)',
    commanderName: 'Gen. Hasso von Manteuffel',
    portraitId: 'ob_west_hq',
    activeTurn: 24,
    notes: 'Activates Turn 24 for December Ardennes counterstroke',
  },
  {
    id: 'ag_6pz',
    insigniaId: 'ag_6pz',
    name: '6th Panzer Army',
    side: 'axis',
    echelon: 'army_group',
    role: 'Winter Counterstroke (North Shoulder)',
    commanderName: 'OB West Armor Command',
    portraitId: 'ob_west_hq',
    activeTurn: 24,
    notes: 'Activates Turn 24; assumes command of I SS and II SS Panzer Corps',
  },
] as const;

export const AXIS_TEMPLATE_IDS: readonly [AxisTemplateId, AxisTemplateId] = [
  'div_vg_template',
  'div_fj_template',
] as const;

export const AXIS_DIVISION_TEMPLATES: Readonly<Record<AxisTemplateId, AxisDivisionTemplateSpec>> = {
  div_vg_template: {
    id: 'div_vg_template',
    insigniaId: 'div_vg_template',
    label: 'Volksgrenadier Division Template',
    type: 'volksgrenadier',
    attackBase: 8,
    defenseBase: 11,
    moveBase: 3,
    defaultExperience: 2,
    fuelNeed: 1,
  },
  div_fj_template: {
    id: 'div_fj_template',
    insigniaId: 'div_fj_template',
    label: 'Fallschirmjager Division Template',
    type: 'airborne',
    attackBase: 11,
    defenseBase: 14,
    moveBase: 3,
    defaultExperience: 3,
    fuelNeed: 2,
  },
} as const;

export const AXIS_CORPS_ROSTER: readonly AxisCorpsRosterEntry[] = [
  {
    id: 'corps_lxxxiv_de',
    insigniaId: 'corps_lxxxiv_de',
    name: 'LXXXIV Corps',
    defaultArmyGroup: 'ag_b',
    army: '7th_de',
    commanderId: 'model',
    commanderName: 'Gen. Erich Marcks',
    defaultPosture: 'hold',
    arrivalTurn: 1,
  },
  {
    id: 'corps_xv_static',
    insigniaId: 'corps_xv_static',
    name: 'XV Army Static Corps',
    defaultArmyGroup: 'ag_b',
    army: '15th_de',
    commanderId: 'model',
    commanderName: 'Gen. Hans von Salmuth',
    defaultPosture: 'hold',
    arrivalTurn: 1,
  },
  {
    id: 'corps_xxv_de',
    insigniaId: 'corps_xxv_de',
    name: 'XXV Corps',
    defaultArmyGroup: 'ag_b',
    army: '7th_de',
    commanderId: 'ob_west_hq',
    commanderName: 'Gen. Wilhelm Fahrmbacher',
    defaultPosture: 'hold',
    arrivalTurn: 1,
  },
  {
    id: 'corps_lxxxix_de',
    insigniaId: 'corps_lxxxix_de',
    name: 'LXXXIX Corps',
    defaultArmyGroup: 'ag_b',
    army: '15th_de',
    commanderId: 'model',
    commanderName: 'Gen. Werner von und zu Gilsa',
    defaultPosture: 'hold',
    arrivalTurn: 1,
  },
  {
    id: 'corps_iss_pz',
    insigniaId: 'corps_iss_pz',
    name: 'I SS Panzer Corps',
    defaultArmyGroup: 'ag_b',
    army: 'ob_west_res_de',
    commanderId: 'von_rundstedt',
    commanderName: 'OB West Armored Corps HQ',
    defaultPosture: 'standard',
    arrivalTurn: 1,
  },
  {
    id: 'corps_xlvii_pz',
    insigniaId: 'corps_xlvii_pz',
    name: 'XLVII Panzer Corps',
    defaultArmyGroup: 'ag_b',
    army: 'ob_west_res_de',
    commanderId: 'von_rundstedt',
    commanderName: 'Gen. Hans Freiherr von Funck',
    defaultPosture: 'standard',
    arrivalTurn: 1,
  },
  {
    id: 'corps_iiss_pz',
    insigniaId: 'corps_iiss_pz',
    name: 'II SS Panzer Corps',
    defaultArmyGroup: 'ag_b',
    army: 'ob_west_res_de',
    commanderId: 'model',
    commanderName: 'OB West Reserve Panzer HQ',
    defaultPosture: 'standard',
    arrivalTurn: 1,
  },
  {
    id: 'corps_lxii_de',
    insigniaId: 'corps_lxii_de',
    name: 'LXII Corps',
    defaultArmyGroup: 'ag_g',
    army: '19th_de',
    commanderId: 'ob_west_hq',
    commanderName: 'Gen. Ferdinand Neuling',
    defaultPosture: 'hold',
    arrivalTurn: 1,
  },
  {
    id: 'corps_iv_lw',
    insigniaId: 'corps_iv_lw',
    name: 'IV Luftwaffe Field Corps',
    defaultArmyGroup: 'ag_g',
    army: '1st_de',
    commanderId: 'ob_west_hq',
    commanderName: 'Gen. Erich Petersen',
    defaultPosture: 'hold',
    arrivalTurn: 1,
  },
  {
    id: 'corps_1fj_de',
    insigniaId: 'corps_1fj_de',
    name: '1st Fallschirmjager Corps',
    defaultArmyGroup: 'ag_b',
    army: '15th_de',
    commanderId: 'model',
    commanderName: 'Gen. Kurt Student',
    defaultPosture: 'hold',
    arrivalTurn: 12,
  },
  {
    id: 'corps_lxxxi_de',
    insigniaId: 'corps_lxxxi_de',
    name: 'LXXXI Corps',
    defaultArmyGroup: 'ag_b',
    army: '7th_de',
    commanderId: 'model',
    commanderName: 'Gen. Friedrich Kochling',
    defaultPosture: 'hold',
    arrivalTurn: 14,
  },
  {
    id: 'corps_lviii_pz',
    insigniaId: 'corps_lviii_pz',
    name: 'LVIII Panzer Corps',
    defaultArmyGroup: 'ag_5pz',
    army: '5th_pz_de',
    commanderId: 'ob_west_hq',
    commanderName: 'Gen. Walter Kruger',
    defaultPosture: 'standard',
    arrivalTurn: 24,
  },
] as const;

export const AXIS_NAMED_DIVISION_ROSTER: readonly AxisDivisionRosterEntry[] = [
  // LXXXIV Corps (Normandy coast / Cotentin)
  {
    id: 'div_352_inf_de',
    insigniaId: 'div_352_inf_de',
    name: '352nd Infantry Div',
    defaultCorpsId: 'corps_lxxxiv_de',
    type: 'infantry',
    attackBase: 10,
    defenseBase: 13,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_716_stat_de',
    insigniaId: 'div_716_stat_de',
    name: '716th Static Inf Div',
    defaultCorpsId: 'corps_lxxxiv_de',
    type: 'static',
    attackBase: 6,
    defenseBase: 11,
    moveBase: 2,
    experience: 1,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  {
    id: 'div_91_air_de',
    insigniaId: 'div_91_air_de',
    name: '91st Air Landing Div',
    defaultCorpsId: 'corps_lxxxiv_de',
    type: 'infantry',
    attackBase: 10,
    defenseBase: 12,
    moveBase: 3,
    experience: 3,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  // XV Army Static Corps (Pas-de-Calais)
  {
    id: 'div_47_inf_de',
    insigniaId: 'div_47_inf_de',
    name: '47th Infantry Div',
    defaultCorpsId: 'corps_xv_static',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  {
    id: 'div_331_inf_de',
    insigniaId: 'div_331_inf_de',
    name: '331st Infantry Div',
    defaultCorpsId: 'corps_xv_static',
    type: 'infantry',
    attackBase: 9,
    defenseBase: 12,
    moveBase: 3,
    experience: 2,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_344_inf_de',
    insigniaId: 'div_344_inf_de',
    name: '344th Infantry Div',
    defaultCorpsId: 'corps_xv_static',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  // XXV Corps (Brittany)
  {
    id: 'div_265_inf_de',
    insigniaId: 'div_265_inf_de',
    name: '265th Infantry Div',
    defaultCorpsId: 'corps_xxv_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  {
    id: 'div_266_inf_de',
    insigniaId: 'div_266_inf_de',
    name: '266th Infantry Div',
    defaultCorpsId: 'corps_xxv_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 1,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  {
    id: 'div_343_inf_de',
    insigniaId: 'div_343_inf_de',
    name: '343rd Infantry Div',
    defaultCorpsId: 'corps_xxv_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  // LXXXIX Corps (Flanders / Antwerp / Scheldt)
  {
    id: 'div_712_inf_de',
    insigniaId: 'div_712_inf_de',
    name: '712th Infantry Div',
    defaultCorpsId: 'corps_lxxxix_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 12,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  {
    id: 'div_70_inf_de',
    insigniaId: 'div_70_inf_de',
    name: '70th Infantry Div',
    defaultCorpsId: 'corps_lxxxix_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 12,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  // I SS Panzer Corps (Paris / Seine mobile reserve)
  {
    id: 'div_1ss_pz_de',
    insigniaId: 'div_1ss_pz_de',
    name: '1st SS Panzer "LSSAH"',
    defaultCorpsId: 'corps_iss_pz',
    type: 'ss_panzer',
    attackBase: 18,
    defenseBase: 15,
    moveBase: 5,
    experience: 5,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  {
    id: 'div_12ss_pz_de',
    insigniaId: 'div_12ss_pz_de',
    name: '12th SS Panzer',
    defaultCorpsId: 'corps_iss_pz',
    type: 'ss_panzer',
    attackBase: 16,
    defenseBase: 14,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  {
    id: 'div_17ss_pzg_de',
    insigniaId: 'div_17ss_pzg_de',
    name: '17th SS Panzergrenadier',
    defaultCorpsId: 'corps_iss_pz',
    type: 'mechanized',
    attackBase: 13,
    defenseBase: 13,
    moveBase: 4,
    experience: 3,
    fuelNeed: 3,
    arrivalTurn: 1,
  },
  // XLVII Panzer Corps (Central mobile reserve)
  {
    id: 'div_2_pz_de',
    insigniaId: 'div_2_pz_de',
    name: '2nd Panzer Div',
    defaultCorpsId: 'corps_xlvii_pz',
    type: 'armored',
    attackBase: 16,
    defenseBase: 13,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  {
    id: 'div_116_pz_de',
    insigniaId: 'div_116_pz_de',
    name: '116th Panzer Div',
    defaultCorpsId: 'corps_xlvii_pz',
    type: 'armored',
    attackBase: 15,
    defenseBase: 13,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  {
    id: 'div_lehr_pz_de',
    insigniaId: 'div_lehr_pz_de',
    name: 'Panzer Lehr Div',
    defaultCorpsId: 'corps_xlvii_pz',
    type: 'armored',
    attackBase: 17,
    defenseBase: 14,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  // II SS Panzer Corps (Belgium / Ardennes rail reserve)
  {
    id: 'div_9ss_pz_de',
    insigniaId: 'div_9ss_pz_de',
    name: '9th SS Panzer "Hohenstaufen"',
    defaultCorpsId: 'corps_iiss_pz',
    type: 'ss_panzer',
    attackBase: 16,
    defenseBase: 14,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  {
    id: 'div_10ss_pz_de',
    insigniaId: 'div_10ss_pz_de',
    name: '10th SS Panzer "Frundsberg"',
    defaultCorpsId: 'corps_iiss_pz',
    type: 'ss_panzer',
    attackBase: 16,
    defenseBase: 14,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  // LXII Corps (Marseille / Toulon coast)
  {
    id: 'div_242_inf_de',
    insigniaId: 'div_242_inf_de',
    name: '242nd Infantry Div',
    defaultCorpsId: 'corps_lxii_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  {
    id: 'div_244_inf_de',
    insigniaId: 'div_244_inf_de',
    name: '244th Infantry Div',
    defaultCorpsId: 'corps_lxii_de',
    type: 'static',
    attackBase: 7,
    defenseBase: 11,
    moveBase: 2,
    experience: 2,
    fuelNeed: 1,
    arrivalTurn: 1,
  },
  // IV Luftwaffe Field Corps (Bordeaux / SW France)
  {
    id: 'div_159_inf_de',
    insigniaId: 'div_159_inf_de',
    name: '159th Infantry Div',
    defaultCorpsId: 'corps_iv_lw',
    type: 'infantry',
    attackBase: 8,
    defenseBase: 11,
    moveBase: 3,
    experience: 2,
    fuelNeed: 2,
    arrivalTurn: 1,
  },
  {
    id: 'div_11_pz_de',
    insigniaId: 'div_11_pz_de',
    name: '11th Panzer Div',
    defaultCorpsId: 'corps_iv_lw',
    type: 'armored',
    attackBase: 15,
    defenseBase: 13,
    moveBase: 5,
    experience: 4,
    fuelNeed: 4,
    arrivalTurn: 1,
  },
  // Turn 24 Winter Counterstroke (attaches to II SS Panzer Corps under 6th Panzer Army)
  {
    id: 'div_2ss_pz_de',
    insigniaId: 'div_2ss_pz_de',
    name: '2nd SS Panzer "Das Reich"',
    defaultCorpsId: 'corps_iiss_pz',
    type: 'ss_panzer',
    attackBase: 17,
    defenseBase: 15,
    moveBase: 5,
    experience: 5,
    fuelNeed: 4,
    arrivalTurn: 24,
  },
] as const;

const AXIS_CORPS_BY_ID: Readonly<Record<string, AxisCorpsRosterEntry>> = Object.fromEntries(
  AXIS_CORPS_ROSTER.map((entry) => [entry.id, entry]),
);

const AXIS_DIV_BY_ID: Readonly<Record<string, AxisDivisionRosterEntry>> = Object.fromEntries(
  AXIS_NAMED_DIVISION_ROSTER.map((entry) => [entry.id, entry]),
);

function makeAxisNamedDivision(
  divId: string,
  corpsId: string,
  col: number,
  row: number,
  strength = 100,
): Division {
  const spec = AXIS_DIV_BY_ID[divId];
  if (spec === undefined) {
    throw new Error(`Unknown Axis named division ID: ${divId}`);
  }
  return {
    id: spec.id,
    name: spec.name,
    corpsId,
    insigniaId: spec.insigniaId,
    side: 'axis',
    type: spec.type,
    nationality: 'DE',
    col,
    row,
    strength,
    maxStrength: 100,
    experience: spec.experience,
    fatigue: 0,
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

export function createAxisTemplateDivision(
  templateId: AxisTemplateId,
  id: string,
  name: string,
  corpsId: string,
  col: number,
  row: number,
  experience?: ExperienceTier,
): Division {
  const tpl = AXIS_DIVISION_TEMPLATES[templateId];
  return {
    id,
    name,
    corpsId,
    insigniaId: tpl.insigniaId,
    side: 'axis',
    type: tpl.type,
    nationality: 'DE',
    col,
    row,
    strength: 100,
    maxStrength: 100,
    experience: experience ?? tpl.defaultExperience,
    fatigue: 0,
    attackBase: tpl.attackBase,
    defenseBase: tpl.defenseBase,
    moveBase: tpl.moveBase,
    fuelNeed: tpl.fuelNeed,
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

function makeAxisCorps(
  corpsId: string,
  col: number,
  row: number,
  divisions: Division[],
  armyGroupOverride?: AxisArmyGroupId,
): Corps {
  const spec = AXIS_CORPS_BY_ID[corpsId];
  if (spec === undefined) {
    throw new Error(`Unknown Axis corps ID: ${corpsId}`);
  }
  return {
    id: spec.id,
    name: spec.name,
    side: 'axis',
    armyGroup: armyGroupOverride ?? spec.defaultArmyGroup,
    army: spec.army,
    commanderId: spec.commanderId,
    commanderName: spec.commanderName,
    nationality: 'DE',
    insigniaId: spec.insigniaId,
    col,
    row,
    commandRadius: DEFAULT_CORPS_COMMAND_RADIUS,
    divisions,
    posture: spec.defaultPosture,
    fuelPriority: 'normal',
    supplyStatus: 'supplied',
    attachedAirWings: 0,
    standingOrder: 'manual',
    revealedToPlayer: false,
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

interface AxisCorpsPlacement {
  readonly corpsId: string;
  readonly hq: HexCoord;
  readonly divs: readonly { readonly divId: string; readonly coord: HexCoord }[];
}

// Baseline (Normandy) Turn 1 Axis placements — 9 Corps, 23 Divisions
const BASELINE_AXIS_TURN1_PLACEMENTS: readonly AxisCorpsPlacement[] = [
  {
    corpsId: 'corps_lxxxiv_de',
    hq: { col: 8, row: 14 },
    divs: [
      { divId: 'div_91_air_de', coord: { col: 7, row: 11 } },
      { divId: 'div_352_inf_de', coord: { col: 8, row: 14 } },
      { divId: 'div_716_stat_de', coord: { col: 9, row: 14 } },
    ],
  },
  {
    corpsId: 'corps_xv_static',
    hq: { col: 14, row: 9 },
    divs: [
      { divId: 'div_47_inf_de', coord: { col: 13, row: 8 } },
      { divId: 'div_331_inf_de', coord: { col: 14, row: 8 } },
      { divId: 'div_344_inf_de', coord: { col: 15, row: 8 } },
    ],
  },
  {
    corpsId: 'corps_xxv_de',
    hq: { col: 4, row: 17 },
    divs: [
      { divId: 'div_265_inf_de', coord: { col: 2, row: 16 } },
      { divId: 'div_266_inf_de', coord: { col: 4, row: 19 } },
      { divId: 'div_343_inf_de', coord: { col: 5, row: 17 } },
    ],
  },
  {
    corpsId: 'corps_lxxxix_de',
    hq: { col: 19, row: 8 },
    divs: [
      { divId: 'div_712_inf_de', coord: { col: 18, row: 7 } },
      { divId: 'div_70_inf_de', coord: { col: 18, row: 8 } },
    ],
  },
  {
    corpsId: 'corps_iss_pz',
    hq: { col: 13, row: 15 },
    divs: [
      { divId: 'div_1ss_pz_de', coord: { col: 12, row: 14 } },
      { divId: 'div_12ss_pz_de', coord: { col: 11, row: 14 } },
      { divId: 'div_17ss_pzg_de', coord: { col: 13, row: 15 } },
    ],
  },
  {
    corpsId: 'corps_xlvii_pz',
    hq: { col: 16, row: 13 },
    divs: [
      { divId: 'div_2_pz_de', coord: { col: 15, row: 12 } },
      { divId: 'div_116_pz_de', coord: { col: 16, row: 12 } },
      { divId: 'div_lehr_pz_de', coord: { col: 14, row: 13 } },
    ],
  },
  {
    corpsId: 'corps_iiss_pz',
    hq: { col: 20, row: 11 },
    divs: [
      { divId: 'div_9ss_pz_de', coord: { col: 19, row: 10 } },
      { divId: 'div_10ss_pz_de', coord: { col: 21, row: 11 } },
    ],
  },
  {
    corpsId: 'corps_lxii_de',
    hq: { col: 19, row: 31 },
    divs: [
      { divId: 'div_242_inf_de', coord: { col: 19, row: 32 } },
      { divId: 'div_244_inf_de', coord: { col: 20, row: 33 } },
    ],
  },
  {
    corpsId: 'corps_iv_lw',
    hq: { col: 8, row: 27 },
    divs: [
      { divId: 'div_159_inf_de', coord: { col: 7, row: 26 } },
      { divId: 'div_11_pz_de', coord: { col: 9, row: 27 } },
    ],
  },
] as const;

const INTACT_NORMANDY_LXXXIV: AxisCorpsPlacement = {
  corpsId: 'corps_lxxxiv_de',
  hq: { col: 8, row: 13 },
  divs: [
    { divId: 'div_91_air_de', coord: { col: 7, row: 11 } },
    { divId: 'div_352_inf_de', coord: { col: 8, row: 12 } },
    { divId: 'div_716_stat_de', coord: { col: 9, row: 13 } },
  ],
};

// Clean per-landingSite overrides preventing all Allied/Axis Turn 1 collisions
const AXIS_TURN1_SITE_OVERRIDES: Readonly<
  Record<LandingSite, Readonly<Record<string, AxisCorpsPlacement>>>
> = {
  normandy: {},
  pas_de_calais: {
    corps_lxxxiv_de: INTACT_NORMANDY_LXXXIV,
    corps_xv_static: {
      corpsId: 'corps_xv_static',
      hq: { col: 14, row: 10 },
      divs: [
        { divId: 'div_47_inf_de', coord: { col: 13, row: 10 } },
        { divId: 'div_331_inf_de', coord: { col: 14, row: 9 } },
        { divId: 'div_344_inf_de', coord: { col: 15, row: 9 } },
      ],
    },
    corps_iiss_pz: {
      corpsId: 'corps_iiss_pz',
      hq: { col: 16, row: 9 },
      divs: [
        { divId: 'div_9ss_pz_de', coord: { col: 16, row: 8 } },
        { divId: 'div_10ss_pz_de', coord: { col: 16, row: 9 } },
      ],
    },
  },
  brittany: {
    corps_lxxxiv_de: INTACT_NORMANDY_LXXXIV,
    corps_xxv_de: {
      corpsId: 'corps_xxv_de',
      hq: { col: 5, row: 17 },
      divs: [
        { divId: 'div_265_inf_de', coord: { col: 2, row: 16 } },
        { divId: 'div_266_inf_de', coord: { col: 5, row: 18 } },
        { divId: 'div_343_inf_de', coord: { col: 6, row: 19 } },
      ],
    },
  },
  flanders: {
    corps_lxxxiv_de: INTACT_NORMANDY_LXXXIV,
    corps_xv_static: {
      corpsId: 'corps_xv_static',
      hq: { col: 14, row: 9 },
      divs: [
        { divId: 'div_47_inf_de', coord: { col: 13, row: 8 } },
        { divId: 'div_331_inf_de', coord: { col: 14, row: 8 } },
        { divId: 'div_344_inf_de', coord: { col: 14, row: 9 } },
      ],
    },
  },
} as const;

export function buildAxisTurn1Corps(site: LandingSite): Corps[] {
  const overrides = AXIS_TURN1_SITE_OVERRIDES[site];
  return BASELINE_AXIS_TURN1_PLACEMENTS.map((baseEntry) => {
    const entry = overrides[baseEntry.corpsId] ?? baseEntry;
    return makeAxisCorps(
      entry.corpsId,
      entry.hq.col,
      entry.hq.row,
      entry.divs.map((d) => makeAxisNamedDivision(d.divId, entry.corpsId, d.coord.col, d.coord.row)),
    );
  });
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

function buildCanonicalAxisReinforcementWaves(): ReinforcementWave[] {
  return [
    {
      id: 'axis_t12_1fj_westwall',
      turn: 12,
      side: 'axis',
      condition: 'always',
      spawnAnchor: { col: 22, row: 7 },
      corps: [
        makeAxisCorps('corps_1fj_de', 22, 7, [
          createAxisTemplateDivision(
            'div_fj_template',
            'div_3_fj_de',
            '3rd Fallschirmjager Div',
            'corps_1fj_de',
            21,
            6,
            3,
          ),
          createAxisTemplateDivision(
            'div_fj_template',
            'div_5_fj_de',
            '5th Fallschirmjager Div',
            'corps_1fj_de',
            22,
            7,
            3,
          ),
        ]),
      ],
    },
    {
      id: 'axis_t14_lxxxi_westwall_rebuild',
      turn: 14,
      side: 'axis',
      condition: 'always',
      spawnAnchor: { col: 23, row: 11 },
      corps: [
        makeAxisCorps('corps_lxxxi_de', 23, 11, [
          createAxisTemplateDivision(
            'div_vg_template',
            'div_12_vg_de',
            '12th Volksgrenadier Div',
            'corps_lxxxi_de',
            22,
            11,
            2,
          ),
          createAxisTemplateDivision(
            'div_vg_template',
            'div_246_vg_de',
            '246th Volksgrenadier Div',
            'corps_lxxxi_de',
            23,
            11,
            1,
          ),
          createAxisTemplateDivision(
            'div_vg_template',
            'div_272_vg_de',
            '272nd Volksgrenadier Div',
            'corps_lxxxi_de',
            22,
            12,
            1,
          ),
        ]),
      ],
    },
    {
      id: 'axis_t24_winter_counterstroke',
      turn: 24,
      side: 'axis',
      condition: 'always',
      spawnAnchor: { col: 24, row: 13 },
      corps: [
        makeAxisCorps(
          'corps_lviii_pz',
          24,
          13,
          [
            createAxisTemplateDivision(
              'div_vg_template',
              'div_26_vg_de',
              '26th Volksgrenadier Div',
              'corps_lviii_pz',
              23,
              13,
              2,
            ),
            createAxisTemplateDivision(
              'div_vg_template',
              'div_560_vg_de',
              '560th Volksgrenadier Div',
              'corps_lviii_pz',
              23,
              14,
              2,
            ),
            createAxisTemplateDivision(
              'div_fj_template',
              'div_6_fj_de',
              '6th Fallschirmjager Div',
              'corps_lviii_pz',
              24,
              13,
              3,
            ),
          ],
          'ag_5pz',
        ),
      ],
      reassignCorpsArmyGroup: [
        { corpsId: 'corps_iss_pz', armyGroup: 'ag_6pz' },
        { corpsId: 'corps_iiss_pz', armyGroup: 'ag_6pz' },
      ],
      attachDivisions: [
        {
          targetCorpsId: 'corps_iiss_pz',
          division: makeAxisNamedDivision('div_2ss_pz_de', 'corps_iiss_pz', 24, 12, 100),
        },
      ],
      reconstituteDivisions: [
        {
          divisionId: 'div_9ss_pz_de',
          targetCorpsId: 'corps_iiss_pz',
          minStrength: 85,
        },
        {
          divisionId: 'div_1ss_pz_de',
          targetCorpsId: 'corps_iss_pz',
          minStrength: 60,
          strengthBoost: 35,
          fatigueReduction: 30,
        },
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

deepFreeze(AXIS_THEATER_AND_ARMY_GROUPS);
deepFreeze(AXIS_TEMPLATE_IDS);
deepFreeze(AXIS_DIVISION_TEMPLATES);
deepFreeze(AXIS_CORPS_ROSTER);
deepFreeze(AXIS_NAMED_DIVISION_ROSTER);

const CANONICAL_AXIS_WAVES: readonly ReinforcementWave[] = deepFreeze(
  buildCanonicalAxisReinforcementWaves(),
);

export const AXIS_REINFORCEMENT_WAVES: readonly ReinforcementWave[] = CANONICAL_AXIS_WAVES;

export function buildAxisReinforcementWaves(): ReinforcementWave[] {
  return CANONICAL_AXIS_WAVES.map(cloneWave);
}

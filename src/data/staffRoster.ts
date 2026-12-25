// Layer 2 — Declarative SHAEF General Staff Roster (6 Slots x 2 Officers), Portrait Registry & Modifiers.
// Imports ONLY from ../engine/types.ts (strict zero-cycle Layer 2 DAG, DOM-free & deterministic).

import type {
  CommanderPortraitId,
  DispatchId,
  StaffModifierBundle,
  StaffOfficerDef,
  StaffOptionId,
  StaffSelection,
  StaffSlotKey,
} from '../engine/types.ts';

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

export const STAFF_SWAP_QUARTER_TURNS = 12 as const;
export const STAFF_SWAP_WASHINGTON_TRUST_COST = 15 as const;

export const STAFF_SLOTS: readonly StaffSlotKey[] = deepFreeze([
  'cos',
  'g1_personnel',
  'g2_intel',
  'g3_ops',
  'g4_logistics',
  'g5_civilAffairs',
] as const);

export const STAFF_ROSTER: readonly StaffOfficerDef[] = deepFreeze([
  // Chief of Staff (CoS)
  {
    id: 'cos_bedell_smith',
    slot: 'cos',
    option: 'A',
    name: 'Walter Bedell Smith',
    roleTitle: 'Chief of Staff (SHAEF)',
    portraitId: 'bedell_smith',
    historicalDefault: true,
    buffSummary:
      'Stronger initial coalition goodwill across all commands; -20% division transfer fatigue; zero HQ friction drift on Commander Flight turns.',
    nerfSummary: '-5% Assault attack bonus.',
    modifiers: {
      startingTrustDelta: 5,
      transferFatigueMult: 0.8,
      unvisitedCommanderTrustDrift: 0,
      assaultAttackMod: -0.05,
    },
  },
  {
    id: 'cos_hard_charging',
    slot: 'cos',
    option: 'B',
    name: 'Hard-Charging Chief',
    roleTitle: 'Chief of Staff (Aggressive)',
    portraitId: 'eisenhower',
    historicalDefault: false,
    buffSummary: '+10% Assault attack bonus across US Corps.',
    nerfSummary:
      "Montgomery's patience erodes sharply when starved; unvisited commanders chafe on Commander Flight turns.",
    modifiers: {
      usAssaultAttackMod: 0.1,
      montyStarvedDecayMult: 2.0,
      unvisitedCommanderTrustDrift: -2,
    },
  },
  // G-1 Personnel
  {
    id: 'g1_balanced',
    slot: 'g1_personnel',
    option: 'A',
    name: 'Balanced Replacement Pool',
    roleTitle: 'G-1 Personnel',
    portraitId: 'bedell_smith',
    historicalDefault: true,
    buffSummary: '+10% weekly Replacement Points; Refit restores +10 extra Fatigue.',
    nerfSummary: '-5% max attack bonus on newly reinforced units.',
    modifiers: {
      rpMult: 1.1,
      refitBonusFatigue: 10,
      newlyReinforcedAttackMod: -0.05,
    },
  },
  {
    id: 'g1_veteran',
    slot: 'g1_personnel',
    option: 'B',
    name: 'Veteran Preservationist',
    roleTitle: 'G-1 Personnel (Cadre)',
    portraitId: 'marshall',
    historicalDefault: false,
    buffSummary: 'Destroyed/depleted divisions retain +1 Experience tier on rebuild (capped 1..5).',
    nerfSummary: '-15% weekly Replacement Points.',
    modifiers: {
      rebuildExpBonus: 1,
      rpMult: 0.85,
    },
  },
  // G-2 Intelligence (Kenneth Strong is strictly g2_intel === 'g2_strong')
  {
    id: 'g2_strong',
    slot: 'g2_intel',
    option: 'A',
    name: 'Kenneth Strong (Conservative)',
    roleTitle: 'G-2 Intelligence',
    portraitId: 'k_strong',
    historicalDefault: true,
    buffSummary:
      '+1 Recon reveal range around supplied Corps; flags enemy Panzer buildup 1 turn earlier.',
    nerfSummary: '-10% Strategic Air Mission efficiency.',
    modifiers: {
      reconRangeBonus: 1,
      panzerWarningTurnsEarlier: 1,
      strategicMissionMult: 0.9,
    },
  },
  {
    id: 'g2_ultra',
    slot: 'g2_intel',
    option: 'B',
    name: 'Ultra / Aggressive Exploiter',
    roleTitle: 'G-2 Intelligence (Ultra)',
    portraitId: 'k_strong',
    historicalDefault: false,
    buffSummary: 'Reveals hidden enemy supply status; +10% attack vs weakened or unsupplied Corps.',
    nerfSummary:
      '15% deterministic chance of false-positive strength alert on masked enemy Corps.',
    modifiers: {
      revealEnemySupply: true,
      attackVsWeakenedMod: 0.1,
      falseAlertChance: 0.15,
    },
  },
  // G-3 Operations
  {
    id: 'g3_bull',
    slot: 'g3_ops',
    option: 'A',
    name: 'Harold Bull (Broad Front)',
    roleTitle: 'G-3 Operations',
    portraitId: 'h_bull',
    historicalDefault: true,
    buffSummary: '-10% fuel penalty when operating multiple Army Groups simultaneously.',
    nerfSummary: '-10% breakthrough bonus for Armored Corps.',
    modifiers: {
      multiAgFuelMult: 0.9,
      armoredBreakthroughMod: -0.1,
    },
  },
  {
    id: 'g3_spearhead',
    slot: 'g3_ops',
    option: 'B',
    name: 'Spearhead Planner',
    roleTitle: 'G-3 Operations (Mobile Thrust)',
    portraitId: 'patton',
    historicalDefault: false,
    buffSummary:
      '+15% Armored/Mechanized attack; +1 bonus advance hex on decisive breakthroughs.',
    nerfSummary: '+15% fuel consumption on Assault posture.',
    modifiers: {
      armorAttackMod: 0.15,
      decisiveBreakthroughBonusHex: 1,
      assaultFuelMult: 1.15,
    },
  },
  // G-4 Logistics
  {
    id: 'g4_lee',
    slot: 'g4_logistics',
    option: 'A',
    name: 'John C. H. Lee (Red Ball Push)',
    roleTitle: 'G-4 Logistics (COM-Z)',
    portraitId: 'jch_lee',
    historicalDefault: true,
    buffSummary: '+15% overland road supply trace range.',
    nerfSummary: '-10% weekly Replacement Points (trucks prioritize fuel over replacements).',
    modifiers: {
      roadSupplyRangeMult: 1.15,
      rpMult: 0.9,
    },
  },
  {
    id: 'g4_port_first',
    slot: 'g4_logistics',
    option: 'B',
    name: 'Port-First Planner',
    roleTitle: 'G-4 Logistics (Maritime)',
    portraitId: 'ramsay',
    historicalDefault: false,
    buffSummary: '+25% port supply capacity once Antwerp / Channel ports open.',
    nerfSummary: '-10% starting fuel pool until Antwerp port is cleared and active.',
    modifiers: {
      portCapacityMult: 1.25,
      preAntwerpFuelMult: 0.9,
    },
  },
  // G-5 Civil Affairs
  {
    id: 'g5_grasett',
    slot: 'g5_civilAffairs',
    option: 'A',
    name: 'Coalition Diplomat (A. E. Grasett)',
    roleTitle: 'G-5 Civil Affairs',
    portraitId: 'grasett',
    historicalDefault: true,
    buffSummary:
      '+50% faster liberated rail repair; strengthens coalition standing upon liberating Paris or Brussels.',
    nerfSummary: '-5% fuel reserve (civilian relief trucks).',
    modifiers: {
      railRepairMult: 1.5,
      liberationTrustBonus: 5,
      fuelReserveMult: 0.95,
    },
  },
  {
    id: 'g5_total_war',
    slot: 'g5_civilAffairs',
    option: 'B',
    name: 'Total War Administrator',
    roleTitle: 'G-5 Civil Affairs (Throughput)',
    portraitId: 'eisenhower',
    historicalDefault: false,
    buffSummary: '+10% port and rail throughput in rear areas.',
    nerfSummary:
      "Lower liberated-zone stability (-10); heavy urban attrition strains Washington's confidence.",
    modifiers: {
      rearThroughputMult: 1.1,
      stabilityPenalty: -10,
      urbanAttritionTrustHit: -10,
    },
  },
] as const);

// All 33 Commander Portrait IDs matching docs/00 Sec 2 (5 Allied 3x2 sheets + 1 Axis 3x1 strip)
export const COMMANDER_PORTRAIT_IDS: readonly CommanderPortraitId[] = deepFreeze([
  // Sheet 1
  'eisenhower',
  'bradley',
  'patton',
  'montgomery',
  'marshall',
  'bedell_smith',
  // Sheet 2
  'devers',
  'harris',
  'spaatz',
  'de_gaulle',
  'jch_lee',
  'k_strong',
  // Sheet 3
  'h_bull',
  'ramsay',
  'tedder',
  'gerow',
  'collins',
  'horrocks',
  // Sheet 4
  'hodges',
  'dempsey',
  'crerar',
  'simpson',
  'patch',
  'de_lattre',
  // Sheet 5
  'leigh_mallory',
  'grasett',
  'brereton',
  'doolittle',
  'vandenberg',
  'coningham',
  // Axis Strip
  'von_rundstedt',
  'model',
  'ob_west_hq',
] as const);

// All 14 Reactive Teleprinter Dispatch sender portraits (docs/03 Sec 3)
export const DISPATCH_SENDER_PORTRAITS: Readonly<Record<DispatchId, CommanderPortraitId>> =
  deepFreeze({
    monty_fuel_low: 'montgomery',
    patton_fuel_low: 'patton',
    bradley_transfer: 'bradley',
    air_barons_protest: 'harris',
    washington_slow: 'marshall',
    de_gaulle_paris: 'de_gaulle',
    shell_ration: 'jch_lee',
    winter_alert: 'jch_lee',
    infantry_shortage: 'bedell_smith',
    mulberry_storm: 'ramsay',
    ultra_panzer_buildup: 'k_strong',
    bodenplatte_strike: 'leigh_mallory',
    westwall_alert: 'k_strong',
    final_push_berlin: 'marshall',
  } as const);

export function getStaffOptionsForSlot(slot: StaffSlotKey): readonly StaffOfficerDef[] {
  return STAFF_ROSTER.filter((officer) => officer.slot === slot);
}

export function getStaffOfficer(slot: StaffSlotKey, id: StaffOptionId): StaffOfficerDef | undefined {
  return STAFF_ROSTER.find((officer) => officer.slot === slot && officer.id === id);
}

export function isValidStaffSelection(selection: unknown): selection is StaffSelection {
  if (typeof selection !== 'object' || selection === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(selection);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  const candidate = selection as Record<string, unknown>;
  if (
    Object.keys(candidate).length !== STAFF_SLOTS.length ||
    Object.getOwnPropertyNames(candidate).length !== STAFF_SLOTS.length ||
    Object.getOwnPropertySymbols(candidate).length !== 0
  ) {
    return false;
  }
  for (const slot of STAFF_SLOTS) {
    if (!Object.prototype.propertyIsEnumerable.call(candidate, slot)) {
      return false;
    }
    const chosenId = candidate[slot];
    if (typeof chosenId !== 'string') {
      return false;
    }
    const match = STAFF_ROSTER.find((officer) => officer.slot === slot && officer.id === chosenId);
    if (match === undefined) {
      return false;
    }
  }
  return true;
}

function roundDecimal(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function resolveStaffModifiers(staff: StaffSelection): Required<StaffModifierBundle> {
  if (!isValidStaffSelection(staff)) {
    throw new Error('Invalid StaffSelection: every slot must map to a valid slot-specific officer ID');
  }

  let startingTrustDelta = 0;
  let transferFatigueMult = 1;
  let unvisitedCommanderTrustDrift = 0;
  let assaultAttackMod = 0;
  let usAssaultAttackMod = 0;
  let montyStarvedDecayMult = 1;
  let rpMult = 1;
  let refitBonusFatigue = 0;
  let newlyReinforcedAttackMod = 0;
  let rebuildExpBonus = 0;
  let reconRangeBonus = 0;
  let panzerWarningTurnsEarlier = 0;
  let strategicMissionMult = 1;
  let revealEnemySupply = false;
  let attackVsWeakenedMod = 0;
  let falseAlertChance = 0;
  let multiAgFuelMult = 1;
  let armoredBreakthroughMod = 0;
  let armorAttackMod = 0;
  let decisiveBreakthroughBonusHex = 0;
  let assaultFuelMult = 1;
  let roadSupplyRangeMult = 1;
  let portCapacityMult = 1;
  let preAntwerpFuelMult = 1;
  let railRepairMult = 1;
  let liberationTrustBonus = 0;
  let fuelReserveMult = 1;
  let rearThroughputMult = 1;
  let stabilityPenalty = 0;
  let urbanAttritionTrustHit = 0;

  for (const slot of STAFF_SLOTS) {
    const officer = getStaffOfficer(slot, staff[slot]);
    if (officer === undefined) {
      throw new Error(`Missing staff officer for slot '${slot}': '${staff[slot]}'`);
    }
    const m = officer.modifiers;

    if (m.startingTrustDelta !== undefined) startingTrustDelta += m.startingTrustDelta;
    if (m.transferFatigueMult !== undefined) transferFatigueMult *= m.transferFatigueMult;
    if (m.unvisitedCommanderTrustDrift !== undefined) {
      unvisitedCommanderTrustDrift += m.unvisitedCommanderTrustDrift;
    }
    if (m.assaultAttackMod !== undefined) assaultAttackMod += m.assaultAttackMod;
    if (m.usAssaultAttackMod !== undefined) usAssaultAttackMod += m.usAssaultAttackMod;
    if (m.montyStarvedDecayMult !== undefined) montyStarvedDecayMult *= m.montyStarvedDecayMult;
    if (m.rpMult !== undefined) rpMult *= m.rpMult;
    if (m.refitBonusFatigue !== undefined) refitBonusFatigue += m.refitBonusFatigue;
    if (m.newlyReinforcedAttackMod !== undefined) {
      newlyReinforcedAttackMod += m.newlyReinforcedAttackMod;
    }
    if (m.rebuildExpBonus !== undefined) rebuildExpBonus += m.rebuildExpBonus;
    if (m.reconRangeBonus !== undefined) reconRangeBonus += m.reconRangeBonus;
    if (m.panzerWarningTurnsEarlier !== undefined) {
      panzerWarningTurnsEarlier += m.panzerWarningTurnsEarlier;
    }
    if (m.strategicMissionMult !== undefined) strategicMissionMult *= m.strategicMissionMult;
    if (m.revealEnemySupply === true) revealEnemySupply = true;
    if (m.attackVsWeakenedMod !== undefined) attackVsWeakenedMod += m.attackVsWeakenedMod;
    if (m.falseAlertChance !== undefined) falseAlertChance += m.falseAlertChance;
    if (m.multiAgFuelMult !== undefined) multiAgFuelMult *= m.multiAgFuelMult;
    if (m.armoredBreakthroughMod !== undefined) armoredBreakthroughMod += m.armoredBreakthroughMod;
    if (m.armorAttackMod !== undefined) armorAttackMod += m.armorAttackMod;
    if (m.decisiveBreakthroughBonusHex !== undefined) {
      decisiveBreakthroughBonusHex += m.decisiveBreakthroughBonusHex;
    }
    if (m.assaultFuelMult !== undefined) assaultFuelMult *= m.assaultFuelMult;
    if (m.roadSupplyRangeMult !== undefined) roadSupplyRangeMult *= m.roadSupplyRangeMult;
    if (m.portCapacityMult !== undefined) portCapacityMult *= m.portCapacityMult;
    if (m.preAntwerpFuelMult !== undefined) preAntwerpFuelMult *= m.preAntwerpFuelMult;
    if (m.railRepairMult !== undefined) railRepairMult *= m.railRepairMult;
    if (m.liberationTrustBonus !== undefined) liberationTrustBonus += m.liberationTrustBonus;
    if (m.fuelReserveMult !== undefined) fuelReserveMult *= m.fuelReserveMult;
    if (m.rearThroughputMult !== undefined) rearThroughputMult *= m.rearThroughputMult;
    if (m.stabilityPenalty !== undefined) stabilityPenalty += m.stabilityPenalty;
    if (m.urbanAttritionTrustHit !== undefined) urbanAttritionTrustHit += m.urbanAttritionTrustHit;
  }

  return {
    startingTrustDelta,
    transferFatigueMult: roundDecimal(transferFatigueMult),
    unvisitedCommanderTrustDrift,
    assaultAttackMod: roundDecimal(assaultAttackMod),
    usAssaultAttackMod: roundDecimal(usAssaultAttackMod),
    montyStarvedDecayMult: roundDecimal(montyStarvedDecayMult),
    rpMult: roundDecimal(rpMult),
    refitBonusFatigue,
    newlyReinforcedAttackMod: roundDecimal(newlyReinforcedAttackMod),
    rebuildExpBonus,
    reconRangeBonus,
    panzerWarningTurnsEarlier,
    strategicMissionMult: roundDecimal(strategicMissionMult),
    revealEnemySupply,
    attackVsWeakenedMod: roundDecimal(attackVsWeakenedMod),
    falseAlertChance: roundDecimal(falseAlertChance),
    multiAgFuelMult: roundDecimal(multiAgFuelMult),
    armoredBreakthroughMod: roundDecimal(armoredBreakthroughMod),
    armorAttackMod: roundDecimal(armorAttackMod),
    decisiveBreakthroughBonusHex,
    assaultFuelMult: roundDecimal(assaultFuelMult),
    roadSupplyRangeMult: roundDecimal(roadSupplyRangeMult),
    portCapacityMult: roundDecimal(portCapacityMult),
    preAntwerpFuelMult: roundDecimal(preAntwerpFuelMult),
    railRepairMult: roundDecimal(railRepairMult),
    liberationTrustBonus,
    fuelReserveMult: roundDecimal(fuelReserveMult),
    rearThroughputMult: roundDecimal(rearThroughputMult),
    stabilityPenalty,
    urbanAttritionTrustHit,
  };
}

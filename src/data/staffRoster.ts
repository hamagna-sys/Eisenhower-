// Layer 2 — Declarative SHAEF Command Staff Roster (6 Fixed Historical Officers, Neutral Modifiers) & Portrait Registry.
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
  {
    id: 'cos_bedell_smith',
    slot: 'cos',
    option: 'A',
    name: 'Lt. Gen. Walter Bedell Smith',
    roleTitle: 'Chief of Staff (SHAEF)',
    portraitId: 'bedell_smith',
    historicalDefault: true,
    buffSummary:
      'Coordinates SHAEF staff sections, Allied Army Group directives, and coalition headquarters administration.',
    nerfSummary: '',
    modifiers: {},
  },
  {
    id: 'g1_balanced',
    slot: 'g1_personnel',
    option: 'A',
    name: 'Air Chief Marshal Sir Arthur Tedder',
    roleTitle: 'Deputy Supreme Commander (SHAEF)',
    portraitId: 'tedder',
    historicalDefault: true,
    buffSummary:
      'Deputy Supreme Allied Commander overseeing coalition coordination, air-ground integration, and theater manpower.',
    nerfSummary: '',
    modifiers: {},
  },
  {
    id: 'g2_strong',
    slot: 'g2_intel',
    option: 'A',
    name: 'Maj. Gen. Kenneth Strong',
    roleTitle: 'G-2 Intelligence (SHAEF)',
    portraitId: 'k_strong',
    historicalDefault: true,
    buffSummary:
      'Directs SHAEF military intelligence, Ultra assessments, and OB West order-of-battle reporting.',
    nerfSummary: '',
    modifiers: {},
  },
  {
    id: 'g3_bull',
    slot: 'g3_ops',
    option: 'A',
    name: 'Maj. Gen. Harold R. Bull',
    roleTitle: 'G-3 Operations (SHAEF)',
    portraitId: 'h_bull',
    historicalDefault: true,
    buffSummary:
      'Leads SHAEF operational planning, Overlord campaign phasing, and inter-Army Group directives.',
    nerfSummary: '',
    modifiers: {},
  },
  {
    id: 'g4_lee',
    slot: 'g4_logistics',
    option: 'A',
    name: 'Lt. Gen. John C. H. Lee',
    roleTitle: 'G-4 Logistics (COM-Z)',
    portraitId: 'jch_lee',
    historicalDefault: true,
    buffSummary:
      'Commands the Communications Zone (COM-Z), port throughput, and Red Ball Express supply lines.',
    nerfSummary: '',
    modifiers: {},
  },
  {
    id: 'g5_grasett',
    slot: 'g5_civilAffairs',
    option: 'A',
    name: 'Lt. Gen. A. E. Grasett',
    roleTitle: 'G-5 Civil Affairs (SHAEF)',
    portraitId: 'grasett',
    historicalDefault: true,
    buffSummary:
      'Oversees liberated-territory civil administration, civilian relief, and rear-area rail stabilization.',
    nerfSummary: '',
    modifiers: {},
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
    infantry_shortage: 'tedder',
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

const NEUTRAL_STAFF_MODIFIERS: Readonly<Required<StaffModifierBundle>> = deepFreeze({
  startingTrustDelta: 0,
  transferFatigueMult: 1,
  unvisitedCommanderTrustDrift: 0,
  assaultAttackMod: 0,
  usAssaultAttackMod: 0,
  montyStarvedDecayMult: 1,
  rpMult: 1,
  refitBonusFatigue: 0,
  newlyReinforcedAttackMod: 0,
  rebuildExpBonus: 0,
  reconRangeBonus: 0,
  panzerWarningTurnsEarlier: 0,
  strategicMissionMult: 1,
  revealEnemySupply: false,
  attackVsWeakenedMod: 0,
  falseAlertChance: 0,
  multiAgFuelMult: 1,
  armoredBreakthroughMod: 0,
  armorAttackMod: 0,
  decisiveBreakthroughBonusHex: 0,
  assaultFuelMult: 1,
  roadSupplyRangeMult: 1,
  portCapacityMult: 1,
  preAntwerpFuelMult: 1,
  railRepairMult: 1,
  liberationTrustBonus: 0,
  fuelReserveMult: 1,
  rearThroughputMult: 1,
  stabilityPenalty: 0,
  urbanAttritionTrustHit: 0,
});

export function resolveStaffModifiers(staff: StaffSelection): Required<StaffModifierBundle> {
  if (!isValidStaffSelection(staff)) {
    throw new Error('Invalid StaffSelection: every slot must map to a valid historical SHAEF officer ID');
  }
  return { ...NEUTRAL_STAFF_MODIFIERS };
}

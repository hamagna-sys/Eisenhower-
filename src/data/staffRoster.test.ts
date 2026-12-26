import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { canonicalStringify } from '../engine/rng.ts';
import { HISTORICAL_DEFAULT_STAFF } from '../engine/types.ts';
import type { DispatchId, StaffSelection, StaffSlotKey } from '../engine/types.ts';
import {
  COMMANDER_PORTRAIT_IDS,
  DISPATCH_SENDER_PORTRAITS,
  STAFF_ROSTER,
  STAFF_SLOTS,
  STAFF_SWAP_QUARTER_TURNS,
  STAFF_SWAP_WASHINGTON_TRUST_COST,
  getStaffOfficer,
  getStaffOptionsForSlot,
  isValidStaffSelection,
  resolveStaffModifiers,
} from './staffRoster.ts';

describe('src/data/staffRoster.ts — SHAEF Command Staff & portrait registry invariants', () => {
  it('defines exactly 6 fixed historical SHAEF officers (1 per slot) matching HISTORICAL_DEFAULT_STAFF with distinct portraits and empty modifiers', () => {
    assert.equal(STAFF_SLOTS.length, 6);
    assert.equal(STAFF_ROSTER.length, 6);
    assert.equal(STAFF_SWAP_QUARTER_TURNS, 12);
    assert.equal(STAFF_SWAP_WASHINGTON_TRUST_COST, 15);

    const uniqueIds = new Set(STAFF_ROSTER.map((o) => o.id));
    assert.equal(uniqueIds.size, 6);

    const portraitSet = new Set<string>(COMMANDER_PORTRAIT_IDS);
    for (const slot of STAFF_SLOTS) {
      const options = getStaffOptionsForSlot(slot);
      assert.equal(options.length, 1, `Slot ${slot} must have exactly 1 fixed historical officer`);

      const officer = options[0];
      assert.ok(officer !== undefined);
      assert.equal(officer.historicalDefault, true);
      assert.equal(officer.option, 'A');
      assert.equal(officer.id, HISTORICAL_DEFAULT_STAFF[slot]);
      assert.ok(officer.name.trim().length > 0);
      assert.ok(officer.roleTitle.trim().length > 0);
      assert.ok(officer.buffSummary.trim().length > 0);
      assert.equal(officer.nerfSummary, '');
      assert.equal(Object.keys(officer.modifiers).length, 0);
      assert.equal(
        portraitSet.has(officer.portraitId),
        true,
        `Unknown portraitId '${officer.portraitId}' on ${officer.id}`,
      );
      assert.notEqual(
        officer.portraitId,
        'eisenhower',
        `Subordinate staff officer ${officer.id} must not reuse Eisenhower's portrait`,
      );
    }

    const staffPortraits = STAFF_ROSTER.map((o) => o.portraitId);
    assert.equal(
      new Set(staffPortraits).size,
      STAFF_ROSTER.length,
      `All 6 SHAEF Command Staff officers must have distinct portraits, got duplicates: ${staffPortraits.join(', ')}`,
    );
    assert.deepEqual(staffPortraits, [
      'bedell_smith',
      'tedder',
      'k_strong',
      'h_bull',
      'jch_lee',
      'grasett',
    ]);
  });

  it('enforces Kenneth Strong strictly in g2_intel and rejects all removed alternate staff IDs', () => {
    const strongG2 = getStaffOfficer('g2_intel', 'g2_strong');
    assert.ok(strongG2 !== undefined);
    assert.equal(strongG2.slot, 'g2_intel');
    assert.equal(strongG2.portraitId, 'k_strong');
    assert.deepEqual(strongG2.modifiers, {});

    // Passing g2_strong into cos slot must return undefined and fail validation
    assert.equal(getStaffOfficer('cos', 'g2_strong'), undefined);
    assert.equal(
      isValidStaffSelection({
        ...HISTORICAL_DEFAULT_STAFF,
        cos: 'g2_strong',
      }),
      false,
    );

    // Removed alternate staff options must not exist and must fail validation
    const removedBySlot: Readonly<Record<StaffSlotKey, StaffSelection[StaffSlotKey]>> = {
      cos: 'cos_hard_charging',
      g1_personnel: 'g1_veteran',
      g2_intel: 'g2_ultra',
      g3_ops: 'g3_spearhead',
      g4_logistics: 'g4_port_first',
      g5_civilAffairs: 'g5_total_war',
    };
    for (const slot of STAFF_SLOTS) {
      const removedId = removedBySlot[slot];
      assert.equal(getStaffOfficer(slot, removedId), undefined);
      const invalidSwap = { ...HISTORICAL_DEFAULT_STAFF, [slot]: removedId } as StaffSelection;
      assert.equal(isValidStaffSelection(invalidSwap), false);
      assert.throws(() => resolveStaffModifiers(invalidSwap));
    }
  });

  it('registers all 33 commander portrait IDs and all 14 reactive dispatch sender portraits', () => {
    assert.equal(COMMANDER_PORTRAIT_IDS.length, 33);
    assert.equal(new Set(COMMANDER_PORTRAIT_IDS).size, 33);

    const portraitSet = new Set<string>(COMMANDER_PORTRAIT_IDS);
    const expectedDispatches: readonly DispatchId[] = [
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
    ];

    assert.equal(Object.keys(DISPATCH_SENDER_PORTRAITS).length, 14);
    for (const dispatchId of expectedDispatches) {
      const portraitId = DISPATCH_SENDER_PORTRAITS[dispatchId];
      assert.ok(portraitSet.has(portraitId), `Invalid portraitId '${portraitId}' for ${dispatchId}`);
    }
  });

  it('resolves strictly neutral modifiers for HISTORICAL_DEFAULT_STAFF and rejects invalid selections', () => {
    assert.equal(isValidStaffSelection(HISTORICAL_DEFAULT_STAFF), true);
    assert.equal(isValidStaffSelection(null), false);
    assert.equal(isValidStaffSelection({}), false);

    const neutralMods = resolveStaffModifiers(HISTORICAL_DEFAULT_STAFF);
    assert.equal(neutralMods.startingTrustDelta, 0);
    assert.equal(neutralMods.transferFatigueMult, 1);
    assert.equal(neutralMods.unvisitedCommanderTrustDrift, 0);
    assert.equal(neutralMods.assaultAttackMod, 0);
    assert.equal(neutralMods.usAssaultAttackMod, 0);
    assert.equal(neutralMods.montyStarvedDecayMult, 1);
    assert.equal(neutralMods.rpMult, 1);
    assert.equal(neutralMods.refitBonusFatigue, 0);
    assert.equal(neutralMods.newlyReinforcedAttackMod, 0);
    assert.equal(neutralMods.rebuildExpBonus, 0);
    assert.equal(neutralMods.reconRangeBonus, 0);
    assert.equal(neutralMods.panzerWarningTurnsEarlier, 0);
    assert.equal(neutralMods.strategicMissionMult, 1);
    assert.equal(neutralMods.revealEnemySupply, false);
    assert.equal(neutralMods.attackVsWeakenedMod, 0);
    assert.equal(neutralMods.falseAlertChance, 0);
    assert.equal(neutralMods.multiAgFuelMult, 1);
    assert.equal(neutralMods.armoredBreakthroughMod, 0);
    assert.equal(neutralMods.armorAttackMod, 0);
    assert.equal(neutralMods.decisiveBreakthroughBonusHex, 0);
    assert.equal(neutralMods.assaultFuelMult, 1);
    assert.equal(neutralMods.roadSupplyRangeMult, 1);
    assert.equal(neutralMods.portCapacityMult, 1);
    assert.equal(neutralMods.preAntwerpFuelMult, 1);
    assert.equal(neutralMods.railRepairMult, 1);
    assert.equal(neutralMods.liberationTrustBonus, 0);
    assert.equal(neutralMods.fuelReserveMult, 1);
    assert.equal(neutralMods.rearThroughputMult, 1);
    assert.equal(neutralMods.stabilityPenalty, 0);
    assert.equal(neutralMods.urbanAttritionTrustHit, 0);

    // Invalid selection throws deterministically
    assert.throws(() => {
      const broken = { ...HISTORICAL_DEFAULT_STAFF, cos: 'invalid_id' } as unknown as StaffSelection;
      resolveStaffModifiers(broken);
    });
  });

  it('enforces zero numeric Trust figures in UI-facing summaries, rejects adversarial selections, and deep-freezes exports', () => {
    // Hidden-Trust guardrail: zero numeric Trust scores/deltas/multipliers in UI-rendered buffSummary/nerfSummary
    const numericTrustPattern =
      /(?:[+-]?\d+\s*(?:[a-z-]+\s+){0,3}trust|trust\s*(?:[a-z]+\s+){0,2}(?:[+-]?\d+|\d+x))/i;
    for (const officer of STAFF_ROSTER) {
      assert.equal(
        numericTrustPattern.test(officer.buffSummary),
        false,
        `${officer.id}.buffSummary exposes numeric Trust figure: "${officer.buffSummary}"`,
      );
      assert.equal(
        numericTrustPattern.test(officer.nerfSummary),
        false,
        `${officer.id}.nerfSummary exposes numeric Trust figure: "${officer.nerfSummary}"`,
      );
      assert.equal(
        /\btrust\b/i.test(officer.buffSummary) && /\d/.test(officer.buffSummary),
        false,
        `${officer.id}.buffSummary mixes Trust terminology with numbers`,
      );
      assert.equal(
        /\btrust\b/i.test(officer.nerfSummary) && /\d/.test(officer.nerfSummary),
        false,
        `${officer.id}.nerfSummary mixes Trust terminology with numbers`,
      );
    }

    // Hardened isValidStaffSelection rejects arrays, prototype-inherited objects, and extra keys
    const arrayExpando = Object.assign([], HISTORICAL_DEFAULT_STAFF);
    const protoInherited = Object.create(HISTORICAL_DEFAULT_STAFF) as unknown;
    const extraKeyObj = { ...HISTORICAL_DEFAULT_STAFF, extra: 1 };
    const extraTrustObj = { ...HISTORICAL_DEFAULT_STAFF, trustLevel: 100 };

    assert.equal(isValidStaffSelection(arrayExpando), false);
    assert.equal(isValidStaffSelection(protoInherited), false);
    assert.equal(isValidStaffSelection(extraKeyObj), false);
    assert.equal(isValidStaffSelection(extraTrustObj), false);

    assert.throws(() => resolveStaffModifiers(arrayExpando as unknown as StaffSelection));
    assert.throws(() => resolveStaffModifiers(protoInherited as StaffSelection));
    assert.throws(() => resolveStaffModifiers(extraKeyObj as unknown as StaffSelection));

    // Deep-freeze assertions on exported canonical staff & portrait constants
    assert.equal(Object.isFrozen(STAFF_SLOTS), true);
    assert.equal(Object.isFrozen(STAFF_ROSTER), true);
    assert.equal(Object.isFrozen(STAFF_ROSTER[0]), true);
    assert.equal(Object.isFrozen(STAFF_ROSTER[0]?.modifiers), true);
    assert.equal(Object.isFrozen(COMMANDER_PORTRAIT_IDS), true);
    assert.equal(Object.isFrozen(DISPATCH_SENDER_PORTRAITS), true);
    assert.throws(() => {
      const first = STAFF_ROSTER[0] as unknown as { buffSummary: string };
      first.buffSummary = 'mutated';
    }, TypeError);
    assert.throws(() => {
      const mods = STAFF_ROSTER[0]?.modifiers as unknown as { startingTrustDelta: number };
      mods.startingTrustDelta = 999;
    }, TypeError);
  });

  it('enforces plain-object prototype, own-enumerable alignment, zero symbols, and canonical/JSON round-trip invariants', () => {
    // 1. Single non-enumerable own slot (cos) + 1 extra enumerable key (plain {} and Object.create(null))
    const plainNonEnumCos: Record<string, unknown> = {
      ...HISTORICAL_DEFAULT_STAFF,
      extra: 'injected_key',
    };
    Object.defineProperty(plainNonEnumCos, 'cos', {
      value: HISTORICAL_DEFAULT_STAFF.cos,
      enumerable: false,
      configurable: true,
    });
    assert.equal(isValidStaffSelection(plainNonEnumCos), false);
    assert.throws(() => resolveStaffModifiers(plainNonEnumCos as unknown as StaffSelection));

    const nullProtoNonEnumCos = Object.assign(Object.create(null) as Record<string, unknown>, {
      ...HISTORICAL_DEFAULT_STAFF,
      extra: 'injected_key',
    });
    Object.defineProperty(nullProtoNonEnumCos, 'cos', {
      value: HISTORICAL_DEFAULT_STAFF.cos,
      enumerable: false,
      configurable: true,
    });
    assert.equal(isValidStaffSelection(nullProtoNonEnumCos), false);
    assert.throws(() => resolveStaffModifiers(nullProtoNonEnumCos as unknown as StaffSelection));

    // 2. All 6 slots non-enumerable + 6 unrelated enumerable keys
    const allNonEnumPlusSix: Record<string, unknown> = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 };
    for (const slot of STAFF_SLOTS) {
      Object.defineProperty(allNonEnumPlusSix, slot, {
        value: HISTORICAL_DEFAULT_STAFF[slot],
        enumerable: false,
        configurable: true,
      });
    }
    assert.equal(isValidStaffSelection(allNonEnumPlusSix), false);
    assert.throws(() => resolveStaffModifiers(allNonEnumPlusSix as unknown as StaffSelection));

    // 3. Getter-based non-enumerable own slot + extra enumerable key
    const getterNonEnumCos: Record<string, unknown> = {
      ...HISTORICAL_DEFAULT_STAFF,
      extra: 'injected_key',
    };
    Object.defineProperty(getterNonEnumCos, 'cos', {
      get: () => HISTORICAL_DEFAULT_STAFF.cos,
      enumerable: false,
      configurable: true,
    });
    assert.equal(isValidStaffSelection(getterNonEnumCos), false);
    assert.throws(() => resolveStaffModifiers(getterNonEnumCos as unknown as StaffSelection));

    // 4. Exotic built-in expandos & custom class instance with all 6 valid staff slots attached
    class CustomStaffSelection {
      cos = HISTORICAL_DEFAULT_STAFF.cos;
      g1_personnel = HISTORICAL_DEFAULT_STAFF.g1_personnel;
      g2_intel = HISTORICAL_DEFAULT_STAFF.g2_intel;
      g3_ops = HISTORICAL_DEFAULT_STAFF.g3_ops;
      g4_logistics = HISTORICAL_DEFAULT_STAFF.g4_logistics;
      g5_civilAffairs = HISTORICAL_DEFAULT_STAFF.g5_civilAffairs;
    }

    const exoticExpandos: readonly { label: string; value: unknown }[] = [
      {
        label: 'Date',
        value: Object.assign(new Date('1944-06-06T00:00:00Z'), HISTORICAL_DEFAULT_STAFF),
      },
      { label: 'boxed String', value: Object.assign(new String(''), HISTORICAL_DEFAULT_STAFF) },
      { label: 'boxed Number', value: Object.assign(new Number(42), HISTORICAL_DEFAULT_STAFF) },
      { label: 'boxed Boolean', value: Object.assign(new Boolean(true), HISTORICAL_DEFAULT_STAFF) },
      { label: 'Map', value: Object.assign(new Map<string, string>(), HISTORICAL_DEFAULT_STAFF) },
      { label: 'Set', value: Object.assign(new Set<string>(), HISTORICAL_DEFAULT_STAFF) },
      { label: 'RegExp', value: Object.assign(new RegExp('overlord'), HISTORICAL_DEFAULT_STAFF) },
      { label: 'custom class instance', value: new CustomStaffSelection() },
    ];
    for (const { label, value } of exoticExpandos) {
      assert.equal(
        isValidStaffSelection(value),
        false,
        `Expected ${label} expando to be rejected by isValidStaffSelection`,
      );
      assert.throws(
        () => resolveStaffModifiers(value as unknown as StaffSelection),
        `Expected ${label} expando to throw in resolveStaffModifiers`,
      );
    }

    // 5. Plain object with non-enumerable own toJSON method
    const sneakyToJson: Record<string, unknown> = { ...HISTORICAL_DEFAULT_STAFF };
    Object.defineProperty(sneakyToJson, 'toJSON', {
      value: () => ({ hijacked: true }),
      enumerable: false,
      configurable: true,
    });
    assert.equal(isValidStaffSelection(sneakyToJson), false);
    assert.throws(() => resolveStaffModifiers(sneakyToJson as unknown as StaffSelection));

    // 6. Plain object with an own Symbol key (enumerable and non-enumerable)
    const extraSymbol = Symbol('extra');
    const withEnumSymbol: Record<PropertyKey, unknown> = {
      ...HISTORICAL_DEFAULT_STAFF,
      [extraSymbol]: 'hidden',
    };
    assert.equal(isValidStaffSelection(withEnumSymbol), false);
    assert.throws(() => resolveStaffModifiers(withEnumSymbol as unknown as StaffSelection));

    const withNonEnumSymbol: Record<PropertyKey, unknown> = { ...HISTORICAL_DEFAULT_STAFF };
    Object.defineProperty(withNonEnumSymbol, extraSymbol, {
      value: 'hidden',
      enumerable: false,
      configurable: true,
    });
    assert.equal(isValidStaffSelection(withNonEnumSymbol), false);
    assert.throws(() => resolveStaffModifiers(withNonEnumSymbol as unknown as StaffSelection));

    // 7. Valid Object.create(null) dictionary passes validation and preserves canonical/JSON round-trip
    const nullProtoValid: unknown = Object.assign(
      Object.create(null) as Record<string, unknown>,
      HISTORICAL_DEFAULT_STAFF,
    );
    assert.equal(isValidStaffSelection(nullProtoValid), true);
    if (isValidStaffSelection(nullProtoValid)) {
      assert.deepEqual(
        resolveStaffModifiers(nullProtoValid),
        resolveStaffModifiers(HISTORICAL_DEFAULT_STAFF),
      );
    }

    const canonicalRoundTripped: unknown = JSON.parse(canonicalStringify(nullProtoValid));
    assert.equal(isValidStaffSelection(canonicalRoundTripped), true);
    if (isValidStaffSelection(canonicalRoundTripped)) {
      assert.deepEqual(
        resolveStaffModifiers(canonicalRoundTripped),
        resolveStaffModifiers(HISTORICAL_DEFAULT_STAFF),
      );
    }

    const jsonRoundTripped: unknown = JSON.parse(JSON.stringify(nullProtoValid));
    assert.equal(isValidStaffSelection(jsonRoundTripped), true);
    if (isValidStaffSelection(jsonRoundTripped)) {
      assert.deepEqual(
        resolveStaffModifiers(jsonRoundTripped),
        resolveStaffModifiers(HISTORICAL_DEFAULT_STAFF),
      );
    }
  });
});

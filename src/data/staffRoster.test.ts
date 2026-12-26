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

describe('src/data/staffRoster.ts — SHAEF General Staff & portrait registry invariants', () => {
  it('defines exactly 6 slots x 2 officers = 12 entries with 1 historicalDefault per slot matching HISTORICAL_DEFAULT_STAFF', () => {
    assert.equal(STAFF_SLOTS.length, 6);
    assert.equal(STAFF_ROSTER.length, 12);
    assert.equal(STAFF_SWAP_QUARTER_TURNS, 12);
    assert.equal(STAFF_SWAP_WASHINGTON_TRUST_COST, 15);

    const uniqueIds = new Set(STAFF_ROSTER.map((o) => o.id));
    assert.equal(uniqueIds.size, 12);

    const portraitSet = new Set<string>(COMMANDER_PORTRAIT_IDS);
    for (const slot of STAFF_SLOTS) {
      const options = getStaffOptionsForSlot(slot);
      assert.equal(options.length, 2, `Slot ${slot} must have 2 options`);

      const defaults = options.filter((o) => o.historicalDefault);
      assert.equal(defaults.length, 1, `Slot ${slot} must have exactly 1 historicalDefault`);
      assert.equal(defaults[0]?.option, 'A');
      assert.equal(defaults[0]?.id, HISTORICAL_DEFAULT_STAFF[slot]);

      const optionB = options.find((o) => o.option === 'B');
      assert.ok(optionB !== undefined);
      assert.equal(optionB.historicalDefault, false);

      for (const officer of options) {
        assert.ok(officer.name.trim().length > 0);
        assert.ok(officer.roleTitle.trim().length > 0);
        assert.ok(officer.buffSummary.trim().length > 0);
        assert.ok(officer.nerfSummary.trim().length > 0);
        assert.ok(Object.keys(officer.modifiers).length >= 2);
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
    }

    const staffPortraits = STAFF_ROSTER.map((o) => o.portraitId);
    assert.equal(
      new Set(staffPortraits).size,
      STAFF_ROSTER.length,
      `All 12 General Staff options must have distinct portraits, got duplicates: ${staffPortraits.join(', ')}`,
    );
  });

  it('enforces Kenneth Strong strictly in g2_intel and g2_ultra falseAlertChance === 0.15', () => {
    const strongG2 = getStaffOfficer('g2_intel', 'g2_strong');
    assert.ok(strongG2 !== undefined);
    assert.equal(strongG2.slot, 'g2_intel');
    assert.equal(strongG2.modifiers.reconRangeBonus, 1);
    assert.equal(strongG2.modifiers.panzerWarningTurnsEarlier, 1);
    assert.equal(strongG2.modifiers.strategicMissionMult, 0.9);

    // Passing g2_strong into cos slot must return undefined and fail validation
    assert.equal(getStaffOfficer('cos', 'g2_strong'), undefined);
    assert.equal(
      isValidStaffSelection({
        ...HISTORICAL_DEFAULT_STAFF,
        cos: 'g2_strong',
      }),
      false,
    );

    const ultraG2 = getStaffOfficer('g2_intel', 'g2_ultra');
    assert.ok(ultraG2 !== undefined);
    assert.equal(ultraG2.modifiers.revealEnemySupply, true);
    assert.equal(ultraG2.modifiers.attackVsWeakenedMod, 0.1);
    assert.equal(ultraG2.modifiers.falseAlertChance, 0.15);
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

  it('resolves exact combined modifiers for Historical Default and all Option B overrides', () => {
    assert.equal(isValidStaffSelection(HISTORICAL_DEFAULT_STAFF), true);
    assert.equal(isValidStaffSelection(null), false);
    assert.equal(isValidStaffSelection({}), false);

    const historicalMods = resolveStaffModifiers(HISTORICAL_DEFAULT_STAFF);
    assert.equal(historicalMods.startingTrustDelta, 5);
    assert.equal(historicalMods.transferFatigueMult, 0.8);
    assert.equal(historicalMods.unvisitedCommanderTrustDrift, 0);
    assert.equal(historicalMods.assaultAttackMod, -0.05);
    assert.equal(historicalMods.usAssaultAttackMod, 0);
    assert.equal(historicalMods.montyStarvedDecayMult, 1);
    // g1_balanced (1.10) * g4_lee (0.90) = 0.99
    assert.equal(historicalMods.rpMult, 0.99);
    assert.equal(historicalMods.refitBonusFatigue, 10);
    assert.equal(historicalMods.newlyReinforcedAttackMod, -0.05);
    assert.equal(historicalMods.rebuildExpBonus, 0);
    assert.equal(historicalMods.reconRangeBonus, 1);
    assert.equal(historicalMods.panzerWarningTurnsEarlier, 1);
    assert.equal(historicalMods.strategicMissionMult, 0.9);
    assert.equal(historicalMods.revealEnemySupply, false);
    assert.equal(historicalMods.attackVsWeakenedMod, 0);
    assert.equal(historicalMods.falseAlertChance, 0);
    assert.equal(historicalMods.multiAgFuelMult, 0.9);
    assert.equal(historicalMods.armoredBreakthroughMod, -0.1);
    assert.equal(historicalMods.armorAttackMod, 0);
    assert.equal(historicalMods.decisiveBreakthroughBonusHex, 0);
    assert.equal(historicalMods.assaultFuelMult, 1);
    assert.equal(historicalMods.roadSupplyRangeMult, 1.15);
    assert.equal(historicalMods.portCapacityMult, 1);
    assert.equal(historicalMods.preAntwerpFuelMult, 1);
    assert.equal(historicalMods.railRepairMult, 1.5);
    assert.equal(historicalMods.liberationTrustBonus, 5);
    assert.equal(historicalMods.fuelReserveMult, 0.95);
    assert.equal(historicalMods.rearThroughputMult, 1);
    assert.equal(historicalMods.stabilityPenalty, 0);
    assert.equal(historicalMods.urbanAttritionTrustHit, 0);

    const allOptionB: StaffSelection = {
      cos: 'cos_hard_charging',
      g1_personnel: 'g1_veteran',
      g2_intel: 'g2_ultra',
      g3_ops: 'g3_spearhead',
      g4_logistics: 'g4_port_first',
      g5_civilAffairs: 'g5_total_war',
    };
    assert.equal(isValidStaffSelection(allOptionB), true);

    const optBMods = resolveStaffModifiers(allOptionB);
    assert.equal(optBMods.startingTrustDelta, 0);
    assert.equal(optBMods.transferFatigueMult, 1);
    assert.equal(optBMods.unvisitedCommanderTrustDrift, -2);
    assert.equal(optBMods.assaultAttackMod, 0);
    assert.equal(optBMods.usAssaultAttackMod, 0.1);
    assert.equal(optBMods.montyStarvedDecayMult, 2.0);
    assert.equal(optBMods.rpMult, 0.85);
    assert.equal(optBMods.refitBonusFatigue, 0);
    assert.equal(optBMods.newlyReinforcedAttackMod, 0);
    assert.equal(optBMods.rebuildExpBonus, 1);
    assert.equal(optBMods.reconRangeBonus, 0);
    assert.equal(optBMods.panzerWarningTurnsEarlier, 0);
    assert.equal(optBMods.strategicMissionMult, 1);
    assert.equal(optBMods.revealEnemySupply, true);
    assert.equal(optBMods.attackVsWeakenedMod, 0.1);
    assert.equal(optBMods.falseAlertChance, 0.15);
    assert.equal(optBMods.multiAgFuelMult, 1);
    assert.equal(optBMods.armoredBreakthroughMod, 0);
    assert.equal(optBMods.armorAttackMod, 0.15);
    assert.equal(optBMods.decisiveBreakthroughBonusHex, 1);
    assert.equal(optBMods.assaultFuelMult, 1.15);
    assert.equal(optBMods.roadSupplyRangeMult, 1);
    assert.equal(optBMods.portCapacityMult, 1.25);
    assert.equal(optBMods.preAntwerpFuelMult, 0.9);
    assert.equal(optBMods.railRepairMult, 1);
    assert.equal(optBMods.liberationTrustBonus, 0);
    assert.equal(optBMods.fuelReserveMult, 1);
    assert.equal(optBMods.rearThroughputMult, 1.1);
    assert.equal(optBMods.stabilityPenalty, -10);
    assert.equal(optBMods.urbanAttritionTrustHit, -10);

    // Verify cross-slot multiplicative stacking: g1_veteran (0.85) * g4_lee (0.90) = 0.765
    const veteranRedBall = resolveStaffModifiers({
      ...HISTORICAL_DEFAULT_STAFF,
      g1_personnel: 'g1_veteran',
    });
    assert.equal(veteranRedBall.rpMult, 0.765);

    // Invalid selection throws deterministically
    assert.throws(() => {
      const broken = { ...HISTORICAL_DEFAULT_STAFF, cos: 'invalid_id' } as unknown as StaffSelection;
      resolveStaffModifiers(broken);
    });

    // Verify all 6 single-slot swaps are valid
    const optionBBySlot: Record<StaffSlotKey, StaffSelection[StaffSlotKey]> = allOptionB;
    for (const slot of STAFF_SLOTS) {
      const swapped = { ...HISTORICAL_DEFAULT_STAFF, [slot]: optionBBySlot[slot] } as StaffSelection;
      assert.equal(isValidStaffSelection(swapped), true);
      assert.ok(resolveStaffModifiers(swapped));
    }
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

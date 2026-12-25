import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { InsigniaShape } from '../engine/types.ts';
import { INSIGNIA_BY_ID, INSIGNIA_CATALOG, getInsigniaSpec } from './insignias.ts';
import {
  ALLIED_CORPS_ROSTER,
  ALLIED_DIVISION_ROSTER,
  ALLIED_LANDING_DEPLOYMENTS,
  ALLIED_REINFORCEMENT_WAVES,
  ALLIED_THEATER_AND_ARMY_GROUPS,
} from './oobAllies.ts';
import {
  AXIS_CORPS_ROSTER,
  AXIS_NAMED_DIVISION_ROSTER,
  AXIS_REINFORCEMENT_WAVES,
  AXIS_TEMPLATE_IDS,
  AXIS_THEATER_AND_ARMY_GROUPS,
  buildAxisTurn1Corps,
} from './oobAxis.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('src/data/insignias.ts — 94-entry insignia catalog, bijection & store-safety', () => {
  it('contains exact 94 unique entries with valid shapes, #RRGGBB colors, motifs, and safe lookup', () => {
    assert.equal(INSIGNIA_CATALOG.length, 94);

    const validShapes = new Set<InsigniaShape>([
      'shield',
      'pointed_shield',
      'circle',
      'square',
      'rectangle',
      'diamond',
      'triangle',
      'pentagon',
      'hexagon',
      'oval',
      'arrowhead',
      'caltrop',
    ]);
    const hexColorRegex = /^#[0-9A-Fa-f]{6}$/;

    const seenIds = new Set<string>();
    const usedShapes = new Set<InsigniaShape>();
    const echelonCounts = { theater: 0, army_group: 0, corps: 0, division: 0 };

    for (const spec of INSIGNIA_CATALOG) {
      assert.equal(seenIds.has(spec.id), false, `Duplicate insignia ID: ${spec.id}`);
      seenIds.add(spec.id);

      assert.equal(validShapes.has(spec.shape), true, `Invalid shape '${spec.shape}' on ${spec.id}`);
      usedShapes.add(spec.shape);

      assert.match(spec.bgColor, hexColorRegex, `Invalid bgColor on ${spec.id}`);
      assert.match(spec.accentColor, hexColorRegex, `Invalid accentColor on ${spec.id}`);
      if (spec.secondaryColor !== undefined) {
        assert.match(spec.secondaryColor, hexColorRegex, `Invalid secondaryColor on ${spec.id}`);
      }
      assert.ok(spec.motifKey.trim().length > 0, `Empty motifKey on ${spec.id}`);

      echelonCounts[spec.echelon] += 1;

      assert.deepEqual(INSIGNIA_BY_ID[spec.id], spec);
      assert.deepEqual(getInsigniaSpec(spec.id), spec);
    }

    assert.equal(usedShapes.size, validShapes.size, 'All 12 InsigniaShape literals should be used');
    assert.equal(echelonCounts.theater + echelonCounts.army_group, 10);
    assert.equal(echelonCounts.corps, 26); // 14 Allied + 12 Axis
    assert.equal(echelonCounts.division, 58); // 20 US + 12 UK/CA/FR + 24 Axis Named + 2 Templates

    // Safe lookup rejects unknown keys and Object.prototype keys
    assert.equal(getInsigniaSpec('nonexistent_id'), undefined);
    assert.equal(getInsigniaSpec('toString'), undefined);
    assert.equal(getInsigniaSpec('constructor'), undefined);
    assert.equal(getInsigniaSpec('__proto__'), undefined);
  });

  it('enforces strict 94-to-94 bijection across Theater/AG, Allied OOB, Axis OOB & all waves (0 missing, 0 orphans)', () => {
    const referencedIds = new Set<string>();

    for (const ag of [...ALLIED_THEATER_AND_ARMY_GROUPS, ...AXIS_THEATER_AND_ARMY_GROUPS]) {
      referencedIds.add(ag.insigniaId);
    }
    for (const corps of [...ALLIED_CORPS_ROSTER, ...AXIS_CORPS_ROSTER]) {
      referencedIds.add(corps.insigniaId);
    }
    for (const div of [...ALLIED_DIVISION_ROSTER, ...AXIS_NAMED_DIVISION_ROSTER]) {
      referencedIds.add(div.insigniaId);
    }
    for (const tplId of AXIS_TEMPLATE_IDS) {
      referencedIds.add(tplId);
    }

    // Also collect every runtime insigniaId emitted by Turn 1 deployments and reinforcement waves
    for (const deployment of Object.values(ALLIED_LANDING_DEPLOYMENTS)) {
      for (const corps of deployment.alliedTurn1Corps) {
        referencedIds.add(corps.insigniaId);
        for (const div of corps.divisions) {
          referencedIds.add(div.insigniaId);
        }
      }
    }
    for (const site of ['normandy', 'pas_de_calais', 'brittany', 'flanders'] as const) {
      for (const corps of buildAxisTurn1Corps(site)) {
        referencedIds.add(corps.insigniaId);
        for (const div of corps.divisions) {
          referencedIds.add(div.insigniaId);
        }
      }
    }
    for (const wave of [...ALLIED_REINFORCEMENT_WAVES, ...AXIS_REINFORCEMENT_WAVES]) {
      for (const corps of wave.corps) {
        referencedIds.add(corps.insigniaId);
        for (const div of corps.divisions) {
          referencedIds.add(div.insigniaId);
        }
      }
      for (const att of wave.attachDivisions ?? []) {
        referencedIds.add(att.division.insigniaId);
      }
    }

    const catalogIds = new Set(INSIGNIA_CATALOG.map((spec) => spec.id));
    const missingFromCatalog = [...referencedIds].filter((id) => !catalogIds.has(id));
    const unusedOrphans = [...catalogIds].filter((id) => !referencedIds.has(id));

    assert.deepEqual(
      missingFromCatalog,
      [],
      `OOB insigniaIds missing from INSIGNIA_CATALOG: ${missingFromCatalog.join(', ')}`,
    );
    assert.deepEqual(
      unusedOrphans,
      [],
      `Orphan INSIGNIA_CATALOG entries never referenced by OOB: ${unusedOrphans.join(', ')}`,
    );
    assert.equal(referencedIds.size, 94);
    assert.equal(catalogIds.size, 94);
  });

  it('passes strict store-safety regex and Unicode codepoint scan on catalog entries and raw source', async () => {
    const bannedPattern = /swastika|hakenkreuz|sig[\s_-]?rune|wolfsangel|totenkopf|hitlerjugend/i;
    const prohibitedCodePoints = [0x5350, 0x534d, 0x16cb, 0x2621];

    const serializedCatalog = JSON.stringify(INSIGNIA_CATALOG);
    assert.equal(bannedPattern.test(serializedCatalog), false);
    for (const cp of prohibitedCodePoints) {
      assert.equal(serializedCatalog.includes(String.fromCodePoint(cp)), false);
    }

    const rawInsigniasSource = await readFile(path.join(__dirname, 'insignias.ts'), 'utf8');
    assert.equal(
      bannedPattern.test(rawInsigniasSource),
      false,
      'insignias.ts contains prohibited extremist terminology',
    );
    for (const cp of prohibitedCodePoints) {
      assert.equal(
        rawInsigniasSource.includes(String.fromCodePoint(cp)),
        false,
        `insignias.ts contains prohibited Unicode U+${cp.toString(16).toUpperCase()}`,
      );
    }

    // Deep-freeze assertions on exported insignia constants
    assert.equal(Object.isFrozen(INSIGNIA_CATALOG), true);
    assert.equal(Object.isFrozen(INSIGNIA_CATALOG[0]), true);
    assert.equal(Object.isFrozen(INSIGNIA_BY_ID), true);
    assert.equal(Object.isFrozen(INSIGNIA_BY_ID.ag_shaef), true);
    assert.throws(() => {
      const entry = INSIGNIA_CATALOG[0] as unknown as { bgColor: string };
      entry.bgColor = '#000000';
    }, TypeError);
    assert.throws(() => {
      const map = INSIGNIA_BY_ID as unknown as Record<string, unknown>;
      map.injected = {};
    }, TypeError);
  });
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  applyPocketAttrition,
  computeSupplyDistances,
  getHex,
  getNeighbors,
  getReachableHexes,
  hexDistance,
  hexKey,
  isDivisionInCommandRadius,
  isPassableTerrain,
  updateSupplyNetwork,
} from '../engine/hexMath.ts';
import {
  HISTORICAL_DEFAULT_STAFF,
  INITIAL_COALITION_COHESION,
  INITIAL_HIDDEN_RELATIONSHIPS,
  MAX_DIVISIONS_PER_CORPS,
  MAX_DIVISIONS_PER_HEX,
  MAX_HQS_PER_HEX,
  SCHELDT_ESTUARY_HEXES,
  SCHEMA_VERSION,
} from '../engine/types.ts';
import type {
  CampaignState,
  CommandStakeholderId,
  CommanderRelationship,
  Corps,
  HexTile,
  LandingSite,
  LaunchDate,
} from '../engine/types.ts';
import { buildWesternFrontMap } from './mapWesternFront.ts';
import {
  ALLIED_CORPS_ROSTER,
  ALLIED_DIVISION_ROSTER,
  ALLIED_LANDING_DEPLOYMENTS,
  ALLIED_REINFORCEMENT_WAVES,
  ALLIED_THEATER_AND_ARMY_GROUPS,
  LAUNCH_DATE_MODIFIERS,
  buildAlliedLandingDeployment,
  buildAlliedReinforcementWaves,
  buildAlliedTurn1Corps,
} from './oobAllies.ts';
import {
  AXIS_CORPS_ROSTER,
  AXIS_DIVISION_TEMPLATES,
  AXIS_NAMED_DIVISION_ROSTER,
  AXIS_REINFORCEMENT_WAVES,
  AXIS_TEMPLATE_IDS,
  AXIS_THEATER_AND_ARMY_GROUPS,
  buildAxisReinforcementWaves,
  buildAxisTurn1Corps,
} from './oobAxis.ts';
import { COMMANDER_PORTRAIT_IDS } from './staffRoster.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function buildMinimalTurn1State(
  site: LandingSite,
  commitDragoon: boolean,
  launchDate: LaunchDate,
): CampaignState {
  const hexes = buildWesternFrontMap();
  const landing = buildAlliedLandingDeployment(site, launchDate);
  const launchMod = LAUNCH_DATE_MODIFIERS[launchDate];

  for (const coord of landing.beachheadHexes) {
    const tile = getHex(hexes, coord.col, coord.row);
    assert.ok(tile !== undefined);
    tile.owner = 'allies';
  }
  for (const override of landing.portOverrides) {
    const tile = getHex(hexes, override.col, override.row);
    assert.ok(tile !== undefined);
    tile.portCapacity = override.portCapacity;
    tile.portActive = override.portActive;
  }

  const alliedCorps = [...landing.alliedTurn1Corps];
  const axisCorps = buildAxisTurn1Corps(site);

  const commanders = Object.fromEntries(
    (Object.keys(INITIAL_HIDDEN_RELATIONSHIPS) as CommandStakeholderId[]).map((k) => [
      k,
      { ...INITIAL_HIDDEN_RELATIONSHIPS[k] },
    ]),
  ) as Record<CommandStakeholderId, CommanderRelationship>;

  return {
    schemaVersion: SCHEMA_VERSION,
    playableSide: 'allies',
    seed: 19440606,
    rngState: 19440606,
    turn: 1,
    maxTurns: launchMod.maxTurns,
    dateISO: launchDate,
    phase: 'BRIEFING',
    weather: launchMod.turn1Weather,
    overlordPlan: { landingSite: site, commitDragoon, launchDate },
    staff: { ...HISTORICAL_DEFAULT_STAFF },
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
    fuelPool: 70,
    winterReadiness: 20,
    replacementPoints: 30,
    rearAreaStability: 80,
    airWingsTotal: 6,
    airStrategicBombingWings: 2,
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
      fuelPool: 60,
      luftwaffeReadiness: 50,
      doctrine: 'mobile_delay',
      panzerSurpriseLockTurns: launchMod.panzerSurpriseLockTurns,
      bodenplatteTriggered: false,
      earlyAssaultAlert: false,
      g2SurpriseDelay: false,
      readinessBonusTurns: launchMod.axisReadinessBonus > 0 ? 1 : 0,
    },
    hexes,
    corps: [...alliedCorps, ...axisCorps],
    destroyedDivisions: [],
    pendingAttacks: [],
    dispatches: [],
    dispatchSenderCooldowns: {},
    activeEventsTriggered: [],
    rhineBridges: [],
    remagenChecked: false,
    remagenIntactHex: null,
    flandersAirPenaltyTurns: landing.airWingsPenaltyTurns,
    dragoonFuelTaxTurns: commitDragoon ? 4 : 0,
    earlyFuelBonusTurns: landing.earlyFuelTurns,
    earlyFuelBonusMult: landing.earlyFuelMult,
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
    battleLog: [],
    outcome: {
      status: 'in_progress',
      reason: '',
      finalVP: 0,
      turn: 1,
      dateISO: launchDate,
    },
  };
}

function assertCorpsPlacementValidity(hexes: readonly HexTile[], corpsList: readonly Corps[]): void {
  const divStackCount = new Map<string, number>();
  const hqStackCount = new Map<string, number>();

  for (const corps of corpsList) {
    assert.ok(corps.divisions.length >= 1, `${corps.id} must have >= 1 division`);
    assert.ok(
      corps.divisions.length <= MAX_DIVISIONS_PER_CORPS,
      `${corps.id} exceeds max ${String(MAX_DIVISIONS_PER_CORPS)} divisions`,
    );

    const hqTile = getHex(hexes, corps.col, corps.row);
    assert.ok(
      hqTile !== undefined && isPassableTerrain(hqTile.terrain),
      `${corps.id} HQ at (${String(corps.col)},${String(corps.row)}) is impassable or OOB`,
    );

    const hqKey = `${corps.side}:${hexKey(corps.col, corps.row)}`;
    const nextHqCount = (hqStackCount.get(hqKey) ?? 0) + 1;
    assert.ok(
      nextHqCount <= MAX_HQS_PER_HEX,
      `HQ stacking overflow at ${hqKey} (${corps.id})`,
    );
    hqStackCount.set(hqKey, nextHqCount);

    for (const div of corps.divisions) {
      assert.equal(div.corpsId, corps.id);
      assert.equal(div.side, corps.side);
      const divTile = getHex(hexes, div.col, div.row);
      assert.ok(
        divTile !== undefined && isPassableTerrain(divTile.terrain),
        `${div.id} at (${String(div.col)},${String(div.row)}) is impassable or OOB`,
      );
      assert.equal(
        isDivisionInCommandRadius(div, corps),
        true,
        `${div.id} (${String(div.col)},${String(div.row)}) is > ${String(corps.commandRadius)} hexes from ${corps.id} HQ (${String(corps.col)},${String(corps.row)})`,
      );
      const divKey = `${div.side}:${hexKey(div.col, div.row)}`;
      const nextDivCount = (divStackCount.get(divKey) ?? 0) + 1;
      assert.ok(
        nextDivCount <= MAX_DIVISIONS_PER_HEX,
        `Division stacking overflow at ${divKey} (${div.id})`,
      );
      divStackCount.set(divKey, nextDivCount);
    }
  }
}

describe('src/data/oobAllies.ts & oobAxis.ts — OOB, 16 Turn-0 combos & reinforcement waves', () => {
  it('defines exact 14 Allied Corps, 32 Allied Divisions (20 US + 12 UK/CA/FR), 12 Axis Corps, 24 Axis Named Divisions & 2 Templates', () => {
    assert.equal(ALLIED_THEATER_AND_ARMY_GROUPS.length, 5);
    assert.equal(ALLIED_CORPS_ROSTER.length, 14);
    assert.equal(ALLIED_DIVISION_ROSTER.length, 32);

    const usDivs = ALLIED_DIVISION_ROSTER.filter((d) => d.nationality === 'US');
    const commonwealthFrDivs = ALLIED_DIVISION_ROSTER.filter((d) => d.nationality !== 'US');
    assert.equal(usDivs.length, 20);
    assert.equal(commonwealthFrDivs.length, 12);

    assert.equal(AXIS_THEATER_AND_ARMY_GROUPS.length, 5);
    assert.equal(AXIS_CORPS_ROSTER.length, 12);
    assert.equal(AXIS_NAMED_DIVISION_ROSTER.length, 24);
    assert.equal(AXIS_TEMPLATE_IDS.length, 2);
    assert.ok(AXIS_DIVISION_TEMPLATES.div_vg_template);
    assert.ok(AXIS_DIVISION_TEMPLATES.div_fj_template);

    // Every commander portrait referenced by Allied and Axis OOBs is valid
    const portraitSet = new Set<string>(COMMANDER_PORTRAIT_IDS);
    for (const ag of [...ALLIED_THEATER_AND_ARMY_GROUPS, ...AXIS_THEATER_AND_ARMY_GROUPS]) {
      assert.equal(portraitSet.has(ag.portraitId), true, `Invalid portraitId on ${ag.id}`);
      if (ag.secondaryPortraitId !== undefined) {
        assert.equal(portraitSet.has(ag.secondaryPortraitId), true);
      }
    }
    for (const corps of [...ALLIED_CORPS_ROSTER, ...AXIS_CORPS_ROSTER]) {
      assert.equal(portraitSet.has(corps.commanderId), true, `Invalid commanderId on ${corps.id}`);
    }
    for (const corps of ALLIED_CORPS_ROSTER) {
      const primary = (corps.commanderName.split('/')[0] ?? corps.commanderName).toLowerCase();
      const expectedSurname = corps.commanderId.replace(/^de_/, 'de ').toLowerCase();
      assert.equal(
        primary.includes(expectedSurname),
        true,
        `Allied Corps ${corps.id} primary commander "${primary}" must match portraitId "${corps.commanderId}"`,
      );
    }

    // Reconciled Turn 1 wave: 4 Corps (VII US 3, V US 3, I UK 2, XXX UK 1) = 9 divs
    const normandyAllies = buildAlliedTurn1Corps('normandy');
    assert.equal(normandyAllies.length, 4);
    assert.deepEqual(
      normandyAllies.map((c) => [c.id, c.divisions.length]),
      [
        ['corps_vii_us', 3],
        ['corps_v_us', 3],
        ['corps_i_uk', 2],
        ['corps_xxx_uk', 1],
      ],
    );
    assert.equal(
      normandyAllies.reduce((sum, c) => sum + c.divisions.length, 0),
      9,
    );

    // Reconciled Turn 14 IX US (div_26_inf_us) and Turn 22 III US (div_6_arm_us + div_87_inf_us)
    const t14Wave = ALLIED_REINFORCEMENT_WAVES.find((w) => w.turn === 14);
    assert.ok(t14Wave !== undefined);
    const ixUs = t14Wave.corps.find((c) => c.id === 'corps_ix_us');
    assert.ok(ixUs !== undefined);
    assert.deepEqual(
      ixUs.divisions.map((d) => d.id),
      ['div_26_inf_us'],
    );

    const t22Wave = ALLIED_REINFORCEMENT_WAVES.find((w) => w.turn === 22);
    assert.ok(t22Wave !== undefined);
    const iiiUs = t22Wave.corps.find((c) => c.id === 'corps_iii_us');
    assert.ok(iiiUs !== undefined);
    assert.deepEqual(
      iiiUs.divisions.map((d) => d.id),
      ['div_6_arm_us', 'div_87_inf_us'],
    );
  });

  it('verifies ALL 16 Turn 0 / Turn 1 deployment combinations with ZERO out_of_supply or pocket attrition in launch AND rain_mud weather', () => {
    const sites: readonly LandingSite[] = ['normandy', 'pas_de_calais', 'brittany', 'flanders'];
    const dragoonOptions: readonly boolean[] = [true, false];
    const launchDates: readonly LaunchDate[] = ['1944-06-06', '1944-06-19'];

    let combosChecked = 0;
    for (const site of sites) {
      for (const commitDragoon of dragoonOptions) {
        for (const launchDate of launchDates) {
          combosChecked += 1;
          const state = buildMinimalTurn1State(site, commitDragoon, launchDate);
          const alliedCorps = state.corps.filter((c) => c.side === 'allies');
          const axisCorps = state.corps.filter((c) => c.side === 'axis');

          assert.equal(alliedCorps.length, 4);
          assert.equal(axisCorps.length, 9);
          assert.equal(
            alliedCorps.reduce((acc, c) => acc + c.divisions.length, 0),
            9,
          );
          assert.equal(
            axisCorps.reduce((acc, c) => acc + c.divisions.length, 0),
            23,
          );

          // Valid terrain, stacking limits, and <=3 HQ command radius
          assertCorpsPlacementValidity(state.hexes, state.corps);

          // Zero Allied/Axis hex collisions (both HQ and Division)
          const alliedOccupied = new Set<string>();
          for (const corps of alliedCorps) {
            alliedOccupied.add(hexKey(corps.col, corps.row));
            for (const div of corps.divisions) {
              alliedOccupied.add(hexKey(div.col, div.row));
            }
          }
          for (const corps of axisCorps) {
            assert.equal(
              alliedOccupied.has(hexKey(corps.col, corps.row)),
              false,
              `Axis HQ ${corps.id} collides with Allies in ${site}`,
            );
            for (const div of corps.divisions) {
              assert.equal(
                alliedOccupied.has(hexKey(div.col, div.row)),
                false,
                `Axis division ${div.id} collides with Allies in ${site}`,
              );
            }
          }

          // Contiguous Allied beachhead with >=1 active Allied port
          const landing = ALLIED_LANDING_DEPLOYMENTS[site];
          const beachSet = new Set(landing.beachheadHexes.map((h) => hexKey(h.col, h.row)));
          const firstBeach = landing.beachheadHexes[0];
          assert.ok(firstBeach !== undefined);
          const visitedBeach = new Set<string>([hexKey(firstBeach.col, firstBeach.row)]);
          const queue = [firstBeach];
          let head = 0;
          while (head < queue.length) {
            const cur = queue[head];
            head += 1;
            if (cur === undefined) break;
            for (const { coord } of getNeighbors(cur)) {
              const k = hexKey(coord.col, coord.row);
              if (beachSet.has(k) && !visitedBeach.has(k)) {
                visitedBeach.add(k);
                queue.push(coord);
              }
            }
          }
          assert.equal(visitedBeach.size, beachSet.size, `Beachhead not contiguous in ${site}`);

          const activeAlliedPorts = state.hexes.filter(
            (t) => t.owner === 'allies' && t.portCapacity > 0 && t.portActive,
          );
          assert.ok(activeAlliedPorts.length >= 1, `No active Allied port in ${site}`);
          const totalPortCap = activeAlliedPorts.reduce((sum, t) => sum + t.portCapacity, 0);
          const expectedCap = site === 'normandy' ? 20 : 15;
          assert.equal(totalPortCap, expectedCap, `Turn 1 port cap mismatch in ${site}`);

          // Launch date modifiers
          if (launchDate === '1944-06-06') {
            assert.equal(state.maxTurns, 48);
            assert.equal(state.weather, 'overcast');
            assert.equal(state.axisInternal.panzerSurpriseLockTurns, 1);
            for (const corps of alliedCorps) {
              for (const div of corps.divisions) {
                assert.equal(div.fatigue, 10);
              }
            }
          } else {
            assert.equal(state.maxTurns, 46);
            assert.equal(state.weather, 'clear');
            assert.equal(state.axisInternal.panzerSurpriseLockTurns, 0);
            for (const corps of alliedCorps) {
              for (const div of corps.divisions) {
                assert.equal(div.fatigue, 0);
              }
            }
          }

          // Pas-de-Calais: strength 85 & II SS Panzer Corps adjacent (distance 1) to Allied beachhead
          if (site === 'pas_de_calais') {
            for (const corps of alliedCorps) {
              for (const div of corps.divisions) {
                assert.equal(div.strength, 85);
              }
            }
            const iiss = axisCorps.find((c) => c.id === 'corps_iiss_pz');
            assert.ok(iiss !== undefined);
            const minDistToBeach = Math.min(
              ...iiss.divisions.flatMap((d) =>
                landing.beachheadHexes.map((bh) => hexDistance(d, bh)),
              ),
            );
            assert.equal(minDistToBeach, 1, 'II SS Panzer must be adjacent to Pas-de-Calais beachhead');
          } else {
            for (const corps of alliedCorps) {
              for (const div of corps.divisions) {
                assert.equal(div.strength, 100);
              }
            }
          }

          // Scheldt (18,7) & (18,8) ALWAYS garrisoned by Axis LXXXIX Corps
          const lxxxix = axisCorps.find((c) => c.id === 'corps_lxxxix_de');
          assert.ok(lxxxix !== undefined);
          for (const scheldtHex of SCHELDT_ESTUARY_HEXES) {
            const garrison = lxxxix.divisions.find(
              (d) => d.col === scheldtHex.col && d.row === scheldtHex.row,
            );
            assert.ok(
              garrison !== undefined,
              `Scheldt (${String(scheldtHex.col)},${String(scheldtHex.row)}) must be Axis-garrisoned in ${site}`,
            );
          }

          // Full supply network & pocket attrition verification in BOTH launch weather AND rain_mud (NO carve-outs!)
          for (const weatherMode of [state.weather, 'rain_mud'] as const) {
            const evalState = buildMinimalTurn1State(site, commitDragoon, launchDate);
            evalState.weather = weatherMode;

            updateSupplyNetwork(evalState);
            const axisSupplyDistances = computeSupplyDistances(evalState, 'axis');
            const alliedSupplyDistances = computeSupplyDistances(evalState, 'allies');

            for (const corps of evalState.corps) {
              const distMap = corps.side === 'allies' ? alliedSupplyDistances : axisSupplyDistances;
              const hqCost = distMap.get(hexKey(corps.col, corps.row));
              assert.ok(
                hqCost !== undefined && Number.isFinite(hqCost),
                `${corps.side} HQ ${corps.id} has non-finite supply in ${site}/${launchDate}/${weatherMode}`,
              );
              assert.notEqual(
                corps.supplyStatus,
                'out_of_supply',
                `${corps.side} HQ ${corps.id} at (${String(corps.col)},${String(corps.row)}) is out_of_supply (cost=${String(hqCost)}) in ${site}/${launchDate}/${weatherMode}`,
              );
              for (const div of corps.divisions) {
                const divCost = distMap.get(hexKey(div.col, div.row));
                assert.ok(
                  divCost !== undefined && Number.isFinite(divCost),
                  `${div.side} div ${div.id} has non-finite supply in ${site}/${launchDate}/${weatherMode}`,
                );
                assert.notEqual(
                  div.supplyStatus,
                  'out_of_supply',
                  `${div.side} div ${div.id} at (${String(div.col)},${String(div.row)}) is out_of_supply (cost=${String(divCost)}) in ${site}/${launchDate}/${weatherMode}`,
                );
              }
            }

            const attrition = applyPocketAttrition(evalState);
            assert.deepEqual(
              attrition.attritedDivisionIds,
              [],
              `Unexpected Turn 1 pocket attrition in ${site}/${launchDate}/${weatherMode}: ${attrition.attritedDivisionIds.join(', ')}`,
            );
            assert.deepEqual(attrition.surrenderedDivisionIds, []);

            // Normandy Cherbourg garrison div_91_air_de must be maneuverable in 'standard' posture via western Cotentin coast
            if (site === 'normandy') {
              const lxxxiv = evalState.corps.find((c) => c.id === 'corps_lxxxiv_de');
              assert.ok(lxxxiv !== undefined);
              const div91 = lxxxiv.divisions.find((d) => d.id === 'div_91_air_de');
              assert.ok(div91 !== undefined);
              lxxxiv.posture = 'standard';
              const reachable = getReachableHexes(evalState, div91, lxxxiv);
              assert.ok(
                reachable.size > 0,
                `div_91_air_de at Cherbourg (7,11) must have reachable hexes in standard posture (${weatherMode})`,
              );
            }
          }
        }
      }
    }
    assert.equal(combosChecked, 16);
  });

  it('parameterizes northern Allied reinforcement waves across all 4 landing sites with zero Axis Turn-1 collisions', () => {
    const hexes = buildWesternFrontMap();
    const sites: readonly LandingSite[] = ['normandy', 'pas_de_calais', 'brittany', 'flanders'];

    // Default 0-arg call matches Normandy snapshot
    assert.equal(
      JSON.stringify(buildAlliedReinforcementWaves()),
      JSON.stringify(buildAlliedReinforcementWaves('normandy')),
    );
    assert.equal(
      JSON.stringify(buildAlliedReinforcementWaves()),
      JSON.stringify(ALLIED_REINFORCEMENT_WAVES),
    );

    for (const site of sites) {
      const landing = ALLIED_LANDING_DEPLOYMENTS[site];
      const beachSet = new Set(landing.beachheadHexes.map((h) => hexKey(h.col, h.row)));
      const axisTurn1 = buildAxisTurn1Corps(site);
      const axisOccupied = new Set<string>();
      for (const corps of axisTurn1) {
        axisOccupied.add(hexKey(corps.col, corps.row));
        for (const div of corps.divisions) {
          axisOccupied.add(hexKey(div.col, div.row));
        }
      }

      const waves = buildAlliedReinforcementWaves(site);
      assert.equal(waves.length, 8);

      const northernWaves = waves.filter((w) => w.id !== 'allies_t9_dragoon_committed');
      assert.equal(northernWaves.length, 7);

      for (const wave of northernWaves) {
        assert.equal(wave.side, 'allies');
        assertCorpsPlacementValidity(hexes, wave.corps);

        const anchorKey = hexKey(wave.spawnAnchor.col, wave.spawnAnchor.row);
        assert.equal(
          beachSet.has(anchorKey),
          true,
          `Wave ${String(wave.id)} spawnAnchor ${anchorKey} outside ${site} beachhead`,
        );
        assert.equal(
          axisOccupied.has(anchorKey),
          false,
          `Wave ${String(wave.id)} spawnAnchor ${anchorKey} collides with Axis Turn 1 in ${site}`,
        );

        for (const corps of wave.corps) {
          const hqKey = hexKey(corps.col, corps.row);
          assert.equal(
            beachSet.has(hqKey),
            true,
            `Wave ${String(wave.id)} HQ ${corps.id} at ${hqKey} outside ${site} beachhead`,
          );
          assert.equal(
            axisOccupied.has(hqKey),
            false,
            `Wave ${String(wave.id)} HQ ${corps.id} at ${hqKey} collides with Axis Turn 1 in ${site}`,
          );
          for (const div of corps.divisions) {
            const divKey = hexKey(div.col, div.row);
            assert.equal(
              beachSet.has(divKey),
              true,
              `Wave ${String(wave.id)} div ${div.id} at ${divKey} outside ${site} beachhead`,
            );
            assert.equal(
              axisOccupied.has(divKey),
              false,
              `Wave ${String(wave.id)} div ${div.id} at ${divKey} collides with Axis Turn 1 in ${site}`,
            );
          }
        }
      }

      // Dragoon committed stays fixed at Marseille (19,32) / Toulon (20,33) across all 4 landing sites
      const dragoonCommit = waves.find((w) => w.id === 'allies_t9_dragoon_committed');
      assert.ok(dragoonCommit !== undefined);
      assert.deepEqual(dragoonCommit.spawnAnchor, { col: 19, row: 32 });
      assert.equal(dragoonCommit.turn, 9);
      assert.deepEqual(
        dragoonCommit.corps.map((c) => [c.id, c.armyGroup, c.divisions.length]),
        [
          ['corps_vi_us', 'ag_6us', 3],
          ['corps_i_fr', 'ag_6us', 2],
        ],
      );
      assert.equal(dragoonCommit.captureHexes?.length, 3);
      assert.equal(dragoonCommit.portOverrides?.length, 2);
      assertCorpsPlacementValidity(hexes, dragoonCommit.corps);
    }

    // Dragoon canceled (Turn 5)
    const dragoonCancel = ALLIED_REINFORCEMENT_WAVES.find(
      (w) => w.condition === 'dragoon_canceled',
    );
    assert.ok(dragoonCancel !== undefined);
    assert.equal(dragoonCancel.turn, 5);
    assert.deepEqual(
      dragoonCancel.corps.map((c) => [c.id, c.armyGroup, c.divisions.length]),
      [['corps_vi_us', 'ag_12us', 3]],
    );
    assert.equal(dragoonCancel.fuelBonus, 15);
    assert.equal(dragoonCancel.fuelBonusTurns, 4);
    assertCorpsPlacementValidity(hexes, dragoonCancel.corps);

    // Axis Turn 12, Turn 14, Turn 24 waves
    assert.deepEqual(
      AXIS_REINFORCEMENT_WAVES.map((w) => w.turn),
      [12, 14, 24],
    );
    for (const wave of AXIS_REINFORCEMENT_WAVES) {
      assert.equal(wave.side, 'axis');
      assertCorpsPlacementValidity(hexes, wave.corps);
    }

    const t12 = AXIS_REINFORCEMENT_WAVES[0];
    assert.ok(t12 !== undefined);
    assert.equal(t12.corps[0]?.id, 'corps_1fj_de');
    assert.equal(t12.corps[0]?.divisions.length, 2);

    const t14 = AXIS_REINFORCEMENT_WAVES[1];
    assert.ok(t14 !== undefined);
    assert.equal(t14.corps[0]?.id, 'corps_lxxxi_de');
    assert.equal(t14.corps[0]?.divisions.length, 3);

    const t24 = AXIS_REINFORCEMENT_WAVES[2];
    assert.ok(t24 !== undefined);
    assert.equal(t24.corps[0]?.id, 'corps_lviii_pz');
    assert.equal(t24.corps[0]?.armyGroup, 'ag_5pz');
    assert.deepEqual(
      t24.corps[0]?.divisions.map((d) => d.insigniaId),
      ['div_vg_template', 'div_vg_template', 'div_fj_template'],
    );
    assert.deepEqual(t24.reassignCorpsArmyGroup, [
      { corpsId: 'corps_iss_pz', armyGroup: 'ag_6pz' },
      { corpsId: 'corps_iiss_pz', armyGroup: 'ag_6pz' },
    ]);
    assert.equal(t24.attachDivisions?.length, 1);
    assert.equal(t24.attachDivisions?.[0]?.targetCorpsId, 'corps_iiss_pz');
    assert.equal(t24.attachDivisions?.[0]?.division.id, 'div_2ss_pz_de');
    assert.equal(t24.reconstituteDivisions?.length, 2);
    assert.deepEqual(
      t24.reconstituteDivisions?.map((r) => r.divisionId),
      ['div_9ss_pz_de', 'div_1ss_pz_de'],
    );
  });

  it('deep-freezes canonical OOB constants, returns fresh cloned builder outputs, and passes store-safety scan on oobAxis.ts', async () => {
    // Deep-freeze assertions on exported canonical singletons
    assert.equal(Object.isFrozen(ALLIED_THEATER_AND_ARMY_GROUPS), true);
    assert.equal(Object.isFrozen(ALLIED_CORPS_ROSTER), true);
    assert.equal(Object.isFrozen(ALLIED_DIVISION_ROSTER), true);
    assert.equal(Object.isFrozen(ALLIED_LANDING_DEPLOYMENTS), true);
    assert.equal(Object.isFrozen(ALLIED_LANDING_DEPLOYMENTS.normandy.alliedTurn1Corps[0]?.divisions[0]), true);
    assert.equal(Object.isFrozen(ALLIED_REINFORCEMENT_WAVES), true);
    assert.equal(Object.isFrozen(ALLIED_REINFORCEMENT_WAVES[0]?.corps[0]?.divisions[0]), true);
    assert.equal(Object.isFrozen(AXIS_THEATER_AND_ARMY_GROUPS), true);
    assert.equal(Object.isFrozen(AXIS_CORPS_ROSTER), true);
    assert.equal(Object.isFrozen(AXIS_NAMED_DIVISION_ROSTER), true);
    assert.equal(Object.isFrozen(AXIS_TEMPLATE_IDS), true);
    assert.equal(Object.isFrozen(AXIS_REINFORCEMENT_WAVES), true);
    assert.equal(Object.isFrozen(AXIS_REINFORCEMENT_WAVES[0]?.corps[0]?.divisions[0]), true);

    assert.throws(() => {
      const div = ALLIED_REINFORCEMENT_WAVES[0]?.corps[0]?.divisions[0];
      assert.ok(div !== undefined);
      div.strength = 1;
    }, TypeError);
    assert.throws(() => {
      const div = AXIS_REINFORCEMENT_WAVES[0]?.corps[0]?.divisions[0];
      assert.ok(div !== undefined);
      div.strength = 1;
    }, TypeError);
    assert.throws(() => {
      const div = ALLIED_LANDING_DEPLOYMENTS.normandy.alliedTurn1Corps[0]?.divisions[0];
      assert.ok(div !== undefined);
      div.strength = 1;
    }, TypeError);

    // buildAlliedLandingDeployment freshness & launch-date fatigue
    const depJun6A = buildAlliedLandingDeployment('normandy', '1944-06-06');
    const depJun6B = buildAlliedLandingDeployment('normandy', '1944-06-06');
    const depJun19 = buildAlliedLandingDeployment('normandy', '1944-06-19');
    assert.equal(depJun6A.alliedTurn1Corps[0]?.divisions[0]?.fatigue, 10);
    assert.equal(depJun19.alliedTurn1Corps[0]?.divisions[0]?.fatigue, 0);
    assert.notEqual(depJun6A.alliedTurn1Corps, depJun6B.alliedTurn1Corps);
    if (depJun6A.alliedTurn1Corps[0]?.divisions[0]) {
      depJun6A.alliedTurn1Corps[0].divisions[0].strength = 12;
    }
    assert.equal(depJun6B.alliedTurn1Corps[0]?.divisions[0]?.strength, 100);
    assert.equal(ALLIED_LANDING_DEPLOYMENTS.normandy.alliedTurn1Corps[0]?.divisions[0]?.strength, 100);

    const a1 = buildAlliedTurn1Corps('normandy');
    const a2 = buildAlliedTurn1Corps('normandy');
    assert.equal(JSON.stringify(a1), JSON.stringify(a2));
    if (a1[0]?.divisions[0]) {
      a1[0].divisions[0].strength = 10;
    }
    assert.equal(a2[0]?.divisions[0]?.strength, 100);

    const x1 = buildAxisTurn1Corps('normandy');
    const x2 = buildAxisTurn1Corps('normandy');
    assert.equal(JSON.stringify(x1), JSON.stringify(x2));
    if (x1[0]?.divisions[0]) {
      x1[0].divisions[0].strength = 10;
    }
    assert.equal(x2[0]?.divisions[0]?.strength, 100);

    const rwA1 = buildAlliedReinforcementWaves();
    const rwA2 = buildAlliedReinforcementWaves();
    assert.equal(JSON.stringify(rwA1), JSON.stringify(rwA2));

    const rwX1 = buildAxisReinforcementWaves();
    const rwX2 = buildAxisReinforcementWaves();
    assert.equal(JSON.stringify(rwX1), JSON.stringify(rwX2));

    // Store-safety verification on 12th SS Panzer display name and entire oobAxis.ts source
    const div12ss = AXIS_NAMED_DIVISION_ROSTER.find((d) => d.id === 'div_12ss_pz_de');
    assert.equal(div12ss?.name, '12th SS Panzer');

    const rawAxisSource = await readFile(path.join(__dirname, 'oobAxis.ts'), 'utf8');
    const bannedPattern = /swastika|hakenkreuz|sig[\s_-]?rune|wolfsangel|totenkopf|hitlerjugend/i;
    assert.equal(bannedPattern.test(rawAxisSource), false, 'oobAxis.ts contains banned extremist term');

    const prohibitedCodePoints = [0x5350, 0x534d, 0x16cb, 0x2621];
    for (const cp of prohibitedCodePoints) {
      const symbol = String.fromCodePoint(cp);
      assert.equal(
        rawAxisSource.includes(symbol),
        false,
        `oobAxis.ts contains prohibited Unicode U+${cp.toString(16).toUpperCase()}`,
      );
    }
  });
});

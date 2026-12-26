// Layer 3 — Pure, DOM-free & Deterministic Army Group Commander Meetings Engine (V2 #6).
// Powers:
// 1. Periodic Joint Allied Commanders Conferences (Turn 2, then every 4 turns: T2, T6, T10...
//    plus major theater milestones: liberation of Paris, capture of Antwerp, Rhine crossing).
// 2. Dynamic 5-topic Agenda Setting (Eisenhower picks 2 of 5 live topics; unpicked URGENT
//    topics trigger in-character pushback & mild hidden Trust simmer).
// 3. Upgraded 1-on-1 Commander's Flight Sit-Downs (Montgomery, Bradley, Patton, Devers)
//    with 2 clear directives (Back Their Push vs. Smooth Friction & Refit).
//
// STRICT FIREWALL: Public view helpers accept ONLY PublicCampaignView and expose ONLY
// qualitative mood badges (CORDIAL / STEADY / GUARDED / FRICTION) — zero numeric Trust!

import { ANTWERP_HEX, PARIS_HEX } from './types.ts';
import type {
  CampaignState,
  CommanderAgendaTopicId,
  CommanderPortraitId,
  GameEvent,
  PublicCampaignView,
} from './types.ts';
import { getHex, isActiveDivision, isScheldtCleared } from './hexMath.ts';

export type ArmyGroupCommanderKey = 'montgomery' | 'bradley' | 'patton' | 'devers';

export type CommanderMoodLabel = 'CORDIAL' | 'STEADY' | 'GUARDED' | 'FRICTION';

export interface ConferenceAttendee {
  readonly key: ArmyGroupCommanderKey;
  readonly name: string;
  readonly shortName: string;
  readonly commandTitle: string;
  readonly portraitId: CommanderPortraitId;
  readonly mood: CommanderMoodLabel;
  readonly openingConcern: string;
}

export interface ConferenceOptionDef {
  readonly id: string;
  readonly label: string;
  readonly effectSummary: string;
  readonly favoredCommander?: ArmyGroupCommanderKey;
}

export interface ConferenceDialogueLine {
  readonly speaker: ArmyGroupCommanderKey;
  readonly speakerName: string;
  readonly portraitId: CommanderPortraitId;
  readonly quote: string;
}

export interface ConferenceTopicView {
  readonly id: CommanderAgendaTopicId;
  readonly title: string;
  readonly shortTag: string;
  readonly urgent: boolean;
  readonly urgentReason?: string;
  readonly sponsor: ArmyGroupCommanderKey;
  readonly summary: string;
  readonly dialogue: readonly ConferenceDialogueLine[];
  readonly options: readonly ConferenceOptionDef[];
  readonly snubbedQuote: string;
}

export interface ScheduledConferenceInfo {
  readonly conferenceKey: string;
  readonly title: string;
  readonly subtitle: string;
  readonly reason: 'scheduled' | 'milestone';
}

export interface JointConferenceView {
  readonly info: ScheduledConferenceInfo;
  readonly attendees: readonly ConferenceAttendee[];
  readonly topics: readonly ConferenceTopicView[];
}

export interface OneOnOneDirectiveOption {
  readonly directive: 'push' | 'refit';
  readonly label: string;
  readonly effectSummary: string;
}

export interface OneOnOneCommanderCard {
  readonly commander: ArmyGroupCommanderKey;
  readonly name: string;
  readonly shortName: string;
  readonly commandTitle: string;
  readonly portraitId: CommanderPortraitId;
  readonly available: boolean;
  readonly unavailableReason?: string;
  readonly mood: CommanderMoodLabel;
  readonly topConcern: string;
  readonly directives: readonly OneOnOneDirectiveOption[];
}

const COMMANDER_META: Readonly<
  Record<
    ArmyGroupCommanderKey,
    {
      readonly name: string;
      readonly shortName: string;
      readonly commandTitle: string;
      readonly portraitId: CommanderPortraitId;
    }
  >
> = {
  montgomery: {
    name: 'Field Marshal Bernard Montgomery',
    shortName: 'MONTY',
    commandTitle: '21st Army Group (UK/CAN)',
    portraitId: 'montgomery',
  },
  bradley: {
    name: 'Lt. Gen. Omar Bradley',
    shortName: 'BRADLEY',
    commandTitle: '12th Army Group (US)',
    portraitId: 'bradley',
  },
  patton: {
    name: 'Lt. Gen. George S. Patton',
    shortName: 'PATTON',
    commandTitle: 'Third US Army',
    portraitId: 'patton',
  },
  devers: {
    name: 'Lt. Gen. Jacob Devers',
    shortName: 'DEVERS',
    commandTitle: '6th Army Group (Dragoon)',
    portraitId: 'devers',
  },
};

function clampTrust(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function clampPct(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

/**
 * Checks whether a Joint Allied Commanders Conference is scheduled or triggered by a
 * major theater milestone on the current turn (and not yet resolved).
 */
export function getScheduledCommanderConference(
  view: Pick<
    PublicCampaignView,
    'turn' | 'outcome' | 'hexes' | 'activeEventsTriggered'
  >,
): ScheduledConferenceInfo | null {
  if (view.outcome.status !== 'in_progress') return null;

  const triggered = new Set(view.activeEventsTriggered);

  // 1. Major Milestone Conferences take top billing
  const parisHex = getHex(view.hexes, PARIS_HEX.col, PARIS_HEX.row);
  if (parisHex?.owner === 'allies' && !triggered.has('ag_conf_milestone_paris')) {
    return {
      conferenceKey: 'ag_conf_milestone_paris',
      title: 'POST-PARIS WAR COUNCIL',
      subtitle: 'Paris is liberated — set the Allied strategy for the drive to the German border.',
      reason: 'milestone',
    };
  }

  const antwerpHex = getHex(view.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
  if (antwerpHex?.owner === 'allies' && !triggered.has('ag_conf_milestone_antwerp')) {
    return {
      conferenceKey: 'ag_conf_milestone_antwerp',
      title: 'ANTWERP & NORTHERN FRONT COUNCIL',
      subtitle: 'Antwerp has been reached — align port clearance, fuel, and northern/southern thrusts.',
      reason: 'milestone',
    };
  }

  const eastOfRhineAllied = view.hexes.some((h) => h.isEastOfRhine === true && h.owner === 'allies');
  if (eastOfRhineAllied && !triggered.has('ag_conf_milestone_rhine')) {
    return {
      conferenceKey: 'ag_conf_milestone_rhine',
      title: 'RHINE BRIDGEHEAD WAR COUNCIL',
      subtitle: 'Allied forces are across the Rhine — decide the final campaign into Germany.',
      reason: 'milestone',
    };
  }

  // 2. Periodic Conferences: Turn 2, then every 4 turns (T2, T6, T10, T14...)
  if (view.turn >= 2 && (view.turn - 2) % 4 === 0) {
    const key = `ag_conf_t${String(view.turn)}`;
    if (!triggered.has(key)) {
      return {
        conferenceKey: key,
        title:
          view.turn === 2
            ? 'FIRST ALLIED COMMANDERS CONFERENCE'
            : `ALLIED COMMANDERS CONFERENCE • TURN ${String(view.turn)}`,
        subtitle:
          view.turn === 2
            ? 'Your Army Group commanders have assembled to debate breakout strategy and supply.'
            : 'Regular SHAEF War Council — pick 2 agenda topics to settle with your senior commanders.',
        reason: 'scheduled',
      };
    }
  }

  return null;
}

function deriveQualitativeMood(
  commander: ArmyGroupCommanderKey,
  cues: readonly string[],
): CommanderMoodLabel {
  const joined = cues.join(' ').toLowerCase();
  if (commander === 'montgomery') {
    if (joined.includes('northern army group dispatches carry clipped')) return 'FRICTION';
    if (joined.includes('brisk cooperation along the channel')) return 'CORDIAL';
    if (joined.includes('coalition strain')) return 'GUARDED';
    return 'STEADY';
  }
  if (commander === 'patton') {
    if (joined.includes('openly chafing')) return 'FRICTION';
    if (joined.includes('keen readiness')) return 'CORDIAL';
    if (joined.includes('coalition strain')) return 'GUARDED';
    return 'STEADY';
  }
  if (commander === 'bradley') {
    if (joined.includes('quiet unease')) return 'GUARDED';
    if (joined.includes('steady confidence')) return 'CORDIAL';
    return 'STEADY';
  }
  // devers
  if (joined.includes('southern army group liaison notes friction')) return 'FRICTION';
  if (joined.includes('coalition strain')) return 'GUARDED';
  return 'STEADY';
}

function isDeversActive(view: Pick<PublicCampaignView, 'overlordPlan' | 'turn'>): boolean {
  return view.overlordPlan.commitDragoon && view.turn >= 9;
}

export function buildJointConferenceView(
  view: PublicCampaignView,
): JointConferenceView | null {
  const info = getScheduledCommanderConference(view);
  if (info === null) return null;

  const activeCommanders: ArmyGroupCommanderKey[] = ['montgomery', 'bradley', 'patton'];
  if (isDeversActive(view)) {
    activeCommanders.push('devers');
  }

  // Live map indicators for dynamic URGENT badges
  let lowOrOosDivs = 0;
  let depletedDivs = 0;
  for (const corps of view.corps) {
    if (corps.side !== 'allies') continue;
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      if (div.supplyStatus !== 'supplied') lowOrOosDivs += 1;
      if (div.strength < 70) depletedDivs += 1;
    }
  }
  const antwerpTile = getHex(view.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
  const scheldtBlocked =
    antwerpTile !== undefined &&
    antwerpTile.owner === 'allies' &&
    !antwerpTile.portActive &&
    !isScheldtCleared(view);

  const montyMood = deriveQualitativeMood('montgomery', view.commandClimateCues);
  const bradleyMood = deriveQualitativeMood('bradley', view.commandClimateCues);
  const pattonMood = deriveQualitativeMood('patton', view.commandClimateCues);
  const deversMood = deriveQualitativeMood('devers', view.commandClimateCues);

  const attendees: ConferenceAttendee[] = activeCommanders.map((key) => {
    const meta = COMMANDER_META[key];
    const mood =
      key === 'montgomery'
        ? montyMood
        : key === 'bradley'
          ? bradleyMood
          : key === 'patton'
            ? pattonMood
            : deversMood;

    let openingConcern: string;
    if (key === 'montgomery') {
      openingConcern = scheldtBlocked
        ? 'Antwerp needs the Scheldt cleared, and 21st Army Group needs concentrated fuel.'
        : view.fuelPool < 55
          ? 'Spreading fuel across a broad front will stall our northern drive.'
          : '21st Army Group is prepared for a concentrated thrust in the north.';
    } else if (key === 'patton') {
      openingConcern =
        pattonMood === 'FRICTION'
          ? 'Third Army is burning daylight — turn us loose and give us the gas!'
          : 'Give Third Army fuel priority and we will punch straight through the German flank.';
    } else if (key === 'bradley') {
      openingConcern =
        depletedDivs > 0
          ? '12th Army Group infantry took knocks — keep replacements and balanced supply flowing.'
          : 'A steady broad-front push keeps both flanks protected and stretches OB West thin.';
    } else {
      openingConcern =
        '6th Army Group is driving up from the south — keep us tied into SHAEF supply and air support.';
    }

    return {
      key,
      name: meta.name,
      shortName: meta.shortName,
      commandTitle: meta.commandTitle,
      portraitId: meta.portraitId,
      mood,
      openingConcern,
    };
  });

  const fuelUrgent = view.fuelPool < 55 || lowOrOosDivs > 0;
  const pressUrgent =
    montyMood === 'FRICTION' ||
    pattonMood === 'FRICTION' ||
    view.rearAreaStability < 65 ||
    view.commandClimateCues.some((c) => c.toLowerCase().includes('strain'));
  const airUrgent =
    view.bodenplatteTurnsRemaining > 0 ||
    view.bomberAutonomyLockTurns > 0 ||
    view.commandClimateCues.some((c) => c.toLowerCase().includes('air command'));
  const portsUrgent = scheldtBlocked || depletedDivs >= 2 || view.destroyedDivisions.some((d) => d.side === 'allies');

  const topics: readonly ConferenceTopicView[] = [
    {
      id: 'fuel_main_effort',
      title: 'Fuel & Main Effort Priority',
      shortTag: 'MAIN EFFORT',
      urgent: fuelUrgent,
      urgentReason: fuelUrgent
        ? `Fuel at ${String(Math.round(view.fuelPool))}%${lowOrOosDivs > 0 ? ` (${String(lowOrOosDivs)} units strained)` : ''}`
        : undefined,
      sponsor: 'montgomery',
      summary: 'Decide whether SHAEF backs a Broad Front, Monty’s Northern Thrust, or Patton’s Breakout.',
      dialogue: [
        {
          speaker: 'montgomery',
          speakerName: COMMANDER_META.montgomery.name,
          portraitId: 'montgomery',
          quote:
            'Give 21st Army Group priority on petrol and we can unhinge the entire northern German line in one tidy stroke.',
        },
        {
          speaker: 'patton',
          speakerName: COMMANDER_META.patton.name,
          portraitId: 'patton',
          quote:
            'Like hell, Monty! Third Army has open country ahead — cut our gas and you hand Jerry a week to dig in!',
        },
      ],
      options: [
        {
          id: 'broad_front',
          label: 'Hold the Broad Front',
          effectSummary: '+3% Theater Fuel • Balanced coalition morale; Monty & Patton slightly grumble.',
          favoredCommander: 'bradley',
        },
        {
          id: 'monty_northern',
          label: 'Back Monty’s Northern Thrust',
          effectSummary: '21st AG gets +5% attack focus next turn • Pleases Montgomery, annoys Patton.',
          favoredCommander: 'montgomery',
        },
        {
          id: 'patton_breakout',
          label: 'Fuel Patton’s Breakout',
          effectSummary: 'Third Army gets +5% attack focus next turn • Fires up Patton, cools Montgomery.',
          favoredCommander: 'patton',
        },
      ],
      snubbedQuote:
        'Montgomery: "Sidestepping the petrol priority again, Ike? My columns cannot advance on promises."',
    },
    {
      id: 'objectives_tempo',
      title: 'Offensive Tempo vs. Consolidation',
      shortTag: 'TEMPO',
      urgent: view.turn === 2 || view.weather === 'rain_mud' || view.weather === 'snow_freeze',
      urgentReason:
        view.turn === 2
          ? 'Breakout tempo decision'
          : view.weather === 'rain_mud' || view.weather === 'snow_freeze'
            ? 'Bad weather straining units'
            : undefined,
      sponsor: 'patton',
      summary: 'Push hard to keep OB West off balance, or pause to rest divisions and build up fuel reserves.',
      dialogue: [
        {
          speaker: 'patton',
          speakerName: COMMANDER_META.patton.name,
          portraitId: 'patton',
          quote:
            'Hold them by the nose and kick them in the pants! Every day we rest is another day of German mines and concrete.',
        },
        {
          speaker: 'bradley',
          speakerName: COMMANDER_META.bradley.name,
          portraitId: 'bradley',
          quote:
            'My rifle companies are tired, Ike. A brief consolidation lets us top off fuel and shake off fatigue before the next push.',
        },
      ],
      options: [
        {
          id: 'all_out_push',
          label: 'Order Relentless Tempo',
          effectSummary: '+5% theater attack directive for 1 turn • Pleases Patton & Washington.',
          favoredCommander: 'patton',
        },
        {
          id: 'consolidate_supply',
          label: 'Consolidate & Refit Forward Units',
          effectSummary: '+6% Fuel & -8 fatigue across active Allied divisions • Pleases Bradley & Monty.',
          favoredCommander: 'bradley',
        },
      ],
      snubbedQuote:
        'Patton: "If SHAEF won’t set the tempo at this table, Third Army will set it at the front."',
    },
    {
      id: 'air_support',
      title: 'Air Power: Close Support vs. Strategic Bombing',
      shortTag: 'AIR PRIORITY',
      urgent: airUrgent,
      urgentReason: airUrgent ? 'Air command friction / raids active' : undefined,
      sponsor: 'bradley',
      summary: 'Balance tactical Close Air Support for the Army Groups against Strategic Bombing.',
      dialogue: [
        {
          speaker: 'bradley',
          speakerName: COMMANDER_META.bradley.name,
          portraitId: 'bradley',
          quote:
            'Our infantry needs fighter-bombers over the front line, not just heavy bombers pounding distant marshaling yards.',
        },
        {
          speaker: 'montgomery',
          speakerName: COMMANDER_META.montgomery.name,
          portraitId: 'montgomery',
          quote:
            'Agreed — tactical air cover breaks up Panzer counterattacks before they ever reach our gun lines.',
        },
      ],
      options: [
        {
          id: 'tactical_cas',
          label: 'Prioritize Army Group Close Air Support',
          effectSummary: '+4% Rear Stability & boosts Army Group confidence • Strains Air Barons.',
          favoredCommander: 'bradley',
        },
        {
          id: 'strategic_bombing',
          label: 'Protect Strategic Bomber Autonomy',
          effectSummary: 'Strengthens Air Command & Coalition cohesion • Ground commanders grumble.',
        },
      ],
      snubbedQuote:
        'Bradley: "We still haven’t settled who gets priority on the air wings when the weather clears."',
    },
    {
      id: 'coalition_press',
      title: 'Coalition Harmony & Press Credit',
      shortTag: 'COALITION',
      urgent: pressUrgent,
      urgentReason: pressUrgent ? 'Visible command & press friction' : undefined,
      sponsor: 'montgomery',
      summary: 'Manage Anglo-American press credit, ego clashes, and rear-area political stability.',
      dialogue: [
        {
          speaker: 'montgomery',
          speakerName: COMMANDER_META.montgomery.name,
          portraitId: 'montgomery',
          quote:
            'London newspapers feel 21st Army Group’s role is being glossed over while the Americans take the headlines.',
        },
        {
          speaker: 'bradley',
          speakerName: COMMANDER_META.bradley.name,
          portraitId: 'bradley',
          quote:
            'And our boys in 12th Army Group are carrying the widest front, Ike. Keep the communiqués square.',
        },
      ],
      options: [
        {
          id: 'joint_credit',
          label: 'Issue Joint Allied Credit Communiqué',
          effectSummary: 'Smooths coalition friction across Monty, Bradley & Devers; +3% Rear Stability.',
        },
        {
          id: 'public_reprimand',
          label: 'Enforce Strict SHAEF Press Discipline',
          effectSummary: '+5% Rear Stability & pleases Washington • Cools Montgomery & Patton.',
        },
      ],
      snubbedQuote:
        'Montgomery: "Very well, Ike — though Fleet Street will not stay quiet for long."',
    },
    {
      id: 'reinforcements_ports',
      title: 'Replacements & Deep-Water Ports',
      shortTag: 'PORTS & RP',
      urgent: portsUrgent,
      urgentReason: scheldtBlocked
        ? 'Antwerp port blocked by Scheldt'
        : portsUrgent
          ? `${String(depletedDivs)} battered divisions`
          : undefined,
      sponsor: 'bradley',
      summary: 'Direct SHAEF logistical effort toward rushing infantry replacements or accelerating port supply.',
      dialogue: [
        {
          speaker: 'bradley',
          speakerName: COMMANDER_META.bradley.name,
          portraitId: 'bradley',
          quote:
            'Rifle platoons are wearing thin. Push extra replacement drafts forward before the next German line.',
        },
        {
          speaker: 'montgomery',
          speakerName: COMMANDER_META.montgomery.name,
          portraitId: 'montgomery',
          quote:
            'Divisions cannot fight without tonnage — deep-water port clearance must stay our number-one logistical task.',
        },
      ],
      options: [
        {
          id: 'priority_replacements',
          label: 'Rush Replacement Drafts Forward',
          effectSummary: '+12 Replacement Points (RP) immediately • Pleases Bradley & Devers.',
          favoredCommander: 'bradley',
        },
        {
          id: 'port_clearance',
          label: 'Prioritize Port & Supply Throughput',
          effectSummary: '+6% Theater Fuel & +4% Rear Stability • Pleases Montgomery.',
          favoredCommander: 'montgomery',
        },
      ],
      snubbedQuote:
        'Bradley: "Our depleted divisions still need fresh drafts, Ike — don’t let that slip."',
    },
  ];

  return {
    info,
    attendees,
    topics,
  };
}

/**
 * Builds the upgraded 1-on-1 Commander's Flight Sit-Down cards for Montgomery,
 * Bradley, Patton, and Devers (1/turn).
 */
export function buildOneOnOneSitDownCards(
  view: PublicCampaignView,
): readonly OneOnOneCommanderCard[] {
  const keys: readonly ArmyGroupCommanderKey[] = ['montgomery', 'bradley', 'patton', 'devers'];
  const deversReady = isDeversActive(view);

  return keys.map((commander) => {
    const meta = COMMANDER_META[commander];
    const mood = deriveQualitativeMood(commander, view.commandClimateCues);
    const available = commander !== 'devers' || deversReady;

    const topConcern =
      commander === 'montgomery'
        ? mood === 'FRICTION'
          ? 'Clipped cables over northern logistics priority — a personal visit will steady 21st AG.'
          : 'Ready to coordinate 21st Army Group’s next methodical push along the Channel flank.'
        : commander === 'bradley'
          ? mood === 'GUARDED'
            ? 'Quiet unease at 12th Army Group HQ — reassure Bradley and align his corps priorities.'
            : 'Holding the broad center; welcomes either offensive backing or rest for tired infantry.'
          : commander === 'patton'
            ? mood === 'FRICTION'
              ? 'Openly impatient to exploit — either unleash Third Army or cool his temper in person.'
              : 'Eager for mobile exploitation across the flank as soon as fuel is available.'
            : available
              ? '6th Army Group advancing from Southern France; coordinate supply and flank link-up.'
              : view.overlordPlan.commitDragoon
                ? 'Activates on Turn 9 when Operation Dragoon lands in Southern France.'
                : 'Operation Dragoon was cancelled in your Overlord plan.';

    return {
      commander,
      name: meta.name,
      shortName: meta.shortName,
      commandTitle: meta.commandTitle,
      portraitId: meta.portraitId,
      available,
      unavailableReason: available ? undefined : topConcern,
      mood,
      topConcern,
      directives: [
        {
          directive: 'push',
          label: 'Back Their Offensive Push',
          effectSummary: '+5% attack bonus for their Army Group next turn + personal Trust boost.',
        },
        {
          directive: 'refit',
          label: 'Smooth Friction & Refit Units',
          effectSummary: 'Stronger coalition Trust recovery + -10 fatigue across their active divisions.',
        },
      ],
    };
  });
}

/**
 * Applies a resolved Joint Allied Commanders Conference deterministically to CampaignState.
 */
export function applyCommanderConference(
  state: CampaignState,
  conferenceKey: string,
  decisions: readonly { readonly topicId: CommanderAgendaTopicId; readonly optionId: string }[],
  skippedUrgentTopics: readonly CommanderAgendaTopicId[],
): { readonly ok: boolean; readonly events: readonly GameEvent[]; readonly error?: string } {
  if (state.activeEventsTriggered.includes(conferenceKey)) {
    return { ok: false, events: [], error: 'This Commanders Conference has already been adjourned.' };
  }
  if (decisions.length !== 2) {
    return {
      ok: false,
      events: [],
      error: 'Select and decide exactly 2 agenda topics before adjourning the conference.',
    };
  }
  const seenTopics = new Set<string>();
  for (const d of decisions) {
    if (seenTopics.has(d.topicId)) {
      return { ok: false, events: [], error: 'Duplicate agenda topic selected.' };
    }
    seenTopics.add(d.topicId);
  }

  const { commanders } = state.hiddenRelationships;
  const summaryParts: string[] = [];

  for (const decision of decisions) {
    switch (decision.topicId) {
      case 'fuel_main_effort': {
        if (decision.optionId === 'monty_northern') {
          state.armyGroupVisitBonus = 'montgomery';
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel + 8);
          commanders.montgomery.personalFriction = clampTrust(
            commanders.montgomery.personalFriction - 6,
          );
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel - 5);
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel - 3);
          summaryParts.push('backed Montgomery’s Northern Thrust');
        } else if (decision.optionId === 'patton_breakout') {
          state.armyGroupVisitBonus = 'patton';
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel + 8);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel - 5);
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 3);
          summaryParts.push('fueled Patton’s Third Army Breakout');
        } else {
          state.fuelPool = clampPct(state.fuelPool + 3);
          state.hiddenRelationships.coalitionCohesion = clampTrust(
            state.hiddenRelationships.coalitionCohesion + 4,
          );
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 3);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel - 2);
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel - 2);
          summaryParts.push('held the Broad Front strategy');
        }
        break;
      }

      case 'objectives_tempo': {
        if (decision.optionId === 'all_out_push') {
          if (state.shellRationModTurns <= 0 || state.shellRationAttackDelta < 0.05) {
            state.shellRationModTurns = Math.max(state.shellRationModTurns, 1);
            state.shellRationAttackDelta = 0.05;
          }
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel + 5);
          commanders.washington.trustLevel = clampTrust(commanders.washington.trustLevel + 4);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel - 3);
          summaryParts.push('ordered relentless offensive tempo (+5% attack)');
        } else {
          state.fuelPool = clampPct(state.fuelPool + 6);
          for (const corps of state.corps) {
            if (corps.side !== 'allies') continue;
            for (const div of corps.divisions) {
              if (!isActiveDivision(div)) continue;
              div.fatigue = Math.max(0, div.fatigue - 8);
            }
          }
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel + 6);
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 4);
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel - 4);
          summaryParts.push('consolidated fuel (+6%) and rested frontline divisions');
        }
        break;
      }

      case 'air_support': {
        if (decision.optionId === 'tactical_cas') {
          state.rearAreaStability = clampPct(state.rearAreaStability + 4);
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 5);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel + 5);
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel + 4);
          commanders.airBarons.trustLevel = clampTrust(commanders.airBarons.trustLevel - 6);
          summaryParts.push('prioritized Army Group Close Air Support');
        } else {
          commanders.airBarons.trustLevel = clampTrust(commanders.airBarons.trustLevel + 8);
          state.hiddenRelationships.coalitionCohesion = clampTrust(
            state.hiddenRelationships.coalitionCohesion + 4,
          );
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel - 3);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel - 3);
          summaryParts.push('protected Strategic Bomber autonomy');
        }
        break;
      }

      case 'coalition_press': {
        if (decision.optionId === 'joint_credit') {
          state.hiddenRelationships.coalitionCohesion = clampTrust(
            state.hiddenRelationships.coalitionCohesion + 7,
          );
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel + 5);
          commanders.montgomery.personalFriction = clampTrust(
            commanders.montgomery.personalFriction - 8,
          );
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 4);
          commanders.devers.trustLevel = clampTrust(commanders.devers.trustLevel + 4);
          state.rearAreaStability = clampPct(state.rearAreaStability + 3);
          summaryParts.push('issued a Joint Allied Credit communiqué');
        } else {
          state.rearAreaStability = clampPct(state.rearAreaStability + 5);
          commanders.washington.trustLevel = clampTrust(commanders.washington.trustLevel + 5);
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 4);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel - 4);
          commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel - 3);
          summaryParts.push('enforced strict SHAEF press discipline');
        }
        break;
      }

      case 'reinforcements_ports': {
        if (decision.optionId === 'priority_replacements') {
          state.replacementPoints += 12;
          commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel + 4);
          commanders.devers.trustLevel = clampTrust(commanders.devers.trustLevel + 4);
          summaryParts.push('rushed +12 Replacement Points forward');
        } else {
          state.fuelPool = clampPct(state.fuelPool + 6);
          state.rearAreaStability = clampPct(state.rearAreaStability + 4);
          commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel + 5);
          summaryParts.push('prioritized port throughput (+6% fuel)');
        }
        break;
      }
    }
  }

  // Mild simmer penalty for unpicked URGENT agenda topics
  const snubbedNotes: string[] = [];
  for (const skipped of skippedUrgentTopics) {
    if (seenTopics.has(skipped)) continue;
    if (skipped === 'fuel_main_effort' || skipped === 'coalition_press') {
      commanders.montgomery.trustLevel = clampTrust(commanders.montgomery.trustLevel - 3);
      commanders.montgomery.personalFriction = clampTrust(
        commanders.montgomery.personalFriction + 4,
      );
      snubbedNotes.push('Montgomery objected to deferring ' + skipped.replace(/_/g, ' '));
    } else if (skipped === 'objectives_tempo') {
      commanders.patton.trustLevel = clampTrust(commanders.patton.trustLevel - 3);
      snubbedNotes.push('Patton chafed at deferring offensive tempo');
    } else {
      commanders.bradley.trustLevel = clampTrust(commanders.bradley.trustLevel - 3);
      snubbedNotes.push('Bradley noted unresolved concern over ' + skipped.replace(/_/g, ' '));
    }
  }

  state.activeEventsTriggered.push(conferenceKey);
  state.battleLog.push(
    `Allied Commanders Conference adjourned: Eisenhower ${summaryParts.join(' and ')}.${
      snubbedNotes.length > 0 ? ` (${snubbedNotes.join('; ')}.)` : ''
    }`,
  );

  return {
    ok: true,
    events: [
      {
        turn: state.turn,
        phase: state.phase,
        type: 'COMMANDER_CONFERENCE_RESOLVED',
        payload: {
          conferenceKey,
          topics: decisions.map((d) => `${d.topicId}:${d.optionId}`),
          skippedUrgentCount: skippedUrgentTopics.length,
        },
      },
    ],
  };
}

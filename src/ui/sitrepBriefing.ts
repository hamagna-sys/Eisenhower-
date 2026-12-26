// Pure, DOM-free SHAEF Morning Staff Meeting Digest Builder (V2 #1 + V2 #6).
// Organizes each turn's briefing across the 6 fixed historical SHAEF officers:
// 1. Lt. Gen. Walter Bedell Smith (Chief of Staff — Overnight Headlines, Agenda & Cables)
// 2. Maj. Gen. Harold Bull (G-3 Operations — Frontline, Battles, Captures & Objectives)
// 3. Maj. Gen. Kenneth Strong (G-2 Intelligence — OB West Posture, Axis Moves & Contacts)
// 4. Lt. Gen. Humfrey Gale (G-4 Logistics — Weather Ground Impact, Fuel, Ports & Supply)
// 5. ACM Arthur Tedder (Deputy / Air — Air Weather Sortie %, Wings & Air Alerts)
// 6. Maj. Gen. Ray Barker (G-1 Personnel — Reinforcements, RP, Depleted & Destroyed Units)
//
// STRICT FIREWALL: Accepts ONLY PublicCampaignView (hiddenRelationships stripped).
// Never emits numeric Trust scores, <meter>/<progress>, or hidden relationship field names.

import { ANTWERP_HEX, PARIS_HEX, SCHELDT_ESTUARY_HEXES } from '../engine/types.ts';
import type {
  CommanderPortraitId,
  DispatchMessage,
  HexCoord,
  LandingSite,
  PublicCampaignView,
  WeatherType,
} from '../engine/types.ts';
import {
  getHex,
  hexDistance,
  isActiveDivision,
  isScheldtCleared,
} from '../engine/hexMath.ts';
import type { HqSupplyTab } from './HqSupplyDrawer.tsx';

export type BriefingTone = 'good' | 'warn' | 'crit' | 'navy';

export type StaffSeatId =
  | 'bedell_smith'
  | 'bull'
  | 'strong'
  | 'lee'
  | 'tedder'
  | 'grasett';

export type AgendaStatus = 'URGENT' | 'ACTION' | 'CLEAR';

export type DigestCategory =
  | 'COMBAT'
  | 'CAPTURE'
  | 'AXIS'
  | 'REINFORCEMENTS'
  | 'LOGISTICS'
  | 'AIR'
  | 'INTEL';

export interface MapJumpTarget {
  readonly col: number;
  readonly row: number;
  readonly label: string;
}

export interface BriefingEventItem {
  readonly id: string;
  readonly category: DigestCategory;
  readonly tone: BriefingTone;
  readonly text: string;
  readonly seatId: StaffSeatId;
}

export interface OfficerMetric {
  readonly label: string;
  readonly value: string;
  readonly tone: BriefingTone;
}

export interface OfficerHighlight {
  readonly id: string;
  readonly tone: BriefingTone;
  readonly title: string;
  readonly detail: string;
  readonly mapJump?: MapJumpTarget;
  readonly hqTab?: HqSupplyTab;
  readonly hqLabel?: string;
}

export interface OfficerBriefing {
  readonly seatId: StaffSeatId;
  readonly officerName: string;
  readonly shortName: string;
  readonly roleShort: string;
  readonly roleFull: string;
  readonly portraitId: CommanderPortraitId;
  readonly status: AgendaStatus;
  readonly agendaSummary: string;
  readonly headline: string;
  readonly narrative: string;
  readonly metrics: readonly OfficerMetric[];
  readonly events: readonly BriefingEventItem[];
  readonly emptyEventsText: string;
  readonly highlights: readonly OfficerHighlight[];
}

export interface OvernightHeadline {
  readonly id: string;
  readonly tone: BriefingTone;
  readonly text: string;
  readonly seatId: StaffSeatId;
}

export interface FrontSnapshot {
  readonly alliedVP: number;
  readonly activeAlliedDivisions: number;
  readonly suppliedDivisions: number;
  readonly lowFuelDivisions: number;
  readonly outOfSupplyDivisions: number;
  readonly outOfCommandDivisions: number;
  readonly depletedDivisions: number;
  readonly destroyedDivisions: number;
  readonly spottedAxisDivisions: number;
  readonly activePortsCount: number;
  readonly totalPortCapacity: number;
  readonly nextObjectives: readonly MapJumpTarget[];
}

export interface MorningBriefingDigest {
  readonly isOpeningTurn: boolean;
  readonly overnightHeadlines: readonly OvernightHeadline[];
  readonly frontSnapshot: FrontSnapshot;
  readonly officers: readonly OfficerBriefing[];
  readonly allRecentEvents: readonly BriefingEventItem[];
}

const LANDING_SITE_NAMES: Readonly<Record<LandingSite, string>> = {
  normandy: 'Normandy',
  pas_de_calais: 'Pas-de-Calais',
  brittany: 'Brittany',
  flanders: 'Flanders',
};

const LANDING_SITE_COORDS: Readonly<Record<LandingSite, HexCoord>> = {
  normandy: { col: 10, row: 15 },
  pas_de_calais: { col: 15, row: 10 },
  brittany: { col: 5, row: 17 },
  flanders: { col: 17, row: 9 },
};

const LANDING_SITE_OPENING_OBJECTIVE: Readonly<Record<LandingSite, string>> = {
  normandy:
    'Expand the Normandy lodgment, link the US and British beaches, and drive northwest to capture the deep-water port of Cherbourg.',
  pas_de_calais:
    'Break through heavy Atlantic Wall coastal defenses, secure Calais and Boulogne ports, and brace for immediate Panzer counterattacks.',
  brittany:
    'Seize the Brittany ports (Brest and Lorient) immediately to establish deep-water supply, then push east before Axis reserves seal the peninsula.',
  flanders:
    'Hold the coastal lodgment under stretched fighter cover and drive inland toward Antwerp and the Belgian plain.',
};

const WEATHER_GROUND_INFO: Readonly<
  Record<WeatherType, { readonly label: string; readonly detail: string; readonly tone: BriefingTone }>
> = {
  clear: {
    label: 'DRY ROADS • NORMAL MOVEMENT',
    detail: 'Dry ground allows full movement rates and normal truck/rail supply flow.',
    tone: 'good',
  },
  overcast: {
    label: 'OVERCAST • NORMAL GROUND',
    detail: 'Cloud cover does not slow ground columns or supply convoys.',
    tone: 'good',
  },
  rain_mud: {
    label: 'RAIN & MUD • +1 MP COST',
    detail: 'Muddy roads add +1 MP to movement across the front — expect slower advances.',
    tone: 'warn',
  },
  snow_freeze: {
    label: 'SNOW & FREEZE • WINTER ATTRITION',
    detail: 'Freezing weather strains vehicles and troops unless Winter Readiness is kept high.',
    tone: 'crit',
  },
};

const WEATHER_AIR_INFO: Readonly<
  Record<
    WeatherType,
    { readonly sortiePct: number; readonly label: string; readonly detail: string; readonly tone: BriefingTone }
  >
> = {
  clear: {
    sortiePct: 100,
    label: 'CLEAR SKIES • 100% SORTIES',
    detail: 'Full Allied air superiority available for Close Air Support, interdiction, and strategic bombing.',
    tone: 'good',
  },
  overcast: {
    sortiePct: 30,
    label: 'OVERCAST • 30% SORTIES',
    detail: 'Heavy cloud cuts Allied air operations to 30% effectiveness this turn.',
    tone: 'navy',
  },
  rain_mud: {
    sortiePct: 10,
    label: 'RAIN & STORMS • 10% SORTIES',
    detail: 'Low ceiling grounds almost all tactical and strategic air wings (10% sorties).',
    tone: 'warn',
  },
  snow_freeze: {
    sortiePct: 20,
    label: 'SNOW & ICE • 20% SORTIES',
    detail: 'Iced airfields and low visibility cut Allied air operations to 20% effectiveness.',
    tone: 'warn',
  },
};

function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1
    ? `${String(count)} ${singular}`
    : `${String(count)} ${plural ?? `${singular}s`}`;
}

/**
 * Replaces raw internal corps/division IDs (e.g. `corps_vi_us`, `div_1_inf_us`) inside engine
 * battle log lines with readable names from the live campaign view.
 */
export function humanizeLogEntry(
  raw: string,
  corpsNameById: ReadonlyMap<string, string>,
  divNameById?: ReadonlyMap<string, string>,
): string {
  let text = raw.trim();
  if (text.length === 0) return text;

  text = text.replace(/\bcorps_[a-z0-9_]+\b/g, (match) => {
    const known = corpsNameById.get(match);
    if (known !== undefined) return known;
    return match
      .replace(/^corps_/, '')
      .split('_')
      .map((part) => part.toUpperCase())
      .join(' ');
  });

  text = text.replace(/\bdiv_[a-z0-9_]+\b/g, (match) => {
    const known = divNameById?.get(match);
    if (known !== undefined) return known;
    return match
      .replace(/^div_/, '')
      .split('_')
      .map((part) => part.toUpperCase())
      .join(' ');
  });

  return text;
}

function classifyLogEntry(text: string): {
  category: DigestCategory;
  tone: BriefingTone;
  seatId: StaffSeatId;
} {
  const lower = text.toLowerCase();

  if (
    lower.includes('bodenplatte') ||
    lower.includes('air ') ||
    lower.includes('bomber') ||
    lower.includes('luftwaffe') ||
    lower.includes('carpet') ||
    lower.includes('interdict')
  ) {
    const isBad = lower.includes('bodenplatte') || lower.includes('luftwaffe') || lower.includes('cut');
    return { category: 'AIR', tone: isBad ? 'crit' : 'navy', seatId: 'tedder' };
  }

  if (
    lower.includes('reinforcement') ||
    lower.includes('draft arrived') ||
    lower.includes('arrived in theater') ||
    lower.includes('ordnance requisition completed') ||
    lower.includes('replacement')
  ) {
    return { category: 'REINFORCEMENTS', tone: 'good', seatId: 'grasett' };
  }

  if (
    lower.includes('ob west') ||
    lower.includes('counterattack') ||
    lower.includes('axis ') ||
    lower.includes('panzer') ||
    lower.includes('g-2') ||
    lower.includes('ultra')
  ) {
    return { category: 'AXIS', tone: 'crit', seatId: 'strong' };
  }

  if (
    lower.includes('mulberry') ||
    lower.includes('port') ||
    lower.includes('fuel') ||
    lower.includes('supply') ||
    lower.includes('winter') ||
    lower.includes('shell') ||
    lower.includes('scheldt')
  ) {
    const isNegative =
      lower.includes('storm') ||
      lower.includes('gale') ||
      lower.includes('shortage') ||
      lower.includes('ration') ||
      lower.includes('cut') ||
      lower.includes('block');
    return { category: 'LOGISTICS', tone: isNegative ? 'warn' : 'navy', seatId: 'lee' };
  }

  if (
    lower.includes('liberated') ||
    lower.includes('captured') ||
    lower.includes('seized') ||
    lower.includes('remagen')
  ) {
    const isAxisGain = lower.includes('axis') || lower.includes('ob west');
    return {
      category: 'CAPTURE',
      tone: isAxisGain ? 'crit' : 'good',
      seatId: isAxisGain ? 'strong' : 'bull',
    };
  }

  if (
    lower.includes('attack') ||
    lower.includes('assault') ||
    lower.includes('retreat') ||
    lower.includes('shattered') ||
    lower.includes('eliminated') ||
    lower.includes('repulsed') ||
    lower.includes('battle') ||
    lower.includes('airborne')
  ) {
    const isBad =
      lower.includes('repulsed') || (lower.includes('allied') && lower.includes('eliminated'));
    return { category: 'COMBAT', tone: isBad ? 'warn' : 'navy', seatId: 'bull' };
  }

  return { category: 'INTEL', tone: 'navy', seatId: 'strong' };
}

/**
 * Resolves a meaningful map location for a SHAEF cable so the player can tap
 * "SHOW ON MAP" directly from a dispatch card.
 */
export function resolveDispatchMapJump(
  dispatch: DispatchMessage,
  view: PublicCampaignView,
): MapJumpTarget | undefined {
  const haystack = `${dispatch.subject} ${dispatch.body}`.toLowerCase();

  if (haystack.includes('antwerp') || haystack.includes('scheldt')) {
    return { col: ANTWERP_HEX.col, row: ANTWERP_HEX.row, label: 'Antwerp & Scheldt' };
  }
  if (haystack.includes('paris')) {
    return { col: PARIS_HEX.col, row: PARIS_HEX.row, label: 'Paris' };
  }
  if (haystack.includes('remagen') && view.remagenIntactHex !== null) {
    return {
      col: view.remagenIntactHex.col,
      row: view.remagenIntactHex.row,
      label: 'Remagen Bridge',
    };
  }

  // Match any named city on the map mentioned in the cable
  for (const hex of view.hexes) {
    if (hex.cityName !== undefined && hex.cityName.length >= 4) {
      if (haystack.includes(hex.cityName.toLowerCase())) {
        return { col: hex.col, row: hex.row, label: hex.cityName };
      }
    }
  }

  // Fallback for Montgomery / Patton / Bradley / Devers cables: jump to their forwardmost corps HQ
  const agKey =
    haystack.includes('montgomery') || haystack.includes('21st')
      ? 'ag_21uk'
      : haystack.includes('patton') || haystack.includes('third army') || haystack.includes('bradley')
        ? 'ag_12us'
        : haystack.includes('devers') || haystack.includes('6th') || haystack.includes('dragoon')
          ? 'ag_6us'
          : null;

  if (agKey !== null) {
    const matchCorps = view.corps.find(
      (c) => c.side === 'allies' && c.armyGroup === agKey && c.divisions.some(isActiveDivision),
    );
    if (matchCorps !== undefined) {
      return { col: matchCorps.col, row: matchCorps.row, label: matchCorps.name };
    }
  }

  return undefined;
}

export function buildMorningBriefingDigest(
  view: PublicCampaignView,
  recentLogEntries?: readonly string[],
): MorningBriefingDigest {
  const isOpeningTurn = view.turn <= 1;

  // Build readable name lookup maps for log humanization
  const corpsNameById = new Map<string, string>();
  const divNameById = new Map<string, string>();
  for (const corps of view.corps) {
    corpsNameById.set(corps.id, corps.name);
    for (const div of corps.divisions) {
      divNameById.set(div.id, div.name);
    }
  }

  // Gather active Allied & Axis divisions and live front metrics
  const alliedActiveDivs: Array<{
    name: string;
    col: number;
    row: number;
    strength: number;
    supplyStatus: string;
    inCommandRadius: boolean;
  }> = [];
  const axisActiveDivs: Array<{
    name: string;
    col: number;
    row: number;
    type: string;
    strength: number;
  }> = [];

  for (const corps of view.corps) {
    for (const div of corps.divisions) {
      if (!isActiveDivision(div)) continue;
      if (div.side === 'allies') {
        alliedActiveDivs.push({
          name: div.name,
          col: div.col,
          row: div.row,
          strength: div.strength,
          supplyStatus: div.supplyStatus,
          inCommandRadius: div.inCommandRadius,
        });
      } else {
        axisActiveDivs.push({
          name: div.name,
          col: div.col,
          row: div.row,
          type: div.type,
          strength: div.strength,
        });
      }
    }
  }

  // Axis divisions within G-2 frontline contact range (<= 3 hexes of any Allied division)
  const spottedAxis = axisActiveDivs.filter((ax) =>
    alliedActiveDivs.some(
      (al) => hexDistance({ col: ax.col, row: ax.row }, { col: al.col, row: al.row }) <= 3,
    ),
  );

  let suppliedDivisions = 0;
  let lowFuelDivisions = 0;
  let outOfSupplyDivisions = 0;
  let outOfCommandDivisions = 0;
  const depletedList: typeof alliedActiveDivs = [];
  const oosList: typeof alliedActiveDivs = [];
  const oocList: typeof alliedActiveDivs = [];

  for (const d of alliedActiveDivs) {
    if (d.supplyStatus === 'supplied') suppliedDivisions += 1;
    else if (d.supplyStatus === 'low_fuel') lowFuelDivisions += 1;
    else {
      outOfSupplyDivisions += 1;
      oosList.push(d);
    }
    if (!d.inCommandRadius) {
      outOfCommandDivisions += 1;
      oocList.push(d);
    }
    if (d.strength < 70) {
      depletedList.push(d);
    }
  }

  depletedList.sort((a, b) => a.strength - b.strength);

  const destroyedAllied = view.destroyedDivisions.filter((d) => d.side === 'allies');

  let alliedVP = 0;
  let activePortsCount = 0;
  let totalPortCapacity = 0;
  const uncapturedVpCities: Array<{ name: string; vp: number; col: number; row: number }> = [];

  for (const hex of view.hexes) {
    if (hex.owner === 'allies') {
      alliedVP += hex.vpValue;
      if (hex.portActive && hex.portCapacity > 0) {
        activePortsCount += 1;
        totalPortCapacity += hex.portCapacity;
      }
    } else if (hex.vpValue > 0 && hex.cityName !== undefined) {
      uncapturedVpCities.push({
        name: hex.cityName,
        vp: hex.vpValue,
        col: hex.col,
        row: hex.row,
      });
    }
  }

  // Sort nearest western objectives first
  uncapturedVpCities.sort((a, b) => a.col - b.col || b.vp - a.vp);
  const nextObjectives: readonly MapJumpTarget[] = uncapturedVpCities.slice(0, 3).map((c) => ({
    col: c.col,
    row: c.row,
    label: c.name,
  }));

  const frontSnapshot: FrontSnapshot = {
    alliedVP,
    activeAlliedDivisions: alliedActiveDivs.length,
    suppliedDivisions,
    lowFuelDivisions,
    outOfSupplyDivisions,
    outOfCommandDivisions,
    depletedDivisions: depletedList.length,
    destroyedDivisions: destroyedAllied.length,
    spottedAxisDivisions: spottedAxis.length,
    activePortsCount,
    totalPortCapacity,
    nextObjectives,
  };

  // Parse & categorize recent log entries
  const rawEvents =
    recentLogEntries !== undefined
      ? recentLogEntries
      : isOpeningTurn
        ? []
        : view.battleLog.slice(-8);

  const allRecentEvents: BriefingEventItem[] = rawEvents
    .map((raw) => humanizeLogEntry(raw, corpsNameById, divNameById))
    .filter((line) => line.length > 0)
    .slice(-10)
    .reverse()
    .map((text, idx) => {
      const { category, tone, seatId } = classifyLogEntry(text);
      return {
        id: `evt_${String(idx)}`,
        category,
        tone,
        text,
        seatId,
      };
    });

  const eventsBySeat = (seatId: StaffSeatId): readonly BriefingEventItem[] =>
    allRecentEvents.filter((e) => e.seatId === seatId);

  const pendingCables = view.dispatches.filter((d) => d.requiresReply && !d.resolved);
  const siteName = LANDING_SITE_NAMES[view.overlordPlan.landingSite];
  const siteCoord = LANDING_SITE_COORDS[view.overlordPlan.landingSite];
  const antwerpTile = getHex(view.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
  const scheldtBlocked =
    antwerpTile !== undefined &&
    antwerpTile.owner === 'allies' &&
    !antwerpTile.portActive &&
    !isScheldtCleared(view);

  // Air wings math
  let assignedCorpsAir = 0;
  for (const c of view.corps) {
    if (c.side === 'allies') assignedCorpsAir += c.attachedAirWings;
  }
  let assignedMissionAir = 0;
  for (const m of view.activeAirMissions) {
    assignedMissionAir += m.wingsCommitted;
  }
  const committedWings = view.airStrategicBombingWings + assignedCorpsAir + assignedMissionAir;
  const unassignedWings = Math.max(0, view.airWingsTotal - committedWings);

  // -------------------------------------------------------------------------
  // Officer 2: Maj. Gen. Harold Bull (G-3 Operations)
  // -------------------------------------------------------------------------
  const bullEvents = eventsBySeat('bull');
  const bullStatus: AgendaStatus =
    view.remagenIntactHex !== null
      ? 'URGENT'
      : outOfCommandDivisions > 0 || bullEvents.some((e) => e.tone === 'warn')
        ? 'ACTION'
        : isOpeningTurn
          ? 'ACTION'
          : 'CLEAR';

  const bullHighlights: OfficerHighlight[] = [];
  if (view.remagenIntactHex !== null) {
    bullHighlights.push({
      id: 'remagen',
      tone: 'crit',
      title: 'Intact Rhine Bridge Spotted!',
      detail: `Bridge at (${String(view.remagenIntactHex.col)},${String(view.remagenIntactHex.row)}) is still standing — rush units across before OB West demolishes it.`,
      mapJump: {
        col: view.remagenIntactHex.col,
        row: view.remagenIntactHex.row,
        label: 'Intact Rhine Bridge',
      },
    });
  }
  if (nextObjectives.length > 0) {
    const primaryObj = nextObjectives[0];
    if (primaryObj !== undefined) {
      bullHighlights.push({
        id: 'primary_obj',
        tone: 'navy',
        title: `Primary Objective: ${primaryObj.label}`,
        detail:
          nextObjectives.length > 1
            ? `Next VP cities in sequence: ${nextObjectives.map((o) => o.label).join(' → ')}.`
            : `Capture ${primaryObj.label} to advance Allied victory progress.`,
        mapJump: primaryObj,
      });
    }
  }
  if (oocList.length > 0) {
    const firstOoc = oocList[0];
    if (firstOoc !== undefined) {
      bullHighlights.push({
        id: 'ooc_divs',
        tone: 'warn',
        title: `${pluralize(oocList.length, 'Division')} Outside Corps HQ Range`,
        detail: `${firstOoc.name} and any other out-of-command units take combat and movement penalties until their Corps HQ moves closer.`,
        mapJump: { col: firstOoc.col, row: firstOoc.row, label: firstOoc.name },
      });
    }
  }
  if (isOpeningTurn && bullHighlights.length < 2) {
    bullHighlights.push({
      id: 'beachhead_focus',
      tone: 'good',
      title: `${siteName} Beachhead Lodgment`,
      detail: LANDING_SITE_OPENING_OBJECTIVE[view.overlordPlan.landingSite],
      mapJump: { col: siteCoord.col, row: siteCoord.row, label: `${siteName} Beachhead` },
    });
  }

  const bullBriefing: OfficerBriefing = {
    seatId: 'bull',
    officerName: 'Maj. Gen. Harold R. Bull',
    shortName: 'BULL',
    roleShort: 'G-3 OPS',
    roleFull: 'G-3 Operations',
    portraitId: 'h_bull',
    status: bullStatus,
    agendaSummary: isOpeningTurn
      ? `${siteName} lodgment open — drive for ${nextObjectives[0]?.label ?? 'inland ports'}`
      : view.remagenIntactHex !== null
        ? 'Intact Rhine bridge open — immediate crossing opportunity'
        : outOfCommandDivisions > 0
          ? `${String(alliedVP)}/100 VP held • ${pluralize(outOfCommandDivisions, 'division')} out of HQ range`
          : `${String(alliedVP)}/100 VP held • next target: ${nextObjectives[0]?.label ?? 'Berlin advance'}`,
    headline: isOpeningTurn
      ? `${siteName} Assault Waves Ashore`
      : nextObjectives[0] !== undefined
        ? `Front Advancing Toward ${nextObjectives[0].label}`
        : 'Allied Frontline Operations Steady',
    narrative: isOpeningTurn
      ? `${pluralize(alliedActiveDivs.length, 'Allied division')} are established in ${siteName}. ${LANDING_SITE_OPENING_OBJECTIVE[view.overlordPlan.landingSite]}`
      : `SHAEF holds ${String(alliedVP)} of 100 Victory Points with ${pluralize(alliedActiveDivs.length, 'active Allied division')} on the line. ${
          outOfCommandDivisions > 0
            ? `${pluralize(outOfCommandDivisions, 'division')} are stretched past their Corps HQ command radius.`
            : 'All active divisions remain inside Corps HQ command radius.'
        }`,
    metrics: [
      { label: 'ALLIED VP', value: `${String(alliedVP)} / 100`, tone: 'navy' },
      { label: 'ACTIVE DIVS', value: String(alliedActiveDivs.length), tone: 'good' },
      {
        label: 'OUT OF CMD',
        value: String(outOfCommandDivisions),
        tone: outOfCommandDivisions > 0 ? 'warn' : 'good',
      },
    ],
    events: bullEvents,
    emptyEventsText: isOpeningTurn
      ? 'Opening assault phase complete. Ready to issue Turn 1 Corps orders.'
      : 'No Allied battles or city captures were logged since the last meeting.',
    highlights: bullHighlights,
  };

  // -------------------------------------------------------------------------
  // Officer 3: Maj. Gen. Kenneth Strong (G-2 Intelligence)
  // -------------------------------------------------------------------------
  const strongEvents = eventsBySeat('strong');
  const strongStatus: AgendaStatus =
    strongEvents.some((e) => e.tone === 'crit')
      ? 'URGENT'
      : spottedAxis.length > 0
        ? 'ACTION'
        : 'CLEAR';

  const panzerContacts = spottedAxis.filter((d) => d.type === 'armored' || d.type === 'panzer');
  const strongHighlights: OfficerHighlight[] = [];

  if (spottedAxis.length > 0) {
    const topThreat = panzerContacts[0] ?? spottedAxis[0];
    if (topThreat !== undefined) {
      strongHighlights.push({
        id: 'axis_contact',
        tone: panzerContacts.length > 0 ? 'crit' : 'warn',
        title: `${pluralize(spottedAxis.length, 'Axis Division')} in Frontline Contact`,
        detail:
          panzerContacts.length > 0
            ? `G-2 confirms ${pluralize(panzerContacts.length, 'armored/Panzer formation')} near the front, led by ${topThreat.name}.`
            : `Nearest identified enemy unit on the line: ${topThreat.name} (${String(topThreat.strength)}% strength).`,
        mapJump: { col: topThreat.col, row: topThreat.row, label: topThreat.name },
      });
    }
  } else {
    strongHighlights.push({
      id: 'axis_quiet',
      tone: 'good',
      title: 'No Immediate Enemy Contact',
      detail: 'Reconnaissance reports no Axis divisions within 3 hexes of our forward units.',
    });
  }

  const strongBriefing: OfficerBriefing = {
    seatId: 'strong',
    officerName: 'Maj. Gen. Kenneth Strong',
    shortName: 'STRONG',
    roleShort: 'G-2 INTEL',
    roleFull: 'G-2 Intelligence',
    portraitId: 'k_strong',
    status: strongStatus,
    agendaSummary:
      strongEvents.length > 0
        ? strongEvents[0]?.text ?? 'New OB West intelligence reported'
        : `${pluralize(spottedAxis.length, 'Axis division')} spotted on the front`,
    headline:
      strongEvents.some((e) => e.tone === 'crit')
        ? 'OB West Activity Detected on the Line'
        : isOpeningTurn
          ? `Coastal Enemy Screen Identified in ${siteName}`
          : 'Enemy Frontline Assessment',
    narrative: isOpeningTurn
      ? `Ultra intercepts and beach recon identify ${pluralize(spottedAxis.length, 'Axis division')} opposing the ${siteName} landing zone. Expect OB West to rush Panzer reserves toward the beachhead once the landing is confirmed.`
      : `G-2 currently tracks ${pluralize(spottedAxis.length, 'Axis division')} in direct frontline contact${
          panzerContacts.length > 0
            ? `, including ${pluralize(panzerContacts.length, 'armored formation')}`
            : ''
        }. Keep flank guards posted against localized Panzer counterattacks.`,
    metrics: [
      {
        label: 'SPOTTED AXIS',
        value: String(spottedAxis.length),
        tone: spottedAxis.length > 0 ? 'warn' : 'good',
      },
      {
        label: 'PANZER / ARMOR',
        value: String(panzerContacts.length),
        tone: panzerContacts.length > 0 ? 'crit' : 'good',
      },
      {
        label: 'REAR STABILITY',
        value: `${String(Math.round(view.rearAreaStability))}%`,
        tone: view.rearAreaStability < 60 ? 'warn' : 'good',
      },
    ],
    events: strongEvents,
    emptyEventsText: isOpeningTurn
      ? 'Initial Ultra & aerial recon sweeps are compiled above.'
      : 'No Axis counterattacks or OB West doctrine shifts detected since last briefing.',
    highlights: strongHighlights,
  };

  // -------------------------------------------------------------------------
  // Officer 4: Lt. Gen. John C. H. Lee (G-4 Logistics / COM-Z & Weather Ground)
  // -------------------------------------------------------------------------
  const galeEvents = eventsBySeat('lee');
  const weatherGround = WEATHER_GROUND_INFO[view.weather];
  const winterWarning = view.turn >= 16 && view.winterReadiness < 50;
  const galeStatus: AgendaStatus =
    scheldtBlocked || outOfSupplyDivisions > 0 || view.fuelPool < 30
      ? 'URGENT'
      : lowFuelDivisions > 0 ||
          view.fuelPool < 55 ||
          view.mulberryStormTurnsRemaining > 0 ||
          winterWarning
        ? 'ACTION'
        : 'CLEAR';

  const galeHighlights: OfficerHighlight[] = [
    {
      id: 'weather_ground',
      tone: weatherGround.tone,
      title: `Ground Weather: ${weatherGround.label}`,
      detail: weatherGround.detail,
    },
  ];

  if (scheldtBlocked) {
    const firstScheldt = SCHELDT_ESTUARY_HEXES[0];
    galeHighlights.push({
      id: 'scheldt_blockade',
      tone: 'crit',
      title: 'Scheldt Blockade Closing Antwerp Port',
      detail:
        'Antwerp is Allied, but delivers 0 supply until both Scheldt estuary hexes (18,7) and (18,8) are cleared.',
      mapJump: {
        col: firstScheldt.col,
        row: firstScheldt.row,
        label: 'Scheldt Estuary',
      },
    });
  }

  if (oosList.length > 0) {
    const firstOos = oosList[0];
    if (firstOos !== undefined) {
      galeHighlights.push({
        id: 'oos_units',
        tone: 'crit',
        title: `${pluralize(oosList.length, 'Division')} Cut Off From Supply`,
        detail: `${firstOos.name} is Out of Supply (-40% combat). Clear road/rail links or bring ports online.`,
        mapJump: { col: firstOos.col, row: firstOos.row, label: firstOos.name },
        hqTab: 'supply',
        hqLabel: 'OPEN SUPPLY HQ',
      });
    }
  } else if (view.fuelPool < 50 || lowFuelDivisions > 0) {
    galeHighlights.push({
      id: 'fuel_strain',
      tone: view.fuelPool < 30 ? 'crit' : 'warn',
      title: `Fuel Pool at ${String(Math.round(view.fuelPool))}%`,
      detail: `${pluralize(lowFuelDivisions, 'division')} running low on fuel. Adjust the Cross-Channel Shipping Mix toward Fuel in Supply HQ.`,
      hqTab: 'supply',
      hqLabel: 'OPEN SUPPLY HQ',
    });
  } else {
    galeHighlights.push({
      id: 'supply_ok',
      tone: 'good',
      title: 'Supply Lines & Ports Flowing',
      detail: `${pluralize(activePortsCount, 'active port')} delivering ${String(totalPortCapacity)} total capacity. You can fine-tune Shipping Mix anytime in Supply HQ.`,
      hqTab: 'supply',
      hqLabel: 'OPEN SUPPLY HQ',
    });
  }

  if (view.mulberryStormTurnsRemaining > 0) {
    galeHighlights.push({
      id: 'mulberry_gale',
      tone: 'warn',
      title: `Channel Gale (${pluralize(view.mulberryStormTurnsRemaining, 'turn')} left)`,
      detail: 'Storm seas halve Mulberry beachhead throughput. Capture Cherbourg or other deep-water ports.',
    });
  }

  if (winterWarning) {
    galeHighlights.push({
      id: 'winter_readiness',
      tone: 'warn',
      title: `Low Winter Readiness (${String(Math.round(view.winterReadiness))}%)`,
      detail: 'Winter weather is approaching — shift shipping toward Winter Gear in Supply HQ.',
      hqTab: 'supply',
      hqLabel: 'OPEN SUPPLY HQ',
    });
  }

  const galeBriefing: OfficerBriefing = {
    seatId: 'lee',
    officerName: 'Lt. Gen. John C. H. Lee',
    shortName: 'LEE',
    roleShort: 'G-4 LOG',
    roleFull: 'G-4 Logistics (COM-Z)',
    portraitId: 'jch_lee',
    status: galeStatus,
    agendaSummary: scheldtBlocked
      ? 'Antwerp port blocked — clear Scheldt Estuary'
      : outOfSupplyDivisions > 0
        ? `${pluralize(outOfSupplyDivisions, 'division')} cut off • Fuel ${String(Math.round(view.fuelPool))}%`
        : `Fuel ${String(Math.round(view.fuelPool))}% • ${pluralize(activePortsCount, 'active port')} (cap ${String(totalPortCapacity)})`,
    headline:
      outOfSupplyDivisions > 0
        ? `Supply Bottleneck — ${pluralize(outOfSupplyDivisions, 'Division')} Cut Off`
        : scheldtBlocked
          ? 'Antwerp Port Blocked by Scheldt Batteries'
          : `Theater Fuel at ${String(Math.round(view.fuelPool))}% • ${pluralize(activePortsCount, 'Active Port')}`,
    narrative:
      `${String(suppliedDivisions)} Allied divisions are fully supplied, ${String(lowFuelDivisions)} are low on fuel, and ${String(outOfSupplyDivisions)} are cut off. ` +
      `Active ports and Mulberries provide ${String(totalPortCapacity)} supply capacity. ` +
      (view.overlordPlan.commitDragoon && isOpeningTurn
        ? 'Shipping is also earmarked for Operation Dragoon in August.'
        : `Winter Readiness stands at ${String(Math.round(view.winterReadiness))}%.`),
    metrics: [
      {
        label: 'FUEL POOL',
        value: `${String(Math.round(view.fuelPool))}%`,
        tone: view.fuelPool < 30 ? 'crit' : view.fuelPool < 55 ? 'warn' : 'good',
      },
      {
        label: 'PORT CAP',
        value: `${String(totalPortCapacity)} (${String(activePortsCount)})`,
        tone: activePortsCount > 0 ? 'navy' : 'crit',
      },
      {
        label: 'WINTER GEAR',
        value: `${String(Math.round(view.winterReadiness))}%`,
        tone: winterWarning ? 'warn' : 'good',
      },
    ],
    events: galeEvents,
    emptyEventsText: 'No storm damage, port changes, or supply crises logged since last turn.',
    highlights: galeHighlights,
  };

  // -------------------------------------------------------------------------
  // Officer 5: ACM Arthur Tedder (Deputy Supreme Commander / Air)
  // -------------------------------------------------------------------------
  const tedderEvents = eventsBySeat('tedder');
  const weatherAir = WEATHER_AIR_INFO[view.weather];
  const tedderStatus: AgendaStatus =
    view.bodenplatteTurnsRemaining > 0
      ? 'URGENT'
      : unassignedWings > 0 || view.flandersAirPenaltyTurns > 0
        ? 'ACTION'
        : 'CLEAR';

  const tedderHighlights: OfficerHighlight[] = [
    {
      id: 'air_weather',
      tone: weatherAir.tone,
      title: `Air Weather: ${weatherAir.label}`,
      detail: weatherAir.detail,
    },
    {
      id: 'air_allocation',
      tone: unassignedWings > 0 ? 'navy' : 'good',
      title:
        unassignedWings > 0
          ? `${pluralize(unassignedWings, 'Air Wing')} Unassigned in Reserve`
          : 'All Air Wings Allocated',
      detail: `${String(view.airStrategicBombingWings)} strategic bombing, ${String(assignedCorpsAir)} Corps CAS, ${String(assignedMissionAir)} interdiction/bombing missions.`,
      hqTab: 'air',
      hqLabel: 'OPEN AIR HQ',
    },
  ];

  if (view.bodenplatteTurnsRemaining > 0) {
    tedderHighlights.push({
      id: 'bodenplatte_alert',
      tone: 'crit',
      title: `Operation Bodenplatte Raid (${pluralize(view.bodenplatteTurnsRemaining, 'turn')} left)`,
      detail: 'Luftwaffe airfield strikes reduce Allied sorties by 40%.',
    });
  }
  if (view.flandersAirPenaltyTurns > 0) {
    tedderHighlights.push({
      id: 'flanders_range',
      tone: 'warn',
      title: `Stretched Fighter Range (${pluralize(view.flandersAirPenaltyTurns, 'turn')} left)`,
      detail: 'Distance from British airfields halves Allied sorties over Flanders.',
    });
  }
  if (view.bomberAutonomyLockTurns > 0) {
    tedderHighlights.push({
      id: 'bomber_autonomy',
      tone: 'navy',
      title: `Bomber Autonomy Active (${pluralize(view.bomberAutonomyLockTurns, 'turn')} left)`,
      detail: 'At least 2 wings remain locked to Strategic Bombing.',
    });
  }

  const tedderBriefing: OfficerBriefing = {
    seatId: 'tedder',
    officerName: 'ACM Arthur Tedder',
    shortName: 'TEDDER',
    roleShort: 'AIR / DEP',
    roleFull: 'Deputy Supreme Commander (Air)',
    portraitId: 'tedder',
    status: tedderStatus,
    agendaSummary:
      view.bodenplatteTurnsRemaining > 0
        ? 'Luftwaffe raid cuts sorties -40%'
        : unassignedWings > 0
          ? `${String(weatherAir.sortiePct)}% sorties • ${pluralize(unassignedWings, 'idle wing')} ready to assign`
          : `${String(weatherAir.sortiePct)}% sorties • ${String(view.airWingsTotal)} wings tasked`,
    headline: `${weatherAir.label}`,
    narrative:
      `Allied Expeditionary Air Forces have ${pluralize(view.airWingsTotal, 'wing')} available at ${String(weatherAir.sortiePct)}% weather effectiveness today. ` +
      (unassignedWings > 0
        ? `${pluralize(unassignedWings, 'wing')} are currently idle and can be assigned to Corps Close Air Support or rail interdiction in Air HQ.`
        : 'All wings are assigned to Strategic Bombing, Corps CAS, or interdiction missions.'),
    metrics: [
      { label: 'SORTIE RATE', value: `${String(weatherAir.sortiePct)}%`, tone: weatherAir.tone },
      { label: 'TOTAL WINGS', value: String(view.airWingsTotal), tone: 'navy' },
      {
        label: 'UNASSIGNED',
        value: String(unassignedWings),
        tone: unassignedWings > 0 ? 'warn' : 'good',
      },
    ],
    events: tedderEvents,
    emptyEventsText: 'No Luftwaffe raids or special air directives logged since last briefing.',
    highlights: tedderHighlights,
  };

  // -------------------------------------------------------------------------
  // Officer 6: Lt. Gen. A. E. Grasett (G-5 Civil Affairs & Replacements)
  // -------------------------------------------------------------------------
  const barkerEvents = eventsBySeat('grasett');
  const canReinforceNow =
    (depletedList.length > 0 || destroyedAllied.length > 0) && view.replacementPoints >= 20;
  const barkerStatus: AgendaStatus =
    destroyedAllied.length > 0
      ? 'URGENT'
      : canReinforceNow || barkerEvents.length > 0
        ? 'ACTION'
        : 'CLEAR';

  const barkerHighlights: OfficerHighlight[] = [];
  if (destroyedAllied.length > 0) {
    barkerHighlights.push({
      id: 'destroyed_divs',
      tone: 'crit',
      title: `${pluralize(destroyedAllied.length, 'Destroyed Division')} Awaiting Rebuild`,
      detail: `Reconstitute shattered divisions in Ordnance/Supply or reinforce on the map using your ${String(view.replacementPoints)} RP pool.`,
      hqTab: 'ordnance',
      hqLabel: 'OPEN ORDNANCE',
    });
  }
  if (depletedList.length > 0) {
    const worst = depletedList[0];
    if (worst !== undefined) {
      barkerHighlights.push({
        id: 'depleted_divs',
        tone: 'warn',
        title: `${pluralize(depletedList.length, 'Division')} Below 70% Strength`,
        detail: `Most battered unit: ${worst.name} (${String(worst.strength)}% strength). Tap it on the map to spend RP and rebuild strength.`,
        mapJump: { col: worst.col, row: worst.row, label: worst.name },
      });
    }
  } else {
    barkerHighlights.push({
      id: 'forces_healthy',
      tone: 'good',
      title: 'Divisions Battleworthy',
      detail: `All active Allied divisions are at 70% strength or higher. ${String(view.replacementPoints)} Replacement Points banked.`,
      hqTab: 'ordnance',
      hqLabel: 'OPEN ORDNANCE',
    });
  }

  const barkerBriefing: OfficerBriefing = {
    seatId: 'grasett',
    officerName: 'Lt. Gen. A. E. Grasett',
    shortName: 'GRASETT',
    roleShort: 'G-5 / RP',
    roleFull: 'G-5 Civil Affairs & Replacements',
    portraitId: 'grasett',
    status: barkerStatus,
    agendaSummary:
      destroyedAllied.length > 0
        ? `${pluralize(destroyedAllied.length, 'division')} destroyed • ${String(view.replacementPoints)} RP available`
        : depletedList.length > 0
          ? `${pluralize(depletedList.length, 'battered division')} • ${String(view.replacementPoints)} RP banked`
          : `All divisions battleworthy • ${String(view.replacementPoints)} RP banked`,
    headline:
      destroyedAllied.length > 0
        ? `Heavy Casualties — ${pluralize(destroyedAllied.length, 'Division')} Shattered`
        : depletedList.length > 0
          ? `${pluralize(depletedList.length, 'Division')} Ready for Replacements`
          : 'Personnel, Civil Affairs & Replacements Steady',
    narrative:
      `SHAEF holds ${String(view.replacementPoints)} Replacement Points (RP) with Rear Stability at ${String(Math.round(view.rearAreaStability))}%. ` +
      (depletedList.length > 0
        ? `${pluralize(depletedList.length, 'division')} have dropped below 70% combat strength and should be reinforced before major assaults.`
        : 'All active Allied divisions are currently above 70% strength.') +
      (view.pendingUsDraft !== null
        ? ` Emergency US draft (+${String(view.pendingUsDraft.points)} RP) arrives in ${pluralize(view.pendingUsDraft.turnsRemaining, 'turn')}.`
        : ''),
    metrics: [
      { label: 'RP POOL', value: String(view.replacementPoints), tone: 'navy' },
      {
        label: 'BELOW 70%',
        value: String(depletedList.length),
        tone: depletedList.length > 0 ? 'warn' : 'good',
      },
      {
        label: 'DESTROYED',
        value: String(destroyedAllied.length),
        tone: destroyedAllied.length > 0 ? 'crit' : 'good',
      },
    ],
    events: barkerEvents,
    emptyEventsText: isOpeningTurn
      ? 'Follow-on Corps and divisions will arrive on historical D-Day reinforcement waves.'
      : 'No new reinforcement waves or replacement drafts arrived since last briefing.',
    highlights: barkerHighlights,
  };

  // -------------------------------------------------------------------------
  // Officer 1: Lt. Gen. Walter Bedell Smith (Chief of Staff — Agenda & Cables)
  // -------------------------------------------------------------------------
  const cosStatus: AgendaStatus = pendingCables.length > 0 ? 'URGENT' : 'CLEAR';

  // Build 3 crisp Overnight Headlines for Bedell Smith's opening desk
  const overnightHeadlines: OvernightHeadline[] = [];
  if (pendingCables.length > 0) {
    const firstCable = pendingCables[0];
    if (firstCable !== undefined) {
      overnightHeadlines.push({
        id: 'hl_cable',
        tone: 'crit',
        text: `Priority Cable from ${firstCable.from}: "${firstCable.subject}" — reply needed before ending turn.`,
        seatId: 'bedell_smith',
      });
    }
  }
  if (isOpeningTurn) {
    overnightHeadlines.push({
      id: 'hl_dday',
      tone: 'good',
      text: `Overlord underway in ${siteName}: ${pluralize(alliedActiveDivs.length, 'Allied division')} ashore against ${pluralize(spottedAxis.length, 'spotted Axis division')}.`,
      seatId: 'bull',
    });
    overnightHeadlines.push({
      id: 'hl_weather',
      tone: weatherAir.tone,
      text: `${weatherAir.label} — ${weatherGround.detail}`,
      seatId: 'tedder',
    });
    overnightHeadlines.push({
      id: 'hl_supply',
      tone: galeStatus === 'URGENT' ? 'crit' : 'navy',
      text: `Beachhead supply flowing via ${pluralize(activePortsCount, 'port/Mulberry', 'ports/Mulberries')} (cap ${String(totalPortCapacity)}); first major target is ${nextObjectives[0]?.label ?? 'inland ports'}.`,
      seatId: 'lee',
    });
  } else {
    if (allRecentEvents.length > 0) {
      const topEvent = allRecentEvents[0];
      if (topEvent !== undefined) {
        overnightHeadlines.push({
          id: 'hl_recent',
          tone: topEvent.tone,
          text: topEvent.text,
          seatId: topEvent.seatId,
        });
      }
    }
    if (scheldtBlocked || outOfSupplyDivisions > 0) {
      overnightHeadlines.push({
        id: 'hl_supply_crit',
        tone: 'crit',
        text: scheldtBlocked
          ? 'Antwerp port remains closed until the Scheldt Estuary (18,7) & (18,8) is cleared.'
          : `${pluralize(outOfSupplyDivisions, 'Allied division')} cut off from supply (Fuel ${String(Math.round(view.fuelPool))}%).`,
        seatId: 'lee',
      });
    } else {
      overnightHeadlines.push({
        id: 'hl_weather_turn',
        tone: weatherAir.tone,
        text: `Today's weather: ${weatherAir.label} • Fuel ${String(Math.round(view.fuelPool))}% • ${String(alliedVP)}/100 VP held.`,
        seatId: 'lee',
      });
    }
    if (overnightHeadlines.length < 3) {
      overnightHeadlines.push({
        id: 'hl_front',
        tone: 'navy',
        text:
          nextObjectives[0] !== undefined
            ? `Next strategic objective: ${nextObjectives[0].label} (${pluralize(spottedAxis.length, 'Axis division')} spotted on the line).`
            : `${pluralize(alliedActiveDivs.length, 'Allied division')} pressing forward across the Western Front.`,
        seatId: 'bull',
      });
    }
  }

  const cosBriefing: OfficerBriefing = {
    seatId: 'bedell_smith',
    officerName: 'Lt. Gen. Walter Bedell Smith',
    shortName: 'SMITH',
    roleShort: 'COS',
    roleFull: 'Chief of Staff (Agenda & Cables)',
    portraitId: 'bedell_smith',
    status: cosStatus,
    agendaSummary:
      pendingCables.length > 0
        ? `${pluralize(pendingCables.length, 'Priority Cable')} awaiting your reply`
        : 'Overnight headlines & SHAEF command climate',
    headline: isOpeningTurn
      ? `SHAEF Morning Meeting — D-Day (${siteName})`
      : pendingCables.length > 0
        ? `Morning Staff Meeting — ${pluralize(pendingCables.length, 'Cable')} Pending`
        : `SHAEF Morning Meeting — Turn ${String(view.turn)}`,
    narrative:
      'Review today’s overnight headlines below and tap any staff officer’s seat on the agenda to hear their report or jump straight to the map.',
    metrics: [
      { label: 'ALLIED VP', value: `${String(alliedVP)} / 100`, tone: 'navy' },
      { label: 'FRONT LINE', value: `${String(alliedActiveDivs.length)} vs ${String(spottedAxis.length)}`, tone: 'good' },
      {
        label: 'SUPPLY',
        value:
          outOfSupplyDivisions > 0
            ? `${String(outOfSupplyDivisions)} OOS`
            : lowFuelDivisions > 0
              ? `${String(lowFuelDivisions)} LOW`
              : 'ALL OK',
        tone: outOfSupplyDivisions > 0 ? 'crit' : lowFuelDivisions > 0 ? 'warn' : 'good',
      },
    ],
    events: allRecentEvents.slice(0, 4),
    emptyEventsText: isOpeningTurn
      ? `Operation Overlord has begun in ${siteName}.`
      : 'Quiet overnight wire — no major battles or special events logged.',
    highlights: [],
  };

  return {
    isOpeningTurn,
    overnightHeadlines: overnightHeadlines.slice(0, 3),
    frontSnapshot,
    officers: [
      cosBriefing,
      bullBriefing,
      strongBriefing,
      galeBriefing,
      tedderBriefing,
      barkerBriefing,
    ],
    allRecentEvents,
  };
}

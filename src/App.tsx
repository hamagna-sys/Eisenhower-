import { useCallback, useMemo, useRef, useState } from 'react';
import {
  HQ_MOVE_BASE,
  TERRAIN_DEFENSE_MOD,
  toPublicCampaignView,
} from './engine/types.ts';
import type {
  AlliedArmyGroupId,
  CampaignState,
  Corps,
  Division,
  HexCoord,
  LandingSite,
  OrderPacket,
  PostureType,
  StandingOrderType,
  StrategicAirMissionType,
  TurnPhase,
  WeatherType,
} from './engine/types.ts';
import {
  computeSupplyDistances,
  crossesRiver,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getEffectiveDivisionMP,
  getHex,
  getNeighbors,
  getReachableArmyGroupHQHexes,
  getReachableHQHexes,
  getReachableHexes,
  getSupplyTraceRange,
  hexDistance,
  hexKey,
  isActiveDivision,
  isDivisionCommandExempt,
  isPassableTerrain,
  isScheldtCleared,
} from './engine/hexMath.ts';
import type { ReachableHexEntry } from './engine/hexMath.ts';
import { isIntactRhineBridgeEdge, validateAttackOrder } from './engine/combat.ts';
import { getCommanderVisitCost } from './engine/dispatches.ts';
import {
  applyOrder,
  computeAlliedVictoryPoints,
  createCampaignState,
  endTurn,
  previewCombatOdds,
} from './engine/turnLoop.ts';
import type { TurnZeroConfig } from './engine/turnLoop.ts';
import { resolveStaffModifiers } from './data/staffRoster.ts';
import { CommanderPortrait } from './ui/CommanderPortrait.tsx';
import { CorpsDrawer } from './ui/CorpsDrawer.tsx';
import { HqSupplyDrawer } from './ui/HqSupplyDrawer.tsx';
import type { HqSupplyTab } from './ui/HqSupplyDrawer.tsx';
import { MapViewport } from './ui/MapViewport.tsx';
import type {
  ActiveAttackPreview,
  CombatModifierTag,
  MapFocusTarget,
  PickingAirborneDropState,
  PickingStrategicAirState,
} from './ui/MapViewport.tsx';
import {
  exportCampaignJson,
  importCampaignJson,
  loadCampaignFromStorage,
  peekSavedCampaignSummary,
  saveCampaignToStorage,
} from './ui/saveStorage.ts';
import type { SavedCampaignSummary } from './ui/saveStorage.ts';
import { SitrepModal } from './ui/SitrepModal.tsx';
import { TurnZeroWizard } from './ui/TurnZeroWizard.tsx';
import { FiveStarRing, UnitInsignia } from './ui/UnitInsignia.tsx';

type AppScreen = 'wizard' | 'play';
type ActiveModal = 'none' | 'theater_summary' | 'sitrep' | 'hq';

interface SelectionState {
  readonly divisionId: string | null;
  readonly corpsId: string | null;
}

interface UndoSnapshot {
  readonly state: CampaignState;
  readonly orderHistory: readonly OrderPacket[];
}

interface BootSession {
  readonly screen: AppScreen;
  readonly campaignState: CampaignState | null;
  readonly orderHistory: readonly OrderPacket[];
  readonly savedSummary: SavedCampaignSummary | null;
  readonly statusNotice: string | null;
}

const MONTH_ABBR: readonly string[] = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

const LANDING_SITE_CENTERS: Readonly<Record<LandingSite, HexCoord>> = {
  normandy: { col: 9, row: 13 },
  pas_de_calais: { col: 14, row: 8 },
  brittany: { col: 4, row: 18 },
  flanders: { col: 16, row: 7 },
};

const LANDING_SITE_LABELS: Readonly<Record<LandingSite, string>> = {
  normandy: 'NORMANDY',
  pas_de_calais: 'PAS-DE-CALAIS',
  brittany: 'BRITTANY',
  flanders: 'FLANDERS COAST',
};

const OPERATIONAL_ONLY_ORDER_TYPES: ReadonlySet<OrderPacket['type']> = new Set([
  'MOVE_DIVISION',
  'MOVE_CORPS_HQ',
  'MOVE_ARMY_GROUP_HQ',
  'SET_CORPS_STANDING_ORDER',
  'ATTACK_HEX',
  'AIRBORNE_DROP',
  'END_TURN',
]);

function formatDisplayDate(dateISO: string): string {
  const parts = dateISO.split('-');
  const year = parts[0] ?? '1944';
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1] ?? '6') - 1));
  const day = parts[2] ?? '06';
  const month = MONTH_ABBR[monthIdx] ?? 'JUN';
  return `${month} ${day}, ${year}`;
}

function formatWeatherShort(weather: WeatherType): string {
  switch (weather) {
    case 'clear':
      return 'CLEAR';
    case 'overcast':
      return 'OVERCAST';
    case 'rain_mud':
      return 'RAIN/MUD';
    case 'snow_freeze':
      return 'SNOW';
  }
}

function formatPhaseShort(phase: TurnPhase): string {
  switch (phase) {
    case 'BRIEFING':
      return 'BRIEF';
    case 'COMMAND_LOGISTICS':
      return 'HQ/LOG';
    case 'OPERATIONAL':
      return 'OPS';
    case 'RESOLUTION':
      return 'RES';
    case 'AI_AND_ADVANCE':
      return 'OBW';
  }
}

function formatSupplyShort(status: Division['supplyStatus']): string {
  if (status === 'supplied') return 'OK';
  if (status === 'low_fuel') return 'LOW';
  return 'OOS';
}

function formatShortDivChip(name: string): string {
  return name
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*"[^"]*"/g, '')
    .replace(/Infantry Div(ision)?/i, 'Inf')
    .replace(/Armored Div(ision)?/i, 'Arm')
    .replace(/Airborne Div(ision)?/i, 'AB')
    .replace(/Static Inf Div/i, 'Stat')
    .replace(/Air Landing Div/i, 'Air')
    .replace(/\s+Div$/i, '')
    .trim();
}

function hasUnresolvedCurrentDispatch(state: CampaignState): boolean {
  return state.dispatches.some(
    (d) => d.requiresReply && !d.resolved && d.turnReceived === state.turn,
  );
}

/**
 * Advances cleanly from BRIEFING -> COMMAND_LOGISTICS via the real engine `applyOrder`
 * when no unresolved current-turn cable awaits a reply, leaving HQ/Supply/Air/Staff/Corps
 * logistics orders open until the player initiates operational movement or attacks.
 */
function advancePastBriefingIfClear(
  initial: CampaignState,
  history: readonly OrderPacket[],
): { readonly state: CampaignState; readonly orderHistory: readonly OrderPacket[] } {
  if (initial.outcome.status !== 'in_progress' || initial.phase !== 'BRIEFING') {
    return { state: initial, orderHistory: history };
  }
  if (hasUnresolvedCurrentDispatch(initial)) {
    return { state: initial, orderHistory: history };
  }
  const advanceOrder: OrderPacket = { type: 'ADVANCE_PHASE', side: 'allies' };
  const res = applyOrder(initial, advanceOrder);
  if (!res.ok) {
    return { state: initial, orderHistory: history };
  }
  return {
    state: res.state,
    orderHistory: [...history, advanceOrder],
  };
}

/**
 * Ensures the engine state reaches OPERATIONAL before dispatching Operational orders
 * (MOVE_DIVISION, MOVE_CORPS_HQ, SET_CORPS_STANDING_ORDER, ATTACK_HEX, AIRBORNE_DROP, END_TURN).
 */
function advanceToOperationalIfClear(
  initial: CampaignState,
  history: readonly OrderPacket[],
): { readonly state: CampaignState; readonly orderHistory: readonly OrderPacket[] } {
  const afterBriefing = advancePastBriefingIfClear(initial, history);
  let curr = afterBriefing.state;
  let currHistory = afterBriefing.orderHistory;

  if (curr.outcome.status !== 'in_progress') {
    return { state: curr, orderHistory: currHistory };
  }
  if (curr.phase === 'COMMAND_LOGISTICS') {
    const advanceOrder: OrderPacket = { type: 'ADVANCE_PHASE', side: 'allies' };
    const res = applyOrder(curr, advanceOrder);
    if (res.ok) {
      curr = res.state;
      currHistory = [...currHistory, advanceOrder];
    }
  }
  return { state: curr, orderHistory: currHistory };
}

function getCampaignFocusCenter(state: CampaignState): HexCoord {
  if (state.turn <= 1) {
    return LANDING_SITE_CENTERS[state.overlordPlan.landingSite];
  }
  const firstAlliedCorps = state.corps.find((c) => c.side === 'allies');
  if (firstAlliedCorps !== undefined) {
    return { col: firstAlliedCorps.col, row: firstAlliedCorps.row };
  }
  return LANDING_SITE_CENTERS[state.overlordPlan.landingSite];
}

function initializeBootSession(): BootSession {
  const loaded = loadCampaignFromStorage();
  if (loaded.ok) {
    return {
      screen: 'play',
      campaignState: loaded.state,
      orderHistory: [...loaded.orderHistory],
      savedSummary: peekSavedCampaignSummary(),
      statusNotice: `RESUMED TURN ${String(loaded.state.turn)} • ${formatDisplayDate(loaded.state.dateISO)}`,
    };
  }
  return {
    screen: 'wizard',
    campaignState: null,
    orderHistory: [],
    savedSummary: peekSavedCampaignSummary(),
    statusNotice: null,
  };
}

function buildModifierTags(
  state: CampaignState,
  attackerIds: readonly string[],
  targetCoord: HexCoord,
): CombatModifierTag[] {
  const tags: CombatModifierTag[] = [];
  const targetTile = getHex(state.hexes, targetCoord.col, targetCoord.row);
  if (targetTile === undefined) return tags;

  const attackers: { readonly division: Division; readonly corps: Corps }[] = [];
  for (const corps of state.corps) {
    if (corps.side !== 'allies') continue;
    for (const division of corps.divisions) {
      if (attackerIds.includes(division.id)) {
        attackers.push({ division, corps });
      }
    }
  }

  // Terrain / Fort
  const baseTerrainMod = TERRAIN_DEFENSE_MOD[targetTile.terrain];
  const hasRhino =
    targetTile.terrain === 'bocage' &&
    state.hqPolicies.unlockedRequisitions.includes('rhino_cutters') &&
    attackers.some(
      (a) =>
        (a.division.nationality === 'US' || a.division.nationality === 'UK') &&
        (a.division.type === 'armored' || a.division.type === 'mechanized'),
    );
  if (hasRhino) {
    tags.push({ label: 'RHINO BOCAGE ×1.15', tone: 'good' });
  } else if (baseTerrainMod > 1) {
    tags.push({
      label: `${targetTile.terrain.toUpperCase()} ×${baseTerrainMod.toFixed(2)}`,
      tone: targetTile.terrain === 'westwall' ? 'crit' : 'warn',
    });
  }

  // River crossing
  const anyRiver = attackers.some(
    (a) =>
      crossesRiver(state.hexes, a.division, targetCoord) &&
      !isIntactRhineBridgeEdge(state, a.division, targetCoord),
  );
  const anyIntactRhine = attackers.some((a) =>
    isIntactRhineBridgeEdge(state, a.division, targetCoord),
  );
  if (anyRiver) {
    const hasBailey = state.hqPolicies.unlockedRequisitions.includes('bailey_bridges');
    tags.push({
      label: hasBailey ? 'RIVER (BAILEY) -11%' : 'RIVER CROSSING -20%',
      tone: 'warn',
    });
  } else if (anyIntactRhine) {
    tags.push({ label: 'RHINE BRIDGE INTACT', tone: 'good' });
  }

  // Posture
  if (attackers.some((a) => a.corps.posture === 'assault')) {
    tags.push({ label: 'ASSAULT +25%', tone: 'good' });
  }

  // Command Radius
  if (
    attackers.some((a) => !a.division.inCommandRadius && !isDivisionCommandExempt(a.division))
  ) {
    tags.push({ label: 'OUT OF CMD -20%', tone: 'warn' });
  }

  // Supply
  if (attackers.some((a) => a.division.supplyStatus === 'out_of_supply')) {
    tags.push({ label: 'OUT OF SUPPLY -40%', tone: 'crit' });
  } else if (attackers.some((a) => a.division.supplyStatus === 'low_fuel')) {
    tags.push({ label: 'LOW FUEL -25%', tone: 'warn' });
  }

  // Tactical Air CAS
  const casWings = attackers.reduce((maxWings, a) => {
    const inCmd = a.division.inCommandRadius || isDivisionCommandExempt(a.division);
    return inCmd ? Math.max(maxWings, a.corps.attachedAirWings) : maxWings;
  }, 0);
  if (casWings > 0) {
    tags.push({ label: `CAS +${String(casWings * 15)}%`, tone: 'good' });
  }

  // Converging multi-division bonus cue
  if (attackers.length > 1) {
    tags.push({ label: `CONVERGING ×${String(attackers.length)}`, tone: 'good' });
  }

  return tags;
}

export function App() {
  const [boot] = useState<BootSession>(() => initializeBootSession());

  const [screen, setScreen] = useState<AppScreen>(boot.screen);
  const [campaignState, setCampaignState] = useState<CampaignState | null>(boot.campaignState);
  const [orderHistory, setOrderHistory] = useState<readonly OrderPacket[]>(boot.orderHistory);
  const [savedSummary, setSavedSummary] = useState<SavedCampaignSummary | null>(boot.savedSummary);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const [selection, setSelection] = useState<SelectionState>({
    divisionId: null,
    corpsId: null,
  });
  const [inspectedCorpsId, setInspectedCorpsId] = useState<string | null>(null);
  const [pickingStandingOrderCorpsId, setPickingStandingOrderCorpsId] = useState<string | null>(
    null,
  );
  const [pickingAirborneDrop, setPickingAirborneDrop] =
    useState<PickingAirborneDropState | null>(null);
  const [pickingStrategicAir, setPickingStrategicAir] =
    useState<PickingStrategicAirState | null>(null);
  const [selectedArmyGroupId, setSelectedArmyGroupId] =
    useState<AlliedArmyGroupId | null>(null);
  const [previewDraft, setPreviewDraft] = useState<{
    readonly targetCoord: HexCoord;
    readonly attackerIds: readonly string[];
  } | null>(null);

  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [hqInitialTab, setHqInitialTab] = useState<HqSupplyTab>('supply');
  const [hasUnreadSitrep, setHasUnreadSitrep] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(boot.statusNotice);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);

  const focusNonceRef = useRef<number>(1);
  const nextFocusNonce = useCallback(() => {
    focusNonceRef.current += 1;
    return focusNonceRef.current;
  }, []);

  const clearInteractiveModes = useCallback(() => {
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
    setPickingAirborneDrop(null);
    setPickingStrategicAir(null);
  }, []);

  // -------------------------------------------------------------------------
  // Turn 0 Launch, Resume, Import/Export & New Campaign Handlers
  // -------------------------------------------------------------------------
  const handleLaunchCampaign = useCallback(
    (config: TurnZeroConfig) => {
      const created = createCampaignState(config);
      const { state: readyState, orderHistory: readyHistory } = advancePastBriefingIfClear(
        created,
        [],
      );
      saveCampaignToStorage(readyState, readyHistory);

      const center = LANDING_SITE_CENTERS[readyState.overlordPlan.landingSite];
      setCampaignState(readyState);
      setOrderHistory(readyHistory);
      setSavedSummary(peekSavedCampaignSummary());
      setUndoSnapshot(null);
      setSelection({ divisionId: null, corpsId: null });
      setInspectedCorpsId(null);
      clearInteractiveModes();
      setActiveModal('none');
      setHasUnreadSitrep(false);
      setStatusNotice(
        `OVERLORD LAUNCHED • ${LANDING_SITE_LABELS[readyState.overlordPlan.landingSite]} • ${formatDisplayDate(readyState.dateISO)}`,
      );
      setFocusTarget({
        col: center.col,
        row: center.row,
        zoom: 1.55,
        nonce: nextFocusNonce(),
      });
      setScreen('play');
    },
    [clearInteractiveModes, nextFocusNonce],
  );

  const handleContinueSaved = useCallback(() => {
    const loaded = loadCampaignFromStorage();
    if (!loaded.ok) {
      setSavedSummary(peekSavedCampaignSummary());
      return;
    }
    const center = getCampaignFocusCenter(loaded.state);
    setCampaignState(loaded.state);
    setOrderHistory([...loaded.orderHistory]);
    setSavedSummary(peekSavedCampaignSummary());
    setUndoSnapshot(null);
    setSelection({ divisionId: null, corpsId: null });
    setInspectedCorpsId(null);
    clearInteractiveModes();
    setActiveModal('none');
    setHasUnreadSitrep(false);
    setStatusNotice(
      `RESUMED TURN ${String(loaded.state.turn)} • ${formatDisplayDate(loaded.state.dateISO)}`,
    );
    setFocusTarget({
      col: center.col,
      row: center.row,
      zoom: 1.5,
      nonce: nextFocusNonce(),
    });
    setScreen('play');
  }, [clearInteractiveModes, nextFocusNonce]);

  const handleExportSaveJson = useCallback((): string => {
    if (campaignState === null) return '';
    return exportCampaignJson(campaignState, orderHistory);
  }, [campaignState, orderHistory]);

  const handleImportSaveJson = useCallback(
    (json: string): { readonly ok: boolean; readonly error?: string } => {
      const res = importCampaignJson(json);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      saveCampaignToStorage(res.state, res.orderHistory);
      const center = getCampaignFocusCenter(res.state);
      setCampaignState(res.state);
      setOrderHistory([...res.orderHistory]);
      setSavedSummary(peekSavedCampaignSummary());
      setUndoSnapshot(null);
      setSelection({ divisionId: null, corpsId: null });
      setInspectedCorpsId(null);
      clearInteractiveModes();
      setActiveModal('none');
      setHasUnreadSitrep(hasUnresolvedCurrentDispatch(res.state));
      setStatusNotice(
        `IMPORTED TURN ${String(res.state.turn)} • ${formatDisplayDate(res.state.dateISO)}`,
      );
      setFocusTarget({
        col: center.col,
        row: center.row,
        zoom: 1.5,
        nonce: nextFocusNonce(),
      });
      setScreen('play');
      return { ok: true };
    },
    [clearInteractiveModes, nextFocusNonce],
  );

  const handleNewCampaign = useCallback(() => {
    setSavedSummary(peekSavedCampaignSummary());
    setActiveModal('none');
    setInspectedCorpsId(null);
    setSelection({ divisionId: null, corpsId: null });
    clearInteractiveModes();
    setScreen('wizard');
  }, [clearInteractiveModes]);

  // -------------------------------------------------------------------------
  // Strictly Projected Public UI View (ZERO Numeric Trust Access)
  // -------------------------------------------------------------------------
  const publicView = useMemo(
    () => (campaignState !== null ? toPublicCampaignView(campaignState) : null),
    [campaignState],
  );

  const currentVP = useMemo(
    () => (campaignState !== null ? computeAlliedVictoryPoints(campaignState) : 0),
    [campaignState],
  );

  const staffMods = useMemo(
    () => (publicView !== null ? resolveStaffModifiers(publicView.staff) : null),
    [publicView],
  );

  const scheldtCleared = useMemo(
    () => (campaignState !== null ? isScheldtCleared(campaignState) : false),
    [campaignState],
  );

  const supplyDistances = useMemo(
    () =>
      campaignState !== null
        ? computeSupplyDistances(campaignState, 'allies')
        : new Map<string, number>(),
    [campaignState],
  );

  const supplyTraceRange = useMemo(
    () => (campaignState !== null ? getSupplyTraceRange(campaignState, 'allies') : 10),
    [campaignState],
  );

  const unresolvedDispatch = useMemo(() => {
    if (publicView === null) return null;
    return (
      publicView.dispatches.find(
        (d) => d.requiresReply && !d.resolved && d.turnReceived === publicView.turn,
      ) ?? null
    );
  }, [publicView]);

  const pendingAttackerIds = useMemo(() => {
    const set = new Set<string>();
    if (publicView === null) return set;
    for (const atk of publicView.pendingAttacks) {
      for (const id of atk.attackerDivisionIds) {
        set.add(id);
      }
    }
    return set;
  }, [publicView]);

  const selectedDivisionEntry = useMemo(() => {
    if (publicView === null || selection.divisionId === null) return null;
    for (const corps of publicView.corps) {
      for (const division of corps.divisions) {
        if (division.id === selection.divisionId && isActiveDivision(division)) {
          return { division, corps };
        }
      }
    }
    return null;
  }, [publicView, selection.divisionId]);

  const selectedCorps = useMemo(() => {
    if (publicView === null || selection.corpsId === null) return null;
    return publicView.corps.find((c) => c.id === selection.corpsId) ?? null;
  }, [publicView, selection.corpsId]);

  const isAnyHexPickActive =
    pickingStandingOrderCorpsId !== null ||
    pickingAirborneDrop !== null ||
    pickingStrategicAir !== null;

  const isInteractivePlayPhase =
    publicView !== null &&
    publicView.outcome.status === 'in_progress' &&
    (publicView.phase === 'COMMAND_LOGISTICS' || publicView.phase === 'OPERATIONAL');

  const selectedArmyGroupHq = useMemo(() => {
    if (campaignState === null || selectedArmyGroupId === null) return null;
    const found = campaignState.armyGroupHqs?.find(
      (hq) => hq.id === selectedArmyGroupId && hq.active,
    );
    return found ?? null;
  }, [campaignState, selectedArmyGroupId]);

  // Live Reachable Movement Hexes (Allied Division, Allied Corps HQ, OR Allied Army Group HQ)
  const reachableHexes = useMemo<ReadonlyMap<string, ReachableHexEntry>>(() => {
    if (campaignState === null || isAnyHexPickActive || !isInteractivePlayPhase) {
      return new Map<string, ReachableHexEntry>();
    }
    if (selectedArmyGroupHq !== null) {
      return getReachableArmyGroupHQHexes(campaignState, selectedArmyGroupHq);
    }
    if (selectedDivisionEntry !== null && selectedDivisionEntry.division.side === 'allies') {
      const { division, corps } = selectedDivisionEntry;
      if (pendingAttackerIds.has(division.id)) {
        return new Map<string, ReachableHexEntry>();
      }
      return getReachableHexes(campaignState, division, corps);
    }
    if (
      selectedDivisionEntry === null &&
      selectedCorps !== null &&
      selectedCorps.side === 'allies'
    ) {
      return getReachableHQHexes(campaignState, selectedCorps);
    }
    return new Map<string, ReachableHexEntry>();
  }, [
    campaignState,
    isAnyHexPickActive,
    isInteractivePlayPhase,
    pendingAttackerIds,
    selectedArmyGroupHq,
    selectedCorps,
    selectedDivisionEntry,
  ]);

  // Live Attackable Adjacent Enemy Hexes for selected Allied Division
  const attackableHexKeys = useMemo<ReadonlySet<string>>(() => {
    const keys = new Set<string>();
    if (campaignState === null || isAnyHexPickActive || !isInteractivePlayPhase) {
      return keys;
    }
    if (selectedDivisionEntry === null || selectedDivisionEntry.division.side !== 'allies') {
      return keys;
    }
    const { division, corps } = selectedDivisionEntry;
    if (
      division.hasAttacked ||
      pendingAttackerIds.has(division.id) ||
      corps.posture === 'hold' ||
      corps.posture === 'refit'
    ) {
      return keys;
    }

    for (const { coord } of getNeighbors(division)) {
      const hasAxisUnit =
        getActiveDivisionsAt(campaignState, coord, 'axis').length > 0 ||
        getCorpsHQsAt(campaignState, coord, 'axis').length > 0;
      if (!hasAxisUnit) continue;
      const check = validateAttackOrder(campaignState, [division.id], coord);
      if (check.ok) {
        keys.add(hexKey(coord.col, coord.row));
      }
    }
    return keys;
  }, [
    campaignState,
    isAnyHexPickActive,
    isInteractivePlayPhase,
    pendingAttackerIds,
    selectedDivisionEntry,
  ]);

  // Live Combat Odds Preview (supports multi-division converging attacks)
  const attackPreview = useMemo<ActiveAttackPreview | null>(() => {
    if (
      campaignState === null ||
      publicView === null ||
      previewDraft === null ||
      !isInteractivePlayPhase
    ) {
      return null;
    }
    const { targetCoord, attackerIds } = previewDraft;
    const targetTile = getHex(publicView.hexes, targetCoord.col, targetCoord.row);
    if (targetTile === undefined) return null;

    const validIds = attackerIds.filter((id) => !pendingAttackerIds.has(id));
    if (validIds.length === 0) return null;

    const validation = validateAttackOrder(campaignState, validIds, targetCoord);
    if (!validation.ok) return null;

    const preview = previewCombatOdds(campaignState, validIds, targetCoord);

    const primaryId = validIds[0];
    const eligibleExtraAttackerIds: string[] = [];
    for (const corps of publicView.corps) {
      if (corps.side !== 'allies' || corps.posture === 'hold' || corps.posture === 'refit') {
        continue;
      }
      for (const div of corps.divisions) {
        if (!isActiveDivision(div)) continue;
        if (div.id === primaryId) continue;
        if (div.hasAttacked || pendingAttackerIds.has(div.id)) continue;
        if (hexDistance(div, targetCoord) !== 1) continue;
        if (validIds.includes(div.id)) {
          eligibleExtraAttackerIds.push(div.id);
        } else {
          const check = validateAttackOrder(campaignState, [...validIds, div.id], targetCoord);
          if (check.ok) {
            eligibleExtraAttackerIds.push(div.id);
          }
        }
      }
    }

    const modifierTags = buildModifierTags(campaignState, validIds, targetCoord);

    return {
      targetCoord,
      targetTile,
      attackerIds: validIds,
      eligibleExtraAttackerIds,
      preview,
      modifierTags,
    };
  }, [
    campaignState,
    isInteractivePlayPhase,
    pendingAttackerIds,
    previewDraft,
    publicView,
  ]);

  // -------------------------------------------------------------------------
  // Unified Deterministic Engine Order Dispatcher (with Auto-Save & Undo)
  // -------------------------------------------------------------------------
  const dispatchEngineOrder = useCallback(
    (
      order: OrderPacket,
      options?: { readonly captureUndo?: boolean; readonly successNotice?: string },
    ): { readonly ok: boolean; readonly error?: string } => {
      if (campaignState === null) {
        return { ok: false, error: 'No active campaign loaded.' };
      }

      let workingState = campaignState;
      let workingHistory = orderHistory;

      // Auto-advance BRIEFING -> COMMAND_LOGISTICS if clear and order is not REPLY_DISPATCH
      if (
        workingState.phase === 'BRIEFING' &&
        order.type !== 'REPLY_DISPATCH' &&
        !hasUnresolvedCurrentDispatch(workingState)
      ) {
        const progressed = advancePastBriefingIfClear(workingState, workingHistory);
        workingState = progressed.state;
        workingHistory = progressed.orderHistory;
      }

      // Auto-advance COMMAND_LOGISTICS -> OPERATIONAL when player executes an Operational order
      if (
        workingState.phase === 'COMMAND_LOGISTICS' &&
        OPERATIONAL_ONLY_ORDER_TYPES.has(order.type)
      ) {
        const progressed = advanceToOperationalIfClear(workingState, workingHistory);
        workingState = progressed.state;
        workingHistory = progressed.orderHistory;
      }

      const res = applyOrder(workingState, order);
      if (!res.ok) {
        return { ok: false, error: res.error ?? 'Order rejected by SHAEF rules.' };
      }

      let finalState = res.state;
      let finalHistory: readonly OrderPacket[] = [...workingHistory, order];

      // After answering a BRIEFING cable, advance cleanly to COMMAND_LOGISTICS if no cable remains
      if (order.type === 'REPLY_DISPATCH') {
        const afterReply = advancePastBriefingIfClear(finalState, finalHistory);
        finalState = afterReply.state;
        finalHistory = afterReply.orderHistory;
      }

      if (options?.captureUndo === true) {
        setUndoSnapshot({ state: campaignState, orderHistory });
      } else if (order.type === 'REPLY_DISPATCH' || order.type === 'END_TURN') {
        setUndoSnapshot(null);
      }

      setCampaignState(finalState);
      setOrderHistory(finalHistory);
      saveCampaignToStorage(finalState, finalHistory);

      if (finalState.outcome.status !== 'in_progress') {
        setStatusNotice(finalState.outcome.reason);
      } else if (options?.successNotice !== undefined) {
        setStatusNotice(options.successNotice);
      }

      return { ok: true };
    },
    [campaignState, orderHistory],
  );

  // Operational order helper (captures 1-slot Undo + surfaces errors in top status strip)
  const dispatchOperationalOrder = useCallback(
    (order: OrderPacket, successText?: string): boolean => {
      const res = dispatchEngineOrder(order, {
        captureUndo: true,
        ...(successText !== undefined ? { successNotice: successText } : {}),
      });
      if (!res.ok) {
        setStatusNotice(res.error ?? 'Order rejected by SHAEF rules.');
        return false;
      }
      return true;
    },
    [dispatchEngineOrder],
  );

  // Drawer order helper (returns { ok, error } directly for drawer banners)
  const handleDrawerDispatchOrder = useCallback(
    (order: OrderPacket): { readonly ok: boolean; readonly error?: string } => {
      return dispatchEngineOrder(order, {
        captureUndo: OPERATIONAL_ONLY_ORDER_TYPES.has(order.type),
      });
    },
    [dispatchEngineOrder],
  );

  const handleReplyDispatch = useCallback(
    (instanceId: string, optionId: string): { readonly ok: boolean; readonly error?: string } => {
      return dispatchEngineOrder(
        {
          type: 'REPLY_DISPATCH',
          side: 'allies',
          instanceId,
          optionId,
        },
        { successNotice: 'SHAEF cable reply transmitted.' },
      );
    },
    [dispatchEngineOrder],
  );

  // -------------------------------------------------------------------------
  // Map & Drawer Selection / Pick Mode Handlers
  // -------------------------------------------------------------------------
  const handleSelectDivision = useCallback(
    (divisionId: string) => {
      if (publicView === null) return;
      clearInteractiveModes();
      setStatusNotice(null);
      setSelectedArmyGroupId(null);
      const parent = publicView.corps.find((c) => c.divisions.some((d) => d.id === divisionId));
      setSelection({ divisionId, corpsId: parent?.id ?? null });
      if (inspectedCorpsId !== null && parent !== undefined && parent.id !== inspectedCorpsId) {
        setInspectedCorpsId(null);
      }
    },
    [clearInteractiveModes, inspectedCorpsId, publicView],
  );

  const handleSelectCorps = useCallback(
    (corpsId: string) => {
      clearInteractiveModes();
      setStatusNotice(null);
      setSelectedArmyGroupId(null);
      setSelection({ divisionId: null, corpsId });
      if (inspectedCorpsId !== null && inspectedCorpsId !== corpsId) {
        setInspectedCorpsId(corpsId);
      }
    },
    [clearInteractiveModes, inspectedCorpsId],
  );

  const handleSelectArmyGroupHq = useCallback(
    (armyGroupId: AlliedArmyGroupId) => {
      clearInteractiveModes();
      setStatusNotice(null);
      setInspectedCorpsId(null);
      setSelection({ divisionId: null, corpsId: null });
      setSelectedArmyGroupId(armyGroupId);
    },
    [clearInteractiveModes],
  );

  const handleClearSelection = useCallback(() => {
    setSelection({ divisionId: null, corpsId: null });
    setSelectedArmyGroupId(null);
    setInspectedCorpsId(null);
    clearInteractiveModes();
  }, [clearInteractiveModes]);

  const handleFocusDivisionFromDrawer = useCallback(
    (divisionId: string) => {
      if (publicView === null) return;
      for (const corps of publicView.corps) {
        const div = corps.divisions.find((d) => d.id === divisionId && isActiveDivision(d));
        if (div !== undefined) {
          setInspectedCorpsId(null);
          clearInteractiveModes();
          setSelection({ divisionId: div.id, corpsId: corps.id });
          setFocusTarget({
            col: div.col,
            row: div.row,
            zoom: 1.65,
            forceDivisionsLens: true,
            nonce: nextFocusNonce(),
          });
          return;
        }
      }
    },
    [clearInteractiveModes, nextFocusNonce, publicView],
  );

  const handleStartStandingOrderPick = useCallback(
    (corpsId: string) => {
      setInspectedCorpsId(null);
      setActiveModal('none');
      setPreviewDraft(null);
      setPickingAirborneDrop(null);
      setPickingStrategicAir(null);
      setPickingStandingOrderCorpsId(corpsId);
    },
    [],
  );

  const handleStartAirborneDropPick = useCallback(
    (divisionId: string, corpsId: string) => {
      setInspectedCorpsId(null);
      setActiveModal('none');
      setPreviewDraft(null);
      setPickingStandingOrderCorpsId(null);
      setPickingStrategicAir(null);
      setPickingAirborneDrop({ divisionId, corpsId });
      if (publicView !== null) {
        for (const c of publicView.corps) {
          const div = c.divisions.find((d) => d.id === divisionId && isActiveDivision(d));
          if (div !== undefined) {
            setFocusTarget({
              col: div.col,
              row: div.row,
              zoom: 1.35,
              nonce: nextFocusNonce(),
            });
            break;
          }
        }
      }
    },
    [nextFocusNonce, publicView],
  );

  const handleStartStrategicAirPick = useCallback(
    (missionType: StrategicAirMissionType, wings: 1 | 2) => {
      setActiveModal('none');
      setInspectedCorpsId(null);
      setPreviewDraft(null);
      setPickingStandingOrderCorpsId(null);
      setPickingAirborneDrop(null);
      setPickingStrategicAir({ missionType, wings });
    },
    [],
  );

  const handleHexTap = useCallback(
    (coord: HexCoord) => {
      if (campaignState === null || publicView === null) return;
      const tile = getHex(publicView.hexes, coord.col, coord.row);
      if (tile === undefined) return;

      // 1. Airborne Drop hex-pick mode
      if (pickingAirborneDrop !== null) {
        const ok = dispatchOperationalOrder(
          {
            type: 'AIRBORNE_DROP',
            side: 'allies',
            divisionId: pickingAirborneDrop.divisionId,
            targetCol: coord.col,
            targetRow: coord.row,
          },
          `Airborne Drop executed onto (${String(coord.col)},${String(coord.row)})${tile.cityName !== undefined ? ` ${tile.cityName}` : ''}.`,
        );
        if (ok) {
          setSelection({
            divisionId: pickingAirborneDrop.divisionId,
            corpsId: pickingAirborneDrop.corpsId,
          });
          setPickingAirborneDrop(null);
        }
        return;
      }

      // 2. Strategic Air Mission hex-pick mode
      if (pickingStrategicAir !== null) {
        if (!isPassableTerrain(tile.terrain)) {
          setStatusNotice('Select a passable land hex for the Strategic Air Mission.');
          return;
        }
        const res = dispatchEngineOrder(
          {
            type: 'ASSIGN_STRATEGIC_AIR_MISSION',
            side: 'allies',
            missionType: pickingStrategicAir.missionType,
            targetCol: coord.col,
            targetRow: coord.row,
            wings: pickingStrategicAir.wings,
          },
          {
            successNotice: `${pickingStrategicAir.missionType.replace(/_/g, ' ').toUpperCase()} (${String(pickingStrategicAir.wings)}W) assigned to (${String(coord.col)},${String(coord.row)}).`,
          },
        );
        if (res.ok) {
          setPickingStrategicAir(null);
        } else {
          setPickingStrategicAir(null);
          setStatusNotice(res.error ?? 'Strategic Air Mission rejected.');
        }
        return;
      }

      // 3. Standing Corps Order hex-pick mode
      if (pickingStandingOrderCorpsId !== null) {
        if (!isPassableTerrain(tile.terrain)) {
          setStatusNotice('Select a passable land hex for Corps advance.');
          return;
        }
        const ok = dispatchOperationalOrder(
          {
            type: 'SET_CORPS_STANDING_ORDER',
            side: 'allies',
            corpsId: pickingStandingOrderCorpsId,
            standingOrder: 'advance_to_hex',
            target: coord,
          },
          `Standing advance order set toward (${String(coord.col)},${String(coord.row)})${tile.cityName !== undefined ? ` ${tile.cityName}` : ''}.`,
        );
        if (ok) {
          setPickingStandingOrderCorpsId(null);
        }
        return;
      }

      const key = hexKey(coord.col, coord.row);

      // 4. Attackable adjacent enemy hex -> open Odds Preview Strip
      if (
        selectedDivisionEntry !== null &&
        selectedDivisionEntry.division.side === 'allies' &&
        attackableHexKeys.has(key)
      ) {
        setPreviewDraft({
          targetCoord: coord,
          attackerIds: [selectedDivisionEntry.division.id],
        });
        setStatusNotice(null);
        return;
      }

      // 5. Reachable movement hex -> execute MOVE_ARMY_GROUP_HQ, MOVE_DIVISION, or MOVE_CORPS_HQ
      if (reachableHexes.has(key)) {
        if (selectedArmyGroupHq !== null) {
          dispatchOperationalOrder(
            {
              type: 'MOVE_ARMY_GROUP_HQ',
              side: 'allies',
              armyGroupId: selectedArmyGroupHq.id,
              targetCol: coord.col,
              targetRow: coord.row,
            },
            `${selectedArmyGroupHq.name} HQ relocated to (${String(coord.col)},${String(coord.row)}).`,
          );
          return;
        }
        if (selectedDivisionEntry !== null && selectedDivisionEntry.division.side === 'allies') {
          setPreviewDraft(null);
          dispatchOperationalOrder(
            {
              type: 'MOVE_DIVISION',
              side: 'allies',
              divisionId: selectedDivisionEntry.division.id,
              targetCol: coord.col,
              targetRow: coord.row,
            },
            `${formatShortDivChip(selectedDivisionEntry.division.name)} moved to (${String(coord.col)},${String(coord.row)}).`,
          );
          return;
        }
        if (
          selectedDivisionEntry === null &&
          selectedCorps !== null &&
          selectedCorps.side === 'allies'
        ) {
          dispatchOperationalOrder(
            {
              type: 'MOVE_CORPS_HQ',
              side: 'allies',
              corpsId: selectedCorps.id,
              targetCol: coord.col,
              targetRow: coord.row,
            },
            `${selectedCorps.name} HQ relocated to (${String(coord.col)},${String(coord.row)}).`,
          );
          return;
        }
      }

      // 6. Select unit on tapped hex (friendly first, then revealed enemy)
      const alliedDivs = getActiveDivisionsAt(campaignState, coord, 'allies');
      const alliedHqs = getCorpsHQsAt(campaignState, coord, 'allies');
      if (alliedDivs.length > 0) {
        const curIdx = alliedDivs.findIndex((d) => d.id === selection.divisionId);
        const nextDiv = alliedDivs[(curIdx + 1) % alliedDivs.length];
        if (nextDiv !== undefined) {
          handleSelectDivision(nextDiv.id);
          return;
        }
      }
      if (alliedHqs.length > 0 && alliedHqs[0] !== undefined) {
        handleSelectCorps(alliedHqs[0].id);
        return;
      }

      const axisDivs = getActiveDivisionsAt(campaignState, coord, 'axis').filter((d) =>
        publicView.corps.some((c) => c.id === d.corpsId && c.revealedToPlayer),
      );
      if (axisDivs[0] !== undefined) {
        handleSelectDivision(axisDivs[0].id);
        return;
      }
      const axisHqs = getCorpsHQsAt(campaignState, coord, 'axis').filter(
        (c) => c.revealedToPlayer,
      );
      if (axisHqs[0] !== undefined) {
        handleSelectCorps(axisHqs[0].id);
        return;
      }

      // Empty hex tapped -> clear selection
      handleClearSelection();
    },
    [
      attackableHexKeys,
      campaignState,
      dispatchEngineOrder,
      dispatchOperationalOrder,
      handleClearSelection,
      handleSelectCorps,
      handleSelectDivision,
      pickingAirborneDrop,
      pickingStandingOrderCorpsId,
      pickingStrategicAir,
      publicView,
      reachableHexes,
      selectedArmyGroupHq,
      selectedCorps,
      selectedDivisionEntry,
      selection.divisionId,
    ],
  );

  const handleTogglePreviewAttacker = useCallback((divisionId: string) => {
    setPreviewDraft((prev) => {
      if (prev === null) return null;
      const exists = prev.attackerIds.includes(divisionId);
      if (exists) {
        if (prev.attackerIds.length <= 1) return prev;
        return {
          ...prev,
          attackerIds: prev.attackerIds.filter((id) => id !== divisionId),
        };
      }
      return {
        ...prev,
        attackerIds: [...prev.attackerIds, divisionId],
      };
    });
  }, []);

  const handleConfirmAttack = useCallback(() => {
    if (attackPreview === null) return;
    const ok = dispatchOperationalOrder(
      {
        type: 'ATTACK_HEX',
        side: 'allies',
        attackerDivisionIds: attackPreview.attackerIds,
        targetCol: attackPreview.targetCoord.col,
        targetRow: attackPreview.targetCoord.row,
      },
      `Attack queued on (${String(attackPreview.targetCoord.col)},${String(attackPreview.targetCoord.row)}) — resolves on END TURN.`,
    );
    if (ok) {
      setPreviewDraft(null);
    }
  }, [attackPreview, dispatchOperationalOrder]);

  const handleUndo = useCallback(() => {
    if (undoSnapshot === null) return;
    setCampaignState(undoSnapshot.state);
    setOrderHistory(undoSnapshot.orderHistory);
    saveCampaignToStorage(undoSnapshot.state, undoSnapshot.orderHistory);
    setUndoSnapshot(null);
    clearInteractiveModes();
    setStatusNotice('Last operational order undone.');
  }, [clearInteractiveModes, undoSnapshot]);

  const handleSetPosture = useCallback(
    (corpsId: string, posture: PostureType) => {
      dispatchOperationalOrder(
        {
          type: 'SET_POSTURE',
          side: 'allies',
          corpsId,
          posture,
        },
        `Corps posture set to ${posture.toUpperCase()}.`,
      );
    },
    [dispatchOperationalOrder],
  );

  const handleSetStandingOrder = useCallback(
    (corpsId: string, standingOrder: StandingOrderType) => {
      if (standingOrder === 'advance_to_hex') {
        handleStartStandingOrderPick(corpsId);
        return;
      }
      setPickingStandingOrderCorpsId(null);
      dispatchOperationalOrder(
        {
          type: 'SET_CORPS_STANDING_ORDER',
          side: 'allies',
          corpsId,
          standingOrder,
        },
        standingOrder === 'manual'
          ? 'Standing Corps Order cleared.'
          : `Standing Corps Order set to ${standingOrder.replace('_', ' ').toUpperCase()}.`,
      );
    },
    [dispatchOperationalOrder, handleStartStandingOrderPick],
  );

  const handleEndTurn = useCallback(() => {
    if (campaignState === null || publicView === null) return;
    if (publicView.outcome.status !== 'in_progress') {
      setActiveModal('theater_summary');
      return;
    }
    if (unresolvedDispatch !== null) {
      setInspectedCorpsId(null);
      setActiveModal('sitrep');
      setStatusNotice('Answer pending SHAEF dispatch in SITREP before ending turn.');
      return;
    }

    const ready = advanceToOperationalIfClear(campaignState, orderHistory);
    const result = endTurn(ready.state);
    const afterEndHistory: readonly OrderPacket[] = [
      ...ready.orderHistory,
      { type: 'END_TURN', side: 'allies' },
    ];
    const nextTurn = advancePastBriefingIfClear(result.state, afterEndHistory);

    setCampaignState(nextTurn.state);
    setOrderHistory(nextTurn.orderHistory);
    saveCampaignToStorage(nextTurn.state, nextTurn.orderHistory);
    setUndoSnapshot(null);
    clearInteractiveModes();
    setSelection({ divisionId: null, corpsId: null });
    setInspectedCorpsId(null);
    setHasUnreadSitrep(true);

    if (nextTurn.state.outcome.status !== 'in_progress') {
      setActiveModal('theater_summary');
      setStatusNotice(nextTurn.state.outcome.reason);
    } else if (hasUnresolvedCurrentDispatch(nextTurn.state)) {
      setActiveModal('sitrep');
      setStatusNotice(`Turn ${String(nextTurn.state.turn)}: Priority SHAEF cable received.`);
    } else {
      setStatusNotice(
        `Turn ${String(nextTurn.state.turn)} (${formatDisplayDate(nextTurn.state.dateISO)}) • Weather: ${formatWeatherShort(nextTurn.state.weather)}.`,
      );
    }
  }, [campaignState, clearInteractiveModes, orderHistory, publicView, unresolvedDispatch]);

  // Co-located Allied units on the selected division's hex (1-tap stack switcher)
  const colocatedAlliedUnits = useMemo(() => {
    if (
      campaignState === null ||
      selectedDivisionEntry === null ||
      selectedDivisionEntry.division.side !== 'allies'
    ) {
      return { divs: [] as Division[], hqs: [] as Corps[] };
    }
    const coord: HexCoord = {
      col: selectedDivisionEntry.division.col,
      row: selectedDivisionEntry.division.row,
    };
    return {
      divs: getActiveDivisionsAt(campaignState, coord, 'allies'),
      hqs: getCorpsHQsAt(campaignState, coord, 'allies'),
    };
  }, [campaignState, selectedDivisionEntry]);

  // Derived 9 VP cities for Theater Summary modal
  const vpCities = useMemo(() => {
    if (publicView === null) return [];
    return publicView.hexes
      .filter((h) => h.vpValue > 0)
      .sort((a, b) => b.vpValue - a.vpValue || (a.cityName ?? '').localeCompare(b.cityName ?? ''));
  }, [publicView]);

  // -------------------------------------------------------------------------
  // Screen 1: Turn 0 Setup Wizard (fresh session / New Campaign)
  // -------------------------------------------------------------------------
  if (screen === 'wizard' || campaignState === null || publicView === null) {
    return (
      <TurnZeroWizard
        savedSummary={savedSummary}
        onLaunchCampaign={handleLaunchCampaign}
        onContinueSaved={handleContinueSaved}
        onImportSaveJson={handleImportSaveJson}
      />
    );
  }

  const sitrepBadgeActive = hasUnreadSitrep || unresolvedDispatch !== null;
  const initialCenterHex = getCampaignFocusCenter(campaignState);

  return (
    <div className="h-dvh w-full bg-[var(--bg-map-land)] flex justify-center overflow-hidden">
      <div className="w-full max-w-[430px] h-full bg-[var(--bg-paper)] sm:border-x-[1.5px] sm:border-[var(--ink-primary)] flex flex-col overflow-hidden relative">
        {/* 1. Top Masthead Bar (52px height, >= 44px clickable target) */}
        <header className="h-[52px] shrink-0 border-b-[1.5px] border-[var(--ink-primary)] bg-[var(--bg-paper)]">
          <button
            type="button"
            onClick={() => {
              setInspectedCorpsId(null);
              setActiveModal('theater_summary');
            }}
            aria-label="Open Theater VP and Command Climate Summary"
            className="w-full h-full min-h-[44px] px-1.5 min-[360px]:px-2 flex items-center justify-between gap-1 text-left cursor-pointer hover:bg-[var(--bg-card)] transition-colors"
          >
            {/* Left: 5-Star Ring + Turn & Date + Weather & Phase */}
            <div className="flex items-center gap-1.5 min-w-0">
              <FiveStarRing className="w-6 h-6 min-[360px]:w-7 min-[360px]:h-7 shrink-0" />
              <div className="min-w-0 leading-tight">
                <div
                  className="text-[11px] min-[360px]:text-[12.5px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] whitespace-nowrap"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  TURN {publicView.turn} • {formatDisplayDate(publicView.dateISO)}
                </div>
                <div
                  className="flex items-center gap-1 text-[9px] min-[360px]:text-[9.5px] font-semibold uppercase tracking-[0.03em] text-[var(--ink-secondary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  <span className="text-[var(--accent-navy)]">
                    {formatWeatherShort(publicView.weather)}
                  </span>
                  <span>•</span>
                  <span>{formatPhaseShort(publicView.phase)}</span>
                </div>
              </div>
            </div>

            {/* Right: Compact Monospace Stat Pills (AIR, FUEL, VP) */}
            <div
              className="flex items-center gap-0.5 min-[360px]:gap-1 shrink-0 text-[9px] min-[360px]:text-[9.5px] font-bold uppercase"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              <span className="px-1 min-[360px]:px-1.5 py-1 bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] text-[var(--ink-primary)]">
                AIR {publicView.airWingsTotal}
              </span>
              <span
                className={`px-1 min-[360px]:px-1.5 py-1 bg-[var(--bg-card)] border rounded-[2px] ${
                  publicView.fuelPool < 35
                    ? 'border-[var(--accent-crimson)] text-[var(--accent-crimson)]'
                    : publicView.fuelPool < 60
                      ? 'border-[var(--status-warn)] text-[var(--status-warn)]'
                      : 'border-[var(--ink-primary)] text-[var(--ink-primary)]'
                }`}
              >
                FUEL {publicView.fuelPool}%
              </span>
              <span className="px-1 min-[360px]:px-1.5 py-1 bg-[var(--accent-navy)] border border-[var(--ink-primary)] rounded-[2px] text-[#FAF7F0]">
                VP {currentVP}
              </span>
            </div>
          </button>
        </header>

        {/* Dismissible Operational / Resume Status Strip */}
        {statusNotice !== null && (
          <div
            className="shrink-0 min-h-[44px] pl-2.5 pr-1 bg-[var(--bg-card)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-2"
            role="status"
          >
            <span
              className="text-[10.5px] font-medium text-[var(--ink-primary)] truncate"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {statusNotice}
            </span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss status notice"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[13px] font-bold text-[var(--ink-secondary)] cursor-pointer hover:text-[var(--ink-primary)] shrink-0"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              ×
            </button>
          </div>
        )}

        {/* 2. Flexible Middle Interactive 30x38 Hex Map Viewport */}
        <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
          <MapViewport
            publicView={publicView}
            selectedDivisionId={selection.divisionId}
            selectedCorpsId={selection.corpsId}
            selectedArmyGroupId={selectedArmyGroupId}
            pickingStandingOrderCorpsId={pickingStandingOrderCorpsId}
            pickingAirborneDrop={pickingAirborneDrop}
            pickingStrategicAir={pickingStrategicAir}
            reachableHexes={reachableHexes}
            attackableHexKeys={attackableHexKeys}
            supplyDistances={supplyDistances}
            supplyTraceRange={supplyTraceRange}
            scheldtCleared={scheldtCleared}
            attackPreview={attackPreview}
            initialCenterHex={initialCenterHex}
            focusTarget={focusTarget}
            onSelectDivision={handleSelectDivision}
            onSelectCorps={handleSelectCorps}
            onSelectArmyGroupHq={handleSelectArmyGroupHq}
            onClearSelection={handleClearSelection}
            onHexTap={handleHexTap}
            onTogglePreviewAttacker={handleTogglePreviewAttacker}
            onConfirmAttack={handleConfirmAttack}
            onCancelAttackPreview={() => setPreviewDraft(null)}
            onCancelStandingOrderPick={() => setPickingStandingOrderCorpsId(null)}
            onCancelAirborneDropPick={() => setPickingAirborneDrop(null)}
            onCancelStrategicAirPick={() => setPickingStrategicAir(null)}
          />
        </main>

        {/* 3.0 Compact Physical Army Group HQ Command Bar */}
        {inspectedCorpsId === null && selectedArmyGroupHq !== null && (
          <section
            aria-label="Selected Army Group HQ command bar"
            className="shrink-0 bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-2 flex flex-col gap-1.5"
          >
            {(() => {
              const visitTarget = {
                kind: 'army_group' as const,
                commander: selectedArmyGroupHq.commander,
              };
              const costInfo = getCommanderVisitCost(publicView, visitTarget);
              const mpRemaining = Math.max(0, HQ_MOVE_BASE - selectedArmyGroupHq.mpSpent);
              const canVisit =
                publicView.outcome.status === 'in_progress' &&
                !publicView.commanderVisitUsedThisTurn &&
                publicView.fuelPool >= costInfo.fuelCost;
              const isVisited = publicView.armyGroupVisitBonus === selectedArmyGroupHq.commander;
              const subordinateCount = publicView.corps.filter(
                (c) => c.side === 'allies' && c.armyGroup === selectedArmyGroupHq.id,
              ).length;

              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CommanderPortrait
                        portraitId={selectedArmyGroupHq.portraitId}
                        alt={selectedArmyGroupHq.commanderName}
                        size={36}
                        className="shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className="text-[12px] font-bold uppercase tracking-wide text-[var(--ink-primary)] truncate"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {selectedArmyGroupHq.name} HQ
                          </span>
                          <span
                            className="px-1 py-0.5 bg-[#FAF7F0] border border-[#B48A3E] text-[#7A5920] text-[8.5px] font-bold uppercase rounded-[2px]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            ({String(selectedArmyGroupHq.col)},{String(selectedArmyGroupHq.row)})
                          </span>
                          {isVisited && (
                            <span
                              className="px-1 py-0.5 bg-[var(--status-good)] text-[#FAF7F0] text-[8px] font-bold uppercase rounded-[2px]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              +5% COORD
                            </span>
                          )}
                        </div>
                        <div
                          className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)] truncate"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {selectedArmyGroupHq.commanderName} • {String(subordinateCount)} CORPS •{' '}
                          {String(costInfo.distanceHexes)} HEX FROM PORT • {String(mpRemaining)}/
                          {String(HQ_MOVE_BASE)} MP
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      aria-label="Close Army Group HQ bar"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-[var(--ink-primary)] rounded-[2px] bg-[var(--bg-paper)] text-[var(--ink-primary)] font-bold text-sm cursor-pointer shrink-0"
                    >
                      ×
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[9.5px] text-[var(--ink-secondary)] leading-tight"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {mpRemaining > 0
                        ? 'Tap any highlighted Allied hex to relocate HQ.'
                        : 'HQ movement exhausted this turn.'}
                      {costInfo.weatherDelayed ? ' • Weather delays flight 1T.' : ''}
                    </span>
                    <button
                      type="button"
                      disabled={!canVisit}
                      onClick={() => {
                        const res = handleDrawerDispatchOrder({
                          type: 'COMMANDER_VISIT',
                          side: 'allies',
                          target: visitTarget,
                        });
                        if (res.ok) {
                          setStatusNotice(
                            `Commander's Flight dispatched to ${selectedArmyGroupHq.commanderName} (-${String(costInfo.fuelCost)} Fuel).`,
                          );
                        } else if (res.error !== undefined) {
                          setStatusNotice(res.error);
                        }
                      }}
                      className="min-h-[44px] px-2.5 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {publicView.commanderVisitUsedThisTurn
                        ? 'FLIGHT USED'
                        : `VISIT (-${String(costInfo.fuelCost)} FUEL)`}
                    </button>
                  </div>
                </>
              );
            })()}
          </section>
        )}

        {/* 3A. Full Tabbed Corps / Division Inspector Drawer (Option C UNITS / POSTURE / AIR) */}
        {inspectedCorpsId !== null && (
          <CorpsDrawer
            view={publicView}
            corpsId={inspectedCorpsId}
            selectedDivisionId={selection.divisionId}
            onClose={() => setInspectedCorpsId(null)}
            onFocusDivision={handleFocusDivisionFromDrawer}
            onDispatchOrder={handleDrawerDispatchOrder}
            onStartStandingOrderPick={handleStartStandingOrderPick}
            onStartAirborneDropPick={handleStartAirborneDropPick}
          />
        )}

        {/* 3B. Compact Quick Division Action Bar (when CorpsDrawer is closed) */}
        {inspectedCorpsId === null && selectedDivisionEntry !== null && (
          <section
            aria-label="Selected division command bar"
            className="shrink-0 max-h-[42dvh] overflow-y-auto touch-pan-y overscroll-contain bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-2 flex flex-col gap-1.5"
          >
            {(() => {
              const { division, corps } = selectedDivisionEntry;
              const isAllied = division.side === 'allies';
              const inCmd = division.inCommandRadius || isDivisionCommandExempt(division);
              const effPct = Math.max(0, 100 - division.fatigue);
              const effectiveMp = isAllied
                ? getEffectiveDivisionMP(campaignState, division, corps)
                : division.moveBase;
              const remainingMp = Math.max(0, effectiveMp - division.mpSpent);
              const isQueuedAtk = pendingAttackerIds.has(division.id);

              return (
                <>
                  {/* Division Identity Row */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <UnitInsignia
                        insigniaId={division.insigniaId}
                        size={30}
                        className="shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="text-[13px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] truncate"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {division.name}
                          </span>
                          {isAllied ? (
                            <span
                              className={`px-1 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border ${
                                inCmd
                                  ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                                  : 'border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/15'
                              }`}
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {inCmd ? 'IN CMD' : 'OUT OF CMD -20%'}
                            </span>
                          ) : (
                            <span
                              className="px-1 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border border-[var(--accent-axis)] text-[var(--accent-axis)] bg-[var(--bg-paper)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              OB WEST • G-2
                            </span>
                          )}
                        </div>
                        <div
                          className="flex flex-wrap items-center gap-x-1.5 text-[9.5px] min-[360px]:text-[10px] font-semibold text-[var(--ink-secondary)] mt-0.5 leading-snug"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <span className="whitespace-nowrap">
                            STR {division.strength}% | EFF {effPct}% |{' '}
                            {isAllied || staffMods?.revealEnemySupply === true
                              ? `SUP ${formatSupplyShort(division.supplyStatus)}`
                              : 'SUP EST'}
                          </span>
                          <span className="whitespace-nowrap text-[var(--ink-primary)]">
                            [{division.attackBase}-{division.defenseBase}-{division.moveBase}]
                            {isAllied ? ` • MP ${remainingMp.toFixed(1).replace(/\.0$/, '')}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setInspectedCorpsId(corps.id)}
                        aria-label={isAllied ? 'Inspect parent Corps drawer' : 'Inspect Axis Corps G-2 dossier'}
                        className="min-w-[44px] min-h-[44px] px-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer hover:brightness-110 shrink-0"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {isAllied ? 'CORPS' : 'INTEL'}
                      </button>
                      <button
                        type="button"
                        onClick={handleClearSelection}
                        aria-label="Deselect unit"
                        className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold text-[var(--ink-primary)] cursor-pointer shrink-0 hover:bg-[var(--bg-map-land)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  {/* Stack Switcher Row when multiple Allied units share this hex */}
                  {isAllied &&
                    colocatedAlliedUnits.divs.length + colocatedAlliedUnits.hqs.length > 1 && (
                      <div className="flex flex-nowrap overflow-x-auto touch-pan-x overscroll-x-contain items-center gap-1">
                        <span
                          className="text-[9px] font-bold uppercase text-[var(--ink-secondary)] shrink-0"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          HEX STACK:
                        </span>
                        {colocatedAlliedUnits.hqs.map((hq) => (
                          <button
                            key={hq.id}
                            type="button"
                            onClick={() => handleSelectCorps(hq.id)}
                            className="shrink-0 min-h-[44px] min-w-[44px] px-2 bg-[var(--accent-navy)] text-[#FAF7F0] border border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {hq.name.replace(/\s*Corps/i, '')} HQ
                          </button>
                        ))}
                        {colocatedAlliedUnits.divs.map((d) => {
                          const active = d.id === division.id;
                          return (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => handleSelectDivision(d.id)}
                              aria-pressed={active}
                              className={`shrink-0 min-h-[44px] min-w-[44px] px-2 border border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer ${
                                active
                                  ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                                  : 'bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                              }`}
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {formatShortDivChip(d.name)}
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {/* Division Quick Controls Row */}
                  {isAllied && (
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="text-[10px] text-[var(--ink-secondary)] leading-tight min-w-0 flex-1"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {isQueuedAtk
                          ? 'Committed to queued attack.'
                          : remainingMp <= 0 && attackableHexKeys.size === 0
                            ? 'No movement remaining this turn.'
                            : 'Tap blue hex to move, red hex to attack.'}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleSetPosture(
                              corps.id,
                              corps.posture === 'hold' ? 'standard' : 'hold',
                            )
                          }
                          aria-pressed={corps.posture === 'hold'}
                          className={`min-h-[44px] min-w-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer ${
                            corps.posture === 'hold'
                              ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                              : 'bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                          }`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {corps.posture === 'hold' ? 'DUG IN' : 'DIG IN'}
                        </button>
                        {undoSnapshot !== null && (
                          <button
                            type="button"
                            onClick={handleUndo}
                            className="min-h-[44px] min-w-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--accent-crimson)] cursor-pointer"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            UNDO
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </section>
        )}

        {/* 3C. Compact Selected Corps HQ Dual-Speed Bar (with 1-tap INSPECT CORPS drawer CTA) */}
        {inspectedCorpsId === null &&
          selectedDivisionEntry === null &&
          selectedCorps !== null && (
            <section
              aria-label="Selected corps headquarters command bar"
              className="shrink-0 max-h-[42dvh] overflow-y-auto touch-pan-y overscroll-contain bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-2 flex flex-col gap-1.5"
            >
              {/* Corps Header */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <UnitInsignia
                    insigniaId={selectedCorps.insigniaId}
                    size={30}
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-[13px] font-bold uppercase tracking-[0.03em] text-[var(--ink-primary)] truncate"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {selectedCorps.name} • {selectedCorps.commanderName.split('/')[0]?.trim()}
                    </div>
                    <div
                      className="text-[9.5px] font-semibold text-[var(--ink-secondary)] uppercase truncate"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {selectedCorps.side === 'allies'
                        ? `HQ (${selectedCorps.col},${selectedCorps.row}) • 3-HEX TETHER • TAP BLUE HEX TO MOVE`
                        : `OB WEST HQ (${selectedCorps.col},${selectedCorps.row}) • G-2 CONTACT`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setInspectedCorpsId(selectedCorps.id)}
                    aria-label={
                      selectedCorps.side === 'allies'
                        ? `Inspect ${selectedCorps.name} drawer`
                        : `Inspect ${selectedCorps.name} G-2 intelligence card`
                    }
                    className="min-w-[44px] min-h-[44px] px-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer hover:brightness-110"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {selectedCorps.side === 'allies' ? 'CORPS' : 'G-2 INTEL'}
                  </button>
                  {undoSnapshot !== null && selectedCorps.side === 'allies' && (
                    <button
                      type="button"
                      onClick={handleUndo}
                      className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--accent-crimson)] cursor-pointer"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      UNDO
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    aria-label="Deselect corps"
                    className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold text-[var(--ink-primary)] cursor-pointer"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    ×
                  </button>
                </div>
              </div>

              {selectedCorps.side === 'allies' && (
                <>
                  {/* Quick Posture Row */}
                  <div className="grid grid-cols-4 gap-1">
                    {(['assault', 'standard', 'hold', 'refit'] as const).map((posture) => {
                      const active = selectedCorps.posture === posture;
                      return (
                        <button
                          key={posture}
                          type="button"
                          onClick={() => handleSetPosture(selectedCorps.id, posture)}
                          aria-pressed={active}
                          className={`min-h-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                              : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                          }`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {posture}
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick Standing Order Row */}
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      onClick={() => handleSetStandingOrder(selectedCorps.id, 'advance_to_hex')}
                      aria-pressed={
                        selectedCorps.standingOrder === 'advance_to_hex' ||
                        pickingStandingOrderCorpsId === selectedCorps.id
                      }
                      className={`min-h-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9px] font-bold uppercase leading-tight cursor-pointer ${
                        selectedCorps.standingOrder === 'advance_to_hex' ||
                        pickingStandingOrderCorpsId === selectedCorps.id
                          ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                          : 'bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {selectedCorps.standingOrder === 'advance_to_hex' &&
                      selectedCorps.standingOrderTarget !== undefined
                        ? `ADV (${selectedCorps.standingOrderTarget.col},${selectedCorps.standingOrderTarget.row})`
                        : 'ADV → HEX'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetStandingOrder(selectedCorps.id, 'hold_sector')}
                      aria-pressed={selectedCorps.standingOrder === 'hold_sector'}
                      className={`min-h-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9px] font-bold uppercase leading-tight cursor-pointer ${
                        selectedCorps.standingOrder === 'hold_sector'
                          ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                          : 'bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      HOLD SECT
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetStandingOrder(selectedCorps.id, 'refit')}
                      aria-pressed={selectedCorps.standingOrder === 'refit'}
                      className={`min-h-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9px] font-bold uppercase leading-tight cursor-pointer ${
                        selectedCorps.standingOrder === 'refit'
                          ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                          : 'bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      REFIT
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetStandingOrder(selectedCorps.id, 'manual')}
                      aria-pressed={selectedCorps.standingOrder === 'manual'}
                      className={`min-h-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9px] font-bold uppercase leading-tight cursor-pointer ${
                        selectedCorps.standingOrder === 'manual'
                          ? 'bg-[var(--bg-map-land)] text-[var(--ink-primary)]'
                          : 'bg-[var(--bg-paper)] text-[var(--ink-secondary)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      CLEAR
                    </button>
                  </div>

                  {/* Attached Division Quick Switcher Chips */}
                  <div className="flex flex-nowrap overflow-x-auto touch-pan-x overscroll-x-contain gap-1">
                    {selectedCorps.divisions.filter(isActiveDivision).map((div) => (
                      <button
                        key={div.id}
                        type="button"
                        onClick={() => handleFocusDivisionFromDrawer(div.id)}
                        className="shrink-0 min-h-[44px] min-w-[44px] px-2 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] flex items-center gap-1 text-[9.5px] font-semibold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] whitespace-nowrap"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        <UnitInsignia insigniaId={div.insigniaId} size={16} />
                        <span>{formatShortDivChip(div.name)}</span>
                        <span className="text-[var(--ink-secondary)]">{div.strength}%</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

        {/* Slim Operational Undo / Pending Attacks Bar when nothing is selected */}
        {inspectedCorpsId === null &&
          selectedDivisionEntry === null &&
          selectedCorps === null &&
          (undoSnapshot !== null || publicView.pendingAttacks.length > 0) && (
            <div className="shrink-0 bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-1 flex items-center justify-between gap-2">
              <span
                className="text-[10px] font-semibold uppercase text-[var(--ink-secondary)] truncate"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {publicView.pendingAttacks.length > 0
                  ? `${String(publicView.pendingAttacks.length)} ATTACK${publicView.pendingAttacks.length > 1 ? 'S' : ''} QUEUED FOR END TURN`
                  : 'OPERATIONAL ORDER READY'}
              </span>
              {undoSnapshot !== null && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="min-h-[44px] min-w-[44px] px-2.5 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--accent-crimson)] cursor-pointer shrink-0"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  UNDO ORDER
                </button>
              )}
            </div>
          )}

        {/* 4. Fixed Bottom Action Dock (56px height, 4 equal ink-bordered cells, all >= 44px) */}
        <nav
          aria-label="Primary SHAEF command dock"
          className="h-[56px] shrink-0 grid grid-cols-4 border-t-[1.5px] border-[var(--ink-primary)] bg-[var(--bg-paper)] divide-x-[1.5px] divide-[var(--ink-primary)]"
        >
          <button
            type="button"
            onClick={() => {
              setInspectedCorpsId(null);
              setActiveModal('sitrep');
              setHasUnreadSitrep(false);
            }}
            className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer transition-colors ${
              activeModal === 'sitrep'
                ? 'bg-[var(--bg-card)] text-[var(--accent-crimson)]'
                : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-card)]'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <span>SITREP</span>
            {sitrepBadgeActive && (
              <span
                aria-label="Unread SITREP dispatch"
                className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-[var(--accent-crimson)] border border-[#FAF7F0]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setInspectedCorpsId(null);
              setHqInitialTab('staff');
              setActiveModal('hq');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer transition-colors ${
              activeModal === 'hq' && hqInitialTab === 'staff'
                ? 'bg-[var(--bg-card)] text-[var(--accent-crimson)]'
                : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-card)]'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <span>STAFF</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setInspectedCorpsId(null);
              setHqInitialTab('supply');
              setActiveModal('hq');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer transition-colors ${
              activeModal === 'hq' && hqInitialTab === 'supply'
                ? 'bg-[var(--bg-card)] text-[var(--accent-crimson)]'
                : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-card)]'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <span>SUPPLY</span>
          </button>

          <button
            type="button"
            onClick={handleEndTurn}
            className="min-h-[44px] px-1 flex flex-col items-center justify-center bg-[var(--accent-crimson)] text-[#FAF7F0] text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:brightness-110 transition-all"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <span>
              {publicView.pendingAttacks.length > 0
                ? `END (${String(publicView.pendingAttacks.length)})`
                : 'END TURN'}
            </span>
          </button>
        </nav>

        {/* ------------------------------------------------------------------ */}
        {/* Milestone 3 Option C Editorial Overlays                            */}
        {/* ------------------------------------------------------------------ */}

        {/* 1. Morning SITREP & Teleprinter Dispatch Dossier Modal */}
        {activeModal === 'sitrep' && (
          <SitrepModal
            view={publicView}
            onClose={() => setActiveModal('none')}
            onReplyDispatch={handleReplyDispatch}
          />
        )}

        {/* 2. SHAEF HQ, Supply, Ordnance, Air, Staff & Save Drawer */}
        {activeModal === 'hq' && (
          <HqSupplyDrawer
            view={publicView}
            initialTab={hqInitialTab}
            onClose={() => setActiveModal('none')}
            onDispatchOrder={handleDrawerDispatchOrder}
            onStartStrategicAirPick={handleStartStrategicAirPick}
            onExportSaveJson={handleExportSaveJson}
            onImportSaveJson={handleImportSaveJson}
            onNewCampaign={handleNewCampaign}
          />
        )}

        {/* 3. Top Masthead Theater VP & Qualitative Command Climate Modal */}
        {activeModal === 'theater_summary' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Theater VP and Command Climate Summary"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setActiveModal('none');
              }
            }}
            className="absolute inset-0 z-50 bg-[#1F2326]/60 flex flex-col justify-end sm:justify-center p-2"
          >
            <div className="bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] max-h-[86dvh] w-full flex flex-col overflow-hidden">
              <div className="bg-[var(--ink-primary)] text-[#FAF7F0] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <FiveStarRing className="w-5 h-5 shrink-0" />
                  <h2
                    className="text-[14px] font-bold uppercase tracking-[0.05em] truncate"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    THEATER VP &amp; COMMAND CLIMATE
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  aria-label="Close Theater Summary"
                  className="min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center text-[16px] font-bold text-[#FAF7F0] cursor-pointer hover:text-[var(--bg-map-land)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ×
                </button>
              </div>

              <div className="flex-1 overflow-y-auto touch-pan-y overscroll-contain p-3 flex flex-col gap-3">
                {/* Eisenhower Portrait + Theater VP Header */}
                <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CommanderPortrait
                      portraitId="eisenhower"
                      alt="Gen. Dwight D. Eisenhower"
                      size={44}
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <div
                        className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)] truncate"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        SUPREME ALLIED COMMANDER • {publicView.dateISO}
                      </div>
                      <div
                        className="text-[20px] font-bold text-[var(--accent-navy)] leading-tight"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {currentVP} / 100 VP
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      TURN
                    </div>
                    <div
                      className="text-[14px] font-bold text-[var(--ink-primary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {publicView.turn} / {publicView.maxTurns}
                    </div>
                  </div>
                </div>

                {publicView.outcome.status !== 'in_progress' && (
                  <div className="bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-3 flex flex-col gap-2">
                    <div
                      className="text-[14px] font-bold uppercase tracking-[0.05em]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {publicView.outcome.status.replace(/_/g, ' ')}
                    </div>
                    <p className="text-[12px] leading-snug">{publicView.outcome.reason}</p>
                    <button
                      type="button"
                      onClick={handleNewCampaign}
                      className="min-h-[44px] px-3 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] font-bold uppercase cursor-pointer"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      NEW CAMPAIGN (TURN 0)
                    </button>
                  </div>
                )}

                {/* Qualitative Command Climate Cues Only */}
                <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2.5">
                  <h3
                    className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-[var(--accent-navy)] mb-1.5"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    SHAEF COMMAND CLIMATE (QUALITATIVE ASSESSMENT)
                  </h3>
                  <ul className="space-y-1.5 text-[12px] leading-snug text-[var(--ink-primary)]">
                    {publicView.commandClimateCues.map((cue, idx) => (
                      <li
                        key={idx}
                        className="pl-2 border-l-2 border-[var(--accent-crimson)]"
                      >
                        {cue}
                      </li>
                    ))}
                  </ul>
                </section>

                {/* 9 Strategic VP Objectives Table */}
                <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                  <div
                    className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] text-[10px] font-bold uppercase text-[var(--ink-secondary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    STRATEGIC VP OBJECTIVES (9 CITIES)
                  </div>
                  <ul className="divide-y divide-[var(--border-hairline)]">
                    {vpCities.map((city) => (
                      <li
                        key={hexKey(city.col, city.row)}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[12px]"
                      >
                        <span className="font-medium text-[var(--ink-primary)] truncate">
                          {city.cityName}
                        </span>
                        <div
                          className="flex items-center gap-2 shrink-0 text-[10.5px] font-bold"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <span
                            className={
                              city.owner === 'allies'
                                ? 'text-[var(--status-good)]'
                                : 'text-[var(--ink-secondary)]'
                            }
                          >
                            {city.owner === 'allies' ? 'ALLIED' : 'AXIS'}
                          </span>
                          <span className="text-[var(--ink-primary)]">{city.vpValue} VP</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

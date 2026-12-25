import { useCallback, useMemo, useState } from 'react';
import {
  ANTWERP_HEX,
  HISTORICAL_DEFAULT_STAFF,
  SCHELDT_ESTUARY_HEXES,
  TERRAIN_DEFENSE_MOD,
  toPublicCampaignView,
} from './engine/types.ts';
import type {
  CampaignState,
  Corps,
  Division,
  HexCoord,
  OrderPacket,
  PostureType,
  StandingOrderType,
  WeatherType,
} from './engine/types.ts';
import {
  crossesRiver,
  getActiveDivisionsAt,
  getCorpsHQsAt,
  getEffectiveDivisionMP,
  getHex,
  getNeighbors,
  getReachableHQHexes,
  getReachableHexes,
  getSupplyTraceRange,
  hexDistance,
  hexKey,
  isActiveDivision,
  isDivisionCommandExempt,
  isPassableTerrain,
  isScheldtCleared,
  computeSupplyDistances,
} from './engine/hexMath.ts';
import type { ReachableHexEntry } from './engine/hexMath.ts';
import { isIntactRhineBridgeEdge, validateAttackOrder } from './engine/combat.ts';
import {
  applyOrder,
  computeAlliedVictoryPoints,
  createCampaignState,
  endTurn,
  previewCombatOdds,
} from './engine/turnLoop.ts';
import { STAFF_SLOTS, getStaffOfficer, resolveStaffModifiers } from './data/staffRoster.ts';
import { FiveStarRing, UnitInsignia } from './ui/UnitInsignia.tsx';
import { MapViewport } from './ui/MapViewport.tsx';
import type {
  ActiveAttackPreview,
  CombatModifierTag,
  MapFocusRequest,
} from './ui/MapViewport.tsx';

type ActiveModal = 'none' | 'theater_summary' | 'sitrep' | 'staff' | 'supply';

interface SelectionState {
  readonly divisionId: string | null;
  readonly corpsId: string | null;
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

const NORMANDY_CENTER: HexCoord = { col: 9, row: 13 };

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
 * Advances through BRIEFING and COMMAND_LOGISTICS using live engine `applyOrder` calls
 * when no actionable dispatch awaits a player reply, opening directly in OPERATIONAL play.
 */
function advanceToOperationalIfClear(initial: CampaignState): CampaignState {
  let curr = initial;
  if (curr.outcome.status !== 'in_progress') {
    return curr;
  }
  if (curr.phase === 'BRIEFING') {
    if (hasUnresolvedCurrentDispatch(curr)) {
      return curr;
    }
    const res = applyOrder(curr, { type: 'ADVANCE_PHASE', side: 'allies' });
    if (res.ok) {
      curr = res.state;
    }
  }
  if (curr.phase === 'COMMAND_LOGISTICS') {
    const res = applyOrder(curr, { type: 'ADVANCE_PHASE', side: 'allies' });
    if (res.ok) {
      curr = res.state;
    }
  }
  return curr;
}

function createInitialNormandyCampaign(): CampaignState {
  const fresh = createCampaignState(
    {
      landingSite: 'normandy',
      commitDragoon: true,
      launchDate: '1944-06-06',
    },
    HISTORICAL_DEFAULT_STAFF,
    19440606,
  );
  return advanceToOperationalIfClear(fresh);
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
    attackers.some(
      (a) => !a.division.inCommandRadius && !isDivisionCommandExempt(a.division),
    )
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
  const [campaignState, setCampaignState] = useState<CampaignState>(() =>
    createInitialNormandyCampaign(),
  );
  const [undoSnapshot, setUndoSnapshot] = useState<CampaignState | null>(null);
  const [selection, setSelection] = useState<SelectionState>({
    divisionId: null,
    corpsId: null,
  });
  const [pickingStandingOrderCorpsId, setPickingStandingOrderCorpsId] = useState<string | null>(
    null,
  );
  const [previewDraft, setPreviewDraft] = useState<{
    readonly targetCoord: HexCoord;
    readonly attackerIds: readonly string[];
  } | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [hasUnreadSitrep, setHasUnreadSitrep] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null);

  // Strictly project player-facing state via toPublicCampaignView — ZERO numeric Trust access!
  const publicView = useMemo(() => toPublicCampaignView(campaignState), [campaignState]);

  const currentVP = useMemo(
    () => computeAlliedVictoryPoints(campaignState),
    [campaignState],
  );

  const staffMods = useMemo(
    () => resolveStaffModifiers(publicView.staff),
    [publicView.staff],
  );

  const scheldtCleared = useMemo(() => isScheldtCleared(campaignState), [campaignState]);

  const supplyDistances = useMemo(
    () => computeSupplyDistances(campaignState, 'allies'),
    [campaignState],
  );

  const supplyTraceRange = useMemo(
    () => getSupplyTraceRange(campaignState, 'allies'),
    [campaignState],
  );

  const unresolvedDispatch = useMemo(
    () =>
      publicView.dispatches.find(
        (d) => d.requiresReply && !d.resolved && d.turnReceived === publicView.turn,
      ) ?? null,
    [publicView.dispatches, publicView.turn],
  );

  const pendingAttackerIds = useMemo(() => {
    const set = new Set<string>();
    for (const atk of publicView.pendingAttacks) {
      for (const id of atk.attackerDivisionIds) {
        set.add(id);
      }
    }
    return set;
  }, [publicView.pendingAttacks]);

  // Selected Division / Corps resolution
  const selectedDivisionEntry = useMemo(() => {
    if (selection.divisionId === null) return null;
    for (const corps of publicView.corps) {
      for (const division of corps.divisions) {
        if (division.id === selection.divisionId && isActiveDivision(division)) {
          return { division, corps };
        }
      }
    }
    return null;
  }, [publicView.corps, selection.divisionId]);

  const selectedCorps = useMemo(() => {
    if (selection.corpsId === null) return null;
    return publicView.corps.find((c) => c.id === selection.corpsId) ?? null;
  }, [publicView.corps, selection.corpsId]);

  // Live Reachable Movement Hexes (Allied Division OR Allied Corps HQ)
  const reachableHexes = useMemo<ReadonlyMap<string, ReachableHexEntry>>(() => {
    if (
      pickingStandingOrderCorpsId !== null ||
      publicView.phase !== 'OPERATIONAL' ||
      publicView.outcome.status !== 'in_progress'
    ) {
      return new Map<string, ReachableHexEntry>();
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
    pendingAttackerIds,
    pickingStandingOrderCorpsId,
    publicView.outcome.status,
    publicView.phase,
    selectedCorps,
    selectedDivisionEntry,
  ]);

  // Live Attackable Adjacent Enemy Hexes for selected Allied Division
  const attackableHexKeys = useMemo<ReadonlySet<string>>(() => {
    const keys = new Set<string>();
    if (
      pickingStandingOrderCorpsId !== null ||
      publicView.phase !== 'OPERATIONAL' ||
      publicView.outcome.status !== 'in_progress'
    ) {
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
    pendingAttackerIds,
    pickingStandingOrderCorpsId,
    publicView.outcome.status,
    publicView.phase,
    selectedDivisionEntry,
  ]);

  // Live Combat Odds Preview (supports multi-division converging attacks)
  const attackPreview = useMemo<ActiveAttackPreview | null>(() => {
    if (previewDraft === null || publicView.phase !== 'OPERATIONAL') {
      return null;
    }
    const { targetCoord, attackerIds } = previewDraft;
    const targetTile = getHex(publicView.hexes, targetCoord.col, targetCoord.row);
    if (targetTile === undefined) return null;

    const validIds = attackerIds.filter(
      (id) => !pendingAttackerIds.has(id),
    );
    if (validIds.length === 0) return null;

    const validation = validateAttackOrder(campaignState, validIds, targetCoord);
    if (!validation.ok) return null;

    const preview = previewCombatOdds(campaignState, validIds, targetCoord);

    // Discover other adjacent Allied divisions eligible to join a converging attack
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
  }, [campaignState, pendingAttackerIds, previewDraft, publicView.corps, publicView.hexes, publicView.phase]);

  // Helper to dispatch an Operational order with 1-slot Undo snapshot
  const dispatchOperationalOrder = useCallback(
    (order: OrderPacket, successText?: string): boolean => {
      const res = applyOrder(campaignState, order);
      if (!res.ok) {
        setStatusNotice(res.error ?? 'Order rejected by SHAEF rules.');
        return false;
      }
      setUndoSnapshot(campaignState);
      setCampaignState(res.state);
      if (successText !== undefined) {
        setStatusNotice(successText);
      }
      return true;
    },
    [campaignState],
  );

  // Handlers
  const handleSelectDivision = useCallback((divisionId: string) => {
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
    setStatusNotice(null);
    const parent = publicView.corps.find((c) => c.divisions.some((d) => d.id === divisionId));
    setSelection({ divisionId, corpsId: parent?.id ?? null });
  }, [publicView.corps]);

  const handleSelectCorps = useCallback((corpsId: string) => {
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
    setStatusNotice(null);
    setSelection({ divisionId: null, corpsId });
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelection({ divisionId: null, corpsId: null });
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
  }, []);

  const handleHexTap = useCallback(
    (coord: HexCoord) => {
      const tile = getHex(publicView.hexes, coord.col, coord.row);
      if (tile === undefined) return;

      // 1. Standing Corps Order hex-pick mode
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

      // 2. Attackable adjacent enemy hex -> open Odds Preview Strip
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

      // 3. Reachable movement hex -> execute MOVE_DIVISION or MOVE_CORPS_HQ
      if (reachableHexes.has(key)) {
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

      // 4. Otherwise select unit on tapped hex (friendly first, then revealed enemy)
      const alliedDivs = getActiveDivisionsAt(campaignState, coord, 'allies');
      const alliedHqs = getCorpsHQsAt(campaignState, coord, 'allies');
      if (alliedDivs.length > 0) {
        // Cycle through stacked friendly divisions if already selected on same hex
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
      const axisHqs = getCorpsHQsAt(campaignState, coord, 'axis').filter((c) => c.revealedToPlayer);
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
      dispatchOperationalOrder,
      handleClearSelection,
      handleSelectCorps,
      handleSelectDivision,
      pickingStandingOrderCorpsId,
      publicView.corps,
      publicView.hexes,
      reachableHexes,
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
    setCampaignState(undoSnapshot);
    setUndoSnapshot(null);
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
    setStatusNotice('Last operational order undone.');
  }, [undoSnapshot]);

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
        setPickingStandingOrderCorpsId(corpsId);
        setPreviewDraft(null);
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
    [dispatchOperationalOrder],
  );

  const handleReplyDispatch = useCallback(
    (instanceId: string, optionId: string) => {
      const res = applyOrder(campaignState, {
        type: 'REPLY_DISPATCH',
        side: 'allies',
        instanceId,
        optionId,
      });
      if (!res.ok) {
        setStatusNotice(res.error ?? 'Unable to transmit cable reply.');
        return;
      }
      const advanced = advanceToOperationalIfClear(res.state);
      setCampaignState(advanced);
      setUndoSnapshot(null);
      setStatusNotice('SHAEF cable reply transmitted.');
    },
    [campaignState],
  );

  const handleEndTurn = useCallback(() => {
    if (publicView.outcome.status !== 'in_progress') {
      setActiveModal('theater_summary');
      return;
    }
    if (unresolvedDispatch !== null) {
      setActiveModal('sitrep');
      setStatusNotice('Answer pending SHAEF dispatch in SITREP before ending turn.');
      return;
    }

    const readyState = advanceToOperationalIfClear(campaignState);
    const result = endTurn(readyState);
    const nextTurnState = advanceToOperationalIfClear(result.state);

    setCampaignState(nextTurnState);
    setUndoSnapshot(null);
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
    setSelection({ divisionId: null, corpsId: null });
    setHasUnreadSitrep(true);

    if (nextTurnState.outcome.status !== 'in_progress') {
      setActiveModal('theater_summary');
      setStatusNotice(nextTurnState.outcome.reason);
    } else if (hasUnresolvedCurrentDispatch(nextTurnState)) {
      setActiveModal('sitrep');
      setStatusNotice(`Turn ${String(nextTurnState.turn)}: Priority SHAEF cable received.`);
    } else {
      setStatusNotice(
        `Turn ${String(nextTurnState.turn)} (${formatDisplayDate(nextTurnState.dateISO)}) • Weather: ${formatWeatherShort(nextTurnState.weather)}.`,
      );
    }
  }, [campaignState, publicView.outcome.status, unresolvedDispatch]);

  const handleResetCampaign = useCallback(() => {
    const fresh = createInitialNormandyCampaign();
    setCampaignState(fresh);
    setUndoSnapshot(null);
    setSelection({ divisionId: null, corpsId: null });
    setPreviewDraft(null);
    setPickingStandingOrderCorpsId(null);
    setActiveModal('none');
    setHasUnreadSitrep(false);
    setStatusNotice('Historical Normandy campaign restarted.');
    setFocusRequest({ coord: NORMANDY_CENTER, zoom: 1.35, seq: Date.now() });
  }, []);

  // Co-located Allied units on the selected division's hex (for 1-tap stack switching)
  const colocatedAlliedUnits = useMemo(() => {
    if (selectedDivisionEntry === null || selectedDivisionEntry.division.side !== 'allies') {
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

  // Derived VP cities & Ports for summary sheets
  const vpCities = useMemo(
    () =>
      publicView.hexes
        .filter((h) => h.vpValue > 0)
        .sort((a, b) => b.vpValue - a.vpValue || (a.cityName ?? '').localeCompare(b.cityName ?? '')),
    [publicView.hexes],
  );

  const portHexes = useMemo(
    () =>
      publicView.hexes
        .filter((h) => h.portCapacity > 0)
        .sort((a, b) => Number(b.portActive) - Number(a.portActive) || b.portCapacity - a.portCapacity),
    [publicView.hexes],
  );

  const antwerpTile = useMemo(
    () => getHex(publicView.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row),
    [publicView.hexes],
  );

  const attachedCasWings = useMemo(
    () =>
      publicView.corps
        .filter((c) => c.side === 'allies')
        .reduce((sum, c) => sum + c.attachedAirWings, 0),
    [publicView.corps],
  );

  const strategicMissionWings = useMemo(
    () => publicView.activeAirMissions.reduce((sum, m) => sum + m.wingsCommitted, 0),
    [publicView.activeAirMissions],
  );

  const sitrepBadgeActive = hasUnreadSitrep || unresolvedDispatch !== null;

  return (
    <div className="h-dvh w-full bg-[var(--bg-map-land)] flex justify-center overflow-hidden">
      <div className="w-full max-w-[430px] h-full bg-[var(--bg-paper)] sm:border-x-[1.5px] sm:border-[var(--ink-primary)] flex flex-col overflow-hidden relative">
        {/* 1. Top Masthead Bar (52px height, >= 44px clickable target) */}
        <header className="h-[52px] shrink-0 border-b-[1.5px] border-[var(--ink-primary)] bg-[var(--bg-paper)]">
          <button
            type="button"
            onClick={() => setActiveModal('theater_summary')}
            aria-label="Open Theater VP and Command Summary"
            className="w-full h-full min-h-[44px] px-1.5 min-[360px]:px-2 flex items-center justify-between gap-1 text-left cursor-pointer hover:bg-[var(--bg-card)] transition-colors"
          >
            {/* Left: 5-Star Ring + Turn & Date + Weather */}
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
                  <span>{publicView.phase === 'OPERATIONAL' ? 'OPS' : publicView.phase}</span>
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

        {/* Subtle Status Strip (when operational notice exists) */}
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

        {/* 2. Flexible Middle Interactive Hex Map Viewport */}
        <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
          <MapViewport
            publicView={publicView}
            selectedDivisionId={selection.divisionId}
            selectedCorpsId={selection.corpsId}
            pickingStandingOrderCorpsId={pickingStandingOrderCorpsId}
            reachableHexes={reachableHexes}
            attackableHexKeys={attackableHexKeys}
            supplyDistances={supplyDistances}
            supplyTraceRange={supplyTraceRange}
            scheldtCleared={scheldtCleared}
            attackPreview={attackPreview}
            initialCenterHex={NORMANDY_CENTER}
            focusRequest={focusRequest}
            onSelectDivision={handleSelectDivision}
            onSelectCorps={handleSelectCorps}
            onClearSelection={handleClearSelection}
            onHexTap={handleHexTap}
            onTogglePreviewAttacker={handleTogglePreviewAttacker}
            onConfirmAttack={handleConfirmAttack}
            onCancelAttackPreview={() => setPreviewDraft(null)}
            onCancelStandingOrderPick={() => setPickingStandingOrderCorpsId(null)}
          />
        </main>

        {/* 3. Compact Dual-Speed Selection / Action Bar */}
        {selectedDivisionEntry !== null && (
          <section
            aria-label="Selected division command bar"
            className="shrink-0 max-h-[42dvh] overflow-y-auto bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-2 flex flex-col gap-1.5"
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
                            {isAllied || staffMods.revealEnemySupply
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

                  {/* Stack Switcher Row when multiple Allied units share this hex */}
                  {isAllied &&
                    colocatedAlliedUnits.divs.length + colocatedAlliedUnits.hqs.length > 1 && (
                      <div className="flex flex-nowrap overflow-x-auto items-center gap-1">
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

                  {/* Division Controls Row */}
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

        {/* Selected Corps HQ Dual-Speed Action Bar */}
        {selectedDivisionEntry === null && selectedCorps !== null && (
          <section
            aria-label="Selected corps headquarters command bar"
            className="shrink-0 max-h-[42dvh] overflow-y-auto bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-2 flex flex-col gap-1.5"
          >
            {/* Corps Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <UnitInsignia
                  insigniaId={selectedCorps.insigniaId}
                  size={30}
                  className="shrink-0"
                />
                <div className="min-w-0">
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
                      ? `HQ (${selectedCorps.col},${selectedCorps.row}) • 3-HEX TETHER • TAP BLUE HEX TO MOVE HQ`
                      : `OB WEST HQ (${selectedCorps.col},${selectedCorps.row}) • G-2 CONTACT`}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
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
                {/* Posture Selector Row (4 equal >= 44px cells) */}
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

                {/* Standing Corps Order Row (Dual-Speed Controls) */}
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

                {/* Attached Division Switcher Chips (single horizontal row on compact viewports) */}
                <div className="flex flex-nowrap overflow-x-auto gap-1">
                  {selectedCorps.divisions.filter(isActiveDivision).map((div) => (
                    <button
                      key={div.id}
                      type="button"
                      onClick={() => {
                        handleSelectDivision(div.id);
                        setFocusRequest({
                          coord: { col: div.col, row: div.row },
                          zoom: 1.55,
                          seq: Date.now(),
                        });
                      }}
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
        {selectedDivisionEntry === null &&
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
            onClick={() => setActiveModal('staff')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer transition-colors ${
              activeModal === 'staff'
                ? 'bg-[var(--bg-card)] text-[var(--accent-crimson)]'
                : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-card)]'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <span>STAFF</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveModal('supply')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer transition-colors ${
              activeModal === 'supply'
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
        {/* Option C Editorial Overlays (Zero Numeric Trust, Zero Clutter)     */}
        {/* ------------------------------------------------------------------ */}

        {activeModal !== 'none' && (
          <div
            role="dialog"
            aria-modal="true"
            className="absolute inset-0 z-50 bg-[#1F2326]/55 flex flex-col justify-end p-2"
          >
            <div className="bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] max-h-[84dvh] flex flex-col overflow-hidden">
              {/* Modal Header */}
              <div className="bg-[var(--ink-primary)] text-[#FAF7F0] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <FiveStarRing className="w-5 h-5 shrink-0" />
                  <h2
                    className="text-[14px] font-bold uppercase tracking-[0.05em] truncate"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {activeModal === 'theater_summary' && 'THEATER VP & COMMAND CLIMATE'}
                    {activeModal === 'sitrep' && `SHAEF TELETYPE SITREP • TURN ${String(publicView.turn)}`}
                    {activeModal === 'staff' && 'SHAEF GENERAL STAFF & CLIMATE'}
                    {activeModal === 'supply' && 'THEATER LOGISTICS, PORTS & AIR'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  aria-label="Close overlay"
                  className="min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center text-[16px] font-bold text-[#FAF7F0] cursor-pointer hover:text-[var(--bg-map-land)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ×
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
                {/* 1. THEATER VP & COMMAND SUMMARY */}
                {activeModal === 'theater_summary' && (
                  <>
                    <div className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div
                          className="text-[10px] font-semibold uppercase text-[var(--ink-secondary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          ALLIED VICTORY POINTS ({publicView.dateISO})
                        </div>
                        <div
                          className="text-[22px] font-bold text-[var(--accent-navy)] leading-tight"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {currentVP} / 100 VP
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className="text-[10px] font-semibold uppercase text-[var(--ink-secondary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          CAMPAIGN TURN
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
                          onClick={handleResetCampaign}
                          className="min-h-[44px] px-3 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] font-bold uppercase cursor-pointer"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          RESTART NORMANDY CAMPAIGN
                        </button>
                      </div>
                    )}

                    {/* Qualitative Command Climate Cues — STRICTLY ZERO NUMERIC TRUST */}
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

                    {/* 9 VP Objectives Table */}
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
                  </>
                )}

                {/* 2. TELETYPE SITREP SHEET */}
                {activeModal === 'sitrep' && (
                  <>
                    <div
                      className="px-2.5 py-2 bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-semibold uppercase flex flex-wrap items-center justify-between gap-1.5"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      <span>SHAEF • SECRET • {formatDisplayDate(publicView.dateISO)}</span>
                      <span className="text-[var(--accent-navy)]">
                        WX: {formatWeatherShort(publicView.weather)} • FUEL {publicView.fuelPool}%
                      </span>
                    </div>

                    {/* Active Actionable Dispatch (if present) */}
                    {unresolvedDispatch !== null ? (
                      <section className="bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-crimson)] rounded-[2px] p-2.5 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] text-[9.5px] font-bold uppercase rounded-[2px]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {unresolvedDispatch.priority} CABLE
                          </span>
                          <span
                            className="text-[10px] font-semibold text-[var(--ink-secondary)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            FROM: {unresolvedDispatch.from}
                          </span>
                        </div>
                        <div
                          className="text-[13px] font-bold uppercase text-[var(--ink-primary)]"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {unresolvedDispatch.subject}
                        </div>
                        <p className="text-[12px] leading-relaxed text-[var(--ink-primary)]">
                          {unresolvedDispatch.body}
                        </p>
                        {unresolvedDispatch.options !== undefined && (
                          <div className="flex flex-col gap-1.5 pt-1">
                            {unresolvedDispatch.options.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  handleReplyDispatch(unresolvedDispatch.instanceId, opt.id)
                                }
                                className="min-h-[44px] px-2.5 py-2 text-left bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] cursor-pointer hover:bg-[var(--bg-map-land)]"
                              >
                                <div
                                  className="text-[11px] font-bold uppercase text-[var(--accent-crimson)]"
                                  style={{ fontFamily: 'var(--font-mono)' }}
                                >
                                  {opt.label}
                                </div>
                                <div className="text-[11px] text-[var(--ink-secondary)] leading-snug mt-0.5">
                                  {opt.effectSummary}
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </section>
                    ) : (
                      <div
                        className="px-2.5 py-2 bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-[2px] text-[11px] text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        NO PRIORITY TELEPRINTER DISPATCHES AWAITING REPLY THIS TURN.
                      </div>
                    )}

                    {/* Recent Battle Log */}
                    <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                      <div
                        className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] text-[10px] font-bold uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        OPERATIONAL BATTLE LOG ({publicView.battleLog.length})
                      </div>
                      <ul className="divide-y divide-[var(--border-hairline)] text-[11.5px] leading-snug">
                        {[...publicView.battleLog].reverse().slice(0, 20).map((entry, idx) => (
                          <li key={idx} className="px-2.5 py-2 text-[var(--ink-primary)]">
                            {entry}
                          </li>
                        ))}
                      </ul>
                    </section>
                  </>
                )}

                {/* 3. STAFF & COMMAND CLIMATE SUMMARY (ZERO NUMERIC TRUST) */}
                {activeModal === 'staff' && (
                  <>
                    <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2.5">
                      <h3
                        className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-[var(--accent-navy)] mb-1.5"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        COALITION COMMAND CLIMATE
                      </h3>
                      <ul className="space-y-1.5 text-[12px] leading-snug text-[var(--ink-primary)]">
                        {publicView.commandClimateCues.map((cue, idx) => (
                          <li
                            key={idx}
                            className="pl-2 border-l-2 border-[var(--accent-navy)]"
                          >
                            {cue}
                          </li>
                        ))}
                      </ul>
                      <div
                        className="mt-2 pt-2 border-t border-[var(--border-hairline)] flex flex-wrap gap-2 text-[10px] font-semibold uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        <span>
                          PRESS: {publicView.hqPolicies.pressPosture.replace(/_/g, ' ')}
                        </span>
                        <span>•</span>
                        <span>
                          FLIGHT:{' '}
                          {publicView.commanderVisitUsedThisTurn ? 'EXPENDED' : 'READY (1/1)'}
                        </span>
                      </div>
                    </section>

                    <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                      <div
                        className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] text-[10px] font-bold uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        ACTIVE 6-SLOT SHAEF GENERAL STAFF
                      </div>
                      <ul className="divide-y divide-[var(--border-hairline)]">
                        {STAFF_SLOTS.map((slotKey) => {
                          const officer = getStaffOfficer(slotKey, publicView.staff[slotKey]);
                          if (officer === undefined) return null;
                          return (
                            <li key={slotKey} className="px-2.5 py-2">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-[11px] font-bold uppercase text-[var(--ink-primary)]"
                                  style={{ fontFamily: 'var(--font-mono)' }}
                                >
                                  {officer.roleTitle}
                                </span>
                                <span className="text-[11px] font-semibold text-[var(--accent-navy)]">
                                  {officer.name}
                                </span>
                              </div>
                              <p className="text-[11px] text-[var(--ink-secondary)] leading-snug mt-0.5">
                                {officer.buffSummary}
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  </>
                )}

                {/* 4. SUPPLY, PORTS, SCHELDT & 3-BUCKET AIR SUMMARY */}
                {activeModal === 'supply' && (
                  <>
                    <div
                      className="grid grid-cols-3 gap-1.5 text-center"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      <div className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2">
                        <div className="text-[9px] font-semibold text-[var(--ink-secondary)]">
                          FUEL POOL
                        </div>
                        <div className="text-[16px] font-bold text-[var(--ink-primary)]">
                          {publicView.fuelPool}%
                        </div>
                      </div>
                      <div className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2">
                        <div className="text-[9px] font-semibold text-[var(--ink-secondary)]">
                          REPLACEMENTS
                        </div>
                        <div className="text-[16px] font-bold text-[var(--ink-primary)]">
                          {publicView.replacementPoints} RP
                        </div>
                      </div>
                      <div className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2">
                        <div className="text-[9px] font-semibold text-[var(--ink-secondary)]">
                          WINTER GEAR
                        </div>
                        <div className="text-[16px] font-bold text-[var(--ink-primary)]">
                          {publicView.winterReadiness}%
                        </div>
                      </div>
                    </div>

                    {/* Red Ball Mix & 3-Bucket Air */}
                    <div className="grid grid-cols-2 gap-2">
                      <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2">
                        <div
                          className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)] mb-1"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          RED BALL MIX
                        </div>
                        <div
                          className="text-[10.5px] space-y-0.5 text-[var(--ink-primary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <div>FUEL/AMMO: {publicView.hqPolicies.shippingMix.fuelAmmo}%</div>
                          <div>WINTER: {publicView.hqPolicies.shippingMix.winterGear}%</div>
                          <div>RELIEF: {publicView.hqPolicies.shippingMix.civilianRelief}%</div>
                        </div>
                      </section>

                      <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2">
                        <div
                          className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)] mb-1"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          AIR WINGS ({publicView.airWingsTotal})
                        </div>
                        <div
                          className="text-[10.5px] space-y-0.5 text-[var(--ink-primary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <div>CORPS CAS: {attachedCasWings}</div>
                          <div>STRAT MSN: {strategicMissionWings}</div>
                          <div>STRAT BOMB: {publicView.airStrategicBombingWings}</div>
                        </div>
                      </section>
                    </div>

                    {/* Antwerp / Scheldt Gate */}
                    <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[10.5px] font-bold uppercase text-[var(--ink-primary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          ANTWERP & SCHELDT GATE
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[9.5px] font-bold uppercase rounded-[2px] border ${
                            antwerpTile?.portActive
                              ? 'border-[var(--status-good)] text-[var(--status-good)]'
                              : 'border-[var(--accent-crimson)] text-[var(--accent-crimson)]'
                          }`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {antwerpTile?.portActive ? 'OPEN (+60 CAP)' : 'CLOSED'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--ink-secondary)] mt-1 leading-snug">
                        {scheldtCleared
                          ? 'Scheldt approaches cleared.'
                          : `Scheldt estuary hexes (${SCHELDT_ESTUARY_HEXES.map((c) => `${String(c.col)},${String(c.row)}`).join(' & ')}) must be cleared to open Antwerp's 60-capacity port.`}
                      </p>
                    </section>

                    {/* Theater Ports List */}
                    <section className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                      <div
                        className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] text-[10px] font-bold uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        THEATER PORTS & BEACHHEADS
                      </div>
                      <ul className="divide-y divide-[var(--border-hairline)]">
                        {portHexes.map((port) => (
                          <li
                            key={hexKey(port.col, port.row)}
                            className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px]"
                          >
                            <span className="font-medium text-[var(--ink-primary)] truncate">
                              {port.cityName ?? 'Mulberry Harbor'} ({port.col},{port.row})
                            </span>
                            <span
                              className={`shrink-0 text-[10px] font-bold uppercase ${
                                port.portActive
                                  ? 'text-[var(--status-good)]'
                                  : port.owner === 'allies'
                                    ? 'text-[var(--accent-crimson)]'
                                    : 'text-[var(--ink-secondary)]'
                              }`}
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {port.portActive
                                ? `ACTIVE +${String(port.portCapacity)}`
                                : port.owner === 'allies'
                                  ? `BLOCKED (${String(port.portCapacity)})`
                                  : `AXIS (${String(port.portCapacity)})`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;

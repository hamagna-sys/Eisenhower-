// Option C Editorial Military Atlas — Tabbed Corps / Division Inspector Drawer.
// Supports UNITS (focus, reinforce, inline transfer, rebuild), POSTURE (posture, fuel priority,
// standing orders, Commander's Flight 1/1), AIR (0-2 CAS wings stepper, Airborne Drop prep),
// and read-only OB West G-2 Intelligence cards.

import { useEffect, useMemo, useState } from 'react';
import { MAX_DIVISIONS_PER_CORPS } from '../engine/types.ts';
import type {
  ArmyGroupId,
  CommanderPortraitId,
  Corps,
  Division,
  FuelPriority,
  OrderPacket,
  PostureType,
  PublicCampaignView,
  StandingOrderType,
  SupplyStatus,
} from '../engine/types.ts';
import {
  canAddDivisionToCorps,
  getHex,
  isActiveDivision,
  isDivisionCommandExempt,
} from '../engine/hexMath.ts';
import { COMMANDER_PORTRAIT_IDS, resolveStaffModifiers } from '../data/staffRoster.ts';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import { UnitInsignia } from './UnitInsignia.tsx';

export interface CorpsDrawerProps {
  readonly view: PublicCampaignView;
  readonly corpsId: string;
  readonly selectedDivisionId: string | null;
  readonly onClose: () => void;
  readonly onFocusDivision: (divisionId: string) => void;
  readonly onDispatchOrder: (order: OrderPacket) => { readonly ok: boolean; readonly error?: string };
  readonly onStartStandingOrderPick: (corpsId: string) => void;
  readonly onStartAirborneDropPick: (divisionId: string, corpsId: string) => void;
}

type CorpsDrawerTab = 'units' | 'posture' | 'air';

interface FeedbackBanner {
  readonly tone: 'error' | 'ok';
  readonly message: string;
}

const REBUILD_RP_COST = 40 as const;

const PORTRAIT_ID_SET: ReadonlySet<string> = new Set(COMMANDER_PORTRAIT_IDS);

const COMMANDER_NAME_MATCHERS: readonly (readonly [string, CommanderPortraitId])[] = [
  ['gerow', 'gerow'],
  ['collins', 'collins'],
  ['horrocks', 'horrocks'],
  ['hodges', 'hodges'],
  ['dempsey', 'dempsey'],
  ['crerar', 'crerar'],
  ['simpson', 'simpson'],
  ['patch', 'patch'],
  ['de lattre', 'de_lattre'],
  ['de_lattre', 'de_lattre'],
  ['lattre', 'de_lattre'],
  ['bradley', 'bradley'],
  ['montgomery', 'montgomery'],
  ['patton', 'patton'],
  ['devers', 'devers'],
  ['brereton', 'brereton'],
  ['rundstedt', 'von_rundstedt'],
  ['model', 'model'],
  ['ob west', 'ob_west_hq'],
  ['ob_west', 'ob_west_hq'],
  ['eisenhower', 'eisenhower'],
  ['marshall', 'marshall'],
  ['bedell', 'bedell_smith'],
  ['harris', 'harris'],
  ['spaatz', 'spaatz'],
  ['gaulle', 'de_gaulle'],
  ['lee', 'jch_lee'],
  ['strong', 'k_strong'],
  ['bull', 'h_bull'],
  ['ramsay', 'ramsay'],
  ['tedder', 'tedder'],
  ['leigh-mallory', 'leigh_mallory'],
  ['grasett', 'grasett'],
  ['doolittle', 'doolittle'],
  ['vandenberg', 'vandenberg'],
  ['coningham', 'coningham'],
] as const;

const ARMY_GROUP_LABELS: Readonly<Record<ArmyGroupId, string>> = {
  ag_12us: '12th US Army Group',
  ag_21uk: '21st Army Group',
  ag_6us: '6th US Army Group',
  ag_b: 'Army Group B',
  ag_g: 'Army Group G',
  ag_5pz: '5th Panzer Army',
  ag_6pz: '6th Panzer Army',
};

const POSTURE_DESCRIPTIONS: Readonly<Record<PostureType, string>> = {
  assault: '+25% Attack power; elevates fuel burn and combat fatigue.',
  standard: 'Balanced offensive and defensive tempo with standard fuel draw.',
  hold: '+15% Defense; formations dig in and cannot launch attacks.',
  refit: '-25 Fatigue recovery at turn end; formations cannot move or attack.',
};

const FUEL_PRIORITY_OPTIONS: readonly {
  readonly id: FuelPriority;
  readonly label: string;
}[] = [
  { id: 'low', label: 'LOW' },
  { id: 'normal', label: 'NORM' },
  { id: 'priority', label: 'HIGH' },
];

const STANDING_ORDER_LABELS: Readonly<Record<StandingOrderType, string>> = {
  manual: 'MANUAL CONTROL',
  advance_to_hex: 'ADVANCE TO HEX',
  hold_sector: 'HOLD SECTOR',
  refit: 'REFIT CORPS',
};

function resolveCorpsPortraitId(corps: Corps): CommanderPortraitId | null {
  const normalizedId = corps.commanderId.trim().toLowerCase();
  if (PORTRAIT_ID_SET.has(normalizedId)) {
    return normalizedId as CommanderPortraitId;
  }

  const combined = `${normalizedId} ${corps.commanderName.toLowerCase()}`;
  for (const [needle, portraitId] of COMMANDER_NAME_MATCHERS) {
    if (combined.includes(needle)) {
      return portraitId;
    }
  }

  if (corps.side === 'axis') {
    return 'ob_west_hq';
  }
  return null;
}

function formatSupplyChip(status: SupplyStatus): string {
  if (status === 'supplied') return 'OK';
  if (status === 'low_fuel') return 'LOW FUEL';
  return 'OOS';
}

function formatSupplyFull(status: SupplyStatus): string {
  if (status === 'supplied') return 'SUPPLIED';
  if (status === 'low_fuel') return 'LOW FUEL';
  return 'OUT OF SUPPLY';
}

function supplyBadgeClasses(status: SupplyStatus): string {
  if (status === 'supplied') {
    return 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10';
  }
  if (status === 'low_fuel') {
    return 'border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/15';
  }
  return 'border-[var(--status-crit)] text-[var(--status-crit)] bg-[var(--status-crit)]/15';
}

function getDivisionSectorLabel(view: PublicCampaignView, div: Division): string {
  const tile = getHex(view.hexes, div.col, div.row);
  if (tile?.cityName !== undefined && tile.cityName.length > 0) {
    return `FRONT: ${tile.cityName.toUpperCase()}`;
  }
  if (div.sectorTag !== undefined && div.sectorTag.trim().length > 0) {
    return div.sectorTag.toUpperCase();
  }
  return `FRONT: ${String(div.col)},${String(div.row)}`;
}

function formatPendingVisitTarget(view: PublicCampaignView): string {
  const pending = view.pendingCommanderVisit;
  if (pending === null) return '';
  if (pending.kind === 'frontline_corps') {
    const c = view.corps.find((entry) => entry.id === pending.corpsId);
    return c !== undefined ? c.name : pending.corpsId;
  }
  if (pending.kind === 'army_group') {
    return `Gen. ${pending.commander.charAt(0).toUpperCase()}${pending.commander.slice(1)}`;
  }
  return pending.stakeholder === 'airBarons' ? 'Allied Air Command' : 'Washington (Combined Chiefs)';
}

export function CorpsDrawer({
  view,
  corpsId,
  selectedDivisionId,
  onClose,
  onFocusDivision,
  onDispatchOrder,
  onStartStandingOrderPick,
  onStartAirborneDropPick,
}: CorpsDrawerProps) {
  const [activeTab, setActiveTab] = useState<CorpsDrawerTab>('units');
  const [transferringDivisionId, setTransferringDivisionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const corps = useMemo(
    () => view.corps.find((c) => c.id === corpsId) ?? null,
    [view.corps, corpsId],
  );

  // Reset local transient pickers/banners when switching inspected Corps
  useEffect(() => {
    setTransferringDivisionId(null);
    setFeedback(null);
  }, [corpsId]);

  const staffMods = useMemo(() => resolveStaffModifiers(view.staff), [view.staff]);

  const pendingAttackerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const atk of view.pendingAttacks) {
      for (const divId of atk.attackerDivisionIds) {
        ids.add(divId);
      }
    }
    return ids;
  }, [view.pendingAttacks]);

  const alliedOtherCorps = useMemo(
    () => view.corps.filter((c) => c.side === 'allies' && c.id !== corpsId),
    [view.corps, corpsId],
  );

  const destroyedAlliedDivisions = useMemo(
    () => view.destroyedDivisions.filter((d) => d.side === 'allies'),
    [view.destroyedDivisions],
  );

  if (corps === null) {
    return null;
  }

  const portraitId = resolveCorpsPortraitId(corps);
  const armyGroupLabel = ARMY_GROUP_LABELS[corps.armyGroup];
  const primaryCommander = corps.commanderName.split('/')[0]?.trim() ?? corps.commanderName;
  const campaignEnded = view.outcome.status !== 'in_progress';

  const dispatchWithFeedback = (order: OrderPacket, successMessage?: string): boolean => {
    const res = onDispatchOrder(order);
    if (!res.ok) {
      setFeedback({
        tone: 'error',
        message: res.error ?? 'Order rejected by SHAEF operational rules.',
      });
      return false;
    }
    if (successMessage !== undefined) {
      setFeedback({ tone: 'ok', message: successMessage });
    } else {
      setFeedback(null);
    }
    return true;
  };

  // -------------------------------------------------------------------------
  // Read-Only Intelligence Card for OB West (Axis) Corps
  // -------------------------------------------------------------------------
  if (corps.side === 'axis') {
    const activeAxisDivisions = corps.divisions.filter(isActiveDivision);

    return (
      <section
        aria-label={`${corps.name} G-2 Intelligence dossier`}
        className="w-full max-w-full shrink-0 max-h-[54dvh] bg-[var(--bg-paper)] border-t-[1.5px] border-[var(--ink-primary)] flex flex-col overflow-hidden"
      >
        {/* Dark Charcoal Header Bar */}
        <header className="bg-[var(--ink-primary)] text-[#FAF7F0] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <UnitInsignia insigniaId={corps.insigniaId} size={30} className="shrink-0" />
            <CommanderPortrait
              portraitId={portraitId ?? 'ob_west_hq'}
              alt={corps.commanderName}
              size={34}
              monochrome
              className="shrink-0 border-[#FAF7F0]/40"
            />
            <div className="min-w-0 flex-1 leading-tight">
              <div
                className="text-[13px] font-bold uppercase tracking-[0.03em] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {corps.name}
              </div>
              <div
                className="text-[9.5px] text-[#D8D3C6] uppercase truncate"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {primaryCommander} • {armyGroupLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Corps intelligence drawer"
            className="min-w-[44px] min-h-[44px] -mr-1 flex items-center justify-center text-[16px] font-bold text-[#FAF7F0] cursor-pointer hover:text-[var(--bg-map-land)] shrink-0"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            ×
          </button>
        </header>

        {/* Intelligence Body */}
        <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-contain p-2.5 flex flex-col gap-2">
          <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex items-start gap-2.5">
            <CommanderPortrait
              portraitId={portraitId ?? 'ob_west_hq'}
              alt={corps.commanderName}
              size={48}
              monochrome
              className="shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="px-1.5 py-0.5 bg-[var(--accent-axis)] text-[#FAF7F0] text-[9px] font-bold uppercase rounded-[2px]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  G-2 OB WEST INTEL (READ-ONLY)
                </span>
                {corps.luftwaffeShielded && (
                  <span
                    className="px-1.5 py-0.5 border border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/10 text-[9px] font-bold uppercase rounded-[2px]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    LUFTWAFFE SHIELD
                  </span>
                )}
              </div>
              <div
                className="mt-1 text-[10px] text-[var(--ink-secondary)] leading-snug"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                HQ ({corps.col},{corps.row}) • POSTURE: {corps.posture.toUpperCase()} •{' '}
                {corps.revealedTurnsRemaining > 0
                  ? `RECON LOCK ${String(corps.revealedTurnsRemaining)}T`
                  : 'DIRECT CONTACT'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                Commander: {corps.commanderName} ({armyGroupLabel})
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div
              className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--ink-secondary)]"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              IDENTIFIED FORMATIONS ({activeAxisDivisions.length})
            </div>

            {activeAxisDivisions.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-[2px] p-2.5 text-[11px] text-[var(--ink-secondary)]">
                No active enemy divisions currently identified under this headquarters.
              </div>
            ) : (
              activeAxisDivisions.map((div) => {
                const effPct = Math.max(0, 100 - div.fatigue);
                const selected = div.id === selectedDivisionId;
                return (
                  <div
                    key={div.id}
                    className={`bg-[var(--bg-card)] border-[1.5px] rounded-[2px] p-2 flex items-center justify-between gap-2 ${
                      selected
                        ? 'border-[var(--accent-crimson)]'
                        : 'border-[var(--ink-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <UnitInsignia insigniaId={div.insigniaId} size={28} className="shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className="text-[12px] font-bold uppercase text-[var(--ink-primary)] truncate"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {div.name}
                          </span>
                          <span
                            className="px-1 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border border-[var(--border-hairline)] text-[var(--ink-secondary)] bg-[var(--bg-paper)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {getDivisionSectorLabel(view, div)}
                          </span>
                        </div>
                        <div
                          className="mt-0.5 text-[9.5px] font-semibold text-[var(--ink-secondary)] break-words"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          STR {div.strength}% | EFF {effPct}% |{' '}
                          {staffMods.revealEnemySupply
                            ? `SUP ${formatSupplyChip(div.supplyStatus)}`
                            : 'SUP EST'}{' '}
                          [{div.attackBase}-{div.defenseBase}-{div.moveBase}]
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onFocusDivision(div.id)}
                      className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] shrink-0"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      FOCUS
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // Allied Corps Inspector — 3 Option C Tabs (UNITS / POSTURE / AIR)
  // -------------------------------------------------------------------------
  const bomberAutonomyMin =
    view.bomberAutonomyLockTurns > 0 ? Math.min(2, view.airWingsTotal) : 0;
  const availableUnattachedWings = Math.max(0, view.airStrategicBombingWings - bomberAutonomyMin);

  const airborneDivisions = corps.divisions.filter((d) => d.type === 'airborne');
  const weatherAllowsDrop = view.weather === 'clear' || view.weather === 'overcast';
  const postureAllowsDrop = corps.posture !== 'refit';
  const hasAnyAirborneCoverMission = view.activeAirMissions.some(
    (m) => m.type === 'airborne_supply_cover',
  );
  const airAllowsDrop = corps.attachedAirWings >= 1 || hasAnyAirborneCoverMission;

  const isPendingVisitThisCorps =
    view.pendingCommanderVisit?.kind === 'frontline_corps' &&
    view.pendingCommanderVisit.corpsId === corps.id;
  const weatherMayDelayFlight = view.weather === 'overcast' || view.weather === 'snow_freeze';

  return (
    <section
      aria-label={`${corps.name} command inspector drawer`}
      className="w-full max-w-full shrink-0 max-h-[56dvh] bg-[var(--bg-paper)] border-t-[1.5px] border-[var(--ink-primary)] flex flex-col overflow-hidden"
    >
      {/* Header Bar (ink-primary fill, off-white paper text) */}
      <header className="bg-[var(--ink-primary)] text-[#FAF7F0] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <UnitInsignia insigniaId={corps.insigniaId} size={30} className="shrink-0" />
          {portraitId !== null && (
            <CommanderPortrait
              portraitId={portraitId}
              alt={corps.commanderName}
              size={34}
              className="shrink-0 border-[#FAF7F0]/40"
            />
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <div
              className="text-[13px] font-bold uppercase tracking-[0.03em] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {corps.name}
            </div>
            <div
              className="text-[9.5px] text-[#D8D3C6] uppercase truncate"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {primaryCommander} • {armyGroupLabel}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Corps drawer"
          className="min-w-[44px] min-h-[44px] -mr-1 flex items-center justify-center text-[16px] font-bold text-[#FAF7F0] cursor-pointer hover:text-[var(--bg-map-land)] shrink-0"
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          ×
        </button>
      </header>

      {/* 3 Option C Tabs (UNITS | POSTURE | AIR) */}
      <div
        role="tablist"
        aria-label="Corps drawer sections"
        className="grid grid-cols-3 bg-[var(--bg-card)] border-b-[1.5px] border-[var(--ink-primary)] shrink-0"
      >
        {(
          [
            { id: 'units', label: `UNITS (${String(corps.divisions.length)}/${String(MAX_DIVISIONS_PER_CORPS)})` },
            { id: 'posture', label: 'POSTURE' },
            { id: 'air', label: `AIR (${String(corps.attachedAirWings)}/2)` },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                setTransferringDivisionId(null);
                setFeedback(null);
              }}
              className={`min-h-[44px] min-w-[44px] px-1 text-[10.5px] font-bold uppercase tracking-[0.04em] border-b-[3px] cursor-pointer transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--accent-crimson)] text-[var(--accent-crimson)] bg-[var(--bg-paper)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Live Order Validation Feedback Banner */}
      {feedback !== null && (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`shrink-0 pl-2.5 pr-1 border-b-[1.5px] border-[var(--ink-primary)] flex items-center justify-between gap-2 ${
            feedback.tone === 'error'
              ? 'bg-[var(--accent-crimson)]/12 text-[var(--accent-crimson)]'
              : 'bg-[var(--status-good)]/12 text-[var(--status-good)]'
          }`}
        >
          <span
            className="py-1.5 text-[10.5px] font-semibold leading-snug min-w-0 flex-1 break-words"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {feedback.message}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[14px] font-bold cursor-pointer shrink-0"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            ×
          </button>
        </div>
      )}

      {/* Scrollable Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-contain p-2.5 flex flex-col gap-2.5">
        {/* =============================================================== */}
        {/* TAB 1: UNITS                                                    */}
        {/* =============================================================== */}
        {activeTab === 'units' && (
          <>
            {/* Corps Logistics / Command Summary Bar */}
            <div
              className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] px-2 py-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[9.5px] font-bold uppercase"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              <span className="text-[var(--ink-primary)]">
                HQ ({corps.col},{corps.row}) • {corps.commandRadius}-HEX RADIUS
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`px-1.5 py-0.5 border rounded-[2px] ${supplyBadgeClasses(corps.supplyStatus)}`}>
                  {formatSupplyFull(corps.supplyStatus)}
                </span>
                <span className="px-1.5 py-0.5 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[var(--accent-navy)]">
                  RP {view.replacementPoints}
                </span>
              </div>
            </div>

            {/* Attached Divisions List (max 5) */}
            {corps.divisions.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-[2px] p-3 text-[11.5px] text-[var(--ink-secondary)]">
                No divisions currently attached to {corps.name}. Transfer a division from another
                Allied Corps or rebuild a destroyed formation below.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {corps.divisions.map((div) => {
                  const effPct = Math.max(0, 100 - div.fatigue);
                  const inTransit = div.inTransitTurns > 0;
                  const inCmd = div.inCommandRadius || isDivisionCommandExempt(div);
                  const isFocused = div.id === selectedDivisionId;
                  const missingStrength = Math.max(0, div.maxStrength - div.strength);
                  const reinforcePoints = Math.min(10, missingStrength, view.replacementPoints);
                  const canReinforce =
                    !campaignEnded &&
                    !inTransit &&
                    div.supplyStatus !== 'out_of_supply' &&
                    missingStrength > 0 &&
                    reinforcePoints > 0;
                  const canTransfer =
                    !campaignEnded &&
                    !inTransit &&
                    corps.supplyStatus !== 'out_of_supply' &&
                    alliedOtherCorps.length > 0;
                  const isTransferOpen = transferringDivisionId === div.id;

                  return (
                    <article
                      key={div.id}
                      className={`bg-[var(--bg-card)] border-[1.5px] rounded-[2px] p-2 flex flex-col gap-2 ${
                        isFocused
                          ? 'border-[var(--accent-navy)] ring-1 ring-[var(--accent-navy)]'
                          : 'border-[var(--ink-primary)]'
                      }`}
                    >
                      {/* Division Identity + Status Chips */}
                      <div className="flex items-start gap-2 min-w-0">
                        <UnitInsignia
                          insigniaId={div.insigniaId}
                          size={28}
                          className="shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className="text-[12.5px] font-bold uppercase text-[var(--ink-primary)] leading-tight break-words"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {div.name}
                            </span>
                            {div.pershingUpgraded && (
                              <span
                                className="px-1 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] bg-[var(--accent-navy)] text-[#FAF7F0]"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                M26 PERSHING
                              </span>
                            )}
                          </div>

                          <div
                            className="mt-1 flex flex-wrap items-center gap-1 text-[8.5px] font-bold uppercase"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            <span className="px-1 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]">
                              {getDivisionSectorLabel(view, div)}
                            </span>
                            {inTransit ? (
                              <span className="px-1 py-0.5 rounded-[2px] border border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/15">
                                IN TRANSIT ({div.inTransitTurns}T)
                              </span>
                            ) : inCmd ? (
                              <span className="px-1 py-0.5 rounded-[2px] border border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10">
                                {div.airborneDropSupplyTurns > 0
                                  ? `AIRBORNE (${String(div.airborneDropSupplyTurns)}T)`
                                  : 'IN CMD'}
                              </span>
                            ) : (
                              <span className="px-1 py-0.5 rounded-[2px] border border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/15">
                                OUT OF CMD -20%
                              </span>
                            )}
                            <span className="px-1 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]">
                              EXP {div.experience}
                            </span>
                          </div>

                          {/* Monospace Stat Strip */}
                          <div
                            className="mt-1 text-[10px] font-semibold text-[var(--ink-primary)] break-words"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            STR {div.strength}% | EFF {effPct}% | SUP{' '}
                            <span
                              className={
                                div.supplyStatus === 'out_of_supply'
                                  ? 'text-[var(--status-crit)]'
                                  : div.supplyStatus === 'low_fuel'
                                    ? 'text-[var(--status-warn)]'
                                    : 'text-[var(--status-good)]'
                              }
                            >
                              {formatSupplyChip(div.supplyStatus)}
                            </span>{' '}
                            [{div.attackBase}-{div.defenseBase}-{div.moveBase}]
                          </div>
                        </div>
                      </div>

                      {/* Division Action Controls (all >= 44x44px) */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          disabled={inTransit}
                          onClick={() => onFocusDivision(div.id)}
                          className="min-h-[44px] min-w-[44px] px-1.5 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          FOCUS
                        </button>
                        <button
                          type="button"
                          disabled={!canReinforce}
                          onClick={() => {
                            if (reinforcePoints <= 0) return;
                            dispatchWithFeedback(
                              {
                                type: 'REINFORCE_DIV',
                                side: 'allies',
                                divisionId: div.id,
                                points: reinforcePoints,
                              },
                              `${div.name} reinforced (+${String(reinforcePoints)}% STR).`,
                            );
                          }}
                          className="min-h-[44px] min-w-[44px] px-1 bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9px] min-[360px]:text-[9.5px] font-bold uppercase cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed leading-tight"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {missingStrength <= 0
                            ? 'FULL 100%'
                            : view.replacementPoints <= 0
                              ? 'NO RP'
                              : `REINF +${String(reinforcePoints)}`}
                        </button>
                        <button
                          type="button"
                          disabled={!canTransfer}
                          aria-expanded={isTransferOpen}
                          onClick={() =>
                            setTransferringDivisionId(isTransferOpen ? null : div.id)
                          }
                          className={`min-h-[44px] min-w-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            isTransferOpen
                              ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                              : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                          }`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {isTransferOpen ? 'CANCEL' : 'TRANSFER'}
                        </button>
                      </div>

                      {/* Inline Target Corps Transfer Picker */}
                      {isTransferOpen && (
                        <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-1.5">
                          <div
                            className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            SELECT TARGET ALLIED CORPS (1-TURN TRANSIT + FATIGUE):
                          </div>
                          <div className="flex flex-col gap-1">
                            {alliedOtherCorps.map((target) => {
                              const hasRoom = canAddDivisionToCorps(target);
                              const targetOos = target.supplyStatus === 'out_of_supply';
                              const disabled = !hasRoom || targetOos || campaignEnded;
                              return (
                                <button
                                  key={target.id}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => {
                                    const ok = dispatchWithFeedback(
                                      {
                                        type: 'TRANSFER_DIV',
                                        side: 'allies',
                                        divisionId: div.id,
                                        targetCorpsId: target.id,
                                      },
                                      `${div.name} ordered to transfer to ${target.name} (1T transit).`,
                                    );
                                    if (ok) {
                                      setTransferringDivisionId(null);
                                    }
                                  }}
                                  className="min-h-[44px] w-full px-2 py-1.5 bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <UnitInsignia
                                      insigniaId={target.insigniaId}
                                      size={20}
                                      className="shrink-0"
                                    />
                                    <span
                                      className="text-[11px] font-bold uppercase text-[var(--ink-primary)] truncate"
                                      style={{ fontFamily: 'var(--font-display)' }}
                                    >
                                      {target.name}
                                    </span>
                                  </div>
                                  <span
                                    className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)] shrink-0"
                                    style={{ fontFamily: 'var(--font-mono)' }}
                                  >
                                    {targetOos
                                      ? 'OOS'
                                      : !hasRoom
                                        ? `FULL (${String(target.divisions.length)}/${String(MAX_DIVISIONS_PER_CORPS)})`
                                        : `${String(target.divisions.length)}/${String(MAX_DIVISIONS_PER_CORPS)}`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Destroyed Allied Divisions Rebuild Section */}
            {destroyedAlliedDivisions.length > 0 && (
              <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--accent-crimson)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    DESTROYED ALLIED DIVISIONS ({destroyedAlliedDivisions.length})
                  </h3>
                  <span
                    className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    REBUILD COST: {REBUILD_RP_COST} RP
                  </span>
                </div>

                {!canAddDivisionToCorps(corps) && (
                  <p className="text-[11px] text-[var(--status-warn)] leading-snug">
                    {corps.name} is at the 5-division capacity limit. Select another Corps to
                    rebuild formations.
                  </p>
                )}
                {corps.supplyStatus === 'out_of_supply' && (
                  <p className="text-[11px] text-[var(--status-crit)] leading-snug">
                    Out-of-supply Corps cannot reconstitute destroyed divisions.
                  </p>
                )}

                <div className="flex flex-col gap-1.5">
                  {destroyedAlliedDivisions.map((div) => {
                    const canRebuild =
                      !campaignEnded &&
                      view.replacementPoints >= REBUILD_RP_COST &&
                      canAddDivisionToCorps(corps) &&
                      corps.supplyStatus !== 'out_of_supply';
                    return (
                      <div
                        key={div.id}
                        className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <UnitInsignia
                            insigniaId={div.insigniaId}
                            size={24}
                            className="shrink-0 opacity-80"
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[11.5px] font-bold uppercase text-[var(--ink-primary)] truncate"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {div.name}
                            </div>
                            <div
                              className="text-[9px] text-[var(--ink-secondary)] uppercase"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {div.type} • REBUILDS AT 40% STR (1T TRANSIT)
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!canRebuild}
                          onClick={() =>
                            dispatchWithFeedback(
                              {
                                type: 'REBUILD_DIV',
                                side: 'allies',
                                divisionId: div.id,
                                targetCorpsId: corps.id,
                              },
                              `${div.name} reconstituted in ${corps.name} (40% STR, 1T transit).`,
                            )
                          }
                          className="min-h-[44px] min-w-[44px] px-2 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          REBUILD
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 2: POSTURE                                                  */}
        {/* =============================================================== */}
        {activeTab === 'posture' && (
          <>
            {/* Corps Tactical Posture */}
            <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3
                  className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  CORPS POSTURE
                </h3>
                <span
                  className="text-[9.5px] font-bold uppercase text-[var(--accent-crimson)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ACTIVE: {corps.posture}
                </span>
              </div>
              <div className="grid grid-cols-2 min-[360px]:grid-cols-4 gap-1.5">
                {(['assault', 'standard', 'hold', 'refit'] as const).map((posture) => {
                  const active = corps.posture === posture;
                  return (
                    <button
                      key={posture}
                      type="button"
                      disabled={campaignEnded}
                      aria-pressed={active}
                      onClick={() =>
                        dispatchWithFeedback(
                          {
                            type: 'SET_POSTURE',
                            side: 'allies',
                            corpsId: corps.id,
                            posture,
                          },
                          `${corps.name} posture set to ${posture.toUpperCase()}.`,
                        )
                      }
                      className={`min-h-[44px] min-w-[44px] px-1.5 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer transition-colors disabled:opacity-45 ${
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
              <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                {POSTURE_DESCRIPTIONS[corps.posture]}
              </p>
            </div>

            {/* Fuel Priority */}
            <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3
                  className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  FUEL PRIORITY
                </h3>
                <span
                  className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  POOL: {view.fuelPool}%
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {FUEL_PRIORITY_OPTIONS.map((opt) => {
                  const active = corps.fuelPriority === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={campaignEnded}
                      aria-pressed={active}
                      onClick={() =>
                        dispatchWithFeedback(
                          {
                            type: 'SET_FUEL_PRIORITY',
                            side: 'allies',
                            corpsId: corps.id,
                            priority: opt.id,
                          },
                          `${corps.name} fuel priority set to ${opt.label}.`,
                        )
                      }
                      className={`min-h-[44px] min-w-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer transition-colors disabled:opacity-45 ${
                        active
                          ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                          : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Standing Corps Order (Dual-Speed Controls) */}
            <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3
                  className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  STANDING CORPS ORDER
                </h3>
                <span
                  className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {corps.standingOrder === 'advance_to_hex' && corps.standingOrderTarget !== undefined
                    ? `ADV → (${String(corps.standingOrderTarget.col)},${String(corps.standingOrderTarget.row)})`
                    : STANDING_ORDER_LABELS[corps.standingOrder]}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={campaignEnded}
                  aria-pressed={corps.standingOrder === 'advance_to_hex'}
                  onClick={() => onStartStandingOrderPick(corps.id)}
                  className={`min-h-[44px] min-w-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 ${
                    corps.standingOrder === 'advance_to_hex'
                      ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                      : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ADVANCE → PICK HEX
                </button>
                <button
                  type="button"
                  disabled={campaignEnded}
                  aria-pressed={corps.standingOrder === 'hold_sector'}
                  onClick={() =>
                    dispatchWithFeedback(
                      {
                        type: 'SET_CORPS_STANDING_ORDER',
                        side: 'allies',
                        corpsId: corps.id,
                        standingOrder: 'hold_sector',
                      },
                      `${corps.name} standing order set to HOLD SECTOR.`,
                    )
                  }
                  className={`min-h-[44px] min-w-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 ${
                    corps.standingOrder === 'hold_sector'
                      ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                      : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  HOLD SECTOR
                </button>
                <button
                  type="button"
                  disabled={campaignEnded}
                  aria-pressed={corps.standingOrder === 'refit'}
                  onClick={() =>
                    dispatchWithFeedback(
                      {
                        type: 'SET_CORPS_STANDING_ORDER',
                        side: 'allies',
                        corpsId: corps.id,
                        standingOrder: 'refit',
                      },
                      `${corps.name} standing order set to REFIT.`,
                    )
                  }
                  className={`min-h-[44px] min-w-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 ${
                    corps.standingOrder === 'refit'
                      ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                      : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  REFIT
                </button>
                <button
                  type="button"
                  disabled={campaignEnded}
                  aria-pressed={corps.standingOrder === 'manual'}
                  onClick={() =>
                    dispatchWithFeedback(
                      {
                        type: 'SET_CORPS_STANDING_ORDER',
                        side: 'allies',
                        corpsId: corps.id,
                        standingOrder: 'manual',
                      },
                      `${corps.name} standing order cleared to manual control.`,
                    )
                  }
                  className={`min-h-[44px] min-w-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45 ${
                    corps.standingOrder === 'manual'
                      ? 'bg-[var(--bg-map-land)] text-[var(--ink-primary)]'
                      : 'bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-map-land)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  CLEAR
                </button>
              </div>
            </div>

            {/* Commander's Flight (1/1) Frontline Visit */}
            <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CommanderPortrait
                    portraitId="eisenhower"
                    alt="Gen. Dwight D. Eisenhower"
                    size={36}
                    className="shrink-0"
                  />
                  <div className="min-w-0">
                    <h3
                      className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      COMMANDER&apos;S FLIGHT ({view.commanderVisitUsedThisTurn ? '0/1' : '1/1'})
                    </h3>
                    <div
                      className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      -15 FATIGUE ALL DIVS + ADJACENT RECON
                    </div>
                  </div>
                </div>
                <span
                  className={`px-1.5 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border shrink-0 ${
                    corps.commanderVisitedThisTurn
                      ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                      : isPendingVisitThisCorps
                        ? 'border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/15'
                        : view.commanderVisitUsedThisTurn
                          ? 'border-[var(--border-hairline)] text-[var(--ink-secondary)] bg-[var(--bg-paper)]'
                          : 'border-[var(--accent-navy)] text-[var(--accent-navy)] bg-[var(--bg-paper)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {corps.commanderVisitedThisTurn
                    ? 'VISITED'
                    : isPendingVisitThisCorps
                      ? 'QUEUED NEXT TURN'
                      : view.commanderVisitUsedThisTurn
                        ? 'USED THIS TURN'
                        : 'READY'}
                </span>
              </div>

              <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                Weather rule: Clear/Rain allows immediate flight anywhere. Overcast/Snow delays
                destinations more than 6 road-linked hexes from an active port until next turn.
              </p>

              {weatherMayDelayFlight && !view.commanderVisitUsedThisTurn && (
                <div
                  className="px-2 py-1 bg-[var(--status-warn)]/12 border border-[var(--status-warn)] rounded-[2px] text-[9.5px] font-semibold text-[var(--status-warn)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  WX ADVISORY ({view.weather.replace('_', '/').toUpperCase()}): Distant visit may
                  resolve at start of next turn.
                </div>
              )}

              {view.pendingCommanderVisit !== null && (
                <div
                  className="px-2 py-1 bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] text-[9.5px] font-semibold text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  WEATHER-DELAYED FLIGHT PENDING: {formatPendingVisitTarget(view)}
                </div>
              )}

              <button
                type="button"
                disabled={view.commanderVisitUsedThisTurn || campaignEnded}
                onClick={() =>
                  dispatchWithFeedback(
                    {
                      type: 'COMMANDER_VISIT',
                      side: 'allies',
                      target: { kind: 'frontline_corps', corpsId: corps.id },
                    },
                    `Commander's Flight dispatched to ${corps.name}.`,
                  )
                }
                className="min-h-[44px] w-full px-3 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {corps.commanderVisitedThisTurn
                  ? 'EISENHOWER VISITED THIS CORPS'
                  : view.commanderVisitUsedThisTurn
                    ? 'COMMANDER FLIGHT EXPENDED (0/1)'
                    : `VISIT ${corps.name.toUpperCase()}`}
              </button>
            </div>
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 3: AIR                                                      */}
        {/* =============================================================== */}
        {activeTab === 'air' && (
          <>
            {/* Corps Tactical CAS Wing Stepper (0..2) */}
            <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3
                  className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ATTACHED TACTICAL AIR WINGS (CAS)
                </h3>
                <span
                  className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  POOL FREE: {availableUnattachedWings} / {view.airWingsTotal}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Detach one air wing from corps"
                  disabled={campaignEnded || corps.attachedAirWings <= 0}
                  onClick={() => {
                    const nextWings = Math.max(0, corps.attachedAirWings - 1) as 0 | 1 | 2;
                    dispatchWithFeedback(
                      {
                        type: 'ASSIGN_AIR',
                        side: 'allies',
                        corpsId: corps.id,
                        wings: nextWings,
                      },
                      `${corps.name} CAS set to ${String(nextWings)} wing${nextWings === 1 ? '' : 's'}.`,
                    );
                  }}
                  className="min-w-[44px] min-h-[44px] bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[18px] font-bold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  −
                </button>

                <div className="flex-1 text-center min-w-0">
                  <div
                    className="text-[18px] font-bold uppercase text-[var(--ink-primary)] leading-tight"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {corps.attachedAirWings} / 2 WINGS
                  </div>
                  <div
                    className="text-[9.5px] font-semibold uppercase text-[var(--accent-navy)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    +{corps.attachedAirWings * 15}% CAS • 3-HEX CMD COVERAGE
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Attach one air wing to corps"
                  disabled={
                    campaignEnded ||
                    corps.attachedAirWings >= 2 ||
                    availableUnattachedWings <= 0
                  }
                  onClick={() => {
                    const nextWings = Math.min(2, corps.attachedAirWings + 1) as 0 | 1 | 2;
                    dispatchWithFeedback(
                      {
                        type: 'ASSIGN_AIR',
                        side: 'allies',
                        corpsId: corps.id,
                        wings: nextWings,
                      },
                      `${corps.name} CAS set to ${String(nextWings)} wing${nextWings === 1 ? '' : 's'}.`,
                    );
                  }}
                  className="min-w-[44px] min-h-[44px] bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[18px] font-bold cursor-pointer hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  +
                </button>
              </div>

              <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                Attached wings provide +15% per wing Close Air Support to all divisions within{' '}
                {corps.name}&apos;s {corps.commandRadius}-hex command radius and extend forward
                recon. Unattached wings remain in Strategic Bombing ({view.airStrategicBombingWings}{' '}
                wings).
              </p>

              {view.bomberAutonomyLockTurns > 0 && (
                <div
                  className="px-2 py-1 bg-[var(--status-warn)]/12 border border-[var(--status-warn)] rounded-[2px] text-[9.5px] font-semibold text-[var(--status-warn)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  BOMBER AUTONOMY LOCK ({view.bomberAutonomyLockTurns}T): {bomberAutonomyMin} wings
                  reserved for Strategic Bombing.
                </div>
              )}
            </div>

            {/* Airborne Drop Operations */}
            <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3
                  className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  AIRBORNE DROP OPERATIONS
                </h3>
                <span
                  className="text-[9px] font-semibold uppercase text-[var(--ink-secondary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  RANGE: 1–6 HEXES
                </span>
              </div>

              {/* Requirements Checklist */}
              <div
                className="flex flex-wrap items-center gap-1 text-[8.5px] font-bold uppercase"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                <span
                  className={`px-1.5 py-0.5 border rounded-[2px] ${
                    airAllowsDrop
                      ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                      : 'border-[var(--status-crit)] text-[var(--status-crit)] bg-[var(--status-crit)]/10'
                  }`}
                >
                  {airAllowsDrop ? '✓ >=1 WING / COVER' : '✕ NEED >=1 WING'}
                </span>
                <span
                  className={`px-1.5 py-0.5 border rounded-[2px] ${
                    weatherAllowsDrop
                      ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                      : 'border-[var(--status-crit)] text-[var(--status-crit)] bg-[var(--status-crit)]/10'
                  }`}
                >
                  {weatherAllowsDrop
                    ? `✓ WX ${view.weather.toUpperCase()}`
                    : `✕ WX ${view.weather.replace('_', '/').toUpperCase()}`}
                </span>
                <span
                  className={`px-1.5 py-0.5 border rounded-[2px] ${
                    postureAllowsDrop
                      ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                      : 'border-[var(--status-crit)] text-[var(--status-crit)] bg-[var(--status-crit)]/10'
                  }`}
                >
                  {postureAllowsDrop ? '✓ NOT REFIT' : '✕ CORPS REFITTING'}
                </span>
              </div>

              {airborneDivisions.length === 0 ? (
                <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                  No airborne divisions are currently attached to {corps.name}. Select a Corps with
                  an airborne division (e.g., VII US, I UK, or XVIII Airborne) to prepare a drop.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {airborneDivisions.map((div) => {
                    const active = isActiveDivision(div);
                    const acted =
                      div.hasMoved || div.hasAttacked || pendingAttackerIds.has(div.id);
                    const canPrepare =
                      !campaignEnded &&
                      active &&
                      !div.hasUsedAirborneDrop &&
                      !acted &&
                      weatherAllowsDrop &&
                      postureAllowsDrop &&
                      airAllowsDrop;

                    let blockReason: string | null = null;
                    if (div.hasUsedAirborneDrop) {
                      blockReason = 'One-time campaign drop already expended.';
                    } else if (!active) {
                      blockReason = 'Division is currently in transit.';
                    } else if (acted) {
                      blockReason = 'Division has already moved or attacked this turn.';
                    } else if (!postureAllowsDrop) {
                      blockReason = 'Switch Corps off REFIT posture first.';
                    } else if (!weatherAllowsDrop) {
                      blockReason = 'Requires Clear or Overcast flying weather.';
                    } else if (!airAllowsDrop) {
                      blockReason = 'Attach >= 1 Air Wing or assign Airborne Supply Cover.';
                    }

                    return (
                      <div
                        key={div.id}
                        className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-1.5"
                      >
                        <div className="flex flex-col min-[360px]:flex-row min-[360px]:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <UnitInsignia
                              insigniaId={div.insigniaId}
                              size={26}
                              className="shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-[12px] font-bold uppercase text-[var(--ink-primary)] truncate"
                                style={{ fontFamily: 'var(--font-display)' }}
                              >
                                {div.name}
                              </div>
                              <div
                                className="text-[9.5px] text-[var(--ink-secondary)] uppercase"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                ({div.col},{div.row}) • STR {div.strength}% •{' '}
                                {div.hasUsedAirborneDrop
                                  ? 'DROP EXPENDED'
                                  : div.airborneDropSupplyTurns > 0
                                    ? `EMERG SUPPLY ${String(div.airborneDropSupplyTurns)}T`
                                    : 'DROP AVAILABLE'}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!canPrepare}
                            onClick={() => onStartAirborneDropPick(div.id, corps.id)}
                            className="min-h-[44px] min-w-[44px] w-full min-[360px]:w-auto px-2.5 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            PREPARE DROP
                          </button>
                        </div>
                        {blockReason !== null && (
                          <div
                            className="text-[9.5px] text-[var(--ink-secondary)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {blockReason}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="text-[10.5px] text-[var(--ink-secondary)] leading-snug">
                Drops onto Clear, Urban, or River-Bridge hexes up to 6 hexes away. Lands with +20
                Fatigue and 3 turns of emergency supply.
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

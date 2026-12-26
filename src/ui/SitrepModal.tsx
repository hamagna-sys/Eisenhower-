// Option C Editorial Military Atlas — Morning Briefing & Teleprinter SITREP Dossier Modal.
// Renders weather/supply pulse, active theater alerts, victory/defeat banner, stamped 1944
// teleprinter dispatches with commander portraits & reply buttons, and collapsible battle log.

import { useMemo, useState } from 'react';
import { ANTWERP_HEX } from '../engine/types.ts';
import type {
  CommanderPortraitId,
  DispatchMessage,
  DispatchPriority,
  PublicCampaignView,
  VictoryStatus,
  WeatherType,
} from '../engine/types.ts';
import { getHex, isScheldtCleared } from '../engine/hexMath.ts';
import { DISPATCH_SENDER_PORTRAITS, getStaffOfficer } from '../data/staffRoster.ts';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import { FiveStarRing } from './UnitInsignia.tsx';

export interface SitrepModalProps {
  readonly view: PublicCampaignView;
  readonly onClose: () => void;
  readonly onReplyDispatch: (
    instanceId: string,
    optionId: string,
  ) => { readonly ok: boolean; readonly error?: string };
}

interface FeedbackBanner {
  readonly tone: 'error' | 'ok';
  readonly message: string;
}

interface TheaterAlert {
  readonly id: string;
  readonly tag: string;
  readonly tone: 'crit' | 'warn' | 'navy';
  readonly detail: string;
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

function formatDisplayDate(dateISO: string): string {
  const parts = dateISO.split('-');
  const year = parts[0] ?? '1944';
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1] ?? '6') - 1));
  const day = parts[2] ?? '06';
  const month = MONTH_ABBR[monthIdx] ?? 'JUN';
  return `${month} ${day}, ${year}`;
}

function formatWeatherBadge(weather: WeatherType): string {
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

function priorityStampClasses(priority: DispatchPriority): string {
  switch (priority) {
    case 'FLASH':
      return 'bg-[var(--accent-crimson)] text-[#FAF7F0] border-[var(--ink-primary)]';
    case 'URGENT':
      return 'bg-[var(--status-warn)] text-[#FAF7F0] border-[var(--ink-primary)]';
    case 'ROUTINE':
      return 'bg-[var(--accent-navy)] text-[#FAF7F0] border-[var(--ink-primary)]';
  }
}

function outcomeBannerClasses(status: VictoryStatus): string {
  if (
    status === 'sudden_victory' ||
    status === 'decisive_victory' ||
    status === 'operational_victory'
  ) {
    return 'bg-[var(--accent-navy)] text-[#FAF7F0] border-[var(--ink-primary)]';
  }
  if (status === 'draw') {
    return 'bg-[var(--ink-primary)] text-[#FAF7F0] border-[var(--ink-primary)]';
  }
  return 'bg-[var(--accent-crimson)] text-[#FAF7F0] border-[var(--ink-primary)]';
}

function resolveChosenOptionLabel(dispatch: DispatchMessage): string {
  if (dispatch.chosenOptionId === 'commander_visit_resolved') {
    return "RESOLVED VIA COMMANDER'S FLIGHT";
  }
  if (dispatch.chosenOptionId !== undefined && dispatch.options !== undefined) {
    const found = dispatch.options.find((opt) => opt.id === dispatch.chosenOptionId);
    if (found !== undefined) {
      return found.label;
    }
  }
  return 'DIRECTIVE RECORDED';
}

export function SitrepModal({ view, onClose, onReplyDispatch }: SitrepModalProps) {
  const hasUnresolvedDispatch = useMemo(
    () => view.dispatches.some((d) => d.requiresReply && !d.resolved),
    [view.dispatches],
  );

  const [battleLogExpanded, setBattleLogExpanded] = useState<boolean>(() => !hasUnresolvedDispatch);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const orderedDispatches = useMemo(() => {
    const indexed = view.dispatches.map((dispatch, idx) => ({ dispatch, idx }));
    indexed.sort((a, b) => {
      const aPending = a.dispatch.requiresReply && !a.dispatch.resolved ? 0 : 1;
      const bPending = b.dispatch.requiresReply && !b.dispatch.resolved ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      if (a.dispatch.turnReceived !== b.dispatch.turnReceived) {
        return b.dispatch.turnReceived - a.dispatch.turnReceived;
      }
      return b.idx - a.idx;
    });
    return indexed.map((entry) => entry.dispatch);
  }, [view.dispatches]);

  const activeAlerts = useMemo<readonly TheaterAlert[]>(() => {
    const alerts: TheaterAlert[] = [];
    const antwerpTile = getHex(view.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    const scheldtCleared = isScheldtCleared(view);

    if (antwerpTile !== undefined && antwerpTile.owner === 'allies' && !antwerpTile.portActive) {
      alerts.push({
        id: 'scheldt_blockade',
        tag: 'SCHELDT BLOCKADE',
        tone: 'crit',
        detail: scheldtCleared
          ? 'Antwerp port reactivation pending supply tick.'
          : 'Antwerp captured but port capacity is 0 until Scheldt estuary (18,7) & (18,8) are cleared.',
      });
    }

    if (view.mulberryStormTurnsRemaining > 0) {
      alerts.push({
        id: 'mulberry_storm',
        tag: 'MULBERRY GALE',
        tone: 'warn',
        detail: `Channel storm halves Mulberry capacity (${String(view.mulberryStormTurnsRemaining)}T remaining). Prioritize deep-water ports.`,
      });
    }

    if (view.bodenplatteTurnsRemaining > 0) {
      alerts.push({
        id: 'bodenplatte',
        tag: 'BODENPLATTE RAID',
        tone: 'crit',
        detail: `Luftwaffe airfield strike cuts Allied Air sorties -40% (${String(view.bodenplatteTurnsRemaining)}T remaining).`,
      });
    }

    if (view.bomberAutonomyLockTurns > 0) {
      alerts.push({
        id: 'bomber_autonomy',
        tag: 'BOMBER AUTONOMY',
        tone: 'navy',
        detail: `Minimum 2 wings reserved for Strategic Bombing (${String(view.bomberAutonomyLockTurns)}T remaining).`,
      });
    }

    if (view.flandersAirPenaltyTurns > 0) {
      alerts.push({
        id: 'flanders_air',
        tag: 'AIR COVER RANGE',
        tone: 'warn',
        detail: `Extended Flanders fighter range halves Allied sorties (${String(view.flandersAirPenaltyTurns)}T remaining).`,
      });
    }

    if (view.shellRationModTurns > 0 && view.shellRationAttackDelta !== 0) {
      const pct = Math.round(view.shellRationAttackDelta * 100);
      alerts.push({
        id: 'shell_ration',
        tag: pct < 0 ? 'SHELL RATIONING' : 'EMERGENCY AMMO LIFT',
        tone: pct < 0 ? 'warn' : 'navy',
        detail: `Theater artillery directive active: ${pct > 0 ? `+${String(pct)}` : String(pct)}% attack (${String(view.shellRationModTurns)}T remaining).`,
      });
    }

    return alerts;
  }, [view]);

  const newestFirstLog = useMemo(() => [...view.battleLog].reverse(), [view.battleLog]);

  const handleReplyClick = (instanceId: string, optionId: string, optionLabel: string) => {
    const res = onReplyDispatch(instanceId, optionId);
    if (!res.ok) {
      setFeedback({
        tone: 'error',
        message: res.error ?? 'Unable to transmit SHAEF cable reply.',
      });
      return;
    }
    setFeedback({
      tone: 'ok',
      message: `SHAEF teleprinter reply transmitted: ${optionLabel}.`,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SHAEF Morning SITREP and Teleprinter Dispatches"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="absolute inset-0 z-50 bg-[#1F2326]/60 flex flex-col justify-end sm:justify-center p-2 overflow-x-hidden"
    >
      <div className="w-full max-w-full max-h-[88dvh] bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex flex-col overflow-hidden">
        {/* Teletype Dossier Header */}
        <header className="bg-[var(--ink-primary)] text-[#FAF7F0] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FiveStarRing className="w-6 h-6 shrink-0" />
            <div className="min-w-0 flex-1 leading-tight">
              <h2
                className="text-[13.5px] font-bold uppercase tracking-[0.05em] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                SHAEF • SECRET • {formatDisplayDate(view.dateISO)}
              </h2>
              <div
                className="text-[9.5px] text-[#D8D3C6] uppercase truncate"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                MORNING SITREP • TURN {view.turn}/{view.maxTurns} • {view.phase.replace('_', ' ')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SITREP modal"
            className="min-w-[44px] min-h-[44px] -mr-1 flex items-center justify-center text-[16px] font-bold text-[#FAF7F0] cursor-pointer hover:text-[var(--bg-map-land)] shrink-0"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            ×
          </button>
        </header>

        {/* Live Feedback Banner */}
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
              aria-label="Dismiss feedback"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[14px] font-bold cursor-pointer shrink-0"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              ×
            </button>
          </div>
        )}

        {/* Scrollable Dossier Body */}
        <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-contain p-2.5 flex flex-col gap-3">
          {/* Victory / Defeat Banner when campaign has ended */}
          {view.outcome.status !== 'in_progress' && (
            <section
              aria-label="Campaign outcome"
              className={`border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-1 ${outcomeBannerClasses(view.outcome.status)}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span
                  className="text-[14px] font-bold uppercase tracking-[0.05em]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {view.outcome.status.replace(/_/g, ' ')}
                </span>
                <span
                  className="px-1.5 py-0.5 bg-[#FAF7F0] text-[var(--ink-primary)] text-[10px] font-bold uppercase rounded-[2px]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  FINAL VP: {view.outcome.finalVP}
                </span>
              </div>
              <p className="text-[12px] leading-snug">{view.outcome.reason}</p>
            </section>
          )}

          {/* Top Morning Briefing Pulse Strip */}
          <section
            aria-label="Morning Briefing theater pulse"
            className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-1.5"
          >
            <div
              className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--ink-secondary)]"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              MORNING BRIEFING PULSE
            </div>
            <div
              className="grid grid-cols-3 gap-1.5 text-center"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-1 py-1.5 min-w-0">
                <div className="text-[8.5px] font-semibold uppercase text-[var(--ink-secondary)]">
                  WEATHER
                </div>
                <div className="text-[10.5px] font-bold uppercase text-[var(--accent-navy)] truncate">
                  {formatWeatherBadge(view.weather)}
                </div>
              </div>
              <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-1 py-1.5 min-w-0">
                <div className="text-[8.5px] font-semibold uppercase text-[var(--ink-secondary)]">
                  FUEL
                </div>
                <div
                  className={`text-[10.5px] font-bold ${
                    view.fuelPool < 35
                      ? 'text-[var(--status-crit)]'
                      : view.fuelPool < 60
                        ? 'text-[var(--status-warn)]'
                        : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {view.fuelPool}%
                </div>
              </div>
              <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-1 py-1.5 min-w-0">
                <div className="text-[8.5px] font-semibold uppercase text-[var(--ink-secondary)]">
                  RP
                </div>
                <div className="text-[10.5px] font-bold text-[var(--ink-primary)]">
                  {view.replacementPoints}
                </div>
              </div>
              <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-1 py-1.5 min-w-0">
                <div className="text-[8.5px] font-semibold uppercase text-[var(--ink-secondary)]">
                  WINTER
                </div>
                <div className="text-[10.5px] font-bold text-[var(--ink-primary)]">
                  {view.winterReadiness}%
                </div>
              </div>
              <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-1 py-1.5 min-w-0">
                <div className="text-[8.5px] font-semibold uppercase text-[var(--ink-secondary)]">
                  STABILITY
                </div>
                <div className="text-[10.5px] font-bold text-[var(--ink-primary)]">
                  {view.rearAreaStability}%
                </div>
              </div>
              <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-1 py-1.5 min-w-0">
                <div className="text-[8.5px] font-semibold uppercase text-[var(--ink-secondary)]">
                  AIR WINGS
                </div>
                <div className="text-[10.5px] font-bold text-[var(--accent-navy)]">
                  {view.airWingsTotal}
                </div>
              </div>
            </div>

            {/* Active Operational Alerts */}
            {activeAlerts.length > 0 && (
              <div className="flex flex-col gap-1 pt-1 border-t border-[var(--border-hairline)]">
                {activeAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`px-2 py-1.5 rounded-[2px] border text-[10.5px] leading-snug flex flex-col gap-0.5 ${
                      alert.tone === 'crit'
                        ? 'border-[var(--status-crit)] bg-[var(--status-crit)]/10 text-[var(--ink-primary)]'
                        : alert.tone === 'warn'
                          ? 'border-[var(--status-warn)] bg-[var(--status-warn)]/12 text-[var(--ink-primary)]'
                          : 'border-[var(--accent-navy)] bg-[var(--accent-navy)]/8 text-[var(--ink-primary)]'
                    }`}
                  >
                    <span
                      className={`text-[9px] font-bold uppercase ${
                        alert.tone === 'crit'
                          ? 'text-[var(--status-crit)]'
                          : alert.tone === 'warn'
                            ? 'text-[var(--status-warn)]'
                            : 'text-[var(--accent-navy)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      ALERT • {alert.tag}
                    </span>
                    <span>{alert.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Actionable & Recent Teleprinter Dispatches */}
          <section aria-label="Teleprinter Dispatches" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3
                className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-[var(--ink-secondary)]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                TELEPRINTER INBOX ({orderedDispatches.length})
              </h3>
              {hasUnresolvedDispatch && (
                <span
                  className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] text-[8.5px] font-bold uppercase rounded-[2px]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ACTION REQUIRED
                </span>
              )}
            </div>

            {orderedDispatches.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] p-3 text-center">
                <div
                  className="text-[11px] font-bold uppercase text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  TELEPRINTER CLEAR
                </div>
                <p className="mt-1 text-[11.5px] text-[var(--ink-secondary)] leading-snug">
                  No priority command cables on the wire for Turn {view.turn}. All Army Group
                  headquarters operating on standing SHAEF directives.
                </p>
              </div>
            ) : (
              orderedDispatches.map((dispatch) => {
                const isActionablePending = dispatch.requiresReply && !dispatch.resolved;
                const portraitId: CommanderPortraitId = (() => {
                  if (dispatch.id === 'infantry_shortage') {
                    return (
                      getStaffOfficer('g1_personnel', view.staff.g1_personnel)?.portraitId ??
                      DISPATCH_SENDER_PORTRAITS[dispatch.id]
                    );
                  }
                  if (dispatch.id === 'ultra_panzer_buildup' || dispatch.id === 'westwall_alert') {
                    return (
                      getStaffOfficer('g2_intel', view.staff.g2_intel)?.portraitId ??
                      DISPATCH_SENDER_PORTRAITS[dispatch.id]
                    );
                  }
                  if (dispatch.id === 'shell_ration' || dispatch.id === 'winter_alert') {
                    return (
                      getStaffOfficer('g4_logistics', view.staff.g4_logistics)?.portraitId ??
                      DISPATCH_SENDER_PORTRAITS[dispatch.id]
                    );
                  }
                  return DISPATCH_SENDER_PORTRAITS[dispatch.id];
                })();
                return (
                  <article
                    key={dispatch.instanceId}
                    className={`bg-[var(--bg-card)] border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-2 ${
                      isActionablePending
                        ? 'border-[var(--accent-crimson)]'
                        : 'border-[var(--ink-primary)]'
                    }`}
                  >
                    {/* Cable Stamp Header + Sender Portrait */}
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CommanderPortrait
                        portraitId={portraitId}
                        alt={dispatch.from}
                        size={48}
                        className="shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className="flex flex-wrap items-center gap-1 text-[8.5px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <span
                            className={`px-1.5 py-0.5 border rounded-[2px] ${priorityStampClasses(dispatch.priority)}`}
                          >
                            {dispatch.priority}
                          </span>
                          {isActionablePending ? (
                            <span className="px-1.5 py-0.5 border border-[var(--accent-crimson)] text-[var(--accent-crimson)] bg-[var(--accent-crimson)]/10 rounded-[2px]">
                              REPLY REQUIRED
                            </span>
                          ) : dispatch.requiresReply && dispatch.resolved ? (
                            <span className="px-1.5 py-0.5 border border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10 rounded-[2px]">
                              RESOLVED
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 border border-[var(--border-hairline)] text-[var(--ink-secondary)] bg-[var(--bg-paper)] rounded-[2px]">
                              INTEL CABLE
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-1 text-[10px] font-bold uppercase text-[var(--ink-primary)] break-words"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          FROM: {dispatch.from}
                        </div>
                        <div
                          className="text-[9px] font-semibold uppercase text-[var(--ink-secondary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          DATE: {formatDisplayDate(dispatch.dateISO)} • TURN {dispatch.turnReceived}
                        </div>
                      </div>
                    </div>

                    {/* Subject & Terse 1944 Cable Body */}
                    <div className="border-t border-[var(--border-hairline)] pt-2 flex flex-col gap-1">
                      <h4
                        className="text-[13px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] leading-snug"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {dispatch.subject}
                      </h4>
                      <p className="pl-2 border-l-2 border-[var(--border-hairline)] text-[12px] leading-relaxed text-[var(--ink-primary)]">
                        {dispatch.body}
                      </p>
                    </div>

                    {/* Stamped Reply Buttons (Pending Actionable Cable) */}
                    {isActionablePending && dispatch.options !== undefined && (
                      <div className="flex flex-col gap-1.5 pt-1">
                        {dispatch.options.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={view.outcome.status !== 'in_progress'}
                            onClick={() =>
                              handleReplyClick(dispatch.instanceId, opt.id, opt.label)
                            }
                            className="min-h-[44px] w-full px-2.5 py-2 text-left bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                          >
                            <div
                              className="text-[11px] font-bold uppercase tracking-[0.03em] text-[var(--accent-crimson)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              ▸ {opt.label}
                            </div>
                            <div className="mt-0.5 text-[11px] leading-snug text-[var(--ink-secondary)]">
                              {opt.effectSummary}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Clean Stamped RESOLVED Footer */}
                    {dispatch.requiresReply && dispatch.resolved && (
                      <div
                        className="px-2 py-1.5 bg-[var(--status-good)]/10 border-[1.5px] border-[var(--status-good)] rounded-[2px] flex flex-wrap items-center justify-between gap-1 text-[9.5px] font-bold uppercase text-[var(--status-good)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        <span>STAMP: RESOLVED</span>
                        <span className="break-words">{resolveChosenOptionLabel(dispatch)}</span>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>

          {/* Collapsible Operations Battle Log (newest first) */}
          <section
            aria-label="Operations Battle Log"
            className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden"
          >
            <button
              type="button"
              aria-expanded={battleLogExpanded}
              onClick={() => setBattleLogExpanded((prev) => !prev)}
              className="min-h-[44px] w-full px-2.5 py-2 bg-[var(--bg-paper)] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--bg-map-land)]"
            >
              <span
                className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                OPERATIONS BATTLE LOG ({newestFirstLog.length})
              </span>
              <span
                className="text-[10px] font-bold uppercase text-[var(--accent-navy)] shrink-0"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {battleLogExpanded ? 'HIDE ▲' : 'SHOW ▼'}
              </span>
            </button>

            {battleLogExpanded && (
              <div className="border-t border-[var(--border-hairline)]">
                {newestFirstLog.length === 0 ? (
                  <div className="px-2.5 py-2.5 text-[11px] text-[var(--ink-secondary)]">
                    No operational entries recorded yet.
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-hairline)] max-h-[220px] overflow-y-auto touch-pan-y overscroll-contain">
                    {newestFirstLog.map((entry, idx) => (
                      <li
                        key={idx}
                        className="px-2.5 py-1.5 text-[10.5px] leading-snug text-[var(--ink-primary)] break-words"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {entry}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

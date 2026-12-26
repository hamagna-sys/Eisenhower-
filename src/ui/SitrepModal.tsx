// Option C Editorial Military Atlas — SHAEF Morning Staff Meeting & Teleprinter SITREP (V2 #1 + #6).
// Auto-opens at the start of every turn (including Turn 1) with all 6 fixed historical SHAEF officers:
//   Bedell Smith (COS — Overnight Headlines, Agenda & Priority Cables)
//   Bull (G-3 Ops), Strong (G-2 Intel), Gale (G-4 Supply), Tedder (Air), Barker (G-1 Pers).
// Supports read-only plain-English officer reports, HQ jump buttons, and "SHOW ON MAP" peeks
// with a floating "RETURN TO MEETING" pill in App.tsx.
// Strictly zero numeric Trust meters/scores.

import { useMemo, useState } from 'react';
import type {
  CommanderPortraitId,
  DispatchMessage,
  DispatchPriority,
  PublicCampaignView,
  VictoryStatus,
  WeatherType,
} from '../engine/types.ts';
import { DISPATCH_SENDER_PORTRAITS, getStaffOfficer } from '../data/staffRoster.ts';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import { FiveStarRing } from './UnitInsignia.tsx';
import type { HqSupplyTab } from './HqSupplyDrawer.tsx';
import {
  buildMorningBriefingDigest,
  resolveDispatchMapJump,
  type AgendaStatus,
  type BriefingTone,
  type DigestCategory,
  type MapJumpTarget,
  type StaffSeatId,
} from './sitrepBriefing.ts';

export interface SitrepModalProps {
  readonly view: PublicCampaignView;
  readonly recentLogEntries?: readonly string[];
  readonly initialSeat?: StaffSeatId;
  readonly scheduledConferenceTitle?: string | null;
  readonly onClose: () => void;
  readonly onReplyDispatch: (
    instanceId: string,
    optionId: string,
  ) => { readonly ok: boolean; readonly error?: string };
  readonly onOpenHqTab?: (tab: HqSupplyTab) => void;
  readonly onJumpToMap?: (target: MapJumpTarget, returnSeat: StaffSeatId) => void;
  readonly onOpenCommanderMeeting?: (mode: 'conference' | 'one_on_one') => void;
}

interface FeedbackBanner {
  readonly tone: 'error' | 'ok';
  readonly message: string;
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
      return 'RAIN / MUD';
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

function agendaStatusClasses(status: AgendaStatus): string {
  switch (status) {
    case 'URGENT':
      return 'bg-[var(--accent-crimson)] text-[#FAF7F0] border-[var(--ink-primary)]';
    case 'ACTION':
      return 'bg-[var(--status-warn)] text-[#FAF7F0] border-[var(--ink-primary)]';
    case 'CLEAR':
      return 'bg-[var(--bg-paper)] text-[var(--status-good)] border-[var(--status-good)]';
  }
}

function toneBorderBgClasses(tone: BriefingTone): string {
  switch (tone) {
    case 'crit':
      return 'border-[var(--accent-crimson)] bg-[var(--accent-crimson)]/10';
    case 'warn':
      return 'border-[var(--status-warn)] bg-[var(--status-warn)]/10';
    case 'good':
      return 'border-[var(--status-good)] bg-[var(--status-good)]/10';
    case 'navy':
      return 'border-[var(--accent-navy)] bg-[var(--accent-navy)]/10';
  }
}

function toneBadgeClasses(tone: BriefingTone): string {
  switch (tone) {
    case 'crit':
      return 'bg-[var(--accent-crimson)] text-[#FAF7F0]';
    case 'warn':
      return 'bg-[var(--status-warn)] text-[#FAF7F0]';
    case 'good':
      return 'bg-[var(--status-good)] text-[#FAF7F0]';
    case 'navy':
      return 'bg-[var(--accent-navy)] text-[#FAF7F0]';
  }
}

function toneTextClasses(tone: BriefingTone): string {
  switch (tone) {
    case 'crit':
      return 'text-[var(--accent-crimson)]';
    case 'warn':
      return 'text-[var(--status-warn)]';
    case 'good':
      return 'text-[var(--status-good)]';
    case 'navy':
      return 'text-[var(--accent-navy)]';
  }
}

function categoryBadgeClasses(category: DigestCategory, tone: BriefingTone): string {
  if (category === 'CAPTURE') return toneBadgeClasses(tone);
  if (category === 'AXIS') return 'bg-[var(--accent-crimson)] text-[#FAF7F0]';
  if (category === 'REINFORCEMENTS') return 'bg-[var(--status-good)] text-[#FAF7F0]';
  if (category === 'AIR') {
    return tone === 'crit'
      ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
      : 'bg-[var(--accent-navy)] text-[#FAF7F0]';
  }
  if (category === 'LOGISTICS') {
    return tone === 'warn'
      ? 'bg-[var(--status-warn)] text-[#FAF7F0]'
      : 'bg-[var(--accent-navy)] text-[#FAF7F0]';
  }
  if (category === 'COMBAT') return 'bg-[var(--ink-primary)] text-[#FAF7F0]';
  return 'bg-[var(--accent-navy)] text-[#FAF7F0]';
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

function resolveDispatchPortrait(
  dispatch: DispatchMessage,
  view: PublicCampaignView,
): CommanderPortraitId {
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
}

export function SitrepModal({
  view,
  recentLogEntries,
  initialSeat = 'bedell_smith',
  scheduledConferenceTitle,
  onClose,
  onReplyDispatch,
  onOpenHqTab,
  onJumpToMap,
  onOpenCommanderMeeting,
}: SitrepModalProps) {
  const digest = useMemo(
    () => buildMorningBriefingDigest(view, recentLogEntries),
    [view, recentLogEntries],
  );

  const [activeSeat, setActiveSeat] = useState<StaffSeatId>(initialSeat);
  const [visitedSeats, setVisitedSeats] = useState<ReadonlySet<StaffSeatId>>(
    () => new Set<StaffSeatId>([initialSeat]),
  );
  const [battleLogExpanded, setBattleLogExpanded] = useState<boolean>(false);
  const [archiveExpanded, setArchiveExpanded] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const selectSeat = (seatId: StaffSeatId) => {
    setActiveSeat(seatId);
    setVisitedSeats((prev) => {
      if (prev.has(seatId)) return prev;
      const next = new Set(prev);
      next.add(seatId);
      return next;
    });
  };

  const pendingDispatches = useMemo(
    () => view.dispatches.filter((d) => d.requiresReply && !d.resolved),
    [view.dispatches],
  );

  const archivedDispatches = useMemo(
    () =>
      view.dispatches
        .filter((d) => !d.requiresReply || d.resolved)
        .slice()
        .reverse(),
    [view.dispatches],
  );

  const newestFirstLog = useMemo(() => [...view.battleLog].reverse(), [view.battleLog]);

  const activeOfficer =
    digest.officers.find((o) => o.seatId === activeSeat) ?? digest.officers[0];

  const activeOfficerIndex = digest.officers.findIndex((o) => o.seatId === activeSeat);
  const nextOfficer =
    activeOfficerIndex >= 0 && activeOfficerIndex + 1 < digest.officers.length
      ? digest.officers[activeOfficerIndex + 1]
      : undefined;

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

  const renderDispatchCard = (dispatch: DispatchMessage) => {
    const isActionablePending =
      dispatch.requiresReply && !dispatch.resolved && dispatch.options !== undefined;
    const portraitId = resolveDispatchPortrait(dispatch, view);
    const mapJump = resolveDispatchMapJump(dispatch, view);

    return (
      <article
        key={dispatch.instanceId}
        className={`bg-[var(--bg-card)] border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-2 ${
          isActionablePending
            ? 'border-[var(--accent-crimson)]'
            : 'border-[var(--ink-primary)]'
        }`}
      >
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

        <div className="border-t border-[var(--border-hairline)] pt-2 flex flex-col gap-1">
          <div className="flex items-start justify-between gap-2">
            <h4
              className="text-[13px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] leading-snug"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {dispatch.subject}
            </h4>
            {mapJump !== undefined && onJumpToMap !== undefined && (
              <button
                type="button"
                onClick={() => onJumpToMap(mapJump, activeSeat)}
                className="min-h-[34px] px-2 py-1 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[9px] font-bold uppercase text-[var(--accent-navy)] cursor-pointer hover:bg-[var(--bg-map-land)] shrink-0"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                SHOW ON MAP
              </button>
            )}
          </div>
          <p className="pl-2 border-l-2 border-[var(--border-hairline)] text-[12px] leading-relaxed text-[var(--ink-primary)]">
            {dispatch.body}
          </p>
        </div>

        {isActionablePending && dispatch.options !== undefined && (
          <div className="flex flex-col gap-1.5 pt-1">
            {dispatch.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={view.outcome.status !== 'in_progress'}
                onClick={() => handleReplyClick(dispatch.instanceId, opt.id, opt.label)}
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
  };

  const footerCtaLabel =
    pendingDispatches.length > 0
      ? `INSPECT MAP (${String(pendingDispatches.length)} CABLE PENDING)`
      : view.turn === 1
        ? 'BEGIN COMMAND PHASE'
        : `ADJOURN TO MAP • TURN ${String(view.turn)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SHAEF Morning Staff Meeting and Teleprinter Dispatches"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="absolute inset-0 z-50 bg-[#1F2326]/65 flex flex-col justify-end sm:justify-center p-2 overflow-x-hidden"
    >
      <div className="w-full max-w-full max-h-[92dvh] bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex flex-col overflow-hidden">
        {/* SHAEF Morning Meeting Header */}
        <header className="bg-[var(--ink-primary)] text-[#FAF7F0] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FiveStarRing className="w-6 h-6 shrink-0" />
            <div className="min-w-0 flex-1 leading-tight">
              <h2
                className="text-[13.5px] font-bold uppercase tracking-[0.05em] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                SHAEF MORNING MEETING • {formatDisplayDate(view.dateISO)}
              </h2>
              <div
                className="text-[9.5px] text-[#D8D3C6] uppercase truncate"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                TURN {view.turn}/{view.maxTurns} • {formatWeatherBadge(view.weather)} • STAFF AGENDA
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Morning Meeting"
            className="min-w-[44px] min-h-[44px] -my-1 -mr-1 flex items-center justify-center text-[#FAF7F0] text-lg font-bold cursor-pointer hover:text-[#D8D3C6] shrink-0"
          >
            ×
          </button>
        </header>

        {/* 6-Officer Portrait Seat Switcher */}
        <nav
          aria-label="SHAEF Staff Officer Seats"
          className="bg-[var(--bg-card)] border-b-[1.5px] border-[var(--ink-primary)] px-1.5 py-1.5 overflow-x-auto touch-pan-x shrink-0"
        >
          <div className="grid grid-cols-6 gap-1 min-w-[332px]">
            {digest.officers.map((officer) => {
              const isSelected = officer.seatId === activeSeat;
              const isVisited = visitedSeats.has(officer.seatId);
              return (
                <button
                  key={officer.seatId}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => selectSeat(officer.seatId)}
                  className={`relative min-h-[58px] px-1 py-1 rounded-[2px] border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--bg-paper)] border-[var(--accent-crimson)] shadow-[inset_0_-2px_0_var(--accent-crimson)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-hairline)] hover:bg-[var(--bg-paper)]'
                  }`}
                >
                  {/* Status Indicator Badge */}
                  {officer.status === 'URGENT' ? (
                    <span
                      aria-label="Urgent item"
                      className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-[var(--accent-crimson)] text-[#FAF7F0] text-[8.5px] font-bold flex items-center justify-center"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      !
                    </span>
                  ) : officer.status === 'ACTION' ? (
                    <span
                      aria-label="Action item"
                      className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--status-warn)] border border-[#FAF7F0]"
                    />
                  ) : isVisited ? (
                    <span
                      aria-label="Reviewed"
                      className="absolute top-0.5 right-0.5 text-[9px] font-bold text-[var(--status-good)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      ✓
                    </span>
                  ) : null}

                  <CommanderPortrait
                    portraitId={officer.portraitId}
                    alt={officer.officerName}
                    size={28}
                    className="shrink-0"
                  />
                  <span
                    className={`text-[8.5px] font-bold uppercase leading-none truncate max-w-full ${
                      isSelected ? 'text-[var(--accent-crimson)]' : 'text-[var(--ink-primary)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {officer.shortName}
                  </span>
                  <span
                    className="text-[7.5px] font-semibold uppercase leading-none text-[var(--ink-secondary)] truncate max-w-full"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {officer.roleShort}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Scrollable Active Officer Briefing Body */}
        <div className="overflow-y-auto overflow-x-hidden touch-pan-y overscroll-contain p-2.5 flex flex-col gap-3 flex-1">
          {/* Campaign Outcome Banner (if resolved) */}
          {view.outcome.status !== 'in_progress' && (
            <section
              aria-label="Campaign outcome"
              className={`p-2.5 border-[1.5px] rounded-[2px] ${outcomeBannerClasses(view.outcome.status)}`}
            >
              <div
                className="text-[10px] font-bold uppercase tracking-[0.08em] opacity-90"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                CAMPAIGN CONCLUDED • {view.outcome.status.replace(/_/g, ' ').toUpperCase()}
              </div>
              <p className="mt-1 text-[12px] leading-snug font-medium">{view.outcome.reason}</p>
            </section>
          )}

          {/* Cable Feedback Notice */}
          {feedback !== null && (
            <div
              role="status"
              className={`px-2.5 py-2 border-[1.5px] rounded-[2px] text-[11px] font-semibold ${
                feedback.tone === 'error'
                  ? 'border-[var(--accent-crimson)] bg-[var(--accent-crimson)]/10 text-[var(--accent-crimson)]'
                  : 'border-[var(--status-good)] bg-[var(--status-good)]/10 text-[var(--status-good)]'
              }`}
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {feedback.message}
            </div>
          )}

          {/* ============================================================== */}
          {/* SEAT 1: BEDELL SMITH (CHIEF OF STAFF — AGENDA, HEADLINES & CABLES) */}
          {/* ============================================================== */}
          {activeSeat === 'bedell_smith' && activeOfficer !== undefined && (
            <>
              {/* Priority Cables Requiring Reply FIRST */}
              {pendingDispatches.length > 0 && (
                <section
                  aria-label="Priority SHAEF Cables Requiring Reply"
                  className="flex flex-col gap-2"
                >
                  <h3
                    className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--accent-crimson)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    PRIORITY CABLES • DECISION REQUIRED ({pendingDispatches.length})
                  </h3>
                  {pendingDispatches.map((d) => renderDispatchCard(d))}
                </section>
              )}

              {/* Bedell Smith Overnight Headlines Card */}
              <section
                aria-label="Overnight Headlines"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <CommanderPortrait
                    portraitId="bedell_smith"
                    alt="Lt. Gen. Walter Bedell Smith"
                    size={48}
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-[9px] font-bold uppercase tracking-[0.06em] text-[var(--accent-navy)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      LT. GEN. BEDELL SMITH • CHIEF OF STAFF
                    </div>
                    <h3
                      className="mt-0.5 text-[14px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] leading-snug"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {activeOfficer.headline}
                    </h3>
                  </div>
                </div>

                {/* 3 Overnight Headlines (tappable to jump to officer) */}
                <ul className="flex flex-col gap-1.5">
                  {digest.overnightHeadlines.map((hl) => (
                    <li key={hl.id}>
                      <button
                        type="button"
                        onClick={() => selectSeat(hl.seatId)}
                        className={`w-full text-left px-2 py-1.5 border rounded-[2px] flex items-start justify-between gap-2 cursor-pointer hover:brightness-95 transition-all ${toneBorderBgClasses(hl.tone)}`}
                      >
                        <span className="text-[12px] leading-snug text-[var(--ink-primary)]">
                          {hl.text}
                        </span>
                        <span
                          className={`text-[9px] font-bold uppercase shrink-0 mt-0.5 ${toneTextClasses(hl.tone)}`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          BRIEF ▸
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>

                {/* 3-Chip Front Snapshot */}
                <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                  {activeOfficer.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] px-2 py-1.5"
                    >
                      <div
                        className="text-[8.5px] uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {m.label}
                      </div>
                      <div
                        className={`text-[11.5px] font-bold truncate ${toneTextClasses(m.tone)}`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Today's Staff Agenda Checklist */}
              <section
                aria-label="Today's SHAEF Staff Agenda"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3
                    className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    TODAY&apos;S STAFF AGENDA — TAP AN OFFICER TO BRIEF
                  </h3>
                </div>

                <div className="flex flex-col gap-1.5">
                  {digest.officers
                    .filter((o) => o.seatId !== 'bedell_smith')
                    .map((officer) => {
                      const isVisited = visitedSeats.has(officer.seatId);
                      return (
                        <button
                          key={officer.seatId}
                          type="button"
                          onClick={() => selectSeat(officer.seatId)}
                          className="min-h-[52px] w-full text-left bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] px-2 py-1.5 flex items-center gap-2 cursor-pointer hover:bg-[var(--bg-map-land)] transition-colors"
                        >
                          <CommanderPortrait
                            portraitId={officer.portraitId}
                            alt={officer.officerName}
                            size={36}
                            className="shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="text-[10.5px] font-bold uppercase text-[var(--ink-primary)]"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                {officer.shortName} • {officer.roleShort}
                              </span>
                              <span
                                className={`px-1 py-0.5 border rounded-[2px] text-[8px] font-bold uppercase leading-none ${agendaStatusClasses(officer.status)}`}
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                {officer.status}
                              </span>
                              {isVisited && (
                                <span
                                  className="text-[8.5px] font-bold uppercase text-[var(--status-good)]"
                                  style={{ fontFamily: 'var(--font-mono)' }}
                                >
                                  ✓ HEARD
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)] line-clamp-2">
                              {officer.agendaSummary}
                            </div>
                          </div>
                          <span
                            className="text-[11px] font-bold text-[var(--accent-navy)] shrink-0"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            ▸
                          </span>
                        </button>
                      );
                    })}
                </div>
              </section>

              {/* Qualitative SHAEF Command Climate (ZERO NUMERIC TRUST) */}
              {view.commandClimateCues.length > 0 && (
                <section
                  aria-label="SHAEF Command Climate"
                  className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-1.5"
                >
                  <h3
                    className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    SHAEF COMMAND CLIMATE
                  </h3>
                  <ul className="flex flex-col gap-1">
                    {view.commandClimateCues.map((cue, idx) => (
                      <li
                        key={idx}
                        className="pl-2 border-l-2 border-[var(--accent-navy)] text-[11.5px] leading-snug text-[var(--ink-primary)]"
                      >
                        {cue}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Collapsible Teleprinter Archive */}
              {archivedDispatches.length > 0 && (
                <section
                  aria-label="Teleprinter Cable Archive"
                  className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={archiveExpanded}
                    onClick={() => setArchiveExpanded((prev) => !prev)}
                    className="min-h-[44px] w-full px-2.5 py-2 bg-[var(--bg-paper)] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--bg-map-land)]"
                  >
                    <span
                      className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      TELEPRINTER ARCHIVE ({archivedDispatches.length})
                    </span>
                    <span
                      className="text-[10px] font-bold uppercase text-[var(--accent-navy)] shrink-0"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {archiveExpanded ? 'HIDE ▲' : 'SHOW ▼'}
                    </span>
                  </button>
                  {archiveExpanded && (
                    <div className="p-2 flex flex-col gap-2 border-t border-[var(--border-hairline)]">
                      {archivedDispatches.map((d) => renderDispatchCard(d))}
                    </div>
                  )}
                </section>
              )}

              {/* Collapsible Full Operations Battle Log */}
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
                    className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    FULL OPERATIONS LOG ({newestFirstLog.length})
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
            </>
          )}

          {/* ============================================================== */}
          {/* SEATS 2–6: INDIVIDUAL STAFF OFFICER REPORTS (READ-ONLY + JUMPS) */}
          {/* ============================================================== */}
          {activeSeat !== 'bedell_smith' && activeOfficer !== undefined && (
            <>
              {/* Officer Header & Narrative */}
              <section
                aria-label={`${activeOfficer.officerName} Report`}
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <CommanderPortrait
                    portraitId={activeOfficer.portraitId}
                    alt={activeOfficer.officerName}
                    size={52}
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {activeOfficer.roleFull}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 border rounded-[2px] text-[8px] font-bold uppercase leading-none ${agendaStatusClasses(activeOfficer.status)}`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {activeOfficer.status}
                      </span>
                    </div>
                    <div
                      className="text-[11px] font-bold uppercase text-[var(--ink-primary)] mt-0.5"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {activeOfficer.officerName}
                    </div>
                    <h3
                      className="mt-0.5 text-[14px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] leading-snug"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {activeOfficer.headline}
                    </h3>
                  </div>
                </div>

                <p className="text-[12.5px] leading-relaxed text-[var(--ink-primary)]">
                  {activeOfficer.narrative}
                </p>

                {/* 3 Domain Metric Chips */}
                <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                  {activeOfficer.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] px-2 py-1.5"
                    >
                      <div
                        className="text-[8.5px] uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {m.label}
                      </div>
                      <div
                        className={`text-[11.5px] font-bold truncate ${toneTextClasses(m.tone)}`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Domain Events Since Last Briefing */}
              <section
                aria-label="Recent Desk Activity"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-1.5"
              >
                <h4
                  className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  SINCE LAST BRIEFING
                </h4>
                {activeOfficer.events.length === 0 ? (
                  <p className="text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                    {activeOfficer.emptyEventsText}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {activeOfficer.events.map((evt) => (
                      <li
                        key={evt.id}
                        className="flex items-start gap-2 bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] px-2 py-1.5"
                      >
                        <span
                          className={`px-1.5 py-0.5 rounded-[2px] text-[8.5px] font-bold uppercase shrink-0 mt-0.5 ${categoryBadgeClasses(evt.category, evt.tone)}`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {evt.category}
                        </span>
                        <span className="text-[11.5px] leading-snug text-[var(--ink-primary)] break-words">
                          {evt.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Key Findings & Action Jump Buttons */}
              {activeOfficer.highlights.length > 0 && (
                <section
                  aria-label="Key Findings and Actions"
                  className="flex flex-col gap-2"
                >
                  <h4
                    className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    KEY FINDINGS &amp; RECOMMENDED ACTIONS
                  </h4>
                  {activeOfficer.highlights.map((hl) => (
                    <div
                      key={hl.id}
                      className={`border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-2 ${toneBorderBgClasses(hl.tone)}`}
                    >
                      <div>
                        <div
                          className={`text-[11px] font-bold uppercase leading-snug ${toneTextClasses(hl.tone)}`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          ▸ {hl.title}
                        </div>
                        <p className="mt-0.5 text-[12px] leading-snug text-[var(--ink-primary)]">
                          {hl.detail}
                        </p>
                      </div>
                      {(hl.mapJump !== undefined || hl.hqTab !== undefined) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {hl.mapJump !== undefined && onJumpToMap !== undefined && (
                            <button
                              type="button"
                              onClick={() => onJumpToMap(hl.mapJump!, activeSeat)}
                              className="min-h-[38px] px-2.5 py-1 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--accent-navy)] cursor-pointer hover:bg-[var(--bg-map-land)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              SHOW ON MAP: {hl.mapJump.label}
                            </button>
                          )}
                          {hl.hqTab !== undefined && onOpenHqTab !== undefined && (
                            <button
                              type="button"
                              onClick={() => onOpenHqTab(hl.hqTab!)}
                              className="min-h-[38px] px-2.5 py-1 bg-[var(--ink-primary)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:brightness-110"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {hl.hqLabel ?? 'OPEN HQ'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {/* Quick Thumb Navigation Between Agenda & Next Officer */}
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => selectSeat('bedell_smith')}
                  className="min-h-[44px] px-2.5 py-2 bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-bold uppercase text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ← BACK TO AGENDA
                </button>
                {nextOfficer !== undefined ? (
                  <button
                    type="button"
                    onClick={() => selectSeat(nextOfficer.seatId)}
                    className="min-h-[44px] px-2.5 py-2 bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-bold uppercase text-[var(--accent-navy)] cursor-pointer hover:bg-[var(--bg-map-land)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    NEXT: {nextOfficer.shortName} →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] px-2.5 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-bold uppercase cursor-pointer hover:brightness-110"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    ADJOURN MEETING ✓
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Pinned Bottom Footer CTA */}
        <footer className="p-2 bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] shrink-0 flex flex-col gap-1.5">
          {scheduledConferenceTitle != null && onOpenCommanderMeeting !== undefined && (
            <button
              type="button"
              onClick={() => onOpenCommanderMeeting('conference')}
              className="min-h-[46px] w-full px-3 py-2 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:brightness-110 transition-all truncate"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              ▸ CONVENING: {scheduledConferenceTitle} →
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] w-full px-3 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold uppercase tracking-[0.05em] cursor-pointer hover:brightness-110 transition-all"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {footerCtaLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}

// Option C Editorial Military Atlas — Army Group Commander Meetings Modal (V2 #6).
// Supports:
// 1. Joint Allied Commanders Conferences (Montgomery, Bradley, Patton, Devers) with
//    3-step flow: Set Today's Agenda (Pick 2 of 5) -> In-Character Debate & Directives ->
//    Conference Closing & Snubbed Urgent Objections.
// 2. Upgraded 1-on-1 Commander's Flight Sit-Downs (1/turn) with 2 directives:
//    "Back Their Offensive Push" vs. "Smooth Friction & Refit Units".
// Strictly zero numeric Trust meters/scores.

import { useMemo, useState } from 'react';
import type {
  CommanderAgendaTopicId,
  OrderPacket,
  PublicCampaignView,
} from '../engine/types.ts';
import {
  buildJointConferenceView,
  buildOneOnOneSitDownCards,
  type CommanderMoodLabel,
} from '../engine/commanderMeetings.ts';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import { FiveStarRing } from './UnitInsignia.tsx';

export type CommanderMeetingMode = 'conference' | 'one_on_one';

export interface CommanderMeetingModalProps {
  readonly view: PublicCampaignView;
  readonly initialMode?: CommanderMeetingMode;
  readonly onClose: () => void;
  readonly onDispatchOrder: (
    order: OrderPacket,
  ) => { readonly ok: boolean; readonly error?: string };
}

type ConferenceStep = 'agenda' | 'debate' | 'closing';

function moodBadgeClasses(mood: CommanderMoodLabel): string {
  switch (mood) {
    case 'CORDIAL':
      return 'bg-[var(--status-good)]/15 text-[var(--status-good)] border-[var(--status-good)]';
    case 'STEADY':
      return 'bg-[var(--bg-paper)] text-[var(--accent-navy)] border-[var(--accent-navy)]';
    case 'GUARDED':
      return 'bg-[var(--status-warn)]/15 text-[var(--status-warn)] border-[var(--status-warn)]';
    case 'FRICTION':
      return 'bg-[var(--accent-crimson)]/15 text-[var(--accent-crimson)] border-[var(--accent-crimson)]';
  }
}

export function CommanderMeetingModal({
  view,
  initialMode,
  onClose,
  onDispatchOrder,
}: CommanderMeetingModalProps) {
  const conference = useMemo(() => buildJointConferenceView(view), [view]);
  const oneOnOneCards = useMemo(() => buildOneOnOneSitDownCards(view), [view]);

  const [mode, setMode] = useState<CommanderMeetingMode>(() => {
    if (initialMode !== undefined) {
      if (initialMode === 'conference' && conference === null) return 'one_on_one';
      return initialMode;
    }
    return conference !== null ? 'conference' : 'one_on_one';
  });

  // Joint Conference local UI state
  const [step, setStep] = useState<ConferenceStep>('agenda');
  const [selectedTopics, setSelectedTopics] = useState<readonly CommanderAgendaTopicId[]>([]);
  const [debateIdx, setDebateIdx] = useState<number>(0);
  const [chosenDecisions, setChosenDecisions] = useState<
    readonly {
      readonly topicId: CommanderAgendaTopicId;
      readonly topicTitle: string;
      readonly optionId: string;
      readonly optionLabel: string;
    }[]
  >([]);
  const [snubbedQuotes, setSnubbedQuotes] = useState<readonly string[]>([]);
  const [feedback, setFeedback] = useState<{ readonly tone: 'ok' | 'error'; readonly text: string } | null>(
    null,
  );

  const toggleTopic = (topicId: CommanderAgendaTopicId) => {
    setSelectedTopics((prev) => {
      if (prev.includes(topicId)) {
        return prev.filter((id) => id !== topicId);
      }
      if (prev.length >= 2) {
        return [prev[1]!, topicId];
      }
      return [...prev, topicId];
    });
  };

  const handleCallToOrder = () => {
    if (selectedTopics.length !== 2) return;
    setDebateIdx(0);
    setChosenDecisions([]);
    setFeedback(null);
    setStep('debate');
  };

  const handleSelectOption = (optionId: string, optionLabel: string) => {
    if (conference === null) return;
    const topicId = selectedTopics[debateIdx];
    const topic = conference.topics.find((t) => t.id === topicId);
    if (topicId === undefined || topic === undefined) return;

    const updated = [
      ...chosenDecisions,
      { topicId, topicTitle: topic.title, optionId, optionLabel },
    ];
    setChosenDecisions(updated);

    if (debateIdx + 1 < selectedTopics.length) {
      setDebateIdx(debateIdx + 1);
      return;
    }

    // Both agenda topics decided — compute skipped URGENT topics and commit order
    const skippedUrgent = conference.topics.filter(
      (t) => t.urgent && !selectedTopics.includes(t.id),
    );
    const res = onDispatchOrder({
      type: 'RESOLVE_COMMANDER_CONFERENCE',
      side: 'allies',
      conferenceKey: conference.info.conferenceKey,
      decisions: updated.map((d) => ({ topicId: d.topicId, optionId: d.optionId })),
      skippedUrgentTopics: skippedUrgent.map((t) => t.id),
    });

    if (!res.ok) {
      setFeedback({
        tone: 'error',
        text: res.error ?? 'Unable to record conference directives.',
      });
      return;
    }

    setSnubbedQuotes(skippedUrgent.map((t) => t.snubbedQuote));
    setFeedback({
      tone: 'ok',
      text: 'SHAEF War Council directives recorded.',
    });
    setStep('closing');
  };

  const handleOneOnOneDirective = (
    commander: 'montgomery' | 'bradley' | 'patton' | 'devers',
    directive: 'push' | 'refit',
    commanderShortName: string,
    directiveLabel: string,
  ) => {
    const res = onDispatchOrder({
      type: 'COMMANDER_VISIT',
      side: 'allies',
      target: { kind: 'army_group', commander },
      directive,
    });
    if (!res.ok) {
      setFeedback({
        tone: 'error',
        text: res.error ?? "Unable to complete Commander's Flight sit-down.",
      });
      return;
    }
    setFeedback({
      tone: 'ok',
      text: `1-on-1 Sit-Down with ${commanderShortName} complete: ${directiveLabel}.`,
    });
  };

  const currentDebateTopic =
    conference !== null && step === 'debate'
      ? conference.topics.find((t) => t.id === selectedTopics[debateIdx])
      : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Allied Army Group Commanders War Council"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="absolute inset-0 z-50 bg-[#1F2326]/65 flex flex-col justify-end sm:justify-center p-2 overflow-x-hidden"
    >
      <div className="w-full max-w-full max-h-[92dvh] bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex flex-col overflow-hidden">
        {/* Header */}
        <header className="bg-[var(--ink-primary)] text-[#FAF7F0] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FiveStarRing className="w-6 h-6 shrink-0" />
            <div className="min-w-0 flex-1 leading-tight">
              <h2
                className="text-[13.5px] font-bold uppercase tracking-[0.05em] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {mode === 'conference' && conference !== null
                  ? conference.info.title
                  : "ARMY GROUP COMMANDERS • 1-ON-1 SIT-DOWN"}
              </h2>
              <div
                className="text-[9.5px] text-[#D8D3C6] uppercase truncate"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                SHAEF WAR COUNCIL • TURN {view.turn}/{view.maxTurns} • COMMANDERS
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Commanders Meeting"
            className="min-w-[44px] min-h-[44px] -my-1 -mr-1 flex items-center justify-center text-[#FAF7F0] text-lg font-bold cursor-pointer hover:text-[#D8D3C6] shrink-0"
          >
            ×
          </button>
        </header>

        {/* Mode Switcher (Joint War Council vs. 1-on-1 Sit-Down) */}
        <div className="bg-[var(--bg-card)] border-b-[1.5px] border-[var(--ink-primary)] grid grid-cols-2 shrink-0">
          <button
            type="button"
            disabled={conference === null && step !== 'closing'}
            onClick={() => {
              setMode('conference');
              setFeedback(null);
            }}
            className={`min-h-[44px] px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.04em] border-r border-[var(--border-hairline)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              mode === 'conference'
                ? 'bg-[var(--bg-paper)] text-[var(--accent-crimson)] shadow-[inset_0_-2px_0_var(--accent-crimson)]'
                : 'text-[var(--ink-primary)] hover:bg-[var(--bg-paper)]'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {conference !== null ? 'JOINT CONFERENCE (!)' : step === 'closing' ? 'CONFERENCE SUMMARY' : 'NO JOINT COUNCIL'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('one_on_one');
              setFeedback(null);
            }}
            className={`min-h-[44px] px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.04em] cursor-pointer ${
              mode === 'one_on_one'
                ? 'bg-[var(--bg-paper)] text-[var(--accent-crimson)] shadow-[inset_0_-2px_0_var(--accent-crimson)]'
                : 'text-[var(--ink-primary)] hover:bg-[var(--bg-paper)]'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            1-ON-1 SIT-DOWN ({view.commanderVisitUsedThisTurn ? '0/1' : '1/1'})
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto overflow-x-hidden touch-pan-y overscroll-contain p-2.5 flex flex-col gap-3 flex-1">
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
              {feedback.text}
            </div>
          )}

          {/* ============================================================== */}
          {/* MODE A: JOINT ALLIED COMMANDERS CONFERENCE                     */}
          {/* ============================================================== */}
          {mode === 'conference' && (conference !== null || step === 'closing') && (
            <>
              {/* Attendees Strip (when conference is active) */}
              {conference !== null && (
                <section
                  aria-label="Commanders Attending"
                  className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-2"
                >
                  <p className="text-[11.5px] leading-snug text-[var(--ink-primary)]">
                    {conference.info.subtitle}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {conference.attendees.map((att) => (
                      <div
                        key={att.key}
                        className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-1.5 flex flex-col items-center text-center gap-1"
                      >
                        <CommanderPortrait
                          portraitId={att.portraitId}
                          alt={att.name}
                          size={38}
                          className="shrink-0"
                        />
                        <div
                          className="text-[9.5px] font-bold uppercase text-[var(--ink-primary)] leading-none"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {att.shortName}
                        </div>
                        <span
                          className={`px-1 py-0.5 border rounded-[2px] text-[7.5px] font-bold uppercase leading-none ${moodBadgeClasses(att.mood)}`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {att.mood}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* STEP 1: SET TODAY'S AGENDA (PICK 2 OF 5) */}
              {step === 'agenda' && conference !== null && (
                <section aria-label="Set Conference Agenda" className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-[var(--ink-primary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      STEP 1: PICK 2 AGENDA TOPICS ({selectedTopics.length}/2)
                    </h3>
                    <span
                      className="text-[9px] font-semibold uppercase text-[var(--ink-secondary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      UNPICKED URGENT ITEMS SIMMER
                    </span>
                  </div>

                  {conference.topics.map((topic) => {
                    const isPicked = selectedTopics.includes(topic.id);
                    const pickOrder = selectedTopics.indexOf(topic.id) + 1;
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        aria-pressed={isPicked}
                        onClick={() => toggleTopic(topic.id)}
                        className={`w-full text-left p-2.5 border-[1.5px] rounded-[2px] cursor-pointer transition-colors flex flex-col gap-1 ${
                          isPicked
                            ? 'bg-[var(--accent-navy)]/10 border-[var(--accent-navy)]'
                            : topic.urgent
                              ? 'bg-[var(--bg-card)] border-[var(--accent-crimson)] hover:bg-[var(--bg-paper)]'
                              : 'bg-[var(--bg-card)] border-[var(--ink-primary)] hover:bg-[var(--bg-paper)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="px-1.5 py-0.5 bg-[var(--ink-primary)] text-[#FAF7F0] rounded-[2px] text-[8.5px] font-bold uppercase"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {topic.shortTag}
                            </span>
                            {topic.urgent && (
                              <span
                                className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] rounded-[2px] text-[8.5px] font-bold uppercase"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                URGENT
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-1.5 py-0.5 border rounded-[2px] text-[9px] font-bold uppercase shrink-0 ${
                              isPicked
                                ? 'bg-[var(--accent-navy)] text-[#FAF7F0] border-[var(--ink-primary)]'
                                : 'bg-[var(--bg-paper)] text-[var(--ink-secondary)] border-[var(--border-hairline)]'
                            }`}
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {isPicked ? `AGENDA #${String(pickOrder)} ✓` : 'SELECT'}
                          </span>
                        </div>
                        <div
                          className="text-[13px] font-bold uppercase text-[var(--ink-primary)] leading-snug"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {topic.title}
                        </div>
                        <p className="text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                          {topic.summary}
                        </p>
                        {topic.urgentReason !== undefined && (
                          <div
                            className="text-[9.5px] font-bold uppercase text-[var(--accent-crimson)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            ▲ {topic.urgentReason}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </section>
              )}

              {/* STEP 2: DEBATE & DECIDE PICKED AGENDA ITEM */}
              {step === 'debate' && currentDebateTopic !== undefined && (
                <section aria-label="Conference Debate" className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[10px] font-bold uppercase tracking-[0.05em] text-[var(--accent-crimson)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      AGENDA ITEM {debateIdx + 1} OF {selectedTopics.length} •{' '}
                      {currentDebateTopic.shortTag}
                    </span>
                  </div>

                  <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2.5">
                    <h3
                      className="text-[15px] font-bold uppercase text-[var(--ink-primary)] leading-snug"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {currentDebateTopic.title}
                    </h3>

                    {/* Commander Clash Quotes */}
                    <div className="flex flex-col gap-2">
                      {currentDebateTopic.dialogue.map((line, idx) => (
                        <div
                          key={idx}
                          className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-2 flex items-start gap-2"
                        >
                          <CommanderPortrait
                            portraitId={line.portraitId}
                            alt={line.speakerName}
                            size={44}
                            className="shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {line.speakerName}
                            </div>
                            <p className="mt-0.5 text-[12px] italic leading-snug text-[var(--ink-primary)]">
                              “{line.quote}”
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Eisenhower Directive Choices */}
                    <div className="flex flex-col gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
                      <div
                        className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        YOUR SHAEF DIRECTIVE:
                      </div>
                      {currentDebateTopic.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectOption(opt.id, opt.label)}
                          className="min-h-[48px] w-full px-2.5 py-2 text-left bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] cursor-pointer hover:bg-[var(--bg-map-land)] transition-colors"
                        >
                          <div
                            className="text-[11px] font-bold uppercase tracking-[0.03em] text-[var(--accent-crimson)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            ▸ {opt.label}
                          </div>
                          <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                            {opt.effectSummary}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {/* STEP 3: CONFERENCE CLOSING & SNUBBED OBJECTIONS */}
              {step === 'closing' && (
                <section
                  aria-label="Conference Adjourned Summary"
                  className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2.5"
                >
                  <div
                    className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-[var(--status-good)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    ✓ WAR COUNCIL DIRECTIVES ISSUED
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {chosenDecisions.map((d) => (
                      <li
                        key={d.topicId}
                        className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] px-2.5 py-2"
                      >
                        <div
                          className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {d.topicTitle}
                        </div>
                        <div className="text-[12px] font-semibold text-[var(--ink-primary)]">
                          ▸ {d.optionLabel}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {snubbedQuotes.length > 0 && (
                    <div className="border-t border-[var(--border-hairline)] pt-2 flex flex-col gap-1.5">
                      <div
                        className="text-[9.5px] font-bold uppercase text-[var(--accent-crimson)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        UNRESOLVED AGENDA PUSHBACK:
                      </div>
                      {snubbedQuotes.map((quote, idx) => (
                        <p
                          key={idx}
                          className="pl-2 border-l-2 border-[var(--accent-crimson)] text-[11.5px] italic text-[var(--ink-primary)]"
                        >
                          {quote}
                        </p>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* ============================================================== */}
          {/* MODE B: 1-ON-1 COMMANDER'S FLIGHT SIT-DOWN (1/TURN)            */}
          {/* ============================================================== */}
          {mode === 'one_on_one' && (
            <section aria-label="1-on-1 Commander Sit-Downs" className="flex flex-col gap-2">
              <div className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-[2px] p-2 text-[11.5px] leading-snug text-[var(--ink-primary)]">
                Fly to meet one Army Group commander in person (<strong>1 visit per turn</strong>).
                Choose whether to back their offensive push or smooth coalition friction and refit their units.
              </div>

              {oneOnOneCards.map((card) => (
                <article
                  key={card.commander}
                  className={`bg-[var(--bg-card)] border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-2 ${
                    card.available
                      ? 'border-[var(--ink-primary)]'
                      : 'border-[var(--border-hairline)] opacity-65'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CommanderPortrait
                      portraitId={card.portraitId}
                      alt={card.name}
                      size={48}
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {card.commandTitle}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 border rounded-[2px] text-[8px] font-bold uppercase leading-none ${moodBadgeClasses(card.mood)}`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {card.mood}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 text-[13px] font-bold uppercase text-[var(--ink-primary)] leading-snug"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {card.name}
                      </div>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                        {card.topConcern}
                      </p>
                    </div>
                  </div>

                  {card.available && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
                      {card.directives.map((dir) => (
                        <button
                          key={dir.directive}
                          type="button"
                          disabled={
                            view.commanderVisitUsedThisTurn ||
                            view.outcome.status !== 'in_progress'
                          }
                          onClick={() =>
                            handleOneOnOneDirective(
                              card.commander,
                              dir.directive,
                              card.shortName,
                              dir.label,
                            )
                          }
                          className="min-h-[48px] px-2.5 py-1.5 text-left bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                        >
                          <div
                            className="text-[10.5px] font-bold uppercase text-[var(--accent-crimson)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            ▸ {dir.label}
                          </div>
                          <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--ink-secondary)]">
                            {dir.effectSummary}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </section>
          )}
        </div>

        {/* Pinned Bottom Footer CTA */}
        <footer className="p-2 bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] shrink-0">
          {mode === 'conference' && step === 'agenda' && conference !== null ? (
            <button
              type="button"
              disabled={selectedTopics.length !== 2}
              onClick={handleCallToOrder}
              className="min-h-[48px] w-full px-3 py-2 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold uppercase tracking-[0.05em] cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed transition-all"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {selectedTopics.length === 2
                ? 'CALL CONFERENCE TO ORDER (2/2)'
                : `PICK ${String(2 - selectedTopics.length)} MORE AGENDA TOPIC${2 - selectedTopics.length === 1 ? '' : 'S'}`}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] w-full px-3 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold uppercase tracking-[0.05em] cursor-pointer hover:brightness-110 transition-all"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {step === 'closing' ? 'ADJOURN TO MAP' : 'RETURN TO MAP'}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

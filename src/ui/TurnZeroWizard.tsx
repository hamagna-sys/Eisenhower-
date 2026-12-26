// Turn 0 Setup Wizard — Option C Editorial Military Atlas.
// 3-step SHAEF onboarding (1. General Staff -> 2. Overlord Launch Order -> 3. Review & Launch)
// with Resume Saved Campaign card and collapsible JSON save import.
// Strictly ZERO numeric Trust meters, gauges, progress bars, or raw Trust scores.

import { useRef, useState } from 'react';
import { HISTORICAL_DEFAULT_STAFF } from '../engine/types.ts';
import type {
  LandingSite,
  LaunchDate,
  OverlordPlan,
  StaffOfficerDef,
  StaffSelection,
  StaffSlotKey,
} from '../engine/types.ts';
import type { TurnZeroConfig } from '../engine/turnLoop.ts';
import {
  STAFF_SLOTS,
  getStaffOfficer,
  getStaffOptionsForSlot,
  isValidStaffSelection,
} from '../data/staffRoster.ts';
import { FiveStarRing } from './UnitInsignia.tsx';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import type { SavedCampaignSummary } from './saveStorage.ts';

export interface TurnZeroWizardProps {
  readonly savedSummary: SavedCampaignSummary | null;
  readonly onLaunchCampaign: (config: TurnZeroConfig) => void;
  readonly onContinueSaved: () => void;
  readonly onImportSaveJson: (json: string) => { readonly ok: boolean; readonly error?: string };
}

type WizardStep = 1 | 2 | 3;

const DEFAULT_SEED = 19440606 as const;
const DEFAULT_SEED_TEXT = '19440606' as const;

const SEED_PRESETS: readonly { readonly value: string; readonly label: string }[] = [
  { value: '19440606', label: 'D-DAY' },
  { value: '19440619', label: 'JUN 19' },
  { value: '19440815', label: 'DRAGOON' },
] as const;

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

interface StaffSlotHeader {
  readonly code: string;
  readonly title: string;
}

const STAFF_SLOT_HEADERS: Readonly<Record<StaffSlotKey, StaffSlotHeader>> = {
  cos: { code: 'CoS', title: 'Chief of Staff' },
  g1_personnel: { code: 'G-1', title: 'Personnel' },
  g2_intel: { code: 'G-2', title: 'Intelligence' },
  g3_ops: { code: 'G-3', title: 'Operations' },
  g4_logistics: { code: 'G-4', title: 'Logistics' },
  g5_civilAffairs: { code: 'G-5', title: 'Civil Affairs' },
} as const;

interface LandingSiteCardSpec {
  readonly id: LandingSite;
  readonly name: string;
  readonly tag: string;
  readonly tagTone: 'historical' | 'warn' | 'navy';
  readonly chips: readonly string[];
  readonly advantage: string;
  readonly tradeoff: string;
  readonly beachheadSummary: string;
}

const LANDING_SITE_SPECS: readonly LandingSiteCardSpec[] = [
  {
    id: 'normandy',
    name: 'Normandy',
    tag: 'HISTORICAL',
    tagTone: 'historical',
    chips: ['PORT CAP 20', 'CHERBOURG (25) NEARBY'],
    advantage: 'Balanced Mulberry beachhead (20 port cap), Cherbourg deep port nearby, standard OB West alert.',
    tradeoff: 'Dense Normandy bocage hedgerows slow early armored breakouts.',
    beachheadSummary: 'Caen / Bayeux (8,12)-(9,13) • Mulberry 20',
  },
  {
    id: 'pas_de_calais',
    name: 'Pas-de-Calais',
    tag: 'HIGH RISK',
    tagTone: 'warn',
    chips: ['PORT CAP 15', 'SHORTEST TO RUHR'],
    advantage: 'Shortest overland axis to Antwerp, Brussels, and the Ruhr industrial heartland.',
    tradeoff: 'Heavy coastal fortress (-15% initial division strength) & II SS Panzer Corps adjacent.',
    beachheadSummary: 'Calais / Boulogne (13,8)-(14,8) • Beaches 15',
  },
  {
    id: 'brittany',
    name: 'Brittany',
    tag: 'CAUTIOUS',
    tagTone: 'navy',
    chips: ['DEEP PORTS 35', '+20% EARLY FUEL'],
    advantage: '+20% early fuel & rapid Brest / Quiberon deep ports against light initial defense.',
    tradeoff: 'Long overland march to the Rhine; Washington grows impatient with the southern detour.',
    beachheadSummary: 'Quiberon / Brest (3,18)-(4,19) • Deep Ports 35',
  },
  {
    id: 'flanders',
    name: 'Flanders Coast',
    tag: 'BOLD',
    tagTone: 'warn',
    chips: ['PORT CAP 15', 'NEAR ANTWERP'],
    advantage: 'Immediate beachhead beside the Scheldt estuary and Antwerp deep-water super-port.',
    tradeoff: '-50% Allied Air Wings during Turns 1–2; flooded polder terrain impedes advance.',
    beachheadSummary: 'Ostend / Zeebrugge (16,7)-(17,7) • Polder Coast 15',
  },
] as const;

interface LaunchDateCardSpec {
  readonly id: LaunchDate;
  readonly heading: string;
  readonly maxTurns: 46 | 48;
  readonly tag: string;
  readonly advantage: string;
  readonly tradeoff: string;
}

const LAUNCH_DATE_SPECS: readonly LaunchDateCardSpec[] = [
  {
    id: '1944-06-06',
    heading: 'JUN 6, 1944 — 48 Turns',
    maxTurns: 48,
    tag: 'HISTORICAL',
    advantage: 'OB West Panzer reserves caught by surprise Turn 1; Washington backs the bold schedule.',
    tradeoff: 'Overcast Turn 1 (30% Air Wings) & +10 initial beachhead fatigue.',
  },
  {
    id: '1944-06-19',
    heading: 'JUN 19, 1944 — 46 Turns',
    maxTurns: 46,
    tag: 'DELAYED',
    advantage: 'Clear skies Turn 1 (100% Air Wings) & rested divisions (0 beach fatigue).',
    tradeoff: 'Two fewer campaign weeks; OB West gains +15% readiness and Washington questions the delay.',
  },
] as const;

function formatDisplayDate(dateISO: string): string {
  const parts = dateISO.split('-');
  const year = parts[0] ?? '1944';
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1] ?? '6') - 1));
  const day = parts[2] ?? '06';
  const month = MONTH_ABBR[monthIdx] ?? 'JUN';
  return `${month} ${day}, ${year}`;
}

function formatLandingSiteLabel(site: LandingSite): string {
  const spec = LANDING_SITE_SPECS.find((s) => s.id === site);
  return spec?.name ?? site.toUpperCase();
}

function isHistoricalStaff(staff: StaffSelection): boolean {
  return STAFF_SLOTS.every((slot) => staff[slot] === HISTORICAL_DEFAULT_STAFF[slot]);
}

function applyStaffChoice(prev: StaffSelection, officer: StaffOfficerDef): StaffSelection {
  switch (officer.slot) {
    case 'cos':
      return { ...prev, cos: officer.id as StaffSelection['cos'] };
    case 'g1_personnel':
      return { ...prev, g1_personnel: officer.id as StaffSelection['g1_personnel'] };
    case 'g2_intel':
      return { ...prev, g2_intel: officer.id as StaffSelection['g2_intel'] };
    case 'g3_ops':
      return { ...prev, g3_ops: officer.id as StaffSelection['g3_ops'] };
    case 'g4_logistics':
      return { ...prev, g4_logistics: officer.id as StaffSelection['g4_logistics'] };
    case 'g5_civilAffairs':
      return { ...prev, g5_civilAffairs: officer.id as StaffSelection['g5_civilAffairs'] };
  }
}

function resolveSeedInput(raw: string): number | string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return DEFAULT_SEED;
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 0xffffffff) {
      return parsed;
    }
  }
  return trimmed;
}

export function TurnZeroWizard({
  savedSummary,
  onLaunchCampaign,
  onContinueSaved,
  onImportSaveJson,
}: TurnZeroWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [staff, setStaff] = useState<StaffSelection>(() => ({ ...HISTORICAL_DEFAULT_STAFF }));
  const [overlordPlan, setOverlordPlan] = useState<OverlordPlan>({
    landingSite: 'normandy',
    commitDragoon: true,
    launchDate: '1944-06-06',
  });
  const [seedText, setSeedText] = useState<string>(DEFAULT_SEED_TEXT);

  // Collapsible Save JSON Import state
  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [importText, setImportText] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  const goToStep = (next: WizardStep) => {
    setStep(next);
    if (scrollBodyRef.current !== null) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleApplyHistoricalStaff = () => {
    setStaff({ ...HISTORICAL_DEFAULT_STAFF });
  };

  const handleSelectOfficer = (officer: StaffOfficerDef) => {
    setStaff((prev) => applyStaffChoice(prev, officer));
  };

  const handleImportSubmit = () => {
    const trimmed = importText.trim();
    if (trimmed.length === 0) {
      setImportError('Paste an exported Eisenhower! JSON save string before loading.');
      return;
    }
    const res = onImportSaveJson(trimmed);
    if (!res.ok) {
      setImportError(res.error ?? 'Unable to import save JSON. Check formatting and integrity.');
      return;
    }
    setImportError(null);
    setImportText('');
    setImportOpen(false);
  };

  const handleLaunch = () => {
    const finalStaff: StaffSelection = isValidStaffSelection(staff)
      ? { ...staff }
      : { ...HISTORICAL_DEFAULT_STAFF };
    const config: TurnZeroConfig = {
      overlordPlan: { ...overlordPlan },
      staff: finalStaff,
      seed: resolveSeedInput(seedText),
    };
    onLaunchCampaign(config);
  };

  const historicalActive = isHistoricalStaff(staff);
  const selectedSiteSpec =
    LANDING_SITE_SPECS.find((s) => s.id === overlordPlan.landingSite) ??
    ({
      id: 'normandy',
      name: 'Normandy',
      tag: 'HISTORICAL',
      tagTone: 'historical',
      chips: ['PORT CAP 20', 'CHERBOURG (25) NEARBY'],
      advantage:
        'Balanced Mulberry beachhead (20 port cap), Cherbourg deep port nearby, standard OB West alert.',
      tradeoff: 'Dense Normandy bocage hedgerows slow early armored breakouts.',
      beachheadSummary: 'Caen / Bayeux (8,12)-(9,13) • Mulberry 20',
    } satisfies LandingSiteCardSpec);
  const selectedDateSpec =
    LAUNCH_DATE_SPECS.find((d) => d.id === overlordPlan.launchDate) ??
    ({
      id: '1944-06-06',
      heading: 'JUN 6, 1944 — 48 Turns',
      maxTurns: 48,
      tag: 'HISTORICAL',
      advantage:
        'OB West Panzer reserves caught by surprise Turn 1; Washington backs the bold schedule.',
      tradeoff: 'Overcast Turn 1 (30% Air Wings) & +10 initial beachhead fatigue.',
    } satisfies LaunchDateCardSpec);
  const resolvedSeedDisplay = String(resolveSeedInput(seedText));

  return (
    <div className="h-dvh w-full bg-[var(--bg-map-land)] flex justify-center overflow-hidden">
      <div className="w-full max-w-[430px] h-full bg-[var(--bg-paper)] sm:border-x-[1.5px] sm:border-[var(--ink-primary)] flex flex-col overflow-hidden">
        {/* Top Editorial Masthead */}
        <header className="shrink-0 bg-[var(--bg-paper)] border-b-[1.5px] border-[var(--ink-primary)] px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FiveStarRing className="w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 shrink-0" />
              <div className="min-w-0 leading-none">
                <h1
                  className="text-[20px] min-[360px]:text-[22px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)] truncate"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  EISENHOWER!
                </h1>
                <p
                  className="mt-0.5 text-[9.5px] min-[360px]:text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)] truncate"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  SHAEF • OPERATION OVERLORD
                </p>
              </div>
            </div>

            <div
              className="shrink-0 px-1.5 py-1 bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9px] font-bold uppercase tracking-[0.05em] text-[var(--accent-crimson)]"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              TURN 0
            </div>
          </div>
        </header>

        {/* 3-Step Navigation Strip */}
        <nav
          aria-label="Turn 0 Setup Steps"
          className="shrink-0 grid grid-cols-3 bg-[var(--bg-paper)] border-b-[1.5px] border-[var(--ink-primary)]"
        >
          {(
            [
              { num: 1 as const, label: '1. STAFF' },
              { num: 2 as const, label: '2. OVERLORD' },
              { num: 3 as const, label: '3. LAUNCH' },
            ] as const
          ).map((item, idx) => {
            const active = step === item.num;
            const completed = step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => goToStep(item.num)}
                aria-current={active ? 'step' : undefined}
                className={`min-h-[44px] min-w-[44px] px-1 flex items-center justify-center gap-1 text-[11px] min-[360px]:text-[12px] font-bold uppercase tracking-[0.04em] cursor-pointer transition-colors ${
                  idx < 2 ? 'border-r border-[var(--border-hairline)]' : ''
                } ${
                  active
                    ? 'bg-[var(--bg-card)] text-[var(--ink-primary)] border-b-[3px] border-b-[var(--accent-crimson)]'
                    : completed
                      ? 'bg-[var(--bg-paper)] text-[var(--accent-navy)] hover:bg-[var(--bg-card)]'
                      : 'bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Step Content */}
        <main
          ref={scrollBodyRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-2.5 py-2.5 flex flex-col gap-3"
        >
          {/* Resume Saved Campaign & Collapsible JSON Import (Always visible on Step 1) */}
          {step === 1 && (
            <section aria-label="Saved Campaign Resume and Import" className="flex flex-col gap-2">
              {savedSummary !== null && (
                <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-navy)] rounded-[2px] p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--accent-navy)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      ACTIVE CAMPAIGN ON FILE
                    </span>
                    <span
                      className="px-1.5 py-0.5 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--ink-primary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {formatLandingSiteLabel(savedSummary.landingSite)}
                    </span>
                  </div>

                  <div
                    className="text-[10.5px] text-[var(--ink-secondary)] flex flex-wrap items-center gap-x-2 gap-y-0.5"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    <span>
                      TURN {savedSummary.turn}/{savedSummary.maxTurns}
                    </span>
                    <span>•</span>
                    <span>{formatDisplayDate(savedSummary.dateISO)}</span>
                    <span>•</span>
                    <span className="font-bold text-[var(--ink-primary)]">
                      VP {savedSummary.vp}/100
                    </span>
                    <span>•</span>
                    <span>{savedSummary.commitDragoon ? 'DRAGOON' : 'NORTH FOCUS'}</span>
                  </div>

                  <button
                    type="button"
                    onClick={onContinueSaved}
                    className="w-full min-h-[44px] px-3 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] min-[360px]:text-[13px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:opacity-95 transition-opacity"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    CONTINUE TURN {savedSummary.turn} • {formatDisplayDate(savedSummary.dateISO)} •{' '}
                    {savedSummary.vp} VP
                  </button>
                </div>
              )}

              {/* Collapsible Import Save JSON Panel */}
              <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setImportOpen((prev) => !prev);
                    setImportError(null);
                  }}
                  aria-expanded={importOpen}
                  className="w-full min-h-[44px] px-2.5 py-2 flex items-center justify-between gap-2 text-left bg-[var(--bg-paper)] hover:bg-[var(--bg-card)] cursor-pointer transition-colors"
                >
                  <span
                    className="text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    IMPORT SAVE JSON
                  </span>
                  <span
                    className="text-[10.5px] font-bold uppercase text-[var(--accent-navy)] shrink-0"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {importOpen ? 'HIDE ▲' : 'OPEN ▼'}
                  </span>
                </button>

                {importOpen && (
                  <div className="p-2.5 border-t border-[var(--border-hairline)] flex flex-col gap-2 bg-[var(--bg-card)]">
                    <label
                      htmlFor="turn0-import-json"
                      className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--ink-secondary)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      PASTE EXPORTED EISENHOWER! SAVE PAYLOAD
                    </label>
                    <textarea
                      id="turn0-import-json"
                      value={importText}
                      onChange={(e) => {
                        setImportText(e.target.value);
                        if (importError !== null) {
                          setImportError(null);
                        }
                      }}
                      rows={3}
                      placeholder='{"schemaVersion":1,"state":{...},"stateHash":"..."}'
                      className="w-full min-h-[80px] p-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-navy)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    />
                    {importError !== null && (
                      <div
                        role="alert"
                        className="px-2 py-1.5 bg-[var(--accent-crimson)]/10 border border-[var(--accent-crimson)] rounded-[2px] text-[11px] font-medium text-[var(--accent-crimson)] break-words"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {importError}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleImportSubmit}
                        className="flex-1 min-h-[44px] px-3 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:opacity-95"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        LOAD SAVE JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImportText('');
                          setImportError(null);
                        }}
                        className="min-h-[44px] min-w-[44px] px-3 py-2 bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] font-bold uppercase cursor-pointer hover:bg-[var(--bg-map-land)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        CLEAR
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* STEP 1: SHAEF General Staff Selection */}
          {step === 1 && (
            <section aria-label="Step 1: SHAEF General Staff" className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-2 border-b-[1.5px] border-[var(--ink-primary)] pb-1">
                <h2
                  className="text-[15px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  SHAEF GENERAL STAFF (6 SLOTS)
                </h2>
                <span
                  className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)] shrink-0"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {historicalActive ? 'HISTORICAL' : 'CUSTOMIZED'}
                </span>
              </div>

              <p className="text-[12px] leading-snug text-[var(--ink-secondary)]">
                Select one officer per staff section. Every appointment carries a concrete
                operational advantage and a real strategic trade-off.
              </p>

              {/* Prominent 1-Tap Historical Default Button */}
              <button
                type="button"
                onClick={handleApplyHistoricalStaff}
                className={`w-full min-h-[48px] px-3 py-2 border-[1.5px] rounded-[2px] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                  historicalActive
                    ? 'bg-[var(--accent-navy)] text-[#FAF7F0] border-[var(--ink-primary)]'
                    : 'bg-[var(--bg-card)] text-[var(--ink-primary)] border-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                }`}
              >
                <div className="min-w-0">
                  <div
                    className="text-[13px] font-bold uppercase tracking-[0.04em]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    1-TAP HISTORICAL DEFAULT
                  </div>
                  <div
                    className={`text-[10px] leading-tight mt-0.5 ${
                      historicalActive ? 'text-[#FAF7F0]/85' : 'text-[var(--ink-secondary)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    Bedell Smith • Balanced Pool • Strong • Bull • Lee • Grasett
                  </div>
                </div>
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-[2px] border text-[9.5px] font-bold uppercase ${
                    historicalActive
                      ? 'bg-[#FAF7F0] text-[var(--accent-navy)] border-[#FAF7F0]'
                      : 'bg-[var(--bg-paper)] text-[var(--accent-navy)] border-[var(--accent-navy)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {historicalActive ? 'ACTIVE' : 'APPLY'}
                </span>
              </button>

              {/* 6 Staff Slots */}
              <div className="flex flex-col gap-2.5">
                {STAFF_SLOTS.map((slotKey) => {
                  const header = STAFF_SLOT_HEADERS[slotKey];
                  const options = getStaffOptionsForSlot(slotKey);
                  const chosenId = staff[slotKey];

                  return (
                    <div
                      key={slotKey}
                      className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden"
                    >
                      <div className="px-2.5 py-1.5 bg-[var(--ink-primary)] text-[#FAF7F0] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] rounded-[2px] text-[9.5px] font-bold uppercase shrink-0"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {header.code}
                          </span>
                          <span
                            className="text-[12.5px] font-bold uppercase tracking-[0.04em] truncate"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {header.title}
                          </span>
                        </div>
                        <span
                          className="text-[9.5px] uppercase text-[#FAF7F0]/80 shrink-0"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          OPT {options.find((o) => o.id === chosenId)?.option ?? 'A'}
                        </span>
                      </div>

                      <div className="p-2 flex flex-col gap-2">
                        {options.map((officer) => {
                          const selected = chosenId === officer.id;
                          return (
                            <button
                              key={officer.id}
                              type="button"
                              onClick={() => handleSelectOfficer(officer)}
                              aria-pressed={selected}
                              className={`w-full min-h-[44px] p-2 rounded-[2px] text-left cursor-pointer transition-colors flex items-start gap-2.5 ${
                                selected
                                  ? 'bg-[var(--bg-paper)] border-[1.5px] border-[var(--accent-navy)] border-l-[4px] border-l-[var(--accent-navy)]'
                                  : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] hover:border-[var(--ink-primary)]'
                              }`}
                            >
                              <CommanderPortrait
                                portraitId={officer.portraitId}
                                alt={officer.name}
                                size={44}
                                className="shrink-0 mt-0.5"
                              />
                              <div className="min-w-0 flex-1 flex flex-col gap-1">
                                <div className="flex items-center flex-wrap gap-1">
                                  <span
                                    className="text-[9.5px] font-bold uppercase px-1 py-0.5 bg-[var(--bg-map-land)] border border-[var(--ink-primary)] rounded-[2px] text-[var(--ink-primary)]"
                                    style={{ fontFamily: 'var(--font-mono)' }}
                                  >
                                    OPT {officer.option}
                                  </span>
                                  {officer.historicalDefault && (
                                    <span
                                      className="text-[9px] font-bold uppercase px-1 py-0.5 bg-[var(--bg-card)] border border-[var(--accent-navy)] rounded-[2px] text-[var(--accent-navy)]"
                                      style={{ fontFamily: 'var(--font-mono)' }}
                                    >
                                      HISTORICAL
                                    </span>
                                  )}
                                  {selected && (
                                    <span
                                      className="ml-auto text-[9px] font-bold uppercase px-1.5 py-0.5 bg-[var(--accent-navy)] text-[#FAF7F0] rounded-[2px]"
                                      style={{ fontFamily: 'var(--font-mono)' }}
                                    >
                                      SELECTED
                                    </span>
                                  )}
                                </div>

                                <div className="leading-tight">
                                  <div
                                    className="text-[13.5px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] break-words"
                                    style={{ fontFamily: 'var(--font-display)' }}
                                  >
                                    {officer.name}
                                  </div>
                                  <div
                                    className="text-[10px] text-[var(--ink-secondary)]"
                                    style={{ fontFamily: 'var(--font-mono)' }}
                                  >
                                    {officer.roleTitle}
                                  </div>
                                </div>

                                <div className="flex flex-col gap-0.5 text-[11.5px] leading-snug">
                                  <p className="text-[var(--status-good)] font-medium break-words">
                                    <span className="font-bold mr-1">+</span>
                                    {officer.buffSummary}
                                  </p>
                                  <p className="text-[var(--accent-crimson)] font-medium break-words">
                                    <span className="font-bold mr-1">−</span>
                                    {officer.nerfSummary}
                                  </p>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* STEP 2: Overlord Launch Order */}
          {step === 2 && (
            <section aria-label="Step 2: Overlord Launch Order" className="flex flex-col gap-3">
              {/* A. Primary Landing Site */}
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2 border-b-[1.5px] border-[var(--ink-primary)] pb-1">
                  <h2
                    className="text-[15px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    A. PRIMARY LANDING SITE
                  </h2>
                  <span
                    className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)] shrink-0"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    4 OPTIONS
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  {LANDING_SITE_SPECS.map((site) => {
                    const selected = overlordPlan.landingSite === site.id;
                    return (
                      <button
                        key={site.id}
                        type="button"
                        onClick={() =>
                          setOverlordPlan((prev) => ({ ...prev, landingSite: site.id }))
                        }
                        aria-pressed={selected}
                        className={`w-full min-h-[44px] p-2.5 rounded-[2px] text-left cursor-pointer transition-colors flex flex-col gap-1.5 ${
                          selected
                            ? 'bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-navy)] border-l-[4px] border-l-[var(--accent-navy)]'
                            : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] hover:border-[var(--ink-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="text-[14px] font-bold uppercase tracking-[0.03em] text-[var(--ink-primary)]"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {site.name}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-[2px] border ${
                                site.tagTone === 'historical'
                                  ? 'border-[var(--accent-navy)] text-[var(--accent-navy)] bg-[var(--bg-paper)]'
                                  : site.tagTone === 'warn'
                                    ? 'border-[var(--accent-crimson)] text-[var(--accent-crimson)] bg-[var(--accent-crimson)]/10'
                                    : 'border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/10'
                              }`}
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {site.tag}
                            </span>
                          </div>
                          {selected && (
                            <span
                              className="px-1.5 py-0.5 bg-[var(--accent-navy)] text-[#FAF7F0] rounded-[2px] text-[9px] font-bold uppercase shrink-0"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              SELECTED
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {site.chips.map((chip) => (
                            <span
                              key={chip}
                              className="px-1.5 py-0.5 bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--ink-primary)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {chip}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-col gap-0.5 text-[11.5px] leading-snug">
                          <p className="text-[var(--status-good)] font-medium">
                            <span className="font-bold mr-1">+</span>
                            {site.advantage}
                          </p>
                          <p className="text-[var(--accent-crimson)] font-medium">
                            <span className="font-bold mr-1">−</span>
                            {site.tradeoff}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* B. Operation Dragoon Toggle */}
              <div className="flex flex-col gap-2">
                <div className="border-b-[1.5px] border-[var(--ink-primary)] pb-1">
                  <h2
                    className="text-[15px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    B. OPERATION DRAGOON (SOUTH FRANCE)
                  </h2>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setOverlordPlan((prev) => ({ ...prev, commitDragoon: true }))}
                    aria-pressed={overlordPlan.commitDragoon}
                    className={`w-full min-h-[44px] p-2.5 rounded-[2px] text-left cursor-pointer transition-colors flex flex-col gap-1 ${
                      overlordPlan.commitDragoon
                        ? 'bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-navy)] border-l-[4px] border-l-[var(--accent-navy)]'
                        : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] hover:border-[var(--ink-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-[13.5px] font-bold uppercase tracking-[0.03em] text-[var(--ink-primary)]"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          COMMIT DRAGOON
                        </span>
                        <span
                          className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-[2px] border border-[var(--accent-navy)] text-[var(--accent-navy)] bg-[var(--bg-paper)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          HISTORICAL
                        </span>
                      </div>
                      {overlordPlan.commitDragoon && (
                        <span
                          className="px-1.5 py-0.5 bg-[var(--accent-navy)] text-[#FAF7F0] rounded-[2px] text-[9px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          SELECTED
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] leading-snug text-[var(--status-good)] font-medium">
                      <span className="font-bold mr-1">+</span>
                      6th Army Group (VI US, I FR) lands Southern France Turn 9 with Marseille port
                      (25).
                    </p>
                    <p className="text-[11.5px] leading-snug text-[var(--accent-crimson)] font-medium">
                      <span className="font-bold mr-1">−</span>
                      Delays 1 US Corps &amp; -10% fuel pool during Turns 1–4.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOverlordPlan((prev) => ({ ...prev, commitDragoon: false }))}
                    aria-pressed={!overlordPlan.commitDragoon}
                    className={`w-full min-h-[44px] p-2.5 rounded-[2px] text-left cursor-pointer transition-colors flex flex-col gap-1 ${
                      !overlordPlan.commitDragoon
                        ? 'bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-navy)] border-l-[4px] border-l-[var(--accent-navy)]'
                        : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] hover:border-[var(--ink-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-[13.5px] font-bold uppercase tracking-[0.03em] text-[var(--ink-primary)]"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          HOLD IN ITALY
                        </span>
                        <span
                          className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-[2px] border border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/10"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          DIVERT NORTH
                        </span>
                      </div>
                      {!overlordPlan.commitDragoon && (
                        <span
                          className="px-1.5 py-0.5 bg-[var(--accent-navy)] text-[#FAF7F0] rounded-[2px] text-[9px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          SELECTED
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] leading-snug text-[var(--status-good)] font-medium">
                      <span className="font-bold mr-1">+</span>
                      No southern landing; VI US &amp; extra fuel/shipping reinforce the northern
                      beachhead 4 weeks earlier (Turn 5).
                    </p>
                    <p className="text-[11.5px] leading-snug text-[var(--accent-crimson)] font-medium">
                      <span className="font-bold mr-1">−</span>
                      Axis Army Group G in Southern France is left free to redeploy north.
                    </p>
                  </button>
                </div>
              </div>

              {/* C. Launch Date Toggle */}
              <div className="flex flex-col gap-2">
                <div className="border-b-[1.5px] border-[var(--ink-primary)] pb-1">
                  <h2
                    className="text-[15px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    C. LAUNCH WINDOW
                  </h2>
                </div>

                <div className="flex flex-col gap-2">
                  {LAUNCH_DATE_SPECS.map((opt) => {
                    const selected = overlordPlan.launchDate === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setOverlordPlan((prev) => ({ ...prev, launchDate: opt.id }))
                        }
                        aria-pressed={selected}
                        className={`w-full min-h-[44px] p-2.5 rounded-[2px] text-left cursor-pointer transition-colors flex flex-col gap-1 ${
                          selected
                            ? 'bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-navy)] border-l-[4px] border-l-[var(--accent-navy)]'
                            : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] hover:border-[var(--ink-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-[13.5px] font-bold uppercase tracking-[0.03em] text-[var(--ink-primary)]"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {opt.heading}
                            </span>
                            <span
                              className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-[2px] border border-[var(--ink-primary)] text-[var(--ink-primary)] bg-[var(--bg-paper)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {opt.tag}
                            </span>
                          </div>
                          {selected && (
                            <span
                              className="px-1.5 py-0.5 bg-[var(--accent-navy)] text-[#FAF7F0] rounded-[2px] text-[9px] font-bold uppercase"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              SELECTED
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] leading-snug text-[var(--status-good)] font-medium">
                          <span className="font-bold mr-1">+</span>
                          {opt.advantage}
                        </p>
                        <p className="text-[11.5px] leading-snug text-[var(--accent-crimson)] font-medium">
                          <span className="font-bold mr-1">−</span>
                          {opt.tradeoff}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* D. Deterministic Seed */}
              <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="turn0-seed-input"
                    className="text-[12px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    D. DETERMINISTIC CAMPAIGN SEED
                  </label>
                  <span
                    className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    MULBERRY32
                  </span>
                </div>

                <input
                  id="turn0-seed-input"
                  type="text"
                  inputMode="numeric"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value)}
                  placeholder={DEFAULT_SEED_TEXT}
                  className="w-full min-h-[44px] px-2.5 py-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[13px] font-bold text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-navy)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                />

                <div className="grid grid-cols-3 gap-1.5">
                  {SEED_PRESETS.map((preset) => {
                    const active = seedText.trim() === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setSeedText(preset.value)}
                        aria-pressed={active}
                        className={`min-h-[44px] px-1.5 py-1 rounded-[2px] border text-[10px] font-bold uppercase cursor-pointer flex flex-col items-center justify-center leading-tight ${
                          active
                            ? 'bg-[var(--accent-navy)] text-[#FAF7F0] border-[var(--ink-primary)]'
                            : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                        }`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        <span>{preset.label}</span>
                        <span className="text-[9px] opacity-85">{preset.value}</span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] leading-snug text-[var(--ink-secondary)]">
                  Identical seeds and orders guarantee bit-exact weather, combat, and replay parity.
                </p>
              </div>
            </section>
          )}

          {/* STEP 3: Operation Order Review & Launch */}
          {step === 3 && (
            <section
              aria-label="Step 3: Operation Order Review and Launch"
              className="flex flex-col gap-3"
            >
              {/* SHAEF Directive Header Stamp */}
              <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                <div className="px-2.5 py-1.5 bg-[var(--ink-primary)] text-[#FAF7F0] flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-bold uppercase tracking-[0.06em]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    SHAEF • BIGOT • LAUNCH ORDER
                  </span>
                  <span
                    className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] rounded-[2px] text-[9px] font-bold uppercase"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    READY
                  </span>
                </div>

                <div className="p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                    <div>
                      <div
                        className="text-[9.5px] font-bold uppercase text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        PRIMARY LANDING SITE
                      </div>
                      <div
                        className="text-[15px] font-bold uppercase tracking-[0.03em] text-[var(--ink-primary)]"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {selectedSiteSpec.name}{' '}
                        <span
                          className="text-[10px] font-bold text-[var(--accent-navy)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          [{selectedSiteSpec.tag}]
                        </span>
                      </div>
                      <div
                        className="text-[10px] text-[var(--ink-secondary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {selectedSiteSpec.beachheadSummary}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => goToStep(2)}
                      className="min-h-[44px] min-w-[44px] px-2.5 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--accent-navy)] cursor-pointer shrink-0 hover:bg-[var(--bg-map-land)]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      EDIT
                    </button>
                  </div>

                  <dl
                    className="grid grid-cols-2 gap-2 text-[10.5px]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    <div className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-2">
                      <dt className="text-[9px] font-bold uppercase text-[var(--ink-secondary)]">
                        OPERATION DRAGOON
                      </dt>
                      <dd className="mt-0.5 font-bold text-[var(--ink-primary)]">
                        {overlordPlan.commitDragoon ? 'COMMIT (TURN 9)' : 'HOLD IN ITALY'}
                      </dd>
                    </div>

                    <div className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-2">
                      <dt className="text-[9px] font-bold uppercase text-[var(--ink-secondary)]">
                        LAUNCH DATE
                      </dt>
                      <dd className="mt-0.5 font-bold text-[var(--ink-primary)]">
                        {formatDisplayDate(overlordPlan.launchDate)}
                      </dd>
                    </div>

                    <div className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-2">
                      <dt className="text-[9px] font-bold uppercase text-[var(--ink-secondary)]">
                        CAMPAIGN SPAN
                      </dt>
                      <dd className="mt-0.5 font-bold text-[var(--ink-primary)]">
                        {selectedDateSpec.maxTurns} WEEKLY TURNS
                      </dd>
                    </div>

                    <div className="bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] p-2">
                      <dt className="text-[9px] font-bold uppercase text-[var(--ink-secondary)]">
                        DETERMINISTIC SEED
                      </dt>
                      <dd className="mt-0.5 font-bold text-[var(--ink-primary)] truncate">
                        {resolvedSeedDisplay}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {/* Chosen SHAEF General Staff Dossier */}
              <div className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden">
                <div className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b-[1.5px] border-[var(--ink-primary)] flex items-center justify-between gap-2">
                  <div>
                    <h2
                      className="text-[13.5px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      SHAEF GENERAL STAFF ({historicalActive ? 'HISTORICAL' : 'CUSTOM'})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    className="min-h-[44px] min-w-[44px] px-2.5 bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--accent-navy)] cursor-pointer shrink-0 hover:bg-[var(--bg-map-land)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    EDIT
                  </button>
                </div>

                <ul className="divide-y divide-[var(--border-hairline)]">
                  {STAFF_SLOTS.map((slotKey) => {
                    const header = STAFF_SLOT_HEADERS[slotKey];
                    const officer = getStaffOfficer(slotKey, staff[slotKey]);
                    if (officer === undefined) {
                      return null;
                    }
                    return (
                      <li key={slotKey} className="p-2 flex items-center gap-2.5">
                        <CommanderPortrait
                          portraitId={officer.portraitId}
                          alt={officer.name}
                          size={36}
                          className="shrink-0"
                        />
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className="px-1 py-0.5 bg-[var(--ink-primary)] text-[#FAF7F0] rounded-[2px] text-[9px] font-bold uppercase shrink-0"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {header.code}
                            </span>
                            <span
                              className="text-[12.5px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] truncate"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {officer.name}
                            </span>
                          </div>
                          <div
                            className="mt-0.5 text-[9.5px] text-[var(--ink-secondary)] truncate"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {officer.roleTitle} • OPT {officer.option}
                            {officer.historicalDefault ? ' • HISTORICAL' : ''}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div
                className="px-2.5 py-2 bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] text-[11px] leading-snug text-[var(--ink-secondary)]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                OBJECTIVE: Liberate France &amp; Benelux, clear Antwerp&apos;s Scheldt estuary,
                cross the Rhine, and seize the Ruhr before VE Day (May 8, 1945).
              </div>
            </section>
          )}
        </main>

        {/* Pinned Bottom Action Footer (>= 44px targets) */}
        <footer className="shrink-0 bg-[var(--bg-paper)] border-t-[1.5px] border-[var(--ink-primary)] px-2.5 py-2 flex items-center gap-2">
          {step === 1 && (
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="w-full min-h-[48px] px-4 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[14px] font-bold uppercase tracking-[0.06em] cursor-pointer hover:opacity-95 transition-opacity"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              NEXT: OVERLORD LAUNCH ORDER →
            </button>
          )}

          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="min-h-[48px] min-w-[78px] px-3 py-2 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[13px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:bg-[var(--bg-map-land)] shrink-0"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                ← BACK
              </button>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="flex-1 min-h-[48px] px-3 py-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[13.5px] font-bold uppercase tracking-[0.05em] cursor-pointer hover:opacity-95 transition-opacity"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                REVIEW LAUNCH ORDER →
              </button>
            </>
          )}

          {step === 3 && (
            <>
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="min-h-[48px] min-w-[78px] px-3 py-2 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[13px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:bg-[var(--bg-map-land)] shrink-0"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                ← BACK
              </button>
              <button
                type="button"
                onClick={handleLaunch}
                className="flex-1 min-h-[48px] px-4 py-2 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[15px] font-bold uppercase tracking-[0.07em] cursor-pointer hover:opacity-95 transition-opacity"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                LAUNCH OVERLORD
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}

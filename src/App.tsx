import { useState } from 'react';

type DossierTab = 'readiness' | 'milestones' | 'specs';

interface CheckRow {
  readonly label: string;
  readonly detail: string;
  readonly status: 'CONFIGURED' | 'IMPORTED';
}

interface MilestoneRow {
  readonly code: string;
  readonly title: string;
  readonly gate: string;
  readonly state: 'ACTIVE' | 'PENDING';
}

interface SpecRow {
  readonly file: string;
  readonly authority: string;
  readonly summary: string;
}

const READINESS_ITEMS: readonly CheckRow[] = [
  {
    label: 'FRONTEND STACK',
    detail: 'React 19 • TypeScript (strict + engine tsconfig) • Vite • Tailwind CSS v4',
    status: 'CONFIGURED',
  },
  {
    label: 'HEADLESS ENGINE HARNESS',
    detail: 'Node 22 native TS type-stripping via node --test (DOM-free)',
    status: 'CONFIGURED',
  },
  {
    label: 'OPTION C ATLAS TOKENS',
    detail: 'Editorial paper chrome, 1.5px charcoal rules, bundled offline fonts',
    status: 'CONFIGURED',
  },
  {
    label: 'HANDOFF SPECS & ASSETS',
    detail: '8 authoritative Markdown specs + 7 Graphics&Assets JPEGs (run npm run verify:env for live check)',
    status: 'IMPORTED',
  },
  {
    label: 'IMAGING TOOLCHAIN',
    detail: 'sharp (Node) + Python Pillow configured for M3 bounding-box portrait crop',
    status: 'CONFIGURED',
  },
];

const MILESTONE_ITEMS: readonly MilestoneRow[] = [
  {
    code: 'M0',
    title: 'Environment Bootstrap & Handoff Import',
    gate: 'typecheck • node --test • vite build • verify:env • 390×844 viewport',
    state: 'ACTIVE',
  },
  {
    code: 'M1',
    title: 'Headless Simulation Core & Data Packs',
    gate: 'node --test: BFS supply, Scheldt, ZOC, 3-hex tether, Mulberry32 replay',
    state: 'PENDING',
  },
  {
    code: 'M2',
    title: 'Interactive 30×38 Hex Map & Semantic Zoom',
    gate: '60fps mobile 390×844 pan/pinch-zoom, tethered divisions, 0 console errors',
    state: 'PENDING',
  },
  {
    code: 'M3',
    title: 'Option C UI, Cropped Portraits & Save State',
    gate: 'Turn 0 → Turn 3 mobile playthrough, 33 portraits, eisenhower_save_v1',
    state: 'PENDING',
  },
  {
    code: 'M4',
    title: 'OB West AI Doctrine & Campaign Polish',
    gate: 'node --test: 48-turn headless AI soak across 8 Turn 0 variants',
    state: 'PENDING',
  },
];

const SPEC_ITEMS: readonly SpecRow[] = [
  {
    file: 'docs/00_Eisenhower_antigravity_master_brief.md',
    authority: 'HIGHEST AUTHORITY',
    summary: 'Precedence lock, hidden command trust rule, 4-milestone gates',
  },
  {
    file: 'docs/01_core_rules.md',
    authority: 'CORE RULES',
    summary: '48/46-turn cadence, 6-slot General Staff, 3-bucket Air, combat & VP',
  },
  {
    file: 'docs/02_map_and_units.md',
    authority: 'MAP & OOB',
    summary: '30×38 odd-q hex map, 23 city/port anchors, division hexes + 3-hex tether',
  },
  {
    file: 'docs/03_dispatches_and_hq_systems.md',
    authority: 'HQ SYSTEMS',
    summary: 'Red Ball mix, 5 requisitions, Press Posture, Flight 1/1, 14 cables',
  },
  {
    file: 'docs/04_unit_insignias.md',
    authority: 'HERALDRY',
    summary: '94 procedural 64×64 SVG badges & store-safe Axis Truppenkennzeichen',
  },
  {
    file: 'docs/05_ui_and_tech_spec.md',
    authority: 'UI & ENGINE',
    summary: 'Option C tokens, mobile layout, SeededRNG, 7-step tick, OB West AI',
  },
  {
    file: 'docs/reference/ob_west_and_corps_command_ai.md',
    authority: 'CITED REFERENCE',
    summary: 'Strictly hidden command relationship metrics & Sep 1944 baselines',
  },
  {
    file: 'docs/reference/shaef_game_design_document.md',
    authority: 'CITED REFERENCE',
    summary: 'Extended GDD; Sec 0 deterministic DOM-free engine guardrails',
  },
];

function FiveStarRing({ className }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="5-Star General of the Army Ring"
    >
      <g
        fill="var(--bg-card)"
        stroke="var(--ink-primary)"
        strokeWidth="2.1"
        strokeLinejoin="round"
      >
        <polygon points="32.0,5.1 34.4,12.6 42.3,12.6 35.9,17.2 38.4,24.6 32.0,20.0 25.6,24.6 28.1,17.2 21.7,12.6 29.6,12.6" />
        <polygon points="58.9,24.6 52.6,29.3 55.0,36.7 48.6,32.1 42.3,36.7 44.7,29.3 38.4,24.6 46.2,24.7 48.6,17.2 51.1,24.7" />
        <polygon points="48.6,56.3 42.3,51.7 35.9,56.3 38.4,48.8 32.0,44.2 39.9,44.2 42.3,36.7 44.7,44.2 52.6,44.2 46.2,48.8" />
        <polygon points="15.4,56.3 17.8,48.8 11.4,44.2 19.3,44.2 21.7,36.7 24.1,44.2 32.0,44.2 25.6,48.8 28.1,56.3 21.7,51.7" />
        <polygon points="5.1,24.7 12.9,24.7 15.4,17.2 17.8,24.7 25.6,24.6 19.3,29.3 21.7,36.7 15.4,32.1 9.0,36.7 11.4,29.3" />
      </g>
    </svg>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<DossierTab>('readiness');

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-map-land)] px-2 py-2 sm:py-4 flex justify-center">
      <div className="w-full max-w-[390px] bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex flex-col">
        {/* Outer inner hairline border echoing Option C editorial frame */}
        <div className="m-[3px] border border-[var(--ink-primary)] flex-1 flex flex-col">
          {/* Masthead */}
          <header className="px-3 py-3 bg-[var(--bg-paper)] border-b-[1.5px] border-[var(--ink-primary)] flex items-center justify-center gap-2.5">
            <FiveStarRing className="w-10 h-10 shrink-0" />
            <h1
              className="text-[34px] leading-none font-bold uppercase tracking-[0.06em] text-[var(--ink-primary)] select-none"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              EISENHOWER<span className="text-[var(--accent-crimson)]">!</span>
            </h1>
          </header>

          {/* Monospace Status Strip */}
          <div
            className="px-3 py-2 bg-[var(--bg-card)] border-b-[1.5px] border-[var(--ink-primary)] flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.04em]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <span>SHAEF • ENV M0-A</span>
            <span className="text-[var(--ink-secondary)]">390×844</span>
            <span className="text-[var(--status-good)]">READY</span>
          </div>

          {/* Editorial Context Banner */}
          <section className="px-3.5 py-3 bg-[var(--bg-map-sea)]/45 border-b-[1.5px] border-[var(--ink-primary)]">
            <p
              className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-navy)] mb-1"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              SUPREME HEADQUARTERS ALLIED EXPEDITIONARY FORCE
            </p>
            <p className="text-[13px] leading-[1.45] text-[var(--ink-primary)]">
              Development environment initialized for{' '}
              <strong className="font-semibold">Eisenhower!</strong> — Western Front
              operational wargame (June 1944 – May 1945). Authoritative handoff specs and
              raw visual assets are imported; simulation core begins in Milestone 1.
            </p>
          </section>

          {/* Option C Tab Bar (≥ 44px touch targets) */}
          <nav
            aria-label="Environment dossier sections"
            className="grid grid-cols-3 bg-[var(--bg-card)] border-b-[1.5px] border-[var(--ink-primary)]"
          >
            {(
              [
                ['readiness', 'READINESS'],
                ['milestones', 'MILESTONES'],
                ['specs', 'SPECS'],
              ] as const
            ).map(([key, label]) => {
              const isActive = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  aria-pressed={isActive}
                  className={`min-h-[44px] px-2 text-[12px] font-semibold uppercase tracking-[0.06em] border-b-[3px] transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[var(--accent-crimson)] text-[var(--accent-crimson)] bg-[var(--bg-paper)]'
                      : 'border-transparent text-[var(--ink-primary)] hover:bg-[var(--bg-paper)]/60'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Tab Panel Content */}
          <main className="flex-1 p-3 bg-[var(--bg-paper)]">
            {activeTab === 'readiness' && (
              <ul className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-card)] rounded-[2px]">
                {READINESS_ITEMS.map((item) => (
                  <li key={item.label} className="px-3 py-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {item.label}
                      </div>
                      <p className="text-[12px] leading-snug text-[var(--ink-secondary)] mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                    <span
                      className="shrink-0 px-1.5 py-0.5 text-[10px] font-semibold border border-[var(--status-good)] text-[var(--status-good)] rounded-[2px]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {item.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {activeTab === 'milestones' && (
              <ol className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-card)] rounded-[2px]">
                {MILESTONE_ITEMS.map((m) => (
                  <li key={m.code} className="px-3 py-2.5 flex items-start gap-2.5">
                    <span
                      className={`shrink-0 w-8 text-center py-0.5 text-[11px] font-semibold rounded-[2px] border ${
                        m.state === 'ACTIVE'
                          ? 'bg-[var(--accent-navy)] text-[var(--bg-card)] border-[var(--accent-navy)]'
                          : 'bg-[var(--bg-paper)] text-[var(--ink-secondary)] border-[var(--border-hairline)]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {m.code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[var(--ink-primary)] leading-tight">
                          {m.title}
                        </span>
                        <span
                          className={`shrink-0 text-[10px] font-semibold ${
                            m.state === 'ACTIVE'
                              ? 'text-[var(--accent-crimson)]'
                              : 'text-[var(--ink-secondary)]'
                          }`}
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {m.state}
                        </span>
                      </div>
                      <p
                        className="text-[11px] text-[var(--ink-secondary)] mt-1 leading-snug"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {m.gate}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}

            {activeTab === 'specs' && (
              <ul className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-card)] rounded-[2px]">
                {SPEC_ITEMS.map((spec) => (
                  <li key={spec.file} className="px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-semibold text-[var(--accent-navy)] break-all"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {spec.file}
                      </span>
                    </div>
                    <div
                      className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--accent-crimson)] mt-0.5"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {spec.authority}
                    </div>
                    <p className="text-[12px] text-[var(--ink-secondary)] mt-0.5 leading-snug">
                      {spec.summary}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </main>

          {/* Non-Negotiable Architecture Guardrails Footer */}
          <footer
            className="px-3 py-2.5 bg-[var(--bg-card)] border-t-[1.5px] border-[var(--ink-primary)] text-[10px] leading-relaxed text-[var(--ink-secondary)]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <div className="font-semibold text-[var(--ink-primary)] uppercase tracking-[0.05em] mb-0.5">
              MASTER BRIEF GUARDRAILS (DOC 00 WINS)
            </div>
            <div>
              DOM-free src/engine • Deterministic SeededRNG • Hidden command trust •
              Offline static SPA
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default App;

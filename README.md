# Eisenhower!

Offline-capable, mobile-first portrait (`390×844` baseline) turn-based WWII Western Front operational wargame (**Allies / SHAEF** vs. **OB West AI**, June 1944 – May 8, 1945), styled in **Option C — Editorial Military Atlas**.

Built as a static single-page application using **React 19 + TypeScript + Vite + Tailwind CSS v4** with zero backend services, zero runtime secrets, and client-side `localStorage` auto-save (`eisenhower_save_v1`).

## Prerequisites

- **Node.js `>= 22.18`** (uses native Node 22 TypeScript type-stripping for `node --test`)
- **npm** (lockfile-managed via `package-lock.json`)
- **Imaging tooling** for Milestone 3 portrait sheet cropping: `sharp` (installed as a devDependency) and/or Python 3 + Pillow

## Setup & Commands

Cloud and remote development environments automatically bootstrap via `.agents/environment.json` (which runs `npm ci --no-audit --no-fund` and configures the `dev` terminal), while `.agents/skills/eisenhower-workflow/SKILL.md` captures the project's specification precedence guardrails, verification gates, and mobile preview workflow.

```bash
# Install locked dependencies
npm ci --no-audit --no-fund

# Run strict TypeScript check (tsconfig.json + DOM-free NodeNext tsconfig.engine.json)
npm run typecheck

# Run headless DOM-free engine tests via native Node 22 node --test
npm test

# Production typecheck + static Vite bundle (outputs to dist/)
npm run build

# Start mobile-accessible Vite dev server (http://localhost:5173)
npm run dev

# Preview production build (http://localhost:4173)
npm run preview

# Verify imported handoff specs, sharp JPEG dimensions/variance, and AST-based src/engine/ isolation
npm run verify:env
```

## Authoritative Handoff Documentation (`docs/`)

All core specifications are imported into `docs/` for 100% offline development:

| Document | Role |
|---|---|
| `docs/00_Eisenhower_antigravity_master_brief.md` | **Highest authority** — conflict resolution, asset manifest, 4-milestone gates |
| `docs/01_core_rules.md` | 48/46-turn cadence, 6-slot General Staff, 3-bucket Air, combat, weather, VP |
| `docs/02_map_and_units.md` | `30×38` odd-q flat-top hex map, 23 anchored cities/ports, Allied/Axis OOBs, division-hex schema (Sec 8) |
| `docs/03_dispatches_and_hq_systems.md` | Red Ball shipping mix, 5 Ordnance Requisitions, Army Group transfers, Press Posture, Commander's Flight `1/1`, 14 cables |
| `docs/04_unit_insignias.md` | Procedural `<svg viewBox="0 0 64 64">` catalog (94 entries) & store-safe Axis *Truppenkennzeichen* policy |
| `docs/05_ui_and_tech_spec.md` | Option C CSS design tokens, mobile `390×844` layout, Mulberry32 `SeededRNG`, 7-step tick, OB West AI, repo layout |
| `docs/reference/ob_west_and_corps_command_ai.md` | Cited reference for strictly hidden command relationship metrics & Sep 1944 baselines |
| `docs/reference/shaef_game_design_document.md` | Cited reference for Sec 0 deterministic DOM-free engine guardrails |

### Precedence Rule

**Whenever two documents differ, `docs/00_Eisenhower_antigravity_master_brief.md` wins:**

1. **Command Trust is strictly hidden from the UI** — never render numeric Trust meters, gauges, or raw scores (overrides `05_ui_and_tech_spec.md` references to Trust gauges/summary).
2. **Individual division hexes + 3-hex Corps HQ command radius** (`-20%` out-of-command penalty; max 2 friendly divisions/hex) with dual-speed controls (overrides older Corps-only nesting).
3. **5-phase player loop + 7-step deterministic tick + 4 sequential v1 milestones** (overrides extended 7-phase/12-milestone draft).
4. **Deferred to v2 (skip in v1):** Naval Fleet Power, Operation Fortitude Deception, and Playable Axis (keep schemas side-agnostic and hooks clean).
5. **Store-safe Axis insignias only:** geometric *Truppenkennzeichen* from `docs/04_unit_insignias.md` (zero swastikas, zero SS sig-runes).

## Visual Reference Assets (`Graphics&Assets/`)

- `allied_commanders_sheet1.jpg` – `allied_commanders_sheet5.jpg` (`1248×832`, 30 Allied commander portraits across five 3×2 sheets)
- `axis_commanders_silhouettes.jpg` (`1344×756`, 3×1 Axis commander shadow silhouette strip)
- `ui_mockup_option_c_divisions.jpg` (`756×1344`, Option C Editorial Military Atlas visual target)

## Repository Layout

```text
├── .agents/
│   ├── environment.json   # Automated remote environment bootstrap & dev terminal config
│   └── skills/
│       └── eisenhower-workflow/
│           └── SKILL.md   # Reusable project workflow, precedence rules, and verification guide
├── tsconfig.json          # Strict TS config for Vite/React 19 + Node 22 strip-types
├── tsconfig.engine.json   # Strict DOM-free NodeNext TS config enforcing src/engine/ isolation & .ts imports
├── docs/                  # Authoritative specs (00–05) + cited references
├── Graphics&Assets/       # Raw commander portrait sheets & Option C UI mockup
├── public/
│   ├── favicon.svg        # 5-Star General of the Army pentagonal ring SVG
│   └── portraits/         # Target output directory for Milestone 3 cropped portraits
├── scripts/
│   └── verify-env.mjs     # Docs, sharp JPEG dimension/variance, and AST engine-isolation check
└── src/
    ├── index.css          # Tailwind v4 + Option C CSS custom properties
    ├── main.tsx           # React 19 mount + bundled offline @fontsource fonts
    ├── App.tsx            # Option C portrait bootstrap shell
    ├── engine/            # Strictly DOM-free simulation core & node --test suites
    ├── data/              # Declarative TypeScript data packs (Milestone 1+)
    └── ui/                # React + Canvas/SVG UI components (Milestones 2–3)
```
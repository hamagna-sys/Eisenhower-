---
name: eisenhower-workflow
description: Authoritative development workflow, v1 specification precedence guardrails, verified build/test/env commands, mobile portrait (390x844) preview checks, portrait-cropping guidance, and public-repo hygiene for Eisenhower! (hamagna-sys/Eisenhower-).
---

# Eisenhower! — Project Development Workflow

Reusable engineering playbook for **Eisenhower!**, an offline-capable, mobile-first portrait (`390×844` baseline) turn-based WWII Western Front operational wargame (**Allies / SHAEF** vs. **OB West AI**, June 1944 – May 8, 1945) built with **React 19 + TypeScript + Vite + Tailwind CSS v4**, zero backend services, and `localStorage` auto-save (`eisenhower_save_v1`).

---

## 1. Authoritative Specification Hierarchy (`docs/`)

All specifications are imported into `docs/` for 100% offline development (avoid unnecessary Drive API calls):

1. **`docs/00_Eisenhower_antigravity_master_brief.md` — HIGHEST AUTHORITY.** Whenever any two specs disagree, this file wins.
2. Modular v1 specs:
   - `docs/01_core_rules.md` — 48/46-turn cadence, 6-slot General Staff, 3-bucket Air, combat, weather, VP
   - `docs/02_map_and_units.md` — `30×38` odd-q flat-top hex map, 23 anchored cities/ports, Allied/Axis OOBs, division-hex schema (Sec 8)
   - `docs/03_dispatches_and_hq_systems.md` — Red Ball shipping mix, 5 Ordnance Requisitions, Army Group transfers, Press Posture, Commander's Flight `1/1`, 14 reactive cables
   - `docs/04_unit_insignias.md` — 94-entry procedural `<svg viewBox="0 0 64 64">` insignia catalog & store-safe Axis *Truppenkennzeichen* policy
   - `docs/05_ui_and_tech_spec.md` — Option C Editorial Military Atlas CSS tokens, mobile `390×844` layout, Mulberry32 `SeededRNG`, 7-step deterministic tick, OB West AI
3. Cited extended reference specs (subordinate to `00`–`05`):
   - `docs/reference/ob_west_and_corps_command_ai.md` — hidden command relationship metrics & Sep 1944 baselines
   - `docs/reference/shaef_game_design_document.md` — Sec 0 deterministic DOM-free engine guardrails

Upstream source references:
- Master Brief Google Doc: <https://docs.google.com/document/d/1n84A6BQtmBcVcrCniY3idYjDMn3CAlej_BkD8QJcl00/edit>
- Project Google Drive Folder: <https://drive.google.com/drive/folders/1QJkcTCOaTxS4N75Ff_LPLfqSNSOf4lfq>

---

## 2. Non-Negotiable v1 Precedence Guardrails

1. **Command Trust Is STRICTLY HIDDEN from UI:** Track `trustLevel`, `personalFriction`, `politicalLoyalty`, and `cpArbitrationCost` internally inside engine state only. **NEVER render numeric Trust meters, gauges, progress bars, or raw Trust scores** in any UI component (explicitly overrides `docs/05_ui_and_tech_spec.md` lines 63 & 109). Players infer disposition diegetically from dispatch tone, execution delays, and supply friction.
2. **Individual Division Hexes + 3-Hex Corps HQ Tether:** Divisions occupy individual `(col, row)` hexes (max 2 friendly divisions/hex, or 1 HQ + 2 divisions) tethered within a 3-hex Corps HQ command radius (`-20%` out-of-command penalty), with dual-speed controls (individual Division orders OR Standing Corps Orders). Overrides older Corps-only nesting in `docs/01_core_rules.md` and `docs/02_map_and_units.md` Sec 7.
3. **5-Phase Player Loop, 7-Step Deterministic Tick & 4 Sequential v1 Milestones:** Build strictly in order (`M1` → `M2` → `M3` → `M4`), passing each milestone's verification gate before starting the next (overrides the extended 7-phase / 12-milestone draft in `docs/reference/shaef_game_design_document.md`).
4. **Deferred to v2 (Skip in v1; Keep Hooks Clean):** Do **not** implement Naval Fleet Power, Operation Fortitude Deception, or Playable Axis in v1. Keep `Side` types and data schemas side-agnostic with clean expansion hooks.
5. **Store-Safe Axis Insignias Only:** Use the 94 procedural SVG entries in `docs/04_unit_insignias.md` — geometric *Truppenkennzeichen* only, **zero swastikas and zero SS sig-runes**.
6. **Strictly Isolated, Deterministic `src/engine/`:** `src/engine/` must remain 100% DOM-free, browser-free, React-free, and deterministic:
   - Use injected Mulberry32 `SeededRNG` (**zero `Math.random()`**).
   - Zero `window`, `document`, `localStorage`, `sessionStorage`, React, or UI imports.
   - Use erasable TypeScript syntax and explicit `.ts` relative import extensions so Node 22 runs tests natively without a bundler.

---

## 3. Verified Commands & Toolchain

Requires **Node.js `>= 22.18`** (native TypeScript type-stripping), **npm**, and `sharp` (installed in `devDependencies`).

```bash
# Install locked dependencies (non-interactive; also run by .agents/environment.json)
npm ci --no-audit --no-fund

# Strict typecheck across app (tsconfig.json) AND DOM-free NodeNext engine (tsconfig.engine.json)
# Enforces src/engine/ DOM-freedom, erasableSyntaxOnly, and explicit .ts extensions for Node 22
npm run typecheck

# Run headless DOM-free engine tests via native Node 22 TS type-stripping
npm test

# Production typecheck + static Vite bundle (outputs to dist/)
npm run build

# Verify all 8 docs, all 7 Graphics&Assets/*.jpg via sharp (dimensions, decode, stdev > 1),
# and TypeScript AST-based src/engine/ isolation (DOM-free, zero Math.random(), boundary rules)
npm run verify:env

# Start mobile-accessible Vite dev server (http://localhost:5173)
npm run dev
```

Always run `npm run typecheck`, `npm test`, `npm run build`, and `npm run verify:env` after code changes before committing or advancing milestones.

---

## 4. Mobile Portrait (`390×844`) UI & Preview Verification Workflow

When implementing or verifying UI (Milestones 2–3), consult the **`web-app-development`** skill where helpful and keep the **Option C — Editorial Military Atlas** palette tokens (`src/index.css`) and 100% offline bundled `@fontsource` fonts intact.

Verify live rendering headlessly using **Playwright Chromium** from `/opt/ms-playwright` (prefer Playwright's bundled Chromium over system Chrome/ChromeDriver to avoid driver version skew):

1. Launch the dev server directly via `./node_modules/.bin/vite --host 127.0.0.1 --port 5173` (or manage it in its own process group) so it can be torn down cleanly with zero stray Vite processes left running.
2. Render and inspect at both **`390×844`** (baseline mobile portrait) and **`320×568`** (compact portrait):
   - **Zero runtime errors:** `0` console errors, `0` uncaught `pageerror` events, `0` failed requests, and `0` external network requests (100% offline bundled fonts & assets).
   - **Zero horizontal overflow:** `0px` document/body/unmasked horizontal overflow across all active tabs, modals, and drawers.
   - **Touch ergonomics:** Interactive buttons and tabs meet `>= 44×44px` minimum touch targets.
   - **Option C tokens:** Verify `:root` CSS custom properties match `docs/05_ui_and_tech_spec.md` Sec 1 with no cyclic `@theme` declarations.
   - **Hidden Trust compliance:** Confirm `0` numeric Trust meters, `<meter>`/`<progress>` gauges, or raw Trust scores appear anywhere in rendered DOM/text.
3. Stop the Vite process cleanly and confirm no background Vite node process remains.

---

## 5. Milestone 3 Portrait Cropping Caveat (`Graphics&Assets/`)

All 6 raw commander portrait sheets in `Graphics&Assets/` contain **non-uniform outer borders, white mats, variable margins, and embedded nameplates**:

- `allied_commanders_sheet1.jpg` – `allied_commanders_sheet5.jpg` (`1248×832`, five 3×2 grids = 30 Allied commanders)
- `axis_commanders_silhouettes.jpg` (`1344×756`, 3×1 strip = 3 Axis command silhouettes)

**NEVER use naive equal-grid slicing.** Build a bounding-box cropper using `sharp` (Node.js) or Python Pillow (`PIL`) that detects each portrait's actual inner frame edges before writing individual square assets to `public/portraits/<commander_id>.jpg`, and visually spot-check the outputs.

---

## 6. Public-Repository & Milestone Hygiene

- **Public repo security (`hamagna-sys/Eisenhower-`):** Never stage or commit `.agents/teamwork/`, `PROJECT.md`, `node_modules/`, `dist/`, `.env*`, OAuth tokens, API secrets, or personal email addresses in source files, commit author metadata (use a GitHub noreply email), or PR descriptions.
- **Reserved agent filenames:** Never place source/tests/data inside `.agents/teamwork/` and never name files `AGENTS.md` or `GEMINI.md` there.
- **Shell & TLS hygiene:** Preserve system TLS CA bundle environment variables in `/etc/environment`; `.agents/environment.json` strips only the stock non-interactive `~/.bashrc` early-return guard (`case $- in ... esac`) idempotently before `npm ci --no-audit --no-fund`.
- **Sequential milestone discipline:** Advance strictly `M1` → `M2` → `M3` → `M4`, gating each milestone on passing its documented verification criteria in `docs/00_Eisenhower_antigravity_master_brief.md` Sec 3.

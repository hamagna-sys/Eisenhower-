# Eisenhower! — 00: Master Build Brief for Google Antigravity

**Read This File First.** This brief is the authoritative entry point for building **Eisenhower!** (a mobile-first, portrait browser, turn-based WWII operational wargame). It resolves all overlaps between the 01–05 modular specs and the extended SHAEF Google Docs in this folder, and locks the exact milestone build order.

---

## 1. Non-Negotiable Precedence & Conflict Resolution

Whenever two documents in this folder differ, **this brief wins**:

| Topic | Authoritative Rule for v1 | Source Reference |
| ----- | ----- | ----- |
| **Playable Side** | **Allies Only (SHAEF — Eisenhower)** vs. **OB West AI**. Keep data schemas side-agnostic for future v2 Axis play. | 01_core_rules.md |
| **Commander Trust & Relationships** | **STRICTLY HIDDEN from UI.** Track trustLevel, personalFriction, politicalLoyalty, and cpArbitrationCost internally inside engine state—**never render numeric Trust meters or raw scores**. Players infer disposition diegetically from dispatch tone, execution delays, and supply friction. | OB West & Corps Command AI |
| **Map & Unit Scale** | **30 × 38 flat-top hex map** (full France, Benelux, Western Germany). **Individual Division hexes** (col, row, max 2 divisions/hex) tethered within a **3-hex Corps HQ Command Radius** (−20% out-of-command penalty). Support **Dual-Speed Controls** (tap individual Division OR set a Standing Corps Order on the Corps HQ). | 02_map_and_units.md (Sec 8), 05_ui_and_tech_spec.md |
| **Campaign Start & Cadence** | **Turn 0 Setup** (6-slot SHAEF General Staff \+ Overlord Launch Order: Landing Site, Dragoon toggle, Jun 6 vs Jun 19\) → **48 or 46 weekly turns** through May 8, 1945. | 01_core_rules.md, 02_map_and_units.md |
| **Air Operations** | **3-Bucket Allied Model** (Attach to Corps, Specific Strategic Missions, Strategic Bombing for modest strain & Air Baron political appeasement). No flying airplane hex counters. | 01_core_rules.md (Sec 5\) |
| **HQ Decisions (No Cards)** | **Living HQ Policies** (Red Ball Shipping Mix, Ordnance Requisition Queue, Army Group boundaries, **SHAEF Press Posture**), **Commander's Flight (1/1 visit/turn)**, **Map-Driven Realities** (Antwerp/Scheldt, Paris, Airborne drops, Remagen), and **Reactive Teleprinter Dispatches** (max 1 actionable cable/turn). | 03_dispatches_and_hq_systems.md |
| **Engine Guardrails** | **Strictly DOM-free headless TS simulation** (src/engine/), **100% deterministic** via injected Mulberry32 SeededRNG (zero Math.random()), immutable OrderPacket queue, canonical JSON localStorage auto-save. | 05_ui_and_tech_spec.md, SHAEF Game Design Document |
| **Deferred to Milestone 2 (Skip in v1)** | **Naval Fleet Power (SHAEF Naval Operations System)**, **Operation Fortitude Deception (SHAEF Military Intelligence System)**, and **Playable Axis**. Do not build these in v1; keep hooks clean for later expansion. | User scope lock |

---

## 2. Visual Identity & Asset Manifest (Graphics\&Assets/)

- **UI Aesthetic:** **Option C — Editorial Military Atlas** (#F5F1E6 off-white paper chrome, #1F2326 crisp 1.5px charcoal borders, #9E2A2B crimson active tabs/CTAs, #1C355E navy Allied highlights, monospace stat strips). See 05_ui_and_tech_spec.md for exact CSS variables and Graphics\&Assets/ui_mockup_option_c_divisions.jpg for visual reference.  
- **Brand Logo:** **5-Star General of the Army** pentagonal star ring (★★★★★) SVG paired with bold condensed uppercase **"EISENHOWER!"** masthead.  
- **Unit Insignias:** Render all Theater, Army Group, Corps, and Divisional badges procedurally as \<svg viewBox="0 0 64 64"\> from 04_unit_insignias.md (zero external PNG icon packs). Follow the store-safe Axis *Truppenkennzeichen* policy strictly.  
- **Commander Portraits (Graphics\&Assets/):**  
    - allied_commanders_sheet1.jpg (3×2 grid: Eisenhower, Bradley, Patton, Montgomery, Marshall, Bedell Smith)  
    - allied_commanders_sheet2.jpg (3×2 grid: Devers, Harris, Spaatz, De Gaulle, J.C.H. Lee, K. Strong)  
    - allied_commanders_sheet3.jpg (3×2 grid: H. Bull, Adm. Ramsay, A. Tedder, L. Gerow, J.L. Collins, B. Horrocks)  
    - allied_commanders_sheet4.jpg (3×2 grid: C. Hodges, M. Dempsey, H. Crerar, W. Simpson, A. Patch, J. de Lattre)  
    - allied_commanders_sheet5.jpg (3×2 grid: T. Leigh-Mallory, A.E. Grasett, L. Brereton, J. Doolittle, H. Vandenberg, A. Coningham)  
    - axis_commanders_silhouettes.jpg (3×1 strip: Von Rundstedt, Model, OB West HQ shadow silhouettes)  
    - *Build Note:* Write a small Node/Sharp or Canvas build script in Milestone 3 to auto-crop each 3×2 sheet (and 3×1 strip) into individual square portrait assets under public/portraits/\<commander_id\>.jpg.

---

## 3. Phased Build Plan & Verification Gates

Execute strictly in order. **Do not start the next milestone until the current milestone's verification gate passes.**

### Milestone 1 — Headless Simulation Core & Data Packs

- Scaffold React 19 \+ TypeScript \+ Vite \+ Tailwind repo per 05_ui_and_tech_spec.md (Sec 5).  
- Implement src/engine/ (types.ts, rng.ts, hexMath.ts, combat.ts, dispatches.ts, turnLoop.ts) and src/data/ (mapWesternFront.ts 30×38 grid anchored to all 23 cities/ports \+ Channel/Atlantic/Med coastlines, Seine/Rhine rivers, Westwall belt; oobAllies.ts; oobAxis.ts; staffRoster.ts).  
- **Gate (node \--test):** All unit tests pass for BFS supply trace, Scheldt/Antwerp activation, ZOC blocking, 3-hex Corps HQ command radius, multi-division combat odds, hidden relationship drift, Turn 0 variants, and bit-exact deterministic replay hash.

### Milestone 2 — Interactive 30×38 Map & Tethered Divisions

- Build MapViewport.tsx (HTML5 Canvas terrain/rivers/Westwall/command tethers \+ crisp SVG counter layer).  
- Implement smooth mobile pinch-zoom (0.75× ↔ 2.2×), inertia pan, **Semantic Zoom** (Corps HQ \+ stacked pips when zoomed out; individual **Division counters \+ shoulder patches \+ dashed command tethers** when zoomed in, tapped, or toggled via VIEW: DIVISIONS), floating Sector Jump (NORTH / CENTER / SOUTH), and Odds Preview Strip.  
- **Gate:** Verified 60fps mobile viewport (390×844) touch/pan/zoom, division selection, movement, Standing Corps Orders, and attack preview with zero console errors.

### Milestone 3 — Option C Editorial UI, Turn 0 & Assets

- Build TurnZeroWizard.tsx (6-slot General Staff with 1-tap Historical Default \+ Overlord Launch Order), CorpsDrawer.tsx (tabbed UNITS / POSTURE / AIR), SitrepModal.tsx (Morning Briefing & Teleprinter Dispatches with commander portraits—no numeric Trust meters), HqSupplyDrawer.tsx (Red Ball Mix, Ordnance Requisitions, Press Posture, Commander's Flight 1/1, Army Group transfers), and UnitInsignia.tsx (all procedural SVGs from 04_unit_insignias.md).  
- Crop portrait sheets into individual assets and wire into SITREP/HQ headers.  
- **Gate:** Full Turn 0 → Turn 3 manual playthrough on mobile viewport \+ localStorage save/reload verification.

### Milestone 4 — OB West AI Doctrine & Campaign Polish

- Implement aiObWest.ts (Corps-coordinated Doctrine State Machine: mobile_delay → westwall_defense → winter_counterstroke → collapse, Army Group G Rhône withdrawal, Scheldt priority defense, Luftwaffe shield & *Bodenplatte* surge).  
- **Gate (node \--test):** Run a **48-turn headless AI soak test** across all 4 Turn 0 landing sites × Dragoon on/off — zero crashes, zero NaN/undefined states, verified Victory/Defeat scoring on Turn 46/48.
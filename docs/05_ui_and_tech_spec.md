# Eisenhower! — Design Doc 05: UI/UX, Visual System, Engine & OB West AI

**Visual Direction:** **Option C — Editorial Military Atlas** (clean off-white/cream paper chrome, crisp charcoal ink rules, crimson & navy military accents, Swiss-style cartographic hex map, typewriter-monospace stat strips).

**Brand Identity:** **5-Star General of the Army** pentagonal star ring (`★★★★★`) paired with bold condensed uppercase **"EISENHOWER!"** masthead.

**Target Platform:** Mobile Browser (Portrait-first `390×844` baseline, scales gracefully to tablet/desktop).

## 1. Brand Identity & Design Tokens (CSS Variables)

### Logo Mark — 5-Star General of the Army Ring

Render as a single crisp inline SVG (`viewBox="0 0 64 64"`): **5 five-pointed stars arranged in a balanced pentagonal ring**, points touching inward (matching the historical US General of the Army rank insignia). Used in:

* Splash / Turn 0 title screen masthead  
    
* Slim top HUD header divider emblem  
    
* Browser favicon & PWA home-screen icon

### Color Palette & Typography Tokens

```
:root {
  /* Paper & Ink Surfaces */
  --bg-paper: #F5F1E6;          /* Main dossier & chrome background */
  --bg-card: #FAF7F0;           /* Elevated rows & tabs */
  --bg-map-sea: #D8E2E8;        /* Pale cartographic Channel / Atlantic */
  --bg-map-land: #ECE6D5;       /* Clean parchment base terrain */
  --ink-primary: #1F2326;       /* Crisp borders, primary headings */
  --ink-secondary: #545B61;     /* Labels, hex coords, metadata */
  --border-hairline: #C9C2B0;   /* Subtle table dividers */

  /* Editorial Military Accents */
  --accent-crimson: #9E2A2B;    /* Active tab underline, END TURN, alert badges */
  --accent-navy: #1C355E;       /* Allied selection highlight, US counters */
  --accent-uk: #2B4C7E;         /* UK/Commonwealth badge tint */
  --accent-axis: #2E3236;       /* OB West counters */
  --status-good: #2E6B3E;       /* Supplied / High Trust */
  --status-warn: #C47F17;       /* Low Fuel / Caution */
  --status-crit: #B22222;       /* Out of Supply / Pocketed */

  /* Typography */
  --font-display: 'Oswald', 'Barlow Condensed', system-ui, sans-serif;
  --font-body: 'Inter', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace;
}

```

* **Borders & Elevation:** Prefer sharp `1.5px solid var(--ink-primary)` editorial framing and `2px` corner radius over soft shadows or heavy gradients. Keep every touch target `≥ 44×44 px`.

## 2. Portrait Mobile Layout, Division-on-Map Rendering & Touch Ergonomics

### Screen Anatomy (Main Play View)

1. **Top Masthead Bar (`52px` height):**  
     
    * Left: Mini `★★★★★` star-ring icon \+ `TURN 12 • AUG 22, 1944`  
       
    * Right: Weather icon (`CLEAR`) \+ compact stat pills (`AIR 6`, `FUEL 72%`, `VP 35/100`)  
       
    * Tap masthead to open full **VP & Trust Summary** modal.

   

2. **Interactive `30×38` Hex Map Viewport (Flexible middle canvas):**  
     
    * **Pinch-to-zoom** (`0.75×` Theater Overview ↔ `2.2×` Tactical Order View) \+ **1-finger inertia pan**.  
       
    * **Semantic Zoom & `VIEW: DIVISIONS` Lens:**  
       
        * **Overview Zoom (`< 1.3×`):** Formations collapse cleanly into **Corps HQ counters** with small stacked division pips underneath so the theater stays uncluttered.  
         
        * **Tactical Zoom (`≥ 1.3×`), Corps Selection, or `VIEW: DIVISIONS` Toggle:** Every attached **Division renders on its own `(col, row)` hex** showing its compact **Historical Shoulder Patch SVG** \+ `[ATK-DEF-MOV]` strip, connected by **thin dashed navy command tether lines** back to its **Corps HQ** badge.

     

    * **Corps Command Radius (`3 hexes`):** Selecting a Corps HQ highlights its **3-hex Command Radius** in a subtle pale-navy outline. Divisions inside the radius fight at `100%` command efficiency; divisions straying `> 3 hexes` show an amber tether and incur **`−20%` Out-of-Command** penalty (exempt: Airborne divisions on an active Drop Order).  
       
    * **Floating Pills inside Map:** Top-right **`VIEW: DIVISIONS / CORPS`** toggle \+ Sector Jump (`NORTH / CENTER / SOUTH`); bottom-right Layer Toggle (`TERRAIN / SUPPLY / AIR & RECON`).  
       
    * **Dual-Speed Tap Controls (Prevents Mobile Micro Fatigue):**  
       
        * **Tap an individual Division** → move/attack hex-by-hex with precision (`Odds Preview Strip` on adjacent enemies).  
         
        * **Tap a Corps HQ** → move the HQ *or* issue a **Standing Corps Order** (`Advance Toward Hex`, `Hold Sector`, `Refit`) so its attached divisions execute automatically without requiring 40 individual clicks every turn.

   

3. **Tabbed Slide-Up Corps / Division Inspector Drawer (Collapsible bottom sheet):**  
     
    * Header bar (`ink-primary` fill, white text): **Corps Insignia SVG** \+ `V US CORPS • GEN. GEROW` \+ close `×`.  
       
    * **3 Clean Tabs** (Option C style, crimson active underline):  
       
        * **`UNITS`:** Vertical list of attached divisions (up to 5). Each row shows **Divisional Patch SVG** (`28×28`), Name, Sector tag (`FRONT: SAINT-LÔ` / `RESERVE`), and monospace stat strip (`STR 94% | EFF 88% | SUP 92% [10-6-4]`). Tap a row to focus that division on the map, `REINFORCE`, or `TRANSFER`.  
         
        * **`POSTURE`:** 4 crisp ink-bordered buttons (`ASSAULT`, `STANDARD`, `HOLD`, `REFIT`) \+ `FUEL PRIORITY` (`LOW / NORM / HIGH`) \+ `STANDING ORDER` toggle \+ `VISIT` (`Commander's Flight 1/1`).  
         
        * **`AIR`:** `+ / −` stepper to attach `0–2` Air Wings to this Corps (supports all divisions inside its 3-hex command radius), or trigger **Airborne Drop** for an attached airborne division.

   

4. **Fixed Bottom Action Dock (`56px` height, 4 equal ink-bordered cells):**  
     
    * `SITREP` (unread badge dot when new cable arrives)  
       
    * `STAFF` (General Staff, Trust gauges, Press Posture, Army Group boundaries)  
       
    * `SUPPLY` (Red Ball Shipping Mix sliders, Ordnance Requisition Queue, Strategic Bombing / Missions)  
       
    * `END TURN` (crimson-bordered primary CTA; advances deterministic tick)

### Dedicated Overlays (Zero Clutter)

* **Turn 0 Wizard (3 quick screens):** `1. General Staff (with 1-tap Historical Default)` → `2. Overlord Launch Order (Site / Dragoon / Jun 6 vs 19)` → `3. Launch Campaign`.  
    
* **Morning SITREP Overlay:** Styled like a 1944 SHAEF teletype sheet (`SHAEF • SECRET • DATE`). Top strip: Weather \+ Supply Pulse \+ Battle Recap chips. Below: `0–1` actionable **Teleprinter Dispatch** with stamped reply buttons (`APPROVE / DENY / COMPROMISE`).

## 3. Deterministic Turn-Based Simulation Engine

Separate the **headless TypeScript simulation engine** completely from React/Canvas rendering:

### Core Architecture Rules

* **Zero `Math.random()` or DOM calls inside `src/engine/`:** Every random roll (weather, combat variance `0.90..1.10`, Remagen bridge roll) pulls from an injected **Mulberry32 `SeededRNG`** whose internal seed state is saved inside `CampaignState`.  
    
* **Immutable `OrderPacket` Queue:** The UI emits typed order objects (`MOVE_DIVISION`, `ATTACK_HEX`, `MOVE_CORPS_HQ`, `SET_CORPS_STANDING_ORDER`, `SET_POSTURE`, `ASSIGN_AIR`, `TRANSFER_DIV`, `REPLY_DISPATCH`, `COMMANDER_VISIT`, `END_TURN`). The engine validates phase legality before mutating state.  
    
* **Deterministic Turn Resolution Pipeline (End-of-Turn Tick):**  
    
    1. `EXECUTE_STANDING_CORPS_ORDERS` (auto-moves divisions under Corps Standing Orders that weren't manually moved)  
       
    2. `RESOLVE_PLAYER_COMBAT` (supports multi-division converging attacks on one enemy hex; computes command radius, odds, losses, fatigue, retreats, surrenders, VP flips, Remagen check)  
       
    3. `UPDATE_SUPPLY_AND_POCKETS` (BFS from active ports/railheads to Corps HQs and Divisions, Scheldt check, pocket attrition)  
       
    4. `RUN_OB_WEST_AI` (doctrine check, reinforcements, Corps-coordinated division positioning & counterattacks, Luftwaffe shield)  
       
    5. `ADVANCE_CALENDAR_AND_WEATHER` (+7 days, seasonal weather table, air wing pool refresh)  
       
    6. `COMPUTE_LOGISTICS_AND_TRUST` (Red Ball mix, requisition progress, Strategic Bombing appeasement, Press Posture, G-5 rail repair)  
       
    7. `EVALUATE_DISPATCH_TRIGGERS` & `CHECK_VICTORY_AND_AUTOSAVE` (max 1 actionable cable respecting 4-turn cooldowns → serialize canonical JSON to `localStorage`)

### Save-State & Replay Integrity

* Persist full `CampaignState` \+ `rngState` \+ `schemaVersion` into `localStorage` under `eisenhower_save_v1` at the end of every turn (plus a 1-slot `UNDO_LAST_ORDER` snapshot during the Operational Phase before combat resolves).  
    
* Export/Import JSON save string button in Settings for playtesting and bug reporting.

## 4. OB West AI — Theater Doctrine State Machine (Corps-Coordinated)

To keep the browser AI fast and smart with **individual division hexes**, OB West plans at **Corps level first** (assigning each Corps HQ a sector anchor), then positions its **3–4 attached divisions** inside that HQ's 3-hex command radius.

### Doctrine Transitions (Evaluated Each AI Turn)

1. **`mobile_delay` (Turns 1–12 or while Paris/Seine holds):**  
     
    * Infantry divisions hold bocage/river lines; **I SS / XLVII Panzer divisions** counterattack overextended or `low_fuel` Allied spearheads.  
       
    * If **Operation Dragoon** lands (or northern front breaks past the Seine), **Army Group G** (`LXII`, `IV Luftwaffe`) withdraws north up the Rhône Valley toward **Metz / Belfort**.

   

2. **`westwall_defense` (Triggered once Allies approach Belgium/Westwall or Paris falls):**  
     
    * Pulls surviving Corps behind the **Westwall / Rhine / Antwerp Scheldt** hexes, prioritizing `Hold / Dig In` on `westwall`, `urban`, and river-crossing tiles.  
       
    * Actively garrisons **Scheldt estuary hexes** `(18,7)`, `(18,8)` to keep Antwerp closed.

   

3. **`winter_counterstroke` (Turns 23–28, Dec–Jan, if `Overcast` or `Snow` weather & Panzer reserves ready):**  
     
    * Concentrates **5th & 6th Panzer Armies** near the **Ardennes / Bastogne** sector, switches to `Assault` under bad weather, and triggers *Operation Bodenplatte* once if Luftwaffe Readiness ≥ 70.

   

4. **`collapse` (Triggered if Allies cross the Rhine in force or Axis avg strength \< 35%):**  
     
    * All surviving divisions screen **Cologne** and the **Ruhr** (`25 VP`) to run out the clock to May 8, 1945.

### Per-Division Utility Scoring (Inside Corps HQ Command Radius)

* **\+40** Hold threatened VP city or **Scheldt estuary** hex  
    
* **\+30** Retreat out of imminent encirclement (`≤ 1` open supply neighbor)  
    
* **\+25** Occupy `westwall`, `urban`, or behind-river hex within 3 hexes of Corps HQ  
    
* **\+20** Counterattack adjacent `low_fuel` / `out_of_supply` Allied division when combined odds ≥ `1.2 : 1`  
    
* **−25** Move outside own Corps HQ's 3-hex command radius  
    
* **−35** Move into open `clear` hex under `Clear` weather (exposes unit to Allied air interdiction)

## 5. Recommended Tech Stack & Repo Layout (Antigravity)

* **Framework:** **React 19 \+ TypeScript \+ Vite** (fast static build, zero backend required, PWA-ready).  
    
* **Styling:** **Tailwind CSS** wired directly to the Editorial Military Atlas CSS tokens above.  
    
* **Map Renderer:** **HTML5 Canvas** (terrain/grid/rivers/command tethers) \+ crisp SVG overlay for Corps HQs, Division counters, and `<UnitInsignia />` badges for locked 60fps mobile pan/zoom across 1,140 hexes.  
    
* **Automated Verification (`node --test`):** Headless test suite verifying BFS supply tracing, ZOC blocking, 3-hex command radius checks, deterministic replay hashes, Turn 0 landing variants, and a 48-turn AI soak test.

```
src/
  engine/           # Pure headless TS (zero DOM/React)
    types.ts        # Schemas from Docs 02, 03, 04
    rng.ts          # Mulberry32 SeededRNG
    hexMath.ts      # Odd-q <-> axial coords, distance, ZOC, BFS supply
    combat.ts       # Multi-division odds calculator, terrain/river/air/staff mods
    aiObWest.ts     # OB West Doctrine State Machine (Corps HQ + Division scorer)
    dispatches.ts   # Reactive teleprinter trigger engine
    turnLoop.ts     # Deterministic 7-step end-of-turn pipeline
  data/
    mapWesternFront.ts  # 30x38 hex map data & city anchors
    oobAllies.ts        # Allied Corps HQs, named divisions & reinforcements
    oobAxis.ts          # Axis Corps HQs, named divisions & reserves
    staffRoster.ts      # 6-slot SHAEF General Staff definitions
    insignias.ts        # Procedural SVG InsigniaSpec catalog (Doc 04)
  ui/
    MapViewport.tsx     # Pinch-zoom/pan hex map + semantic Corps/Division lens
    CorpsDrawer.tsx     # Option C tabbed drawer (UNITS / POSTURE / AIR)
    SitrepModal.tsx     # Morning Briefing & Teleprinter Dispatch inbox
    HqSupplyDrawer.tsx  # Staff, Press Posture, Red Ball Mix, Requisitions
    TurnZeroWizard.tsx  # Staff + Overlord Launch Order onboarding
    UnitInsignia.tsx    # Shared <svg viewBox="0 0 64 64"> badge renderer

```


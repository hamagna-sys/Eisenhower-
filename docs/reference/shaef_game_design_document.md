# SHAEF Mechanics — Structured Game Design Document for Google Antigravity

This document is an execution-ready, milestone-by-milestone **Game Design & Engineering Specification** formatted for **Google Antigravity** to implement the **SHAEF (Supreme Headquarters Allied Expeditionary Force)** coalition command simulation (1944–1945 European Theater of Operations).  
Grounded in the historical command monograph (*Supreme Allied Commander: Eisenhower at SHAEF, 1944–1945*) and structured using Antigravity's guardrail-first, milestone-gated format.  
\---

## 0. Non-Negotiable Architectural Guardrails

Before editing or generating code, enforce these five rules across the entire build:

1. **Strictly DOM-Free Core Simulation**: All SHAEF phase logic, command hierarchy resolution, logistics graphs, deception state, and AI doctrine must reside inside a headless core module with zero references to `window`, `document`, `canvas`, or `localStorage`.  
2. **100% Deterministic Simulation**: Every intelligence intercept roll, Double-Cross deception check, command friction event, supply attrition roll, and AI decision must use an injected `SeededRNG`. Never call `Math.random()`.  
3. **Event-Driven State Transitions**: Engine methods mutate game state and return an ordered `GameEvent[]` array. UI, audio, and animation layers consume events rather than coupling into simulation logic.  
4. **Data-Driven Doctrine & OOB**: All commanders, army groups, ports, supply corridors, and deception operations are loaded from declarative data packs rather than hardcoded inside UI or AI routines.  
5. **Milestone-Gated Verification**: Every milestone must pass its headless Node.js unit/integration test gate (`node --test`) before proceeding to the next step.

\---

## 1. Turn Structure & Game Phases

Each game turn represents **1 operational week** (spanning pre-D-Day preparation through V-E Day, 1944–1945). Turns execute in **7 deterministic phases**:

### Phase 1: Strategic Intelligence & Deception (`INTELLIGENCE`)

* **Operation Fortitude (North & South)**: Player allocates radio traffic, dummy formations (FUSAG), and air reconnaissance across target theaters (Norway, Pas-de-Calais, Normandy).  
* **Double-Cross (XX Committee) Check**: Evaluates captured-agent credibility (e.g., *Garbo*) against German counter-intelligence suspicion.  
* **Ultra Signals Intelligence**: Decrypts Enigma intercepts to reveal German reserve posture (e.g., Fifteenth Army lock state north of the Seine) with confidence bands.

### Phase 2: Coalition Directive & Command Allocation (`DIRECTIVE`)

* **Combined Chiefs of Staff (CCS) Constraints**: Applies periodic political/strategic mandates (e.g., capture Antwerp, maintain broad-front pressure).  
* **Command Authority & Political Capital**: Player spends SHAEF Command Points (CP) to issue directives, arbitrate disputes between subordinate commanders, or reassign priority supplies.

### Phase 3: Logistics & Supply Network (`LOGISTICS`)

* **Port & Beachhead Throughput**: Calculates tonnage capacity across Mulberry harbors, captured Channel ports, and major hubs (e.g., Antwerp, accounting for clearing delays such as the Scheldt Estuary).  
* **Red Ball Express Corridor**: Allocates truck convoy capacity along one-way loop routes from Normandy to advancing armies, factoring in distance attrition and bridge/rail repair status.  
* **Fuel, Ammo & Rations Distribution**: Propagates supply tokens down the command chain; deficits trigger combat/movement penalties and force operational pauses.

### Phase 4: Operational Planning & Orders (`PLANNING`)

* Player sets operational posture (`ADVANCE`, `ASSAULT`, `HOLD`, `REFIT`, `FEINT`) for Army Groups and assigns priority axes (Broad Front vs. Narrow Front thrust).  
* Air superiority and interdiction sorties are assigned to regions (targeting rail yards, bridges, or close air support).

### Phase 5: Operational Execution & Combat (`EXECUTION`)

* Resolves movement, breakthrough attempts, river crossings, and pocket encirclements (e.g., Falaise Pocket).  
* Evaluates subordinate commander initiative modifiers (aggressive vs. methodical execution) and supply cutoff checks.

### Phase 6: Enemy Reaction & OKW Counter-AI (`AI_REACTION`)

* Executes the deterministic German High Command (OKW) AI Doctrine (see Section 2\) to redeploy armored reserves, contest ports, launch counter-offensives, or fall back to defensive lines.

### Phase 7: Civil Affairs, Stabilization & Audit (`G5_AUDIT`)

* **SHAEF G-5 Civil Affairs**: Tracks liberated territory stability, rail/bridge restoration progress, civilian relief load, and occupation readiness.  
* **End-of-Turn Snapshot**: Logs victory points, coalition cohesion, and supply efficiency into the deterministic event log.

\---

## 2. AI Architecture & Doctrine ("AI Doc")

### 2.1 Enemy AI: OKW / Wehrmacht High Command

The OKW AI uses a **Utility-Weighted State Machine** driven by incomplete intelligence (it reads the player's **Deception Illusion State**, not ground truth):

* **Deception Fixation (`FORTITUDE_LOCK`)**: While the FUSAG believability score exceeds the OKW skepticism threshold, the AI retains key mobile/garrison formations (e.g., Fifteenth Army) in the Pas-de-Calais or Norway even after Normandy landings begin.  
* **Ultra Counter-Check**: Each turn without confirming sightings degrades the illusion score; heavy Allied air recon on Pas-de-Calais and *Garbo* agent successes restore it.  
* **Reserve Commitment Threshold**: Mobile Panzer reserves commit to a breach only when:  
    * `threatScore(sector) > commitmentThreshold`, AND  
    * `sector === perceivedMainEffort` OR `deceptionLockBroken === true`.  
* **Logistics Denial Priority**: When losing ground, the AI prioritizes demolishing rail bridges and holding deep-water port approaches (e.g., Scheldt Estuary / Antwerp) to trigger Allied supply crises.

### 2.2 Subordinate Allied Commander AI (Friction & Initiative)

Each senior subordinate operates with a deterministic **Doctrine Profile** (`aggression`, `caution`, `logisticsSensitivity`, `egoFriction`):

| Commander | Primary Command | Doctrine Profile | Friction / Special Mechanic |
| ----- | ----- | ----- | ----- |
| **Montgomery** | 21st Army Group | High Caution, Methodical | Prefers set-piece battles & full supply buildup; resists narrow-front subordination without CP cost. |
| **Bradley** | 12th Army Group | Balanced, Reliable | Low ego friction; acts as stabilizing buffer between Montgomery and Patton. |
| **Patton** | 3rd Army | High Aggression, Fast | Can exploit breakthroughs automatically; consumes extra Red Ball Express fuel; risks overextension and FUSAG cover penalty. |

* **Friction Check**: When a player orders a commander to execute an action contradicting their doctrine (e.g., halting Patton or forcing Montgomery into a hasty assault), trigger a `COMMAND_FRICTION` check. Resolution requires spending SHAEF Command Points (CP), accepting a Coalition Cohesion penalty, or allowing a delayed/modified execution.

\---

## 3. Command Relationships & Hierarchy

SHAEF functions as an integrated Anglo-American coalition tree. All orders, intelligence, and supply flow along this directed acyclic graph (DAG):  
`Combined Chiefs of Staff (CCS) [Strategic Mandates & Victory Conditions]`  
  `└── SHAEF (Eisenhower) [Command Points, Coalition Cohesion, Deception, G-5]`  
        `├── 21st Army Group (Montgomery) [British/Canadian — Northern Axis, Channel Ports, Antwerp]`  
        `│     ├── First Canadian Army`  
        `│     └── Second British Army`  
        `├── 12th Army Group (Bradley) [US — Central Axis, Breakout & Envelopment]`  
        `│     ├── First US Army (Hodges)`  
        `│     └── Third US Army (Patton)`  
        `└── 6th Army Group (Devers) [US/French — Southern Axis, DRAGOON Linkup]`

### Exhaustive Allied Army & Corps Commanders (Northwest Europe, 1944–1945)

#### Army-Level Commanders

* **United States**  
    * **First U.S. Army** — Lt. Gen. Omar N. Bradley (to Aug 1944); Gen. Courtney H. Hodges (Aug 1944 – May 1945\)  
    * **Third U.S. Army** — Gen. George S. Patton Jr. (Aug 1944 – May 1945\)  
    * **Seventh U.S. Army** — Lt. Gen. Alexander M. Patch (Mar 1944 – May 1945\)  
    * **Ninth U.S. Army** — Lt. Gen. William H. Simpson (May 1944 – May 1945\)  
    * **Fifteenth U.S. Army** — Lt. Gen. Leonard T. Gerow (Jan 1945 – May 1945; rear/occupation/sector holding)  
* **United Kingdom**  
    * **Second British Army** — Lt. Gen. Sir Miles C. Dempsey (Jan 1944 – Aug 1945\)  
* **Canada**  
    * **First Canadian Army** — Gen. H. D. G. "Harry" Crerar (Mar 1944 – Jul 1945); Lt. Gen. Guy G. Simonds (Acting, Sep – Nov 1944\)  
* **France**  
    * **First French Army** (*1re Armée*, formerly *Armée B*) — Gen. Jean de Lattre de Tassigny (Sep 1944 – Aug 1945\)  
* **Combined Airborne**  
    * **First Allied Airborne Army** — Lt. Gen. Lewis H. Brereton (Aug 1944 – May 1945\)

#### Corps-Level Commanders

* **United States Corps**  
    * **III Corps** — Maj. Gen. John Millikin (to Mar 1945); Maj. Gen. James A. Van Fleet (Mar – May 1945\)  
    * **V Corps** — Maj. Gen. Leonard T. Gerow (to Jan 1945); Maj. Gen. Clarence R. Huebner (Jan – May 1945\)  
    * **VI Corps** — Maj. Gen. Lucian K. Truscott Jr. (to Oct 1944); Maj. Gen. Edward H. Brooks (Oct 1944 – May 1945\)  
    * **VII Corps** — Maj. Gen. J. Lawton Collins (to May 1945\)  
    * **VIII Corps** — Maj. Gen. Troy H. Middleton (to May 1945\)  
    * **XII Corps** — Maj. Gen. Gilbert R. Cook (to Aug 1944); Maj. Gen. Manton S. Eddy (Aug 1944 – Apr 1945); Maj. Gen. Stafford LeRoy Irwin (Apr – May 1945\)  
    * **XIII Corps** — Maj. Gen. Alvan C. Gillem Jr. (to May 1945\)  
    * **XV Corps** — Maj. Gen. Wade H. Haislip (to May 1945\)  
    * **XVI Corps** — Maj. Gen. John B. Anderson (to May 1945\)  
    * **XVIII Airborne Corps** — Maj. Gen. Matthew B. Ridgway (Aug 1944 – May 1945\)  
    * **XIX Corps** — Maj. Gen. Charles H. Corlett (to Oct 1944); Maj. Gen. Raymond S. McLain (Oct 1944 – May 1945\)  
    * **XX Corps** — Maj. Gen. Walton H. Walker (to May 1945\)  
    * **XXI Corps** — Maj. Gen. Frank W. Milburn (to May 1945\)  
    * **XXII Corps** — Maj. Gen. Ernest N. Harmon (1945)  
    * **XXIII Corps** — Maj. Gen. Hugh J. Gaffey (1945)  
* **British Corps**  
    * **I Corps** — Lt. Gen. Sir John T. Crocker (1943 – May 1945\)  
    * **VIII Corps** — Lt. Gen. Sir Richard N. O'Connor (Jan – Dec 1944); Lt. Gen. Sir Evelyn H. Barker (Dec 1944 – 1946\)  
    * **XII Corps** — Lt. Gen. Sir Neil M. Ritchie (1944 – May 1945\)  
    * **XXX Corps** — Lt. Gen. Gerard C. Bucknall (Jan – Aug 1944); Lt. Gen. Sir Brian G. Horrocks (Aug 1944 – May 1945\)  
    * **I Airborne Corps** — Lt. Gen. Sir Frederick A. M. Browning (1944)  
* **Canadian Corps**  
    * **I Canadian Corps** — Lt. Gen. Charles Foulkes (returned from Italy under First Canadian Army, Feb/Mar – Jul 1945\)  
    * **II Canadian Corps** — Lt. Gen. Guy G. Simonds (Jan 1944 – May 1945); Maj. Gen. Charles Foulkes (Acting, Sep – Nov 1944\)  
* **French Corps**  
    * **1st Army Corps** (*1er Corps d'Armée*) — Gen. Henri Martin (to Aug 1944); Gen. Émile Béthouart (Aug 1944 – Jul 1945\)  
    * **2nd Army Corps** (*2e Corps d'Armée*) — Gen. Edgard de Larminat (to Aug 1944); Gen. Joseph de Goislard de Monsabert (Aug 1944 – Jul 1945\)

### Relationship Rules

* **Coalition Cohesion (`0..100`)**: Represents Anglo-American political unity. Favoring one nationality exclusively in supply priority or command mandates reduces cohesion; dipping below `40` triggers CCS intervention penalties (reduced CP per turn).  
* **Span of Control**: SHAEF can actively micromanage a limited number of directives per turn without CP surcharge; beyond that, subordinate AI doctrine governs local execution.  
* **Broad Front vs. Narrow Front**: Shifting to a Narrow Front thrust concentrates Red Ball Express fuel into one Army Group (`+combatPower`, `-supplyDrain` elsewhere) but triggers a `COHESION_PENALTY` and `FLANK_EXPOSURE` check on adjacent Army Groups.

\---

## 4. Core Data Schemas (TypeScript Reference)

`type TurnPhase =`  
  `| "INTELLIGENCE"`  
  `| "DIRECTIVE"`  
  `| "LOGISTICS"`  
  `| "PLANNING"`  
  `| "EXECUTION"`  
  `| "AI_REACTION"`  
  `| "G5_AUDIT";`

`interface CommanderProfile {`  
  `id: string;`  
  `name: string;`  
  `nationality: "US" | "UK" | "CA" | "FR";`  
  `aggression: number;           // 0..100`  
  `caution: number;              // 0..100`  
  `logisticsSensitivity: number; // 0..100`  
  `egoFriction: number;          // 0..100`  
  `preferredPosture: "ADVANCE" | "ASSAULT" | "HOLD" | "REFIT";`  
`}`

`interface DeceptionState {`  
  `fortitudeNorthScore: number;  // 0..100`  
  `fortitudeSouthScore: number;  // 0..100`  
  `doubleCrossCredibility: number; // 0..100`  
  `okwSkepticism: number;        // 0..100`  
  `fifteenthArmyLocked: boolean;`  
`}`

`interface SupplyNode {`  
  `id: string;`  
  `type: "BEACHHEAD" | "PORT" | "DEPOT" | "BRIDGE" | "RAIL_HUB";`  
  `capacityTons: number;`  
  `damagePct: number;            // 0..100`  
  `controlledBy: "ALLIED" | "AXIS";`  
  `portCleared: boolean;         // e.g., Antwerp requires Scheldt cleared`  
`}`

`interface GameEvent {`  
  `turn: number;`  
  `phase: TurnPhase;`  
  `type: string;`  
  `payload: Record<string, unknown>;`  
`}`  
\---

## 5. Antigravity Implementation Milestones & Verification Gates

### Milestone 1: Headless Core & Phase State Machine

* **Scope**: Implement `SeededRNG`, `GameState`, `TurnPhase` transition engine, and event log emission.  
* **Verification Gate**: `node --test` confirms strict 7-phase cycling, zero DOM references, and 100% reproducible state hashes for identical seeds.

### Milestone 2: Intelligence, Deception & Ultra Module

* **Scope**: Implement `FORTITUDE_NORTH`, `FORTITUDE_SOUTH`, Double-Cross credibility decay/boost, and Ultra intercept confidence output.  
* **Verification Gate**: Unit tests verify `fifteenthArmyLocked` remains `true` while credibility \> threshold and unlocks deterministically when skepticism crosses threshold.

### Milestone 3: Red Ball Express & Port Throughput Graph

* **Scope**: Implement flow propagation from beachheads/ports through `SupplyNode` edges to Army Groups, modeling Antwerp clearing delay and rail demolition attrition.  
* **Verification Gate**: Tests verify supply starvation triggers combat penalties and clearing a major port immediately boosts downstream tonnage.

### Milestone 4: Command Hierarchy & Coalition Friction Engine

* **Scope**: Implement the CCS → SHAEF → Army Group → Army tree, `CommanderProfile` friction checks, CP spending, and Coalition Cohesion tracking.  
* **Verification Gate**: Tests verify issuing a counter-doctrine order fires a `COMMAND_FRICTION` event and Broad vs. Narrow Front shifts apply correct cohesion deltas.

### Milestone 5: OKW Counter-AI & G-5 Civil Affairs Audit

* **Scope**: Implement the utility-weighted OKW AI reading only `DeceptionState` (no omniscient cheating) plus G-5 stabilization and V-E Day victory scoring.  
* **Verification Gate**: Run 50 headless simulated full campaigns with fixed seeds; assert zero unhandled exceptions, zero NaN values, and balanced outcome distribution.

\---

## 6. Allied Insignia & Heraldry Data Pack (OOB Visual Specification)

To preserve **Guardrail 1 (Strictly DOM-Free Core Simulation)** and **Guardrail 4 (Data-Driven Doctrine & OOB)**, all unit insignia are defined as declarative metadata records referenced by `insigniaId`. The headless simulation stores only `insigniaId`; UI, map counters, and unit dossiers resolve visual assets (SVG/PNG sprites) strictly in the presentation layer.

### 6.1 Supreme Command & Army Groups

| Formation | Nationality | Insignia / Formation Sign Description | Primary Colors | `insigniaId` |
| ----- | ----- | ----- | ----- | ----- |
| **SHAEF** | Allied | Kite shield with flaming Crusader sword on black field, surmounted by an Allied-flag rainbow and sky-blue band of peace | Black, Gold, Red, Blue, White, Sky Blue | `ins_shaef` |
| **21st Army Group** | UK / CA | Blue shield bearing a golden lion/cross or traditional blue/red crossed-swords formation sign (red-blue diagonal with gold lions) | Red, Royal Blue, Gold | `ins_21ag` |
| **12th Army Group** | US | Five-sided downward-pointing arrowhead pentagon: red top trapezoid, narrow white center bar, blue inverted base triangle | Red, White, Blue | `ins_12ag` |
| **6th Army Group** | US / FR | Shield/patch combining US red/white/blue chevron elements with French tricolor (vertical red/white/blue) or yellow/blue shield | Red, White, Blue, Gold | `ins_6ag` |
| **FUSAG (Fortitude Phantom)** | US (Dummy) | Deception-only formation icon; styled as standard US Army Group ghost/dashed wireframe counter in UI | Dashed Blue / Ghost Gray | `ins_fusag_dummy` |

### 6.2 Field Armies

| Formation | Parent Army Group | Insignia / Formation Sign Description | `insigniaId` |
| ----- | ----- | ----- | ----- |
| **First US Army** | 12th Army Group | Large black block letter "A" on olive-drab background (with optional red/white lower bar) | `ins_us_1a` |
| **Third US Army** | 12th Army Group | Blue circle with white letter "A" enclosed inside a red letter "O" | `ins_us_3a` |
| **Ninth US Army** | 12th Army Group | Red octagon rimmed in white containing a white number "9" | `ins_us_9a` |
| **Seventh US Army** | 6th Army Group | Yellow triangle with blue center bar and red inverted triangle forming a "7" / "A" | `ins_us_7a` |
| **First Canadian Army** | 21st Army Group | Red-black-red horizontal rectangle with gold maple leaf emblem (HQ) | `ins_ca_1a` |
| **Second British Army** | 21st Army Group | Blue shield with red cross superimposed on white cross (Crusader shield motif) | `ins_uk_2a` |
| **First French Army** | 6th Army Group | "Rhin et Danube" shield: red/white/blue French tricolor with silver/gold wavy river and mountains | `ins_fr_1a` |

### 6.3 Allied Corps Insignia

| Corps | Nationality | Commander (Ref.) | Insignia / Formation Sign Description | `insigniaId` |
| ----- | ----- | ----- | ----- | ----- |
| **V Corps (US)** | US | Gerow | Blue pentagon with white border and radiating white lines dividing 5 segments | `ins_us_v_corps` |
| **VII Corps (US)** | US | Collins | Blue circle with a white seven-pointed star | `ins_us_vii_corps` |
| **VIII Corps (US)** | US | Middleton | Blue octagon with a white figure "8" | `ins_us_viii_corps` |
| **XII Corps (US)** | US | Eddy / Irwin | Blue/gold shield with stylized Roman numeral XII / arrowhead motif | `ins_us_xii_corps` |
| **XIX Corps (US)** | US | Corlett / McLain | White tomahawk on a blue/red circular/hexagonal field | `ins_us_xix_corps` |
| **XX Corps (US)** | US | Walker | Divided red, white, and blue chevron/shield ("Ghost Corps") | `ins_us_xx_corps` |
| **XVI Corps (US)** | US | Anderson | Dark blue shield with red/white stylized "16" / chevrons | `ins_us_xvi_corps` |
| **XVIII Airborne Corps (US)** | US | Ridgway | Dark blue square with white airborne dragon head & "AIRBORNE" tab | `ins_us_xviii_abn` |
| **I Corps (UK)** | UK | Crocker | White vertical spearhead/triangle on a red/black square | `ins_uk_1_corps` |
| **VIII Corps (UK)** | UK | O'Connor / Barker | White rearing horse (or black/red Knight) on red square | `ins_uk_8_corps` |
| **XII Corps (UK)** | UK | Ritchie | Black square with stylized green tree / white shield | `ins_uk_12_corps` |
| **XXX Corps (UK)** | UK | Horrocks | Black/dark square with rampant wild boar in white/red circle | `ins_uk_30_corps` |
| **II Canadian Corps** | CA | Simonds | Blue-and-black horizontal split rectangle with gold Canadian maple leaves | `ins_ca_2_corps` |
| **I French Corps** | FR | Béthouart | French tricolor shield with gold/red Cross of Lorraine / corps numeral | `ins_fr_1_corps` |
| **II French Corps** | FR | de Goislard de Monsabert | French tricolor shield with red/blue star and corps numeral | `ins_fr_2_corps` |

### 6.4 Key Divisional Insignia (Representative OOB Set)

| Division | Type | Nationality | Insignia / Nickname | `insigniaId` |
| ----- | ----- | ----- | ----- | ----- |
| **1st Infantry Division** | Infantry | US | Red "1" on olive-drab shield ("Big Red One") | `ins_us_1id` |
| **2nd Infantry Division** | Infantry | US | White star and Native American profile on black shield ("Indianhead") | `ins_us_2id` |
| **4th Infantry Division** | Infantry | US | Four green ivy leaves radiating from center ("Ivy") | `ins_us_4id` |
| **29th Infantry Division** | Infantry | US | Blue-and-gray yin-yang circle ("Blue and Gray") | `ins_us_29id` |
| **82nd Airborne Division** | Airborne | US | Red square with blue circle & white "AA" ("All American") \+ "AIRBORNE" tab | `ins_us_82abn` |
| **101st Airborne Division** | Airborne | US | Black shield with white screaming bald eagle head ("Screaming Eagle") \+ "AIRBORNE" tab | `ins_us_101abn` |
| **2nd Armored Division** | Armored | US | Yellow/red/blue triangle ("Hell on Wheels") with "2" | `ins_us_2ad` |
| **3rd Armored Division** | Armored | US | Yellow/red/blue triangle ("Spearhead") with "3" | `ins_us_3ad` |
| **4th Armored Division** | Armored | US | Yellow/red/blue triangle ("Breakthrough") with "4" | `ins_us_4ad` |
| **7th Armoured Division** | Armoured | UK | Red jerboa on white circle ("Desert Rats") | `ins_uk_7ad` |
| **11th Armoured Division** | Armoured | UK | Black charging bull on yellow square | `ins_uk_11ad` |
| **Guards Armoured Division** | Armoured | UK | Red/blue shield with an "ever-open eye" | `ins_uk_guards_ad` |
| **3rd Infantry Division** | Infantry | UK | Three interlocking triangles (red/black/red) | `ins_uk_3id` |
| **6th Airborne Division** | Airborne | UK | Light-blue Pegasus & Bellerophon on maroon square | `ins_uk_6abn` |
| **15th (Scottish) Infantry Div.** | Infantry | UK | Rampant red lion within a yellow double tressure on blue/white | `ins_uk_15id` |
| **51st (Highland) Infantry Div.** | Infantry | UK | Red circle with blue interlocking "HD" monogram | `ins_uk_51id` |
| **2nd Canadian Infantry Div.** | Infantry | CA | Royal blue rectangle patch | `ins_ca_2id` |
| **3rd Canadian Infantry Div.** | Infantry | CA | French gray rectangle patch | `ins_ca_3id` |
| **2e Division Blindée (FR)** | Armored | FR | Map of France in blue/white/red with Cross of Lorraine | `ins_fr_2db` |

### 6.5 TypeScript Schema & Rendering Guardrails

`interface UnitInsignia {`  
  `insigniaId: string;           // e.g., "ins_us_101abn"`  
  `formationName: string;`  
  `echelon: "SUPREME_HQ" | "ARMY_GROUP" | "ARMY" | "CORPS" | "DIVISION";`  
  `nationality: "US" | "UK" | "CA" | "FR" | "ALLIED";`  
  `primaryColors: string[];      // Hex or semantic palette tokens`  
  `description: string;          // Heraldic/visual description`  
  `assetPath: string;            // Relative path resolved strictly by UI layer`  
  `isDeceptionDummy?: boolean;   // True for FUSAG ghost counters`  
`}`

### 6.6 Milestone 6: Insignia Asset Integration & Verification Gate

* **Scope**: Load `insignia.json` data pack alongside OOB definitions; attach `insigniaId` to every Army Group, Army, Corps, and Division node; render fallback NATO-symbol counters if an image asset is missing.  
* **Verification Gate**: `node --test` validates that every OOB formation resolves a non-empty `insigniaId` present in `insignia.json`, with zero broken references and zero DOM dependencies inside the headless core.

\---

## 6. Allied Corps Commander Profiles (Biographies, Personalities & Doctrines)

All profiles align with the `CommanderProfile` schema (`aggression`, `caution`, `logisticsSensitivity`, `egoFriction`, `preferredPosture`) for declarative OOB loading.

### 6.1 United States Corps Commanders

#### III Corps

* **Maj. Gen. John Millikin** (to Mar 1945\) — *Bio*: Regular Army cavalryman who led III Corps into the Battle of the Bulge (relief of Bastogne flank) and the Remagen bridgehead. *Personality*: Steady, traditional, loyal to Patton; cautious when facing uncharted logistics. *Doctrine*: `aggression: 55, caution: 60, logisticsSensitivity: 65, egoFriction: 20, preferredPosture: "ADVANCE"`. Favors methodical armored-infantry coordination and secure flanks before committing reserves.  
* **Maj. Gen. James A. Van Fleet** (Mar–May 1945\) — *Bio*: Battle-hardened infantry leader promoted from the 90th Division after Utah Beach and Metz. *Personality*: Tough, blunt, fiercely disciplined, low tolerance for hesitation. *Doctrine*: `aggression: 80, caution: 45, logisticsSensitivity: 55, egoFriction: 25, preferredPosture: "ASSAULT"`. Excels at breaking stubborn fortified lines through relentless infantry pressure and close artillery fire.

#### V Corps

* **Maj. Gen. Leonard T. Gerow** (to Jan 1945\) — *Bio*: Commanded Omaha Beach on D-Day, the liberation of Paris, and the grueling Hürtgen Forest battles before taking Fifteenth Army. *Personality*: Polished, dutiful, calm under intense pressure, respected staff officer. *Doctrine*: `aggression: 60, caution: 55, logisticsSensitivity: 70, egoFriction: 15, preferredPosture: "ADVANCE"`. Methodical set-piece planner who prioritizes chain-of-command clarity and steady logistics.  
* **Maj. Gen. Clarence R. Huebner** (Jan–May 1945\) — *Bio*: Rebuilt the 1st Infantry Division ("Big Red One") from Omaha Beach through Aachen before succeeding Gerow at V Corps. *Personality*: Exacting, hard-nosed, meticulous disciplinarian. *Doctrine*: `aggression: 70, caution: 60, logisticsSensitivity: 65, egoFriction: 30, preferredPosture: "ASSAULT"`. Relies on rigorous training, combined-arms firepower, and disciplined consolidation.

#### VI Corps

* **Maj. Gen. Lucian K. Truscott Jr.** (to Oct 1944\) — *Bio*: Veteran of North Africa, Sicily, and Anzio who spearheaded Operation Dragoon in southern France before taking Fifth Army in Italy. *Personality*: Raspy-voiced, tough, deeply protective of his troops, unpretentious. *Doctrine*: `aggression: 80, caution: 50, logisticsSensitivity: 60, egoFriction: 30, preferredPosture: "ADVANCE"`. Masters rapid amphibious-to-pursuit transitions and flexible infantry maneuvering.  
* **Maj. Gen. Edward H. Brooks** (Oct 1944–May 1945\) — *Bio*: Former artilleryman and 2nd Armored Division commander who led VI Corps through the Vosges, Alsace, and southern Germany. *Personality*: Energetic, practical, collaborative, unflappable. *Doctrine*: `aggression: 75, caution: 50, logisticsSensitivity: 60, egoFriction: 15, preferredPosture: "ADVANCE"`. Balances armored thrusts with responsive artillery support across difficult terrain.

#### VII Corps

* **Maj. Gen. J. Lawton "Lightning Joe" Collins** (to May 1945\) — *Bio*: Guadalcanal veteran who led the capture of Cherbourg, the Operation Cobra breakout, the Battle of the Bulge counterattacks, and the Ruhr Pocket. *Personality*: Dynamic, ambitious, quick-witted, confident, occasionally abrasive with peers. *Doctrine*: `aggression: 90, caution: 35, logisticsSensitivity: 55, egoFriction: 45, preferredPosture: "ADVANCE"`. America's premier spearhead corps commander—aggressive exploitation, high tempo, and bold armored penetrations.

#### VIII Corps

* **Maj. Gen. Troy H. Middleton** (to May 1945\) — *Bio*: Former LSU dean who cleared Brittany (Brest) and held the Ardennes line through the Siege of Bastogne. *Personality*: Quiet, stoic, deeply analytical, selfless, immune to panic. *Doctrine*: `aggression: 50, caution: 75, logisticsSensitivity: 65, egoFriction: 10, preferredPosture: "HOLD"`. Master of elastic defense, terrain denial, and conserving combat power under crisis.

#### XII Corps

* **Maj. Gen. Gilbert R. Cook** (to Aug 1944\) — *Bio*: Guided XII Corps into Third Army's Normandy breakout before stepping down due to ill health. *Personality*: Professional, courteous, thoughtful staff commander. *Doctrine*: `aggression: 60, caution: 60, logisticsSensitivity: 65, egoFriction: 20, preferredPosture: "ADVANCE"`. Conventional combined-arms maneuvering with strong emphasis on staff preparation.  
* **Maj. Gen. Manton S. Eddy** (Aug 1944–Apr 1945\) — *Bio*: Former 9th Division leader who drove XII Corps across Lorraine, countered German armor at Arracourt, and helped relieve Bastogne. *Personality*: Warm, calm, deeply respected by Patton and subordinates alike. *Doctrine*: `aggression: 75, caution: 55, logisticsSensitivity: 65, egoFriction: 15, preferredPosture: "ADVANCE"`. Flexible, resilient commander equally effective in rapid pursuit and hard defensive slugfests.  
* **Maj. Gen. Stafford LeRoy Irwin** (Apr–May 1945\) — *Bio*: Artillery expert who commanded the 5th Infantry Division across France and Germany before taking XII Corps in the final push to Czechoslovakia. *Personality*: Unflamboyant, reliable, methodical. *Doctrine*: `aggression: 65, caution: 55, logisticsSensitivity: 70, egoFriction: 15, preferredPosture: "ADVANCE"`. Firepower-centric doctrine leveraging massed artillery to soften river crossings and strongpoints.

#### XIII Corps

* **Maj. Gen. Alvan C. Gillem Jr.** (to May 1945\) — *Bio*: Armor-trained general who led XIII Corps under Ninth Army across the Roer, the Rhine, and into Germany to the Elbe. *Personality*: Earnest, adaptable, cooperative, low-profile. *Doctrine*: `aggression: 70, caution: 50, logisticsSensitivity: 65, egoFriction: 15, preferredPosture: "ADVANCE"`. Integrates armor with motorized infantry for steady, well-supplied exploitation.

#### XV Corps

* **Maj. Gen. Wade H. Haislip** (to May 1945\) — *Bio*: Drove the deep envelopment of the Falaise Pocket's southern flank and spearheaded Seventh Army's dash across Alsace and Bavaria. *Personality*: Confident, genial, incisive, decisive. *Doctrine*: `aggression: 85, caution: 45, logisticsSensitivity: 60, egoFriction: 20, preferredPosture: "ADVANCE"`. Excels at wide sweeping maneuvers, deep flank drives, and maintaining momentum.

#### XVI Corps

* **Maj. Gen. John B. Anderson** (to May 1945\) — *Bio*: Commanded XVI Corps under Ninth Army during Operation Grenade and the clearance of the heavily industrialized Ruhr Pocket. *Personality*: Pragmatic, steady, detail-oriented. *Doctrine*: `aggression: 60, caution: 60, logisticsSensitivity: 70, egoFriction: 15, preferredPosture: "ASSAULT"`. Methodical urban/industrial clearing with tight logistics control.

#### XVIII Airborne Corps

* **Maj. Gen. Matthew B. Ridgway** (Aug 1944–May 1945\) — *Bio*: Former 82nd Airborne commander who led the elite airborne corps in Operation Market Garden, the Ardennes defense, and Operation Varsity across the Rhine. *Personality*: Fearless, inspiring, intensely hands-on, deeply principled. *Doctrine*: `aggression: 85, caution: 40, logisticsSensitivity: 50, egoFriction: 35, preferredPosture: "ASSAULT"`. Shock vertical envelopment, aggressive front-line leadership, and high combat grit.

#### XIX Corps

* **Maj. Gen. Charles H. Corlett** (to Oct 1944\) — *Bio*: Pacific veteran who led XIX Corps through the Normandy hedgerows, St. Lô, and the advance to the Siegfried Line before retiring due to illness. *Personality*: Quiet, pragmatic, deeply competent, unassuming. *Doctrine*: `aggression: 60, caution: 60, logisticsSensitivity: 70, egoFriction: 15, preferredPosture: "ASSAULT"`. Technical precision and methodical infantry-tank-engineer teamwork.  
* **Maj. Gen. Raymond S. McLain** (Oct 1944–May 1945\) — *Bio*: The only National Guard officer to rise to corps command in WWII; led XIX Corps across the Roer and Rhine to the Elbe. *Personality*: Energetic, approachable, fiercely dedicated, bold. *Doctrine*: `aggression: 75, caution: 45, logisticsSensitivity: 60, egoFriction: 15, preferredPosture: "ADVANCE"`. Adaptive, aggressive thrusting paired with strong morale and rapid river-crossing execution.

#### XX Corps

* **Maj. Gen. Walton H. Walker** (to May 1945\) — *Bio*: Patton's hard-driving "Ghost Corps" commander through Chartres, the brutal siege of Metz, the Saar, and Austria. *Personality*: Stocky, aggressive, loyal, impatient with delay. *Doctrine*: `aggression: 90, caution: 35, logisticsSensitivity: 50, egoFriction: 30, preferredPosture: "ADVANCE"`. Relentless high-speed pursuit and deep exploitation—fuel-hungry and willing to accept exposed flanks.

#### XXI Corps

* **Maj. Gen. Frank W. Milburn** (to May 1945\) — *Bio*: Directed the reduction of the Colmar Pocket in Alsace and drove through the Siegfried Line into southern Germany. *Personality*: Calm, workmanlike, dependable, cooperative. *Doctrine*: `aggression: 65, caution: 55, logisticsSensitivity: 65, egoFriction: 15, preferredPosture: "ASSAULT"`. Steady combined-arms reduction of fortified pockets and mountain approaches.

#### XXII Corps

* **Maj. Gen. Ernest N. Harmon** (1945) — *Bio*: Legendary "Old Gravel Voice" tank commander of the 2nd Armored Division (Celles/Bulge) elevated to XXII Corps in 1945 for Rhineland occupation and security. *Personality*: Blunt, profane, fearless, fiercely decisive. *Doctrine*: `aggression: 90, caution: 35, logisticsSensitivity: 50, egoFriction: 40, preferredPosture: "ASSAULT"`. Shock armor, immediate counterattack, and zero tolerance for passive defense.

#### XXIII Corps

* **Maj. Gen. Hugh J. Gaffey** (1945) — *Bio*: Former Third Army Chief of Staff and 4th Armored Division commander (Bastogne relief) before leading XXIII Corps in occupation/flank operations. *Personality*: Sharp, energetic, loyal to Patton, staff-savvy. *Doctrine*: `aggression: 80, caution: 45, logisticsSensitivity: 60, egoFriction: 25, preferredPosture: "ADVANCE"`. Combines armored-column tempo with disciplined staff coordination.

\---

### 6.2 British Corps Commanders

#### I Corps

* **Lt. Gen. Sir John T. Crocker** (1943–May 1945\) — *Bio*: Armored pioneer who commanded the Anglo-Canadian assault on Juno and Sword Beaches, Caen, and the flank advance to the Seine and Antwerp. *Personality*: Reserved, tough, deeply professional, personally grieving his son killed in 1944. *Doctrine*: `aggression: 60, caution: 65, logisticsSensitivity: 75, egoFriction: 25, preferredPosture: "HOLD"`. Methodical set-piece armor and infantry coordination; excels at holding critical bridgeheads.

#### VIII Corps

* **Lt. Gen. Sir Richard N. O'Connor** (Jan–Dec 1944\) — *Bio*: Hero of the 1940 desert campaign (Operation Compass); escaped Italian captivity to lead VIII Corps in Epsom, Goodwood, and the advance to the Meuse. *Personality*: Modest, courteous, intellectually sharp, chivalrous. *Doctrine*: `aggression: 75, caution: 50, logisticsSensitivity: 65, egoFriction: 15, preferredPosture: "ADVANCE"`. Favors fluid mobile warfare and indirect approaches, though constrained by Normandy terrain.  
* **Lt. Gen. Sir Evelyn H. Barker** (Dec 1944–1946) — *Bio*: Tough veteran of the 49th Division in Normandy and Le Havre who took VIII Corps for the Rhine crossing and drive to the Baltic. *Personality*: Forceful, direct, unsentimental. *Doctrine*: `aggression: 70, caution: 55, logisticsSensitivity: 70, egoFriction: 25, preferredPosture: "ASSAULT"`. Blunt, firepower-heavy assaults backed by thorough preparation.

#### XII Corps

* **Lt. Gen. Sir Neil M. Ritchie** (1944–May 1945\) — *Bio*: Former Eighth Army commander redeemed by Montgomery; led XII Corps reliably through Normandy, the Low Countries, and the Rhine crossing. *Personality*: Humble, hardworking, steady, deeply loyal to Montgomery. *Doctrine*: `aggression: 60, caution: 65, logisticsSensitivity: 75, egoFriction: 15, preferredPosture: "ADVANCE"`. Careful, attrition-conscious set-piece battles prioritizing low casualties and secure logistics.

#### XXX Corps

* **Lt. Gen. Gerard C. Bucknall** (Jan–Aug 1944\) — *Bio*: Led XXX Corps ashore at Gold Beach and through the grueling Villers-Bocage and Operation Bluecoat battles before being relieved for lack of drive. *Personality*: Affable, overly hesitant, deferential. *Doctrine*: `aggression: 40, caution: 80, logisticsSensitivity: 75, egoFriction: 15, preferredPosture: "HOLD"`. Overly methodical; struggles to exploit tactical breakthroughs quickly.  
* **Lt. Gen. Sir Brian G. Horrocks** (Aug 1944–May 1945\) — *Bio*: Charismatic desert veteran who succeeded Bucknall to lead XXX Corps' dash to Brussels/Antwerp, Operation Market Garden, and the Rhineland (Veritable). *Personality*: Enthusiastic, inspiring, theatrical, deeply humane. *Doctrine*: `aggression: 80, caution: 45, logisticsSensitivity: 65, egoFriction: 20, preferredPosture: "ADVANCE"`. High-tempo armored thrusting fueled by morale, clear briefings, and bold objectives.

#### I Airborne Corps

* **Lt. Gen. Sir Frederick A. M. "Boy" Browning** (1944) — *Bio*: Father of British airborne forces and deputy commander of First Allied Airborne Army during Operation Market Garden. *Personality*: Aristocratic, suave, ambitious, sensitive to prestige. *Doctrine*: `aggression: 75, caution: 45, logisticsSensitivity: 60, egoFriction: 50, preferredPosture: "ASSAULT"`. Bold vertical-envelopment theorist; prone to optimism on drop-zone logistics and friction with subordinate/allied peers.

\---

### 6.3 Canadian Corps Commanders

#### I Canadian Corps

* **Lt. Gen. Charles Foulkes** (Feb/Mar–Jul 1945\) — *Bio*: Commanded the 2nd Canadian Division in Normandy and briefly acted at II Canadian Corps before bringing I Canadian Corps from Italy to liberate the western Netherlands. *Personality*: Stern, methodical, politically attuned, cautious. *Doctrine*: `aggression: 55, caution: 70, logisticsSensitivity: 75, egoFriction: 35, preferredPosture: "ASSAULT"`. Set-piece attrition and meticulous operational planning; emphasizes casualty minimization and strict adherence to orders.

#### II Canadian Corps

* **Lt. Gen. Guy G. Simonds** (Jan 1944–May 1945\) — *Bio*: Brilliant, young Canadian tactician who spearheaded Operations Totalize and Tractable (Falaise Pocket) and acted as First Canadian Army commander during the Scheldt Estuary clearing. *Personality*: Brilliant, aloof, demanding, crisp, sometimes prickly. *Doctrine*: `aggression: 80, caution: 50, logisticsSensitivity: 65, egoFriction: 45, preferredPosture: "ASSAULT"`. Innovator of mechanized night assaults ("Kangaroos"), integrated artillery barrages, and decisive shock breakthroughs.

\---

### 6.4 French Corps Commanders

#### 1st Army Corps (*1er Corps d'Armée*)

* **Gen. Henri Martin** (to Aug 1944\) — *Bio*: Oversaw initial formation and Corsica/Elba operations before passing command to Béthouart for the mainland France campaign. *Personality*: Traditional, dignified, organizational. *Doctrine*: `aggression: 55, caution: 65, logisticsSensitivity: 65, egoFriction: 25, preferredPosture: "HOLD"`. Conventional French colonial/infantry doctrine focused on organized buildup.  
* **Gen. Émile Béthouart** (Aug 1944–Jul 1945\) — *Bio*: Alpine warfare veteran and hero of Narvik (1940) who drove the 1st French Corps from Provence through the Belfort Gap, Alsace, and the Black Forest. *Personality*: Tough, dignified, independent, fiercely loyal to Free France. *Doctrine*: `aggression: 75, caution: 50, logisticsSensitivity: 60, egoFriction: 35, preferredPosture: "ADVANCE"`. Excels in mountain and winter warfare, bold flanking sweeps, and high-morale aggressive drives.

#### 2nd Army Corps (*2e Corps d'Armée*)

* **Gen. Edgard de Larminat** (to Aug 1944\) — *Bio*: Early Free French leader who helped assemble *Armée B* before transitioning to the Atlantic pockets command. *Personality*: Fiery, intensely political, uncompromising Gaullist. *Doctrine*: `aggression: 70, caution: 45, logisticsSensitivity: 55, egoFriction: 55, preferredPosture: "ASSAULT"`. Determined offensive spirit paired with high political sensitivity to French sovereignty.  
* **Gen. Joseph de Goislard de Monsabert** (Aug 1944–Jul 1945\) — *Bio*: Colorful North African veteran who captured Marseille, pushed up the Rhône, cleared the Colmar Pocket, and crossed the Rhine into Stuttgart. *Personality*: Flamboyant, energetic, deeply charismatic, beloved by colonial troops. *Doctrine*: `aggression: 85, caution: 40, logisticsSensitivity: 55, egoFriction: 40, preferredPosture: "ADVANCE"`. Audacious coup-de-main attacks, rapid urban captures, and aggressive maneuvering to outpace supply expectations.

\---

### 6.5 Professional & Personal Relationships, Inter-Command Frictions & Coalitional Rivalries

To model the human dimension of coalition warfare inside the headless SHAEF engine, the following relationship matrix captures key historical alignments, personal antagonisms, and inter-command friction triggers across the 1944–1945 Northwest Europe campaign.

#### 1. High-Level Coalitional & Army Group Rivalries

* **Eisenhower (SHAEF) vs. Montgomery (21st Army Group)** — *Friction: Broad Front vs. Narrow Front*. Montgomery repeatedly pressed for a single, concentrated northern thrust under his command to end the war in 1944, clashing with Eisenhower's political and logistical mandate for a broad-front advance. *Game Effect*: Denying 21st Army Group priority supply triggers `COHESION_PENALTY (-5)` and a `COMMAND_FRICTION` check unless SHAEF spends Command Points (CP).  
* **Bradley (12th Army Group) vs. Montgomery (21st Army Group)** — *Friction: Command Boundaries & Ardennes Prestige*. The temporary transfer of Hodges's First U.S. Army and Simpson's Ninth U.S. Army to Montgomery during the Battle of the Bulge humiliated Bradley and strained Anglo-American staff trust. *Game Effect*: Cross-nationality Army subordination imposes a `-10% coordination` penalty after 2 turns unless Eisenhower arbitrates with CP.  
* **Patton (Third U.S. Army) vs. Montgomery (21st Army Group)** — *Rivalry: Fuel, Glory & Competitive Breakthroughs*. Intense mutual disdain and media rivalry; Patton viewed Montgomery as overly cautious and resented Red Ball Express fuel diversions to support *Market Garden*. *Game Effect*: Whenever 21st Army Group receives `prioritySupply`, Patton automatically fires a `SUPPLY_PROTEST` event and risks unauthorized reconnaissance-in-force advances.  
* **Devers (6th Army Group) vs. Bradley (12th Army Group)** — *Friction: Southern Axis Marginalization*. Operating on the southern wing with less media spotlight, Devers frequently competed with Bradley for replacements and Rhine crossing priority. *Game Effect*: Starving 6th Army Group of replacements lowers its morale stability during winter offensive phases.  
* **De Lattre de Tassigny (First French Army) vs. Devers & SHAEF** — *Friction: French Sovereignty & Prestige*. Backed by Charles de Gaulle, de Lattre threatened disobedience or independent action whenever ordered to relinquish liberated French territory (e.g., Strasbourg during *Operation Nordwind*) or cede the prestige of capturing German cities like Stuttgart. *Game Effect*: Ordering First French Army to yield a liberated French city triggers a `SOVEREIGNTY_CRISIS` event requiring CP intervention or accepting a severe Coalition Cohesion drop.

#### 2. Key Corps-to-Army & Peer-to-Peer Relationships

* **Patton (Third Army) & His Corps Commanders (Walker, Eddy, Middleton, Haislip, Gaffey)** — Patton maintained fiercely loyal personal relationships with aggressive protégés like **Walton Walker (XX Corps)** and **Hugh Gaffey (XXIII Corps)**, rewarding initiative while applying relentless pressure on the more methodical **Manton Eddy (XII Corps)**. *Game Effect*: `XX Corps` and `XXIII Corps` gain `+10 initiative` under Patton; `XII Corps` suffers minor `fatigue` under forced-march orders but excels in deliberate set-piece attacks.  
* **Hodges (First Army) & Collins (VII Corps) / Gerow (V Corps)** — **J. Lawton Collins (VII Corps)** enjoyed high trust from both Hodges and Bradley, frequently receiving the decisive spearhead role (Cobra, Aachen, Ruhr Pocket). **Leonard Gerow (V Corps)** was a lifelong friend and mentor to Eisenhower, ensuring smooth communication up to SHAEF.  
* **Montgomery (21st Army Group) & His Corps Commanders (Horrocks, Dempsey, Crocker, O'Connor)** — Montgomery trusted **Sir Brian Horrocks (XXX Corps)** implicitly from North Africa, placing him at the spearhead of *Market Garden*. By contrast, **Sir Richard O'Connor (VIII Corps)** and **Sir Neil Ritchie (XII Corps)** operated with tighter oversight, while **Sir Frederick Browning (I Airborne Corps)** experienced sharp tension with Polish and U.S. airborne peers over drop-zone planning.  
* **Canadian Command Friction: Crerar vs. Simonds vs. Montgomery** — **Gen. Harry Crerar (First Canadian Army)** frequently clashed with Montgomery over Canadian national autonomy and operational tempo, while **Lt. Gen. Guy Simonds (II Canadian Corps)** enjoyed stronger tactical rapport with Montgomery and acted effectively as First Canadian Army commander during the Scheldt Estuary campaign. **Lt. Gen. Charles Foulkes (I Canadian Corps)** later maintained a cautious, politically sensitive posture focused on minimizing Canadian casualties.  
* **French Command Friction: De Lattre vs. Béthouart & Monsabert** — **Gen. Jean de Lattre de Tassigny** demanded theatrical loyalty and strict adherence to French honor from his corps commanders. **Gen. Joseph de Goislard de Monsabert (2nd Army Corps)** matched de Lattre's flair and aggressiveness (Marseille, Colmar, Stuttgart), while **Gen. Émile Béthouart (1st Army Corps)** provided steady, independent Alpine competence. Earlier, **Gen. Edgard de Larminat** clashed over political command boundaries before shifting to the Atlantic pockets.

#### 3. Engine Integration Rule (`RelationshipEdge` Modifier)

* When evaluating a `COMMAND_FRICTION` check in Phase 4 (`PLANNING`) or Phase 5 (`EXECUTION`), the engine sums the base commander `egoFriction` with any active `RelationshipEdge` penalty between the issuing headquarters and the receiving commander.  
* Positive mentorship edges (e.g., `Eisenhower ↔ Gerow`, `Patton ↔ Walker`, `Montgomery ↔ Horrocks`, `Bradley ↔ Collins`) reduce CP arbitration cost by `25%` and grant `+5` to breakthrough exploitation checks.  
* Negative rivalry edges (e.g., `Patton ↔ Montgomery`, `Bradley ↔ Montgomery`, `de Lattre ↔ Devers/SHAEF`) add `+15` to `frictionThreshold` whenever supply priority or boundary lines shift against the aggrieved commander.

\---

## Appendix: Key Allied Divisional Commanders (Northwest Europe, 1944–1945)

This appendix supplements Section 3 (*Exhaustive Allied Army & Corps Commanders*) with key Allied **divisional-level** commanders across U.S., British, Canadian, and French formations in the Northwest Europe campaign (1944–1945), formatted for direct ingestion into the OOB data pack.

### United States Divisions

#### Airborne Divisions

* **17th Airborne Division** — Maj. Gen. William M. Miley (Apr 1943 – Aug 1945\)  
* **82nd Airborne Division** — Maj. Gen. Matthew B. Ridgway (Jun 1942 – Aug 1944); Maj. Gen. James M. Gavin (Aug 1944 – Mar 1948\)  
* **101st Airborne Division** — Maj. Gen. Maxwell D. Taylor (Mar 1944 – Aug 1945); Brig. Gen. Anthony C. McAuliffe (Acting, Dec 1944 during Bastogne)

#### Armored Divisions

* **2nd Armored Division** — Maj. Gen. Edward H. Brooks (Mar 1944 – Sep 1944); Maj. Gen. Ernest N. Harmon (Sep 1944 – Jan 1945); Maj. Gen. Isaac D. White (Jan 1945 – Jun 1945\)  
* **3rd Armored Division** — Maj. Gen. Leroy H. Watson (Aug 1942 – Aug 1944); Maj. Gen. Maurice Rose (Aug 1944 – Mar 1945, KIA); Brig. Gen. Doyle O. Hickey (Mar 1945 – Jul 1945\)  
* **4th Armored Division** — Maj. Gen. John S. Wood (May 1942 – Dec 1944); Maj. Gen. Hugh J. Gaffey (Dec 1944 – Mar 1945); Maj. Gen. William M. Hoge (Mar 1945 – Jun 1945\)  
* **5th Armored Division** — Maj. Gen. Lunsford E. Oliver (Feb 1943 – Jun 1945\)  
* **6th Armored Division** — Maj. Gen. Robert W. Grow (May 1943 – Apr 1945); Brig. Gen. George W. Read Jr. (Apr 1945 – May 1945\)  
* **7th Armored Division** — Maj. Gen. Lindsay McD. Silvester (Feb 1942 – Oct 1944); Maj. Gen. Robert W. Hasbrouck (Oct 1944 – May 1945\)  
* **8th Armored Division** — Maj. Gen. William M. Grimes (Jan 1943 – Oct 1944); Maj. Gen. John M. Devine (Oct 1944 – May 1945\)  
* **9th Armored Division** — Maj. Gen. John W. Leonard (Oct 1942 – May 1945\)  
* **10th Armored Division** — Maj. Gen. William H. H. Morris Jr. (Jul 1944 – May 1945\)  
* **11th Armored Division** — Maj. Gen. Charles S. Kilburn (Mar 1944 – Mar 1945); Maj. Gen. Holmes E. Dager (Mar 1945 – May 1945\)  
* **12th Armored Division** — Maj. Gen. Roderick R. Allen (Sep 1944 – Jul 1945\)  
* **13th Armored Division** — Maj. Gen. John B. Wogan (Oct 1942 – Apr 1945); Maj. Gen. John Millikin (Apr 1945 – May 1945\)  
* **14th Armored Division** — Maj. Gen. Albert C. Smith (Jul 1944 – May 1945\)  
* **16th Armored Division** — Maj. Gen. John L. Pierce (Sep 1944 – May 1945\)  
* **20th Armored Division** — Maj. Gen. Orlando Ward (Sep 1944 – Aug 1945\)

#### Key Infantry Divisions

* **1st Infantry Division** — Maj. Gen. Clarence R. Huebner (Aug 1943 – Dec 1944); Maj. Gen. Clift Andrus (Dec 1944 – May 1945\)  
* **2nd Infantry Division** — Maj. Gen. Walter M. Robertson (May 1942 – Jun 1945\)  
* **3rd Infantry Division** — Maj. Gen. John W. "Iron Mike" O'Daniel (Feb 1944 – Dec 1945\)  
* **4th Infantry Division** — Maj. Gen. Raymond O. Barton (Jul 1942 – Dec 1944); Maj. Gen. Harold W. Blakeley (Dec 1944 – Nov 1945\)  
* **5th Infantry Division** — Maj. Gen. Stafford LeRoy Irwin (Jun 1943 – Apr 1945); Maj. Gen. Albert E. Brown (Apr 1945 – Jun 1946\)  
* **8th Infantry Division** — Maj. Gen. Donald A. Stroh (May 1944 – Nov 1944); Maj. Gen. William G. Weaver (Nov 1944 – Feb 1945); Maj. Gen. Bryant E. Moore (Feb 1945 – Nov 1945\)  
* **9th Infantry Division** — Maj. Gen. Manton S. Eddy (Aug 1942 – Aug 1944); Maj. Gen. Louis A. Craig (Aug 1944 – May 1945\)  
* **26th Infantry Division** — Maj. Gen. Willard S. Paul (Aug 1943 – May 1945\)  
* **28th Infantry Division** — Maj. Gen. Lloyd D. Brown (Jan 1943 – Aug 1944); Maj. Gen. Norman D. Cota (Aug 1944 – Aug 1945\)  
* **29th Infantry Division** — Maj. Gen. Charles H. Gerhardt (Jul 1943 – Mar 1946\)  
* **30th Infantry Division** — Maj. Gen. Leland S. Hobbs (Sep 1942 – Sep 1945\)  
* **35th Infantry Division** — Maj. Gen. Paul W. Baade (Jan 1943 – Dec 1945\)  
* **36th Infantry Division** — Maj. Gen. John E. Dahlquist (Jul 1944 – Sep 1945\)  
* **42nd Infantry Division** — Maj. Gen. Harry J. Collins (Jul 1943 – Jul 1945\)  
* **44th Infantry Division** — Maj. Gen. Robert L. Spragins (Aug 1944 – Dec 1944); Maj. Gen. William F. Dean (Dec 1944 – Sep 1945\)  
* **45th Infantry Division** — Maj. Gen. William W. Eagles (Dec 1943 – Dec 1944); Maj. Gen. Robert T. Frederick (Dec 1944 – Sep 1945\)  
* **63rd Infantry Division** — Maj. Gen. Louis E. Hibbs (Jun 1943 – Aug 1945\)  
* **65th Infantry Division** — Maj. Gen. Stanley E. Reinhart (Aug 1943 – Aug 1945\)  
* **66th Infantry Division** — Maj. Gen. Herman F. Kramer (Apr 1943 – Oct 1945\)  
* **69th Infantry Division** — Maj. Gen. Emil F. Reinhardt (Sep 1944 – Aug 1945\)  
* **70th Infantry Division** — Maj. Gen. Allison J. Barnett (Jul 1944 – Jul 1945\)  
* **71st Infantry Division** — Maj. Gen. Willard G. Wyman (Aug 1944 – Aug 1945\)  
* **75th Infantry Division** — Maj. Gen. Fay B. Prickett (Apr 1943 – Jan 1945); Maj. Gen. Ray E. Porter (Jan 1945 – Nov 1945\)  
* **76th Infantry Division** — Maj. Gen. William R. Schmidt (Dec 1942 – Aug 1945\)  
* **78th Infantry Division** — Maj. Gen. Edwin P. Parker Jr. (Aug 1942 – May 1946\)  
* **79th Infantry Division** — Maj. Gen. Ira T. Wyche (Jun 1942 – May 1945\)  
* **80th Infantry Division** — Maj. Gen. Horace L. McBride (Mar 1943 – Oct 1945\)  
* **83rd Infantry Division** — Maj. Gen. Robert C. Macon (Jan 1944 – Mar 1946\)  
* **84th Infantry Division** — Maj. Gen. Alexander R. Bolling (Jun 1944 – Jan 1946\)  
* **86th Infantry Division** — Maj. Gen. Harris M. Melasky (Dec 1942 – Dec 1945\)  
* **87th Infantry Division** — Maj. Gen. Frank L. Culin Jr. (Aug 1944 – Sep 1945\)  
* **89th Infantry Division** — Maj. Gen. Thomas D. Finley (Feb 1943 – Dec 1945\)  
* **90th Infantry Division** — Maj. Gen. Jay W. MacKelvie (Jan 1944 – Jun 1944); Maj. Gen. Eugene M. Landrum (Jun 1944 – Jul 1944); Maj. Gen. Raymond S. McLain (Jul 1944 – Oct 1944); Maj. Gen. James A. Van Fleet (Oct 1944 – Feb 1945); Maj. Gen. Lowell W. Rooks (Feb 1945 – Mar 1945); Maj. Gen. Herbert L. Earnest (Mar 1945 – Nov 1945\)  
* **94th Infantry Division** — Maj. Gen. Harry J. Malony (Sep 1942 – Aug 1945\)  
* **95th Infantry Division** — Maj. Gen. Harry L. Twaddle (May 1942 – Oct 1945\)  
* **97th Infantry Division** — Maj. Gen. Milton B. Halsey (Jan 1944 – Sep 1945\)  
* **99th Infantry Division** — Maj. Gen. Walter E. Lauer (Sep 1943 – Aug 1945\)  
* **100th Infantry Division** — Maj. Gen. Withers A. Burress (Nov 1942 – Sep 1945\)  
* **102nd Infantry Division** — Maj. Gen. Frank A. Keating (Jan 1944 – Jan 1946\)  
* **103rd Infantry Division** — Maj. Gen. Charles C. Haffner Jr. (Jan 1944 – Jan 1945); Maj. Gen. Anthony C. McAuliffe (Jan 1945 – Aug 1945\)  
* **104th Infantry Division** — Maj. Gen. Terry de la Mesa Allen (Oct 1943 – Jun 1945\)  
* **106th Infantry Division** — Maj. Gen. Alan W. Jones (Mar 1943 – Dec 1944); Maj. Gen. Donald A. Stroh (Feb 1945 – Aug 1945\)

\---

### British Divisions (21st Army Group)

#### Airborne Divisions

* **1st Airborne Division** — Maj. Gen. Robert E. "Roy" Urquhart (Jan 1944 – Nov 1945\)  
* **6th Airborne Division** — Maj. Gen. Richard N. Gale (May 1943 – Dec 1944); Maj. Gen. Eric L. Bols (Dec 1944 – Aug 1945\)

#### Armoured Divisions

* **Guards Armoured Division** — Maj. Gen. Allan H. S. Adair (Sep 1942 – Jun 1945\)  
* **7th Armoured Division** — Maj. Gen. George W. E. J. Erskine (Jan 1943 – Aug 1944); Maj. Gen. Gerald L. Verney (Aug 1944 – Nov 1944); Maj. Gen. Lewis O. Lyne (Nov 1944 – May 1945\)  
* **11th Armoured Division** — Maj. Gen. George P. B. Roberts (Dec 1943 – May 1945\)  
* **79th Armoured Division** (*Specialized Armor / "Hobart's Funnies"*) — Maj. Gen. Sir Percy C. S. Hobart (Oct 1942 – Aug 1945\)

#### Infantry Divisions

* **3rd British Infantry Division** — Maj. Gen. Thomas G. Rennie (Dec 1943 – Jun 1944); Maj. Gen. Lashmer G. "Bolo" Whistler (Jun 1944 – May 1945\)  
* **15th (Scottish) Infantry Division** — Maj. Gen. Gordon H. A. MacMillan (Aug 1943 – Aug 1944); Maj. Gen. Colin M. Barber (Aug 1944 – May 1946\)  
* **43rd (Wessex) Infantry Division** — Maj. Gen. G. Ivor Thomas (Jun 1942 – Aug 1945\)  
* **49th (West Riding) Infantry Division** — Maj. Gen. Evelyn H. Barker (Apr 1943 – Nov 1944); Maj. Gen. Gordon H. A. MacMillan (Nov 1944 – Mar 1945); Maj. Gen. Stuart B. Rawlins (Mar 1945 – Aug 1945\)  
* **50th (Northumbrian) Infantry Division** — Maj. Gen. Douglas A. H. Graham (Oct 1943 – Nov 1944\)  
* **51st (Highland) Infantry Division** — Maj. Gen. D. C. Bullen-Smith (Dec 1943 – Jul 1944); Maj. Gen. Thomas G. Rennie (Jul 1944 – Mar 1945, KIA); Maj. Gen. Gordon H. A. MacMillan (Mar 1945 – May 1945\)  
* **52nd (Lowland) Infantry Division** — Maj. Gen. Edmund Hakewill-Smith (May 1943 – May 1945\)  
* **53rd (Welsh) Infantry Division** — Maj. Gen. Robert K. Ross (Sep 1942 – Aug 1945\)  
* **59th (Staffordshire) Infantry Division** — Maj. Gen. Lewis O. Lyne (Feb 1944 – Aug 1944, disbanded)

\---

### Canadian Divisions (First Canadian Army)

* **1st Canadian Infantry Division** *(transferred from Italy, Mar 1945\)* — Maj. Gen. Christopher Vokes (Nov 1943 – Dec 1944); Maj. Gen. Harry W. Foster (Dec 1944 – Sep 1945\)  
* **2nd Canadian Infantry Division** — Maj. Gen. Charles Foulkes (Jan 1944 – Nov 1944); Maj. Gen. A. Bruce Matthews (Nov 1944 – Jul 1945\)  
* **3rd Canadian Infantry Division** — Maj. Gen. Rod Keller (Sep 1942 – Aug 1944); Maj. Gen. Daniel C. Spry (Aug 1944 – Mar 1945); Maj. Gen. Robert H. Keefler (Mar 1945 – Jul 1945\)  
* **4th Canadian (Armoured) Division** — Maj. Gen. George Kitching (Feb 1944 – Aug 1944); Maj. Gen. Harry W. Foster (Aug 1944 – Dec 1944); Maj. Gen. Christopher Vokes (Dec 1944 – Jun 1945\)  
* **5th Canadian (Armoured) Division** *(transferred from Italy, Feb/Mar 1945\)* — Maj. Gen. Bert M. Hoffmeister (Mar 1944 – Jun 1945\)

\---

### French Divisions (First French Army / 12th Army Group)

* **1st Armored Division** (*1re Division Blindée*) — Gén. Jean Touzet du Vigier (1943 – Dec 1944); Gén. Aimé Sudre (Dec 1944 – Aug 1945\)  
* **2nd Armored Division** (*2e Division Blindée*, under U.S. 12th Army Group / Seventh Army) — Gén. Philippe Leclerc de Hauteclocque (1943 – Aug 1945\)  
* **5th Armored Division** (*5e Division Blindée*) — Gén. Jean Touzet du Vigier (Acting); Gén. Guy Schlesser (1944 – 1945\)  
* **1st Free French Infantry Division** (*1re Division Française Libre* / *1re DFL*) — Gén. Diego Brosset (Aug 1943 – Nov 1944, KIA); Gén. Pierre Garbay (Nov 1944 – Aug 1945\)  
* **2nd Moroccan Infantry Division** (*2e Division d'Infanterie Marocaine*) — Gén. André Dody (1943 – Sep 1944); Gén. François de Linares (Acting); Gén. Jean-Baptiste Carpentier (Sep 1944 – Aug 1945\)  
* **3rd Algerian Infantry Division** (*3e Division d'Infanterie Algérienne*) — Gén. Joseph de Goislard de Monsabert (1943 – Aug 1944); Gén. Augustin Guillaume (Aug 1944 – May 1945\)  
* **4th Moroccan Mountain Division** (*4e Division Marocaine de Montagne*) — Gén. François Sevez (1943 – Nov 1944); Gén. Georges Bondis (Nov 1944 – Aug 1945\)  
* **9th Colonial Infantry Division** (*9e Division d'Infanterie Coloniale*) — Gén. Joseph Magnan (1943 – Oct 1944); Gén. Jean-Étienne Valluy (Oct 1944 – Jul 1945\)

\---

## 7. Allied Commander Promotion & Replacement System

To keep command turnover grounded in **Guardrail 1 (Strictly DOM-Free Core Simulation)**, **Guardrail 2 (100% Deterministic Simulation)**, and **Guardrail 4 (Data-Driven Doctrine & OOB)**, all Allied divisional, corps, and army commander promotions, reliefs, battlefield incapacitations, and replacements are governed by declarative rules executed inside the headless engine using `SeededRNG`.

### 7.1 Echelon Progression & Promotion Eligibility

Commanders progress along the theater hierarchy strictly upward along their nationality's command tree:

* **Valid Paths**: `DIVISION -> CORPS`, `CORPS -> ARMY`, and temporary `ACTING` appointments (field elevation of a deputy or senior subordinate to fill a vacancy immediately).  
* **Eligibility Gate** (evaluated in Phase 2 `DIRECTIVE` and Phase 7 `G5_AUDIT`):  
    * **Minimum Tenure**: `turnsInCommand >= 4` (for `DIVISION -> CORPS`) or `turnsInCommand >= 6` (for `CORPS -> ARMY`). *Emergency battlefield waiver*: may bypass tenure by spending `+2 CP` during an active crisis or incapacitation.  
    * **Battlefield Performance**: `combatRating >= 65` (scaled `0..100`, incremented by successful `ASSAULT`/`ADVANCE` outcomes and successful `HOLD` defenses under supply deficit).  
    * **Demonstrated Milestones**: At least `1` recorded milestone tag (`BREAKTHROUGH`, `RIVER_CROSSING`, `DEFENSIVE_STAND`, `URBAN_CLEARANCE`, or `LOGISTICS_RECOVERY`).  
    * **Fitness Check**: `fatigue < 80` and `healthStatus === "FIT"`.  
* **Historical Exemplar Mappings (Data Pack Defaults)**:  
    * *US*: Van Fleet (90th ID → III Corps), Huebner (1st ID → V Corps), Eddy (9th ID → XII Corps), Irwin (5th ID → XII Corps), Harmon (2nd AD → XXII Corps), Gaffey (4th AD → XXIII Corps), McLain (National Guard → XIX Corps).  
    * *UK*: Barker (49th ID → VIII Corps), Horrocks (replacing Bucknall → XXX Corps).  
    * *CA*: Simonds (II Canadian Corps → Acting First Canadian Army), Foulkes (2nd CA ID → Acting II Canadian Corps / I Canadian Corps).  
* **Acting vs. Substantive Status**:  
    * An `ACTING` commander assumes command with **zero transit delay** but suffers a `-5%` coordination modifier for `2` turns.  
    * After `3` turns without a negative friction or defeat event, `G5_AUDIT` automatically promotes the appointment to `SUBSTANTIVE`.

### 7.2 Relief, Reassignment & Political / Command Friction Penalties

Removing or bypassing a commander is never free. Whenever SHAEF issues a relief, reassignment, or out-of-order promotion, the engine evaluates **Political & Command Friction**:

| Action / Trigger | CP Cost | Coalition Cohesion Delta | Additional Engine Effect |
| ----- | ----- | ----- | ----- |
| **Relief for Cause (Low-Performing)** (`combatRating < 40` for 2+ turns, e.g., Bucknall) | `1 CP` | `0` (or `-2` if high patron edge) | Moves commander to `RETIRED` pool; clears hesitation penalty on the formation. |
| **Relief of Popular / High-Ego Commander** (`egoFriction >= 40` or `combatRating >= 60`) | `3 CP` | `-6` | Fires `COMMAND_FRICTION` check across peer formations in the same Army Group; `+10` `egoFriction` on loyal subordinates for 2 turns. |
| **Medical / Combat Relief** (illness or casualty, e.g., Cook, Corlett) | `0 CP` | `0` | Moves commander to `MEDICALLY_EVACUATED` pool; no political penalty. |
| **Superseding Seniority** (promoting junior officer over eligible senior peer) | `+1 CP` | `-3` | Bypassed senior peer logs `RESENTMENT` modifier (`+10` `frictionThreshold` for 4 turns). |
| **Cross-Nationality Subordination / Appointment** (e.g., US Army under UK Army Group, or non-national corps commander) | `2 CP` | `-5` per turn past turn 2 | Applies `-10%` coordination penalty until arbitrated or restored to national command. |
| **French Sovereignty Override** (relieving/sidelining a French commander without Free French concurrence) | `3 CP` | `-8` | Fires `SOVEREIGNTY_CRISIS` event; `+20` `frictionThreshold` on First French Army. |
| **Canadian Autonomy Friction** (overriding First Canadian Army leadership without Ottawa notice) | `2 CP` | `-4` | Fires `AUTONOMY_PROTEST` event; temporary supply/tempo delay. |

* **Patronage Buffer**: A positive `RelationshipEdge` between the relieved commander and their Army Group commander (e.g., `Montgomery ↔ Ritchie`, `Patton ↔ Walker`, `de Lattre ↔ Monsabert`) adds `+1 CP` to relief cost and `+15` to the resulting `frictionThreshold`.

### 7.3 Replacement Pools & National Reserves

Replacement candidates are strictly partitioned into **four national pools** (`US`, `UK`, `CA`, `FR`) plus an immediate `ACTING_FIELD_POOL` drawn from deputy/divisional commanders already in theater:

* **Pool States**:  
    * `READY_RESERVE`: Available for immediate assignment in Phase 2 (`DIRECTIVE`); arrives in `1` turn (`0` turns if `ACTING`).  
    * `THEATER_TRANSFER`: Drawn from adjacent theaters (e.g., Italy/Mediterranean transfers such as I Canadian Corps / Foulkes or Truscott reassignments); requires `2–3` turns transit delay before taking command.  
    * `UNAVAILABLE`: Permanently removed (`RETIRED`, `KIA`, `MEDICALLY_EVACUATED`, or `REASSIGNED_OUT_OF_THEATER`).  
* **National Pool Depth & Replenishment**:  
    * **United States (`US_POOL`)**: Deep bench; replenishes `+1` qualified divisional/corps candidate every `6` turns from CONUS/UK training pipelines.  
    * **United Kingdom (`UK_POOL`)**: Moderate bench; replenishes `+1` candidate every `10` turns. Heavy late-1944 attrition forces recycling of recovered or conservative commanders.  
    * **Canada (`CA_POOL`)**: Shallow bench; relies heavily on `THEATER_TRANSFER` (Italy) and `ACTING` divisional elevations.  
    * **France (`FR_POOL`)**: Very shallow bench; tightly coupled to Free French political approval and North African/Mediterranean transfers.  
* **Pool Exhaustion Fallback**: If a national pool has zero `READY_RESERVE` officers during a vacancy, the engine automatically surfaces the top eligible `ACTING` divisional commander (with the `-5%` coordination penalty) or flags a `REPLACEMENT_POOL_EXHAUSTED` alert requiring cross-leveling or temporary HQ consolidation.

### 7.4 Turn-Phase Integration & Event Types

* **Phase 2 (`DIRECTIVE`)**: Player executes `PROMOTE_COMMANDER`, `RELIEVE_COMMANDER`, or `ASSIGN_REPLACEMENT` directives, paying CP and cohesion costs.  
* **Phase 5 (`EXECUTION`)**: Resolves deterministic `SeededRNG` battlefield incapacitation/fatigue checks and increments `combatRating` and milestone tags.  
* **Phase 7 (`G5_AUDIT`)**: Increments `turnsInCommand`, decrements `THEATER_TRANSFER` transit timers, resolves `ACTING -> SUBSTANTIVE` confirmations, and processes periodic pool replenishment.  
* **Emitted `GameEvent` Types**:  
    * `COMMANDER_PROMOTED`  
    * `COMMANDER_RELIEVED`  
    * `COMMANDER_REPLACED`  
    * `COMMANDER_INCAPACITATED`  
    * `PROMOTION_FRICTION_TRIGGERED`  
    * `REPLACEMENT_POOL_EXHAUSTED`

### 7.5 TypeScript Data Schemas (Reference)

`type CommanderEchelon = "DIVISION" | "CORPS" | "ARMY" | "ARMY_GROUP";`  
`type CommandStatus = "SUBSTANTIVE" | "ACTING" | "IN_TRANSIT" | "RESERVED" | "UNAVAILABLE";`  
`type PoolEntryState = "READY_RESERVE" | "THEATER_TRANSFER" | "RETIRED" | "MEDICALLY_EVACUATED" | "REASSIGNED";`

`interface ServiceRecord {`  
  `turnsInCommand: number;`  
  `combatRating: number;          // 0..100`  
  `fatigue: number;               // 0..100`  
  `seniorityRank: number;         // Lower = more senior`  
  `healthStatus: "FIT" | "ILL" | "WOUNDED" | "KIA";`  
  `milestones: string[];          // e.g., ["BREAKTHROUGH", "RIVER_CROSSING"]`  
`}`

`interface ReplacementPoolEntry {`  
  `commanderId: string;`  
  `nationality: "US" | "UK" | "CA" | "FR";`  
  `qualifiedEchelons: CommanderEchelon[];`  
  `state: PoolEntryState;`  
  `transitTurnsRemaining: number;`  
  `profile: CommanderProfile;`  
  `serviceRecord: ServiceRecord;`  
`}`

`interface ReplacementPoolState {`  
  `US: ReplacementPoolEntry[];`  
  `UK: ReplacementPoolEntry[];`  
  `CA: ReplacementPoolEntry[];`  
  `FR: ReplacementPoolEntry[];`  
`}`

### 7.6 Milestone 7: Promotion & Replacement Engine Verification Gate

* **Scope**: Implement `evaluatePromotionEligibility()`, `relieveCommander()`, `assignReplacement()`, transit countdowns, and national pool replenishment inside the headless core.  
* **Verification Gate**: `node --test` confirms:  
1. Eligibility checks enforce tenure, `combatRating`, milestone, and fitness thresholds deterministically.  
2. Reliefs deduct exact CP and Coalition Cohesion values and apply `RelationshipEdge` patronage buffers.  
3. Empty national pools trigger `ACTING` fallback or `REPLACEMENT_POOL_EXHAUSTED` without null/undefined crashes.  
4. Zero DOM dependencies and identical state hashes for fixed seeds.

\---

## 8. Prestige Objective Mechanics, Scoring & Political Fallout

To model the political stakes of coalition warfare inside the headless engine while preserving **Guardrail 1 (Strictly DOM-Free Core Simulation)**, **Guardrail 2 (100% Deterministic Simulation)**, and **Guardrail 4 (Data-Driven Doctrine & OOB)**, SHAEF **Prestige Objectives** are declarative data records loaded alongside the theater map and evaluated deterministically during Phase 2 (`DIRECTIVE`), Phase 5 (`EXECUTION`), and Phase 7 (`G5_AUDIT`).

### 8.1 Core Mechanics & Claim Assignment

A Prestige Objective is a politically symbolic city, landmark, or operational milestone whose capture, timing, and **national attribution** directly affect **Victory Points (VP)**, **Coalition Cohesion (`0..100`)**, and **Command Friction**.

* **Claim Ownership (`claimedByNationality`)**: In Phase 2 (`DIRECTIVE`), SHAEF may formally assign a Prestige Objective to a specific Army Group / nationality (e.g., assigning **Paris** to Free French / `2e DB` under 12th Army Group, or **Stuttgart** to First French Army). Unassigned objectives may be claimed dynamically by the first formation entering the hex.  
* **Supply Diversion Trade-Off**: Committing a formation to a Prestige Objective before clearing critical logistics nodes (e.g., racing to **Paris** or **Metz** before clearing **Antwerp / Scheldt**) logs a `LOGISTICS_DIVERSION` flag, reducing Red Ball Express throughput efficiency on adjacent axes.  
* **Deadline Window**: Each objective defines a `targetTurn` (bonus window) and `expiryTurn` (political penalty window). Missing `expiryTurn` triggers a Combined Chiefs of Staff (CCS) dissatisfaction event.  
* **National Pride Lock**: Certain objectives carry a `sovereigntySensitive: true` flag (e.g., **Paris**, **Strasbourg**). Ordering a sovereign nation's formation to bypass or yield such an objective triggers an immediate `SOVEREIGNTY_CRISIS` check.

### 8.2 Historical Prestige Objectives Data Pack (Defaults)

| Objective ID | Name | Category | Primary Stakeholder | Base VP | Target / Expiry | Sovereignty Sensitive | Key Operational Trade-Off |
| ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- |
| `obj_paris` | **Paris** | `LIBERATION` | `FR` / `US` | `150` | Turn 12 / 15 | `true` | Early liberation consumes fuel/trucks needed for the Channel port race; boosts `FR` cohesion and G-5 legitimacy. |
| `obj_antwerp` | **Antwerp (Port & City)** | `STRATEGIC_HUB` | `UK` / `CA` | `180` | Turn 14 / 18 | `false` | City capture gives partial VP; full VP and tonnage unlock only after clearing the **Scheldt Estuary**. |
| `obj_metz` | **Metz** | `FORTIFIED_CITY` | `US` (3rd Army) | `90` | Turn 18 / 23 | `false` | High-attrition siege under Patton; delays Third Army fuel buildup if assaulted prematurely. |
| `obj_strasbourg` | **Strasbourg** | `LIBERATION` | `FR` (1st French Army) | `120` | Turn 24 / 28 | `true` | Symbolic capital of Alsace; ordering withdrawal during *Nordwind* triggers severe `FR` political crisis. |
| `obj_bastogne` | **Bastogne** | `DEFENSIVE_SYMBOL` | `US` (12th AG) | `110` | Hold 3 turns | `false` | Holding preserves US public morale and CCS confidence; losing it deals heavy VP and cohesion penalties. |
| `obj_cologne` | **Cologne (West Bank)** | `RHINE_GATEWAY` | `US` / `UK` | `100` | Turn 38 / 42 | `false` | Major German urban center; high `G5_AUDIT` relief load upon capture. |
| `obj_stuttgart` | **Stuttgart** | `OCCUPATION_ZONE` | `FR` / `US` | `85` | Turn 44 / 48 | `true` | De Gaulle insists on French occupation; reassigning to US 7th Army sparks `SOVEREIGNTY_CRISIS`. |
| `obj_berlin` | **Berlin (Political Race)** | `ENDGAME_SYMBOL` | `US` / `UK` | `200` | Turn 48 / 50 | `false` | Diverts armored spearheads from southern flank security; triggers CCS/Soviet demarcation friction. |

### 8.3 Deterministic Scoring Formula (Phase 7: `G5_AUDIT`)

When an objective reaches `CAPTURED` (or completes its `HOLD` duration), the headless engine computes its final Victory Point award using only deterministic state values:  
`finalVP = Math.round(`  
  `baseVP`  
  `* attributionMultiplier`  
  `* timelinessMultiplier`  
  `- logisticsPenaltyVP`  
  `+ civilAffairsBonusVP`  
`)`

* **`attributionMultiplier`**:  
    * `1.20` if captured by the **Primary Stakeholder** nationality (or formally assigned `claimedByNationality`).  
    * `1.00` if captured by an Allied coalition partner with no active `CLAIM_CONFLICT`.  
    * `0.75` if captured by a rival nationality **overriding** a formal claim (triggers `PRESTIGE_CREDIT_DISPUTED`).  
* **`timelinessMultiplier`**:  
    * `1.25` if captured on or before `targetTurn`.  
    * `1.00` if captured between `targetTurn + 1` and `expiryTurn`.  
    * `0.60` if captured after `expiryTurn`.  
* **`logisticsPenaltyVP`**: `15 VP` per active army group experiencing `SUPPLY_STARVATION` in the same turn that a `PRESTIGE_DIVERSION` is active (capped at `60 VP`).  
* **`civilAffairsBonusVP`**: `+20 VP` if `G5_AUDIT` stabilizes liberated-territory relief within `2` turns of capture.

### 8.4 Political Fallout Matrix

Prestige decisions create cascading effects on **Coalition Cohesion (`0..100`)**, **SHAEF Command Points (CP)**, and subordinate `CommanderProfile` friction:

| Fallout Trigger | CP Cost / Impact | Coalition Cohesion Delta | Engine & Subordinate AI Effect |
| ----- | ----- | ----- | ----- |
| **Honored National Claim** (assigned stakeholder captures on time) | `+1 CP` bonus next turn | `+4` (to `+8` if `sovereigntySensitive`) | Reduces `frictionThreshold` by `10` for the capturing Army Group for `3` turns. |
| **Denied / Reassigned Claim** (re-routing objective to another nationality) | `2 CP` arbitration | `-6` (`-10` for `FR`) | Logs `CLAIM_CONFLICT` on the displaced commander (`+15` `egoFriction` for `4` turns). |
| **Forced Withdrawal / Yield** (e.g., abandoning Strasbourg) | `3 CP` emergency order | `-10` | Fires `SOVEREIGNTY_CRISIS`; `+20` `frictionThreshold` on affected national formations. |
| **Premature Capture / Logistics Neglect** (captured while `obj_antwerp` uncleared past Turn 18\) | `0 CP` | `-3` | CCS sends critical memo; `+10%` supply attrition on the capturing Army for `2` turns. |
| **Missed Expiry Deadline** (objective uncaptured past `expiryTurn`) | `-1 CP` per turn until resolved | `-4` | CCS intervention risk rises if Coalition Cohesion drops below `40`. |
| **Media Credit Dispute** (rival commander publicly claims credit, e.g., Patton vs. Montgomery) | `1 CP` to suppress | `-4` | Fires `PRESTIGE_CREDIT_DISPUTED`; triggers `SUPPLY_PROTEST` if fuel priority favors the rival. |

### 8.5 Turn-Phase Integration & Event Types

* **Phase 2 (`DIRECTIVE`)**: Player assigns/reassigns `claimedByNationality`, pays CP arbitration if overriding a prior claim, or responds to CCS prestige mandates.  
* **Phase 5 (`EXECUTION`)**: Tracks hex control transitions, records `capturingUnitId` and `capturingNationality`, and flags `CLAIM_CONFLICT` or `SOVEREIGNTY_CRISIS` if a formation violates ownership rules.  
* **Phase 7 (`G5_AUDIT`)**: Evaluates `expiryTurn` deadlines, executes the deterministic scoring formula, applies political fallout deltas, and logs snapshots.  
* **Emitted `GameEvent` Types**:  
    * `PRESTIGE_OBJECTIVE_CLAIMED`  
    * `PRESTIGE_OBJECTIVE_CAPTURED`  
    * `PRESTIGE_OBJECTIVE_MISSED`  
    * `PRESTIGE_FALLOUT_TRIGGERED`  
    * `PRESTIGE_CREDIT_DISPUTED`

### 8.6 TypeScript Data Schemas (Reference)

`type PrestigeCategory =`  
  `| "LIBERATION"`  
  `| "STRATEGIC_HUB"`  
  `| "FORTIFIED_CITY"`  
  `| "DEFENSIVE_SYMBOL"`  
  `| "RHINE_GATEWAY"`  
  `| "OCCUPATION_ZONE"`  
  `| "ENDGAME_SYMBOL";`

`type PrestigeStatus = "LOCKED" | "ACTIVE" | "CAPTURED" | "HELD" | "LOST" | "MISSED";`

`interface PrestigeObjective {`  
  `id: string;`  
  `name: string;`  
  `category: PrestigeCategory;`  
  `status: PrestigeStatus;`  
  `primaryStakeholder: "US" | "UK" | "CA" | "FR";`  
  `claimedByNationality?: "US" | "UK" | "CA" | "FR";`  
  `capturedByNationality?: "US" | "UK" | "CA" | "FR";`  
  `baseVP: number;`  
  `targetTurn: number;`  
  `expiryTurn: number;`  
  `sovereigntySensitive: boolean;`  
  `requiresPortCleared?: boolean; // e.g., obj_antwerp requires Scheldt cleared`  
  `holdTurnsRequired?: number;    // e.g., obj_bastogne`  
  `awardedVP?: number;`  
`}`

`interface PrestigeState {`  
  `objectives: Record<string, PrestigeObjective>;`  
  `totalPrestigeVP: number;`  
  `activeClaimConflicts: string[];`  
`}`

### 8.7 Milestone 8: Prestige Objective & Political Fallout Verification Gate

* **Scope**: Implement `claimPrestigeObjective()`, `evaluatePrestigeCapture()`, `applyPrestigeFallout()`, and deadline audits inside the headless core.  
* **Verification Gate**: `node --test` confirms:  
1. Scoring formula outputs exact expected `finalVP` across early, on-time, late, and disputed-claim cases.  
2. Overriding or yielding a `sovereigntySensitive` objective emits `SOVEREIGNTY_CRISIS` and deducts exact CP and Coalition Cohesion values.  
3. `obj_antwerp` withholds full `STRATEGIC_HUB` VP until the Scheldt Estuary clearance flag is `true`.  
4. Zero DOM dependencies and 100% deterministic state hashes for identical seeds.

\---

## 9. Press & Media Management System (PRD, Censorship, Public Opinion & Command Friction)

This system models the **SHAEF Public Relations Division (PRD)**—balancing operational security (OPSEC), Allied home-front morale across the US, UK, Canada, and France, and the political fallout of press leaks and rival commander publicity. All calculations remain strictly **DOM-free**, **100% deterministic** via `SeededRNG`, and **event-driven** (`GameEvent[]`).

### 9.1 Core Design Philosophy & Pillars

* **Two-Front War of Perception**: Press correspondents (AP, UP, Reuters, BBC, Stars & Stripes, Free French press) are both a strategic asset (sustaining home-front morale and CCS backing) and an operational vulnerability (leaking troop dispositions, supply crises, or inter-Allied rifts to OKW and domestic critics).  
* **Censorship vs. Credibility Trade-Off**: Tightening censorship protects **Operation Fortitude** deception and conceals supply shortages or defeats, but erodes **Press Trust** (`0..100`), driving correspondents toward off-the-record leaks, foreign broadcasts, and home-front cynicism.  
* **Publicity as Command Friction**: Subordinate commanders (`Montgomery`, `Patton`, `Devers`, `de Gaulle`) generate media narratives that amplify or undermine Eisenhower's coalition authority, feeding directly into **Coalition Cohesion (`0..100`)**, `PRESTIGE_CREDIT_DISPUTED`, and **Command Friction** checks.

### 9.2 Press Posture & Censorship Mechanics

In **Phase 2 (`DIRECTIVE`)**, SHAEF sets a theater-wide **Censorship Posture** (and may issue targeted **Press Blackouts** on specific sectors or operations for `1 CP` per turn):

| Posture | OPSEC / Leak Suppression | Home-Front Morale Gain | Press Trust Delta / Turn | CP Cost | Primary Risk / Trade-Off |
| ----- | ----- | ----- | ----- | ----- | ----- |
| `OPEN` | Low (`+20%` leak risk) | High (`+3` morale on wins) | `+3` | `0 CP` | High risk of premature axis/unit disclosures and **OKW counter-intelligence** insight. |
| `STANDARD` | Balanced (baseline) | Moderate (`+1` morale on wins) | `0` | `0 CP` | Default wartime PRD pooling and field-censor review; minor friction on stalled fronts. |
| `STRICT` | High (`-25%` leak risk) | Low (`-1` morale on stalemates) | `-4` | `1 CP` | Suppresses tactical setbacks and rivalry leaks; triggers rumors and correspondent backlash if prolonged. |
| `BLACKOUT` | Maximum (`-60%` leak risk) | None (delayed news) | `-8` | `2 CP` | Required for surprise offensives/deception spikes; after `2` consecutive turns, triggers a **Credibility Crisis** roll. |

* **Accreditation & Pooling Slots**: SHAEF manages a limited pool of embedded correspondent billets (`correspondentCapacity`) allocated by nationality (`US`, `UK`, `CA`, `FR`). Over-allocating to one nation boosts its home-front morale but adds a `COHESION_PENALTY` and `PRESTIGE_CREDIT_DISPUTED` risk with sidelined allies.  
* **Suppression Action (`suppressStory`)**: When a negative or sensitive story breaks, the player may spend **`1–2 CP`** to invoke field censorship. Success prevents immediate morale/OPSEC damage but reduces `pressTrust` by `6–12` and raises the chance of an unauthorized bypass leak (e.g., filing directly via London/Paris/Washington).

### 9.3 Public Opinion & Home-Front Morale (`0..100`)

Public opinion is tracked independently per major stakeholder nationality (`US`, `UK`, `CA`, `FR`) plus an aggregate **Coalition Support** index:

* **Key Drivers**:  
    * **Prestige Objectives**: Capturing `obj_paris`, `obj_bastogne`, or `obj_berlin` delivers targeted national morale spikes; missing `expiryTurn` or suffering a `LOSS` triggers sharp drops.  
    * **Casualties & Stalemates**: High-attrition turns without hex progress (e.g., Hürtgen Forest, Metz siege) apply `-2` to `-5` morale decay per turn under `OPEN`/`STANDARD` coverage.  
    * **Supply & Relief Reporting**: Unresolved `SUPPLY_STARVATION` or poor `G5_AUDIT` civilian relief lowers `pressTrust` and `homeFrontMorale` unless masked by `STRICT`/`BLACKOUT` posture.  
* **Thresholds & CCS Consequences**:  
    * **`>= 75` (High Support)**: `+1 CP` bonus every `4` turns; reduced `frictionThreshold` on national CCS mandates.  
    * **`40..74` (Steady)**: Standard operational authority.  
    * **`< 40` (Restless Public)**: Triggers **CCS Political Pressure** (`-1 CP` per turn) and increases subordinate **Political Bypass** probability by `+15%`.  
    * **`< 20` (Public Crisis)**: Mandatory **CCS Inquiry** event; severe Coalition Cohesion penalty (`-10`) and forced `OPEN` posture review.

### 9.4 Military Command Friction & Media Incidents

Press management connects directly to the hidden and visible command-friction mechanics in Sections 2.2 and 8.4:

* **Credit Grabbing & Press Conferences**: High-`egoFriction` commanders may trigger an unapproved press briefing after a major battle (e.g., Montgomery's Jan 1945 Ardennes briefing).  
    * Resolving publicly (**Disavow/Correct**) costs `2 CP`, restores Coalition Cohesion (`+4`), but adds `+15 personalFriction` to the offending commander.  
    * Suppressing via PRD (**Kill Story**) costs `1 CP`, prevents immediate public rift, but lowers `pressTrust` (`-8`) and risks a leak next turn.  
    * Ignoring (**Let It Run**) costs `0 CP`, avoids personal escalation, but inflicts `-6 Coalition Cohesion` and triggers `PRESTIGE_CREDIT_DISPUTED`.  
* **Deception & OPSEC Leaks**: Under `OPEN` posture, high-profile unit movements (e.g., Patton's Third Army) or unvetted broadcasts reduce **Operation Fortitude** believability (`-5` to `-15`) and lower the OKW skepticism threshold.  
* **Atrocity & Liberation Reporting**: Liberating concentration camps or devastated cities under `OPEN`/`STANDARD` posture sharply boosts moral justification (`+8 Coalition Support`, `+10` `pressTrust`) and hardens CCS resolve, while triggering temporary `G5_AUDIT` relief demand spikes.

### 9.5 Historical Press Incident & Leak Data Pack (Defaults)

| Incident ID | Title / Archetype | Trigger Condition | Censorship / PRD Options | Primary Effect |
| ----- | ----- | ----- | ----- | ----- |
| `press_dday_blackout` | **D-Day Pre-Assault Blackout** | `turn <= 4` & `BLACKOUT` active | Maintain (`0 CP`) / Ease early | Protects `FORTITUDE_LOCK`; easing early leaks Normandy sector (`-20` deception). |
| `press_patton_outburst` | **Patton Unscripted Remarks** | Patton `personalFriction >= 70` or halt order | Reprimand (`2 CP`) / Suppress (`1 CP`) / Ignore | `-4` to `-8` `UK`/`US` cohesion if ignored; `+10` `egoFriction` if reprimanded. |
| `press_monty_ardennes` | **Montgomery Press Briefing** | Defensive stabilization after `obj_bastogne` / Bulge | Public correction (`2 CP`) / Suppress (`1 CP`) / Ignore | Fires `PRESTIGE_CREDIT_DISPUTED`; `-8 Coalition Cohesion` if left uncorrected. |
| `press_supply_crisis` | **Correspondent Fuel-Shortage Report** | `SUPPLY_STARVATION` \>= 2 turns & not `BLACKOUT` | Censor (`1 CP`, `-8 pressTrust`) / Brief CCS (`0 CP`) | Exposes Red Ball Express deficit; lowers `homeFrontMorale` (`-5`). |
| `press_premature_ve` | **Premature Surrender Leak (AP)** | Late-game `endgame` phase & `pressTrust < 50` | Revoke credentials (`1 CP`) / Confirm | Forces early political reckoning; `-6` `pressTrust` if handled inconsistently. |

### 9.6 Turn-Phase Integration & Event Types

* **Phase 1 (`INTELLIGENCE`)**: Evaluates `OPEN`/`STANDARD` press leaks against **Fortitude** deception believability and **OKW** awareness.  
* **Phase 2 (`DIRECTIVE`)**: Player sets `censorshipPosture`, assigns nationality correspondent quotas, and executes `suppressStory()` or `issueOfficialCommunique()`.  
* **Phase 5 (`EXECUTION`)**: Rolls seeded **Press Incident** checks on breakthroughs, heavy casualties, unauthorized briefings, or `PRESTIGE_CREDIT_DISPUTED` triggers.  
* **Phase 7 (`G5_AUDIT`)**: Updates `pressTrust`, per-nationality `homeFrontMorale`, `coalitionSupport`, and evaluates CCS political-pressure thresholds.  
* **Emitted `GameEvent` Types**:  
    * `PRESS_POSTURE_CHANGED`  
    * `PRESS_STORY_SUPPRESSED`  
    * `PRESS_LEAK_TRIGGERED`  
    * `PRESS_CONFERENCE_FRICTION`  
    * `PUBLIC_OPINION_THRESHOLD_CROSSED`  
    * `CCS_MEDIA_INQUIRY_TRIGGERED`

### 9.7 TypeScript Data Schemas (Reference)

`type CensorshipPosture = "OPEN" | "STANDARD" | "STRICT" | "BLACKOUT";`

`type PressNationality = "US" | "UK" | "CA" | "FR";`

`interface PressIncident {`  
  `id: string;`  
  `title: string;`  
  `turnTriggered: number;`  
  `nationalityFocus: PressNationality;`  
  `severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";`  
  `resolved: boolean;`  
  `resolution?: "SUPPRESSED" | "CORRECTED" | "IGNORED" | "LEAKED";`  
  `cohesionImpact: number;`  
  `opsecPenalty: number;`  
  `trustDelta: number;`  
`}`

`interface PressState {`  
  `censorshipPosture: CensorshipPosture;`  
  `consecutiveBlackoutTurns: number;`  
  `pressTrust: number; // 0..100`  
  `homeFrontMorale: Record<PressNationality, number>; // 0..100 per nation`  
  `coalitionSupport: number; // weighted 0..100 aggregate`  
  `correspondentAllocation: Record<PressNationality, number>;`  
  `activeIncidents: PressIncident[];`  
  `sectorBlackouts: string[]; // sector/operation IDs under local blackout`  
`}`

### 9.8 Milestone 9: Press & Media Management Verification Gate

* **Scope**: Implement `setCensorshipPosture()`, `suppressStory()`, `resolvePressIncident()`, and `auditPublicOpinion()` inside the headless core module.  
* **Verification Gate**: `node --test` confirms:  
1. `BLACKOUT` reduces leak probability by `60%` and applies the exact `-8` `pressTrust` delta; `>= 3` consecutive blackout turns emit `PRESS_LEAK_TRIGGERED` / credibility penalty.  
2. Suppressing a negative story consumes exact `CP`, lowers `pressTrust`, and deterministically updates subsequent leak odds using `SeededRNG`.  
3. Unresolved `PRESS_CONFERENCE_FRICTION` deducts exact **Coalition Cohesion** and chains into `COMMAND_FRICTION` / `PRESTIGE_CREDIT_DISPUTED`.  
4. `homeFrontMorale` dropping below `40` emits `PUBLIC_OPINION_THRESHOLD_CROSSED` and applies the `-1 CP` CCS political-pressure penalty.  
5. Zero DOM dependencies and 100% deterministic state hashes for identical seeds.

\---

## 10. Interactive SHAEF Press Conference Mechanics (Q\&A, Reporter Hostility & Command/Cohesion Fallout)

This section extends Section 9 (**Press & Media Management System**) with an interactive **SHAEF Press Conference** loop hosted by Eisenhower (or a designated PRD deputy). It preserves **Guardrail 1 (Strictly DOM-Free Core Simulation)**, **Guardrail 2 (100% Deterministic Simulation via `SeededRNG`)**, **Guardrail 3 (Event-Driven `GameEvent[]`)**, and **Guardrail 4 (Data-Driven Doctrine & OOB)**.

### 10.1 Conference Trigger Cadence & Structure

Press conferences are discrete, bounded command-room encounters triggered during **Phase 2 (`DIRECTIVE`)** or immediately following major **Phase 5 (`EXECUTION`)** events:

* **Scheduled Briefings**: Every `4` turns (baseline cadence) when `censorshipPosture` is `OPEN`, `STANDARD`, or `STRICT`. Suspended automatically under `BLACKOUT` (adds `+8` `reporterHostility` per skipped briefing).  
* **Crisis / Event-Triggered Briefings**: Fired immediately on `PRESS_LEAK_TRIGGERED`, `PRESTIGE_CREDIT_DISPUTED`, `SOVEREIGNTY_CRISIS`, high-casualty stalemate (`>= 2` turns), or major Prestige Objective capture (`obj_paris`, `obj_bastogne`, `obj_berlin`).  
* **Round Format**: Each conference consists of **3 Q\&A Rounds** (`maxQuestionsPerSession = 3`) drawn deterministically from a weighted deck matching active theater state, followed by an **Off-the-Record Closing** (optional `1 CP` action to soften hostile correspondents or spin the headline).

### 10.2 Correspondent Archetypes & Reporter Hostility (`0..100`)

Each accredited press bloc tracks a **Hostility** score (`0..100`, inversely coupled to `pressTrust`) and a **National Angle**:

| Correspondent Archetype | Outlet Examples | Primary Pressure Focus | Base Hostility Trigger |
| ----- | ----- | ----- | ----- |
| `WIRE_SERVICE` | AP, UP, Reuters | Speed, factual accuracy, casualties, OPSEC leaks | Contradictions between official communiqués and front-line dispatches |
| `BROADCAST_MORALE` | BBC, CBS | Home-front morale, liberation symbols, allied unity | Missed `expiryTurn` deadlines, stalled offensives |
| `MILITARY_BEAT` | Stars & Stripes, London Times | Fuel/supply shortages, tactics, inter-Allied credit | `SUPPLY_STARVATION`, `CLAIM_CONFLICT`, unapproved commander briefings |
| `POLITICAL_CORRESPONDENT` | Free French Press, Washington Post | Sovereignty, CCS backing, civil affairs relief | `SOVEREIGNTY_CRISIS`, `G5_AUDIT` failures, `BLACKOUT` duration |

* **Hostility Tiers**:  
    * **`0..29` (Cooperative)**: Standard questions; `+2` bonus to `pressTrust` on candid answers.  
    * **`30..59` (Skeptical)**: Follow-up questions enabled; evasions incur `+6` hostility.  
    * **`60..84` (Adversarial)**: Aggressive premise framing; `-4` `pressTrust` if deflected without evidence; `+15%` unauthorized leak roll next turn.  
    * **`85..100` (Openly Hostile)**: Triggers a **Hostile Headline** (`-5 homeFrontMorale` for the correspondent's nationality) and a `+20%` chance of **Bypass Filing** (directly to London/Washington/Paris).

### 10.3 Interactive Q\&A Selection & Response Stances

For each question card, the player chooses **who to call on** (selecting `1` of `3` raised hands) and **how to answer** using one of four deterministic **Response Stances**:

| Response Stance | CP Cost | `pressTrust` Delta | `reporterHostility` Delta | OPSEC / Deception Effect | Primary Fallout |
| ----- | ----- | ----- | ----- | ----- | ----- |
| **`CANDID_BRIEF`** | `0 CP` | `+5` to `+8` | `-10` | High leak risk (`+15%` if `OPEN`; `-5` Fortitude if active) | Boosts home-front morale and credibility; exposes real logistics/attrition if present. |
| **`OFF_THE_RECORD`** | `1 CP` | `+3` | `-15` | Protected (`0%` immediate leak) | Silences the specific correspondent for `2` turns; risks **Betrayal Leak** if `pressTrust < 40`. |
| **`PARTY_LINE`** (Official Spin) | `0 CP` | `-2` (`-6` if Adversarial) | `+6` | Safe (`-10%` leak risk) | Preserves OPSEC and avoids offending commanders; triggers skepticism on stalled fronts. |
| **`DEFLECT_OR_CENSOR`** | `1 CP` | `-8` | `+14` | Maximum (`-25%` leak risk) | Immediately shuts down the topic; escalates hostile follow-ups and raises Bypass Filing risk. |

* **Follow-Up Interruption Mechanic**: If a player calls on a `Skeptical` or `Adversarial` correspondent and answers with `PARTY_LINE` or `DEFLECT_OR_CENSOR`, the headless engine rolls a deterministic **Follow-Up Check** (`SeededRNG`). On failure, the next round forces a **Mandatory Follow-Up** with doubled hostility and cohesion stakes.  
* **Skipping a Raised Hand**: Repeatedly ignoring a specific nationality's correspondent bloc adds `+8` `reporterHostility` to that bloc and `-2` `coalitionSupport` per ignored session.

### 10.4 Command & Coalition Cohesion Fallout

Answers inside a press conference propagate directly into **Coalition Cohesion (`0..100`)** and the hidden **Relationship Metrics** defined in *OB West & Corps Command AI \- SHAEF Game Design* (`dc2`: `trustLevel`, `personalFriction`, `politicalLoyalty`):

| Conference Scenario / Answer Choice | Coalition Cohesion Delta | Hidden Commander Modifier (Internal Only) | Downstream Engine Effect |
| ----- | ----- | ----- | ----- |
| **Publicly Back Subordinate** (e.g., defending Patton or Montgomery) | `-4` to `-8` (rival nations) | Target: `+8 trustLevel`, `-6 personalFriction`. Rival: `+12 personalFriction`. | Defuses immediate commander outburst; risks `PRESTIGE_CREDIT_DISPUTED`. |
| **Publicly Reprimand / Correct Subordinate** | `+4` to `+6` (allied unity) | Target: `-10 trustLevel`, `+15 personalFriction`, `-6 politicalLoyalty`. | Restores coalition optics; raises **Command Friction** check risk on next Directive. |
| **Balanced Coalition Framing** (`PARTY_LINE` with `1 CP` PRD polish) | `+2` | Minor stabilization (`-2 personalFriction` across Army Groups). | Lowest upside and lowest risk; keeps `pressTrust` flat. |
| **Blame Logistics / CCS Delay** (`CANDID_BRIEF` deflecting upward) | `-5` | CCS pressure flag; `-1 CP` next turn if `coalitionSupport < 50`. | Shifts heat off field commanders onto strategic planners. |

### 10.5 Turn-Phase Integration & Event Types

* **Phase 2 (`DIRECTIVE`)**: Triggers scheduled or crisis `PressConferenceSession`; player resolves up to `3` Q\&A rounds via `selectCorrespondent()` and `submitPressAnswer()`.  
* **Phase 5 (`EXECUTION`)**: Applies any active **Off-the-Record** silence flags, **Bypass Filing** leak rolls, and commander **Command Friction** modifiers generated by the conference.  
* **Phase 7 (`G5_AUDIT`)**: Reconciles end-of-turn `reporterHostility` decay/escalation, updates `homeFrontMorale`, and logs the session transcript summary.  
* **Emitted `GameEvent` Types**:  
    * `PRESS_CONFERENCE_STARTED`  
    * `PRESS_QUESTION_SELECTED`  
    * `PRESS_ANSWER_SUBMITTED`  
    * `PRESS_FOLLOWUP_TRIGGERED`  
    * `PRESS_CONFERENCE_COMPLETED`  
    * `PRESS_HOSTILITY_THRESHOLD_CROSSED`

### 10.6 TypeScript Data Schemas (Reference)

`type CorrespondentArchetype =`  
  `| "WIRE_SERVICE"`  
  `| "BROADCAST_MORALE"`  
  `| "MILITARY_BEAT"`  
  `| "POLITICAL_CORRESPONDENT";`

`type PressResponseStance =`  
  `| "CANDID_BRIEF"`  
  `| "OFF_THE_RECORD"`  
  `| "PARTY_LINE"`  
  `| "DEFLECT_OR_CENSOR";`

`interface PressQuestionCard {`  
  `id: string;`  
  `archetype: CorrespondentArchetype;`  
  `nationality: PressNationality;`  
  `topicTag: "OPSEC" | "SUPPLY" | "PRESTIGE" | "COHESION" | "CASUALTIES" | "SOVEREIGNTY";`  
  `promptKey: string;`  
  `baseHostility: number;`  
  `linkedCommanderId?: string;`  
  `mandatoryFollowUp?: boolean;`  
`}`

`interface PressConferenceSession {`  
  `sessionId: string;`  
  `turn: number;`  
  `trigger: "SCHEDULED" | "LEAK" | "CREDIT_DISPUTE" | "SOVEREIGNTY_CRISIS" | "STALEMATE" | "PRESTIGE_CAPTURE";`  
  `round: number; // 1..3`  
  `maxRounds: number;`  
  `availableQuestions: PressQuestionCard[];`  
  `answeredHistory: Array<{`  
    `questionId: string;`  
    `stance: PressResponseStance;`  
    `hostilityDelta: number;`  
    `trustDelta: number;`  
    `cohesionDelta: number;`  
  `}>;`  
  `resolved: boolean;`  
`}`

`interface PressConferenceState {`  
  `turnsSinceLastConference: number;`  
  `reporterHostility: Record<CorrespondentArchetype, number>; // 0..100`  
  `ignoredHandCount: Record<PressNationality, number>;`  
  `activeSilences: Array<{ archetype: CorrespondentArchetype; expiresTurn: number }>;`  
  `activeSession?: PressConferenceSession;`  
`}`

### 10.7 Milestone 10: Interactive Press Conference Verification Gate

* **Scope**: Implement `startPressConference()`, `selectCorrespondent()`, `submitPressAnswer()`, `resolveFollowUpCheck()`, and `finalizePressConference()` inside the headless core module.  
* **Verification Gate**: `node --test` confirms:  
1. Scheduled briefings fire every `4` turns and suspend cleanly under `BLACKOUT` while incrementing `reporterHostility` by `+8`.  
2. Each `PressResponseStance` deducts exact `CP` and applies deterministic `pressTrust`, `reporterHostility`, and `OPSEC` deltas.  
3. `Skeptical`/`Adversarial` follow-up checks are 100% deterministic under fixed `SeededRNG` seeds.  
4. Publicly backing or reprimanding a subordinate updates Coalition Cohesion and hidden commander metrics (`trustLevel`, `personalFriction`, `politicalLoyalty`) strictly inside engine state without leaking numeric values to UI payloads.  
5. Zero DOM dependencies and identical state hashes for fixed seeds.

\---

## 11. Walter Bedell Smith Delegation Mechanics (Chief of Staff Administration & Coalition Cohesion)

This section defines the **Chief of Staff (CoS) Delegation System** centered on **Lt. Gen. Walter Bedell "Beetle" Smith**, extending **Span of Control** (Section 3\) and **Subordinate Commander AI Friction** (Section 2.2 / dc2). It enforces **Guardrail 1 (Strictly DOM-Free Core Simulation)**, **Guardrail 2 (100% Deterministic Simulation via SeededRNG)**, **Guardrail 3 (Event-Driven GameEvent\[\])**, and **Guardrail 4 (Data-Driven Doctrine & OOB)**.

### 11.1 Chief of Staff Administrative Stat (adminRating: 0..100) & Stress (cosFatigue)

Bedell Smith operates as an executive filter between SHAEF (Eisenhower) and the G-1 through G-5 staff, Army Groups, and the Allied press/political liaison layer:

* **adminRating (0..100, Baseline: 88\)**: Represents Smith's staff-control efficiency, directive clarity, and Anglo-American procedural mastery. Modified by:  
    * **Health / Fatigue Drift (cosFatigue, 0..100)**: Each delegated task adds \+6 to \+12 cosFatigue (resting \-10 per turn when \<= 1 task is delegated). Above 70 fatigue, effective adminRating suffers a \-15 penalty; at 90+, Smith risks a **Chief of Staff Burnout** event (1 turn unavailable for delegation).  
    * **Staff Continuity Bonus**: Maintaining intact SHAEF deputy liaisons (British Deputy CoS / G-3 / G-4 alignment) grants \+5 effective adminRating.  
    * **Coalition Cohesion Coupling**: High **Coalition Cohesion (0..100)** amplifies Smith's administrative leverage, while low cohesion forces him to mediate political disputes instead of executing clean staff work.

### 11.2 Delegable Task Categories & CP Savings

During **Phase 2 (DIRECTIVE)** or **Phase 4 (PLANNING)**, the player may delegate routine or high-friction administrative directives to Bedell Smith instead of spending Eisenhower's personal **Span of Control** slots and **SHAEF Command Points (CP)**:

| Delegation Category | Typical Target / Scope | Base CP Saved | Difficulty (baseDC) | Primary Failure Fallout |
| ----- | ----- | ----- | ----- | ----- |
| **STAFF_COORDINATION** | Routine G-1/G-3/G-4 syncing, multi-corps boundary orders | 1 CP | 45 | Delayed execution (+12 to \+24h); minor \+2 personalFriction |
| **LOGISTICS_REBALANCE** | Red Ball Express priority tweaks, port clearance queues | 1 CP | 55 | \-10% to \-15% supply drift on one corps axis |
| **FRICTION_MEDIATION** | Defusing COMMAND_FRICTION between Montgomery, Bradley, Patton, or de Lattre | 2 CP | 68 | Friction escalates; \-3 to \-6 **Coalition Cohesion** shock |
| **PRESS_AND_CCS_BUFFER** | Offloading a routine Section 10 press briefing or CCS status memo | 1 CP | 60 | \+6 reporterHostility or \-4 pressTrust |
| **CRISIS_CONTAINMENT** | Emergency cover-up of leaks, SOVEREIGNTY_CRISIS, or supply panic | 2 CP | 80 | Severe **Coalition Cohesion** penalty (-6 to \-10) & CCS inquiry |

### 11.3 Deterministic Delegation Success Formula

Every delegated task resolves deterministically using SeededRNG against an explicit target score combining Smith's effective **adminRating** and **Coalition Cohesion**:  
`const effectiveAdmin = clamp(`  
  `state.cos.adminRating - (state.cos.cosFatigue >= 70 ? 15 : 0) + staffContinuityBonus,`  
  `0,`  
  `100`  
`);`

`// Weighted combination: 60% Chief of Staff admin stat, 40% Coalition Cohesion`  
`const delegationScore = 0.60 * effectiveAdmin + 0.40 * state.coalitionCohesion;`

`// Bounded deterministic roll (-15 to +15) via SeededRNG`  
`const variance = rng.nextInt(-15, 15);`  
`const finalMargin = delegationScore + variance - task.baseDC;`

* **Resolution Tiers**:  
    * **CRITICAL_SUCCESS (finalMargin \>= \+20)**: Task executes at zero extra CP cost, \-2 personalFriction on involved commanders, and \+2 **Coalition Cohesion** (or \+3 pressTrust for press delegation).  
    * **SUCCESS (finalMargin \>= 0\)**: Task executes cleanly as ordered; Eisenhower's personal **Span of Control** slot is preserved.  
    * **PARTIAL_SUCCESS (-14 \<= finalMargin \< 0\)**: Task completes with friction — \+12h delay, \+4 cosFatigue, and either \-1 to \-2 **Coalition Cohesion** or \+5 personalFriction (internal hidden metric in dc2).  
    * **FAILURE (finalMargin \< \-14)**: Delegation backfires — triggers the category's **Primary Failure Fallout**, emits COS_DELEGATION_FAILED, and pulls Eisenhower directly in (forcing an immediate 1–2 CP personal override or accepting the full cohesion/friction hit).

### 11.4 Coalition Cohesion & Hidden Relationship Feedback Loops

Delegation interacts bidirectionally with **Coalition Cohesion** and the hidden relationship metrics in *OB West & Corps Command AI \- SHAEF Game Design* (dc2):

* **Cohesion Below 40 (CCS Crisis Band)**: FRICTION_MEDIATION and CRISIS_CONTAINMENT suffer an additional \+12 baseDC penalty, modeling how Anglo-American political fracture paralyzes staff-level execution.  
* **Over-Delegation Penalty**: Delegating \>= 3 tasks to Smith in a single turn applies \+10 bonus cosFatigue and a \-3 **Coalition Cohesion** drag ("Eisenhower perceived as absent from personal coalition diplomacy").  
* **Hidden Commander Friction Buffer**: On a SUCCESS or CRITICAL_SUCCESS for FRICTION_MEDIATION, Smith absorbs \-5 to \-10 hidden personalFriction and temporarily suppresses politicalLoyalty bypass rolls for 1 turn without exposing numeric meters to the UI.

### 11.5 Turn-Phase Integration & Event Types

* **Phase 2 (DIRECTIVE) & Phase 4 (PLANNING)**: Player assigns tasks to Bedell Smith via delegateToChiefOfStaff().  
* **Phase 5 (EXECUTION)**: Headless engine resolves queued delegations deterministically with SeededRNG, applying CP savings, execution delays, and hidden dc2 relationship modifiers.  
* **Phase 7 (G5_AUDIT)**: Reconciles end-of-turn cosFatigue recovery or burnout checks and records delegation outcomes in the event log.  
* **Emitted GameEvent Types**:  
    * COS_TASK_DELEGATED  
    * COS_DELEGATION_RESOLVED  
    * COS_DELEGATION_FAILED  
    * COS_FATIGUE_THRESHOLD_CROSSED  
    * COS_BURNOUT_TRIGGERED

### 11.6 TypeScript Data Schemas (Reference)

`type CosDelegationCategory =`  
  `| "STAFF_COORDINATION"`  
  `| "LOGISTICS_REBALANCE"`  
  `| "FRICTION_MEDIATION"`  
  `| "PRESS_AND_CCS_BUFFER"`  
  `| "CRISIS_CONTAINMENT";`

`type DelegationOutcome =`  
  `| "CRITICAL_SUCCESS"`  
  `| "SUCCESS"`  
  `| "PARTIAL_SUCCESS"`  
  `| "FAILURE";`

`interface CosDelegationTask {`  
  `id: string;`  
  `category: CosDelegationCategory;`  
  `targetEntityId?: string;`  
  `baseDC: number;`  
  `cpSaved: number;`  
  `turnAssigned: number;`  
`}`

`interface ChiefOfStaffState {`  
  `commanderId: "smith_bedell";`  
  `adminRating: number; // 0..100 (baseline 88)`  
  `cosFatigue: number; // 0..100`  
  `staffContinuityBonus: number; // 0..10`  
  `burnoutTurnsRemaining: number;`  
  `queuedTasks: CosDelegationTask[];`  
  `delegatedCountThisTurn: number;`  
`}`

### 11.7 Milestone 11: Chief of Staff Delegation Verification Gate

* **Scope**: Implement delegateToChiefOfStaff(), resolveCosDelegations(), and auditCosFatigue() inside the headless core module.  
* **Verification Gate**: node \--test confirms:  
1. delegationScore weights effective adminRating at 60% and **Coalition Cohesion** at 40%, with exact \-15..+15 bounded variance from SeededRNG.  
2. cosFatigue \>= 70 applies the exact \-15 effective adminRating penalty; \>= 90 triggers COS_BURNOUT_TRIGGERED.  
3. **Coalition Cohesion \< 40** adds \+12 baseDC to FRICTION_MEDIATION and CRISIS_CONTAINMENT.  
4. PARTIAL_SUCCESS and FAILURE update hidden commander metrics (personalFriction, politicalLoyalty) strictly inside engine state without leaking numeric values to UI payloads.  
5. Zero DOM dependencies and 100% deterministic state hashes for identical seeds.

\---

## 12. Weather Simulation Model (Stochastic Engine & Environmental Effects)

This section specifies the **SHAEF Weather Simulation Engine**, modeling seasonal Western European atmospheric patterns, air superiority degradation, and logistics/supply chain attrition across the 1944–1945 campaign. All weather updates run strictly inside the headless simulation core.

### 12.1 Architectural Guardrails

1. **Strictly DOM-Free Headless Module**: All atmospheric state transitions, moisture accumulation, air sortie caps, and supply throughput multipliers reside in the headless core with zero DOM or UI references.  
2. **100% Deterministic `SeededRNG`**: Every weekly weather roll, storm duration check, and Channel gale trigger uses the injected `SeededRNG`. Never call `Math.random()`.  
3. **Bounded Probability Variance**: Seasonal atmospheric trends anchor every roll; stochastic variance is strictly bounded (`±10` percentage points by default) and clamped/renormalized so anomalous weather remains historically plausible (no midsummer blizzards or guaranteed clear skies during winter).  
4. **Event-Driven State Transitions**: The engine mutates `WeatherState` and emits ordered `GameEvent[]` entries consumed by UI, map overlays, and audio layers.

### 12.2 Seasonal Atmospheric Patterns (1944–1945 Western Front)

Turns are mapped to five seasonal regimes governing baseline weather probabilities and moisture trends:

| Seasonal Regime | Historical Window | Dominant Atmospheric Trend | Primary Operational Hazard |
| ----- | ----- | ----- | ----- |
| **EARLY_SUMMER** | May – Jun 1944 | Variable skies, intermittent Channel gales | June storm damage to Mulberry harbors & beachheads |
| **SUMMER** | Jul – Aug 1944 | High clear-sky probability, dry soil | Optimal air superiority & armored breakout mobility |
| **AUTUMN** | Sep – Nov 1944 | Rising cloud ceiling, sustained rainfall | `MUD` logistics drag; slower Red Ball Express & rail repair |
| **WINTER** | Dec 1944 – Feb 1945 | Freezing temperatures, low ceilings, blizzards | Grounded Allied air power; Ardennes-style surprise windows |
| **SPRING_THAW** | Mar – May 1945 | Melting snowpack, heavy river runoff | `FLOODED` rivers (Roer/Rhine); temporary thaw `MUD` |

### 12.3 Stochastic Weather Engine & Bounded Probability Variance

Weather is simulated per **Weather Zone** (`CHANNEL`, `NORMANDY_NORTH`, `CENTRAL_ARDENNES`, `SOUTHERN_ALSACE`, `RHINE_CORRIDOR`) using a **Markov-anchored seasonal transition matrix** with bounded `SeededRNG` variance:  
`// 1. Apply persistence inertia bonus (+15% to current state if within seasonal bounds)`  
`// 2. Apply bounded deterministic variance (-10% to +10% per state) via SeededRNG`  
`const rawProbabilities = WEATHER_STATES.map((candidate) => {`  
  `const base = SEASONAL_BASELINES[season][zone][candidate];`  
  `const inertia = candidate === prevState ? PERSISTENCE_BONUS : 0; // e.g., +0.15`  
  `const variance = rng.nextInt(-10, 10) / 100; // strict bounded variance`  
  `return clamp(base + inertia + variance, MIN_PROB_FLOOR[season][candidate], MAX_PROB_CAP[season][candidate]);`  
`});`

`// 3. Renormalize so probabilities sum strictly to 1.0 before sampling`  
`const sum = rawProbabilities.reduce((a, b) => a + b, 0);`  
`const normalized = rawProbabilities.map((p) => p / sum);`  
`const roll = rng.nextFloat(); // [0, 1)`

* **Moisture Index (`0..100`)**: Accumulates with `RAIN_STORM` (`+20`) and `SNOW_BLIZZARD` (`+15`), drains with `CLEAR` (`-15`) and `OVERCAST` (`-5`).  
* **Derived Ground Conditions**:  
    * `DRY`: moisture `< 40` and temp `> 0°C`  
    * `MUD`: moisture `>= 40` and temp `> 0°C`  
    * `FROZEN`: temp `<= 0°C` (improves off-road tank mobility while adding cold-weather supply drain)  
    * `FLOODED`: `SPRING_THAW` or consecutive `RAIN_STORM` turns with moisture `>= 80`

### 12.4 Air Superiority & Interdiction Impacts

Weather directly governs Allied air wing sortie rates, reconnaissance confidence, and close air support (CAS):

| Weather State | Sortie Efficiency Multiplier | CAS & Interdiction Impact | Recon / Deception Effect |
| ----- | ----- | ----- | ----- |
| **CLEAR** | `1.00` | Full tactical air superiority & rail interdiction | Full photo-recon; `FORTITUDE` & Ultra cross-check intact |
| **OVERCAST** | `0.65` | Moderate ceiling; reduced precision bombing | Partial recon; minor confidence band widening |
| **FREEZE** | `0.85` | Clear cold skies; strong interdiction | Full recon; high visibility of armored columns |
| **RAIN_STORM** | `0.25` | Heavy grounding; minimal interdiction | Recon severely degraded; \+1 turn OKW concealment |
| **FOG** | `0.15` | Near-total grounding of tactical wings | Blind sector; surprise attacks favored |
| **SNOW_BLIZZARD** | `0.10` | Complete grounding; no CAS support | Blind sector; maximum OKW counter-offensive window |

* **OKW Surprise Window**: Whenever `sortieEfficiency <= 0.25` in a frontline zone, enemy armored reserves suffer **zero air interdiction attrition** during redeployment, enabling winter counter-offensives (e.g., Ardennes / Battle of the Bulge) until skies clear.

### 12.5 Supply Chain & Logistics Effects

Environmental conditions propagate directly into **Phase 3 (`LOGISTICS`)** throughput and **Red Ball Express** efficiency:

* **Port & Beachhead Throughput (`CHANNEL` zone)**:  
    * `CLEAR` / `OVERCAST` / `FREEZE`: `100%` normal discharge capacity.  
    * `RAIN_STORM`: `-40%` beachhead/Mulberry throughput (`-10%` at cleared deep-water ports such as Antwerp).  
    * `FOG`: `-25%` unloading efficiency due to harbor navigation delays.  
    * Severe Gale (`RAIN_STORM` \+ `>= 2` consecutive turns in `CHANNEL`): triggers Mulberry repair surcharge and temporary tonnage cap.  
* **Red Ball Express & Road/Rail Attrition**:  
    * `MUD`: `+25%` truck convoy fuel consumption, `-20%` daily tonnage delivered.  
    * `SNOW_BLIZZARD`: `+35%` fuel consumption, `-30%` tonnage delivered, `+15%` vehicle breakdown attrition.  
    * `FLOODED`: halts pontoon bridge construction and adds `-30%` river-crossing assault modifier.  
* **Winter Supply Surcharge**: `FREEZE` and `SNOW_BLIZZARD` apply a `+15%` cold-weather fuel and winter-rations drain per active frontline division.

### 12.6 Turn-Phase Integration & Emitted `GameEvent` Types

* **Phase 1 (`INTELLIGENCE`)**: `updateWeather(state, rng)` rolls new zone weather so photo-recon and Ultra visibility constraints are locked immediately.  
* **Phase 3 (`LOGISTICS`)**: Applies `CHANNEL` port throughput caps, `MUD`/`SNOW_BLIZZARD` convoy attrition, and winter rations/fuel surcharges.  
* **Phase 4 (`PLANNING`)**: Caps assignable Allied air superiority and interdiction sorties by `sortieEfficiency`.  
* **Phase 5 (`EXECUTION`)**: Applies `GROUND_CONDITION` combat/movement modifiers and `FLOODED` river-crossing penalties.  
* **Phase 6 (`AI_REACTION`)**: OKW AI reads current-turn weather visibility (no omniscient future forecast) when evaluating counter-offensive commitment thresholds.  
* **Phase 7 (`G5_AUDIT`)**: Updates zone moisture index, applies weather drag to bridge/rail repair, and records end-of-turn weather snapshot.  
* **Emitted `GameEvent` Types**:  
    * `WEATHER_UPDATED`  
    * `WEATHER_FRONT_SHIFTED`  
    * `AIR_OPERATIONS_DEGRADED`  
    * `LOGISTICS_WEATHER_PENALTY`  
    * `GROUND_CONDITION_CHANGED`

### 12.7 Core TypeScript Data Schemas (Reference)

`type WeatherZone =`  
  `| "CHANNEL"`  
  `| "NORMANDY_NORTH"`  
  `| "CENTRAL_ARDENNES"`  
  `| "SOUTHERN_ALSACE"`  
  `| "RHINE_CORRIDOR";`

`type WeatherCondition =`  
  `| "CLEAR"`  
  `| "OVERCAST"`  
  `| "RAIN_STORM"`  
  `| "FOG"`  
  `| "SNOW_BLIZZARD"`  
  `| "FREEZE";`

`type GroundCondition = "DRY" | "MUD" | "FROZEN" | "FLOODED";`

`type SeasonRegime =`  
  `| "EARLY_SUMMER"`  
  `| "SUMMER"`  
  `| "AUTUMN"`  
  `| "WINTER"`  
  `| "SPRING_THAW";`

`interface ZoneWeatherState {`  
  `zone: WeatherZone;`  
  `condition: WeatherCondition;`  
  `ground: GroundCondition;`  
  `moistureIndex: number;        // 0..100`  
  `temperatureC: number;         // e.g. -10..28`  
  `consecutiveTurns: number;     // tracks storm/gale persistence`  
  `sortieEfficiency: number;     // 0.10..1.00`  
  `portThroughputMult: number;   // 0.30..1.00`  
  `supplyAttritionMult: number;  // 1.00..1.35`  
`}`

`interface WeatherState {`  
  `season: SeasonRegime;`  
  `zones: Record<WeatherZone, ZoneWeatherState>;`  
  `varianceBoundPct: number;     // default 10 (±10%)`  
  `persistenceBonus: number;     // default 0.15`  
`}`

### 12.8 Milestone 12: Weather Simulation Engine Verification Gate

* **Scope**: Implement `updateWeather()`, `computeGroundCondition()`, `getSortieEfficiency()`, and `applyWeatherLogisticsModifiers()` inside the headless core module.  
* **Verification Gate**: `node --test` confirms:  
1. Identical `SeededRNG` seeds produce 100% identical weekly weather states, moisture indices, and event hashes across a 52-turn campaign.  
2. Bounded variance strictly stays within `±varianceBoundPct` and probabilities renormalize to `1.0 ± 1e-9` with zero `NaN` values.  
3. Seasonal guardrails prevent impossible states (e.g., `SNOW_BLIZZARD` probability is strictly `0` in `SUMMER`).  
4. `sortieEfficiency <= 0.25` disables OKW air interdiction attrition and emits `AIR_OPERATIONS_DEGRADED`.  
5. `CHANNEL` `RAIN_STORM` cuts beachhead throughput by `40%` while cleared deep-water ports lose only `10%`.  
6. Zero DOM dependencies anywhere in the weather module.
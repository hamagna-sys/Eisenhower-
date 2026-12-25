# Eisenhower! — Design Doc 01: Core Concept & Rules

**Target Platform:** Mobile Browser (Portrait-first responsive web app, offline-capable via `localStorage` auto-save)  
**Genre:** Turn-Based Operational Wargame with Command/Political Friction  
**Visual & Brand Identity:** **Editorial Military Atlas** (clean paper-and-ink dossier UI) anchored by the **5-Star General of the Army** pentagonal star ring (`★★★★★`).  
**Playable Side (v1):** **Allies Only (SHAEF — Dwight D. Eisenhower)** vs. **OB West AI (Axis)**  
**Handoff Package:** `01_core_rules.md` • `02_map_and_units.md` • `03_dispatches_and_hq_systems.md` • `04_unit_insignias.md` • `05_ui_and_tech_spec.md`

---

## 1. Design Pillars

1. **You Are Eisenhower, Not a Platoon Leader.** Manage theater-level trade-offs over Overlord launch timing, fuel priority, air autonomy, press relations, and difficult coalition subordinates—against a reactive **OB West AI**.  
2. **Corps on the Map, Divisions Inside.** The hex grid stays readable on a phone screen with **12–18 Corps counters per side**, while each Corps contains **real named historical divisions** (e.g., *1st Infantry, 3rd Armored, 2nd SS Panzer*) with their own insignias, strength, fatigue, and experience.  
3. **Logistics and Politics Bite Harder Than Terrain.** Outrunning your supply lines, starving Montgomery to fuel Patton, or pulling too many heavy bombers off Germany to support ground troops creates concrete mechanical penalties—not just flavor text.  
4. **Diegetic HQ War Room, Zero Cliché Cards.** Recurring trade-offs live in **HQ Policy Toggles** (Red Ball shipping mix, Ordnance Requisition Queue, Press Posture, Commander's Flight visits), operational milestones happen organically on the map, and human crises arrive as dated **Teleprinter Dispatches**.  
5. **Built for One Strong, Legible Browser AI.** Scoping v1 to **Allies-only** lets Antigravity pour AI effort into making **OB West** execute coherent doctrines (*Mobile Delay*, *Westwall Defense*, *Winter Counterstroke*, *Collapse*).

---

## 2. Campaign Scope & Turn Cadence

| Parameter | v1 Spec | Rationale |
| ----- | ----- | ----- |
| **Theater** | Full Western Europe (All of France, Benelux, Western Germany; neutral/impassable borders) | Supports Normandy, Pas-de-Calais, Brittany, Flanders, and Operation Dragoon on one map |
| **Map Grid** | **`30 × 38` flat-top hexes** (\~28–32 km/hex), odd-q / axial coords | Room for real pockets, flank drives, and southern Rhône thrust; smooth pinch-zoom/pan |
| **Turn 0 Setup** | **General Staff (6 slots)** \+ **Overlord Launch Order** (Landing Site, Dragoon toggle, Jun 6 vs Jun 19\) | High replayability without an amphibious mini-game |
| **Campaign Span** | **June 6 / June 19, 1944 → May 8, 1945 (VE Day)** | **48 weekly turns** (Jun 6\) or **46 weekly turns** (Jun 19\) |
| **Playtime Target** | **\~2–3 hours** per full campaign (\~3 min/turn avg) | Fits weekend play or 15-min sessions via `localStorage` auto-save |

*Note: Each weekly turn opens with a dated **Morning SITREP** styled as a 1944 SHAEF teletype sheet summarizing weather, supply pulse, battle recaps, and `0–1` actionable Teleprinter Dispatches.*

---

## 3. Player (SHAEF) vs. AI Opponent (OB West)

| Aspect | Player: Allies (SHAEF — Eisenhower) | AI Opponent: Axis (OB West — von Rundstedt / Model) |
| ----- | ----- | ----- |
| **Strategic Goal** | Establish beachhead, liberate France/Benelux, open Antwerp, cross the Rhine, capture the Ruhr before May 8, 1945 | Deny Antwerp, bleed Allied fuel & momentum, hold the Westwall/Rhine line until May 8, 1945 |
| **Core Strength** | Superior manpower, reinforcements, and clear-sky tactical air power | Strong defensive terrain (bocage, rivers, Westwall forts) and elite Panzer divisions |
| **Primary Bottleneck** | **Logistics & Port Capacity:** Fuel is scarce until **Antwerp** is captured and its Scheldt approaches cleared | **Fuel & Air Supremacy:** Dwindling oil reserves; exposed moves in clear weather trigger Allied interdiction |
| **Command Friction** | **Bradley** (12th US), **Patton** (3rd US), **Montgomery** (21st UK), **Harris / Spaatz** (Air Barons), **Washington / Combined Chiefs** | Modeled internally by the **OB West Doctrine State Machine** (`05_ui_and_tech_spec.md`) |

---

## 4. SHAEF General Staff Setup (6 Slots: CoS \+ G-1 through G-5)

Before Turn 1, players select their **General Staff** (with a **1-tap "Historical Default"** button). Every pick gives a **clear buff and a real nerf** modifying existing core variables—no filler stat trees.

*Optional mid-campaign rule:* Players may replace one staff officer via HQ Menu once per quarter at a cost of **−15 Washington Trust**.

| Slot | Option A *(Balanced / Historical)* | Option B *(Aggressive / Specialized)* |
| ----- | ----- | ----- |
| **Chief of Staff (CoS)** | **Walter Bedell Smith:** \+5 starting Trust; −20% division transfer fatigue; smooth HQ continuity during Commander's Flight. *Nerf:* −5% Assault attack bonus. | **Hard-Charging Chief:** \+10% Assault attack bonus across US Corps. *Nerf:* Montgomery Trust decays 2× faster when starved; minor HQ drift on visit turns. |
| **Personnel (G-1)** | **Balanced Replacement Pool:** \+10% Replacement Points; `Refit` restores \+10 extra Fatigue. *Nerf:* −5% max attack bonus on newly reinforced units. | **Veteran Preservationist:** Destroyed/depleted divisions retain \+1 Experience tier on rebuild. *Nerf:* −15% weekly Replacement Points. |
| **Intelligence (G-2)** | **Kenneth Strong (Conservative):** \+1 Recon reveal range around supplied Corps; flags enemy Panzer buildup 1 turn earlier. *Nerf:* −10% Strategic Mission efficiency. | **Ultra / Aggressive Exploiter:** Reveals hidden enemy supply status & grants \+10% attack vs. weakened/unsupplied Corps. *Nerf:* Small chance of false-positive strength alerts. |
| **Operations (G-3)** | **Harold Bull (Broad Front):** −10% fuel penalty when operating multiple Army Groups simultaneously. *Nerf:* −10% breakthrough bonus for Armored Corps. | **Spearhead Planner:** \+15% Armored/Mechanized attack & \+1 bonus hex on decisive breakthroughs. *Nerf:* \+15% fuel consumption on `Assault` posture. |
| **Logistics (G-4)** | **John C. H. Lee (Red Ball Push):** \+15% overland road supply trace range. *Nerf:* −10% Replacement Points (trucks haul fuel over men). | **Port-First Planner:** \+25% port supply capacity once Antwerp/Channel ports open. *Nerf:* −10% starting fuel pool until Antwerp is cleared. |
| **Civil Affairs (G-5)** | **Coalition Diplomat:** \+50% faster liberated rail repair; \+5 Trust after liberating Paris/Brussels. *Nerf:* −5% fuel reserve (civilian relief trucks). | **Total War Administrator:** \+10% port/rail throughput in rear areas. *Nerf:* Lower liberated-zone stability; −10 Washington Trust if major cities suffer heavy attrition. |

---

## 5. Aerial Operations (3-Bucket Allied Model)

No individual flying airplane counters appear on the hex grid. Weekly **Air Wings** scale with **Weather** (`Clear`: 100%, `Rain/Mud`: 50%, `Overcast`: 30%, `Snow`: 20%) and **Washington Trust**:

1. **Attach to a Corps (Tactical Air Support):** Attach `1–2` Air Wings to any friendly Corps (`+15%` attack/defense odds per wing, `+10` enemy Fatigue, lifts Fog of War within 2 hexes).  
2. **Specific Strategic Missions (Targeted Sector / Hex Ops):** Commit `1–2` wings to `Rail/Bridge Interdiction`, `Carpet Bombing Prep` (−20% fort bonus), `Airborne / Supply Drop Cover`, or `Deep Recon Sweep` (3-hex radius).  
3. **Strategic Bombing (Political Lever & Modest Strain):** Unassigned wings feed Bomber Command / USSTAF raids—creating modest strain on German fuel/replacements while **appeasing Harris / Spaatz (Air Barons) and Washington**. Starving Strategic Bombing triggers Trust decay and protest dispatches.

*AI Luftwaffe (OB West):* Periodically commits scarce Readiness to shield a key Corps (halving Allied CAS bonus) or triggers *Operation Bodenplatte* (−40% Allied sorties for 2 turns).

---

## 6. Turn Sequence (5-Phase Player Loop)

1. **Briefing & Weather Phase** — Review weekly Weather, Supply Pulse, Battle Recaps, and reply to `0–1` reactive **Teleprinter Dispatches**.  
2. **Command & Logistics Phase** — Adjust **Red Ball Shipping Mix**, **Ordnance Requisition**, **Press Posture**, **Air Wings**, **Commander's Flight (`1/1` visit)**, division transfers, and replacements.  
3. **Operational Map Phase** — Move Corps counters on the `30×38` hex grid, declare attacks, and set Posture (`Assault`, `Standard`, `Hold / Dig In`, `Refit`).  
4. **Combat & Supply Resolution** — Deterministic engine resolves battles, retreats/pockets, Remagen bridge checks, and updates VP cities.  
5. **OB West AI & Auto-Save** — AI executes its **Doctrine State Machine**, calendar advances 7 days, and state auto-saves to `localStorage`.

---

## 7. Corps, Divisions, Supply & Fog of War

- **Corps Counter:** NATO symbol \+ echelon (`XXX`), Short Name, Aggregate Power, Supply Dot, Posture Badge, Air Wing Pip. Holds **up to 5 named divisions** (5th incurs −10% stacking friction). Movement equals slowest attached division's base movement.  
- **Divisions:** Track `strength (0..100)`, `experience (1..5)`, `fatigue (0..100)`, `attackBase`, `defenseBase`, `moveBase`, `fuelNeed`, and procedural **Insignia ID** (`04_unit_insignias.md`). Reassigning between supplied Corps takes **1 turn in transit** and adds `+15 Fatigue` (modified by CoS).  
- **Supply Trace (BFS):** From active Ports (Allies; **Antwerp `60`** activates only after Scheldt estuary hexes are cleared) and Western Germany Railheads (Axis). Costs: Rail `0.5`, Road `1.0`, Cross-country `2.0`. Enemy ZOC blocks trace.  
    - `Supplied` (100%) | `Low Fuel` (−25% attack, −1 MP) | `Out of Supply / Pocketed` (−40% attack, −25% defense, −2 MP, \+20 Fatigue/turn, no replacements).  
- **Fog of War (G-2):** Adjacent enemy Corps are always visible; non-adjacent Axis Corps display masked `?` silhouettes until revealed by Recon, G-2 radius, or Ultra dispatches.

---

## 8. Weather & Combat Resolution

| Season | Months | Clear | Overcast | Rain / Mud | Snow / Freeze |
| :---- | :---- | :---: | :---: | :---: | :---: |
| **Summer** | Jun–Aug | 65% | 25% | 10% | 0% |
| **Autumn** | Sep–Nov | 25% | 35% | 40% | 0% |
| **Winter** | Dec–Feb | 15% | 40% | 10% | 35% |
| **Spring** | Mar–May | 45% | 35% | 20% | 0% |

- **ZOC:** Full Corps exert ZOC into 6 adjacent hexes; entering enemy ZOC ends movement.  
- **Effective Power:** `Sum(DivPower × (Strength/100) × (1 - Fatigue/200) × ExpMod)` (`ExpMod` `0.85`–`1.20`).  
- **Terrain Modifiers (Defender):** Clear `1.00×` | Rough `1.20×` | Polder `1.25×` | Forest `1.30×` | Bocage `1.35×` | Urban `1.45×` | Westwall `1.55×` | River Crossing `+25%`.  
- **Odds Ratio:** `(AttackPower × PostureMod × SupplyMod × AirMod × StaffMod × SeededRandom(0.90..1.10)) / (DefensePower × TerrainMod × SupplyMod × FortMod × StaffMod)`  
    - `< 0.7` **Repulsed** | `0.7–1.19` **Stalemate** | `1.2–1.79` **Breakthrough (Retreat 1\)** | `1.8–2.5` **Decisive Retreat (1–2)** | `> 2.5` **Overrun / Shatter** (no retreat out of ZOC \= surrender).

---

## 9. Trust, Victory Conditions & v1 Guardrails

- **Trust (0–100):** `< 30` Friction (higher fuel demands / protest dispatches) | `30–70` Neutral | `> 70` Cooperative (+10% efficiency).  
- **Victory Cities (100 VP Total):** Paris `10`, Antwerp `15`, Brussels `5`, Arnhem `10`, Metz `5`, Bastogne `5`, Aachen `10`, Cologne/Bonn `15`, Ruhr `25`.  
- **Sudden Victory / Defeat:** Allies win early by holding **Ruhr \+ Antwerp \+ Cologne** before April 1945; defeat if **Washington Trust hits `0`** or Allies hold **neither Paris nor Antwerp** by Dec 1944.  
- **End-of-Campaign (May 8, 1945):** ≥ 75 VP **Decisive** | 55–74 **Operational** | 40–54 **Draw** | \< 40 **Strategic Defeat**.  
- **Out of Scope for v1:** **Playable Axis** *(v2 expansion; schemas remain side-agnostic)*, Eastern/Italian Fronts, tactical battle zoom-in, naval mini-game, flying hex air units, multiplayer backend, custom map editor.
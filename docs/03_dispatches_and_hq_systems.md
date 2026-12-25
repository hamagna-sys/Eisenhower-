# Eisenhower! — Design Doc 03: HQ Systems, Dispatches & Map Realities

**Design Goal:** Replace cliché "pop-up decision cards" with three authentic 1944 SHAEF war-room mechanisms:

1. **Living HQ Policy Toggles** (persistent dials changed anytime in the HQ drawer)  
2. **Map-Driven Realities** (emergent outcomes triggered directly on the `30×38` hex grid)  
3. **Reactive Teleprinter Dispatches** (dated military cables arriving inside the Morning SITREP inbox—triggered by actual board state, never a random shuffled deck)

---

## 1. Living HQ Policy Panel (Always Accessible)

Players can adjust these toggles during the **Command & Logistics Phase** every turn. Changes take effect immediately on the next supply/turn tick.

### A. Supply Shipping Mix (Total \= 100%, snap to 10% steps)

Controls what Red Ball trucks and active ports haul ashore:

| Channel | Default | Effect When High (`≥ 60%`) | Effect When Starved (`< 20%`) |
| :---- | :---: | :---- | :---- |
| **Fuel & Ammo** | `70%` | Full operational tempo; supports `Assault` posture across multiple Corps | Low Fuel penalties spread quickly across frontline Corps |
| **Winter Gear & Engineers** | `20%` | Builds **Winter Readiness** (cuts Snow/Freeze fatigue by up to 50%) & accelerates bridge repairs | Severe winter attrition (`+10` extra Fatigue/turn in Dec–Feb) |
| **Civilian Relief (G-5)** | `10%` | Boosts **Rear-Area Stability** & faster French/Benelux rail repair | Partisan/rail repair slowdowns; minor Washington Trust drag |

### B. Theater Ordnance Requisition Queue (Pick 1 Active)

Eisenhower doesn't design tanks—he prioritizes urgent field requisitions competing for limited shipping points. Fill a progress bar (`0 → 100%`) using **15%–20% excess shipping** or passive weekly progress (typically **3–6 turns** per item).

| Requisition | Turns Est. | One-Time / Ongoing Theater Effect | Trade-Off |
| :---- | :---: | :---- | :---- |
| **Culin Hedgerow ("Rhino") Cutters** | `3` | Cuts **Bocage** defender bonus from `1.35×` → `1.15×` for US/UK Armor | Costs `−10%` Fuel Pool while active |
| **76mm / Sherman Firefly Allocation** | `5` | **\+10% attack** for Allied Armored/Mech divisions vs. German Panzer/SS | Costs `−10%` Replacement Points while active |
| **Artillery Shell Reserve** | `4` | Grants **\+10% attack** theater-wide during `Assault` & Westwall attacks | Must be refilled after 4 heavy assault turns |
| **Bailey Bridge & Engineer Kits** | `4` | Halves **River Crossing** defender bonus (`+25%` → `+12%`) | Costs `−10%` Fuel Pool while active |
| **Early M26 Pershing Field Batch** | `6` | Upgrades 1 chosen US Armored division (`+4` Attack, `+2` Defense) | Available only after **Turn 22 (Nov 1944\)**; −5 Washington Trust if rushed |

### C. Chain of Command / Army Group Boundaries

In the HQ panel, players can reassign any Allied Corps between **Bradley (`12th US`)**, **Montgomery (`21st UK`)**, and **Devers (`6th US`, if Dragoon launched)**.

- **Realistic friction:** Reassigning a US Corps to Montgomery (e.g., to stabilize the Ardennes northern shoulder) boosts defensive coordination there **\+10%**, but immediately costs **−10 Bradley / Patton Trust**.  
- **National morale guardrail:** British/Canadian Corps placed under US command suffer mild friction (`−5%` until 2 turns pass); same for US Corps under UK command unless authorized during a declared Crisis.

---

## 2. Map-Driven Operational Realities (Zero Scripted Cards)

These iconic 1944–45 events happen **organically on the `30×38` hex grid**—no pop-up card required:

- **Opening Antwerp (`Scheldt Estuary`):** Capturing Antwerp city `(19,8)` awards **15 VP** immediately, *but* `portActive` stays **`false`** (`0` supply) until Allied Corps clear all adjacent German-held estuary/Walcheren hexes (`(18,7)`, `(18,8)`). Once cleared, Antwerp flips to **`portCapacity: 60`**, solving the Allied fuel crisis.  
- **Paris — Liberate or Bypass:** Moving a friendly Corps into Paris `(13,15)` awards **10 VP**, `+10` Washington/G-5 Trust, and unlocks a major rail hub. Leaving it surrounded lets you chase Germans east faster, though Trust drifts `−2/turn` until liberated.  
- **Natural Pockets (Falaise / Ruhr):** Cutting off an enemy Corps from German railheads via ZOC triggers `out_of_supply` (`+20 Fatigue/turn`, surrender if forced to retreat with no open hex).  
- **Airborne Drop Order (*Market Garden* / *Varsity*):** Any Corps containing an `airborne` division (e.g., `VII US`, `I UK`, `XVIII Airborne`) can execute a **1-time Drop Order** up to `6 hexes` ahead onto a `clear` / `urban` / bridge hex (requires `≥ 1` attached Air Wing \+ `Clear/Overcast` weather). Lands with `+20 Fatigue` and `3 turns` of emergency supply—linking up before supply runs out is purely up to your ground push.  
- **Rhine Bridge Demolitions (*Remagen*):** The first time an Allied Corps enters a **Rhine river crossing** hex, roll `15%` chance the bridge is **captured intact** (cancels river crossing penalty on adjacent counterattacks and speeds supply immediately). Otherwise, OB West blows the span (`Bailey Bridge` kit or 2 turns engineer repair required).

---

## 3. Reactive Teleprinter Dispatches (Morning SITREP Inbox)

Dispatches arrive in the **Morning SITREP** with authentic stamped headers (`FROM`, `DATE`, `PRIORITY: ROUTINE / URGENT / FLASH`). Most are **1-line intel notes**; only genuine command crises require a **2- or 3-option stamped reply** (`APPROVE`, `DENY`, `COMPROMISE`).

**Anti-Spam Rule:** Max **1 actionable Dispatch per turn**, minimum **4-turn cooldown** per sender on repeated grievances.

### A. Coalition Egos & Subordinate Cables

| Dispatch ID | Sender | Trigger Condition | Reply Choices & Effect |
| ----- | ----- | ----- | ----- |
| `monty_fuel_low` | `GEN. MONTGOMERY` | `21st UK` Corps on `low_fuel` for 2 consecutive turns | **Prioritize North** (`+15` Monty Trust, `−10` Patton Trust, auto-sets 21st UK `priority`) • **Hold Broad Front** (`−10` Monty Trust, balanced fuel) • **Reprimand** (`−18` Monty Trust, `+5` Washington Trust) |
| `patton_fuel_low` | `GEN. PATTON` | `12th/3rd US` Corps on `low_fuel` while pushing east | **Feed 3rd Army** (`+15` Patton Trust, `−10` Monty Trust) • **Hold Line** (`−12` Patton Trust, saves Fuel) |
| `bradley_transfer` | `GEN. BRADLEY` | Player transfers US Corps to Montgomery during crisis | **Confirm Temporary** (`−5` Bradley Trust, `+10` Monty Trust, restores after 4 turns) • **Return to Bradley** (`+10` Bradley Trust, `−10` Monty Trust) |
| `air_barons_protest` | `MARSHAL HARRIS / GEN. SPAATZ` | `Strategic Bombing` wings `< 20%` of weekly pool for 3 turns | **Restore Bomber Autonomy** (locks `2` wings to Strategic Bombing for 3 turns, `+15` Air Barons Trust, `+5` Washington Trust) • **Override for Ground Push** (`−15` Air Barons Trust, `−5` Washington Trust, keeps tactical wings) |
| `washington_slow` | `GEN. MARSHALL` | Turn ≥ 18 (`Oct 1944`) and **neither Paris nor Antwerp** held | **Request Extra Wave** (`+20%` Fuel for 2 turns, `−10` Washington Trust) • **Assure Offensive** (`+5` Washington Trust, must capture a VP city in 4 turns or `−15`) |
| `de_gaulle_paris` | `GEN. DE GAULLE` | Allied Corps within 2 hexes of Paris `(13,15)` | **Commit French/US Division to Liberate** (`+10` Rear Stability & Trust, uses 1 Corps move) • **Bypass North** (`−10` G-5 Stability, faster chase) |

### B. Logistics, Weather & Replacement Crises

| Dispatch ID | Sender | Trigger Condition | Reply Choices & Effect |
| ----- | ----- | ----- | ----- |
| `shell_ration` | `G-4 COM-Z` | Turn ≥ 16 and `≥ 3` Corps in `Assault` posture | **Ration Across Front** (`−10%` attack for 2 turns, saves `15%` Fuel/Ammo) • **Emergency Lift** (`+10%` Assault attack, `−10%` Fuel Pool) |
| `winter_alert` | `G-4 COM-Z` | Turn ≥ 22 (`Nov 1944`) and `Winter Gear` mix `< 20%` | **Divert Trucks to Coats** (auto-shifts mix to `30% Winter`, `−10%` Fuel this turn) • **Stay on Ammo** (no change, flags risk of Snow fatigue) |
| `infantry_shortage` | `G-1 PERSONNEL` | Total Allied division avg strength `< 65%` | **Comb Rear-Area Troops** (`+40` Replacement Points, new draftees `Exp 1`, `−5` Rear Stability) • **Hold & Request US Draft** (`+10` Washington Trust cost, arrives in 3 turns at `Exp 2`) |
| `mulberry_storm` | `ADMIRAL RAMSAY` | Turn 2–4 (only if `Normandy` \+ `June 6` selected) | *Informational Flash:* Channel storm halves Mulberry capacity for 1 turn (`−10` port cap). Makes **Cherbourg** urgent! |

### C. G-2 Intelligence & OB West Counterstrokes

| Dispatch ID | Sender | Trigger Condition | Reply Choices / Effect |
| ----- | ----- | ----- | ----- |
| `ultra_panzer_buildup` | `G-2 ULTRA` | OB West enters `winter_counterstroke` doctrine (Dec 1944\) | *Intel Flash:* Reveals **Ardennes-facing Axis Corps** for 2 turns \+ warning note on Overcast weather! *(Earlier by 1 turn if `Kenneth Strong` is CoS/G-2.)* |
| `bodenplatte_strike` | `SHAEF AIR HQ` | Axis AI triggers *Operation Bodenplatte* (Dec–Jan) | *Flash:* Allied Air Wings cut **`−40%` for 2 turns**; Luftwaffe Readiness permanently depleted (`0`). |
| `westwall_alert` | `G-2 INTEL` | First Allied Corps reaches within 2 hexes of Westwall | *Informational:* Highlights Siegfried Line hexes (`1.55×` defense) & recommends `Artillery Reserve` or `Carpet Bombing Prep`. |
| `final_push_berlin` | `GEN. MARSHALL` | Turn ≥ 36 and Allied Corps east of the **Rhine** | **Push Straight for Ruhr/Elbe** (`+10` Washington Trust, safer supply) • **Drive Hard East** (`−5` Washington Trust, high fatigue & attrition prestige bonus) |

---

## 4. TypeScript Schemas for Antigravity

```ts
export interface HQPolicies {
  shippingMix: {
    fuelAmmo: number;        // 0..100 (sum = 100)
    winterGear: number;
    civilianRelief: number;
  };
  activeRequisitionId: string | null;
  requisitionProgress: Record<string, number>; // 0..100
  unlockedRequisitions: string[];
  strategicBombingTarget: "oil" | "rail_flak";
}

export interface DispatchReplyOption {
  id: string;
  label: string;             // Short military stamp text
  effectSummary: string;     // Shown clearly under button
  applyEffectKey: string;    // Maps to reducer function
}

export interface DispatchMessage {
  id: string;
  turnReceived: number;
  dateISO: string;
  from: string;              // e.g. "GEN. MONTGOMERY"
  priority: "ROUTINE" | "URGENT" | "FLASH";
  subject: string;
  body: string;              // 2-3 terse sentences, 1944 cable voice
  requiresReply: boolean;
  resolved: boolean;
  chosenOptionId?: string;
  options?: DispatchReplyOption[];
}

export interface AirborneDropOrder {
  corpsId: string;
  targetCol: number;
  targetRow: number;
  airWingsCommitted: number;
}
```

---

## 5. Eisenhower's Personal Visits ("Commander's Flight")

Once per turn during the **Command & Logistics Phase**, Eisenhower can travel personally via **C-47 / Staff Car** to **one destination** (1 tap on an Army Group HQ, frontline Corps, or Rear HQ/London):

- **Weather Rule:** `Clear / Rain` allows flying **anywhere on the map**. `Overcast / Snow` restricts travel to **adjacent/friendly road-linked HQ** (or delays distant trips to the next turn).  
- **Visit Effects:**  
    - **Army Group Commander (`Montgomery`, `Bradley`, `Patton`, `Devers`):** **\+10 Trust**, clears/softens 1 active grievance dispatch, and grants **\+5% combat coordination** to that Army Group for 1 turn.  
    - **Frontline Corps:** **−15 Fatigue** across all attached divisions \+ firsthand Fog of War reveal on all adjacent enemy hexes.  
    - **Rear HQ / Air Command (`Harris / Spaatz` or `Washington`):** **\+8 Trust** with Air Barons / Combined Chiefs (buffers Strategic Bombing friction).  
- **UI Note:** Keep as a **single optional map-tap or HQ pill (`VISIT: 1/1`)**—no separate airplane flight-path or fuel minigame.  
- **CoS Continuity Tie-In:** Picking **Walter Bedell Smith** as Chief of Staff keeps SHAEF running smoothly while Ike travels (zero HQ drift penalty on visit turns); picking the **Hard-Charging Chief** risks minor unvisited-commander trust drift (`−2`) during busy weeks.

---

## 6. SHAEF Press Posture (Public Relations Division)

Accessible inside the **STAFF / HQ Drawer** (`1` active toggle, changeable once per turn). Models Eisenhower's management of war correspondents and coalition credit without adding a separate media minigame:

| Press Posture | Mechanical Effect | Trade-Off |
| ----- | ----- | ----- |
| **Open Briefing** *(Default)* | Steady **Washington Trust** (`+1/turn` during advances) & cushions casualty trust hits | Slight chance OB West AI detects your main `Assault` buildup 1 turn early |
| **Strict Blackout** | Boosts **G-2 Surprise** (delays OB West AI reacting to your next `Assault` sector) | Slowly drains **Washington Trust** (`−2` on quiet or high-loss turns) |
| **Spotlight Montgomery** | **\+5 Montgomery Trust** per turn active | **−5 Patton / Bradley Trust** per turn active |
| **Spotlight Patton** | **\+5 Patton Trust** per turn active | **−5 Montgomery Trust** per turn active |

*(Schema addition for `HQPolicies`: `pressPosture: "open" | "blackout" | "spotlight_monty" | "spotlight_patton"`.)*
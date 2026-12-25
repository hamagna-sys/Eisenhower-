# Eisenhower! — Design Doc 02: Map, Orders of Battle & Data Schemas

**Map Size:** `30 × 38` flat-top hexes (`col: 0..29`, `row: 0..37`, \~1,140 tiles)  
**Coordinate System:** Odd-q vertical offset (`col, row`) for authoring readability; convert to axial `(q, r)` at runtime (`q = col`, `r = row - (col - (col & 1)) / 2`).  
**Geography:** All of France, Belgium, Netherlands, and Western Germany (plus impassable/decorative border hexes for Britain, Spain, Italy, Denmark, and neutral Switzerland).  
**Scale:** \~28–32 km per hex. Corps counters sit on hexes; named historical divisions live inside each Corps.

---

## 1. Theater Framing & Camera Behavior (Mobile)

- **Overview Mode:** Shows the full `30×38` Western European theater with major city labels, front line tint, Westwall dashed line, and Corps silhouettes.  
- **Tactical Zoom Mode (Default on Turn Start):** Automatically centers on the active landing zone / front line at **\~1.8×–2.2× zoom** so individual hexes are comfortably thumb-tappable (\~48–56 px minimum touch target).  
- **Scrollable Viewport:** Smooth drag-to-pan and pinch-to-zoom, bounded to playable land/coastal hexes. A compact **Jump-to-Sector** pill cycles `North (Benelux/Ruhr)` → `Center (France/Lorraine)` → `South (Rhône/Dragoon)`.

---

## 2. Terrain Types & Movement/Combat Table

| Terrain Key | Visual Style | Move Cost (Inf / Arm) | Defender Mod | Supply Trace Cost | Notes |
| :---- | :---- | :---: | :---: | :---: | :---- |
| `clear` | Parchment tan / grass | 1 / 1 | `1.00×` | `1.0` | Standard open country |
| `bocage` | Hedge-hatched olive | 2 / 2 | `1.35×` | `1.5` | Normandy/Brittany hedgerows |
| `forest` | Dark olive trees | 2 / 3 | `1.30×` | `1.5` | Ardennes, Vosges, Black Forest |
| `rough` | Contoured brown hills | 2 / 2 | `1.20×` | `1.5` | Massif Central, Eifel, Hürtgen |
| `urban` | Slate city block icon | 1 / 2 | `1.45×` | `0.5` | Major cities / rail hubs |
| `polder` | Blue-green dike grid | 2 / 3 | `1.25×` | `1.5` | Low Countries coastal flats (floodable) |
| `westwall` | Red-brown zigzag fort | 2 / 3 | `1.55×` | `1.0` | Siegfried Line bunker belt (German border) |
| `sea` | Slate blue water | Impassable | — | — | English Channel, Atlantic, Med |
| `border_neutral` | Hatched light tan | Impassable | — | — | Switzerland, Spain, UK, Italy, Denmark |

**Overlays (per hex or hex-edge):**

- `road: true` — Overrides terrain move cost to `1` (unless `Mud/Snow` adds `+1` off-road penalty); supply cost `1.0`.  
- `rail: true` — Strategic move bonus; supply cost **`0.5`** when friendly-controlled & undamaged.  
- `riverEdges: number[]` — Hex-edge indices (`0..5`) crossing major rivers (Seine, Loire, Rhône, Meuse, Moselle, Rhine). Attacking across a river adds **`+25%` Defender bonus**.  
- `portCapacity: number` — `0` (inland), `10` (minor), `25` (medium), `60` (Antwerp deep-water super-port).

---

## 3. Key Cities, Ports & Victory Points (`col, row`)

*Coordinates are anchor points for Antigravity's map generator; adjust ±1 hex only if needed to align coastal silhouettes.*

| City / Objective | `(col, row)` | Country | Port Cap | VP | Role / Special Rule |
| :---- | :---: | :---- | :---: | :---: | :---- |
| **Brest** | `(2, 16)` | France | 20 | 0 | Brittany deep-water port |
| **Quiberon / Lorient** | `(4, 19)` | France | 15 | 0 | Brittany Turn 0 landing anchor |
| **Cherbourg** | `(7, 11)` | France | 25 | 0 | Early Normandy deep-water port |
| **Caen / Bayeux** | `(9, 13)` | France | 10 | 0 | Normandy Turn 0 landing anchor (Mulberry) |
| **Paris** | `(13, 15)` | France | 0 | **10** | Major rail hub; \+10 Trust on liberation |
| **Bordeaux** | `(7, 26)` | France | 15 | 0 | SW Atlantic port (light garrison) |
| **Toulouse** | `(11, 31)` | France | 0 | 0 | Southern rail junction |
| **Lyon** | `(18, 25)` | France | 0 | 0 | Rhône Valley gateway |
| **Marseille** | `(19, 32)` | France | 25 | 0 | Operation Dragoon supply port |
| **Toulon** | `(20, 33)` | France | 15 | 0 | Operation Dragoon landing anchor |
| **Calais / Boulogne** | `(14, 8)` | France | 20 | 0 | Pas-de-Calais Turn 0 landing anchor |
| **Ostend / Zeebrugge** | `(17, 7)` | Belgium | 15 | 0 | Flanders Coast Turn 0 landing anchor |
| **Antwerp** | `(19, 8)` | Belgium | **60** | **15** | Critical super-port (active when Scheldt cleared) |
| **Brussels** | `(19, 10)` | Belgium | 0 | **5** | Central Benelux hub |
| **Arnhem** | `(21, 6)` | Netherlands | 0 | **10** | Lower Rhine bridgehead |
| **Bastogne** | `(21, 13)` | Belgium | 0 | **5** | Ardennes road junction |
| **Metz** | `(22, 16)` | France | 0 | **5** | Lorraine fortress gateway |
| **Aachen** | `(22, 11)` | Germany | 0 | **10** | First German city / Westwall breach |
| **Cologne / Bonn** | `(24, 11)` | Germany | 0 | **15** | Central Rhine crossing |
| **Ruhr (Essen/Dortmund)** | `(25, 8)` | Germany | 0 | **25** | Decisive war-winning industrial heartland |
| **Frankfurt** | `(26, 15)` | Germany | 0 | 0 | Axis railhead / eastern supply source |
| **Stuttgart** | `(26, 20)` | Germany | 0 | 0 | Southern German reserve hub |
| **Munich** | `(28, 24)` | Germany | 0 | 0 | Deep Axis southern supply anchor |

*Total Available VP:* **100 VP** (Allies win Decisive at ≥ 75 VP, Operational 55–74, Draw 40–54, Defeat \< 40).

---

## 4. Turn 0 Setup: "OVERLORD LAUNCH ORDER"

All three choices resolve cleanly on **Turn 0** right after **General Staff Selection**—no separate amphibious mini-game required.

### A. Primary Landing Site (North)

| Choice | Beachhead Hexes | Initial Corps Landed | Starting Fuel / Port | Immediate Trade-Off |
| ----- | ----- | ----- | ----- | ----- |
| **Normandy** *(Historical)* | `(8,12)`, `(9,13)` | V US, VII US, I UK | Mulberry `20` \+ Cherbourg target | Balanced bocage resistance; standard OB West alert |
| **Pas-de-Calais** *(High Risk)* | `(13,8)`, `(14,8)` | V US, VII US, I UK | Small beaches `15` | Closest to Antwerp/Ruhr; **−15% starting division strength** & \+1 adjacent German Panzer Corps |
| **Brittany** *(Cautious)* | `(3,18)`, `(4,19)` | V US, VII US, I UK | Fast deep ports `35` | Lightest initial defense & **\+20% early fuel**; **−10 Washington Trust**, long road to Rhine |
| **Flanders / Belgian Coast** *(Bold)* | `(16,7)`, `(17,7)` | V US, VII US, I UK | Flooded coast `15` | Almost adjacent to Antwerp; **−50% Air Wings for Turns 1–2** & polder movement penalty |

### B. Operation Dragoon Toggle (South — Marseille / Toulon)

- **`Commit Dragoon` *(Historical)*:** On **Turn 9 (mid-Aug 1944\)**, spawns **6th Army Group** (`VI US`, `I FR`) at `(19,32)` / `(20,33)` with Marseille port supply (`25`). *Cost:* Delays 1 US Corps & −10% fuel pool during Turns 1–4.  
- **`Cancel Dragoon & Divert North`:** No southern landing occurs. Instead, `VI US` and extra fuel/shipping arrive directly at your northern beachhead **4 weeks earlier** (Turn 5), leaving Axis southern forces free to march north unless blocked.

### C. Launch Window

- **`June 6, 1944` *(Go in Marginal Weather)*:** **48 weekly turns** to May 8, 1945. Turn 1 opens `Overcast` (30% Air Wings) \+ slight beach fatigue (`+10`), **but OB West is surprised** (no German Panzer movement on Turn 1\) & **\+5 Washington Trust**.  
- **`June 19, 1944` *(Delay for Clear Skies)*:** **46 weekly turns** to May 8, 1945. Turn 1 opens `Clear` (100% Air Wings) & rested divisions (`0` extra fatigue), **but OB West gets \+15% readiness** & **−5 Washington Trust**.

---

## 5. Starting Order of Battle — Allies (SHAEF)

*(Exact initial divisions inside Corps; stats use `attackBase / defenseBase / moveBase / exp`)*

### Turn 1 Landing Wave (Allies)

- **VII US Corps** *(Infantry/Breakthrough)*  
    - `4th Infantry Div (US)` — `12 / 14 / 3 / Exp 3`  
    - `9th Infantry Div (US)` — `12 / 14 / 3 / Exp 3`  
    - `82nd Airborne Div (US)` — `11 / 12 / 3 / Exp 4` *(Air-drop capable)*  
- **V US Corps** *(Assault Infantry)*  
    - `1st Infantry Div (US)` — `14 / 15 / 3 / Exp 4`  
    - `29th Infantry Div (US)` — `11 / 13 / 3 / Exp 2`  
    - `2nd Armored Div (US)` — `16 / 12 / 5 / Exp 4`  
- **I UK / XXX UK Corps** *(Commonwealth)*  
    - `3rd Infantry Div (UK)` — `12 / 14 / 3 / Exp 3`  
    - `50th Infantry Div (UK)` — `12 / 14 / 3 / Exp 4`  
    - `6th Airborne Div (UK)` — `10 / 11 / 3 / Exp 4` *(Air-drop capable)*

### Allied Reinforcement Schedule (Turns 2–20)

- **Turn 3:** **XII US Corps (Patton — 3rd Army):** `4th Armored`, `35th Infantry`, `80th Infantry`  
- **Turn 3:** **II Canadian Corps:** `2nd CA Inf`, `3rd CA Inf`, `4th CA Arm`  
- **Turn 5:** **XIX US Corps:** `3rd Armored`, `30th Infantry` *(+ `VI US` early if Dragoon canceled!)*  
- **Turn 6:** **VIII UK Corps:** `7th Armored (Desert Rats)`, `11th Armored`, `51st Highland`  
- **Turn 8:** **XVIII Airborne Corps (Reserve):** `101st Airborne`, `17th Airborne` *(staged for Market Garden / Ardennes relief)*  
- **Turn 9 (if Dragoon committed):** **6th Army Group** at Marseille/Toulon:  
    - **VI US Corps:** `3rd Infantry`, `36th Infantry`, `45th Infantry`  
    - **I French Corps:** `1st French Arm`, `3rd Algerian Inf`  
- **Turn 14:** **XV US Corps** (`2nd French Arm`, `79th Inf`) & **IX US Corps** (northern wing reinforcement)  
- **Turn 22:** **III US Corps** (`6th Armored`, `26th Inf`, `87th Inf`) — fresh winter reserve

---

## 6. Starting Order of Battle — Axis (OB West AI)

*Spread across coastal sectors, reserve belts, and southern garrisons so the `30×38` map feels occupied and reactive.*

### Northern & Atlantic Wall Front

- **LXXXIV Corps** *(Normandy coast)* — `352nd Inf`, `716th Static`, `91st Air Landing`  
- **XV Army Static Corps** *(Pas-de-Calais)* — `47th Inf`, `331st Inf`, `344th Inf`  
- **XXV Corps** *(Brittany garrison)* — `265th Inf`, `266th Inf`, `343rd Inf`  
- **LXXXIX Corps** *(Flanders / Antwerp defense)* — `712th Inf`, `70th Inf`

### Mobile Panzer Reserves (Staged Inland)

- **I SS Panzer Corps** *(near Paris/Seine)* — `1st SS "LSSAH"`, `12th SS "Hitlerjugend"`, `17th SS PzG`  
- **XLVII Panzer Corps** *(Central reserve)* — `2nd Panzer`, `116th Panzer`, `Panzer Lehr`  
- **II SS Panzer Corps** *(Ardennes/Belgium rail reserve)* — `9th SS`, `10th SS`

### Southern & Rhône Valley Garrison (Army Group G)

- **LXII Corps** *(Marseille / Toulon coast)* — `242nd Inf`, `244th Inf`  
- **IV Luftwaffe Field Corps** *(Bordeaux / SW France)* — `159th Inf`, `11th Panzer` *(pulls north if Dragoon fires or northern front collapses)*

### Scripted Axis AI Reinforcements (Turns 12–28)

- **Turn 12–16 (Westwall Rebuild):** `1st Fallschirmjäger Corps`, `LXXXI Corps` (Volksgrenadier divisions entering at `Exp 1–2`)  
- **Turn 24 (December — Winter Counterstroke / Ardennes Pool):** `6th Panzer Army` (`2nd SS`, `9th SS` reconstituted \+ `1st SS` refit), `5th Panzer Army` (`LVIII Pz`)

---

## 7. Data Schemas for Antigravity (TypeScript Interfaces)

```ts
export type Side = "allies" | "axis";
export type TerrainType =
  | "clear" | "bocage" | "forest" | "rough"
  | "urban" | "polder" | "westwall" | "sea" | "border_neutral";
export type WeatherType = "clear" | "overcast" | "rain_mud" | "snow_freeze";
export type PostureType = "assault" | "standard" | "hold" | "refit";
export type DivisionType =
  | "infantry" | "armored" | "mechanized"
  | "airborne" | "volksgrenadier" | "ss_panzer" | "static";

export interface HexTile {
  col: number;              // 0..29
  row: number;              // 0..37
  terrain: TerrainType;
  owner: Side | "neutral";
  cityName?: string;
  vpValue?: number;         // 0 if non-VP city
  portCapacity?: number;    // 0..60
  portActive?: boolean;     // Antwerp requires Scheldt cleared
  hasRoad: boolean;
  hasRail: boolean;
  railDamaged?: boolean;
  riverEdges: number[];     // 0..5 hex edges
  interdictedTurns?: number;
  carpetBombedTurn?: number;
  fortLevel: number;        // 0..2 (Westwall = 2)
  supplySource?: Side;
}

export interface Division {
  id: string;
  name: string;
  type: DivisionType;
  nationality: "US" | "UK" | "CA" | "FR" | "DE";
  strength: number;         // 0..100
  maxStrength: number;
  experience: 1 | 2 | 3 | 4 | 5;
  fatigue: number;          // 0..100
  attackBase: number;
  defenseBase: number;
  moveBase: number;
  fuelNeed: number;
  inTransitTurns?: number;  // >0 while transferring between Corps
}

export interface Corps {
  id: string;
  name: string;             // e.g. "VII US"
  side: Side;
  armyGroup: string;        // e.g. "12th US", "21st UK", "6th US"
  col: number;
  row: number;
  divisions: Division[];    // Max 5
  posture: PostureType;
  fuelPriority: "low" | "normal" | "priority";
  supplyStatus: "supplied" | "low_fuel" | "out_of_supply";
  attachedAirWings: number; // 0..2
  revealedToPlayer: boolean;
  hasMoved: boolean;
  hasAttacked: boolean;
}

export interface StaffSelection {
  cos: string;
  g1_personnel: string;
  g2_intel: string;
  g3_ops: string;
  g4_logistics: string;
  g5_civilAffairs: string;
}

export interface OverlordPlan {
  landingSite: "normandy" | "pas_de_calais" | "brittany" | "flanders";
  commitDragoon: boolean;
  launchDate: "1944-06-06" | "1944-06-19";
}

export interface CampaignState {
  turn: number;
  maxTurns: number;         // 48 (Jun 6) or 46 (Jun 19)
  dateISO: string;
  weather: WeatherType;
  overlordPlan: OverlordPlan;
  staff: StaffSelection;
  fuelPool: number;
  replacementPoints: number;
  rearAreaStability: number; // 0..100
  airWingsTotal: number;
  airStrategicBombingWings: number;
  trust: {
    bradley: number;
    patton: number;
    montgomery: number;
    airBarons: number;      // Harris / Spaatz
    washington: number;     // Combined Chiefs
  };
  axisInternal: {
    fuelPool: number;
    luftwaffeReadiness: number;
    doctrine: "mobile_delay" | "westwall_defense" | "winter_counterstroke" | "collapse";
    panzerSurpriseLockTurns: number;
  };
  hexes: HexTile[];
  corps: Corps[];
  activeEventsTriggered: string[];
  battleLog: string[];
}
```

---

## 8. Schema Update — Individual Division Hexes & Corps HQ Command Radius

*(Supersedes the nested-only coordinates in Section 7 so divisions occupy and maneuver on their own hexes tethered to their Corps HQ.)*

```ts
export interface DivisionPositionFields {
  corpsId: string;              // Parent Corps HQ id
  insigniaId: string;           // Matches InsigniaSpec.id in Doc 04
  col: number;                  // Division's own map hex (0..29)
  row: number;                  // Division's own map hex (0..37)
  inCommandRadius: boolean;     // True when hexDistance(div, corpsHQ) <= 3
  hasMoved: boolean;
  hasAttacked: boolean;
  sectorTag?: string;           // Auto-labeled e.g. "FRONT: SAINT-LÔ" or "RESERVE"
}

export interface CorpsHQCommandFields {
  insigniaId: string;           // Matches InsigniaSpec.id in Doc 04
  commandRadius: number;        // Default: 3 hexes
  standingOrder: "manual" | "advance_to_hex" | "hold_sector" | "refit";
  standingOrderTarget?: { col: number; row: number };
}
```

- **Stacking Limit:** Max **2 friendly Divisions** per hex (or `1` Corps HQ \+ `2` Divisions); exceeding triggers stacking friction.  
- **Out-of-Command Rule:** Divisions `> 3 hexes` from their Corps HQ suffer **`−20%` combat & movement efficiency** (exempt: `airborne` divisions during their 3-turn Drop window).
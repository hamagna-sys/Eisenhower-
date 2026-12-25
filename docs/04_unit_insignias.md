# Eisenhower! — Design Doc 04: Unit Insignias & Heraldry Catalog

**Purpose:** Defines the visual insignia, color palette, geometric motifs, and procedural SVG specifications for **every Army Group, Corps, and Division** in `02_map_and_units.md`.

**Rendering Strategy:** All insignias are designed as lightweight procedural **`<svg viewBox="0 0 64 64">`** badges (no external raster PNG packs needed)—staying crisp on high-DPI mobile screens and keeping bundle size tiny for Antigravity.

## 1. Visual Architecture & Display Rules

| UI Surface | What Is Rendered | Target Size |
| ----- | ----- | ----- |
| **Hex Map Counter (Corps)** | Standard **NATO APP-6 symbol** (`Infantry X`, `Armored oval`, `Airborne wings`, `Static/Fort`) \+ echelon (`XXX`) \+ faction tint \+ compact Corps badge dot | `36×28 px` (at 2× zoom) |
| **Corps Inspector Drawer** | Full **Corps Insignia** in header \+ **Divisional Shoulder Patch / Emblem** next to each attached division row | `32×32 px` / `28×28 px` |
| **Morning SITREP & HQ Panel** | **Army Group / Theater Patch** beside sender name (`SHAEF`, `12th US`, `21st UK`, `6th US`, `OB West`) | `28×28 px` |
| **Fog of War (Unrevealed Axis)** | Matte charcoal `#2E3236` counter with generic `?` silhouette — hides exact Corps/Division insignia until reconned | `36×28 px` |

### Historical & Distribution Asset Policy (Axis Insignias)

To keep *Eisenhower!* historically grounded while fully compliant with global web/mobile distribution standards:

* **Heer / Wehrmacht / Luftwaffe units** use authentic historical **Truppenkennzeichen** (geometric divisional tactical markings—trident, greyhound, gothic "L", keys, shields, Balkenkreuz) with **zero swastikas**.  
    
* **Waffen-SS Panzer formations** use clean, **non-extremist geometric tactical shields** (slate/charcoal/silver chevrons, keys, swords, or numerals) rather than SS sig-runes or Nazi Party symbols.

### Standard Faction & Nationality Palette Tokens

* **US Army:** Olive Drab `#4A5D3F`, Khaki Gold `#D4AF37`, Crimson `#B22222`, Navy `#1C355E`  
    
* **UK / Commonwealth:** British Khaki `#6B654B`, Scarlet `#C8102E`, Royal Blue `#00247D`, Canadian Maple `#8B1E24`  
    
* **Free French:** Horizon Blue `#2A52BE`, Tricolor Red `#CE1126`, White `#F4F1EA`  
    
* **Axis (OB West / Heer):** Feldgrau `#5A6368`, Charcoal `#2B3033`, Panzer Pink/Rose accent `#C25975`, Silver `#C5CCD0`, White `#EAECEE`

## 2. Theater & Army Group Insignias

### Allies (SHAEF)

| ID | Formation | Commander | Shape | Colors & Visual Motif (SVG Spec) |
| ----- | ----- | ----- | ----- | ----- |
| `ag_shaef` | **SHAEF** | Eisenhower | Gothic Shield | Black `#1A1A1A` shield, upright **silver-white Crusader sword** with red-orange flames at hilt, topped by a **6-stripe rainbow arc** beneath a blue `#1C355E` sky bar. |
| `ag_12us` | **12th US Army Group** | Bradley | Inverted Triangle / Shield | Divided vertically: **Blue `#1C355E`** left, **Red `#B22222`** right, centered **white horizontal chevron/bar** with 3 small white stars (simplified Eagle-and-Shield motif). |
| `ag_21uk` | **21st Army Group** | Montgomery | Heater Shield | **Blue `#00247D`** top half, **Scarlet `#C8102E`** bottom half, overlaid with **two crossed gold swords** pointing upward. |
| `ag_6us` | **6th US Army Group** | Devers | Shield | **Blue `#1C355E`** field with a bold **gold/red "A" chevron** (French-US combined theater motif). |
| `ag_air` | **Allied Air Command** | Harris / Spaatz | Circle | Navy `#1C355E` disc with **white 5-point star \+ red center dot** flanked by stylized **gold wings**. |

### Axis (OB West AI)

| ID | Formation | Role | Shape | Colors & Visual Motif (SVG Spec) |
| ----- | ----- | ----- | ----- | ----- |
| `ag_obwest` | **OB West** | Theater HQ | Square Tactical Flag | Feldgrau `#4B5257` square divided diagonally with white/black **Balkenkreuz** corner bar and bold **"W"** stencil. |
| `ag_b` | **Army Group B** | North / Westwall | Pennant Shield | Slate `#3D4449` shield with silver border and bold Gothic **"B"** over crossed tactical arrows. |
| `ag_g` | **Army Group G** | South / Rhône | Pennant Shield | Slate `#3D4449` shield with silver border and bold Gothic **"G"** over wavy river bar. |
| `ag_5pz` | **5th Panzer Army** | Winter Counterstroke | Diamond | Charcoal `#2B3033` diamond, Panzer-rose `#C25975` trim, white **"5 Pz"** stencil \+ armor oval. |
| `ag_6pz` | **6th Panzer Army** | Winter Counterstroke | Diamond | Charcoal `#2B3033` diamond, silver trim, white **"6 Pz"** stencil \+ crossed swords. |

## 3. Corps Insignias

### Allied Corps (13 Corps)

| ID | Corps | Nationality | Shape | Colors & Visual Motif (SVG Spec) |
| ----- | ----- | ----- | ----- | ----- |
| `corps_v_us` | **V US Corps** | US | Pentagon | **Blue `#1C355E`** pentagon bordered in white with **5 white radiating lines** forming 5 facets (classic V Corps pentagon). |
| `corps_vii_us` | **VII US Corps** | US | Circle | **Blue `#1C355E`** disc with a **white 7-pointed star** radiating from center (classic Jayhawk/7-point emblem). |
| `corps_xii_us` | **XII US Corps** | US | Shield | **Blue `#1C355E`** upper / **White** lower split shield with an **arrowhead pointing up** and bold **"XII"** numeral. |
| `corps_xix_us` | **XIX US Corps** | US | Hexagon | **Blue `#1C355E`** field with **white tomahawk/axe** crossed inside a gold hex border. |
| `corps_xviii_ab` | **XVIII Airborne Corps** | US | Square | **Blue `#1C355E`** square with a **white swooping dragon head** (simplified geometric dragon silhouette) \+ `"AIRBORNE"` arc tab. |
| `corps_vi_us` | **VI US Corps** | US | Circle | **White** disc with a **blue `#1C355E` "6" / stylized hexagon ring** (classic VI Corps blue ring & numeral). |
| `corps_xv_us` | **XV US Corps** | US | Circle | **Blue `#1C355E`** & **White** vertically split disc with centered red **"XV"** numeral. |
| `corps_ix_us` | **IX US Corps** | US | Circle | **Red `#B22222`** disc with a **white stylized Roman "IX"** interlocking inside a blue border. |
| `corps_iii_us` | **III US Corps** | US | Caltrop / 3-Point | **Blue `#1C355E`** three-pointed caltrop with a **white inner triangle** ("Phantom Corps"). |
| `corps_i_uk` | **I UK Corps** | UK | Square | **Black** square with a **white spearhead** pointing up on a **scarlet `#C8102E`** center stripe. |
| `corps_xxx_uk` | **XXX UK Corps** | UK | Square | **Black** square with a **white leaping wild boar** silhouette inside a thin red border. |
| `corps_viii_uk` | **VIII UK Corps** | UK | Square | **Scarlet `#C8102E`** square with a **white charging knight's helmet / visor** silhouette. |
| `corps_ii_ca` | **II Canadian Corps** | CA | Diamond | **French Gray `#7A8B99`** diamond with a **scarlet maple leaf** centered and `"II"` beneath. |
| `corps_i_fr` | **I French Corps** | FR | Shield | **Horizon Blue `#2A52BE`** shield with **gold Cross of Lorraine** and tricolor top bar (`Blue / White / Red`). |

### Axis Corps (12 Corps — Tactical Stencil Shields)

| ID | Corps | Branch | Shape | Colors & Visual Motif (SVG Spec) |
| ----- | ----- | ----- | ----- | ----- |
| `corps_lxxxiv_de` | **LXXXIV Corps** | Heer | Shield | Feldgrau `#5A6368` shield, white infantry `X`, coastal wave bar, `"84"` stencil. |
| `corps_xv_static` | **XV Army Static Corps** | Heer | Shield | Slate `#4B5257` shield, fort battlement top, `"XV"` white stencil. |
| `corps_xxv_de` | **XXV Corps** | Heer | Shield | Feldgrau shield, anchor-and-chevron coastal garrison mark, `"25"` stencil. |
| `corps_lxxxix_de` | **LXXXIX Corps** | Heer | Shield | Feldgrau shield, vertical pike/bayonet bar, `"89"` stencil. |
| `corps_iss_pz` | **I SS Panzer Corps** | Armored | Pointed Shield | Charcoal `#2B3033` shield, silver border, **silver key & armor oval**, `"I"` numeral *(store-safe tactical redesign)*. |
| `corps_xlvii_pz` | **XLVII Panzer Corps** | Heer Pz | Pointed Shield | Charcoal shield, Panzer-rose `#C25975` chevron \+ `"47"` white stencil. |
| `corps_iiss_pz` | **II SS Panzer Corps** | Armored | Pointed Shield | Charcoal `#2B3033` shield, silver border, **crossed swords & armor oval**, `"II"` numeral *(store-safe tactical redesign)*. |
| `corps_lxii_de` | **LXII Corps** | Heer | Shield | Feldgrau shield, southern sun/chevron bar, `"62"` stencil. |
| `corps_iv_lw` | **IV Luftwaffe Field** | Luftwaffe | Circle | Luftwaffe Blue-Gray `#4B5D6B` disc with **white stylized eagle wings** (no swastika) & `"IV"`. |
| `corps_1fj_de` | **1st Fallschirmjäger** | Airborne | Circle | Luftwaffe Blue-Gray `#4B5D6B` disc with **gold diving wing / parachute canopy** & `"1 FJ"`. |
| `corps_lxxxi_de` | **LXXXI Corps** | Heer | Shield | Feldgrau shield, red-brown Westwall zigzag bar, `"81"` stencil. |
| `corps_lviii_pz` | **LVIII Panzer Corps** | Heer Pz | Pointed Shield | Charcoal shield, Panzer-rose diamond \+ `"58"` stencil. |

## 4. Divisional Insignias (All 56 Named Divisions \+ Templates)

### A. US Divisions (18 Divisions)

| ID | Division | Nickname | Shape | Colors & Visual Motif (SVG Spec) |
| ----- | ----- | ----- | ----- | ----- |
| `div_1_inf_us` | **1st Infantry Div** | *Big Red One* | Shield | **Olive Drab `#4A5D3F`** shield with a bold **crimson `#B22222` numeral "1"**. |
| `div_3_inf_us` | **3rd Infantry Div** | *Rock of the Marne* | Square | **Navy Blue `#1C355E`** square crossed by **three diagonal white stripes**. |
| `div_4_inf_us` | **4th Infantry Div** | *Ivy Division* | Diamond | **Olive Drab `#4A5D3F`** diamond with **four green ivy leaves** radiating from center. |
| `div_9_inf_us` | **9th Infantry Div** | *Old Reliables* | Circle | **Olive** circle containing a **red & blue 8-petal octofoil** with a white center dot. |
| `div_26_inf_us` | **26th Infantry Div** | *Yankee Division* | Diamond | **Olive** diamond with interlocking **dark blue "YD" monogram**. |
| `div_29_inf_us` | **29th Infantry Div** | *Blue and Gray* | Circle | **Blue `#1C355E`** and **Gray `#8D959C`** interlocking **yin-yang (taegeuk)** disc. |
| `div_30_inf_us` | **30th Infantry Div** | *Old Hickory* | Oval | **Crimson `#B22222`** oval with **navy blue "O"** enclosing a vertical **"H"** and three `"X"`s. |
| `div_35_inf_us` | **35th Infantry Div** | *Santa Fe* | Circle | **Navy Blue** disc with a **white Wagon-Wheel / Santa Fe cross** in a green-rimmed ring. |
| `div_36_inf_us` | **36th Infantry Div** | *Texas Division* | Arrowhead | **Cobalt Blue `#234B8A`** downward arrowhead with a **khaki-green "T"** centered. |
| `div_45_inf_us` | **45th Infantry Div** | *Thunderbird* | Diamond | **Crimson `#B22222`** diamond with a **gold stylized Thunderbird** icon. |
| `div_79_inf_us` | **79th Infantry Div** | *Cross of Lorraine* | Shield | **Blue `#1C355E`** shield with a **silver-white Cross of Lorraine** and gray border. |
| `div_80_inf_us` | **80th Infantry Div** | *Blue Ridge* | Shield | **Olive** shield with **three blue mountain peaks** above a white ridge line. |
| `div_87_inf_us` | **87th Infantry Div** | *Golden Acorn* | Circle | **Forest Green `#2F5233`** disc with a centered **gold `#D4AF37` acorn**. |
| `div_2_arm_us` | **2nd Armored Div** | *Hell on Wheels* | Triangle | **US Armored Triangle** (top Yellow `#E5B82E`, left Blue `#1C355E`, right Red `#B22222`), black tank tread/lightning icon, **"2"** at apex. |
| `div_3_arm_us` | **3rd Armored Div** | *Spearhead* | Triangle | **US Armored Triangle** (Yellow/Blue/Red) with **"3"** at apex \+ `"SPEARHEAD"` bottom tab. |
| `div_4_arm_us` | **4th Armored Div** | *Breakthrough* | Triangle | **US Armored Triangle** (Yellow/Blue/Red) with **"4"** at apex. |
| `div_6_arm_us` | **6th Armored Div** | *Super Sixth* | Triangle | **US Armored Triangle** (Yellow/Blue/Red) with **"6"** at apex. |
| `div_17_ab_us` | **17th Airborne Div** | *Golden Talon* | Circle | **Black** disc with a **gold eagle claw / talon** gripping downward \+ `"AIRBORNE"` tab. |
| `div_82_ab_us` | **82nd Airborne Div** | *All American* | Square | **Crimson `#B22222`** square, centered **blue disc** with bold **white "AA"** \+ `"AIRBORNE"` tab. |
| `div_101_ab_us` | **101st Airborne Div** | *Screaming Eagles* | Shield | **Black** shield with a **white bald eagle head** (gold beak, red eye) \+ `"AIRBORNE"` tab. |

*(Count: 20 US divisions total—covers every US division in `02_map_and_units.md`.)*

### B. British, Canadian & Free French Divisions (12 Divisions)

| ID | Division | Nation | Shape | Colors & Visual Motif (SVG Spec) |
| ----- | ----- | ----- | ----- | ----- |
| `div_3_inf_uk` | **3rd Infantry Div** | UK | Triangle | **Black** inverted triangle containing **three smaller red triangles** forming a triforce pattern. |
| `div_50_inf_uk` | **50th (Northumbrian) Inf** | UK | Square | **Black** square with **two bold red "T"s (`TT`)** side by side (Tyne & Tees). |
| `div_51_inf_uk` | **51st (Highland) Inf** | UK | Circle | **Blue `#00247D`** disc with a **crimson ring** enclosing a bold **crimson "HD" monogram**. |
| `div_6_ab_uk` | **6th Airborne Div** | UK | Square | **Maroon `#6C1D45`** square with a **sky-blue `#5DA9E9` winged horse (Pegasus)** silhouette. |
| `div_7_arm_uk` | **7th Armoured Div** | UK | Square | **White** square (or red-bordered) with a **scarlet `#C8102E` Desert Rat (jerboa)** silhouette. |
| `div_11_arm_uk` | **11th Armoured Div** | UK | Square | **Yellow `#E5B82E`** square with a **charging black bull** (red hooves/horns). |
| `div_2_inf_ca` | **2nd Canadian Infantry** | CA | Rectangle | Solid **Royal Blue `#00247D`** horizontal patch with white thin trim & small gold `"2"`. |
| `div_3_inf_ca` | **3rd Canadian Infantry** | CA | Rectangle | Solid **French Gray `#7A8B99`** horizontal patch with white trim & small `"3"`. |
| `div_4_arm_ca` | **4th Canadian Armoured** | CA | Rectangle | Solid **Lincoln Green `#2E5A36`** horizontal patch with gold armor oval & `"4"`. |
| `div_1_arm_fr` | **1st French Armoured** | FR | Shield | **Navy `#1C355E`** shield with a **white Saint-Louis / Cross of Lorraine** and gold star. |
| `div_2_arm_fr` | **2nd French Armoured** | FR | Shield | **Blue `#2A52BE`** shield with a **gold silhouette of France** overlaid by a **red Cross of Lorraine**. |
| `div_3_alg_fr` | **3rd Algerian Infantry** | FR | Shield | **Red `#CE1126`** & **Green `#2E6B3E`** split shield with a **gold crescent moon & 5-point star**. |

### C. Axis Divisions (24 Named Divisions \+ 2 Templates — Tactical *Truppenkennzeichen*)

| ID | Division | Type | Shape | Colors & Visual Motif (SVG Spec — Store-Safe) |
| ----- | ----- | ----- | ----- | ----- |
| `div_352_inf_de` | **352nd Infantry Div** | Infantry | Shield | Feldgrau shield with **two white crossed medieval keys** (historical Normandy emblem). |
| `div_716_stat_de` | **716th Static Inf Div** | Static | Shield | Slate shield with **white coastal bunker silhouette** \+ `"716"`. |
| `div_91_air_de` | **91st Air Landing Div** | Air Landing | Shield | Blue-gray shield with **white downward glider wing** \+ `"91"`. |
| `div_47_inf_de` | **47th Infantry Div** | Infantry | Shield | Feldgrau shield with **white twin chevrons** \+ `"47"`. |
| `div_331_inf_de` | **331st Infantry Div** | Infantry | Shield | Feldgrau shield with **white pine-tree / arrowhead** mark \+ `"331"`. |
| `div_344_inf_de` | **344th Infantry Div** | Infantry | Shield | Feldgrau shield with **white diagonal bar** \+ `"344"`. |
| `div_265_inf_de` | **265th Infantry Div** | Infantry | Shield | Feldgrau shield with **white coastal anchor** \+ `"265"`. |
| `div_266_inf_de` | **266th Infantry Div** | Infantry | Shield | Feldgrau shield with **white tower / fortress** icon \+ `"266"`. |
| `div_343_inf_de` | **343rd Infantry Div** | Infantry | Shield | Feldgrau shield with **white Brittany cross/diamond** \+ `"343"`. |
| `div_712_inf_de` | **712th Infantry Div** | Infantry | Shield | Feldgrau shield with **white windmill/cross** mark \+ `"712"`. |
| `div_70_inf_de` | **70th Infantry Div** | Infantry | Shield | Feldgrau shield with **white wavy polder lines** \+ `"70"`. |
| `div_242_inf_de` | **242nd Infantry Div** | Infantry | Shield | Feldgrau shield with **white vertical lance** \+ `"242"`. |
| `div_244_inf_de` | **244th Infantry Div** | Infantry | Shield | Feldgrau shield with **white double diamond** \+ `"244"`. |
| `div_159_inf_de` | **159th Infantry Div** | Infantry | Shield | Feldgrau shield with **white mountain chevron** \+ `"159"`. |
| `div_2_pz_de` | **2nd Panzer Div** | Armored | Diamond | Charcoal diamond with **yellow/white upward trident** (historical 2nd Panzer emblem). |
| `div_11_pz_de` | **11th Panzer Div** | Armored | Diamond | Charcoal diamond with **white stylized hooded ghost \+ sword** (*Gespensterdivision*). |
| `div_116_pz_de` | **116th Panzer Div** | Armored | Diamond | Charcoal diamond with **white running greyhound** (*Windhund*). |
| `div_lehr_pz_de` | **Panzer Lehr Div** | Armored | Diamond | Charcoal diamond with **bold white Gothic "L"** (historical *Lehr* mark). |
| `div_1ss_pz_de` | **1st SS Panzer "LSSAH"** | Elite Pz | Pointed Shield | Charcoal `#2B3033` shield, silver trim, **upright silver key** (historical Dietrich key motif, no runes). |
| `div_2ss_pz_de` | **2nd SS Panzer "Das Reich"** | Elite Pz | Pointed Shield | Charcoal shield, silver trim, **geometric silver horizontal bar & chevron** \+ `"2"` *(store-safe tactical mark)*. |
| `div_9ss_pz_de` | **9th SS Panzer "Hohenstaufen"** | Elite Pz | Pointed Shield | Charcoal shield, silver trim, **silver upright sword piercing letter "H"** (historical motif, no runes). |
| `div_10ss_pz_de` | **10th SS Panzer "Frundsberg"** | Elite Pz | Pointed Shield | Charcoal shield, silver trim, **silver oak leaf & "F"** (historical motif, no runes). |
| `div_12ss_pz_de` | **12th SS Panzer** | Elite Pz | Pointed Shield | Charcoal shield, silver trim, **crossed silver key & lance** \+ `"12"` *(store-safe tactical mark)*. |
| `div_17ss_pzg_de` | **17th SS Panzergrenadier** | Mechanized | Pointed Shield | Charcoal shield, silver trim, **iron gauntlet / fist** (historical Götz von Berlichingen motif, no runes). |
| `div_vg_template` | **Volksgrenadier Divs** *(Template)* | Volksgrenadier | Shield | Dark gray `#42484C` shield, **red-brown border**, white grenade/chevron icon \+ unit number. |
| `div_fj_template` | **Fallschirmjäger Divs** *(Template)* | Airborne | Circle | Luftwaffe Blue-Gray `#4B5D6B` disc, **gold diving falcon/wing** \+ unit number. |

## 5. TypeScript Interface for Antigravity (`InsigniaSpec`)

Antigravity can store this catalog in `src/data/insignias.ts` and render every badge through a single `<UnitInsignia id={unit.insigniaId} size={32} />` SVG component:

```
export type InsigniaShape =
  | "shield" | "pointed_shield" | "circle" | "square"
  | "rectangle" | "diamond" | "triangle" | "pentagon"
  | "hexagon" | "oval" | "arrowhead" | "caltrop";

export interface InsigniaSpec {
  id: string;                  // Matches Corps.id, Division.id, or ArmyGroup.id
  echelon: "theater" | "army_group" | "corps" | "division";
  nationality: "SHAEF" | "US" | "UK" | "CA" | "FR" | "DE";
  shape: InsigniaShape;
  bgColor: string;             // Primary hex color
  secondaryColor?: string;     // Split field or border
  accentColor: string;         // Primary motif / numeral color
  motifKey: string;            // Maps to compact SVG path preset (e.g. "big_red_one", "desert_rat", "trident", "cross_lorraine")
  labelText?: string;          // Short stencil e.g. "1", "AA", "HD", "L", "84"
  topTabText?: string;         // e.g. "AIRBORNE"
  bottomTabText?: string;      // e.g. "SPEARHEAD"
}

```


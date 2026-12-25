# OB West & Corps Command AI \- SHAEF Game Design

## Dual-AI Architecture Overview

The game design utilizes a dual-AI architecture to model strategic command and operational response on the Western Front (1944–1945):

1. **Corps Command AI**  
* **Role**: Manages Allied corps-level tactical execution, localized breakthrough coordination, and supply prioritization.  
* **Behavior**: Focuses on operational momentum, infantry-armor integration, and maintaining cohesive frontlines under SHAEF directives.  
1. **OB West AI**  
* **Role**: Controls German operational defense, counter-attack orchestration (e.g., reserve deployment), and fortified sector management.  
* **Behavior**: Adapts dynamically to Allied pressure, optimizing defensive depth, artillery allocation, and Panzer reserve commitment.

## Hidden Relationship Modifiers & Stochastic Impact Ranges

All interpersonal and political relationship metrics are **strictly hidden from the player** (internal engine state only, never rendered as numeric meters or tooltips). Players infer commander disposition diegetically through dispatch tone, operational compliance, localized delays, and supply friction on the map.

### 1. Hidden Relationship Metrics (0–100 Scale)

* **trustLevel**: Eisenhower's confidence in the commander's operational judgment and reliable execution.  
* **personalFriction**: Baseline interpersonal/ego tension raising Command Friction check risk.  
* **politicalLoyalty**: Willingness to execute coalition-first SHAEF directives without bypassing to national leaders.  
* **cpArbitrationCost**: Base SHAEF Command Point (CP) cost modifier to override a commander's preferred posture.

### 2. Stochastic Impact Ranges (Corps Command AI Execution)

When the **Corps Command AI** executes SHAEF directives, hidden relationship metrics apply bounded stochastic rolls (seeded deterministically per turn) rather than fixed flat modifiers:

| Modifier Category | Triggering Metric(s) | Hidden Stochastic Impact Range | Gameplay Manifestation |
| ----- | ----- | ----- | ----- |
| **Order Execution Delay** | Low `trustLevel` / High `personalFriction` | **0 to \+24 hours** (low friction) / **\+6 to \+72 hours** (high friction) | Delayed launch of offensive or flanking directives; corps cites "awaiting recon" or "methodical buildup." |
| **CP Arbitration Override Variance** | `cpArbitrationCost` \+ `personalFriction` | **\+0 to \+1 CP** (low friction) / **\+1 to \+4 CP** (high friction, ≥75) | Variable Command Point surcharge when forcing a posture change (e.g., HOLD, narrow/broad thrust, territorial yield). |
| **Supply & Fuel Allocation Drift** | High `personalFriction` / Low `politicalLoyalty` | **\-10% to \+5%** (compliant) / **\-25% to \+15%** (friction ≥70) | Informal priority skewing, localized fuel hoarding, or delayed transfer of logistics tonnage to neighboring corps. |
| **Tactical Tempo / Aggression Drift** | `trustLevel` vs. `personalFriction` | **\-15% to \+10%** combat tempo (cautious/strained) / **\-5% to \+20%** (high trust) | Corps AI shifts between premature overextension and overly cautious consolidation under pressure. |
| **Political Bypass & Cohesion Check** | Low `politicalLoyalty` (\<65) \+ override order | **5% to 35%** base trigger chance (**\+10% to \+25%** on territorial-yield or HOLD orders) | Commander escalates to national leadership (e.g., London, Washington, de Gaulle), applying a **\-2 to \-8** hidden Coalition Cohesion shock. |
| **OB West AI Exploitable Window** | Cumulative Corps Command AI delay / drift | **\+5% to \+20%** OB West counter-attack initiative bonus | Stalled Allied coordination or fuel shortfalls widen the tactical window for OB West AI Panzer reserve commitments and local counter-attacks. |

### 3. September 1944 Hidden Baselines (Reference)

* **Field Marshal Bernard Montgomery (21st Army Group — UK/CA)**: `trustLevel` 62, `personalFriction` 85, `politicalLoyalty` 55, `cpArbitrationCost` \+2 CP.  
* **General Omar Bradley (12th Army Group — US)**: `trustLevel` 92, `personalFriction` 15, `politicalLoyalty` 95, `cpArbitrationCost` 0 CP.  
* **General Jacob Devers (6th Army Group — US/FR)**: `trustLevel` 68, `personalFriction` 35, `politicalLoyalty` 80, `cpArbitrationCost` 0 CP.  
* **General Jean de Lattre de Tassigny (First French Army — FR)**: `trustLevel` 58, `personalFriction` 80, `politicalLoyalty` 60, `cpArbitrationCost` \+2 CP (for HOLD or territorial-yield orders).
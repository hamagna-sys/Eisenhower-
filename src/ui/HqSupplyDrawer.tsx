// Option C Editorial Military Atlas — SHAEF HQ, Supply, Ordnance, Air, Staff & Save Drawer.
// 5 horizontally scrollable tabs (SUPPLY | ORDNANCE | AIR | STAFF | SAVE), strictly 0px horizontal
// page overflow on 320x568 and 390x844, >= 44x44px touch targets, and qualitative-only command climate.

import { useEffect, useMemo, useState } from 'react';
import {
  ANTWERP_HEX,
  SAVE_STORAGE_KEY,
  SCHELDT_ESTUARY_HEXES,
} from '../engine/types.ts';
import type {
  AlliedArmyGroupId,
  CommanderPortraitId,
  CommanderVisitTarget,
  HexTile,
  OrderPacket,
  PressPosture,
  PublicCampaignView,
  RequisitionId,
  ShippingMix,
  StaffSlotKey,
  StrategicAirMissionType,
  StrategicBombingTarget,
  WeatherType,
} from '../engine/types.ts';
import { getHex, hexKey, isActiveDivision, isScheldtCleared } from '../engine/hexMath.ts';
import { REQUISITION_CATALOG } from '../engine/dispatches.ts';
import {
  STAFF_SLOTS,
  STAFF_SWAP_QUARTER_TURNS,
  getStaffOfficer,
  getStaffOptionsForSlot,
} from '../data/staffRoster.ts';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import { FiveStarRing, UnitInsignia } from './UnitInsignia.tsx';

export type HqSupplyTab = 'supply' | 'ordnance' | 'air' | 'staff' | 'save';

export interface HqSupplyDrawerProps {
  readonly view: PublicCampaignView;
  readonly initialTab: HqSupplyTab;
  readonly onClose: () => void;
  readonly onDispatchOrder: (order: OrderPacket) => { readonly ok: boolean; readonly error?: string };
  readonly onStartStrategicAirPick: (missionType: StrategicAirMissionType, wings: 1 | 2) => void;
  readonly onExportSaveJson: () => string;
  readonly onImportSaveJson: (json: string) => { readonly ok: boolean; readonly error?: string };
  readonly onNewCampaign: () => void;
}

interface FeedbackBanner {
  readonly tone: 'error' | 'ok';
  readonly message: string;
}

type ShippingChannelKey = keyof ShippingMix;

const TABS: readonly { readonly id: HqSupplyTab; readonly label: string }[] = [
  { id: 'supply', label: 'SUPPLY' },
  { id: 'ordnance', label: 'ORDNANCE' },
  { id: 'air', label: 'AIR' },
  { id: 'staff', label: 'STAFF' },
  { id: 'save', label: 'SAVE' },
];

const SHIPPING_CHANNELS: readonly {
  readonly key: ShippingChannelKey;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    key: 'fuelAmmo',
    label: 'Fuel & Ammo',
    hint: '>= 60% sustains Assault tempo; < 20% spreads Low Fuel across frontline Corps.',
  },
  {
    key: 'winterGear',
    label: 'Winter Gear & Eng.',
    hint: 'Builds Winter Readiness (cuts Snow/Freeze fatigue up to 50%) & speeds bridges.',
  },
  {
    key: 'civilianRelief',
    label: 'Civilian Relief (G-5)',
    hint: 'Supports Rear-Area Stability & accelerates liberated rail repair.',
  },
];

const REQUISITION_ORDER: readonly RequisitionId[] = [
  'rhino_cutters',
  'firefly_76mm',
  'artillery_reserve',
  'bailey_bridges',
  'm26_pershing',
];

const REQUISITION_COPY: Readonly<
  Record<
    RequisitionId,
    {
      readonly effect: string;
      readonly tradeoff: string;
      readonly turnsEst: string;
    }
  >
> = {
  rhino_cutters: {
    effect: 'Cuts Bocage defender bonus from 1.35x to 1.15x for US/UK Armor.',
    tradeoff: 'Costs -10% Fuel Pool inflow while active.',
    turnsEst: '~3 turns',
  },
  firefly_76mm: {
    effect: '+10% attack for Allied Armored/Mech divisions vs. German Panzer/SS.',
    tradeoff: 'Costs -10% Replacement Points inflow while active.',
    turnsEst: '~5 turns',
  },
  artillery_reserve: {
    effect: '+10% theater-wide attack during Assault & Westwall attacks (4 charges).',
    tradeoff: 'Refillable after all 4 heavy assault charges are expended.',
    turnsEst: '~4 turns',
  },
  bailey_bridges: {
    effect: 'Halves River Crossing defender bonus (+25% to +12%) & speeds Rhine spans.',
    tradeoff: 'Costs -10% Fuel Pool inflow while active.',
    turnsEst: '~4 turns',
  },
  m26_pershing: {
    effect: 'Upgrades 1 chosen US Armored division (+4 Attack, +2 Defense).',
    tradeoff: 'Available Turn 22+ (Nov 1944). Rushing doubles progress but draws Washington pushback.',
    turnsEst: '~6 turns (~3 rushed)',
  },
};

const STRATEGIC_AIR_MISSIONS: readonly {
  readonly type: StrategicAirMissionType;
  readonly label: string;
  readonly wingsRule: string;
  readonly summary: string;
  readonly maxWings: 1 | 2;
}[] = [
  {
    type: 'rail_interdiction',
    label: 'RAIL INTERDICTION',
    wingsRule: '1–2 WINGS',
    summary: 'Cuts enemy rail movement & supply throughput on target hex (1–2 turns).',
    maxWings: 2,
  },
  {
    type: 'carpet_bombing',
    label: 'CARPET BOMBING',
    wingsRule: '1–2 WINGS',
    summary: 'Inflicts +10 Fatigue on defenders & halves Westwall/fortification defense.',
    maxWings: 2,
  },
  {
    type: 'airborne_supply_cover',
    label: 'AIRBORNE COVER',
    wingsRule: '1–2 WINGS',
    summary: 'Restores emergency supply on target hex & covers an Airborne Drop.',
    maxWings: 2,
  },
  {
    type: 'deep_recon',
    label: 'DEEP RECON',
    wingsRule: '1 WING ONLY',
    summary: 'Reveals all Axis Corps within 3 hexes of target for 2 turns.',
    maxWings: 1,
  },
];

const PRESS_POSTURE_OPTIONS: readonly {
  readonly id: PressPosture;
  readonly label: string;
  readonly summary: string;
}[] = [
  {
    id: 'open',
    label: 'OPEN BRIEFING',
    summary: 'Steady Washington backing during advances; slight chance OB West detects Assault buildup early.',
  },
  {
    id: 'blackout',
    label: 'STRICT BLACKOUT',
    summary: 'Boosts G-2 surprise against OB West reactions; strains Washington patience on quiet or costly weeks.',
  },
  {
    id: 'spotlight_monty',
    label: 'SPOTLIGHT MONTGOMERY',
    summary: 'Strengthens 21st Army Group backing each turn; irritates Bradley and Third Army leadership.',
  },
  {
    id: 'spotlight_patton',
    label: 'SPOTLIGHT PATTON',
    summary: 'Strengthens Third Army backing each turn; sharpens friction with Montgomery headquarters.',
  },
];

const STAFF_SLOT_LABELS: Readonly<Record<StaffSlotKey, string>> = {
  cos: 'Chief of Staff (CoS)',
  g1_personnel: 'G-1 Personnel',
  g2_intel: 'G-2 Intelligence',
  g3_ops: 'G-3 Operations',
  g4_logistics: 'G-4 Logistics',
  g5_civilAffairs: 'G-5 Civil Affairs',
};

const ARMY_GROUP_BUTTONS: readonly {
  readonly id: AlliedArmyGroupId;
  readonly shortLabel: string;
}[] = [
  { id: 'ag_12us', shortLabel: '12TH US' },
  { id: 'ag_21uk', shortLabel: '21ST UK' },
  { id: 'ag_6us', shortLabel: '6TH US' },
];

interface CommanderVisitCardDef {
  readonly key: string;
  readonly title: string;
  readonly subtitle: string;
  readonly portraitId: CommanderPortraitId;
  readonly effectText: string;
  readonly target: CommanderVisitTarget;
  readonly armyGroupKey?: 'montgomery' | 'bradley' | 'patton' | 'devers';
  readonly requiresDragoon?: boolean;
}

const COMMANDER_VISIT_TARGETS: readonly CommanderVisitCardDef[] = [
  {
    key: 'ag_montgomery',
    title: 'FM B. Montgomery',
    subtitle: '21st Army Group HQ',
    portraitId: 'montgomery',
    effectText: 'Softens active northern grievance & grants +5% 21st AG coordination (1T).',
    target: { kind: 'army_group', commander: 'montgomery' },
    armyGroupKey: 'montgomery',
  },
  {
    key: 'ag_bradley',
    title: 'Gen. Omar Bradley',
    subtitle: '12th US Army Group HQ',
    portraitId: 'bradley',
    effectText: 'Softens active central grievance & grants +5% 12th AG coordination (1T).',
    target: { kind: 'army_group', commander: 'bradley' },
    armyGroupKey: 'bradley',
  },
  {
    key: 'ag_patton',
    title: 'Gen. George S. Patton',
    subtitle: 'Third US Army HQ',
    portraitId: 'patton',
    effectText: 'Softens Third Army grievance & grants +5% spearhead coordination (1T).',
    target: { kind: 'army_group', commander: 'patton' },
    armyGroupKey: 'patton',
  },
  {
    key: 'ag_devers',
    title: 'Gen. Jacob Devers',
    subtitle: '6th US Army Group HQ',
    portraitId: 'devers',
    effectText: 'Softens southern grievance & grants +5% 6th AG coordination (1T).',
    target: { kind: 'army_group', commander: 'devers' },
    armyGroupKey: 'devers',
    requiresDragoon: true,
  },
  {
    key: 'rear_air',
    title: 'Air Chief Marshal Harris',
    subtitle: 'Allied Air Command (Rear HQ)',
    portraitId: 'harris',
    effectText: 'Buffers Strategic Bombing friction with Allied Air Barons (Harris & Spaatz).',
    target: { kind: 'rear_hq', stakeholder: 'airBarons' },
  },
  {
    key: 'rear_washington',
    title: 'Gen. George C. Marshall',
    subtitle: 'Washington / Combined Chiefs',
    portraitId: 'marshall',
    effectText: 'Bolsters Combined Chiefs confidence in SHAEF theater direction.',
    target: { kind: 'rear_hq', stakeholder: 'washington' },
  },
];

function adjustShippingChannel(
  mix: ShippingMix,
  channel: ShippingChannelKey,
  delta: 10 | -10,
): ShippingMix {
  const current = mix[channel];
  const others: ShippingChannelKey[] = (
    ['fuelAmmo', 'winterGear', 'civilianRelief'] as const
  ).filter((k) => k !== channel);

  if (delta > 0) {
    if (current >= 100) return mix;
    // Take 10% from the other channel with the largest current allocation
    const donor = [...others].sort((a, b) => mix[b] - mix[a])[0];
    if (donor === undefined || mix[donor] < 10) return mix;
    return {
      ...mix,
      [channel]: current + 10,
      [donor]: mix[donor] - 10,
    };
  }

  if (current <= 0) return mix;
  // Give 10% back to fuelAmmo first (unless decrementing fuelAmmo, then winterGear first)
  const recipient = others.find((k) => mix[k] <= 90);
  if (recipient === undefined) return mix;
  return {
    ...mix,
    [channel]: current - 10,
    [recipient]: mix[recipient] + 10,
  };
}

function formatPortLabel(tile: HexTile, landingSite: PublicCampaignView['overlordPlan']['landingSite']): string {
  if (tile.col === 8 && tile.row === 12 && tile.cityName === undefined) {
    return 'Mulberry A (Normandy)';
  }
  if (tile.col === 9 && tile.row === 13 && tile.cityName !== undefined && landingSite === 'normandy') {
    return `${tile.cityName} / Mulberry B`;
  }
  if (tile.cityName !== undefined && tile.cityName.length > 0) {
    return tile.cityName;
  }
  return `Beachhead Port (${String(tile.col)},${String(tile.row)})`;
}

function formatWeatherShort(weather: WeatherType): string {
  switch (weather) {
    case 'clear':
      return 'CLEAR';
    case 'overcast':
      return 'OVERCAST';
    case 'rain_mud':
      return 'RAIN/MUD';
    case 'snow_freeze':
      return 'SNOW';
  }
}

function formatPendingVisit(view: PublicCampaignView): string {
  const pending = view.pendingCommanderVisit;
  if (pending === null) return '';
  if (pending.kind === 'frontline_corps') {
    const corps = view.corps.find((c) => c.id === pending.corpsId);
    return corps !== undefined ? corps.name : pending.corpsId;
  }
  if (pending.kind === 'army_group') {
    return `Gen. ${pending.commander.charAt(0).toUpperCase()}${pending.commander.slice(1)}`;
  }
  return pending.stakeholder === 'airBarons' ? 'Allied Air Command' : 'Washington (Marshall)';
}

function formatMissionLabel(type: StrategicAirMissionType): string {
  const found = STRATEGIC_AIR_MISSIONS.find((m) => m.type === type);
  return found !== undefined ? found.label : type.replace(/_/g, ' ').toUpperCase();
}

export function HqSupplyDrawer({
  view,
  initialTab,
  onClose,
  onDispatchOrder,
  onStartStrategicAirPick,
  onExportSaveJson,
  onImportSaveJson,
  onNewCampaign,
}: HqSupplyDrawerProps) {
  const [activeTab, setActiveTab] = useState<HqSupplyTab>(initialTab);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // SUPPLY tab local draft for Red Ball shipping mix
  const [mixDraft, setMixDraft] = useState<ShippingMix>(() => ({ ...view.hqPolicies.shippingMix }));

  // ORDNANCE tab rush toggle for M26 Pershing
  const [rushPershing, setRushPershing] = useState<boolean>(() => view.hqPolicies.pershingRushed);

  // AIR tab local mission selection
  const [selectedMissionType, setSelectedMissionType] =
    useState<StrategicAirMissionType>('rail_interdiction');
  const [selectedMissionWings, setSelectedMissionWings] = useState<1 | 2>(1);

  // STAFF tab inline swap confirmation slot
  const [confirmSwapSlot, setConfirmSwapSlot] = useState<StaffSlotKey | null>(null);

  // SAVE tab local state
  const [exportedJson, setExportedJson] = useState<string>('');
  const [importText, setImportText] = useState<string>('');
  const [confirmNewCampaign, setConfirmNewCampaign] = useState<boolean>(false);

  useEffect(() => {
    setActiveTab(initialTab);
    setFeedback(null);
  }, [initialTab]);

  useEffect(() => {
    setMixDraft({ ...view.hqPolicies.shippingMix });
  }, [
    view.hqPolicies.shippingMix.fuelAmmo,
    view.hqPolicies.shippingMix.winterGear,
    view.hqPolicies.shippingMix.civilianRelief,
  ]);

  useEffect(() => {
    if (view.hqPolicies.pershingRushed) {
      setRushPershing(true);
    }
  }, [view.hqPolicies.pershingRushed]);

  const campaignEnded = view.outcome.status !== 'in_progress';
  const dragoonActive = view.overlordPlan.commitDragoon && view.turn >= 9;

  const dispatchWithFeedback = (order: OrderPacket, okMessage: string): boolean => {
    const res = onDispatchOrder(order);
    if (!res.ok) {
      setFeedback({
        tone: 'error',
        message: res.error ?? 'Order rejected by SHAEF rules.',
      });
      return false;
    }
    setFeedback({ tone: 'ok', message: okMessage });
    return true;
  };

  // Derived Logistics / Port data
  const scheldtCleared = useMemo(() => isScheldtCleared(view), [view]);
  const antwerpTile = useMemo(
    () => getHex(view.hexes, ANTWERP_HEX.col, ANTWERP_HEX.row),
    [view.hexes],
  );
  const portHexes = useMemo(
    () =>
      view.hexes
        .filter((h) => h.portCapacity > 0)
        .sort((a, b) => {
          const aRank = a.portActive ? 0 : a.owner === 'allies' ? 1 : 2;
          const bRank = b.portActive ? 0 : b.owner === 'allies' ? 1 : 2;
          if (aRank !== bRank) return aRank - bRank;
          if (b.portCapacity !== a.portCapacity) return b.portCapacity - a.portCapacity;
          return (a.cityName ?? '').localeCompare(b.cityName ?? '');
        }),
    [view.hexes],
  );
  const activeAlliedPortCap = useMemo(
    () =>
      portHexes.reduce(
        (sum, p) => (p.owner === 'allies' && p.portActive ? sum + p.portCapacity : sum),
        0,
      ),
    [portHexes],
  );

  // Derived Ordnance Pershing candidates
  const pershingEligibleDivisions = useMemo(() => {
    const list: { readonly divisionId: string; readonly divisionName: string; readonly insigniaId: string; readonly corpsName: string; readonly stats: string }[] = [];
    for (const corps of view.corps) {
      if (corps.side !== 'allies') continue;
      for (const div of corps.divisions) {
        if (
          isActiveDivision(div) &&
          div.nationality === 'US' &&
          div.type === 'armored' &&
          !div.pershingUpgraded
        ) {
          list.push({
            divisionId: div.id,
            divisionName: div.name,
            insigniaId: div.insigniaId,
            corpsName: corps.name,
            stats: `[${String(div.attackBase)}-${String(div.defenseBase)}-${String(div.moveBase)}] STR ${String(div.strength)}%`,
          });
        }
      }
    }
    return list;
  }, [view.corps]);

  // Derived 3-Bucket Air stats
  const alliedCorpsList = useMemo(
    () => view.corps.filter((c) => c.side === 'allies'),
    [view.corps],
  );
  const casWingsTotal = useMemo(
    () => alliedCorpsList.reduce((sum, c) => sum + c.attachedAirWings, 0),
    [alliedCorpsList],
  );
  const missionWingsTotal = useMemo(
    () => view.activeAirMissions.reduce((sum, m) => sum + m.wingsCommitted, 0),
    [view.activeAirMissions],
  );
  const bomberMinWings = view.bomberAutonomyLockTurns > 0 ? Math.min(2, view.airWingsTotal) : 0;
  const freeMissionWings = Math.max(0, view.airStrategicBombingWings - bomberMinWings);

  const effectiveMissionWings: 1 | 2 =
    selectedMissionType === 'deep_recon' ? 1 : selectedMissionWings;

  // Derived Shipping mix dirty state
  const mixIsDirty =
    mixDraft.fuelAmmo !== view.hqPolicies.shippingMix.fuelAmmo ||
    mixDraft.winterGear !== view.hqPolicies.shippingMix.winterGear ||
    mixDraft.civilianRelief !== view.hqPolicies.shippingMix.civilianRelief;
  const mixSum = mixDraft.fuelAmmo + mixDraft.winterGear + mixDraft.civilianRelief;

  // Derived Staff quarterly swap eligibility
  const canSwapStaff =
    !campaignEnded &&
    (view.lastStaffSwapTurn === null ||
      view.turn - view.lastStaffSwapTurn >= STAFF_SWAP_QUARTER_TURNS);
  const nextStaffSwapTurn =
    view.lastStaffSwapTurn !== null ? view.lastStaffSwapTurn + STAFF_SWAP_QUARTER_TURNS : view.turn;

  const handleCopyExport = async () => {
    if (exportedJson.length === 0) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
        await navigator.clipboard.writeText(exportedJson);
        setFeedback({ tone: 'ok', message: 'Campaign save JSON copied to clipboard.' });
      } else {
        setFeedback({
          tone: 'error',
          message: 'Clipboard unavailable — select and copy text from the export box.',
        });
      }
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Clipboard copy denied — select and copy text manually.',
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SHAEF Headquarters, Logistics and Staff Drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="absolute inset-0 z-50 bg-[#1F2326]/60 flex flex-col justify-end sm:justify-center p-2 overflow-x-hidden"
    >
      <div className="w-full max-w-full max-h-[88dvh] bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex flex-col overflow-hidden">
        {/* Header Bar */}
        <header className="bg-[var(--ink-primary)] text-[#FAF7F0] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FiveStarRing className="w-5 h-5 shrink-0" />
            <div className="min-w-0 flex-1 leading-tight">
              <h2
                className="text-[13.5px] font-bold uppercase tracking-[0.05em] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                SHAEF HQ &amp; LOGISTICS
              </h2>
              <div
                className="text-[9.5px] text-[#D8D3C6] uppercase truncate"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                TURN {view.turn}/{view.maxTurns} • {view.dateISO} • FUEL {view.fuelPool}% • RP{' '}
                {view.replacementPoints}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close HQ and Supply drawer"
            className="min-w-[44px] min-h-[44px] -mr-1 flex items-center justify-center text-[16px] font-bold text-[#FAF7F0] cursor-pointer hover:text-[var(--bg-map-land)] shrink-0"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            ×
          </button>
        </header>

        {/* Horizontally Scrollable 5-Tab Option C Strip (0px page overflow at 320px) */}
        <div
          role="tablist"
          aria-label="HQ and Supply sections"
          className="flex flex-nowrap overflow-x-auto max-w-full bg-[var(--bg-card)] border-b-[1.5px] border-[var(--ink-primary)] shrink-0"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  setFeedback(null);
                  setConfirmNewCampaign(false);
                  setConfirmSwapSlot(null);
                }}
                className={`shrink-0 flex-1 min-w-[68px] min-h-[44px] px-2 text-[10px] font-bold uppercase tracking-[0.04em] border-b-[3px] whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[var(--accent-crimson)] text-[var(--accent-crimson)] bg-[var(--bg-paper)]'
                    : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Live Validation / Confirmation Feedback Banner */}
        {feedback !== null && (
          <div
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={`shrink-0 pl-2.5 pr-1 border-b-[1.5px] border-[var(--ink-primary)] flex items-center justify-between gap-2 ${
              feedback.tone === 'error'
                ? 'bg-[var(--accent-crimson)]/12 text-[var(--accent-crimson)]'
                : 'bg-[var(--status-good)]/12 text-[var(--status-good)]'
            }`}
          >
            <span
              className="py-1.5 text-[10.5px] font-semibold leading-snug min-w-0 flex-1 break-words"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {feedback.message}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss notice"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[14px] font-bold cursor-pointer shrink-0"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              ×
            </button>
          </div>
        )}

        {/* Scrollable Tab Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col gap-3">
          {/* =============================================================== */}
          {/* TAB 1: SUPPLY (Red Ball Mix + Ports & Scheldt/Antwerp)          */}
          {/* =============================================================== */}
          {activeTab === 'supply' && (
            <>
              {/* Red Ball Express Shipping Mix */}
              <section
                aria-label="Red Ball Express Shipping Mix"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    RED BALL SHIPPING MIX (10% STEPS)
                  </h3>
                  <span
                    className="px-1.5 py-0.5 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    TOTAL: {mixSum}%
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  {SHIPPING_CHANNELS.map((ch) => {
                    const value = mixDraft[ch.key];
                    const fillColor =
                      ch.key === 'fuelAmmo'
                        ? 'bg-[var(--accent-crimson)]'
                        : ch.key === 'winterGear'
                          ? 'bg-[var(--accent-navy)]'
                          : 'bg-[var(--status-good)]';
                    return (
                      <div
                        key={ch.key}
                        className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[11.5px] font-bold uppercase text-[var(--ink-primary)] truncate"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {ch.label}
                            </div>
                            <div
                              className="text-[10px] font-bold text-[var(--accent-navy)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              ALLOCATION: {value}%
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Decrease ${ch.label} by 10 percent`}
                              disabled={campaignEnded || value <= 0}
                              onClick={() =>
                                setMixDraft((prev) => adjustShippingChannel(prev, ch.key, -10))
                              }
                              className="min-w-[44px] min-h-[44px] px-1.5 bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-bold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-40 disabled:cursor-not-allowed"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              -10%
                            </button>
                            <button
                              type="button"
                              aria-label={`Increase ${ch.label} by 10 percent`}
                              disabled={campaignEnded || value >= 100}
                              onClick={() =>
                                setMixDraft((prev) => adjustShippingChannel(prev, ch.key, 10))
                              }
                              className="min-w-[44px] min-h-[44px] px-1.5 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-bold cursor-pointer hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              +10%
                            </button>
                          </div>
                        </div>

                        {/* Visual ink-framed allocation bar using styled div */}
                        <div className="h-2 w-full bg-[var(--bg-card)] border border-[var(--ink-primary)] rounded-[1px] overflow-hidden">
                          <div
                            className={`h-full ${fillColor} transition-all`}
                            style={{ width: `${String(value)}%` }}
                          />
                        </div>

                        <p className="text-[10.5px] leading-snug text-[var(--ink-secondary)]">
                          {ch.hint}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={campaignEnded}
                    onClick={() =>
                      setMixDraft({ fuelAmmo: 70, winterGear: 20, civilianRelief: 10 })
                    }
                    className="min-h-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    DEFAULT 70/20/10
                  </button>
                  <button
                    type="button"
                    disabled={campaignEnded || !mixIsDirty || mixSum !== 100}
                    onClick={() =>
                      dispatchWithFeedback(
                        { type: 'SET_SHIPPING_MIX', side: 'allies', mix: mixDraft },
                        `Red Ball shipping mix updated (${String(mixDraft.fuelAmmo)}/${String(mixDraft.winterGear)}/${String(mixDraft.civilianRelief)}).`,
                      )
                    }
                    className={`min-h-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      mixIsDirty
                        ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                        : 'bg-[var(--bg-paper)] text-[var(--ink-secondary)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {mixIsDirty ? 'APPLY MIX' : 'MIX APPLIED'}
                  </button>
                </div>
              </section>

              {/* Scheldt / Antwerp Operational Status Callout */}
              <section
                aria-label="Antwerp and Scheldt Estuary status"
                className={`border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-1 ${
                  antwerpTile?.portActive === true
                    ? 'bg-[var(--status-good)]/10 border-[var(--status-good)]'
                    : antwerpTile?.owner === 'allies'
                      ? 'bg-[var(--accent-crimson)]/10 border-[var(--accent-crimson)]'
                      : 'bg-[var(--bg-card)] border-[var(--ink-primary)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span
                    className="text-[11px] font-bold uppercase text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    ANTWERP (19,8) &amp; SCHELDT ESTUARY
                  </span>
                  <span
                    className={`px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-[2px] border ${
                      antwerpTile?.portActive === true
                        ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--bg-card)]'
                        : antwerpTile?.owner === 'allies'
                          ? 'border-[var(--status-crit)] text-[var(--status-crit)] bg-[var(--bg-card)]'
                          : 'border-[var(--ink-secondary)] text-[var(--ink-secondary)] bg-[var(--bg-paper)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {antwerpTile?.portActive === true
                      ? 'OPEN • 60 CAP'
                      : antwerpTile?.owner === 'allies'
                        ? 'BLOCKED • 0 SUPPLY'
                        : 'AXIS HELD'}
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-[var(--ink-primary)]">
                  Scheldt approaches ({SCHELDT_ESTUARY_HEXES[0].col},{SCHELDT_ESTUARY_HEXES[0].row})
                  &amp; ({SCHELDT_ESTUARY_HEXES[1].col},{SCHELDT_ESTUARY_HEXES[1].row}):{' '}
                  <strong>{scheldtCleared ? 'CLEARED' : 'CONTESTED / AXIS HELD'}</strong>. Antwerp
                  unlocks 60 supply capacity only when both city and estuary hexes are cleared.
                </p>
              </section>

              {/* Theater Port Operations Table */}
              <section
                aria-label="Port Operations Table"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden"
              >
                <div
                  className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b border-[var(--ink-primary)] flex flex-wrap items-center justify-between gap-1 text-[10px] font-bold uppercase"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  <span className="text-[var(--ink-primary)]">PORT OPERATIONS ({portHexes.length})</span>
                  <span className="text-[var(--accent-navy)]">
                    ACTIVE ALLIED CAP: {activeAlliedPortCap}
                  </span>
                </div>

                <ul className="divide-y divide-[var(--border-hairline)]">
                  {portHexes.map((port) => {
                    const isAntwerp =
                      port.col === ANTWERP_HEX.col && port.row === ANTWERP_HEX.row;
                    const isMulberry = port.col === 8 && port.row === 12;
                    let statusLabel = 'AXIS';
                    let statusColor = 'text-[var(--ink-secondary)]';
                    if (isAntwerp && port.owner === 'allies' && !port.portActive) {
                      statusLabel = 'BLOCKED';
                      statusColor = 'text-[var(--status-crit)]';
                    } else if (port.portActive) {
                      statusLabel = 'ACTIVE';
                      statusColor = 'text-[var(--status-good)]';
                    } else if (port.owner === 'allies') {
                      statusLabel = 'CLOSED';
                      statusColor = 'text-[var(--status-warn)]';
                    }

                    return (
                      <li
                        key={hexKey(port.col, port.row)}
                        className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[var(--ink-primary)] truncate">
                            {formatPortLabel(port, view.overlordPlan.landingSite)}
                          </div>
                          <div
                            className="text-[9px] text-[var(--ink-secondary)] uppercase"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            HEX ({port.col},{port.row})
                            {isMulberry && view.mulberryStormTurnsRemaining > 0
                              ? ' • CHANNEL GALE'
                              : ''}
                          </div>
                        </div>
                        <div
                          className="flex items-center gap-2 shrink-0 text-[10px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <span className="text-[var(--ink-primary)]">CAP {port.portCapacity}</span>
                          <span className={statusColor}>{statusLabel}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          )}

          {/* =============================================================== */}
          {/* TAB 2: ORDNANCE (5 Requisitions + Pending M26 Pershing Picker)  */}
          {/* =============================================================== */}
          {activeTab === 'ordnance' && (
            <>
              {/* Pending M26 Pershing Field Batch Assignment Picker */}
              {view.hqPolicies.pershingUpgradePending && (
                <section
                  aria-label="M26 Pershing Division Upgrade Assignment"
                  className="bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-crimson)] rounded-[2px] p-2.5 flex flex-col gap-2"
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--accent-crimson)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    M26 PERSHING BATCH READY — ASSIGN TO US ARMORED DIVISION (+4 ATK / +2 DEF)
                  </div>
                  {pershingEligibleDivisions.length === 0 ? (
                    <p className="text-[11px] text-[var(--ink-secondary)]">
                      No eligible active US Armored divisions available right now.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {pershingEligibleDivisions.map((cand) => (
                        <button
                          key={cand.divisionId}
                          type="button"
                          disabled={campaignEnded}
                          onClick={() =>
                            dispatchWithFeedback(
                              {
                                type: 'APPLY_PERSHING_UPGRADE',
                                side: 'allies',
                                divisionId: cand.divisionId,
                              },
                              `M26 Pershing field batch issued to ${cand.divisionName}.`,
                            )
                          }
                          className="min-h-[44px] w-full px-2.5 py-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <UnitInsignia
                              insigniaId={cand.insigniaId}
                              size={24}
                              className="shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-[11.5px] font-bold uppercase text-[var(--ink-primary)] truncate"
                                style={{ fontFamily: 'var(--font-display)' }}
                              >
                                {cand.divisionName}
                              </div>
                              <div
                                className="text-[9px] text-[var(--ink-secondary)] uppercase truncate"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                {cand.corpsName} • {cand.stats}
                              </div>
                            </div>
                          </div>
                          <span
                            className="px-2 py-1 bg-[var(--accent-crimson)] text-[#FAF7F0] text-[9.5px] font-bold uppercase rounded-[2px] shrink-0"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            UPGRADE
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              <div
                className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--ink-secondary)]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                THEATER ORDNANCE REQUISITION QUEUE (1 ACTIVE AT A TIME)
              </div>

              <div className="flex flex-col gap-2">
                {REQUISITION_ORDER.map((reqId) => {
                  const def = REQUISITION_CATALOG[reqId];
                  const copy = REQUISITION_COPY[reqId];
                  const isActive = view.hqPolicies.activeRequisitionId === reqId;
                  const isUnlocked = view.hqPolicies.unlockedRequisitions.includes(reqId);
                  const isTurnLocked = view.turn < def.minTurn;
                  const rawProgress = view.hqPolicies.requisitionProgress[reqId] ?? 0;
                  const progressPct = Math.min(100, Math.max(0, rawProgress));
                  const isArtillery = reqId === 'artillery_reserve';
                  const isPershing = reqId === 'm26_pershing';
                  const artilleryCharges = view.hqPolicies.artilleryReserveCharges;
                  const canRefillArtillery = isArtillery && isUnlocked && artilleryCharges === 0;
                  const ratePerTurn =
                    isPershing &&
                    (view.hqPolicies.pershingRushed || rushPershing) &&
                    def.rushProgressPerTurn !== undefined
                      ? def.rushProgressPerTurn
                      : def.progressPerTurn;

                  return (
                    <article
                      key={reqId}
                      className={`bg-[var(--bg-card)] border-[1.5px] rounded-[2px] p-2.5 flex flex-col gap-2 ${
                        isActive
                          ? 'border-[var(--accent-crimson)]'
                          : 'border-[var(--ink-primary)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-1.5">
                        <div className="min-w-0 flex-1">
                          <h3
                            className="text-[12.5px] font-bold uppercase text-[var(--ink-primary)] leading-tight"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {def.name}
                          </h3>
                          <div
                            className="mt-0.5 text-[9px] font-semibold uppercase text-[var(--ink-secondary)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {copy.turnsEst} • +{ratePerTurn}%/TURN
                          </div>
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-1 shrink-0 text-[8.5px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {isActive && (
                            <span className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] rounded-[2px]">
                              ACTIVE
                            </span>
                          )}
                          {isUnlocked && (
                            <span className="px-1.5 py-0.5 bg-[var(--status-good)] text-[#FAF7F0] rounded-[2px]">
                              UNLOCKED
                            </span>
                          )}
                          {isArtillery && (isUnlocked || artilleryCharges > 0) && (
                            <span className="px-1.5 py-0.5 bg-[var(--bg-paper)] border border-[var(--ink-primary)] text-[var(--accent-navy)] rounded-[2px]">
                              CHARGES: {artilleryCharges}/4
                            </span>
                          )}
                          {isTurnLocked && (
                            <span className="px-1.5 py-0.5 bg-[var(--bg-paper)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] rounded-[2px]">
                              TURN {def.minTurn}+
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Ink-framed completion bar using styled div */}
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2.5 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[1px] overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              isUnlocked && !canRefillArtillery
                                ? 'bg-[var(--status-good)]'
                                : isActive
                                  ? 'bg-[var(--accent-crimson)]'
                                  : 'bg-[var(--accent-navy)]'
                            }`}
                            style={{ width: `${String(progressPct)}%` }}
                          />
                        </div>
                        <span
                          className="text-[10px] font-bold text-[var(--ink-primary)] shrink-0"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {progressPct}%
                        </span>
                      </div>

                      <div className="text-[11px] leading-snug text-[var(--ink-primary)]">
                        {copy.effect}
                      </div>
                      <div className="text-[10.5px] leading-snug text-[var(--ink-secondary)]">
                        Trade-off: {copy.tradeoff}
                      </div>

                      {/* Optional M26 Pershing RUSH toggle (Turn 22+) */}
                      {isPershing && !isUnlocked && !isTurnLocked && (
                        <div className="flex items-center justify-between gap-2 bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] px-2 py-1">
                          <span
                            className="text-[9.5px] font-semibold uppercase text-[var(--ink-primary)]"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {view.hqPolicies.pershingRushed
                              ? 'RUSH PRIORITY LOCKED (+34%/T)'
                              : 'RUSH FIELD BATCH (+34%/T)'}
                          </span>
                          <button
                            type="button"
                            disabled={campaignEnded || view.hqPolicies.pershingRushed}
                            aria-pressed={rushPershing || view.hqPolicies.pershingRushed}
                            onClick={() => setRushPershing((prev) => !prev)}
                            className={`min-h-[44px] min-w-[64px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-60 ${
                              rushPershing || view.hqPolicies.pershingRushed
                                ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                                : 'bg-[var(--bg-card)] text-[var(--ink-primary)]'
                            }`}
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {view.hqPolicies.pershingRushed
                              ? 'RUSHED'
                              : rushPershing
                                ? 'RUSH: ON'
                                : 'RUSH: OFF'}
                          </button>
                        </div>
                      )}

                      {/* Select / Pause / Refill Action Button */}
                      {isActive ? (
                        <button
                          type="button"
                          disabled={campaignEnded}
                          onClick={() =>
                            dispatchWithFeedback(
                              {
                                type: 'SELECT_REQUISITION',
                                side: 'allies',
                                requisitionId: null,
                              },
                              `Paused requisition: ${def.name}.`,
                            )
                          }
                          className="min-h-[44px] w-full px-2.5 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          PAUSE REQUISITION
                        </button>
                      ) : canRefillArtillery ? (
                        <button
                          type="button"
                          disabled={campaignEnded}
                          onClick={() =>
                            dispatchWithFeedback(
                              {
                                type: 'SELECT_REQUISITION',
                                side: 'allies',
                                requisitionId: 'artillery_reserve',
                              },
                              'Artillery Shell Reserve queued for refill (4 charges).',
                            )
                          }
                          className="min-h-[44px] w-full px-2.5 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:brightness-110 disabled:opacity-45"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          REFILL ARTILLERY RESERVE
                        </button>
                      ) : isUnlocked ? (
                        <button
                          type="button"
                          disabled
                          className="min-h-[44px] w-full px-2.5 bg-[var(--bg-paper)] border border-[var(--border-hairline)] rounded-[2px] text-[10px] font-bold uppercase text-[var(--status-good)] opacity-80 cursor-not-allowed"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {isArtillery
                            ? `RESERVE ACTIVE (${String(artilleryCharges)}/4 CHARGES)`
                            : 'THEATER ISSUE COMPLETE'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={campaignEnded || isTurnLocked}
                          onClick={() =>
                            dispatchWithFeedback(
                              {
                                type: 'SELECT_REQUISITION',
                                side: 'allies',
                                requisitionId: reqId,
                                ...(isPershing ? { rush: rushPershing } : {}),
                              },
                              `${def.name} set as active theater requisition${isPershing && rushPershing ? ' (RUSHED)' : ''}.`,
                            )
                          }
                          className="min-h-[44px] w-full px-2.5 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {isTurnLocked
                            ? `LOCKED UNTIL TURN ${String(def.minTurn)}`
                            : isPershing && rushPershing
                              ? 'PRIORITIZE (RUSH)'
                              : 'PRIORITIZE REQUISITION'}
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}

          {/* =============================================================== */}
          {/* TAB 3: AIR (3-Bucket Pool, Strat Bombing Target, Air Missions)  */}
          {/* =============================================================== */}
          {activeTab === 'air' && (
            <>
              {/* 3-Bucket Allied Air Breakdown */}
              <section
                aria-label="Allied Air Pool 3-Bucket Allocation"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    3-BUCKET ALLIED AIR ALLOCATION
                  </h3>
                  <span
                    className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    WX: {formatWeatherShort(view.weather)}
                  </span>
                </div>

                <div
                  className="grid grid-cols-2 min-[360px]:grid-cols-4 gap-1.5 text-center"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-1.5">
                    <div className="text-[8.5px] text-[var(--ink-secondary)] uppercase">TOTAL</div>
                    <div className="text-[13px] font-bold text-[var(--ink-primary)]">
                      {view.airWingsTotal}
                    </div>
                  </div>
                  <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-1.5">
                    <div className="text-[8.5px] text-[var(--ink-secondary)] uppercase">
                      CORPS CAS
                    </div>
                    <div className="text-[13px] font-bold text-[var(--accent-navy)]">
                      {casWingsTotal}
                    </div>
                  </div>
                  <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-1.5">
                    <div className="text-[8.5px] text-[var(--ink-secondary)] uppercase">
                      MISSIONS
                    </div>
                    <div className="text-[13px] font-bold text-[var(--accent-crimson)]">
                      {missionWingsTotal}
                    </div>
                  </div>
                  <div className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-1.5">
                    <div className="text-[8.5px] text-[var(--ink-secondary)] uppercase">
                      STRAT BOMB
                    </div>
                    <div className="text-[13px] font-bold text-[var(--status-good)]">
                      {view.airStrategicBombingWings}
                    </div>
                  </div>
                </div>

                {/* Segmented visual allocation bar (strictly <div>) */}
                <div className="h-2.5 w-full bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[1px] flex overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent-navy)]"
                    style={{
                      width: `${String((casWingsTotal / Math.max(1, view.airWingsTotal)) * 100)}%`,
                    }}
                  />
                  <div
                    className="h-full bg-[var(--accent-crimson)]"
                    style={{
                      width: `${String((missionWingsTotal / Math.max(1, view.airWingsTotal)) * 100)}%`,
                    }}
                  />
                  <div
                    className="h-full bg-[var(--status-good)]"
                    style={{
                      width: `${String((view.airStrategicBombingWings / Math.max(1, view.airWingsTotal)) * 100)}%`,
                    }}
                  />
                </div>

                {view.bomberAutonomyLockTurns > 0 && (
                  <div
                    className="px-2 py-1.5 bg-[var(--status-warn)]/15 border border-[var(--status-warn)] rounded-[2px] text-[9.5px] font-semibold text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    BOMBER AUTONOMY LOCK ({view.bomberAutonomyLockTurns}T): {bomberMinWings} wings
                    reserved for Strategic Bombing ({freeMissionWings} free for tactical/mission
                    orders).
                  </div>
                )}

                {view.bodenplatteTurnsRemaining > 0 && (
                  <div
                    className="px-2 py-1.5 bg-[var(--status-crit)]/12 border border-[var(--status-crit)] rounded-[2px] text-[9.5px] font-semibold text-[var(--status-crit)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    BODENPLATTE AFTERMATH: Sorties cut -40% ({view.bodenplatteTurnsRemaining}T
                    remaining).
                  </div>
                )}
              </section>

              {/* Strategic Bombing Target Toggle */}
              <section
                aria-label="Strategic Bombing Target"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    STRATEGIC BOMBING TARGET
                  </h3>
                  <span
                    className="text-[9.5px] font-bold uppercase text-[var(--status-good)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {view.airStrategicBombingWings} WINGS ASSIGNED
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      {
                        id: 'oil' as StrategicBombingTarget,
                        label: 'OIL REFINERIES',
                        desc: 'Drains OB West fuel pool',
                      },
                      {
                        id: 'rail_flak' as StrategicBombingTarget,
                        label: 'RAIL / FLAK',
                        desc: 'Degrades Luftwaffe readiness',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = view.hqPolicies.strategicBombingTarget === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={campaignEnded}
                        aria-pressed={active}
                        onClick={() =>
                          dispatchWithFeedback(
                            {
                              type: 'SET_STRATEGIC_BOMBING_TARGET',
                              side: 'allies',
                              target: opt.id,
                            },
                            `Strategic bombing focused on ${opt.label}.`,
                          )
                        }
                        className={`min-h-[44px] px-2 py-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-left cursor-pointer transition-colors disabled:opacity-45 ${
                          active
                            ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                            : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                        }`}
                      >
                        <div
                          className="text-[10px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {opt.label}
                        </div>
                        <div
                          className={`text-[9.5px] leading-tight mt-0.5 ${
                            active ? 'text-[#D8D3C6]' : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <p className="text-[10.5px] text-[var(--ink-secondary)] leading-snug">
                  Keeping at least 20% of weekly Air Wings on Strategic Bombing maintains smooth
                  cooperation with Allied Air Command.
                </p>
              </section>

              {/* Strategic Air Mission Selector */}
              <section
                aria-label="Assign Strategic Air Mission"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    ASSIGN STRATEGIC AIR MISSION
                  </h3>
                  <span
                    className="text-[9.5px] font-bold uppercase text-[var(--accent-navy)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    FREE WINGS: {freeMissionWings}
                  </span>
                </div>

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-1.5">
                  {STRATEGIC_AIR_MISSIONS.map((mission) => {
                    const active = selectedMissionType === mission.type;
                    return (
                      <button
                        key={mission.type}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedMissionType(mission.type);
                          if (mission.maxWings === 1) {
                            setSelectedMissionWings(1);
                          }
                        }}
                        className={`min-h-[44px] px-2 py-2 text-left border-[1.5px] border-[var(--ink-primary)] rounded-[2px] cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                            : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="text-[10px] font-bold uppercase"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {mission.label}
                          </span>
                          <span
                            className={`text-[8.5px] font-bold uppercase shrink-0 ${
                              active ? 'text-[#D8D3C6]' : 'text-[var(--ink-secondary)]'
                            }`}
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {mission.wingsRule}
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 text-[10px] leading-snug ${
                            active ? 'text-[#E8E4D8]' : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          {mission.summary}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Wings Committed Toggle (1 vs 2) */}
                <div className="grid grid-cols-2 gap-1.5">
                  {([1, 2] as const).map((wingCount) => {
                    const disallowed =
                      (selectedMissionType === 'deep_recon' && wingCount === 2) ||
                      freeMissionWings < wingCount;
                    const active = effectiveMissionWings === wingCount;
                    return (
                      <button
                        key={wingCount}
                        type="button"
                        disabled={disallowed}
                        aria-pressed={active}
                        onClick={() => setSelectedMissionWings(wingCount)}
                        className={`min-h-[44px] px-2 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-[var(--ink-primary)] text-[#FAF7F0]'
                            : 'bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                        }`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {wingCount} {wingCount === 1 ? 'WING' : 'WINGS'}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={campaignEnded || freeMissionWings < effectiveMissionWings}
                  onClick={() =>
                    onStartStrategicAirPick(selectedMissionType, effectiveMissionWings)
                  }
                  className="min-h-[44px] w-full px-3 py-1.5 leading-tight bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase tracking-[0.04em] cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  PICK TARGET HEX ({effectiveMissionWings}W {formatMissionLabel(selectedMissionType)})
                </button>
              </section>

              {/* Active Strategic Air Missions List */}
              <section
                aria-label="Active Strategic Air Missions"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] overflow-hidden"
              >
                <div
                  className="px-2.5 py-1.5 bg-[var(--bg-paper)] border-b border-[var(--ink-primary)] text-[10px] font-bold uppercase text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  ACTIVE MISSIONS THIS TURN ({view.activeAirMissions.length})
                </div>
                {view.activeAirMissions.length === 0 ? (
                  <div className="px-2.5 py-2.5 text-[11px] text-[var(--ink-secondary)]">
                    No targeted strategic air missions assigned this turn.
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-hairline)]">
                    {view.activeAirMissions.map((mission) => {
                      const tile = getHex(view.hexes, mission.targetCol, mission.targetRow);
                      const loc =
                        tile?.cityName !== undefined
                          ? `${tile.cityName} (${String(mission.targetCol)},${String(mission.targetRow)})`
                          : `HEX (${String(mission.targetCol)},${String(mission.targetRow)})`;
                      return (
                        <li
                          key={mission.id}
                          className="px-2.5 py-2 flex items-center justify-between gap-2 text-[10.5px]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold uppercase text-[var(--ink-primary)] truncate">
                              {formatMissionLabel(mission.type)}
                            </div>
                            <div className="text-[9.5px] text-[var(--ink-secondary)] truncate">
                              TARGET: {loc}
                            </div>
                          </div>
                          <span className="px-1.5 py-0.5 bg-[var(--accent-crimson)] text-[#FAF7F0] rounded-[2px] text-[9.5px] font-bold shrink-0">
                            {mission.wingsCommitted}W
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </>
          )}

          {/* =============================================================== */}
          {/* TAB 4: STAFF (Climate, Press, Commander Flight, AGs, 6 Staff)   */}
          {/* =============================================================== */}
          {activeTab === 'staff' && (
            <>
              {/* 1. Command Climate (Qualitative Only — ZERO Numeric Scores/Bars) */}
              <section
                aria-label="Qualitative Command Climate"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-1.5"
              >
                <h3
                  className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--accent-navy)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  SHAEF COMMAND CLIMATE (QUALITATIVE ASSESSMENT)
                </h3>
                <ul className="space-y-1.5 text-[11.5px] leading-snug text-[var(--ink-primary)]">
                  {view.commandClimateCues.map((cue, idx) => (
                    <li
                      key={idx}
                      className="pl-2 border-l-2 border-[var(--accent-crimson)] break-words"
                    >
                      {cue}
                    </li>
                  ))}
                </ul>
              </section>

              {/* 2. SHAEF Press Posture */}
              <section
                aria-label="SHAEF Press Posture"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    SHAEF PRESS POSTURE
                  </h3>
                  <span
                    className={`px-1.5 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border ${
                      view.hqPolicies.pressPostureChangedThisTurn
                        ? 'border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/12'
                        : 'border-[var(--accent-navy)] text-[var(--accent-navy)] bg-[var(--bg-paper)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {view.hqPolicies.pressPostureChangedThisTurn
                      ? 'LOCKED THIS TURN'
                      : '1 CHANGE / TURN'}
                  </span>
                </div>

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-1.5">
                  {PRESS_POSTURE_OPTIONS.map((opt) => {
                    const active = view.hqPolicies.pressPosture === opt.id;
                    const disabled =
                      campaignEnded ||
                      active ||
                      view.hqPolicies.pressPostureChangedThisTurn;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        aria-pressed={active}
                        onClick={() =>
                          dispatchWithFeedback(
                            {
                              type: 'SET_PRESS_POSTURE',
                              side: 'allies',
                              posture: opt.id,
                            },
                            `SHAEF Press Posture set to ${opt.label}.`,
                          )
                        }
                        className={`min-h-[44px] px-2 py-2 text-left border-[1.5px] border-[var(--ink-primary)] rounded-[2px] cursor-pointer disabled:cursor-not-allowed ${
                          active
                            ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                            : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)] disabled:opacity-50'
                        }`}
                      >
                        <div
                          className="text-[10px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {opt.label}
                        </div>
                        <div
                          className={`mt-0.5 text-[10px] leading-snug ${
                            active ? 'text-[#F5F1E6]' : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          {opt.summary}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Commander's Flight (1/1) — Army Group & Rear HQ Visits */}
              <section
                aria-label="Commander's Flight Visits"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    COMMANDER&apos;S FLIGHT ({view.commanderVisitUsedThisTurn ? '0/1' : '1/1'})
                  </h3>
                  <span
                    className={`px-1.5 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border ${
                      view.commanderVisitUsedThisTurn
                        ? 'border-[var(--border-hairline)] text-[var(--ink-secondary)] bg-[var(--bg-paper)]'
                        : 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {view.commanderVisitUsedThisTurn ? 'USED THIS TURN' : '1/1 READY'}
                  </span>
                </div>

                <p className="text-[10.5px] leading-snug text-[var(--ink-secondary)]">
                  Weather rule ({formatWeatherShort(view.weather)}): Clear/Rain flies anywhere
                  immediately. Overcast/Snow delays destinations &gt;6 road hexes from an active
                  port to next turn. Frontline Corps visits are available inside each Corps drawer.
                </p>

                {view.pendingCommanderVisit !== null && (
                  <div
                    className="px-2 py-1.5 bg-[var(--status-warn)]/15 border border-[var(--status-warn)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    WEATHER-DELAYED VISIT QUEUED: {formatPendingVisit(view)}
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  {COMMANDER_VISIT_TARGETS.map((card) => {
                    const dragoonLocked = card.requiresDragoon === true && !dragoonActive;
                    const hasBonus =
                      card.armyGroupKey !== undefined &&
                      view.armyGroupVisitBonus === card.armyGroupKey;
                    const disabled =
                      campaignEnded || view.commanderVisitUsedThisTurn || dragoonLocked;

                    return (
                      <div
                        key={card.key}
                        className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <CommanderPortrait
                            portraitId={card.portraitId}
                            alt={card.title}
                            size={36}
                            className="shrink-0 mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className="text-[11.5px] font-bold uppercase text-[var(--ink-primary)] leading-tight"
                                style={{ fontFamily: 'var(--font-display)' }}
                              >
                                {card.title}
                              </span>
                              {hasBonus && (
                                <span
                                  className="px-1 py-0.5 bg-[var(--status-good)] text-[#FAF7F0] text-[8px] font-bold uppercase rounded-[2px]"
                                  style={{ fontFamily: 'var(--font-mono)' }}
                                >
                                  +5% COORD
                                </span>
                              )}
                            </div>
                            <div
                              className="text-[9px] font-semibold uppercase text-[var(--ink-secondary)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {card.subtitle}
                            </div>
                            <p className="mt-0.5 text-[10px] leading-snug text-[var(--ink-secondary)]">
                              {dragoonLocked
                                ? view.overlordPlan.commitDragoon
                                  ? 'Activates on Turn 9 when Operation Dragoon lands.'
                                  : 'Operation Dragoon was canceled at Turn 0.'
                                : card.effectText}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            dispatchWithFeedback(
                              {
                                type: 'COMMANDER_VISIT',
                                side: 'allies',
                                target: card.target,
                              },
                              `Commander's Flight dispatched to ${card.title}.`,
                            )
                          }
                          className="min-h-[44px] min-w-[58px] px-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {dragoonLocked ? 'LOCKED' : 'VISIT'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 4. Army Group Boundaries (REASSIGN_ARMY_GROUP) */}
              <section
                aria-label="Army Group Boundaries"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <h3
                  className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  ARMY GROUP BOUNDARIES
                </h3>
                <p className="text-[10.5px] leading-snug text-[var(--ink-secondary)]">
                  Reassign Allied Corps between 12th US, 21st UK, and 6th US (Dragoon Turn 9+).
                  Cross-national shifts aid sector defense but cause temporary staff friction and
                  strains between senior commanders.
                </p>

                <div className="flex flex-col gap-1.5">
                  {alliedCorpsList.map((corps) => (
                    <div
                      key={corps.id}
                      className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <UnitInsignia
                            insigniaId={corps.insigniaId}
                            size={22}
                            className="shrink-0"
                          />
                          <span
                            className="text-[11.5px] font-bold uppercase text-[var(--ink-primary)] truncate"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {corps.name}
                          </span>
                        </div>
                        <div
                          className="flex items-center gap-1 shrink-0 text-[8.5px] font-bold uppercase"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {corps.crossNationalTransferTurns > 0 && (
                            <span className="px-1 py-0.5 border border-[var(--status-warn)] text-[var(--status-warn)] rounded-[2px]">
                              FRICTION {corps.crossNationalTransferTurns}T
                            </span>
                          )}
                          {corps.temporaryTransferReturn !== undefined && (
                            <span className="px-1 py-0.5 border border-[var(--accent-navy)] text-[var(--accent-navy)] rounded-[2px]">
                              TEMP {corps.temporaryTransferReturn.turnsRemaining}T
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1">
                        {ARMY_GROUP_BUTTONS.map((ag) => {
                          const isCurrent = corps.armyGroup === ag.id;
                          const isLocked = ag.id === 'ag_6us' && !dragoonActive;
                          return (
                            <button
                              key={ag.id}
                              type="button"
                              disabled={campaignEnded || isCurrent || isLocked}
                              aria-pressed={isCurrent}
                              onClick={() =>
                                dispatchWithFeedback(
                                  {
                                    type: 'REASSIGN_ARMY_GROUP',
                                    side: 'allies',
                                    corpsId: corps.id,
                                    targetArmyGroup: ag.id,
                                  },
                                  `${corps.name} reassigned to ${ag.shortLabel} Army Group.`,
                                )
                              }
                              className={`min-h-[44px] px-1 border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:cursor-not-allowed ${
                                isCurrent
                                  ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                                  : 'bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-map-land)] disabled:opacity-40'
                              }`}
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {isLocked ? '6TH (T9+)' : ag.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* 5. SHAEF General Staff (6 Slots + Quarterly Swap) */}
              <section
                aria-label="SHAEF General Staff"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3
                    className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    SHAEF GENERAL STAFF (6 SLOTS)
                  </h3>
                  <span
                    className={`px-1.5 py-0.5 text-[8.5px] font-bold uppercase rounded-[2px] border ${
                      canSwapStaff
                        ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                        : 'border-[var(--border-hairline)] text-[var(--ink-secondary)] bg-[var(--bg-paper)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {canSwapStaff
                      ? 'QUARTERLY SWAP READY'
                      : `NEXT SWAP TURN ${String(nextStaffSwapTurn)}`}
                  </span>
                </div>

                <p className="text-[10.5px] leading-snug text-[var(--ink-secondary)]">
                  Staff reshuffles are permitted once per quarter ({STAFF_SWAP_QUARTER_TURNS} turns)
                  and carry significant political pushback from Washington.
                </p>

                <div className="flex flex-col gap-2">
                  {STAFF_SLOTS.map((slot) => {
                    const currentId = view.staff[slot];
                    const currentOfficer = getStaffOfficer(slot, currentId);
                    const slotOptions = getStaffOptionsForSlot(slot);
                    const altOfficer = slotOptions.find((o) => o.id !== currentId);
                    const isConfirming = confirmSwapSlot === slot;

                    if (currentOfficer === undefined) return null;

                    return (
                      <article
                        key={slot}
                        className="bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] p-2 flex flex-col gap-1.5"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <CommanderPortrait
                            portraitId={currentOfficer.portraitId}
                            alt={currentOfficer.name}
                            size={36}
                            className="shrink-0 mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[9px] font-bold uppercase text-[var(--accent-navy)]"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {STAFF_SLOT_LABELS[slot]}
                            </div>
                            <div
                              className="text-[12px] font-bold uppercase text-[var(--ink-primary)] leading-tight"
                              style={{ fontFamily: 'var(--font-display)' }}
                            >
                              {currentOfficer.name}
                            </div>
                            <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--status-good)]">
                              + {currentOfficer.buffSummary}
                            </div>
                            <div className="text-[10.5px] leading-snug text-[var(--accent-crimson)]">
                              − {currentOfficer.nerfSummary}
                            </div>
                          </div>
                        </div>

                        {altOfficer !== undefined && !isConfirming && (
                          <button
                            type="button"
                            disabled={!canSwapStaff}
                            onClick={() => setConfirmSwapSlot(slot)}
                            className="min-h-[44px] w-full px-2 bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {canSwapStaff
                              ? `SWAP → ${altOfficer.name.toUpperCase()}`
                              : `SWAP LOCKED UNTIL T${String(nextStaffSwapTurn)}`}
                          </button>
                        )}

                        {altOfficer !== undefined && isConfirming && (
                          <div className="bg-[var(--bg-card)] border border-[var(--accent-crimson)] rounded-[2px] p-2 flex flex-col gap-1.5">
                            <div className="flex items-start gap-2">
                              <CommanderPortrait
                                portraitId={altOfficer.portraitId}
                                alt={altOfficer.name}
                                size={32}
                                className="shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div
                                  className="text-[11px] font-bold uppercase text-[var(--ink-primary)]"
                                  style={{ fontFamily: 'var(--font-display)' }}
                                >
                                  APPOINT {altOfficer.name}
                                </div>
                                <div className="text-[10px] text-[var(--status-good)] leading-snug">
                                  + {altOfficer.buffSummary}
                                </div>
                                <div className="text-[10px] text-[var(--accent-crimson)] leading-snug">
                                  − {altOfficer.nerfSummary}
                                </div>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmSwapSlot(null)}
                                className="min-h-[44px] px-2 bg-[var(--bg-paper)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase text-[var(--ink-primary)] cursor-pointer"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                CANCEL
                              </button>
                              <button
                                type="button"
                                disabled={!canSwapStaff}
                                onClick={() => {
                                  const ok = dispatchWithFeedback(
                                    {
                                      type: 'REPLACE_STAFF',
                                      side: 'allies',
                                      slot,
                                      optionId: altOfficer.id,
                                    },
                                    `Appointed ${altOfficer.name} to ${STAFF_SLOT_LABELS[slot]}.`,
                                  );
                                  if (ok) {
                                    setConfirmSwapSlot(null);
                                  }
                                }}
                                className="min-h-[44px] px-2 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer disabled:opacity-45"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                CONFIRM SWAP
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {/* =============================================================== */}
          {/* TAB 5: SAVE (Auto-save indicator, Export, Import, New Campaign) */}
          {/* =============================================================== */}
          {activeTab === 'save' && (
            <>
              {/* Auto-Save Status Indicator */}
              <section
                aria-label="Auto-save status"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span
                    className="text-[11px] font-bold uppercase text-[var(--ink-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    LOCAL BROWSER AUTO-SAVE
                  </span>
                  <span
                    className="px-1.5 py-0.5 bg-[var(--status-good)] text-[#FAF7F0] text-[8.5px] font-bold uppercase rounded-[2px]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    ACTIVE
                  </span>
                </div>
                <div
                  className="text-[9.5px] font-semibold text-[var(--ink-secondary)] break-all"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  KEY: {SAVE_STORAGE_KEY} • TURN {view.turn}/{view.maxTurns} •{' '}
                  {view.overlordPlan.landingSite.replace(/_/g, ' ').toUpperCase()}
                </div>
                <p className="text-[11px] leading-snug text-[var(--ink-secondary)]">
                  Campaign state and deterministic RNG snapshot are stored locally at the end of
                  every turn. Export JSON below to back up or transfer between devices.
                </p>
              </section>

              {/* Export JSON */}
              <section
                aria-label="Export campaign save JSON"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <h3
                  className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  EXPORT SAVE JSON
                </h3>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const json = onExportSaveJson();
                      setExportedJson(json);
                      setFeedback({
                        tone: 'ok',
                        message: 'Canonical campaign save JSON generated.',
                      });
                    }}
                    className="min-h-[44px] px-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:brightness-110"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    EXPORT JSON
                  </button>
                  <button
                    type="button"
                    disabled={exportedJson.length === 0}
                    onClick={() => {
                      void handleCopyExport();
                    }}
                    className="min-h-[44px] px-2 bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    COPY JSON
                  </button>
                </div>

                {exportedJson.length > 0 && (
                  <textarea
                    readOnly
                    aria-label="Exported campaign save JSON"
                    value={exportedJson}
                    rows={4}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full p-2 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[10px] text-[var(--ink-primary)] resize-y break-all"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  />
                )}
              </section>

              {/* Import JSON */}
              <section
                aria-label="Import campaign save JSON"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <h3
                  className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--ink-primary)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  IMPORT SAVE JSON
                </h3>
                <textarea
                  aria-label="Paste campaign save JSON to load"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='Paste canonical eisenhower_save_v1 JSON string here...'
                  rows={4}
                  className="w-full p-2 bg-[var(--bg-paper)] border border-[var(--ink-primary)] rounded-[2px] text-[10px] text-[var(--ink-primary)] resize-y"
                  style={{ fontFamily: 'var(--font-mono)' }}
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={importText.trim().length === 0}
                    onClick={() => {
                      const res = onImportSaveJson(importText.trim());
                      if (!res.ok) {
                        setFeedback({
                          tone: 'error',
                          message: res.error ?? 'Invalid campaign save JSON.',
                        });
                        return;
                      }
                      setImportText('');
                      setFeedback({
                        tone: 'ok',
                        message: 'Campaign save JSON loaded and verified.',
                      });
                    }}
                    className="min-h-[44px] px-2 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    LOAD SAVE
                  </button>
                  <button
                    type="button"
                    disabled={importText.length === 0}
                    onClick={() => setImportText('')}
                    className="min-h-[44px] px-2 bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:bg-[var(--bg-map-land)] disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    CLEAR INPUT
                  </button>
                </div>
              </section>

              {/* New Campaign (Turn 0) with 2-Tap Confirmation */}
              <section
                aria-label="New Campaign Reset"
                className="bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-crimson)] rounded-[2px] p-2.5 flex flex-col gap-2"
              >
                <h3
                  className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--accent-crimson)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  NEW CAMPAIGN (TURN 0 WIZARD)
                </h3>

                {!confirmNewCampaign ? (
                  <>
                    <p className="text-[11px] leading-snug text-[var(--ink-secondary)]">
                      Return to Turn 0 to select a fresh SHAEF General Staff and Overlord Launch
                      Order (landing site, Operation Dragoon, June 6 vs. June 19).
                    </p>
                    <button
                      type="button"
                      onClick={() => setConfirmNewCampaign(true)}
                      className="min-h-[44px] w-full px-3 bg-[var(--bg-paper)] text-[var(--accent-crimson)] border-[1.5px] border-[var(--accent-crimson)] rounded-[2px] text-[10.5px] font-bold uppercase cursor-pointer hover:bg-[var(--accent-crimson)]/10"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      NEW CAMPAIGN (TURN 0)
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] font-semibold leading-snug text-[var(--accent-crimson)]">
                      Confirm starting a new campaign? Current Turn {view.turn} progress will be
                      replaced unless exported above.
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmNewCampaign(false)}
                        className="min-h-[44px] px-2 bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        CANCEL
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmNewCampaign(false);
                          onNewCampaign();
                        }}
                        className="min-h-[44px] px-2 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10px] font-bold uppercase cursor-pointer hover:brightness-110"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        CONFIRM RESET
                      </button>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

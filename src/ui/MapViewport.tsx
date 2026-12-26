import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ANTWERP_HEX,
  MAP_COLS,
  SCHELDT_ESTUARY_HEXES,
} from '../engine/types.ts';
import type {
  AlliedArmyGroupId,
  ArmyGroupHq,
  CombatOddsPreview,
  CombatOutcomeBand,
  Corps,
  Division,
  HexCoord,
  HexDirection,
  HexTile,
  PublicCampaignView,
  RiverName,
  StrategicAirMissionType,
  TerrainType,
  WeatherType,
} from '../engine/types.ts';
import {
  canStackDivisionAt,
  getHex,
  getNeighborCoord,
  getNeighbors,
  hexDistance,
  hexKey,
  isActiveDivision,
  isPassableTerrain,
} from '../engine/hexMath.ts';
import type { ReachableHexEntry } from '../engine/hexMath.ts';
import { CommanderPortrait } from './CommanderPortrait.tsx';
import { UnitInsignia } from './UnitInsignia.tsx';
import {
  HEX_SIZE,
  MAX_ZOOM,
  MIN_ZOOM,
  SEMANTIC_ZOOM_THRESHOLD,
  TAP_SLOP_MOUSE_PX,
  TAP_SLOP_TOUCH_PX,
  centerCameraOnHex,
  clampCamera,
  computePinchCamera,
  getHexPolygonPoints,
  getSectorCamera,
  getSharedHexEdge,
  hexToWorld,
  isTapDisplacement,
  shouldShowDivisions,
  worldToHex,
  zoomCameraAtPoint,
} from './mapGeometry.ts';
import type {
  CameraState,
  MapLensMode,
  MapSector,
  Point2D,
} from './mapGeometry.ts';

export type MapLayerMode = 'terrain' | 'supply' | 'air_recon';

export interface CombatModifierTag {
  readonly label: string;
  readonly tone: 'good' | 'warn' | 'crit' | 'neutral';
}

export interface ActiveAttackPreview {
  readonly targetCoord: HexCoord;
  readonly targetTile: HexTile;
  readonly attackerIds: readonly string[];
  readonly eligibleExtraAttackerIds: readonly string[];
  readonly preview: CombatOddsPreview;
  readonly modifierTags: readonly CombatModifierTag[];
}

export interface MapFocusRequest {
  readonly coord: HexCoord;
  readonly zoom?: number;
  readonly seq: number;
}

export interface MapFocusTarget {
  readonly col: number;
  readonly row: number;
  readonly zoom?: number;
  readonly forceDivisionsLens?: boolean;
  readonly nonce: number;
}

export interface PickingAirborneDropState {
  readonly divisionId: string;
  readonly corpsId: string;
}

export interface PickingStrategicAirState {
  readonly missionType: StrategicAirMissionType;
  readonly wings: 1 | 2;
}

export interface MapViewportProps {
  readonly publicView: PublicCampaignView;
  readonly selectedDivisionId: string | null;
  readonly selectedCorpsId: string | null;
  readonly selectedArmyGroupId?: AlliedArmyGroupId | null;
  readonly pickingStandingOrderCorpsId: string | null;
  readonly pickingAirborneDrop?: PickingAirborneDropState | null;
  readonly pickingStrategicAir?: PickingStrategicAirState | null;
  readonly reachableHexes: ReadonlyMap<string, ReachableHexEntry>;
  readonly attackableHexKeys: ReadonlySet<string>;
  readonly supplyDistances: ReadonlyMap<string, number>;
  readonly supplyTraceRange: number;
  readonly scheldtCleared: boolean;
  readonly attackPreview: ActiveAttackPreview | null;
  readonly initialCenterHex?: HexCoord;
  readonly focusRequest?: MapFocusRequest | null;
  readonly focusTarget?: MapFocusTarget | null;
  readonly onSelectDivision: (divisionId: string) => void;
  readonly onSelectCorps: (corpsId: string) => void;
  readonly onSelectArmyGroupHq?: (armyGroupId: AlliedArmyGroupId) => void;
  readonly onClearSelection: () => void;
  readonly onHexTap: (coord: HexCoord) => void;
  readonly onTogglePreviewAttacker: (divisionId: string) => void;
  readonly onConfirmAttack: () => void;
  readonly onCancelAttackPreview: () => void;
  readonly onCancelStandingOrderPick: () => void;
  readonly onCancelAirborneDropPick?: () => void;
  readonly onCancelStrategicAirPick?: () => void;
}

// ---------------------------------------------------------------------------
// Option C Editorial Military Atlas Cartographic Palette & Helpers
// ---------------------------------------------------------------------------

const TERRAIN_FILL: Readonly<Record<TerrainType, string>> = {
  sea: '#D8E2E8',
  border_neutral: '#DFD9CA',
  clear: '#ECE6D5',
  bocage: '#E2DEC8',
  forest: '#D4DEC7',
  rough: '#E2D8C0',
  polder: '#D4E1D9',
  urban: '#DDD5C3',
  westwall: '#D8D2C5',
};

const SEA_WATERMARKS: readonly { readonly text: string; readonly col: number; readonly row: number }[] = [
  { text: 'ENGLISH CHANNEL', col: 9.5, row: 7.5 },
  { text: 'NORTH SEA', col: 15.5, row: 2.5 },
  { text: 'BAY OF BISCAY', col: 2.5, row: 25.0 },
  { text: 'MEDITERRANEAN', col: 17.5, row: 35.2 },
];

const OUTCOME_BAND_STYLE: Readonly<
  Record<CombatOutcomeBand, { readonly label: string; readonly bg: string; readonly text: string }>
> = {
  repulsed: { label: 'REPULSED', bg: '#9E2A2B', text: '#FAF7F0' },
  stalemate: { label: 'STALEMATE', bg: '#C47F17', text: '#FAF7F0' },
  breakthrough: { label: 'BREAKTHROUGH', bg: '#1C355E', text: '#FAF7F0' },
  decisive_retreat: { label: 'DECISIVE RETREAT', bg: '#2E6B3E', text: '#FAF7F0' },
  overrun: { label: 'OVERRUN', bg: '#2E6B3E', text: '#FAF7F0' },
};

const WEATHER_TINT: Readonly<Record<WeatherType, string | null>> = {
  clear: null,
  overcast: 'rgba(92, 108, 122, 0.09)',
  rain_mud: 'rgba(60, 88, 112, 0.14)',
  snow_freeze: 'rgba(232, 240, 248, 0.24)',
};

const TOUCH_CLICK_DEDUPE_MS = 450;
const INERTIA_MIN_SPEED = 0.05;
const INERTIA_FRICTION = 0.91;
const SECTOR_ZOOM_TARGET = 1.05;

interface StaticEdgeSegment {
  readonly p1: Point2D;
  readonly p2: Point2D;
}

interface StaticRiverSegment extends StaticEdgeSegment {
  readonly name: RiverName;
}

interface StaticLinkSegment {
  readonly a: HexCoord;
  readonly b: HexCoord;
  readonly p1: Point2D;
  readonly p2: Point2D;
  readonly isRail: boolean;
}

interface StaticMapGeometry {
  readonly centers: readonly Point2D[];
  readonly polygons: readonly (readonly Point2D[])[];
  readonly coastEdges: readonly StaticEdgeSegment[];
  readonly riverSegments: readonly StaticRiverSegment[];
  readonly transportLinks: readonly StaticLinkSegment[];
}

function buildStaticMapGeometry(hexes: readonly HexTile[]): StaticMapGeometry {
  const centers: Point2D[] = new Array(hexes.length);
  const polygons: (readonly Point2D[])[] = new Array(hexes.length);
  const coastEdges: StaticEdgeSegment[] = [];
  const riverSegments: StaticRiverSegment[] = [];
  const transportLinks: StaticLinkSegment[] = [];

  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    if (tile === undefined) continue;
    const center = hexToWorld(tile, HEX_SIZE);
    centers[i] = center;
    polygons[i] = getHexPolygonPoints(center, HEX_SIZE);
  }

  const seenRivers = new Set<string>();
  const seenCoasts = new Set<string>();
  const seenLinks = new Set<string>();

  for (let i = 0; i < hexes.length; i += 1) {
    const tile = hexes[i];
    if (tile === undefined) continue;
    const aKey = hexKey(tile.col, tile.row);

    // Deduplicated coastlines & transport links
    for (const { coord: nCoord } of getNeighbors(tile)) {
      const neighbor = getHex(hexes, nCoord.col, nCoord.row);
      if (neighbor === undefined) continue;
      const bKey = hexKey(nCoord.col, nCoord.row);
      const pairKey = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;

      if (
        !seenCoasts.has(pairKey) &&
        ((tile.terrain === 'sea' && neighbor.terrain !== 'sea') ||
          (tile.terrain !== 'sea' && neighbor.terrain === 'sea'))
      ) {
        seenCoasts.add(pairKey);
        const edge = getSharedHexEdge(tile, nCoord, HEX_SIZE);
        if (edge !== null) {
          coastEdges.push({ p1: edge[0], p2: edge[1] });
        }
      }

      if (!seenLinks.has(pairKey) && (tile.hasRail || tile.hasRoad) && (neighbor.hasRail || neighbor.hasRoad)) {
        seenLinks.add(pairKey);
        const p1 = centers[i];
        const p2 = centers[neighbor.row * MAP_COLS + neighbor.col];
        if (p1 !== undefined && p2 !== undefined) {
          transportLinks.push({
            a: { col: tile.col, row: tile.row },
            b: { col: neighbor.col, row: neighbor.row },
            p1,
            p2,
            isRail: tile.hasRail && neighbor.hasRail,
          });
        }
      }
    }

    // Deduplicated river segments via exact getSharedHexEdge
    for (const dir of tile.riverEdges) {
      const nCoord = getNeighborCoord(tile, dir);
      if (nCoord === null) continue;
      const bKey = hexKey(nCoord.col, nCoord.row);
      const pairKey = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
      if (seenRivers.has(pairKey)) continue;
      seenRivers.add(pairKey);
      const edge = getSharedHexEdge(tile, nCoord, HEX_SIZE);
      if (edge !== null) {
        const name: RiverName = tile.riverNames?.[dir] ?? 'seine';
        riverSegments.push({ p1: edge[0], p2: edge[1], name });
      }
    }
  }

  return { centers, polygons, coastEdges, riverSegments, transportLinks };
}

function formatShortDivisionLabel(div: Division): string {
  return div.name
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*"[^"]*"/g, '')
    .replace(/Infantry Div(ision)?/i, 'Inf')
    .replace(/Static Inf Div/i, 'Stat')
    .replace(/Air Landing Div/i, 'Air')
    .replace(/Armored Div(ision)?/i, 'Arm')
    .replace(/Armoured Div(ision)?/i, 'Arm')
    .replace(/Airborne Div(ision)?/i, 'AB')
    .replace(/Panzergrenadier/i, 'PzG')
    .replace(/Panzer Lehr/i, 'PzLehr')
    .replace(/SS Panzer/i, 'SS Pz')
    .replace(/Panzer Div(ision)?/i, 'Pz')
    .replace(/Volksgrenadier/i, 'VG')
    .replace(/Fallschirmjager/i, 'FJ')
    .replace(/Mountain/i, 'Mtn')
    .replace(/\s+Div$/i, '')
    .trim();
}

function formatShortCorpsLabel(corps: Corps): string {
  return corps.name
    .replace(/\s*Army Static Corps/i, ' Stat')
    .replace(/\s*Panzer Corps/i, ' Pz')
    .replace(/\s*Luftwaffe Field Corps/i, ' LW')
    .replace(/\s*Airborne Corps/i, ' AB')
    .replace(/\s*Canadian Corps/i, ' CA')
    .replace(/\s*French Corps/i, ' FR')
    .replace(/\s*Corps/i, '')
    .trim();
}

function getSupplyDotColor(status: Division['supplyStatus']): string {
  if (status === 'supplied') return '#2E6B3E';
  if (status === 'low_fuel') return '#C47F17';
  return '#B22222';
}

function getCorpsFillColor(corps: Corps): string {
  if (corps.side === 'axis') return '#2E3236';
  if (corps.nationality === 'UK' || corps.nationality === 'CA') return '#2B4C7E';
  if (corps.nationality === 'FR') return '#274E6E';
  return '#1C355E';
}

function getPostureShortTag(posture: Corps['posture']): string {
  if (posture === 'assault') return 'ASLT';
  if (posture === 'hold') return 'HOLD';
  if (posture === 'refit') return 'RFIT';
  return 'STD';
}

function getVisibleWorldRect(camera: CameraState, vw: number, vh: number, margin: number) {
  return {
    minX: (0 - camera.x) / camera.zoom - margin,
    minY: (0 - camera.y) / camera.zoom - margin,
    maxX: (vw - camera.x) / camera.zoom + margin,
    maxY: (vh - camera.y) / camera.zoom + margin,
  };
}

function drawPolygonPath(ctx: CanvasRenderingContext2D, pts: readonly Point2D[]): void {
  const first = pts[0];
  if (first === undefined) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < pts.length; i += 1) {
    const pt = pts[i];
    if (pt !== undefined) {
      ctx.lineTo(pt.x, pt.y);
    }
  }
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  from: Point2D,
  to: Point2D,
  color: string,
  lineWidth: number,
  dashed: boolean,
  headSize: number,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len;
  const uy = dy / len;
  const startX = from.x + ux * 8;
  const startY = from.y + uy * 8;
  const endX = to.x - ux * 10;
  const endY = to.y - uy * 10;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  if (dashed) {
    ctx.setLineDash([6, 4]);
  }
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.setLineDash([]);
  const angle = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.moveTo(endX + ux * 3, endY + uy * 3);
  ctx.lineTo(
    endX - headSize * Math.cos(angle - Math.PI / 6),
    endY - headSize * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    endX - headSize * Math.cos(angle + Math.PI / 6),
    endY - headSize * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTerrainTexture(
  ctx: CanvasRenderingContext2D,
  tile: HexTile,
  center: Point2D,
): void {
  const { x, y } = center;
  switch (tile.terrain) {
    case 'border_neutral': {
      ctx.strokeStyle = 'rgba(84, 91, 97, 0.16)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(x - 10, y - 6);
      ctx.lineTo(x + 6, y + 10);
      ctx.moveTo(x - 2, y - 10);
      ctx.lineTo(x + 12, y + 4);
      ctx.stroke();
      break;
    }
    case 'bocage': {
      ctx.strokeStyle = 'rgba(66, 94, 58, 0.42)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(x - 10, y - 4);
      ctx.lineTo(x - 1, y - 4);
      ctx.moveTo(x - 6, y - 9);
      ctx.lineTo(x - 6, y + 1);
      ctx.moveTo(x + 2, y + 4);
      ctx.lineTo(x + 11, y + 4);
      ctx.moveTo(x + 6, y - 1);
      ctx.lineTo(x + 6, y + 9);
      ctx.stroke();
      break;
    }
    case 'forest': {
      ctx.strokeStyle = 'rgba(52, 84, 50, 0.48)';
      ctx.lineWidth = 1.1;
      const tufts: readonly (readonly [number, number])[] = [
        [-7, -4],
        [4, -6],
        [-2, 5],
        [8, 3],
      ];
      for (const [ox, oy] of tufts) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, 3.3, Math.PI, 0);
        ctx.stroke();
      }
      break;
    }
    case 'rough': {
      ctx.strokeStyle = 'rgba(112, 88, 58, 0.44)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(x - 10, y + 3);
      ctx.quadraticCurveTo(x - 3, y - 7, x + 4, y + 3);
      ctx.moveTo(x - 2, y + 7);
      ctx.quadraticCurveTo(x + 5, y - 2, x + 11, y + 7);
      ctx.stroke();
      break;
    }
    case 'polder': {
      ctx.strokeStyle = 'rgba(48, 98, 108, 0.46)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(x - 10, y - 4);
      ctx.lineTo(x + 2, y - 4);
      ctx.moveTo(x - 4, y + 2);
      ctx.lineTo(x + 10, y + 2);
      ctx.moveTo(x - 8, y + 7);
      ctx.lineTo(x + 3, y + 7);
      ctx.stroke();
      break;
    }
    case 'urban': {
      ctx.fillStyle = 'rgba(84, 78, 68, 0.22)';
      ctx.fillRect(x - 8, y - 6, 5, 4);
      ctx.fillRect(x + 2, y - 7, 6, 4);
      ctx.fillRect(x - 6, y + 3, 6, 4);
      ctx.fillRect(x + 3, y + 2, 5, 5);
      break;
    }
    case 'westwall': {
      // Concrete Siegfried Line dragon's teeth + pillbox motif
      ctx.strokeStyle = '#33383C';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x - 11, y + 5);
      ctx.lineTo(x - 7, y - 4);
      ctx.lineTo(x - 3, y + 5);
      ctx.lineTo(x + 1, y - 4);
      ctx.lineTo(x + 5, y + 5);
      ctx.lineTo(x + 9, y - 4);
      ctx.lineTo(x + 12, y + 5);
      ctx.stroke();
      // Pillbox bunker accent
      ctx.fillStyle = '#9E2A2B';
      ctx.fillRect(x - 2.5, y - 10, 5, 3);
      break;
    }
    default:
      break;
  }
}

function drawPerimeterOutline(
  ctx: CanvasRenderingContext2D,
  hexKeys: ReadonlySet<string>,
  hexes: readonly HexTile[],
  strokeStyle: string,
  lineWidth: number,
  dashed: boolean,
): void {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  if (dashed) {
    ctx.setLineDash([5, 3]);
  }
  ctx.beginPath();
  for (const key of hexKeys) {
    const comma = key.indexOf(',');
    const col = Number(key.slice(0, comma));
    const row = Number(key.slice(comma + 1));
    const tile = getHex(hexes, col, row);
    if (tile === undefined) continue;
    const vertices = getHexPolygonPoints(hexToWorld(tile, HEX_SIZE), HEX_SIZE);
    for (let dir = 0 as HexDirection; dir < 6; dir = (dir + 1) as HexDirection) {
      const nCoord = getNeighborCoord(tile, dir);
      const neighborInSet = nCoord !== null && hexKeys.has(hexKey(nCoord.col, nCoord.row));
      if (!neighborInSet) {
        const v1 = vertices[(dir + 4) % 6];
        const v2 = vertices[(dir + 5) % 6];
        if (v1 !== undefined && v2 !== undefined) {
          ctx.moveTo(v1.x, v1.y);
          ctx.lineTo(v2.x, v2.y);
        }
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MapViewport(props: MapViewportProps) {
  const {
    publicView,
    selectedDivisionId,
    selectedCorpsId,
    selectedArmyGroupId = null,
    pickingStandingOrderCorpsId,
    pickingAirborneDrop = null,
    pickingStrategicAir = null,
    reachableHexes,
    attackableHexKeys,
    supplyDistances,
    supplyTraceRange,
    scheldtCleared,
    attackPreview,
    initialCenterHex,
    focusRequest,
    focusTarget = null,
    onSelectDivision,
    onSelectCorps,
    onSelectArmyGroupHq,
    onClearSelection,
    onHexTap,
    onTogglePreviewAttacker,
    onConfirmAttack,
    onCancelAttackPreview,
    onCancelStandingOrderPick,
    onCancelAirborneDropPick,
    onCancelStrategicAirPick,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const [viewportSize, setViewportSize] = useState<{ readonly width: number; readonly height: number }>({
    width: 0,
    height: 0,
  });
  const [lensMode, setLensMode] = useState<MapLensMode>('auto');
  const [layerMode, setLayerMode] = useState<MapLayerMode>('terrain');
  const [activeSector, setActiveSector] = useState<MapSector>('center');
  const [settledCamera, setSettledCamera] = useState<CameraState>({ x: 0, y: 0, zoom: 1.55 });

  const cameraRef = useRef<CameraState>({ x: 0, y: 0, zoom: 1.55 });
  const settledCameraRef = useRef<CameraState>({ x: 0, y: 0, zoom: 1.55 });
  const initializedCameraRef = useRef<boolean>(false);

  // Active gesture / animation refs
  const pointersRef = useRef<Map<number, Point2D>>(new Map());
  const dragStartRef = useRef<Point2D | null>(null);
  const lastDragPointRef = useRef<Point2D | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const wasPinchingRef = useRef<boolean>(false);
  const suppressClickRef = useRef<boolean>(false);
  const lastTouchTapAtRef = useRef<number>(0);
  const downCounterRef = useRef<
    { readonly kind: 'corps' | 'division' | 'army_group'; readonly id: string } | null
  >(null);
  const velocityRef = useRef<{ vx: number; vy: number; lastTime: number }>({
    vx: 0,
    vy: 0,
    lastTime: 0,
  });
  const pinchStateRef = useRef<{
    distance: number;
    midpoint: Point2D;
  } | null>(null);
  const inertiaRafRef = useRef<number | null>(null);
  const tweenRafRef = useRef<number | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const wheelSettleTimerRef = useRef<number | null>(null);

  // Build static map geometry once (30x38 hex centers, polygons, coastlines, rivers, transport)
  const staticGeoRef = useRef<StaticMapGeometry | null>(null);
  const staticGeo = useMemo(() => {
    if (staticGeoRef.current === null && publicView.hexes.length > 0) {
      staticGeoRef.current = buildStaticMapGeometry(publicView.hexes);
    }
    return staticGeoRef.current ?? buildStaticMapGeometry(publicView.hexes);
  }, [publicView.hexes.length]);

  // Derived selection lookup
  const corpsById = useMemo(() => {
    const map = new Map<string, Corps>();
    for (const c of publicView.corps) {
      map.set(c.id, c);
    }
    return map;
  }, [publicView.corps]);

  const divisionLookup = useMemo(() => {
    const map = new Map<string, { readonly division: Division; readonly corps: Corps }>();
    for (const corps of publicView.corps) {
      for (const division of corps.divisions) {
        if (isActiveDivision(division)) {
          map.set(division.id, { division, corps });
        }
      }
    }
    return map;
  }, [publicView.corps]);

  const activeSelectedCorps = useMemo<Corps | null>(() => {
    if (selectedCorpsId !== null) {
      return corpsById.get(selectedCorpsId) ?? null;
    }
    if (selectedDivisionId !== null) {
      return divisionLookup.get(selectedDivisionId)?.corps ?? null;
    }
    return null;
  }, [corpsById, divisionLookup, selectedCorpsId, selectedDivisionId]);

  const effectiveSelectedCorpsId = activeSelectedCorps?.id ?? null;

  const showDivisions = shouldShowDivisions(
    settledCamera.zoom,
    lensMode,
    effectiveSelectedCorpsId,
  );

  // Set of divisions queued in pending attacks
  const queuedAttackerIds = useMemo(() => {
    const set = new Set<string>();
    for (const atk of publicView.pendingAttacks) {
      for (const id of atk.attackerDivisionIds) {
        set.add(id);
      }
    }
    return set;
  }, [publicView.pendingAttacks]);

  const isAnyHexPickActive =
    pickingStandingOrderCorpsId !== null ||
    pickingAirborneDrop !== null ||
    pickingStrategicAir !== null;

  // Highlight valid non-sea clear/urban/bridge Airborne Drop target hexes (1..6 hexes, stackable)
  const validAirborneDropHexKeys = useMemo<ReadonlySet<string>>(() => {
    const keys = new Set<string>();
    if (pickingAirborneDrop === null) return keys;
    const entry = divisionLookup.get(pickingAirborneDrop.divisionId);
    if (entry === undefined) return keys;
    for (const tile of publicView.hexes) {
      if (!isPassableTerrain(tile.terrain)) continue;
      const validTerrain =
        tile.terrain === 'clear' || tile.terrain === 'urban' || tile.riverEdges.length > 0;
      if (!validTerrain) continue;
      const dist = hexDistance(entry.division, tile);
      if (dist < 1 || dist > 6) continue;
      if (!canStackDivisionAt(publicView, tile, entry.division)) continue;
      keys.add(hexKey(tile.col, tile.row));
    }
    return keys;
  }, [divisionLookup, pickingAirborneDrop, publicView]);

  // Keep latest render inputs in a ref so rAF Canvas draws never depend on React re-renders during drag
  const renderInputsRef = useRef({
    publicView,
    staticGeo,
    viewportSize,
    layerMode,
    lensMode,
    selectedDivisionId,
    selectedCorpsId,
    selectedArmyGroupId,
    activeSelectedCorps,
    pickingStandingOrderCorpsId,
    validAirborneDropHexKeys,
    reachableHexes,
    attackableHexKeys,
    supplyDistances,
    supplyTraceRange,
    scheldtCleared,
    attackPreview,
    divisionLookup,
  });

  renderInputsRef.current = {
    publicView,
    staticGeo,
    viewportSize,
    layerMode,
    lensMode,
    selectedDivisionId,
    selectedCorpsId,
    selectedArmyGroupId,
    activeSelectedCorps,
    pickingStandingOrderCorpsId,
    validAirborneDropHexKeys,
    reachableHexes,
    attackableHexKeys,
    supplyDistances,
    supplyTraceRange,
    scheldtCleared,
    attackPreview,
    divisionLookup,
  };

  // Sync DOM counter overlay transform to match live camera pixel-for-pixel at 60fps
  const syncOverlayTransform = useCallback((liveCam: CameraState) => {
    const overlay = overlayRef.current;
    if (overlay === null) return;
    const base = settledCameraRef.current;
    if (
      Math.abs(liveCam.x - base.x) < 0.05 &&
      Math.abs(liveCam.y - base.y) < 0.05 &&
      Math.abs(liveCam.zoom - base.zoom) < 0.0005
    ) {
      overlay.style.transform = 'none';
      return;
    }
    const scaleRatio = liveCam.zoom / (base.zoom > 0 ? base.zoom : 1);
    const tx = liveCam.x - base.x * scaleRatio;
    const ty = liveCam.y - base.y * scaleRatio;
    overlay.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scaleRatio.toFixed(5)})`;
  }, []);

  // Main HiDPI Cartographic Canvas Renderer
  const drawCanvasNow = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const {
      publicView: view,
      staticGeo: geo,
      viewportSize: vp,
      layerMode: layer,
      lensMode: lens,
      selectedDivisionId: selDivId,
      activeSelectedCorps: selCorps,
      validAirborneDropHexKeys: airborneDropKeys,
      reachableHexes: reachMap,
      attackableHexKeys: atkKeys,
      supplyDistances: supDist,
      supplyTraceRange: supRange,
      scheldtCleared: scheldtOk,
      attackPreview: atkPreview,
      divisionLookup: divMap,
    } = renderInputsRef.current;

    if (vp.width <= 0 || vp.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(vp.width * dpr);
    const targetH = Math.round(vp.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (ctx === null) return;

    const cam = cameraRef.current;
    const liveShowDivs = shouldShowDivisions(cam.zoom, lens, selCorps?.id ?? null);

    // 1. Background cartographic sea
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#D8E2E8';
    ctx.fillRect(0, 0, vp.width, vp.height);

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.zoom, cam.zoom);

    const vis = getVisibleWorldRect(cam, vp.width, vp.height, HEX_SIZE * 2.5);

    // 2. Subtle cartographic graticule grid
    ctx.strokeStyle = 'rgba(116, 138, 152, 0.2)';
    ctx.lineWidth = 0.8 / cam.zoom;
    const stepX = HEX_SIZE * 6;
    const stepY = HEX_SIZE * Math.sqrt(3) * 4;
    const startGX = Math.floor(vis.minX / stepX) * stepX;
    const startGY = Math.floor(vis.minY / stepY) * stepY;
    ctx.beginPath();
    for (let gx = startGX; gx <= vis.maxX; gx += stepX) {
      ctx.moveTo(gx, vis.minY);
      ctx.lineTo(gx, vis.maxY);
    }
    for (let gy = startGY; gy <= vis.maxY; gy += stepY) {
      ctx.moveTo(vis.minX, gy);
      ctx.lineTo(vis.maxX, gy);
    }
    ctx.stroke();

    // 3. Draw visible 1,140 hex tiles (fill, Allied tint, terrain patterns, grid stroke)
    const hexes = view.hexes;
    for (let i = 0; i < hexes.length; i += 1) {
      const tile = hexes[i];
      const center = geo.centers[i];
      const poly = geo.polygons[i];
      if (tile === undefined || center === undefined || poly === undefined) continue;
      if (
        center.x < vis.minX ||
        center.x > vis.maxX ||
        center.y < vis.minY ||
        center.y > vis.maxY
      ) {
        continue;
      }

      drawPolygonPath(ctx, poly);
      ctx.fillStyle = TERRAIN_FILL[tile.terrain];
      ctx.fill();

      // Subtle territorial tint on playable land
      if (isPassableTerrain(tile.terrain)) {
        if (tile.owner === 'allies') {
          ctx.fillStyle = 'rgba(28, 53, 94, 0.085)';
          ctx.fill();
        } else if (tile.owner === 'axis') {
          ctx.fillStyle = 'rgba(46, 50, 54, 0.03)';
          ctx.fill();
        }
      }

      // Terrain cartographic texture (clipped cleanly inside hex when needed)
      if (cam.zoom >= 0.82 && tile.terrain !== 'sea' && tile.terrain !== 'clear') {
        drawTerrainTexture(ctx, tile, center);
      }

      // Layer mode: SUPPLY overlay
      if (layer === 'supply' && isPassableTerrain(tile.terrain)) {
        const key = hexKey(tile.col, tile.row);
        if (tile.owner === 'allies' || supDist.has(key)) {
          const dist = supDist.get(key);
          if (tile.portCapacity > 0 && tile.portActive) {
            ctx.fillStyle = 'rgba(46, 107, 62, 0.34)';
            drawPolygonPath(ctx, poly);
            ctx.fill();
            ctx.strokeStyle = '#2E6B3E';
            ctx.lineWidth = 2.0;
            ctx.stroke();
          } else if (dist !== undefined && dist <= supRange) {
            ctx.fillStyle = 'rgba(46, 107, 62, 0.2)';
            drawPolygonPath(ctx, poly);
            ctx.fill();
          } else if (dist !== undefined && dist <= supRange * 1.5) {
            ctx.fillStyle = 'rgba(196, 127, 23, 0.28)';
            drawPolygonPath(ctx, poly);
            ctx.fill();
          } else {
            ctx.fillStyle = 'rgba(178, 34, 34, 0.24)';
            drawPolygonPath(ctx, poly);
            ctx.fill();
          }
        }
      }

      // Layer mode: AIR & RECON interdicted / carpet-bombed tiles
      if (layer === 'air_recon') {
        if (tile.carpetBombedTurn === view.turn) {
          ctx.fillStyle = 'rgba(158, 42, 43, 0.26)';
          drawPolygonPath(ctx, poly);
          ctx.fill();
        } else if (tile.interdictedTurns > 0) {
          ctx.fillStyle = 'rgba(196, 127, 23, 0.24)';
          drawPolygonPath(ctx, poly);
          ctx.fill();
        }
      }

      // Crisp Swiss-atlas hex grid hairline
      drawPolygonPath(ctx, poly);
      ctx.strokeStyle =
        tile.terrain === 'sea'
          ? 'rgba(92, 114, 128, 0.14)'
          : 'rgba(84, 91, 97, 0.24)';
      ctx.lineWidth = tile.terrain === 'sea' ? 0.55 : 0.75;
      ctx.stroke();
    }

    // 4. Sea watermarks
    ctx.save();
    ctx.fillStyle = 'rgba(88, 112, 128, 0.58)';
    ctx.font = 'italic 600 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const mark of SEA_WATERMARKS) {
      const worldPt = hexToWorld({ col: mark.col, row: mark.row }, HEX_SIZE);
      if (
        worldPt.x >= vis.minX - 80 &&
        worldPt.x <= vis.maxX + 80 &&
        worldPt.y >= vis.minY - 40 &&
        worldPt.y <= vis.maxY + 40
      ) {
        ctx.fillText(mark.text, worldPt.x, worldPt.y);
      }
    }
    ctx.restore();

    // 5. Roads & Railways (subtle cartographic transport network)
    ctx.save();
    ctx.lineCap = 'round';
    for (const link of geo.transportLinks) {
      if (
        Math.max(link.p1.x, link.p2.x) < vis.minX ||
        Math.min(link.p1.x, link.p2.x) > vis.maxX ||
        Math.max(link.p1.y, link.p2.y) < vis.minY ||
        Math.min(link.p1.y, link.p2.y) > vis.maxY
      ) {
        continue;
      }
      const tileA = getHex(hexes, link.a.col, link.a.row);
      const tileB = getHex(hexes, link.b.col, link.b.row);
      if (link.isRail) {
        const damaged = Boolean(tileA?.railDamaged || tileB?.railDamaged);
        ctx.strokeStyle =
          layer === 'supply'
            ? damaged
              ? '#9E2A2B'
              : '#2E6B3E'
            : damaged
              ? 'rgba(158, 42, 43, 0.55)'
              : 'rgba(84, 80, 72, 0.45)';
        ctx.lineWidth = layer === 'supply' ? 1.8 : 1.15;
        ctx.setLineDash(damaged ? [3, 3] : []);
        ctx.beginPath();
        ctx.moveTo(link.p1.x, link.p1.y);
        ctx.lineTo(link.p2.x, link.p2.y);
        ctx.stroke();
      } else if (cam.zoom >= 0.95) {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(130, 118, 96, 0.36)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(link.p1.x, link.p1.y);
        ctx.lineTo(link.p2.x, link.p2.y);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 6. Coastline Engraving (halo + sharp ink shore)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(116, 145, 164, 0.48)';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    for (const seg of geo.coastEdges) {
      if (
        Math.max(seg.p1.x, seg.p2.x) < vis.minX ||
        Math.min(seg.p1.x, seg.p2.x) > vis.maxX ||
        Math.max(seg.p1.y, seg.p2.y) < vis.minY ||
        Math.min(seg.p1.y, seg.p2.y) > vis.maxY
      ) {
        continue;
      }
      ctx.moveTo(seg.p1.x, seg.p1.y);
      ctx.lineTo(seg.p2.x, seg.p2.y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#2F383F';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    for (const seg of geo.coastEdges) {
      if (
        Math.max(seg.p1.x, seg.p2.x) < vis.minX ||
        Math.min(seg.p1.x, seg.p2.x) > vis.maxX ||
        Math.max(seg.p1.y, seg.p2.y) < vis.minY ||
        Math.min(seg.p1.y, seg.p2.y) > vis.maxY
      ) {
        continue;
      }
      ctx.moveTo(seg.p1.x, seg.p1.y);
      ctx.lineTo(seg.p2.x, seg.p2.y);
    }
    ctx.stroke();
    ctx.restore();

    // 7. Symmetric 6-River Network (regular rivers + wide Rhine double-pass)
    ctx.save();
    ctx.lineCap = 'round';
    // Non-Rhine rivers
    ctx.strokeStyle = '#4F7B9B';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (const seg of geo.riverSegments) {
      if (seg.name === 'rhine') continue;
      if (
        Math.max(seg.p1.x, seg.p2.x) < vis.minX ||
        Math.min(seg.p1.x, seg.p2.x) > vis.maxX ||
        Math.max(seg.p1.y, seg.p2.y) < vis.minY ||
        Math.min(seg.p1.y, seg.p2.y) > vis.maxY
      ) {
        continue;
      }
      ctx.moveTo(seg.p1.x, seg.p1.y);
      ctx.lineTo(seg.p2.x, seg.p2.y);
    }
    ctx.stroke();

    // Rhine outer bank
    ctx.strokeStyle = '#2D5C82';
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    for (const seg of geo.riverSegments) {
      if (seg.name !== 'rhine') continue;
      if (
        Math.max(seg.p1.x, seg.p2.x) < vis.minX ||
        Math.min(seg.p1.x, seg.p2.x) > vis.maxX ||
        Math.max(seg.p1.y, seg.p2.y) < vis.minY ||
        Math.min(seg.p1.y, seg.p2.y) > vis.maxY
      ) {
        continue;
      }
      ctx.moveTo(seg.p1.x, seg.p1.y);
      ctx.lineTo(seg.p2.x, seg.p2.y);
    }
    ctx.stroke();

    // Rhine inner current highlight
    ctx.strokeStyle = '#8CB8D6';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (const seg of geo.riverSegments) {
      if (seg.name !== 'rhine') continue;
      if (
        Math.max(seg.p1.x, seg.p2.x) < vis.minX ||
        Math.min(seg.p1.x, seg.p2.x) > vis.maxX ||
        Math.max(seg.p1.y, seg.p2.y) < vis.minY ||
        Math.min(seg.p1.y, seg.p2.y) > vis.maxY
      ) {
        continue;
      }
      ctx.moveTo(seg.p1.x, seg.p1.y);
      ctx.lineTo(seg.p2.x, seg.p2.y);
    }
    ctx.stroke();
    ctx.restore();

    // 7b. Rhine Bridges & Remagen Bridge Marker
    for (const bridge of view.rhineBridges) {
      const nCoord = getNeighborCoord(bridge, bridge.edge);
      if (nCoord === null) continue;
      const edge = getSharedHexEdge(bridge, nCoord, HEX_SIZE);
      if (edge === null) continue;
      const mx = (edge[0].x + edge[1].x) / 2;
      const my = (edge[0].y + edge[1].y) / 2;
      const isUsable = bridge.status === 'intact' || bridge.status === 'repaired';

      ctx.save();
      ctx.fillStyle = '#FAF7F0';
      ctx.strokeStyle = isUsable ? '#2E6B3E' : '#9E2A2B';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(mx, my, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = isUsable ? '#2E6B3E' : '#9E2A2B';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (isUsable) {
        ctx.moveTo(mx - 4, my + 1.5);
        ctx.quadraticCurveTo(mx, my - 4.5, mx + 4, my + 1.5);
        ctx.moveTo(mx - 4.5, my + 2.5);
        ctx.lineTo(mx + 4.5, my + 2.5);
      } else {
        ctx.moveTo(mx - 3.5, my - 3.5);
        ctx.lineTo(mx + 3.5, my + 3.5);
        ctx.moveTo(mx + 3.5, my - 3.5);
        ctx.lineTo(mx - 3.5, my + 3.5);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (view.remagenIntactHex !== null) {
      const pt = hexToWorld(view.remagenIntactHex, HEX_SIZE);
      ctx.save();
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#2E6B3E';
      ctx.strokeStyle = '#FAF7F0';
      ctx.lineWidth = 2.6;
      ctx.strokeText('REMAGEN INTACT', pt.x, pt.y - HEX_SIZE * 0.72);
      ctx.fillText('REMAGEN INTACT', pt.x, pt.y - HEX_SIZE * 0.72);
      ctx.restore();
    }

    // 8. Frontline Border Trace (Allies vs Axis shared land edges)
    ctx.save();
    ctx.strokeStyle = '#9E2A2B';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < hexes.length; i += 1) {
      const tile = hexes[i];
      if (tile === undefined || tile.owner !== 'allies' || !isPassableTerrain(tile.terrain)) {
        continue;
      }
      const center = geo.centers[i];
      if (
        center === undefined ||
        center.x < vis.minX ||
        center.x > vis.maxX ||
        center.y < vis.minY ||
        center.y > vis.maxY
      ) {
        continue;
      }
      for (const { coord: nCoord } of getNeighbors(tile)) {
        const neighbor = getHex(hexes, nCoord.col, nCoord.row);
        if (
          neighbor !== undefined &&
          neighbor.owner === 'axis' &&
          isPassableTerrain(neighbor.terrain)
        ) {
          const edge = getSharedHexEdge(tile, nCoord, HEX_SIZE);
          if (edge !== null) {
            ctx.moveTo(edge[0].x, edge[0].y);
            ctx.lineTo(edge[1].x, edge[1].y);
          }
        }
      }
    }
    ctx.stroke();
    ctx.restore();

    // 9. Layer mode: AIR & RECON umbrellas, missions, weather tint
    if (layer === 'air_recon') {
      const wTint = WEATHER_TINT[view.weather];
      if (wTint !== null) {
        ctx.fillStyle = wTint;
        ctx.fillRect(vis.minX, vis.minY, vis.maxX - vis.minX, vis.maxY - vis.minY);
      }

      // 3-hex CAS umbrella rings for Allied Corps with attached air wings
      for (const corps of view.corps) {
        if (corps.side !== 'allies' || corps.attachedAirWings <= 0) continue;
        const casHexKeys = new Set<string>();
        for (const tile of hexes) {
          if (isPassableTerrain(tile.terrain) && hexDistance(tile, corps) <= 3) {
            casHexKeys.add(hexKey(tile.col, tile.row));
            const poly = geo.polygons[tile.row * MAP_COLS + tile.col];
            if (poly !== undefined) {
              drawPolygonPath(ctx, poly);
              ctx.fillStyle = 'rgba(28, 53, 94, 0.13)';
              ctx.fill();
            }
          }
        }
        drawPerimeterOutline(ctx, casHexKeys, hexes, '#1C355E', 1.8, true);

        const hqPt = hexToWorld(corps, HEX_SIZE);
        ctx.save();
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#FAF7F0';
        ctx.lineWidth = 2.6;
        ctx.fillStyle = '#1C355E';
        const casTag = `CAS ×${String(corps.attachedAirWings)}`;
        ctx.strokeText(casTag, hqPt.x, hqPt.y - HEX_SIZE * 0.85);
        ctx.fillText(casTag, hqPt.x, hqPt.y - HEX_SIZE * 0.85);
        ctx.restore();
      }

      // Active Strategic Air Missions
      for (const mission of view.activeAirMissions) {
        const pt = hexToWorld({ col: mission.targetCol, row: mission.targetRow }, HEX_SIZE);
        ctx.save();
        ctx.strokeStyle = '#9E2A2B';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 13, 0, Math.PI * 2);
        ctx.moveTo(pt.x - 17, pt.y);
        ctx.lineTo(pt.x - 7, pt.y);
        ctx.moveTo(pt.x + 7, pt.y);
        ctx.lineTo(pt.x + 17, pt.y);
        ctx.moveTo(pt.x, pt.y - 17);
        ctx.lineTo(pt.x, pt.y - 7);
        ctx.moveTo(pt.x, pt.y + 7);
        ctx.lineTo(pt.x, pt.y + 17);
        ctx.stroke();

        const shortMission =
          mission.type === 'rail_interdiction'
            ? 'RAIL INT'
            : mission.type === 'carpet_bombing'
              ? 'CARPET'
              : mission.type === 'airborne_supply_cover'
                ? 'DROP AIR'
                : 'RECON';
        ctx.font = '700 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#FAF7F0';
        ctx.lineWidth = 2.5;
        ctx.fillStyle = '#9E2A2B';
        ctx.strokeText(shortMission, pt.x, pt.y + 21);
        ctx.fillText(shortMission, pt.x, pt.y + 21);
        ctx.restore();
      }
    }

    // 10. Scheldt Estuary Blockade Marker (whenever Antwerp port is blocked)
    const antwerpTile = getHex(hexes, ANTWERP_HEX.col, ANTWERP_HEX.row);
    const showScheldtMarker =
      !scheldtOk && (layer === 'supply' || antwerpTile?.owner === 'allies' || cam.zoom >= 0.95);
    if (showScheldtMarker) {
      const scheldtKeys = new Set(SCHELDT_ESTUARY_HEXES.map((c) => hexKey(c.col, c.row)));
      drawPerimeterOutline(ctx, scheldtKeys, hexes, '#9E2A2B', layer === 'supply' ? 2.2 : 1.4, true);
      const sPt = hexToWorld(SCHELDT_ESTUARY_HEXES[0], HEX_SIZE);
      if (layer === 'supply' || antwerpTile?.owner === 'allies') {
        ctx.save();
        ctx.font = '700 7.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#FAF7F0';
        ctx.lineWidth = 2.4;
        ctx.fillStyle = '#9E2A2B';
        ctx.strokeText('SCHELDT BLOCKED', sPt.x - 10, sPt.y - 14);
        ctx.fillText('SCHELDT BLOCKED', sPt.x - 10, sPt.y - 14);
        ctx.restore();
      }
    }

    // 11. Selected Corps 3-Hex Command Radius Outline
    if (selCorps !== null && selCorps.side === 'allies') {
      const radiusKeys = new Set<string>();
      for (let i = 0; i < hexes.length; i += 1) {
        const tile = hexes[i];
        if (tile === undefined || !isPassableTerrain(tile.terrain)) continue;
        if (hexDistance(tile, selCorps) <= selCorps.commandRadius) {
          radiusKeys.add(hexKey(tile.col, tile.row));
          const poly = geo.polygons[i];
          if (poly !== undefined) {
            drawPolygonPath(ctx, poly);
            ctx.fillStyle = 'rgba(28, 53, 94, 0.08)';
            ctx.fill();
          }
        }
      }
      drawPerimeterOutline(ctx, radiusKeys, hexes, '#1C355E', 1.85, true);
    }

    // 12. Reachable Movement Hexes (Navy Highlight)
    if (reachMap.size > 0) {
      for (const entry of reachMap.values()) {
        const idx = entry.coord.row * MAP_COLS + entry.coord.col;
        const poly = geo.polygons[idx];
        const center = geo.centers[idx];
        if (poly === undefined || center === undefined) continue;
        if (
          center.x < vis.minX ||
          center.x > vis.maxX ||
          center.y < vis.minY ||
          center.y > vis.maxY
        ) {
          continue;
        }
        drawPolygonPath(ctx, poly);
        ctx.fillStyle = 'rgba(28, 53, 94, 0.17)';
        ctx.fill();
        ctx.strokeStyle = '#1C355E';
        ctx.lineWidth = 1.7;
        ctx.stroke();

        if (entry.entersEnemyZOC) {
          ctx.fillStyle = '#C47F17';
          ctx.beginPath();
          ctx.arc(center.x + HEX_SIZE * 0.48, center.y - HEX_SIZE * 0.42, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 13. Attackable Adjacent Enemy Hexes (Crimson Highlight)
    if (atkKeys.size > 0) {
      for (const key of atkKeys) {
        const comma = key.indexOf(',');
        const col = Number(key.slice(0, comma));
        const row = Number(key.slice(comma + 1));
        const idx = row * MAP_COLS + col;
        const poly = geo.polygons[idx];
        const center = geo.centers[idx];
        if (poly === undefined || center === undefined) continue;
        drawPolygonPath(ctx, poly);
        ctx.fillStyle = 'rgba(158, 42, 43, 0.24)';
        ctx.fill();
        ctx.strokeStyle = '#9E2A2B';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Crisp target corner reticles
        ctx.save();
        ctx.strokeStyle = '#9E2A2B';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(center.x, center.y, HEX_SIZE * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 13b. Valid Airborne Drop Target Hexes (Emerald Highlight, 1..6 hexes)
    if (airborneDropKeys.size > 0) {
      for (const key of airborneDropKeys) {
        const comma = key.indexOf(',');
        const col = Number(key.slice(0, comma));
        const row = Number(key.slice(comma + 1));
        const idx = row * MAP_COLS + col;
        const poly = geo.polygons[idx];
        const center = geo.centers[idx];
        if (poly === undefined || center === undefined) continue;
        if (
          center.x < vis.minX ||
          center.x > vis.maxX ||
          center.y < vis.minY ||
          center.y > vis.maxY
        ) {
          continue;
        }
        drawPolygonPath(ctx, poly);
        ctx.fillStyle = 'rgba(46, 107, 62, 0.24)';
        ctx.fill();
        ctx.strokeStyle = '#2E6B3E';
        ctx.lineWidth = 1.9;
        ctx.stroke();
      }
      drawPerimeterOutline(ctx, airborneDropKeys, hexes, '#2E6B3E', 2.2, true);
    }

    // 14. 23 Anchored Cities, VP Stars & Ports
    for (let i = 0; i < hexes.length; i += 1) {
      const tile = hexes[i];
      const center = geo.centers[i];
      if (tile === undefined || center === undefined) continue;
      if (tile.cityName === undefined && tile.portCapacity <= 0) continue;
      if (
        center.x < vis.minX - 60 ||
        center.x > vis.maxX + 60 ||
        center.y < vis.minY - 30 ||
        center.y > vis.maxY + 30
      ) {
        continue;
      }

      const isVp = tile.vpValue > 0;
      const isPort = tile.portCapacity > 0;
      const showLabel = isVp || isPort || cam.zoom >= 0.95;

      // City or VP Star Emblem
      if (isVp) {
        ctx.save();
        drawStar(ctx, center.x, center.y - 2, 7.2, 3.2);
        ctx.fillStyle = tile.owner === 'allies' ? '#1C355E' : '#FAF7F0';
        ctx.fill();
        ctx.strokeStyle = tile.owner === 'allies' ? '#FAF7F0' : '#9E2A2B';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Compact VP value pill
        ctx.font = '700 7.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = tile.owner === 'allies' ? '#1C355E' : '#9E2A2B';
        ctx.strokeStyle = '#FAF7F0';
        ctx.lineWidth = 2.4;
        const vpText = `${String(tile.vpValue)}VP`;
        ctx.strokeText(vpText, center.x + 15, center.y - 8);
        ctx.fillText(vpText, center.x + 15, center.y - 8);
        ctx.restore();
      } else if (tile.cityName !== undefined) {
        ctx.save();
        ctx.fillStyle = '#FAF7F0';
        ctx.strokeStyle = '#1F2326';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(center.x, center.y, 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1F2326';
        ctx.beginPath();
        ctx.arc(center.x, center.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Port Anchor Glyph
      if (isPort) {
        const ax = center.x - 12;
        const ay = center.y - 7;
        const portColor = tile.portActive
          ? '#2E6B3E'
          : tile.owner === 'allies'
            ? '#9E2A2B'
            : '#545B61';
        ctx.save();
        ctx.strokeStyle = portColor;
        ctx.fillStyle = '#FAF7F0';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(ax, ay, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Miniature anchor lines
        ctx.beginPath();
        ctx.moveTo(ax, ay - 2.6);
        ctx.lineTo(ax, ay + 2.8);
        ctx.moveTo(ax - 2.2, ay - 1.0);
        ctx.lineTo(ax + 2.2, ay - 1.0);
        ctx.arc(ax, ay + 0.5, 2.5, 0.25, Math.PI - 0.25);
        ctx.stroke();
        ctx.restore();
      }

      // City Name Label (crisp condensed uppercase with parchment halo)
      if (showLabel) {
        const rawName = tile.cityName ?? 'MULBERRY';
        const shortCity = rawName
          .replace(/\s*\([^)]*\)/g, '')
          .split(' / ')[0]
          ?.toUpperCase() ?? rawName.toUpperCase();
        ctx.save();
        ctx.font = isVp
          ? '700 10px Oswald, "Barlow Condensed", system-ui, sans-serif'
          : '600 8.5px Oswald, "Barlow Condensed", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(245, 241, 230, 0.94)';
        ctx.lineWidth = 3.0;
        ctx.fillStyle = isVp ? '#1F2326' : '#3A4046';
        ctx.strokeText(shortCity, center.x, center.y + 8);
        ctx.fillText(shortCity, center.x, center.y + 8);
        ctx.restore();
      }
    }

    // 15. Dashed Command Tether Lines (Corps HQ <-> Attached Divisions)
    if (liveShowDivs) {
      const showAllDivs =
        lens === 'divisions' || (lens === 'auto' && cam.zoom >= SEMANTIC_ZOOM_THRESHOLD);
      for (const corps of view.corps) {
        if (corps.side !== 'allies') continue;
        const isSelectedCorps = selCorps?.id === corps.id;
        // Only draw command tethers for Corps whose divisions are actually expanded
        if (!isSelectedCorps && !showAllDivs) {
          continue;
        }
        const hqPt = hexToWorld(corps, HEX_SIZE);
        for (const div of corps.divisions) {
          if (!isActiveDivision(div)) continue;
          if (div.col === corps.col && div.row === corps.row) continue;
          const divPt = hexToWorld(div, HEX_SIZE);
          const inCmd = div.inCommandRadius || div.airborneDropSupplyTurns > 0;
          const isSelectedDiv = div.id === selDivId;

          ctx.save();
          ctx.strokeStyle = inCmd ? '#1C355E' : '#C47F17';
          ctx.globalAlpha = isSelectedCorps || isSelectedDiv ? 0.92 : inCmd ? 0.45 : 0.85;
          ctx.lineWidth = isSelectedCorps || isSelectedDiv ? 2.0 : inCmd ? 1.15 : 1.75;
          ctx.setLineDash(inCmd ? [5, 3.5] : [4, 2.5]);
          ctx.beginPath();
          ctx.moveTo(hqPt.x, hqPt.y);
          ctx.lineTo(divPt.x, divPt.y);
          ctx.stroke();

          // Small crisp tether anchor dot
          ctx.setLineDash([]);
          ctx.fillStyle = inCmd ? '#1C355E' : '#C47F17';
          ctx.beginPath();
          ctx.arc(divPt.x, divPt.y, 2.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // 15b. Brass Command Lines (Physical Army Group HQ <-> Subordinate Corps HQs)
    const activeAgHqs = (view.armyGroupHqs ?? []).filter((hq) => hq.active);
    const selAgId = renderInputsRef.current.selectedArmyGroupId;
    for (const agHq of activeAgHqs) {
      const isSelectedAg = selAgId === agHq.id;
      if (!isSelectedAg && cam.zoom > 1.25) continue;
      const agPt = hexToWorld(agHq, HEX_SIZE);
      for (const corps of view.corps) {
        if (corps.side !== 'allies' || corps.armyGroup !== agHq.id) continue;
        if (corps.col === agHq.col && corps.row === agHq.row) continue;
        const cPt = hexToWorld(corps, HEX_SIZE);
        ctx.save();
        ctx.strokeStyle = isSelectedAg ? '#B48A3E' : '#8C6226';
        ctx.globalAlpha = isSelectedAg ? 0.85 : 0.3;
        ctx.lineWidth = isSelectedAg ? 2.1 : 1.15;
        ctx.setLineDash([7, 4]);
        ctx.beginPath();
        ctx.moveTo(agPt.x, agPt.y);
        ctx.lineTo(cPt.x, cPt.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 16. Standing Corps Order Advance Arrows
    for (const corps of view.corps) {
      if (
        corps.side !== 'allies' ||
        corps.standingOrder !== 'advance_to_hex' ||
        corps.standingOrderTarget === undefined
      ) {
        continue;
      }
      const fromPt = hexToWorld(corps, HEX_SIZE);
      const toPt = hexToWorld(corps.standingOrderTarget, HEX_SIZE);
      drawArrow(ctx, fromPt, toPt, '#1C355E', 2.4, true, 9);

      // Objective marker ring on target hex
      ctx.save();
      ctx.strokeStyle = '#1C355E';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 2]);
      ctx.beginPath();
      ctx.arc(toPt.x, toPt.y, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 17. Queued Pending Attack Arrows
    for (const pending of view.pendingAttacks) {
      const targetPt = hexToWorld({ col: pending.targetCol, row: pending.targetRow }, HEX_SIZE);
      for (const divId of pending.attackerDivisionIds) {
        const entry = divMap.get(divId);
        if (entry === undefined) continue;
        const fromPt = hexToWorld(entry.division, HEX_SIZE);
        drawArrow(ctx, fromPt, targetPt, '#9E2A2B', 2.6, false, 9);
      }
    }

    // 18. Active Attack Preview Converging Arrows
    if (atkPreview !== null) {
      const targetPt = hexToWorld(atkPreview.targetCoord, HEX_SIZE);
      for (const divId of atkPreview.attackerIds) {
        const entry = divMap.get(divId);
        if (entry === undefined) continue;
        const fromPt = hexToWorld(entry.division, HEX_SIZE);
        drawArrow(ctx, fromPt, targetPt, '#9E2A2B', 3.0, true, 10);
      }
    }

    // 19. Selected Unit Focus Ring
    if (selDivId !== null) {
      const entry = divMap.get(selDivId);
      if (entry !== undefined) {
        const poly = geo.polygons[entry.division.row * MAP_COLS + entry.division.col];
        if (poly !== undefined) {
          drawPolygonPath(ctx, poly);
          ctx.strokeStyle = '#9E2A2B';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
      }
    } else if (selCorps !== null) {
      const poly = geo.polygons[selCorps.row * MAP_COLS + selCorps.col];
      if (poly !== undefined) {
        drawPolygonPath(ctx, poly);
        ctx.strokeStyle = '#1C355E';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }

    ctx.restore();
  }, []);

  const scheduleDraw = useCallback(() => {
    if (drawRafRef.current !== null) return;
    drawRafRef.current = window.requestAnimationFrame(() => {
      drawRafRef.current = null;
      drawCanvasNow();
      syncOverlayTransform(cameraRef.current);
    });
  }, [drawCanvasNow, syncOverlayTransform]);

  const commitCamera = useCallback(
    (nextCam: CameraState) => {
      cameraRef.current = nextCam;
      setSettledCamera({ ...nextCam });
      scheduleDraw();
    },
    [scheduleDraw],
  );

  // Sync overlay transform immediately after React commits updated counter DOM positions (zero snap-back flicker)
  useLayoutEffect(() => {
    settledCameraRef.current = settledCamera;
    syncOverlayTransform(cameraRef.current);
  }, [settledCamera, syncOverlayTransform]);

  const stopMotionAnimations = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      window.cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
    if (tweenRafRef.current !== null) {
      window.cancelAnimationFrame(tweenRafRef.current);
      tweenRafRef.current = null;
    }
  }, []);

  const animateCameraTo = useCallback(
    (targetCam: CameraState, durationMs = 220) => {
      stopMotionAnimations();
      const startCam = cameraRef.current;
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        const eased = 1 - (1 - t) * (1 - t) * (1 - t);
        const curr: CameraState = {
          x: startCam.x + (targetCam.x - startCam.x) * eased,
          y: startCam.y + (targetCam.y - startCam.y) * eased,
          zoom: startCam.zoom + (targetCam.zoom - startCam.zoom) * eased,
        };
        cameraRef.current = curr;
        drawCanvasNow();
        syncOverlayTransform(curr);

        if (t < 1) {
          tweenRafRef.current = window.requestAnimationFrame(step);
        } else {
          tweenRafRef.current = null;
          commitCamera(targetCam);
        }
      };

      tweenRafRef.current = window.requestAnimationFrame(step);
    },
    [commitCamera, drawCanvasNow, stopMotionAnimations, syncOverlayTransform],
  );

  // Measure viewport via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) return;

    const updateSize = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      setViewportSize((prev) =>
        Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { width, height },
      );

      if (!initializedCameraRef.current) {
        initializedCameraRef.current = true;
        const anchor = initialCenterHex ?? { col: 9, row: 13 };
        const initialCam = centerCameraOnHex(anchor, width, height, 1.55, HEX_SIZE);
        cameraRef.current = initialCam;
        settledCameraRef.current = initialCam;
        setSettledCamera(initialCam);
      } else {
        const clamped = clampCamera(cameraRef.current, width, height, HEX_SIZE);
        cameraRef.current = clamped;
        settledCameraRef.current = clamped;
        setSettledCamera(clamped);
      }
    };

    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry === undefined) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [initialCenterHex]);

  // Redraw canvas whenever reactive game state or settled camera changes
  useEffect(() => {
    drawCanvasNow();
    syncOverlayTransform(cameraRef.current);
  }, [
    publicView,
    viewportSize,
    settledCamera,
    layerMode,
    lensMode,
    selectedDivisionId,
    selectedCorpsId,
    selectedArmyGroupId,
    pickingStandingOrderCorpsId,
    validAirborneDropHexKeys,
    reachableHexes,
    attackableHexKeys,
    supplyDistances,
    supplyTraceRange,
    scheldtCleared,
    attackPreview,
    drawCanvasNow,
    syncOverlayTransform,
  ]);

  // Handle external focus requests (e.g., clicking a division chip in Selection Bar)
  useEffect(() => {
    if (focusRequest === null || focusRequest === undefined) return;
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const desiredZoom = focusRequest.zoom ?? Math.max(cameraRef.current.zoom, 1.4);
    const target = centerCameraOnHex(
      focusRequest.coord,
      viewportSize.width,
      viewportSize.height,
      desiredZoom,
      HEX_SIZE,
    );
    animateCameraTo(target, 220);
  }, [focusRequest, viewportSize.height, viewportSize.width, animateCameraTo]);

  // Handle external focusTarget (CorpsDrawer FOCUS & TurnZeroWizard landing-site launch)
  const lastHandledFocusNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (focusTarget === null || focusTarget === undefined) return;
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    if (lastHandledFocusNonceRef.current === focusTarget.nonce) return;
    lastHandledFocusNonceRef.current = focusTarget.nonce;
    if (focusTarget.forceDivisionsLens === true) {
      setLensMode('divisions');
    }
    const desiredZoom = focusTarget.zoom ?? Math.max(cameraRef.current.zoom, 1.55);
    const target = centerCameraOnHex(
      { col: focusTarget.col, row: focusTarget.row },
      viewportSize.width,
      viewportSize.height,
      desiredZoom,
      HEX_SIZE,
    );
    animateCameraTo(target, 220);
  }, [focusTarget, viewportSize.height, viewportSize.width, animateCameraTo]);

  // Clean up rAFs & timers on unmount
  useEffect(() => {
    return () => {
      stopMotionAnimations();
      if (drawRafRef.current !== null) {
        window.cancelAnimationFrame(drawRafRef.current);
      }
      if (wheelSettleTimerRef.current !== null) {
        window.clearTimeout(wheelSettleTimerRef.current);
      }
    };
  }, [stopMotionAnimations]);

  // Desktop non-passive wheel zoom anchored at cursor
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      stopMotionAnimations();
      const rect = el.getBoundingClientRect();
      const focal: Point2D = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const prevCam = cameraRef.current;
      const nextCam = zoomCameraAtPoint(
        prevCam,
        prevCam.zoom * factor,
        focal,
        rect.width,
        rect.height,
        HEX_SIZE,
      );
      const prevSemantic = shouldShowDivisions(
        settledCameraRef.current.zoom,
        renderInputsRef.current.lensMode,
        renderInputsRef.current.activeSelectedCorps?.id ?? null,
      );
      const nextSemantic = shouldShowDivisions(
        nextCam.zoom,
        renderInputsRef.current.lensMode,
        renderInputsRef.current.activeSelectedCorps?.id ?? null,
      );
      cameraRef.current = nextCam;
      if (prevSemantic !== nextSemantic) {
        commitCamera(nextCam);
      } else {
        scheduleDraw();
        if (wheelSettleTimerRef.current !== null) {
          window.clearTimeout(wheelSettleTimerRef.current);
        }
        wheelSettleTimerRef.current = window.setTimeout(() => {
          wheelSettleTimerRef.current = null;
          commitCamera(cameraRef.current);
        }, 90);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [commitCamera, scheduleDraw, stopMotionAnimations]);

  // Block native iOS Safari page pinch-zoom, rubber-band scroll, and pull-to-refresh on the map surface
  // while preserving 1-finger touch scrolling inside floating chrome (e.g., Odds Preview Strip).
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('[data-map-chrome="true"]') === null) {
        e.preventDefault();
      }
    };

    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    el.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    el.addEventListener('gestureend', preventSafariGesture, { passive: false });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('gesturestart', preventSafariGesture);
      el.removeEventListener('gesturechange', preventSafariGesture);
      el.removeEventListener('gestureend', preventSafariGesture);
    };
  }, []);

  // Pointer Events (1-finger drag + inertia pan, 2-finger pinch-zoom, reliable touch tap hit-testing)
  const getLocalPointFromCoords = (clientX: number, clientY: number): Point2D => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect === undefined) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const getLocalPoint = (e: React.PointerEvent<HTMLDivElement>): Point2D =>
    getLocalPointFromCoords(e.clientX, e.clientY);

  const extractCounterHit = (
    target: EventTarget | null,
  ): { readonly kind: 'corps' | 'division' | 'army_group'; readonly id: string } | null => {
    const el = target instanceof Element ? target : null;
    const hit = el?.closest('[data-counter-hit="true"]');
    if (hit === null || hit === undefined) return null;
    const agId = hit.getAttribute('data-army-group-id');
    if (agId !== null && agId.length > 0) {
      return { kind: 'army_group', id: agId };
    }
    const divId = hit.getAttribute('data-division-id');
    if (divId !== null && divId.length > 0) {
      return { kind: 'division', id: divId };
    }
    const corpsId = hit.getAttribute('data-corps-id');
    if (corpsId !== null && corpsId.length > 0) {
      return { kind: 'corps', id: corpsId };
    }
    return null;
  };

  const activateCorpsCounter = useCallback(
    (corps: Corps) => {
      if (isAnyHexPickActive) {
        onHexTap({ col: corps.col, row: corps.row });
        return;
      }
      if (corps.side === 'axis' && attackableHexKeys.has(hexKey(corps.col, corps.row))) {
        onHexTap({ col: corps.col, row: corps.row });
        return;
      }
      onSelectCorps(corps.id);
    },
    [attackableHexKeys, isAnyHexPickActive, onHexTap, onSelectCorps],
  );

  const activateDivisionCounter = useCallback(
    (division: Division) => {
      if (isAnyHexPickActive) {
        onHexTap({ col: division.col, row: division.row });
        return;
      }
      if (division.side === 'axis' && attackableHexKeys.has(hexKey(division.col, division.row))) {
        onHexTap({ col: division.col, row: division.row });
        return;
      }
      // Tapping an already-selected division stacked with another active division on the same hex cycles cleanly
      if (division.id === selectedDivisionId) {
        const colocated: Division[] = [];
        for (const c of publicView.corps) {
          if (c.side !== division.side) continue;
          if (c.side === 'axis' && !c.revealedToPlayer) continue;
          for (const d of c.divisions) {
            if (isActiveDivision(d) && d.col === division.col && d.row === division.row) {
              colocated.push(d);
            }
          }
        }
        if (colocated.length > 1) {
          const curIdx = colocated.findIndex((d) => d.id === division.id);
          const nextDiv = colocated[(curIdx + 1) % colocated.length];
          if (nextDiv !== undefined && nextDiv.id !== division.id) {
            onSelectDivision(nextDiv.id);
            return;
          }
        }
      }
      onSelectDivision(division.id);
    },
    [
      attackableHexKeys,
      isAnyHexPickActive,
      onHexTap,
      onSelectDivision,
      publicView.corps,
      selectedDivisionId,
    ],
  );

  const launchInertia = useCallback(
    (initialVx: number, initialVy: number) => {
      stopMotionAnimations();
      let vx = initialVx;
      let vy = initialVy;
      let lastNow = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, Math.max(4, now - lastNow));
        lastNow = now;
        const speed = Math.hypot(vx, vy);
        if (speed < INERTIA_MIN_SPEED) {
          inertiaRafRef.current = null;
          commitCamera(cameraRef.current);
          return;
        }
        const { viewportSize: vp } = renderInputsRef.current;
        const prev = cameraRef.current;
        const next = clampCamera(
          { x: prev.x + vx * dt, y: prev.y + vy * dt, zoom: prev.zoom },
          vp.width,
          vp.height,
          HEX_SIZE,
        );
        cameraRef.current = next;
        drawCanvasNow();
        syncOverlayTransform(next);

        const decay = Math.pow(INERTIA_FRICTION, dt / 16);
        vx *= decay;
        vy *= decay;
        inertiaRafRef.current = window.requestAnimationFrame(step);
      };

      inertiaRafRef.current = window.requestAnimationFrame(step);
    },
    [commitCamera, drawCanvasNow, stopMotionAnimations, syncOverlayTransform],
  );

  const resetAllPointers = useCallback(() => {
    if (pointersRef.current.size === 0) return;
    const el = containerRef.current;
    if (el !== null) {
      for (const pid of pointersRef.current.keys()) {
        if (el.hasPointerCapture(pid)) {
          try {
            el.releasePointerCapture(pid);
          } catch {
            // Ignore safely
          }
        }
      }
    }
    pointersRef.current.clear();
    pinchStateRef.current = null;
    dragStartRef.current = null;
    lastDragPointRef.current = null;
    downCounterRef.current = null;
    isDraggingRef.current = false;
    wasPinchingRef.current = false;
    suppressClickRef.current = false;
    commitCamera(cameraRef.current);
  }, [commitCamera]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore non-primary mouse buttons (right-click context menu must never wedge pointersRef)
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    // Ignore pointer events originating on floating UI pills / Odds Preview Strip
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-map-chrome="true"]') !== null) {
      return;
    }

    stopMotionAnimations();
    const pt = getLocalPoint(e);
    pointersRef.current.set(e.pointerId, pt);

    if (pointersRef.current.size === 1) {
      downCounterRef.current = extractCounterHit(e.target);
      dragStartRef.current = pt;
      lastDragPointRef.current = pt;
      isDraggingRef.current = false;
      wasPinchingRef.current = false;
      suppressClickRef.current = false;
      velocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
    } else if (pointersRef.current.size >= 2) {
      wasPinchingRef.current = true;
      isDraggingRef.current = true;
      suppressClickRef.current = true;
      downCounterRef.current = null;

      // Capture all active touch pointers so fingers drifting over the viewport edge still finish cleanly
      const el = containerRef.current;
      if (el !== null) {
        for (const pid of pointersRef.current.keys()) {
          if (!el.hasPointerCapture(pid)) {
            try {
              el.setPointerCapture(pid);
            } catch {
              // Synthetic or detached pointer id — ignore safely
            }
          }
        }
      }

      const pts = [...pointersRef.current.values()];
      const p0 = pts[0];
      const p1 = pts[1];
      if (p0 !== undefined && p1 !== undefined) {
        pinchStateRef.current = {
          distance: Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
          midpoint: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 },
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    const pt = getLocalPoint(e);
    pointersRef.current.set(e.pointerId, pt);

    if (pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()];
      const p0 = pts[0];
      const p1 = pts[1];
      const prevPinch = pinchStateRef.current;
      if (p0 !== undefined && p1 !== undefined && prevPinch !== null) {
        const dist = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        const mid: Point2D = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };

        const zoomed = computePinchCamera(
          cameraRef.current,
          prevPinch.midpoint,
          mid,
          prevPinch.distance,
          dist,
          viewportSize.width,
          viewportSize.height,
          HEX_SIZE,
        );

        pinchStateRef.current = { distance: dist, midpoint: mid };
        const prevSemantic = shouldShowDivisions(
          settledCameraRef.current.zoom,
          lensMode,
          effectiveSelectedCorpsId,
        );
        const nextSemantic = shouldShowDivisions(zoomed.zoom, lensMode, effectiveSelectedCorpsId);
        cameraRef.current = zoomed;
        if (prevSemantic !== nextSemantic) {
          commitCamera(zoomed);
        } else {
          scheduleDraw();
        }
      }
      return;
    }

    if (
      pointersRef.current.size === 1 &&
      dragStartRef.current !== null &&
      lastDragPointRef.current !== null
    ) {
      if (!isDraggingRef.current) {
        if (isTapDisplacement(dragStartRef.current, pt, e.pointerType)) {
          return;
        }
        isDraggingRef.current = true;
        suppressClickRef.current = true;
        downCounterRef.current = null;
        if (containerRef.current !== null && !containerRef.current.hasPointerCapture(e.pointerId)) {
          try {
            containerRef.current.setPointerCapture(e.pointerId);
          } catch {
            // Synthetic or detached pointer id — ignore safely
          }
        }
        // Apply only excess movement past the tap-slop deadzone so panning starts smoothly without a snap
        const rawDx = pt.x - dragStartRef.current.x;
        const rawDy = pt.y - dragStartRef.current.y;
        const distFromStart = Math.hypot(rawDx, rawDy);
        const slop = e.pointerType === 'touch' ? TAP_SLOP_TOUCH_PX : TAP_SLOP_MOUSE_PX;
        const ratio = distFromStart > 0 ? Math.max(0, distFromStart - slop) / distFromStart : 0;
        const excessDx = rawDx * ratio;
        const excessDy = rawDy * ratio;
        lastDragPointRef.current = pt;

        const now = performance.now();
        if (excessDx !== 0 || excessDy !== 0) {
          const prevCam = cameraRef.current;
          const nextCam = clampCamera(
            { x: prevCam.x + excessDx, y: prevCam.y + excessDy, zoom: prevCam.zoom },
            viewportSize.width,
            viewportSize.height,
            HEX_SIZE,
          );
          cameraRef.current = nextCam;
          scheduleDraw();
          const dt = Math.max(4, now - velocityRef.current.lastTime);
          velocityRef.current = { vx: excessDx / dt, vy: excessDy / dt, lastTime: now };
        } else {
          velocityRef.current = { vx: 0, vy: 0, lastTime: now };
        }
        return;
      }

      const dx = pt.x - lastDragPointRef.current.x;
      const dy = pt.y - lastDragPointRef.current.y;
      lastDragPointRef.current = pt;

      const prevCam = cameraRef.current;
      const nextCam = clampCamera(
        { x: prevCam.x + dx, y: prevCam.y + dy, zoom: prevCam.zoom },
        viewportSize.width,
        viewportSize.height,
        HEX_SIZE,
      );
      cameraRef.current = nextCam;
      scheduleDraw();

      const now = performance.now();
      const dt = Math.max(4, now - velocityRef.current.lastTime);
      const instVx = dx / dt;
      const instVy = dy / dt;
      velocityRef.current = {
        vx: velocityRef.current.vx * 0.45 + instVx * 0.55,
        vy: velocityRef.current.vy * 0.45 + instVy * 0.55,
        lastTime: now,
      };
    }
  };

  const finalizePointerEnd = (
    pointerId: number,
    pointerType: string,
    clientX: number,
    clientY: number,
    isPointerUp: boolean,
    target: EventTarget | null,
  ) => {
    if (!pointersRef.current.has(pointerId)) return;
    const pt = getLocalPointFromCoords(clientX, clientY);
    pointersRef.current.delete(pointerId);

    if (containerRef.current !== null && containerRef.current.hasPointerCapture(pointerId)) {
      try {
        containerRef.current.releasePointerCapture(pointerId);
      } catch {
        // Ignore safely
      }
    }

    if (pointersRef.current.size >= 2) {
      // Seamless 3+ -> 2 finger transition
      const pts = [...pointersRef.current.values()];
      const p0 = pts[0];
      const p1 = pts[1];
      if (p0 !== undefined && p1 !== undefined) {
        pinchStateRef.current = {
          distance: Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
          midpoint: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 },
        };
      }
      return;
    }

    if (pointersRef.current.size === 1) {
      // Transition cleanly from 2-finger pinch back to 1-finger pan with zero jump or phantom inertia
      const remaining = [...pointersRef.current.values()][0] ?? null;
      dragStartRef.current = remaining;
      lastDragPointRef.current = remaining;
      isDraggingRef.current = true;
      pinchStateRef.current = null;
      velocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
      commitCamera(cameraRef.current);
      return;
    }

    if (pointersRef.current.size === 0) {
      pinchStateRef.current = null;
      const wasTap =
        isPointerUp &&
        !wasPinchingRef.current &&
        !isDraggingRef.current &&
        (dragStartRef.current === null || isTapDisplacement(dragStartRef.current, pt, pointerType));

      const downHit = downCounterRef.current;

      if (wasTap) {
        const resolvedCounterHit = downHit ?? extractCounterHit(target);
        if (pointerType !== 'mouse') {
          // Resolve touch/pen taps immediately on pointerup (eliminates dropped iOS/Android clicks & 300ms delay)
          lastTouchTapAtRef.current = performance.now();
          if (resolvedCounterHit !== null) {
            if (resolvedCounterHit.kind === 'army_group') {
              onSelectArmyGroupHq?.(resolvedCounterHit.id as AlliedArmyGroupId);
            } else if (resolvedCounterHit.kind === 'division') {
              const found = divisionLookup.get(resolvedCounterHit.id);
              if (found !== undefined) {
                activateDivisionCounter(found.division);
              }
            } else {
              const found = corpsById.get(resolvedCounterHit.id);
              if (found !== undefined) {
                activateCorpsCounter(found);
              }
            }
          } else {
            const cam = cameraRef.current;
            const worldPt: Point2D = {
              x: (pt.x - cam.x) / cam.zoom,
              y: (pt.y - cam.y) / cam.zoom,
            };
            const hexCoord = worldToHex(worldPt, HEX_SIZE);
            if (hexCoord !== null) {
              onHexTap(hexCoord);
            } else {
              onClearSelection();
            }
          }
        } else if (resolvedCounterHit === null) {
          // Mouse tap on open hex (mouse counter taps continue cleanly through React onClick)
          const cam = cameraRef.current;
          const worldPt: Point2D = {
            x: (pt.x - cam.x) / cam.zoom,
            y: (pt.y - cam.y) / cam.zoom,
          };
          const hexCoord = worldToHex(worldPt, HEX_SIZE);
          if (hexCoord !== null) {
            onHexTap(hexCoord);
          } else {
            onClearSelection();
          }
        }
      } else if (isPointerUp) {
        const speed = Math.hypot(velocityRef.current.vx, velocityRef.current.vy);
        const recentlyMoved = performance.now() - velocityRef.current.lastTime < 90;
        if (recentlyMoved && speed > 0.14 && !wasPinchingRef.current) {
          launchInertia(velocityRef.current.vx, velocityRef.current.vy);
        } else {
          commitCamera(cameraRef.current);
        }
      } else {
        commitCamera(cameraRef.current);
      }

      dragStartRef.current = null;
      lastDragPointRef.current = null;
      downCounterRef.current = null;
      isDraggingRef.current = false;
      wasPinchingRef.current = false;
      window.requestAnimationFrame(() => {
        suppressClickRef.current = false;
      });
    }
  };

  const finalizePointerEndRef = useRef(finalizePointerEnd);
  finalizePointerEndRef.current = finalizePointerEnd;

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    finalizePointerEnd(
      e.pointerId,
      e.pointerType,
      e.clientX,
      e.clientY,
      e.type === 'pointerup',
      e.target,
    );
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    // If capture is forcibly lost while pointer is still tracked (e.g., OS gesture), clean up safely
    if (pointersRef.current.has(e.pointerId)) {
      finalizePointerEnd(e.pointerId, e.pointerType, e.clientX, e.clientY, false, e.target);
    }
  };

  // Window-level safety listeners so a finger lifted outside the map or a tab blur can NEVER wedge pointersRef
  useEffect(() => {
    const onWinPointerEnd = (e: PointerEvent) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      finalizePointerEndRef.current(
        e.pointerId,
        e.pointerType,
        e.clientX,
        e.clientY,
        e.type === 'pointerup',
        e.target,
      );
    };
    const onWinBlur = () => {
      resetAllPointers();
    };
    window.addEventListener('pointerup', onWinPointerEnd);
    window.addEventListener('pointercancel', onWinPointerEnd);
    window.addEventListener('blur', onWinBlur);
    return () => {
      window.removeEventListener('pointerup', onWinPointerEnd);
      window.removeEventListener('pointercancel', onWinPointerEnd);
      window.removeEventListener('blur', onWinBlur);
    };
  }, [resetAllPointers]);

  // Floating HUD Control Handlers
  const handleCycleLens = () => {
    setLensMode((prev) =>
      prev === 'auto' ? 'divisions' : prev === 'divisions' ? 'corps' : 'auto',
    );
  };

  const handleSectorJump = (sector: MapSector) => {
    setActiveSector(sector);
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.max(cameraRef.current.zoom, SECTOR_ZOOM_TARGET)));
    const cam = getSectorCamera(sector, viewportSize.width, viewportSize.height, targetZoom, HEX_SIZE);
    animateCameraTo(cam, 240);
  };

  const handleZoomStep = (delta: number) => {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const focal: Point2D = { x: viewportSize.width / 2, y: viewportSize.height / 2 };
    const next = zoomCameraAtPoint(
      cameraRef.current,
      cameraRef.current.zoom + delta,
      focal,
      viewportSize.width,
      viewportSize.height,
      HEX_SIZE,
    );
    animateCameraTo(next, 180);
  };

  // Build viewport-culled counter items for crisp 1:1 DOM + SVG overlay
  const renderedCounters = useMemo(() => {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) {
      return { corpsCounters: [], divisionCounters: [] };
    }
    const vis = getVisibleWorldRect(settledCamera, viewportSize.width, viewportSize.height, HEX_SIZE * 3);

    // Group active units per hex for clean stacking offsets
    const hexDivsMap = new Map<string, { readonly division: Division; readonly corps: Corps }[]>();
    const hexHqMap = new Map<string, Corps>();

    const showAllDivs =
      lensMode === 'divisions' ||
      (lensMode === 'auto' && settledCamera.zoom >= SEMANTIC_ZOOM_THRESHOLD);
    const expandedCorpsIds = new Set<string>();

    for (const corps of publicView.corps) {
      if (corps.side === 'axis' && !corps.revealedToPlayer) continue;
      hexHqMap.set(hexKey(corps.col, corps.row), corps);

      const expandThisCorps =
        showDivisions &&
        (showAllDivs || corps.id === effectiveSelectedCorpsId || corps.side === 'axis');

      if (expandThisCorps) {
        expandedCorpsIds.add(corps.id);
        for (const division of corps.divisions) {
          if (!isActiveDivision(division)) continue;
          const k = hexKey(division.col, division.row);
          const list = hexDivsMap.get(k) ?? [];
          list.push({ division, corps });
          hexDivsMap.set(k, list);
        }
      }
    }

    const corpsCounters: {
      readonly corps: Corps;
      readonly screenX: number;
      readonly screenY: number;
      readonly compactCorner: boolean;
      readonly isExpanded: boolean;
      readonly activeDivs: readonly Division[];
      readonly isSelected: boolean;
    }[] = [];

    const divisionCounters: {
      readonly division: Division;
      readonly corps: Corps;
      readonly screenX: number;
      readonly screenY: number;
      readonly stackCount: number;
      readonly stackIndex: number;
      readonly isSelected: boolean;
      readonly isQueuedAttacker: boolean;
    }[] = [];

    const zoomScale = Math.max(0.75, Math.min(1.45, settledCamera.zoom));

    for (const [k, corps] of hexHqMap.entries()) {
      const world = hexToWorld(corps, HEX_SIZE);
      if (world.x < vis.minX || world.x > vis.maxX || world.y < vis.minY || world.y > vis.maxY) {
        continue;
      }
      const divsOnHex = hexDivsMap.get(k) ?? [];
      const compactCorner = showDivisions && divsOnHex.length > 0;
      const offsetX = compactCorner ? -13 * zoomScale : 0;
      const offsetY = compactCorner ? -20 * zoomScale : 0;

      corpsCounters.push({
        corps,
        screenX: world.x * settledCamera.zoom + settledCamera.x + offsetX,
        screenY: world.y * settledCamera.zoom + settledCamera.y + offsetY,
        compactCorner,
        isExpanded: expandedCorpsIds.has(corps.id),
        activeDivs: corps.divisions.filter(isActiveDivision),
        isSelected: selectedCorpsId === corps.id && selectedDivisionId === null,
      });
    }

    for (const [k, entries] of hexDivsMap.entries()) {
      const hasHq = hexHqMap.has(k);
      const count = entries.length;
      for (let idx = 0; idx < count; idx += 1) {
        const entry = entries[idx];
        if (entry === undefined) continue;
        const world = hexToWorld(entry.division, HEX_SIZE);
        if (world.x < vis.minX || world.x > vis.maxX || world.y < vis.minY || world.y > vis.maxY) {
          continue;
        }
        let offsetX = 0;
        let offsetY = 0;
        if (count === 1 && hasHq) {
          offsetX = 3 * zoomScale;
          offsetY = 7 * zoomScale;
        } else if (count >= 2 && hasHq) {
          offsetX = idx === 0 ? -7 * zoomScale : 10 * zoomScale;
          offsetY = idx === 0 ? 8 * zoomScale : 3 * zoomScale;
        } else if (count >= 2) {
          offsetX = idx === 0 ? -7 * zoomScale : 7 * zoomScale;
          offsetY = idx === 0 ? -4 * zoomScale : 5 * zoomScale;
        }

        divisionCounters.push({
          division: entry.division,
          corps: entry.corps,
          screenX: world.x * settledCamera.zoom + settledCamera.x + offsetX,
          screenY: world.y * settledCamera.zoom + settledCamera.y + offsetY,
          stackCount: count,
          stackIndex: idx,
          isSelected: entry.division.id === selectedDivisionId,
          isQueuedAttacker: queuedAttackerIds.has(entry.division.id),
        });
      }
    }

    const armyGroupCounters: Array<{
      readonly hq: ArmyGroupHq;
      readonly screenX: number;
      readonly screenY: number;
      readonly isSelected: boolean;
    }> = [];

    for (const hq of publicView.armyGroupHqs ?? []) {
      if (!hq.active) continue;
      const world = hexToWorld(hq, HEX_SIZE);
      if (world.x < vis.minX || world.x > vis.maxX || world.y < vis.minY || world.y > vis.maxY) {
        continue;
      }
      const k = hexKey(hq.col, hq.row);
      const sharesHex = hexHqMap.has(k) || (hexDivsMap.get(k)?.length ?? 0) > 0;
      const offsetX = sharesHex ? 18 * zoomScale : 0;
      const offsetY = sharesHex ? -20 * zoomScale : 0;
      armyGroupCounters.push({
        hq,
        screenX: world.x * settledCamera.zoom + settledCamera.x + offsetX,
        screenY: world.y * settledCamera.zoom + settledCamera.y + offsetY,
        isSelected: selectedArmyGroupId === hq.id,
      });
    }

    return { corpsCounters, divisionCounters, armyGroupCounters };
  }, [
    effectiveSelectedCorpsId,
    lensMode,
    publicView.armyGroupHqs,
    publicView.corps,
    queuedAttackerIds,
    selectedArmyGroupId,
    selectedCorpsId,
    selectedDivisionId,
    settledCamera,
    showDivisions,
    viewportSize.height,
    viewportSize.width,
  ]);

  const handleCounterArmyGroupClick = (e: React.MouseEvent, hq: ArmyGroupHq) => {
    e.stopPropagation();
    if (suppressClickRef.current) return;
    if (performance.now() - lastTouchTapAtRef.current < TOUCH_CLICK_DEDUPE_MS) return;
    onSelectArmyGroupHq?.(hq.id);
  };

  const handleCounterCorpsClick = (e: React.MouseEvent, corps: Corps) => {
    e.stopPropagation();
    if (suppressClickRef.current) return;
    if (performance.now() - lastTouchTapAtRef.current < TOUCH_CLICK_DEDUPE_MS) return;
    activateCorpsCounter(corps);
  };

  const handleCounterDivisionClick = (e: React.MouseEvent, division: Division) => {
    e.stopPropagation();
    if (suppressClickRef.current) return;
    if (performance.now() - lastTouchTapAtRef.current < TOUCH_CLICK_DEDUPE_MS) return;
    activateDivisionCounter(division);
  };

  const lensLabel =
    lensMode === 'divisions'
      ? 'DIVISIONS'
      : lensMode === 'corps'
        ? 'CORPS'
        : showDivisions
          ? 'AUTO • DIVS'
          : 'AUTO • CORPS';

  const sectorCaption =
    activeSector === 'north'
      ? 'NORTHERN SECTOR'
      : activeSector === 'south'
        ? 'SOUTHERN SECTOR'
        : 'CENTRAL SECTOR';

  const badgeSize = settledCamera.zoom >= 1.55 ? 24 : settledCamera.zoom >= 1.15 ? 20 : 17;

  return (
    <div
      ref={containerRef}
      data-testid="map-viewport"
      className="relative flex-1 min-h-0 w-full overflow-hidden touch-none select-none bg-[var(--bg-map-sea)]"
      style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onLostPointerCapture={handleLostPointerCapture}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Layer 1: HiDPI Cartographic Canvas */}
      <canvas
        ref={canvasRef}
        className="block w-full h-full pointer-events-none"
        aria-label="Western Front 30 by 38 Operational Hex Map"
      />

      {/* Layer 2: Crisp 1:1 SVG/DOM Counter Overlay (GPU-synced at 60fps during pan/pinch) */}
      <div
        ref={overlayRef}
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ transformOrigin: '0 0', willChange: 'transform' }}
      >
        {/* Physical Army Group HQ Commander Medallions */}
        {(renderedCounters.armyGroupCounters ?? []).map(({ hq, screenX, screenY, isSelected }) => {
          const isVisited = publicView.armyGroupVisitBonus === hq.commander;
          return (
            <div
              key={`ag-hq-${hq.id}`}
              role="button"
              tabIndex={0}
              aria-label={`${hq.name} HQ — ${hq.commanderName}`}
              data-counter-hit="true"
              data-army-group-id={hq.id}
              draggable={false}
              onClick={(e) => handleCounterArmyGroupClick(e, hq)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectArmyGroupHq?.(hq.id);
                }
              }}
              title={`${hq.name} HQ — ${hq.commanderName} (${String(hq.col)},${String(hq.row)})`}
              className={`absolute pointer-events-auto cursor-pointer touch-none select-none flex items-center gap-1 px-1 py-0.5 rounded-[3px] border-[2px] bg-[#FAF7F0] active:brightness-95 ${
                isSelected
                  ? 'border-[var(--accent-crimson)] ring-2 ring-[var(--accent-crimson)]/50 z-40'
                  : 'border-[#B48A3E] z-30'
              }`}
              style={{
                left: `${screenX.toFixed(1)}px`,
                top: `${screenY.toFixed(1)}px`,
                transform: 'translate(-50%, -50%)',
                boxShadow: '1.5px 1.5px 0 rgba(31,35,38,0.75)',
                WebkitTouchCallout: 'none',
              }}
            >
              <CommanderPortrait
                portraitId={hq.portraitId}
                alt={hq.commanderName}
                size={settledCamera.zoom >= 1.1 ? 22 : 18}
                className="shrink-0"
              />
              <div className="flex flex-col leading-none pr-0.5">
                <span
                  className="text-[7.5px] font-bold uppercase tracking-tight text-[var(--ink-primary)] whitespace-nowrap"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {hq.shortLabel}
                </span>
                <span
                  className="text-[6.5px] font-semibold uppercase tracking-tight text-[#7A5920] whitespace-nowrap"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {isVisited ? '★ COORD' : 'AG HQ'}
                </span>
              </div>
            </div>
          );
        })}

        {/* Corps HQ Counters */}
        {renderedCounters.corpsCounters.map(
          ({ corps, screenX, screenY, compactCorner, isExpanded, activeDivs, isSelected }) => {
            const bgFill = getCorpsFillColor(corps);
            const isEnemyAttackable =
              corps.side === 'axis' && attackableHexKeys.has(hexKey(corps.col, corps.row));

            if (compactCorner) {
              // Compact HQ medallion positioned clear above stacked division headers
              return (
                <div
                  key={`hq-${corps.id}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${corps.name} HQ`}
                  data-counter-hit="true"
                  data-corps-id={corps.id}
                  draggable={false}
                  onClick={(e) => handleCounterCorpsClick(e, corps)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      activateCorpsCounter(corps);
                    }
                  }}
                  title={`${corps.name} HQ (${corps.commanderName})`}
                  className={`absolute pointer-events-auto cursor-pointer touch-none select-none flex items-center justify-center gap-0.5 min-w-[34px] min-h-[24px] px-1.5 py-0.5 rounded-[2px] border-[1.5px] transition-shadow active:brightness-110 ${
                    isSelected
                      ? 'border-[var(--accent-crimson)] ring-2 ring-[var(--accent-crimson)]/50 z-30'
                      : isEnemyAttackable
                        ? 'border-[var(--accent-crimson)] z-20'
                        : 'border-[#FAF7F0] z-20'
                  }`}
                  style={{
                    left: `${screenX.toFixed(1)}px`,
                    top: `${screenY.toFixed(1)}px`,
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: bgFill,
                    boxShadow: '1px 1px 0 #1F2326',
                    WebkitTouchCallout: 'none',
                  }}
                >
                  <UnitInsignia insigniaId={corps.insigniaId} size={13} className="shrink-0" />
                  <span
                    className="text-[7.5px] font-bold leading-none text-[#FAF7F0] tracking-tight whitespace-nowrap"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    HQ
                  </span>
                </div>
              );
            }

            // Full Corps HQ Counter (with stacked division supply pips whenever this Corps is collapsed)
            return (
              <div
                key={`hq-${corps.id}`}
                role="button"
                tabIndex={0}
                aria-label={`${corps.name} HQ`}
                data-counter-hit="true"
                data-corps-id={corps.id}
                draggable={false}
                onClick={(e) => handleCounterCorpsClick(e, corps)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    activateCorpsCounter(corps);
                  }
                }}
                title={`${corps.name} — ${corps.commanderName}`}
                className={`absolute pointer-events-auto cursor-pointer touch-none select-none flex flex-col items-center rounded-[2px] border-[1.5px] px-1 py-0.5 active:brightness-110 ${
                  isSelected
                    ? 'border-[var(--accent-crimson)] ring-2 ring-[var(--accent-crimson)]/45 z-30'
                    : isEnemyAttackable
                      ? 'border-[var(--accent-crimson)] z-20'
                      : 'border-[#1F2326] z-10'
                }`}
                style={{
                  left: `${screenX.toFixed(1)}px`,
                  top: `${screenY.toFixed(1)}px`,
                  transform: 'translate(-50%, -50%)',
                  backgroundColor: bgFill,
                  minWidth: settledCamera.zoom >= 1.1 ? '44px' : '38px',
                  boxShadow: '1.5px 1.5px 0 rgba(31,35,38,0.65)',
                  WebkitTouchCallout: 'none',
                }}
              >
                <div className="flex items-center gap-0.5">
                  <UnitInsignia
                    insigniaId={corps.insigniaId}
                    size={settledCamera.zoom >= 1.1 ? 20 : 16}
                    className="shrink-0"
                  />
                  {corps.attachedAirWings > 0 && (
                    <span
                      className="text-[7px] font-bold px-0.5 rounded-[1px] bg-[#FAF7F0] text-[var(--accent-navy)] leading-tight"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      A{corps.attachedAirWings}
                    </span>
                  )}
                </div>
                <span
                  className="text-[8px] font-bold uppercase leading-tight text-[#FAF7F0] tracking-[0.02em] whitespace-nowrap mt-0.5"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {formatShortCorpsLabel(corps)}
                </span>
                {/* Posture + stacked division supply pips */}
                <div className="flex items-center justify-center gap-0.5 mt-0.5">
                  {corps.side === 'allies' && (
                    <span
                      className="text-[6.5px] leading-none px-0.5 bg-[#FAF7F0]/20 text-[#FAF7F0] rounded-[1px]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {getPostureShortTag(corps.posture)}
                    </span>
                  )}
                  {!isExpanded && activeDivs.length > 0 && (
                    <div className="flex items-center gap-[2px]">
                      {activeDivs.map((d) => (
                        <span
                          key={d.id}
                          className="w-[5px] h-[5px] rounded-[1px] border border-[#FAF7F0]/75"
                          style={{ backgroundColor: getSupplyDotColor(d.supplyStatus) }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          },
        )}

        {/* Individual Division Counters (Historical Shoulder Patch SVG + [ATK-DEF-MOV] strip) */}
        {renderedCounters.divisionCounters.map(
          ({
            division,
            screenX,
            screenY,
            stackCount,
            stackIndex,
            isSelected,
            isQueuedAttacker,
          }) => {
            const isAxis = division.side === 'axis';
            const isEnemyAttackable =
              isAxis && attackableHexKeys.has(hexKey(division.col, division.row));
            const outOfCmd = !isAxis && !division.inCommandRadius && division.airborneDropSupplyTurns === 0;
            const strengthPct = Math.max(0, Math.min(100, division.strength));
            const strengthColor =
              strengthPct >= 70 ? '#2E6B3E' : strengthPct >= 40 ? '#C47F17' : '#B22222';
            const headerBg = isAxis
              ? '#2E3236'
              : division.nationality === 'UK' || division.nationality === 'CA'
                ? '#2B4C7E'
                : division.nationality === 'FR'
                  ? '#274E6E'
                  : '#1C355E';

            return (
              <div
                key={`div-${division.id}`}
                role="button"
                tabIndex={0}
                aria-label={division.name}
                data-counter-hit="true"
                data-division-id={division.id}
                draggable={false}
                onClick={(e) => handleCounterDivisionClick(e, division)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    activateDivisionCounter(division);
                  }
                }}
                title={`${division.name} [${division.attackBase}-${division.defenseBase}-${division.moveBase}]`}
                className={`absolute pointer-events-auto cursor-pointer touch-none select-none flex flex-col items-center rounded-[2px] border-[1.5px] overflow-hidden active:brightness-95 ${
                  isSelected
                    ? 'border-[var(--accent-crimson)] ring-2 ring-[var(--accent-crimson)]/45 z-30'
                    : isEnemyAttackable
                      ? 'border-[var(--accent-crimson)] z-20'
                      : 'border-[var(--ink-primary)]'
                }`}
                style={{
                  left: `${screenX.toFixed(1)}px`,
                  top: `${screenY.toFixed(1)}px`,
                  transform: 'translate(-50%, -50%)',
                  width: settledCamera.zoom >= 1.75 ? '48px' : '42px',
                  backgroundColor: isAxis ? '#393E43' : '#FAF7F0',
                  boxShadow: '1.5px 1.5px 0 rgba(31,35,38,0.55)',
                  zIndex: isSelected ? 35 : 12 + stackIndex,
                  WebkitTouchCallout: 'none',
                }}
              >
                {/* Top Name Header */}
                <div
                  className="w-full px-0.5 py-[1px] flex items-center justify-between gap-0.5"
                  style={{ backgroundColor: headerBg }}
                >
                  <span
                    className="text-[7.5px] font-semibold leading-none text-[#FAF7F0] truncate"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {formatShortDivisionLabel(division)}
                  </span>
                  <span
                    className="w-[5px] h-[5px] rounded-full shrink-0 border border-[#FAF7F0]/80"
                    style={{ backgroundColor: getSupplyDotColor(division.supplyStatus) }}
                  />
                </div>

                {/* Center Historical Shoulder Patch SVG */}
                <div className="relative py-[2px] flex items-center justify-center w-full">
                  <UnitInsignia
                    insigniaId={division.insigniaId}
                    size={badgeSize}
                    className="shrink-0"
                  />
                  {outOfCmd && (
                    <span
                      className="absolute top-0 right-0.5 text-[7px] font-bold px-0.5 leading-tight bg-[#C47F17] text-[#FAF7F0] rounded-[1px]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                      title="Out of Command Radius (-20%)"
                    >
                      !
                    </span>
                  )}
                  {(division.hasAttacked || isQueuedAttacker) && (
                    <span
                      className="absolute bottom-0 right-0.5 text-[6.5px] font-bold px-0.5 leading-tight bg-[#9E2A2B] text-[#FAF7F0] rounded-[1px]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      ATK
                    </span>
                  )}
                  {stackCount > 1 && stackIndex === 1 && (
                    <span
                      className="absolute top-0 left-0.5 text-[6.5px] font-bold px-0.5 leading-tight bg-[#1F2326] text-[#FAF7F0] rounded-[1px]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      ×{stackCount}
                    </span>
                  )}
                </div>

                {/* Monospace [ATK-DEF-MOV] Strip */}
                <div
                  className={`w-full text-center text-[7.5px] font-semibold leading-none py-[1.5px] border-t ${
                    isAxis
                      ? 'border-[#545B61] text-[#FAF7F0] bg-[#2E3236]'
                      : 'border-[var(--border-hairline)] text-[var(--ink-primary)] bg-[var(--bg-paper)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {division.attackBase}-{division.defenseBase}-{division.moveBase}
                </div>

                {/* Strength Bar */}
                <div className="w-full h-[3px] bg-[#1F2326]/20">
                  <div
                    className="h-full"
                    style={{ width: `${String(strengthPct)}%`, backgroundColor: strengthColor }}
                  />
                </div>
              </div>
            );
          },
        )}
      </div>

      {/* Layer 3: Active Hex-Pick Mode Banner (Standing Order, Airborne Drop, or Strategic Air) */}
      {pickingStandingOrderCorpsId !== null && (
        <div
          data-map-chrome="true"
          className="absolute top-2 left-2 right-2 z-40 bg-[var(--accent-navy)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] px-2.5 py-1.5 flex items-center justify-between gap-2"
          style={{ boxShadow: '2px 2px 0 #1F2326' }}
        >
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.04em] leading-tight"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            TAP ANY LAND HEX TO SET CORPS ADVANCE OBJECTIVE
          </span>
          <button
            type="button"
            onClick={onCancelStandingOrderPick}
            className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] font-semibold uppercase cursor-pointer shrink-0"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            ESC
          </button>
        </div>
      )}

      {pickingStandingOrderCorpsId === null && pickingAirborneDrop !== null && (
        <div
          data-map-chrome="true"
          className="absolute top-2 left-2 right-2 z-40 bg-[var(--status-good)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] px-2.5 py-1.5 flex items-center justify-between gap-2"
          style={{ boxShadow: '2px 2px 0 #1F2326' }}
        >
          <span
            className="text-[10.5px] font-semibold uppercase tracking-[0.04em] leading-tight"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            TAP GREEN HEX (1–6 HEXES) FOR AIRBORNE DROP ({validAirborneDropHexKeys.size} VALID)
          </span>
          <button
            type="button"
            onClick={onCancelAirborneDropPick}
            className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-semibold uppercase cursor-pointer shrink-0"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            CANCEL
          </button>
        </div>
      )}

      {pickingStandingOrderCorpsId === null &&
        pickingAirborneDrop === null &&
        pickingStrategicAir !== null && (
          <div
            data-map-chrome="true"
            className="absolute top-2 left-2 right-2 z-40 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] px-2.5 py-1.5 flex items-center justify-between gap-2"
            style={{ boxShadow: '2px 2px 0 #1F2326' }}
          >
            <span
              className="text-[10.5px] font-semibold uppercase tracking-[0.04em] leading-tight"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              TAP LAND HEX FOR {pickingStrategicAir.missionType.replace(/_/g, ' ').toUpperCase()} (
              {pickingStrategicAir.wings}W)
            </span>
            <button
              type="button"
              onClick={onCancelStrategicAirPick}
              className="min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-card)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[10.5px] font-semibold uppercase cursor-pointer shrink-0"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              CANCEL
            </button>
          </div>
        )}

      {/* Layer 4: Top Floating Pills (Sector Jump + VIEW Lens Toggle — all >= 44x44px) */}
      {!isAnyHexPickActive && attackPreview === null && (
        <div
          data-map-chrome="true"
          className="absolute top-2 left-2 right-2 z-30 flex items-start justify-between gap-1.5 pointer-events-none"
        >
          {/* Sector Jump: NORTH | CENTER | SOUTH */}
          <div
            role="group"
            aria-label="Map sector jump"
            className="pointer-events-auto flex bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] divide-x divide-[var(--ink-primary)]"
            style={{ boxShadow: '2px 2px 0 #1F2326' }}
          >
            {(['north', 'center', 'south'] as const).map((sec) => {
              const isActive = activeSector === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => handleSectorJump(sec)}
                  aria-pressed={isActive}
                  className={`min-w-[44px] min-h-[44px] px-1.5 text-[9.5px] font-bold uppercase tracking-[0.02em] cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[var(--accent-navy)] text-[#FAF7F0]'
                      : 'bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-paper)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {sec === 'north' ? 'NORTH' : sec === 'center' ? 'CENTER' : 'SOUTH'}
                </button>
              );
            })}
          </div>

          {/* VIEW: DIVISIONS / CORPS / AUTO Lens Toggle */}
          <button
            type="button"
            onClick={handleCycleLens}
            aria-label={`Map view lens: ${lensLabel}`}
            className="pointer-events-auto min-w-[44px] min-h-[44px] px-2 bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.02em] text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-paper)]"
            style={{
              fontFamily: 'var(--font-mono)',
              boxShadow: '2px 2px 0 #1F2326',
            }}
          >
            <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
              <polygon
                points="8,1.5 14.5,5 8,8.5 1.5,5"
                fill="var(--accent-navy)"
                stroke="var(--ink-primary)"
                strokeWidth="1"
              />
              <polyline
                points="1.5,8.2 8,11.7 14.5,8.2"
                fill="none"
                stroke="var(--ink-primary)"
                strokeWidth="1.2"
              />
              <polyline
                points="1.5,11.2 8,14.7 14.5,11.2"
                fill="none"
                stroke="var(--ink-primary)"
                strokeWidth="1.2"
              />
            </svg>
            <span className="whitespace-nowrap">VIEW: {lensLabel}</span>
          </button>
        </div>
      )}

      {/* Layer 5: Bottom Cartographic Scale Tag + Zoom Stepper + Layer Toggle (hidden beneath active Attack Preview or Hex Pick) */}
      {!isAnyHexPickActive && attackPreview === null && (
        <>
          {/* Cartographic Scale Caption (bottom-left) */}
          <div
            className="absolute bottom-2 left-2 z-20 pointer-events-none px-1.5 py-1 bg-[var(--bg-paper)]/90 border border-[var(--ink-primary)]/70 rounded-[2px] text-[8.5px] font-semibold uppercase tracking-[0.03em] text-[var(--ink-primary)] max-w-[132px] truncate"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {sectorCaption} • {settledCamera.zoom.toFixed(1)}×
          </div>

          {/* Bottom-Right Controls: Zoom +/- & Layer Mode Toggle (all >= 44x44px) */}
          <div
            data-map-chrome="true"
            className="absolute bottom-2 right-2 z-30 flex flex-col items-end gap-1.5 pointer-events-none"
          >
            {/* Compact Zoom Stepper (hidden only when viewport is ultra-short < 216px to prevent overlapping top pills; pinch/wheel remain active) */}
            {(viewportSize.height === 0 || viewportSize.height >= 216) && (
              <div
                role="group"
                aria-label="Map zoom controls"
                className="pointer-events-auto flex flex-col bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] divide-y divide-[var(--ink-primary)]"
                style={{ boxShadow: '2px 2px 0 #1F2326' }}
              >
                <button
                  type="button"
                  onClick={() => handleZoomStep(0.35)}
                  aria-label="Zoom in"
                  disabled={settledCamera.zoom >= MAX_ZOOM - 0.01}
                  className="w-[44px] h-[44px] flex items-center justify-center text-[18px] font-bold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-paper)] disabled:opacity-40"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep(-0.35)}
                  aria-label="Zoom out"
                  disabled={settledCamera.zoom <= MIN_ZOOM + 0.01}
                  className="w-[44px] h-[44px] flex items-center justify-center text-[18px] font-bold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-paper)] disabled:opacity-40"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  −
                </button>
              </div>
            )}

            {/* Layer Toggle: TERRAIN | SUPPLY | AIR */}
            <div
              role="group"
              aria-label="Map layer mode"
              className="pointer-events-auto flex bg-[var(--bg-card)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] divide-x divide-[var(--ink-primary)]"
              style={{ boxShadow: '2px 2px 0 #1F2326' }}
            >
              {(
                [
                  ['terrain', 'TERRAIN'],
                  ['supply', 'SUPPLY'],
                  ['air_recon', 'AIR'],
                ] as const
              ).map(([mode, label]) => {
                const isActive = layerMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setLayerMode(mode)}
                    aria-pressed={isActive}
                    className={`min-w-[44px] min-h-[44px] px-1.5 text-[9.5px] font-bold uppercase tracking-[0.02em] cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-crimson)] text-[#FAF7F0]'
                        : 'bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-paper)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Layer 6: Floating Odds Preview Strip (Converging Combat Support) */}
      {attackPreview !== null && (
        <div
          data-map-chrome="true"
          data-testid="odds-preview-strip"
          className="absolute bottom-2 left-2 right-2 z-40 max-h-[calc(100%-16px)] overflow-y-auto touch-pan-y overscroll-contain bg-[var(--bg-card)] border-[1.5px] border-[var(--accent-crimson)] rounded-[2px] p-2.5 flex flex-col gap-2"
          style={{ boxShadow: '2px 2px 0 #1F2326' }}
        >
          {/* Header: Target Hex & Live Odds Ratio */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div
                className="text-[10px] font-bold uppercase tracking-[0.05em] text-[var(--accent-crimson)]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                ASSAULT PREVIEW • ({attackPreview.targetCoord.col},{attackPreview.targetCoord.row})
                {attackPreview.targetTile.cityName !== undefined
                  ? ` ${attackPreview.targetTile.cityName.toUpperCase()}`
                  : ` ${attackPreview.targetTile.terrain.toUpperCase()}`}
              </div>
              <div className="text-[12px] font-semibold text-[var(--ink-primary)] leading-tight truncate mt-0.5">
                {attackPreview.attackerIds
                  .map((id) => {
                    const found = divisionLookup.get(id);
                    return found !== undefined ? formatShortDivisionLabel(found.division) : id;
                  })
                  .join(' + ')}{' '}
                <span className="text-[var(--ink-secondary)] font-normal">vs</span>{' '}
                {(() => {
                  const defs = publicView.corps
                    .filter((c) => c.side === 'axis')
                    .flatMap((c) => c.divisions)
                    .filter(
                      (d) =>
                        isActiveDivision(d) &&
                        d.col === attackPreview.targetCoord.col &&
                        d.row === attackPreview.targetCoord.row,
                    );
                  return defs.length > 0
                    ? defs.map(formatShortDivisionLabel).join(' + ')
                    : 'UNOPPOSED HEX';
                })()}
              </div>
            </div>

            <div className="shrink-0 text-right">
              <div
                className="text-[16px] font-bold leading-none text-[var(--ink-primary)]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {attackPreview.preview.unopposed
                  ? 'UNOPPOSED'
                  : `${attackPreview.preview.expectedOdds.toFixed(1)} : 1`}
              </div>
              <span
                className="inline-block mt-1 px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-[2px]"
                style={{
                  fontFamily: 'var(--font-mono)',
                  backgroundColor: OUTCOME_BAND_STYLE[attackPreview.preview.expectedBand].bg,
                  color: OUTCOME_BAND_STYLE[attackPreview.preview.expectedBand].text,
                }}
              >
                {OUTCOME_BAND_STYLE[attackPreview.preview.expectedBand].label}
              </span>
            </div>
          </div>

          {/* Modifier Chips */}
          {attackPreview.modifierTags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {attackPreview.modifierTags.map((tag) => (
                <span
                  key={tag.label}
                  className={`px-1.5 py-0.5 text-[9.5px] font-semibold uppercase rounded-[2px] border ${
                    tag.tone === 'good'
                      ? 'border-[var(--status-good)] text-[var(--status-good)] bg-[var(--status-good)]/10'
                      : tag.tone === 'warn'
                        ? 'border-[var(--status-warn)] text-[var(--status-warn)] bg-[var(--status-warn)]/10'
                        : tag.tone === 'crit'
                          ? 'border-[var(--accent-crimson)] text-[var(--accent-crimson)] bg-[var(--accent-crimson)]/10'
                          : 'border-[var(--border-hairline)] text-[var(--ink-secondary)] bg-[var(--bg-paper)]'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {tag.label}
                </span>
              ))}
            </div>
          )}

          {/* Converging Multi-Division Attacker Toggles */}
          {attackPreview.eligibleExtraAttackerIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--border-hairline)]">
              <span
                className="text-[9.5px] font-semibold uppercase text-[var(--ink-secondary)] mr-0.5"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                CONVERGE:
              </span>
              {attackPreview.eligibleExtraAttackerIds.map((divId) => {
                const entry = divisionLookup.get(divId);
                if (entry === undefined) return null;
                const included = attackPreview.attackerIds.includes(divId);
                return (
                  <button
                    key={divId}
                    type="button"
                    onClick={() => onTogglePreviewAttacker(divId)}
                    aria-pressed={included}
                    className={`min-h-[44px] min-w-[44px] px-2 text-[10px] font-semibold uppercase rounded-[2px] border cursor-pointer flex items-center gap-1 ${
                      included
                        ? 'bg-[var(--accent-navy)] text-[#FAF7F0] border-[var(--ink-primary)]'
                        : 'bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[var(--ink-primary)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    <UnitInsignia insigniaId={entry.division.insigniaId} size={16} />
                    <span>
                      {included ? '✓ ' : '+ '}
                      {formatShortDivisionLabel(entry.division)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Primary Action Row */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onConfirmAttack}
              aria-label="Confirm attack"
              className="flex-1 min-h-[44px] px-3 bg-[var(--accent-crimson)] text-[#FAF7F0] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[12px] font-bold uppercase tracking-[0.06em] cursor-pointer hover:brightness-110"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              ATTACK
            </button>
            <button
              type="button"
              onClick={onCancelAttackPreview}
              className="min-h-[44px] min-w-[78px] px-3 bg-[var(--bg-paper)] text-[var(--ink-primary)] border-[1.5px] border-[var(--ink-primary)] rounded-[2px] text-[11px] font-semibold uppercase tracking-[0.04em] cursor-pointer hover:bg-[var(--bg-map-land)]"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

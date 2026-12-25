// Shared procedural <svg viewBox="0 0 64 64"> unit heraldry renderer & 5-Star General of the Army ring.
// Covers 100% of the 94-entry INSIGNIA_CATALOG (12 shapes, 90 distinct motifs) with Option C charcoal framing
// and strictly store-safe geometric Axis Truppenkennzeichen emblems.

import { useId } from 'react';
import type { ReactNode } from 'react';
import { getInsigniaSpec } from '../data/insignias.ts';
import type { InsigniaShape, InsigniaSpec } from '../engine/types.ts';

export interface UnitInsigniaProps {
  readonly insigniaId: string;
  readonly size?: number;
  readonly className?: string;
  readonly title?: string;
}

const INK_FRAME = '#1F2326';
const PAPER_LIGHT = '#FAF7F0';
const FONT_DISPLAY = "'Oswald', 'Barlow Condensed', system-ui, sans-serif";
const FONT_STENCIL = "'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace";

function starPolygonPoints(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number = 5,
  startAngleDeg: number = -90,
): string {
  const coords: string[] = [];
  const step = Math.PI / points;
  const startRad = (startAngleDeg * Math.PI) / 180;
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = startRad + i * step;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return coords.join(' ');
}

function getShapePath(shape: InsigniaShape, motifKey: string): string {
  switch (shape) {
    case 'shield':
      return 'M 10,7 H 54 V 31 C 54,46 43,55 32,60 C 21,55 10,46 10,31 Z';
    case 'pointed_shield':
      return 'M 10,6 L 54,6 L 51,34 L 32,60 L 13,34 Z';
    case 'circle':
      return 'M 32,6 A 26,26 0 1,0 32,58 A 26,26 0 1,0 32,6 Z';
    case 'square':
      return 'M 8,8 H 56 V 56 H 8 Z';
    case 'rectangle':
      return 'M 5,15 H 59 V 49 H 5 Z';
    case 'diamond':
      return 'M 32,5 L 59,32 L 32,59 L 5,32 Z';
    case 'triangle':
      // UK 3rd Infantry Division wears an inverted black triangle; US Armored wears an upright triangle.
      return motifKey === 'triforce_triangles'
        ? 'M 6,9 L 58,9 L 32,57 Z'
        : 'M 32,6 L 58,55 L 6,55 Z';
    case 'pentagon':
      return 'M 32,6 L 57.7,24.7 L 47.9,54.8 L 16.1,54.8 L 6.3,24.7 Z';
    case 'hexagon':
      return 'M 32,5 L 55.4,18.5 L 55.4,45.5 L 32,59 L 8.6,45.5 L 8.6,18.5 Z';
    case 'oval':
      return 'M 32,5 A 20,27 0 1,0 32,59 A 20,27 0 1,0 32,5 Z';
    case 'arrowhead':
      return 'M 10,12 Q 32,6 54,12 L 49,28 L 32,59 L 15,28 Z';
    case 'caltrop':
      return 'M 32,7 L 41.5,30.5 L 57.1,50.5 L 32,47 L 6.9,50.5 L 22.5,30.5 Z';
    default: {
      const _exhaustive: never = shape;
      return _exhaustive;
    }
  }
}

function renderCrossOfLorraine(
  cx: number,
  topY: number,
  bottomY: number,
  upperBarHalf: number,
  lowerBarHalf: number,
  strokeWidth: number,
  color: string,
): ReactNode {
  const upperY = topY + (bottomY - topY) * 0.28;
  const lowerY = topY + (bottomY - topY) * 0.6;
  return (
    <g stroke={color} strokeWidth={strokeWidth} strokeLinecap="square" fill="none">
      <line x1={cx} y1={topY} x2={cx} y2={bottomY} />
      <line x1={cx - upperBarHalf} y1={upperY} x2={cx + upperBarHalf} y2={upperY} />
      <line x1={cx - lowerBarHalf} y1={lowerY} x2={cx + lowerBarHalf} y2={lowerY} />
    </g>
  );
}

function renderStencilText(
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fill: string,
  options?: {
    readonly fontFamily?: string;
    readonly stroke?: string;
    readonly strokeWidth?: number;
    readonly letterSpacing?: string;
  },
): ReactNode {
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      dominantBaseline="central"
      fill={fill}
      stroke={options?.stroke}
      strokeWidth={options?.strokeWidth}
      paintOrder={options?.stroke ? 'stroke fill' : undefined}
      fontFamily={options?.fontFamily ?? FONT_DISPLAY}
      fontSize={fontSize}
      fontWeight={700}
      letterSpacing={options?.letterSpacing ?? '0.02em'}
    >
      {text}
    </text>
  );
}

function renderInnerTrim(shape: InsigniaShape, color: string, strokeWidth: number = 2.4): ReactNode {
  switch (shape) {
    case 'pointed_shield':
      return (
        <path
          d="M 13.5,9.5 L 50.5,9.5 L 48,33 L 32,55.5 L 16,33 Z"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'shield':
      return (
        <path
          d="M 13.5,10.5 H 50.5 V 30.8 C 50.5,43.5 41,51.2 32,55.6 C 23,51.2 13.5,43.5 13.5,30.8 Z"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'diamond':
      return (
        <path
          d="M 32,9.5 L 54.5,32 L 32,54.5 L 9.5,32 Z"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'hexagon':
      return (
        <path
          d="M 32,9 L 51.9,20.5 L 51.9,43.5 L 32,55 L 12.1,43.5 L 12.1,20.5 Z"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'square':
      return (
        <rect
          x={11.5}
          y={11.5}
          width={41}
          height={41}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
        />
      );
    case 'rectangle':
      return (
        <rect
          x={8.5}
          y={18.5}
          width={47}
          height={27}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
        />
      );
    case 'circle':
      return (
        <circle
          cx={32}
          cy={32}
          r={22.2}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
        />
      );
    case 'pentagon':
      return (
        <path
          d="M 32,10.2 L 53.7,26 L 45.4,51.6 L 18.6,51.6 L 10.3,26 Z"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    default:
      return null;
  }
}

function renderKeyIcon(
  cx: number,
  cy: number,
  color: string,
  scale: number = 1,
  rotateDeg: number = 0,
): ReactNode {
  return (
    <g transform={`translate(${cx},${cy}) rotate(${rotateDeg}) scale(${scale})`}>
      <circle cx={0} cy={-10} r={4.6} fill="none" stroke={color} strokeWidth={2.5} />
      <line x1={0} y1={-5.4} x2={0} y2={12} stroke={color} strokeWidth={2.6} strokeLinecap="round" />
      <line x1={0} y1={5.5} x2={5.5} y2={5.5} stroke={color} strokeWidth={2.3} strokeLinecap="square" />
      <line x1={0} y1={10} x2={4.5} y2={10} stroke={color} strokeWidth={2.3} strokeLinecap="square" />
    </g>
  );
}

function renderSword(
  cx: number,
  cy: number,
  color: string,
  scale: number = 1,
  rotateDeg: number = 0,
): ReactNode {
  return (
    <g transform={`translate(${cx},${cy}) rotate(${rotateDeg}) scale(${scale})`}>
      <path d="M 0,-18 L 2.4,-12 L 1.8,7 H -1.8 L -2.4,-12 Z" fill={color} />
      <rect x={-7.5} y={6.5} width={15} height={2.6} rx={0.8} fill={color} />
      <rect x={-1.5} y={9} width={3} height={6} fill={color} />
      <circle cx={0} cy={16} r={2.2} fill={color} />
    </g>
  );
}

function renderMotif(spec: InsigniaSpec): ReactNode {
  const sec = spec.secondaryColor ?? PAPER_LIGHT;
  const acc = spec.accentColor;
  const label = spec.labelText ?? '';

  switch (spec.motifKey) {
    // -----------------------------------------------------------------------
    // A. Theater & Army Groups (10)
    // -----------------------------------------------------------------------
    case 'shaef_crusader_sword':
      return (
        <g>
          {/* Blue sky upper chief */}
          <rect x={6} y={5} width={52} height={15} fill={sec} />
          {/* 6-stripe liberation rainbow arc */}
          <path d="M 8,28 A 27,20 0 0,1 56,28" fill="none" stroke="#B22222" strokeWidth={2.3} />
          <path d="M 8,30.2 A 27,20 0 0,1 56,30.2" fill="none" stroke="#D97724" strokeWidth={2.2} />
          <path d="M 8,32.3 A 27,20 0 0,1 56,32.3" fill="none" stroke="#E5B82E" strokeWidth={2.2} />
          <path d="M 8,34.4 A 27,20 0 0,1 56,34.4" fill="none" stroke="#2E6B3E" strokeWidth={2.2} />
          <path d="M 8,36.5 A 27,20 0 0,1 56,36.5" fill="none" stroke="#2A52BE" strokeWidth={2.2} />
          <path d="M 8,38.6 A 27,20 0 0,1 56,38.6" fill="none" stroke="#6B3FA0" strokeWidth={2.1} />
          {/* Red-orange flames at sword hilt */}
          <path
            d="M 21,47 C 21,39 26,38 25,31 C 28,34 30,36 32,30 C 34,36 36,34 39,31 C 38,38 43,39 43,47 Z"
            fill="#D94B26"
          />
          <path
            d="M 25,47 C 25,42 29,40 32,35 C 35,40 39,42 39,47 Z"
            fill="#E5B82E"
          />
          {/* Upright silver Crusader sword */}
          <path d="M 32,12 L 34.8,18 L 34.2,45 H 29.8 L 29.2,18 Z" fill={acc} stroke={INK_FRAME} strokeWidth={0.8} />
          <rect x={23} y={44.5} width={18} height={3.2} rx={1} fill={acc} stroke={INK_FRAME} strokeWidth={0.8} />
          <rect x={30.4} y={47.5} width={3.2} height={6} fill={acc} />
          <circle cx={32} cy={54.5} r={2.4} fill={acc} />
        </g>
      );

    case 'ag_12us_chevron_stars':
      return (
        <g>
          {/* Vertical split: Blue left / Crimson right */}
          <rect x={32} y={4} width={28} height={58} fill={sec} />
          {/* Centered white chevron/bar */}
          <path d="M 10,33 L 32,26 L 54,33 L 54,41 L 32,34 L 10,41 Z" fill={acc} stroke={INK_FRAME} strokeWidth={1} />
          {/* 3 small white 5-point stars */}
          <polygon points={starPolygonPoints(21, 18, 4.5, 1.9)} fill={acc} />
          <polygon points={starPolygonPoints(32, 15, 5, 2.1)} fill={acc} />
          <polygon points={starPolygonPoints(43, 18, 4.5, 1.9)} fill={acc} />
        </g>
      );

    case 'crossed_swords':
      return (
        <g>
          {/* Blue top / Scarlet bottom split */}
          <rect x={6} y={32} width={52} height={32} fill={sec} />
          <line x1={10} y1={32} x2={54} y2={32} stroke={INK_FRAME} strokeWidth={1.2} />
          {renderSword(32, 33, acc, 1.08, -36)}
          {renderSword(32, 33, acc, 1.08, 36)}
        </g>
      );

    case 'chevron_a':
      return (
        <g>
          {/* Crimson inner field chevron under bold gold A */}
          <path d="M 18,49 L 32,16 L 46,49 Z" fill={sec} />
          <path
            d="M 17,50 L 32,14 L 47,50"
            fill="none"
            stroke={acc}
            strokeWidth={5.2}
            strokeLinejoin="miter"
          />
          <line x1={22} y1={38} x2={42} y2={38} stroke={acc} strokeWidth={4.4} />
        </g>
      );

    case 'winged_star':
      return (
        <g>
          {/* Stylized symmetrical gold wings */}
          <path
            d="M 30,30 L 10,22 L 13,28 L 11,32 L 16,35 L 14,38 L 28,37 Z"
            fill={acc}
          />
          <path
            d="M 34,30 L 54,22 L 51,28 L 53,32 L 48,35 L 50,38 L 36,37 Z"
            fill={acc}
          />
          {/* White 5-point USAAF star + crimson center dot */}
          <polygon points={starPolygonPoints(32, 32, 13.5, 5.4)} fill={PAPER_LIGHT} stroke={INK_FRAME} strokeWidth={0.9} />
          <circle cx={32} cy={32} r={4.2} fill={sec} />
        </g>
      );

    case 'balkenkreuz_flag':
      return (
        <g>
          {/* Diagonal split */}
          <polygon points="8,56 56,8 56,56" fill={sec} />
          <line x1={8} y1={56} x2={56} y2={8} stroke={acc} strokeWidth={1.5} />
          {/* Geometric straight-armed Balkenkreuz in top-left (strictly store-safe) */}
          <g transform="translate(21,21)">
            <rect x={-8} y={-3} width={16} height={6} fill={acc} />
            <rect x={-3} y={-8} width={6} height={16} fill={acc} />
            <rect x={-6.4} y={-1.6} width={12.8} height={3.2} fill={INK_FRAME} />
            <rect x={-1.6} y={-6.4} width={3.2} height={12.8} fill={INK_FRAME} />
          </g>
          {renderStencilText(label || 'W', 42, 43, 18, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'crossed_arrows_letter':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.1)}
          {/* Crossed tactical arrows in lower half */}
          <g stroke={sec} strokeWidth={2.2} strokeLinecap="round" fill="none">
            <line x1={21} y1={47} x2={43} y2={35} />
            <polyline points="38,34 43,35 41,40" />
            <line x1={43} y1={47} x2={21} y2={35} />
            <polyline points="26,34 21,35 23,40" />
          </g>
          {renderStencilText(label || 'B', 32, 23, 21, acc)}
        </g>
      );

    case 'wavy_river_letter':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.1)}
          {/* Wavy Rhine/Rhone river bar */}
          <path
            d="M 16,40 Q 21,35 26,40 T 36,40 T 46,40"
            fill="none"
            stroke={sec}
            strokeWidth={2.8}
            strokeLinecap="round"
          />
          <path
            d="M 18,46 Q 23,41 28,46 T 38,46 T 46,46"
            fill="none"
            stroke={sec}
            strokeWidth={2}
            strokeLinecap="round"
          />
          {renderStencilText(label || 'G', 32, 23, 21, acc)}
        </g>
      );

    case 'armor_oval_stencil':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.4)}
          <rect
            x={21}
            y={35}
            width={22}
            height={10}
            rx={5}
            fill="none"
            stroke={sec}
            strokeWidth={2.2}
          />
          {renderStencilText(label || '5 Pz', 32, 26, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'crossed_swords_stencil':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.4)}
          <g opacity={0.9}>
            {renderSword(32, 40, sec, 0.65, -42)}
            {renderSword(32, 40, sec, 0.65, 42)}
          </g>
          {renderStencilText(label || '6 Pz', 32, 25, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    // -----------------------------------------------------------------------
    // B. Allied Corps (14)
    // -----------------------------------------------------------------------
    case 'pentagon_facets':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* 5 radiating white facet lines from center to pentagon vertices */}
          <g stroke={acc} strokeWidth={1.8}>
            <line x1={32} y1={33} x2={32} y2={6} />
            <line x1={32} y1={33} x2={57.7} y2={24.7} />
            <line x1={32} y1={33} x2={47.9} y2={54.8} />
            <line x1={32} y1={33} x2={16.1} y2={54.8} />
            <line x1={32} y1={33} x2={6.3} y2={24.7} />
          </g>
          <circle cx={32} cy={33} r={9.5} fill={spec.bgColor} stroke={acc} strokeWidth={1.8} />
          {renderStencilText(label || 'V', 32, 33.5, 14, acc)}
        </g>
      );

    case 'seven_point_star':
      return (
        <g>
          <circle cx={32} cy={32} r={23} fill="none" stroke={sec} strokeWidth={1.6} />
          <polygon points={starPolygonPoints(32, 32, 20.5, 7.6, 7, -90)} fill={acc} />
        </g>
      );

    case 'arrowhead_numeral':
      return (
        <g>
          {/* Blue upper / White lower split */}
          <rect x={8} y={32} width={48} height={30} fill={sec} />
          {/* Upward gold arrowhead */}
          <path d="M 32,12 L 45,35 L 36,35 L 36,52 L 28,52 L 28,35 L 19,35 Z" fill={acc} stroke={INK_FRAME} strokeWidth={1} />
          {renderStencilText(label || 'XII', 32, 31, 12.5, INK_FRAME)}
        </g>
      );

    case 'tomahawk':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.8)}
          {/* White tomahawk / axe silhouette */}
          <g transform="translate(32,32) rotate(-32)">
            <rect x={-2} y={-17} width={4} height={34} rx={1.2} fill={acc} />
            <path d="M 1,-14 C 9,-15 15,-12 16,-4 C 13,-1 8,-2 1,-4 Z" fill={acc} />
            <path d="M -2,-12 L -7,-10 L -7,-6 L -2,-5 Z" fill={acc} />
          </g>
        </g>
      );

    case 'dragon_head':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 1.8)}
          {/* Geometric swooping airborne dragon head silhouette */}
          <path
            d="M 15,44 C 17,33 21,23 30,17 L 26,13 L 36,15 L 40,12 L 41,18 C 46,20 50,24 51,28 L 41,28 L 46,32 L 36,33 L 48,38 C 43,43 35,44 29,40 L 25,48 Z"
            fill={acc}
          />
          {/* Dragon eye */}
          <circle cx={37} cy={22.5} r={1.8} fill={spec.bgColor} />
        </g>
      );

    case 'hex_ring_numeral':
      return (
        <g>
          <polygon
            points="32,11 50.2,21.5 50.2,42.5 32,53 13.8,42.5 13.8,21.5"
            fill="none"
            stroke={sec}
            strokeWidth={4.2}
          />
          {renderStencilText(label || '6', 32, 32.5, 22, acc)}
        </g>
      );

    case 'vertical_split_numeral':
      return (
        <g>
          <rect x={32} y={4} width={28} height={56} fill={sec} />
          {renderStencilText(label || 'XV', 32, 33, 21, acc, {
            stroke: PAPER_LIGHT,
            strokeWidth: 2.2,
          })}
        </g>
      );

    case 'interlocking_numeral':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 4)}
          {renderStencilText(label || 'IX', 32, 33, 23, acc, {
            stroke: sec,
            strokeWidth: 1.4,
            letterSpacing: '-0.04em',
          })}
        </g>
      );

    case 'caltrop_triangle':
      return (
        <g>
          {/* White inner triangle of the III Corps Phantom caltrop */}
          <polygon points="32,23 43,43 21,43" fill={acc} />
        </g>
      );

    case 'spearhead_stripe':
      return (
        <g>
          <rect x={25} y={8} width={14} height={48} fill={sec} />
          {/* Upward white spearhead */}
          <path d="M 32,12 L 45,35 L 36,33 L 36,51 H 28 V 33 L 19,35 Z" fill={acc} stroke={INK_FRAME} strokeWidth={1} />
        </g>
      );

    case 'wild_boar':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* Leaping XXX Corps wild boar silhouette */}
          <path
            d="M 15,38 L 21,31 C 25,24 34,21 43,23 L 49,21 L 47,26 L 52,29 L 47,33 L 48,36 L 43,34 L 44,44 L 39,44 L 38,37 L 28,37 L 24,45 L 19,44 L 22,38 Z"
            fill={acc}
          />
          {/* White upturned tusk */}
          <path d="M 48,31 Q 52,30 51,26" fill="none" stroke={acc} strokeWidth={1.8} strokeLinecap="round" />
        </g>
      );

    case 'knight_visor':
      return (
        <g>
          {/* White charging knight helmet & pointed visor */}
          <path
            d="M 19,48 L 21,26 C 22,16 30,13 38,15 L 48,25 L 44,33 L 48,40 L 38,48 Z"
            fill={acc}
            stroke={sec}
            strokeWidth={1.2}
          />
          {/* Plume crest */}
          <path d="M 22,18 C 16,14 14,19 19,23" fill={acc} />
          {/* Charcoal visor eye slit & breathing vents */}
          <line x1={32} y1={25} x2={45} y2={26} stroke={sec} strokeWidth={2.4} strokeLinecap="round" />
          <circle cx={38} cy={32} r={1.3} fill={sec} />
          <circle cx={41.5} cy={35} r={1.3} fill={sec} />
          <circle cx={36.5} cy={37} r={1.3} fill={sec} />
        </g>
      );

    case 'maple_leaf_numeral':
      return (
        <g>
          {/* Stylized crisp Canadian maple leaf */}
          <path
            d="M 32,12 L 35,21 L 41,18 L 39,26 L 45,25 L 42,31 L 45,33 L 36,35 L 34,39 H 30 L 28,35 L 19,33 L 22,31 L 19,25 L 25,26 L 23,18 L 29,21 Z"
            fill={acc}
            stroke={INK_FRAME}
            strokeWidth={0.8}
          />
          <rect x={31} y={37} width={2} height={4.5} fill={sec} />
          {renderStencilText(label || 'II', 32, 48, 12.5, PAPER_LIGHT, {
            stroke: INK_FRAME,
            strokeWidth: 1.4,
          })}
        </g>
      );

    case 'tricolor_cross_lorraine':
      return (
        <g>
          {/* French tricolor chief bar (Blue / White / Red) */}
          <rect x={10} y={7} width={15} height={10} fill="#2A52BE" />
          <rect x={25} y={7} width={14} height={10} fill="#F4F1EA" />
          <rect x={39} y={7} width={15} height={10} fill={sec} />
          <line x1={10} y1={17} x2={54} y2={17} stroke={INK_FRAME} strokeWidth={1.3} />
          {renderCrossOfLorraine(32, 22, 52, 7.5, 11.5, 3.6, acc)}
        </g>
      );

    // -----------------------------------------------------------------------
    // C. Axis Corps (12 — Store-Safe Tactical Stencil Shields)
    // -----------------------------------------------------------------------
    case 'infantry_x_wave':
      return (
        <g>
          {/* NATO Infantry X */}
          <g stroke={acc} strokeWidth={2.5} strokeLinecap="round">
            <line x1={21} y1={14} x2={43} y2={28} />
            <line x1={43} y1={14} x2={21} y2={28} />
          </g>
          {/* Coastal wave bar */}
          <path
            d="M 14,35 Q 20,31 26,35 T 38,35 T 50,35"
            fill="none"
            stroke={acc}
            strokeWidth={2.2}
          />
          {renderStencilText(label || '84', 32, 46, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'fort_battlement':
      return (
        <g>
          {/* Crenellated fortification battlement */}
          <path
            d="M 14,26 V 15 H 21 V 20 H 27 V 15 H 37 V 20 H 43 V 15 H 50 V 26 Z"
            fill={acc}
          />
          <rect x={17} y={26} width={30} height={3.5} fill={sec} />
          {renderStencilText(label || 'XV', 32, 42, 16, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'anchor_chevron':
      return (
        <g>
          {/* Coastal garrison anchor */}
          <g stroke={acc} strokeWidth={2.2} fill="none" strokeLinecap="round">
            <circle cx={32} cy={14} r={2.4} />
            <line x1={32} y1={16.4} x2={32} y2={29} />
            <line x1={26} y1={20} x2={38} y2={20} />
            <path d="M 23,25 C 25,30 39,30 41,25" />
          </g>
          <polyline points="17,37 32,31 47,37" fill="none" stroke={acc} strokeWidth={2.2} />
          {renderStencilText(label || '25', 32, 46, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'vertical_pike':
      return (
        <g>
          <path d="M 32,11 L 36.5,21 L 33.8,21 L 33.8,37 H 30.2 V 21 L 27.5,21 Z" fill={acc} />
          <line x1={25} y1={24} x2={39} y2={24} stroke={acc} strokeWidth={2.2} />
          {renderStencilText(label || '89', 32, 46, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'key_armor_oval':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {renderKeyIcon(24, 24, acc, 0.78, 0)}
          <rect x={32} y={19} width={15} height={8.5} rx={4.2} fill="none" stroke={acc} strokeWidth={2} />
          {renderStencilText(label || 'I', 32, 43, 15, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'panzer_chevron':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          <polyline
            points="17,18 32,31 47,18"
            fill="none"
            stroke={sec}
            strokeWidth={4.2}
            strokeLinejoin="miter"
          />
          {renderStencilText(label || '47', 32, 43, 15, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'swords_armor_oval':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {renderSword(32, 22, acc, 0.58, -42)}
          {renderSword(32, 22, acc, 0.58, 42)}
          <rect x={23} y={30} width={18} height={8} rx={4} fill="none" stroke={sec} strokeWidth={1.9} />
          {renderStencilText(label || 'II', 32, 45.5, 13.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'sun_chevron':
      return (
        <g>
          {/* Rising southern sun with clean geometric rays */}
          <path d="M 22,29 A 10,10 0 0,1 42,29 Z" fill={acc} />
          <g stroke={acc} strokeWidth={2} strokeLinecap="round">
            <line x1={32} y1={12} x2={32} y2={16} />
            <line x1={21} y1={16} x2={24} y2={19} />
            <line x1={43} y1={16} x2={40} y2={19} />
            <line x1={16} y1={24} x2={19.5} y2={25.5} />
            <line x1={48} y1={24} x2={44.5} y2={25.5} />
          </g>
          <polyline points="17,36 32,31 47,36" fill="none" stroke={acc} strokeWidth={2.2} />
          {renderStencilText(label || '62', 32, 46, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'stylized_wings':
      return (
        <g>
          {/* Store-safe geometric gull wings */}
          <path
            d="M 11,26 L 28,22 L 32,27 L 36,22 L 53,26 L 47,31 L 36,29 L 32,33 L 28,29 L 17,31 Z"
            fill={acc}
          />
          {renderStencilText(label || 'IV', 32, 44, 15, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'diving_wing_chute':
      return (
        <g>
          {/* Gold parachute canopy + shrouds + diving wing */}
          <path d="M 17,24 A 15,12 0 0,1 47,24 Z" fill={acc} />
          <g stroke={acc} strokeWidth={1.6}>
            <line x1={19} y1={24} x2={32} y2={35} />
            <line x1={27} y1={24} x2={32} y2={35} />
            <line x1={37} y1={24} x2={32} y2={35} />
            <line x1={45} y1={24} x2={32} y2={35} />
          </g>
          {renderStencilText(label || '1 FJ', 32, 45, 11.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'westwall_zigzag':
      return (
        <g>
          {/* Red-brown dragon's-teeth Westwall zigzag */}
          <polyline
            points="12,30 19,20 26,30 32,20 38,30 45,20 52,30"
            fill="none"
            stroke={sec}
            strokeWidth={4}
            strokeLinejoin="miter"
          />
          <polyline
            points="12,30 19,20 26,30 32,20 38,30 45,20 52,30"
            fill="none"
            stroke={acc}
            strokeWidth={1.2}
          />
          {renderStencilText(label || '81', 32, 44, 15, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'panzer_diamond':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          <polygon points="32,14 44,26 32,38 20,26" fill={sec} />
          {renderStencilText(label || '58', 32, 44.5, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    // -----------------------------------------------------------------------
    // D. US Divisions (20 entries / 17 motifs)
    // -----------------------------------------------------------------------
    case 'big_red_one':
      return (
        <g>
          {/* Iconic 1st Infantry Division bold crimson block-serif "1" */}
          <path
            d="M 27,16 H 35.5 V 44 H 40 V 49.5 H 24 V 44 H 28.5 V 22.5 L 24,25 V 19.5 Z"
            fill={acc}
            stroke={INK_FRAME}
            strokeWidth={1.1}
            strokeLinejoin="miter"
          />
        </g>
      );

    case 'three_diag_stripes':
      return (
        <g stroke={acc} strokeWidth={5.2}>
          {/* Three white diagonal stripes (Rock of the Marne) */}
          <line x1={6} y1={34} x2={34} y2={6} />
          <line x1={6} y1={58} x2={58} y2={6} />
          <line x1={30} y1={58} x2={58} y2={30} />
        </g>
      );

    case 'four_ivy_leaves':
      return (
        <g>
          {/* 4 green ivy leaves radiating from center on olive diamond */}
          {[0, 90, 180, 270].map((angle) => (
            <g key={angle} transform={`translate(32,32) rotate(${angle})`}>
              <path
                d="M 0,-2 C -5,-7 -8,-13 0,-20 C 8,-13 5,-7 0,-2 Z"
                fill="#1E6B34"
                stroke="#D9E2C4"
                strokeWidth={1.1}
              />
              <line x1={0} y1={-3} x2={0} y2={-16} stroke="#A8C686" strokeWidth={1} />
            </g>
          ))}
          <circle cx={32} cy={32} r={2.2} fill="#D9E2C4" />
        </g>
      );

    case 'octofoil':
      return (
        <g>
          {/* 9th Infantry Division: 4 upper crimson petals & 4 lower navy petals + white center */}
          {[-67.5, -22.5, 22.5, 67.5, 112.5, 157.5, 202.5, 247.5].map((deg) => {
            const isUpper = deg < 90;
            const fill = isUpper ? acc : sec;
            return (
              <ellipse
                key={deg}
                cx={32}
                cy={19}
                rx={4.1}
                ry={9.4}
                fill={fill}
                stroke={INK_FRAME}
                strokeWidth={0.7}
                transform={`rotate(${deg} 32 32)`}
              />
            );
          })}
          <circle cx={32} cy={32} r={4.5} fill={PAPER_LIGHT} stroke={INK_FRAME} strokeWidth={0.9} />
        </g>
      );

    case 'monogram':
      return (
        <g>
          {/* 26th Infantry Division interlocking dark-blue "YD" monogram */}
          {renderStencilText(label || 'YD', 32, 33, 22, acc, {
            stroke: '#D9E2C4',
            strokeWidth: 1.5,
            letterSpacing: '-0.04em',
          })}
        </g>
      );

    case 'taegeuk':
      return (
        <g>
          {/* 29th Infantry Division Blue & Gray interlocking taegeuk / yin-yang */}
          <path
            d="M 32,6 A 26,26 0 0,1 32,58 A 13,13 0 0,1 32,32 A 13,13 0 0,0 32,6 Z"
            fill={sec}
          />
          <path
            d="M 32,6 A 13,13 0 0,1 32,32 A 13,13 0 0,0 32,58"
            fill="none"
            stroke={INK_FRAME}
            strokeWidth={1.3}
          />
        </g>
      );

    case 'old_hickory':
      return (
        <g>
          {/* 30th Infantry Division navy O enclosing vertical H and three X's */}
          <ellipse cx={32} cy={32} rx={15} ry={22} fill="none" stroke={acc} strokeWidth={4.5} />
          <g stroke={acc} strokeWidth={3.2} strokeLinecap="square">
            <line x1={26} y1={17} x2={26} y2={47} />
            <line x1={38} y1={17} x2={38} y2={47} />
            <line x1={26} y1={32} x2={38} y2={32} />
          </g>
          {renderStencilText('XXX', 32, 23.5, 7, PAPER_LIGHT, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'santa_fe_cross':
      return (
        <g>
          <circle cx={32} cy={32} r={20} fill="none" stroke={sec} strokeWidth={3.5} />
          <circle cx={32} cy={32} r={16.5} fill="none" stroke={acc} strokeWidth={2.4} />
          {/* Flared Santa Fe wagon-wheel cross */}
          <path
            d="M 28,15 H 36 L 34,29 L 49,28 V 36 L 34,35 L 36,49 H 28 L 30,35 L 15,36 V 28 L 30,29 Z"
            fill={acc}
          />
        </g>
      );

    case 'texas_t':
      return (
        <g>
          {/* Bold khaki-green Texas "T" with subtle light keyline for crisp contrast */}
          <path
            d="M 19,17 H 45 V 24.5 H 35.8 V 45.5 H 28.2 V 24.5 H 19 Z"
            fill={acc}
            stroke="#E3DEC9"
            strokeWidth={1.4}
            strokeLinejoin="miter"
          />
        </g>
      );

    case 'thunderbird':
      return (
        <g>
          {/* 45th Infantry Division geometric gold Thunderbird */}
          <path
            d="M 32,14 L 36,14 L 38,18 L 35,20 L 35,23 L 49,23 L 49,27 L 45,27 L 45,31 L 41,31 L 41,35 L 35,35 L 35,40 L 40,46 L 35,46 L 32,42 L 29,46 L 24,46 L 29,40 L 29,35 L 23,35 L 23,31 L 19,31 L 19,27 L 15,27 L 15,23 L 29,23 L 29,18 Z"
            fill={acc}
            stroke={INK_FRAME}
            strokeWidth={0.8}
          />
        </g>
      );

    case 'cross_lorraine':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.6)}
          {renderCrossOfLorraine(32, 16, 49, 8, 12, 4, acc)}
        </g>
      );

    case 'three_peaks':
      return (
        <g>
          {/* White Blue Ridge horizon band */}
          <rect x={10} y={37} width={44} height={6} fill={sec} />
          {/* Three blue mountain peaks */}
          <polygon points="12,37 21,21 30,37" fill={acc} stroke={PAPER_LIGHT} strokeWidth={0.8} />
          <polygon points="22,37 32,16 42,37" fill={acc} stroke={PAPER_LIGHT} strokeWidth={0.8} />
          <polygon points="34,37 43,21 52,37" fill={acc} stroke={PAPER_LIGHT} strokeWidth={0.8} />
        </g>
      );

    case 'golden_acorn':
      return (
        <g>
          {/* Golden Acorn stem + cross-hatched cup + plump nut */}
          <path d="M 32,12 C 33,15 34,17 32,19" fill="none" stroke={acc} strokeWidth={2.6} strokeLinecap="round" />
          <path d="M 19,26 C 19,19 45,19 45,26 Z" fill={acc} stroke={INK_FRAME} strokeWidth={1.1} />
          <path
            d="M 21,27 H 43 C 43,40 37,48 32,51 C 27,48 21,40 21,27 Z"
            fill={acc}
            stroke={INK_FRAME}
            strokeWidth={1.1}
          />
          <line x1={23} y1={23} x2={41} y2={23} stroke={INK_FRAME} strokeWidth={0.9} />
        </g>
      );

    case 'us_armored_triangle':
      return (
        <g>
          {/* Three-color US Armored triangle: Top Yellow (bg), Bottom-Left Blue (sec), Bottom-Right Red (acc) */}
          <rect x={4} y={34} width={28} height={24} fill={sec} />
          <rect x={32} y={34} width={28} height={24} fill={acc} />
          <line x1={14} y1={34} x2={50} y2={34} stroke={INK_FRAME} strokeWidth={1.3} />
          <line x1={32} y1={34} x2={32} y2={56} stroke={INK_FRAME} strokeWidth={1.3} />
          {/* Black tank tread, gun tube & lightning bolt */}
          <rect x={19} y={37} width={26} height={11} rx={5.5} fill="none" stroke={INK_FRAME} strokeWidth={2.6} />
          <circle cx={24.5} cy={42.5} r={2} fill={INK_FRAME} />
          <circle cx={32} cy={42.5} r={2} fill={INK_FRAME} />
          <circle cx={39.5} cy={42.5} r={2} fill={INK_FRAME} />
          <line x1={21} y1={48} x2={43} y2={33} stroke={INK_FRAME} strokeWidth={2.4} strokeLinecap="round" />
          <polyline
            points="36,33 30,41 34.5,41 28,50"
            fill="none"
            stroke="#E5B82E"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {/* Division numeral at apex */}
          {renderStencilText(label, 32, 24.5, 13.5, INK_FRAME)}
        </g>
      );

    case 'golden_talon':
      return (
        <g>
          {/* 17th Airborne golden eagle talon gripping downward */}
          <path
            d="M 28,13 H 36 L 37,26 L 47,34 C 49,39 46,45 41,47 L 42,40 L 36,35 L 35,49 L 31,45 L 30,34 L 22,40 L 23,47 C 18,45 15,39 17,34 L 27,26 Z"
            fill={acc}
            stroke={INK_FRAME}
            strokeWidth={0.8}
          />
        </g>
      );

    case 'aa_disc':
      return (
        <g>
          <circle cx={32} cy={32} r={19.5} fill={sec} stroke={acc} strokeWidth={2} />
          {renderStencilText(label || 'AA', 32, 33, 21, acc)}
        </g>
      );

    case 'screaming_eagle':
      return (
        <g>
          {/* 101st Airborne white bald eagle head silhouette, gold beak, red eye */}
          <path
            d="M 46,49 C 48,37 46,21 35,16 C 28,13 21,16 18,22 L 26,24 L 22,28 L 28,31 L 24,36 L 30,39 L 25,45 L 34,47 L 39,51 Z"
            fill={acc}
          />
          {/* Open hooked gold beak */}
          <path d="M 19,21 L 12,24 L 18,26 L 13,29 L 22,29 Z" fill={sec} />
          {/* Fierce red eye */}
          <circle cx={27} cy={22.5} r={2} fill="#B22222" />
        </g>
      );

    // -----------------------------------------------------------------------
    // E. British, Canadian & Free French Divisions (12 entries / 11 motifs)
    // -----------------------------------------------------------------------
    case 'triforce_triangles':
      return (
        <g fill={acc}>
          {/* 3rd British Infantry Division: 3 crimson inverted triangles inside black inverted triangle */}
          <polygon points="14,13 31,13 22.5,29" />
          <polygon points="33,13 50,13 41.5,29" />
          <polygon points="23.5,31 40.5,31 32,48" />
        </g>
      );

    case 'twin_t':
      return (
        <g fill={acc}>
          {/* 50th Northumbrian twin bold crimson T's (Tyne & Tees) */}
          <path d="M 13,17 H 30 V 24 H 24.5 V 47 H 18.5 V 24 H 13 Z" />
          <path d="M 34,17 H 51 V 24 H 45.5 V 47 H 39.5 V 24 H 34 Z" />
        </g>
      );

    case 'ring_monogram':
      return (
        <g>
          <circle cx={32} cy={32} r={21} fill="none" stroke={acc} strokeWidth={3.8} />
          {renderStencilText(label || 'HD', 32, 33, 21, acc, {
            stroke: PAPER_LIGHT,
            strokeWidth: 0.9,
          })}
        </g>
      );

    case 'pegasus':
      return (
        <g>
          {/* 6th British Airborne sky-blue rearing Pegasus */}
          <path
            d="M 17,46 L 23,36 L 16,32 L 24,30 C 26,23 30,17 37,15 L 39,19 L 44,21 L 39,24 L 37,28 L 49,17 L 47,26 L 51,26 L 42,33 L 45,45 L 40,46 L 37,38 L 28,39 L 22,47 Z"
            fill={acc}
          />
        </g>
      );

    case 'desert_rat':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* 7th Armoured Division scarlet Desert Rat (jerboa) silhouette */}
          <path
            d="M 20,44 C 24,44 28,40 28,34 C 28,28 33,24 39,24 L 42,18 L 44,24 L 48,27 L 43,31 L 41,37 L 46,44 H 40 L 36,39 L 30,44 Z"
            fill={acc}
          />
          {/* Long curving jerboa tail */}
          <path
            d="M 28,37 C 19,37 14,31 18,24 C 20,21 24,21 23,24"
            fill="none"
            stroke={acc}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </g>
      );

    case 'charging_bull':
      return (
        <g>
          {/* 11th Armoured Division charging black bull with red horns & hooves */}
          <path
            d="M 15,32 L 21,26 C 27,23 38,24 45,27 L 49,33 L 45,35 L 46,44 L 41,44 L 40,37 L 28,37 L 24,44 L 19,44 L 22,36 L 17,35 Z"
            fill={acc}
          />
          {/* Crimson horns, eye & hooves */}
          <path d="M 18,27 C 13,24 13,19 18,18" fill="none" stroke={sec} strokeWidth={2.5} strokeLinecap="round" />
          <rect x={19} y={42.5} width={5} height={2.5} fill={sec} />
          <rect x={41} y={42.5} width={5} height={2.5} fill={sec} />
          <circle cx={20.5} cy={30} r={1.3} fill={sec} />
        </g>
      );

    case 'ca_patch':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2)}
          {renderStencilText(label, 32, 32.5, 19, acc)}
        </g>
      );

    case 'ca_armor_patch':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2)}
          <rect x={14} y={24} width={22} height={16} rx={8} fill="none" stroke={acc} strokeWidth={2.5} />
          {renderStencilText(label || '4', 44.5, 32.5, 17, acc)}
        </g>
      );

    case 'cross_lorraine_star':
      return (
        <g>
          {renderCrossOfLorraine(32, 18, 52, 8, 12.5, 3.8, acc)}
          <polygon points={starPolygonPoints(32, 13, 5.2, 2.2)} fill={sec} />
        </g>
      );

    case 'france_cross_lorraine':
      return (
        <g>
          {/* Gold hexagonal silhouette of France */}
          <polygon
            points="31,13 46,19 48,34 42,48 25,49 16,37 19,23"
            fill={sec}
            stroke={INK_FRAME}
            strokeWidth={0.9}
          />
          {/* Bold crimson Cross of Lorraine (2e DB Leclerc) */}
          {renderCrossOfLorraine(32, 17, 47, 7, 10.5, 3.8, acc)}
        </g>
      );

    case 'crescent_star':
      return (
        <g>
          {/* Red / Green vertical split */}
          <rect x={32} y={5} width={28} height={56} fill={sec} />
          {/* Gold crescent moon & 5-point star */}
          <path
            d="M 35,20 A 13,13 0 1,0 35,44 A 9.5,9.5 0 1,1 35,20 Z"
            fill={acc}
          />
          <polygon points={starPolygonPoints(39, 32, 6, 2.5)} fill={acc} />
        </g>
      );

    // -----------------------------------------------------------------------
    // F. Axis Divisions & Templates (26 — Store-Safe Truppenkennzeichen)
    // -----------------------------------------------------------------------
    case 'crossed_keys':
      return (
        <g>
          {/* 352nd Infantry Division crossed medieval keys */}
          {renderKeyIcon(32, 32, acc, 1.05, -38)}
          {renderKeyIcon(32, 32, acc, 1.05, 38)}
        </g>
      );

    case 'coastal_bunker':
      return (
        <g>
          {/* Atlantic Wall concrete casemate bunker */}
          <path d="M 15,31 L 20,18 H 44 L 49,31 Z" fill={acc} />
          <rect x={25} y={22} width={14} height={4} fill={sec} />
          {renderStencilText(label || '716', 32, 44, 13, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'glider_wing':
      return (
        <g>
          {/* 91st Air Landing downward glider wing */}
          <path d="M 14,19 L 32,29 L 50,19 L 47,25 L 32,35 L 17,25 Z" fill={acc} />
          <line x1={32} y1={16} x2={32} y2={34} stroke={acc} strokeWidth={2.5} />
          {renderStencilText(label || '91', 32, 45, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'twin_chevrons':
      return (
        <g>
          <polyline points="17,25 32,14 47,25" fill="none" stroke={acc} strokeWidth={3.2} />
          <polyline points="17,33 32,22 47,33" fill="none" stroke={acc} strokeWidth={3.2} />
          {renderStencilText(label || '47', 32, 45, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'pine_arrowhead':
      return (
        <g>
          <polygon points="32,12 43,24 21,24" fill={acc} />
          <polygon points="32,20 45,32 19,32" fill={acc} />
          <rect x={30.5} y={31} width={3} height={5} fill={acc} />
          {renderStencilText(label || '331', 32, 45, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'diagonal_bar':
      return (
        <g>
          <line x1={12} y1={42} x2={52} y2={14} stroke={acc} strokeWidth={5} />
          {renderStencilText(label || '344', 36, 44, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'coastal_anchor':
      return (
        <g>
          <g stroke={acc} strokeWidth={2.5} fill="none" strokeLinecap="round">
            <circle cx={32} cy={15} r={2.8} />
            <line x1={32} y1={18} x2={32} y2={33} />
            <line x1={25} y1={22} x2={39} y2={22} />
            <path d="M 22,28 C 24,35 40,35 42,28" />
          </g>
          {renderStencilText(label || '265', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'fortress_tower':
      return (
        <g>
          <path d="M 23,34 V 15 H 27 V 19 H 30 V 15 H 34 V 19 H 37 V 15 H 41 V 34 Z" fill={acc} />
          <rect x={29.5} y={24} width={5} height={10} fill={sec} />
          {renderStencilText(label || '266', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'brittany_diamond':
      return (
        <g>
          <polygon points="32,13 44,24 32,35 20,24" fill="none" stroke={acc} strokeWidth={2.6} />
          <line x1={32} y1={15} x2={32} y2={33} stroke={acc} strokeWidth={2.2} />
          <line x1={22} y1={24} x2={42} y2={24} stroke={acc} strokeWidth={2.2} />
          {renderStencilText(label || '343', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'windmill_cross':
      return (
        <g>
          {/* Dutch windmill diagonal X-sails (purely symmetrical X lattice, never hooked) */}
          <g stroke={acc} strokeWidth={2.8} strokeLinecap="butt">
            <line x1={21} y1={15} x2={43} y2={35} />
            <line x1={43} y1={15} x2={21} y2={35} />
          </g>
          <polygon points="21,15 26,15 24,20" fill={acc} />
          <polygon points="43,15 43,20 38,18" fill={acc} />
          <polygon points="43,35 38,35 40,30" fill={acc} />
          <polygon points="21,35 21,30 26,32" fill={acc} />
          <circle cx={32} cy={25} r={3} fill={sec} stroke={acc} strokeWidth={1.6} />
          {renderStencilText(label || '712', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'wavy_polder':
      return (
        <g>
          <path d="M 15,21 Q 21,16 27,21 T 39,21 T 49,21" fill="none" stroke={acc} strokeWidth={2.8} />
          <path d="M 15,30 Q 21,25 27,30 T 39,30 T 49,30" fill="none" stroke={acc} strokeWidth={2.8} />
          {renderStencilText(label || '70', 32, 45, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'vertical_lance':
      return (
        <g>
          <line x1={32} y1={13} x2={32} y2={36} stroke={acc} strokeWidth={2.8} />
          <polygon points="32,11 36,19 28,19" fill={acc} />
          <polygon points="32,19 44,23 32,27" fill={acc} />
          {renderStencilText(label || '242', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'double_diamond':
      return (
        <g>
          <polygon points="24,15 31,24 24,33 17,24" fill="none" stroke={acc} strokeWidth={2.5} />
          <polygon points="40,15 47,24 40,33 33,24" fill="none" stroke={acc} strokeWidth={2.5} />
          {renderStencilText(label || '244', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'mountain_chevron':
      return (
        <g>
          <polyline points="14,33 25,18 32,27 39,18 50,33" fill="none" stroke={acc} strokeWidth={3} strokeLinejoin="miter" />
          {renderStencilText(label || '159', 32, 45.5, 12.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'trident':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* 2nd Panzer Division upright gold trident */}
          <g stroke={acc} strokeWidth={3} strokeLinecap="round" fill="none">
            <line x1={32} y1={17} x2={32} y2={48} />
            <path d="M 22,20 V 30 C 22,34 42,34 42,30 V 20" />
          </g>
          <polygon points="32,14 35,20 29,20" fill={acc} />
          <polygon points="22,16 24.8,21.5 19.2,21.5" fill={acc} />
          <polygon points="42,16 44.8,21.5 39.2,21.5" fill={acc} />
        </g>
      );

    case 'ghost_sword':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* 11th Panzer "Gespensterdivision" hooded phantom + sword */}
          <path
            d="M 23,44 L 25,25 C 26,18 35,18 36,25 L 38,44 L 34,41 L 30.5,44 L 27,41 Z"
            fill={acc}
          />
          <circle cx={29} cy={25} r={1.3} fill={spec.bgColor} />
          <circle cx={33} cy={25} r={1.3} fill={spec.bgColor} />
          {renderSword(43, 33, acc, 0.72, 12)}
        </g>
      );

    case 'greyhound':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* 116th Panzer "Windhund" leaping greyhound silhouette */}
          <path
            d="M 16,35 L 23,31 C 28,28 36,27 42,27 L 46,23 L 50,25 L 45,29 L 47,36 L 44,37 L 41,32 L 30,33 L 22,40 L 19,38 L 24,33 L 16,36 Z"
            fill={acc}
          />
        </g>
      );

    case 'gothic_l':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.2)}
          {/* Panzer Lehr stylized Gothic "L" */}
          <path
            d="M 24,18 H 33 L 30,22 V 40 H 41 L 39,45 H 22 L 25,40 V 22 Z"
            fill={acc}
          />
        </g>
      );

    case 'upright_key':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.3)}
          {/* Store-safe Dietrich key emblem */}
          {renderKeyIcon(32, 31, acc, 1.35, 0)}
        </g>
      );

    case 'bar_chevron_tactical':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.3)}
          {/* Store-safe geometric horizontal bar + chevron */}
          <line x1={19} y1={20} x2={45} y2={20} stroke={acc} strokeWidth={3.5} />
          <polyline points="20,31 32,23 44,31" fill="none" stroke={acc} strokeWidth={3} />
          {renderStencilText(label || '2', 32, 43.5, 15, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'sword_piercing_h':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.3)}
          {renderStencilText(label || 'H', 32, 32, 24, sec)}
          {renderSword(32, 31, acc, 1.0, 0)}
        </g>
      );

    case 'oak_leaf_f':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.3)}
          {/* Stylized silver oak leaf on left + F on right */}
          <path
            d="M 24,44 V 39 C 19,37 18,32 22,30 C 18,27 19,22 23,21 C 23,16 28,16 29,21 C 32,23 32,28 29,30 C 32,33 31,37 26,39 V 44 Z"
            fill={sec}
          />
          {renderStencilText(label || 'F', 41, 31, 20, acc)}
        </g>
      );

    case 'crossed_key_lance':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.3)}
          {renderKeyIcon(32, 24, acc, 0.78, -40)}
          <g transform="translate(32,24) rotate(40)">
            <line x1={0} y1={-12} x2={0} y2={12} stroke={acc} strokeWidth={2.4} />
            <polygon points="0,-15 3.5,-8 -3.5,-8" fill={acc} />
          </g>
          {renderStencilText(label || '12', 32, 44, 14, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'iron_gauntlet':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.3)}
          {/* Geometric armored iron gauntlet / fist */}
          <rect x={23} y={17} width={18} height={15} rx={3} fill={acc} />
          <line x1={27.5} y1={17} x2={27.5} y2={25} stroke={spec.bgColor} strokeWidth={1.4} />
          <line x1={32} y1={17} x2={32} y2={25} stroke={spec.bgColor} strokeWidth={1.4} />
          <line x1={36.5} y1={17} x2={36.5} y2={25} stroke={spec.bgColor} strokeWidth={1.4} />
          <rect x={21} y={24} width={6} height={7} rx={2} fill={acc} stroke={spec.bgColor} strokeWidth={1} />
          <path d="M 24,33 H 40 L 42,46 H 22 Z" fill={acc} />
          <line x1={23} y1={38} x2={41} y2={38} stroke={spec.bgColor} strokeWidth={1.5} />
        </g>
      );

    case 'grenade_chevron':
      return (
        <g>
          {renderInnerTrim(spec.shape, sec, 2.8)}
          {/* White flaming grenade + chevron + VG */}
          <circle cx={32} cy={26} r={6} fill={acc} />
          <path d="M 32,14 L 35,19 H 29 Z" fill={acc} />
          <polyline points="18,36 32,31 46,36" fill="none" stroke={acc} strokeWidth={2.2} />
          {renderStencilText(label || 'VG', 32, 46, 13, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    case 'diving_falcon':
      return (
        <g>
          {/* Gold diving falcon wings silhouette */}
          <path
            d="M 14,22 L 29,26 L 32,17 L 35,26 L 50,22 L 42,32 L 35,30 L 32,37 L 29,30 L 22,32 Z"
            fill={acc}
          />
          {renderStencilText(label || 'FJ', 32, 46, 13.5, acc, { fontFamily: FONT_STENCIL })}
        </g>
      );

    default:
      return label ? renderStencilText(label, 32, 33, 18, acc) : null;
  }
}

/**
 * Renders a crisp procedural 64x64 SVG unit insignia from INSIGNIA_CATALOG with Option C charcoal framing.
 * Falls back cleanly to a Fog-of-War matte charcoal `?` shield for unknown insignia IDs.
 */
export function UnitInsignia({
  insigniaId,
  size = 32,
  className,
  title,
}: UnitInsigniaProps) {
  const reactId = useId();
  const clipId = `insig-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const spec = getInsigniaSpec(insigniaId);
  const accessibleLabel = title ?? spec?.id ?? insigniaId;

  if (spec === undefined) {
    // Doc 04 Sec 1 Fog of War placeholder: matte charcoal #2E3236 with generic `?`
    return (
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className={className}
        role="img"
        aria-label={accessibleLabel}
        data-insignia-id={insigniaId}
        data-insignia-fallback="true"
      >
        <title>{accessibleLabel}</title>
        <path
          d="M 10,7 H 54 V 31 C 54,46 43,55 32,60 C 21,55 10,46 10,31 Z"
          fill="#2E3236"
          stroke={INK_FRAME}
          strokeWidth={2.4}
          strokeLinejoin="round"
        />
        {renderStencilText('?', 32, 33, 28, '#EAECEE', { fontFamily: FONT_STENCIL })}
      </svg>
    );
  }

  const shapePath = getShapePath(spec.shape, spec.motifKey);
  const hasTopTab = spec.topTabText !== undefined && spec.topTabText.length > 0;
  const hasBottomTab = spec.bottomTabText !== undefined && spec.bottomTabText.length > 0;

  let bodyTransform: string | undefined;
  if (hasTopTab && !hasBottomTab) {
    bodyTransform = 'translate(32 39) scale(0.79) translate(-32 -32)';
  } else if (hasBottomTab && !hasTopTab) {
    bodyTransform = 'translate(32 26.5) scale(0.83) translate(-32 -32)';
  } else if (hasTopTab && hasBottomTab) {
    bodyTransform = 'translate(32 32) scale(0.72) translate(-32 -32)';
  }

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={accessibleLabel}
      data-insignia-id={spec.id}
      data-insignia-shape={spec.shape}
      data-insignia-motif={spec.motifKey}
    >
      <title>{accessibleLabel}</title>
      <defs>
        <clipPath id={clipId}>
          <path d={shapePath} />
        </clipPath>
      </defs>

      {hasTopTab && (
        <g>
          <path
            d="M 9,10 Q 32,3 55,10 L 52,18 Q 32,13 12,18 Z"
            fill="#1A1A1A"
            stroke={INK_FRAME}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          {renderStencilText(spec.topTabText ?? '', 32, 12.1, 5.8, PAPER_LIGHT, {
            letterSpacing: '0.06em',
          })}
        </g>
      )}

      <g transform={bodyTransform}>
        <g clipPath={`url(#${clipId})`}>
          <path d={shapePath} fill={spec.bgColor} />
          {renderMotif(spec)}
        </g>
        <path
          d={shapePath}
          fill="none"
          stroke={INK_FRAME}
          strokeWidth={2.4}
          strokeLinejoin="round"
        />
      </g>

      {hasBottomTab && (
        <g>
          <rect
            x={8}
            y={49}
            width={48}
            height={11.5}
            rx={1.5}
            fill="#1A1A1A"
            stroke={INK_FRAME}
            strokeWidth={1.6}
          />
          {renderStencilText(spec.bottomTabText ?? '', 32, 54.8, 6.2, '#E5B82E', {
            letterSpacing: '0.07em',
          })}
        </g>
      )}
    </svg>
  );
}

/**
 * 5-Star General of the Army pentagonal star ring brand mark (viewBox="0 0 64 64"),
 * matching Option C editorial paper/charcoal ink tokens.
 */
export function FiveStarRing({ className }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="5-Star General of the Army Ring"
    >
      <g
        fill="var(--bg-card, #FAF7F0)"
        stroke="var(--ink-primary, #1F2326)"
        strokeWidth="2.1"
        strokeLinejoin="round"
      >
        <polygon points="32.0,5.1 34.4,12.6 42.3,12.6 35.9,17.2 38.4,24.6 32.0,20.0 25.6,24.6 28.1,17.2 21.7,12.6 29.6,12.6" />
        <polygon points="58.9,24.6 52.6,29.3 55.0,36.7 48.6,32.1 42.3,36.7 44.7,29.3 38.4,24.6 46.2,24.7 48.6,17.2 51.1,24.7" />
        <polygon points="48.6,56.3 42.3,51.7 35.9,56.3 38.4,48.8 32.0,44.2 39.9,44.2 42.3,36.7 44.7,44.2 52.6,44.2 46.2,48.8" />
        <polygon points="15.4,56.3 17.8,48.8 11.4,44.2 19.3,44.2 21.7,36.7 24.1,44.2 32.0,44.2 25.6,48.8 28.1,56.3 21.7,51.7" />
        <polygon points="5.1,24.7 12.9,24.7 15.4,17.2 17.8,24.7 25.6,24.6 19.3,29.3 21.7,36.7 15.4,32.1 9.0,36.7 11.4,29.3" />
      </g>
    </svg>
  );
}

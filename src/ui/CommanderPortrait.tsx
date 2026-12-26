// Reusable Option C editorial framed commander portrait component.
// Loads pre-cropped 256x256 square JPEGs from public/portraits/<portraitId>.jpg
// with an ink-bordered monogram fallback if an image fails to load.

import { useState } from 'react';
import type { CommanderPortraitId } from '../engine/types.ts';

export interface CommanderPortraitProps {
  readonly portraitId: CommanderPortraitId;
  readonly alt?: string;
  readonly size?: number;
  readonly className?: string;
  readonly monochrome?: boolean;
}

interface PortraitMeta {
  readonly label: string;
  readonly monogram: string;
}

const PORTRAIT_META: Readonly<Record<CommanderPortraitId, PortraitMeta>> = {
  eisenhower: { label: 'Dwight D. Eisenhower', monogram: 'DE' },
  bradley: { label: 'Omar Bradley', monogram: 'OB' },
  patton: { label: 'George S. Patton', monogram: 'GP' },
  montgomery: { label: 'Bernard Montgomery', monogram: 'BM' },
  marshall: { label: 'George C. Marshall', monogram: 'GM' },
  bedell_smith: { label: 'Walter Bedell Smith', monogram: 'BS' },
  devers: { label: 'Jacob Devers', monogram: 'JD' },
  harris: { label: 'Arthur Harris', monogram: 'AH' },
  spaatz: { label: 'Carl Spaatz', monogram: 'CS' },
  de_gaulle: { label: 'Charles de Gaulle', monogram: 'DG' },
  jch_lee: { label: 'John C. H. Lee', monogram: 'JL' },
  k_strong: { label: 'Kenneth Strong', monogram: 'KS' },
  h_bull: { label: 'Harold Bull', monogram: 'HB' },
  ramsay: { label: 'Adm. Bertram Ramsay', monogram: 'BR' },
  tedder: { label: 'Arthur Tedder', monogram: 'AT' },
  gerow: { label: 'Leonard Gerow', monogram: 'LG' },
  collins: { label: 'J. Lawton Collins', monogram: 'JC' },
  horrocks: { label: 'Brian Horrocks', monogram: 'BH' },
  hodges: { label: 'Courtney Hodges', monogram: 'CH' },
  dempsey: { label: 'Miles Dempsey', monogram: 'MD' },
  crerar: { label: 'Harry Crerar', monogram: 'HC' },
  simpson: { label: 'William Simpson', monogram: 'WS' },
  patch: { label: 'Alexander Patch', monogram: 'AP' },
  de_lattre: { label: 'Jean de Lattre', monogram: 'DL' },
  leigh_mallory: { label: 'Trafford Leigh-Mallory', monogram: 'LM' },
  grasett: { label: 'A. E. Grasett', monogram: 'AG' },
  brereton: { label: 'Lewis Brereton', monogram: 'LB' },
  doolittle: { label: 'James Doolittle', monogram: 'JD' },
  vandenberg: { label: 'Hoyt Vandenberg', monogram: 'HV' },
  coningham: { label: 'Arthur Coningham', monogram: 'AC' },
  von_rundstedt: { label: 'Gerd von Rundstedt', monogram: 'VR' },
  model: { label: 'Walter Model', monogram: 'WM' },
  ob_west_hq: { label: 'OB West HQ', monogram: 'OB' },
};

export function getPortraitUrl(portraitId: CommanderPortraitId): string {
  const rawBase = import.meta.env.BASE_URL ?? '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${normalizedBase}portraits/${portraitId}.jpg`;
}

export function CommanderPortrait({
  portraitId,
  alt,
  size = 48,
  className,
  monochrome = false,
}: CommanderPortraitProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = getPortraitUrl(portraitId);
  const meta = PORTRAIT_META[portraitId];
  const resolvedAlt = alt ?? meta.label;
  const showFallback = failedSrc === src;

  const containerClasses = [
    'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[2px]',
    'border-[1.5px] border-[var(--ink-primary)] bg-[var(--bg-paper)] select-none',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const imgClasses = [
    'block h-full w-full object-cover object-top',
    monochrome ? 'grayscale sepia-[0.18] contrast-105' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const fontSize = Math.max(10, Math.round(size * 0.34));

  return (
    <span
      className={containerClasses}
      style={{ width: size, height: size }}
      aria-label={showFallback ? resolvedAlt : undefined}
      role={showFallback ? 'img' : undefined}
    >
      {showFallback ? (
        <span
          className="font-mono font-semibold tracking-wider text-[var(--ink-primary)]"
          style={{ fontSize, lineHeight: 1 }}
          aria-hidden="true"
        >
          {meta.monogram}
        </span>
      ) : (
        <img
          src={src}
          alt={resolvedAlt}
          width={size}
          height={size}
          decoding="async"
          draggable={false}
          className={imgClasses}
          onError={() => setFailedSrc(src)}
        />
      )}
    </span>
  );
}

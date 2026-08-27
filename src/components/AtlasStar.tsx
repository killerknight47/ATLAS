import React, { useId } from 'react';

interface AtlasStarProps {
  size?: number;
  /** alive: hue-cycling blink sequence + glow while a query is processing. */
  animated?: boolean;
  /** one-shot pop played when the response lands. */
  pop?: boolean;
  className?: string;
}

/** Gem-cut four-point star: each blade is split along its axis into two
 *  facets (8 total). Violet/blue crown, magenta/gold east, amber/orange
 *  base, deep-blue west — shared with public/favicon.svg; keep them in sync. */
const STAR_FACETS = {
  // north blade: violet (left) / light blue (right)
  nl: 'M32 3 L25.5 29.5 L32 32 Z',
  nr: 'M32 3 L32 32 L38.5 29.5 Z',
  // east blade: magenta (top) / gold (bottom)
  et: 'M61 32 L34.5 25.5 L32 32 Z',
  eb: 'M61 32 L32 32 L34.5 38.5 Z',
  // south blade: orange (left) / amber (right)
  sl: 'M32 61 L25.5 34.5 L32 32 Z',
  sr: 'M32 61 L32 32 L38.5 34.5 Z',
  // west blade: blue (top) / indigo (bottom)
  wt: 'M3 32 L29.5 25.5 L32 32 Z',
  wb: 'M3 32 L32 32 L29.5 38.5 Z',
} as const;

/** Whole-blade silhouettes used only for the soft chromatic halo. */
const STAR_GLOW_BLADES = {
  n: 'M32 3 L25.5 29.5 L32 32 L38.5 29.5 Z',
  e: 'M61 32 L34.5 25.5 L32 32 L34.5 38.5 Z',
  s: 'M32 61 L25.5 34.5 L32 32 L38.5 34.5 Z',
  w: 'M3 32 L29.5 25.5 L32 32 L29.5 38.5 Z',
} as const;

/**
 * The ATLAS four-point star (favicon mark) rendered as iridescent gem
 * facets: violet / blue / magenta / gold / amber / indigo over a bright
 * core, with a soft glow. No stroke or container — it blends straight into
 * the canvas.
 */
export function AtlasStar({ size = 16, animated = false, pop = false, className }: AtlasStarProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const core = `atlas-star-core-${rawId}`;
  const glow = `atlas-star-glow-${rawId}`;
  const facet = (f: string) => `atlas-star-facet-${f}-${rawId}`;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center${
        animated ? ' animate-[atlas-star-blink_2.8s_ease-in-out_infinite]' : ''
      }${pop ? ' animate-[atlas-star-pop_650ms_cubic-bezier(0.34,1.56,0.64,1)_both]' : ''}${
        className ? ` ${className}` : ''
      }`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className={`overflow-visible${animated ? ' animate-[atlas-star-hue_7s_linear_infinite]' : ''}`}
      >
        <defs>
          <radialGradient id={core}>
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="55%" stopColor="#eef2ff" />
            <stop offset="100%" stopColor="#c4b5fd" stopOpacity="0" />
          </radialGradient>
          {/* facets: light at the core, saturated at the tip */}
          <linearGradient id={facet('nl')} x1="0.5" y1="1" x2="0.5" y2="0">
            <stop offset="0%" stopColor="#ddd6fe" />
            <stop offset="55%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#5b21b6" />
          </linearGradient>
          <linearGradient id={facet('nr')} x1="0.5" y1="1" x2="0.5" y2="0">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="55%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#0369a1" />
          </linearGradient>
          <linearGradient id={facet('et')} x1="0" y1="0.5" x2="1" y2="0.5">
            <stop offset="0%" stopColor="#fce7f3" />
            <stop offset="55%" stopColor="#ec4899" />
            <stop offset="100%" stopColor="#9d174d" />
          </linearGradient>
          <linearGradient id={facet('eb')} x1="0" y1="0.5" x2="1" y2="0.5">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="55%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
          <linearGradient id={facet('sl')} x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#ffedd5" />
            <stop offset="55%" stopColor="#fb923c" />
            <stop offset="100%" stopColor="#c2410c" />
          </linearGradient>
          <linearGradient id={facet('sr')} x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#fef9c3" />
            <stop offset="55%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#92400e" />
          </linearGradient>
          <linearGradient id={facet('wt')} x1="1" y1="0.5" x2="0" y2="0.5">
            <stop offset="0%" stopColor="#dbeafe" />
            <stop offset="55%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#1e3a8a" />
          </linearGradient>
          <linearGradient id={facet('wb')} x1="1" y1="0.5" x2="0" y2="0.5">
            <stop offset="0%" stopColor="#e0e7ff" />
            <stop offset="55%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#312e81" />
          </linearGradient>
          <filter id={glow} x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>

        {/* soft chromatic halo behind the star */}
        <g filter={`url(#${glow})`} opacity="0.9">
          <path d={STAR_GLOW_BLADES.n} fill="#8b5cf6" />
          <path d={STAR_GLOW_BLADES.e} fill="#f59e0b" />
          <path d={STAR_GLOW_BLADES.s} fill="#f59e0b" />
          <path d={STAR_GLOW_BLADES.w} fill="#3b82f6" />
        </g>

        {/* iridescent gem facets */}
        <path d={STAR_FACETS.nl} fill={`url(#${facet('nl')})`} />
        <path d={STAR_FACETS.nr} fill={`url(#${facet('nr')})`} />
        <path d={STAR_FACETS.et} fill={`url(#${facet('et')})`} />
        <path d={STAR_FACETS.eb} fill={`url(#${facet('eb')})`} />
        <path d={STAR_FACETS.sl} fill={`url(#${facet('sl')})`} />
        <path d={STAR_FACETS.sr} fill={`url(#${facet('sr')})`} />
        <path d={STAR_FACETS.wt} fill={`url(#${facet('wt')})`} />
        <path d={STAR_FACETS.wb} fill={`url(#${facet('wb')})`} />

        {/* bright core */}
        <circle cx="32" cy="32" r="4.5" fill={`url(#${core})`} />
      </svg>
    </span>
  );
}

import type { CrestPattern, Team } from '../../engine/types';

const SHIELD = 'M50 4 L93 15 C 93 60 81 92 50 116 C 19 92 7 60 7 15 Z';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => {
    const c = ((n >> s) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(16) + 0.7152 * ch(8) + 0.0722 * ch(0);
}

/** Readable ink (white or near-black) on a background colour. */
export function inkOn(hex: string): string {
  return luminance(hex) > 0.45 ? '#0f172a' : '#ffffff';
}

function Pattern({ pattern, c1, c2 }: { pattern: CrestPattern; c1: string; c2: string }) {
  switch (pattern) {
    case 'stripes':
      return (
        <>
          <rect width="100" height="120" fill={c1} />
          {[14, 42, 70].map((x) => (
            <rect key={x} x={x} y="0" width="14" height="120" fill={c2} />
          ))}
        </>
      );
    case 'halves':
      return (
        <>
          <rect width="50" height="120" fill={c1} />
          <rect x="50" width="50" height="120" fill={c2} />
        </>
      );
    case 'hoops':
      return (
        <>
          <rect width="100" height="120" fill={c1} />
          <rect y="46" width="100" height="22" fill={c2} />
          <rect y="50" width="100" height="4" fill={c1} opacity="0.6" />
        </>
      );
    case 'sash':
      return (
        <>
          <rect width="100" height="120" fill={c1} />
          <path d="M0 22 L 22 0 L 100 92 L 100 118 Z" fill={c2} />
        </>
      );
    case 'cross':
      return (
        <>
          <rect width="100" height="120" fill={c1} />
          <rect x="40" width="20" height="120" fill={c2} />
          <rect y="44" width="100" height="18" fill={c2} />
        </>
      );
    default:
      return <rect width="100" height="120" fill={c1} />;
  }
}

interface Props {
  team: Pick<Team, 'id' | 'abbrev' | 'colors' | 'crest'>;
  size?: number;
  /** Championship stars above the shield. */
  stars?: number;
  className?: string;
}

/** Club crest drawn from the club colours (no real logos). */
export function Crest({ team, size = 28, stars = 0, className }: Props) {
  const [c1, c2] = team.colors;
  const clip = `crest-clip-${team.id}`;
  const band = luminance(c1) > 0.6 ? '#0f172a' : '#ffffff';
  const bandInk = inkOn(band);
  return (
    <svg className={`crest ${className ?? ''}`} viewBox="0 -14 100 134" width={size} height={size * 1.34} role="img" aria-label={team.abbrev}>
      <defs>
        <clipPath id={clip}>
          <path d={SHIELD} />
        </clipPath>
        <linearGradient id={`${clip}-shine`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: Math.min(stars, 3) }, (_, i) => {
        const x = 50 + (i - (Math.min(stars, 3) - 1) / 2) * 16;
        return <path key={i} transform={`translate(${x} -6) scale(0.55)`} d="M0 -9 L2.6 -2.8 L9 -2.8 L3.8 1.2 L5.8 7.6 L0 3.7 L-5.8 7.6 L-3.8 1.2 L-9 -2.8 L-2.6 -2.8 Z" fill="#f5b700" />;
      })}
      <g clipPath={`url(#${clip})`}>
        <Pattern pattern={team.crest ?? 'plain'} c1={c1} c2={c2} />
        <rect y="80" width="100" height="22" fill={band} opacity="0.92" />
        <rect width="100" height="120" fill={`url(#${clip}-shine)`} />
      </g>
      <path d={SHIELD} fill="none" stroke="#0b1220" strokeOpacity="0.85" strokeWidth="5" />
      <path d="M50 10 L87 20 C 87 60 76 88 50 109 C 24 88 13 60 13 20 Z" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.6" />
      <text x="50" y="96.5" textAnchor="middle" fontSize="17" fontWeight="800" fill={bandInk} fontFamily="'Barlow Condensed', 'Inter Variable', sans-serif" letterSpacing="1">
        {team.abbrev}
      </text>
    </svg>
  );
}

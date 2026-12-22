import { memo, useMemo } from 'react';
import { REGION_BY_ID } from '../../engine/generator/regions';
import { Rng } from '../../engine/rng';
import type { Player } from '../../engine/types';

/**
 * Procedural player portraits (original flat-style SVG). The look is derived
 * deterministically from the player id, his nationality and his age, so it
 * needs no storage and stays the same across sessions.
 */

const SKIN = ['#f6d7c0', '#eec3a1', '#dfa77f', '#c88b62', '#a96f48', '#8b5636', '#6c3f26', '#4d2b19'];
const SKIN_WEIGHTS: Record<string, number[]> = {
  nordic: [5, 4, 2, 0.5, 0, 0, 0, 0],
  german: [4, 4, 2, 1, 0.3, 0.3, 0.2, 0.1],
  dutch: [4, 4, 2, 1, 0.4, 0.4, 0.3, 0.2],
  english: [4, 4, 2, 1, 0.4, 0.4, 0.4, 0.3],
  slavic: [4, 4, 2, 0.5, 0, 0, 0, 0],
  italian: [2, 3, 3, 2, 0.7, 0.4, 0.3, 0.2],
  spanish: [2, 3, 3, 2, 1, 0.5, 0.3, 0.2],
  french: [2, 3, 2, 1.5, 1, 1, 1, 0.8],
  portuguese: [1, 2, 3, 3, 2, 2, 1.5, 1],
  arabic: [0, 1, 3, 4, 2, 1, 0, 0],
  greek: [1.5, 3, 3, 2, 0.6, 0.2, 0.1, 0],
  turkish: [1, 3, 3.5, 2.5, 0.8, 0.2, 0, 0],
  westafrican: [0, 0, 0, 0, 1, 3, 4, 3],
};
const HAIR = ['#17110d', '#2e1d13', '#4a2f1d', '#74492a', '#b98a52', '#8c3f1d'];
const GREY = ['#8f8f8f', '#bdbdbd'];
const EYES = ['#3f2a1d', '#24170f', '#3c6aa0', '#4c7449', '#77592a'];

type HairStyle = 'short' | 'buzz' | 'fringe' | 'curly' | 'afro' | 'long' | 'bald' | 'receding' | 'mohawk' | 'bun';
type Facial = 'none' | 'stubble' | 'beard' | 'moustache' | 'goatee';

export interface FaceSpec {
  skin: string;
  shade: string;
  hair: string;
  hairStyle: HairStyle;
  eyes: string;
  facial: Facial;
  headW: number;
  jawW: number;
  browTilt: number;
  browThick: number;
  eyeGap: number;
  nose: number;
  mouth: number;
  wrinkles: boolean;
}

function darken(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`;
}

export function faceSpec(p: Pick<Player, 'id' | 'regionId' | 'birthYear'>, season: number): FaceSpec {
  const rng = Rng.fromSeed(`face:${p.id}`);
  const style = REGION_BY_ID[p.regionId]?.style ?? 'italian';
  const age = season - p.birthYear;
  const weights = SKIN_WEIGHTS[style] ?? SKIN_WEIGHTS.italian;
  const skinIdx = rng.weighted([0, 1, 2, 3, 4, 5, 6, 7], (i) => weights[i]);
  const skin = SKIN[skinIdx];
  const dark = skinIdx >= 5;
  const hairIdx = dark
    ? rng.weighted([0, 1, 2], (i) => [6, 3, 1][i])
    : style === 'nordic' || style === 'dutch' || style === 'german' || style === 'slavic'
      ? rng.weighted([0, 1, 2, 3, 4, 5], (i) => [0.5, 1.5, 2, 2.5, 3, 0.7][i])
      : rng.weighted([0, 1, 2, 3, 4, 5], (i) => [4, 4, 2, 1, 0.4, 0.2][i]);
  const greyChance = age >= 34 ? 0.55 : age >= 31 ? 0.25 : 0;
  const hair = rng.chance(greyChance) ? rng.pick(GREY) : HAIR[hairIdx];
  const styles: HairStyle[] = dark
    ? ['buzz', 'curly', 'afro', 'short', 'bald', 'mohawk', 'bun']
    : ['short', 'buzz', 'fringe', 'curly', 'long', 'receding', 'bald', 'mohawk', 'bun'];
  const styleWeights: Record<HairStyle, number> = {
    short: 5,
    buzz: 3,
    fringe: 3,
    curly: dark ? 3 : 1.2,
    afro: 1.5,
    long: 1,
    bald: age >= 30 ? 1.5 : 0.4,
    receding: age >= 29 ? 2.5 : 0.3,
    mohawk: 0.8,
    bun: 0.5,
  };
  const hairStyle = rng.weighted(styles, (s) => styleWeights[s]);
  const eyes = dark || skinIdx >= 3 ? EYES[rng.weighted([0, 1, 4], (i) => (i === 4 ? 1 : 3))] : rng.pick(EYES);
  const facial = rng.weighted<Facial>(['none', 'stubble', 'beard', 'moustache', 'goatee'], (f) =>
    age < 20 ? ({ none: 8, stubble: 1, beard: 0, moustache: 0, goatee: 0 } as Record<Facial, number>)[f] : ({ none: 4, stubble: 3, beard: 2, moustache: 0.5, goatee: 0.8 } as Record<Facial, number>)[f],
  );
  return {
    skin,
    shade: darken(skin, 0.86),
    hair,
    hairStyle,
    eyes,
    facial,
    headW: rng.float(26.5, 30.5),
    jawW: rng.float(12, 18),
    browTilt: rng.float(-1.5, 2),
    browThick: rng.float(2.2, 3.8),
    eyeGap: rng.float(-1, 1.5),
    nose: rng.int(0, 2),
    mouth: rng.int(0, 2),
    wrinkles: age >= 33,
  };
}

function hairCap(w: number, top: number, inner: number): string {
  return `M${60 - w - 1} 62 C ${60 - w - 3} 32 ${48} ${top} 60 ${top} C ${72} ${top} ${60 + w + 3} 32 ${60 + w + 1} 62 C ${60 + w - 3} 46 ${74} ${inner} 60 ${inner} C ${46} ${inner} ${60 - w + 3} 46 ${60 - w - 1} 62 Z`;
}

function Hair({ s }: { s: FaceSpec }) {
  const w = s.headW;
  switch (s.hairStyle) {
    case 'bald':
      return null;
    case 'buzz':
      return <path d={hairCap(w, 22, 36)} fill={s.hair} opacity={0.55} />;
    case 'receding':
      return <path d={hairCap(w, 23, 30)} fill={s.hair} />;
    case 'mohawk':
      return (
        <>
          <path d={hairCap(w, 23, 36)} fill={s.hair} opacity={0.35} />
          <path d="M53 38 C 53 24 56 14 60 12 C 64 14 67 24 67 38 C 64 34 56 34 53 38 Z" fill={s.hair} />
        </>
      );
    case 'fringe':
      return (
        <>
          <path d={hairCap(w, 19, 34)} fill={s.hair} />
          <path d={`M${60 - w + 1} 48 C 48 30 70 26 ${60 + w - 2} 38 C 72 36 60 40 ${60 - w + 2} 54 Z`} fill={s.hair} />
        </>
      );
    case 'curly':
    case 'afro': {
      const big = s.hairStyle === 'afro';
      const r = big ? 9 : 7;
      const circles: [number, number][] = [];
      const n = big ? 13 : 11;
      for (let i = 0; i < n; i++) {
        const a = Math.PI * (0.95 + (1.1 * i) / (n - 1));
        circles.push([60 + Math.cos(a) * (w + (big ? 4 : 1)), (big ? 42 : 46) + Math.sin(a) * (big ? 30 : 25)]);
      }
      return (
        <g fill={s.hair}>
          <path d={hairCap(w + (big ? 3 : 0), big ? 12 : 18, 36)} />
          {circles.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={r} />
          ))}
        </g>
      );
    }
    case 'bun':
      return (
        <>
          <circle cx={60} cy={13} r={8} fill={s.hair} />
          <path d={hairCap(w, 20, 34)} fill={s.hair} />
        </>
      );
    default:
      return <path d={hairCap(w, 18, 35)} fill={s.hair} />;
  }
}

function FaceSvg({ s, colors }: { s: FaceSpec; colors: [string, string] }) {
  const w = s.headW;
  const jw = s.jawW;
  const head = `M60 23 C ${60 + w} 23 ${60 + w + 2} 46 ${60 + w} 66 C ${60 + w - 2} 84 ${60 + jw} 97 60 98 C ${60 - jw} 97 ${60 - w + 2} 84 ${60 - w} 66 C ${60 - w - 2} 46 ${60 - w} 23 60 23 Z`;
  const beard = `M${60 - w + 1} 64 C ${60 - w + 2} 84 ${60 - jw} 99 60 100 C ${60 + jw} 99 ${60 + w - 2} 84 ${60 + w - 1} 64 C ${60 + w - 5} 79 70 81 60 81 C 50 81 ${60 - w + 5} 79 ${60 - w + 1} 64 Z`;
  const ex = 49 - s.eyeGap;
  const ex2 = 71 + s.eyeGap;
  const lip = darken(s.skin, 0.62);
  return (
    <svg viewBox="0 0 120 140" aria-hidden="true">
      {/* Shirt */}
      <path d="M6 140 C 8 120 24 110 44 106 L 76 106 C 96 110 112 120 114 140 Z" fill={colors[0]} />
      <path d="M44 106 L 76 106 L 60 124 Z" fill={colors[1]} />
      <path d="M48 106 L 60 119 L 72 106" fill="none" stroke={colors[0]} strokeWidth="2" opacity="0.5" />
      {/* Neck */}
      <path d="M47 86 L 73 86 L 72 110 C 66 116 54 116 48 110 Z" fill={s.shade} />
      {s.hairStyle === 'long' && <path d={`M${60 - w - 4} 40 C ${60 - w - 6} 70 ${60 - w - 2} 92 ${60 - w + 6} 96 L ${60 + w - 6} 96 C ${60 + w + 2} 92 ${60 + w + 6} 70 ${60 + w + 4} 40 Z`} fill={s.hair} />}
      {/* Ears */}
      <ellipse cx={60 - w} cy={64} rx={5} ry={8} fill={s.shade} />
      <ellipse cx={60 + w} cy={64} rx={5} ry={8} fill={s.shade} />
      {/* Head */}
      <path d={head} fill={s.skin} />
      {s.facial === 'beard' && <path d={beard} fill={s.hair} opacity={0.92} />}
      {s.facial === 'stubble' && <path d={beard} fill={s.hair} opacity={0.28} />}
      {s.facial === 'goatee' && <path d="M53 86 C 54 96 66 96 67 86 C 64 90 56 90 53 86 Z" fill={s.hair} />}
      {/* Brows */}
      <path d={`M${ex - 7} ${52 + s.browTilt} L ${ex + 6} ${50} `} stroke={darken(s.hair, 0.9)} strokeWidth={s.browThick} strokeLinecap="round" />
      <path d={`M${ex2 - 6} 50 L ${ex2 + 7} ${52 + s.browTilt}`} stroke={darken(s.hair, 0.9)} strokeWidth={s.browThick} strokeLinecap="round" />
      {/* Eyes */}
      {[ex, ex2].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy={60} rx={5.2} ry={3.5} fill="#fbfbfb" />
          <circle cx={x} cy={60.2} r={2.7} fill={s.eyes} />
          <circle cx={x} cy={60.2} r={1.2} fill="#0b0b0b" />
          <circle cx={x + 0.9} cy={59.3} r={0.6} fill="#ffffff" />
        </g>
      ))}
      {s.wrinkles && (
        <g stroke={s.shade} strokeWidth="1.2" fill="none" opacity="0.9">
          <path d={`M${ex - 9} 62 l -2 2`} />
          <path d={`M${ex2 + 9} 62 l 2 2`} />
          <path d="M50 44 C 56 42 64 42 70 44" />
        </g>
      )}
      {/* Nose */}
      <path
        d={['M60 62 C 58 70 55 73 57 75 C 59 77 62 77 64 75', 'M60 62 C 59 70 56 74 58 76 C 60 77 62 77 63 76', 'M60 61 C 57 71 54 74 57 76 C 59 78 63 78 65 75'][s.nose]}
        fill="none"
        stroke={darken(s.skin, 0.75)}
        strokeWidth="2"
        strokeLinecap="round"
      />
      {s.facial === 'moustache' && <path d="M50 81 C 55 77 65 77 70 81 C 65 80 55 80 50 81 Z" fill={s.hair} />}
      {/* Mouth */}
      <path
        d={['M52 84 C 56 87 64 87 68 84', 'M53 85 L 67 85', 'M52 84 C 56 88.5 64 88.5 68 84'][s.mouth]}
        fill="none"
        stroke={lip}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <Hair s={s} />
    </svg>
  );
}

const MemoFace = memo(FaceSvg);

interface Props {
  player: Pick<Player, 'id' | 'regionId' | 'birthYear'>;
  season: number;
  colors?: [string, string];
  size?: number;
  className?: string;
}

export function Face({ player, season, colors = ['#64748b', '#e2e8f0'], size = 40, className }: Props) {
  const spec = useMemo(() => faceSpec(player, season), [player.id, player.regionId, player.birthYear, season]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className={`face ${className ?? ''}`} style={{ width: size, height: size * (140 / 120) }}>
      <MemoFace s={spec} colors={colors} />
    </span>
  );
}

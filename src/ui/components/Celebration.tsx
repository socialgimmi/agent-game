import { useMemo } from 'react';
import { markCelebrationShown } from '../../engine/season/review';
import type { Celebration } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { seasonLabel } from '../format';
import { Crest } from './Crest';

/** Original trophy drawings: league (plate cup with star), national cup, European cup (big handles). */
function TrophyArt({ kind }: { kind: Celebration['kind'] }) {
  const gold = (
    <defs>
      <linearGradient id="tg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff3b0" />
        <stop offset="0.45" stopColor="#f5c842" />
        <stop offset="1" stopColor="#b8860b" />
      </linearGradient>
      <linearGradient id="tb" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3b4252" />
        <stop offset="1" stopColor="#151922" />
      </linearGradient>
    </defs>
  );
  if (kind === 'europe') {
    return (
      <svg viewBox="0 0 200 220" className="trophy-art" aria-hidden="true">
        {gold}
        <path d="M60 30 Q20 30 22 75 Q25 120 70 118" fill="none" stroke="url(#tg)" strokeWidth="12" />
        <path d="M140 30 Q180 30 178 75 Q175 120 130 118" fill="none" stroke="url(#tg)" strokeWidth="12" />
        <path d="M55 22 H145 Q145 110 100 132 Q55 110 55 22 Z" fill="url(#tg)" />
        <rect x="92" y="130" width="16" height="30" fill="url(#tg)" />
        <path d="M70 160 H130 L138 182 H62 Z" fill="url(#tg)" />
        <rect x="52" y="182" width="96" height="24" rx="4" fill="url(#tb)" />
        <path d="M75 40 Q80 90 100 110" stroke="#fffbe6" strokeWidth="4" fill="none" opacity="0.6" />
      </svg>
    );
  }
  if (kind === 'cup') {
    return (
      <svg viewBox="0 0 200 220" className="trophy-art" aria-hidden="true">
        {gold}
        <path d="M62 40 Q30 42 34 72 Q38 98 66 98" fill="none" stroke="url(#tg)" strokeWidth="9" />
        <path d="M138 40 Q170 42 166 72 Q162 98 134 98" fill="none" stroke="url(#tg)" strokeWidth="9" />
        <path d="M58 28 H142 V48 Q142 112 100 124 Q58 112 58 48 Z" fill="url(#tg)" />
        <rect x="58" y="24" width="84" height="10" rx="3" fill="#fff3b0" />
        <path d="M92 124 H108 L112 160 H88 Z" fill="url(#tg)" />
        <ellipse cx="100" cy="164" rx="34" ry="8" fill="url(#tg)" />
        <rect x="62" y="168" width="76" height="36" rx="4" fill="url(#tb)" />
        <rect x="76" y="180" width="48" height="12" rx="2" fill="#f5c842" opacity="0.85" />
        <path d="M72 46 Q76 92 98 112" stroke="#fffbe6" strokeWidth="4" fill="none" opacity="0.6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 200 220" className="trophy-art" aria-hidden="true">
      {gold}
      <path d="M70 20 H130 L138 70 Q138 108 100 118 Q62 108 62 70 Z" fill="url(#tg)" />
      <polygon points="100,44 107,62 126,62 111,73 117,91 100,80 83,91 89,73 74,62 93,62" fill="#fffbe6" opacity="0.9" />
      <rect x="93" y="118" width="14" height="34" fill="url(#tg)" />
      <path d="M66 152 H134 L142 178 H58 Z" fill="url(#tg)" />
      <rect x="48" y="178" width="104" height="28" rx="4" fill="url(#tb)" />
      <rect x="64" y="188" width="72" height="8" rx="2" fill="#f5c842" opacity="0.85" />
    </svg>
  );
}

const TITLE: Record<Celebration['kind'], string> = { league: 'Campioni!', cup: 'Coppa conquistata!', europe: 'Campioni d’Europa!' };

/** Full-screen celebration of the first trophy not yet shown. */
export function CelebrationOverlay() {
  const game = useGame();
  const pending = (game.celebrations ?? []).filter((c) => !c.shown && c.teamId === game.meta.userTeamId);
  const c = pending[0];
  const team = c ? game.teams[c.teamId] : undefined;
  const pieces = useMemo(() => {
    // Deterministic confetti layout (no Math.random in render).
    const colors = team ? [team.colors[0], team.colors[1], '#f5c842', '#ffffff'] : ['#f5c842'];
    return Array.from({ length: 70 }, (_, i) => ({
      left: (i * 37) % 100,
      delay: ((i * 53) % 40) / 10,
      duration: 3 + ((i * 17) % 30) / 10,
      color: colors[i % colors.length],
      size: 6 + ((i * 7) % 7),
      tilt: (i * 29) % 360,
    }));
  }, [team]);
  if (!c || !team) return null;
  const close = () => void useGameStore.getState().mutate((g) => markCelebrationShown(g, c.id));
  return (
    <div className="celebration" role="dialog" aria-modal="true" aria-label={`${TITLE[c.kind]} ${c.name}`} data-testid="celebration" onClick={close}>
      <div className="confetti" aria-hidden="true">
        {pieces.map((p, i) => (
          <span
            key={i}
            style={{
              left: `${p.left}%`,
              background: p.color,
              width: p.size,
              height: p.size * 0.45,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              transform: `rotate(${p.tilt}deg)`,
            }}
          />
        ))}
      </div>
      <div className="celebration-card" onClick={(e) => e.stopPropagation()} style={{ ['--c1' as string]: team.colors[0] }}>
        <div className="trophy-wrap">
          <TrophyArt kind={c.kind} />
          <div className="trophy-glow" />
        </div>
        <span className="eyebrow">{seasonLabel(c.season)}</span>
        <h1>{TITLE[c.kind]}</h1>
        <p className="celebration-name">
          <Crest team={team} size={34} /> {team.name} vince {c.kind === 'league' ? 'il campionato' : 'la'} <b>{c.name}</b>
        </p>
        <button className="btn-gold btn-lg" onClick={close} autoFocus>
          Festeggia!
        </button>
        {pending.length > 1 && <span className="muted small">Altri trofei da festeggiare: {pending.length - 1}</span>}
      </div>
    </div>
  );
}

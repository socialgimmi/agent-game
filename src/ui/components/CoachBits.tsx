import type { ReactNode } from 'react';
import { COACH_ATTRIBUTE_LABEL, coachOvr, STYLE_LABEL } from '../../engine/coach/coach';
import { COACH_ATTRIBUTE_KEYS, type Coach, type GameState } from '../../engine/types';
import { ratingClass } from '../format';
import { href } from '../router';
import { Ovr } from './Badges';
import { Face } from './Face';
import { Flag } from './Flag';

export function coachFullName(c: Pick<Coach, 'firstName' | 'lastName'>): string {
  return `${c.firstName} ${c.lastName}`;
}

/** Face spec of a coach (negative ids keep faces distinct from players'). */
export function coachFaceOf(c: Coach) {
  return { id: -c.id, regionId: c.regionId, birthYear: c.birthYear };
}

export function CoachLink({ coach }: { coach: Coach }) {
  return <a href={href(`/allenatore/${coach.id}`)}>{coachFullName(coach)}</a>;
}

/** Face + name + flag (+ subtitle), like PlayerCell. */
export function CoachCell({ game, coach, sub, size = 34 }: { game: GameState; coach: Coach; sub?: ReactNode; size?: number }) {
  const team = coach.teamId !== null ? game.teams[coach.teamId] : null;
  return (
    <span className="player-cell">
      <Face player={coachFaceOf(coach)} season={game.meta.season} colors={team?.colors} size={size} />
      <span className="pc-name">
        <CoachLink coach={coach} />
        <span className="pc-sub">
          <Flag regionId={coach.regionId} size={15} />
          {sub}
        </span>
      </span>
    </span>
  );
}

export function CoachOvr({ coach }: { coach: Coach }) {
  return <Ovr value={coachOvr(coach)} />;
}

export function StyleChip({ style }: { style: Coach['style'] }) {
  return <span className="chip">{STYLE_LABEL[style]}</span>;
}

/** Attribute bars of a coach. */
export function CoachAttributes({ coach }: { coach: Coach }) {
  return (
    <table className="compact" data-testid="coach-attributes">
      <tbody>
        {COACH_ATTRIBUTE_KEYS.map((k) => (
          <tr key={k}>
            <td className="muted">{COACH_ATTRIBUTE_LABEL[k]}</td>
            <td className="num" style={{ width: 40 }}>
              <b>{coach.attrs[k]}</b>
            </td>
            <td style={{ width: '55%' }}>
              <span className="bar">
                <span className={ratingClass(coach.attrs[k])} style={{ width: `${coach.attrs[k]}%` }} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What each attribute does, for tooltips and help text. */
export const COACH_ATTRIBUTE_HELP: Record<string, string> = {
  tactics: 'Rende più forti attacco, centrocampo e difesa in partita',
  motivation: 'Spinge la squadra a dare di più in ogni partita',
  fitness: 'Recupero più rapido tra le partite e meno infortuni',
  youth: 'I giovani (fino a 23 anni) crescono più in fretta',
  discipline: 'Meno ammonizioni ed espulsioni',
  adaptability: 'Adatta modulo e stile alle caratteristiche della rosa invece di imporre i suoi',
};

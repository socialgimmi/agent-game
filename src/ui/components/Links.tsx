import { Star } from 'lucide-react';
import { toggleShortlist } from '../../engine/agent/recruit';
import { useGame, useGameStore } from '../../store/gameStore';
import type { GameState, Player, Rival, Team } from '../../engine/types';
import { fullName, shortName } from '../format';
import { href } from '../router';
import { Crest } from './Crest';
import { Face } from './Face';
import { Flag } from './Flag';

export function TeamLink({ team, short, size = 22, plain }: { team: Team; short?: boolean; size?: number; plain?: boolean }) {
  const content = (
    <>
      <Crest team={team} size={size} />
      <span>{short ? team.abbrev : team.name}</span>
    </>
  );
  if (plain) return <span className="team-link">{content}</span>;
  return (
    <a href={href(`/squadra/${team.id}`)} className="team-link">
      {content}
    </a>
  );
}

export function PlayerLink({ player, short }: { player: Player; short?: boolean }) {
  return <a href={href(`/giocatore/${player.id}`)}>{short ? shortName(player) : fullName(player)}</a>;
}

/** Adds a player to the followed ones, or removes him. */
export function StarButton({ player }: { player: Player }) {
  const game = useGame();
  const mutate = useGameStore((s) => s.mutate);
  const on = game.shortlist.includes(player.id);
  return (
    <button className="icon-btn btn-ghost" onClick={() => void mutate((g) => toggleShortlist(g, player.id))} aria-label="Preferito" aria-pressed={on} title={on ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'} data-testid="star">
      <Star size={16} fill={on ? 'var(--gold)' : 'none'} color={on ? 'var(--gold)' : 'currentColor'} />
    </button>
  );
}

/** Agent and agency, linked to their profile. */
export function RivalLink({ rival }: { rival: Rival }) {
  return (
    <span>
      <a href={href(`/rivali/${rival.id}`)}>{rival.name}</a>
      <div className="tiny muted">{rival.agency}</div>
    </span>
  );
}

/** Face + name + flag (+ optional subtitle): the standard player cell in tables. */
export function PlayerCell({ game, player, sub, size = 34, short }: { game: GameState; player: Player; sub?: React.ReactNode; size?: number; short?: boolean }) {
  const team = player.teamId !== null ? game.teams[player.teamId] : null;
  return (
    <span className="player-cell">
      <Face player={player} season={game.meta.season} colors={team?.colors} size={size} />
      <span className="pc-name">
        <PlayerLink player={player} short={short} />
        <span className="pc-sub">
          <Flag regionId={player.regionId} size={15} />
          {sub}
        </span>
      </span>
    </span>
  );
}

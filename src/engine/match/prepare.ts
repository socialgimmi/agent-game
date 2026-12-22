import { coachBoost, coachCards, coachTactics, teamCoach } from '../coach/coach';
import type { GameState, Player, Tactics, Team } from '../types';
import type { MatchSideInput, UnitBoost } from './simulate';

/**
 * Tactics actually used for the next match: chosen by the club's coach
 * (formation, starting XI, bench and style), for every club including the
 * user's (the user is the sporting director).
 */
export function matchTactics(state: Pick<GameState, 'coaches' | 'teams'>, team: Team, squad: Player[]): Tactics {
  return coachTactics(state, team, squad);
}

export function sideFromTactics(teamId: number, tactics: Tactics, players: Record<number, Player>): MatchSideInput {
  return {
    teamId,
    formation: tactics.formation,
    lineup: tactics.lineup.map((id) => (id === null ? null : (players[id] ?? null))),
    bench: tactics.bench.map((id) => players[id]).filter((p): p is Player => p !== undefined),
  };
}

/** Coach effects on a side: unit multipliers (quality, style) on top of `base`, and cards. */
export function withCoach(state: Pick<GameState, 'coaches' | 'teams'>, side: MatchSideInput, tactics: Tactics, base?: UnitBoost): MatchSideInput {
  const coach = teamCoach(state, side.teamId);
  const starters = side.lineup.filter((p): p is Player => p !== null);
  const c = coachBoost(coach, tactics.style, starters);
  const b = base ?? { attack: 1, midfield: 1, defense: 1 };
  return {
    ...side,
    boost: { attack: b.attack * c.attack, midfield: b.midfield * c.midfield, defense: b.defense * c.defense },
    cardFactor: coachCards(coach),
  };
}

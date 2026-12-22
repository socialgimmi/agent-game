import { coachBoost, coachCards, coachTactics, teamCoach } from '../coach/coach';
import { COACH } from '../config';
import type { GameState, Player, Tactics, Team } from '../types';
import type { MatchSideInput, UnitBoost } from './simulate';

/**
 * Tactics actually used for the next match, chosen by the club's coach
 * (formation, starting XI, bench and style). He reconsiders every formation
 * now and then; in the other matches he picks among the current one and his
 * favourites (much cheaper, with hundreds of clubs).
 */
export function matchTactics(state: Pick<GameState, 'coaches' | 'teams' | 'meta'>, team: Team, squad: Player[]): Tactics {
  const review = (state.meta.marketDay + team.id) % COACH.formationReviewDays === 0;
  if (review) return coachTactics(state, team, squad);
  const options = new Set([team.tactics.formation, ...(teamCoach(state, team.id)?.formations ?? [])]);
  return coachTactics(state, team, squad, [...options]);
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

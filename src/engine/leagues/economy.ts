import { ECONOMY } from '../config';
import type { GameState, Team } from '../types';
import { LEAGUE_BY_ID } from './leagues';

/** Economic weight of a league (1 = Serie A). Free agents use a modest default. */
export function leagueEcon(leagueId: string | null | undefined): number {
  return (leagueId && LEAGUE_BY_ID[leagueId]?.econ) || 0.35;
}

export function teamEcon(team: Pick<Team, 'leagueId'>): number {
  return leagueEcon(team.leagueId);
}

/** Multiplier on salaries paid in a league. */
export function wageFactor(econ: number): number {
  return Math.pow(econ, ECONOMY.wageEconExponent);
}

/** Multiplier on market values of players of a league's clubs. */
export function valueFactor(econ: number): number {
  return Math.pow(econ, ECONOMY.valueEconExponent);
}

/** Economy of the club a player belongs to (owner for loans), or the free-agent default. */
export function playerEcon(state: Pick<GameState, 'teams'>, teamId: number | null): number {
  return teamId === null ? leagueEcon(null) : teamEcon(state.teams[teamId]);
}

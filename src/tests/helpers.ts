import { AGENT } from '../engine/config';
import { freshImage } from '../engine/agent/media';
import { freshBond } from '../engine/agent/people';
import { createGame, squadOf } from '../engine/league/game';
import { USER_AGENT, type GameState, type Mandate, type Player } from '../engine/types';

/** A small world at the start of the season (matchday 1 still to play), or in the first summer week. */
export function testGame(seed: string, leagues?: string[], start: 'summer' | 'season' = 'season'): GameState {
  return createGame({ seed, saveId: 'test', now: 0, leagues, start });
}

/** Makes a player a client without going through the meeting. */
export function takeClient(g: GameState, p: Player, extra: Partial<Mandate> = {}): Mandate {
  const m: Mandate = { playerId: p.id, startSeason: g.meta.season, expiresSeason: g.meta.season + 1, commission: AGENT.commissionDefault, trust: AGENT.trust.start, teamId: p.teamId, ...freshBond(g), ...freshImage(g, p), ...extra };
  g.agent.mandates.push(m);
  p.agentId = USER_AGENT;
  return m;
}

/** One client in every club of a league: all its matches are simulated in detail. */
export function followLeague(g: GameState, leagueId: string): void {
  for (const t of g.teams.filter((x) => x.leagueId === leagueId)) takeClient(g, squadOf(g, t.id)[5]);
}

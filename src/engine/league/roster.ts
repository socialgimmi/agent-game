/**
 * Index of players by club. With thousands of players, scanning them all to
 * read a squad or a wage bill is too slow; the index is built on first use
 * and must be invalidated whenever a player changes club, retires or is
 * created (transferPlayer, loans, retirements and new players do it).
 */

import type { GameState, Player } from '../types';

const cache = new WeakMap<GameState['players'], Map<number, Player[]>>();

function index(state: Pick<GameState, 'players'>): Map<number, Player[]> {
  let m = cache.get(state.players);
  if (m) return m;
  m = new Map();
  for (const p of Object.values(state.players)) {
    if (p.retired || p.teamId === null) continue;
    let list = m.get(p.teamId);
    if (!list) m.set(p.teamId, (list = []));
    list.push(p);
  }
  cache.set(state.players, m);
  return m;
}

export function invalidateRoster(state: Pick<GameState, 'players'>): void {
  cache.delete(state.players);
}

/** All players at a club (first team, academy, loanees). Do not mutate the array. */
export function teamPlayers(state: Pick<GameState, 'players'>, teamId: number): readonly Player[] {
  return index(state).get(teamId) ?? [];
}

/** Adds a newly created player to the game. */
export function addPlayer(state: Pick<GameState, 'players'>, p: Player): void {
  state.players[p.id] = p;
  invalidateRoster(state);
}

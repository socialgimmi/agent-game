/**
 * Index of players by club. With thousands of players, scanning them all to
 * read a squad or a wage bill is too slow; the index is built on first use
 * and must follow every player who changes club or is created (`rosterMove`),
 * or be rebuilt after many changes at once (`invalidateRoster`).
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

/** A player has joined a club (or none) from another one: updates the index without rebuilding it. */
export function rosterMove(state: Pick<GameState, 'players'>, p: Player, from: number | null): void {
  const m = cache.get(state.players);
  if (!m) return;
  // New lists, so that whoever is reading the old ones is not disturbed.
  if (from !== null) m.set(from, (m.get(from) ?? []).filter((x) => x.id !== p.id));
  if (p.teamId === null || p.retired) return;
  const list = (m.get(p.teamId) ?? []).filter((x) => x.id !== p.id);
  // Same order as a full rebuild: by id.
  let i = list.length;
  while (i > 0 && list[i - 1].id > p.id) i--;
  list.splice(i, 0, p);
  m.set(p.teamId, list);
}

/** All players at a club (first team, academy, loanees). Do not mutate the array. */
export function teamPlayers(state: Pick<GameState, 'players'>, teamId: number): readonly Player[] {
  return index(state).get(teamId) ?? [];
}

/** Adds a newly created player to the game. */
export function addPlayer(state: Pick<GameState, 'players'>, p: Player): void {
  state.players[p.id] = p;
  rosterMove(state, p, null);
}

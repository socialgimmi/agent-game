/** Sporting directors: who they are (from the seed) and what they remember of the agent (in the save). */

import { DIRECTORS } from '../config';
import { generateName, REGION_BY_ID } from '../generator/regions';
import { Rng } from '../rng';
import type { ClubRelation, DirectorStyle, GameState } from '../types';
import { teamCountryOf } from './agent';

export interface Director {
  name: string;
  style: DirectorStyle;
}

const STYLES = Object.keys(DIRECTORS.styles) as DirectorStyle[];

export function directorOf(state: Pick<GameState, 'meta' | 'teams' | 'agent'>, clubId: number): Director {
  const rng = Rng.fromSeed(`${state.meta.seed}:ds:${clubId}:${state.agent.directorChanges[clubId] ?? 0}`);
  const { firstName, lastName } = generateName(rng, REGION_BY_ID[teamCountryOf(state.teams[clubId])] ?? REGION_BY_ID.it);
  return { name: `${firstName} ${lastName}`, style: rng.weighted(STYLES, (s) => DIRECTORS.styles[s].weight) };
}

export function relationOf(state: Pick<GameState, 'agent'>, clubId: number): ClubRelation {
  return state.agent.relations[clubId] ?? { score: 0, bluffs: 0, notes: [] };
}

/** The director remembers something about the agent. Bad memories weigh more for some characters. */
export function remember(state: GameState, clubId: number, change: number, text: string): void {
  const r = (state.agent.relations[clubId] ??= { score: 0, bluffs: 0, notes: [] });
  const delta = change < 0 ? change * DIRECTORS.styles[directorOf(state, clubId).style].grudge : change;
  r.score = Math.max(-100, Math.min(100, r.score + delta));
  r.notes = [...r.notes, { season: state.meta.season, week: state.meta.week, text }].slice(-DIRECTORS.notesKept);
}

/** Weekly: memories fade. */
export function fadeRelations(state: GameState): void {
  for (const r of Object.values(state.agent.relations)) r.score *= DIRECTORS.weeklyDecay;
}

/** Summer: some clubs change their director, and with him the relation. Returns the clubs that knew the agent. */
export function changeDirectors(state: GameState, rng: Rng): number[] {
  const known: number[] = [];
  for (const t of state.teams) {
    if (!rng.chance(DIRECTORS.turnover)) continue;
    state.agent.directorChanges[t.id] = (state.agent.directorChanges[t.id] ?? 0) + 1;
    if (state.agent.relations[t.id]) {
      delete state.agent.relations[t.id];
      known.push(t.id);
    }
  }
  return known;
}

import { AGENT, SCOUTING } from '../config';
import { ageOf, playerOvr } from '../ratings';
import { Rng } from '../rng';
import type { AttributeKey, GameState, Player } from '../types';
import { isClient } from './agent';
import { knowledgeOf } from './scouting';

export interface Range {
  low: number;
  high: number;
}

export interface Estimate {
  ovr: Range;
  potential: Range;
  /** The agent knows his clients' current level exactly. */
  exact: boolean;
}

const lerp = ([a, b]: [number, number], skill: number) => a + ((b - a) * Math.max(0, Math.min(100, skill))) / 100;

/** Part of the error left after watching a player. */
const left = (n: number, factor: number) => Math.max(SCOUTING.floor, 1 / (1 + factor * n));

/**
 * What the agent believes about a player: ranges around a mistaken centre,
 * narrower with better scouting and after watching him play. Stable for a player within a season (the
 * mistake does not change when the page is reloaded).
 */
export function estimatePlayer(state: Pick<GameState, 'agent' | 'meta'>, p: Player): Estimate {
  const skill = state.agent.skills.scouting;
  const rng = Rng.fromSeed(`${state.meta.seed}:stima:${p.id}:${state.meta.season}`);
  const known = knowledgeOf(state, p.id);
  const real = playerOvr(p);
  const exact = isClient(p);
  const errO = Math.round(lerp(AGENT.estimate.ovr, skill) * left(known, SCOUTING.ovrFactor));
  const errP = Math.round(lerp(AGENT.estimate.potential, skill) * left(known, SCOUTING.potentialFactor));
  const mistake = () => Math.max(-1, Math.min(1, rng.normal(0, 0.45)));
  const range = (value: number, err: number, floor: number): Range => {
    const centre = value + mistake() * err;
    const low = Math.max(floor, Math.min(99, Math.round(centre - err)));
    return { low, high: Math.max(low, Math.min(99, Math.round(centre + err))) };
  };
  const drawn = range(real, errO, 1);
  const ovr = exact ? { low: real, high: real } : drawn;
  if (ageOf(p, state.meta.season) >= 27) return { ovr, potential: ovr, exact };
  // Nobody can be expected to end up below what he already shows.
  const potential = range(Math.max(real, p.potential), errP, ovr.low);
  return { ovr, potential: { low: potential.low, high: Math.max(potential.high, ovr.high) }, exact };
}

/** What the agent believes about one attribute (exact for his clients). */
export function estimateAttribute(state: Pick<GameState, 'agent' | 'meta'>, p: Player, key: AttributeKey): Range {
  const real = p.attrs[key];
  if (isClient(p)) return { low: real, high: real };
  const err = Math.round(lerp(AGENT.estimate.attribute, state.agent.skills.scouting) * left(knowledgeOf(state, p.id), SCOUTING.ovrFactor));
  const rng = Rng.fromSeed(`${state.meta.seed}:stima:${p.id}:${state.meta.season}:${key}`);
  const centre = real + Math.max(-1, Math.min(1, rng.normal(0, 0.45))) * err;
  return { low: Math.max(1, Math.round(centre - err)), high: Math.min(99, Math.round(centre + err)) };
}

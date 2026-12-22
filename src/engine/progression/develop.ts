/**
 * Yearly player development: young players grow towards their (hidden)
 * potential, players past their peak decline, everyone with some randomness.
 */

import { POSITION_WEIGHTS, PROGRESSION, RETIREMENT } from '../config';
import { clampRating, computeOvr, playerOvr } from '../ratings';
import type { Rng } from '../rng';
import { ATTRIBUTE_KEYS, type AttributeKey, type Player } from '../types';

function byAge<T extends { maxAge: number }>(table: readonly T[], age: number): T | undefined {
  return table.find((r) => age <= r.maxAge);
}

/** Expected OVR change for one season at the given age (before noise). */
export function expectedChange(ovr: number, potential: number, age: number): number {
  const growth = byAge(PROGRESSION.growthShare, age);
  if (growth) return Math.max(0, potential - ovr) * growth.share;
  return byAge(PROGRESSION.decline, age)?.delta ?? 0;
}

/**
 * Applies one season of development. `age` is the age in the NEW season.
 * Returns the OVR change.
 */
export function developPlayer(p: Player, age: number, rng: Rng, growthFactor = 1): number {
  const before = playerOvr(p);
  const expected = expectedChange(before, p.potential, age);
  // The coach's work with young players speeds up (or slows down) their growth.
  const delta = (expected > 0 ? expected * growthFactor : expected) + rng.normal(0, PROGRESSION.noiseSd);
  const declining = !byAge(PROGRESSION.growthShare, age) && delta < 0;

  applyChange(p, delta, (k) => (declining ? (PROGRESSION.declineAttributeFactor[k] ?? 1) : 1), rng, PROGRESSION.attributeNoiseSd);

  // Young players' potential is re-evaluated a little each year.
  if (age <= PROGRESSION.potentialDriftMaxAge) {
    p.potential = Math.round(p.potential + rng.normal(0, PROGRESSION.potentialDriftSd));
  }
  const after = computeOvr(p.attrs, p.position);
  p.potential = Math.min(95, Math.max(p.potential, after));
  // After the peak, potential follows the current level (no regrowth).
  if (!byAge(PROGRESSION.growthShare, age)) p.potential = after;
  return after - before;
}

/**
 * Spreads an OVR change over the attributes: OVR is linear, so per-attribute
 * factors are scaled by 1 / sum(weight × factor) to move the OVR by `delta`
 * (attributes outside the role weights still move, with their factor).
 */
export function applyChange(p: Player, delta: number, factor: (k: AttributeKey) => number, rng: Rng, noiseSd: number): void {
  const weights = POSITION_WEIGHTS[p.position];
  let weighted = 0;
  for (const k of ATTRIBUTE_KEYS) weighted += (weights[k] ?? 0) * factor(k);
  const scale = weighted > 0 ? 1 / weighted : 1;
  const raw = { ...p.attrs };
  for (const k of ATTRIBUTE_KEYS) raw[k] = p.attrs[k] + delta * factor(k) * scale + rng.normal(0, noiseSd);
  for (const k of ATTRIBUTE_KEYS) p.attrs[k] = clampRating(raw[k]);
}

/** Probability that a player retires at the end of the season (age = new season age). */
export function retirementChance(p: Player, age: number): number {
  let prob = byAge(RETIREMENT.byAge, age)?.p ?? 1;
  if (age >= 30) {
    if (p.teamId === null) prob += RETIREMENT.freeAgentBonus;
    if (playerOvr(p) < RETIREMENT.weakOvr) prob += RETIREMENT.weakBonus;
  }
  return Math.min(1, prob);
}


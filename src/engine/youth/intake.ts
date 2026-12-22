import { GENERATION, YOUTH } from '../config';
import { generatePlayer } from '../generator/player';
import type { Rng } from '../rng';
import { ROLES, type Player, type Role } from '../types';

/** Creates one academy player for a club of the given level and academy level. */
export function makeYouthPlayer(
  rng: Rng,
  opts: {
    id: number;
    teamId: number | null;
    level: number;
    youthLevel: number;
    season: number;
    role?: Role;
    /** Nationality (scouting abroad); otherwise mostly local. */
    regionId?: string;
    /** Extra potential (scouting network). */
    potentialBonus?: number;
    ctx?: { homeRegionId: string; homeShare: number; wageFactor: number; valueFactor: number };
  },
): Player {
  const age = rng.int(YOUTH.ageMin, YOUTH.ageMax);
  const role = opts.role ?? rng.weighted(ROLES, (r) => GENERATION.rosterTemplate[r]);
  const bonus = opts.youthLevel - 1;
  return generatePlayer(rng, {
    id: opts.id,
    role,
    age,
    targetOvr: opts.level - YOUTH.ovrGap + bonus * YOUTH.levelOvrBonus + rng.normal(0, YOUTH.ovrSd) - (YOUTH.ageMax - age) * 2,
    season: opts.season,
    teamId: opts.teamId,
    squad: 'youth',
    potentialBonus: bonus * YOUTH.levelPotentialBonus + (opts.potentialBonus ?? 0),
    ...(opts.ctx ?? {}),
    regionId: opts.regionId,
    // Academy players are mostly local.
    homeShare: Math.min(0.95, (opts.ctx?.homeShare ?? 0.55) + 0.2),
  });
}

/**
 * Formation familiarity ("affiatamento"): grows with every match played in a
 * formation and slowly fades for the others; an unfamiliar formation makes
 * the team a little weaker.
 */

import { TEAM_TRAINING } from '../config';
import type { UnitBoost } from '../match/simulate';
import type { FormationId, Team } from '../types';

export function familiarity(team: Team, formation: FormationId): number {
  return team.familiarity?.[formation] ?? TEAM_TRAINING.familiarityDefault;
}

/** Match multipliers on the team units from formation familiarity. */
export function unitBoost(team: Team, formation: FormationId): UnitBoost {
  const fam = 1 - (TEAM_TRAINING.familiarityPenalty * (100 - familiarity(team, formation))) / 100;
  return { attack: fam, midfield: fam, defense: fam };
}

/** After a match: the formation used becomes more familiar, the others fade a little. */
export function practiseFormation(team: Team, formation: FormationId): void {
  const fam = { ...(team.familiarity ?? {}) };
  const gain = TEAM_TRAINING.familiarityGain;
  for (const key of Object.keys(fam) as FormationId[]) {
    if (key !== formation) fam[key] = Math.max(TEAM_TRAINING.familiarityFloor, (fam[key] ?? 0) - TEAM_TRAINING.familiarityDecay);
  }
  fam[formation] = Math.min(100, (fam[formation] ?? TEAM_TRAINING.familiarityDefault) + gain);
  // Formations at the floor are forgotten (keeps saves small).
  for (const key of Object.keys(fam) as FormationId[]) if (key !== formation && (fam[key] ?? 0) <= TEAM_TRAINING.familiarityFloor) delete fam[key];
  team.familiarity = fam;
}

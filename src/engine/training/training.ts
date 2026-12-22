/**
 * First-team training. Every club has a plan: an intensity and a focus.
 *
 * - Intensity: harder training develops young players faster but tires the
 *   squad (less fitness recovered between matches) and raises the injury
 *   risk; light training does the opposite.
 * - Focus: a small match effect on the team units (attack, midfield,
 *   defence), less fatigue (physical focus), faster formation familiarity
 *   (tactical focus), and the attributes young players improve.
 * - Formation familiarity ("affiatamento"): grows with every match played in
 *   a formation and slowly fades for the others; an unfamiliar formation
 *   makes the team a little weaker.
 *
 * CPU clubs train at normal intensity with a balanced focus.
 */

import { POSITION_WEIGHTS, TEAM_TRAINING, TRAINING } from '../config';
import { expectedChange } from '../progression/develop';
import { ageOf, clampRating, computeOvr, playerOvr } from '../ratings';
import type { Rng } from '../rng';
import type { UnitBoost } from '../match/simulate';
import { ATTRIBUTE_KEYS, type FormationId, type GameState, type Team, type TeamTraining } from '../types';

export const DEFAULT_TRAINING: TeamTraining = { intensity: 'normale', focus: 'bilanciato' };

export function teamTraining(team: Team): TeamTraining {
  return team.training ?? DEFAULT_TRAINING;
}

export function setTeamTraining(state: GameState, teamId: number, training: Partial<TeamTraining>): void {
  const team = state.teams[teamId];
  team.training = { ...teamTraining(team), ...training };
}

export function familiarity(team: Team, formation: FormationId): number {
  return team.familiarity?.[formation] ?? TEAM_TRAINING.familiarityDefault;
}

/** Match multipliers on the team units: training focus and formation familiarity. */
export function unitBoost(team: Team, formation: FormationId): UnitBoost {
  const focus = TEAM_TRAINING.focus[teamTraining(team).focus] ?? TEAM_TRAINING.focus.bilanciato;
  const fam = 1 - (TEAM_TRAINING.familiarityPenalty * (100 - familiarity(team, formation))) / 100;
  return { attack: focus.attack * fam, midfield: focus.midfield * fam, defense: focus.defense * fam };
}

/** After a match: the formation used becomes more familiar, the others fade a little. */
export function practiseFormation(team: Team, formation: FormationId): void {
  const fam = { ...(team.familiarity ?? {}) };
  const gain = TEAM_TRAINING.familiarityGain * (teamTraining(team).focus === 'tattica' ? 2 : 1);
  for (const key of Object.keys(fam) as FormationId[]) {
    if (key !== formation) fam[key] = Math.max(TEAM_TRAINING.familiarityFloor, (fam[key] ?? 0) - TEAM_TRAINING.familiarityDecay);
  }
  fam[formation] = Math.min(100, (fam[formation] ?? TEAM_TRAINING.familiarityDefault) + gain);
  // Formations at the floor are forgotten (keeps saves small).
  for (const key of Object.keys(fam) as FormationId[]) if (key !== formation && (fam[key] ?? 0) <= TEAM_TRAINING.familiarityFloor) delete fam[key];
  team.familiarity = fam;
}

/** Fitness recovered per matchday on top of the normal rest (negative for hard training). */
export function recoveryBonus(team: Team | undefined): number {
  return team ? (TEAM_TRAINING.recovery[teamTraining(team).intensity] ?? 0) : 0;
}

export function injuryMultiplier(team: Team): number {
  return TEAM_TRAINING.injury[teamTraining(team).intensity] ?? 1;
}

export function fatigueMultiplier(team: Team | undefined): number {
  return team && teamTraining(team).focus === 'fisico' ? TEAM_TRAINING.physicalFatigue : 1;
}

/**
 * One training session for the first teams (every TRAINING.everyRounds
 * matchdays). Young players gain or lose a share of their expected yearly
 * growth depending on the intensity, mostly on the attributes of the focus.
 * Clubs on the default plan are skipped (their growth is the yearly one).
 */
export function trainFirstTeams(state: GameState, rng: Rng, sessionsPerSeason: number): void {
  const season = state.meta.season;
  for (const p of Object.values(state.players)) {
    if (p.retired || p.squad !== 'senior' || p.teamId === null) continue;
    const team = state.teams[p.teamId];
    const plan = teamTraining(team);
    if (plan.intensity === 'normale' && plan.focus === 'bilanciato') continue;
    const age = ageOf(p, season);
    if (age > TEAM_TRAINING.growthMaxAge) continue;
    const ovr = playerOvr(p);
    const share = TEAM_TRAINING.growth[plan.intensity] ?? 0;
    // Training-centre quality helps too.
    const level = TRAINING.levelGrowth[team.finances.trainingLevel] ?? 1;
    const planned = (expectedChange(ovr, p.potential, age + 1) * share * level) / sessionsPerSeason;
    const focusAttrs = TEAM_TRAINING.attrs[plan.focus] ?? [];
    const weights = POSITION_WEIGHTS[p.position];
    let wsum = 0;
    for (const k of ATTRIBUTE_KEYS) wsum += weights[k] ?? 0;
    for (const k of ATTRIBUTE_KEYS) {
      const emphasis = focusAttrs.length === 0 ? 1 : focusAttrs.includes(k) ? 1.8 : 0.7;
      // A focused plan also polishes its attributes a little (≈ +1 per season).
      const polish = focusAttrs.includes(k) ? 1 / sessionsPerSeason : 0;
      const delta = (planned * emphasis) / Math.max(0.01, wsum) + polish;
      // Random rounding keeps attributes integer without losing small gains.
      const whole = Math.trunc(delta);
      const frac = delta - whole;
      const step = whole + (rng.chance(Math.abs(frac)) ? Math.sign(frac) : 0);
      if (step !== 0) p.attrs[k] = clampRating(p.attrs[k] + step);
    }
    p.potential = Math.min(95, Math.max(p.potential, computeOvr(p.attrs, p.position)));
  }
}

/**
 * Head coaches. Every club has one (possibly a caretaker): he picks the
 * formation, the starting XI and the playing style before every match. The
 * user is the sporting director: he hires, sacks and renews the coach, but
 * the team on the pitch is the coach's business.
 *
 * - Attributes: tattica and motivazione strengthen the team units,
 *   preparazione atletica helps recovery and prevents injuries, sviluppo
 *   giovani makes young players grow faster, disciplina reduces cards,
 *   adattabilità decides how much he adapts to the squad.
 * - Formations: each coach has 1-3 favourite formations; he plays them unless
 *   the squad is clearly better suited to another one (an adaptable coach
 *   changes more easily).
 * - Style: his own style, unless the squad's profile suits another style much
 *   better and he is adaptable; its effect grows with how well the squad
 *   suits it.
 */

import { COACH, TEAM_TRAINING } from '../config';
import { bestLineup, isAvailable, pickBench } from '../ai/lineup';
import { FORMATION_IDS, FORMATIONS } from '../formations';
import { generateName, pickRegion, REGION_BY_ID } from '../generator/regions';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { wageFactor, teamEcon } from '../leagues/economy';
import { teamPlayers } from '../league/roster';
import type { UnitBoost } from '../match/simulate';
import { roundMoney } from '../ratings';
import type { Rng } from '../rng';
import {
  COACH_ATTRIBUTE_KEYS,
  COACH_STYLES,
  type AttributeKey,
  type Coach,
  type CoachAttributeKey,
  type CoachStyle,
  type FormationId,
  type GameState,
  type Player,
  type Tactics,
  type Team,
} from '../types';

export const STYLE_LABEL: Record<CoachStyle, string> = {
  equilibrato: 'Equilibrato',
  offensivo: 'Offensivo',
  difensivo: 'Difensivo',
  possesso: 'Possesso palla',
  contropiede: 'Contropiede',
  pressing: 'Pressing alto',
};

export const COACH_ATTRIBUTE_LABEL: Record<CoachAttributeKey, string> = {
  tactics: 'Tattica',
  motivation: 'Motivazione',
  fitness: 'Preparazione atletica',
  youth: 'Sviluppo giovani',
  discipline: 'Disciplina',
  adaptability: 'Adattabilità',
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function coachOvr(c: Pick<Coach, 'attrs'>): number {
  let s = 0;
  for (const k of COACH_ATTRIBUTE_KEYS) s += c.attrs[k] * COACH.ovrWeights[k];
  return Math.round(s);
}

export function coachAge(c: Pick<Coach, 'birthYear'>, season: number): number {
  return season - c.birthYear;
}

export function coachName(c: Pick<Coach, 'firstName' | 'lastName'>): string {
  return `${c.firstName} ${c.lastName}`;
}

/** Coach of a club (null only in broken saves). */
export function teamCoach(state: Pick<GameState, 'coaches' | 'teams'>, teamId: number): Coach | null {
  const id = state.teams[teamId]?.coachId;
  return id === undefined || id === null ? null : (state.coaches[id] ?? null);
}

/** Yearly salary a coach asks; `econ` is the economy of the hiring club's league. */
export function coachSalary(reputation: number, econ: number): number {
  const s = COACH.salaryAt50 * Math.exp(COACH.salaryPerRep * (reputation - 50)) * wageFactor(econ);
  return roundMoney(Math.max(COACH.minSalary * Math.min(1, wageFactor(econ) * 2), s));
}

/** Reputation that a coach of this overall usually has. */
export function reputationFor(ovr: number): number {
  return clamp(Math.round(ovr * 1.15 - 12), 5, 99);
}

export interface CoachSpec {
  regionId: string;
  /** Target overall. */
  ovr: number;
  season: number;
  interim?: boolean;
  age?: number;
}

/** Creates a coach (not yet attached to a club). */
export function generateCoach(state: Pick<GameState, 'coaches' | 'nextCoachId'>, rng: Rng, spec: CoachSpec): Coach {
  const region = REGION_BY_ID[spec.regionId] ?? REGION_BY_ID.it;
  const { firstName, lastName } = generateName(rng, region);
  const attrs = {} as Record<CoachAttributeKey, number>;
  for (const k of COACH_ATTRIBUTE_KEYS) attrs[k] = clamp(Math.round(spec.ovr + rng.normal(0, COACH.attrNoise)), 20, 97);
  // Re-centre on the target overall.
  const shift = spec.ovr - coachOvr({ attrs });
  for (const k of COACH_ATTRIBUTE_KEYS) attrs[k] = clamp(attrs[k] + shift, 20, 97);
  const nForm = rng.weighted([1, 2, 3], (n) => (n === 1 ? 2 : n === 2 ? 5 : 3));
  const formations: FormationId[] = [];
  while (formations.length < nForm) {
    const f = rng.weighted(COACH.formationTaste, ([, w]) => w)[0];
    if (!formations.includes(f)) formations.push(f);
  }
  const style = rng.weighted(COACH_STYLES, (s) => COACH.styleTaste[s]);
  const age = spec.age ?? rng.int(COACH.ageRange[0], COACH.ageRange[1]);
  const ovr = coachOvr({ attrs });
  const coach: Coach = {
    id: state.nextCoachId++,
    firstName,
    lastName,
    regionId: region.id,
    birthYear: spec.season - age,
    attrs,
    reputation: spec.interim ? COACH.interimReputation : clamp(Math.round(reputationFor(ovr) + rng.normal(0, 5)), 5, 99),
    style,
    formations,
    teamId: null,
    contract: { salary: 0, expiresSeason: spec.season },
    retired: false,
    ...(spec.interim ? { interim: true } : {}),
    career: [],
    trophies: [],
  };
  state.coaches[coach.id] = coach;
  return coach;
}

/** Country of a club (for coach nationality). */
export function teamCountry(team: Team): string {
  return LEAGUE_BY_ID[team.leagueId]?.country ?? 'it';
}

/** Puts a coach in charge of a club with the given contract. */
export function appointCoach(state: GameState, coach: Coach, teamId: number, salary: number, expiresSeason: number): void {
  const team = state.teams[teamId];
  coach.teamId = teamId;
  coach.contract = { salary, expiresSeason };
  team.coachId = coach.id;
  // He brings his ideas: the team starts learning his favourite formation.
  const fav = coach.formations[0];
  if (fav) team.familiarity = { ...(team.familiarity ?? {}), [fav]: Math.max(team.familiarity?.[fav] ?? 0, 75) };
  coach.career.push({
    season: state.meta.season,
    teamId,
    leagueId: team.leagueId,
    played: 0,
    points: 0,
    ...(state.meta.phase === 'regular' && state.fixtures.some((f) => f.season === state.meta.season && f.result !== null) ? { midSeason: true } : {}),
  });
}

/** A caretaker from the club's youth staff, until the end of the season. */
export function appointInterim(state: GameState, teamId: number, rng: Rng): Coach {
  const team = state.teams[teamId];
  const coach = generateCoach(state, rng, {
    regionId: teamCountry(team),
    ovr: COACH.interimOvr + rng.int(-4, 6) + Math.round(team.reputation / 20),
    season: state.meta.season,
    interim: true,
    age: rng.int(38, 58),
  });
  const salary = roundMoney(coachSalary(COACH.interimReputation, teamEcon(team)));
  appointCoach(state, coach, teamId, salary, state.meta.season);
  return coach;
}

/** Overall a new club coach should have at creation. */
function targetOvr(team: Team, rng: Rng): number {
  return clamp(Math.round(COACH.ovrBase + COACH.ovrPerRep * team.reputation + rng.normal(0, COACH.ovrNoise)), 30, 92);
}

/** Free coaches currently on the market. */
export function freeCoaches(state: Pick<GameState, 'coaches'>): Coach[] {
  return Object.values(state.coaches).filter((c) => !c.retired && c.teamId === null && !c.interim);
}

/** Tops up the pool of free coaches. */
export function refillFreeCoaches(state: GameState, rng: Rng): void {
  const want = Math.max(COACH.freePoolMin, Math.round(state.teams.length * COACH.freePoolShare));
  const have = freeCoaches(state).length;
  for (let i = have; i < want; i++) {
    const team = rng.pick(state.teams);
    const region = pickRegion(rng, teamCountry(team), 0.6);
    const ovr = targetOvr(team, rng) - rng.int(0, 6);
    const c = generateCoach(state, rng, { regionId: region.id, ovr, season: state.meta.season });
    c.contract = { salary: 0, expiresSeason: state.meta.season - 1 };
  }
}

/**
 * Gives every club a coach (new games and old saves) and fills the market
 * of free coaches.
 */
export function ensureCoaches(state: GameState, rng: Rng, keepFormations = false): void {
  state.coaches ??= {};
  state.nextCoachId ??= 1;
  for (const team of state.teams) {
    if (teamCoach(state, team.id)) continue;
    const region = pickRegion(rng, teamCountry(team), 0.85);
    const coach = generateCoach(state, rng, { regionId: region.id, ovr: targetOvr(team, rng), season: state.meta.season });
    // Prefer the formation the club already plays.
    if (keepFormations && !coach.formations.includes(team.tactics.formation) && rng.chance(0.5)) coach.formations[0] = team.tactics.formation;
    const years = rng.int(0, 2);
    appointCoach(state, coach, team.id, coachSalary(coach.reputation, teamEcon(team)), state.meta.season + years);
  }
  refillFreeCoaches(state, rng);
}

// ---------------------------------------------------------------------------
// Tactical choices
// ---------------------------------------------------------------------------

const OUTFIELD_ATTRS: AttributeKey[] = [
  'pace', 'stamina', 'strength', 'finishing', 'longShots', 'heading', 'passing', 'vision', 'crossing', 'dribbling', 'ballControl', 'tackling', 'marking', 'positioning', 'composure',
];

/** How well a group of players suits a style, 0-1. */
export function styleFit(style: CoachStyle, players: readonly Player[]): number {
  if (style === 'equilibrato') return COACH.balancedFit;
  const outfield = players.filter((p) => p.position !== 'GK');
  if (outfield.length === 0) return 0.5;
  let all = 0;
  let own = 0;
  const keys = COACH.styleAttrs[style];
  for (const p of outfield) {
    let a = 0;
    for (const k of OUTFIELD_ATTRS) a += p.attrs[k];
    all += a / OUTFIELD_ATTRS.length;
    let o = 0;
    for (const k of keys) o += p.attrs[k];
    own += o / keys.length;
  }
  const norm = COACH.styleNorm[style];
  return clamp(0.5 + ((own - all) / outfield.length - norm.offset) / norm.spread, 0, 1);
}

/** Style the coach plays with this group of players. */
export function chooseStyle(coach: Coach | null, players: readonly Player[]): CoachStyle {
  if (!coach) return 'equilibrato';
  const stubborn = 1 - coach.attrs.adaptability / 100;
  let best: CoachStyle = coach.style;
  let bestV = -Infinity;
  for (const s of COACH_STYLES) {
    const v = styleFit(s, players) + (s === coach.style ? COACH.ownStyleBonus * stubborn + 0.05 : 0);
    if (v > bestV) {
      bestV = v;
      best = s;
    }
  }
  return best;
}

/** Bonus a coach gives his favourite formations when choosing one. */
export function formationPreference(coach: Coach | null, formation: FormationId): number {
  if (!coach) return 0;
  const i = coach.formations.indexOf(formation);
  if (i < 0) return 0;
  return (COACH.formationBonus[i] ?? 0) * (1 - (coach.attrs.adaptability / 100) * 0.8);
}

/** How much familiarity weighs on the choice of formation (it grows fast with matches played). */
function familiarityFactor(team: Team, formation: FormationId): number {
  const fam = team.familiarity?.[formation] ?? TEAM_TRAINING.familiarityDefault;
  return 1 - (0.5 * TEAM_TRAINING.familiarityPenalty * (100 - fam)) / 100;
}

/**
 * The coach's choice for the next match: formation (his favourites, the
 * squad's strengths, what the team knows), starting XI, bench and style.
 */
export function coachTactics(state: Pick<GameState, 'coaches' | 'teams'>, team: Team, squad: Player[], formations: readonly FormationId[] = FORMATION_IDS): Tactics {
  const coach = teamCoach(state, team.id);
  const prev = team.tactics?.lineup ?? [];
  const previous = new Set(prev.filter((id): id is number => id !== null));
  const choice = bestLineup(squad, formations, previous, (f, score) => score * familiarityFactor(team, f) + formationPreference(coach, f));
  const starters = choice.lineup.map((id) => squad.find((p) => p.id === id)).filter((p): p is Player => p !== undefined);
  return {
    formation: choice.formation,
    lineup: choice.lineup,
    bench: pickBench(squad, choice.lineup),
    autoLineup: true,
    style: chooseStyle(coach, starters),
  };
}

/** Formation the coach would play with the club's current squad (UI, previews). */
export function coachPlan(state: GameState, teamId: number): Tactics {
  const team = state.teams[teamId];
  return coachTactics(state, team, teamPlayers(state, teamId).filter((p) => p.squad !== 'youth' && isAvailable(p)));
}

/** Match multipliers from the coach: quality (tactics, motivation) and style. */
export function coachBoost(coach: Coach | null, style: CoachStyle | undefined, players: readonly Player[]): UnitBoost {
  if (!coach) return { attack: 1, midfield: 1, defense: 1 };
  const quality = 0.7 * coach.attrs.tactics + 0.3 * coach.attrs.motivation;
  const q = 1 + COACH.qualityImpact * (quality - 60);
  const s = style ?? coach.style;
  const vec = COACH.styles[s];
  const strength = 0.4 + 0.6 * styleFit(s, players);
  const f = (x: number) => q * (1 + (x - 1) * strength);
  return { attack: f(vec.attack), midfield: f(vec.midfield), defense: f(vec.defense) };
}

/** Extra fitness recovered per day (preparazione atletica). */
export function coachRecovery(coach: Coach | null): number {
  return coach ? COACH.recoveryPerPoint * (coach.attrs.fitness - 60) : 0;
}

/** Injury risk multiplier (preparazione atletica). */
export function coachInjury(coach: Coach | null): number {
  return coach ? clamp(1 - COACH.injuryPerPoint * (coach.attrs.fitness - 60), 0.7, 1.3) : 1;
}

/** Card multiplier (disciplina). */
export function coachCards(coach: Coach | null): number {
  return coach ? clamp(1 - COACH.cardsPerPoint * (coach.attrs.discipline - 60), 0.65, 1.35) : 1;
}

/** Growth multiplier of young players (sviluppo giovani). */
export function coachGrowth(coach: Coach | null): number {
  return coach ? clamp(1 + COACH.youthGrowthPerPoint * (coach.attrs.youth - 60), 0.7, 1.35) : 1;
}

/** Fatigue multiplier of the style played. */
export function styleFatigue(style: CoachStyle | undefined): number {
  return style === 'pressing' ? COACH.pressingFatigue : 1;
}

/** Number of formation slots (sanity helper for the UI). */
export function slotsOf(formation: FormationId): number {
  return FORMATIONS[formation].length;
}

import { ECONOMY, POSITION_WEIGHTS } from './config';
import type { Attributes, Player, Position } from './types';

export function clampRating(x: number): number {
  return Math.max(1, Math.min(99, Math.round(x)));
}

/** OVR weights as arrays (faster than walking the object every time). */
const WEIGHT_LIST = Object.fromEntries(
  (Object.keys(POSITION_WEIGHTS) as Position[]).map((r) => [r, Object.entries(POSITION_WEIGHTS[r]) as [keyof Attributes, number][]]),
) as Record<Position, [keyof Attributes, number][]>;

/** Overall rating for a set of attributes played in a given position. */
export function computeOvr(attrs: Attributes, pos: Position): number {
  let sum = 0;
  const list = WEIGHT_LIST[pos];
  for (let i = 0; i < list.length; i++) sum += attrs[list[i][0]] * list[i][1];
  return Math.round(sum);
}

/** Shooting quality used by the match engine (who shoots, how well). */
export function shotSkill(a: Attributes): number {
  return 0.6 * a.finishing + 0.25 * a.composure + 0.15 * a.longShots;
}

/** Penalty kicks. */
export function penaltySkill(a: Attributes): number {
  return 0.6 * a.finishing + 0.4 * a.composure;
}

/** Chance of providing the last pass. */
export function assistSkill(a: Attributes): number {
  return 0.45 * a.passing + 0.35 * a.vision + 0.2 * a.crossing;
}

export function goalkeeping(a: Attributes): number {
  return 0.4 * a.reflexes + 0.35 * a.diving + 0.25 * a.handling;
}

export function playerOvr(p: Player): number {
  return computeOvr(p.attrs, p.position);
}

export function ageOf(p: Pick<Player, 'birthYear'>, season: number): number {
  return season - p.birthYear;
}

/** Rounds money to 2 significant-ish digits, to look like real figures. */
export function roundMoney(x: number): number {
  if (x <= 0) return 0;
  const magnitude = Math.pow(10, Math.max(2, Math.floor(Math.log10(x)) - 1));
  return Math.round(x / magnitude) * magnitude;
}

function ageFactor(age: number): number {
  for (const b of ECONOMY.valueAgeFactors) if (age <= b.maxAge) return b.factor;
  return ECONOMY.valueAgeFactors[ECONOMY.valueAgeFactors.length - 1].factor;
}

/** Market value; `factor` reflects the economy of the player's league (1 = Serie A). */
export function marketValue(ovr: number, potential: number, age: number, factor = 1): number {
  const base = ECONOMY.valueAt60 * Math.exp(ECONOMY.valueGrowthPerPoint * (ovr - 60));
  const upside = age <= 24 ? Math.max(0, potential - ovr) : 0;
  const v = base * ageFactor(age) * (1 + ECONOMY.valuePotentialPerPoint * upside) * factor;
  return roundMoney(Math.max(ECONOMY.minValue * Math.min(1, factor), v));
}

/** Yearly salary a player expects for his level and age; `factor` = league wage factor. */
export function salaryDemand(ovr: number, age: number, factor = 1): number {
  let s = ECONOMY.salaryAt60 * Math.exp(ECONOMY.salaryGrowthPerPoint * (ovr - 60));
  if (age >= 30) s *= 1 + ECONOMY.salaryVeteranBonus;
  if (age <= 19) s *= 0.6;
  s *= factor;
  return roundMoney(Math.max(ECONOMY.absoluteMinSalary, Math.hypot(ECONOMY.minSalary * factor, s)));
}

export function updateValue(p: Player, season: number, factor = 1): void {
  p.value = marketValue(playerOvr(p), p.potential, ageOf(p, season), factor);
}

/** Players from the strongest to the weakest (each OVR is computed once). */
export function strongestFirst(players: readonly Player[]): Player[] {
  return players
    .map((p) => ({ p, ovr: playerOvr(p) }))
    .sort((a, b) => b.ovr - a.ovr)
    .map((x) => x.p);
}

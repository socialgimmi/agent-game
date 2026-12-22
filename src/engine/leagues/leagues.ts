/**
 * League definitions and promotion/relegation rules.
 *
 * League names are generic descriptions of the divisions; change them here if
 * needed. The numbers that balance them (strength, reputation, economy) are in
 * LEAGUE_NUMBERS, in config.ts.
 */

import { LEAGUE_NUMBERS } from '../config';

export interface LeagueDef {
  id: string;
  name: string;
  /** Short label for tables and chips. */
  short: string;
  /** Country (region id). */
  country: string;
  /** 1 = top flight. */
  level: number;
  /** Teams per group. */
  teams: number;
  /** Number of parallel groups (Serie C has 3). */
  groups: number;
  /** Times each pair meets (2 = home and away, 4 = Croatian format). */
  cycles: number;
  /**
   * Average starting-XI OVR of the weakest and strongest club at creation.
   * Lower divisions start close to the equilibrium reached after a few
   * seasons, when reserves of bigger clubs move down (see README).
   */
  strength: [number, number];
  /** Reputation (0-100) of the smallest and biggest club at creation. */
  reputation: [number, number];
  /**
   * Economic weight of the league (1 = reference Serie A). TV money, tickets,
   * prizes and costs scale with it; wages and market values follow it too
   * (with a softer curve, see ECONOMY in config.ts).
   */
  econ: number;
  /** Share of players from the home country. */
  homeShare: number;
}

const FORMATS: readonly Omit<LeagueDef, 'strength' | 'reputation' | 'econ' | 'homeShare'>[] = [
  { id: 'it1', name: 'Serie A', short: 'ITA 1', country: 'it', level: 1, teams: 20, groups: 1, cycles: 2 },
  { id: 'it2', name: 'Serie B', short: 'ITA 2', country: 'it', level: 2, teams: 20, groups: 1, cycles: 2 },
  { id: 'it3', name: 'Serie C', short: 'ITA 3', country: 'it', level: 3, teams: 20, groups: 3, cycles: 2 },
  { id: 'it4', name: 'Serie D', short: 'ITA 4', country: 'it', level: 4, teams: 18, groups: 4, cycles: 2 },
  { id: 'it5', name: 'Eccellenza', short: 'ITA 5', country: 'it', level: 5, teams: 16, groups: 4, cycles: 2 },
  { id: 'en1', name: 'Premier Division', short: 'ENG 1', country: 'en', level: 1, teams: 20, groups: 1, cycles: 2 },
  { id: 'en2', name: 'Championship', short: 'ENG 2', country: 'en', level: 2, teams: 24, groups: 1, cycles: 2 },
  { id: 'en3', name: 'League One', short: 'ENG 3', country: 'en', level: 3, teams: 24, groups: 1, cycles: 2 },
  { id: 'en4', name: 'League Two', short: 'ENG 4', country: 'en', level: 4, teams: 24, groups: 1, cycles: 2 },
  { id: 'fr1', name: 'Division 1', short: 'FRA 1', country: 'fr', level: 1, teams: 18, groups: 1, cycles: 2 },
  { id: 'fr2', name: 'Division 2', short: 'FRA 2', country: 'fr', level: 2, teams: 18, groups: 1, cycles: 2 },
  { id: 'fr3', name: 'Division 3', short: 'FRA 3', country: 'fr', level: 3, teams: 18, groups: 1, cycles: 2 },
  { id: 'de1', name: 'Bundesliga', short: 'GER 1', country: 'de', level: 1, teams: 18, groups: 1, cycles: 2 },
  { id: 'de2', name: '2. Bundesliga', short: 'GER 2', country: 'de', level: 2, teams: 18, groups: 1, cycles: 2 },
  { id: 'de3', name: '3. Liga', short: 'GER 3', country: 'de', level: 3, teams: 20, groups: 1, cycles: 2 },
  { id: 'es1', name: 'Primera División', short: 'ESP 1', country: 'es', level: 1, teams: 20, groups: 1, cycles: 2 },
  { id: 'es2', name: 'Segunda División', short: 'ESP 2', country: 'es', level: 2, teams: 22, groups: 1, cycles: 2 },
  { id: 'es3', name: 'Tercera División', short: 'ESP 3', country: 'es', level: 3, teams: 20, groups: 2, cycles: 2 },
  { id: 'hr1', name: 'Prva Liga', short: 'CRO 1', country: 'hr', level: 1, teams: 10, groups: 1, cycles: 4 },
  { id: 'gr1', name: 'Super League', short: 'GRE 1', country: 'gr', level: 1, teams: 14, groups: 1, cycles: 2 },
  { id: 'nl1', name: 'Eredivisie', short: 'NED 1', country: 'nl', level: 1, teams: 18, groups: 1, cycles: 2 },
  { id: 'pt1', name: 'Primeira Liga', short: 'POR 1', country: 'pt', level: 1, teams: 18, groups: 1, cycles: 2 },
  { id: 'tr1', name: 'Süper Lig', short: 'TUR 1', country: 'tr', level: 1, teams: 18, groups: 1, cycles: 2 },
];

export const LEAGUES: readonly LeagueDef[] = FORMATS.map((l) => ({ ...l, ...LEAGUE_NUMBERS[l.id] }));

export const LEAGUE_BY_ID: Record<string, LeagueDef> = Object.fromEntries(LEAGUES.map((l) => [l.id, l]));

/** Group labels for leagues split in groups. */
export const GROUP_LABELS = ['A', 'B', 'C', 'D'];

/** Competition id of a league (and group). */
export function competitionIdOf(leagueId: string, group?: string | null): string {
  return group ? `${leagueId}-${group}` : leagueId;
}

/** League id of a competition id. */
export function leagueOfCompetition(competitionId: string): string {
  return competitionId.split('-')[0];
}

/** Rounds of a league's regular season. */
export function leagueRounds(l: LeagueDef): number {
  return (l.teams - 1) * l.cycles;
}

/** The longest season defines the number of global matchdays. */
export const SEASON_DAYS = Math.max(...LEAGUES.map(leagueRounds));

/** Global matchday of a league round: rounds are spread evenly over the season. */
export function dayOfRound(l: LeagueDef, round: number): number {
  const R = leagueRounds(l);
  if (R <= 1) return 1;
  return Math.round(1 + ((round - 1) * (SEASON_DAYS - 1)) / (R - 1));
}

// ---------------------------------------------------------------------------
// Promotion and relegation
// ---------------------------------------------------------------------------

export interface PlayoffSpec {
  /** Final positions that qualify (in each group for grouped leagues). */
  positions: number[];
  /** Extra qualifiers: best teams in this position across groups (Serie C). */
  bestOfPosition?: { position: number; count: number };
  /** Legs of each round before the final, and of the final. */
  legs: 1 | 2;
  finalLegs: 1 | 2;
  /** Level aggregate: the better-placed team goes through ('seed') or penalties. */
  tieBreak: 'seed' | 'penalties';
  /** Final on neutral ground (single-leg finals). */
  neutralFinal?: boolean;
  name: string;
}

export interface MovementRule {
  upper: string;
  lower: string;
  /** Bottom N of the upper league (of each group) go down directly. */
  relegateDirect: number;
  /** Grouped upper leagues: further relegations, the worst records among the next position of every group. */
  relegateWorst?: number;
  /** Top N of the lower league (of each group) go up directly. */
  promoteDirect: number;
  /** Lower-league playoff: its winner goes up (or plays the barrage). */
  lowerPlayoff?: PlayoffSpec;
  /** Upper-league playout between two positions: the loser goes down. */
  upperPlayout?: { positions: [number, number]; legs: 2; tieBreak: 'seed' | 'penalties'; name: string };
  /** Barrage between an upper-league position and the lower playoff winner (or a lower position). */
  barrage?: { upperPosition: number; lowerPosition?: number; legs: 2; name: string };
}

/**
 * Real-world formats (simplified where the real one needs leagues that are
 * not simulated). The lowest simulated division of each country has no
 * relegation: the leagues below it are not part of the game.
 */
export const MOVEMENTS: readonly MovementRule[] = [
  {
    upper: 'it1',
    lower: 'it2',
    relegateDirect: 3,
    promoteDirect: 2,
    lowerPlayoff: { positions: [3, 4, 5, 6, 7, 8], legs: 2, finalLegs: 2, tieBreak: 'seed', name: 'Playoff Serie B' },
  },
  {
    upper: 'it2',
    lower: 'it3',
    relegateDirect: 3,
    promoteDirect: 1,
    upperPlayout: { positions: [16, 17], legs: 2, tieBreak: 'seed', name: 'Playout Serie B' },
    lowerPlayoff: { positions: [2, 3], bestOfPosition: { position: 4, count: 2 }, legs: 2, finalLegs: 2, tieBreak: 'seed', name: 'Playoff Serie C' },
  },
  {
    // Three groups above, four below: the last of each group and the worst of the second-last.
    upper: 'it3',
    lower: 'it4',
    relegateDirect: 1,
    relegateWorst: 1,
    promoteDirect: 1,
  },
  { upper: 'it4', lower: 'it5', relegateDirect: 2, promoteDirect: 2 },
  {
    upper: 'en1',
    lower: 'en2',
    relegateDirect: 3,
    promoteDirect: 2,
    lowerPlayoff: { positions: [3, 4, 5, 6], legs: 2, finalLegs: 1, tieBreak: 'penalties', neutralFinal: true, name: 'Play-off Championship' },
  },
  {
    upper: 'en2',
    lower: 'en3',
    relegateDirect: 3,
    promoteDirect: 2,
    lowerPlayoff: { positions: [3, 4, 5, 6], legs: 2, finalLegs: 1, tieBreak: 'penalties', neutralFinal: true, name: 'Play-off League One' },
  },
  {
    upper: 'en3',
    lower: 'en4',
    relegateDirect: 4,
    promoteDirect: 3,
    lowerPlayoff: { positions: [4, 5, 6, 7], legs: 2, finalLegs: 1, tieBreak: 'penalties', neutralFinal: true, name: 'Play-off League Two' },
  },
  {
    upper: 'fr1',
    lower: 'fr2',
    relegateDirect: 2,
    promoteDirect: 2,
    lowerPlayoff: { positions: [3, 4, 5], legs: 1, finalLegs: 1, tieBreak: 'penalties', name: 'Play-off Division 2' },
    barrage: { upperPosition: 16, legs: 2, name: 'Barrage' },
  },
  {
    upper: 'fr2',
    lower: 'fr3',
    relegateDirect: 3,
    promoteDirect: 2,
    lowerPlayoff: { positions: [3, 4, 5, 6], legs: 1, finalLegs: 1, tieBreak: 'penalties', name: 'Play-off Division 3' },
  },
  {
    upper: 'de1',
    lower: 'de2',
    relegateDirect: 2,
    promoteDirect: 2,
    barrage: { upperPosition: 16, lowerPosition: 3, legs: 2, name: 'Relegationsspiel' },
  },
  {
    upper: 'de2',
    lower: 'de3',
    relegateDirect: 2,
    promoteDirect: 2,
    barrage: { upperPosition: 16, lowerPosition: 3, legs: 2, name: 'Relegationsspiel 2. Bundesliga' },
  },
  {
    upper: 'es1',
    lower: 'es2',
    relegateDirect: 3,
    promoteDirect: 2,
    lowerPlayoff: { positions: [3, 4, 5, 6], legs: 2, finalLegs: 2, tieBreak: 'seed', name: 'Play-off de ascenso' },
  },
  {
    upper: 'es2',
    lower: 'es3',
    relegateDirect: 3,
    promoteDirect: 1,
    lowerPlayoff: { positions: [2, 3, 4], legs: 2, finalLegs: 2, tieBreak: 'seed', name: 'Play-off de ascenso Tercera' },
  },
];

export type Zone = 'promotion' | 'playoff' | 'playout' | 'relegation' | null;

/** Table zone of each position (1-based) of a league, for colouring tables. */
export function zonesOf(leagueId: string): (pos: number, size: number) => Zone {
  const down = MOVEMENTS.find((m) => m.upper === leagueId);
  const up = MOVEMENTS.find((m) => m.lower === leagueId);
  return (pos, size) => {
    if (up && pos <= up.promoteDirect) return 'promotion';
    if (up?.lowerPlayoff && (up.lowerPlayoff.positions.includes(pos) || up.lowerPlayoff.bestOfPosition?.position === pos)) return 'playoff';
    if (up?.barrage?.lowerPosition === pos) return 'playoff';
    if (down && pos > size - down.relegateDirect) return 'relegation';
    if (down?.relegateWorst && pos === size - down.relegateDirect) return 'playout';
    if (down?.upperPlayout?.positions.includes(pos)) return 'playout';
    if (down?.barrage?.upperPosition === pos) return 'playout';
    return null;
  };
}

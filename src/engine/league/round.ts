/**
 * Season progression on the shared calendar of matchdays: playing a day,
 * applying its consequences (statistics, injuries, suspensions, fitness,
 * money, academy training, market) to the game state.
 *
 * The user's league is simulated with the full engine (commentary, viewable
 * matches); the other leagues with the quick engine.
 *
 * These functions MUTATE the state they receive.
 */

import { FATIGUE, FINANCE, MATCH, TRAINING } from '../config';
import { advanceEurope, euroMatchMoney, isEuroComp, settleTie } from '../europe/europe';
import { formFactor, processDayFinances } from '../finance/finance';
import { internationalBreak, winterTournament } from '../intl/intl';
import { fatigueMultiplier, injuryMultiplier, practiseFormation, recoveryBonus, trainFirstTeams, unitBoost } from '../training/training';
import { SEASON_DAYS } from '../leagues/leagues';
import { cpuMarketDay } from '../market/cpu';
import { matchTactics, sideFromTactics, withCoach } from '../match/prepare';
import { coachInjury, coachRecovery, styleFatigue, teamCoach } from '../coach/coach';
import { cpuCoachReview, recordCoachResult } from '../coach/market';
import { advanceCups, cupMatchMoney, isCupComp, settleCupTie } from '../cup/cup';
import { checkCelebrations } from '../season/review';
import { quickSimulateMatch } from '../match/quick';
import { simulateMatch } from '../match/simulate';
import { Rng } from '../rng';
import type { Fixture, GameState, MatchResult, Player, PlayerMatchLine, PlayerSeasonStats, StandingRow } from '../types';
import { trainAcademies } from '../youth/academy';
import { squadOf, teamCompetition } from './game';
import { computeStandings } from './standings';

/** Competition the user's club plays in this season. */
export function userCompetition(state: GameState): string {
  return teamCompetition(state.teams[state.meta.userTeamId]);
}

/** Fixtures of the current season, of one competition (default: the user's). */
export function seasonFixtures(state: GameState, competitionId: string = userCompetition(state)): Fixture[] {
  return state.fixtures.filter((f) => f.season === state.meta.season && f.competitionId === competitionId);
}

/** Next unplayed fixture of the user's club in any competition (league or European). */
export function nextUserFixture(state: GameState): Fixture | null {
  const userId = state.meta.userTeamId;
  let best: Fixture | null = null;
  for (const f of state.fixtures) {
    if (f.season !== state.meta.season || f.result !== null || (f.homeId !== userId && f.awayId !== userId)) continue;
    if (!best || f.day < best.day) best = f;
  }
  return best;
}

/** Next round of a competition (default: the user's), or null when it is over. */
export function nextRound(state: GameState, competitionId?: string): number | null {
  let min: number | null = null;
  for (const f of seasonFixtures(state, competitionId)) {
    if (f.result === null && (min === null || f.round < min)) min = f.round;
  }
  return min;
}

export function totalRounds(state: GameState, competitionId?: string): number {
  return seasonFixtures(state, competitionId).reduce((m, f) => Math.max(m, f.round), 0);
}

/** Next matchday of the global calendar, or null at the end of the season. */
export function nextDay(state: GameState): number | null {
  let min: number | null = null;
  for (const f of state.fixtures) {
    if (f.season === state.meta.season && f.result === null && (min === null || f.day < min)) min = f.day;
  }
  return min;
}

/** True for league competitions (not cups or European competitions). */
export function isLeagueComp(competitionId: string): boolean {
  return !isEuroComp(competitionId) && !isCupComp(competitionId);
}

/** Per-fixture RNG: results do not depend on the order matches are simulated. */
function fixtureRng(state: GameState, f: Fixture): Rng {
  return Rng.fromSeed(`${state.meta.seed}:match:${f.season}:${f.id}`);
}

function statLine(p: Player, season: number, competitionId: string, teamId: number): PlayerSeasonStats {
  let s = p.stats.find((x) => x.season === season && x.competitionId === competitionId && x.teamId === teamId);
  if (!s) {
    s = {
      season,
      competitionId,
      teamId,
      appearances: 0,
      starts: 0,
      minutes: 0,
      goals: 0,
      assists: 0,
      shots: 0,
      yellowCards: 0,
      redCards: 0,
      cleanSheets: 0,
      goalsConceded: 0,
      saves: 0,
      ratingSum: 0,
    };
    p.stats.push(s);
  }
  return s;
}

function addLine(p: Player, line: PlayerMatchLine, result: MatchResult): void {
  const s = statLine(p, result.season, result.competitionId, line.teamId);
  s.appearances++;
  if (line.started) s.starts++;
  s.minutes += line.minutes;
  s.goals += line.goals;
  s.assists += line.assists;
  s.shots += line.shots;
  s.yellowCards += line.yellow;
  s.redCards += line.red;
  s.saves += line.saves;
  s.ratingSum += line.rating;
  if (line.role === 'POR') {
    s.goalsConceded += line.goalsConceded;
    if (line.goalsConceded === 0 && line.minutes >= 60) s.cleanSheets++;
  }
}

/** Fitness cost of a match for one player. */
export function matchFatigue(p: Player, minutes: number): number {
  const relief = Math.max(0, Math.min(0.6, (p.attrs.stamina - 50) * FATIGUE.physicalRelief));
  const roleFactor = p.role === 'POR' ? FATIGUE.goalkeeperFactor : 1;
  return (FATIGUE.matchCost * (1 - relief) * roleFactor * minutes) / 90;
}

/** Applies one match result to fixture, results archive and players. */
export function applyResult(state: GameState, fixture: Fixture, result: MatchResult, rng: Rng, keepReport = true): void {
  fixture.result = { homeGoals: result.homeGoals, awayGoals: result.awayGoals };
  // Detailed reports are kept for the user's matches and league only (they are large).
  if (keepReport) state.results[fixture.id] = result;
  // European competitions have their own disciplinary count: yellow cards do not add up with the league ones.
  const euro = isEuroComp(fixture.competitionId);

  for (const line of result.players) {
    const p = state.players[line.playerId];
    if (!p) continue;
    addLine(p, line, result);
    const team = state.teams[line.teamId];
    p.fitness = Math.max(0, p.fitness - matchFatigue(p, line.minutes) * fatigueMultiplier(team) * styleFatigue(team?.tactics.style));

    // Discipline: a red card means a ban (one match for a second yellow);
    // otherwise yellow cards accumulate towards a one-match ban.
    if (line.red > 0) {
      const secondYellow = result.events.some((e) => e.type === 'red' && e.playerId === p.id && e.secondYellow);
      p.suspension += secondYellow ? 1 : rng.int(MATCH.redBanMatches[0], MATCH.redBanMatches[1]);
    } else if (line.yellow > 0 && !euro) {
      p.yellowAccum += line.yellow;
      if (p.yellowAccum >= MATCH.yellowsForBan) {
        p.yellowAccum -= MATCH.yellowsForBan;
        p.suspension += 1;
      }
    }
  }
  for (const e of result.events) {
    if (e.type !== 'injury' || !e.injury) continue;
    const p = state.players[e.playerId];
    if (!p) continue;
    // Keep the longer injury if a player was already hurt (cannot normally happen).
    if (!p.injury || p.injury.matchesRemaining < e.injury.matchesRemaining) p.injury = { ...e.injury };
  }
}

/**
 * Time passes: injuries heal and bans are served for the players of clubs
 * that played (`teamsPlayed`); free agents heal every day. Called after the
 * day's matches are simulated and BEFORE their results are applied, so a new
 * injury or ban is not reduced by the match in which it happened.
 */
export function passRound(state: GameState, teamsPlayed?: Set<number>): void {
  for (const p of Object.values(state.players)) {
    if (p.retired) continue;
    const played = !teamsPlayed || p.teamId === null || teamsPlayed.has(p.teamId);
    if (!played) continue;
    if (p.injury) {
      p.injury.matchesRemaining--;
      if (p.injury.matchesRemaining <= 0) p.injury = null;
    }
    // Only players at a club serve bans (free agents keep them for later).
    if (p.suspension > 0 && p.teamId !== null) p.suspension--;
  }
}

/**
 * Rest after the day: everyone recovers some fitness (more with a good
 * training centre, less with hard training). `share` is the part of a full
 * rest period until the next matchday (0.5 between a weekend and a midweek
 * European night).
 */
export function recover(state: GameState, share = 1): void {
  for (const p of Object.values(state.players)) {
    if (p.retired) continue;
    const team = p.teamId !== null ? state.teams[p.teamId] : undefined;
    const level = team ? team.finances.trainingLevel : 1;
    const gain = FATIGUE.recoveryPerRound + FINANCE.trainingRecoveryBonus * (level - 1) + recoveryBonus(team) + (team ? coachRecovery(teamCoach(state, team.id)) : 0);
    p.fitness = Math.min(100, p.fitness + gain * share);
    if (p.injury) p.fitness = Math.max(p.fitness, FATIGUE.minFitness);
  }
}

function injuryFactor(state: GameState, teamId: number): number {
  const team = state.teams[teamId];
  return Math.max(0.5, 1 - FINANCE.trainingInjuryReduction * (team.finances.trainingLevel - 1)) * injuryMultiplier(team) * coachInjury(teamCoach(state, teamId));
}

/** Plays every fixture of the next matchday. Returns the day played, or null at the end. */
export function playDay(state: GameState): number | null {
  const day = nextDay(state);
  if (day === null) return null;
  const fixtures = state.fixtures.filter((f) => f.season === state.meta.season && f.day === day && f.result === null);
  const userId = state.meta.userTeamId;
  const userComp = userCompetition(state);
  // League matchdays are whole numbers; x.5 days are midweek European nights.
  const leagueDay = Number.isInteger(day);
  // The user's league and every match of the user's club get the full engine and a report.
  const detailed = (f: Fixture) => f.competitionId === userComp || f.homeId === userId || f.awayId === userId;

  // 1. Pick lineups and simulate (on the state as it is before the day).
  const played: { fixture: Fixture; result: MatchResult; rng: Rng }[] = [];
  const teamsPlayed = new Set<number>();
  for (const f of fixtures) {
    const sides = [f.homeId, f.awayId].map((teamId) => {
      teamsPlayed.add(teamId);
      const team = state.teams[teamId];
      // The coach picks formation, lineup and style; remembered for the UI.
      const tactics = matchTactics(state, team, squadOf(state, teamId));
      team.tactics = tactics;
      const boost = unitBoost(team, tactics.formation);
      practiseFormation(team, tactics.formation);
      return { ...withCoach(state, sideFromTactics(teamId, tactics, state.players), tactics, boost), injuryFactor: injuryFactor(state, teamId) };
    });
    const rng = fixtureRng(state, f);
    const ctx = { fixtureId: f.id, competitionId: f.competitionId, season: f.season, round: f.round, neutral: f.neutral };
    const result = detailed(f) ? simulateMatch(sides[0], sides[1], rng, ctx) : quickSimulateMatch(sides[0], sides[1], rng, ctx);
    played.push({ fixture: f, result, rng });
  }

  // 2. Time passes (injuries heal, bans served).
  passRound(state, teamsPlayed);

  // 3. Consequences of the new matches (stats, fatigue, new injuries and bans).
  for (const { fixture, result, rng } of played) {
    applyResult(state, fixture, result, rng, detailed(fixture));
    settleTie(state, fixture);
    settleCupTie(state, fixture);
    if (isLeagueComp(fixture.competitionId)) {
      const h = result.homeGoals;
      const a = result.awayGoals;
      recordCoachResult(state, fixture.homeId, h > a ? 3 : h === a ? 1 : 0);
      recordCoachResult(state, fixture.awayId, a > h ? 3 : h === a ? 1 : 0);
    }
  }
  // European competitions: next knockout rounds once a round is over.
  if (!leagueDay || played.some((x) => isEuroComp(x.fixture.competitionId))) advanceEurope(state);
  if (played.some((x) => isCupComp(x.fixture.competitionId))) advanceCups(state);

  // 4. Money: gate receipts for home teams, merchandising, TV, sponsors, wages, costs (league days);
  //    European prize money and gates.
  const forms = new Map<number, number>();
  for (const c of state.competitions.filter((x) => x.season === state.meta.season && x.type === 'league')) {
    for (const row of computeStandings(state.teams, state.fixtures, c.id, state.meta.season) as StandingRow[]) forms.set(row.teamId, formFactor(row));
  }
  const formOf = (id: number) => forms.get(id) ?? 1;
  if (leagueDay) processDayFinances(state, new Set(fixtures.filter((f) => isLeagueComp(f.competitionId)).map((f) => f.homeId)), formOf);
  for (const { fixture } of played) {
    euroMatchMoney(state, fixture, formOf);
    cupMatchMoney(state, fixture, formOf);
  }

  // 5. Training sessions (academies and first teams), international breaks, Africa Cup.
  if (leagueDay && day % TRAINING.everyRounds === 0) {
    const sessions = Math.max(1, Math.floor(SEASON_DAYS / TRAINING.everyRounds));
    trainAcademies(state, Rng.fromSeed(`${state.meta.seed}:training:${state.meta.season}:${day}`), sessions);
    trainFirstTeams(state, Rng.fromSeed(`${state.meta.seed}:team-training:${state.meta.season}:${day}`), sessions);
  }
  if (leagueDay) {
    internationalBreak(state, day);
    winterTournament(state, day);
    // CPU clubs well below expectations may change coach.
    cpuCoachReview(state, day);
  }
  // Trophies won by the user's club today (league title clinched, cup finals).
  checkCelebrations(state, played.map((x) => x.fixture));

  // 6. Rest until the next day (half a rest before/after a midweek night).
  const next = nextDay(state);
  recover(state, next === null ? 1 : Math.max(0.5, Math.min(1, next - day)));
  if (next === null) state.meta.phase = 'seasonOver';

  // 7. Transfer market day (only while a window is open; offers expire otherwise).
  if (leagueDay) {
    state.meta.marketDay++;
    cpuMarketDay(state, Rng.fromSeed(`${state.meta.seed}:market:${state.meta.season}:${state.meta.marketDay}`));
  }
  return day;
}

/**
 * Plays matchdays until the user's club has played its next match (league or
 * European). Returns that fixture's id, or null when the user's season is
 * over (the other competitions are then completed too).
 */
export function playRound(state: GameState): number | null {
  const target = nextUserFixture(state);
  if (target === null) {
    while (playDay(state) !== null);
    return null;
  }
  while (target.result === null) {
    if (playDay(state) === null) break;
  }
  return target.id;
}

/** Plays all remaining matchdays of the season. Returns how many were played. */
export function playToEnd(state: GameState): number {
  let n = 0;
  while (playDay(state) !== null) n++;
  return n;
}

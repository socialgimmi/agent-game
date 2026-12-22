import { agentName, createAgent, DEFAULT_AGENT, type NewAgentOptions } from '../agent/agent';
import { setSeasonGoals } from '../agent/goals';
import { createRivals } from '../agent/rivals';
import { assignOtherAgents } from '../agent/recruit';
import { CALENDAR } from '../config';
import { makeSponsor, startSeasonFinances } from '../finance/finance';
import { coachTactics, ensureCoaches } from '../coach/coach';
import { scheduleCups } from '../cup/cup';
import { competitionIdOf, dayOfRound, GROUP_LABELS, LEAGUES, type LeagueDef } from '../leagues/leagues';
import { scheduleEurope } from '../europe/europe';
import { generateWorld } from '../generator/world';
import { emptyIntl, scheduleIntl } from '../intl/intl';
import { Rng } from '../rng';
import type { GameState, Player, Team } from '../types';
import { teamPlayers } from './roster';
import { buildFixtures, roundRobin } from './schedule';

export const SAVE_VERSION = 7;

export interface NewGameOptions {
  /** Only these leagues (default: all). Used by tests and quick games. */
  leagues?: readonly string[];
  seed: string;
  /** The agent's creation choices (default: a generic one, for tests). */
  agent?: NewAgentOptions;
  /** 'summer' (default): the career starts with the summer market; 'season': on the first matchday. */
  start?: 'summer' | 'season';
  saveId: string;
  saveName?: string;
  /** Timestamp (passed in so the engine stays free of clocks). */
  now: number;
}

/** First-team squad (including players on loan at the club). */
export function squadOf(state: Pick<GameState, 'players'>, teamId: number): Player[] {
  return teamPlayers(state, teamId).filter((p) => p.squad !== 'youth');
}

/** Youth academy of a club. */
export function youthOf(state: Pick<GameState, 'players'>, teamId: number): Player[] {
  return teamPlayers(state, teamId).filter((p) => p.squad === 'youth');
}

/** Players owned by a club and currently on loan elsewhere. */
export function loanedOut(state: Pick<GameState, 'players'>, teamId: number): Player[] {
  return Object.values(state.players).filter((p) => !p.retired && p.loan?.fromTeamId === teamId);
}

/** Leagues present in the game (some tests and quick games use a subset). */
export function activeLeagues(state: Pick<GameState, 'teams'>): LeagueDef[] {
  const ids = new Set(state.teams.map((t) => t.leagueId));
  return LEAGUES.filter((l) => ids.has(l.id));
}

/** Competition id of a team's current league (and group). */
export function teamCompetition(team: Pick<Team, 'leagueId' | 'group'>): string {
  return competitionIdOf(team.leagueId, team.group);
}

/**
 * Creates the fixtures and competitions of `season` for every league and
 * group, spread over the shared calendar of matchdays.
 */
export function scheduleSeason(state: GameState, season: number): void {
  let nextId = state.fixtures.reduce((m, f) => Math.max(m, f.id), 0) + 1;
  state.competitions = state.competitions.filter((c) => c.season !== season);
  for (const league of activeLeagues(state)) {
    const groups = league.groups > 1 ? GROUP_LABELS.slice(0, league.groups) : [null];
    for (const group of groups) {
      const compId = competitionIdOf(league.id, group);
      const teamIds = state.teams.filter((t) => t.leagueId === league.id && (t.group ?? null) === group).map((t) => t.id);
      if (teamIds.length < 2) continue;
      const rng = Rng.fromSeed(`${state.meta.seed}:schedule:${season}:${compId}`);
      const name = group ? `${league.name} · Girone ${group}` : league.name;
      state.competitions.push({ id: compId, name, type: 'league', season, teamIds });
      const fixtures = buildFixtures(roundRobin(teamIds, rng, league.cycles), compId, season, nextId, (r) => dayOfRound(league, r));
      nextId += fixtures.length;
      state.fixtures.push(...fixtures);
    }
  }
  // European competitions (from last season's tables) and national-team qualifiers.
  scheduleEurope(state, season, nextId);
  // National cups (after the European draw: they take the next fixture ids).
  scheduleCups(state, season);
  scheduleIntl(state, season);
}

/** Builds a complete new game. The world depends only on the seed. */
export function createGame(opts: NewGameOptions): GameState {
  const world = generateWorld(opts.seed, opts.leagues);
  const agent = createAgent(opts.agent ?? DEFAULT_AGENT, world.season);
  const state: GameState = {
    meta: {
      version: SAVE_VERSION,
      saveId: opts.saveId,
      saveName: opts.saveName ?? agentName(agent),
      seed: opts.seed,
      season: world.season,
      phase: 'offseason',
      week: 1,
      marketDay: 0,
      createdAt: opts.now,
      updatedAt: opts.now,
    },
    rngState: world.rng.getState(),
    teams: world.teams,
    players: world.players,
    nextPlayerId: world.nextPlayerId,
    competitions: [],
    fixtures: [],
    results: {},
    history: [],
    transfers: [],
    news: [],
    agent,
    shortlist: [],
    europe: [],
    intl: emptyIntl(),
    coaches: {},
    nextCoachId: 1,
    cups: [],
    reviews: [],
  };
  // Every club has a coach, who picks formation and lineup; the team knows his favourite formation.
  ensureCoaches(state, Rng.fromSeed(`${opts.seed}:allenatori`));
  for (const team of state.teams) {
    const coach = state.coaches[team.coachId!];
    team.familiarity = { [coach.formations[0]]: 100 };
    team.tactics = coachTactics(state, team, squadOf(state, team.id));
    team.familiarity = { ...team.familiarity, [team.tactics.formation]: 100 };
  }
  // Every club already has a sponsor.
  const frng = Rng.fromSeed(`${opts.seed}:finanze:${world.season}`);
  for (const t of state.teams) t.finances.sponsor = makeSponsor(state, t, frng);
  setSeasonGoals(state);
  assignOtherAgents(state, Rng.fromSeed(`${opts.seed}:procuratori`));
  createRivals(state);
  if (opts.start === 'season') {
    state.meta.phase = 'regular';
    state.meta.week = CALENDAR.summerWeeks + 1;
    scheduleSeason(state, world.season);
    startSeasonFinances(state);
  }
  return state;
}

/**
 * End of season and start of the next one.
 *
 *   regular ──(last round)──▶ seasonOver ──finishSeason()──▶ offseason ──startSeason()──▶ regular
 *
 * finishSeason: awards and history, finances (prizes, supporters, reputation),
 * loans end, then the season number moves on and the off-season happens
 * (development, retirements, CPU contracts, academies, free agents, first
 * market days). advanceMarketDay() moves the summer market forward.
 * startSeason: squads are completed and the new calendar is created.
 */

import { coachGrowth, coachTactics, teamCoach } from '../coach/coach';
import { coachesOffseason, coachesSeasonEnd } from '../coach/market';
import { closeCups } from '../cup/cup';
import { buildSeasonReview } from './review';
import { COACH, CONTRACTS, FINANCE, AGENT, GENERATION, INTL, MARKET, PRUNING, RETIREMENT, STAFF, YOUTH } from '../config';
import { closeEurope, EURO_BY_ID, euroPoints, qualifyEurope, stageReached } from '../europe/europe';
import { pruneIntl, summerTournaments } from '../intl/intl';
import { closeLeagueFinances, clubPayroll, cpuInvest, openSeasonFinances, rollLedgers, startSeasonFinances } from '../finance/finance';
import { generatePlayer, randomAge } from '../generator/player';
import { leagueContext } from '../generator/world';
import { playerEcon, teamEcon, valueFactor, wageFactor } from '../leagues/economy';
import { LEAGUE_BY_ID, leagueOfCompetition } from '../leagues/leagues';
import { activeLeagues, scheduleSeason, squadOf } from '../league/game';
import { invalidateRoster } from '../league/roster';
import { computeStandings } from '../league/standings';
import { seasonLeaders, topScorers } from '../league/stats';
import { cpuListPlayers, cpuMarketDay, type MarketDayReport } from '../market/cpu';
import { addPlayerForRole, MIN_PER_ROLE, neediestRole } from '../market/squad';
import { dropFromTactics, endLoan, transferPlayer } from '../market/transfers';
import { developPlayer, retirementChance } from '../progression/develop';
import { ageOf, playerOvr, salaryDemand, updateValue } from '../ratings';
import { Rng } from '../rng';
import { ROLES, type Fixture, type GameState, type Player, type SeasonAwards, type SeasonSummary, type TeamSeasonRecord } from '../types';
import { staffSkill } from '../agent/agency';
import { isClient } from '../agent/agent';
import { assignOtherAgents } from '../agent/recruit';
import { academyIntake, extendAcademyContracts, manageCpuAcademies } from '../youth/academy';
import { applyMovements, resolveMovements, type Tables } from './promotion';

/**
 * Each club's season record (league position, European run), kept for five
 * seasons: TV merit money, budgets and European seeding use it.
 */
function recordSeason(state: GameState, tables: Tables, euroClubs: Set<number>): void {
  const S = state.meta.season;
  const euroFix = new Map<string, Fixture[]>();
  for (const c of state.competitions.filter((x) => x.season === S && x.type === 'europe')) {
    euroFix.set(c.id, state.fixtures.filter((f) => f.season === S && f.competitionId === c.id));
    for (const id of c.teamIds) euroClubs.add(id);
  }
  for (const [compId, table] of tables) {
    const league = LEAGUE_BY_ID[leagueOfCompetition(compId)];
    table.forEach((row, i) => {
      const team = state.teams[row.teamId];
      const comp = [...euroFix.keys()].find((id) => state.competitions.some((c) => c.id === id && c.season === S && c.teamIds.includes(team.id)));
      const rec: TeamSeasonRecord = { season: S, leagueId: league?.id ?? compId, level: league?.level ?? 9, position: i + 1, size: table.length };
      if (comp) rec.euro = { compId: comp, stage: stageReached(euroFix.get(comp)!, team.id), points: euroPoints(euroFix.get(comp)!, team.id) };
      team.record = [...(team.record ?? []).filter((r) => r.season !== S), rec].slice(-5);
    });
  }
}

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

function activePlayers(state: GameState): Player[] {
  return Object.values(state.players).filter((p) => !p.retired);
}

// ---------------------------------------------------------------------------
// Awards and history
// ---------------------------------------------------------------------------

export function computeAwards(state: GameState, competitionId: string, table = computeStandings(state.teams, state.fixtures, competitionId, state.meta.season)): SeasonAwards {
  const season = state.meta.season;
  const top = topScorers(state, season, competitionId, 1)[0];
  const matches = Math.max(...table.map((r) => r.played), 0);
  const best = seasonLeaders(state, season, competitionId)
    .filter((r) => r.totals.appearances >= matches / 2)
    .sort((a, b) => b.totals.avgRating - a.totals.avgRating || b.totals.goals - a.totals.goals)[0];
  return {
    championId: table[0].teamId,
    topScorer: top ? { playerId: top.player.id, teamId: top.teamId, goals: top.totals.goals } : null,
    bestPlayer: best ? { playerId: best.player.id, teamId: best.teamId } : null,
  };
}

export function newsFor(state: GameState, kind: GameState['news'][number]['kind'], text: string, p?: Player, teamIds?: number[]): void {
  state.news.push({ season: state.meta.season, kind, text, playerIds: p ? [p.id] : undefined, teamIds });
}

// ---------------------------------------------------------------------------
// Squad maintenance
// ---------------------------------------------------------------------------

function retirePlayer(state: GameState, p: Player): void {
  const from = p.teamId;
  invalidateRoster(state);
  p.retired = true;
  p.retiredSeason = state.meta.season - 1;
  p.teamId = null;
  p.injury = null;
  p.loan = null;
  if (from !== null) dropFromTactics(state, from, p.id);
}


/** Keeps a CPU squad within roster limits and role minimums. */
export function fixCpuSquad(state: GameState, teamId: number, rng: Rng): void {
  let squad = squadOf(state, teamId);
  // Too many: release the least valuable players (keeping role minimums, never loanees).
  while (squad.length > GENERATION.maxRoster) {
    const removable = squad
      .filter((p) => !p.loan && !isClient(p) && squad.filter((x) => x.role === p.role).length > MIN_PER_ROLE[p.role])
      .sort((a, b) => a.value - b.value);
    if (removable.length === 0) break;
    transferPlayer(state, removable[0], null, 0);
    squad = squadOf(state, teamId);
  }
  // In debt and over the wage budget: shed the most overpaid players.
  const team = state.teams[teamId];
  const limit = team.finances.cash < 0 ? team.finances.wageBudget : team.finances.wageBudget * FINANCE.cpuWageTolerance;
  while (clubPayroll(state, teamId) > limit) {
    squad = squadOf(state, teamId);
    if (squad.length <= GENERATION.minRoster) break;
    const victim = squad
      .filter((p) => !p.loan && !isClient(p) && squad.filter((x) => x.role === p.role).length > MIN_PER_ROLE[p.role])
      .sort((a, b) => b.contract.salary / playerOvr(b) - a.contract.salary / playerOvr(a))[0];
    if (!victim) break;
    transferPlayer(state, victim, null, 0);
  }
  for (const role of ROLES) {
    while (squadOf(state, teamId).filter((p) => p.role === role).length < MIN_PER_ROLE[role]) {
      addPlayerForRole(state, teamId, role, rng);
    }
  }
  while (squadOf(state, teamId).length < GENERATION.minRoster) {
    addPlayerForRole(state, teamId, neediestRole(squadOf(state, teamId)), rng);
  }
}

function fixAllCpuSquads(state: GameState, rng: Rng): void {
  for (const team of state.teams) fixCpuSquad(state, team.id, rng);
}

/** Every coach picks his team for the next match with the current squad. */
function refreshTactics(state: GameState): void {
  for (const team of state.teams) team.tactics = coachTactics(state, team, squadOf(state, team.id));
}

/** A summer market day: deals between clubs. */
function marketDay(state: GameState, rng: Rng): MarketDayReport {
  state.meta.marketDay++;
  const report = cpuMarketDay(state, rng);
  fixAllCpuSquads(state, rng);
  return report;
}

// ---------------------------------------------------------------------------
// Main transitions
// ---------------------------------------------------------------------------

export interface SeasonReport {
  season: number;
  retired: number;
  youth: number;
  cpuTransfers: number;
  promoted: number;
}

/** Market value of every active player, in the economy of his club's league. */
export function refreshValues(state: GameState): void {
  for (const p of activePlayers(state)) updateValue(p, state.meta.season, valueFactor(playerEcon(state, p.loan ? p.loan.fromTeamId : p.teamId)));
}

/** Merges the statistics of older seasons into compact career totals (kept whole for the players the user follows). */
function slimPlayer(p: Player, season: number): void {
  const from = season - PRUNING.statSeasons;
  const old = p.stats.filter((s) => s.season < from);
  if (old.length > 0) {
    const o = (p.older ??= { seasons: 0, appearances: 0, goals: 0, assists: 0, cleanSheets: 0, ratingSum: 0 });
    o.seasons += new Set(old.map((s) => s.season)).size;
    for (const s of old) {
      o.appearances += s.appearances;
      o.goals += s.goals;
      o.assists += s.assists;
      o.cleanSheets += s.cleanSheets;
      o.ratingSum += s.ratingSum;
    }
    p.stats = p.stats.filter((s) => s.season >= from);
  }
  // Sums of decimals carry long tails: shorter numbers, smaller saves.
  for (const s of p.stats) s.ratingSum = Math.round(s.ratingSum * 100) / 100;
  if (p.history.length > PRUNING.snapshots) p.history = p.history.slice(-PRUNING.snapshots);
  if (p.moves && p.moves.length > PRUNING.moves) p.moves = p.moves.slice(-PRUNING.moves);
}

/** Removes data that is no longer needed: old fixtures and forgotten retired players. */
function prune(state: GameState): void {
  const season = state.meta.season;
  state.fixtures = state.fixtures.filter((f) => f.season >= season - 1);
  state.competitions = state.competitions.filter((c) => c.season >= season - 1);
  const keep = new Set<number>();
  for (const h of state.history) {
    if (h.awards.topScorer) keep.add(h.awards.topScorer.playerId);
    if (h.awards.bestPlayer) keep.add(h.awards.bestPlayer.playerId);
  }
  const followed = new Set(state.shortlist);
  for (const p of Object.values(state.players)) {
    if (!isClient(p) && !followed.has(p.id)) slimPlayer(p, season);
    if (!p.retired || keep.has(p.id) || (p.retiredSeason ?? season) >= season - 2) continue;
    if (followed.has(p.id)) continue;
    delete state.players[p.id];
  }
  const alive = (id: number) => state.players[id] !== undefined;
  state.transfers = state.transfers.filter((t) => alive(t.playerId)).slice(-3000);
  state.shortlist = state.shortlist.filter(alive);
  state.news = state.news.filter((n) => n.season >= season - 2);
  invalidateRoster(state);
}

export function finishSeason(state: GameState): SeasonReport {
  if (state.meta.phase !== 'seasonOver') throw new Error('La stagione non è ancora conclusa');
  const rng = Rng.fromState(state.rngState);
  const S = state.meta.season;

  // 1. Final tables and awards of every competition; playoffs, playouts, promotions.
  const tables: Tables = new Map();
  for (const c of state.competitions.filter((x) => x.season === S && x.type === 'league')) tables.set(c.id, computeStandings(state.teams, state.fixtures, c.id, S));
  const movements = resolveMovements(state, tables, rng);
  const summaries: SeasonSummary[] = [];
  for (const [compId, table] of tables) {
    if (table.length === 0) continue;
    const leagueId = leagueOfCompetition(compId);
    const awards = computeAwards(state, compId, table);
    const inTable = new Set(table.map((r) => r.teamId));
    const summary: SeasonSummary = {
      season: S,
      competitionId: compId,
      leagueId,
      awards,
      table,
      promoted: (movements.promoted.get(leagueId) ?? []).filter((id) => inTable.has(id)),
      relegated: (movements.relegated.get(leagueId) ?? []).filter((id) => inTable.has(id)),
      playoffs: (movements.playoffs.get(leagueId) ?? []).filter((r) => r.ties.some((t) => inTable.has(t.homeId) || inTable.has(t.awayId))),
    };
    state.history.push(summary);
    summaries.push(summary);
    const league = LEAGUE_BY_ID[leagueId];
    if (league?.level === 1) {
      newsFor(state, 'award', `${state.teams[awards.championId].name} vince ${league?.name ?? compId} ${S}/${String(S + 1).slice(2)}`, undefined, [awards.championId]);
    }
  }

  // European competitions: archive, champion's bonus, each club's season record.
  const euroClubs = new Set<number>();
  const scorerOf = (compId: string) => {
    const top = topScorers(state, S, compId, 1)[0];
    return top ? { playerId: top.player.id, teamId: top.teamId, goals: top.totals.goals } : null;
  };
  const euroDone = closeEurope(state, S, scorerOf);
  for (const e of euroDone) {
    const name = EURO_BY_ID[e.compId]?.name ?? e.compId;
    newsFor(state, 'award', `${state.teams[e.winnerId].name} vince la ${name} ${S}/${String(S + 1).slice(2)} (finale contro ${state.teams[e.runnerUpId].name})`, undefined, [e.winnerId, e.runnerUpId]);
  }
  // National cups.
  const cupsDone = closeCups(state, S, scorerOf);
  for (const c of cupsDone) {
    newsFor(state, 'award', `${state.teams[c.winnerId].name} vince la ${c.name} ${S}/${String(S + 1).slice(2)} (finale contro ${state.teams[c.runnerUpId].name})`, undefined, [c.winnerId, c.runnerUpId]);
  }
  // Coaches: final positions, trophies, reputation.
  const trophies = new Map<number, string[]>();
  const addTrophy = (id: number, name: string) => trophies.set(id, [...(trophies.get(id) ?? []), name]);
  for (const sm of summaries) addTrophy(sm.awards.championId, state.competitions.find((c) => c.id === sm.competitionId && c.season === S)?.name ?? sm.competitionId);
  for (const c of cupsDone) addTrophy(c.winnerId, c.name);
  for (const e of euroDone) addTrophy(e.winnerId, EURO_BY_ID[e.compId]?.name ?? e.compId);
  coachesSeasonEnd(state, tables, trophies);
  recordSeason(state, tables, euroClubs);

  // 2. Rating snapshots for the history pages.
  for (const p of activePlayers(state)) p.history.push({ season: S, age: ageOf(p, S), ovr: playerOvr(p), teamId: p.teamId });

  // 3. Finances: prizes, supporters, reputation, then close the books.
  for (const table of tables.values()) {
    const expected = [...table].sort((a, b) => state.teams[b.teamId].reputation - state.teams[a.teamId].reputation).map((r) => r.teamId);
    closeLeagueFinances(state, table, expected);
  }
  // End-of-season review (before the books are closed).
  const review = buildSeasonReview(state, { summaries, cups: cupsDone, europe: euroDone });
  rollLedgers(state, euroClubs);

  // Summer tournament of the national teams (World Cup, European Championship, Copa América).
  summerTournaments(state);
  review.intl = state.intl.tournaments.filter((t) => t.season === S).map((t) => ({ id: t.id, name: t.name, winnerId: t.winnerId, runnerUpId: t.runnerUpId }));

  // 4. Promotions and relegations take effect; loans end.
  applyMovements(state, movements);
  for (const p of activePlayers(state)) if (p.loan && p.loan.untilSeason <= S) endLoan(state, p);

  // 5. The new season begins (off-season).
  state.meta.season = S + 1;
  state.meta.phase = 'offseason';
  state.meta.marketDay = 0;
  const season = S + 1;

  // 6. Development of first-team players and free agents (academy players train during the season).
  for (const p of activePlayers(state)) {
    if (p.squad === 'youth') continue;
    const age = ageOf(p, season);
    const growth = p.teamId !== null && age <= COACH.youthMaxAge ? coachGrowth(teamCoach(state, p.teamId)) * (isClient(p) ? 1 + staffSkill(state.agent, 'preparatore') * STAFF.growth : 1) : 1;
    const change = developPlayer(p, age, rng, growth);
    if (isClient(p) && Math.abs(change) >= 2) {
      newsFor(state, 'progression', `${fullName(p)} ${change > 0 ? 'migliora' : 'peggiora'}: ${change > 0 ? '+' : ''}${change} (livello ${playerOvr(p)})`, p);
    }
  }

  // 7. Retirements.
  let retired = 0;
  for (const p of activePlayers(state)) {
    if (p.squad === 'youth' || !rng.chance(retirementChance(p, ageOf(p, season)))) continue;
    const from = p.teamId;
    const ovr = playerOvr(p);
    retirePlayer(state, p);
    retired++;
    if (isClient(p) || ovr >= 80) {
      newsFor(state, 'retirement', `${fullName(p)} si ritira a ${ageOf(p, season)} anni${from !== null ? ` (${state.teams[from].name})` : ''}`, p, from !== null ? [from] : undefined);
    }
  }

  // Free agents nobody signed for over a season leave professional football.
  for (const p of activePlayers(state)) {
    if (p.teamId === null && !isClient(p) && p.contract.expiresSeason < S - 1 && rng.chance(RETIREMENT.idleFreeAgentExit)) {
      retirePlayer(state, p);
      retired++;
    }
  }

  // 8. CPU contracts: keep the important players if the wage budget allows, let most others go.
  for (const team of state.teams) {
    const squad = squadOf(state, team.id);
    const ranked = [...squad].sort((a, b) => playerOvr(b) - playerOvr(a));
    const wf = wageFactor(teamEcon(team));
    for (const p of squad.filter((x) => x.contract.expiresSeason < season && !x.loan)) {
      // The agent's clients leave when nobody has agreed a new contract with him.
      if (isClient(p)) {
        transferPlayer(state, p, null, 0);
        continue;
      }
      const important = ranked.indexOf(p) < CONTRACTS.keepTopN || ageOf(p, season) <= CONTRACTS.keepYoungAge;
      const newSalary = salaryDemand(playerOvr(p), ageOf(p, season), wf);
      const affordable = clubPayroll(state, team.id) - p.contract.salary + newSalary <= team.finances.wageBudget;
      if (affordable && (important || !rng.chance(CONTRACTS.releaseChance))) {
        p.contract = { salary: newSalary, expiresSeason: season + rng.int(1, 4) - 1 };
      } else {
        transferPlayer(state, p, null, 0);
      }
    }
  }

  // Coaches: ageing, retirements, contracts, sackings and the summer coach market.
  coachesOffseason(state, rng);

  // 9. Academies: contracts, new talents, CPU promotions and releases.
  extendAcademyContracts(state);
  const youth = academyIntake(state, rng);
  manageCpuAcademies(state);

  // 10. Free agents: keep a pool at the level of each league.
  const leagues = activeLeagues(state);
  const free = activePlayers(state).filter((p) => p.teamId === null).length;
  const wanted = YOUTH.freeAgentPoolPerLeague * leagues.reduce((s, l) => s + l.groups, 0);
  for (let i = free; i < wanted; i++) {
    const league = rng.pick(leagues);
    const p = generatePlayer(rng, {
      id: state.nextPlayerId++,
      role: rng.weighted(ROLES, (r) => GENERATION.rosterTemplate[r]),
      age: randomAge(rng),
      targetOvr: league.strength[0] - GENERATION.freeAgentOvrGap + rng.normal(0, 4),
      season,
      teamId: null,
      ...leagueContext(league),
    });
    p.contract.expiresSeason = season - 1;
    state.players[p.id] = p;
  }

  // 11. New budgets and sponsors, investments, values, transfer lists, first market days.
  const euroNext = qualifyEurope(state, season);
  const euroOf = (id: number) => [...euroNext.entries()].find(([, ids]) => ids.includes(id))?.[0] ?? null;
  openSeasonFinances(state, rng, euroOf);
  cpuInvest(state);
  refreshValues(state);
  assignOtherAgents(state, rng, AGENT.representedTurnover);
  cpuListPlayers(state);
  fixAllCpuSquads(state, rng);
  let cpuTransfers = 0;
  for (let d = 0; d < MARKET.offseasonAutoDays; d++) cpuTransfers += marketDay(state, rng).cpuDeals;

  // 12. Rest: everyone fit, bans reset, long injuries shortened.
  for (const p of activePlayers(state)) {
    // Players back from a summer tournament start a little tired.
    p.fitness = p.intlTired ? INTL.tiredFitness : 100;
    p.intlTired = false;
    p.intlAway = false;
    p.suspension = 0;
    p.yellowAccum = 0;
    if (p.injury) {
      p.injury.matchesRemaining -= 8;
      if (p.injury.matchesRemaining <= 0) p.injury = null;
    }
  }
  state.results = {}; // detailed match reports are kept for the current season only
  pruneIntl(state);
  prune(state);
  refreshTactics(state);
  state.rngState = rng.getState();
  return { season: S, retired, youth, cpuTransfers, promoted: movements.moves.size };
}

/** Moves the summer market forward by one day. */
export function advanceMarketDay(state: GameState): MarketDayReport {
  if (state.meta.phase !== 'offseason') throw new Error('Il mercato estivo è aperto solo nella pausa estiva');
  const rng = Rng.fromState(state.rngState);
  const report = marketDay(state, rng);
  refreshValues(state);
  refreshTactics(state);
  state.rngState = rng.getState();
  return report;
}

export function startSeason(state: GameState): void {
  if (state.meta.phase !== 'offseason') throw new Error('Non siamo nella pausa estiva');
  const rng = Rng.fromState(state.rngState);
  const season = state.meta.season;

  // One last summer market day.
  marketDay(state, rng);
  fixAllCpuSquads(state, rng);
  refreshValues(state);
  scheduleSeason(state, season);
  startSeasonFinances(state);
  refreshTactics(state);
  state.meta.phase = 'regular';
  state.meta.marketDay = 0;
  state.rngState = rng.getState();
}

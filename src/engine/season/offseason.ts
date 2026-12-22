/**
 * End of season and start of the next one.
 *
 *   regular ──(last round)──▶ seasonOver ──finishSeason()──▶ offseason ──startSeason()──▶ regular
 *
 * finishSeason: awards and history, finances (prizes, supporters, reputation),
 * loans end, then the season number moves on and the off-season happens
 * (development, retirements, CPU contracts, academies, free agents, first
 * market days). During the off-season the user renews contracts and uses the
 * market; advanceMarketDay() moves the summer market forward.
 * startSeason: the user's unrenewed players leave, academy graduates join the
 * first team, squads are completed and the new calendar is created.
 */

import { coachGrowth, coachTactics, teamCoach } from '../coach/coach';
import { coachesOffseason, coachesSeasonEnd, userCoachContractCheck } from '../coach/market';
import { closeCups } from '../cup/cup';
import { buildSeasonReview } from './review';
import { COACH, CONTRACTS, FINANCE, GENERATION, INTL, MARKET, RETIREMENT, REVENUE, TRANSFERS, YOUTH } from '../config';
import { closeEurope, EURO_BY_ID, euroPoints, qualifyEurope, stageReached, STAGE_LABEL } from '../europe/europe';
import { pruneIntl, summerTournaments } from '../intl/intl';
import { closeLeagueFinances, clubPayroll, cpuInvest, openSeasonFinances, rollLedgers, startSeasonFinances } from '../finance/finance';
import { generatePlayer, randomAge } from '../generator/player';
import { leagueContext } from '../generator/world';
import { playerEcon, teamEcon, valueFactor, wageFactor } from '../leagues/economy';
import { LEAGUE_BY_ID, leagueOfCompetition } from '../leagues/leagues';
import { activeLeagues, scheduleSeason, squadOf, teamCompetition } from '../league/game';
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
import { academyIntake, developYouthLoans, extendAcademyContracts, graduateUserAcademy, manageCpuAcademies } from '../youth/academy';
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
      .filter((p) => !p.loan && squad.filter((x) => x.role === p.role).length > MIN_PER_ROLE[p.role])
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
      .filter((p) => !p.loan && squad.filter((x) => x.role === p.role).length > MIN_PER_ROLE[p.role])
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
  for (const team of state.teams) if (team.id !== state.meta.userTeamId) fixCpuSquad(state, team.id, rng);
}

/** Every coach picks his team for the next match with the current squad. */
function refreshTactics(state: GameState): void {
  for (const team of state.teams) team.tactics = coachTactics(state, team, squadOf(state, team.id));
}

function userTableChampion(tables: Tables, userComp: string, userId: number): boolean {
  return tables.get(userComp)?.[0]?.teamId === userId;
}

/** A summer market day: CPU deals, offers and proposals for the user. */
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
  /** Awards of the user's competition. */
  awards: SeasonAwards;
  retired: number;
  youth: number;
  cpuTransfers: number;
  promoted: number;
}

/** Market value of every active player, in the economy of his club's league. */
export function refreshValues(state: GameState): void {
  for (const p of activePlayers(state)) updateValue(p, state.meta.season, valueFactor(playerEcon(state, p.loan ? p.loan.fromTeamId : p.teamId)));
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
  const userId = state.meta.userTeamId;
  for (const p of Object.values(state.players)) {
    if (!p.retired || keep.has(p.id) || (p.retiredSeason ?? season) >= season - 2) continue;
    if (p.stats.some((s) => s.teamId === userId)) continue;
    delete state.players[p.id];
  }
  const alive = (id: number) => state.players[id] !== undefined;
  state.transfers = state.transfers.filter((t) => alive(t.playerId)).slice(-3000);
  state.offers = state.offers.filter((o) => alive(o.playerId));
  state.shortlist = state.shortlist.filter(alive);
  state.news = state.news.filter((n) => n.season >= season - 3);
  invalidateRoster(state);
}

export function finishSeason(state: GameState): SeasonReport {
  if (state.meta.phase !== 'seasonOver') throw new Error('La stagione non è ancora conclusa');
  const rng = Rng.fromState(state.rngState);
  const S = state.meta.season;
  const userId = state.meta.userTeamId;
  const userComp = teamCompetition(state.teams[userId]);

  // 1. Final tables and awards of every competition; playoffs, playouts, promotions.
  const tables: Tables = new Map();
  for (const c of state.competitions.filter((x) => x.season === S && x.type === 'league')) tables.set(c.id, computeStandings(state.teams, state.fixtures, c.id, S));
  const movements = resolveMovements(state, tables, rng);
  let userAwards: SeasonAwards | null = null;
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
      userTeamId: userId,
      promoted: (movements.promoted.get(leagueId) ?? []).filter((id) => inTable.has(id)),
      relegated: (movements.relegated.get(leagueId) ?? []).filter((id) => inTable.has(id)),
      playoffs: (movements.playoffs.get(leagueId) ?? []).filter((r) => r.ties.some((t) => inTable.has(t.homeId) || inTable.has(t.awayId))),
    };
    state.history.push(summary);
    summaries.push(summary);
    if (compId === userComp) userAwards = awards;
    const league = LEAGUE_BY_ID[leagueId];
    if (league?.level === 1 || compId === userComp) {
      newsFor(state, 'award', `${state.teams[awards.championId].name} vince ${league?.name ?? compId} ${S}/${String(S + 1).slice(2)}`, undefined, [awards.championId]);
    }
  }
  const awards = userAwards ?? computeAwards(state, userComp);
  if (awards.topScorer) {
    const p = state.players[awards.topScorer.playerId];
    newsFor(state, 'award', `Capocannoniere del tuo campionato: ${fullName(p)} (${state.teams[awards.topScorer.teamId].name}) con ${awards.topScorer.goals} gol`, p);
  }
  const userTable = tables.get(userComp) ?? [];
  const userPos = userTable.findIndex((r) => r.teamId === userId) + 1;
  if (userPos > 0) newsFor(state, 'info', `${state.teams[userId].name} chiude al ${userPos}° posto con ${userTable[userPos - 1].points} punti`, undefined, [userId]);
  for (const rec of [...movements.playoffs.values()].flat()) {
    if (rec.ties.some((t) => t.homeId === userId || t.awayId === userId)) {
      newsFor(state, 'info', `${rec.name}: ${rec.winnerId === userId ? 'la tua squadra vince' : `vince ${state.teams[rec.winnerId].name}`}`, undefined, [userId]);
    }
  }
  const userMove = movements.moves.get(userId);
  if (userMove) {
    const up = (LEAGUE_BY_ID[userMove]?.level ?? 9) < (LEAGUE_BY_ID[state.teams[userId].leagueId]?.level ?? 9);
    newsFor(state, 'award', up ? `PROMOZIONE! ${state.teams[userId].name} giocherà in ${LEAGUE_BY_ID[userMove].name}` : `Retrocessione: ${state.teams[userId].name} scende in ${LEAGUE_BY_ID[userMove].name}`, undefined, [userId]);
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
  if (userTableChampion(tables, userComp, userId)) {
    const name = state.competitions.find((c) => c.id === userComp && c.season === S)?.name ?? userComp;
    if (!(state.celebrations ?? []).some((c) => c.season === S && c.kind === 'league')) {
      state.celebrations = [...(state.celebrations ?? []), { id: (state.celebrations ?? []).reduce((m, c) => Math.max(m, c.id), 0) + 1, season: S, kind: 'league', name, teamId: userId }];
    }
  }
  recordSeason(state, tables, euroClubs);
  const userEuro = state.teams[userId].record?.at(-1)?.euro;
  if (userEuro) {
    newsFor(state, 'info', `${EURO_BY_ID[userEuro.compId]?.name ?? userEuro.compId}: la tua squadra arriva a «${STAGE_LABEL[userEuro.stage]}» (${userEuro.points} punti ranking)`, undefined, [userId]);
  }

  // 2. Rating snapshots for the history pages.
  for (const p of activePlayers(state)) p.history.push({ season: S, age: ageOf(p, S), ovr: playerOvr(p), teamId: p.teamId });

  // 3. Finances: prizes, sponsor bonuses, supporters, reputation, then close the books.
  for (const table of tables.values()) {
    const expected = [...table].sort((a, b) => state.teams[b.teamId].reputation - state.teams[a.teamId].reputation).map((r) => r.teamId);
    closeLeagueFinances(state, table, expected);
  }
  // End-of-season review (before the books are closed).
  const userMoveTo = movements.moves.get(userId);
  const userPosNow = (tables.get(userComp) ?? []).findIndex((r) => r.teamId === userId) + 1;
  const outcome = userMoveTo
    ? (LEAGUE_BY_ID[userMoveTo]?.level ?? 9) < (LEAGUE_BY_ID[state.teams[userId].leagueId]?.level ?? 9)
      ? `Promozione in ${LEAGUE_BY_ID[userMoveTo].name}`
      : `Retrocessione in ${LEAGUE_BY_ID[userMoveTo].name}`
    : userPosNow === 1
      ? 'Campione!'
      : `${userPosNow}° posto`;
  const review = buildSeasonReview(state, { summaries, cups: cupsDone, europe: euroDone, outcome });
  const userCash = state.teams[userId].finances;
  newsFor(state, 'finance', `Bilancio ${S}/${String(S + 1).slice(2)}: cassa a fine stagione ${Math.round(userCash.cash / 100_000) / 10} mln`, undefined, [userId]);
  const year = rollLedgers(state, euroClubs);
  if (year) {
    if (year.fine > 0) newsFor(state, 'finance', `Fair play finanziario: multa di ${Math.round(year.fine / 100_000) / 10} mln (stipendi al ${Math.round(year.wageRatio * 100)}% dei ricavi)`, undefined, [userId]);
    else if (year.wageRatio > REVENUE.ffpWarnRatio) newsFor(state, 'finance', `Attenzione: gli stipendi sono al ${Math.round(year.wageRatio * 100)}% dei ricavi. Sopra il ${Math.round(REVENUE.ffpFineRatio * 100)}% le squadre impegnate in Europa vengono multate.`, undefined, [userId]);
  }

  // Summer tournament of the national teams (World Cup, European Championship, Copa América).
  summerTournaments(state);
  review.intl = state.intl.tournaments.filter((t) => t.season === S).map((t) => ({ id: t.id, name: t.name, winnerId: t.winnerId, runnerUpId: t.runnerUpId }));

  // 4. Promotions and relegations take effect; loans end.
  applyMovements(state, movements);
  developYouthLoans(state, rng);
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
    const growth = p.teamId !== null && age <= COACH.youthMaxAge ? coachGrowth(teamCoach(state, p.teamId)) : 1;
    const change = developPlayer(p, age, rng, growth);
    if (p.teamId === userId && Math.abs(change) >= 3) {
      newsFor(state, 'progression', `${fullName(p)} ${change > 0 ? 'migliora' : 'peggiora'}: ${change > 0 ? '+' : ''}${change} (OVR ${playerOvr(p)})`, p, [userId]);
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
    if (from === userId || ovr >= 80) {
      newsFor(state, 'retirement', `${fullName(p)} si ritira a ${ageOf(p, season)} anni${from !== null ? ` (${state.teams[from].name})` : ''}`, p, from !== null ? [from] : undefined);
    }
  }

  // Free agents nobody signed for over a season leave professional football.
  for (const p of activePlayers(state)) {
    if (p.teamId === null && p.contract.expiresSeason < S - 1 && rng.chance(RETIREMENT.idleFreeAgentExit)) {
      retirePlayer(state, p);
      retired++;
    }
  }

  // 8. CPU contracts: keep the important players if the wage budget allows, let most others go.
  for (const team of state.teams) {
    if (team.id === userId) continue;
    const squad = squadOf(state, team.id);
    const ranked = [...squad].sort((a, b) => playerOvr(b) - playerOvr(a));
    const wf = wageFactor(teamEcon(team));
    for (const p of squad.filter((x) => x.contract.expiresSeason < season && !x.loan)) {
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
  state.celebrations = (state.celebrations ?? []).filter((c) => c.season >= S && !c.shown);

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

  // 11. New budgets and sponsor offers, investments, values, transfer lists, first market days.
  const euroNext = qualifyEurope(state, season);
  const euroOf = (id: number) => [...euroNext.entries()].find(([, ids]) => ids.includes(id))?.[0] ?? null;
  openSeasonFinances(state, rng, euroOf);
  const userNext = euroOf(userId);
  if (userNext) {
    newsFor(state, 'award', `Qualificazione europea: la tua squadra giocherà la ${EURO_BY_ID[userNext].name}`, undefined, [userId]);
    review.user.outcome += ` · ${EURO_BY_ID[userNext].name} ${season}/${String(season + 1).slice(2)}`;
  }
  cpuInvest(state);
  refreshValues(state);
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
  return { season: S, awards, retired, youth, cpuTransfers, promoted: movements.moves.size };
}

/** The user moves the summer market forward by one day. */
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
  const userId = state.meta.userTeamId;
  const season = state.meta.season;

  // One last summer market day, then the user's unrenewed contracts end.
  marketDay(state, rng);
  for (const p of squadOf(state, userId).filter((x) => x.contract.expiresSeason < season && !x.loan)) {
    newsFor(state, 'contract', `${fullName(p)} lascia la squadra a parametro zero`, p, [userId]);
    transferPlayer(state, p, null, 0);
  }
  graduateUserAcademy(state);
  userCoachContractCheck(state, rng);
  // The club completes the squad if it is too short.
  for (const role of ROLES) {
    while (squadOf(state, userId).filter((p) => p.role === role).length < Math.min(MIN_PER_ROLE[role], 2)) {
      const p = addPlayerForRole(state, userId, role, rng);
      newsFor(state, 'transfer', `Rosa incompleta: il club inserisce ${fullName(p)} (${p.role})`, p, [userId]);
    }
  }
  while (squadOf(state, userId).length < TRANSFERS.userMinRoster) {
    const p = addPlayerForRole(state, userId, neediestRole(squadOf(state, userId)), rng);
    newsFor(state, 'transfer', `Rosa incompleta: il club inserisce ${fullName(p)} (${p.role})`, p, [userId]);
  }
  fixAllCpuSquads(state, rng);
  refreshValues(state);
  scheduleSeason(state, season);
  startSeasonFinances(state);
  refreshTactics(state);
  state.meta.phase = 'regular';
  state.meta.marketDay = 0;
  state.rngState = rng.getState();
}

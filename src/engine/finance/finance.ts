/**
 * Club economy. Money comes from tickets and season tickets, merchandising,
 * TV and sponsors (plus prizes, parachute payments and sales); it goes out on
 * wages, stadium upkeep, academy, training centre, loan repayments and
 * purchases, matchday by matchday. Every amount scales with the economy of
 * the club's league (LeagueDef.econ): a Premier club lives in a richer world
 * than a Serie C club. Cash pays for transfers and investments.
 */

import { ECONOMY, EUROPE, FINANCE, REVENUE, YOUTH } from '../config';
import { teamEcon } from '../leagues/economy';
import { LEAGUE_BY_ID, leagueRounds, SEASON_DAYS } from '../leagues/leagues';
import { teamPlayers } from '../league/roster';
import { roundMoney } from '../ratings';
import { Rng } from '../rng';
import type { FinanceYear, GameState, Ledger, SponsorDeal, StandingRow, Team, TeamFinances } from '../types';

export function emptyLedger(): Ledger {
  return {
    tickets: 0,
    uefa: 0,
    fines: 0,
    seasonTickets: 0,
    merch: 0,
    tv: 0,
    sponsor: 0,
    prizes: 0,
    transfersIn: 0,
    loanIn: 0,
    wages: 0,
    maintenance: 0,
    youth: 0,
    training: 0,
    interest: 0,
    loanRepaid: 0,
    investments: 0,
    transfersOut: 0,
    homeGames: 0,
    attendance: 0,
  };
}

/** Operating income (loans excluded). */
export function ledgerIncome(l: Ledger): number {
  return operatingIncome(l) + l.transfersIn + (l.staffIn ?? 0);
}
/** Income from football operations (no player sales). */
export function operatingIncome(l: Ledger): number {
  return l.tickets + l.seasonTickets + l.merch + l.tv + l.sponsor + l.prizes + (l.uefa ?? 0) + (l.cup ?? 0);
}
/** Operating expenses (loan principal repayments excluded, interest included). */
export function ledgerExpenses(l: Ledger): number {
  return l.wages + (l.staff ?? 0) + l.maintenance + l.youth + l.training + l.interest + l.investments + l.transfersOut + (l.fines ?? 0);
}

/** (reputation / 100)³, 0-1. */
export function clubSize(reputation: number): number {
  return (Math.max(0, Math.min(100, reputation)) / 100) ** 3;
}

function ticketEcon(econ: number): number {
  return Math.pow(econ, ECONOMY.ticketEconExponent);
}

export function referenceTicketPrice(reputation: number, econ = 1): number {
  return Math.max(FINANCE.minTicketPrice, Math.round((FINANCE.ticketPriceBase + FINANCE.ticketPricePerRep * reputation) * ticketEcon(econ)));
}

export function referenceSeasonTicketPrice(team: Team): number {
  return Math.round(referenceTicketPrice(team.reputation, teamEcon(team)) * FINANCE.seasonTicketGames);
}

/** Matchdays in a season (all leagues share the same calendar). */
export function seasonRounds(): number {
  return SEASON_DAYS;
}

/** Home games of a club's league season. */
export function homeGamesPerSeason(team: Team): number {
  const l = LEAGUE_BY_ID[team.leagueId];
  return l ? leagueRounds(l) / 2 : 19;
}

/** Yearly wages paid by a club (its squads and players on loan at the club). */
export function clubPayroll(state: Pick<GameState, 'players'>, teamId: number): number {
  let sum = 0;
  for (const p of teamPlayers(state, teamId)) sum += p.contract.salary;
  return sum;
}

/** Market value of a club's TV rights (before the league shares the pool out). */
export function tvIncome(team: Team): number {
  return (FINANCE.tvBase + FINANCE.tvPerSize * clubSize(team.reputation)) * teamEcon(team);
}

/** How a club's TV money is made up (for the finances page). */
export function tvBreakdown(state: GameState, team: Team): { pool: number; equal: number; merit: number; audience: number; meritPosition: number; size: number } {
  const teams = state.teams.filter((t) => t.leagueId === team.leagueId);
  const n = teams.length;
  const pool = teams.reduce((s, t) => s + tvIncome(t), 0);
  const pos = (t: Team) => {
    const r = t.record?.at(-1);
    if (!r || r.leagueId !== team.leagueId) return n;
    return Math.min(n, Math.max(1, Math.round((r.position / Math.max(1, r.size)) * n)));
  };
  const meritSum = teams.reduce((s, t) => s + (n + 1 - pos(t)), 0) || 1;
  return {
    pool,
    equal: (pool * REVENUE.tvEqual) / n,
    merit: (pool * REVENUE.tvMerit * (n + 1 - pos(team))) / meritSum,
    audience: REVENUE.tvAudience * tvIncome(team),
    meritPosition: pos(team),
    size: n,
  };
}

/** TV money of the current season (league distribution), or the club's market value if not set yet. */
export function tvMoney(team: Team): number {
  return team.finances.tvDeal ?? tvIncome(team);
}

/**
 * League TV distribution on the Serie A model: the pool (sum of what the
 * clubs' rights are worth) is split into an equal share, a merit share by
 * last season's position (promoted clubs count as last) and an audience
 * share (each club's own TV appeal).
 */
export function distributeTv(state: GameState): void {
  const byLeague = new Map<string, Team[]>();
  for (const t of state.teams) byLeague.set(t.leagueId, [...(byLeague.get(t.leagueId) ?? []), t]);
  for (const [leagueId, teams] of byLeague) {
    const n = teams.length;
    const pool = teams.reduce((s, t) => s + tvIncome(t), 0);
    const pos = (t: Team) => {
      const r = t.record?.at(-1);
      if (!r || r.leagueId !== leagueId) return n;
      // Within groups, positions are scaled to the whole league size.
      return Math.min(n, Math.max(1, Math.round((r.position / Math.max(1, r.size)) * n)));
    };
    const meritW = teams.map((t) => n + 1 - pos(t));
    const meritSum = meritW.reduce((a, b) => a + b, 0) || 1;
    // Audience: what each club's rights are worth on their own (supporters, history, reputation).
    teams.forEach((t, i) => {
      t.finances.tvDeal = roundMoney(pool * (REVENUE.tvEqual / n + (REVENUE.tvMerit * meritW[i]) / meritSum) + REVENUE.tvAudience * tvIncome(t));
    });
  }
}

export function merchIncome(team: Team, formFactor = 1): number {
  const f = team.finances;
  return f.fans * FINANCE.merchPerFan * (1 + FINANCE.merchLevelBonus * (f.merchLevel - 1)) * formFactor * teamEcon(team);
}

export function sponsorIncome(team: Team): number {
  return team.finances.sponsor?.perSeason ?? 0;
}

/** Form multiplier (1 ± formEffect) from the last results. */
export function formFactor(row: StandingRow | undefined): number {
  if (!row || row.form.length === 0) return 1;
  const score = row.form.reduce((s, r) => s + (r === 'W' ? 1 : r === 'L' ? -1 : 0), 0) / row.form.length;
  return 1 + FINANCE.formEffect * score;
}

/** Spectators wanting a ticket for a home game (season-ticket holders included). */
export function ticketDemand(team: Team, form = 1): number {
  const f = team.finances;
  const ref = referenceTicketPrice(team.reputation, teamEcon(team));
  const priceFactor = Math.pow(ref / Math.max(1, f.ticketPrice), FINANCE.priceElasticity);
  return f.fans * FINANCE.attendanceShare * priceFactor * form;
}

/** Season tickets the club can sell at its season-ticket price. */
export function seasonTicketDemand(team: Team): number {
  const f = team.finances;
  const ref = referenceSeasonTicketPrice(team);
  const base = f.fans * FINANCE.attendanceShare * FINANCE.seasonTicketShare;
  const priceFactor = Math.pow(ref / Math.max(1, f.seasonTicketPrice), FINANCE.seasonTicketElasticity);
  return Math.round(Math.min(f.stadiumCapacity * FINANCE.seasonTicketMaxShare, base * priceFactor));
}

/** Total crowd of a home game: season-ticket holders plus match tickets. */
export function attendance(team: Team, form = 1): number {
  const f = team.finances;
  const holders = Math.min(f.seasonTicketHolders, f.stadiumCapacity);
  const matchBuyers = Math.max(0, ticketDemand(team, form) - holders * 0.5);
  return Math.round(Math.min(f.stadiumCapacity, holders + matchBuyers));
}

/** Expected income of a full season with the current settings (for the board and the UI). */
export function projectedRevenue(team: Team): number {
  const f = team.finances;
  const games = homeGamesPerSeason(team);
  const crowd = attendance(team);
  const matchTickets = Math.max(0, crowd - Math.min(f.seasonTicketHolders, crowd)) * f.ticketPrice * games;
  const seasonTickets = f.seasonTicketHolders * f.seasonTicketPrice;
  return matchTickets + seasonTickets + merchIncome(team) + tvMoney(team) + sponsorIncome(team) + f.parachute + (f.euroExpected ?? 0);
}

/** Yearly cost of the youth scouting network (abroad costs more), scaled by the league economy. */
export function scoutingCost(team: Team): number {
  const s = team.scouting;
  if (!s) return 0;
  const abroad = s.regionId !== 'any' && s.regionId !== LEAGUE_BY_ID[team.leagueId]?.country;
  const base = abroad ? YOUTH.scoutAbroadCost : s.regionId !== 'any' || s.role !== 'any' ? YOUTH.scoutHomeCost : 0;
  return roundMoney(base * Math.max(0.2, teamEcon(team)));
}

/** Expected yearly running costs (excluding wages and loans). */
export function projectedCosts(team: Team): number {
  const econ = teamEcon(team);
  const f = team.finances;
  return (f.stadiumCapacity * FINANCE.maintenancePerSeat + FINANCE.youthCost[f.youthLevel] + FINANCE.trainingCost[f.trainingLevel]) * econ + scoutingCost(team);
}

export function loanInstalment(team: Team): number {
  const l = team.finances.bankLoan;
  if (!l) return 0;
  return (l.perDay + (l.remaining * l.rate) / SEASON_DAYS) * SEASON_DAYS;
}

export function boardWageBudget(team: Team): number {
  return roundMoney(Math.max(0, projectedRevenue(team) - projectedCosts(team) - loanInstalment(team)) * (team.finances.wageShare ?? FINANCE.wageBudgetShare));
}

/** Finances of a newly generated club. */
export function initialFinances(reputation: number, econ = 1): TeamFinances {
  const size = clubSize(reputation);
  const fans = Math.round(FINANCE.fansBase + FINANCE.fansPerSize * size);
  const ticketPrice = referenceTicketPrice(reputation, econ);
  const demand = fans * FINANCE.attendanceShare;
  const capacity = Math.max(FINANCE.minCapacity * Math.min(1, econ + 0.4), Math.round((demand * FINANCE.initialCapacityRatio) / 1000) * 1000);
  const finances: TeamFinances = {
    cash: roundMoney((FINANCE.cashBase + FINANCE.cashPerSize * size) * econ),
    wageBudget: 0,
    fans,
    stadiumCapacity: Math.min(FINANCE.maxCapacity, Math.round(capacity / 500) * 500),
    stadiumExpansion: null,
    ticketPrice,
    merchLevel: 1,
    youthLevel: reputation >= 80 ? 3 : reputation >= 60 ? 2 : 1,
    trainingLevel: reputation >= 80 ? 3 : reputation >= 55 ? 2 : 1,
    seasonTicketPrice: Math.round(ticketPrice * FINANCE.seasonTicketGames),
    seasonTicketHolders: 0,
    sponsor: null,
    sponsorOffers: [],
    bankLoan: null,
    parachute: 0,
    ledger: emptyLedger(),
    lastLedger: null,
  };
  return finances;
}

/**
 * Money flows of one matchday for every club. `homeTeams` played at home on
 * this day; `formOf` gives the current form.
 */
export function processDayFinances(state: GameState, homeTeams: Set<number>, formOf: (teamId: number) => number): void {
  const days = SEASON_DAYS;
  for (const team of state.teams) {
    const f = team.finances;
    const L = f.ledger;
    const econ = teamEcon(team);
    const form = formOf(team.id);
    const tv = (tvMoney(team) + f.parachute) / days;
    const merch = merchIncome(team, form) / days;
    const sponsor = sponsorIncome(team) / days;
    const wages = clubPayroll(state, team.id) / days;
    const coachId = team.coachId;
    const staff = (coachId !== undefined && coachId !== null ? (state.coaches?.[coachId]?.contract.salary ?? 0) : 0) / days;
    const maintenance = (f.stadiumCapacity * FINANCE.maintenancePerSeat * econ) / days;
    const youth = (FINANCE.youthCost[f.youthLevel] * econ + scoutingCost(team)) / days;
    const training = (FINANCE.trainingCost[f.trainingLevel] * econ) / days;
    let tickets = 0;
    if (homeTeams.has(team.id)) {
      const crowd = attendance(team, form);
      const payers = Math.max(0, crowd - Math.min(f.seasonTicketHolders, crowd));
      tickets = payers * f.ticketPrice;
      L.homeGames++;
      L.attendance += crowd;
    }
    let interest = 0;
    let repaid = 0;
    if (f.bankLoan) {
      interest = (f.bankLoan.remaining * f.bankLoan.rate) / days;
      repaid = Math.min(f.bankLoan.remaining, f.bankLoan.perDay);
      f.bankLoan.remaining -= repaid;
      if (f.bankLoan.remaining <= 1) f.bankLoan = null;
    }
    L.tv += tv;
    L.merch += merch;
    L.sponsor += sponsor;
    L.tickets += tickets;
    L.wages += wages;
    L.staff = (L.staff ?? 0) + staff;
    L.maintenance += maintenance;
    L.youth += youth;
    L.training += training;
    L.interest += interest;
    L.loanRepaid += repaid;
    f.cash += tv + merch + sponsor + tickets - wages - staff - maintenance - youth - training - interest - repaid;
  }
}

/** Records a transfer fee in both clubs' accounts. */
export function payTransfer(state: GameState, buyerId: number | null, sellerId: number | null, fee: number): void {
  if (fee <= 0) return;
  if (buyerId !== null) {
    const f = state.teams[buyerId].finances;
    f.cash -= fee;
    f.ledger.transfersOut += fee;
  }
  if (sellerId !== null) {
    const f = state.teams[sellerId].finances;
    f.cash += fee;
    f.ledger.transfersIn += fee;
  }
}

// ---------------------------------------------------------------------------
// Investments and club management
// ---------------------------------------------------------------------------

export type InvestResult = { ok: true; cost: number } | { ok: false; reason: string };

function spend(team: Team, cost: number): void {
  team.finances.cash -= cost;
  team.finances.ledger.investments += cost;
}

export function expansionCost(team?: Team): number {
  return roundMoney(FINANCE.expansionSeats * FINANCE.seatCost * (team ? Math.max(0.3, teamEcon(team)) : 1));
}
export function merchUpgradeCost(team: Team): number {
  return roundMoney(FINANCE.merchUpgradeCost[team.finances.merchLevel + 1] * Math.max(0.2, teamEcon(team)));
}
export function youthUpgradeCost(team: Team): number {
  return roundMoney(FINANCE.youthUpgradeCost[team.finances.youthLevel + 1] * Math.max(0.2, teamEcon(team)));
}
export function trainingUpgradeCost(team: Team): number {
  return roundMoney(FINANCE.trainingUpgradeCost[team.finances.trainingLevel + 1] * Math.max(0.2, teamEcon(team)));
}

export function expandStadium(state: GameState, teamId: number): InvestResult {
  const team = state.teams[teamId];
  const f = team.finances;
  const cost = expansionCost(team);
  if (f.stadiumExpansion) return { ok: false, reason: 'Un ampliamento è già in corso.' };
  if (f.stadiumCapacity + FINANCE.expansionSeats > FINANCE.maxCapacity) return { ok: false, reason: 'Lo stadio ha raggiunto la capienza massima.' };
  if (f.cash < cost) return { ok: false, reason: 'Cassa insufficiente.' };
  spend(team, cost);
  f.stadiumExpansion = { seats: FINANCE.expansionSeats, readySeason: state.meta.season + 1 };
  return { ok: true, cost };
}

function upgrade(team: Team, key: 'merchLevel' | 'youthLevel' | 'trainingLevel', cost: number): InvestResult {
  if (team.finances[key] >= 5) return { ok: false, reason: 'Livello massimo raggiunto.' };
  if (team.finances.cash < cost) return { ok: false, reason: 'Cassa insufficiente.' };
  spend(team, cost);
  team.finances[key]++;
  return { ok: true, cost };
}

export function upgradeMerch(state: GameState, teamId: number): InvestResult {
  const t = state.teams[teamId];
  return t.finances.merchLevel >= 5 ? { ok: false, reason: 'Livello massimo raggiunto.' } : upgrade(t, 'merchLevel', merchUpgradeCost(t));
}
export function upgradeYouth(state: GameState, teamId: number): InvestResult {
  const t = state.teams[teamId];
  return t.finances.youthLevel >= 5 ? { ok: false, reason: 'Livello massimo raggiunto.' } : upgrade(t, 'youthLevel', youthUpgradeCost(t));
}
export function upgradeTraining(state: GameState, teamId: number): InvestResult {
  const t = state.teams[teamId];
  return t.finances.trainingLevel >= 5 ? { ok: false, reason: 'Livello massimo raggiunto.' } : upgrade(t, 'trainingLevel', trainingUpgradeCost(t));
}

export function setTicketPrice(state: GameState, teamId: number, price: number): void {
  state.teams[teamId].finances.ticketPrice = Math.round(Math.max(FINANCE.minTicketPrice, Math.min(FINANCE.maxTicketPrice, price)));
}

/** Season tickets can be priced in the off-season (sold when the season starts). */
export function setSeasonTicketPrice(state: GameState, teamId: number, price: number): void {
  state.teams[teamId].finances.seasonTicketPrice = Math.round(Math.max(FINANCE.minTicketPrice * 5, Math.min(FINANCE.maxTicketPrice * 20, price)));
}

/** Most the bank lends to a club. */
export function loanCapacity(team: Team): number {
  const already = team.finances.bankLoan?.remaining ?? 0;
  return roundMoney(Math.max(0, projectedRevenue(team) * FINANCE.loanMaxShare - already));
}

export function loanRate(team: Team): number {
  return team.finances.cash < 0 ? FINANCE.loanRateDebt : FINANCE.loanRate;
}

export function takeLoan(state: GameState, teamId: number, amount: number): InvestResult {
  const team = state.teams[teamId];
  const f = team.finances;
  const a = roundMoney(amount);
  if (a <= 0) return { ok: false, reason: 'Importo non valido.' };
  if (a > loanCapacity(team)) return { ok: false, reason: 'La banca non concede così tanto.' };
  const remaining = (f.bankLoan?.remaining ?? 0) + a;
  f.bankLoan = { principal: (f.bankLoan?.principal ?? 0) + a, remaining, rate: loanRate(team), perDay: remaining / (FINANCE.loanSeasons * SEASON_DAYS) };
  f.cash += a;
  f.ledger.loanIn += a;
  return { ok: true, cost: a };
}

/** Pays back the whole loan early (no penalty). */
export function repayLoan(state: GameState, teamId: number): InvestResult {
  const f = state.teams[teamId].finances;
  if (!f.bankLoan) return { ok: false, reason: 'Nessun prestito da rimborsare.' };
  const amount = f.bankLoan.remaining;
  if (f.cash < amount) return { ok: false, reason: 'Cassa insufficiente.' };
  f.cash -= amount;
  f.ledger.loanRepaid += amount;
  f.bankLoan = null;
  return { ok: true, cost: amount };
}

// --- Sponsors -----------------------------------------------------------------

const BRANDS = [
  'Vela Energia', 'Nordica Assicurazioni', 'Altair Telecom', 'Lumen Bank', 'Orizzonte Viaggi', 'Ferro & Figli', 'Kappa Logistica', 'Solaris Auto',
  'Aurora Pasta', 'Delta Costruzioni', 'Marea Caffè', 'Polaris Tech', 'Zenit Gas', 'Corallo Mobili', 'Atlas Cargo', 'Riva Bevande',
];

/** Summer sponsor offers: guaranteed money vs performance bonus vs long deal. */
export function makeSponsorOffers(state: GameState, team: Team, rng: Rng, euroComp: string | null = null): SponsorDeal[] {
  const econ = teamEcon(team);
  // European exposure attracts richer sponsors.
  const exposure = 1 + (euroComp ? (REVENUE.euroSponsorBonus[euroComp] ?? 0) : 0);
  const base = (FINANCE.sponsorBase + FINANCE.sponsorPerSize * clubSize(team.reputation)) * econ * exposure;
  const season = state.meta.season;
  const names = rng.shuffle(BRANDS);
  const leagueSize = state.teams.filter((t) => t.leagueId === team.leagueId && t.group === team.group).length;
  const expected = Math.max(1, Math.round(leagueSize * (1 - (team.reputation - 30) / 80)));
  return [
    { name: names[0], perSeason: roundMoney(base * rng.float(1.0, 1.1)), bonus: 0, bonusPosition: 0, untilSeason: season },
    { name: names[1], perSeason: roundMoney(base * rng.float(0.6, 0.7)), bonus: roundMoney(base * rng.float(0.8, 1.0)), bonusPosition: Math.max(1, expected - 2), untilSeason: season },
    { name: names[2], perSeason: roundMoney(base * rng.float(0.88, 0.95)), bonus: 0, bonusPosition: 0, untilSeason: season + 2 },
  ];
}

export function chooseSponsor(state: GameState, teamId: number, index: number): InvestResult {
  const f = state.teams[teamId].finances;
  const offer = f.sponsorOffers[index];
  if (!offer) return { ok: false, reason: 'Offerta non disponibile.' };
  if (f.sponsor && f.sponsor.untilSeason >= state.meta.season) return { ok: false, reason: 'Hai già uno sponsor per questa stagione.' };
  f.sponsor = offer;
  f.sponsorOffers = [];
  return { ok: true, cost: 0 };
}

// ---------------------------------------------------------------------------
// End and start of season
// ---------------------------------------------------------------------------

/**
 * Prizes (by final position, scaled by the league), sponsor bonuses,
 * supporters and reputation for one league table. `expectedOrder` = team ids
 * sorted by pre-season reputation.
 */
export function closeLeagueFinances(state: GameState, table: StandingRow[], expectedOrder: number[]): void {
  table.forEach((row, i) => {
    const t = state.teams[row.teamId];
    const f = t.finances;
    const econ = teamEcon(t);
    const prize = (FINANCE.prizeFirst + ((FINANCE.prizeLast - FINANCE.prizeFirst) * i) / Math.max(1, table.length - 1)) * econ;
    f.cash += prize;
    f.ledger.prizes += prize;
    if (f.sponsor && f.sponsor.bonus > 0 && i + 1 <= f.sponsor.bonusPosition) {
      f.cash += f.sponsor.bonus;
      f.ledger.sponsor += f.sponsor.bonus;
    }
    const diff = expectedOrder.indexOf(t.id) - i; // positive = better than expected
    f.fans = Math.round(f.fans * (1 + diff * FINANCE.fanGrowthPerPosition + (i === 0 ? FINANCE.championFanBonus : 0)));
    const rep = t.reputation + diff * FINANCE.reputationPerPosition;
    t.reputation = Math.round(Math.max(1, Math.min(100, rep + (t.baseReputation - rep) * FINANCE.reputationRegression)));
  });
}

/**
 * Closes every club's books for the season: the year goes into the
 * accounts history and the financial fair play rule is checked (clubs that
 * played in Europe and spent too much of their revenue on wages are fined,
 * the fine is paid in the new season). Returns the user's year.
 */
export function rollLedgers(state: GameState, euroClubs: ReadonlySet<number> = new Set()): FinanceYear | null {
  let userYear: FinanceYear | null = null;
  for (const t of state.teams) {
    const f = t.finances;
    const L = f.ledger;
    const operating = operatingIncome(L);
    const ratio = operating > 0 ? L.wages / operating : 0;
    const excess = L.wages - operating * REVENUE.ffpFineRatio;
    const fine = euroClubs.has(t.id) && excess > 0 ? roundMoney(excess * REVENUE.ffpFineShare) : 0;
    const year: FinanceYear = {
      season: state.meta.season,
      revenue: ledgerIncome(L),
      expenses: ledgerExpenses(L),
      wages: L.wages,
      transfersIn: L.transfersIn,
      transfersOut: L.transfersOut,
      cashEnd: f.cash,
      wageRatio: Math.round(ratio * 1000) / 1000,
      fine,
    };
    f.years = [...(f.years ?? []), year].slice(-REVENUE.historySeasons);
    f.lastLedger = L;
    f.ledger = emptyLedger();
    if (fine > 0) {
      f.cash -= fine;
      f.ledger.fines += fine;
    }
    if (t.id === state.meta.userTeamId) userYear = year;
  }
  return userYear;
}

/** The user decides how much of the expected revenue goes to wages (the board keeps it within limits). */
export function setWageShare(state: GameState, teamId: number, share: number): void {
  const t = state.teams[teamId];
  t.finances.wageShare = Math.round(Math.max(REVENUE.wageShareMin, Math.min(REVENUE.wageShareMax, share)) * 100) / 100;
  updateWageBudget(state, t);
}

/** Money the board lets the club spend on transfers: cash above a safety reserve of a tenth of the revenue. */
export function transferBudget(team: Team): number {
  return roundMoney(Math.max(0, team.finances.cash - projectedRevenue(team) * 0.1));
}

/** European income the board counts on: participation fee plus an average run, and home gates. */
export function expectedEuroIncome(team: Team, compId: string | null): number {
  if (!compId) return 0;
  const p = EUROPE.prizes[compId];
  if (!p) return 0;
  const gates = 4 * attendance(team) * team.finances.ticketPrice * EUROPE.ticketPriceFactor;
  return roundMoney((p.start + 4 * p.win + p.rankPool / 36 + gates) * REVENUE.euroBudgetShare);
}

/** Off-season: stadium works done, sponsor offers, new wage budgets, CPU prices. */
export function openSeasonFinances(state: GameState, rng: Rng, euroOf: (teamId: number) => string | null = () => null): void {
  const season = state.meta.season;
  // New TV deals follow last season's results (shared again when the season starts, after the summer).
  distributeTv(state);
  for (const t of state.teams) {
    const f = t.finances;
    if (f.stadiumExpansion && f.stadiumExpansion.readySeason <= season) {
      f.stadiumCapacity += f.stadiumExpansion.seats;
      f.stadiumExpansion = null;
    }
    if (f.sponsor && f.sponsor.untilSeason < season) f.sponsor = null;
    if (!f.sponsor) f.sponsorOffers = makeSponsorOffers(state, t, rng, euroOf(t.id));
    f.euroExpected = expectedEuroIncome(t, euroOf(t.id));
    if (t.id !== state.meta.userTeamId) {
      f.ticketPrice = referenceTicketPrice(t.reputation, teamEcon(t));
      f.seasonTicketPrice = referenceSeasonTicketPrice(t);
      if (!f.sponsor) chooseSponsor(state, t.id, 0);
    }
    updateWageBudget(state, t);
  }
}

export function updateWageBudget(state: GameState, t: Team): void {
  const board = roundMoney(boardWageBudget(t) + Math.max(0, t.finances.cash) * FINANCE.cashToWages);
  // The user's club is never forced below its current wage bill (it is warned
  // instead) and always has a little room to negotiate signings.
  t.finances.wageBudget =
    t.id === state.meta.userTeamId ? Math.max(board, roundMoney(clubPayroll(state, t.id) * (1 + FINANCE.userWageHeadroom))) : board;
}

/**
 * Start of the season: TV money is shared out, season tickets are sold, a
 * sponsor is assigned if none was chosen and budgets follow the European
 * competition the club qualified for.
 */
export function startSeasonFinances(state: GameState): void {
  distributeTv(state);
  const euro = new Map<number, string>();
  for (const c of state.competitions) if (c.season === state.meta.season && c.type === 'europe') for (const id of c.teamIds) euro.set(id, c.id);
  for (const t of state.teams) {
    t.finances.euroExpected = expectedEuroIncome(t, euro.get(t.id) ?? null);
    const f = t.finances;
    if (!f.sponsor && f.sponsorOffers.length) chooseSponsor(state, t.id, 0);
    f.seasonTicketHolders = seasonTicketDemand(t);
    const income = f.seasonTicketHolders * f.seasonTicketPrice;
    f.cash += income;
    f.ledger.seasonTickets += income;
    updateWageBudget(state, t);
  }
}

/** CPU clubs invest when they have plenty of cash. Returns the number of investments. */
export function cpuInvest(state: GameState): number {
  let n = 0;
  for (const t of state.teams) {
    if (t.id === state.meta.userTeamId) continue;
    const f = t.finances;
    const m = FINANCE.cpuInvestCashMultiple;
    const crowdFull = ticketDemand(t) > f.stadiumCapacity * 0.97;
    if (crowdFull && !f.stadiumExpansion && f.cash > expansionCost(t) * m && expandStadium(state, t.id).ok) n++;
    if (f.youthLevel < 5 && f.cash > youthUpgradeCost(t) * m && upgradeYouth(state, t.id).ok) n++;
    if (f.trainingLevel < 5 && f.cash > trainingUpgradeCost(t) * m && upgradeTraining(state, t.id).ok) n++;
    if (f.merchLevel < 5 && f.cash > merchUpgradeCost(t) * m && upgradeMerch(state, t.id).ok) n++;
    // Clubs deep in debt borrow to keep going.
    if (f.cash < 0 && !f.bankLoan) takeLoan(state, t.id, Math.min(loanCapacity(t), -f.cash * 1.2));
    // Very rich clubs do not hoard: part of the cash beyond two seasons of revenue goes to
    // facilities, debts of the owners and dividends.
    const hoard = f.cash - projectedRevenue(t) * FINANCE.cpuCashCap;
    if (hoard > 0) spend(t, roundMoney(hoard * FINANCE.cpuCashSink));
  }
  return n;
}

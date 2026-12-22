/**
 * The coach market, as in real football:
 * - free coaches can be hired at any time; a coach under contract only
 *   leaves for a clearly bigger club, which pays his club a compensation
 *   (during the season he moves only for a much bigger one);
 * - a sacked coach is paid a severance (share of his remaining contract)
 *   and the club appoints a caretaker from its youth staff until a new coach
 *   arrives;
 * - CPU clubs sack coaches who fall well below expectations, let contracts
 *   expire or renew them, and fill their benches every summer (sometimes
 *   taking the coach of a smaller club, the user's included);
 * - coaches gain or lose reputation with results and trophies, age and retire.
 *
 * These functions MUTATE the state.
 */

import { COACH } from '../config';
import { teamEcon } from '../leagues/economy';
import { LEAGUE_BY_ID, SEASON_DAYS } from '../leagues/leagues';
import { teamCompetition } from '../league/game';
import { computeStandings } from '../league/standings';
import { roundMoney } from '../ratings';
import { Rng } from '../rng';
import type { Coach, CoachSpell, GameState, StandingRow, Team } from '../types';
import {
  appointCoach,
  appointInterim,
  coachAge,
  coachName,
  coachOvr,
  coachSalary,
  freeCoaches,
  refillFreeCoaches,
  reputationFor,
  teamCoach,
} from './coach';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

function lastSpell(coach: Coach, test: (s: CoachSpell) => boolean): CoachSpell | undefined {
  for (let i = coach.career.length - 1; i >= 0; i--) if (test(coach.career[i])) return coach.career[i];
  return undefined;
}

function news(state: GameState, text: string, teamIds: number[]): void {
  state.news.push({ season: state.meta.season, kind: 'coach', text, teamIds });
}

function pay(team: Team, amount: number): void {
  if (amount <= 0) return;
  team.finances.cash -= amount;
  team.finances.ledger.staff = (team.finances.ledger.staff ?? 0) + amount;
}

function receive(team: Team, amount: number): void {
  if (amount <= 0) return;
  team.finances.cash += amount;
  team.finances.ledger.staffIn = (team.finances.ledger.staffIn ?? 0) + amount;
}

/** Share of the current season still to come (1 in the off-season). */
function seasonLeft(state: GameState): number {
  if (state.meta.phase === 'offseason') return 1;
  if (state.meta.phase === 'seasonOver') return 0;
  let next: number | null = null;
  for (const f of state.fixtures) if (f.season === state.meta.season && f.result === null && (next === null || f.day < next)) next = f.day;
  return next === null ? 0 : clamp(1 - (next - 1) / SEASON_DAYS, 0, 1);
}

/** Salary still owed to a coach until the end of his contract. */
export function remainingContract(state: GameState, coach: Coach): number {
  const years = Math.max(0, coach.contract.expiresSeason - state.meta.season) + seasonLeft(state);
  return coach.contract.salary * years;
}

/** Severance a club pays to sack its coach (nothing for caretakers). */
export function severanceOf(state: GameState, coach: Coach | null): number {
  if (!coach || coach.interim) return 0;
  return roundMoney(remainingContract(state, coach) * COACH.severanceShare);
}

/** Compensation asked by a club to let its coach go. */
export function compensationOf(state: GameState, coach: Coach): number {
  if (coach.teamId === null || coach.interim) return 0;
  return roundMoney(remainingContract(state, coach) * COACH.compensationShare);
}

export interface CoachTerms {
  coachId: number;
  teamId: number;
  /** Yearly salary asked. */
  salary: number;
  /** Paid to his current club. */
  compensation: number;
  /** Paid to the coach being replaced. */
  severance: number;
  willing: boolean;
  reason?: string;
}

/** Salary a coach asks to a club (more from a club below his standing). */
export function salaryAsk(coach: Coach, team: Team): number {
  const base = coachSalary(coach.reputation, teamEcon(team));
  const gap = Math.max(0, coach.reputation - team.reputation);
  let s = base * (1 + COACH.prestigeSalaryPerPoint * gap);
  if (coach.teamId !== null && coach.teamId !== team.id && !coach.interim) s = Math.max(s, coach.contract.salary * 1.15);
  return roundMoney(s);
}

/** What it takes for `teamId` to hire a coach, and whether he would come. */
export function coachTerms(state: GameState, coachId: number, teamId: number): CoachTerms {
  const coach = state.coaches[coachId];
  const team = state.teams[teamId];
  const current = teamCoach(state, teamId);
  const terms: CoachTerms = {
    coachId,
    teamId,
    salary: salaryAsk(coach, team),
    compensation: compensationOf(state, coach),
    severance: current && current.id !== coachId ? severanceOf(state, current) : 0,
    willing: true,
  };
  const no = (reason: string) => ({ ...terms, willing: false, reason });
  if (coach.retired) return no('Si è ritirato.');
  if (coach.teamId === teamId) return no('È già il vostro allenatore.');
  if (coach.interim) return no('È un tecnico delle giovanili, non è sul mercato.');
  if (team.reputation < coach.reputation - COACH.freeReputationGap) return no('Ritiene il progetto non all’altezza delle sue ambizioni.');
  if (coach.teamId !== null) {
    const club = state.teams[coach.teamId];
    const gap = state.meta.phase === 'offseason' ? COACH.poachReputationGap : COACH.poachReputationGap * 3;
    if (team.reputation < club.reputation + gap) {
      return no(
        state.meta.phase === 'offseason'
          ? `Non lascia ${club.name} per un club di pari livello.`
          : `A stagione in corso lascerebbe ${club.name} solo per un club molto più importante.`,
      );
    }
  }
  if (state.meta.phase === 'seasonOver') return no('La stagione è finita: riprova durante la pausa estiva.');
  return terms;
}

/** Last season of a new contract of `years` seasons. */
function contractEnd(state: GameState, years: number): number {
  return state.meta.season + Math.max(1, years) - (state.meta.phase === 'offseason' ? 1 : 0);
}

/** Sends the current coach of a club away (paid off) without replacing him. */
function releaseCoach(state: GameState, teamId: number, how: 'esonerato' | 'dimesso' | 'scadenza'): Coach | null {
  const coach = teamCoach(state, teamId);
  if (!coach) return null;
  const spell = lastSpell(coach, (s) => s.teamId === teamId);
  if (spell && how !== 'scadenza' && state.meta.phase === 'regular') spell.left = how;
  coach.teamId = null;
  coach.contract = { salary: 0, expiresSeason: state.meta.season - 1 };
  state.teams[teamId].coachId = null;
  // Caretakers go back to the youth staff.
  if (coach.interim) coach.retired = true;
  return coach;
}

/**
 * Hires a coach for a club: pays the compensation to his club and the
 * severance to the coach being replaced. Throws with an Italian message if
 * the deal is not possible.
 */
export function hireCoach(state: GameState, coachId: number, teamId: number, years: number): Coach {
  const terms = coachTerms(state, coachId, teamId);
  if (!terms.willing) throw new Error(terms.reason ?? 'Non accetta.');
  const team = state.teams[teamId];
  const cost = terms.compensation + terms.severance;
  if (teamId === state.meta.userTeamId && cost > Math.max(0, team.finances.cash)) {
    throw new Error('Non hai abbastanza cassa per indennizzo e buonuscita.');
  }
  const coach = state.coaches[coachId];
  const old = teamCoach(state, teamId);
  if (old) {
    pay(team, terms.severance);
    releaseCoach(state, teamId, 'esonerato');
    if (!old.interim) news(state, `${team.name}: esonerato ${coachName(old)}${terms.severance > 0 ? ` (buonuscita ${money(terms.severance)})` : ''}`, [teamId]);
  }
  const fromId = coach.teamId;
  if (fromId !== null) {
    const from = state.teams[fromId];
    pay(team, terms.compensation);
    receive(from, terms.compensation);
    releaseCoach(state, fromId, 'dimesso');
    news(state, `${coachName(coach)} lascia ${from.name} per ${team.name} (indennizzo ${money(terms.compensation)})`, [fromId, teamId]);
    // His old club needs a coach at once.
    replaceCoach(state, fromId, Rng.fromSeed(`${state.meta.seed}:coach-replace:${state.meta.season}:${fromId}:${coachId}`));
  }
  appointCoach(state, coach, teamId, terms.salary, contractEnd(state, years));
  news(state, `${team.name}: il nuovo allenatore è ${coachName(coach)} (contratto fino al ${coach.contract.expiresSeason + 1})`, [teamId]);
  return coach;
}

/** Sacks a club's coach: severance paid, caretaker appointed. */
export function sackCoach(state: GameState, teamId: number): Coach {
  const team = state.teams[teamId];
  const old = teamCoach(state, teamId);
  if (!old) throw new Error('La squadra non ha un allenatore.');
  if (old.interim) throw new Error('È già un traghettatore: assumi un nuovo allenatore per sostituirlo.');
  if (state.meta.phase === 'seasonOver') throw new Error('La stagione è finita: decidi nella pausa estiva.');
  const severance = severanceOf(state, old);
  pay(team, severance);
  releaseCoach(state, teamId, 'esonerato');
  const rng = Rng.fromSeed(`${state.meta.seed}:interim:${state.meta.season}:${teamId}:${old.id}`);
  const interim = appointInterim(state, teamId, rng);
  news(state, `${team.name}: esonerato ${coachName(old)} (buonuscita ${money(severance)}). Panchina affidata a ${coachName(interim)} (traghettatore)`, [teamId]);
  return interim;
}

/** Salary asked to extend the contract of a club's coach. */
export function coachRenewalAsk(state: GameState, teamId: number): number {
  const coach = teamCoach(state, teamId);
  if (!coach) return 0;
  const team = state.teams[teamId];
  if (coach.interim) return roundMoney(coachSalary(Math.max(coach.reputation, 35), teamEcon(team)));
  return roundMoney(Math.max(coach.contract.salary, salaryAsk({ ...coach, teamId: null }, team)));
}

/** Extends (or confirms, for a caretaker) the coach's contract. */
export function renewCoach(state: GameState, teamId: number, years: number): Coach {
  const coach = teamCoach(state, teamId);
  if (!coach) throw new Error('La squadra non ha un allenatore.');
  const salary = coachRenewalAsk(state, teamId);
  coach.contract = { salary, expiresSeason: Math.max(coach.contract.expiresSeason, contractEnd(state, years)) };
  if (coach.interim) {
    delete coach.interim;
    coach.reputation = Math.max(coach.reputation, 30);
    news(state, `${state.teams[teamId].name}: ${coachName(coach)} confermato allenatore`, [teamId]);
  } else news(state, `${state.teams[teamId].name}: ${coachName(coach)} rinnova fino al ${coach.contract.expiresSeason + 1}`, [teamId]);
  return coach;
}

// ---------------------------------------------------------------------------
// CPU clubs
// ---------------------------------------------------------------------------

/** Value of a candidate for a club (best coaches, with some taste). */
function candidateValue(c: Coach, rng: Rng): number {
  return coachOvr(c) + 0.25 * c.reputation + rng.normal(0, 3);
}

/**
 * A CPU club picks a new coach: the best free coach willing to come and
 * affordable, or (off-season, `poach`) the coach of a smaller club;
 * otherwise a caretaker.
 */
export function replaceCoach(state: GameState, teamId: number, rng: Rng, poach = false): Coach {
  const team = state.teams[teamId];
  const isUser = teamId === state.meta.userTeamId;
  if (!isUser) {
    const pool = freeCoaches(state).filter((c) => team.reputation >= c.reputation - COACH.freeReputationGap);
    if (poach) {
      for (const c of Object.values(state.coaches)) {
        if (c.retired || c.interim || c.teamId === null || c.teamId === teamId) continue;
        if (state.teams[c.teamId].reputation + COACH.poachReputationGap * 3 > team.reputation) continue;
        if (team.reputation < c.reputation - COACH.freeReputationGap) continue;
        pool.push(c);
      }
    }
    const ranked = pool
      .map((c) => ({ c, v: candidateValue(c, rng) - (c.teamId !== null ? 4 : 0) }))
      .sort((a, b) => b.v - a.v);
    for (const { c } of ranked.slice(0, 6)) {
      const comp = compensationOf(state, c);
      if (comp > Math.max(0, team.finances.cash) * 0.3) continue;
      // Poaching does not always work out.
      if (c.teamId !== null && !rng.chance(0.5)) continue;
      const salary = salaryAsk(c, team);
      const fromId = c.teamId;
      if (fromId !== null) {
        const from = state.teams[fromId];
        pay(team, comp);
        receive(from, comp);
        releaseCoach(state, fromId, 'dimesso');
        news(state, `${coachName(c)} lascia ${from.name} per ${team.name} (indennizzo ${money(comp)})`, [fromId, teamId]);
        replaceCoach(state, fromId, rng, false);
      }
      appointCoach(state, c, teamId, salary, contractEnd(state, rng.int(1, 3)));
      if (LEAGUE_BY_ID[team.leagueId]?.level === 1 || fromId === state.meta.userTeamId) {
        news(state, `${team.name} affida la panchina a ${coachName(c)}`, [teamId]);
      }
      return c;
    }
  }
  const interim = appointInterim(state, teamId, rng);
  if (isUser) news(state, `Panchina affidata al traghettatore ${coachName(interim)}: assumi un nuovo allenatore dalla pagina Allenatori`, [teamId]);
  return interim;
}

/** Expected league position of each team (by reputation), 1-based. */
function expectedRanks(state: GameState, table: StandingRow[]): Map<number, number> {
  const order = [...table].sort((a, b) => state.teams[b.teamId].reputation - state.teams[a.teamId].reputation || a.teamId - b.teamId);
  return new Map(order.map((r, i) => [r.teamId, i + 1]));
}

/** After each league result: the coaches' records. */
export function recordCoachResult(state: GameState, teamId: number, points: number): void {
  const coach = teamCoach(state, teamId);
  if (!coach) return;
  let spell = coach.career.at(-1);
  if (!spell || spell.teamId !== teamId || spell.season !== state.meta.season) {
    spell = { season: state.meta.season, teamId, leagueId: state.teams[teamId].leagueId, played: 0, points: 0 };
    coach.career.push(spell);
  }
  spell.played++;
  spell.points += points;
}

/** Mid-season: CPU clubs well below expectations may sack their coach. */
export function cpuCoachReview(state: GameState, day: number): void {
  if (day < COACH.sackFromDay || day % COACH.sackEveryDays !== 0) return;
  const rng = Rng.fromSeed(`${state.meta.seed}:coach-review:${state.meta.season}:${day}`);
  const S = state.meta.season;
  for (const comp of state.competitions.filter((c) => c.season === S && c.type === 'league')) {
    const table = computeStandings(state.teams, state.fixtures, comp.id, S);
    const n = table.length;
    if (n < 4) continue;
    const expected = expectedRanks(state, table);
    table.forEach((row, i) => {
      const teamId = row.teamId;
      if (teamId === state.meta.userTeamId) return;
      const coach = teamCoach(state, teamId);
      if (!coach || coach.interim) return;
      const spell = coach.career.at(-1);
      // At least a few matches in charge, and only one change of coach per season.
      if (!spell || spell.season !== S || spell.played < 6 || spell.midSeason) return;
      const gap = (i + 1 - (expected.get(teamId) ?? i + 1)) / n;
      if (gap < COACH.sackGap || !rng.chance(COACH.sackChance)) return;
      const team = state.teams[teamId];
      const severance = severanceOf(state, coach);
      pay(team, severance);
      releaseCoach(state, teamId, 'esonerato');
      const next = replaceCoach(state, teamId, rng);
      const level = LEAGUE_BY_ID[team.leagueId]?.level ?? 9;
      if (level === 1 || comp.id === teamCompetition(state.teams[state.meta.userTeamId])) {
        news(state, `${team.name} esonera ${coachName(coach)} (${i + 1}° posto): ${next.interim ? 'squadra al traghettatore' : 'arriva'} ${coachName(next)}`, [teamId]);
      }
    });
  }
}

/**
 * End of the season (before the new one starts): final positions in the
 * coaches' careers, reputation from results and trophies.
 * `trophies` maps a team id to the trophies it won.
 */
export function coachesSeasonEnd(state: GameState, tables: Map<string, StandingRow[]>, trophies: Map<number, string[]>): void {
  const S = state.meta.season;
  for (const table of tables.values()) {
    const n = table.length;
    if (n === 0) continue;
    const expected = expectedRanks(state, table);
    table.forEach((row, i) => {
      const coach = teamCoach(state, row.teamId);
      if (!coach) return;
      let spell = lastSpell(coach, (s) => s.season === S && s.teamId === row.teamId);
      if (!spell) {
        spell = { season: S, teamId: row.teamId, leagueId: state.teams[row.teamId].leagueId, played: 0, points: 0 };
        coach.career.push(spell);
      }
      spell.position = i + 1;
      spell.size = n;
      const won = trophies.get(row.teamId) ?? [];
      for (const name of won) coach.trophies.push({ season: S, name, teamId: row.teamId });
      const level = LEAGUE_BY_ID[state.teams[row.teamId].leagueId]?.level ?? 1;
      // Lower divisions count less for a coach's name.
      const weight = level === 1 ? 1 : level === 2 ? 0.6 : 0.35;
      const delta = (COACH.repPerTableShare * ((expected.get(row.teamId) ?? i + 1) - (i + 1))) / n + COACH.repPerTrophy * won.length;
      const drift = 0.1 * (reputationFor(coachOvr(coach)) - coach.reputation);
      coach.reputation = clamp(Math.round(coach.reputation + delta * weight + drift), 5, 99);
    });
  }
  // Coaches who were sacked keep a dent in their reputation.
  for (const c of Object.values(state.coaches)) {
    if (c.retired || c.teamId !== null) continue;
    if (c.career.some((s) => s.season === S && s.left === 'esonerato')) c.reputation = clamp(c.reputation - 2, 5, 99);
  }
}

/** Yearly evolution of a coach's attributes. */
function ageCoach(c: Coach, age: number, rng: Rng): void {
  const bump = (k: keyof Coach['attrs'], d: number) => (c.attrs[k] = clamp(c.attrs[k] + d, 20, 97));
  if (age < 46) {
    if (rng.chance(0.5)) bump('tactics', 1);
    if (rng.chance(0.3)) bump('adaptability', 1);
  }
  if (age > 60) {
    if (rng.chance(0.4)) bump('fitness', -1);
    if (rng.chance(0.3)) bump('motivation', -1);
  }
}

/**
 * Off-season (after the season number moved on): ageing and retirements,
 * expired contracts, CPU sackings after bad seasons, every vacant CPU bench
 * filled, fresh coaches on the market.
 */
export function coachesOffseason(state: GameState, rng: Rng): void {
  const season = state.meta.season;
  const S = season - 1;
  const userId = state.meta.userTeamId;
  // 1. Ageing and retirements.
  for (const c of Object.values(state.coaches)) {
    if (c.retired) continue;
    const age = coachAge(c, season);
    ageCoach(c, age, rng);
    const idle = c.teamId === null && !c.career.some((s) => s.season >= S - 1);
    const p = age >= COACH.retireFromAge ? COACH.retireChancePerYear * (age - COACH.retireFromAge + 1) : idle && age > 55 ? 0.25 : 0;
    if (!rng.chance(p)) continue;
    const teamId = c.teamId;
    if (teamId !== null) releaseCoach(state, teamId, 'scadenza');
    c.retired = true;
    if (teamId === userId) news(state, `${coachName(c)} si ritira a ${age} anni: serve un nuovo allenatore`, [userId]);
  }
  // 2. CPU clubs: expired contracts, caretakers, disappointing seasons.
  const vacant: number[] = [];
  for (const team of state.teams) {
    if (team.id === userId) continue;
    const coach = teamCoach(state, team.id);
    if (!coach) {
      vacant.push(team.id);
      continue;
    }
    const rec = team.record?.at(-1);
    const spell = lastSpell(coach, (s) => s.season === S && s.teamId === team.id);
    let gap = 0;
    if (rec && rec.season === S && spell?.position) {
      const peers = state.teams.filter((t) => t.leagueId === rec.leagueId && (t.group ?? null) === (team.group ?? null));
      const expected = [...peers].sort((a, b) => b.reputation - a.reputation).findIndex((t) => t.id === team.id) + 1;
      gap = (rec.position - Math.max(1, expected)) / Math.max(1, rec.size);
    }
    const expired = coach.contract.expiresSeason < season;
    const fire = coach.interim || (gap >= COACH.sackGap && rng.chance(COACH.summerSackChance));
    if (fire) {
      pay(team, severanceOf(state, coach));
      releaseCoach(state, team.id, 'esonerato');
      vacant.push(team.id);
    } else if (expired) {
      if (gap <= 0.15 && rng.chance(0.8)) {
        coach.contract = { salary: Math.max(coach.contract.salary, salaryAsk({ ...coach, teamId: null }, team)), expiresSeason: season + rng.int(0, 2) };
      } else {
        releaseCoach(state, team.id, 'scadenza');
        vacant.push(team.id);
      }
    }
  }
  // 3. Fresh coaches on the market, then the biggest clubs choose first.
  refillFreeCoaches(state, rng);
  vacant.sort((a, b) => state.teams[b].reputation - state.teams[a].reputation);
  for (const teamId of vacant) {
    if (teamCoach(state, teamId)) continue;
    replaceCoach(state, teamId, rng, true);
  }
  // The user's club: the coach must have a contract (warning; he leaves at the start of the season).
  const userCoach = teamCoach(state, userId);
  if (!userCoach) replaceCoach(state, userId, rng);
  else if (userCoach.contract.expiresSeason < season && !userCoach.interim) {
    news(state, `Il contratto di ${coachName(userCoach)} è scaduto: rinnovalo prima dell’inizio della stagione o se ne andrà`, [userId]);
  }
  refillFreeCoaches(state, rng);
}

/** Start of the season: the user's coach without a contract leaves. */
export function userCoachContractCheck(state: GameState, rng: Rng): void {
  const userId = state.meta.userTeamId;
  const coach = teamCoach(state, userId);
  if (coach && coach.contract.expiresSeason < state.meta.season) {
    if (coach.interim) {
      coach.contract.expiresSeason = state.meta.season;
      return;
    }
    releaseCoach(state, userId, 'scadenza');
    news(state, `${coachName(coach)} lascia la squadra a fine contratto`, [userId]);
    replaceCoach(state, userId, rng);
  }
  // Every club must have a coach.
  for (const team of state.teams) if (!teamCoach(state, team.id)) replaceCoach(state, team.id, rng);
}

/** Yearly wages of a club's coach. */
export function coachWages(state: GameState, teamId: number): number {
  return teamCoach(state, teamId)?.contract.salary ?? 0;
}

function money(x: number): string {
  if (Math.abs(x) >= 1_000_000) return `${(x / 1_000_000).toFixed(1).replace('.', ',')} mln`;
  return `${Math.round(x / 1000)} mila`;
}

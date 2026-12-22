/**
 * Core player movements: transfers, loans, releases. Higher-level logic
 * (negotiations, CPU behaviour, windows) lives in negotiation.ts, cpu.ts and
 * window.ts.
 */

import { coachTactics } from '../coach/coach';
import { GENERATION, MARKET, TRANSFERS, YOUTH } from '../config';
import { clubPayroll, payTransfer } from '../finance/finance';
import { playerEcon, teamEcon, wageFactor } from '../leagues/economy';
import { squadOf } from '../league/game';
import { invalidateRoster } from '../league/roster';
import { ageOf, playerOvr, roundMoney, salaryDemand } from '../ratings';
import type { GameState, Player, PlayerMove } from '../types';

export function maxRoster(state: GameState, teamId: number): number {
  return teamId === state.meta.userTeamId ? TRANSFERS.userMaxRoster : GENERATION.maxRoster;
}
export function minRoster(state: GameState, teamId: number): number {
  return teamId === state.meta.userTeamId ? TRANSFERS.userMinRoster : TRANSFERS.cpuSaleFloor;
}

/** Club that owns a player (the lender for players on loan), or null for free agents. */
export function ownerOf(p: Player): number | null {
  return p.loan ? p.loan.fromTeamId : p.teamId;
}

/**
 * Salary a player asks to join `buyerId`: what his level is worth in the
 * buyer's league (never less than 85% of what he earns now), more if the club
 * is less prestigious than his current one.
 */
export function joiningSalary(state: GameState, p: Player, buyerId?: number): number {
  const econ = buyerId !== undefined ? teamEcon(state.teams[buyerId]) : playerEcon(state, p.teamId);
  const base = Math.max(p.contract.salary * 0.85, salaryDemand(playerOvr(p), ageOf(p, state.meta.season), wageFactor(econ)));
  if (buyerId === undefined || p.teamId === null) return roundMoney(base);
  const gap = state.teams[p.teamId].reputation - state.teams[buyerId].reputation;
  return roundMoney(base * (1 + Math.max(0, gap) * MARKET.reputationWageFactor));
}

/** Rank (1 = best) of a player in his club's first team by OVR. */
export function rankInSquad(state: GameState, p: Player): number {
  if (p.teamId === null) return 99;
  const squad = squadOf(state, p.teamId).sort((a, b) => playerOvr(b) - playerOvr(a));
  const i = squad.findIndex((x) => x.id === p.id);
  return i < 0 ? 99 : i + 1;
}

/** Removes a player from his team's lineup and bench. */
export function dropFromTactics(state: GameState, teamId: number, playerId: number): void {
  const team = state.teams[teamId];
  const t = team.tactics;
  if (!t.lineup.includes(playerId) && !t.bench.includes(playerId)) return;
  // The coach picks a new lineup without him.
  team.tactics = coachTactics(state, team, squadOf(state, teamId));
}

function contractStart(state: GameState): number {
  return state.meta.phase === 'offseason' ? state.meta.season : state.meta.season + 1;
}

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

function newsFor(state: GameState, text: string, teams: number[], p: Player): void {
  // News only for moves that matter: the user's club, or real transfers between clubs.
  if (teams.includes(state.meta.userTeamId) || teams.length === 2) {
    state.news.push({ season: state.meta.season, kind: 'transfer', text, teamIds: teams, playerIds: [p.id] });
  }
}

/** Records a move in the global transfer log and in the player's own history. */
export function logMove(state: GameState, p: Player, move: PlayerMove): void {
  state.transfers.push({ ...move, playerId: p.id });
  (p.moves ??= []).push(move);
  if (p.moves.length > 40) p.moves = p.moves.slice(-40);
}

/** Permanent move (with fee and new contract). No checks: callers validate first. */
export function transferPlayer(state: GameState, p: Player, toTeamId: number | null, fee: number, salary?: number): void {
  invalidateRoster(state);
  const from = p.teamId;
  payTransfer(state, toTeamId, from, fee);
  p.teamId = toTeamId;
  p.squad = 'senior';
  p.loan = null;
  p.transferListed = false;
  if (from !== null) dropFromTactics(state, from, p.id);
  if (toTeamId !== null) {
    // An agreed salary is kept to the thousand (not rounded down below what was agreed).
    const pay = salary !== undefined ? Math.round(salary / 1000) * 1000 : roundMoney(joiningSalary(state, p, toTeamId));
    p.contract = { salary: pay, expiresSeason: contractStart(state) + TRANSFERS.contractYears - 1 };
  } else {
    p.contract = { ...p.contract, expiresSeason: Math.min(p.contract.expiresSeason, state.meta.season - 1) };
  }
  // Bans for accumulated yellows do not follow the player to another club.
  p.yellowAccum = 0;
  logMove(state, p, { season: state.meta.season, fromTeamId: from, toTeamId, fee });
  state.shortlist = state.shortlist.filter((id) => id !== p.id || toTeamId !== state.meta.userTeamId);
  const name = fullName(p);
  const teams = [from, toTeamId].filter((x): x is number => x !== null);
  const text =
    toTeamId === null
      ? `${name} lascia ${state.teams[from!].name} ed è svincolato`
      : from === null
        ? `${state.teams[toTeamId].name} ingaggia lo svincolato ${name}`
        : `${name} passa da ${state.teams[from].name} a ${state.teams[toTeamId].name}${fee > 0 ? ` per ${Math.round(fee / 100_000) / 10} mln` : ''}`;
  newsFor(state, text, teams, p);
}

/** Loan until the end of the current (or upcoming, in the off-season) season. */
export function loanPlayer(state: GameState, p: Player, toTeamId: number, fee: number): void {
  invalidateRoster(state);
  const from = p.teamId!;
  payTransfer(state, toTeamId, from, fee);
  p.teamId = toTeamId;
  p.squad = 'senior';
  p.transferListed = false;
  p.loan = { fromTeamId: from, untilSeason: state.meta.season };
  dropFromTactics(state, from, p.id);
  p.yellowAccum = 0;
  logMove(state, p, { season: state.meta.season, fromTeamId: from, toTeamId, fee, loan: 'start' });
  newsFor(state, `${fullName(p)} va in prestito da ${state.teams[from].name} a ${state.teams[toTeamId].name}`, [from, toTeamId], p);
}

/** Ends a loan: the player goes back to his club. */
export function endLoan(state: GameState, p: Player): void {
  if (!p.loan) return;
  invalidateRoster(state);
  const from = p.teamId;
  const back = p.loan.fromTeamId;
  const youth = p.loan.youth && ageOf(p, state.meta.season) < YOUTH.graduationAge;
  p.loan = null;
  p.teamId = back;
  if (youth) p.squad = 'youth';
  if (from !== null) dropFromTactics(state, from, p.id);
  logMove(state, p, { season: state.meta.season, fromTeamId: from, toTeamId: back, fee: 0, loan: 'end' });
}

export type Check = { ok: true } | { ok: false; reason: string };

/** Whether `buyerId` could take player `p` into its first team for this fee and salary. */
export function canAfford(state: GameState, buyerId: number, fee: number, salary: number, replacingSalary = 0, rosterSlack = 0): Check {
  const buyer = state.teams[buyerId];
  if (squadOf(state, buyerId).length >= maxRoster(state, buyerId) + rosterSlack) return { ok: false, reason: 'Rosa al completo.' };
  if (fee > buyer.finances.cash) return { ok: false, reason: 'Cassa insufficiente.' };
  if (clubPayroll(state, buyerId) - replacingSalary + salary > buyer.finances.wageBudget) {
    return { ok: false, reason: 'Monte ingaggi insufficiente.' };
  }
  return { ok: true };
}

/** Whether the owner can let `p` go without breaking its squad minimums. */
export function canLetGo(state: GameState, p: Player): Check {
  if (p.teamId === null) return { ok: true };
  if (p.squad === 'youth') return { ok: true };
  const squad = squadOf(state, p.teamId);
  const user = p.teamId === state.meta.userTeamId;
  // CPU clubs replace whoever leaves (see replenishSquad): they only stop
  // selling when the squad is already unusually short.
  const floor = user ? minRoster(state, p.teamId) : TRANSFERS.cpuSaleFloor;
  if (squad.length <= floor) return { ok: false, reason: `La rosa scenderebbe sotto i ${floor} giocatori.` };
  if (user && p.role === 'POR' && squad.filter((x) => x.role === 'POR').length <= TRANSFERS.minGoalkeepers) {
    return { ok: false, reason: `Servono almeno ${TRANSFERS.minGoalkeepers} portieri.` };
  }
  return { ok: true };
}

/** Signing a free agent (allowed outside the transfer windows). */
export function signFreeAgent(state: GameState, buyerId: number, playerId: number, salary?: number): Check {
  const p = state.players[playerId];
  if (!p || p.retired || p.teamId !== null) return { ok: false, reason: 'Il giocatore non è svincolato.' };
  const ask = joiningSalary(state, p, buyerId);
  const pay = salary ?? ask;
  if (pay < ask) return { ok: false, reason: `Chiede almeno ${Math.round(ask / 1000)}k l'anno.` };
  const c = canAfford(state, buyerId, 0, pay);
  if (!c.ok) return c;
  transferPlayer(state, p, buyerId, 0, pay);
  return { ok: true };
}

/** Releases a user player for free (he becomes a free agent). */
export function releasePlayer(state: GameState, playerId: number): Check {
  const p = state.players[playerId];
  const userId = state.meta.userTeamId;
  if (!p || p.teamId !== userId) return { ok: false, reason: 'Il giocatore non è nella tua squadra.' };
  if (p.loan) return { ok: false, reason: 'Il giocatore è in prestito.' };
  const c = canLetGo(state, p);
  if (!c.ok) return c;
  transferPlayer(state, p, null, 0);
  return { ok: true };
}

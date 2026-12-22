/**
 * Core player movements: transfers, loans, releases. Higher-level logic
 * (CPU behaviour, windows, offers to the agent's clients) lives in cpu.ts,
 * window.ts and agent/offers.ts.
 */

import { coachTactics } from '../coach/coach';
import { GENERATION, MARKET, TRANSFERS, YOUTH } from '../config';
import { isClient } from '../agent/agent';
import { clubPayroll, payTransfer } from '../finance/finance';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { playerEcon, teamEcon, wageFactor } from '../leagues/economy';
import { squadOf } from '../league/game';
import { invalidateRoster, rosterMove } from '../league/roster';
import { ageOf, playerOvr, roundMoney, salaryDemand } from '../ratings';
import type { GameState, Player, PlayerMove } from '../types';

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
  // Players without a club cannot hold out for their old wages.
  const base = Math.max(p.teamId === null ? 0 : p.contract.salary * 0.85, salaryDemand(playerOvr(p), ageOf(p, state.meta.season), wageFactor(econ)));
  if (buyerId === undefined || p.teamId === null) return roundMoney(base);
  const gap = state.teams[p.teamId].reputation - state.teams[buyerId].reputation;
  return roundMoney(base * (1 + Math.max(0, gap) * MARKET.reputationWageFactor));
}

/** Rank (1 = best) of a player in his club's first team by OVR. */
export function rankInSquad(state: GameState, p: Player): number {
  if (p.teamId === null || p.squad === 'youth') return 99;
  const ovr = playerOvr(p);
  let rank = 1;
  let after = false;
  for (const x of squadOf(state, p.teamId)) {
    if (x.id === p.id) after = true;
    else {
      const o = playerOvr(x);
      if (o > ovr || (o === ovr && !after)) rank++;
    }
  }
  return rank;
}

/** Minimum fee a club accepts for one of its players. */
export function askingPrice(state: GameState, p: Player): number {
  if (p.teamId === null) return 0;
  const rank = rankInSquad(state, p);
  let v = p.value * (MARKET.importance.find((x) => rank <= x.maxRank)?.factor ?? 1);
  if (p.squad === 'youth') v = p.value * 1.2;
  if (p.transferListed) v *= MARKET.listedDiscount;
  if (state.meta.phase !== 'offseason' && p.contract.expiresSeason <= state.meta.season) v *= MARKET.expiringDiscount;
  if (state.teams[p.teamId].finances.cash < 0) v *= MARKET.brokeDiscount;
  return roundMoney(v);
}

/** Removes a player from his team's lineup and bench. */
export function dropFromTactics(state: GameState, teamId: number, playerId: number): void {
  const team = state.teams[teamId];
  const t = team.tactics;
  if (!t.lineup.includes(playerId) && !t.bench.includes(playerId)) return;
  // The coach replaces him; he thinks about the formation again before the next match.
  team.tactics = coachTactics(state, team, squadOf(state, teamId), [t.formation]);
}

function contractStart(state: GameState): number {
  return state.meta.phase === 'offseason' ? state.meta.season : state.meta.season + 1;
}

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

function newsFor(state: GameState, text: string, teams: number[], p: Player): void {
  // News only for the moves that matter: the agent's clients and followed players, or deals of top-division clubs.
  const big = teams.length === 2 && teams.some((id) => LEAGUE_BY_ID[state.teams[id].leagueId]?.level === 1);
  if (big || isClient(p) || state.shortlist.includes(p.id)) {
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
  const from = p.teamId;
  payTransfer(state, toTeamId, from, fee);
  p.teamId = toTeamId;
  rosterMove(state, p, from);
  p.squad = 'senior';
  p.loan = null;
  p.transferListed = false;
  if (from !== null) dropFromTactics(state, from, p.id);
  if (toTeamId !== null) {
    const pay = salary !== undefined ? Math.round(salary) : roundMoney(joiningSalary(state, p, toTeamId));
    p.contract = { salary: pay, expiresSeason: contractStart(state) + TRANSFERS.contractYears - 1 };
  } else {
    p.contract = { ...p.contract, expiresSeason: Math.min(p.contract.expiresSeason, state.meta.season - 1) };
  }
  // Bans for accumulated yellows do not follow the player to another club.
  p.yellowAccum = 0;
  logMove(state, p, { season: state.meta.season, fromTeamId: from, toTeamId, fee });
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
  if (squadOf(state, buyerId).length >= GENERATION.maxRoster + rosterSlack) return { ok: false, reason: 'Rosa al completo.' };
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
  // Clubs replace whoever leaves (see replenishSquad): they only stop
  // selling when the squad is already unusually short.
  const floor = TRANSFERS.cpuSaleFloor;
  if (squad.length <= floor) return { ok: false, reason: `La rosa scenderebbe sotto i ${floor} giocatori.` };
  return { ok: true };
}


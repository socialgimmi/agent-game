import { CONTRACTS } from '../config';
import { clubPayroll } from '../finance/finance';
import { negotiateRenewal } from './negotiation';
import { playerEcon, wageFactor } from '../leagues/economy';
import { loanedOut, squadOf } from '../league/game';
import { ageOf, playerOvr, roundMoney, salaryDemand } from '../ratings';
import { Rng } from '../rng';
import type { GameState, Player, TransferOffer } from '../types';

/**
 * Players whose contract needs renewing: during the season, those expiring
 * at its end; in the off-season, those whose contract has already ended.
 */
export function expiringPlayers(state: GameState, teamId: number): Player[] {
  const limit = state.meta.phase === 'offseason' ? state.meta.season - 1 : state.meta.season;
  const owned = [...squadOf(state, teamId).filter((p) => !p.loan), ...loanedOut(state, teamId)];
  return owned.filter((p) => p.contract.expiresSeason <= limit);
}

/**
 * Salary the player asks to renew. Deterministic per player and season
 * (a personal factor between askFactorMin and askFactorMax).
 */
export function renewalAsk(state: GameState, p: Player): number {
  const r = Rng.fromSeed(`${state.meta.seed}:ask:${state.meta.season}:${p.id}`);
  const factor = r.float(CONTRACTS.askFactorMin, CONTRACTS.askFactorMax);
  const owner = p.loan ? p.loan.fromTeamId : p.teamId;
  return roundMoney(salaryDemand(playerOvr(p), ageOf(p, state.meta.season), wageFactor(playerEcon(state, owner))) * factor);
}

/** Yearly wages paid by a club (first team, academy, players on loan at the club). */
export function payroll(state: GameState, teamId: number): number {
  return clubPayroll(state, teamId);
}

export type RenewalOutcome =
  | { ok: true; salary: number; expiresSeason: number }
  | { ok: false; reason: 'tooLow' | 'wageBudget' | 'notExpiring' | 'invalid' | 'refused'; ask: number; message?: string };

/**
 * The user offers `salary` per year for `years` seasons. Players have a
 * hidden minimum below their request: an offer under it gets a lower counter
 * request, until the player's patience runs out.
 */
export function offerRenewal(state: GameState, playerId: number, salary: number, years: number): RenewalOutcome {
  const p = state.players[playerId];
  const teamId = state.meta.userTeamId;
  if (!p || ((p.teamId !== teamId || p.loan) && p.loan?.fromTeamId !== teamId) || years < 1 || years > CONTRACTS.maxYears || !(salary > 0)) {
    return { ok: false, reason: 'invalid', ask: p ? renewalAsk(state, p) : 0 };
  }
  const baseAsk = renewalAsk(state, p);
  if (!expiringPlayers(state, teamId).includes(p)) return { ok: false, reason: 'notExpiring', ask: baseAsk };
  const team = state.teams[teamId];
  if (payroll(state, teamId) - (p.teamId === teamId ? p.contract.salary : 0) + salary > team.finances.wageBudget) {
    return { ok: false, reason: 'wageBudget', ask: currentRenewalAsk(state, p) };
  }
  const talk = negotiateRenewal(state, p, baseAsk, salary, years);
  if (talk.result === 'refused') return { ok: false, reason: 'refused', ask: baseAsk, message: talk.message };
  if (talk.result === 'counter') return { ok: false, reason: 'tooLow', ask: talk.ask, message: talk.message };
  p.contract = { salary: talk.salary, expiresSeason: talk.expiresSeason };
  state.news.push({
    season: state.meta.season,
    kind: 'contract',
    text: `${p.firstName} ${p.lastName} rinnova fino al ${p.contract.expiresSeason}`,
    teamIds: [teamId],
    playerIds: [p.id],
  });
  return { ok: true, salary: talk.salary, expiresSeason: talk.expiresSeason };
}

/** What the player currently asks (his request goes down during the talks). */
export function currentRenewalAsk(state: GameState, p: Player): number {
  const o = state.offers.find((x) => x.kind === 'renewal' && x.playerId === p.id && x.season === state.meta.season && x.status !== 'accepted');
  return o?.salaryAsk ?? renewalAsk(state, p);
}

/** The open renewal talks with a player this season, if any. */
export function renewalTalks(state: GameState, p: Player): TransferOffer | undefined {
  return state.offers.find((x) => x.kind === 'renewal' && x.playerId === p.id && x.season === state.meta.season && x.status !== 'accepted');
}

/** Whether the player has broken off the renewal talks this season. */
export function renewalRefused(state: GameState, p: Player): boolean {
  return state.offers.some((x) => x.kind === 'renewal' && x.playerId === p.id && x.season === state.meta.season && x.status === 'rejected');
}

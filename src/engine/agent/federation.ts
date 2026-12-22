/** Rules of the federation: penalty points, fines, suspensions, appeals. MUTATES the state. */

import { FEDERATION, LICENCES } from '../config';
import { Rng } from '../rng';
import type { ContractOffer, GameState, Player } from '../types';
import { book, clientsOf, gainReputation, mandateOf, seasonAccounts, sendMessage, skillOf } from './agent';
import type { Outcome } from './recruit';
import { absoluteWeek } from './time';

/** Weeks of suspension left (0 = none). */
export function suspensionLeft(state: Pick<GameState, 'agent' | 'meta'>): number {
  return Math.max(0, state.agent.discipline.suspendedUntil - absoluteWeek(state));
}

/** Why a suspended agent cannot work (null = he can). */
export function suspensionObstacle(state: Pick<GameState, 'agent' | 'meta'>): string | null {
  const left = suspensionLeft(state);
  return left > 0 ? `Sei sospeso dalla federazione ancora per ${left} ${left === 1 ? 'settimana' : 'settimane'}.` : null;
}

/** Penalty points for a broken rule, with the sanction they lead to. Returns what happened, for the user. */
export function sanction(state: GameState, points: number, text: string): string {
  const F = FEDERATION;
  const a = state.agent;
  const d = a.discipline;
  d.points += points;
  d.log.push({ season: state.meta.season, week: state.meta.week, text, points });
  d.log = d.log.slice(-20);
  let what = 'Ammonizione';
  if (d.points >= F.fine.from) {
    const fine = Math.round((F.fine.base + seasonAccounts(state, state.meta.season).income * F.fine.perPoint * points) / 10) * 10;
    book(state, 'legal', -fine, 'Multa della federazione');
    what = `Multa di ${fine.toLocaleString('it-IT')} €`;
  }
  if (d.points >= F.suspension.from) {
    const weeks = F.suspension.weeks + (d.points - F.suspension.from) * F.suspension.perPoint;
    d.suspendedUntil = Math.max(d.suspendedUntil, absoluteWeek(state)) + weeks;
    delete d.appealed;
    what += ` e sospensione di ${weeks} settimane`;
  }
  if (d.points >= F.downgrade && a.licence > 0) {
    a.licence--;
    d.points = F.suspension.from - 1;
    what += `, licenza ridotta a ${LICENCES[a.licence].id}`;
  }
  gainReputation(state, d.points >= F.suspension.from ? F.reputation.suspension : d.points >= F.fine.from ? F.reputation.fine : F.reputation.warning, a.country);
  sendMessage(state, { kind: 'info', title: 'Provvedimento della federazione', text: `${text} ${what}. Ora hai ${d.points} punti di penalità.` });
  return `${what}: la federazione ti ha scoperto.`;
}

export function appealObstacle(state: GameState): string | null {
  if (suspensionLeft(state) === 0) return 'Non sei sospeso.';
  if (state.agent.discipline.appealed) return 'Hai già fatto ricorso.';
  if (state.agent.cash < FEDERATION.appeal.cost) return 'Non hai abbastanza soldi per il ricorso.';
  return null;
}

export function appealChance(state: Pick<GameState, 'agent'>): number {
  return Math.min(0.9, FEDERATION.appeal.base + skillOf(state.agent, 'legal') * FEDERATION.appeal.perLegal);
}

/** An appeal halves what is left of a suspension, if it is accepted. */
export function appeal(state: GameState): Outcome {
  const obstacle = appealObstacle(state);
  if (obstacle) return { ok: false, reason: obstacle };
  const d = state.agent.discipline;
  book(state, 'legal', -FEDERATION.appeal.cost, 'Ricorso alla federazione');
  d.appealed = true;
  if (!Rng.fromSeed(`${state.meta.seed}:ricorso:${d.suspendedUntil}`).chance(appealChance(state))) return { ok: false, reason: 'Ricorso respinto: la sospensione resta.' };
  d.suspendedUntil = absoluteWeek(state) + Math.floor(suspensionLeft(state) / 2);
  return { ok: true, message: 'Ricorso accolto: la sospensione è dimezzata.' };
}

/** Every summer some points are forgiven. */
export function forgivePoints(state: GameState): void {
  const d = state.agent.discipline;
  d.points = Math.max(0, d.points - FEDERATION.yearly);
}

// --- Conflicts of interest --------------------------------------------------------

/** The agent is paid by both sides beyond what the rules allow without declaring it. */
export function isDoubleMandate(state: GameState, o: ContractOffer): boolean {
  return o.kind !== 'loan' && (mandateOf(state, o.playerId)?.commission ?? 0) > 0 && o.agentFee > o.salary * FEDERATION.conflict.limit;
}

/** Other clients who play in the same role at a club. */
export function sameRoleClients(state: GameState, p: Player, clubId: number): Player[] {
  return clientsOf(state).filter((x) => x.id !== p.id && x.teamId === clubId && x.squad === 'senior' && x.position === p.position);
}

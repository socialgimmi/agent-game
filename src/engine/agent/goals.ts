/** Goals of the season and milestones of the career. MUTATES the state. */

import { GOALS } from '../config';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { Rng } from '../rng';
import type { GameState, MilestoneId, SeasonGoal, SeasonGoalKind } from '../types';
import { clientsOf, gainReputation, levelIndex, seasonAccounts, sendMessage } from './agent';

/** Current value of what a goal measures. */
export function goalValue(state: GameState, g: SeasonGoal): number {
  const a = state.agent;
  switch (g.kind) {
    case 'contratti':
      return a.signed - g.start;
    case 'assistiti':
      return a.mandates.length;
    case 'incassi':
      return seasonAccounts(state, state.meta.season).income;
    case 'osservati':
      return a.observed - g.start;
    case 'sponsor':
      return a.sponsored - g.start;
    case 'reputazione':
      return Math.max(0, Math.floor((a.reputation - g.start) * 10) / 10);
  }
}

export function setSeasonGoals(state: GameState): void {
  const a = state.agent;
  const level = levelIndex(a);
  const kinds = Rng.fromSeed(`${state.meta.seed}:obiettivi:${state.meta.season}`)
    .shuffle(Object.keys(GOALS.season) as SeasonGoalKind[])
    // Nothing already reached, or impossible near the top.
    .filter((k) => !(k === 'assistiti' && a.mandates.length >= GOALS.season.assistiti[level]) && !(k === 'reputazione' && a.reputation > 90))
    .slice(0, GOALS.perSeason);
  a.goals = kinds.map((kind) => ({
    kind,
    target: GOALS.season[kind][level],
    start: kind === 'contratti' ? a.signed : kind === 'osservati' ? a.observed : kind === 'reputazione' ? a.reputation : kind === 'sponsor' ? a.sponsored : 0,
    done: false,
  }));
}

export function milestoneReached(state: GameState, id: MilestoneId): boolean {
  const a = state.agent;
  switch (id) {
    case 'primoContratto':
      return a.signed > 0;
    case 'cinqueAssistiti':
      return a.mandates.length >= 5;
    case 'primoSponsor':
      return a.sponsored > 0;
    case 'battiRivale':
      return a.rivals.some((r) => r.lost > 0);
    case 'licenzaNazionale':
      return a.licence >= 1;
    case 'primoUfficio':
      return a.office >= 1;
    case 'conto100k':
      return a.cash >= 100_000 && !a.loan;
    case 'massimaSerie':
      return clientsOf(state).some((p) => p.teamId !== null && p.squad === 'senior' && LEAGUE_BY_ID[state.teams[p.teamId].leagueId]?.level === 1);
    case 'nazionale':
      return clientsOf(state).some((p) => (p.caps ?? 0) > 0);
    case 'internazionale':
      return levelIndex(a) >= 3;
    case 'conto1m':
      return a.cash >= 1_000_000 && !a.loan;
    case 'superAgente':
      return levelIndex(a) >= 4;
  }
}

export function checkGoals(state: GameState): void {
  const a = state.agent;
  for (const g of a.goals) {
    if (g.done || goalValue(state, g) < g.target) continue;
    g.done = true;
    gainReputation(state, GOALS.seasonReward, a.country);
    sendMessage(state, { kind: 'info', title: 'Obiettivo della stagione raggiunto', text: 'La tua reputazione cresce. Trovi gli obiettivi nel tuo profilo.' });
  }
  for (const m of GOALS.milestones) {
    if (a.milestones.includes(m.id) || !milestoneReached(state, m.id)) continue;
    a.milestones.push(m.id);
    gainReputation(state, m.reward, a.country);
    sendMessage(state, { kind: 'info', title: 'Traguardo di carriera raggiunto', text: 'Un passo importante per la tua agenzia: lo trovi nel tuo profilo.' });
  }
}

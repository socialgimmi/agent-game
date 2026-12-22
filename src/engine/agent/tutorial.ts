/**
 * Guide of the first weeks: each step ends when the agent really does what it
 * asks (or, for the last ones, when the user has read it). MUTATES the state.
 */

import { AGENT, TUTORIAL } from '../config';
import type { GameState, Player, TutorialStep } from '../types';
import { interestedClubs } from './offers';
import { approachChance, approachObstacle, isMinor, isWithinReach } from './recruit';

export const TUTORIAL_STEPS: readonly TutorialStep[] = ['assistito', 'club', 'offerta', 'contratto', 'conti', 'crescere'];

/** Steps that only have to be read. */
export const READ_ONLY_STEPS: readonly TutorialStep[] = ['conti', 'crescere'];

function stepDone(state: GameState, step: TutorialStep): boolean {
  const a = state.agent;
  if (a.signed > 0) return !READ_ONLY_STEPS.includes(step);
  switch (step) {
    case 'assistito':
      return a.mandates.length > 0;
    case 'club':
      return a.searches.length > 0 || a.offers.length > 0;
    case 'offerta':
      return a.offers.some((o) => o.status === 'pending');
    default:
      return false;
  }
}

/**
 * Step to show now (null = guide finished or hidden). Before the first
 * contract it can go back: the only client may leave, or every offer expire.
 */
export function tutorialStep(state: GameState): TutorialStep | null {
  const t = state.agent.tutorial;
  if (t.hidden || state.agent.over) return null;
  return TUTORIAL_STEPS.find((s) => !t.read.includes(s) && !stepDone(state, s)) ?? null;
}

/** The user has read an explanation. */
export function readTutorial(state: GameState, step: TutorialStep): void {
  const t = state.agent.tutorial;
  if (READ_ONLY_STEPS.includes(step) && !t.read.includes(step)) t.read.push(step);
}

export function setTutorialHidden(state: GameState, hidden: boolean): void {
  state.agent.tutorial.hidden = hidden;
  // Asked again after the end: the explanations can be read once more.
  if (!hidden && tutorialStep(state) === null) state.agent.tutorial.read = [];
}

/** Players without a club who would probably say yes and whom some clubs would sign: good first clients. */
export function suggestedPlayers(state: GameState): Player[] {
  const terms = { commission: AGENT.commissionDefault, years: 1 };
  const candidates = Object.values(state.players)
    .filter((p) => p.teamId === null && p.agentId == null && !isMinor(state, p) && isWithinReach(state, p) && approachObstacle(state, p) === null)
    .map((p) => ({ p, chance: approachChance(state, p, terms).chance }))
    .sort((x, y) => y.chance - x.chance || x.p.id - y.p.id);
  // Among those almost as willing as the most willing one, the most valuable first: they earn better contracts.
  const willing = candidates.filter((x) => x.chance >= candidates[0].chance - TUTORIAL.chanceGap).sort((x, y) => y.p.value - x.p.value || x.p.id - y.p.id);
  const out: Player[] = [];
  for (const { p } of willing.slice(0, TUTORIAL.candidates)) {
    if (interestedClubs(state, p).length >= TUTORIAL.minClubs) out.push(p);
    if (out.length === TUTORIAL.suggestions) break;
  }
  return out;
}

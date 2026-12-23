/** Negotiating a mandate: the first meeting, the proposals and what the player (or his family) asks for. MUTATES the state. */

import { AGENT, MANDATES, SKILLS } from '../config';
import { Rng } from '../rng';
import type { GameState, MandateTalk, MandateTerms, Player, PromiseKind } from '../types';
import { book, clientCapacity, countAction, practise, sendMessage } from './agent';
import { suspensionObstacle } from './federation';
import { personalityOf, promiseObstacle } from './people';
import { approachChance, approachObstacle, describeMandate, giftMax, isMinor, legalTerms, nearHomeObstacle, refusalEnd, signMandate, tripCost, type Outcome } from './recruit';
import { afterRivalApproach, hasOtherAgent } from './rivals';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

export function talkOf(state: Pick<GameState, 'agent'>, playerId: number): MandateTalk | undefined {
  return state.agent.talks.find((t) => t.playerId === playerId);
}

/** The trip to meet him: from now on he can be made more than one proposal. */
export function openTalk(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = approachObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  const now = absoluteWeek(state);
  const minor = isMinor(state, p);
  countAction(state, 'meeting');
  book(state, 'travel', -tripCost(state, p), `Viaggio per incontrare ${fullName(p)}`, p.id);
  practise(state, 'charisma', SKILLS.practice.meeting);
  if (minor) practise(state, 'legal', SKILLS.practice.minor);
  state.agent.talks.push({
    playerId,
    week: now,
    expiresWeek: now + MANDATES.talk.weeks,
    previous: hasOtherAgent(p) ? p.agentId! : null,
    threshold: Rng.fromSeed(`${state.meta.seed}:incontro:${now}:${p.id}`).next(),
    patience: Rng.fromSeed(`${state.meta.seed}:pazienza:${now}:${p.id}`).int(...MANDATES.talk.patience),
    floor: 0,
    log: [],
  });
  return { ok: true, message: minor ? `Sei a casa di ${fullName(p)}: la famiglia ascolta la tua proposta.` : `Hai incontrato ${fullName(p)}: ora fagli la tua proposta.` };
}

/** Why a proposal cannot be made now (null = it can). */
export function proposalObstacle(state: GameState, p: Player, terms: MandateTerms): string | null {
  const suspended = suspensionObstacle(state);
  if (suspended) return suspended;
  if (state.agent.mandates.length >= clientCapacity(state.agent)) return 'Hai già il massimo di assistiti che riesci a seguire.';
  const t = legalTerms(state, p, terms);
  for (const k of t.promises ?? []) {
    const o = promiseObstacle(state, p, k);
    if (o) return o;
  }
  if (t.nearHome) {
    const o = nearHomeObstacle(state, p);
    if (o) return o;
  }
  if ((t.gift ?? 0) > state.agent.cash) return 'Non hai i soldi che gli stai offrendo.';
  return null;
}

/** Chance that he says yes to these terms, given what he has already refused and asked for. */
export function talkChance(state: GameState, talk: MandateTalk, terms: MandateTerms): number {
  const p = state.players[talk.playerId];
  const { chance } = approachChance(state, p, terms);
  const top = talk.counter ? approachChance(state, p, talk.counter).chance : 1;
  if (chance >= top) return 1;
  return Math.max(0, chance - talk.floor) / Math.max(0.01, top - talk.floor);
}

/** What he would sign: starting from the agent's proposal, he asks for the things he cares about until he is convinced. */
function counterOf(state: GameState, p: Player, talk: MandateTalk, terms: MandateTerms): MandateTerms | null {
  if (talk.threshold - approachChance(state, p, terms).chance > MANDATES.talk.counterGap) return null;
  const who = personalityOf(state, p);
  const wants = isMinor(state, p) ? MANDATES.wants.family[who.family.wish] : MANDATES.wants.player[who.priority];
  let t = legalTerms(state, p, terms);
  let changes = 0;
  for (const want of wants) {
    if (approachChance(state, p, t).chance > talk.threshold) break;
    const next = { ...t };
    if (want === 'gift') next.gift = giftMax(p);
    else if (want === 'commission') next.commission = Math.max(AGENT.commissionMin, Math.round((t.commission - 0.01) * 200) / 200);
    else if (want === 'care') next.care = Math.min(MANDATES.care.length - 1, (t.care ?? 0) + 1);
    else if (want === 'exit') next.exit = true;
    else if (want === 'years') next.years = Math.max(1, t.years - 1);
    else if (want === 'sponsor') next.sponsorShare = MANDATES.sponsorShares[0];
    else if (want === 'nearHome') next.nearHome = nearHomeObstacle(state, p) === null;
    else if (want === 'adult') next.adultCommission = t.adultCommission === undefined ? undefined : AGENT.commissionMin;
    else {
      const kind = MANDATES.promiseOf[want].find((k: PromiseKind) => !t.promises?.includes(k) && promiseObstacle(state, p, k) === null);
      if (kind) next.promises = [...(t.promises ?? []), kind];
    }
    const legal = legalTerms(state, p, next);
    // Things that would not make him happier are not asked for.
    if (approachChance(state, p, legal).chance <= approachChance(state, p, t).chance) continue;
    t = legal;
    if (++changes >= MANDATES.talk.maxRequests) break;
  }
  return approachChance(state, p, t).chance > talk.threshold ? t : null;
}

/** He says no for good: the agent can try again from the next transfer window. */
function endTalk(state: GameState, talk: MandateTalk): string {
  const p = state.players[talk.playerId];
  state.agent.talks = state.agent.talks.filter((x) => x !== talk);
  state.agent.refusals[p.id] = refusalEnd(state);
  return talk.previous === null ? '' : afterRivalApproach(state, p, talk.previous, false);
}

export function proposeMandate(state: GameState, playerId: number, terms: MandateTerms): Outcome {
  const talk = talkOf(state, playerId);
  const p = state.players[playerId];
  if (!talk || !p) return { ok: false, reason: 'La trattativa è chiusa.' };
  const obstacle = proposalObstacle(state, p, terms);
  if (obstacle) return { ok: false, reason: obstacle };
  const minor = isMinor(state, p);
  const t = legalTerms(state, p, terms);
  const { chance } = approachChance(state, p, t);
  if (talk.threshold < chance) {
    state.agent.talks = state.agent.talks.filter((x) => x !== talk);
    return signMandate(state, p, t, talk.previous);
  }
  const who = minor ? `La famiglia di ${fullName(p)}` : fullName(p);
  talk.log.push({ who: 'agent', text: describeMandate(state, p, t).join(', ') });
  talk.floor = Math.max(talk.floor, chance);
  talk.patience -= talk.threshold - chance > MANDATES.talk.farGap ? 2 : 1;
  if (talk.patience <= 0) {
    const note = endTalk(state, talk);
    return { ok: false, reason: `${who} non ${minor ? 'è convinta' : 'accetta la tua proposta'}: potrai riprovarci con la prossima finestra di mercato.${note}` };
  }
  const counter = counterOf(state, p, talk, t);
  if (counter) {
    talk.counter = counter;
    const before = describeMandate(state, p, t);
    const asked = describeMandate(state, p, counter).filter((x) => !before.includes(x));
    talk.log.push({ who: 'player', text: `${minor ? 'Firmiamo se ci vieni' : 'Firmo se mi vieni'} incontro: ${asked.join(', ')}.` });
    return { ok: true, message: `${who} non dice ancora di sì, ma ti ha detto a quali condizioni firmerebbe.` };
  }
  talk.log.push({ who: 'player', text: minor ? 'Siamo ancora lontani: non ci sentiamo sicuri di affidartelo.' : 'Siamo ancora lontani: non mi hai convinto.' });
  return { ok: true, message: `${who} non è convint${minor ? 'a' : 'o'}: serve una proposta molto migliore.` };
}

/** The agent gives up. */
export function leaveTalk(state: GameState, playerId: number): Outcome {
  const talk = talkOf(state, playerId);
  if (!talk) return { ok: false, reason: 'La trattativa è già chiusa.' };
  const note = endTalk(state, talk);
  return { ok: true, message: `Hai lasciato la trattativa con ${fullName(state.players[playerId])}.${note}` };
}

/** One meeting, one proposal, no bargaining. */
export function approachPlayer(state: GameState, playerId: number, terms: MandateTerms): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = approachObstacle(state, p) ?? proposalObstacle(state, p, terms);
  if (obstacle) return { ok: false, reason: obstacle };
  openTalk(state, playerId);
  talkOf(state, playerId)!.patience = 1;
  return proposeMandate(state, playerId, terms);
}

/** Weekly: players who are tired of waiting, or who chose somebody else. */
export function talksWeek(state: GameState): void {
  const now = absoluteWeek(state);
  for (const talk of [...state.agent.talks]) {
    const p = state.players[talk.playerId];
    if (!p || p.retired || (p.agentId ?? null) !== talk.previous) {
      state.agent.talks = state.agent.talks.filter((x) => x !== talk);
      if (p && !p.retired) sendMessage(state, { kind: 'info', title: `${fullName(p)} non tratta più con te`, text: 'Nel frattempo la sua situazione è cambiata: la trattativa per il mandato è chiusa.', playerId: p.id });
    } else if (talk.expiresWeek <= now) {
      const note = endTalk(state, talk);
      sendMessage(state, { kind: 'info', title: `${fullName(p)} non ha più aspettato`, text: `La trattativa per il mandato è finita senza accordo: potrai riprovarci con la prossima finestra di mercato.${note}`, playerId: p.id });
    }
  }
}


/** Finding clients: who can be approached, the chance of a yes, mandates. These functions MUTATE the state. */

import { AGENT, LICENCES, OFFICES, PEOPLE, SCOUTING, SKILLS } from '../config';
import { nextWindowWeek } from '../market/window';
import { ageOf, playerOvr } from '../ratings';
import { Rng } from '../rng';
import { OTHER_AGENT, USER_AGENT, type GameState, type Mandate, type Player, type PromiseKind } from '../types';
import { book, clientCapacity, isLocalClub, levelIn, mandateOf, practise, reputationIn, sendMessage, skillOf, countAction, limitObstacle, teamCountryOf, worksIn } from './agent';
import { freshBond, newPromise, promiseObstacle } from './people';
import { suspensionObstacle } from './federation';
import { freshImage } from './media';
import { afterRivalApproach, hasOtherAgent, indemnityFor, otherMandateEnding, rivalFactors } from './rivals';
import { knowledgeOf } from './scouting';
import { absoluteWeek } from './time';

export type Outcome = { ok: true; message: string } | { ok: false; reason: string };

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

export function isMinor(state: Pick<GameState, 'meta'>, p: Player): boolean {
  return ageOf(p, state.meta.season) < AGENT.adultAge;
}

/** Country where a player can be met: his club's, or his own if he has no club. */
export function playerCountry(state: Pick<GameState, 'teams'>, p: Player): string {
  return p.teamId === null ? p.regionId : teamCountryOf(state.teams[p.teamId]);
}

export function tripCost(state: Pick<GameState, 'teams' | 'agent'>, p: Player): number {
  return playerCountry(state, p) === state.agent.country ? AGENT.travelCost : AGENT.travelCost * AGENT.travelAbroadFactor;
}

/** Players the agent can hear about at his level (some may already have an agent). */
export function isWithinReach(state: Pick<GameState, 'meta' | 'teams' | 'agent'>, p: Player): boolean {
  if (p.retired || ageOf(p, state.meta.season) < AGENT.minAge) return false;
  const country = playerCountry(state, p);
  return worksIn(state.agent, country) && playerOvr(p) <= levelIn(state.agent, country).maxOvr;
}

/** After a no: the opening of the next transfer window, or a few weeks later when it is about to open. */
function refusalEnd(state: GameState): number {
  return Math.max(nextWindowWeek(state), absoluteWeek(state) + AGENT.approach.refusalMinWeeks);
}

function retryWhen(state: GameState, until: number): string {
  const weeks = until - absoluteWeek(state);
  return `${weeks === 1 ? 'la prossima settimana' : `tra ${weeks} settimane`}${until === nextWindowWeek(state) ? ', quando riapre il mercato' : ''}`;
}

/** Refusals that are over: the agent is told whom he can talk to again. */
export function refusalsWeek(state: GameState): void {
  const a = state.agent;
  const now = absoluteWeek(state);
  const over = Object.keys(a.refusals).map(Number).filter((id) => a.refusals[id] <= now);
  for (const id of over) delete a.refusals[id];
  const again = over.map((id) => state.players[id]).filter((p) => p && p.agentId !== USER_AGENT && isWithinReach(state, p));
  if (again.length === 0) return;
  sendMessage(state, {
    kind: 'info',
    title: again.length === 1 ? `Puoi riprovarci con ${fullName(again[0])}` : `Puoi riprovarci con ${again.length} giocatori`,
    text: 'Non avevano voluto lavorare con te: ora sono di nuovo disposti ad ascoltarti.',
    playerIds: again.map((p) => p.id),
  });
}

/** Why a player cannot be approached now (null = he can). */
export function approachObstacle(state: GameState, p: Player): string | null {
  const a = state.agent;
  if (p.retired) return 'Si è ritirato.';
  if (p.agentId === USER_AGENT) return 'È già un tuo assistito.';
  const suspended = suspensionObstacle(state);
  if (suspended) return suspended;
  if (ageOf(p, state.meta.season) < AGENT.minAge) return `Troppo giovane: si può firmare un mandato dai ${AGENT.minAge} anni.`;
  if (!worksIn(a, playerCountry(state, p))) return 'Gioca in un paese in cui non puoi ancora lavorare.';
  if (playerOvr(p) > levelIn(a, playerCountry(state, p)).maxOvr) return 'È fuori dalla tua portata: ti serve più reputazione.';
  const minors = LICENCES[a.licence].minors;
  if (isMinor(state, p) && a.mandates.filter((m) => state.players[m.playerId] && isMinor(state, state.players[m.playerId])).length >= minors) return `La tua licenza permette al massimo ${minors} minorenni.`;
  const until = a.refusals[p.id];
  if (until !== undefined && until > absoluteWeek(state)) return `Per ora non vuole ascoltarti: puoi riprovare ${retryWhen(state, until)}.`;
  if (a.mandates.length >= clientCapacity(a)) return 'Hai già il massimo di assistiti che riesci a seguire.';
  const limit = limitObstacle(state, 'meeting');
  if (limit) return limit;;
  const indemnity = hasOtherAgent(p) && !otherMandateEnding(state, p) ? indemnityFor(p) : 0;
  if (a.cash < tripCost(state, p) + indemnity) return indemnity > 0 ? 'Non hai abbastanza soldi per il viaggio e l’indennizzo al suo procuratore.' : 'Non hai abbastanza soldi per il viaggio.';
  return null;
}

export interface MandateTerms {
  commission: number;
  years: number;
  /** What the agent promises to get the mandate. */
  promise?: PromiseKind;
}

/** Terms brought within the rules (minors: one season, no commission). */
export function legalTerms(state: Pick<GameState, 'meta'>, p: Player, t: MandateTerms): MandateTerms {
  const minor = isMinor(state, p);
  return {
    commission: minor ? 0 : Math.max(AGENT.commissionMin, Math.min(AGENT.commissionMax, t.commission)),
    years: Math.max(1, Math.min(minor ? AGENT.minorMaxYears : AGENT.mandateMaxYears, Math.round(t.years))),
    ...(t.promise ? { promise: t.promise } : {}),
  };
}

export interface ChanceFactor {
  label: string;
  effect: number;
}

/** Chance that the player signs, with the factors shown to the user. */
export function approachChance(state: GameState, p: Player, terms: MandateTerms): { chance: number; factors: ChanceFactor[] } {
  const C = AGENT.approach;
  const a = state.agent;
  const t = legalTerms(state, p, terms);
  const minor = isMinor(state, p);
  const expected = Math.max(0, (playerOvr(p) - C.expectedReputation.fromOvr) * C.expectedReputation.perPoint);
  const factors: ChanceFactor[] = [
    { label: 'Il tuo carisma', effect: (skillOf(a, 'charisma') - AGENT.baseSkill) * C.perCharisma },
    { label: 'La tua reputazione rispetto al suo livello', effect: (reputationIn(a, playerCountry(state, p)) - expected) * C.perReputation },
  ];
  if (minor) factors.push({ label: 'Consenso della famiglia', effect: C.family + skillOf(a, 'legal') * C.perLegalFamily });
  else factors.push({ label: 'Commissione richiesta', effect: -(t.commission - C.commissionReference) * 100 * C.perCommissionPoint });
  if (t.years > 1) factors.push({ label: 'Durata del mandato', effect: -(t.years - 1) * C.perExtraYear });
  if (a.office > 0) factors.push({ label: 'La tua sede', effect: OFFICES[a.office].approach });
  if (knowledgeOf(state, p.id) >= 1) factors.push({ label: 'Lo hai già seguito dal vivo', effect: SCOUTING.approachBonus });
  if (t.promise) factors.push({ label: 'La tua promessa', effect: PEOPLE.promises.approachBonus });
  factors.push(...rivalFactors(state, p));
  if (p.teamId === null) factors.push({ label: 'È senza squadra', effect: C.free });
  else if (isLocalClub(a, state.teams[p.teamId])) factors.push({ label: 'Gioca nella tua zona', effect: C.sameZone });
  const sum = factors.reduce((s, f) => s + f.effect, C.base);
  return { chance: Math.max(C.min, Math.min(C.max, sum)), factors };
}

/** The agent meets a player and offers him a mandate. */
export function approachPlayer(state: GameState, playerId: number, terms: MandateTerms): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = approachObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  const t = legalTerms(state, p, terms);
  const broken = t.promise ? promiseObstacle(state, p, t.promise) : null;
  if (broken) return { ok: false, reason: broken };
  const { chance } = approachChance(state, p, t);
  countAction(state, 'meeting');
  book(state, 'travel', -tripCost(state, p), `Viaggio per incontrare ${fullName(p)}`, p.id);
  practise(state, 'charisma', SKILLS.practice.meeting);
  if (isMinor(state, p)) practise(state, 'legal', SKILLS.practice.minor);
  const rng = Rng.fromSeed(`${state.meta.seed}:incontro:${absoluteWeek(state)}:${p.id}`);
  const previous = hasOtherAgent(p) ? p.agentId! : null;
  if (!rng.chance(chance)) {
    const note = previous === null ? '' : afterRivalApproach(state, p, previous, false);
    state.agent.refusals[p.id] = refusalEnd(state);
    return { ok: false, reason: isMinor(state, p) ? `La famiglia di ${fullName(p)} non è convinta: potrai riprovarci con la prossima finestra di mercato.${note}` : `${fullName(p)} non accetta la tua proposta: potrai riprovarci con la prossima finestra di mercato.${note}` };
  }
  const mandate: Mandate = {
    playerId: p.id,
    startSeason: state.meta.season,
    expiresSeason: state.meta.season + t.years - 1,
    commission: t.commission,
    trust: AGENT.trust.start,
    teamId: p.teamId,
    ...freshBond(state),
    ...freshImage(state, p),
  };
  if (t.promise) mandate.promises.push(newPromise(state, p, t.promise));
  state.agent.mandates.push(mandate);
  p.agentId = USER_AGENT;
  sendMessage(state, {
    kind: 'mandate',
    title: `${fullName(p)} è un tuo assistito`,
    text: `Mandato fino a giugno ${mandate.expiresSeason + 1}${t.commission > 0 ? `, commissione del ${formatShare(t.commission)}` : ', senza commissioni finché è minorenne'}.`,
    playerId: p.id,
  });
  const note = previous === null ? '' : afterRivalApproach(state, p, previous, true);
  return { ok: true, message: `${fullName(p)} firma il mandato con te.${note}` };
}

export function formatShare(x: number): string {
  return `${(Math.round(x * 1000) / 10).toString().replace('.', ',')}%`;
}

/** Whether the client would extend the mandate on these terms. */
export function wouldRenewMandate(state: GameState, m: Mandate, terms: MandateTerms): boolean {
  const T = AGENT.trust;
  const t = legalTerms(state, state.players[m.playerId], terms);
  // A client who was a minor paid nothing: his first commission is judged against the usual one.
  const before = m.commission > 0 ? m.commission : AGENT.approach.commissionReference;
  const extra = Math.max(0, (t.commission - before) * 100);
  return m.trust + skillOf(state.agent, 'charisma') * T.renewCharisma - extra * T.renewPerCommissionPoint >= T.renewNeeded;
}

/** Extends a mandate in its last season. */
export function renewMandate(state: GameState, playerId: number, terms: MandateTerms): Outcome {
  const m = mandateOf(state, playerId);
  const p = state.players[playerId];
  if (!m || !p) return { ok: false, reason: 'Non è un tuo assistito.' };
  if (m.expiresSeason > state.meta.season) return { ok: false, reason: 'Il mandato si rinnova nell’ultima stagione.' };
  const until = state.agent.refusals[p.id];
  if (until !== undefined && until > absoluteWeek(state)) return { ok: false, reason: `Ne riparlerete tra ${until - absoluteWeek(state)} settimane.` };
  const t = legalTerms(state, p, terms);
  if (!wouldRenewMandate(state, m, t)) {
    state.agent.refusals[p.id] = absoluteWeek(state) + Math.ceil(AGENT.approach.cooldownWeeks / 3);
    return { ok: false, reason: `${fullName(p)} non è convinto: serve più fiducia o una commissione più bassa.` };
  }
  m.expiresSeason = state.meta.season + t.years;
  m.commission = t.commission;
  return { ok: true, message: `${fullName(p)} rinnova il mandato fino a giugno ${m.expiresSeason + 1}.` };
}

/** Ends a mandate (by the agent, the player, expiry or retirement): offers and future commissions are lost. */
export function endMandate(state: GameState, playerId: number): void {
  const a = state.agent;
  a.mandates = a.mandates.filter((m) => m.playerId !== playerId);
  a.deals = a.deals.filter((d) => d.playerId !== playerId);
  a.searches = a.searches.filter((id) => id !== playerId);
  a.loanSearches = a.loanSearches.filter((id) => id !== playerId);
  a.buzz = a.buzz.filter((id) => id !== playerId);
  a.events = a.events.filter((e) => e.playerId !== playerId);
  a.sponsorSearches = a.sponsorSearches.filter((id) => id !== playerId);
  a.sponsorOffers = a.sponsorOffers.filter((o) => o.playerId !== playerId);
  a.sponsors = a.sponsors.filter((s) => s.playerId !== playerId);
  for (const o of a.offers) if (o.playerId === playerId && o.status === 'pending') o.status = 'withdrawn';
  const p = state.players[playerId];
  if (p && p.agentId === USER_AGENT) p.agentId = null;
}

/** The agent gives up a client, who will not listen to him for a while. */
export function dropClient(state: GameState, playerId: number): Outcome {
  if (!mandateOf(state, playerId)) return { ok: false, reason: 'Non è un tuo assistito.' };
  const p = state.players[playerId];
  endMandate(state, playerId);
  state.agent.refusals[playerId] = absoluteWeek(state) + AGENT.approach.cooldownWeeks;
  return { ok: true, message: `Il mandato con ${fullName(p)} è concluso.` };
}

/**
 * Other agents: at the start of a game each player may already have one; every
 * summer some sign and some leave, so the shares of AGENT.represented hold.
 */
export function assignOtherAgents(state: GameState, rng: Rng, turnover = 1): void {
  for (const p of Object.values(state.players)) {
    if (p.retired || p.agentId === USER_AGENT) continue;
    const age = ageOf(p, state.meta.season);
    if (age < AGENT.minAge) continue;
    const ovr = playerOvr(p);
    const share = (AGENT.represented.find((x) => ovr <= x.maxOvr)?.p ?? 1) * (age < AGENT.adultAge ? AGENT.representedMinorFactor : 1);
    if (hasOtherAgent(p)) {
      if (rng.chance((1 - share) * turnover)) p.agentId = null;
    } else if (rng.chance(share * turnover)) p.agentId = OTHER_AGENT;
  }
}

/** Adds or removes a player from the followed ones. */
export function toggleShortlist(state: GameState, playerId: number): void {
  state.shortlist = state.shortlist.includes(playerId) ? state.shortlist.filter((id) => id !== playerId) : [...state.shortlist, playerId];
}

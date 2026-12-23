/** Finding clients: who can be approached, the chance of a yes, mandates. These functions MUTATE the state. */

import { AGENT, LICENCES, MANDATES, OFFICES, PEOPLE, SCOUTING, SPONSORS } from '../config';
import { nextWindowWeek } from '../market/window';
import { ageOf, playerOvr } from '../ratings';
import type { Rng } from '../rng';
import { OTHER_AGENT, USER_AGENT, type GameState, type Mandate, type MandateTerms, type Player, type PromiseKind } from '../types';
import { book, changeTrust, clientCapacity, isLocalClub, levelIn, limitObstacle, mandateOf, reputationIn, sendMessage, skillOf, teamCountryOf, worksIn } from './agent';
import { freshBond, isHomeClub, newPromise, personalityOf } from './people';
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
export function refusalEnd(state: GameState): number {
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
  if (a.talks.some((x) => x.playerId === p.id)) return 'State già trattando il mandato.';
  const until = a.refusals[p.id];
  if (until !== undefined && until > absoluteWeek(state)) return `Per ora non vuole ascoltarti: puoi riprovare ${retryWhen(state, until)}.`;
  if (a.mandates.length >= clientCapacity(a)) return 'Hai già il massimo di assistiti che riesci a seguire.';
  const limit = limitObstacle(state, 'meeting');
  if (limit) return limit;;
  const indemnity = hasOtherAgent(p) && !otherMandateEnding(state, p) ? indemnityFor(p) : 0;
  if (a.cash < tripCost(state, p) + indemnity) return indemnity > 0 ? 'Non hai abbastanza soldi per il viaggio e l’indennizzo al suo procuratore.' : 'Non hai abbastanza soldi per il viaggio.';
  return null;
}

/** Most the agent can usefully give a player when he signs. */
export function giftMax(p: Player): number {
  return Math.round((MANDATES.gift.base + p.contract.salary * MANDATES.gift.salary) / 100) * 100;
}

/** Why the agent cannot promise to keep a minor near home (null = he can). */
export function nearHomeObstacle(state: GameState, p: Player): string | null {
  if (!isMinor(state, p)) return 'Vale solo per i minorenni.';
  return p.teamId !== null && !isHomeClub(state, p, p.teamId) ? 'Gioca già lontano da casa.' : null;
}

/** Terms brought within the rules (minors: one season, no commission). */
export function legalTerms(state: Pick<GameState, 'meta'>, p: Player, t: MandateTerms): MandateTerms {
  const minor = isMinor(state, p);
  const years = Math.max(1, Math.min(minor ? AGENT.minorMaxYears : AGENT.mandateMaxYears, Math.round(t.years)));
  const promises = [...new Set(t.promises ?? [])].slice(0, PEOPLE.promises.max);
  const gift = Math.max(0, Math.min(giftMax(p), Math.round(t.gift ?? 0)));
  const care = Math.max(0, Math.min(MANDATES.care.length - 1, Math.round(t.care ?? 0)));
  return {
    commission: minor ? 0 : Math.max(AGENT.commissionMin, Math.min(AGENT.commissionMax, t.commission)),
    years,
    ...(gift > 0 ? { gift } : {}),
    ...(care > 0 ? { care } : {}),
    ...(promises.length > 0 ? { promises } : {}),
    ...(!minor && t.sponsorShare !== undefined && MANDATES.sponsorShares.includes(t.sponsorShare) ? { sponsorShare: t.sponsorShare } : {}),
    ...(!minor && t.exit && years > 1 ? { exit: true } : {}),
    ...(minor && t.nearHome ? { nearHome: true } : {}),
    ...(minor && t.adultCommission !== undefined ? { adultCommission: Math.max(AGENT.commissionMin, Math.min(MANDATES.adult.max, t.adultCommission)) } : {}),
  };
}

const CARE_TEXT = { player: ['', 'assistenza personale', 'assistenza personale completa'], family: ['', 'tutor scolastico', 'tutor scolastico e visite della famiglia'] };
const PROMISE_ASKED: Record<PromiseKind, string> = { squadra: 'la promessa di una nuova squadra', minutaggio: 'la promessa di più minuti', categoria: 'la promessa di una categoria superiore', stipendio: 'la promessa di uno stipendio più alto', professionista: 'la promessa della prima squadra' };

/** Terms in words, one item each. */
export function describeMandate(state: Pick<GameState, 'meta'>, p: Player, terms: MandateTerms): string[] {
  const t = legalTerms(state, p, terms);
  const minor = isMinor(state, p);
  const euro = (n: number) => `${n.toLocaleString('it-IT')} €`;
  return [
    ...(minor ? [] : [`commissione del ${formatShare(t.commission)}`, `durata di ${t.years} ${t.years === 1 ? 'stagione' : 'stagioni'}`]),
    ...(t.gift ? [minor ? `${euro(t.gift)} per gli studi` : `${euro(t.gift)} alla firma`] : []),
    ...(minor || t.sponsorShare === undefined ? [] : [`al massimo il ${formatShare(t.sponsorShare)} sugli sponsor`]),
    ...(t.care ? [CARE_TEXT[minor ? 'family' : 'player'][t.care]] : []),
    ...(t.exit ? ['clausola di uscita'] : []),
    ...(t.nearHome ? ['nessun club lontano da casa'] : []),
    ...(minor ? [t.adultCommission === undefined ? 'nessun accordo per i 18 anni' : `dai 18 anni commissione del ${formatShare(t.adultCommission)}`] : []),
    ...(t.promises ?? []).map((k) => PROMISE_ASKED[k]),
  ];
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
  const M = MANDATES;
  const who = personalityOf(state, p);
  const likes = (soldi: boolean) => (soldi ? M.matching : 1);
  if (t.gift) factors.push({ label: minor ? 'Il contributo per gli studi' : 'Il premio alla firma', effect: (t.gift / giftMax(p)) * M.gift.effect * likes(minor ? who.family.wish === 'soldi' : who.priority === 'soldi') });
  if (t.sponsorShare !== undefined && t.sponsorShare !== SPONSORS.share) factors.push({ label: 'La tua quota sugli sponsor', effect: (t.sponsorShare - SPONSORS.share) * 100 * M.perSponsorPoint * likes(who.priority === 'gloria') });
  if (t.care) factors.push({ label: minor ? 'Tutor e visite della famiglia' : 'Assistenza personale', effect: M.care[t.care].effect * (minor ? M.careFamily : likes(who.priority === 'citta')) });
  if (t.exit) factors.push({ label: 'Clausola di uscita', effect: M.exit.effect });
  if (t.nearHome && nearHomeObstacle(state, p) === null) factors.push({ label: 'Resterà vicino a casa', effect: M.nearHome.effect * likes(who.family.wish === 'casa') });
  if (t.adultCommission !== undefined) factors.push({ label: 'Accordo per i 18 anni', effect: M.adult.effect + (t.adultCommission - AGENT.commissionMin) * 100 * M.adult.perPoint });
  if (t.promises) {
    const wanted = minor ? (who.family.wish === 'gioco' ? M.promiseOf.young : []) : who.priority === 'minutaggio' ? M.promiseOf.minutes : who.priority === 'gloria' ? M.promiseOf.glory : who.priority === 'soldi' ? ['stipendio'] : [];
    factors.push({ label: t.promises.length > 1 ? 'Le tue promesse' : 'La tua promessa', effect: t.promises.reduce((n, k, i) => n + PEOPLE.promises.approachBonus * (i > 0 ? M.secondPromise : 1) * likes(wanted.includes(k)), 0) });
  }
  factors.push(...rivalFactors(state, p));
  if (p.teamId === null) factors.push({ label: 'È senza squadra', effect: C.free });
  else if (isLocalClub(a, state.teams[p.teamId])) factors.push({ label: 'Gioca nella tua zona', effect: C.sameZone });
  const sum = factors.reduce((s, f) => s + f.effect, C.base);
  return { chance: Math.max(C.min, Math.min(C.max, sum)), factors };
}

/** The player accepts: he becomes a client on these terms. */
export function signMandate(state: GameState, p: Player, terms: MandateTerms, previous: number | null): Outcome {
  const t = legalTerms(state, p, terms);
  const mandate: Mandate = {
    playerId: p.id,
    startSeason: state.meta.season,
    expiresSeason: state.meta.season + t.years - 1,
    commission: t.commission,
    trust: AGENT.trust.start,
    teamId: p.teamId,
    ...freshBond(state),
    ...freshImage(state, p),
    ...(t.sponsorShare !== undefined ? { sponsorShare: t.sponsorShare } : {}),
    ...(t.care ? { care: t.care } : {}),
    ...(t.exit ? { exit: true } : {}),
    ...(t.nearHome ? { nearHome: true } : {}),
    ...(t.adultCommission !== undefined ? { adultCommission: t.adultCommission } : {}),
  };
  for (const k of t.promises ?? []) mandate.promises.push(newPromise(state, p, k));
  if (t.gift) book(state, 'support', -t.gift, isMinor(state, p) ? `Contributo per gli studi di ${fullName(p)}` : `Premio alla firma del mandato a ${fullName(p)}`, p.id);
  state.agent.mandates.push(mandate);
  p.agentId = USER_AGENT;
  sendMessage(state, {
    kind: 'mandate',
    title: `${fullName(p)} è un tuo assistito`,
    text: `Mandato fino a giugno ${mandate.expiresSeason + 1}. Accordo: ${describeMandate(state, p, t).join(', ')}.`,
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
  const cut = Math.max(0, (m.care ?? 0) - (terms.care ?? m.care ?? 0)) * -MANDATES.careCutTrust;
  return m.trust - cut + skillOf(state.agent, 'charisma') * T.renewCharisma - extra * T.renewPerCommissionPoint >= T.renewNeeded;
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
  if (terms.care !== undefined) {
    changeTrust(m, Math.max(0, (m.care ?? 0) - (t.care ?? 0)) * MANDATES.careCutTrust);
    m.care = t.care ?? 0;
  }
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

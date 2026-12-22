/**
 * Negotiating an offer: what the package costs the club, requests and
 * counter-offers, ultimatums, bluffs and auctions. MUTATES the state.
 */

import { AGENT, DIRECTORS, SKILLS, TALKS } from '../config';
import { roundMoney } from '../ratings';
import { Rng } from '../rng';
import { SQUAD_ROLES, type ContractOffer, type GameState, type OfferTerms, type SquadRole } from '../types';
import { countAction, limitObstacle, mandateOf, practise, skillOf } from './agent';
import { directorOf, relationOf, remember } from './directors';
import { maxContractYears, pendingOffers } from './offers';
import type { Outcome } from './recruit';
import { absoluteWeek } from './time';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ---------------------------------------------------------------------------
// The package
// ---------------------------------------------------------------------------

export function termsOf(o: OfferTerms): OfferTerms {
  const { salary, years, signingBonus, bonus, clause, sellOn, agentFee, squadRole } = o;
  return { salary, years, signingBonus, bonus, clause, sellOn, agentFee, squadRole };
}

/** Steps between the place in the squad a club had in mind and a better one. */
function roleSteps(natural: SquadRole, role: SquadRole): number {
  return Math.max(0, SQUAD_ROLES.indexOf(role) - SQUAD_ROLES.indexOf(natural));
}

/** What a package costs the club per year, all included. */
export function packageCost(p: Pick<ContractOffer, 'value' | 'naturalRole'>, t: OfferTerms): number {
  const once = t.signingBonus + t.agentFee + t.sellOn * p.value * TALKS.sellOnWeight;
  const clause = t.clause > 0 ? t.salary * TALKS.clauseCost * Math.min(TALKS.clauseMaxFactor, (p.value * TALKS.clauseReference) / t.clause) : 0;
  const role = t.salary * TALKS.roleCost[roleSteps(p.naturalRole, t.squadRole)];
  return t.salary + t.bonus * TALKS.bonusWeight + once / Math.max(1, t.years) + clause + role;
}

/** Lowest release clause a club discusses. */
export function minClause(p: Pick<ContractOffer, 'value'>): number {
  return roundMoney(p.value * TALKS.clauseMin);
}

/** Why a request makes no sense or breaks the rules (null = fine). */
export function termsProblem(state: GameState, o: ContractOffer, t: OfferTerms): string | null {
  const p = state.players[o.playerId];
  const longest = maxContractYears(state, p);
  const { squadRole, ...figures } = t;
  if (!Object.values(figures).every((x) => Number.isFinite(x) && x >= 0)) return 'Controlla le cifre: mancano o sono negative.';
  if (t.salary <= 0) return 'Indica uno stipendio.';
  if (!Number.isInteger(t.years) || t.years < 1 || t.years > longest) return `Durata possibile: da 1 a ${longest} stagioni.`;
  if (t.signingBonus > t.salary * TALKS.signingMax) return 'Il premio alla firma non può superare lo stipendio di un anno.';
  if (t.bonus > t.salary * TALKS.bonusMax) return `Il bonus presenze non può superare il ${TALKS.bonusMax * 100}% dello stipendio.`;
  if (t.agentFee > t.salary * TALKS.agentFeeMax) return `Il tuo compenso non può superare il ${TALKS.agentFeeMax * 100}% dello stipendio.`;
  if (t.sellOn > TALKS.sellOnMax) return `La quota sulla rivendita arriva al massimo al ${TALKS.sellOnMax * 100}%.`;
  if ((t.agentFee > 0 || t.sellOn > 0) && !((mandateOf(state, p.id)?.commission ?? 0) > 0)) return 'Con un minorenne non puoi ricevere compensi.';
  if (SQUAD_ROLES.indexOf(squadRole) < SQUAD_ROLES.indexOf(o.naturalRole)) return `Il club pensa già a lui come ${o.naturalRole}.`;
  if (t.clause > 0 && t.clause < minClause(o)) return 'La clausola rescissoria è troppo bassa: il club non la discute.';
  return null;
}

/** Terms part of the way (0-1) from the offer to the request. */
function blend(from: OfferTerms, to: OfferTerms, f: number): OfferTerms {
  const mix = (a: number, b: number) => roundMoney(a + (b - a) * f);
  return {
    salary: f === 1 ? to.salary : mix(from.salary, to.salary),
    years: to.years,
    signingBonus: mix(from.signingBonus, to.signingBonus),
    bonus: mix(from.bonus, to.bonus),
    clause: f >= 0.5 ? to.clause : from.clause,
    sellOn: Math.round((from.sellOn + (to.sellOn - from.sellOn) * f) * 200) / 200,
    agentFee: mix(from.agentFee, to.agentFee),
    squadRole: f >= 0.5 ? to.squadRole : from.squadRole,
  };
}

/** The richest package between the offer and the request that stays within `cost`. */
function counterOffer(o: ContractOffer, request: OfferTerms, cost: number): OfferTerms {
  for (let i = 19; i > 0; i--) {
    const t = blend(o, request, i / 20);
    if (packageCost(o, t) <= cost) return t;
  }
  return termsOf(o);
}

/** The club improves its offer by itself, up to a yearly cost: the salary goes up. */
function raiseTo(o: ContractOffer, cost: number): boolean {
  const ratio = cost / packageCost(o, o);
  if (ratio <= 1.005) return false;
  o.salary = Math.round(o.salary * ratio);
  o.tolerance = Math.max(o.tolerance, packageCost(o, o));
  return true;
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export type RequestResult =
  | { result: 'accepted'; offer: ContractOffer; message: string }
  | { result: 'raised'; offer: ContractOffer; message: string }
  | { result: 'withdrawn'; message: string }
  | { result: 'invalid'; message: string };

const pendingById = (state: GameState, offerId: number) => state.agent.offers.find((o) => o.id === offerId && o.status === 'pending');

function say(o: ContractOffer, who: 'club' | 'agent', text: string): string {
  o.log.push({ who, text });
  if (who === 'club') o.note = text;
  return text;
}

function withdraw(o: ContractOffer, text: string): { result: 'withdrawn'; message: string } {
  o.status = 'withdrawn';
  return { result: 'withdrawn', message: say(o, 'club', text) };
}

const euro = (x: number) => `${Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`;

export function describeTerms(t: OfferTerms, natural: SquadRole = t.squadRole): string {
  const parts = [`${euro(t.salary)} l’anno`, `${t.years} ${t.years === 1 ? 'stagione' : 'stagioni'}`];
  if (t.signingBonus > 0) parts.push(`${euro(t.signingBonus)} alla firma`);
  if (t.bonus > 0) parts.push(`${euro(t.bonus)} di bonus presenze`);
  if (t.clause > 0) parts.push(`clausola da ${euro(t.clause)}`);
  if (t.sellOn > 0) parts.push(`${(t.sellOn * 100).toString().replace('.', ',')}% sulla rivendita`);
  if (t.agentFee > 0) parts.push(`${euro(t.agentFee)} per te`);
  if (t.squadRole !== natural) parts.push(`un posto da ${t.squadRole}`);
  return parts.join(', ');
}

/** The agent asks for a different package. An ultimatum is either accepted or ends the talks. */
export function requestTerms(state: GameState, offerId: number, terms: OfferTerms, ultimatum = false): RequestResult {
  const o = pendingById(state, offerId);
  if (!o) return { result: 'invalid', message: 'L’offerta non è più valida.' };
  if (o.kind === 'loan') return { result: 'invalid', message: 'Un prestito si accetta o si rifiuta: il contratto resta quello attuale.' };
  const p = state.players[o.playerId];
  const t: OfferTerms = { ...termsOf(terms), salary: Math.round(terms.salary) };
  const problem = termsProblem(state, o, t);
  if (problem) return { result: 'invalid', message: problem };
  const enough = limitObstacle(state, 'request', o.id);
  if (enough) return { result: 'invalid', message: enough };
  countAction(state, 'request', o.id);
  const M = DIRECTORS.memory;
  const ds = directorOf(state, o.clubId);
  const style = DIRECTORS.styles[ds.style];
  const cost = packageCost(o, t);
  o.rounds++;
  practise(state, 'negotiation', SKILLS.practice.request);
  say(o, 'agent', `${ultimatum ? 'Ultima parola: ' : ''}${describeTerms(t, o.naturalRole)}.`);
  const limit = ultimatum ? o.tolerance + (o.maxCost - o.tolerance) * style.concession : o.tolerance;
  if (cost <= limit) {
    Object.assign(o, t);
    o.tolerance = Math.max(o.tolerance, cost);
    remember(state, o.clubId, ultimatum ? M.ultimatum : M.accepted, ultimatum ? `Hai chiuso con un ultimatum per ${p.lastName}.` : `Accordo trovato sulle condizioni di ${p.lastName}.`);
    return { result: 'accepted', offer: o, message: say(o, 'club', 'Va bene, accettiamo la tua richiesta.') };
  }
  if (ultimatum) {
    remember(state, o.clubId, M.ultimatumLost, `Il tuo ultimatum per ${p.lastName} è stato respinto.`);
    return withdraw(o, 'Non accettiamo ultimatum: la trattativa finisce qui.');
  }
  const excessive = cost > o.maxCost * TALKS.outrageous;
  if (excessive) remember(state, o.clubId, M.excessive, `Richieste fuori misura per ${p.lastName}.`);
  if (o.patience <= 0) return withdraw(o, 'Le richieste sono troppo alte: ritiriamo l’offerta.');
  o.patience -= excessive ? 2 : 1;
  o.tolerance += (o.maxCost - o.tolerance) * style.concession;
  const before = packageCost(o, o);
  Object.assign(o, counterOffer(o, t, before + (o.tolerance - before) * TALKS.counterShare));
  const better = packageCost(o, o) > before * 1.005;
  const last = o.patience <= 0;
  const text = excessive
    ? `È una richiesta fuori misura.${better ? ' Possiamo arrivare fin qui.' : ''}${last ? ' Non abbiamo altra pazienza.' : ''}`
    : `${better ? 'Ti veniamo incontro, ma non fino a quella cifra.' : 'Di più non possiamo fare, per ora.'}${last ? ' È la nostra ultima proposta.' : ''}`;
  return { result: 'raised', offer: o, message: say(o, 'club', text) };
}

// ---------------------------------------------------------------------------
// Other clubs: true or invented
// ---------------------------------------------------------------------------

/** Other clubs with a permanent offer for the same player. */
export function rivalOffers(state: GameState, o: ContractOffer): ContractOffer[] {
  return pendingOffers(state, o.playerId).filter((x) => x.clubId !== o.clubId && x.kind !== 'loan');
}

export function bluffChance(state: GameState, clubId: number): number {
  const B = TALKS.bluff;
  const skill = (k: 'negotiation' | 'charisma') => skillOf(state.agent, k) - AGENT.baseSkill;
  const r = relationOf(state, clubId);
  return clamp(
    B.base +
      skill('negotiation') * B.perNegotiation +
      skill('charisma') * B.perCharisma +
      r.score * B.perRelation +
      r.bluffs * B.perCaught +
      DIRECTORS.styles[directorOf(state, clubId).style].bluff,
    B.min,
    B.max,
  );
}

export function pressureObstacle(o: ContractOffer): string | null {
  if (o.kind === 'loan') return 'Un prestito non si tratta.';
  if (o.bluffed) return 'Hai già parlato di altri club in questa trattativa.';
  return null;
}

/** Speaks of other interested clubs: true if there are other offers, otherwise a bluff that can be discovered. */
export function mentionRivals(state: GameState, offerId: number): Outcome {
  const o = pendingById(state, offerId);
  if (!o) return { ok: false, reason: 'L’offerta non è più valida.' };
  const obstacle = pressureObstacle(o);
  if (obstacle) return { ok: false, reason: obstacle };
  const B = TALKS.bluff;
  const p = state.players[o.playerId];
  const real = rivalOffers(state, o).length > 0;
  const rng = Rng.fromSeed(`${state.meta.seed}:bluff:${o.id}`);
  o.bluffed = true;
  say(o, 'agent', 'Ci sono altri club su di lui, e offrono di più.');
  if (real || rng.chance(bluffChance(state, o.clubId))) {
    o.maxCost *= B.limitUp;
    o.tolerance += (o.maxCost - o.tolerance) * B.toleranceStep;
    raiseTo(o, packageCost(o, o) + (o.tolerance - packageCost(o, o)) * TALKS.counterShare);
    return { ok: true, message: say(o, 'club', 'Non vogliamo perderlo: alziamo la nostra offerta.') };
  }
  const r = DIRECTORS.memory.bluffCaught;
  remember(state, o.clubId, r, `Ha scoperto un tuo bluff su ${p.lastName}.`);
  state.agent.relations[o.clubId].bluffs++;
  o.maxCost = Math.max(packageCost(o, o), o.maxCost * B.limitDown);
  o.tolerance = Math.min(o.tolerance, o.maxCost);
  if (o.patience <= 0) return { ok: false, reason: withdraw(o, 'Abbiamo chiamato in giro: non c’è nessuno. Trattativa chiusa.').message };
  o.patience--;
  return { ok: false, reason: say(o, 'club', 'Abbiamo chiamato in giro: non c’è nessun altro. Non prenderci in giro.') };
}

/** One raise: the lowest bidder goes above the best rival if it can. Returns the club that moved. */
function outbid(offers: ContractOffer[]): ContractOffer | null {
  const best = Math.max(...offers.map((o) => packageCost(o, o)));
  for (const o of [...offers].sort((x, y) => packageCost(x, x) - packageCost(y, y))) {
    const cost = packageCost(o, o);
    if (cost >= best) continue;
    if (best * TALKS.auction.step <= o.maxCost && raiseTo(o, best * TALKS.auction.step)) return o;
  }
  return null;
}

export function auctionObstacle(state: GameState, playerId: number): string | null {
  const offers = pendingOffers(state, playerId).filter((o) => o.kind !== 'loan');
  if (offers.length < 2) return 'Servono almeno due club.';
  if (offers.every((o) => o.auctionWeek !== undefined)) return 'I club hanno già rilanciato.';
  return null;
}

/** Puts the clubs one against the other: they raise in turn, someone may leave. */
export function startAuction(state: GameState, playerId: number): Outcome {
  const obstacle = auctionObstacle(state, playerId);
  if (obstacle) return { ok: false, reason: obstacle };
  const p = state.players[playerId];
  const offers = pendingOffers(state, playerId).filter((o) => o.kind !== 'loan');
  const rng = Rng.fromSeed(`${state.meta.seed}:asta:${absoluteWeek(state)}:${playerId}`);
  const raised = new Set<ContractOffer>();
  for (let i = 0; i < 40; i++) {
    const o = outbid(offers);
    if (!o) break;
    raised.add(o);
  }
  const best = Math.max(...offers.map((o) => packageCost(o, o)));
  let left = 0;
  for (const o of offers) {
    o.auctionWeek = absoluteWeek(state);
    remember(state, o.clubId, DIRECTORS.memory.auction, `Hai messo ${p.lastName} all’asta.`);
    say(o, 'agent', 'Ho altre offerte sul tavolo: fatemi la vostra proposta migliore.');
    if (packageCost(o, o) < best && rng.chance(TALKS.auction.dropOut)) {
      withdraw(o, 'Non partecipiamo alle aste: ci ritiriamo.');
      left++;
    } else say(o, 'club', raised.has(o) ? 'Rilanciamo.' : 'La nostra offerta resta questa.');
  }
  const parts = [raised.size === 0 ? 'Nessun club rilancia' : raised.size === 1 ? `${state.teams[[...raised][0].clubId].name} rilancia` : `${raised.size} club rilanciano`];
  if (left > 0) parts.push(left === 1 ? 'uno si ritira' : `${left} si ritirano`);
  return { ok: true, message: `${parts.join(', ')}.` };
}

/** Clubs that know of each other may raise by themselves. Returns the offer that went up. */
export function weeklyRaise(state: GameState, playerId: number, rng: Rng): ContractOffer | null {
  const offers = pendingOffers(state, playerId).filter((o) => o.kind !== 'loan');
  if (offers.length < 2 || !rng.chance(TALKS.auction.spontaneous)) return null;
  const o = outbid(offers);
  if (o) say(o, 'club', 'Sappiamo di non essere soli: alziamo la nostra offerta.');
  return o;
}

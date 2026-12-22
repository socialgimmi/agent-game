/**
 * Negotiations between the user and CPU clubs: bids, counter-offers,
 * answers to incoming offers, proposals, loans, transfer list, shortlist.
 * All functions mutate the state and return a readable outcome.
 */

import { GENERATION, MARKET } from '../config';
import { squadOf } from '../league/game';
import { playerOvr, roundMoney } from '../ratings';
import { Rng } from '../rng';
import type { GameState, Player, TransferOffer } from '../types';
import { canAfford, canLetGo, joiningSalary, loanPlayer, ownerOf, rankInSquad, transferPlayer } from './transfers';
import { replenishSquad } from './squad';
import { isWindowOpen } from './window';

// ---------------------------------------------------------------------------
// Valuations
// ---------------------------------------------------------------------------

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

/** Most a CPU club would pay for `p`. */
export function cpuMaxPrice(state: GameState, buyerId: number, p: Player): number {
  const cash = Math.max(0, state.teams[buyerId].finances.cash);
  return roundMoney(Math.min(cash, p.value * MARKET.cpuMaxPayFactor));
}

export function loanFee(p: Player): number {
  return roundMoney(p.value * MARKET.loanFeeShare);
}

// ---------------------------------------------------------------------------
// Offer bookkeeping
// ---------------------------------------------------------------------------

export function addOffer(state: GameState, o: Omit<TransferOffer, 'id' | 'season' | 'day'>): TransferOffer {
  const offer: TransferOffer = { ...o, id: state.nextOfferId++, season: state.meta.season, day: state.meta.marketDay };
  state.offers.push(offer);
  // Keep the inbox small: drop old closed offers.
  if (state.offers.length > 200) {
    const open = state.offers.filter((x) => x.status === 'pending' || x.status === 'countered');
    const closed = state.offers.filter((x) => x.status !== 'pending' && x.status !== 'countered').slice(-120);
    state.offers = [...closed, ...open].sort((a, b) => a.id - b.id);
  }
  return offer;
}

/** Offers still waiting for an answer (contract renewals excluded). */
export function openOffers(state: GameState): TransferOffer[] {
  return state.offers.filter((o) => (o.status === 'pending' || o.status === 'countered') && o.kind !== 'renewal' && o.kind !== 'free');
}

/** Pending offers addressed to the user (bids for his players, proposals to him). */
export function userInbox(state: GameState): TransferOffer[] {
  const u = state.meta.userTeamId;
  return openOffers(state).filter((o) => (o.sellerId === u && !o.proposal) || (o.buyerId === u && o.proposal));
}

/** Expires offers that are too old, invalid or outside the window. */
export function expireOffers(state: GameState): void {
  const open = isWindowOpen(state);
  for (const o of openOffers(state)) {
    const p = state.players[o.playerId];
    const stale = state.meta.marketDay - o.day > MARKET.offerLifetimeDays;
    const moved = !p || p.retired || ownerOf(p) !== o.sellerId;
    if (!open || stale || moved) o.status = 'expired';
  }
}

// ---------------------------------------------------------------------------
// Negotiation margins
// ---------------------------------------------------------------------------

/**
 * Every negotiation has hidden limits: a club sells above its reserve
 * (below the public asking price), a player signs above his minimum salary
 * (below what he asks), a buyer pays up to a maximum. Each side concedes a
 * bit at every round and has limited patience: lowball offers use it up
 * faster, and when it runs out the talks are over for a few days.
 */
const NEG = {
  /** Club reserve = asking price × random in this range. */
  clubReserve: [0.78, 0.97] as [number, number],
  /** Player: minimum = demand × range; ask = demand × range. */
  playerReserve: [0.86, 0.98] as [number, number],
  playerAsk: [1.0, 1.14] as [number, number],
  /** CPU buyers: maximum = value × range. */
  buyerMax: [1.05, 1.45] as [number, number],
  /** Offers below this share of the hidden limit are lowballs (patience −2). */
  lowball: 0.7,
  /**
   * Share of the remaining gap (between the current request and the hidden
   * limit) conceded at each counter, for a serious offer. Lower offers get
   * smaller steps, so a counter never jumps straight to the limit.
   */
  concession: 0.4,
  /** Below this gap (share of the limit) the other side stops moving. */
  firmGap: 0.02,
  /** Free agents need a club: their minimum is lower than for a transfer. */
  freeAgentDiscount: 0.9,
  patience: [2, 4] as [number, number],
  /** Market days a club refuses new talks after they broke down. */
  cooldownDays: 3,
};

function negRng(state: GameState, key: string): Rng {
  return Rng.fromSeed(`${state.meta.seed}:neg:${state.meta.season}:${key}`);
}

/** Contract length preferences: veterans want long deals, young players short ones. */
function yearsFactor(age: number, years: number): number {
  if (age >= 30) return 1 - 0.03 * (years - 2);
  if (age <= 24) return 1 + 0.02 * Math.max(0, years - 3);
  return 1;
}

/** Salary the player asks and his hidden minimum to join `buyerId`. */
export function playerSalaryTerms(state: GameState, p: Player, buyerId: number, years = 3): { ask: number; reserve: number } {
  const base = joiningSalary(state, p, buyerId);
  const r = negRng(state, `salary:${p.id}:${buyerId}`);
  const age = state.meta.season - p.birthYear;
  // A big step down in prestige needs much more money.
  const gap = p.teamId !== null ? state.teams[p.teamId].reputation - state.teams[buyerId].reputation : 0;
  const reluctance = 1 + Math.max(0, gap - 25) / 50;
  const reserve = roundMoney(base * r.float(...NEG.playerReserve) * yearsFactor(age, years) * reluctance);
  const ask = roundMoney(Math.max(reserve, base * r.float(...NEG.playerAsk) * reluctance));
  return { ask, reserve };
}

/** Closed talks for this player cool down for a few market days. */
function onCooldown(state: GameState, playerId: number, buyerId: number): boolean {
  return state.offers.some(
    (o) => o.playerId === playerId && o.buyerId === buyerId && o.note === 'Trattativa interrotta' && state.meta.marketDay - o.day <= NEG.cooldownDays && o.season === state.meta.season,
  );
}

/**
 * New request after an offer that did not reach the hidden limit. The request
 * moves towards the limit by a share of the remaining gap, smaller for
 * offers far from it: the limit itself is never revealed by a single counter.
 * `upward` is for buyers raising their bid (limit = their maximum).
 */
export function concede(current: number, offer: number, limit: number, upward: boolean): number {
  const ratio = upward ? limit / Math.max(1, offer) : offer / Math.max(1, limit);
  const seriousness = Math.max(0.15, Math.min(1, (ratio - 0.6) / 0.4));
  const gap = Math.abs(current - limit);
  if (gap <= limit * NEG.firmGap) return current;
  const step = gap * NEG.concession * seriousness;
  const next = upward ? Math.min(limit, current + step) : Math.max(limit, current - step);
  // Three significant digits (finer than roundMoney, so small steps survive);
  // rounding must not cross the limit.
  const unit = Math.pow(10, Math.max(3, Math.floor(Math.log10(Math.max(1, next))) - 2));
  const rounded = Math.round(next / unit) * unit;
  return upward ? Math.min(rounded, limit) : Math.max(rounded, limit);
}

/** How a negotiation is going, from the other side's remaining patience. */
export type Mood = 'calm' | 'impatient' | 'lastChance' | 'closed';

export function negotiationMood(o: Pick<TransferOffer, 'patience' | 'status'> | undefined): Mood {
  if (!o) return 'calm';
  if (o.status === 'rejected') return 'closed';
  const p = o.patience ?? 3;
  return p >= 2 ? 'calm' : p === 1 ? 'impatient' : 'lastChance';
}

// ---------------------------------------------------------------------------
// The user buys
// ---------------------------------------------------------------------------

export type BidOutcome =
  | { result: 'done'; offer: TransferOffer }
  | { result: 'countered'; offer: TransferOffer; counterFee: number }
  | { result: 'salary'; offer: TransferOffer; salaryAsk: number }
  | { result: 'rejected'; offer?: TransferOffer; reason: string };

function openNegotiation(state: GameState, playerId: number, buyerId: number): TransferOffer | undefined {
  return state.offers.find((o) => o.playerId === playerId && o.buyerId === buyerId && o.kind === 'transfer' && !o.proposal && (o.status === 'pending' || o.status === 'countered'));
}

/** The user bids `fee` for a player of a CPU club, offering `salary` per year for `years`. */
export function makeBid(state: GameState, playerId: number, fee: number, salary: number, years = 3): BidOutcome {
  const userId = state.meta.userTeamId;
  const p = state.players[playerId];
  if (!p || p.retired || p.teamId === null || p.teamId === userId) return { result: 'rejected', reason: 'Giocatore non disponibile.' };
  if (p.loan) return { result: 'rejected', reason: 'Il giocatore è in prestito.' };
  if (!isWindowOpen(state)) return { result: 'rejected', reason: 'Il mercato è chiuso.' };
  if (onCooldown(state, playerId, userId)) return { result: 'rejected', reason: `${state.teams[p.teamId].name} non vuole più trattare per qualche giorno.` };
  const sellerId = p.teamId;
  const afford = canAfford(state, userId, fee, salary);
  if (!afford.ok) return { result: 'rejected', reason: afford.reason };
  const letGo = canLetGo(state, p);
  if (!letGo.ok) return { result: 'rejected', reason: `${state.teams[sellerId].name}: ${letGo.reason}` };

  const ask = askingPrice(state, p);
  let offer = openNegotiation(state, playerId, userId);
  if (!offer) {
    const r = negRng(state, `club:${p.id}:${state.meta.marketDay}`);
    offer = addOffer(state, {
      kind: 'transfer',
      playerId,
      buyerId: userId,
      sellerId,
      fee,
      salary,
      years,
      status: 'pending',
      reserve: roundMoney(ask * r.float(...NEG.clubReserve)),
      patience: r.int(...NEG.patience),
      rounds: 0,
      counterFee: ask,
    });
  }
  offer.fee = fee;
  offer.salary = salary;
  offer.years = years;
  offer.rounds = (offer.rounds ?? 0) + 1;
  // The club already agreed on a fee: only the player's terms are left.
  if (offer.note?.startsWith('Accordo con il club') && fee >= (offer.counterFee ?? 0)) return closeUserPurchase(state, offer);
  const reserve = offer.reserve ?? ask;
  if (fee >= reserve) return closeUserPurchase(state, offer);
  offer.patience = (offer.patience ?? 2) - (fee < reserve * NEG.lowball ? 2 : 1);
  if (offer.patience < 0) {
    offer.status = 'rejected';
    offer.note = 'Trattativa interrotta';
    return { result: 'rejected', offer, reason: `${state.teams[sellerId].name} interrompe la trattativa: offerte troppo basse.` };
  }
  const counter = concede(offer.counterFee ?? ask, fee, reserve, false);
  offer.status = 'countered';
  offer.counterFee = counter;
  offer.note = `${state.teams[sellerId].name} chiede ${counter}`;
  return { result: 'countered', offer, counterFee: counter };
}

/** Club agreed on the fee: now the player's salary. */
function closeUserPurchase(state: GameState, offer: TransferOffer): BidOutcome {
  const p = state.players[offer.playerId];
  if (offer.salaryReserve === undefined) {
    const terms = playerSalaryTerms(state, p, offer.buyerId, offer.years ?? 3);
    offer.salaryReserve = terms.reserve;
    offer.salaryAsk = terms.ask;
    offer.patience = Math.max(offer.patience ?? 0, 2);
  }
  if (offer.salary < offer.salaryReserve) {
    offer.patience = (offer.patience ?? 2) - (offer.salary < offer.salaryReserve * 0.8 ? 2 : 1);
    if (offer.patience < 0) {
      offer.status = 'rejected';
      offer.note = 'Trattativa interrotta';
      return { result: 'rejected', offer, reason: `${p.firstName} ${p.lastName} rifiuta: lo stipendio offerto è troppo basso.` };
    }
    offer.salaryAsk = concede(offer.salaryAsk ?? offer.salaryReserve, offer.salary, offer.salaryReserve, false);
    offer.status = 'countered';
    offer.counterFee = offer.fee;
    offer.note = `Accordo con il club; il giocatore chiede ${offer.salaryAsk} l'anno`;
    return { result: 'salary', offer, salaryAsk: offer.salaryAsk };
  }
  const afford = canAfford(state, offer.buyerId, offer.fee, offer.salary);
  if (!afford.ok) {
    offer.status = 'rejected';
    offer.note = afford.reason;
    return { result: 'rejected', offer, reason: afford.reason };
  }
  const seller = p.teamId;
  transferPlayer(state, p, offer.buyerId, offer.fee, offer.salary);
  replenishSquad(state, seller);
  if (offer.years) p.contract.expiresSeason = (state.meta.phase === 'offseason' ? state.meta.season : state.meta.season + 1) + offer.years - 1;
  offer.status = 'accepted';
  offer.note = undefined;
  return { result: 'done', offer };
}

/** The user accepts the other side's current terms (club price and/or player salary). */
export function acceptCounter(state: GameState, offerId: number, salary?: number): BidOutcome {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || offer.status !== 'countered' || offer.buyerId !== state.meta.userTeamId) {
    return { result: 'rejected', reason: 'Trattativa non più disponibile.' };
  }
  const p = state.players[offer.playerId];
  if (!p || p.teamId !== offer.sellerId || !isWindowOpen(state)) {
    offer.status = 'expired';
    return { result: 'rejected', offer, reason: 'Trattativa scaduta.' };
  }
  offer.fee = offer.counterFee ?? offer.fee;
  offer.reserve = Math.min(offer.reserve ?? offer.fee, offer.fee);
  if (salary !== undefined) offer.salary = salary;
  else if (offer.salaryAsk !== undefined) offer.salary = offer.salaryAsk;
  return closeUserPurchase(state, offer);
}

export function withdrawOffer(state: GameState, offerId: number): void {
  const offer = state.offers.find((o) => o.id === offerId);
  if (offer && (offer.status === 'pending' || offer.status === 'countered')) offer.status = 'withdrawn';
}

// ---------------------------------------------------------------------------
// Contract renewals with margins
// ---------------------------------------------------------------------------

export type RenewalTalk =
  | { result: 'signed'; salary: number; expiresSeason: number }
  | { result: 'counter'; ask: number; message: string }
  | { result: 'refused'; message: string };

/** Current renewal negotiation of a player (created on first call). */
export function renewalNegotiation(state: GameState, p: Player, baseAsk: number): TransferOffer {
  const owner = p.loan ? p.loan.fromTeamId : p.teamId!;
  let o = state.offers.find((x) => x.kind === 'renewal' && x.playerId === p.id && x.season === state.meta.season && x.status !== 'accepted');
  if (!o) {
    const r = negRng(state, `renewal:${p.id}`);
    o = addOffer(state, {
      kind: 'renewal',
      playerId: p.id,
      buyerId: owner,
      sellerId: owner,
      fee: 0,
      salary: 0,
      status: 'pending',
      salaryAsk: baseAsk,
      salaryReserve: roundMoney(baseAsk * r.float(0.84, 0.96)),
      patience: r.int(3, 5),
      rounds: 0,
    });
  }
  return o;
}

/**
 * One round of renewal talks. The player signs if the salary reaches his
 * hidden minimum (which depends on the contract length too); otherwise he
 * lowers his request a little, until his patience runs out.
 */
export function negotiateRenewal(state: GameState, p: Player, baseAsk: number, salary: number, years: number): RenewalTalk & { offer: TransferOffer } {
  const o = renewalNegotiation(state, p, baseAsk);
  if (o.status === 'rejected') return { result: 'refused', message: `${p.lastName} non vuole più trattare il rinnovo.`, offer: o };
  const age = state.meta.season - p.birthYear;
  const reserve = roundMoney((o.salaryReserve ?? baseAsk) * yearsFactor(age, years));
  o.rounds = (o.rounds ?? 0) + 1;
  o.salary = salary;
  o.years = years;
  if (salary >= reserve) {
    o.status = 'accepted';
    const first = state.meta.phase === 'offseason' ? state.meta.season : state.meta.season + 1;
    return { result: 'signed', salary: Math.round(salary / 1000) * 1000, expiresSeason: first + years - 1, offer: o };
  }
  o.patience = (o.patience ?? 3) - (salary < reserve * NEG.lowball ? 2 : 1);
  if (o.patience < 0) {
    o.status = 'rejected';
    return { result: 'refused', message: `${p.firstName} ${p.lastName} si sente sottovalutato e interrompe la trattativa.`, offer: o };
  }
  o.salaryAsk = concede(o.salaryAsk ?? baseAsk, salary, reserve, false);
  o.status = 'countered';
  return { result: 'counter', ask: o.salaryAsk, message: `${p.lastName} rifiuta ma scende a ${o.salaryAsk} l'anno.`, offer: o };
}

// ---------------------------------------------------------------------------
// Free agents
// ---------------------------------------------------------------------------

/** Salary a free agent currently asks the user (his request goes down during the talks). */
export function freeAgentAsk(state: GameState, p: Player, years = 2): number {
  const o = state.offers.find((x) => x.kind === 'free' && x.playerId === p.id && x.season === state.meta.season && (x.status === 'pending' || x.status === 'countered'));
  return o?.salaryAsk ?? playerSalaryTerms(state, p, state.meta.userTeamId, years).ask;
}

/**
 * The user offers a contract to a free agent. Like any player he has a hidden
 * minimum below his request (lower than for a transfer: he needs a club),
 * counters with a lower request, and walks away after too many low offers.
 */
export function negotiateFreeAgent(state: GameState, playerId: number, salary: number, years = 2): BidOutcome {
  const userId = state.meta.userTeamId;
  const p = state.players[playerId];
  if (!p || p.retired || p.teamId !== null) return { result: 'rejected', reason: 'Il giocatore non è svincolato.' };
  if (onCooldown(state, playerId, userId)) return { result: 'rejected', reason: `${p.lastName} non vuole più trattare per qualche giorno.` };
  const afford = canAfford(state, userId, 0, salary);
  if (!afford.ok) return { result: 'rejected', reason: afford.reason };
  const terms = playerSalaryTerms(state, p, userId, years);
  let offer = state.offers.find((x) => x.kind === 'free' && x.playerId === p.id && x.buyerId === userId && (x.status === 'pending' || x.status === 'countered'));
  if (!offer) {
    const r = negRng(state, `free:${p.id}:${state.meta.marketDay}`);
    offer = addOffer(state, {
      kind: 'free',
      playerId,
      buyerId: userId,
      sellerId: userId,
      fee: 0,
      salary,
      years,
      status: 'pending',
      salaryAsk: terms.ask,
      patience: r.int(...NEG.patience) + 1,
      rounds: 0,
    });
  }
  offer.salary = salary;
  offer.years = years;
  offer.rounds = (offer.rounds ?? 0) + 1;
  // The minimum depends on the contract length (veterans want long deals).
  const reserve = roundMoney(terms.reserve * NEG.freeAgentDiscount);
  offer.salaryReserve = reserve;
  if (salary >= reserve) {
    transferPlayer(state, p, userId, 0, salary);
    p.contract.expiresSeason = (state.meta.phase === 'offseason' ? state.meta.season : state.meta.season + 1) + years - 1;
    offer.status = 'accepted';
    return { result: 'done', offer };
  }
  offer.patience = (offer.patience ?? 2) - (salary < reserve * NEG.lowball ? 2 : 1);
  if (offer.patience < 0) {
    offer.status = 'rejected';
    offer.note = 'Trattativa interrotta';
    return { result: 'rejected', offer, reason: `${p.firstName} ${p.lastName} rifiuta: lo stipendio offerto è troppo basso.` };
  }
  offer.salaryAsk = concede(Math.max(reserve, offer.salaryAsk ?? terms.ask), salary, reserve, false);
  offer.status = 'countered';
  offer.note = `Il giocatore chiede ${offer.salaryAsk} l'anno`;
  return { result: 'salary', offer, salaryAsk: offer.salaryAsk };
}

// ---------------------------------------------------------------------------
// The user sells: answers to CPU offers
// ---------------------------------------------------------------------------

export type AnswerOutcome = { result: 'sold' | 'loaned' | 'rejected' | 'countered' | 'withdrawn'; message: string };

/** Hidden maximum of a CPU buyer for an offer (set when the offer is made). */
export function buyerMax(state: GameState, buyerId: number, p: Player, rng: Rng): number {
  const cash = Math.max(0, state.teams[buyerId].finances.cash);
  return roundMoney(Math.min(cash, p.value * rng.float(...NEG.buyerMax)));
}

export function acceptIncoming(state: GameState, offerId: number): AnswerOutcome {
  const userId = state.meta.userTeamId;
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || offer.sellerId !== userId || (offer.status !== 'pending' && offer.status !== 'countered')) {
    return { result: 'withdrawn', message: 'Offerta non più valida.' };
  }
  const p = state.players[offer.playerId];
  const fee = offer.status === 'countered' ? (offer.counterFee ?? offer.fee) : offer.fee;
  const letGo = p ? canLetGo(state, p) : { ok: false as const, reason: 'Giocatore non disponibile.' };
  if (!p || p.teamId !== userId || !letGo.ok) {
    offer.status = 'expired';
    return { result: 'withdrawn', message: letGo.ok ? 'Offerta non più valida.' : letGo.reason };
  }
  const salary = joiningSalary(state, p, offer.buyerId);
  const afford = canAfford(state, offer.buyerId, fee, salary, 0, 2);
  if (!afford.ok) {
    offer.status = 'withdrawn';
    return { result: 'withdrawn', message: `${state.teams[offer.buyerId].name} si ritira: ${afford.reason.toLowerCase()}` };
  }
  if (offer.kind === 'loan') {
    loanPlayer(state, p, offer.buyerId, fee);
    offer.status = 'accepted';
    return { result: 'loaned', message: `${p.firstName} ${p.lastName} va in prestito a ${state.teams[offer.buyerId].name}.` };
  }
  transferPlayer(state, p, offer.buyerId, fee, salary);
  offer.status = 'accepted';
  offer.fee = fee;
  return { result: 'sold', message: `${p.firstName} ${p.lastName} ceduto a ${state.teams[offer.buyerId].name} per ${Math.round(fee / 100_000) / 10} mln.` };
}

export function rejectIncoming(state: GameState, offerId: number): void {
  const offer = state.offers.find((o) => o.id === offerId);
  if (offer && (offer.status === 'pending' || offer.status === 'countered')) {
    offer.status = 'rejected';
    offer.note = 'Rifiutata';
  }
}

/**
 * The user asks more money for his player. The buyer accepts if it is within
 * its hidden maximum; otherwise it raises its offer part of the way, until
 * its patience runs out.
 */
export function counterIncoming(state: GameState, offerId: number, fee: number): AnswerOutcome {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || offer.sellerId !== state.meta.userTeamId || offer.status !== 'pending') {
    return { result: 'withdrawn', message: 'Offerta non più valida.' };
  }
  const p = state.players[offer.playerId];
  const buyer = state.teams[offer.buyerId].name;
  const max = offer.reserve ?? cpuMaxPrice(state, offer.buyerId, p);
  offer.rounds = (offer.rounds ?? 0) + 1;
  if (fee <= max) {
    offer.status = 'countered';
    offer.counterFee = fee;
    return acceptIncoming(state, offer.id);
  }
  offer.patience = (offer.patience ?? 2) - (fee > max * 1.3 ? 2 : 1);
  if (offer.patience < 0) {
    offer.status = 'withdrawn';
    offer.note = 'Richiesta troppo alta';
    return { result: 'withdrawn', message: `${buyer} considera la richiesta troppo alta e si ritira.` };
  }
  offer.fee = concede(offer.fee, fee, max, true);
  offer.note = `Rilancio a ${offer.fee}`;
  return { result: 'countered', message: `${buyer} rilancia a ${Math.round(offer.fee / 1000)}k. Puoi accettare, chiedere ancora di più o rifiutare.` };
}

/** The user accepts a CPU proposal (a player offered to him) at the proposed fee. */
export function acceptProposal(state: GameState, offerId: number): BidOutcome {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || !offer.proposal || offer.status !== 'pending') return { result: 'rejected', reason: 'Proposta non più valida.' };
  const p = state.players[offer.playerId];
  if (!p || p.teamId !== offer.sellerId || !isWindowOpen(state)) {
    offer.status = 'expired';
    return { result: 'rejected', offer, reason: 'Proposta scaduta.' };
  }
  const terms = playerSalaryTerms(state, p, offer.buyerId);
  offer.salaryReserve = terms.reserve;
  offer.salaryAsk = terms.ask;
  offer.salary = Math.max(offer.salary, terms.ask);
  return closeUserPurchase(state, offer);
}

// ---------------------------------------------------------------------------
// Loans
// ---------------------------------------------------------------------------

/** The user asks a CPU club for a loan. */
export function requestLoan(state: GameState, playerId: number): { ok: boolean; message: string } {
  const userId = state.meta.userTeamId;
  const p = state.players[playerId];
  if (!p || p.retired || p.teamId === null || p.teamId === userId || p.loan || p.squad === 'youth') {
    return { ok: false, message: 'Giocatore non disponibile per il prestito.' };
  }
  if (!isWindowOpen(state)) return { ok: false, message: 'Il mercato è chiuso.' };
  if (rankInSquad(state, p) <= MARKET.loanMinRank) return { ok: false, message: `${state.teams[p.teamId].name} non presta un titolare.` };
  const letGo = canLetGo(state, p);
  if (!letGo.ok) return { ok: false, message: letGo.reason };
  const fee = loanFee(p);
  const afford = canAfford(state, userId, fee, p.contract.salary);
  if (!afford.ok) return { ok: false, message: afford.reason };
  const owner = p.teamId;
  loanPlayer(state, p, userId, fee);
  replenishSquad(state, owner);
  addOffer(state, { kind: 'loan', playerId, buyerId: userId, sellerId: owner, fee, salary: p.contract.salary, status: 'accepted' });
  return { ok: true, message: `${p.firstName} ${p.lastName} arriva in prestito fino a fine stagione.` };
}

/** A CPU club willing to take a user player on loan (returns its id). */
export function findLoanTaker(state: GameState, p: Player): number | null {
  const ovr = playerOvr(p);
  let best: { id: number; score: number } | null = null;
  for (const t of state.teams) {
    if (t.id === state.meta.userTeamId) continue;
    const squad = squadOf(state, t.id);
    if (squad.length >= GENERATION.maxRoster) continue;
    const sameRole = squad.filter((x) => x.role === p.role).map(playerOvr).sort((a, b) => b - a);
    const starters = GENERATION.startersPerRole[p.role];
    const threshold = sameRole[Math.min(sameRole.length - 1, starters)] ?? 0;
    if (ovr < threshold - 2) continue;
    if (t.finances.cash < loanFee(p)) continue;
    const score = ovr - threshold - t.reputation / 50;
    if (!best || score > best.score) best = { id: t.id, score };
  }
  return best?.id ?? null;
}

/** The user lends one of his players to a CPU club that wants him. */
export function loanOut(state: GameState, playerId: number): { ok: boolean; message: string } {
  const userId = state.meta.userTeamId;
  const p = state.players[playerId];
  if (!p || p.teamId !== userId || p.loan) return { ok: false, message: 'Giocatore non disponibile.' };
  if (!isWindowOpen(state)) return { ok: false, message: 'Il mercato è chiuso.' };
  if (p.squad === 'youth') return { ok: false, message: 'Promuovilo prima in prima squadra.' };
  const letGo = canLetGo(state, p);
  if (!letGo.ok) return { ok: false, message: letGo.reason };
  const taker = findLoanTaker(state, p);
  if (taker === null) return { ok: false, message: 'Nessuna squadra lo vuole in prestito.' };
  loanPlayer(state, p, taker, loanFee(p));
  return { ok: true, message: `${p.firstName} ${p.lastName} in prestito a ${state.teams[taker].name} fino a fine stagione.` };
}

// ---------------------------------------------------------------------------
// Quick sale, transfer list, shortlist
// ---------------------------------------------------------------------------

/** The best CPU club willing and able to buy `p` right now, with its price. */
export function findBuyer(state: GameState, p: Player, priceFactor = MARKET.quickSaleFactor): { buyerId: number; fee: number } | null {
  const fee = roundMoney(p.value * priceFactor);
  const ovr = playerOvr(p);
  let best: { id: number; score: number } | null = null;
  for (const t of state.teams) {
    if (t.id === p.teamId || t.id === state.meta.userTeamId) continue;
    if (!canAfford(state, t.id, fee, joiningSalary(state, p, t.id), 0, 2).ok) continue;
    const sameRole = squadOf(state, t.id).filter((x) => x.role === p.role).map(playerOvr).sort((a, b) => b - a);
    const threshold = sameRole[Math.min(sameRole.length - 1, 2)] ?? 0;
    if (ovr < threshold - 3) continue;
    const score = t.reputation + (ovr - threshold);
    if (!best || score > best.score) best = { id: t.id, score };
  }
  return best ? { buyerId: best.id, fee } : null;
}

export function quickSale(state: GameState, playerId: number): { ok: boolean; message: string } {
  const p = state.players[playerId];
  if (!p || p.teamId !== state.meta.userTeamId || p.loan) return { ok: false, message: 'Giocatore non disponibile.' };
  if (!isWindowOpen(state)) return { ok: false, message: 'Il mercato è chiuso.' };
  const letGo = canLetGo(state, p);
  if (!letGo.ok) return { ok: false, message: letGo.reason };
  const buyer = findBuyer(state, p);
  if (!buyer) return { ok: false, message: 'Nessuna squadra è interessata (o può permetterselo).' };
  transferPlayer(state, p, buyer.buyerId, buyer.fee);
  return { ok: true, message: `${p.firstName} ${p.lastName} ceduto a ${state.teams[buyer.buyerId].name}.` };
}

export function toggleTransferList(state: GameState, playerId: number): void {
  const p = state.players[playerId];
  if (p && p.teamId === state.meta.userTeamId && !p.loan) p.transferListed = !p.transferListed;
}

export function toggleShortlist(state: GameState, playerId: number): void {
  state.shortlist = state.shortlist.includes(playerId)
    ? state.shortlist.filter((id) => id !== playerId)
    : [...state.shortlist, playerId];
}


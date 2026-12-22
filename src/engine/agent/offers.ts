/**
 * Contract offers for the agent's clients: which clubs are interested, what
 * they offer, how they answer to requests, and the signing. MUTATES the state.
 */

import { AGENT, CONTRACTS, GENERATION, TRANSFERS } from '../config';
import { clubPayroll } from '../finance/finance';
import { playerEcon, wageFactor } from '../leagues/economy';
import { squadOf } from '../league/game';
import { askingPrice, canAfford, canLetGo, joiningSalary, rankInSquad, transferPlayer } from '../market/transfers';
import { replenishSquad } from '../market/squad';
import { isWindowOpen } from '../market/window';
import { ageOf, playerOvr, roundMoney, salaryDemand } from '../ratings';
import { Rng } from '../rng';
import type { ContractOffer, ContractOfferKind, GameState, Player, SquadRole } from '../types';
import { agentLevel, book, changeTrust, gainReputation, isClient, isLocalClub, mandateOf, sendMessage, spendDays, teamCountryOf, worksIn } from './agent';
import type { Outcome } from './recruit';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
const euro = (x: number) => `${Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`;

export function pendingOffers(state: Pick<GameState, 'agent'>, playerId?: number): ContractOffer[] {
  return state.agent.offers.filter((o) => o.status === 'pending' && (playerId === undefined || o.playerId === playerId));
}

// ---------------------------------------------------------------------------
// Interest and terms
// ---------------------------------------------------------------------------

/** Level a club sees in a player: young ones are judged partly on their potential. */
function perceivedLevel(state: Pick<GameState, 'meta'>, p: Player): number {
  const ovr = playerOvr(p);
  const o = AGENT.offers;
  return ageOf(p, state.meta.season) <= o.potentialMaxAge ? ovr + (p.potential - ovr) * o.potentialWeight : ovr;
}

/** Place the player would have in a club's squad. */
export function squadRoleAt(state: GameState, p: Player, teamId: number): SquadRole {
  const better = squadOf(state, teamId).filter((x) => x.role === p.role && x.id !== p.id && playerOvr(x) >= playerOvr(p)).length;
  const starters = GENERATION.startersPerRole[p.role];
  return better < starters ? 'titolare' : better < starters * 2 ? 'rotazione' : 'riserva';
}

/** Salary the player considers fair at a club (his request). */
export function fairSalary(state: GameState, p: Player, clubId: number): number {
  if (p.teamId === clubId) return roundMoney(salaryDemand(playerOvr(p), ageOf(p, state.meta.season), wageFactor(playerEcon(state, clubId))));
  return joiningSalary(state, p, clubId);
}

/** Longest contract a club gives at the player's age. */
export function maxContractYears(state: Pick<GameState, 'meta'>, p: Player): number {
  const age = ageOf(p, state.meta.season);
  return age <= 29 ? CONTRACTS.maxYears - 1 : age <= 32 ? 2 : 1;
}

/** A client who has just joined a club does not move again for a while. */
function justMoved(state: GameState, p: Player): boolean {
  return state.agent.offers.some((o) => o.playerId === p.id && o.status === 'signed' && o.clubId === p.teamId && (o.kind === 'transfer' || o.kind === 'free') && absoluteWeek(state) - o.week < AGENT.settleWeeks);
}

/** Clubs that would take the player now and could pay him, with a selection weight. */
export function interestedClubs(state: GameState, p: Player): { clubId: number; fee: number; weight: number }[] {
  const a = state.agent;
  const O = AGENT.offers;
  const free = p.teamId === null;
  if (!free && (!isWindowOpen(state) || p.loan || justMoved(state, p) || !canLetGo(state, p).ok)) return [];
  const fee = free ? 0 : askingPrice(state, p);
  const level = perceivedLevel(state, p);
  const slack = state.meta.phase === 'offseason' ? 2 : 0;
  const reach = agentLevel(a).maxClubReputation;
  const refused = new Set(a.offers.filter((o) => o.playerId === p.id && (o.status === 'pending' || absoluteWeek(state) - o.week < AGENT.approach.cooldownWeeks)).map((o) => o.clubId));
  const out: { clubId: number; fee: number; weight: number }[] = [];
  for (const t of state.teams) {
    if (t.id === p.teamId || refused.has(t.id) || t.reputation > reach || !worksIn(a, teamCountryOf(t))) continue;
    // A player under contract moves only to a club of comparable or higher standing.
    if (!free && t.reputation < state.teams[p.teamId!].reputation - 6) continue;
    const starters = GENERATION.startersPerRole[p.role];
    const rivals = squadOf(state, t.id).filter((x) => x.role === p.role).map(playerOvr).sort((x, y) => y - x);
    const lastStarter = rivals[starters - 1] ?? 0;
    const lastRotation = rivals[starters * 2 - 1] ?? 0;
    // Useful at least as a squad player, but not far above the club's level.
    if (level < lastRotation || (!free && playerOvr(p) > (rivals[0] ?? 0) + 6)) continue;
    if (!canAfford(state, t.id, fee, fairSalary(state, p, t.id) * O.first[0], 0, slack).ok) continue;
    const place = isLocalClub(a, t) ? O.sameZone : teamCountryOf(t) === a.country ? O.sameCountry : 1;
    out.push({ clubId: t.id, fee, weight: place * (1 + Math.max(0, level - lastStarter)) });
  }
  return out;
}

/** A club makes an offer to a client. Returns null if it cannot pay a sensible salary. */
export function makeOffer(state: GameState, p: Player, clubId: number, kind: ContractOfferKind, fee: number, rng: Rng): ContractOffer | null {
  const O = AGENT.offers;
  const a = state.agent;
  const team = state.teams[clubId];
  const fair = fairSalary(state, p, clubId);
  const own = p.teamId === clubId;
  const room = team.finances.wageBudget - clubPayroll(state, clubId) + (own ? p.contract.salary : 0);
  const skill = a.skills.negotiation;
  const wish = fair * (rng.float(O.ceiling[0], O.ceiling[1]) + (skill - AGENT.baseSkill) * O.ceilingPerNegotiation);
  // For its own players a club always finds at least what it pays now.
  const maxSalary = roundMoney(Math.max(own ? p.contract.salary : 0, Math.min(wish, room)));
  const salary = roundMoney(Math.min(maxSalary, Math.max(own && kind !== 'firstPro' ? p.contract.salary * 0.9 : 0, fair * rng.float(O.first[0], O.first[1]))));
  if (salary < fair * 0.6) return null;
  const longest = maxContractYears(state, p);
  const offer: ContractOffer = {
    id: a.nextId++,
    kind,
    playerId: p.id,
    clubId,
    week: absoluteWeek(state),
    expiresWeek: absoluteWeek(state) + O.lifetimeWeeks,
    salary,
    years: rng.int(1, longest),
    fee,
    squadRole: squadRoleAt(state, p, clubId),
    status: 'pending',
    maxSalary: Math.max(salary, maxSalary),
    patience: rng.int(O.patience[0], O.patience[1]) + Math.floor(Math.max(0, skill - AGENT.baseSkill) / O.negotiationPerRound),
    rounds: 0,
  };
  a.offers.push(offer);
  const what = { renewal: 'propone il rinnovo', firstPro: 'offre il primo contratto da professionista', transfer: 'vuole acquistarlo', free: 'vuole ingaggiarlo' }[kind];
  sendMessage(state, {
    kind: 'offer',
    title: `${team.name} ${what}: ${fullName(p)}`,
    text: `${euro(salary)} l’anno per ${offer.years} ${offer.years === 1 ? 'stagione' : 'stagioni'}, ruolo: ${offer.squadRole}. Hai ${O.lifetimeWeeks} settimane per rispondere.`,
    playerId: p.id,
    teamId: clubId,
    offerId: offer.id,
  });
  return offer;
}

/** Why nobody answered, as far as the agent can tell. */
export function silenceReason(state: GameState, p: Player): string {
  const reach = agentLevel(state.agent).maxClubReputation;
  if (p.teamId !== null && state.teams[p.teamId].reputation - 6 > reach) {
    return 'I club del suo livello non rispondono ancora a un procuratore poco conosciuto: ti serve più reputazione.';
  }
  if (p.teamId !== null && !canLetGo(state, p).ok) return 'La sua squadra ha la rosa corta e non lo lascia partire.';
  return 'I club che hai sentito non hanno bisogno di lui o non possono permetterselo. Riprova più avanti.';
}

/** Offers from up to `count` interested clubs. Returns how many arrived. */
export function gatherOffers(state: GameState, p: Player, count: number, rng: Rng): number {
  let pool = interestedClubs(state, p);
  let made = 0;
  while (made < count && pool.length > 0) {
    const pick = rng.weighted(pool, (c) => c.weight);
    pool = pool.filter((c) => c !== pick);
    if (makeOffer(state, p, pick.clubId, p.teamId === null ? 'free' : 'transfer', pick.fee, rng)) made++;
  }
  return made;
}

// ---------------------------------------------------------------------------
// Actions of the agent
// ---------------------------------------------------------------------------

/** Why clubs cannot be looked for now (null = they can). */
export function searchObstacle(state: GameState, p: Player): string | null {
  if (!isClient(p)) return 'Non è un tuo assistito.';
  if (state.agent.searches.includes(p.id)) return 'Lo hai già proposto: le risposte arrivano la prossima settimana.';
  if (p.loan) return 'È in prestito fino a fine stagione.';
  if (p.teamId !== null && justMoved(state, p)) return 'Ha cambiato squadra da poco: per ora resta dov’è.';
  if (p.teamId !== null && !isWindowOpen(state)) return 'Il mercato è chiuso: solo gli svincolati possono firmare.';
  if (state.agent.time < AGENT.days.search) return 'Non hai più tempo questa settimana.';
  return null;
}

/** Offers a client around: clubs answer with the next week. */
export function searchClubs(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = searchObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  spendDays(state, AGENT.days.search);
  state.agent.searches.push(p.id);
  return { ok: true, message: `Hai proposto ${fullName(p)} ai club: le risposte arrivano la prossima settimana.` };
}

/** Whether his club would keep him, decided once per season. */
export function clubWantsToKeep(state: GameState, p: Player): boolean {
  if (p.teamId === null || p.loan) return false;
  if (rankInSquad(state, p) <= CONTRACTS.keepTopN || ageOf(p, state.meta.season) <= CONTRACTS.keepYoungAge) return true;
  return Rng.fromSeed(`${state.meta.seed}:tenere:${state.meta.season}:${p.id}`).chance(1 - CONTRACTS.releaseChance);
}

/** A renewal can be discussed in the last season of a contract, or when an academy player joins the first team. */
export function renewalKind(state: Pick<GameState, 'meta'>, p: Player): 'renewal' | 'firstPro' | null {
  if (p.teamId === null || p.loan || p.squad === 'youth' || p.contract.expiresSeason > state.meta.season) return null;
  return p.firstPro ? 'firstPro' : 'renewal';
}

export function renewalObstacle(state: GameState, p: Player): string | null {
  if (!isClient(p)) return 'Non è un tuo assistito.';
  if (p.teamId === null) return 'È senza squadra.';
  if (p.squad === 'youth') return 'È nel settore giovanile: il contratto vero arriva con la prima squadra.';
  if (!renewalKind(state, p)) return 'Il club parla di rinnovo solo nell’ultima stagione di contratto.';
  if (pendingOffers(state, p.id).some((o) => o.clubId === p.teamId)) return 'C’è già un’offerta di rinnovo sul tavolo.';
  if (state.agent.offers.some((o) => o.playerId === p.id && o.clubId === p.teamId && o.status !== 'pending' && absoluteWeek(state) - o.week < AGENT.approach.cooldownWeeks)) {
    return 'Il club non vuole riaprire subito la trattativa.';
  }
  if (state.agent.time < AGENT.days.renewal) return 'Non hai più tempo questa settimana.';
  return null;
}

/** Asks the client's club for a renewal offer. */
export function askRenewal(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = renewalObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  spendDays(state, AGENT.days.renewal);
  const team = state.teams[p.teamId!];
  const rng = Rng.fromSeed(`${state.meta.seed}:rinnovo:${absoluteWeek(state)}:${p.id}`);
  const offer = clubWantsToKeep(state, p) ? makeOffer(state, p, team.id, renewalKind(state, p)!, 0, rng) : null;
  if (!offer) return { ok: false, reason: `${team.name} non intende rinnovare il contratto di ${fullName(p)}.` };
  return { ok: true, message: `${team.name} fa un’offerta di rinnovo: la trovi in Trattative.` };
}

export type Opinion = 'entusiasta' | 'favorevole' | 'perplesso' | 'contrario';

/** What the client thinks of an offer. He never signs one he is against. */
export function clientOpinion(state: GameState, p: Player, offer: Pick<ContractOffer, 'clubId' | 'salary' | 'squadRole'>): { opinion: Opinion; reasons: string[] } {
  const fair = fairSalary(state, p, offer.clubId);
  const reasons: string[] = [];
  const money = offer.salary / fair - 1;
  let score = money;
  if (money >= 0.05) reasons.push('lo stipendio è buono');
  else if (money <= -0.08) reasons.push('lo stipendio è basso per il suo livello');
  if (offer.squadRole === 'titolare') {
    score += 0.12;
    reasons.push('giocherebbe titolare');
  } else if (offer.squadRole === 'riserva') {
    score -= 0.15;
    reasons.push('partirebbe dalla panchina');
  }
  if (p.teamId === null) {
    score += 0.25;
    reasons.push('è senza squadra e vuole tornare a giocare');
  } else if (p.teamId !== offer.clubId) {
    const step = state.teams[offer.clubId].reputation - state.teams[p.teamId].reputation;
    score += Math.max(-0.2, Math.min(0.2, step * 0.012));
    if (step >= 4) reasons.push('il club è più prestigioso');
    else if (step <= -4) reasons.push('il club è meno prestigioso');
  }
  const opinion: Opinion = score >= 0.12 ? 'entusiasta' : score >= -0.06 ? 'favorevole' : score >= -0.25 ? 'perplesso' : 'contrario';
  return { opinion, reasons };
}

function pendingById(state: GameState, offerId: number): ContractOffer | undefined {
  return state.agent.offers.find((o) => o.id === offerId && o.status === 'pending');
}

export type RequestResult =
  | { result: 'accepted'; offer: ContractOffer }
  | { result: 'raised'; offer: ContractOffer }
  | { result: 'withdrawn'; message: string }
  | { result: 'invalid'; message: string };

/** The agent asks for a better salary and a contract length. */
export function requestTerms(state: GameState, offerId: number, salary: number, years: number): RequestResult {
  const o = pendingById(state, offerId);
  if (!o) return { result: 'invalid', message: 'L’offerta non è più valida.' };
  const p = state.players[o.playerId];
  const longest = maxContractYears(state, p);
  if (!(salary > 0) || !Number.isInteger(years) || years < 1 || years > longest) return { result: 'invalid', message: `Durata possibile: da 1 a ${longest} stagioni.` };
  if (salary < o.salary) return { result: 'invalid', message: 'Stai chiedendo meno di quanto ti offrono.' };
  if (!spendDays(state, AGENT.days.negotiate)) return { result: 'invalid', message: 'Non hai più tempo questa settimana.' };
  o.rounds++;
  if (salary <= o.maxSalary) {
    o.salary = Math.round(salary);
    o.years = years;
    o.note = 'Il club accetta la tua richiesta.';
    return { result: 'accepted', offer: o };
  }
  if (o.patience <= 0) {
    o.status = 'withdrawn';
    const message = `${state.teams[o.clubId].name} ritira l’offerta: le richieste sono troppo alte.`;
    o.note = message;
    return { result: 'withdrawn', message };
  }
  o.patience--;
  o.salary = Math.max(o.salary, Math.min(o.maxSalary, roundMoney(o.salary + (o.maxSalary - o.salary) * AGENT.offers.concession)));
  o.years = years;
  o.note = o.patience <= 0 ? 'Il club alza l’offerta, ma dice che è l’ultima volta.' : 'Il club alza l’offerta, senza arrivare alla tua richiesta.';
  return { result: 'raised', offer: o };
}

export function refuseOffer(state: GameState, offerId: number): Outcome {
  const o = pendingById(state, offerId);
  if (!o) return { ok: false, reason: 'L’offerta non è più valida.' };
  const p = state.players[o.playerId];
  const m = mandateOf(state, o.playerId);
  o.status = 'refused';
  const { opinion } = clientOpinion(state, p, o);
  const delta = opinion === 'entusiasta' ? AGENT.trust.refusedEnthusiast : opinion === 'favorevole' ? AGENT.trust.refusedFavourable : 0;
  if (m && delta) changeTrust(m, delta);
  return { ok: true, message: delta ? `Offerta rifiutata. ${fullName(p)} non è contento: gli piaceva.` : 'Offerta rifiutata.' };
}

/** Last season of a contract of `years` signed now: a season just begun counts as the first. */
export function contractEnd(state: Pick<GameState, 'meta'>, years: number): number {
  const early = state.meta.phase === 'offseason' || (state.meta.phase === 'regular' && state.meta.marketDay <= TRANSFERS.sameSeasonDays);
  return state.meta.season + years - (early ? 1 : 0);
}

/** Commission of the first season of an offer, and the agent's share of the fee. */
export function offerIncome(state: GameState, o: Pick<ContractOffer, 'playerId' | 'salary' | 'fee'>): { yearly: number; fee: number } {
  const commission = mandateOf(state, o.playerId)?.commission ?? 0;
  return { yearly: Math.round(o.salary * commission), fee: commission > 0 ? Math.round(o.fee * AGENT.transferFeeShare) : 0 };
}

/** The client signs. */
export function signOffer(state: GameState, offerId: number): Outcome {
  const a = state.agent;
  const o = pendingById(state, offerId);
  if (!o) return { ok: false, reason: 'L’offerta non è più valida.' };
  const p = state.players[o.playerId];
  const m = mandateOf(state, o.playerId);
  if (!p || !m) return { ok: false, reason: 'Non è più un tuo assistito.' };
  const team = state.teams[o.clubId];
  if (clientOpinion(state, p, o).opinion === 'contrario') return { ok: false, reason: `${fullName(p)} non vuole firmare a queste condizioni.` };
  const own = o.kind === 'renewal' || o.kind === 'firstPro';
  const seller = p.teamId;
  if (own) {
    const start = Math.max(p.contract.expiresSeason, state.meta.season - 1);
    p.contract = { salary: o.salary, expiresSeason: o.kind === 'firstPro' ? contractEnd(state, o.years) : start + o.years };
    delete p.firstPro;
    if (team.reputation >= 60) state.news.push({ season: state.meta.season, kind: 'contract', text: `${fullName(p)} rinnova con ${team.name}`, teamIds: [team.id], playerIds: [p.id] });
  } else {
    if (seller !== null && !isWindowOpen(state)) return { ok: false, reason: 'Il mercato è chiuso.' };
    const check = canAfford(state, team.id, o.fee, o.salary, 0, state.meta.phase === 'offseason' ? 2 : 0);
    if (!check.ok) {
      o.status = 'withdrawn';
      return { ok: false, reason: `${team.name} si tira indietro: ${check.reason.toLowerCase()}` };
    }
    transferPlayer(state, p, team.id, o.fee, o.salary);
    p.contract.expiresSeason = contractEnd(state, o.years);
    replenishSquad(state, seller);
  }
  o.status = 'signed';
  for (const x of a.offers) if (x.playerId === p.id && x.status === 'pending') x.status = 'withdrawn';
  a.searches = a.searches.filter((id) => id !== p.id);
  a.signed++;
  m.teamId = p.teamId;
  changeTrust(m, AGENT.trust.signed);
  // The new contract replaces the previous one: so do its commissions.
  a.deals = a.deals.filter((d) => d.playerId !== p.id);
  const income = offerIncome(state, o);
  if (income.yearly > 0) {
    // One instalment per season of the contract: the first is paid now.
    a.deals.push({ id: a.nextId++, playerId: p.id, clubId: team.id, season: state.meta.season, salary: o.salary, commission: m.commission, expiresSeason: p.contract.expiresSeason, paidSeason: p.contract.expiresSeason - o.years + 1 });
    book(state, 'commission', income.yearly, `Commissione sul contratto di ${fullName(p)} (${team.name})`, p.id);
  }
  if (income.fee > 0) {
    // Paid by the buying club on top of the fee.
    team.finances.cash -= income.fee;
    book(state, 'transferFee', income.fee, `Quota sul trasferimento di ${fullName(p)} a ${team.name}`, p.id);
  }
  const G = AGENT.reputationGain;
  const factor = Math.max(G.minFactor, Math.min(G.maxFactor, (team.reputation + G.reach - a.reputation) / G.reach));
  gainReputation(state, (G.base + G.perClubPoint * team.reputation) * factor, teamCountryOf(team));
  const earned = income.yearly + income.fee;
  return { ok: true, message: `${fullName(p)} firma con ${team.name} fino a giugno ${p.contract.expiresSeason + 1}.${earned > 0 ? ` Incassi ${euro(earned)}.` : ''}` };
}

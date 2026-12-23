/**
 * Contract offers for the agent's clients: which clubs are interested, what
 * they offer, how they answer to requests, and the signing. MUTATES the state.
 */

import { AGENT, CONTACTS, FEDERATION, CONTRACTS, DIRECTORS, GENERATION, MANDATES, PEOPLE, SKILLS, TALKS, TRANSFERS } from '../config';
import { clubPayroll } from '../finance/finance';
import { playerEcon, valueFactor, wageFactor } from '../leagues/economy';
import { squadOf } from '../league/game';
import { invalidateRoster } from '../league/roster';
import { askingPrice, canAfford, canLetGo, dropFromTactics, joiningSalary, logMove, rankInSquad, transferPlayer } from '../market/transfers';
import { replenishSquad } from '../market/squad';
import { isWindowOpen } from '../market/window';
import { ageOf, marketValue, playerOvr, roundMoney, salaryDemand } from '../ratings';
import { Rng } from '../rng';
import { SQUAD_ROLES, type ContractOffer, type ContractOfferKind, type GameState, type OfferTerms, type Player, type SquadRole } from '../types';
import { book, changeTrust, gainReputation, isClient, isLocalClub, levelIn, mandateOf, practise, sendMessage, skillOf, countAction, limitObstacle, teamCountryOf, worksIn } from './agent';
import { clubWeight, directorOf, relationOf, remember, rememberCoachOf } from './directors';
import { changeMorale, isHomeClub, personalityOf } from './people';
import { isMinor, type Outcome } from './recruit';
import { packageCost } from './talks';
import { isDoubleMandate, sameRoleClients, sanction, suspensionObstacle } from './federation';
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

/** Place the player expects at his club: the one agreed in the contract, if better than what he would have anyway. */
export function expectedRole(state: GameState, p: Player): SquadRole | null {
  if (p.teamId === null || p.squad === 'youth') return null;
  const natural = squadRoleAt(state, p, p.teamId);
  const agreed = p.loan ? undefined : p.contract.role;
  return agreed && SQUAD_ROLES.indexOf(agreed) > SQUAD_ROLES.indexOf(natural) ? agreed : natural;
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
export function justMoved(state: GameState, p: Player): boolean {
  return state.agent.offers.some((o) => o.playerId === p.id && o.status === 'signed' && o.clubId === p.teamId && (o.kind === 'transfer' || o.kind === 'free') && absoluteWeek(state) - o.week < AGENT.settleWeeks);
}

/** Most prestigious clubs that answer the agent, by country (each one worked out once). */
function reachByCountry(a: GameState['agent']): (country: string) => number {
  const known = new Map<string, number>();
  return (country) => {
    let r = known.get(country);
    if (r === undefined) known.set(country, (r = levelIn(a, country).maxClubReputation));
    return r;
  };
}

/** Clubs that would take the player now and could pay him, with a selection weight. */
export function interestedClubs(state: GameState, p: Player): { clubId: number; fee: number; weight: number }[] {
  const a = state.agent;
  const O = AGENT.offers;
  const free = p.teamId === null;
  if (!free && (!isWindowOpen(state) || p.loan || justMoved(state, p) || (!canLetGo(state, p).ok && !p.contract.clause))) return [];
  // A release clause caps the price, whatever his club thinks.
  const fee = free ? 0 : Math.min(askingPrice(state, p), p.contract.clause || Infinity);
  const level = perceivedLevel(state, p);
  const slack = state.meta.phase === 'offseason' ? 2 : 0;
  const reach = reachByCountry(a);
  const refused = new Set(a.offers.filter((o) => o.playerId === p.id && (o.status === 'pending' || absoluteWeek(state) - o.week < AGENT.approach.cooldownWeeks)).map((o) => o.clubId));
  const out: { clubId: number; fee: number; weight: number }[] = [];
  for (const t of state.teams) {
    if (t.id === p.teamId || refused.has(t.id) || t.reputation > reach(teamCountryOf(t)) || !worksIn(a, teamCountryOf(t))) continue;
    const relation = relationOf(state, t.id).score;
    if (relation < DIRECTORS.closedBelow) continue;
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
    out.push({ clubId: t.id, fee, weight: place * (1 + Math.max(0, level - lastStarter)) * clubWeight(state, t.id) });
  }
  return out;
}

/** Whether his club would lend the client. */
function canBeLent(state: GameState, p: Player): boolean {
  if (p.teamId === null || p.loan || !canLetGo(state, p).ok || p.contract.expiresSeason < state.meta.season) return false;
  return p.squad === 'youth' || ageOf(p, state.meta.season) <= AGENT.loan.youngAge || rankInSquad(state, p) > AGENT.loan.minRank;
}

/** Clubs that would take the client on loan and play him more than he plays now. */
export function loanClubs(state: GameState, p: Player): { clubId: number; weight: number }[] {
  if (!isWindowOpen(state) || !canBeLent(state, p) || justMoved(state, p)) return [];
  const a = state.agent;
  const now = absoluteWeek(state);
  const reach = reachByCountry(a);
  const order = SQUAD_ROLES;
  const current = p.squad === 'youth' ? 0 : order.indexOf(squadRoleAt(state, p, p.teamId!));
  const heard = new Set(a.offers.filter((o) => o.playerId === p.id && (o.status === 'pending' || now - o.week < AGENT.approach.cooldownWeeks)).map((o) => o.clubId));
  const slack = state.meta.phase === 'offseason' ? 2 : 0;
  const out: { clubId: number; weight: number }[] = [];
  for (const t of state.teams) {
    if (t.id === p.teamId || heard.has(t.id) || t.reputation > reach(teamCountryOf(t)) || !worksIn(a, teamCountryOf(t))) continue;
    const relation = relationOf(state, t.id).score;
    if (relation < DIRECTORS.closedBelow || t.reputation < state.teams[p.teamId!].reputation - 25) continue;
    const role = order.indexOf(squadRoleAt(state, p, t.id));
    if (role === 0 || role < current || (role === current && role < 2) || !canAfford(state, t.id, 0, p.contract.salary, 0, slack).ok) continue;
    out.push({ clubId: t.id, weight: (role + 1) * (isLocalClub(a, t) ? AGENT.offers.sameZone : 1) * clubWeight(state, t.id) });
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
  const skill = skillOf(a, 'negotiation');
  const relation = relationOf(state, clubId).score;
  const wish = fair * (rng.float(O.ceiling[0], O.ceiling[1]) + (skill - AGENT.baseSkill) * O.ceilingPerNegotiation) * (1 + relation * DIRECTORS.limitPerPoint);
  // For its own players a club always finds at least what it pays now.
  const maxSalary = roundMoney(Math.max(own ? p.contract.salary : 0, Math.min(wish, room)));
  const salary = roundMoney(Math.min(maxSalary, Math.max(own && kind !== 'firstPro' ? p.contract.salary * 0.9 : 0, fair * rng.float(O.first[0], O.first[1]))));
  if (salary < fair * 0.6) return null;
  const T = TALKS.opening;
  const role = squadRoleAt(state, p, clubId);
  const terms: OfferTerms = {
    salary,
    years: rng.int(1, maxContractYears(state, p)),
    signingBonus: roundMoney(salary * rng.float(T.signing[0], T.signing[1])),
    bonus: roundMoney(salary * rng.float(T.bonus[0], T.bonus[1])),
    clause: 0,
    sellOn: 0,
    agentFee: isMinor(state, p) || !mandateOf(state, p.id)?.commission ? 0 : roundMoney(salary * T.agentFee),
    squadRole: role,
  };
  const value = marketValue(playerOvr(p), p.potential, ageOf(p, state.meta.season), valueFactor(playerEcon(state, clubId)));
  const cost = packageCost({ value, naturalRole: role }, terms);
  const maxCost = Math.max(cost, maxSalary);
  const offer: ContractOffer = {
    ...terms,
    id: a.nextId++,
    kind,
    playerId: p.id,
    clubId,
    week: absoluteWeek(state),
    expiresWeek: absoluteWeek(state) + O.lifetimeWeeks,
    fee,
    value,
    naturalRole: role,
    status: 'pending',
    maxCost,
    tolerance: cost + (maxCost - cost) * TALKS.openingTolerance,
    // Never on the last chance from the start: the club gives a warning first.
    patience: Math.max(1, rng.int(O.patience[0], O.patience[1]) + DIRECTORS.styles[directorOf(state, clubId).style].patience + Math.floor(Math.max(0, skill - AGENT.baseSkill) / O.negotiationPerRound)),
    rounds: 0,
    log: [],
  };
  a.offers.push(offer);
  const what = { renewal: 'propone il rinnovo', firstPro: 'offre il primo contratto da professionista', transfer: 'vuole acquistarlo', free: 'vuole ingaggiarlo', loan: 'lo vuole in prestito' }[kind];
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

/** A club asks for a client on loan until the end of the season: his contract does not change. */
export function makeLoanOffer(state: GameState, p: Player, clubId: number): ContractOffer {
  const role = squadRoleAt(state, p, clubId);
  const a = state.agent;
  const now = absoluteWeek(state);
  const paid = !isMinor(state, p) && (mandateOf(state, p.id)?.commission ?? 0) > 0;
  const agentFee = paid ? roundMoney(p.contract.salary * AGENT.loan.feeShare) : 0;
  const offer: ContractOffer = {
    id: a.nextId++, kind: 'loan', playerId: p.id, clubId, week: now, expiresWeek: now + AGENT.offers.lifetimeWeeks,
    salary: p.contract.salary, years: 1, signingBonus: 0, bonus: 0, clause: 0, sellOn: 0, agentFee,
    fee: 0, value: p.value, squadRole: role, naturalRole: role, status: 'pending', maxCost: 0, tolerance: 0, patience: 0, rounds: 0, log: [],
  };
  a.offers.push(offer);
  sendMessage(state, {
    kind: 'offer',
    title: `${state.teams[clubId].name} lo vuole in prestito: ${fullName(p)}`,
    text: `Fino a giugno, ruolo: ${offer.squadRole}. Hai ${AGENT.offers.lifetimeWeeks} settimane per rispondere.`,
    playerId: p.id, teamId: clubId, offerId: offer.id,
  });
  return offer;
}

export function gatherLoans(state: GameState, p: Player, count: number, rng: Rng): number {
  let pool = loanClubs(state, p);
  let made = 0;
  while (made < count && pool.length > 0) {
    const pick = rng.weighted(pool, (c) => c.weight);
    pool = pool.filter((c) => c !== pick);
    makeLoanOffer(state, p, pick.clubId);
    made++;
  }
  return made;
}

/** Why nobody answered, as far as the agent can tell. */
export function silenceReason(state: GameState, p: Player): string {
  const reach = levelIn(state.agent, p.teamId === null ? state.agent.country : teamCountryOf(state.teams[p.teamId])).maxClubReputation;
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
  const suspended = suspensionObstacle(state);
  if (suspended) return suspended;
  if (state.agent.searches.includes(p.id)) return 'Lo hai già proposto: le risposte arrivano la prossima settimana.';
  if (p.loan) return 'È in prestito fino a fine stagione.';
  if (p.teamId !== null && justMoved(state, p)) return 'Ha cambiato squadra da poco: per ora resta dov’è.';
  if (p.teamId !== null && !isWindowOpen(state)) return 'Il mercato è chiuso: solo gli svincolati possono firmare.';
  const limit = limitObstacle(state, 'proposal');
  if (limit) return limit;;
  return null;
}

/** Offers a client around: clubs answer with the next week. */
export function searchClubs(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = searchObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  countAction(state, 'proposal');
  practise(state, 'network', SKILLS.practice.search);
  state.agent.searches.push(p.id);
  return { ok: true, message: `Hai proposto ${fullName(p)} ai club: le risposte arrivano la prossima settimana.` };
}

/** Why a loan cannot be looked for now (null = it can). */
export function loanObstacle(state: GameState, p: Player): string | null {
  if (!isClient(p)) return 'Non è un tuo assistito.';
  const suspended = suspensionObstacle(state);
  if (suspended) return suspended;
  if (p.teamId === null) return 'È senza squadra.';
  if (p.loan) return 'È già in prestito.';
  if (!isWindowOpen(state)) return 'Il mercato è chiuso.';
  if (state.agent.loanSearches.includes(p.id)) return 'Stai già cercando un prestito: le risposte arrivano la prossima settimana.';
  if (justMoved(state, p)) return 'Ha cambiato squadra da poco: per ora resta dov’è.';
  if (p.contract.expiresSeason < state.meta.season || !canBeLent(state, p)) return 'Il suo club non vuole prestarlo: conta su di lui.';
  const limit = limitObstacle(state, 'proposal');
  if (limit) return limit;;
  return null;
}

export function searchLoan(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = loanObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  countAction(state, 'proposal');
  practise(state, 'network', SKILLS.practice.search);
  state.agent.loanSearches.push(p.id);
  return { ok: true, message: `Cerchi un prestito per ${fullName(p)}: le risposte arrivano la prossima settimana.` };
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
  return null;
}

/** Asks the client's club for a renewal offer. */
export function askRenewal(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = renewalObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  const team = state.teams[p.teamId!];
  const rng = Rng.fromSeed(`${state.meta.seed}:rinnovo:${absoluteWeek(state)}:${p.id}`);
  const offer = clubWantsToKeep(state, p) ? makeOffer(state, p, team.id, renewalKind(state, p)!, 0, rng) : null;
  if (!offer) return { ok: false, reason: `${team.name} non intende rinnovare il contratto di ${fullName(p)}.` };
  return { ok: true, message: `${team.name} fa un’offerta di rinnovo: la trovi in Trattative.` };
}

export type Opinion = 'entusiasta' | 'favorevole' | 'perplesso' | 'contrario';

/** What the client thinks of an offer: money, place in the team, prestige, home, by his character. He never signs one he is against. */
export function clientOpinion(state: GameState, p: Player, offer: Pick<ContractOffer, 'clubId' | 'squadRole'> & Partial<ContractOffer> & { salary: number }): { opinion: Opinion; reasons: string[] } {
  const O = PEOPLE.opinion;
  const who = personalityOf(state, p);
  const m = mandateOf(state, p.id);
  const weight = (k: typeof who.priority) => (who.priority === k ? O.priorityFactor : 1);
  const reasons: string[] = [];
  let score = 0;
  if (offer.kind !== 'loan') {
    const yearly = offer.salary + (offer.signingBonus ?? 0) / Math.max(1, offer.years ?? 1) + (offer.bonus ?? 0) / 2;
    const money = yearly / fairSalary(state, p, offer.clubId) - 1;
    score += money * weight('soldi');
    if (money >= 0.05) reasons.push('lo stipendio è buono');
    else if (money <= -0.08) reasons.push('lo stipendio è basso per il suo livello');
    if (offer.clause && who.ambition >= 60) {
      score += 0.04;
      reasons.push('la clausola gli lascia una via d’uscita');
    }
  }
  if (offer.squadRole === 'titolare') {
    score += 0.12 * weight('minutaggio');
    reasons.push('giocherebbe titolare');
  } else if (offer.squadRole === 'riserva') {
    score -= 0.15 * weight('minutaggio');
    reasons.push('partirebbe dalla panchina');
  }
  if (p.teamId === null) {
    score += 0.25;
    reasons.push('è senza squadra e vuole tornare a giocare');
  } else {
    const mood = ((m?.morale ?? PEOPLE.moraleStart) - PEOPLE.morale.rest) * O.perMorale;
    const tie = (who.loyalty - 50) * O.perLoyalty;
    if (p.teamId === offer.clubId) {
      score += mood + tie;
      if (mood <= -0.06) reasons.push('qui non è felice');
      else if (tie >= 0.04) reasons.push('è legato alla squadra');
    } else {
      const loan = offer.kind === 'loan';
      const step = state.teams[offer.clubId].reputation - state.teams[p.teamId].reputation;
      if (!loan) score += Math.max(-0.2, Math.min(0.2, step * 0.012)) * weight('gloria');
      score -= mood + tie;
      if (!loan && step >= 4) reasons.push('il club è più prestigioso');
      else if (!loan && step <= -4) reasons.push('il club è meno prestigioso');
      if (mood <= -0.06) reasons.push('vuole cambiare aria');
      else if (tie >= 0.04) reasons.push('lascerebbe a fatica la sua squadra');
    }
  }
  const family = who.family.wish === 'casa' ? (O.familyHome * who.family.influence) / 100 : 0;
  if (isHomeClub(state, p, offer.clubId)) {
    score += O.home * weight('citta') + family;
    if (who.priority === 'citta' || family >= 0.06) reasons.push('sarebbe vicino a casa');
  } else if (who.priority === 'citta' || family >= 0.06) {
    score -= O.home + family / 2;
    reasons.push('sarebbe lontano da casa');
  }
  const opinion: Opinion = score >= 0.12 ? 'entusiasta' : score >= -0.06 ? 'favorevole' : score >= -0.25 ? 'perplesso' : 'contrario';
  return { opinion, reasons };
}

function pendingById(state: GameState, offerId: number): ContractOffer | undefined {
  return state.agent.offers.find((o) => o.id === offerId && o.status === 'pending');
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
  if (o.rounds > 0) remember(state, o.clubId, DIRECTORS.memory.refused, `Hai rifiutato l’offerta per ${p.lastName} dopo una trattativa.`);
  return { ok: true, message: delta ? `Offerta rifiutata. ${fullName(p)} non è contento: gli piaceva.` : 'Offerta rifiutata.' };
}

/** Last season of a contract of `years` signed now: a season just begun counts as the first. */
export function contractEnd(state: Pick<GameState, 'meta'>, years: number): number {
  const early = state.meta.phase === 'offseason' || (state.meta.phase === 'regular' && state.meta.marketDay <= TRANSFERS.sameSeasonDays);
  return state.meta.season + years - (early ? 1 : 0);
}

/** What an offer brings to the agent: yearly commission, share of the bonus paid on signing, share of the fee, own fee. */
export function offerIncome(state: GameState, o: Pick<ContractOffer, 'playerId' | 'salary' | 'fee'> & Partial<ContractOffer>): { yearly: number; signing: number; fee: number; agentFee: number } {
  const commission = mandateOf(state, o.playerId)?.commission ?? 0;
  const paid = commission > 0;
  return {
    yearly: o.kind === 'loan' ? 0 : Math.round(o.salary * commission),
    signing: Math.round((o.signingBonus ?? 0) * commission),
    fee: paid ? Math.round(o.fee * AGENT.transferFeeShare) : 0,
    agentFee: paid ? Math.round(o.agentFee ?? 0) : 0,
  };
}

/** Moves the player on loan until the end of the season. */
function startLoan(state: GameState, p: Player, toTeamId: number): void {
  const from = p.teamId!;
  invalidateRoster(state);
  p.loan = { fromTeamId: from, untilSeason: state.meta.season, ...(p.squad === 'youth' ? { youth: true } : {}) };
  p.teamId = toTeamId;
  p.squad = 'senior';
  p.transferListed = false;
  p.yellowAccum = 0;
  dropFromTactics(state, from, p.id);
  logMove(state, p, { season: state.meta.season, fromTeamId: from, toTeamId, fee: 0, loan: 'start' });
  state.news.push({ season: state.meta.season, kind: 'transfer', text: `${fullName(p)} va in prestito da ${state.teams[from].name} a ${state.teams[toTeamId].name}`, teamIds: [from, toTeamId], playerIds: [p.id] });
}

/** The client signs. `declared`: a double mandate (see federation.ts) is declared to him and to the federation. */
export function signOffer(state: GameState, offerId: number, declared = false): Outcome {
  const a = state.agent;
  const o = pendingById(state, offerId);
  if (!o) return { ok: false, reason: 'L’offerta non è più valida.' };
  const p = state.players[o.playerId];
  const m = mandateOf(state, o.playerId);
  if (!p || !m) return { ok: false, reason: 'Non è più un tuo assistito.' };
  const team = state.teams[o.clubId];
  const { opinion } = clientOpinion(state, p, o);
  if (opinion === 'contrario') return { ok: false, reason: `${fullName(p)} non vuole firmare a queste condizioni.` };
  const own = o.kind === 'renewal' || o.kind === 'firstPro';
  const seller = p.teamId;
  if (o.kind === 'loan') {
    if (!isWindowOpen(state)) return { ok: false, reason: 'Il mercato è chiuso.' };
    if (!canBeLent(state, p)) return { ok: false, reason: 'Il suo club ha cambiato idea: non lo presta più.' };
    const check = canAfford(state, team.id, 0, p.contract.salary, 0, state.meta.phase === 'offseason' ? 2 : 0);
    if (!check.ok) {
      o.status = 'withdrawn';
      return { ok: false, reason: `${team.name} si tira indietro: ${check.reason.toLowerCase()}` };
    }
    startLoan(state, p, team.id);
    replenishSquad(state, seller);
  } else if (own) {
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
  if (o.kind !== 'loan') {
    if (o.clause > 0) p.contract.clause = o.clause;
    else delete p.contract.clause;
    if (o.squadRole !== o.naturalRole) p.contract.role = o.squadRole;
    else delete p.contract.role;
  }
  const double = isDoubleMandate(state, o);
  const crowded = own ? [] : sameRoleClients(state, p, team.id);
  o.status = 'signed';
  for (const x of a.offers) if (x.playerId === p.id && x.status === 'pending') x.status = 'withdrawn';
  a.searches = a.searches.filter((id) => id !== p.id);
  a.loanSearches = a.loanSearches.filter((id) => id !== p.id);
  a.signed++;
  practise(state, 'negotiation', SKILLS.practice.sign);
  practise(state, 'legal', SKILLS.practice.sign / 2);
  const left = m.teamId;
  if (!own) delete p.favoured;
  rememberCoachOf(state, team.id, own ? CONTACTS.memory.renewed : CONTACTS.memory.signed, own ? `${p.lastName} ha rinnovato.` : `Gli hai portato ${p.lastName}.`);
  if (!own && o.kind !== 'loan' && left !== null && left !== team.id) rememberCoachOf(state, left, CONTACTS.memory.takenAway, `Gli hai portato via ${p.lastName}.`);
  m.teamId = p.teamId;
  changeTrust(m, AGENT.trust.signed);
  if (opinion !== 'perplesso') changeMorale(m, PEOPLE.morale.signed);
  remember(state, team.id, DIRECTORS.memory.signed, `Affare concluso per ${p.lastName}.`);
  const income = offerIncome(state, o);
  if (o.kind !== 'loan') {
    // The new contract replaces the previous one: so do its commissions.
    a.deals = a.deals.filter((d) => d.playerId !== p.id);
    a.sellOns = a.sellOns.filter((x) => !(x.playerId === p.id && x.clubId === team.id));
    if (o.sellOn > 0) a.sellOns.push({ playerId: p.id, clubId: team.id, share: o.sellOn });
    // One instalment per season of the contract: the first is paid now.
    if (income.yearly > 0) a.deals.push({ id: a.nextId++, playerId: p.id, clubId: team.id, season: state.meta.season, salary: o.salary, commission: m.commission, bonus: o.bonus, expiresSeason: p.contract.expiresSeason, paidSeason: p.contract.expiresSeason - o.years + 1 });
    team.finances.cash -= o.signingBonus;
  }
  book(state, 'commission', income.yearly, `Commissione sul contratto di ${fullName(p)} (${team.name})`, p.id);
  book(state, 'commission', income.signing, `Commissione sul premio alla firma di ${fullName(p)}`, p.id);
  // Paid by the club on top of everything else.
  team.finances.cash -= income.fee + income.agentFee;
  book(state, 'transferFee', income.fee, `Quota sul trasferimento di ${fullName(p)} a ${team.name}`, p.id);
  book(state, 'agentFee', income.agentFee, `Compenso da ${team.name} per ${fullName(p)}`, p.id);
  let extra = '';
  if (m.nearHome && !own && isMinor(state, p) && !isHomeClub(state, p, team.id)) {
    delete m.nearHome;
    changeTrust(m, MANDATES.nearHome.brokenTrust);
    changeMorale(m, MANDATES.nearHome.brokenMorale);
    extra += ' La famiglia è furiosa: avevi promesso di non portarlo lontano da casa.';
  }
  const greedy = o.kind === 'loan' ? 0 : (income.agentFee / o.salary - TALKS.feeSuspicionFrom) * 100;
  if (double && declared) changeTrust(m, FEDERATION.conflict.declaredTrust);
  else if (greedy > 0 && Rng.fromSeed(`${state.meta.seed}:compenso:${o.id}`).chance(Math.min(0.9, greedy * TALKS.feeSuspicionPerPoint))) {
    changeTrust(m, TALKS.feeSuspicionTrust);
    extra += ` Ma ha saputo quanto ti ha pagato il club, e non gli è piaciuto.`;
  }
  if (double && !declared) {
    const C = FEDERATION.conflict;
    if (Rng.fromSeed(`${state.meta.seed}:conflitto:${o.id}`).chance(Math.max(0.05, C.found + skillOf(a, 'legal') * C.perLegal))) extra += ` ${sanction(state, C.points, `Per ${fullName(p)} ti sei fatto pagare dal club e dal giocatore senza dichiararlo.`)}`;
  }
  for (const x of crowded) {
    const other = mandateOf(state, x.id)!;
    changeTrust(other, FEDERATION.sameRole.trust);
    changeMorale(other, FEDERATION.sameRole.morale);
    extra += ` ${fullName(x)}, che gioca nello stesso ruolo, non l’ha presa bene.`;
  }
  const G = AGENT.reputationGain;
  const factor = Math.max(G.minFactor, Math.min(G.maxFactor, (team.reputation + G.reach - a.reputation) / G.reach)) * (o.kind === 'loan' ? G.loanFactor : 1);
  gainReputation(state, (G.base + G.perClubPoint * team.reputation) * factor, teamCountryOf(team));
  const earned = income.yearly + income.signing + income.fee + income.agentFee;
  const what = o.kind === 'loan' ? `va in prestito a ${team.name}` : `firma con ${team.name} fino a giugno ${p.contract.expiresSeason + 1}`;
  return { ok: true, message: `${fullName(p)} ${what}.${earned > 0 ? ` Incassi ${euro(earned)}.` : ''}${extra}` };
}

/** Sponsors of the clients: offers, negotiation, yearly instalments, clauses. MUTATES the state. */

import { AGENT, SKILLS, SPONSORS } from '../config';
import { playerSeasonTotals } from '../league/stats';
import { Rng } from '../rng';
import type { GameState, Mandate, Player, ClientSponsor, SponsorKind, SponsorOffer } from '../types';
import { book, changeTrust, levelIndex, mandateOf, practise, sendMessage, skillOf, spendDays } from './agent';
import { suspensionObstacle } from './federation';
import { changeMorale } from './people';
import { isMinor, type Outcome } from './recruit';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
const euro = (x: number) => `${Math.round(x).toLocaleString('it-IT')} €`;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function sponsorsOf(state: Pick<GameState, 'agent'>, playerId: number): ClientSponsor[] {
  return state.agent.sponsors.filter((s) => s.playerId === playerId);
}

/** Average yearly value of a sponsorship at a given fame. */
export function sponsorValue(fame: number, kind: SponsorKind = 'commerciale'): number {
  return SPONSORS.base * Math.exp(SPONSORS.growth * fame) * SPONSORS.kind[kind];
}

/** Kinds of sponsor a player still has room for. */
function openKinds(state: GameState, playerId: number): SponsorKind[] {
  const all = [...sponsorsOf(state, playerId), ...state.agent.sponsorOffers.filter((o) => o.playerId === playerId)];
  return (Object.keys(SPONSORS.max) as SponsorKind[]).filter((k) => all.filter((s) => s.kind === k).length < SPONSORS.max[k]);
}

export function sponsorObstacle(state: GameState, p: Player): string | null {
  const S = SPONSORS;
  const m = mandateOf(state, p.id);
  if (!m) return 'Non è un tuo assistito.';
  if (isMinor(state, p)) return 'È minorenne: niente sponsor fino ai 18 anni.';
  const suspended = suspensionObstacle(state);
  if (suspended) return suspended;
  if (state.agent.sponsorSearches.includes(p.id)) return 'Stai già cercando: le risposte arrivano la prossima settimana.';
  if (m.fame < S.minFame) return 'È ancora troppo poco conosciuto.';
  if (m.conduct < S.minConduct) return 'La sua condotta allontana gli sponsor.';
  if (openKinds(state, p.id).length === 0) return 'Ha già tutti gli sponsor che può avere.';
  const wait = m.sponsorWeek === undefined ? 0 : m.sponsorWeek + S.search.cooldownWeeks - absoluteWeek(state);
  if (wait > 0) return `Le aziende hanno già risposto: riprova tra ${wait} ${wait === 1 ? 'settimana' : 'settimane'}.`;
  if (state.agent.time < S.search.days) return 'Non hai più tempo questa settimana.';
  return null;
}

export function searchSponsors(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = sponsorObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  spendDays(state, SPONSORS.search.days);
  practise(state, 'marketing', SKILLS.practice.sponsor);
  mandateOf(state, playerId)!.sponsorWeek = absoluteWeek(state);
  state.agent.sponsorSearches.push(playerId);
  return { ok: true, message: `Hai presentato ${fullName(p)} alle aziende: risponderanno la prossima settimana.` };
}

function makeSponsorOffer(state: GameState, p: Player, m: Mandate, rng: Rng): boolean {
  const kinds = openKinds(state, p.id);
  if (kinds.length === 0) return false;
  const S = SPONSORS;
  const kind = rng.pick(kinds);
  const level = levelIndex(state.agent);
  const tier = [...S.tiers].reverse().find((t) => m.fame >= t.fame && level >= t.level)!;
  // Big brands do not answer a small agent: the value stops where the next tier begins.
  const next = S.tiers[S.tiers.indexOf(tier) + 1];
  const taken = new Set([...sponsorsOf(state, p.id), ...state.agent.sponsorOffers.filter((o) => o.playerId === p.id)].map((s) => s.brand));
  const brands = tier.brands[kind].filter((b) => !taken.has(b));
  if (brands.length === 0) return false;
  const yearly = sponsorValue(next ? Math.min(m.fame, next.fame) : m.fame, kind) * (1 - S.spread + rng.next() * 2 * S.spread);
  const offer: SponsorOffer = {
    id: state.agent.nextId++,
    playerId: p.id,
    brand: rng.pick(brands),
    kind,
    yearly: Math.max(50, Math.round(yearly / 10) * 10),
    years: rng.int(...S.years),
    expiresWeek: absoluteWeek(state) + S.lifetimeWeeks,
  };
  state.agent.sponsorOffers.push(offer);
  sendMessage(state, { kind: 'offer', title: `${offer.brand} vuole ${fullName(p)}`, text: `Offre ${euro(offer.yearly)} l’anno come sponsor ${kind}. Trovi la proposta in Sponsor.`, playerId: p.id });
  return true;
}

/** Every week: answers, spontaneous interest, expired offers, conduct clauses. */
export function sponsorsWeek(state: GameState, rng: Rng): void {
  const a = state.agent;
  const S = SPONSORS;
  const now = absoluteWeek(state);
  a.sponsorOffers = a.sponsorOffers.filter((o) => o.expiresWeek > now && mandateOf(state, o.playerId));
  const searched = new Set(a.sponsorSearches);
  a.sponsorSearches = [];
  for (const m of a.mandates) {
    const p = state.players[m.playerId];
    if (!p || p.retired || isMinor(state, p)) continue;
    if (searched.has(p.id)) {
      const chance = clamp(S.search.base + (skillOf(a, 'marketing') - AGENT.baseSkill) * S.search.perMarketing + m.fame * S.search.perFame, 0.1, 0.95);
      const found = [chance, chance / 2].filter((c) => rng.chance(c) && makeSponsorOffer(state, p, m, rng)).length;
      if (found === 0) sendMessage(state, { kind: 'client', title: `Nessuno sponsor per ${fullName(p)}`, text: 'Le aziende non sono interessate per ora. Più popolarità e più marketing aiutano.', playerId: p.id });
    } else if (m.fame >= S.minFame && m.conduct >= S.minConduct && rng.chance(m.fame * S.spontaneous)) makeSponsorOffer(state, p, m, rng);
    if (m.conduct < S.conductClause) {
      const lost = sponsorsOf(state, p.id);
      if (lost.length === 0) continue;
      a.sponsors = a.sponsors.filter((s) => s.playerId !== p.id);
      changeTrust(m, S.brokenTrust);
      sendMessage(state, { kind: 'client', title: `Gli sponsor lasciano ${fullName(p)}`, text: `La sua condotta ha violato la clausola: ${lost.map((s) => s.brand).join(', ')} ${lost.length === 1 ? 'chiude' : 'chiudono'} il contratto.`, playerId: p.id });
    }
  }
}

function offerById(state: GameState, id: number): SponsorOffer | undefined {
  return state.agent.sponsorOffers.find((o) => o.id === id && o.expiresWeek > absoluteWeek(state) && mandateOf(state, o.playerId));
}

export function raiseChance(state: Pick<GameState, 'agent'>): number {
  const a = state.agent;
  return clamp(SPONSORS.raise.base + ((skillOf(a, 'marketing') + skillOf(a, 'negotiation')) / 2 - AGENT.baseSkill) * SPONSORS.raise.perSkill, 0.1, 0.9);
}

/** Asks the brand for more money: only once. */
export function raiseSponsor(state: GameState, offerId: number): Outcome {
  const o = offerById(state, offerId);
  if (!o) return { ok: false, reason: 'La proposta non è più valida.' };
  if (o.asked) return { ok: false, reason: 'Hai già chiesto di più.' };
  const R = SPONSORS.raise;
  const rng = Rng.fromSeed(`${state.meta.seed}:sponsor:${o.id}`);
  o.asked = true;
  practise(state, 'marketing', SKILLS.practice.sponsor / 2);
  if (rng.chance(raiseChance(state))) {
    o.yearly = Math.round((o.yearly * R.factor) / 10) * 10;
    return { ok: true, message: `${o.brand} sale a ${euro(o.yearly)} l’anno.` };
  }
  if (rng.chance(R.leaves)) {
    state.agent.sponsorOffers = state.agent.sponsorOffers.filter((x) => x !== o);
    return { ok: false, reason: `${o.brand} si ritira e cerca un altro testimonial.` };
  }
  return { ok: false, reason: `${o.brand} non aumenta la cifra, ma l’offerta resta valida.` };
}

export function refuseSponsor(state: GameState, offerId: number): Outcome {
  state.agent.sponsorOffers = state.agent.sponsorOffers.filter((o) => o.id !== offerId);
  return { ok: true, message: 'Proposta rifiutata.' };
}

export function signSponsor(state: GameState, offerId: number, share: number): Outcome {
  const S = SPONSORS;
  const a = state.agent;
  const o = offerById(state, offerId);
  if (!o) return { ok: false, reason: 'La proposta non è più valida.' };
  if (!S.shares.includes(share)) return { ok: false, reason: 'Quota non valida.' };
  const p = state.players[o.playerId];
  const m = mandateOf(state, o.playerId)!;
  a.sponsorOffers = a.sponsorOffers.filter((x) => x !== o);
  a.sponsors.push({ id: o.id, playerId: o.playerId, brand: o.brand, kind: o.kind, yearly: o.yearly, share, expiresSeason: state.meta.season + o.years - 1 });
  a.sponsored++;
  practise(state, 'marketing', SKILLS.practice.sponsor);
  changeTrust(m, S.signedTrust + Math.max(0, share - S.share) * 100 * S.trustPerPoint);
  changeMorale(m, S.signedMorale);
  book(state, 'sponsor', o.yearly * share, `Quota sullo sponsor ${o.brand} di ${fullName(p)}`, p.id);
  return { ok: true, message: `${fullName(p)} firma con ${o.brand}: incassi ${euro(o.yearly * share)}.` };
}

/** July: expired deals end, the others pay (half if the player hardly played). */
export function sponsorsNewSeason(state: GameState): void {
  const a = state.agent;
  const season = state.meta.season;
  const over = a.sponsors.filter((s) => s.expiresSeason < season);
  a.sponsors = a.sponsors.filter((s) => s.expiresSeason >= season && mandateOf(state, s.playerId));
  let total = 0;
  for (const s of a.sponsors) {
    const p = state.players[s.playerId];
    const played = playerSeasonTotals(p, season - 1).appearances >= SPONSORS.minAppearances;
    const amount = Math.round(s.yearly * s.share * (played ? 1 : 0.5));
    total += amount;
    book(state, 'sponsor', amount, `Rata dello sponsor ${s.brand} di ${fullName(p)}${played ? '' : ' (dimezzata: poche presenze)'}`, p.id);
  }
  if (total > 0) sendMessage(state, { kind: 'money', title: 'Rate degli sponsor', text: `Hai incassato ${euro(total)} dagli sponsor dei tuoi assistiti.` });
  const ended = over.filter((s) => mandateOf(state, s.playerId));
  if (ended.length > 0) sendMessage(state, { kind: 'info', title: 'Sponsor scaduti', text: `${ended.map((s) => `${s.brand} (${state.players[s.playerId].lastName})`).join(', ')}: puoi cercarne di nuovi.` });
}

/** What happens to the agency every week and at the turn of the season. MUTATES the state. */

import { AGENT, CALENDAR, MANDATES, PEOPLE, TALKS } from '../config';
import { nextDay, playDay } from '../league/round';
import { isWindowOpen } from '../market/window';
import { Rng } from '../rng';
import { advanceMarketDay, finishSeason, startSeason } from '../season/offseason';
import type { GameState, Player } from '../types';
import { checkBankruptcy, payWeek, staffWeek, yearlyDuties } from './agency';
import { book, changeTrust, clientsOf, mandateOf, recordCash, sendMessage, skillOf } from './agent';
import { contactsWeek } from './contacts';
import { changeDirectors, fadeRelations } from './directors';
import { clubWantsToKeep, gatherLoans, gatherOffers, makeOffer, pendingOffers, renewalKind, silenceReason } from './offers';
import { checkGoals, setSeasonGoals } from './goals';
import { changeMorale, peopleWeek } from './people';
import { talksWeek } from './approach';
import { endMandate, formatShare, isMinor, refusalsWeek } from './recruit';
import { forgivePoints } from './federation';
import { mediaWeek } from './media';
import { moveToRival, rivalsNewSeason, rivalsWeek } from './rivals';
import { sponsorsNewSeason, sponsorsWeek } from './sponsors';
import { forgetOldNotes, scoutingWeek, watchedMatches } from './scouting';
import { weeklyRaise } from './talks';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

/** Weekly life of the agency, after the week's matches and market. */
export function agentWeek(state: GameState): void {
  const a = state.agent;
  const now = absoluteWeek(state);
  const rng = Rng.fromSeed(`${state.meta.seed}:agenzia:${now}`);
  a.done = {};
  payWeek(state);
  scoutingWeek(state, Rng.fromSeed(`${state.meta.seed}:osservazioni:${now}`));
  staffWeek(state, Rng.fromSeed(`${state.meta.seed}:collaboratori:${now}`));

  // 1. Offers that expired or can no longer be signed.
  for (const o of pendingOffers(state)) {
    const p = state.players[o.playerId];
    const own = o.kind === 'renewal' || o.kind === 'firstPro';
    const stale = !p || p.retired || (own ? p.teamId !== o.clubId : o.kind === 'free' ? p.teamId !== null : p.teamId === null || !!p.loan || !isWindowOpen(state));
    if (!stale && o.expiresWeek > now) continue;
    o.status = 'expired';
    if (p && !p.retired) sendMessage(state, { kind: 'offer', title: `Offerta scaduta: ${fullName(p)}`, text: `${state.teams[o.clubId].name} non aspetta più una risposta.`, playerId: p.id, teamId: o.clubId });
  }

  // 2. What the clients think of the week; the directors slowly forget.
  peopleWeek(state, rng);
  mediaWeek(state, Rng.fromSeed(`${state.meta.seed}:media:${now}`));
  sponsorsWeek(state, Rng.fromSeed(`${state.meta.seed}:sponsor-settimana:${now}`));
  rivalsWeek(state, Rng.fromSeed(`${state.meta.seed}:rivali-settimana:${now}`));
  fadeRelations(state);
  contactsWeek(state);
  sellOnPayments(state);

  // 3. Clients: retirements, clubs left, trust.
  for (const m of [...a.mandates]) {
    const p = state.players[m.playerId];
    if (!p || p.retired) {
      if (p) sendMessage(state, { kind: 'client', title: `${fullName(p)} si ritira`, text: 'Il suo mandato si chiude con la sua carriera.', playerId: p.id });
      endMandate(state, m.playerId);
      continue;
    }
    if (p.teamId !== m.teamId) {
      if (p.teamId === null) {
        changeTrust(m, AGENT.trust.contractLapsed);
        sendMessage(state, { kind: 'client', title: `${fullName(p)} è senza squadra`, text: 'Il contratto è finito e il club non lo ha tenuto. Proponilo ad altri club: anche a mercato chiuso può firmare.', playerId: p.id });
      }
      m.teamId = p.teamId;
    }
    if (p.teamId === null) changeTrust(m, AGENT.trust.weekWithoutClub);
    if (m.trust < AGENT.trust.revokeBelow) {
      sendMessage(state, { kind: 'mandate', title: `${fullName(p)} revoca il mandato`, text: 'Non ha più fiducia in te e si affida ad altri.', playerId: p.id });
      endMandate(state, p.id);
      moveToRival(state, p, rng);
      a.refusals[p.id] = now + AGENT.approach.cooldownWeeks * 2;
    } else if (m.trust < PEOPLE.warnTrust && !m.warned) {
      m.warned = true;
      sendMessage(state, { kind: 'client', title: `${fullName(p)} sta perdendo fiducia`, text: `Se continua così revocherà il mandato. Mantieni le promesse, rispondi ai suoi problemi o trovagli una sistemazione migliore.`, playerId: p.id });
    } else if (m.trust > PEOPLE.warnTrust + 10) delete m.warned;
  }

  // 4. Answers of the clubs, spontaneous interest and renewals.
  const O = AGENT.offers;
  const searched = new Set(a.searches);
  const loans = new Set(a.loanSearches);
  const buzz = new Set(a.buzz);
  a.searches = [];
  a.loanSearches = [];
  a.buzz = [];
  for (const p of clientsOf(state)) {
    const raised = weeklyRaise(state, p.id, rng);
    if (raised) sendMessage(state, { kind: 'offer', title: `${state.teams[raised.clubId].name} rilancia per ${fullName(p)}`, text: `Sa di avere concorrenza: ora offre ${raised.salary.toLocaleString('it-IT')} € l’anno.`, playerId: p.id, teamId: raised.clubId, offerId: raised.id });
    if (loans.has(p.id) && gatherLoans(state, p, Math.round(O.searchBase + skillOf(a, 'network') * O.searchPerNetwork), rng) === 0) {
      sendMessage(state, { kind: 'client', title: `Nessun prestito per ${fullName(p)}`, text: 'Nessun club può dargli più spazio di quello che ha ora, o permettersi il suo stipendio.', playerId: p.id });
    }
    if (searched.has(p.id) || buzz.has(p.id)) {
      const wanted = (searched.has(p.id) ? O.searchBase + skillOf(a, 'network') * O.searchPerNetwork : 0) + (buzz.has(p.id) ? PEOPLE.rumour.extraClubs : 0);
      const count = Math.floor(wanted) + (rng.chance(wanted % 1) ? 1 : 0);
      if (gatherOffers(state, p, count, rng) === 0) {
        sendMessage(state, { kind: 'client', title: `Nessuna offerta per ${fullName(p)}`, text: silenceReason(state, p), playerId: p.id });
      }
    } else if (pendingOffers(state, p.id).length === 0 && rng.chance(O.spontaneous)) gatherOffers(state, p, 1, rng);
    const kind = renewalKind(state, p);
    if (!kind || a.offers.some((o) => o.playerId === p.id && o.clubId === p.teamId && now - o.week < AGENT.approach.cooldownWeeks)) continue;
    const time = kind === 'firstPro' || state.meta.week >= O.renewalFromWeek;
    if (time && rng.chance(kind === 'firstPro' ? 0.5 : O.renewalChance) && clubWantsToKeep(state, p)) makeOffer(state, p, p.teamId!, kind, 0, rng);
  }

  // 5. Housekeeping.
  a.offers = a.offers.filter((o) => o.status === 'pending' || now - o.week <= CALENDAR.weeksPerYear);
  talksWeek(state);
  refusalsWeek(state);
  if (a.goals.length === 0) setSeasonGoals(state);
  checkGoals(state);
  checkBankruptcy(state);
  recordCash(state);
}

/** A club that sold a player pays the share agreed with the agent (also if he is no longer a client). */
function sellOnPayments(state: GameState): void {
  const a = state.agent;
  a.sellOns = a.sellOns.filter((x) => {
    const p = state.players[x.playerId];
    if (!p || p.retired) return false;
    if ((p.loan ? p.loan.fromTeamId : p.teamId) === x.clubId) return true;
    const move = [...(p.moves ?? [])].reverse().find((m) => m.fromTeamId === x.clubId && !m.loan);
    const amount = Math.round((move?.fee ?? 0) * x.share);
    if (amount > 0) {
      state.teams[x.clubId].finances.cash -= amount;
      book(state, 'transferFee', amount, `Quota sulla rivendita di ${fullName(p)} (${state.teams[x.clubId].name})`, p.id);
      sendMessage(state, { kind: 'money', title: `Quota sulla rivendita di ${fullName(p)}`, text: `${state.teams[x.clubId].name} lo ha venduto e ti deve ${amount.toLocaleString('it-IT')} €.`, playerId: p.id });
    }
    return false;
  });
}

/** Bonuses for the appearances of the season just ended, and the agent's share. */
function appearanceBonuses(state: GameState, season: number): void {
  for (const d of state.agent.deals) {
    const p = state.players[d.playerId];
    const m = mandateOf(state, d.playerId);
    if (!d.bonus || !p || !m || d.expiresSeason < season) continue;
    const games = p.stats.filter((s) => s.season === season && s.teamId === d.clubId).reduce((n, s) => n + s.appearances, 0);
    if (games < TALKS.bonusAppearances) continue;
    state.teams[d.clubId].finances.cash -= d.bonus;
    changeMorale(m, 4);
    book(state, 'commission', Math.round(d.bonus * d.commission), `Commissione sul bonus presenze di ${fullName(p)}`, p.id);
  }
}

/** Minors who are now adults: the commission agreed with the family starts, and the mandate goes on. */
function comingOfAge(state: GameState): void {
  const season = state.meta.season;
  for (const m of state.agent.mandates) {
    const p = state.players[m.playerId];
    if (!p || p.retired || isMinor(state, p)) continue;
    delete m.nearHome;
    if (m.adultCommission === undefined) continue;
    const agreed = m.adultCommission;
    delete m.adultCommission;
    if (m.trust < MANDATES.adult.keepTrust && m.expiresSeason < season) continue;
    m.commission = agreed;
    m.expiresSeason = Math.max(m.expiresSeason, season);
    sendMessage(state, { kind: 'mandate', title: `${fullName(p)} è maggiorenne`, text: `Come d’accordo con la famiglia, resta con te con una commissione del ${formatShare(agreed)} fino a giugno ${m.expiresSeason + 1}.`, playerId: p.id });
  }
}

/** Clients with a way out who do not trust the agent enough leave before the end of the mandate. */
function exitClauses(state: GameState): void {
  for (const m of state.agent.mandates.filter((x) => x.exit && x.expiresSeason >= state.meta.season && x.trust < MANDATES.exit.keepTrust)) {
    const p = state.players[m.playerId];
    if (!p || p.retired) continue;
    sendMessage(state, { kind: 'mandate', title: `${fullName(p)} usa la clausola di uscita`, text: 'Non si fidava abbastanza di te e ha chiuso il mandato in anticipo.', playerId: p.id });
    endMandate(state, p.id);
  }
}

/**
 * First week of a new season: yearly commissions of the contracts still
 * running, expired mandates, old accounts dropped.
 */
export function agentNewSeason(state: GameState): void {
  const a = state.agent;
  const season = state.meta.season;
  appearanceBonuses(state, season - 1);
  const known = changeDirectors(state, Rng.fromSeed(`${state.meta.seed}:direttori:${season}`));
  if (known.length > 0) sendMessage(state, { kind: 'info', title: known.length === 1 ? 'Un nuovo direttore sportivo' : 'Nuovi direttori sportivi', text: `${known.map((id) => state.teams[id].name).join(', ')}: chi è arrivato non ti conosce, si riparte da zero.` });
  a.deals = a.deals.filter((d) => {
    const p = state.players[d.playerId];
    if (!p || p.retired || d.expiresSeason < season) return false;
    return (p.loan ? p.loan.fromTeamId : p.teamId) === d.clubId;
  });
  comingOfAge(state);
  exitClauses(state);
  // Mandates end before the new instalments are due.
  for (const m of a.mandates.filter((x) => x.expiresSeason < season)) {
    const p = state.players[m.playerId];
    if (p && !p.retired) sendMessage(state, { kind: 'mandate', title: `Mandato scaduto: ${fullName(p)}`, text: 'Non è stato rinnovato in tempo: non è più un tuo assistito.', playerId: p.id });
    endMandate(state, m.playerId);
  }
  let total = 0;
  for (const d of a.deals) {
    if (d.paidSeason >= season || !mandateOf(state, d.playerId)) continue;
    d.paidSeason = season;
    const amount = Math.round(d.salary * d.commission);
    total += amount;
    book(state, 'commission', amount, `Rata annuale sul contratto di ${fullName(state.players[d.playerId])}`, d.playerId);
  }
  if (total > 0) sendMessage(state, { kind: 'money', title: 'Commissioni della nuova stagione', text: `I club hanno pagato le rate annuali dei contratti in corso: ${total.toLocaleString('it-IT')} €.` });
  const ending = a.mandates.filter((m) => m.expiresSeason === season).length;
  if (ending > 0) sendMessage(state, { kind: 'mandate', title: `${ending} ${ending === 1 ? 'mandato' : 'mandati'} in scadenza a giugno`, text: 'Rinnovali durante la stagione dalla pagina dei tuoi assistiti, altrimenti li perderai.' });
  sponsorsNewSeason(state);
  rivalsNewSeason(state);
  forgivePoints(state);
  yearlyDuties(state);
  forgetOldNotes(state);
  setSeasonGoals(state);
  a.ledger = a.ledger.filter((e) => e.season >= season - 1);
}

export interface WeekReport {
  season: number;
  week: number;
  /** The season has just ended: its review is ready. */
  seasonEnded: boolean;
  /** New messages received this week. */
  messages: number;
}

/**
 * The game moves forward one week: a week of the summer market, or a
 * matchday with its midweek games. After the last matchday the season is
 * closed and the first summer week of the next one begins.
 */
export function advanceWeek(state: GameState): WeekReport {
  // After a bankruptcy time stops.
  if (state.agent.over) return { season: state.meta.season, week: state.meta.week, seasonEnded: false, messages: 0 };
  const firstNew = state.agent.nextId;
  let seasonEnded = false;
  if (state.meta.phase === 'offseason') {
    if (state.meta.week < CALENDAR.summerWeeks) advanceMarketDay(state);
    else startSeason(state);
    state.meta.week++;
  } else {
    // Week summerWeeks + N hosts matchday N and the midweek games after it.
    const matchday = state.meta.week - CALENDAR.summerWeeks;
    for (let d = nextDay(state); d !== null && Math.floor(d) <= matchday; d = nextDay(state)) {
      playDay(state);
      watchedMatches(state);
    }
    // Postponed or cancelled: nothing seen.
    state.agent.watching = [];
    if (state.meta.week < CALENDAR.weeksPerYear) state.meta.week++;
    else {
      finishSeason(state);
      state.meta.week = 1;
      seasonEnded = true;
      agentNewSeason(state);
    }
  }
  agentWeek(state);
  return { season: state.meta.season, week: state.meta.week, seasonEnded, messages: state.agent.messages.filter((m) => m.id >= firstNew).length };
}

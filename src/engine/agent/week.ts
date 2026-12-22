/** What happens to the agency every week and at the turn of the season. MUTATES the state. */

import { AGENT, CALENDAR } from '../config';
import { nextDay, playDay } from '../league/round';
import { isWindowOpen } from '../market/window';
import { Rng } from '../rng';
import { advanceMarketDay, finishSeason, startSeason } from '../season/offseason';
import type { GameState, Player } from '../types';
import { book, changeTrust, clientsOf, mandateOf, recordCash, sendMessage } from './agent';
import { clubWantsToKeep, gatherOffers, makeOffer, pendingOffers, renewalKind, silenceReason } from './offers';
import { endMandate } from './recruit';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

/** Weekly life of the agency, after the week's matches and market. */
export function agentWeek(state: GameState): void {
  const a = state.agent;
  const now = absoluteWeek(state);
  const rng = Rng.fromSeed(`${state.meta.seed}:agenzia:${now}`);
  a.time = AGENT.daysPerWeek;
  book(state, 'living', -AGENT.livingPerWeek, 'Spese quotidiane');

  // 1. Offers that expired or can no longer be signed.
  for (const o of pendingOffers(state)) {
    const p = state.players[o.playerId];
    const own = o.kind === 'renewal' || o.kind === 'firstPro';
    const stale = !p || p.retired || (own ? p.teamId !== o.clubId : o.kind === 'free' ? p.teamId !== null : p.teamId === null || !isWindowOpen(state));
    if (!stale && o.expiresWeek > now) continue;
    o.status = 'expired';
    if (p && !p.retired) sendMessage(state, { kind: 'offer', title: `Offerta scaduta: ${fullName(p)}`, text: `${state.teams[o.clubId].name} non aspetta più una risposta.`, playerId: p.id, teamId: o.clubId });
  }

  // 2. Clients: retirements, clubs left, trust.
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
      a.refusals[p.id] = now + AGENT.approach.cooldownWeeks * 2;
    }
  }

  // 3. Answers of the clubs, spontaneous interest and renewals.
  const O = AGENT.offers;
  const searched = new Set(a.searches);
  a.searches = [];
  for (const p of clientsOf(state)) {
    if (searched.has(p.id)) {
      const wanted = O.searchBase + a.skills.network * O.searchPerNetwork;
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

  // 4. Housekeeping.
  a.offers = a.offers.filter((o) => o.status === 'pending' || now - o.week <= CALENDAR.weeksPerYear);
  for (const id of Object.keys(a.refusals)) if (a.refusals[Number(id)] <= now) delete a.refusals[Number(id)];
  recordCash(state);
}

/**
 * First week of a new season: yearly commissions of the contracts still
 * running, expired mandates, old accounts dropped.
 */
export function agentNewSeason(state: GameState): void {
  const a = state.agent;
  const season = state.meta.season;
  a.deals = a.deals.filter((d) => {
    const p = state.players[d.playerId];
    if (!p || p.retired || d.expiresSeason < season) return false;
    return (p.loan ? p.loan.fromTeamId : p.teamId) === d.clubId;
  });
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
  const firstNew = state.agent.nextId;
  let seasonEnded = false;
  if (state.meta.phase === 'offseason') {
    if (state.meta.week < CALENDAR.summerWeeks) advanceMarketDay(state);
    else startSeason(state);
    state.meta.week++;
  } else {
    // Week summerWeeks + N hosts matchday N and the midweek games after it.
    const matchday = state.meta.week - CALENDAR.summerWeeks;
    for (let d = nextDay(state); d !== null && Math.floor(d) <= matchday; d = nextDay(state)) playDay(state);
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

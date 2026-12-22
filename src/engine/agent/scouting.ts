/** Watching players: matches, visits, youth tournaments, scouts. MUTATES the state. */

import { AGENT, CALENDAR, SCOUTING, SKILLS } from '../config';
import { nextDay } from '../league/round';
import { ageOf, playerOvr } from '../ratings';
import { Rng } from '../rng';
import type { Fixture, GameState, Player } from '../types';
import { book, isClient, practise, sendMessage, spendDays, teamCountryOf, worksIn } from './agent';
import { isWithinReach, playerCountry, tripCost, type Outcome } from './recruit';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

/** Observations that still count: memory fades with the years. */
export function knowledgeOf(state: Pick<GameState, 'agent' | 'meta'>, playerId: number): number {
  const k = state.agent.seen[playerId];
  if (!k) return 0;
  return k.n * SCOUTING.yearlyMemory ** Math.floor((absoluteWeek(state) - k.w) / CALENDAR.weeksPerYear);
}

export function observe(state: GameState, playerId: number, points: number, week = absoluteWeek(state)): void {
  const n = knowledgeOf(state, playerId) + points;
  state.agent.seen[playerId] = { n: Math.round(n * 100) / 100, w: week };
  state.agent.observed++;
}

/** Trip to a country: matches and tournaments. */
export function travelCostTo(state: Pick<GameState, 'agent'>, country: string, base: number = AGENT.travelCost): number {
  return country === state.agent.country ? base : base * AGENT.travelAbroadFactor;
}

// --- One player ---------------------------------------------------------------

export function visitObstacle(state: GameState, p: Player): string | null {
  if (p.retired) return 'Si è ritirato.';
  if (isClient(p)) return 'È un tuo assistito: lo conosci già bene.';
  if (state.agent.seen[p.id]?.w === absoluteWeek(state)) return 'Lo hai già visto questa settimana.';
  if (state.agent.time < SCOUTING.days.visit) return 'Non hai più tempo questa settimana.';
  if (state.agent.cash < tripCost(state, p)) return 'Non hai abbastanza soldi per il viaggio.';
  return null;
}

/** A day following one player: training, people who know him. */
export function visitPlayer(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = visitObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  spendDays(state, SCOUTING.days.visit);
  book(state, 'scouting', -tripCost(state, p), `Viaggio per osservare ${fullName(p)}`, p.id);
  observe(state, p.id, SCOUTING.points.visit);
  practise(state, 'scouting', SKILLS.practice.watch);
  return { ok: true, message: `Hai osservato ${fullName(p)}: ora le stime su di lui sono più precise.` };
}

// --- Matches --------------------------------------------------------------------

/** Matches of the coming week in the countries where the agent works. */
export function matchesToWatch(state: GameState): Fixture[] {
  const day = nextDay(state);
  if (state.meta.phase !== 'regular' || day === null || Math.floor(day) !== state.meta.week - CALENDAR.summerWeeks) return [];
  return state.fixtures.filter((f) => f.season === state.meta.season && f.result === null && f.day === Math.floor(day) && worksIn(state.agent, teamCountryOf(state.teams[f.homeId])));
}

export function matchObstacle(state: GameState, f: Fixture): string | null {
  if (state.agent.watching.includes(f.id)) return 'Ci andrai questa settimana.';
  if (state.agent.time < SCOUTING.days.match) return 'Non hai più tempo questa settimana.';
  if (state.agent.cash < travelCostTo(state, teamCountryOf(state.teams[f.homeId]))) return 'Non hai abbastanza soldi per il viaggio.';
  return null;
}

/** Books a seat: the players are seen when the match is played. */
export function watchMatch(state: GameState, fixtureId: number): Outcome {
  const f = matchesToWatch(state).find((x) => x.id === fixtureId);
  if (!f) return { ok: false, reason: 'La partita non si gioca questa settimana.' };
  const obstacle = matchObstacle(state, f);
  if (obstacle) return { ok: false, reason: obstacle };
  const [home, away] = [state.teams[f.homeId], state.teams[f.awayId]];
  spendDays(state, SCOUTING.days.match);
  book(state, 'scouting', -travelCostTo(state, teamCountryOf(home)), `Viaggio per ${home.name} - ${away.name}`);
  state.agent.watching.push(f.id);
  return { ok: true, message: `Andrai a vedere ${home.name} - ${away.name}.` };
}

// --- Youth tournaments ------------------------------------------------------------

/** Week of the season of the next youth tournament (this week included), or null after the last one. */
export function nextTournament(state: Pick<GameState, 'meta'>): number | null {
  return SCOUTING.tournament.weeks.find((w) => w >= state.meta.week) ?? null;
}

export function tournamentObstacle(state: GameState, country: string): string | null {
  const a = state.agent;
  if (!SCOUTING.tournament.weeks.includes(state.meta.week)) return 'Questa settimana non ci sono tornei giovanili.';
  if (!worksIn(a, country)) return 'Non puoi ancora lavorare in questo paese.';
  if (a.lastTournament === absoluteWeek(state)) return 'Hai già seguito un torneo questa settimana.';
  if (a.time < SCOUTING.days.tournament) return 'Non hai abbastanza giorni questa settimana.';
  if (a.cash < travelCostTo(state, country, SCOUTING.tournament.cost)) return 'Non hai abbastanza soldi.';
  return null;
}

/** Two days at a youth tournament: many promising players seen at once. */
export function attendTournament(state: GameState, country: string): Outcome {
  const obstacle = tournamentObstacle(state, country);
  if (obstacle) return { ok: false, reason: obstacle };
  const T = SCOUTING.tournament;
  const season = state.meta.season;
  const rng = Rng.fromSeed(`${state.meta.seed}:torneo:${absoluteWeek(state)}:${country}`);
  // Better players take part more often, but nothing is certain.
  const pool = Object.values(state.players)
    .filter((p) => !p.retired && p.teamId !== null && !isClient(p) && ageOf(p, season) <= T.maxAge && ageOf(p, season) >= AGENT.minAge - 1 && playerCountry(state, p) === country && (isWithinReach(state, p) || ageOf(p, season) < AGENT.minAge))
    .map((p) => ({ p, v: p.potential + rng.normal(0, 9) }))
    .sort((x, y) => y.v - x.v)
    .slice(0, T.players)
    .map((x) => x.p);
  if (pool.length === 0) return { ok: false, reason: 'Al torneo non partecipa nessun giocatore alla tua portata.' };
  spendDays(state, SCOUTING.days.tournament);
  state.agent.lastTournament = absoluteWeek(state);
  book(state, 'scouting', -travelCostTo(state, country, T.cost), 'Torneo giovanile');
  for (const p of pool) observe(state, p.id, SCOUTING.points.tournament);
  practise(state, 'scouting', SKILLS.practice.tournament);
  sendMessage(state, { kind: 'info', title: 'Torneo giovanile', text: `Hai visto ${pool.length} ragazzi. Ti hanno colpito ${pool.slice(0, 3).map(fullName).join(', ')}. Li trovi in Scouting.` });
  return { ok: true, message: `Hai visto ${pool.length} ragazzi al torneo.` };
}

/** After every day of matches: the agent has seen who started in those he had chosen. */
export function watchedMatches(state: GameState): void {
  const a = state.agent;
  if (a.watching.length > 0) {
    const booked = new Set(a.watching);
    for (const f of state.fixtures) {
      if (!booked.has(f.id) || f.result === null) continue;
      a.watching = a.watching.filter((id) => id !== f.id);
      for (const id of [...state.teams[f.homeId].tactics.lineup, ...state.teams[f.awayId].tactics.lineup]) {
        const p = id === null ? undefined : state.players[id];
        if (p && !isClient(p)) observe(state, p.id, SCOUTING.points.match);
      }
      practise(state, 'scouting', SKILLS.practice.match);
      sendMessage(state, { kind: 'info', title: `Hai visto ${state.teams[f.homeId].name} - ${state.teams[f.awayId].name}`, text: 'Ora conosci meglio chi era in campo: trovi i giocatori in Scouting.' });
    }
  }
}

/** Every week: the work of the scouts (dated to the week that has just ended). */
export function scoutingWeek(state: GameState, rng: Rng): void {
  const a = state.agent;
  const now = absoluteWeek(state);
  for (const s of a.staff) {
    if (s.role !== 'scout') continue;
    const country = s.country ?? a.country;
    const pool = Object.values(state.players).filter(
      (p) => p.agentId == null && playerCountry(state, p) === country && ageOf(p, state.meta.season) <= SCOUTING.scoutMaxAge && isWithinReach(state, p),
    );
    const count = Math.min(pool.length, Math.max(1, Math.round(s.skill * SCOUTING.scoutPerSkill)));
    // A good scout goes where it is worth going.
    const seen = new Set<Player>();
    for (let tries = 0; seen.size < count && tries < count * 20; tries++) {
      const some = Array.from({ length: 1 + Math.round(s.skill / 15) }, () => rng.pick(pool));
      const best = some.reduce((x, y) => (y.potential > x.potential ? y : x));
      seen.add(best);
      if (seen.size < count && rng.chance(0.2)) seen.add(rng.pick(pool));
    }
    for (const p of seen) observe(state, p.id, SCOUTING.points.scout, now - 1);
    if (now % SCOUTING.reportWeeks === 0) {
      const top = pool
        .filter((p) => now - (a.seen[p.id]?.w ?? 0) < SCOUTING.reportWeeks)
        .map((p) => ({ p, v: p.potential + playerOvr(p) * 0.5 + rng.normal(0, 12 - s.skill * 0.1) }))
        .sort((x, y) => y.v - x.v)
        .slice(0, 3);
      if (top.length > 0) {
        sendMessage(state, { kind: 'info', title: `Rapporto di ${s.name}`, text: `Il tuo osservatore ti consiglia ${top.map(({ p }) => `${fullName(p)} (${ageOf(p, state.meta.season)} anni)`).join(', ')}.`, playerId: top[0].p.id });
      }
    }
  }
}

/** Every summer: forgotten or retired players leave the notes. */
export function forgetOldNotes(state: GameState): void {
  for (const id of Object.keys(state.agent.seen).map(Number)) {
    const p = state.players[id];
    if (!p || p.retired || knowledgeOf(state, id) < SCOUTING.forget) delete state.agent.seen[id];
  }
}

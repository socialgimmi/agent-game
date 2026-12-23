import { describe, expect, it } from 'vitest';
import { AGENT, CALENDAR, CONTACTS, LIMITS, MARKET } from '../engine/config';
import { contact, contactChance, contactObstacle, contactsWeek } from '../engine/agent/contacts';
import { clubWeight, coachRelationOf, relationOf, remember, rememberCoach } from '../engine/agent/directors';
import { approachPlayer } from '../engine/agent/approach';
import { approachObstacle, dropClient, isMinor, isWithinReach, refusalsWeek } from '../engine/agent/recruit';
import { scoutingWeek } from '../engine/agent/scouting';
import { interestedClubs, pendingOffers } from '../engine/agent/offers';
import { absoluteWeek } from '../engine/agent/time';

import { pickLineup, slotRating } from '../engine/ai/lineup';
import { teamCoach } from '../engine/coach/coach';
import { squadOf } from '../engine/league/game';
import { isWindowOpen, nextWindowWeek } from '../engine/market/window';
import { Rng } from '../engine/rng';
import { parseSave, serializeSave } from '../engine/save';
import type { GameState } from '../engine/types';
import { takeClient, testGame } from './helpers';

function world(seed: string, start: 'summer' | 'season' = 'summer'): GameState {
  const g = testGame(seed, ['it4', 'it5'], start);
  Object.assign(g.agent, { cash: 100_000, reputation: 60 });
  g.agent.countryReputation.it = 60;
  return g;
}

const copy = (g: GameState) => parseSave(serializeSave(g));

describe('contacts with directors and coaches', () => {
  it('build the relation, cost money and have limits', () => {
    const g = world('pranzo');
    let better = 0;
    for (const t of g.teams.slice(0, 20)) {
      g.agent.done = {};
      const cash = g.agent.cash;
      expect(contact(g, 'ds', t.id, 'pranzo').ok).toBe(true);
      expect(g.agent.cash).toBe(cash - CONTACTS.cost);
      if (relationOf(g, t.id).score > 0) better++;
      // Not twice in a row.
      expect(contactObstacle(g, 'ds', t.id, 'chiama')).not.toBeNull();
    }
    expect(better).toBeGreaterThan(8);
    g.agent.done = {};
    const coaches = g.teams.map((t) => teamCoach(g, t.id)!);
    for (let i = 0; i < LIMITS.contact; i++) expect(contact(g, 'mister', coaches[i].id, 'chiama').ok).toBe(true);
    expect(contact(g, 'mister', coaches[LIMITS.contact].id, 'chiama').ok).toBe(false);
  });

  it('need a good relation for favours, and a clarification when the door is closed', () => {
    const g = world('favori');
    const club = g.teams[0].id;
    expect(contactObstacle(g, 'ds', club, 'proposta')).not.toBeNull();
    expect(contactObstacle(g, 'ds', club, 'chiarisci')).not.toBeNull();
    remember(g, club, -90, 'prova');
    const before = relationOf(g, club).score;
    expect(contact(g, 'ds', club, 'pranzo').ok).toBe(false);
    expect(contact(g, 'ds', club, 'chiarisci').ok).toBe(true);
    expect(relationOf(g, club).score).not.toBe(before);
  });

  it('a trusted director makes an offer at once, if his club needs the player', () => {
    const g = world('proposta');
    let offers = 0;
    let tried = 0;
    for (const p of Object.values(g.players)) {
      if (tried >= 12) break;
      if (p.teamId === null || p.squad !== 'senior' || isMinor(g, p)) continue;
      const t = copy(g);
      const q = t.players[p.id];
      takeClient(t, q);
      const club = interestedClubs(t, q)[0]?.clubId;
      if (club === undefined) continue;
      tried++;
      remember(t, club, 70, 'prova');
      expect(contact(t, 'ds', club, 'proposta', q.id).ok).toBe(true);
      offers += pendingOffers(t, q.id).filter((o) => o.clubId === club).length;
    }
    expect(tried).toBe(12);
    expect(offers).toBeGreaterThan(5);
  });

  it('a coach can give a client more room, for a while and only while he is there', () => {
    const g = world('spazio', 'season');
    const t = g.teams[0];
    const coach = teamCoach(g, t.id)!;
    const p = squadOf(g, t.id).find((x) => !isMinor(g, x) && x.role === 'CEN')!;
    takeClient(g, p);
    rememberCoach(g, coach.id, 95, 'prova');
    const calm = contactChance(g, 'mister', coach.id, 'spazio', p);
    expect(calm).toBeGreaterThan(0.6);
    let state: GameState | null = null;
    for (let i = 0; i < 10 && !state; i++) {
      const c = copy(g);
      c.meta.seed = `spazio${i}`;
      expect(contact(c, 'mister', coach.id, 'spazio', p.id).ok).toBe(true);
      if (c.players[p.id].favoured) state = c;
    }
    const q = state!.players[p.id];
    const score = () => pickLineup(t.tactics.formation, squadOf(state!, t.id)).score;
    const helped = score();
    delete q.favoured;
    expect(slotRating(q, q.position)).toBeGreaterThan(0);
    expect(helped).toBeGreaterThanOrEqual(score());
    q.favoured = true;
    contactsWeek(state!);
    expect(q.favoured).toBe(true);
    const moved = copy(state!);
    moved.teams[t.id].coachId = teamCoach(moved, g.teams[1].id)!.id;
    contactsWeek(moved);
    expect(moved.players[p.id].favoured).toBeUndefined();
    state!.meta.week += CONTACTS.space.weeks;
    contactsWeek(state!);
    expect(q.favoured).toBeUndefined();
    expect(state!.agent.favours).toHaveLength(0);
  });

  it('the relation follows the coach, and makes his club listen more', () => {
    const g = world('segue');
    const [a, b] = g.teams;
    const coach = teamCoach(g, a.id)!;
    rememberCoach(g, coach.id, 50, 'prova');
    expect(clubWeight(g, a.id)).toBeGreaterThan(1);
    expect(clubWeight(g, b.id)).toBe(1);
    b.coachId = coach.id;
    a.coachId = null;
    coach.teamId = b.id;
    contactsWeek(g);
    expect(clubWeight(g, b.id)).toBeGreaterThan(1);
    expect(g.agent.messages.at(-1)!.title).toContain(b.name);
    expect(coachRelationOf(g, coach.id).score).toBe(50);
  });

  it('is added to the careers of the seventh version', () => {
    const raw = JSON.parse(serializeSave(testGame('settima', ['it5'])));
    raw.meta.version = 7;
    for (const k of ['coachRelations', 'contacts', 'favours']) delete raw.agent[k];
    expect(parseSave(JSON.stringify(raw)).agent).toMatchObject({ coachRelations: {}, contacts: {}, favours: [] });
  });
});

describe('after a no', () => {
  it('the next window is the first week in which the market really opens', () => {
    const g = world('finestra', 'season');
    const winter = CALENDAR.summerWeeks + MARKET.winterFrom;
    g.meta.week = 10;
    expect(nextWindowWeek(g)).toBe(g.meta.season * CALENDAR.weeksPerYear + winter);
    g.meta.week = winter;
    expect(nextWindowWeek(g)).toBe((g.meta.season + 1) * CALENDAR.weeksPerYear + 1);
    const summer = world('finestra');
    expect(isWindowOpen(summer)).toBe(true);
    expect(nextWindowWeek(summer)).toBeGreaterThan(absoluteWeek(summer));
  });

  it('the player can be asked again from the next window, and the agent is told', () => {
    const g = world('riprova');
    const p = Object.values(g.players).find((x) => !isMinor(g, x) && isWithinReach(g, x) && x.agentId == null)!;
    for (let i = 0; !(p.id in g.agent.refusals); i++) {
      g.meta.seed = `no${i}`;
      g.agent.done = {};
      g.agent.messages = [];
      if (approachPlayer(g, p.id, { commission: AGENT.commissionMax, years: 3 }).ok) {
        dropClient(g, p.id);
        g.agent.refusals = {};
      }
    }
    g.agent.done = {};
    const until = g.agent.refusals[p.id];
    expect(until).toBe(nextWindowWeek(g));
    expect(approachObstacle(g, p)).toContain('quando riapre il mercato');
    g.meta.week = until - g.meta.season * CALENDAR.weeksPerYear - 1;
    refusalsWeek(g);
    expect(approachObstacle(g, p)).not.toBeNull();
    g.meta.week++;
    refusalsWeek(g);
    expect(approachObstacle(g, p)).toBeNull();
    expect(g.agent.messages.at(-1)!.playerIds).toEqual([p.id]);
  });
});

it('the report of a scout lists the players he recommends', () => {
  const g = world('rapporto', 'season');
  g.agent.staff.push({ id: 'x', role: 'scout', name: 'Pino', skill: 60, salary: 100 } as unknown as GameState['agent']['staff'][number]);
  for (let i = 0; i < 12 && !g.agent.messages.some((m) => m.title.startsWith('Rapporto')); i++) {
    g.meta.week++;
    scoutingWeek(g, Rng.fromSeed(`r${i}`));
  }
  const m = g.agent.messages.find((x) => x.title.startsWith('Rapporto'))!;
  expect(m.playerIds!.length).toBeGreaterThan(1);
  for (const id of m.playerIds!) expect(g.players[id]).toBeDefined();
});

import { beforeAll, describe, expect, it } from 'vitest';
import { AGENT, CALENDAR, LICENCES, MONEY, PRUNING } from '../engine/config';
import { clientCapacity, clientsOf } from '../engine/agent/agent';
import { clientOpinion, pendingOffers, refuseOffer, renewalObstacle, askRenewal, searchClubs, searchObstacle, signOffer } from '../engine/agent/offers';
import { approachPlayer } from '../engine/agent/approach';
import { approachObstacle, isMinor, isWithinReach, renewMandate } from '../engine/agent/recruit';
import { hasOtherAgent, otherMandateEnding } from '../engine/agent/rivals';
import { advanceWeek } from '../engine/agent/week';
import { squadOf } from '../engine/league/game';
import { playerOvr } from '../engine/ratings';
import { parseSave, serializeSave } from '../engine/save';
import type { GameState } from '../engine/types';
import { testGame } from './helpers';

const TERMS = { commission: AGENT.commissionDefault, years: 2 };

/** A simple, sensible agent: he does not contact players with a running mandate, which is against the rules. */
function playWeekWell(g: GameState): void {
  const a = g.agent;
  for (const o of pendingOffers(g)) {
    if (['contrario', 'perplesso'].includes(clientOpinion(g, g.players[o.playerId], o).opinion)) refuseOffer(g, o.id);
    else signOffer(g, o.id);
  }
  for (const m of [...a.mandates]) if (m.expiresSeason === g.meta.season && g.meta.week > 30) renewMandate(g, m.playerId, TERMS);
  for (const p of clientsOf(g)) {
    if (g.meta.week > 25 && renewalObstacle(g, p) === null) askRenewal(g, p.id);
    else if (p.teamId === null && searchObstacle(g, p) === null) searchClubs(g, p.id);
  }
  if (a.mandates.length < clientCapacity(a)) {
    const p = Object.values(g.players)
      .filter((x) => isWithinReach(g, x) && !isMinor(g, x) && approachObstacle(g, x) === null && (!hasOtherAgent(x) || otherMandateEnding(g, x)))
      .sort((x, y) => playerOvr(y) - playerOvr(x))[0];
    if (p) approachPlayer(g, p.id, TERMS);
  }
}

describe('two seasons, week by week', () => {
  const LEAGUES = ['it4', 'it5'];
  let g: GameState;
  let idle: GameState;
  const IDLE_CASH = 8_000;
  const weeks: [number, number][] = [];
  let ends = 0;
  beforeAll(() => {
    g = testGame('carriera', LEAGUES, 'summer');
    idle = testGame('carriera', LEAGUES, 'summer');
    // Little money left, so that two seasons are enough to see the end.
    idle.agent.cash = IDLE_CASH;
    for (let i = 0; i < 2 * CALENDAR.weeksPerYear; i++) {
      playWeekWell(g);
      weeks.push([g.meta.season, g.meta.week]);
      if (advanceWeek(g).seasonEnded) ends++;
      advanceWeek(idle);
    }
  }, 120_000);

  it('counts 52 weeks per season', () => {
    const first = weeks[0][0];
    expect(weeks.map(([s, w]) => (s - first) * CALENDAR.weeksPerYear + w)).toEqual(Array.from({ length: 2 * CALENDAR.weeksPerYear }, (_, i) => i + 1));
    expect(ends).toBe(2);
    expect(g.meta).toMatchObject({ season: first + 2, week: 1, phase: 'offseason' });
    expect(g.reviews).toHaveLength(2);
    expect(g.agent.done).toEqual({});
  });

  it('rewards work more than waiting', () => {
    expect(g.agent.signed).toBeGreaterThan(3);
    expect(g.agent.cash).toBeGreaterThan(idle.agent.cash);
    expect(g.agent.discipline.points).toBe(0);
    expect(g.agent.reputation).toBeGreaterThan(idle.agent.reputation + 5);
    expect(g.agent.over).toBeUndefined();
    // Who does nothing runs out of money, then the agency closes and time stops.
    const start = IDLE_CASH - LICENCES[0].fee;
    expect(idle.agent.over).toBeDefined();
    expect(idle.agent.redWeeks).toBe(MONEY.redWeeks);
    expect(idle.agent.cash).toBe(start - (Math.floor(start / AGENT.livingPerWeek) + MONEY.redWeeks) * AGENT.livingPerWeek);
    expect(idle.meta.season).toBe(weeks[0][0] + 1);
  });

  it('keeps the agency consistent', () => {
    const own = Object.values(g.players).filter((p) => p.agentId === 0).map((p) => p.id).sort();
    expect(own).toEqual(g.agent.mandates.map((m) => m.playerId).sort());
    expect(g.agent.mandates.length).toBeLessThanOrEqual(clientCapacity(g.agent));
    for (const d of g.agent.deals) {
      expect(own).toContain(d.playerId);
      expect(d.expiresSeason).toBeGreaterThanOrEqual(g.meta.season);
    }
    for (const r of g.reviews) expect(r.agent.income).toBeGreaterThanOrEqual(0);
  });

  it('keeps the save small: old seasons are summed up', () => {
    for (const p of Object.values(g.players)) expect(new Set(p.stats.map((s) => s.season)).size).toBeLessThanOrEqual(PRUNING.statSeasons);
    for (const t of g.teams) expect(squadOf(g, t.id).length).toBeGreaterThan(0);
  });

  it('continues in the same way after saving and loading', () => {
    const a = parseSave(serializeSave(g));
    const b = structuredClone(g);
    expect(a).toEqual(b);
    for (let i = 0; i < 8; i++) {
      for (const s of [a, b]) {
        playWeekWell(s);
        advanceWeek(s);
      }
    }
    expect(serializeSave(a)).toBe(serializeSave(b));
  }, 60_000);
});

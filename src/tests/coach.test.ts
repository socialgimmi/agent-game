import { beforeAll, describe, expect, it } from 'vitest';
import { COACH } from '../engine/config';
import {
  chooseStyle,
  coachBoost,
  coachCards,
  coachGrowth,
  coachOvr,
  coachTactics,
  formationPreference,
  freeCoaches,
  styleFit,
  teamCoach,
} from '../engine/coach/coach';
import { replaceCoach } from '../engine/coach/market';
import { cupFixtures, cupRounds, cupTieState } from '../engine/cup/cup';
import { qualifyEurope } from '../engine/europe/europe';
import { squadOf } from '../engine/league/game';
import { playToEnd } from '../engine/league/round';
import { finishSeason, startSeason } from '../engine/season/offseason';
import type { GameState } from '../engine/types';
import { Rng } from '../engine/rng';
import { testGame } from './helpers';

const italy = (seed: string) => testGame(seed, ['it1', 'it2', 'it3']);
const serieA = (seed: string) => testGame(seed, ['it1']);

describe('coaches', () => {
  it('gives every club a coach and keeps a market of free coaches', () => {
    const g = italy('panchine');
    for (const t of g.teams) {
      const c = teamCoach(g, t.id)!;
      expect(c).toBeTruthy();
      expect(c.teamId).toBe(t.id);
      expect(c.contract.salary).toBeGreaterThan(0);
      expect(c.contract.expiresSeason).toBeGreaterThanOrEqual(g.meta.season);
      expect(c.formations.length).toBeGreaterThanOrEqual(1);
      expect(t.tactics.style).toBeDefined();
    }
    expect(freeCoaches(g).length).toBeGreaterThanOrEqual(COACH.freePoolMin);
    // Big clubs have better coaches.
    const avg = (ids: number[]) => ids.reduce((s, id) => s + coachOvr(teamCoach(g, id)!), 0) / ids.length;
    const a = g.teams.filter((t) => t.leagueId === 'it1').map((t) => t.id);
    const c = g.teams.filter((t) => t.leagueId === 'it3').map((t) => t.id);
    expect(avg(a)).toBeGreaterThan(avg(c) + 8);
  });

  it('plays his favourite formation if stubborn, adapts if flexible', () => {
    const g = serieA('moduli');
    const team = g.teams[3];
    const coach = teamCoach(g, team.id)!;
    const squad = squadOf(g, team.id);
    coach.formations = ['3-4-3'];
    coach.attrs.adaptability = 5;
    team.familiarity = {};
    expect(coachTactics(g, team, squad).formation).toBe('3-4-3');
    // An adaptable coach gives his favourites much less weight than the squad's strengths.
    const stubborn = formationPreference(coach, '3-4-3');
    coach.attrs.adaptability = 100;
    expect(formationPreference(coach, '3-4-3')).toBeLessThan(stubborn / 4);
    expect(formationPreference(coach, '4-4-2')).toBe(0);
  });

  it('adapts the style to the squad only when adaptable', () => {
    const g = serieA('stili');
    const team = g.teams[5];
    const coach = teamCoach(g, team.id)!;
    const xi = squadOf(g, team.id).filter((p) => team.tactics.lineup.includes(p.id));
    const fits = (['offensivo', 'difensivo', 'possesso', 'contropiede', 'pressing'] as const).map((s) => ({ s, f: styleFit(s, xi) }));
    const worst = fits.reduce((a, b) => (b.f < a.f ? b : a));
    const best = fits.reduce((a, b) => (b.f > a.f ? b : a));
    coach.style = worst.s;
    coach.attrs.adaptability = 5;
    expect(chooseStyle(coach, xi)).toBe(worst.s);
    coach.attrs.adaptability = 100;
    if (best.f - worst.f > 0.2) expect(chooseStyle(coach, xi)).not.toBe(worst.s);
  });

  it('turns attributes into match, card and growth effects', () => {
    const g = serieA('effetti');
    const coach = teamCoach(g, 0)!;
    const xi = squadOf(g, 0).slice(0, 11);
    coach.attrs = { tactics: 90, motivation: 90, fitness: 90, youth: 90, discipline: 90, adaptability: 50 };
    coach.style = 'equilibrato';
    const strong = coachBoost(coach, 'equilibrato', xi);
    expect(strong.attack).toBeGreaterThan(1.02);
    expect(coachCards(coach)).toBeLessThan(1);
    expect(coachGrowth(coach)).toBeGreaterThan(1);
    coach.attrs = { tactics: 30, motivation: 30, fitness: 30, youth: 30, discipline: 30, adaptability: 50 };
    expect(coachBoost(coach, 'equilibrato', xi).attack).toBeLessThan(1);
    expect(coachCards(coach)).toBeGreaterThan(1);
    // Offensive style: more attack, less defence.
    const off = coachBoost({ ...coach, attrs: { ...coach.attrs, tactics: 60, motivation: 60 } }, 'offensivo', xi);
    expect(off.attack).toBeGreaterThan(off.defense);
  });

  it('fills an empty bench with a coach the club can get, or a caretaker', () => {
    const g = serieA('esonero');
    const old = teamCoach(g, 0)!;
    old.teamId = null;
    g.teams[0].coachId = null;
    const fresh = replaceCoach(g, 0, Rng.fromSeed('nuovo'));
    expect(teamCoach(g, 0)!.id).toBe(fresh.id);
    expect(fresh.teamId).toBe(0);
    expect(fresh.contract.expiresSeason).toBeGreaterThanOrEqual(g.meta.season);
  });
});

describe('national cups and season review', () => {
  let g: GameState;
  let done: GameState;
  beforeAll(() => {
    g = italy('coppa');
    done = structuredClone(g);
    playToEnd(done);
  }, 120_000);

  it('draws the Coppa Italia with byes for the best clubs', () => {
    const comp = g.competitions.find((c) => c.type === 'cup')!;
    expect(comp.name).toBe('Coppa Italia');
    expect(comp.teamIds).toHaveLength(44);
    expect(comp.bracket).toHaveLength(64);
    const byes = new Set<number>();
    for (let k = 0; k < 32; k++) {
      const [a, b] = [comp.bracket![2 * k], comp.bracket![2 * k + 1]];
      if (a === null || b === null) byes.add((a ?? b)!);
    }
    expect(byes.size).toBe(20);
    // Every Serie A club skips the first round.
    for (const t of g.teams.filter((x) => x.leagueId === 'it1')) expect(byes.has(t.id)).toBe(true);
    // First-round matches are midweek days.
    for (const f of cupFixtures(g, comp.id, comp.season)) expect(Number.isInteger(f.day)).toBe(false);
  });

  it('plays every round to a single winner, with two-legged semi-finals and a neutral final', () => {
    const comp = done.competitions.find((c) => c.type === 'cup')!;
    const fixtures = cupFixtures(done, comp.id, comp.season);
    const rounds = cupRounds(comp);
    expect(rounds).toBe(6);
    expect(fixtures.every((f) => f.result !== null)).toBe(true);
    for (let r = 0; r < rounds; r++) {
      for (const tie of new Set(fixtures.filter((f) => f.cupRound === r).map((f) => f.tie!))) {
        expect(cupTieState(fixtures, r, tie)!.winnerId).not.toBeNull();
      }
    }
    expect(fixtures.filter((f) => f.cupRound === rounds - 2)).toHaveLength(4);
    const final = fixtures.filter((f) => f.cupRound === rounds - 1);
    expect(final).toHaveLength(1);
    expect(final[0].neutral).toBe(true);
    // No day has two matches for the same club.
    const seen = new Set<string>();
    for (const f of done.fixtures.filter((x) => x.season === comp.season)) {
      for (const id of [f.homeId, f.awayId]) {
        const key = `${id}:${f.day}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });

  it('archives the cup, builds the review and gives the winner a European place', () => {
    const g2 = structuredClone(done);
    finishSeason(g2);
    const cup = g2.cups.at(-1)!;
    expect(cup.name).toBe('Coppa Italia');
    const review = g2.reviews.at(-1)!;
    expect(review.leagues).toHaveLength(5);
    expect(review.cups[0].winnerId).toBe(cup.winnerId);
    expect(review.agent.clients).toBe(0);
    // Winner in the Europa competition unless already in the top one (full world needed for Europe: check the rule directly).
    const lists = qualifyEurope(g2, g2.meta.season);
    if (lists.size > 0 && g2.teams[cup.winnerId].leagueId === 'it1') {
      expect([...(lists.get('ucl') ?? []), ...(lists.get('uel') ?? [])]).toContain(cup.winnerId);
    }
    startSeason(g2);
    expect(g2.competitions.some((c) => c.type === 'cup' && c.season === g2.meta.season)).toBe(true);
    for (const t of g2.teams) expect(teamCoach(g2, t.id)).toBeTruthy();
  });

});

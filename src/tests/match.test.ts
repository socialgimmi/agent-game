import { describe, expect, it } from 'vitest';
import { autoTactics, isAvailable, pickLineup, repairTactics } from '../engine/ai/lineup';
import { FORMATIONS, FORMATION_IDS } from '../engine/formations';
import { generateSquad, generateWorld } from '../engine/generator/world';
import { sideFromTactics } from '../engine/match/prepare';
import { simulateMatch, type MatchSideInput } from '../engine/match/simulate';
import { Rng } from '../engine/rng';
import { positionFit } from '../engine/positions';
import type { FormationId, MatchResult, Player } from '../engine/types';

const SEASON = 2027;

/** Builds a squad of the given strength; ids start at `firstId`. */
function makeSquad(seed: string, teamId: number, strength: number, firstId: number): Player[] {
  let id = firstId;
  return generateSquad(Rng.fromSeed(seed), teamId, strength, SEASON, () => id++);
}

/** An exact copy of a squad under another team and other ids: a perfectly equivalent opponent. */
function cloneSquad(squad: Player[], teamId: number, idOffset: number): Player[] {
  return squad.map((p) => ({ ...structuredClone(p), id: p.id + idOffset, teamId }));
}

function side(squad: Player[], teamId: number, formation: FormationId, choose = false): MatchSideInput {
  const tactics = autoTactics(squad, formation, choose);
  const byId = Object.fromEntries(squad.map((p) => [p.id, p]));
  return sideFromTactics(teamId, tactics, byId);
}

const ctx = (i: number) => ({ fixtureId: i, competitionId: 'test', season: SEASON, round: 1 });

function simulateMany(home: MatchSideInput, away: MatchSideInput, n: number, seed: string): MatchResult[] {
  const rng = Rng.fromSeed(seed);
  return Array.from({ length: n }, (_, i) => simulateMatch(home, away, rng.fork(i), ctx(i)));
}

describe('lineup AI', () => {
  const squad = makeSquad('lineup', 1, 70, 1);

  it('fills every formation with a goalkeeper in goal and no duplicates', () => {
    for (const f of FORMATION_IDS) {
      const { lineup } = pickLineup(f, squad);
      expect(lineup.every((id) => id !== null)).toBe(true);
      expect(new Set(lineup).size).toBe(11);
      const gk = squad.find((p) => p.id === lineup[0])!;
      expect(gk.role).toBe('POR');
      // Players mostly play in (or close to) their natural position.
      const natural = lineup.filter((id, i) => positionFit(squad.find((p) => p.id === id)!, FORMATIONS[f][i].pos) >= 0.9);
      expect(natural.length).toBeGreaterThanOrEqual(9);
    }
  });

  it('never picks injured or suspended players and builds a bench', () => {
    const hurt = structuredClone(squad);
    const best = autoTactics(hurt, '4-4-2', false).lineup;
    const injured = hurt.find((p) => p.id === best[1])!;
    injured.injury = { type: 'Stiramento', matchesRemaining: 3 };
    const banned = hurt.find((p) => p.id === best[9])!;
    banned.suspension = 1;
    const t = autoTactics(hurt, '4-4-2', true);
    expect(t.lineup).not.toContain(injured.id);
    expect(t.lineup).not.toContain(banned.id);
    expect(t.bench).not.toContain(injured.id);
    expect(t.bench.length).toBe(9);
    expect(t.bench.some((id) => hurt.find((p) => p.id === id)!.role === 'POR')).toBe(true);
    for (const id of t.bench) expect(t.lineup).not.toContain(id);
  });

  it('repairs a manual lineup with unavailable players', () => {
    const copy = structuredClone(squad);
    const t = autoTactics(copy, '4-3-3', false);
    const out = copy.find((p) => p.id === t.lineup[5])!;
    out.injury = { type: 'Frattura', matchesRemaining: 10 };
    const fixed = repairTactics({ ...t, autoLineup: false }, copy);
    expect(fixed.lineup).not.toContain(out.id);
    expect(fixed.lineup.every((id) => id !== null && isAvailable(copy.find((p) => p.id === id)!))).toBe(true);
    expect(new Set([...fixed.lineup, ...fixed.bench]).size).toBe(11 + fixed.bench.length);
  });
});

describe('simulateMatch', () => {
  const squadA = makeSquad('equal', 1, 70, 1);
  const squadB = cloneSquad(squadA, 2, 10_000);
  const home = side(squadA, 1, '4-4-2');
  const away = side(squadB, 2, '4-4-2');

  it('is deterministic for a given seed', () => {
    const a = simulateMatch(home, away, Rng.fromSeed('m'), ctx(1));
    const b = simulateMatch(home, away, Rng.fromSeed('m'), ctx(1));
    expect(a).toEqual(b);
  });

  it('does not modify the input players', () => {
    const before = JSON.stringify(squadA);
    simulateMany(home, away, 20, 'pure');
    expect(JSON.stringify(squadA)).toBe(before);
  });

  it('produces consistent results and events', () => {
    for (const m of simulateMany(home, away, 300, 'consistency')) {
      const goalEvents = m.events.filter((e) => e.type === 'goal' || e.type === 'penaltyGoal' || e.type === 'ownGoal');
      expect(goalEvents.filter((e) => e.teamId === 1).length).toBe(m.homeGoals);
      expect(goalEvents.filter((e) => e.teamId === 2).length).toBe(m.awayGoals);
      expect(m.home.goals).toBe(m.homeGoals);
      expect(m.home.possession + m.away.possession).toBe(100);
      expect(m.home.shotsOnTarget).toBeLessThanOrEqual(m.home.shots);
      expect(m.homeGoals).toBeLessThanOrEqual(m.home.shotsOnTarget + goalEvents.filter((e) => e.type === 'ownGoal' && e.teamId === 1).length);
      // Player goals + own goals = team goals.
      const ownHome = goalEvents.filter((e) => e.type === 'ownGoal' && e.teamId === 1).length;
      const homeLines = m.players.filter((l) => l.teamId === 1);
      expect(homeLines.reduce((s, l) => s + l.goals, 0) + ownHome).toBe(m.homeGoals);
      // Starters, at most 5 subs, minutes in range, ratings in range.
      expect(homeLines.filter((l) => l.started).length).toBe(11);
      expect(homeLines.filter((l) => !l.started).length).toBeLessThanOrEqual(5);
      for (const l of m.players) {
        expect(l.minutes).toBeGreaterThanOrEqual(0);
        expect(l.minutes).toBeLessThanOrEqual(90);
        expect(l.rating).toBeGreaterThanOrEqual(3);
        expect(l.rating).toBeLessThanOrEqual(10);
      }
      // Events are in chronological order.
      for (let i = 1; i < m.events.length; i++) {
        const a = m.events[i - 1];
        const b = m.events[i];
        expect(a.minute * 100 + (a.added ?? 0)).toBeLessThanOrEqual(b.minute * 100 + (b.added ?? 0));
      }
      // A sent-off player does not come back; substitutes come from the bench.
      for (const e of m.events.filter((e) => e.type === 'sub')) {
        expect(home.bench.some((p) => p.id === e.otherPlayerId) || away.bench.some((p) => p.id === e.otherPlayerId)).toBe(true);
      }
    }
  });

  /**
   * Statistical test from the spec: 4000 matches between equivalent teams.
   * To be representative it uses 10 different squads (strength 62-78), each
   * playing 400 matches against an exact copy of itself.
   * Targets: 2.5-2.8 goals per match, ~25% draws, 40-45% home wins.
   * If this fails after changing config.ts, retune MATCH (see README).
   */
  it('produces realistic results between equivalent teams (4000 matches)', () => {
    const results: MatchResult[] = [];
    for (let s = 0; s < 10; s++) {
      const a = makeSquad(`eq-${s}`, 1, 62 + s * 1.8, 1);
      const b = cloneSquad(a, 2, 10_000);
      results.push(...simulateMany(side(a, 1, '4-4-2'), side(b, 2, '4-4-2'), 400, `stats-${s}`));
    }
    const n = results.length;
    const goals = results.reduce((s, m) => s + m.homeGoals + m.awayGoals, 0) / n;
    const homeWins = results.filter((m) => m.homeGoals > m.awayGoals).length / n;
    const draws = results.filter((m) => m.homeGoals === m.awayGoals).length / n;
    const shots = results.reduce((s, m) => s + m.home.shots + m.away.shots, 0) / n;
    const yellows = results.reduce((s, m) => s + m.home.yellowCards + m.away.yellowCards, 0) / n;
    const reds = results.reduce((s, m) => s + m.home.redCards + m.away.redCards, 0) / n;
    const injuries = results.reduce((s, m) => s + m.events.filter((e) => e.type === 'injury').length, 0) / n;
    const homePossession = results.reduce((s, m) => s + m.home.possession, 0) / n;

    console.info('[match stats]', { goals, homeWins, draws, awayWins: 1 - homeWins - draws, shots, yellows, reds, injuries, homePossession });

    expect(goals).toBeGreaterThanOrEqual(2.5);
    expect(goals).toBeLessThanOrEqual(2.8);
    expect(draws).toBeGreaterThanOrEqual(0.22);
    expect(draws).toBeLessThanOrEqual(0.28);
    expect(homeWins).toBeGreaterThanOrEqual(0.4);
    expect(homeWins).toBeLessThanOrEqual(0.45);
    // Secondary sanity checks.
    expect(shots).toBeGreaterThan(18);
    expect(shots).toBeLessThan(30);
    expect(yellows).toBeGreaterThan(3);
    expect(yellows).toBeLessThan(5);
    expect(reds).toBeLessThan(0.35);
    expect(injuries).toBeGreaterThan(0.1);
    expect(injuries).toBeLessThan(0.5);
    expect(homePossession).toBeGreaterThan(50);
    expect(homePossession).toBeLessThan(55);
  }, 30_000);

  it('lets the stronger team win much more often', () => {
    const strong = makeSquad('strong', 1, 78, 1);
    const weak = makeSquad('weak', 2, 62, 10_000);
    const results = simulateMany(side(strong, 1, '4-4-2', true), side(weak, 2, '4-4-2', true), 500, 'gap');
    const strongWins = results.filter((m) => m.homeGoals > m.awayGoals).length / results.length;
    const weakWins = results.filter((m) => m.homeGoals < m.awayGoals).length / results.length;
    expect(strongWins).toBeGreaterThan(0.6);
    expect(weakWins).toBeLessThan(0.15);
    expect(weakWins).toBeGreaterThan(0); // upsets still happen
  });

  it('keeps every formation within a reasonable goal range', () => {
    for (const f of FORMATION_IDS) {
      const results = simulateMany(side(squadA, 1, f), side(squadB, 2, f), 250, `form-${f}`);
      const goals = results.reduce((s, m) => s + m.homeGoals + m.awayGoals, 0) / results.length;
      expect(goals, f).toBeGreaterThan(2.1);
      expect(goals, f).toBeLessThan(3.2);
    }
  }, 60_000);

  it('has no dominant formation: each one against 4-4-2 with the same squad', () => {
    for (const f of FORMATION_IDS) {
      if (f === '4-4-2') continue;
      const a = simulateMany(side(squadA, 1, f), side(squadB, 2, '4-4-2'), 200, `vs-${f}`);
      const b = simulateMany(side(squadA, 1, '4-4-2'), side(squadB, 2, f), 200, `vs2-${f}`);
      // Points per game of formation f, home and away together.
      const pts = (h: number, w: number) => (h > w ? 3 : h === w ? 1 : 0);
      const ppg = (a.reduce((s, m) => s + pts(m.homeGoals, m.awayGoals), 0) + b.reduce((s, m) => s + pts(m.awayGoals, m.homeGoals), 0)) / 400;
      expect(ppg, f).toBeGreaterThan(1.05);
      expect(ppg, f).toBeLessThan(1.75);
    }
  }, 120_000);

  it('gives realistic goal averages across a generated league', () => {
    const world = generateWorld('league-avg', ['it1']);
    const sides = world.teams.map((t) => {
      const squad = Object.values(world.players).filter((p) => p.teamId === t.id);
      return side(squad, t.id, '4-4-2', true);
    });
    const rng = Rng.fromSeed('league');
    let goals = 0;
    let n = 0;
    for (let h = 0; h < sides.length; h++) {
      for (let a = 0; a < sides.length; a++) {
        if (h === a) continue;
        const m = simulateMatch(sides[h], sides[a], rng.fork(n), ctx(n));
        goals += m.homeGoals + m.awayGoals;
        n++;
      }
    }
    expect(goals / n).toBeGreaterThan(2.4);
    expect(goals / n).toBeLessThan(3.0);
  });

  it('weakens a team that plays a man down', () => {
    const tenMen: MatchSideInput = { ...home, lineup: home.lineup.map((p, i) => (i === 10 ? null : p)) };
    const full = simulateMany(home, away, 600, 'ten');
    const short = simulateMany(tenMen, away, 600, 'ten');
    const pts = (rs: MatchResult[]) => rs.reduce((s, m) => s + (m.homeGoals > m.awayGoals ? 3 : m.homeGoals === m.awayGoals ? 1 : 0), 0);
    expect(pts(short)).toBeLessThan(pts(full));
  });
});

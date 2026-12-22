import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH } from '../engine/config';
import { squadOf } from '../engine/league/game';
import { nextRound, playDay, playToEnd, seasonFixtures, totalRounds } from '../engine/league/round';
import { doubleRoundRobin } from '../engine/league/schedule';
import { computeStandings } from '../engine/league/standings';
import { playerSeasonTotals, topScorers } from '../engine/league/stats';
import { playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import type { Fixture, GameState, Team } from '../engine/types';
import { followLeague, testGame } from './helpers';

const newGame = (seed = 'stagione') =>
  testGame(seed, ['it1']);
const COMP = 'it1';

describe('schedule', () => {
  const ids = Array.from({ length: 20 }, (_, i) => i);
  const pairings = doubleRoundRobin(ids, Rng.fromSeed('cal'));

  it('has 38 rounds of 10 matches, each team once per round', () => {
    expect(pairings).toHaveLength(380);
    for (let r = 1; r <= 38; r++) {
      const round = pairings.filter((p) => p.round === r);
      expect(round).toHaveLength(10);
      const teams = round.flatMap((p) => [p.homeId, p.awayId]);
      expect(new Set(teams).size).toBe(20);
    }
  });

  it('makes every pair meet twice, once at home each, one per half', () => {
    for (const a of ids) {
      for (const b of ids) {
        if (a === b) continue;
        const ab = pairings.filter((p) => p.homeId === a && p.awayId === b);
        expect(ab).toHaveLength(1);
        const ba = pairings.find((p) => p.homeId === b && p.awayId === a)!;
        expect(ab[0].round <= 19).not.toBe(ba.round <= 19);
      }
    }
  });

  it('balances home and away games', () => {
    for (const t of ids) {
      const seq = pairings
        .filter((p) => p.homeId === t || p.awayId === t)
        .sort((x, y) => x.round - y.round)
        .map((p) => (p.homeId === t ? 'H' : 'A'))
        .join('');
      expect(seq.split('').filter((c) => c === 'H')).toHaveLength(19);
      const longest = Math.max(...seq.match(/H+|A+/g)!.map((s) => s.length));
      expect(longest).toBeLessThanOrEqual(3);
    }
  });

  it('depends on the seed', () => {
    const other = doubleRoundRobin(ids, Rng.fromSeed('altro'));
    expect(other.slice(0, 10)).not.toEqual(pairings.slice(0, 10));
  });
});

describe('standings', () => {
  const teams = [0, 1, 2].map((id) => ({ id, name: `T${id}` }) as Team);
  const fx = (id: number, round: number, homeId: number, awayId: number, hg: number | null, ag = 0): Fixture => ({
    id,
    competitionId: 'c',
    season: 1,
    round,
    homeId,
    awayId,
    result: hg === null ? null : { homeGoals: hg, awayGoals: ag },
    day: round,
  });

  it('computes points, goals and order', () => {
    const fixtures = [fx(1, 1, 0, 1, 2, 0), fx(2, 2, 1, 2, 1, 1), fx(3, 3, 2, 0, 3, 1), fx(4, 4, 0, 2, null)];
    const table = computeStandings(teams, fixtures, 'c', 1);
    // T2: D + W = 4 pts, GD +2; T0: W + L = 3 pts, GD 0; T1: L + D = 1 pt.
    expect(table.map((r) => r.teamId)).toEqual([2, 0, 1]);
    expect(table[0]).toMatchObject({ played: 2, won: 1, drawn: 1, lost: 0, goalsFor: 4, goalsAgainst: 2, points: 4 });
    expect(table[1]).toMatchObject({ played: 2, points: 3, goalsFor: 3, goalsAgainst: 3, form: ['W', 'L'] });
    expect(table[2]).toMatchObject({ played: 2, points: 1 });
  });

  it('breaks ties on goal difference, then goals scored', () => {
    const fixtures = [fx(1, 1, 0, 1, 3, 3), fx(2, 2, 2, 1, 1, 0), fx(3, 3, 1, 0, 0, 1), fx(4, 4, 0, 2, 0, 0)];
    // T0 and T2 both: 1 W, 1 D... T0: D(3-3), W(1-0), D(0-0) = 5; T2: W, D = 4
    const table = computeStandings(teams, fixtures, 'c', 1);
    expect(table[0].teamId).toBe(0);
    const tie = [fx(1, 1, 0, 1, 2, 0), fx(2, 1, 2, 1, 1, 0)]; // T0 +2, T2 +1, both 3 pts
    expect(computeStandings(teams, tie, 'c', 1).map((r) => r.teamId)).toEqual([0, 2, 1]);
  });
});

describe('new game', () => {
  it('creates a full season calendar and lineups', () => {
    const g = newGame();
    expect(g.meta.phase).toBe('regular');
    expect(seasonFixtures(g, COMP)).toHaveLength(380);
    expect(totalRounds(g, COMP)).toBe(38);
    expect(nextRound(g, COMP)).toBe(1);
    // The league and the national cup.
    expect(g.competitions.map((c) => c.type).sort()).toEqual(['cup', 'league']);
    for (const t of g.teams) expect(t.tactics.lineup.every((id) => id !== null)).toBe(true);
    expect(JSON.parse(JSON.stringify(g))).toEqual(g); // fully serialisable
  });
});

describe('full season', () => {
  let g: GameState;
  let firstRound: GameState;
  beforeAll(() => {
    g = newGame();
    followLeague(g, COMP);
    playDay(g);
    firstRound = structuredClone(g);
    playToEnd(g);
  });

  it('plays one round at a time', () => {
    expect(seasonFixtures(firstRound, COMP).filter((f) => f.result !== null)).toHaveLength(10);
    expect(nextRound(firstRound, COMP)).toBe(2);
    expect(Object.keys(firstRound.results)).toHaveLength(10);
  });

  it('plays all 380 matches and ends the season', () => {
    expect(seasonFixtures(g, COMP).every((f) => f.result !== null)).toBe(true);
    expect(nextRound(g, COMP)).toBeNull();
    expect(g.meta.phase).toBe('seasonOver');
    expect(playDay(g)).toBeNull();
  });

  it('produces a coherent table', () => {
    const table = computeStandings(g.teams, g.fixtures, COMP, g.meta.season);
    expect(table).toHaveLength(20);
    let gf = 0;
    let ga = 0;
    let points = 0;
    let draws = 0;
    for (const r of table) {
      expect(r.played).toBe(38);
      expect(r.won + r.drawn + r.lost).toBe(38);
      expect(r.points).toBe(r.won * 3 + r.drawn);
      gf += r.goalsFor;
      ga += r.goalsAgainst;
      points += r.points;
      draws += r.drawn;
    }
    expect(gf).toBe(ga);
    // 380 matches: 3 points per decisive match, 2 per draw.
    expect(points).toBe(3 * 380 - draws / 2);
    const goalsPerMatch = gf / 380;
    expect(goalsPerMatch).toBeGreaterThan(2.3);
    expect(goalsPerMatch).toBeLessThan(3.1);
    // Champions and bottom side look plausible.
    expect(table[0].points).toBeGreaterThan(65);
    expect(table[19].points).toBeLessThan(45);
  });

  it('rewards the strongest squads', () => {
    const table = computeStandings(g.teams, g.fixtures, COMP, g.meta.season);
    const strength = (teamId: number) => {
      const best = squadOf(g, teamId).map(playerOvr).sort((a, b) => b - a).slice(0, 14);
      return best.reduce((s, x) => s + x, 0);
    };
    const byStrength = [...g.teams].sort((a, b) => strength(b.id) - strength(a.id));
    const pos = (id: number) => table.findIndex((r) => r.teamId === id) + 1;
    const top5 = byStrength.slice(0, 5).reduce((s, t) => s + pos(t.id), 0) / 5;
    const bottom5 = byStrength.slice(-5).reduce((s, t) => s + pos(t.id), 0) / 5;
    expect(top5).toBeLessThan(8);
    expect(bottom5).toBeGreaterThan(12);
  });

  it('keeps player stats consistent with results', () => {
    const season = g.meta.season;
    for (const team of g.teams) {
      const row = computeStandings(g.teams, g.fixtures, COMP, season).find((r) => r.teamId === team.id)!;
      const own = Object.values(g.results).reduce(
        (s, m) => s + (m.competitionId === COMP ? m.events.filter((e) => e.type === 'ownGoal' && e.teamId === team.id).length : 0),
        0,
      );
      const playerGoals = Object.values(g.players).reduce(
        (s, p) => s + p.stats.filter((x) => x.season === season && x.teamId === team.id && x.competitionId === COMP).reduce((a, x) => a + x.goals, 0),
        0,
      );
      expect(playerGoals + own).toBe(row.goalsFor);
      // 11 starters in each of the 38 matches.
      const starts = Object.values(g.players).reduce(
        (s, p) => s + p.stats.filter((x) => x.season === season && x.teamId === team.id && x.competitionId === COMP).reduce((a, x) => a + x.starts, 0),
        0,
      );
      expect(starts).toBe(38 * 11);
    }
  });

  it('has a realistic top scorer list', () => {
    const top = topScorers(g, g.meta.season, COMP);
    expect(top[0].totals.goals).toBeGreaterThanOrEqual(14);
    expect(top[0].totals.goals).toBeLessThanOrEqual(40);
    const forwards = top.slice(0, 10).filter((r) => r.player.role === 'ATT').length;
    expect(forwards).toBeGreaterThanOrEqual(6);
  });

  it('rotates players: regulars, squad players and unused ones', () => {
    const season = g.meta.season;
    const apps = Object.values(g.players)
      .filter((p) => p.teamId !== null && p.role !== 'POR')
      .map((p) => playerSeasonTotals(p, season).starts);
    const regulars = apps.filter((a) => a >= 25).length;
    const used = apps.filter((a) => a > 0).length;
    expect(regulars).toBeGreaterThan(80);
    // Fatigue and injuries force some rotation: many more than 10 starters per team.
    expect(used).toBeGreaterThan(20 * 12);
  });

  it('applies injuries, suspensions and fitness', () => {
    const all = Object.values(g.players);
    const season = g.meta.season;
    for (const p of all) {
      expect(p.fitness).toBeGreaterThanOrEqual(0);
      expect(p.fitness).toBeLessThanOrEqual(100);
      expect(p.suspension).toBeGreaterThanOrEqual(0);
      expect(p.yellowAccum).toBeLessThan(MATCH.yellowsForBan);
      if (p.injury) expect(p.injury.matchesRemaining).toBeGreaterThan(0);
    }
    const injuries = Object.values(g.results).reduce((s, m) => s + m.events.filter((e) => e.type === 'injury').length, 0);
    expect(injuries).toBeGreaterThan(40);
    // A banned player misses his team's next match (in any competition).
    const dayOf = new Map(g.fixtures.map((f) => [f.id, f.day]));
    const results = Object.values(g.results);
    const reds = results.flatMap((m) =>
      m.events.filter((e) => e.type === 'red' && !e.secondYellow).map((e) => ({ id: e.playerId, teamId: e.teamId, day: dayOf.get(m.fixtureId)! })),
    );
    for (const { id, teamId, day } of reds) {
      // Next match of the team (cup matches of other clubs have no detailed report).
      const nextFixture = g.fixtures
        .filter((f) => f.season === season && (f.homeId === teamId || f.awayId === teamId) && f.day > day)
        .sort((a, b) => a.day - b.day)[0];
      const next = nextFixture && g.results[nextFixture.id];
      if (!next || g.players[id].teamId !== teamId) continue;
      expect(next.players.some((l) => l.playerId === id)).toBe(false);
    }
    const total = all.reduce((s, p) => s + playerSeasonTotals(p, season).yellowCards, 0);
    expect(total / 380).toBeGreaterThan(3);
  });

  it('is deterministic', () => {
    const again = newGame();
    followLeague(again, COMP);
    playToEnd(again);
    expect(again.fixtures.map((f) => f.result)).toEqual(g.fixtures.map((f) => f.result));
    expect(again.players).toEqual(g.players);
  });
});

describe('coaches and lineups', () => {
  it('lets the coach pick formation and lineup', () => {
    const g = newGame('manuale');
    const team = g.teams[0];
    const coach = g.coaches[team.coachId!];
    expect(coach).toBeDefined();
    expect(coach.teamId).toBe(0);
    // A lineup forced by hand is replaced by the coach's choice before the match.
    const squad = squadOf(g, 0);
    const gk = squad.find((p) => p.role === 'POR' && !team.tactics.lineup.includes(p.id))!;
    team.tactics = { ...team.tactics, lineup: [gk.id, ...team.tactics.lineup.slice(1)] };
    playDay(g);
    expect(g.teams[0].tactics.lineup[0]).not.toBe(gk.id);
    expect(g.teams[0].tactics.style).toBeDefined();
  });
});

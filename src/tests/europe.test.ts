import { beforeAll, describe, expect, it } from 'vitest';
import { EUROPE, INTL } from '../engine/config';
import { euroTies, leaguePhaseTable, qualifyEurope } from '../engine/europe/europe';
import { distributeTv, emptyLedger, rollLedgers, tvIncome } from '../engine/finance/finance';
import { callUp, internationalBreak, summerTournaments } from '../engine/intl/intl';
import { squadOf } from '../engine/league/game';
import { nextDay, playDay, playToEnd } from '../engine/league/round';
import { computeStandings } from '../engine/league/standings';
import { transferPlayer } from '../engine/market/transfers';
import { finishSeason, startSeason } from '../engine/season/offseason';
import { familiarity, practiseFormation, unitBoost } from '../engine/training/training';
import type { GameState } from '../engine/types';
import { testGame } from './helpers';

const small = (seed: string) => testGame(seed, ['it1', 'it2']);

describe('European competitions (full world)', () => {
  let g: GameState;
  let after: GameState;
  beforeAll(() => {
    g = testGame('coppe');
      after = structuredClone(g);
    playToEnd(after);
  }, 120_000);

  it('qualifies 36 different clubs per competition from the top divisions', () => {
    const comps = g.competitions.filter((c) => c.type === 'europe');
    expect(comps.map((c) => c.id).sort()).toEqual(['ucl', 'uecl', 'uel']);
    const all = comps.flatMap((c) => c.teamIds);
    expect(new Set(all).size).toBe(3 * EUROPE.teams);
    for (const c of comps) expect(c.teamIds).toHaveLength(EUROPE.teams);
    // Places follow the country allocation (first season: by reputation).
    const italians = comps.find((c) => c.id === 'ucl')!.teamIds.filter((id) => g.teams[id].leagueId === 'it1');
    expect(italians).toHaveLength(EUROPE.allocation.ucl.it);
    // Everyone was paid the participation fee.
    for (const id of all) expect(g.teams[id].finances.ledger.uefa).toBeGreaterThan(0);
  });

  it('schedules 8 league-phase matches per club on midweek days, mostly between different countries', () => {
    for (const c of g.competitions.filter((x) => x.type === 'europe')) {
      const fx = g.fixtures.filter((f) => f.competitionId === c.id);
      expect(fx).toHaveLength((EUROPE.teams / 2) * EUROPE.leaguePhaseMatches);
      for (const id of c.teamIds) expect(fx.filter((f) => f.homeId === id || f.awayId === id)).toHaveLength(8);
      expect(fx.every((f) => !Number.isInteger(f.day))).toBe(true);
      const same = fx.filter((f) => g.teams[f.homeId].leagueId === g.teams[f.awayId].leagueId).length;
      expect(same).toBeLessThan(fx.length * 0.05);
    }
    expect(g.fixtures.filter((f) => f.competitionId === 'it1').every((f) => Number.isInteger(f.day))).toBe(true);
  });

  it('plays the knockout rounds up to a final and pays prize money', () => {
    expect(after.meta.phase).toBe('seasonOver');
    for (const comp of ['ucl', 'uel', 'uecl']) {
      const table = leaguePhaseTable(after, comp);
      expect(table.every((r) => r.played === 8)).toBe(true);
      const ties = euroTies(after, comp);
      expect(ties).toHaveLength(8 + 8 + 4 + 2 + 1);
      expect(ties.every((t) => t.winnerId >= 0)).toBe(true);
      // Clubs 1-8 skip the play-off; 25-36 are out.
      const po = ties.filter((t) => t.round === 'Spareggi');
      const top8 = new Set(table.slice(0, 8).map((r) => r.teamId));
      expect(po.some((t) => top8.has(t.homeId) || top8.has(t.awayId))).toBe(false);
      const out = new Set(table.slice(24).map((r) => r.teamId));
      expect(ties.some((t) => out.has(t.homeId) || out.has(t.awayId))).toBe(false);
      const final = ties.at(-1)!;
      expect(final.legs).toHaveLength(1);
    }
    // League tables are not affected by European matches.
    expect(computeStandings(after.teams, after.fixtures, 'it1', after.meta.season).every((r) => r.played === 38)).toBe(true);
    const uefa = after.teams.map((t) => t.finances.ledger.uefa);
    expect(Math.max(...uefa)).toBeGreaterThan(EUROPE.prizes.ucl.start * 2);
  });

  it('archives the winners, qualifies the holders and records each club season', () => {
    const s = structuredClone(after);
    finishSeason(s);
    expect(s.europe).toHaveLength(3);
    const holder = s.europe.find((e) => e.compId === 'ucl')!.winnerId;
    const next = qualifyEurope(s, s.meta.season);
    if (s.teams[holder].leagueId.endsWith('1')) expect(next.get('ucl')).toContain(holder);
    expect(s.teams.find((t) => t.leagueId === 'it1')!.record?.at(-1)?.position).toBeGreaterThan(0);
    startSeason(s);
    expect(s.competitions.filter((c) => c.type === 'europe' && c.season === s.meta.season)).toHaveLength(3);
  }, 120_000);

});

describe('revenues on the real model', () => {
  it('shares TV money: equal part, merit and audience', () => {
    const g = small('tv');
    const league = g.teams.filter((t) => t.leagueId === 'it1');
    const pool = league.reduce((s, t) => s + tvIncome(t), 0);
    distributeTv(g);
    const total = league.reduce((s, t) => s + (t.finances.tvDeal ?? 0), 0);
    expect(total).toBeGreaterThan(pool * 0.9);
    expect(total).toBeLessThan(pool * 1.1);
    // Same club, better position last season = more money.
    const t = league[5];
    t.record = [{ season: 2026, leagueId: 'it1', level: 1, position: 1, size: 20 }];
    distributeTv(g);
    const first = t.finances.tvDeal!;
    t.record = [{ season: 2026, leagueId: 'it1', level: 1, position: 20, size: 20 }];
    distributeTv(g);
    expect(first).toBeGreaterThan(t.finances.tvDeal!);
  });

  it('fines clubs in Europe that spend too much on wages (financial fair play)', () => {
    const g = small('ffp');
    const a = g.teams[1];
    const b = g.teams[2];
    for (const t of [a, b]) {
      t.finances.ledger = { ...emptyLedger(), tv: 10_000_000, wages: 12_000_000 };
    }
    rollLedgers(g, new Set([a.id]));
    expect(a.finances.ledger.fines).toBeGreaterThan(0);
    expect(b.finances.ledger.fines).toBe(0);
  });
});

describe('training', () => {
  it('makes a practised formation more effective and an unknown one weaker', () => {
    const g = small('allenamento');
    const t = g.teams[0];
    const f = t.tactics.formation;
    const other = f === '3-5-2' ? '4-4-2' : '3-5-2';
    expect(familiarity(t, f)).toBe(100);
    expect(unitBoost(t, other).attack).toBeLessThan(unitBoost(t, f).attack);
    const before = familiarity(t, other);
    practiseFormation(t, other);
    expect(familiarity(t, other)).toBeGreaterThan(before);
  });

});

describe('national teams', () => {
  it('calls up the best players at international breaks and plays matches', () => {
    const g = small('nazionali');
    const it = callUp(g, 'it');
    expect(it.length).toBeGreaterThan(11);
    const day = INTL.breaks[0];
    while ((nextDay(g) ?? 99) <= day) playDay(g);
    expect(g.intl.matches.length).toBeGreaterThan(10);
    const capped = Object.values(g.players).filter((p) => (p.caps ?? 0) > 0);
    expect(capped.length).toBeGreaterThan(50);
    expect(g.intl.nations.it.squad.length).toBeGreaterThan(11);
    // Called-up players are a little tired: nobody stays fully fresh.
    expect(internationalBreak(g, 999)).toEqual([]);
  });

  it('plays the summer tournaments on the four-year cycle', () => {
    const g = small('mondiale');
    g.meta.season = 2029; // World Cup in the summer of 2030
    const t = summerTournaments(g);
    expect(t.map((x) => x.id)).toEqual(['wc']);
    expect(t[0].winnerId).toBeTruthy();
    expect(g.intl.nations[t[0].winnerId].titles).toHaveLength(1);
    g.meta.season = 2027; // Euro and Copa América in 2028
    expect(summerTournaments(g).map((x) => x.id)).toEqual(['euro', 'copa']);
  });
});

describe('transfer history', () => {
  it('keeps every move in the player history', () => {
    const g = small('storia');
    const p = squadOf(g, 3)[0];
    transferPlayer(g, p, 4, 1_000_000);
    transferPlayer(g, p, null, 0);
    expect(p.moves).toHaveLength(2);
    expect(p.moves![0]).toMatchObject({ fromTeamId: 3, toTeamId: 4, fee: 1_000_000 });
    expect(p.moves![1].toTeamId).toBeNull();
  });

});

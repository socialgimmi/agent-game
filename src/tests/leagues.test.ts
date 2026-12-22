import { describe, expect, it } from 'vitest';
import { autoTactics } from '../engine/ai/lineup';
import { FINANCE } from '../engine/config';
import {
  attendance,
  chooseSponsor,
  loanCapacity,
  repayLoan,
  seasonTicketDemand,
  takeLoan,
  upgradeTraining,
} from '../engine/finance/finance';
import { generateSquad } from '../engine/generator/world';
import { createGame, squadOf } from '../engine/league/game';
import { playDay, playToEnd } from '../engine/league/round';
import { computeStandings } from '../engine/league/standings';
import { leagueEcon, wageFactor } from '../engine/leagues/economy';
import { dayOfRound, LEAGUE_BY_ID, leagueRounds, SEASON_DAYS, zonesOf } from '../engine/leagues/leagues';
import { offerRenewal, renewalAsk } from '../engine/market/contracts';
import { joiningSalary } from '../engine/market/transfers';
import { sideFromTactics } from '../engine/match/prepare';
import { quickSimulateMatch } from '../engine/match/quick';
import { simulateMatch } from '../engine/match/simulate';
import { playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { finishSeason, startSeason } from '../engine/season/offseason';
import type { GameState, StandingRow } from '../engine/types';

const game = (seed: string, leagues: string[]) => {
  const g = createGame({ seed, managerName: 'Test', userTeamId: 0, saveId: 'test', now: 0, leagues });
  g.teams[0].tactics.autoLineup = true;
  return g;
};

function finalTables(g: GameState): Map<string, StandingRow[]> {
  const m = new Map<string, StandingRow[]>();
  for (const c of g.competitions.filter((x) => x.season === g.meta.season)) m.set(c.id, computeStandings(g.teams, g.fixtures, c.id, g.meta.season));
  return m;
}

describe('calendar', () => {
  it('spreads every league over the shared matchdays, ending on the same day', () => {
    for (const id of ['it1', 'en2', 'hr1', 'gr1']) {
      const l = LEAGUE_BY_ID[id];
      const days = Array.from({ length: leagueRounds(l) }, (_, i) => dayOfRound(l, i + 1));
      expect(new Set(days).size, id).toBe(days.length);
      expect(days[0]).toBe(1);
      expect(days[days.length - 1]).toBe(SEASON_DAYS);
    }
  });

  it('plays the real number of rounds (Croatia meets four times, Championship 46 rounds)', () => {
    const g = game('giri', ['hr1', 'gr1']);
    playToEnd(g);
    const t = finalTables(g);
    expect(t.get('hr1')![0].played).toBe(36);
    expect(t.get('gr1')![0].played).toBe(26);
  }, 30_000);
});

describe('promotion and relegation', () => {
  it('Italy: 3 down from A, 2 + playoff up from B; 4 down from B (playout), 3 group winners + playoff up from C', () => {
    const g = game('italia', ['it1', 'it2', 'it3']);
    playToEnd(g);
    const tables = finalTables(g);
    const a = tables.get('it1')!;
    const b = tables.get('it2')!;
    finishSeason(g);
    const league = (id: number) => g.teams[id].leagueId;
    for (const r of a.slice(-3)) expect(league(r.teamId)).toBe('it2');
    for (const r of a.slice(0, 17)) expect(league(r.teamId)).toBe('it1');
    for (const r of b.slice(0, 2)) expect(league(r.teamId)).toBe('it1');
    for (const r of b.slice(-3)) expect(league(r.teamId)).toBe('it3');
    for (const g2 of ['A', 'B', 'C']) expect(league(tables.get(`it3-${g2}`)![0].teamId)).toBe('it2');
    expect(g.teams.filter((t) => t.leagueId === 'it1')).toHaveLength(20);
    expect(g.teams.filter((t) => t.leagueId === 'it2')).toHaveLength(20);
    expect(g.teams.filter((t) => t.leagueId === 'it3')).toHaveLength(60);
    for (const grp of ['A', 'B', 'C']) expect(g.teams.filter((t) => t.leagueId === 'it3' && t.group === grp)).toHaveLength(20);
    const bSummary = g.history.find((h) => h.competitionId === 'it2')!;
    expect(bSummary.promoted).toHaveLength(3);
    expect(bSummary.relegated).toHaveLength(4);
    expect(bSummary.playoffs.map((p) => p.name)).toEqual(expect.arrayContaining(['Playoff Serie B', 'Playout Serie B']));
    // Relegated clubs get a parachute payment.
    expect(g.teams[a[19].teamId].finances.parachute).toBeGreaterThan(0);
  }, 60_000);

  it('Germany: 2 down + relegation playoff between 16th and the 3rd of the second division', () => {
    const g = game('germania', ['de1', 'de2']);
    playToEnd(g);
    const t = finalTables(g);
    const top = t.get('de1')!;
    const second = t.get('de2')!;
    finishSeason(g);
    const rec = g.history.find((h) => h.competitionId === 'de1')!.playoffs[0];
    expect(rec.name).toBe('Relegationsspiel');
    expect(rec.ties[0].legs).toHaveLength(2);
    const pair = [top[15].teamId, second[2].teamId];
    expect(pair).toContain(rec.winnerId);
    expect(g.teams[rec.winnerId].leagueId).toBe('de1');
    expect(g.teams.filter((x) => x.leagueId === 'de1')).toHaveLength(18);
  }, 30_000);

  it('England: playoff among 3rd-6th with a single final', () => {
    const g = game('inghilterra', ['en1', 'en2']);
    playToEnd(g);
    const second = finalTables(g).get('en2')!;
    finishSeason(g);
    const rec = g.history.find((h) => h.competitionId === 'en2')!.playoffs[0];
    expect(rec.ties).toHaveLength(3);
    expect(rec.ties[2].round).toBe('Finale');
    expect(rec.ties[2].legs).toHaveLength(1);
    expect(second.slice(2, 6).map((r) => r.teamId)).toContain(rec.winnerId);
    expect(g.teams[rec.winnerId].leagueId).toBe('en1');
  }, 30_000);

  it('colours the table zones from the rules', () => {
    const z = zonesOf('it2');
    expect(z(1, 20)).toBe('promotion');
    expect(z(5, 20)).toBe('playoff');
    expect(z(16, 20)).toBe('playout');
    expect(z(20, 20)).toBe('relegation');
    expect(zonesOf('nl1')(18, 18)).toBeNull(); // single division: no relegation
  });
});

describe('quick simulation', () => {
  it('matches the full engine statistics', () => {
    const run = (sim: typeof simulateMatch) => {
      const rng = Rng.fromSeed('confronto');
      let goals = 0;
      let home = 0;
      let n = 0;
      for (let s = 0; s < 5; s++) {
        let id = 1;
        const a = generateSquad(Rng.fromSeed(`qa${s}`), 1, 64 + s * 3, 2027, () => id++);
        const b = a.map((p) => ({ ...p, id: p.id + 10_000, teamId: 2 }));
        const all = Object.fromEntries([...a, ...b].map((p) => [p.id, p]));
        const A = sideFromTactics(1, autoTactics(a, '4-4-2', false), all);
        const B = sideFromTactics(2, autoTactics(b, '4-4-2', false), all);
        for (let k = 0; k < 300; k++) {
          const m = sim(A, B, rng.fork(n), { fixtureId: 1, competitionId: 'x', season: 2027, round: 1 });
          goals += m.homeGoals + m.awayGoals;
          if (m.homeGoals > m.awayGoals) home++;
          n++;
        }
      }
      return { goals: goals / n, home: home / n };
    };
    const full = run(simulateMatch);
    const quick = run(quickSimulateMatch);
    expect(Math.abs(full.goals - quick.goals)).toBeLessThan(0.2);
    expect(Math.abs(full.home - quick.home)).toBeLessThan(0.05);
  });

  it('keeps detailed reports only for the user league', () => {
    const g = game('resoconti', ['it1', 'it2']);
    playDay(g);
    const ids = Object.keys(g.results).map(Number);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(g.fixtures.find((f) => f.id === id)!.competitionId).toBe('it1');
    expect(g.fixtures.filter((f) => f.competitionId === 'it2' && f.result !== null).length).toBeGreaterThan(0);
  });
});

describe('league economies', () => {
  it('scales wages with the league: the same player asks more to join a richer league', () => {
    const g = game('stipendi', ['it1', 'it2']);
    const p = squadOf(g, 25).sort((a, b) => playerOvr(b) - playerOvr(a))[0];
    const seriaA = g.teams.find((t) => t.leagueId === 'it1')!.id;
    const serieB = g.teams.find((t) => t.leagueId === 'it2' && t.id !== p.teamId)!.id;
    expect(joiningSalary(g, p, seriaA)).toBeGreaterThan(joiningSalary(g, p, serieB));
    expect(wageFactor(leagueEcon('en1'))).toBeGreaterThan(wageFactor(leagueEcon('it1')));
    expect(wageFactor(leagueEcon('it3'))).toBeLessThan(0.3);
  });

  it('sells season tickets, pays sponsors, lends money with interest, improves training', () => {
    const g = game('finanza', ['it1']);
    const t = g.teams[0];
    const f = t.finances;
    // Loans: capacity, money in, repaid daily with interest.
    const cap = loanCapacity(t);
    expect(cap).toBeGreaterThan(0);
    expect(takeLoan(g, 0, cap * 2).ok).toBe(false);
    const cash = f.cash;
    expect(takeLoan(g, 0, Math.round(cap / 2)).ok).toBe(true);
    expect(f.cash).toBeGreaterThan(cash);
    const remaining = f.bankLoan!.remaining;
    playDay(g);
    expect(f.bankLoan!.remaining).toBeLessThan(remaining);
    expect(f.ledger.interest).toBeGreaterThan(0);
    f.cash += 1e9;
    expect(repayLoan(g, 0).ok).toBe(true);
    expect(f.bankLoan).toBeNull();
    // Training centre.
    const level = f.trainingLevel;
    if (level < 5) {
      expect(upgradeTraining(g, 0).ok).toBe(true);
      expect(f.trainingLevel).toBe(level + 1);
    }
    // Next season: sponsor offers, season tickets sold at the start.
    playToEnd(g);
    finishSeason(g);
    expect(f.sponsorOffers.length).toBe(FINANCE.sponsorOffers);
    expect(chooseSponsor(g, 0, 1).ok).toBe(true);
    expect(f.sponsor).not.toBeNull();
    const demand = seasonTicketDemand(t);
    startSeason(g);
    expect(f.seasonTicketHolders).toBeGreaterThan(0);
    expect(f.seasonTicketHolders).toBeLessThanOrEqual(f.stadiumCapacity * FINANCE.seasonTicketMaxShare);
    expect(Math.abs(f.seasonTicketHolders - demand)).toBeLessThan(demand * 0.5 + 10);
    expect(f.ledger.seasonTickets).toBeGreaterThan(0);
    expect(attendance(t)).toBeGreaterThanOrEqual(f.seasonTicketHolders * 0.99);
  }, 60_000);

  it('players walk away from renewal talks after too many lowball offers', () => {
    const g = game('rinnovi', ['it1']);
    const p = squadOf(g, 0)[2];
    p.contract.expiresSeason = g.meta.season;
    g.teams[0].finances.wageBudget = 1e9;
    const ask = renewalAsk(g, p);
    let res;
    for (let i = 0; i < 6; i++) res = offerRenewal(g, p.id, Math.round(ask * 0.3), 2);
    expect(res).toMatchObject({ ok: false, reason: 'refused' });
    expect(offerRenewal(g, p.id, ask * 2, 2)).toMatchObject({ ok: false, reason: 'refused' });
  });
});

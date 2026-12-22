import { describe, expect, it } from 'vitest';
import { FINANCE, TRAINING, YOUTH } from '../engine/config';
import {
  attendance,
  clubPayroll,
  expandStadium,
  expansionCost,
  ledgerExpenses,
  ledgerIncome,
  projectedRevenue,
  referenceTicketPrice,
  upgradeMerch,
  upgradeYouth,
} from '../engine/finance/finance';
import { squadOf, youthOf } from '../engine/league/game';
import { teamEcon } from '../engine/leagues/economy';
import { SEASON_DAYS } from '../engine/leagues/leagues';
import { playDay, playToEnd } from '../engine/league/round';
import { playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { finishSeason, startSeason } from '../engine/season/offseason';
import type { GameState } from '../engine/types';
import { promoteToFirstTeam, trainPlayer } from '../engine/youth/academy';
import { makeYouthPlayer } from '../engine/youth/intake';
import { takeClient, testGame } from './helpers';

const newGame = (seed: string) => testGame(seed, ['it1', 'it2']);

describe('club economy', () => {
  it('sets up realistic finances by club size', () => {
    const g = newGame('soldi');
    const serieA = g.teams.filter((t) => t.leagueId === 'it1').sort((a, b) => b.reputation - a.reputation);
    const big = serieA[0];
    const small = serieA[serieA.length - 1];
    // Without European cups (Italian leagues only) the gap depends on the generated reputations: ~2.1-2.7.
    expect(projectedRevenue(big)).toBeGreaterThan(projectedRevenue(small) * 2);
    for (const t of g.teams) {
      // Revenue covers the wage bill with a margin, but not too much (the TV equal share helps small clubs).
      const ratio = projectedRevenue(t) / clubPayroll(g, t.id);
      expect(ratio, t.name).toBeGreaterThan(0.75);
      expect(ratio, t.name).toBeLessThan(3.5);
      expect(t.finances.ticketPrice).toBe(referenceTicketPrice(t.reputation, teamEcon(t)));
      expect(attendance(t)).toBeLessThanOrEqual(t.finances.stadiumCapacity);
    }
  });

  it('collects gate receipts at home and pays wages every round', () => {
    const g = newGame('incassi');
    const before = g.teams.map((t) => t.finances.cash);
    playDay(g);
    const home = new Set(g.fixtures.filter((f) => f.round === 1 && !f.competitionId.startsWith('cup-')).map((f) => f.homeId));
    for (const t of g.teams) {
      const L = t.finances.ledger;
      expect(L.homeGames).toBe(home.has(t.id) ? 1 : 0);
      expect(L.tickets > 0).toBe(home.has(t.id));
      expect(L.tv).toBeGreaterThan(0);
      expect(L.merch).toBeGreaterThan(0);
      // The summer market is still open after round 1: wages may have changed slightly since.
      expect(L.wages / (clubPayroll(g, t.id) / SEASON_DAYS)).toBeGreaterThan(0.75);
      expect(L.wages / (clubPayroll(g, t.id) / SEASON_DAYS)).toBeLessThan(1.3);
      // Season tickets were cashed in before the first round.
      expect(t.finances.cash).toBeCloseTo(before[t.id] + ledgerIncome(L) - L.seasonTickets - ledgerExpenses(L), -1);
    }
  });

  it('expands the stadium for next season and upgrades facilities', () => {
    const g = newGame('stadio');
    const t = g.teams[0];
    t.finances.cash = 100_000_000;
    const cap = t.finances.stadiumCapacity;
    expect(expandStadium(g, 0)).toEqual({ ok: true, cost: expansionCost() });
    expect(expandStadium(g, 0).ok).toBe(false); // already building
    expect(t.finances.stadiumCapacity).toBe(cap);
    const merch = t.finances.merchLevel;
    expect(upgradeMerch(g, 0).ok).toBe(true);
    expect(t.finances.merchLevel).toBe(merch + 1);
    const youth = t.finances.youthLevel;
    expect(upgradeYouth(g, 0).ok).toBe(true);
    expect(t.finances.youthLevel).toBe(youth + 1);
    t.finances.cash = 0;
    expect(upgradeMerch(g, 0)).toMatchObject({ ok: false });
    playToEnd(g);
    finishSeason(g);
    expect(t.finances.stadiumCapacity).toBe(cap + FINANCE.expansionSeats);
  }, 30_000);
});

describe('youth academy', () => {
  it('trains academy players: better academies grow faster', () => {
    const grow = (level: number) => {
      const rng = Rng.fromSeed(`train-${level}`);
      let gain = 0;
      for (let i = 0; i < 150; i++) {
        const p = makeYouthPlayer(rng, { id: i, teamId: 0, level: 70, youthLevel: 1, season: 2027, role: 'ATT' });
        const before = playerOvr(p);
        for (let s = 0; s < 9; s++) trainPlayer(p, level, 2027, 9, rng);
        gain += playerOvr(p) - before;
      }
      return gain / 150;
    };
    expect(grow(1)).toBeGreaterThan(2);
    expect(grow(5)).toBeGreaterThan(grow(1));
    expect(TRAINING.levelGrowth[5]).toBeGreaterThan(TRAINING.levelGrowth[1]);
  });

  it('promotes players; a client waits for his agent to agree the first contract', () => {
    const g = newGame('vivaio');
    const [kid, client] = youthOf(g, 0);
    const size = squadOf(g, 0).length;
    expect(promoteToFirstTeam(g, kid.id).ok).toBe(true);
    expect(kid.squad).toBe('senior');
    expect(kid.firstPro).toBeUndefined();
    expect(squadOf(g, 0).length).toBe(size + 1);
    takeClient(g, client);
    expect(promoteToFirstTeam(g, client.id).ok).toBe(true);
    expect(client.firstPro).toBe(true);
  });

  it('keeps academies alive across seasons', () => {
    const g: GameState = newGame('vivaio-stagioni');
      const firstIds = new Set(Object.keys(g.players).map(Number));
    playToEnd(g);
    finishSeason(g);
    startSeason(g);
    for (const t of g.teams) {
      const academy = youthOf(g, t.id);
      expect(academy.length).toBeLessThanOrEqual(YOUTH.squadMax);
      expect(academy.every((p) => g.meta.season - p.birthYear < YOUTH.graduationAge)).toBe(true);
    }
    // New talents arrived at (nearly) every club; some were promoted at once.
    const renewed = g.teams.filter((t) => youthOf(g, t.id).some((p) => !firstIds.has(p.id))).length;
    expect(renewed).toBeGreaterThan(g.teams.length * 0.7);
  }, 30_000);
});

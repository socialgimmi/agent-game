import { describe, expect, it } from 'vitest';
import { GENERATION, MARKET, TRANSFERS } from '../engine/config';
import { squadOf } from '../engine/league/game';
import { nextDay, playDay, playToEnd } from '../engine/league/round';
import { cpuMarketDay } from '../engine/market/cpu';
import { askingPrice, transferPlayer } from '../engine/market/transfers';
import { replenishSquad } from '../engine/market/squad';
import { windowStatus } from '../engine/market/window';
import { playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { advanceMarketDay, finishSeason } from '../engine/season/offseason';
import { takeClient, testGame } from './helpers';

const newGame = (seed: string) => testGame(seed, ['it1', 'it2']);

describe('transfer windows', () => {
  it('opens in summer, early season and winter only', () => {
    const g = newGame('finestre');
    expect(windowStatus(g)).toMatchObject({ open: true, name: 'estiva' });
    while ((nextDay(g) ?? 99) <= MARKET.summerTailRounds) playDay(g);
    expect(windowStatus(g).open).toBe(false);
    expect(cpuMarketDay(g, Rng.fromSeed('chiuso')).cpuDeals).toBe(0);
    while ((nextDay(g) ?? 99) < MARKET.winterFrom) playDay(g);
    expect(windowStatus(g)).toMatchObject({ open: true, name: 'invernale' });
  }, 30_000);
});

describe('market activity of the clubs', () => {
  it('values key players more than listed reserves', () => {
    const g = newGame('valore');
    const squad = squadOf(g, 5).sort((a, b) => playerOvr(b) - playerOvr(a));
    const star = squad[0];
    const reserve = squad[squad.length - 1];
    expect(askingPrice(g, star) / star.value).toBeGreaterThan(askingPrice(g, reserve) / reserve.value);
    reserve.transferListed = true;
    expect(askingPrice(g, reserve)).toBeLessThan(reserve.value);
  });

  it('trades players between clubs, but never the clients of the agent', () => {
    const g = newGame('cpu');
    const own = g.teams.flatMap((t) => squadOf(g, t.id).sort((a, b) => playerOvr(a) - playerOvr(b)).slice(0, 4));
    for (const p of own) takeClient(g, p);
    const clubs = own.map((p) => p.teamId);
    let deals = 0;
    for (let d = 0; d < 6; d++) {
      g.meta.marketDay++;
      deals += cpuMarketDay(g, Rng.fromSeed(`day-${d}`)).cpuDeals;
    }
    expect(deals).toBeGreaterThan(2);
    expect(own.map((p) => p.teamId)).toEqual(clubs);
  });

  it('runs summer market days during the off-season', () => {
    const g = newGame('estate');
    playToEnd(g);
    finishSeason(g);
    const before = g.meta.marketDay;
    advanceMarketDay(g);
    expect(g.meta.marketDay).toBe(before + 1);
    for (const t of g.teams) expect(squadOf(g, t.id).length).toBeLessThanOrEqual(GENERATION.maxRoster + 2);
  }, 30_000);
});

describe('squad depth', () => {
  it('clubs replace whoever leaves', () => {
    const g = newGame('profondita');
    for (let t = 1; t <= 12; t++) {
      for (let k = 0; k < 4; k++) {
        const p = squadOf(g, t).sort((a, b) => playerOvr(a) - playerOvr(b))[3];
        transferPlayer(g, p, null, 0);
        replenishSquad(g, t);
      }
      expect(squadOf(g, t).length).toBeGreaterThanOrEqual(TRANSFERS.cpuRefillTo);
      expect(squadOf(g, t).filter((x) => x.role === 'POR').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('squads stay deep through a whole season of market activity', () => {
    const g = newGame('profondita-stagione');
    playToEnd(g);
    finishSeason(g);
    for (let i = 0; i < 4; i++) advanceMarketDay(g);
    const sizes = g.teams.map((t) => squadOf(g, t.id).length);
    const short = sizes.filter((n) => n <= TRANSFERS.cpuSaleFloor).length;
    expect(short / sizes.length).toBeLessThan(0.03);
  }, 120_000);
});

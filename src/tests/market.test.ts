import { describe, expect, it } from 'vitest';
import { GENERATION, MARKET, TRANSFERS } from '../engine/config';
import { createGame, squadOf } from '../engine/league/game';
import { nextDay, playDay, playToEnd } from '../engine/league/round';
import { cpuMarketDay } from '../engine/market/cpu';
import {
  acceptCounter,
  acceptIncoming,
  acceptProposal,
  addOffer,
  askingPrice,
  concede,
  freeAgentAsk,
  negotiateFreeAgent,
  counterIncoming,
  loanOut,
  makeBid,
  quickSale,
  rejectIncoming,
  requestLoan,
  toggleShortlist,
  toggleTransferList,
  userInbox,
} from '../engine/market/negotiation';
import { joiningSalary, rankInSquad, releasePlayer, signFreeAgent } from '../engine/market/transfers';
import { windowStatus } from '../engine/market/window';
import { playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { advanceMarketDay, finishSeason } from '../engine/season/offseason';
import type { GameState, Player } from '../engine/types';

const newGame = (seed: string) => {
  const g = createGame({ seed, managerName: 'Test', userTeamId: 0, saveId: 'test', now: 0, leagues: ['it1', 'it2'] });
  g.teams[0].tactics.autoLineup = true;
  g.teams[0].finances.cash = 300_000_000;
  g.teams[0].finances.wageBudget = 500_000_000;
  return g;
};

/** A CPU player that is not among his club's key players. */
function benchPlayer(g: GameState, preferred: number): Player {
  // A club with a large enough squad to sell (the minimum is 22).
  let teamId = preferred;
  while (squadOf(g, teamId).length <= 23) teamId++;
  return squadOf(g, teamId).filter((p) => p.role !== 'POR').sort((a, b) => playerOvr(a) - playerOvr(b))[3];
}

describe('transfer windows', () => {
  it('opens in summer, early season and winter only', () => {
    const g = newGame('finestre');
    expect(windowStatus(g)).toMatchObject({ open: true, name: 'estiva' });
    while ((nextDay(g) ?? 99) <= MARKET.summerTailRounds) playDay(g);
    expect(windowStatus(g).open).toBe(false);
    const p = benchPlayer(g, 3);
    expect(makeBid(g, p.id, p.value * 3, 10_000_000)).toMatchObject({ result: 'rejected', reason: 'Il mercato è chiuso.' });
    // Free agents can always be signed.
    const fa = Object.values(g.players).find((x) => x.teamId === null && !x.retired)!;
    expect(signFreeAgent(g, 0, fa.id).ok).toBe(true);
    while ((nextDay(g) ?? 99) < MARKET.winterFrom) playDay(g);
    expect(windowStatus(g)).toMatchObject({ open: true, name: 'invernale' });
  }, 30_000);
});

describe('user bids', () => {
  it('haggles: clubs sell below the asking price and come down step by step', () => {
    const g = newGame('offerte');
    const p = benchPlayer(g, 3);
    const seller = p.teamId!;
    const ask = askingPrice(g, p);
    const salary = joiningSalary(g, p, 0) * 2;
    // A first offer below the hidden reserve gets a counter between offer and asking price.
    const first = makeBid(g, p.id, Math.round(ask * 0.72), salary);
    expect(first.result).toBe('countered');
    if (first.result !== 'countered') return;
    expect(first.counterFee).toBeLessThanOrEqual(ask);
    const reserve = first.offer.reserve!;
    expect(reserve).toBeLessThan(ask);
    expect(reserve).toBeGreaterThan(ask * 0.75);
    // Raising the offer makes them come down further.
    const second = makeBid(g, p.id, Math.round(reserve * 0.95), salary);
    if (second.result === 'countered') expect(second.counterFee).toBeLessThan(first.counterFee);
    // Paying the reserve (below the asking price) closes the deal.
    const done = makeBid(g, p.id, reserve, salary);
    expect(done.result).toBe('done');
    expect(p.teamId).toBe(0);
    expect(g.teams[seller].finances.ledger.transfersIn).toBe(reserve);
  });

  it('breaks off talks after repeated lowball offers', () => {
    const g = newGame('offerte-basse');
    const p = benchPlayer(g, 5);
    const ask = askingPrice(g, p);
    let last;
    for (let i = 0; i < 4; i++) last = makeBid(g, p.id, Math.round(ask * 0.2), joiningSalary(g, p, 0) * 2);
    expect(last).toMatchObject({ result: 'rejected' });
    expect(makeBid(g, p.id, ask * 2, joiningSalary(g, p, 0) * 2)).toMatchObject({ result: 'rejected' }); // cooling down
  });

  it('accepts the club counter-offer', () => {
    const g = newGame('controfferta');
    const p = benchPlayer(g, 6);
    const ask = askingPrice(g, p);
    const counter = makeBid(g, p.id, Math.round(ask * 0.74), joiningSalary(g, p, 0) * 2);
    expect(counter.result, JSON.stringify((counter as { reason?: string }).reason)).toBe('countered');
    const done = acceptCounter(g, counter.offer!.id);
    expect(done.result).toBe('done');
    expect(p.teamId).toBe(0);
  });

  it('asks for a better salary when the offer is too low', () => {
    const g = newGame('stipendio');
    const p = benchPlayer(g, 4);
    const res = makeBid(g, p.id, askingPrice(g, p), Math.round(joiningSalary(g, p, 0) * 0.8));
    expect(res.result, JSON.stringify((res as { reason?: string }).reason)).toBe('salary');
    if (res.result !== 'salary') return;
    expect(acceptCounter(g, res.offer.id, res.salaryAsk).result).toBe('done');
    expect(p.contract.salary).toBe(res.salaryAsk);
  });

  it('values key players more', () => {
    const g = newGame('valore');
    const squad = squadOf(g, 5).sort((a, b) => playerOvr(b) - playerOvr(a));
    const star = squad[0];
    const reserve = squad[squad.length - 1];
    expect(askingPrice(g, star) / star.value).toBeGreaterThan(askingPrice(g, reserve) / reserve.value);
    reserve.transferListed = true;
    expect(askingPrice(g, reserve)).toBeLessThan(reserve.value);
  });
});

describe('CPU market activity', () => {
  it('sends offers and proposals to the user and trades between CPU clubs', () => {
    const g = newGame('cpu');
    for (const p of squadOf(g, 0).slice(0, 6)) toggleTransferList(g, p.id);
    let offers = 0;
    let proposals = 0;
    let deals = 0;
    for (let d = 0; d < 6; d++) {
      g.meta.marketDay++;
      const r = cpuMarketDay(g, Rng.fromSeed(`day-${d}`));
      offers += r.offersToUser;
      proposals += r.proposals;
      deals += r.cpuDeals;
    }
    expect(offers).toBeGreaterThan(2);
    expect(proposals).toBeGreaterThan(0);
    expect(deals).toBeGreaterThan(2);
    expect(userInbox(g).length).toBeGreaterThan(0);
  });

  it('lets the user accept, reject and counter offers', () => {
    const g = newGame('risposte');
    const [a, b, c] = squadOf(g, 0).filter((p) => p.role !== 'POR').slice(0, 3);
    g.teams[7].finances.cash = 200_000_000;
    g.teams[7].finances.wageBudget = 500_000_000;
    const mk = (p: Player, fee: number) =>
      addOffer(g, { kind: 'transfer', playerId: p.id, buyerId: 7, sellerId: 0, fee, salary: p.contract.salary, status: 'pending', reserve: Math.round(p.value * 1.2), patience: 1 });
    const cash = g.teams[0].finances.cash;
    const o1 = mk(a, 1_000_000);
    expect(acceptIncoming(g, o1.id).result).toBe('sold');
    expect(a.teamId).toBe(7);
    expect(g.teams[0].finances.cash).toBe(cash + 1_000_000);
    const o2 = mk(b, 1_000_000);
    rejectIncoming(g, o2.id);
    expect(b.teamId).toBe(0);
    expect(g.offers.find((o) => o.id === o2.id)!.status).toBe('rejected');
    // Asking far too much: they walk away; a bit too much: they raise their offer; within their maximum: sold.
    const o3 = mk(c, Math.round(c.value * 0.9));
    expect(counterIncoming(g, o3.id, c.value * 5).result).toBe('withdrawn');
    const o4 = mk(c, Math.round(c.value * 0.9));
    const raise = counterIncoming(g, o4.id, Math.round(c.value * 1.4));
    expect(raise.result).toBe('countered');
    const raised = g.offers.find((o) => o.id === o4.id)!.fee;
    expect(raised).toBeGreaterThan(c.value * 0.9);
    expect(raised).toBeLessThanOrEqual(c.value * 1.2);
    expect(counterIncoming(g, o4.id, Math.round(c.value * 1.15)).result).toBe('sold');
  });

  it('lets the user buy a proposed player', () => {
    const g = newGame('proposte');
    const p = benchPlayer(g, 9);
    const o = addOffer(g, { kind: 'transfer', playerId: p.id, buyerId: 0, sellerId: 9, fee: askingPrice(g, p), salary: 0, status: 'pending', proposal: true });
    expect(acceptProposal(g, o.id).result).toBe('done');
    expect(p.teamId).toBe(0);
  });

  it('expires old offers', () => {
    const g = newGame('scadenza');
    const p = squadOf(g, 0)[3];
    const o = addOffer(g, { kind: 'transfer', playerId: p.id, buyerId: 2, sellerId: 0, fee: 1, salary: 1, status: 'pending' });
    g.meta.marketDay += MARKET.offerLifetimeDays + 1;
    cpuMarketDay(g, Rng.fromSeed('x'));
    expect(g.offers.find((x) => x.id === o.id)!.status).toBe('expired');
  });
});

describe('loans', () => {
  it('borrows a reserve, refuses key players, and returns loans at season end', () => {
    const g = newGame('prestiti');
    const squad = squadOf(g, 6).sort((a, b) => playerOvr(b) - playerOvr(a));
    expect(requestLoan(g, squad[0].id).ok).toBe(false);
    const reserve = squad.find((p) => rankInSquad(g, p) > MARKET.loanMinRank && p.role !== 'POR')!;
    expect(requestLoan(g, reserve.id).ok).toBe(true);
    expect(reserve.teamId).toBe(0);
    expect(reserve.loan).toMatchObject({ fromTeamId: 6 });
    // Lend one of ours.
    const mine = squadOf(g, 0).filter((p) => !p.loan && p.role !== 'POR').sort((a, b) => playerOvr(a) - playerOvr(b))[2];
    const out = loanOut(g, mine.id);
    if (out.ok) expect(mine.loan).toMatchObject({ fromTeamId: 0 });
    expect(releasePlayer(g, reserve.id).ok).toBe(false); // not ours
    playToEnd(g);
    finishSeason(g);
    expect(reserve.retired || reserve.teamId === 6).toBe(true);
    expect(reserve.loan ?? null).toBeNull();
    if (out.ok) expect(mine.retired || mine.teamId === 0).toBe(true);
  }, 30_000);
});

describe('user tools', () => {
  it('quick-sells, shortlists and lists players', () => {
    const g = newGame('strumenti');
    const p = squadOf(g, 0).sort((a, b) => playerOvr(b) - playerOvr(a))[2];
    toggleShortlist(g, 123);
    expect(g.shortlist).toContain(123);
    toggleShortlist(g, 123);
    expect(g.shortlist).not.toContain(123);
    toggleTransferList(g, p.id);
    expect(p.transferListed).toBe(true);
    const sold = quickSale(g, p.id);
    if (sold.ok) expect(p.teamId).not.toBe(0);
  });

  it('runs summer market days during the off-season', () => {
    const g = newGame('estate');
    playToEnd(g);
    const report = finishSeason(g);
    expect(report.cpuTransfers).toBeGreaterThanOrEqual(0);
    const before = g.meta.marketDay;
    advanceMarketDay(g);
    expect(g.meta.marketDay).toBe(before + 1);
    for (const t of g.teams.filter((t) => t.id !== 0)) expect(squadOf(g, t.id).length).toBeLessThanOrEqual(GENERATION.maxRoster);
  }, 30_000);
});

describe('player negotiations', () => {
  it('concedes gradually: a counter never jumps straight to the hidden limit', () => {
    const limit = 1_000_000;
    const first = concede(1_200_000, 300_000, limit, false);
    expect(first).toBeLessThan(1_200_000);
    expect(first).toBeGreaterThan(limit);
    // A serious offer gets a bigger step than a lowball one.
    expect(concede(1_200_000, 950_000, limit, false)).toBeLessThan(first);
    // Buyers raising their bid never pass their maximum.
    expect(concede(800_000, 5_000_000, limit, true)).toBeLessThanOrEqual(limit);
  });

  it('free agents have a margin below their request and counter lower offers', () => {
    const g = newGame('svincolati');
    const p = Object.values(g.players).find((x) => x.teamId === null && !x.retired && x.squad === 'senior')!;
    const ask = freeAgentAsk(g, p, 2);
    const low = negotiateFreeAgent(g, p.id, Math.round(ask * 0.8), 2);
    expect(['salary', 'done']).toContain(low.result);
    if (low.result === 'salary') {
      expect(low.salaryAsk).toBeLessThan(ask);
      expect(low.salaryAsk).toBeGreaterThanOrEqual(low.offer.salaryReserve!);
      // Accepting the current request signs him, below the original ask.
      const done = negotiateFreeAgent(g, p.id, low.salaryAsk, 2);
      expect(done.result).toBe('done');
    }
    expect(p.teamId).toBe(0);
    expect(p.contract.salary).toBeLessThan(ask);
  });

  it('free agents walk away after lowball offers', () => {
    const g = newGame('svincolati-bassi');
    const p = Object.values(g.players).find((x) => x.teamId === null && !x.retired && x.squad === 'senior')!;
    let last;
    for (let i = 0; i < 6; i++) last = negotiateFreeAgent(g, p.id, 1000, 2);
    expect(last).toMatchObject({ result: 'rejected' });
    expect(negotiateFreeAgent(g, p.id, freeAgentAsk(g, p) * 3, 2)).toMatchObject({ result: 'rejected' });
    expect(p.teamId).toBeNull();
  });
});

describe('squad depth', () => {
  it('CPU clubs can almost always sell: they replace whoever leaves', () => {
    const g = newGame('profondita');
    g.teams[0].finances.cash = 1e10;
    g.teams[0].finances.wageBudget = 1e10;
    // Buy two players from each of the first 12 CPU clubs, back to back.
    let blocked = 0;
    let bought = 0;
    for (let t = 1; t <= 12; t++) {
      for (let k = 0; k < 2; k++) {
        const p = squadOf(g, t)
          .filter((x) => x.role !== 'POR' && !x.loan)
          .sort((a, b) => playerOvr(a) - playerOvr(b))[5];
        const res = makeBid(g, p.id, askingPrice(g, p) * 2, joiningSalary(g, p, 0) * 3);
        if (res.result === 'done') {
          bought++;
          releasePlayer(g, p.id); // keep the user's squad below its maximum
        } else if (res.result === 'rejected' && res.reason.includes('rosa scenderebbe')) blocked++;
      }
      // The seller has refilled its squad and keeps two goalkeepers.
      expect(squadOf(g, t).length).toBeGreaterThanOrEqual(TRANSFERS.cpuRefillTo);
      expect(squadOf(g, t).filter((x) => x.role === 'POR').length).toBeGreaterThanOrEqual(2);
    }
    expect(blocked).toBe(0);
    expect(bought).toBeGreaterThan(20);
  });

  it('squads stay deep through a whole season of market activity', () => {
    const g = newGame('profondita-stagione');
    playToEnd(g);
    finishSeason(g);
    for (let i = 0; i < 4; i++) advanceMarketDay(g);
    const sizes = g.teams.filter((t) => t.id !== 0).map((t) => squadOf(g, t.id).length);
    const short = sizes.filter((n) => n <= TRANSFERS.cpuSaleFloor).length;
    expect(short / sizes.length).toBeLessThan(0.03);
  }, 120_000);
});

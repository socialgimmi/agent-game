import { describe, expect, it } from 'vitest';
import { AGENT, FEDERATION, LICENCES, MEDIA, RIVALS, SPONSORS } from '../engine/config';
import { mandateOf, seasonAccounts } from '../engine/agent/agent';
import { appeal, forgivePoints, isDoubleMandate, sanction, suspensionLeft } from '../engine/agent/federation';
import { giveInterview, mediaWeek, naturalFame, setSocial } from '../engine/agent/media';
import { searchObstacle, signOffer } from '../engine/agent/offers';
import { eventInfo, openEvent, peopleWeek, resolveEvent } from '../engine/agent/people';
import { approachPlayer } from '../engine/agent/approach';
import { approachChance, approachObstacle, assignOtherAgents, isMinor, isWithinReach, playerCountry } from '../engine/agent/recruit';
import { closeRivals, hasOtherAgent, hasPact, indemnityFor, leaveChance, otherMandateEnding, pactObstacle, proposePact, rivalById, rivalClients, rivalsNewSeason, rivalsWeek } from '../engine/agent/rivals';
import { raiseSponsor, searchSponsors, signSponsor, sponsorObstacle, sponsorsNewSeason, sponsorsWeek, sponsorValue } from '../engine/agent/sponsors';
import { absoluteWeek } from '../engine/agent/time';
import { squadOf } from '../engine/league/game';
import { ageOf, playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { parseSave, serializeSave } from '../engine/save';
import { type ContractOffer, type GameState, OTHER_AGENT, type Player, type SponsorOffer, USER_AGENT } from '../engine/types';
import { takeClient, testGame } from './helpers';

// Built once, then copied: a new world for every case would be slow.
const base = testGame('mercato', ['it4', 'it5']);
const world = (seed = 'mercato'): GameState => {
  const g = structuredClone(base);
  g.meta.seed = seed;
  g.agent.cash = 100_000;
  return g;
};
const adult = (g: GameState, p: Player) => !isMinor(g, p) && p.teamId !== null && p.squad === 'senior';
const free = (g: GameState, n = 1): Player[] => Object.values(g.players).filter((p) => p.agentId == null && adult(g, p) && isWithinReach(g, p)).slice(0, n);
const terms = { commission: AGENT.commissionDefault, years: 2 };
/** A client in the sights of a rival. */
function contested(seed: string, trust: number, extra = {}) {
  const g = world(seed);
  const [p] = free(g);
  const m = takeClient(g, p, { trust, ...extra });
  const r = g.agent.rivals[0];
  openEvent(g, m, 'rivale', { rivalId: r.id });
  return { g, p, m, r, e: g.agent.events[0] };
}

describe('rivals', () => {
  it('have different styles and real clients of their level', () => {
    const g = world();
    expect(new Set(g.agent.rivals.map((r) => r.style)).size).toBe(Object.keys(RIVALS.styles).length);
    expect(new Set(g.agent.rivals.map((r) => r.name)).size).toBe(g.agent.rivals.length);
    const locals = g.agent.rivals.filter((r) => r.country === 'it');
    const clients = locals.flatMap((r) => rivalClients(g, r.id).map((p) => ({ r, p })));
    expect(clients.length).toBeGreaterThan(5);
    for (const { r, p } of clients) {
      expect(playerCountry(g, p)).toBe('it');
      expect(ageOf(p, g.meta.season)).toBeLessThanOrEqual(RIVALS.styles[r.style].maxAge + RIVALS.hunters.grown);
    }
  });

  it('are as many as the players need: nobody has an agent without a name', () => {
    const g = testGame('agenzie', ['it1', 'it2', 'it3', 'it4', 'it5', 'en1', 'en2'], 'summer');
    const { rivals } = g.agent;
    const represented = () => Object.values(g.players).filter((p) => !p.retired && hasOtherAgent(p));
    expect(rivals.length).toBeGreaterThan(40);
    expect(new Set(rivals.map((r) => r.agency)).size).toBe(rivals.length);
    expect(new Set(rivals.map((r) => r.id)).size).toBe(rivals.length);
    for (const p of represented()) expect(rivalById(g, p.agentId)).toBeDefined();
    // The most famous ones look after the best players.
    const average = (rs: typeof rivals) => {
      const ovr = rs.flatMap((r) => rivalClients(g, r.id).map(playerOvr));
      return ovr.reduce((n, x) => n + x, 0) / ovr.length;
    };
    const sorted = [...rivals].sort((x, y) => x.reputation - y.reputation);
    expect(average(sorted.slice(-10))).toBeGreaterThan(average(sorted.slice(0, 10)) + 12);
    assignOtherAgents(g, Rng.fromSeed('estate'), AGENT.representedTurnover);
    rivalsNewSeason(g);
    for (const p of represented()) expect(rivalById(g, p.agentId)).toBeDefined();
  });

  it('only the direct competitors look for the user clients: the nearest ones and the hostile ones', () => {
    const g = testGame('vicini', ['it3', 'it4', 'it5', 'en1'], 'summer');
    const close = closeRivals(g);
    expect(close).toHaveLength(RIVALS.close.count);
    for (const r of close) expect([null, g.agent.country]).toContain(r.country);
    const enemy = g.agent.rivals.find((r) => !close.includes(r) && r.country === 'en')!;
    enemy.relation = -60;
    expect(closeRivals(g)).toContain(enemy);
    proposePact(g, close[0].id);
    expect(pactObstacle(g, close[1])).toMatch(/questa settimana/);
  });

  it('come for clients who trust the agent little, never during a truce', () => {
    const attempts = (trust: number, pact: boolean) => {
      const g = world('assalto');
      const weak = free(g, 5).map((p) => takeClient(g, p, { trust, startSeason: g.meta.season - 1 }));
      for (const r of g.agent.rivals) {
        r.reputation = 25;
        if (pact) r.pactUntil = absoluteWeek(g) + 1000;
      }
      const rng = Rng.fromSeed('assalto');
      let n = 0;
      for (let i = 0; i < 120; i++) {
        rivalsWeek(g, rng);
        n += g.agent.events.length;
        g.agent.events = [];
      }
      expect(weak).toHaveLength(5);
      return n;
    };
    expect(attempts(40, false)).toBeGreaterThan(3);
    expect(attempts(RIVALS.safeTrust, false)).toBe(0);
    expect(attempts(40, true)).toBe(0);
  });

  it('take a client who does not trust the agent, and pay for a running mandate', () => {
    const { g, p, m, r } = contested('perso', 0);
    expect(leaveChance(g, m, r, false)).toBeGreaterThan(leaveChance(g, m, r, true));
    let taken = false;
    for (let i = 0; i < 30 && !taken; i++) {
      const t = structuredClone(g);
      t.meta.seed = `perso${i}`;
      resolveEvent(t, t.agent.events[0].id, 'ignora');
      if (mandateOf(t, p.id)) continue;
      taken = true;
      expect(t.players[p.id].agentId).toBe(r.id);
      expect(t.agent.rivals[0].taken).toBe(1);
      expect(t.agent.cash).toBe(100_000 + indemnityFor(p));
      expect(t.agent.events).toHaveLength(0);
    }
    expect(taken).toBe(true);
  });

  it('are stopped by a lower commission, and act if nobody answers', () => {
    const { g, p, m, r, e } = contested('sconto', 0, { commission: 0.1 });
    r.style = 'affarista';
    expect(eventInfo(g, e).options.map((o) => o.id)).toEqual(['incontra', 'abbassa', 'denuncia', 'ignora']);
    expect(resolveEvent(g, e.id, 'abbassa').ok).toBe(true);
    expect(m.commission).toBe(RIVALS.styles.affarista.commission);
    expect(mandateOf(g, p.id)).toBeDefined();
    const late = contested('tardi', 0);
    late.e.expiresWeek = absoluteWeek(late.g);
    peopleWeek(late.g, Rng.fromSeed('x'));
    expect(late.g.agent.events.some((x) => x.id === late.e.id)).toBe(false);
  });

  it('can lose clients to the user: an indemnity and points when the mandate is running', () => {
    const g = world('strappo');
    const target = (ending: boolean) => Object.values(g.players).find((p) => hasOtherAgent(p) && adult(g, p) && isWithinReach(g, p) && otherMandateEnding(g, p) === ending)!;
    const none = structuredClone(target(true));
    none.agentId = null;
    expect(approachChance(g, target(true), terms).chance).toBeLessThan(approachChance(g, none, terms).chance);
    for (const ending of [true, false]) {
      const p = target(ending);
      p.agentId = g.agent.rivals[0].id;
      expect(approachObstacle(g, p)).toBeNull();
      let signed = 0;
      let caught = 0;
      for (let i = 0; i < 40; i++) {
        const t = structuredClone(g);
        t.meta.seed = `strappo${i}`;
        t.agent.skills.charisma = 100;
        const ok = approachPlayer(t, p.id, terms).ok;
        const paid = t.agent.ledger.filter((x) => x.category === 'indemnity').reduce((n, x) => n - x.amount, 0);
        expect(paid).toBe(ok && !ending ? indemnityFor(p) : 0);
        if (t.agent.discipline.points > 0) caught++;
        if (ok) {
          signed++;
          expect(t.players[p.id].agentId).toBe(USER_AGENT);
          expect(t.agent.rivals[0].lost).toBe(1);
          expect(t.agent.rivals[0].relation).toBe(RIVALS.relation.stolen);
        }
      }
      expect(signed).toBeGreaterThan(0);
      if (ending) expect(caught).toBe(0);
      else expect(caught).toBeGreaterThan(5);
    }
  });

  it('accept truces more easily when relations are good; breaking one is remembered', () => {
    const count = (relation: number) => {
      let n = 0;
      for (let i = 0; i < 40; i++) {
        const g = world(`tregua${i}`);
        g.agent.rivals = g.agent.rivals.map((r) => ({ ...r, relation }));
        const r = g.agent.rivals[0];
        if (proposePact(g, r.id).ok) {
          n++;
          expect(hasPact(g, r)).toBe(true);
        }
        expect(proposePact(g, r.id).ok).toBe(false);
      }
      return n;
    };
    expect(count(40)).toBeGreaterThan(count(-40));
  }, 30_000);
});

describe('federation', () => {
  it('warns, fines, suspends and in the end lowers the licence', () => {
    const g = world('sanzioni');
    g.agent.licence = LICENCES.length - 1;
    sanction(g, FEDERATION.fine.from - 1, 'x');
    expect(g.agent.cash).toBe(100_000);
    sanction(g, 1, 'x');
    expect(g.agent.cash).toBeLessThan(100_000);
    expect(suspensionLeft(g)).toBe(0);
    sanction(g, FEDERATION.suspension.from - FEDERATION.fine.from, 'x');
    expect(suspensionLeft(g)).toBe(FEDERATION.suspension.weeks);
    const [p] = free(g);
    expect(approachObstacle(g, p)).toContain('sospeso');
    takeClient(g, p);
    expect(searchObstacle(g, p)).toContain('sospeso');
    expect(sponsorObstacle(g, p)).toContain('sospeso');
    sanction(g, 10, 'x');
    expect(g.agent.licence).toBe(LICENCES.length - 2);
    g.meta.week += suspensionLeft(g);
    expect(suspensionLeft(g)).toBe(0);
    const { points } = g.agent.discipline;
    forgivePoints(g);
    expect(g.agent.discipline.points).toBe(points - FEDERATION.yearly);
  });

  it('listens to one appeal', () => {
    const results = Array.from({ length: 20 }, (_, i) => {
      const g = world(`ricorso${i}`);
      expect(appeal(g).ok).toBe(false);
      sanction(g, FEDERATION.suspension.from, 'x');
      const before = suspensionLeft(g);
      const ok = appeal(g).ok;
      expect(suspensionLeft(g)).toBe(ok ? Math.floor(before / 2) : before);
      if (suspensionLeft(g) > 0) expect(appeal(g).ok).toBe(false);
      return ok;
    });
    expect(new Set(results).size).toBe(2);
  });

  it('punishes an undeclared double mandate, never a declared one', () => {
    const g = world('doppio');
    const [p] = free(g);
    const m = takeClient(g, p);
    const club = p.teamId!;
    const salary = Math.max(1_000, p.contract.salary);
    const offer = { salary, years: 1, signingBonus: 0, bonus: 0, clause: 0, sellOn: 0, agentFee: Math.round(salary * 0.2), id: 9_999, kind: 'renewal', playerId: p.id, clubId: club, week: absoluteWeek(g), expiresWeek: absoluteWeek(g) + 3, fee: 0, value: p.value, squadRole: 'titolare', naturalRole: 'titolare', status: 'pending', maxCost: 1e9, tolerance: 1e9, patience: 3, rounds: 0, log: [] } as ContractOffer;
    offer.salary = salary * 3;
    offer.agentFee = offer.salary * 0.2;
    g.agent.offers.push(offer);
    expect(isDoubleMandate(g, offer)).toBe(true);
    expect(isDoubleMandate(g, { ...offer, agentFee: offer.salary * FEDERATION.conflict.limit })).toBe(false);
    let caught = 0;
    for (let i = 0; i < 20; i++) {
      for (const declared of [true, false]) {
        const t = structuredClone(g);
        t.meta.seed = `doppio${i}`;
        expect(signOffer(t, offer.id, declared).ok).toBe(true);
        if (declared) {
          expect(t.agent.discipline.points).toBe(0);
          expect(mandateOf(t, p.id)!.trust).toBe(m.trust + AGENT.trust.signed + FEDERATION.conflict.declaredTrust);
        } else if (t.agent.discipline.points > 0) caught++;
      }
    }
    expect(caught).toBeGreaterThan(2);
    expect(caught).toBeLessThan(18);
  });
});

describe('image', () => {
  it('fame follows the club and the social networks, conduct pays for it', () => {
    const run = (social: 'riservato' | 'provocatorio') => {
      const g = world('social');
      const m = takeClient(g, free(g)[0]);
      setSocial(g, m.playerId, social);
      for (let i = 0; i < 60; i++) {
        mediaWeek(g, Rng.fromSeed(`s${i}`));
        g.agent.events = [];
      }
      return m;
    };
    const quiet = run('riservato');
    const loud = run('provocatorio');
    expect(loud.fame).toBeGreaterThan(quiet.fame);
    expect(loud.conduct).toBeLessThan(quiet.conduct);
    const g = world();
    const ps = squadOf(g, 0).slice(0, 5);
    for (const p of ps) {
      const before = naturalFame(g, p);
      g.teams[0].reputation += 30;
      expect(naturalFame(g, p)).toBeGreaterThan(before);
      g.teams[0].reputation -= 30;
    }
  });

  it('interviews need time between them and can go wrong', () => {
    let good = 0;
    for (let i = 0; i < 30; i++) {
      const g = world(`intervista${i}`);
      const m = takeClient(g, free(g)[0]);
      const { conduct } = m;
      expect(giveInterview(g, m.playerId, 'elogio').ok).toBe(true);
      if (m.conduct > conduct) good++;
      else expect(m.conduct).toBe(conduct + MEDIA.interview.badConduct);
      expect(giveInterview(g, m.playerId, 'elogio').ok).toBe(false);
    }
    expect(good).toBeGreaterThan(8);
    expect(good).toBeLessThan(30);
  }, 30_000);

  it('a crisis can be handled in every way offered', () => {
    const g = world('crisi');
    const m = takeClient(g, free(g)[0]);
    openEvent(g, m, 'crisi');
    const e = g.agent.events[0];
    for (const o of eventInfo(g, e).options) {
      const t = structuredClone(g);
      expect(resolveEvent(t, e.id, o.id).ok).toBe(true);
      expect(t.agent.events).toHaveLength(0);
      if (o.id === 'cavalca') expect(mandateOf(t, m.playerId)!.fame).toBeGreaterThan(m.fame);
      if (o.id === 'ignora') expect(mandateOf(t, m.playerId)!.conduct).toBeLessThan(m.conduct);
    }
  });
});

describe('sponsors', () => {
  const offerFor = (p: Player, g: GameState): SponsorOffer => ({ id: 777, playerId: p.id, brand: 'Zolla', kind: 'tecnico', yearly: 1_000, years: 2, expiresWeek: absoluteWeek(g) + 4 });

  it('are worth more with fame, and refuse the unknown, the wild and the minors', () => {
    expect(sponsorValue(80)).toBeGreaterThan(50 * sponsorValue(30));
    const g = world('porte');
    const [p] = free(g);
    const m = takeClient(g, p, { fame: 40 });
    expect(sponsorObstacle(g, p)).toBeNull();
    m.fame = SPONSORS.minFame - 1;
    expect(sponsorObstacle(g, p)).not.toBeNull();
    m.fame = 40;
    m.conduct = SPONSORS.minConduct - 1;
    expect(sponsorObstacle(g, p)).not.toBeNull();
    const young = Object.values(g.players).find((x) => isMinor(g, x) && x.agentId == null)!;
    takeClient(g, young, { fame: 60 });
    expect(sponsorObstacle(g, young)).toContain('minorenne');
  });

  it('answer the week after a search', () => {
    let found = 0;
    for (let i = 0; i < 20; i++) {
      const g = world(`aziende${i}`);
      const [p] = free(g);
      takeClient(g, p, { fame: 45 });
      expect(searchSponsors(g, p.id).ok).toBe(true);
      expect(searchSponsors(g, p.id).ok).toBe(false);
      g.meta.week++;
      sponsorsWeek(g, Rng.fromSeed(`a${i}`));
      found += g.agent.sponsorOffers.length;
      // An unknown agent does not reach the biggest brands.
      for (const o of g.agent.sponsorOffers) expect(SPONSORS.tiers[0].brands[o.kind]).toContain(o.brand);
    }
    expect(found).toBeGreaterThan(8);
  }, 30_000);

  it('pay the agreed share every season, half if he hardly plays', () => {
    const g = world('rate');
    const [p] = free(g);
    const m = takeClient(g, p, { expiresSeason: g.meta.season + 3 });
    g.agent.sponsorOffers = [offerFor(p, g)];
    expect(signSponsor(g, 777, 0.99).ok).toBe(false);
    const { trust } = m;
    expect(signSponsor(g, 777, 0.25).ok).toBe(true);
    expect(m.trust).toBeCloseTo(trust + SPONSORS.signedTrust + 10 * SPONSORS.trustPerPoint);
    expect(seasonAccounts(g, g.meta.season).byCategory.sponsor).toBe(250);
    p.stats = [];
    g.meta.season++;
    sponsorsNewSeason(g);
    expect(seasonAccounts(g, g.meta.season).byCategory.sponsor).toBe(125);
    g.meta.season++;
    sponsorsNewSeason(g);
    expect(g.agent.sponsors).toHaveLength(0);
  });

  it('can be asked for more once, and leave after a bad conduct', () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const g = world(`rialzo${i}`);
      const [p] = free(g);
      takeClient(g, p);
      g.agent.sponsorOffers = [offerFor(p, g)];
      raiseSponsor(g, 777);
      const o = g.agent.sponsorOffers[0];
      outcomes.add(!o ? 'via' : o.yearly > 1_000 ? 'sì' : 'no');
      expect(raiseSponsor(g, 777).ok).toBe(false);
    }
    expect(outcomes.size).toBe(3);
    const g = world('condotta');
    const [p] = free(g);
    const m = takeClient(g, p);
    g.agent.sponsorOffers = [offerFor(p, g)];
    signSponsor(g, 777, 0.15);
    m.conduct = SPONSORS.conductClause - 1;
    sponsorsWeek(g, Rng.fromSeed('x'));
    expect(g.agent.sponsors).toHaveLength(0);
  }, 30_000);
});

describe('saves of the fifth version', () => {
  it('keep the known rivals and get all the others', () => {
    const g = world('quinta');
    const raw = JSON.parse(serializeSave(g));
    raw.meta.version = 5;
    raw.agent.time = 3;
    delete raw.agent.done;
    raw.agent.rivals = raw.agent.rivals.slice(0, 4);
    for (const r of raw.agent.rivals) delete r.agency;
    raw.agent.rivals[0].relation = -40;
    for (const p of Object.values(raw.players) as Player[]) if (p.agentId != null && p.agentId > 4) p.agentId = OTHER_AGENT;
    const kept = (Object.values(raw.players) as Player[]).filter((p) => p.agentId === 1).map((p) => p.id);
    const { agent, players } = parseSave(JSON.stringify(raw));
    expect(agent.rivals[0]).toMatchObject({ id: 1, name: g.agent.rivals[0].name, relation: -40 });
    expect(agent.rivals.length).toBeGreaterThan(10);
    expect(agent.rivals.every((r) => r.agency.length > 0)).toBe(true);
    for (const id of kept) expect(players[id].agentId).toBe(1);
    expect(Object.values(players).some((p) => p.agentId === OTHER_AGENT)).toBe(false);
    expect(agent.done).toEqual({});
    expect(agent).not.toHaveProperty('time');
  });
});

describe('saves of the third version', () => {
  it('get rivals, image and discipline', () => {
    const g = world('vecchio');
    const [p] = free(g);
    takeClient(g, p);
    const raw = JSON.parse(serializeSave(g));
    raw.meta.version = 3;
    for (const k of ['sponsorOffers', 'sponsors', 'sponsored', 'sponsorSearches', 'rivals', 'discipline']) delete raw.agent[k];
    for (const k of ['fame', 'conduct', 'social']) delete raw.agent.mandates[0][k];
    const loaded = parseSave(JSON.stringify(raw));
    expect(loaded.agent.rivals.length).toBeGreaterThan(5);
    expect(loaded.agent.done).toEqual({});
    expect(loaded.agent.mandates[0]).toMatchObject({ conduct: MEDIA.conductStart, social: 'normale' });
    expect(loaded.agent.discipline).toEqual({ points: 0, suspendedUntil: 0, log: [] });
  });
});

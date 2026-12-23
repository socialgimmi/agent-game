import { describe, expect, it } from 'vitest';
import { AGENT, MANDATES, SPONSORS } from '../engine/config';
import { weeklyCosts } from '../engine/agent/agency';
import { mandateOf } from '../engine/agent/agent';
import { leaveTalk, openTalk, proposalObstacle, proposeMandate, talkChance, talkOf, talksWeek } from '../engine/agent/approach';
import { makeOffer, signOffer } from '../engine/agent/offers';
import { isHomeClub, promiseObstacle } from '../engine/agent/people';
import { approachChance, approachObstacle, giftMax, isMinor, isWithinReach, legalTerms, nearHomeObstacle, renewMandate } from '../engine/agent/recruit';
import { signSponsor } from '../engine/agent/sponsors';
import { absoluteWeek } from '../engine/agent/time';
import { agentNewSeason } from '../engine/agent/week';
import { ageOf } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { parseSave, serializeSave } from '../engine/save';
import type { GameState, MandateTerms, Player } from '../engine/types';
import { takeClient, testGame } from './helpers';

const TERMS: MandateTerms = { commission: AGENT.commissionDefault, years: 2 };

function world(seed: string): GameState {
  const g = testGame(seed, ['it4', 'it5'], 'summer');
  Object.assign(g.agent, { cash: 100_000, reputation: 15, licence: 2 });
  g.agent.countryReputation.it = 15;
  return g;
}

const reachable = (g: GameState, minor: boolean): Player[] => Object.values(g.players).filter((p) => p.agentId == null && isWithinReach(g, p) && isMinor(g, p) === minor && approachObstacle(g, p) === null);

/** Those not already convinced: there is room for every item. */
const undecided = (g: GameState, minor: boolean) => reachable(g, minor).filter((p) => approachChance(g, p, TERMS).chance < 0.7);

/** Opens a talk with a known threshold. */
function meet(g: GameState, p: Player, threshold: number, patience = 4) {
  expect(openTalk(g, p.id).ok).toBe(true);
  const talk = talkOf(g, p.id)!;
  Object.assign(talk, { threshold, patience });
  return talk;
}

describe('negotiation of a mandate', () => {
  it('every item weighs, for adults and for minors', () => {
    const g = world('voci');
    const [p] = undecided(g, false);
    const chance = (q: Player, t: Partial<MandateTerms>) => approachChance(g, q, { commission: 0.06, years: 2, ...t }).chance;
    const base = chance(p, {});
    expect(chance(p, { gift: giftMax(p) })).toBeGreaterThan(base);
    expect(chance(p, { care: 2 })).toBeGreaterThan(chance(p, { care: 1 }));
    expect(chance(p, { exit: true })).toBeGreaterThan(base);
    expect(chance(p, { sponsorShare: 0.1 })).toBeGreaterThan(base);
    expect(chance(p, { sponsorShare: 0.25 })).toBeLessThan(base);
    const kid = undecided(g, true).find((x) => nearHomeObstacle(g, x) === null)!;
    const kidBase = chance(kid, {});
    expect(chance(kid, { gift: giftMax(kid) })).toBeGreaterThan(kidBase);
    expect(chance(kid, { nearHome: true })).toBeGreaterThan(kidBase);
    expect(chance(kid, { adultCommission: 0.08 })).toBeLessThan(chance(kid, { adultCommission: 0.03 }));
    // What does not belong to his age is ignored.
    expect(legalTerms(g, kid, { ...TERMS, exit: true, sponsorShare: 0.1 })).toEqual({ commission: 0, years: 1 });
    expect(legalTerms(g, p, { ...TERMS, nearHome: true, adultCommission: 0.05 })).toEqual(TERMS);
    expect(legalTerms(g, p, { ...TERMS, gift: 1e9 }).gift).toBe(giftMax(p));
  });

  it('a no comes with a counterproposal, and that one is binding', () => {
    for (const minor of [false, true]) {
      const g = world('contro');
      let agreed = 0;
      for (const p of undecided(g, minor).slice(0, 25)) {
        g.agent.done = {};
        g.agent.mandates = [];
        const { chance } = approachChance(g, p, TERMS);
        const talk = meet(g, p, Math.min(0.9, chance + 0.1));
        expect(proposeMandate(g, p.id, TERMS).ok).toBe(true);
        expect(mandateOf(g, p.id)).toBeUndefined();
        expect(talkChance(g, talk, TERMS)).toBe(0);
        if (!talk.counter) continue;
        expect(talkChance(g, talk, talk.counter)).toBe(1);
        const { gift = 0 } = talk.counter;
        const cash = g.agent.cash;
        expect(proposeMandate(g, p.id, talk.counter).ok).toBe(true);
        expect(mandateOf(g, p.id)).toBeDefined();
        expect(talkOf(g, p.id)).toBeUndefined();
        expect(g.agent.cash).toBe(cash - gift);
        agreed++;
      }
      expect(agreed).toBeGreaterThan(12);
    }
  });

  it('ends when he is tired, when the agent leaves and when time is up', () => {
    const g = world('fine');
    const [a, b, c] = reachable(g, false);
    const ended = (p: Player) => {
      expect(talkOf(g, p.id)).toBeUndefined();
      expect(mandateOf(g, p.id)).toBeUndefined();
      expect(g.agent.refusals[p.id]).toBeGreaterThan(absoluteWeek(g));
    };
    meet(g, a, 0.99, 1);
    expect(approachObstacle(g, a)).not.toBeNull();
    expect(proposeMandate(g, a.id, TERMS).ok).toBe(false);
    ended(a);
    meet(g, b, 0.99);
    leaveTalk(g, b.id);
    ended(b);
    meet(g, c, 0.99);
    talksWeek(g);
    expect(talkOf(g, c.id)).toBeDefined();
    g.meta.week += MANDATES.talk.weeks;
    talksWeek(g);
    ended(c);
    const [d] = reachable(g, false).filter((x) => ![a, b, c].includes(x));
    g.agent.done = {};
    meet(g, d, 0);
    g.agent.cash = 10;
    expect(proposalObstacle(g, d, { ...TERMS, gift: 500 })).not.toBeNull();
  });
});

describe('what was agreed really counts', () => {
  it('assistance costs every week, and cutting it at the renewal costs trust', () => {
    const g = world('assistenza');
    const [p] = reachable(g, false);
    const before = weeklyCosts(g.agent).total;
    meet(g, p, 0);
    proposeMandate(g, p.id, { ...TERMS, years: 1, care: 2 });
    expect(weeklyCosts(g.agent).total).toBe(before + MANDATES.care[2].cost);
    const m = mandateOf(g, p.id)!;
    m.trust = 90;
    expect(renewMandate(g, p.id, { ...TERMS, care: 0 }).ok).toBe(true);
    expect(m.trust).toBe(90 + 2 * MANDATES.careCutTrust);
    expect(weeklyCosts(g.agent).total).toBe(before);
  });

  it('a larger share of the sponsors is accepted only if agreed', () => {
    const trust = (sponsorShare?: number) => {
      const g = world('quota');
      const [p] = reachable(g, false);
      const m = takeClient(g, p, sponsorShare === undefined ? {} : { sponsorShare });
      g.agent.sponsorOffers.push({ id: 5, playerId: p.id, brand: 'Zolla', kind: 'tecnico', yearly: 1_000, years: 1, expiresWeek: absoluteWeek(g) + 3 });
      expect(signSponsor(g, 5, 0.25).ok).toBe(true);
      return m.trust;
    };
    expect(trust(0.25)).toBe(AGENT.trust.start + SPONSORS.signedTrust);
    expect(trust()).toBeLessThan(trust(0.25));
    expect(trust(0.1)).toBeLessThan(trust());
  });

  it('the way out opens in June, only without trust', () => {
    const g = world('uscita');
    const [a, b, c] = reachable(g, false);
    const low = MANDATES.exit.keepTrust - 5;
    takeClient(g, a, { exit: true, trust: low, expiresSeason: g.meta.season + 2 });
    takeClient(g, b, { exit: true, trust: low + 20, expiresSeason: g.meta.season + 2 });
    takeClient(g, c, { trust: low, expiresSeason: g.meta.season + 2 });
    g.meta.season++;
    agentNewSeason(g);
    expect(mandateOf(g, a.id)).toBeUndefined();
    expect(mandateOf(g, b.id)).toBeDefined();
    expect(mandateOf(g, c.id)).toBeDefined();
  });

  it('a minor who comes of age stays on the terms agreed with the family', () => {
    const g = world('diciotto');
    const kids = reachable(g, true).filter((p) => ageOf(p, g.meta.season) === AGENT.adultAge - 1);
    const [a, b, c] = kids;
    const extra = { commission: 0, expiresSeason: g.meta.season };
    takeClient(g, a, { ...extra, adultCommission: 0.05 });
    takeClient(g, b, extra);
    takeClient(g, c, { ...extra, adultCommission: 0.05, trust: 10 });
    g.meta.season++;
    agentNewSeason(g);
    expect(mandateOf(g, a.id)).toMatchObject({ commission: 0.05, expiresSeason: g.meta.season });
    expect(mandateOf(g, a.id)!.adultCommission).toBeUndefined();
    expect(mandateOf(g, b.id)).toBeUndefined();
    expect(mandateOf(g, c.id)).toBeUndefined();
  });

  it('moving a minor away from home breaks the agreement with the family', () => {
    const g = world('casa');
    const p = reachable(g, true).find((x) => x.regionId === 'it' && g.teams.some((t) => !isHomeClub(g, x, t.id)))!;
    const far = g.teams.find((t) => !isHomeClub(g, p, t.id))!;
    far.finances.wageBudget = 1e9;
    p.teamId = null;
    p.squad = 'senior';
    const run = (nearHome: boolean) => {
      const t = parseSave(serializeSave(g));
      const q = t.players[p.id];
      const m = takeClient(t, q, { commission: 0, trust: 70, ...(nearHome ? { nearHome } : {}) });
      const o = makeOffer(t, q, far.id, 'free', 0, Rng.fromSeed('x'))!;
      o.salary *= 5;
      expect(signOffer(t, o.id, true).ok).toBe(true);
      return m.trust;
    };
    expect(run(false) - run(true)).toBe(-MANDATES.nearHome.brokenTrust);
  });

  it('a place in the first team can be promised only to academy players', () => {
    const g = world('vivaio');
    const young = Object.values(g.players).find((p) => p.squad === 'youth' && p.teamId !== null)!;
    const senior = Object.values(g.players).find((p) => p.squad === 'senior' && p.teamId !== null)!;
    expect(promiseObstacle(g, young, 'professionista')).toBeNull();
    expect(promiseObstacle(g, senior, 'professionista')).not.toBeNull();
  });

  it('is added to the careers of the eighth version', () => {
    const raw = JSON.parse(serializeSave(testGame('ottava', ['it5'])));
    raw.meta.version = 8;
    delete raw.agent.talks;
    expect(parseSave(JSON.stringify(raw)).agent.talks).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { AGENT, LICENCES, LIMITS } from '../engine/config';
import { actionsLeft, agentLevel, book, clientCapacity, clientsOf, createAgent, DEFAULT_AGENT, gainReputation, mandateOf, seasonAccounts, startingProfile } from '../engine/agent/agent';
import { estimateAttribute, estimatePlayer } from '../engine/agent/estimate';
import { clientOpinion, contractEnd, interestedClubs, makeOffer, offerIncome, refuseOffer, renewalObstacle, searchClubs, searchObstacle, signOffer } from '../engine/agent/offers';
import { packageCost, requestTerms, termsOf } from '../engine/agent/talks';
import { approachPlayer } from '../engine/agent/approach';
import { approachChance, approachObstacle, assignOtherAgents, dropClient, isMinor, legalTerms, renewMandate, tripCost } from '../engine/agent/recruit';
import { agentNewSeason, agentWeek } from '../engine/agent/week';
import { squadOf, youthOf } from '../engine/league/game';
import { ageOf, playerOvr } from '../engine/ratings';
import { hasOtherAgent } from '../engine/agent/rivals';
import { Rng } from '../engine/rng';
import { AGENT_BACKGROUNDS, AGENT_SKILLS, OTHER_AGENT, USER_AGENT, type ContractOffer, type GameState, type Player } from '../engine/types';
import { takeClient, testGame } from './helpers';

const TERMS = { commission: AGENT.commissionDefault, years: 2 };
const minorWorld = (seed: string, start: 'summer' | 'season' = 'summer') => testGame(seed, ['it4', 'it5'], start);

/** An adult nobody represents, within the reach of a beginner. */
function candidate(g: GameState): Player {
  const p = Object.values(g.players).find((x) => x.teamId !== null && x.squad === 'senior' && x.agentId == null && !isMinor(g, x) && ageOf(x, g.meta.season) < 29 && playerOvr(x) <= AGENT.levels[0].maxOvr);
  if (!p) throw new Error('nessun candidato');
  return p;
}

/** A free agent client with an offer from a club that can pay him. */
function freeClientWithOffer(g: GameState): { p: Player; offer: ContractOffer } {
  const p = candidate(g);
  const club = g.teams.find((t) => t.id !== p.teamId)!;
  p.teamId = null;
  takeClient(g, p);
  club.finances.wageBudget = 1e9;
  club.finances.cash = 1e8;
  const offer = makeOffer(g, p, club.id, 'free', 0, Rng.fromSeed('offerta'))!;
  return { p, offer };
}

describe('creating the agent', () => {
  it('gives every background strengths and weaknesses', () => {
    const profiles = AGENT_BACKGROUNDS.map((b) => ({ b, ...startingProfile(b) }));
    for (const x of profiles) {
      expect(AGENT_SKILLS.some((k) => x.skills[k] > AGENT.baseSkill), x.b).toBe(true);
      expect(AGENT_SKILLS.some((k) => x.skills[k] < AGENT.baseSkill), x.b).toBe(true);
      expect(x.cash).toBeGreaterThan(0);
    }
    const best = (k: (typeof AGENT_SKILLS)[number]) => profiles.reduce((a, c) => (c.skills[k] > a.skills[k] ? c : a)).b;
    expect(best('scouting')).toBe('exCalciatore');
    expect(best('legal')).toBe('avvocato');
    expect(best('negotiation')).toBe('commerciale');
    expect(best('network')).toBe('giornalista');
  });

  it('starts at the bottom, with valid data', () => {
    const a = createAgent({ ...DEFAULT_AGENT, age: 5, country: 'xx', city: 'Atlantide' }, 2027);
    expect(2027 - a.birthYear).toBe(AGENT.ageMin);
    expect(a.country).toBe('it');
    expect(AGENT.cities.it.map(([c]) => c)).toContain(a.city);
    expect(agentLevel(a).id).toBe('esordiente');
    expect(a.mandates).toEqual([]);
  });
});

describe('career levels', () => {
  it('opens better players, more clients and other countries with reputation', () => {
    const g = minorWorld('livelli');
    const seen: string[] = [];
    g.agent.licence = LICENCES.length - 1;
    let last = { maxOvr: 0, clients: 0 };
    for (const l of AGENT.levels) {
      g.agent.reputation = l.reputation;
      const now = agentLevel(g.agent);
      seen.push(now.id);
      expect(now.maxOvr).toBeGreaterThan(last.maxOvr);
      expect(clientCapacity(g.agent)).toBeGreaterThan(last.clients);
      last = { maxOvr: now.maxOvr, clients: clientCapacity(g.agent) };
    }
    expect(seen).toEqual(['esordiente', 'locale', 'nazionale', 'internazionale', 'super']);
    gainReputation(g, 500, 'it');
    expect(g.agent.reputation).toBe(100);
    // The same success counts less for those already known; losses are full.
    g.agent.reputation = 10;
    gainReputation(g, 1, 'it');
    const young = g.agent.reputation - 10;
    g.agent.reputation = 80;
    gainReputation(g, 1, 'it');
    expect(g.agent.reputation - 80).toBeLessThan(young / 2);
    gainReputation(g, -1, 'it');
    expect(g.agent.reputation).toBeLessThan(80);
  });
});

describe('estimates', () => {
  it('are ranges, stable, narrower with better scouting and exact for clients', () => {
    const g = minorWorld('stime');
    const p = candidate(g);
    g.agent.skills.scouting = 10;
    const wide = estimatePlayer(g, p);
    expect(estimatePlayer(g, p)).toEqual(wide);
    expect(wide.exact).toBe(false);
    g.agent.skills.scouting = 95;
    const narrow = estimatePlayer(g, p);
    expect(narrow.ovr.high - narrow.ovr.low).toBeLessThan(wide.ovr.high - wide.ovr.low);
    takeClient(g, p);
    expect(estimatePlayer(g, p).ovr).toEqual({ low: playerOvr(p), high: playerOvr(p) });
    expect(estimateAttribute(g, p, 'pace')).toEqual({ low: p.attrs.pace, high: p.attrs.pace });
  });

  it('usually contain the real level', () => {
    const g = minorWorld('stime-vere');
    const all = Object.values(g.players).slice(0, 800);
    const right = all.filter((p) => {
      const e = estimatePlayer(g, p).ovr;
      return playerOvr(p) >= e.low && playerOvr(p) <= e.high;
    }).length;
    expect(right / all.length).toBeGreaterThan(0.95);
  });
});

describe('finding clients', () => {
  it('counts the meeting, takes travel money, and ends with a mandate or a refusal', () => {
    const g = minorWorld('incontri');
    const cash = g.agent.cash;
    const p = candidate(g);
    const trip = tripCost(g, p);
    const r = approachPlayer(g, p.id, TERMS);
    expect(actionsLeft(g, 'meeting')).toBe(LIMITS.meeting - 1);
    expect(g.agent.cash).toBe(cash - trip);
    if (r.ok) {
      expect(p.agentId).toBe(USER_AGENT);
      expect(mandateOf(g, p.id)).toMatchObject({ commission: TERMS.commission, expiresSeason: g.meta.season + 1 });
    } else {
      expect(clientsOf(g)).toHaveLength(0);
      expect(approachObstacle(g, p)).toMatch(/no/);
    }
  });

  it('weighs commission, length and reputation', () => {
    const g = minorWorld('probabilita');
    const p = candidate(g);
    const chance = (commission: number, years: number) => approachChance(g, p, { commission, years }).chance;
    expect(chance(0.03, 1)).toBeGreaterThan(chance(0.1, 1));
    expect(chance(0.06, 1)).toBeGreaterThan(chance(0.06, 3));
    const before = chance(0.06, 1);
    g.agent.reputation += 10;
    expect(chance(0.06, 1)).toBeGreaterThan(before);
  });

  it('protects minors: from 16, one season, no commission, the family has a say', () => {
    const g = minorWorld('minorenni');
    const kid = g.teams.flatMap((t) => youthOf(g, t.id))[0];
    kid.agentId = null;
    kid.birthYear = g.meta.season - 15;
    expect(approachObstacle(g, kid)).toMatch(/Troppo giovane/);
    kid.birthYear = g.meta.season - 16;
    expect(approachObstacle(g, kid)).toBeNull();
    expect(legalTerms(g, kid, { commission: 0.1, years: 3 })).toEqual({ commission: 0, years: 1 });
    expect(approachChance(g, kid, TERMS).factors.map((f) => f.label)).toContain('Consenso della famiglia');
  });

  it('refuses players out of reach, or when meetings, money or places run out', () => {
    const g = minorWorld('ostacoli');
    const p = candidate(g);
    expect(approachObstacle(g, p)).toBeNull();
    // Somebody else's client can be met, but he is harder to convince.
    const chance = approachChance(g, p, TERMS).chance;
    p.agentId = OTHER_AGENT;
    expect(approachObstacle(g, p)).toBeNull();
    expect(approachChance(g, p, TERMS).chance).toBeLessThan(chance);
    p.agentId = null;
    g.agent.cash = 0;
    expect(approachObstacle(g, p)).toMatch(/soldi/);
    g.agent.cash = 1000;
    g.agent.done.meeting = LIMITS.meeting;
    expect(approachObstacle(g, p)).toMatch(/incontri/);
    agentWeek(g);
    expect(approachObstacle(g, p)).toBeNull();
    const others = Object.values(g.players).filter((x) => x !== p && x.agentId == null).slice(0, clientCapacity(g.agent));
    for (const x of others) takeClient(g, x);
    expect(approachObstacle(g, p)).toMatch(/massimo/);
  });

  it('renews mandates only with enough trust, and drops clients', () => {
    const g = minorWorld('rinnovo-mandato');
    const p = candidate(g);
    const m = takeClient(g, p, { expiresSeason: g.meta.season, trust: 5 });
    expect(renewMandate(g, p.id, TERMS).ok).toBe(false);
    g.agent.refusals = {};
    m.trust = 80;
    expect(renewMandate(g, p.id, TERMS).ok).toBe(true);
    expect(m.expiresSeason).toBe(g.meta.season + 2);
    expect(dropClient(g, p.id).ok).toBe(true);
    expect(p.agentId).toBeNull();
    expect(approachObstacle(g, p)).not.toBeNull();
  });

  it('gives other agents most of the strong players and few of the weak ones', () => {
    const g = testGame('altri', ['it1', 'it5']);
    const share = (id: string) => {
      const ps = g.teams.filter((t) => t.leagueId === id).flatMap((t) => squadOf(g, t.id));
      return ps.filter((p) => hasOtherAgent(p)).length / ps.length;
    };
    expect(share('it1')).toBeGreaterThan(0.7);
    expect(share('it5')).toBeLessThan(0.3);
    const before = share('it1');
    assignOtherAgents(g, Rng.fromSeed('estate'), AGENT.representedTurnover);
    expect(Math.abs(share('it1') - before)).toBeLessThan(0.08);
  });
});

describe('contract offers', () => {
  it('finds interested clubs that could really sign the player', () => {
    const g = minorWorld('interesse');
    const p = candidate(g);
    p.teamId = null;
    takeClient(g, p);
    for (const c of interestedClubs(g, p)) {
      expect(g.teams[c.clubId].reputation).toBeLessThanOrEqual(agentLevel(g.agent).maxClubReputation);
      expect(c.fee).toBe(0);
    }
    expect(searchClubs(g, p.id).ok).toBe(true);
    expect(searchObstacle(g, p)).toMatch(/già proposto/);
    agentWeek(g);
    // An answer always comes: an offer, or a message that nobody is interested.
    expect(g.agent.messages.some((m) => m.playerId === p.id)).toBe(true);
    expect(g.agent.searches).toEqual([]);
  });

  it('accepts requests within the club limit', () => {
    const g = minorWorld('richiesta-ok');
    const { offer } = freeClientWithOffer(g);
    offer.tolerance = offer.maxCost = offer.salary * 2;
    const asked = Math.round(offer.salary * 1.4);
    expect(requestTerms(g, offer.id, { ...termsOf(offer), salary: asked, years: 1 })).toMatchObject({ result: 'accepted' });
    expect(offer.salary).toBe(asked);
    expect(offer.years).toBe(1);
  });

  it('raises step by step, never above the limit, then walks away', () => {
    const g = minorWorld('richiesta-alta');
    const { offer } = freeClientWithOffer(g);
    offer.patience = 2;
    const greedy = () => ({ ...termsOf(offer), salary: offer.maxCost * 1.2, years: 1 });
    let last = packageCost(offer, offer);
    for (let i = 0; i < 2; i++) {
      expect(requestTerms(g, offer.id, greedy()).result).toBe('raised');
      expect(packageCost(offer, offer)).toBeGreaterThanOrEqual(last);
      expect(packageCost(offer, offer)).toBeLessThanOrEqual(offer.maxCost + 1);
      last = packageCost(offer, offer);
    }
    expect(requestTerms(g, offer.id, greedy()).result).toBe('withdrawn');
    expect(signOffer(g, offer.id).ok).toBe(false);
  });

  it('rejects meaningless requests without counting them, and limits the others in each negotiation', () => {
    const g = minorWorld('richiesta-invalida');
    const { offer } = freeClientWithOffer(g);
    const t = termsOf(offer);
    for (const bad of [{ salary: 0 }, { salary: NaN }, { years: 40 }, { signingBonus: -1 }, { signingBonus: t.salary * 5 }, { bonus: t.salary }, { agentFee: t.salary }, { sellOn: 0.5 }, { clause: 1 }]) {
      expect(requestTerms(g, offer.id, { ...t, ...bad }).result, JSON.stringify(bad)).toBe('invalid');
    }
    expect(actionsLeft(g, 'request', offer.id)).toBe(LIMITS.request);
    for (let i = 0; i < LIMITS.request; i++) expect(requestTerms(g, offer.id, t).result).toBe('accepted');
    expect(requestTerms(g, offer.id, t).result).toBe('invalid');
    expect(actionsLeft(g, 'request', offer.id + 1)).toBe(LIMITS.request);
  });

  it('signs: contract, commission, reputation and trust', () => {
    const g = minorWorld('firma');
    const { p, offer } = freeClientWithOffer(g);
    const { cash, reputation } = g.agent;
    const trust = mandateOf(g, p.id)!.trust;
    expect(signOffer(g, offer.id).ok).toBe(true);
    expect(p.teamId).toBe(offer.clubId);
    expect(p.contract).toEqual({ salary: offer.salary, expiresSeason: contractEnd(g, offer.years) });
    const income = offerIncome(g, offer);
    expect(income.yearly).toBe(Math.round(offer.salary * AGENT.commissionDefault));
    expect(g.agent.cash).toBe(cash + income.yearly + income.signing + income.agentFee);
    expect(g.agent.reputation).toBeGreaterThan(reputation);
    expect(mandateOf(g, p.id)!.trust).toBeGreaterThan(trust);
    // Not twice, and he stays put for a while.
    expect(signOffer(g, offer.id).ok).toBe(false);
    expect(searchObstacle(g, p)).toMatch(/da poco/);
  });

  it('earns nothing on a minor and never more than its share of a fee', () => {
    const g = minorWorld('minorenne-commissione');
    const { p, offer } = freeClientWithOffer(g);
    mandateOf(g, p.id)!.commission = 0;
    expect(offerIncome(g, offer)).toEqual({ yearly: 0, signing: 0, fee: 0, agentFee: 0 });
    mandateOf(g, p.id)!.commission = 0.05;
    expect(offerIncome(g, { ...offer, fee: 100_000 }).fee).toBe(100_000 * AGENT.transferFeeShare);
  });

  it('moves a player under contract with a fee, only while the market is open', () => {
    const g = minorWorld('trasferimento');
    const p = candidate(g);
    const seller = p.teamId!;
    const buyer = g.teams.find((t) => t.id !== seller)!;
    takeClient(g, p);
    buyer.finances.cash = 1e8;
    buyer.finances.wageBudget = 1e9;
    const offer = makeOffer(g, p, buyer.id, 'transfer', 40_000, Rng.fromSeed('t'))!;
    offer.salary *= 4;
    const sellerCash = g.teams[seller].finances.cash;
    const phase = g.meta.phase;
    g.meta.phase = 'seasonOver';
    expect(signOffer(g, offer.id)).toMatchObject({ ok: false, reason: 'Il mercato è chiuso.' });
    g.meta.phase = phase;
    expect(signOffer(g, offer.id).ok).toBe(true);
    expect(p.teamId).toBe(buyer.id);
    expect(g.teams[seller].finances.cash).toBe(sellerCash + 40_000);
    expect(buyer.finances.cash).toBe(1e8 - 40_000 - 40_000 * AGENT.transferFeeShare - offer.signingBonus - offer.agentFee);
  });

  it('talks about renewal only in the last season', () => {
    const g = minorWorld('rinnovo');
    const p = candidate(g);
    takeClient(g, p);
    p.contract.expiresSeason = g.meta.season + 2;
    expect(renewalObstacle(g, p)).toMatch(/ultima stagione/);
    p.contract.expiresSeason = g.meta.season;
    expect(renewalObstacle(g, p)).toBeNull();
    const offer = makeOffer(g, p, p.teamId!, 'renewal', 0, Rng.fromSeed('r'))!;
    offer.salary *= 4;
    expect(signOffer(g, offer.id).ok).toBe(true);
    expect(p.contract.expiresSeason).toBe(g.meta.season + offer.years);
  });

  it('clients like money and playing time; refusing a good offer costs trust', () => {
    const g = minorWorld('parere');
    const { p, offer } = freeClientWithOffer(g);
    const rank = ['contrario', 'perplesso', 'favorevole', 'entusiasta'];
    const poor = clientOpinion(g, p, { ...offer, salary: offer.salary * 0.4, squadRole: 'riserva' }).opinion;
    const rich = clientOpinion(g, p, { ...offer, salary: offer.salary * 2, squadRole: 'titolare' }).opinion;
    expect(rank.indexOf(rich)).toBeGreaterThan(rank.indexOf(poor));
    offer.salary *= 4;
    const trust = mandateOf(g, p.id)!.trust;
    refuseOffer(g, offer.id);
    expect(mandateOf(g, p.id)!.trust).toBe(trust + AGENT.trust.refusedEnthusiast);
  });
});

describe('economy of the agency', () => {
  it('keeps cash equal to the sum of the ledger', () => {
    const g = minorWorld('conti');
    const start = g.agent.cash;
    book(g, 'commission', 1234.4, 'prova');
    for (let i = 0; i < 3; i++) agentWeek(g);
    const a = seasonAccounts(g, g.meta.season);
    expect(a.income).toBe(1234);
    expect(a.expenses).toBe(3 * AGENT.livingPerWeek);
    expect(g.agent.cash).toBe(start + a.income - a.expenses);
  });

  it('pays one instalment per season of the contract, while the mandate lasts', () => {
    const g = minorWorld('rate');
    const { p, offer } = freeClientWithOffer(g);
    offer.years = 3;
    offer.signingBonus = 0;
    const m = mandateOf(g, p.id)!;
    m.expiresSeason = g.meta.season + 1;
    signOffer(g, offer.id);
    const yearly = Math.round(offer.salary * m.commission);
    const paid = () => g.agent.ledger.filter((e) => e.category === 'commission').length;
    expect(paid()).toBe(1);
    agentNewSeason(g);
    expect(paid()).toBe(1); // same season: nothing more is due
    g.meta.season++;
    agentNewSeason(g);
    expect(g.agent.ledger.filter((e) => e.category === 'commission' && e.season === g.meta.season).map((e) => e.amount)).toEqual([yearly]);
    // The mandate ends: the third instalment is lost, with the client.
    g.meta.season++;
    agentNewSeason(g);
    expect(g.agent.ledger.filter((e) => e.category === 'commission' && e.season === g.meta.season)).toEqual([]);
    expect(p.agentId).toBeNull();
    expect(g.agent.deals).toHaveLength(0);
  });

  it('loses trust while a client has no club, until he leaves', () => {
    const g = minorWorld('fiducia');
    const p = candidate(g);
    takeClient(g, p, { trust: AGENT.trust.revokeBelow + 1 });
    p.teamId = null;
    agentWeek(g);
    expect(clientsOf(g)).toHaveLength(0);
    expect(g.agent.messages.some((m) => m.title.includes('revoca'))).toBe(true);
  });
});

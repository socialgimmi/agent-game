import { isAvailable, pickLineup } from '../engine/ai/lineup';
import { describe, expect, it } from 'vitest';
import { AGENT, CALENDAR, DIRECTORS, MONEY, PEOPLE, TALKS } from '../engine/config';
import { weeklyCosts } from '../engine/agent/agency';
import { mandateOf } from '../engine/agent/agent';
import { changeDirectors, directorOf, relationOf, remember } from '../engine/agent/directors';
import { clientOpinion, expectedRole, fairSalary, interestedClubs, loanClubs, loanObstacle, makeLoanOffer, makeOffer, searchLoan, signOffer, squadRoleAt } from '../engine/agent/offers';
import { eventInfo, isHomeClub, makePromise, optionObstacle, peopleWeek, personalityOf, promiseObstacle, promiseState, resolveEvent, spreadRumour } from '../engine/agent/people';
import { approachChance, isMinor } from '../engine/agent/recruit';
import { auctionObstacle, bluffChance, mentionRivals, packageCost, requestTerms, startAuction, termsOf } from '../engine/agent/talks';
import { absoluteWeek } from '../engine/agent/time';
import { advanceWeek, agentNewSeason, agentWeek } from '../engine/agent/week';
import { squadOf } from '../engine/league/game';
import { askingPrice, transferPlayer } from '../engine/market/transfers';
import { ageOf, playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { parseSave, serializeSave } from '../engine/save';
import type { AgentEventKind, ContractOffer, GameState, Player } from '../engine/types';
import { takeClient, testGame } from './helpers';

const world = (seed: string, start: 'summer' | 'season' = 'summer') => testGame(seed, ['it4', 'it5'], start);

function adult(g: GameState): Player {
  return Object.values(g.players).find((x) => x.teamId !== null && x.squad === 'senior' && !isMinor(g, x) && ageOf(x, g.meta.season) < 28 && squadRoleAt(g, x, x.teamId!) === 'titolare')!;
}

/** A free agent client with `n` offers from rich clubs. */
function contested(g: GameState, n = 1): { p: Player; offers: ContractOffer[] } {
  const p = adult(g);
  const clubs = g.teams.filter((t) => t.id !== p.teamId).slice(0, n);
  p.teamId = null;
  takeClient(g, p);
  const offers = clubs.map((t, i) => {
    t.finances.wageBudget = 1e9;
    return makeOffer(g, p, t.id, 'free', 0, Rng.fromSeed(`offerta${i}`))!;
  });
  return { p, offers };
}

describe('the package', () => {
  it('counts every item, and spreads one-off payments over the years', () => {
    const p = { value: 100_000, naturalRole: 'rotazione' as const };
    const base = { salary: 10_000, years: 2, signingBonus: 0, bonus: 0, clause: 0, sellOn: 0, agentFee: 0, squadRole: 'rotazione' as const };
    expect(packageCost(p, base)).toBe(10_000);
    expect(packageCost(p, { ...base, squadRole: 'titolare' })).toBeCloseTo(10_000 * (1 + TALKS.roleCost[1]));
    expect(packageCost({ ...p, naturalRole: 'riserva' }, { ...base, squadRole: 'titolare' })).toBeCloseTo(10_000 * (1 + TALKS.roleCost[2]));
    expect(packageCost(p, { ...base, signingBonus: 2_000 })).toBe(11_000);
    expect(packageCost(p, { ...base, signingBonus: 2_000, years: 4 })).toBe(10_500);
    expect(packageCost(p, { ...base, bonus: 1_000 })).toBe(10_000 + 1_000 * TALKS.bonusWeight);
    // A low clause is worth more to the player, so it costs the club more.
    expect(packageCost(p, { ...base, clause: 100_000 })).toBeGreaterThan(packageCost(p, { ...base, clause: 400_000 }));
    expect(packageCost(p, { ...base, sellOn: 0.05 })).toBeGreaterThan(10_000);
  });

  it('includes the place in the squad: better than the club thought, never worse', () => {
    const g = world('posto');
    const { p, offers: [o] } = contested(g);
    o.naturalRole = o.squadRole = 'rotazione';
    o.maxCost = o.tolerance = o.salary * 3;
    expect(requestTerms(g, o.id, { ...termsOf(o), squadRole: 'riserva' }).result).toBe('invalid');
    const poor = clientOpinion(g, p, { ...o, squadRole: 'riserva' });
    expect(poor.reasons).not.toEqual(clientOpinion(g, p, { ...o, squadRole: 'titolare' }).reasons);
    expect(requestTerms(g, o.id, { ...termsOf(o), squadRole: 'titolare' }).result).toBe('accepted');
    expect(o).toMatchObject({ squadRole: 'titolare', naturalRole: 'rotazione' });
    o.salary = fairSalary(g, p, o.clubId) * 2;
    expect(signOffer(g, o.id, true).ok).toBe(true);
    expect(p.contract.role).toBe('titolare');
    expect(expectedRole(g, p)).toBe('titolare');
  });

  it('the coach really considers the promised place, but strong rivals still win', () => {
    const g = world('allenatore', 'season');
    let helped = 0;
    let stuck = 0;
    for (const t of g.teams) {
      const squad = squadOf(g, t.id);
      const before = new Set(pickLineup(t.tactics.formation, squad).lineup);
      const reserves = squad.filter((p) => isAvailable(p) && !before.has(p.id) && p.role !== 'POR').sort((x, y) => playerOvr(y) - playerOvr(x));
      const starts = (p: Player) => {
        p.contract.role = 'titolare';
        const yes = pickLineup(t.tactics.formation, squad).lineup.includes(p.id);
        delete p.contract.role;
        return yes;
      };
      if (starts(reserves[0])) helped++;
      if (!starts(reserves[reserves.length - 1])) stuck++;
    }
    expect(helped).toBeGreaterThan(g.teams.length * 0.6);
    expect(stuck).toBeGreaterThan(g.teams.length * 0.5);
  });

  it('accepts a different mix that costs the same', () => {
    const g = world('scambio');
    const { offers: [o] } = contested(g);
    const t = termsOf(o);
    const swap = { ...t, salary: Math.round(t.salary * 0.9), signingBonus: t.signingBonus + Math.round(t.salary * 0.05) * t.years };
    expect(packageCost(o, swap)).toBeLessThanOrEqual(o.tolerance);
    expect(requestTerms(g, o.id, swap).result).toBe('accepted');
    expect(o.signingBonus).toBe(swap.signingBonus);
  });

  it('applies clause, bonuses, sell-on share and fees on signing', () => {
    const g = world('firma-completa');
    const { p, offers: [o] } = contested(g);
    const club = g.teams[o.clubId];
    Object.assign(o, { salary: 20_000, years: 2, signingBonus: 2_000, bonus: 1_000, clause: 500_000, sellOn: 0.05, agentFee: 1_000 });
    const cash = g.agent.cash;
    const clubCash = club.finances.cash;
    expect(signOffer(g, o.id).ok).toBe(true);
    const c = AGENT.commissionDefault;
    expect(g.agent.cash).toBe(cash + 20_000 * c + 2_000 * c + 1_000);
    expect(club.finances.cash).toBe(clubCash - 2_000 - 1_000);
    expect(p.contract.clause).toBe(500_000);
    // Sold by that club, even after the mandate: the agent gets his share, once.
    transferPlayer(g, p, g.teams.find((t) => t.id !== club.id)!.id, 200_000);
    const before = g.agent.cash;
    // Looking after the client costs a part of his commission.
    const weekly = AGENT.livingPerWeek + Math.round((20_000 * c * MONEY.assistance) / CALENDAR.weeksPerYear);
    expect(weeklyCosts(g.agent).total).toBe(weekly);
    agentWeek(g);
    expect(g.agent.cash).toBe(before + 10_000 - weekly);
    agentWeek(g);
    expect(g.agent.cash).toBe(before + 10_000 - 2 * weekly);
  });

  it('pays the appearance bonus only with enough matches', () => {
    for (const games of [TALKS.bonusAppearances - 1, TALKS.bonusAppearances]) {
      const g = world('bonus');
      const { p, offers: [o] } = contested(g);
      o.bonus = 5_000;
      o.years = 1;
      signOffer(g, o.id);
      p.stats = [{ season: g.meta.season, teamId: o.clubId, competitionId: 'x', appearances: games, starts: games } as Player['stats'][number]];
      g.meta.season++;
      const before = g.agent.ledger.length;
      agentNewSeason(g);
      const paid = g.agent.ledger.slice(before).filter((e) => e.category === 'commission').reduce((n, e) => n + e.amount, 0);
      expect(paid).toBe(games >= TALKS.bonusAppearances ? 5_000 * AGENT.commissionDefault : 0);
    }
  });

  it('a release clause caps the price', () => {
    const g = world('clausola');
    const p = adult(g);
    takeClient(g, p);
    for (const t of g.teams) Object.assign(t.finances, { cash: 1e9, wageBudget: 1e9 });
    const price = askingPrice(g, p);
    p.contract.clause = Math.round(price / 2);
    const clubs = interestedClubs(g, p);
    expect(clubs.length).toBeGreaterThan(0);
    for (const c of clubs) expect(c.fee).toBe(p.contract.clause);
  });
});

describe('pressure on the clubs', () => {
  it('an ultimatum closes the talks one way or the other', () => {
    const g = world('ultimatum');
    const { offers: [a, b] } = contested(g, 2);
    a.tolerance = a.maxCost = a.salary * 3;
    expect(requestTerms(g, a.id, { ...termsOf(a), salary: a.salary * 1.2 }, true).result).toBe('accepted');
    b.patience = 9;
    expect(requestTerms(g, b.id, { ...termsOf(b), salary: b.maxCost * 2 }, true).result).toBe('withdrawn');
    expect(relationOf(g, b.clubId).score).toBeLessThan(relationOf(g, a.clubId).score);
  });

  it('a discovered bluff is remembered and makes the next one harder', () => {
    let caught = 0;
    let worked = 0;
    for (let i = 0; i < 12; i++) {
      const g = world(`bluff${i}`);
      const { offers: [o] } = contested(g);
      o.maxCost = o.salary * 2;
      const chance = bluffChance(g, o.clubId);
      const cost = packageCost(o, o);
      if (mentionRivals(g, o.id).ok) {
        worked++;
        expect(packageCost(o, o)).toBeGreaterThan(cost);
      } else {
        caught++;
        expect(relationOf(g, o.clubId)).toMatchObject({ bluffs: 1 });
        expect(relationOf(g, o.clubId).score).toBeLessThan(0);
        expect(bluffChance(g, o.clubId)).toBeLessThan(chance);
      }
      expect(mentionRivals(g, o.id).ok).toBe(false);
    }
    expect(caught).toBeGreaterThan(0);
    expect(worked).toBeGreaterThan(0);
  }, 30_000);

  it('real competition always works', () => {
    const g = world('veri-rivali');
    const { offers: [o] } = contested(g, 2);
    g.agent.skills.negotiation = 1;
    expect(mentionRivals(g, o.id).ok).toBe(true);
  });

  it('an auction raises the best offer within the limits, once', () => {
    const g = world('asta');
    const { p, offers } = contested(g, 3);
    for (const [i, o] of offers.entries()) o.maxCost = o.salary * (1.3 + i * 0.3);
    const best = Math.max(...offers.map((o) => packageCost(o, o)));
    expect(startAuction(g, p.id).ok).toBe(true);
    expect(Math.max(...offers.map((o) => packageCost(o, o)))).toBeGreaterThan(best);
    for (const o of offers) expect(packageCost(o, o)).toBeLessThanOrEqual(o.maxCost + 1);
    expect(offers.some((o) => o.status === 'pending')).toBe(true);
    expect(auctionObstacle(g, p.id)).not.toBeNull();
  });
});

describe('sporting directors', () => {
  it('have a stable character and a memory that shuts doors', () => {
    const g = world('ds');
    const p = adult(g);
    takeClient(g, p);
    p.teamId = null;
    for (const t of g.teams) t.finances.wageBudget = 1e9;
    const club = interestedClubs(g, p)[0].clubId;
    expect(directorOf(g, club)).toEqual(directorOf(g, club));
    remember(g, club, -200, 'prova');
    expect(relationOf(g, club).score).toBeLessThan(DIRECTORS.closedBelow);
    expect(interestedClubs(g, p).some((c) => c.clubId === club)).toBe(false);
  });

  it('a new director starts from zero', () => {
    const g = world('ds-nuovo');
    for (const t of g.teams) remember(g, t.id, 10, 'prova');
    const before = new Map(g.teams.map((t) => [t.id, directorOf(g, t.id).name]));
    const changed = changeDirectors(g, Rng.fromSeed('x'));
    expect(changed.length).toBeGreaterThan(0);
    for (const id of changed) {
      expect(relationOf(g, id).score).toBe(0);
      expect(directorOf(g, id).name).not.toBe(before.get(id));
    }
  });
});

describe('loans', () => {
  it('lends a client who plays little and takes him back in June', () => {
    const g = world('prestito');
    const p = Object.values(g.players).find((x) => x.teamId !== null && x.squad === 'senior' && !isMinor(g, x) && ageOf(x, g.meta.season) <= 21 && (takeClient(g, x), loanClubs(g, x).length > 0 ? true : (g.agent.mandates.pop(), (x.agentId = null), false)))!;
    expect(p).toBeDefined();
    p.contract.expiresSeason = g.meta.season + 1;
    const home = p.teamId!;
    expect(loanObstacle(g, p)).toBeNull();
    expect(searchLoan(g, p.id).ok).toBe(true);
    const o = makeLoanOffer(g, p, loanClubs(g, p)[0].clubId);
    o.squadRole = 'titolare';
    mandateOf(g, p.id)!.morale = 0;
    const salary = p.contract.salary;
    expect(requestTerms(g, o.id, termsOf(o)).result).toBe('invalid');
    expect(signOffer(g, o.id)).toMatchObject({ ok: true });
    expect(p).toMatchObject({ teamId: o.clubId, loan: { fromTeamId: home, untilSeason: g.meta.season } });
    expect(p.contract.salary).toBe(salary);
    expect(squadOf(g, o.clubId)).toContain(p);
    expect(loanObstacle(g, p)).toMatch(/prestito/);
    // His club cannot see the season out without him coming back.
    p.contract.expiresSeason = g.meta.season + 3;
    while (!advanceWeek(g).seasonEnded);
    expect(p.loan).toBeNull();
    expect(p.teamId).toBe(home);
  }, 60_000);

  it('does not promise a new club to someone who has just arrived', () => {
    const g = world('appena-arrivato');
    const { p, offers: [o] } = contested(g);
    signOffer(g, o.id);
    expect(promiseObstacle(g, p, 'squadra')).toMatch(/appena arrivato/);
    expect(spreadRumour(g, p.id).ok).toBe(false);
  });
});

describe('people', () => {
  it('have a stable character, and different priorities', () => {
    const g = world('carattere');
    const ps = Object.values(g.players).slice(0, 200);
    expect(personalityOf(g, ps[0])).toEqual(personalityOf(g, ps[0]));
    expect(new Set(ps.map((p) => personalityOf(g, p).priority)).size).toBe(4);
  });

  it('those who love home prefer a club near home', () => {
    const g = world('casa');
    const rank = ['contrario', 'perplesso', 'favorevole', 'entusiasta'];
    let better = 0;
    for (const p of Object.values(g.players).filter((x) => x.teamId !== null && x.regionId === 'it' && personalityOf(g, x).priority === 'citta').slice(0, 15)) {
      p.teamId = null;
      const near = g.teams.find((t) => isHomeClub(g, p, t.id));
      const far = g.teams.find((t) => !isHomeClub(g, p, t.id));
      if (!near || !far) continue;
      const at = (clubId: number) => rank.indexOf(clientOpinion(g, p, { clubId, salary: p.contract.salary * 0.7, squadRole: 'riserva' }).opinion);
      if (at(near.id) > at(far.id)) better++;
    }
    expect(better).toBeGreaterThan(0);
  });

  it('a promise helps to get the mandate, and is judged when due', () => {
    const g = world('promesse', 'season');
    const p = adult(g);
    p.agentId = null;
    const terms = { commission: AGENT.commissionDefault, years: 1 };
    expect(approachChance(g, p, { ...terms, promises: ['squadra'] }).chance).toBeGreaterThan(approachChance(g, p, terms).chance);
    const m = takeClient(g, p);
    expect(makePromise(g, p.id, 'squadra').ok).toBe(true);
    expect(promiseObstacle(g, p, 'squadra')).not.toBeNull();
    const [x] = m.promises;
    expect(promiseState(g, p, x)).toBe('open');
    const trust = m.trust;
    x.dueWeek = absoluteWeek(g);
    expect(promiseState(g, p, x)).toBe('broken');
    peopleWeek(g, Rng.fromSeed('a'));
    expect(m.promises).toEqual([]);
    expect(m.trust).toBeLessThan(trust + PEOPLE.promises.broken.trust + 1);

    makePromise(g, p.id, 'stipendio');
    p.contract.salary *= PEOPLE.promises.raise;
    const low = m.trust;
    peopleWeek(g, Rng.fromSeed('b'));
    expect(m.trust).toBeGreaterThan(low);
    expect(g.agent.messages.at(-1)!.title).toMatch(/mantenuta/);
  });

  it('playing time is judged on the share of starts', () => {
    const g = world('minuti', 'season');
    const p = adult(g);
    const m = takeClient(g, p);
    makePromise(g, p.id, 'minutaggio');
    const [x] = m.promises;
    x.dueWeek = absoluteWeek(g);
    expect(promiseState(g, p, { ...x, matches: 20, starts: 10 })).toBe('kept');
    expect(promiseState(g, p, { ...x, matches: 20, starts: 9 })).toBe('broken');
    expect(promiseState(g, p, { ...x, matches: 3, starts: 0 })).toBe('kept');
  });

  it('every choice of every situation does something', () => {
    const kinds: AgentEventKind[] = ['panchina', 'infortunio', 'vuoleAndare', 'famiglia', 'personale', 'scandalo'];
    const start = world('eventi', 'season');
    for (const kind of kinds) {
      const setup = () => {
        const g = structuredClone(start);
        const p = adult(g);
        const m = takeClient(g, p);
        p.injury = kind === 'infortunio' ? { type: 'x', matchesRemaining: 6 } : null;
        const now = absoluteWeek(g);
        g.agent.events.push({ id: 7, kind, playerId: p.id, week: now, expiresWeek: now + 2 });
        return { g, p, m };
      };
      const first = setup();
      const options = eventInfo(first.g, first.g.agent.events[0]).options;
      expect(options.length).toBeGreaterThan(1);
      for (const o of options) {
        const { g, m } = setup();
        const before = [m.trust, m.morale];
        const { cash } = g.agent;
        expect(optionObstacle(g, o)).toBeNull();
        expect(resolveEvent(g, 7, o.id).ok).toBe(true);
        expect([m.trust, m.morale]).not.toEqual(before);
        expect(g.agent.cash).toBe(cash - (o.cost ?? 0));
        expect(g.agent.events).toEqual([]);
        expect(resolveEvent(g, 7, o.id).ok).toBe(false);
      }
    }
  });

  it('silence costs trust', () => {
    const g = world('silenzio', 'season');
    const p = adult(g);
    const m = takeClient(g, p);
    g.agent.events.push({ id: 7, kind: 'personale', playerId: p.id, week: absoluteWeek(g) - 2, expiresWeek: absoluteWeek(g) });
    const trust = m.trust;
    peopleWeek(g, Rng.fromSeed('a'));
    expect(m.trust).toBeLessThan(trust);
    expect(g.agent.events.some((e) => e.id === 7)).toBe(false);
  });

  it('rumours cannot be repeated at once', () => {
    const g = world('voci');
    const p = adult(g);
    takeClient(g, p);
    expect(spreadRumour(g, p.id).ok).toBe(true);
    expect(g.news.at(-1)!.kind).toBe('rumor');
    expect(spreadRumour(g, p.id).ok).toBe(false);
  });
});

describe('saves of the first version', () => {
  it('open with the new data filled in', () => {
    const g = world('vecchio');
    const { offers: [o] } = contested(g);
    const raw = JSON.parse(serializeSave(g));
    raw.meta.version = 1;
    for (const k of ['loanSearches', 'buzz', 'events', 'relations', 'directorChanges', 'sellOns']) delete raw.agent[k];
    for (const k of ['practice', 'courseFrom', 'examFrom', 'watching', 'observed', 'licence', 'office', 'staff', 'goals', 'milestones', 'loan', 'redWeeks']) delete raw.agent[k];
    delete raw.agent.seen;
    raw.agent.reputation = AGENT.levels[2].reputation;
    for (const k of ['morale', 'promises', 'seen', 'bench']) delete raw.agent.mandates[0][k];
    for (const k of ['signingBonus', 'bonus', 'clause', 'sellOn', 'agentFee', 'maxCost', 'tolerance', 'log', 'value']) delete raw.agent.offers[0][k];
    raw.agent.offers[0].maxSalary = o.salary + 500;
    const loaded = parseSave(JSON.stringify(raw));
    // The licence matches the level the career had reached.
    expect(loaded.agent).toMatchObject({ licence: 1, office: 0, staff: [], loan: null, redWeeks: 0 });
    expect(loaded.agent.goals.length).toBeGreaterThan(0);
    expect(loaded.agent.offers[0]).toMatchObject({ salary: o.salary, clause: 0, log: [] });
    agentWeek(loaded);
    const offer = loaded.agent.offers[0];
    expect(requestTerms(loaded, offer.id, { ...termsOf(offer), years: 1 }).result).toBe('accepted');
    expect(signOffer(loaded, offer.id).ok).toBe(true);
  });
});

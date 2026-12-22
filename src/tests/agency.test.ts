import { describe, expect, it } from 'vitest';
import { AGENT, CALENDAR, EXAM, GOALS, LICENCES, MONEY, OFFICES, SCOUTING, SKILLS, STAFF } from '../engine/config';
import { agentLevel, book, clientCapacity, levelIn, practise, practiceNeeded, seasonAccounts, skillOf, worksIn, gainReputation } from '../engine/agent/agent';
import { assignScout, checkBankruptcy, courseCost, dismiss, examChance, hire, hireObstacle, moveOffice, payWeek, repayBankLoan, staffCandidates, staffWeek, takeBankLoan, takeCourse, takeExam, taxesFor, weeklyCosts, yearlyDuties } from '../engine/agent/agency';
import { estimateAttribute, estimatePlayer } from '../engine/agent/estimate';
import { checkGoals, goalValue, setSeasonGoals } from '../engine/agent/goals';
import { approachObstacle, isMinor, isWithinReach, playerCountry, tripCost } from '../engine/agent/recruit';
import { attendTournament, forgetOldNotes, knowledgeOf, matchesToWatch, observe, scoutingWeek, tournamentObstacle, visitPlayer, watchMatch } from '../engine/agent/scouting';
import { absoluteWeek } from '../engine/agent/time';
import { advanceWeek } from '../engine/agent/week';
import { ageOf } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { parseSave, serializeSave } from '../engine/save';
import type { GameState, Player, StaffRole } from '../engine/types';
import { takeClient, testGame } from './helpers';

const world = (seed: string, start: 'summer' | 'season' = 'season') => {
  const g = testGame(seed, ['it4', 'it5'], start);
  g.agent.cash = 100_000;
  return g;
};
const free = (g: GameState): Player => Object.values(g.players).find((p) => isWithinReach(g, p) && p.teamId !== null && ageOf(p, g.meta.season) <= 20)!;
const width = (r: { low: number; high: number }) => r.high - r.low;
/** Hires the first candidate for a role, whatever the office. */
function employ(g: GameState, role: StaffRole, skill?: number) {
  g.agent.office = OFFICES.length - 1;
  const c = staffCandidates(g).find((x) => x.role === role)!;
  expect(hire(g, c.id).ok).toBe(true);
  const s = g.agent.staff.find((x) => x.id === c.id)!;
  if (skill !== undefined) s.skill = skill;
  return s;
}

describe('scouting', () => {
  it('a visit costs a day and the trip, and narrows the estimates', () => {
    const g = world('visita');
    const p = free(g);
    const before = estimatePlayer(g, p);
    const attr = estimateAttribute(g, p, 'pace');
    const cash = g.agent.cash;
    const cost = tripCost(g, p);
    expect(visitPlayer(g, p.id).ok).toBe(true);
    expect(g.agent.cash).toBe(cash - cost);
    expect(g.agent.time).toBe(AGENT.daysPerWeek - SCOUTING.days.visit);
    expect(width(estimatePlayer(g, p).ovr)).toBeLessThan(width(before.ovr));
    expect(width(estimatePlayer(g, p).potential)).toBeLessThan(width(before.potential));
    expect(width(estimateAttribute(g, p, 'pace'))).toBeLessThan(width(attr));
    expect(visitPlayer(g, p.id)).toMatchObject({ ok: false }); // once a week
  });

  it('never becomes certain, and fades with the years', () => {
    const g = world('memoria');
    const p = free(g);
    observe(g, p.id, 100);
    expect(width(estimatePlayer(g, p).potential)).toBeGreaterThan(0);
    g.agent.seen[p.id] = { n: 2, w: absoluteWeek(g) };
    g.meta.season++;
    expect(knowledgeOf(g, p.id)).toBeCloseTo(2 * SCOUTING.yearlyMemory);
    g.meta.season += 5;
    forgetOldNotes(g);
    expect(g.agent.seen[p.id]).toBeUndefined();
  });

  it('shows the starters of a match once it is played', () => {
    const g = world('partita');
    const f = matchesToWatch(g)[0];
    expect(watchMatch(g, f.id).ok).toBe(true);
    expect(watchMatch(g, f.id).ok).toBe(false);
    expect(g.agent.seen).toEqual({});
    advanceWeek(g);
    const seen = Object.keys(g.agent.seen).map(Number);
    expect(seen.length).toBeGreaterThanOrEqual(20);
    for (const id of seen) expect([f.homeId, f.awayId]).toContain(g.players[id].teamId);
    expect(g.agent.watching).toEqual([]);
    // The week after he can be visited again.
    expect(visitPlayer(g, seen[0]).ok).toBe(true);
  });

  it('also counts the last matchday of the season', () => {
    const g = world('ultima');
    while (g.meta.week < CALENDAR.weeksPerYear) advanceWeek(g);
    const f = matchesToWatch(g)[0];
    expect(watchMatch(g, f.id).ok).toBe(true);
    expect(advanceWeek(g).seasonEnded).toBe(true);
    expect(Object.keys(g.agent.seen).length).toBeGreaterThan(10);
  }, 30_000);

  it('offers youth tournaments only in their weeks', () => {
    const g = world('torneo', 'summer');
    expect(tournamentObstacle(g, 'it')).not.toBeNull();
    g.meta.week = SCOUTING.tournament.weeks[0];
    expect(tournamentObstacle(g, 'en')).not.toBeNull(); // no work abroad yet
    expect(attendTournament(g, 'it').ok).toBe(true);
    const seen = Object.keys(g.agent.seen).map((id) => g.players[Number(id)]);
    expect(seen).toHaveLength(SCOUTING.tournament.players);
    for (const p of seen) expect(ageOf(p, g.meta.season)).toBeLessThanOrEqual(SCOUTING.tournament.maxAge);
    expect(attendTournament(g, 'it').ok).toBe(false);
  });

  it('is done by the scouts too, the better the more', () => {
    const count = (skill: number) => {
      const g = world('osservatore');
      employ(g, 'scout', skill);
      scoutingWeek(g, Rng.fromSeed('x'));
      for (const id of Object.keys(g.agent.seen)) expect(playerCountry(g, g.players[Number(id)])).toBe('it');
      return Object.keys(g.agent.seen).length;
    };
    expect(count(80)).toBeGreaterThan(count(20));
    const g = world('osservatore');
    expect(assignScout(g, employ(g, 'scout').id, 'en').ok).toBe(false);
  });
});

describe('skills', () => {
  it('grow with practice, more slowly when high, never above 100', () => {
    const g = world('pratica');
    g.agent.skills.charisma = 20;
    practise(g, 'charisma', practiceNeeded(20) + 1);
    expect(g.agent.skills.charisma).toBe(21);
    expect(g.agent.practice.charisma).toBeCloseTo(1);
    expect(practiceNeeded(80)).toBeGreaterThan(practiceNeeded(20));
    g.agent.skills.legal = 99;
    practise(g, 'legal', 10_000);
    expect(g.agent.skills.legal).toBe(100);
  });

  it('grow with courses, one at a time', () => {
    const g = world('corso');
    const before = g.agent.skills.network;
    const cost = courseCost(g.agent, 'network');
    expect(takeCourse(g, 'network').ok).toBe(true);
    expect(g.agent.skills.network).toBe(before + SKILLS.course.points);
    expect(g.agent.cash).toBe(100_000 - cost);
    expect(takeCourse(g, 'network').ok).toBe(false);
    g.meta.week += SKILLS.course.cooldownWeeks;
    g.agent.time = AGENT.daysPerWeek;
    expect(takeCourse(g, 'network').ok).toBe(true);
  });
});

describe('licence', () => {
  it('holds back the career level and the work abroad', () => {
    const g = world('licenza');
    g.agent.reputation = 100;
    expect(agentLevel(g.agent)).toBe(AGENT.levels[LICENCES[0].maxLevel]);
    expect(worksIn(g.agent, 'en')).toBe(false);
    g.agent.licence = LICENCES.length - 1;
    expect(agentLevel(g.agent).id).toBe('super');
    expect(worksIn(g.agent, 'en')).toBe(true);
  });

  it('needs reputation, money and an exam that can be failed', () => {
    const g = world('esame');
    expect(takeExam(g).ok).toBe(false);
    g.agent.reputation = LICENCES[1].reputation;
    let passed = 0;
    const tries = 60;
    const chance = examChance(g.agent);
    for (let i = 0; i < tries; i++) {
      const copy = structuredClone(g);
      copy.meta.seed = `esame-${i}`;
      const cash = copy.agent.cash;
      if (takeExam(copy).ok) {
        passed++;
        expect(copy.agent.licence).toBe(1);
      } else {
        expect(copy.agent.licence).toBe(0);
        expect(copy.agent.examFrom).toBe(absoluteWeek(copy) + EXAM.cooldownWeeks);
        expect(takeExam(copy).ok).toBe(false);
      }
      expect(copy.agent.cash).toBe(cash - LICENCES[1].cost);
    }
    expect(Math.abs(passed / tries - chance)).toBeLessThan(0.2);
  });

  it('limits how many minors can be represented', () => {
    const g = world('minorenni');
    const minors = Object.values(g.players).filter((p) => isMinor(g, p) && ageOf(p, g.meta.season) >= AGENT.minAge && isWithinReach(g, p) && p.agentId == null);
    expect(minors.length).toBeGreaterThan(LICENCES[0].minors);
    expect(approachObstacle(g, minors[0])).toBeNull();
    for (const p of minors.slice(1, 1 + LICENCES[0].minors)) takeClient(g, p);
    expect(approachObstacle(g, minors[0])).toContain('minorenni');
  });

  it('abroad only the reputation made there opens the best doors', () => {
    const g = world('estero');
    Object.assign(g.agent, { licence: 2, reputation: 60 });
    expect(levelIn(g.agent, 'en').maxOvr).toBeLessThan(levelIn(g.agent, 'it').maxOvr);
    g.agent.countryReputation.en = 60;
    expect(levelIn(g.agent, 'en')).toBe(levelIn(g.agent, 'it'));
  });
});

describe('office and staff', () => {
  it('a bigger office has a cost, a rent and room for more people and clients', () => {
    const g = world('sede');
    const capacity = clientCapacity(g.agent);
    expect(hireObstacle(g, 'scout')).not.toBeNull(); // nobody works at the agent's home
    expect(moveOffice(g, 1).ok).toBe(true);
    expect(g.agent.cash).toBe(100_000 - OFFICES[1].setup);
    expect(clientCapacity(g.agent)).toBe(capacity + OFFICES[1].clients);
    const c = staffCandidates(g)[0];
    expect(hire(g, c.id).ok).toBe(true);
    expect(clientCapacity(g.agent)).toBe(capacity + OFFICES[1].clients + STAFF.clientsPerPerson);
    expect(hireObstacle(g, 'avvocato')).not.toBeNull(); // full
    expect(moveOffice(g, 0).ok).toBe(false); // no room for him at home
    expect(weeklyCosts(g.agent).total).toBe(AGENT.livingPerWeek + OFFICES[1].rent + c.salary);
    const cash = g.agent.cash;
    expect(dismiss(g, c.id).ok).toBe(true);
    expect(g.agent.cash).toBe(cash - c.salary * STAFF.severanceWeeks);
  });

  it('candidates are the same until they change, better for a well-known agent', () => {
    const g = world('candidati');
    expect(staffCandidates(g)).toEqual(staffCandidates(g));
    const mean = () => staffCandidates(g).reduce((n, c) => n + c.skill, 0) / staffCandidates(g).length;
    const before = mean();
    g.agent.reputation = 90;
    expect(mean()).toBeGreaterThan(before + 20);
  });

  it('every role helps in its own way', () => {
    const g = world('ruoli');
    const legal = skillOf(g.agent, 'legal');
    employ(g, 'avvocato', 60);
    expect(skillOf(g.agent, 'legal')).toBeCloseTo(legal + 30);
    const p = free(g);
    const m = takeClient(g, p);
    p.injury = { type: 'x', matchesRemaining: 30 } as Player['injury'];
    const morale = m.morale;
    employ(g, 'mental', 80);
    employ(g, 'preparatore', 90);
    const rng = Rng.fromSeed('cure');
    for (let i = 0; i < 20; i++) staffWeek(g, rng);
    expect(m.morale).toBeGreaterThan(morale);
    expect(p.injury!.matchesRemaining).toBeLessThan(30);
  });
});

describe('taxes, bank and bankruptcy', () => {
  it('taxes only the profit, by brackets, less with an accountant', () => {
    const g = world('tasse');
    const s = g.meta.season;
    book(g, 'commission', 40_000, 'x');
    book(g, 'travel', -10_000, 'x');
    book(g, 'loan', 50_000, 'x');
    book(g, 'tax', -3_000, 'x');
    const [b0, b1] = MONEY.taxBrackets;
    const due = Math.round(b0.upTo * b0.rate + (30_000 - b0.upTo) * b1.rate);
    expect(taxesFor(g, s)).toEqual({ profit: 30_000, tax: due });
    expect(seasonAccounts(g, s).income).toBe(40_000);
    employ(g, 'commercialista', 50);
    expect(taxesFor(g, s).tax).toBe(Math.round(due * (1 - 50 * STAFF.taxSaving)));
    const cash = g.agent.cash;
    const { tax } = taxesFor(g, s);
    g.meta.season++;
    yearlyDuties(g);
    expect(g.agent.cash).toBe(cash - tax - LICENCES[0].fee);
    expect(taxesFor(world('perdita'), s).tax).toBe(0);
  });

  it('a loan is paid back with interest in the agreed weeks', () => {
    const g = world('prestito');
    const weeks = MONEY.loanWeeks[0];
    expect(takeBankLoan(g, MONEY.loanMax[0] + 1, weeks).ok).toBe(false);
    expect(takeBankLoan(g, MONEY.loanMax[0], weeks).ok).toBe(true);
    expect(takeBankLoan(g, 100, weeks).ok).toBe(false);
    expect(g.agent.cash).toBe(100_000 + MONEY.loanMax[0]);
    for (let i = 0; i < weeks; i++) payWeek(g);
    expect(g.agent.loan).toBeNull();
    const back = -g.agent.ledger.filter((e) => e.category === 'loan' && e.amount < 0).reduce((n, e) => n + e.amount, 0);
    expect(back).toBeGreaterThan(MONEY.loanMax[0] * (1 + MONEY.loanRate * 0.95));
    takeBankLoan(g, 1_000, weeks);
    expect(repayBankLoan(g).ok).toBe(true);
    expect(g.agent.loan).toBeNull();
  });

  it('warns, forgives who recovers, then closes the agency', () => {
    const g = world('fallimento');
    g.agent.cash = -10;
    for (let i = 0; i < MONEY.redWeeks - 1; i++) checkBankruptcy(g);
    expect(g.agent.over).toBeUndefined();
    expect(g.agent.messages.filter((m) => m.title === 'Conto in rosso')).toHaveLength(MONEY.redWarnings.length);
    g.agent.cash = 10;
    checkBankruptcy(g);
    expect(g.agent.redWeeks).toBe(0);
    g.agent.cash = -10;
    for (let i = 0; i < MONEY.redWeeks; i++) checkBankruptcy(g);
    expect(g.agent.over).toEqual({ season: g.meta.season, week: g.meta.week });
    const frozen = serializeSave(g);
    advanceWeek(g);
    expect(serializeSave(g)).toBe(frozen);
    expect(parseSave(frozen).agent.over).toBeDefined();
  });
});

describe('goals', () => {
  it('are three a season, reward once and are never already reached', () => {
    const g = world('obiettivi');
    for (let i = 0; i < 20; i++) {
      g.meta.season++;
      setSeasonGoals(g);
      expect(g.agent.goals).toHaveLength(GOALS.perSeason);
      for (const goal of g.agent.goals) expect(goalValue(g, goal)).toBeLessThan(goal.target);
    }
    g.agent.goals = [{ kind: 'contratti', target: 2, start: g.agent.signed, done: false }];
    checkGoals(g);
    expect(g.agent.goals[0].done).toBe(false);
    g.agent.signed += 2;
    g.agent.milestones = GOALS.milestones.map((m) => m.id);
    const rep = g.agent.reputation;
    checkGoals(g);
    checkGoals(g);
    expect(g.agent.goals[0].done).toBe(true);
    const once = world('obiettivi');
    once.agent.reputation = rep;
    gainReputation(once, GOALS.seasonReward, 'it');
    expect(g.agent.reputation).toBeCloseTo(once.agent.reputation);
  });

  it('career milestones stay reached', () => {
    const g = world('traguardi');
    g.agent.office = 1;
    checkGoals(g);
    expect(g.agent.milestones).toContain('primoUfficio');
    expect(g.agent.milestones).toContain('conto100k');
    g.agent.office = 0;
    checkGoals(g);
    expect(g.agent.milestones.filter((m) => m === 'primoUfficio')).toHaveLength(1);
  });
});

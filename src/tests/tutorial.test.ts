import { createAgent, DEFAULT_AGENT, renameAgency } from '../engine/agent/agent';
import { describe, expect, it } from 'vitest';
import { AGENT, LIMITS, TUTORIAL } from '../engine/config';
import { searchClubs, pendingOffers, searchObstacle, signOffer } from '../engine/agent/offers';
import { approachPlayer } from '../engine/agent/approach';
import { approachChance } from '../engine/agent/recruit';
import { readTutorial, setTutorialHidden, suggestedPlayers, TUTORIAL_STEPS, tutorialStep } from '../engine/agent/tutorial';
import { advanceWeek } from '../engine/agent/week';
import { teamPlayers } from '../engine/league/roster';
import { transferPlayer } from '../engine/market/transfers';
import { isPacked, pack, unpack } from '../engine/pack';
import { packSave, parseSave, serializeSave, unpackSave } from '../engine/save';
import { takeClient, testGame } from './helpers';

const TERMS = { commission: AGENT.commissionDefault, years: 1 };

describe('name of the agency', () => {
  it('is chosen at the start, made from the surname when empty, and can be changed', () => {
    const named = createAgent({ ...DEFAULT_AGENT, agency: '  Gol   e Affari ' }, 2027);
    expect(named.agency).toBe('Gol e Affari');
    expect(createAgent({ ...DEFAULT_AGENT, agency: ' ' }, 2027).agency).toBe('Agenzia Rossi');
    const g = testGame('nome', ['it5']);
    expect(renameAgency(g, '   ').ok).toBe(false);
    expect(renameAgency(g, 'x'.repeat(100)).ok).toBe(true);
    expect(g.agent.agency).toHaveLength(AGENT.agencyNameMax);
  });

  it('is given to the careers of the sixth version', () => {
    const g = testGame('sesta', ['it5']);
    const raw = JSON.parse(serializeSave(g));
    raw.meta.version = 6;
    delete raw.agent.agency;
    raw.agent.offers = [{ id: 1, squadRole: 'rotazione', playerId: 1, status: 'refused' }];
    const { agent } = parseSave(JSON.stringify(raw));
    expect(agent.agency).toBe('Agenzia Rossi');
    expect(agent.offers[0].naturalRole).toBe('rotazione');
  });
});

describe('guide of the first weeks', () => {
  it('leads whoever follows it to the first contract, from the first day', () => {
    for (const seed of ['guida1', 'guida2', 'guida3']) {
      const g = testGame(seed, ['it3', 'it4', 'it5'], 'summer');
      const seen: string[] = [];
      let weeks = 0;
      // Does only what the guide says.
      while (g.agent.signed === 0 && weeks < 12) {
        const step = tutorialStep(g)!;
        if (seen.at(-1) !== step) seen.push(step);
        if (step === 'assistito') {
          for (const p of suggestedPlayers(g)) if (approachPlayer(g, p.id, TERMS).ok) break;
        } else if (step === 'club') {
          for (const m of g.agent.mandates) if (searchObstacle(g, g.players[m.playerId]) === null) searchClubs(g, m.playerId);
        } else if (step === 'contratto') {
          for (const o of pendingOffers(g)) if (signOffer(g, o.id).ok) break;
        } else if (g.agent.searches.length === 0) {
          for (const m of g.agent.mandates) if (searchObstacle(g, g.players[m.playerId]) === null) searchClubs(g, m.playerId);
        }
        if (tutorialStep(g) === step || step === 'club') {
          advanceWeek(g);
          weeks++;
        }
      }
      expect(g.agent.signed).toBeGreaterThan(0);
      expect(seen[0]).toBe('assistito');
      expect(seen).toContain('contratto');
      expect(tutorialStep(g)).toBe('conti');
    }
  }, 60_000);

  it('suggests willing players without a club', () => {
    const g = testGame('consigli', ['it3', 'it4', 'it5'], 'summer');
    const ps = suggestedPlayers(g);
    expect(ps).toHaveLength(TUTORIAL.suggestions);
    for (const p of ps) {
      expect(p.teamId).toBeNull();
      expect(approachChance(g, p, TERMS).chance).toBeGreaterThan(0.45);
    }
    g.agent.done.meeting = LIMITS.meeting;
    expect(suggestedPlayers(g)).toHaveLength(0);
  });

  it('goes back when the only client leaves, ends when read, can be hidden and reopened', () => {
    const g = testGame('passi', ['it5']);
    takeClient(g, Object.values(g.players)[0]);
    expect(tutorialStep(g)).toBe('club');
    g.agent.mandates = [];
    expect(tutorialStep(g)).toBe('assistito');
    // What must be done cannot be skipped by reading.
    readTutorial(g, 'assistito');
    expect(tutorialStep(g)).toBe('assistito');
    g.agent.signed = 1;
    expect(tutorialStep(g)).toBe('conti');
    readTutorial(g, 'conti');
    expect(tutorialStep(g)).toBe(TUTORIAL_STEPS.at(-1));
    setTutorialHidden(g, true);
    expect(tutorialStep(g)).toBeNull();
    setTutorialHidden(g, false);
    readTutorial(g, 'crescere');
    expect(tutorialStep(g)).toBeNull();
    setTutorialHidden(g, false);
    expect(tutorialStep(g)).toBe('conti');
  });
});

describe('compact saves', () => {
  it('lose nothing and take less than half of the space', () => {
    const g = testGame('compatto', ['it5']);
    advanceWeek(g);
    const plain = serializeSave(g);
    const small = packSave(g);
    expect(small.length).toBeLessThan(plain.length / 2);
    expect(serializeSave(unpackSave(small))).toBe(plain);
    expect(serializeSave(parseSave(small))).toBe(plain);
    // A game read back goes on exactly as the original one.
    const back = parseSave(small);
    advanceWeek(back);
    advanceWeek(g);
    expect(serializeSave(back)).toBe(serializeSave(g));
  });

  it('keep every kind of value', () => {
    const x = { a: [], b: {}, c: [[1, [2]], { d: null }], e: 'x', f: false, g: -1, h: [-1, 0], 5: { a: [], b: {} } };
    expect(unpack(JSON.parse(JSON.stringify(pack(x))))).toEqual(x);
    expect(unpack(pack({ a: 1, b: undefined }))).toEqual({ a: 1 });
    expect(isPacked(x)).toBe(false);
    expect(() => parseSave('{"packed":1,"shapes":[],"data":[3,1]}')).toThrow(/danneggiato/);
  });

  it('of the fourth version get the guide, hidden if the career is under way', () => {
    const g = testGame('v4', ['it5']);
    for (const signed of [0, 3]) {
      const raw = JSON.parse(serializeSave(g));
      raw.meta.version = 4;
      raw.agent.signed = signed;
      delete raw.agent.tutorial;
      expect(parseSave(JSON.stringify(raw)).agent.tutorial).toEqual({ read: [], hidden: signed > 0 });
    }
  });
});

describe('index of the squads', () => {
  it('follows the transfers without being rebuilt', () => {
    const g = testGame('indice', ['it5']);
    const [a, b] = [0, 1];
    const p = teamPlayers(g, a)[3];
    const before = teamPlayers(g, a).length;
    transferPlayer(g, p, b, 0);
    expect(teamPlayers(g, a)).toHaveLength(before - 1);
    // Same content and order as reading all the players.
    const scan = Object.values(g.players).filter((x) => !x.retired && x.teamId === b).map((x) => x.id);
    expect(teamPlayers(g, b).map((x) => x.id)).toEqual(scan);
    transferPlayer(g, p, null, 0);
    expect(teamPlayers(g, b).map((x) => x.id)).not.toContain(p.id);
  });
});

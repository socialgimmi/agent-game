import { SAVE_VERSION } from '../engine/league/game';
import { describe, expect, it } from 'vitest';
import { createGame } from '../engine/league/game';
import { playerOvr } from '../engine/ratings';
import { migrate } from '../engine/save';
import { ATTRIBUTE_KEYS, type GameState } from '../engine/types';

describe('player attributes', () => {
  it('has at least 15 attributes, all in range', () => {
    expect(ATTRIBUTE_KEYS.length).toBeGreaterThanOrEqual(15);
    const g = createGame({ seed: 'attributi', managerName: 'T', userTeamId: 0, saveId: 'x', now: 0, leagues: ['it1'] });
    for (const p of Object.values(g.players)) {
      for (const k of ATTRIBUTE_KEYS) {
        expect(p.attrs[k]).toBeGreaterThanOrEqual(1);
        expect(p.attrs[k]).toBeLessThanOrEqual(99);
      }
    }
  });

  it('converts version 4 saves (8 attributes) keeping the OVR close', () => {
    const g = createGame({ seed: 'migrazione', managerName: 'T', userTeamId: 0, saveId: 'x', now: 0, leagues: ['it1'] });
    const old = structuredClone(g) as GameState;
    old.meta.version = 4;
    // Rebuild old-style attributes from the new ones.
    for (const p of Object.values(old.players)) {
      const a = p.attrs;
      (p as unknown as { attrs: Record<string, number> }).attrs = {
        pace: a.pace,
        shooting: Math.round((a.finishing + a.longShots) / 2),
        passing: Math.round((a.passing + a.vision) / 2),
        dribbling: Math.round((a.dribbling + a.ballControl) / 2),
        defending: Math.round((a.tackling + a.marking) / 2),
        physical: Math.round((a.stamina + a.strength) / 2),
        diving: a.diving,
        reflexes: a.reflexes,
      };
    }
    const converted = migrate(old);
    expect(converted.meta.version).toBe(SAVE_VERSION);
    let diff = 0;
    for (const p of Object.values(converted.players)) {
      for (const k of ATTRIBUTE_KEYS) expect(typeof p.attrs[k]).toBe('number');
      diff += Math.abs(playerOvr(p) - playerOvr(g.players[p.id]));
    }
    expect(diff / Object.keys(converted.players).length).toBeLessThan(4);
  });
});

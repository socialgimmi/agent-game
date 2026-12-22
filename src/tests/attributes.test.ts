import { describe, expect, it } from 'vitest';
import { ATTRIBUTE_KEYS } from '../engine/types';
import { testGame } from './helpers';

describe('player attributes', () => {
  it('has at least 15 attributes, all in range', () => {
    expect(ATTRIBUTE_KEYS.length).toBeGreaterThanOrEqual(15);
    const g = testGame('attributi', ['it1']);
    for (const p of Object.values(g.players)) {
      for (const k of ATTRIBUTE_KEYS) {
        expect(p.attrs[k]).toBeGreaterThanOrEqual(1);
        expect(p.attrs[k]).toBeLessThanOrEqual(99);
      }
    }
  });

});

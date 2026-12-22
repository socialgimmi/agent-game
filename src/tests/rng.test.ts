import { describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';

describe('Rng', () => {
  it('is deterministic for a given seed', () => {
    const a = Rng.fromSeed('ciao');
    const b = Rng.fromSeed('ciao');
    const seqA = Array.from({ length: 100 }, () => a.next());
    const seqB = Array.from({ length: 100 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('differs between seeds', () => {
    const a = Rng.fromSeed('uno');
    const b = Rng.fromSeed('due');
    expect(Array.from({ length: 10 }, () => a.next())).not.toEqual(Array.from({ length: 10 }, () => b.next()));
  });

  it('can be saved and restored', () => {
    const a = Rng.fromSeed(42);
    for (let i = 0; i < 37; i++) a.next();
    const b = Rng.fromState(JSON.parse(JSON.stringify(a.getState())));
    expect(Array.from({ length: 20 }, () => b.next())).toEqual(Array.from({ length: 20 }, () => a.next()));
  });

  it('forks are reproducible and independent of later draws', () => {
    const a = Rng.fromSeed('x');
    const f1 = a.fork('match-1').next();
    const b = Rng.fromSeed('x');
    expect(b.fork('match-1').next()).toBe(f1);
    expect(b.fork('match-2').next()).not.toBe(f1);
  });

  it('produces values in range with sensible distributions', () => {
    const r = Rng.fromSeed('dist');
    let sum = 0;
    let sumNormal = 0;
    let sumSq = 0;
    let sumPoisson = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      sum += x;
      const k = r.int(3, 7);
      expect(k).toBeGreaterThanOrEqual(3);
      expect(k).toBeLessThanOrEqual(7);
      const z = r.normal(10, 2);
      sumNormal += z;
      sumSq += (z - 10) ** 2;
      sumPoisson += r.poisson(2.6);
    }
    expect(sum / N).toBeCloseTo(0.5, 1);
    expect(sumNormal / N).toBeCloseTo(10, 1);
    expect(Math.sqrt(sumSq / N)).toBeCloseTo(2, 1);
    expect(sumPoisson / N).toBeCloseTo(2.6, 1);
  });

  it('weighted() respects weights', () => {
    const r = Rng.fromSeed('w');
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 10000; i++) counts[r.weighted(['a', 'b'] as const, (x) => (x === 'a' ? 3 : 1))]++;
    expect(counts.a / 10000).toBeGreaterThan(0.72);
    expect(counts.a / 10000).toBeLessThan(0.78);
  });
});

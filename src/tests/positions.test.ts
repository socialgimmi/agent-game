import { describe, expect, it } from 'vitest';
import { pickLineup, positionRating } from '../engine/ai/lineup';
import { POSITION_FIT, POSITION_WEIGHTS } from '../engine/config';
import { FORMATIONS, FORMATION_IDS } from '../engine/formations';
import { generatePlayer } from '../engine/generator/player';
import { generateSquad } from '../engine/generator/world';
import { createGame, squadOf } from '../engine/league/game';
import { playDay } from '../engine/league/round';
import { addPlayerForRole } from '../engine/market/squad';
import { computeUnits, type OnPitch } from '../engine/match/simulate';
import { neededPosition, POSITION_ROLE, positionFit } from '../engine/positions';
import { computeOvr, playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { migrate } from '../engine/save';
import { POSITIONS, type GameState, type Player, type Position } from '../engine/types';

const small = (seed: string) => createGame({ seed, managerName: 'Test', userTeamId: 0, saveId: 'test', now: 0, leagues: ['it1', 'it2'] });

describe('playing positions', () => {
  it('has OVR weights summing to 1 and a fit matrix with 1 on the diagonal', () => {
    for (const pos of POSITIONS) {
      const sum = Object.values(POSITION_WEIGHTS[pos]).reduce((a, b) => a + (b ?? 0), 0);
      expect(sum).toBeCloseTo(1, 6);
      expect(POSITION_FIT[pos][pos]).toBe(1);
      for (const q of POSITIONS) expect(POSITION_FIT[pos][q]).toBeLessThanOrEqual(1);
    }
    // Symmetric sides: a left back fits right back as a right back fits left back.
    expect(POSITION_FIT.LB.RB).toBe(POSITION_FIT.RB.LB);
    expect(POSITION_FIT.LW.LB).toBe(POSITION_FIT.RW.RB);
  });

  it('gives every formation slot a position of a coherent role', () => {
    for (const f of FORMATION_IDS) {
      const slots = FORMATIONS[f];
      expect(slots[0].pos).toBe('GK');
      expect(slots.filter((s) => s.pos === 'GK')).toHaveLength(1);
      for (const s of slots) {
        // Wide midfielders are wingers and the second striker an attacking midfielder: role and position may differ by one line.
        const roles = ['POR', 'DIF', 'CEN', 'ATT'];
        expect(Math.abs(roles.indexOf(POSITION_ROLE[s.pos]) - roles.indexOf(s.role))).toBeLessThanOrEqual(1);
      }
    }
    // A back four is left back, two centre backs, right back.
    expect(FORMATIONS['4-3-3'].slice(1, 5).map((s) => s.pos)).toEqual(['LB', 'CB', 'CB', 'RB']);
    expect(FORMATIONS['4-3-3'].slice(8).map((s) => s.pos)).toEqual(['LW', 'ST', 'RW']);
    expect(FORMATIONS['4-2-3-1'].map((s) => s.pos)).toContain('AM');
    expect(FORMATIONS['4-2-3-1'].filter((s) => s.pos === 'DM')).toHaveLength(2);
  });

  it('generates players whose attributes fit their position', () => {
    const rng = Rng.fromSeed('posizioni');
    const make = (position: Position, id: number) =>
      generatePlayer(rng, { id, role: POSITION_ROLE[position], position, age: 26, targetOvr: 75, season: 2027, teamId: null });
    const winger = make('LW', 1);
    const centreBack = make('CB', 2);
    const holder = make('DM', 3);
    const striker = make('ST', 4);
    expect(winger.position).toBe('LW');
    expect(winger.role).toBe('ATT');
    for (const p of [winger, centreBack, holder, striker]) expect(Math.abs(playerOvr(p) - 75)).toBeLessThanOrEqual(1);
    expect(winger.attrs.crossing).toBeGreaterThan(centreBack.attrs.crossing + 10);
    expect(centreBack.attrs.heading).toBeGreaterThan(winger.attrs.heading + 10);
    expect(holder.attrs.tackling).toBeGreaterThan(striker.attrs.tackling + 20);
    // The same attributes rate differently in another position.
    expect(computeOvr(centreBack.attrs, 'LW')).toBeLessThan(computeOvr(centreBack.attrs, 'CB') - 10);
  });

  it('builds squads covering every position', () => {
    let id = 1;
    const squad = generateSquad(Rng.fromSeed('rosa-posizioni'), 1, 70, 2027, () => id++);
    const count = (pos: Position) => squad.filter((p) => p.position === pos).length;
    expect(count('GK')).toBeGreaterThanOrEqual(2);
    expect(count('CB')).toBeGreaterThanOrEqual(3);
    for (const pos of ['LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'] as Position[]) expect(count(pos), pos).toBeGreaterThanOrEqual(1);
    for (const p of squad) expect(POSITION_ROLE[p.position]).toBe(p.role);
  });

  it('penalises players out of position and rewards learned positions', () => {
    let id = 1;
    const squad = generateSquad(Rng.fromSeed('fuori-ruolo'), 1, 70, 2027, () => id++);
    const cb = squad.find((p) => p.position === 'CB')!;
    expect(positionFit(cb, 'CB')).toBe(1);
    expect(positionFit(cb, 'ST')).toBeLessThan(0.8);
    expect(positionRating(cb, 'ST')).toBeLessThan(positionRating(cb, 'CB') * 0.8);
    const plain = { ...cb, altPositions: [] as Position[] };
    const learned = { ...cb, altPositions: ['RB'] as Position[] };
    expect(positionFit(learned, 'RB')).toBeGreaterThan(positionFit(plain, 'RB'));
    // A full back played at centre back makes the defence weaker than a real centre back.
    const lb = squad.find((p) => p.position === 'LB')!;
    const unit = (p: Player) =>
      computeUnits([{ p, role: 'DIF', pos: 'CB', energy: 100, yellow: false, line: {} as OnPitch['line'] }], '4-4-2').defense;
    const lbAsCb = { ...lb, attrs: { ...cb.attrs } };
    expect(unit(lbAsCb)).toBeLessThan(unit(cb));
  });

  it('puts players in their natural positions when the squad allows it', () => {
    let id = 1;
    const squad = generateSquad(Rng.fromSeed('schieramento'), 1, 72, 2027, () => id++);
    const byId = new Map(squad.map((p) => [p.id, p]));
    for (const f of ['4-3-3', '4-4-2', '3-5-2', '4-2-3-1'] as const) {
      const { lineup } = pickLineup(f, squad);
      const natural = lineup.filter((pid, i) => positionFit(byId.get(pid!)!, FORMATIONS[f][i].pos) >= 0.9).length;
      expect(natural, f).toBeGreaterThanOrEqual(9);
    }
  });

  it('makes CPU clubs replace the position they are missing', () => {
    const g = small('rinforzi');
    const team = g.teams[3];
    for (const p of squadOf(g, team.id).filter((x) => x.position === 'LB')) p.teamId = null;
    expect(neededPosition(squadOf(g, team.id), 'DIF')).toBe('LB');
    const added = addPlayerForRole(g, team.id, 'DIF', Rng.fromSeed('lb'));
    expect(added.position === 'LB' || added.altPositions?.includes('LB')).toBe(true);
  });

  it('converts version 6 saves, spreading each squad over the positions', () => {
    const g = small('posizioni-vecchie');
    const old = structuredClone(g) as GameState;
    old.meta.version = 6;
    for (const p of Object.values(old.players)) {
      delete (p as Partial<Player>).position;
      delete p.altPositions;
    }
    const m = migrate(old);
    const squad = squadOf(m, 0);
    for (const p of Object.values(m.players)) {
      expect(POSITIONS).toContain(p.position);
      expect(POSITION_ROLE[p.position]).toBe(p.role);
    }
    for (const pos of ['GK', 'LB', 'CB', 'RB', 'ST'] as Position[]) expect(squad.some((p) => p.position === pos), pos).toBe(true);
    playDay(m);
  });
});

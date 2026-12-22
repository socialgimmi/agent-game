import { describe, expect, it } from 'vitest';
import { GENERATION } from '../engine/config';
import { GROUP_LABELS, LEAGUES } from '../engine/leagues/leagues';
import { generateAttributes, generatePlayer } from '../engine/generator/player';
import { REGION_BY_ID } from '../engine/generator/regions';
import { generateWorld } from '../engine/generator/world';
import { ageOf, computeOvr, marketValue, playerOvr, salaryDemand } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { ATTRIBUTE_KEYS, POSITIONS, ROLES, type Player } from '../engine/types';

const world = generateWorld('test-seed');
const all = Object.values(world.players);
const squadOf = (teamId: number): Player[] => all.filter((p) => p.teamId === teamId && p.squad === 'senior');

describe('generateWorld', () => {
  it('is deterministic for the same seed', () => {
    const again = generateWorld('test-seed');
    expect(again.teams).toEqual(world.teams);
    expect(again.players).toEqual(world.players);
    expect(again.rng.getState()).toEqual(world.rng.getState());
  });

  it('changes with a different seed', () => {
    const other = generateWorld('another-seed');
    expect(Object.values(other.players).slice(0, 20).map((p) => p.lastName)).not.toEqual(all.slice(0, 20).map((p) => p.lastName));
  });

  it('orders clubs by strength within a league: big clubs are stronger and richer', () => {
    const strength = (teamId: number) => squadOf(teamId).map(playerOvr).sort((a, b) => b - a).slice(0, 11).reduce((a, b) => a + b, 0) / 11;
    const avgBy = (tier: number, f: (id: number) => number) => {
      const ts = world.teams.filter((t) => t.tier === tier && t.leagueId === 'it1');
      return ts.reduce((s, t) => s + f(t.id), 0) / ts.length;
    };
    expect(avgBy(1, strength)).toBeGreaterThan(avgBy(2, strength));
    expect(avgBy(2, strength)).toBeGreaterThan(avgBy(4, strength));
    expect(avgBy(1, (id) => world.teams[id].finances.fans)).toBeGreaterThan(avgBy(4, (id) => world.teams[id].finances.fans) * 2);
    expect(world.teams.map((t) => t.city)).toContain('Milano');
  });

  it('gives every club a youth academy', () => {
    for (const t of world.teams) {
      const academy = all.filter((p) => p.teamId === t.id && p.squad === 'youth');
      expect(academy.length).toBeGreaterThanOrEqual(5);
      for (const p of academy) expect(ageOf(p, world.season)).toBeLessThanOrEqual(17);
    }
  });

  it('creates every league with its real number of teams and unique names', () => {
    for (const l of LEAGUES) {
      const teams = world.teams.filter((t) => t.leagueId === l.id);
      expect(teams, l.id).toHaveLength(l.teams * l.groups);
      if (l.groups > 1) for (const g of GROUP_LABELS.slice(0, l.groups)) expect(teams.filter((t) => t.group === g)).toHaveLength(l.teams);
      expect(new Set(teams.map((t) => t.abbrev)).size, l.id).toBe(teams.length);
    }
    expect(world.teams).toHaveLength(LEAGUES.reduce((s, l) => s + l.teams * l.groups, 0));
    expect(new Set(world.teams.map((t) => t.name)).size).toBe(world.teams.length);
    for (const t of world.teams) expect(t.abbrev).toMatch(/^[A-Z]{3}$/);
  });

  it('can generate only some leagues', () => {
    const small = generateWorld('test-seed', ['it1', 'hr1']);
    expect(small.teams).toHaveLength(30);
    expect(new Set(small.teams.map((t) => t.leagueId))).toEqual(new Set(['it1', 'hr1']));
  });

  it('makes richer leagues pay higher wages for the same level', () => {
    const avgSalary = (leagueId: string) => {
      const ps = all.filter((p) => p.teamId !== null && p.squad === 'senior' && world.teams[p.teamId].leagueId === leagueId && playerOvr(p) >= 64 && playerOvr(p) <= 68);
      return ps.reduce((s, p) => s + p.contract.salary, 0) / Math.max(1, ps.length);
    };
    expect(avgSalary('en1')).toBeGreaterThan(avgSalary('it1'));
    expect(avgSalary('it1')).toBeGreaterThan(avgSalary('pt1'));
  });

  it('gives every team a valid 24-28 player squad', () => {
    for (const t of world.teams) {
      const squad = squadOf(t.id);
      expect(squad.length).toBeGreaterThanOrEqual(GENERATION.minRoster);
      expect(squad.length).toBeLessThanOrEqual(GENERATION.maxRoster);
      const byRole = Object.fromEntries(ROLES.map((r) => [r, squad.filter((p) => p.role === r).length]));
      expect(byRole.POR).toBe(3);
      expect(byRole.DIF).toBeGreaterThanOrEqual(5);
      expect(byRole.CEN).toBeGreaterThanOrEqual(5);
      expect(byRole.ATT).toBeGreaterThanOrEqual(3);
      expect(t.tactics.lineup).toHaveLength(11);
      expect(t.finances.cash).toBeGreaterThan(0);
      expect(t.finances.stadiumCapacity).toBeGreaterThanOrEqual(5_000);
      const payroll = squad.reduce((s, p) => s + p.contract.salary, 0);
      expect(t.finances.wageBudget).toBeGreaterThanOrEqual(payroll);
    }
  });

  it('has unique player ids and a correct nextPlayerId', () => {
    const ids = all.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(world.nextPlayerId).toBe(Math.max(...ids) + 1);
  });

  it('creates free agents', () => {
    expect(all.filter((p) => p.teamId === null)).toHaveLength(GENERATION.freeAgentsPerLeague * LEAGUES.reduce((s, l) => s + l.groups, 0));
  });

  it('keeps every player within valid ranges', () => {
    // Violations are collected: one `expect` per value would take seconds on 19,000 players.
    const wrong: string[] = [];
    for (const p of all) {
      const check = (what: string, ok: boolean) => {
        if (!ok) wrong.push(`${p.id}: ${what}`);
      };
      const age = ageOf(p, world.season);
      check('età', age >= 15 && age <= 38);
      for (const k of ATTRIBUTE_KEYS) check(k, Number.isInteger(p.attrs[k]) && p.attrs[k] >= 0 && p.attrs[k] <= 100);
      check('potenziale', p.potential >= playerOvr(p) && p.potential <= 95);
      check('valore', p.value > 0);
      check('stipendio', p.contract.salary > 0);
      check('nazionalità', REGION_BY_ID[p.regionId] !== undefined);
      check('nome', p.firstName.length > 1 && p.lastName.length > 2);
      check('scadenza', p.teamId === null || p.contract.expiresSeason >= world.season);
    }
    expect(all.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  it('spreads team strength within each league range, top leagues above lower ones', () => {
    const level = (t: { id: number }) => {
      const ovrs = squadOf(t.id).map(playerOvr).sort((a, b) => b - a).slice(0, 11);
      return ovrs.reduce((a, b) => a + b, 0) / 11;
    };
    for (const l of LEAGUES) {
      const lv = world.teams.filter((t) => t.leagueId === l.id).map(level);
      expect(Math.min(...lv), l.id).toBeGreaterThan(l.strength[0] - 6);
      expect(Math.max(...lv), l.id).toBeLessThan(l.strength[1] + 6);
    }
    const avg = (id: string) => {
      const lv = world.teams.filter((t) => t.leagueId === id).map(level);
      return lv.reduce((a, b) => a + b, 0) / lv.length;
    };
    expect(avg('it1')).toBeGreaterThan(avg('it2'));
    expect(avg('it2')).toBeGreaterThan(avg('it3'));
    expect(avg('en1')).toBeGreaterThan(avg('en2'));
  });

  it('mostly uses players from the league country', () => {
    for (const l of LEAGUES) {
      const ps = all.filter((p) => p.teamId !== null && world.teams[p.teamId].leagueId === l.id && p.squad === 'senior');
      const home = ps.filter((p) => p.regionId === l.country).length / ps.length;
      expect(home, l.id).toBeGreaterThan(l.homeShare - 0.12);
      expect(home, l.id).toBeLessThan(l.homeShare + 0.12);
    }
  });

  it('gives young players more room to grow than veterans', () => {
    const gap = (ps: Player[]) => ps.reduce((s, p) => s + p.potential - playerOvr(p), 0) / ps.length;
    const young = all.filter((p) => ageOf(p, world.season) <= 20);
    const old = all.filter((p) => ageOf(p, world.season) >= 28);
    expect(young.length).toBeGreaterThan(20);
    expect(gap(young)).toBeGreaterThan(8);
    expect(gap(old)).toBe(0);
  });
});

describe('player ratings', () => {
  it('hits the target OVR for every position', () => {
    const rng = Rng.fromSeed('attrs');
    for (const pos of POSITIONS) {
      for (const target of [40, 60, 75, 88]) {
        const attrs = generateAttributes(rng, pos, target);
        expect(Math.abs(computeOvr(attrs, pos) - target)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('computes OVR differently per role', () => {
    const rng = Rng.fromSeed('roles');
    const gk = generatePlayer(rng, { id: 1, role: 'POR', age: 27, targetOvr: 75, season: 2027, teamId: null });
    const fw = generatePlayer(rng, { id: 2, role: 'ATT', age: 27, targetOvr: 75, season: 2027, teamId: null });
    expect(computeOvr(gk.attrs, 'ST')).toBeLessThan(50);
    expect(computeOvr(fw.attrs, 'GK')).toBeLessThan(35);
    expect(gk.attrs.reflexes).toBeGreaterThan(gk.attrs.finishing + 25);
    expect(fw.attrs.finishing).toBeGreaterThan(fw.attrs.tackling + 20);
  });

  it('prices better and younger players higher', () => {
    expect(marketValue(80, 80, 26)).toBeGreaterThan(marketValue(70, 70, 26));
    expect(marketValue(70, 70, 24)).toBeGreaterThan(marketValue(70, 70, 33));
    expect(marketValue(65, 85, 19)).toBeGreaterThan(marketValue(65, 65, 19));
    expect(salaryDemand(80, 27)).toBeGreaterThan(salaryDemand(65, 27));
  });
});

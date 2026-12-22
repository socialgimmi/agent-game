import { beforeAll, describe, expect, it } from 'vitest';
import { GENERATION, TRANSFERS } from '../engine/config';
import { generatePlayer } from '../engine/generator/player';
import { createGame, SAVE_VERSION, squadOf } from '../engine/league/game';
import { playToEnd } from '../engine/league/round';
import { expiringPlayers, offerRenewal, payroll, renewalAsk } from '../engine/market/contracts';
import { developPlayer, expectedChange } from '../engine/progression/develop';
import { ageOf, playerOvr } from '../engine/ratings';
import { Rng } from '../engine/rng';
import { parseSave, SaveFormatError, serializeSave } from '../engine/save';
import { finishSeason, startSeason } from '../engine/season/offseason';
import type { GameState, Player } from '../engine/types';

const newGame = (seed: string) => createGame({ seed, managerName: 'Test', userTeamId: 0, saveId: 'test', now: 0, leagues: ['it1', 'it2', 'it3'] });

function samplePlayers(age: number, n: number, target: number): Player[] {
  const rng = Rng.fromSeed(`sample-${age}`);
  return Array.from({ length: n }, (_, i) =>
    generatePlayer(rng, { id: i + 1, role: (['DIF', 'CEN', 'ATT', 'POR'] as const)[i % 4], age, targetOvr: target, season: 2027, teamId: null }),
  );
}

describe('progression', () => {
  it('makes young players grow towards their potential', () => {
    const rng = Rng.fromSeed('grow');
    const young = samplePlayers(18, 200, 55);
    let gain = 0;
    let reachedOver = 0;
    for (const p of young) {
      const before = playerOvr(p);
      const pot = p.potential;
      for (let age = 19; age <= 27; age++) developPlayer(p, age, rng);
      gain += playerOvr(p) - before;
      if (playerOvr(p) > pot + 6) reachedOver++;
    }
    expect(gain / young.length).toBeGreaterThan(8);
    expect(reachedOver / young.length).toBeLessThan(0.1);
  });

  it('makes thirty-somethings decline, with randomness', () => {
    const rng = Rng.fromSeed('decline');
    const old = samplePlayers(31, 200, 75);
    const changes = old.map((p) => developPlayer(p, 32, rng));
    const avg = changes.reduce((s, x) => s + x, 0) / changes.length;
    expect(avg).toBeLessThan(-1);
    expect(avg).toBeGreaterThan(-4);
    expect(changes.some((c) => c > 0)).toBe(true); // some still improve
    expect(expectedChange(70, 70, 26)).toBe(0);
    expect(expectedChange(60, 80, 19)).toBeGreaterThan(4);
  });

  it('is deterministic', () => {
    const a = samplePlayers(20, 5, 60);
    const b = structuredClone(a);
    const ra = Rng.fromSeed('d');
    const rb = Rng.fromSeed('d');
    a.forEach((p) => developPlayer(p, 21, ra));
    b.forEach((p) => developPlayer(p, 21, rb));
    expect(a).toEqual(b);
  });
});

describe('contracts', () => {
  it('accepts adequate offers and rejects low ones', () => {
    const g = newGame('contratti');
    const p = squadOf(g, 0)[0];
    p.contract.expiresSeason = g.meta.season; // expires at the end of this season
    g.teams[0].finances.wageBudget = 1e9;
    expect(expiringPlayers(g, 0)).toContain(p);
    const ask = renewalAsk(g, p);
    expect(renewalAsk(g, p)).toBe(ask); // deterministic
    // A low offer: the player refuses but lowers his request (he has a hidden minimum below it).
    const low = offerRenewal(g, p.id, Math.round(ask * 0.6), 3);
    expect(low).toMatchObject({ ok: false, reason: 'tooLow' });
    if (low.ok) return;
    expect(low.ask).toBeLessThan(ask);
    // Accepting his current request signs him, below the original ask.
    const res = offerRenewal(g, p.id, low.ask, 3);
    expect(res).toMatchObject({ ok: true, expiresSeason: g.meta.season + 3 });
    expect(p.contract.salary).toBe(low.ask);
    expect(p.contract.salary).toBeLessThan(ask);
    expect(expiringPlayers(g, 0)).not.toContain(p);
  });

  it('respects the wage budget', () => {
    const g = newGame('contratti2');
    const p = squadOf(g, 0)[0];
    p.contract.expiresSeason = g.meta.season;
    g.teams[0].finances.wageBudget = payroll(g, 0);
    const ask = renewalAsk(g, p);
    if (ask > p.contract.salary) expect(offerRenewal(g, p.id, ask, 2)).toMatchObject({ ok: false, reason: 'wageBudget' });
  });
});

describe('season transitions', () => {
  const SEASONS = 4;
  let g: GameState;
  const snapshots: { level: number; season: number }[] = [];
  let renewedId = -1;
  let leftId = -1;
  let afterRenewal: { renewedTeam: number | null; renewedRetired: boolean; leftTeam: number | null } | null = null;
  const leagueLevel = (s: GameState) =>
    s.teams.reduce((sum, t) => sum + squadOf(s, t.id).map(playerOvr).sort((a, b) => b - a).slice(0, 11).reduce((a, b) => a + b, 0) / 11, 0) /
    s.teams.length;

  beforeAll(() => {
    g = newGame('stagioni');
    g.teams[0].tactics.autoLineup = true;
    g.teams[0].finances.wageBudget = 1e9;
    snapshots.push({ level: leagueLevel(g), season: g.meta.season });
    // Two young regulars whose contracts end with the first season.
    const young = squadOf(g, 0)
      .filter((p) => p.role !== 'POR' && ageOf(p, g.meta.season) <= 26)
      .slice(0, 2);
    for (const p of young) p.contract.expiresSeason = g.meta.season;
    for (let i = 0; i < SEASONS; i++) {
      playToEnd(g);
      finishSeason(g);
      if (i === 0) {
        const exp = expiringPlayers(g, 0);
        if (exp.length >= 2) {
          renewedId = exp[0].id;
          leftId = exp[1].id;
          g.teams[0].finances.wageBudget = 1e9;
          const res = offerRenewal(g, renewedId, renewalAsk(g, exp[0]), 2);
          expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
        }
      }
      startSeason(g);
      if (i === 0 && renewedId >= 0) {
        afterRenewal = {
          renewedTeam: g.players[renewedId].teamId,
          renewedRetired: g.players[renewedId].retired,
          leftTeam: g.players[leftId].teamId,
        };
      }
      snapshots.push({ level: leagueLevel(g), season: g.meta.season });
    }
  }, 120_000);

  it('moves through phases and seasons', () => {
    expect(g.meta.season).toBe(2027 + SEASONS);
    expect(g.meta.phase).toBe('regular');
    expect(g.history.filter((h) => h.competitionId === 'it1')).toHaveLength(SEASONS);
    // One summary per competition (Serie A, B, three Serie C groups) per season.
    expect(g.history).toHaveLength(SEASONS * 5);
    expect(g.fixtures.filter((f) => f.season === g.meta.season && f.competitionId === 'it1')).toHaveLength(380);
    expect(g.fixtures.filter((f) => f.season === g.meta.season && f.competitionId.startsWith('it'))).toHaveLength(380 * 5);
    // Coppa Italia: 44 clubs, 20 byes, 12 first-round ties.
    expect(g.fixtures.filter((f) => f.season === g.meta.season && f.competitionId === 'cup-it')).toHaveLength(12);
    expect(Object.keys(g.results)).toHaveLength(0);
    expect(() => finishSeason(g)).toThrow();
    expect(() => startSeason(g)).toThrow();
  });

  it('records awards and history', () => {
    for (const h of g.history.filter((x) => x.competitionId === 'it1')) {
      expect(h.table).toHaveLength(20);
      expect(h.awards.championId).toBe(h.table[0].teamId);
      expect(h.awards.topScorer!.goals).toBeGreaterThan(10);
      expect(h.awards.bestPlayer).not.toBeNull();
    }
    const veteran = Object.values(g.players).find((p) => p.history.length === SEASONS)!;
    expect(veteran.history.map((h) => h.season)).toEqual([2027, 2028, 2029, 2030]);
    expect(g.news.some((n) => n.kind === 'award')).toBe(true);
  });

  it('retires old players and brings in youth', () => {
    const retired = Object.values(g.players).filter((p) => p.retired);
    expect(retired.length).toBeGreaterThan(40);
    for (const p of retired) expect(p.teamId).toBeNull();
    // Retirements are mostly veterans (idle free agents can leave earlier).
    const veterans = retired.filter((p) => ageOf(p, p.retiredSeason! + 1) >= 30).length;
    expect(veterans / retired.length).toBeGreaterThan(0.6);
    const youth = Object.values(g.players).filter((p) => p.joinedSeason > 2027 && !p.retired && p.teamId !== null);
    expect(youth.length).toBeGreaterThan(100);
    expect(youth.every((p) => ageOf(p, p.joinedSeason) <= 36)).toBe(true);
  });

  it('keeps squads valid', () => {
    for (const t of g.teams) {
      const squad = squadOf(g, t.id);
      if (t.id === 0) expect(squad.length).toBeGreaterThanOrEqual(TRANSFERS.userMinRoster);
      else {
        expect(squad.length).toBeGreaterThanOrEqual(GENERATION.minRoster);
        expect(squad.length).toBeLessThanOrEqual(GENERATION.maxRoster);
        expect(squad.filter((p) => p.role === 'DIF').length).toBeGreaterThanOrEqual(6);
      }
      expect(squad.filter((p) => p.role === 'POR').length).toBeGreaterThanOrEqual(2);
      expect(squad.every((p) => p.contract.expiresSeason >= g.meta.season)).toBe(true);
      expect(t.tactics.lineup.every((id) => id === null || squad.some((p) => p.id === id))).toBe(true);
    }
    expect(Object.values(g.players).filter((p) => !p.retired && p.teamId === null).length).toBeGreaterThanOrEqual(20);
  });

  it('applies renewals: renewed players stay, the others leave', () => {
    expect(afterRenewal).not.toBeNull();
    if (!afterRenewal) return;
    expect(afterRenewal.renewedTeam === 0 || afterRenewal.renewedRetired).toBe(true);
    expect(afterRenewal.leftTeam).not.toBe(0);
  });

  it('keeps the league level stable over the years', () => {
    const first = snapshots[0].level;
    for (const s of snapshots) {
      expect(Math.abs(s.level - first), `season ${s.season}`).toBeLessThan(2.5);
    }
  });

  it('lets CPU clubs trade between seasons', () => {
    const cpuDeals = g.transfers.filter((t) => t.fromTeamId !== null && t.toTeamId !== null && t.fee > 0 && t.toTeamId !== 0);
    expect(cpuDeals.length).toBeGreaterThan(10);
  });

  it('is deterministic across seasons', () => {
    const h = newGame('det');
    const k = newGame('det');
    for (const s of [h, k]) {
      playToEnd(s);
      finishSeason(s);
      startSeason(s);
    }
    expect(serializeSave(h)).toBe(serializeSave(k));
  }, 30_000);
});

describe('save files', () => {
  it('round-trips through JSON', () => {
    const g = newGame('salva');
    const back = parseSave(serializeSave(g));
    expect(back).toEqual(g);
  });

  it('rejects single-league saves of earlier versions with a clear message', () => {
    const g = newGame('vecchio');
    g.meta.version = 3;
    expect(() => parseSave(JSON.stringify(g))).toThrow(/versione precedente/);
    expect(parseSave(serializeSave(newGame('nuovo'))).meta.version).toBe(SAVE_VERSION);
  });

  it('rejects invalid files', () => {
    expect(() => parseSave('non json')).toThrow(SaveFormatError);
    expect(() => parseSave('{"a":1}')).toThrow(SaveFormatError);
    const g = newGame('futuro');
    g.meta.version = 99;
    expect(() => parseSave(JSON.stringify(g))).toThrow(SaveFormatError);
  });
});

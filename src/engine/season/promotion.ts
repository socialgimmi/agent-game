/**
 * Promotion and relegation between divisions, following MOVEMENTS
 * (leagues/leagues.ts): direct places, playoffs, playouts and barrages.
 * Playoff matches are played with the quick engine at the end of the season.
 */

import { FINANCE } from '../config';
import { tvIncome } from '../finance/finance';
import { GROUP_LABELS, LEAGUE_BY_ID, MOVEMENTS, type PlayoffSpec } from '../leagues/leagues';
import { squadOf } from '../league/game';
import { matchTactics, sideFromTactics, withCoach } from '../match/prepare';
import { quickSimulateMatch } from '../match/quick';
import type { Rng } from '../rng';
import type { GameState, PlayoffRecord, PlayoffTie, StandingRow } from '../types';

export interface MovementResult {
  /** team id -> new league id */
  moves: Map<number, string>;
  promoted: Map<string, number[]>;
  relegated: Map<string, number[]>;
  /** Playoff records by league id (shown in that league's history). */
  playoffs: Map<string, PlayoffRecord[]>;
}

/** Final tables of every competition of the season, keyed by competition id. */
export type Tables = Map<string, StandingRow[]>;

function playMatch(state: GameState, homeId: number, awayId: number, rng: Rng, neutral = false): [number, number] {
  const side = (id: number) => {
    const t = matchTactics(state, state.teams[id], squadOf(state, id));
    return withCoach(state, sideFromTactics(id, t, state.players), t);
  };
  const r = quickSimulateMatch(side(homeId), side(awayId), rng, { fixtureId: 0, competitionId: 'playoff', season: state.meta.season, round: 0, neutral });
  return [r.homeGoals, r.awayGoals];
}

/**
 * A tie between a better-seeded and a worse-seeded team. Two legs: the
 * better seed plays the second leg at home. Level aggregate: better seed
 * through ('seed') or penalties (a coin weighted 50/50).
 */
function playTie(state: GameState, better: number, worse: number, legs: 1 | 2, tieBreak: 'seed' | 'penalties', rng: Rng, round: string, neutral = false): PlayoffTie {
  let goalsBetter = 0;
  let goalsWorse = 0;
  const legsScores: [number, number][] = [];
  if (legs === 2) {
    const [a, b] = playMatch(state, worse, better, rng);
    legsScores.push([a, b]);
    goalsWorse += a;
    goalsBetter += b;
    const [c, d] = playMatch(state, better, worse, rng);
    legsScores.push([d, c]);
    goalsBetter += c;
    goalsWorse += d;
  } else {
    const [a, b] = playMatch(state, better, worse, rng, neutral);
    legsScores.push([b, a]);
    goalsBetter += a;
    goalsWorse += b;
  }
  let winner = goalsBetter > goalsWorse ? better : worse;
  let note: string | undefined;
  if (goalsBetter === goalsWorse) {
    if (tieBreak === 'seed') {
      winner = better;
      note = 'passa la meglio piazzata';
    } else {
      winner = rng.chance(0.5) ? better : worse;
      note = 'ai rigori';
    }
  }
  // legs are stored from the point of view of the team listed as "home" (the worse seed).
  return { round, homeId: worse, awayId: better, legs: legsScores, winnerId: winner, note };
}

function roundName(entrants: number): string {
  if (entrants <= 2) return 'Finale';
  if (entrants <= 4) return 'Semifinali';
  if (entrants <= 8) return 'Quarti di finale';
  return 'Turno preliminare';
}

/** Knockout among seeds (best first) with byes for the top seeds. */
export function knockout(state: GameState, seeds: number[], spec: PlayoffSpec, rng: Rng): { ties: PlayoffTie[]; winner: number } {
  const ties: PlayoffTie[] = [];
  const seedOf = new Map(seeds.map((id, i) => [id, i]));
  let size = 1;
  while (size < seeds.length) size *= 2;
  const byes = size - seeds.length;
  let alive = seeds.slice(0, byes);
  let playing = seeds.slice(byes);
  let first = true;
  while (alive.length + playing.length > 1) {
    const entrants = alive.length + playing.length;
    const isFinal = entrants === 2 && alive.length === 0;
    const name = first && byes > 0 ? 'Turno preliminare' : roundName(entrants);
    first = false;
    const winners: number[] = [];
    const sorted = [...playing].sort((a, b) => seedOf.get(a)! - seedOf.get(b)!);
    for (let i = 0; i < sorted.length / 2; i++) {
      const better = sorted[i];
      const worse = sorted[sorted.length - 1 - i];
      const tie = playTie(state, better, worse, isFinal ? spec.finalLegs : spec.legs, spec.tieBreak, rng, name, isFinal && spec.neutralFinal);
      ties.push(tie);
      winners.push(tie.winnerId);
    }
    playing = [...alive, ...winners];
    alive = [];
  }
  return { ties, winner: playing[0] };
}

function compTables(tables: Tables, leagueId: string): StandingRow[][] {
  const l = LEAGUE_BY_ID[leagueId];
  if (!l) return [];
  if (l.groups > 1) return GROUP_LABELS.slice(0, l.groups).map((g) => tables.get(`${leagueId}-${g}`) ?? []).filter((t) => t.length > 0);
  const t = tables.get(leagueId);
  return t ? [t] : [];
}

const perGame = (r: StandingRow) => [r.points / Math.max(1, r.played), (r.goalsFor - r.goalsAgainst) / Math.max(1, r.played), r.goalsFor / Math.max(1, r.played)];
function compareRows(a: StandingRow, b: StandingRow): number {
  const x = perGame(a);
  const y = perGame(b);
  return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
}

export function resolveMovements(state: GameState, tables: Tables, rng: Rng): MovementResult {
  const result: MovementResult = { moves: new Map(), promoted: new Map(), relegated: new Map(), playoffs: new Map() };
  const addTo = (m: Map<string, number[]>, k: string, ids: number[]) => m.set(k, [...(m.get(k) ?? []), ...ids]);
  const addPlayoff = (leagueId: string, rec: PlayoffRecord) => result.playoffs.set(leagueId, [...(result.playoffs.get(leagueId) ?? []), rec]);

  for (const rule of MOVEMENTS) {
    const uppers = compTables(tables, rule.upper);
    // Playouts and barrages involve single-table upper leagues only.
    const upper = uppers[0];
    const lowers = compTables(tables, rule.lower);
    if (!upper || lowers.length === 0) continue;
    const down: number[] = uppers.flatMap((t) => t.slice(t.length - rule.relegateDirect).map((r) => r.teamId));
    if (rule.relegateWorst) {
      const next = uppers.map((t) => t[t.length - rule.relegateDirect - 1]).filter(Boolean).sort(compareRows);
      down.push(...next.slice(-rule.relegateWorst).map((r) => r.teamId));
    }
    const up: number[] = lowers.flatMap((t) => t.slice(0, rule.promoteDirect).map((r) => r.teamId));

    if (rule.upperPlayout) {
      const [a, b] = rule.upperPlayout.positions;
      const better = upper[a - 1]?.teamId;
      const worse = upper[b - 1]?.teamId;
      if (better !== undefined && worse !== undefined) {
        const tie = playTie(state, better, worse, rule.upperPlayout.legs, rule.upperPlayout.tieBreak, rng, 'Playout');
        const loser = tie.winnerId === better ? worse : better;
        down.push(loser);
        addPlayoff(rule.upper, { name: rule.upperPlayout.name, leagueId: rule.upper, ties: [tie], winnerId: tie.winnerId, outcome: 'salvezza' });
      }
    }

    let playoffWinner: number | null = null;
    if (rule.lowerPlayoff) {
      const spec = rule.lowerPlayoff;
      let seeds: StandingRow[] = [];
      for (const pos of spec.positions) for (const t of lowers) if (t[pos - 1]) seeds.push(t[pos - 1]);
      if (spec.bestOfPosition) {
        const extra = lowers.map((t) => t[spec.bestOfPosition!.position - 1]).filter(Boolean).sort(compareRows).slice(0, spec.bestOfPosition.count);
        seeds.push(...extra);
      }
      // Seeds ordered by final position, then by record across groups.
      seeds = lowers.length > 1 ? seeds.sort(compareRows) : seeds;
      const ko = knockout(state, seeds.map((r) => r.teamId), spec, rng);
      playoffWinner = ko.winner;
      addPlayoff(rule.lower, { name: spec.name, leagueId: rule.lower, ties: ko.ties, winnerId: ko.winner, outcome: rule.barrage ? 'spareggio' : 'promozione' });
      if (!rule.barrage) up.push(ko.winner);
    }

    if (rule.barrage) {
      const upperTeam = upper[rule.barrage.upperPosition - 1]?.teamId;
      const lowerTeam = rule.barrage.lowerPosition !== undefined ? lowers[0][rule.barrage.lowerPosition - 1]?.teamId : playoffWinner;
      if (upperTeam !== undefined && lowerTeam !== undefined && lowerTeam !== null) {
        const tie = playTie(state, upperTeam, lowerTeam, 2, 'penalties', rng, rule.barrage.name);
        if (tie.winnerId === lowerTeam) {
          down.push(upperTeam);
          up.push(lowerTeam);
        }
        addPlayoff(rule.upper, { name: rule.barrage.name, leagueId: rule.upper, ties: [tie], winnerId: tie.winnerId, outcome: tie.winnerId === lowerTeam ? 'promozione' : 'salvezza' });
      }
    }

    for (const id of down) result.moves.set(id, rule.lower);
    for (const id of up) result.moves.set(id, rule.upper);
    addTo(result.relegated, rule.upper, down);
    addTo(result.promoted, rule.lower, up);
  }
  return result;
}

/**
 * Applies the moves: league change, reputation, parachute payments, and the
 * new groups of leagues split in groups (by zone, north to south).
 */
export function applyMovements(state: GameState, res: MovementResult): void {
  for (const [teamId, leagueId] of res.moves) {
    const t = state.teams[teamId];
    const from = LEAGUE_BY_ID[t.leagueId];
    const to = LEAGUE_BY_ID[leagueId];
    if (!from || !to) continue;
    const promoted = to.level < from.level;
    t.finances.parachute = promoted ? 0 : Math.round(tvIncome(t) * FINANCE.parachuteShare);
    t.leagueId = leagueId;
    t.group = null;
    const mid = (to.reputation[0] + to.reputation[1]) / 2;
    t.reputation = Math.round(Math.max(1, Math.min(100, t.reputation + (promoted ? 1 : -1) * FINANCE.promotionReputation)));
    t.baseReputation = Math.round((t.baseReputation + mid) / 2);
  }
  // Parachutes last one season.
  for (const t of state.teams) if (!res.moves.has(t.id)) t.finances.parachute = 0;
  regroup(state);
}

const ZONE_ORDER = { N: 0, C: 1, S: 2 } as const;

/** Splits grouped leagues into groups: by zone (north to south), then keeping old groups when possible. */
export function regroup(state: GameState): void {
  for (const l of Object.values(LEAGUE_BY_ID)) {
    if (l.groups <= 1) continue;
    const teams = state.teams.filter((t) => t.leagueId === l.id);
    teams.sort(
      (a, b) =>
        ZONE_ORDER[a.zone ?? 'C'] - ZONE_ORDER[b.zone ?? 'C'] ||
        (a.group ?? 'Z').localeCompare(b.group ?? 'Z') ||
        a.id - b.id,
    );
    const per = Math.ceil(teams.length / l.groups);
    teams.forEach((t, i) => (t.group = GROUP_LABELS[Math.min(l.groups - 1, Math.floor(i / per))]));
  }
}

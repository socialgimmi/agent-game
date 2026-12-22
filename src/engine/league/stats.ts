import type { GameState, Player, PlayerSeasonStats } from '../types';

export interface StatTotals {
  appearances: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  yellowCards: number;
  redCards: number;
  cleanSheets: number;
  goalsConceded: number;
  saves: number;
  /** Average match rating (0 if no appearances). */
  avgRating: number;
}

export function sumStats(lines: PlayerSeasonStats[]): StatTotals {
  const t: StatTotals = {
    appearances: 0,
    starts: 0,
    minutes: 0,
    goals: 0,
    assists: 0,
    shots: 0,
    yellowCards: 0,
    redCards: 0,
    cleanSheets: 0,
    goalsConceded: 0,
    saves: 0,
    avgRating: 0,
  };
  let ratingSum = 0;
  for (const s of lines) {
    t.appearances += s.appearances;
    t.starts += s.starts;
    t.minutes += s.minutes;
    t.goals += s.goals;
    t.assists += s.assists;
    t.shots += s.shots;
    t.yellowCards += s.yellowCards;
    t.redCards += s.redCards;
    t.cleanSheets += s.cleanSheets;
    t.goalsConceded += s.goalsConceded;
    t.saves += s.saves;
    ratingSum += s.ratingSum;
  }
  t.avgRating = t.appearances > 0 ? Math.round((ratingSum / t.appearances) * 100) / 100 : 0;
  return t;
}

/** Totals of a player for a season (all teams), optionally one competition. */
export function playerSeasonTotals(p: Player, season: number, competitionId?: string): StatTotals {
  return sumStats(p.stats.filter((s) => s.season === season && (!competitionId || s.competitionId === competitionId)));
}

export interface LeaderRow {
  player: Player;
  /** Team he last played for in that season. */
  teamId: number;
  totals: StatTotals;
}

/** All players with at least one appearance in the season. */
export function seasonLeaders(state: GameState, season: number, competitionId?: string): LeaderRow[] {
  const rows: LeaderRow[] = [];
  for (const p of Object.values(state.players)) {
    const lines = p.stats.filter((s) => s.season === season && (!competitionId || s.competitionId === competitionId));
    if (lines.length === 0) continue;
    rows.push({ player: p, teamId: lines[lines.length - 1].teamId, totals: sumStats(lines) });
  }
  return rows;
}

/** Top scorers: goals, then assists, then fewer minutes. */
export function topScorers(state: GameState, season: number, competitionId?: string, limit = 20): LeaderRow[] {
  return seasonLeaders(state, season, competitionId)
    .filter((r) => r.totals.goals > 0)
    .sort((a, b) => b.totals.goals - a.totals.goals || b.totals.assists - a.totals.assists || a.totals.minutes - b.totals.minutes)
    .slice(0, limit);
}

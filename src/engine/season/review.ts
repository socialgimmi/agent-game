/**
 * End-of-season review (winners of every league, national cup, European
 * competition and national-team tournament, and the user's season) and the
 * trophies of the user's club to celebrate in the UI.
 */

import { teamCoach } from '../coach/coach';
import { cupRun, cupWinner, isCupComp, teamCup } from '../cup/cup';
import { EURO_BY_ID, STAGE_LABEL, euroFixtures, isEuroComp, stageReached, teamEuroComp, tieState } from '../europe/europe';
import { LEAGUE_BY_ID, leagueOfCompetition } from '../leagues/leagues';
import { teamCompetition } from '../league/game';
import { computeStandings } from '../league/standings';
import { sumStats } from '../league/stats';
import type { Celebration, CupSummary, EuroSummary, Fixture, GameState, SeasonReview, SeasonSummary } from '../types';

function celebrate(state: GameState, kind: Celebration['kind'], name: string): void {
  state.celebrations ??= [];
  const season = state.meta.season;
  if (state.celebrations.some((c) => c.season === season && c.kind === kind && c.name === name)) return;
  const id = state.celebrations.reduce((m, c) => Math.max(m, c.id), 0) + 1;
  state.celebrations.push({ id, season, kind, name, teamId: state.meta.userTeamId });
}

/**
 * After a matchday: did the user's club win something today? League title
 * mathematically clinched, national cup or European final won.
 */
export function checkCelebrations(state: GameState, played: Fixture[]): void {
  const userId = state.meta.userTeamId;
  const season = state.meta.season;
  const userComp = teamCompetition(state.teams[userId]);
  if (played.some((f) => f.competitionId === userComp)) {
    const table = computeStandings(state.teams, state.fixtures, userComp, season);
    if (table[0]?.teamId === userId) {
      const remaining = new Map<number, number>();
      for (const f of state.fixtures) {
        if (f.season !== season || f.competitionId !== userComp || f.result !== null) continue;
        remaining.set(f.homeId, (remaining.get(f.homeId) ?? 0) + 1);
        remaining.set(f.awayId, (remaining.get(f.awayId) ?? 0) + 1);
      }
      const leader = table[0].points;
      const clinched = table.slice(1).every((r) => r.points + 3 * (remaining.get(r.teamId) ?? 0) < leader);
      if (clinched) {
        const league = LEAGUE_BY_ID[leagueOfCompetition(userComp)];
        const comp = state.competitions.find((c) => c.id === userComp && c.season === season);
        celebrate(state, 'league', comp?.name ?? league?.name ?? 'Campionato');
      }
    }
  }
  for (const f of played) {
    if (f.homeId !== userId && f.awayId !== userId) continue;
    if (isCupComp(f.competitionId) && f.neutral) {
      const comp = state.competitions.find((c) => c.id === f.competitionId && c.season === season);
      if (comp && cupWinner(state, comp) === userId) celebrate(state, 'cup', comp.name);
    }
    if (isEuroComp(f.competitionId) && f.stage === 'f') {
      const t = tieState(euroFixtures(state, f.competitionId, season), 'f', 0);
      if (t?.winnerId === userId) celebrate(state, 'europe', EURO_BY_ID[f.competitionId]?.name ?? f.competitionId);
    }
  }
}

/** Marks a celebration as shown. */
export function markCelebrationShown(state: GameState, id: number): void {
  const c = state.celebrations?.find((x) => x.id === id);
  if (c) c.shown = true;
}

export interface ReviewInput {
  summaries: SeasonSummary[];
  cups: CupSummary[];
  europe: EuroSummary[];
  /** Short description of the user's season outcome (title, promotion, …). */
  outcome: string;
}

/**
 * Builds the review of season `state.meta.season` (call at the end of the
 * season, before the new one begins: fixtures and stats are still there).
 */
export function buildSeasonReview(state: GameState, input: ReviewInput): SeasonReview {
  const S = state.meta.season;
  const userId = state.meta.userTeamId;
  const userComp = teamCompetition(state.teams[userId]);
  const leagues = input.summaries
    .map((h) => {
      const league = LEAGUE_BY_ID[h.leagueId];
      const comp = state.competitions.find((c) => c.id === h.competitionId && c.season === S);
      return {
        leagueId: h.leagueId,
        competitionId: h.competitionId,
        name: comp?.name ?? league?.name ?? h.competitionId,
        championId: h.awards.championId,
        runnerUpId: h.table[1]?.teamId ?? null,
        topScorer: h.awards.topScorer,
        level: league?.level ?? 9,
        country: league?.country ?? '',
      };
    })
    .sort((a, b) => a.level - b.level || a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
    .map(({ level: _l, country: _c, ...rest }) => rest);
  const userSummary = input.summaries.find((h) => h.competitionId === userComp);
  const table = userSummary?.table ?? [];
  const row = table.find((r) => r.teamId === userId);
  const position = table.findIndex((r) => r.teamId === userId) + 1;

  // Trophies of the user's club.
  const trophies: string[] = [];
  if (position === 1) trophies.push(userSummary ? (state.competitions.find((c) => c.id === userComp && c.season === S)?.name ?? 'Campionato') : 'Campionato');
  for (const c of input.cups) if (c.winnerId === userId) trophies.push(c.name);
  for (const e of input.europe) if (e.winnerId === userId) trophies.push(EURO_BY_ID[e.compId]?.name ?? e.compId);

  // Best players of the user's club, all competitions.
  let topScorer: SeasonReview['user']['topScorer'] = null;
  let bestPlayer: SeasonReview['user']['bestPlayer'] = null;
  for (const p of Object.values(state.players)) {
    const lines = p.stats.filter((s) => s.season === S && s.teamId === userId);
    if (lines.length === 0) continue;
    const t = sumStats(lines);
    if (t.goals > 0 && (!topScorer || t.goals > topScorer.goals)) topScorer = { playerId: p.id, goals: t.goals };
    if (t.appearances >= 12 && (!bestPlayer || t.avgRating > bestPlayer.rating)) bestPlayer = { playerId: p.id, rating: Math.round(t.avgRating * 100) / 100 };
  }

  const euroComp = teamEuroComp(state, userId, S);
  let europe: string | null = null;
  if (euroComp) {
    const stage = stageReached(euroFixtures(state, euroComp, S), userId);
    europe = `${EURO_BY_ID[euroComp]?.name ?? euroComp}: ${STAGE_LABEL[stage]}`;
  }
  const cup = teamCup(state, userId, S);
  const run = cupRun(state, userId, S);
  const fin = state.teams[userId].finances;
  const L = fin.ledger;
  const revenue = L.tickets + L.seasonTickets + L.merch + L.tv + L.sponsor + L.prizes + (L.uefa ?? 0) + (L.cup ?? 0) + L.transfersIn + (L.staffIn ?? 0);
  const expenses = L.wages + (L.staff ?? 0) + L.maintenance + L.youth + L.training + L.interest + L.investments + L.transfersOut + (L.fines ?? 0);
  const moves = state.transfers.filter((t) => t.season === S && t.loan !== 'end');

  const review: SeasonReview = {
    season: S,
    leagues,
    cups: input.cups.map((c) => ({ compId: c.compId, name: c.name, winnerId: c.winnerId, runnerUpId: c.runnerUpId })),
    europe: input.europe.map((e) => ({ compId: e.compId, name: EURO_BY_ID[e.compId]?.name ?? e.compId, winnerId: e.winnerId, runnerUpId: e.runnerUpId })),
    intl: state.intl.tournaments.filter((t) => t.season === S).map((t) => ({ id: t.id, name: t.name, winnerId: t.winnerId, runnerUpId: t.runnerUpId })),
    user: {
      teamId: userId,
      competitionId: userComp,
      leagueName: state.competitions.find((c) => c.id === userComp && c.season === S)?.name ?? userComp,
      position,
      size: table.length,
      won: row?.won ?? 0,
      drawn: row?.drawn ?? 0,
      lost: row?.lost ?? 0,
      goalsFor: row?.goalsFor ?? 0,
      goalsAgainst: row?.goalsAgainst ?? 0,
      points: row?.points ?? 0,
      outcome: input.outcome,
      cup: cup && run ? `${cup.name}: ${run}` : null,
      europe,
      trophies,
      topScorer,
      bestPlayer,
      coachId: teamCoach(state, userId)?.id ?? null,
      revenue: Math.round(revenue),
      expenses: Math.round(expenses),
      cashEnd: Math.round(fin.cash),
      arrivals: moves.filter((t) => t.toTeamId === userId).length,
      departures: moves.filter((t) => t.fromTeamId === userId).length,
    },
  };
  state.reviews ??= [];
  state.reviews = [...state.reviews.filter((r) => r.season !== S), review].slice(-10);
  return review;
}

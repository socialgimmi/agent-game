/**
 * End-of-season review: winners of every league, national cup, European
 * competition and national-team tournament, and the agency's season.
 */

import { clientsOf, seasonAccounts } from '../agent/agent';
import { CALENDAR } from '../config';
import { EURO_BY_ID } from '../europe/europe';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { sumStats } from '../league/stats';
import type { CupSummary, EuroSummary, GameState, SeasonReview, SeasonSummary } from '../types';

export interface ReviewInput {
  summaries: SeasonSummary[];
  cups: CupSummary[];
  europe: EuroSummary[];
}

/**
 * Builds the review of season `state.meta.season` (call at the end of the
 * season, before the new one begins: fixtures and stats are still there).
 */
export function buildSeasonReview(state: GameState, input: ReviewInput): SeasonReview {
  const S = state.meta.season;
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

  let bestClient: SeasonReview['agent']['bestClient'] = null;
  for (const p of clientsOf(state)) {
    const t = sumStats(p.stats.filter((s) => s.season === S));
    if (t.appearances >= 10 && (!bestClient || t.avgRating > bestClient.rating)) bestClient = { playerId: p.id, rating: Math.round(t.avgRating * 100) / 100 };
  }
  const accounts = seasonAccounts(state, S);

  const review: SeasonReview = {
    season: S,
    leagues,
    cups: input.cups.map((c) => ({ compId: c.compId, name: c.name, winnerId: c.winnerId, runnerUpId: c.runnerUpId })),
    europe: input.europe.map((e) => ({ compId: e.compId, name: EURO_BY_ID[e.compId]?.name ?? e.compId, winnerId: e.winnerId, runnerUpId: e.runnerUpId })),
    intl: state.intl.tournaments.filter((t) => t.season === S).map((t) => ({ id: t.id, name: t.name, winnerId: t.winnerId, runnerUpId: t.runnerUpId })),
    agent: {
      clients: state.agent.mandates.length,
      deals: state.agent.offers.filter((o) => o.status === 'signed' && Math.floor((o.week - 1) / CALENDAR.weeksPerYear) === S).length,
      income: accounts.income,
      expenses: accounts.expenses,
      cash: state.agent.cash,
      reputation: Math.round(state.agent.reputation),
      bestClient,
    },
  };
  state.reviews ??= [];
  state.reviews = [...state.reviews.filter((r) => r.season !== S), review].slice(-10);
  return review;
}

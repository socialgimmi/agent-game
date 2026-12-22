import { CALENDAR } from '../config';
import type { GameState } from '../types';

/** Weeks since year zero: lets offers and cooldowns span seasons. */
export function absoluteWeek(state: Pick<GameState, 'meta'>): number {
  return state.meta.season * CALENDAR.weeksPerYear + state.meta.week;
}

/** First day of a week of the season (week 1 starts on 1 July), in UTC. */
export function weekDate(season: number, week: number): Date {
  return new Date(Date.UTC(season, 6, 1 + (week - 1) * 7));
}

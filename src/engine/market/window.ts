import { CALENDAR, MARKET } from '../config';
import { nextDay } from '../league/round';
import type { GameState } from '../types';

export interface WindowStatus {
  open: boolean;
  name: 'estiva' | 'invernale' | null;
  /** Human readable info: when it closes or opens. */
  info: string;
}

/**
 * Transfer windows: summer (the whole off-season plus the first rounds) and
 * winter (around the middle of the season). Free agents can be signed and
 * contracts renewed at any time.
 */
export function windowStatus(state: GameState): WindowStatus {
  const { week, phase } = state.meta;
  const weeks = (n: number) => (n <= 1 ? '1 settimana' : `${n} settimane`);
  // Weeks in which matchday N is played: summerWeeks + N. Actions of a week come before its matches.
  const summerEnd = CALENDAR.summerWeeks + MARKET.summerTailRounds;
  const winterStart = CALENDAR.summerWeeks + MARKET.winterFrom;
  const winterEnd = CALENDAR.summerWeeks + MARKET.winterTo;
  const closed = (reopens: number): WindowStatus => ({ open: false, name: null, info: `Riapre tra ${weeks(reopens - week)}` });
  if (phase === 'offseason') return { open: true, name: 'estiva', info: `Chiude tra ${weeks(summerEnd + 1 - week)}` };
  const r = phase === 'seasonOver' ? null : nextDay(state);
  if (r === null) return closed(CALENDAR.weeksPerYear + 1);
  if (r <= MARKET.summerTailRounds) return { open: true, name: 'estiva', info: `Chiude tra ${weeks(summerEnd + 1 - week)}` };
  if (r >= MARKET.winterFrom && r <= MARKET.winterTo) return { open: true, name: 'invernale', info: `Chiude tra ${weeks(winterEnd + 1 - week)}` };
  return closed(r < MARKET.winterFrom ? winterStart : CALENDAR.weeksPerYear + 1);
}

/** Absolute week in which the next transfer window opens (the one open now does not count). */
export function nextWindowWeek(state: Pick<GameState, 'meta'>): number {
  const { season, week } = state.meta;
  const winter = CALENDAR.summerWeeks + MARKET.winterFrom;
  return week < winter ? season * CALENDAR.weeksPerYear + winter : (season + 1) * CALENDAR.weeksPerYear + 1;
}

export function isWindowOpen(state: GameState): boolean {
  return windowStatus(state).open;
}

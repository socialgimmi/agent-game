import { MARKET } from '../config';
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
  if (state.meta.phase === 'offseason') return { open: true, name: 'estiva', info: 'Chiude a inizio stagione' };
  if (state.meta.phase === 'seasonOver') return { open: false, name: null, info: 'Riapre a fine stagione' };
  const r = nextDay(state);
  if (r === null) return { open: false, name: null, info: 'Riapre a fine stagione' };
  if (r <= MARKET.summerTailRounds) return { open: true, name: 'estiva', info: 'Chiude dopo le prime giornate' };
  if (r >= MARKET.winterFrom && r <= MARKET.winterTo) return { open: true, name: 'invernale', info: 'Chiude a metà stagione' };
  if (r < MARKET.winterFrom) return { open: false, name: null, info: 'Riapre a metà stagione (gennaio)' };
  return { open: false, name: null, info: 'Riapre a fine stagione' };
}

export function isWindowOpen(state: GameState): boolean {
  return windowStatus(state).open;
}

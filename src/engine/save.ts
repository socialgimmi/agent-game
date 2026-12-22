import { SAVE_VERSION } from './league/game';
import type { GameState } from './types';

export class SaveFormatError extends Error {}

/** First save version that can still be opened. */
export const FIRST_COMPATIBLE_VERSION = 1;

/** Marks the saves of this game (those of the old club-management game have no agent). */
function isAgentSave(g: Partial<GameState>): boolean {
  return !!g.agent && Array.isArray(g.agent.mandates) && Array.isArray(g.agent.ledger);
}

export function isCompatible(version: number): boolean {
  return version >= FIRST_COMPATIBLE_VERSION && version <= SAVE_VERSION;
}

/** Brings a save up to the current format. */
export function migrate(raw: GameState): GameState {
  if (!isAgentSave(raw)) {
    throw new SaveFormatError('È un salvataggio del vecchio gioco da direttore sportivo: non può essere aperto in Calcio Agent. Inizia una nuova carriera.');
  }
  raw.meta.version = SAVE_VERSION;
  return raw;
}

/** Parses and validates an exported save (JSON text). */
export function parseSave(json: string): GameState {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new SaveFormatError('Il file non è un JSON valido.');
  }
  const g = data as Partial<GameState> | null;
  const ok =
    !!g &&
    typeof g === 'object' &&
    !!g.meta &&
    typeof g.meta.version === 'number' &&
    typeof g.meta.season === 'number' &&
    Array.isArray(g.teams) &&
    g.teams.length > 0 &&
    !!g.players &&
    typeof g.players === 'object' &&
    Array.isArray(g.fixtures) &&
    Array.isArray(g.rngState);
  if (!ok) throw new SaveFormatError('Il file non sembra un salvataggio di Calcio Agent.');
  const game = isAgentSave(g) ? (g as GameState) : migrate(g as GameState);
  if (game.meta.version > SAVE_VERSION) throw new SaveFormatError('Salvataggio creato da una versione più recente del gioco.');
  return migrate(game);
}

export function serializeSave(game: GameState): string {
  return JSON.stringify(game);
}

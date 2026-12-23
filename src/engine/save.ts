import { LICENCES } from './config';
import { SAVE_VERSION } from './league/game';
import { defaultAgencyName, freshAgency, freshMarket, reputationLevel } from './agent/agent';
import { setSeasonGoals } from './agent/goals';
import { freshImage } from './agent/media';
import { createRivals } from './agent/rivals';
import { freshBond } from './agent/people';
import { isPacked, pack, unpack } from './pack';
import { roundMoney } from './ratings';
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

/** Version 2: people, sporting directors, richer offers. */
function toVersion2(g: GameState): void {
  const a = g.agent;
  Object.assign(a, { loanSearches: [], buzz: [], events: [], relations: {}, directorChanges: {}, sellOns: [] });
  for (const m of a.mandates) Object.assign(m, freshBond(g));
  for (const o of a.offers) {
    const max = (o as unknown as { maxSalary?: number }).maxSalary ?? o.salary;
    delete (o as unknown as { maxSalary?: number }).maxSalary;
    Object.assign(o, { signingBonus: 0, bonus: 0, clause: 0, sellOn: 0, agentFee: 0, value: g.players[o.playerId]?.value ?? 0, maxCost: roundMoney(Math.max(o.salary, max)), tolerance: o.salary, log: [] });
  }
}

/** Version 3: scouting, licence, office, staff, goals. The licence matches the level already reached. */
function toVersion3(g: GameState): void {
  Object.assign(g.agent, freshAgency());
  g.agent.licence = LICENCES.findIndex((l) => l.maxLevel >= reputationLevel(g.agent.reputation));
  setSeasonGoals(g);
}

/** Version 4: rivals with a name, image of the clients, sponsors, discipline. */
function toVersion4(g: GameState): void {
  Object.assign(g.agent, freshMarket());
  for (const m of g.agent.mandates) if (g.players[m.playerId]) Object.assign(m, freshImage(g, g.players[m.playerId]));
}

/** Version 5: guide of the first weeks, not needed by a career already started. */
function toVersion5(g: GameState): void {
  g.agent.tutorial = { read: [], hidden: g.agent.signed > 0 };
}

/** Version 6: an agency for every represented player, limits on each action instead of working days. */
function toVersion6(g: GameState): void {
  delete (g.agent as unknown as { time?: number }).time;
  g.agent.done = {};
  createRivals(g);
}

/** Version 7: name of the agency, place in the squad to negotiate. */
function toVersion7(g: GameState): void {
  g.agent.agency = defaultAgencyName(g.agent.lastName);
  for (const o of g.agent.offers) o.naturalRole = o.squadRole;
}

/** Version 8: relations with the coaches, calls and favours. */
function toVersion8(g: GameState): void {
  Object.assign(g.agent, { coachRelations: {}, contacts: {}, favours: [] });
}

/** Version 9: negotiation of the mandates. */
function toVersion9(g: GameState): void {
  g.agent.talks = [];
}

/** Brings a save up to the current format. */
export function migrate(raw: GameState): GameState {
  if (!isAgentSave(raw)) {
    throw new SaveFormatError('È un salvataggio del vecchio gioco da direttore sportivo: non può essere aperto in Calcio Agent. Inizia una nuova carriera.');
  }
  if (raw.meta.version < 2) toVersion2(raw);
  if (raw.meta.version < 3) toVersion3(raw);
  if (raw.meta.version < 4) toVersion4(raw);
  if (raw.meta.version < 5) toVersion5(raw);
  if (raw.meta.version < 6) toVersion6(raw);
  if (raw.meta.version < 7) toVersion7(raw);
  if (raw.meta.version < 8) toVersion8(raw);
  if (raw.meta.version < 9) toVersion9(raw);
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
  if (isPacked(data)) {
    try {
      data = unpack(data);
    } catch {
      throw new SaveFormatError('Il file è danneggiato.');
    }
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

/** Compact text of a save, about a third of the plain one: `parseSave` and `unpackSave` read it back. */
export function packSave(game: GameState): string {
  return JSON.stringify(pack(game));
}

/** Reads a save written by `packSave` (no checks: only for the game's own archive). */
export function unpackSave(text: string): GameState {
  return unpack(JSON.parse(text)) as GameState;
}

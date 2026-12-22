import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { packSave, unpackSave } from '../engine/save';
import type { GameState } from '../engine/types';

/** Light description of a save, listed without loading the whole game. */
export interface SaveSummary {
  saveId: string;
  saveName: string;
  agentName: string;
  /** Id of the career level (AGENT.levels). */
  level: string;
  clients: number;
  season: number;
  week: number;
  updatedAt: number;
  /** Revision of the stored game (see GameMeta.revision). */
  revision?: number;
}

interface CalcioDB extends DBSchema {
  /** Packed text (see engine/pack.ts); plain objects in the saves of the first versions. */
  games: { key: string; value: string | GameState };
  index: { key: string; value: SaveSummary };
}

/** The old club-management game used "calcio-gm": its saves cannot be opened here and are left alone. */
const DB_NAME = 'calcio-agent';
const OLD_DB_NAME = 'calcio-gm';
const DB_VERSION = 1;
let dbPromise: Promise<IDBPDatabase<CalcioDB>> | null = null;

function db(): Promise<IDBPDatabase<CalcioDB>> {
  dbPromise ??= openDB<CalcioDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      database.createObjectStore('games');
      database.createObjectStore('index');
    },
  });
  return dbPromise;
}

export async function listSaves(): Promise<SaveSummary[]> {
  const all = await (await db()).getAll('index');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function readSummary(saveId: string): Promise<SaveSummary | undefined> {
  return (await db()).get('index', saveId);
}

export async function readGame(saveId: string): Promise<GameState | undefined> {
  const stored = await (await db()).get('games', saveId);
  return typeof stored === 'string' ? unpackSave(stored) : stored;
}

export async function writeGame(game: GameState, summary: SaveSummary): Promise<void> {
  const text = packSave(game);
  const tx = (await db()).transaction(['games', 'index'], 'readwrite');
  await Promise.all([tx.objectStore('games').put(text, game.meta.saveId), tx.objectStore('index').put(summary, summary.saveId), tx.done]);
}

export async function removeGame(saveId: string): Promise<void> {
  const tx = (await db()).transaction(['games', 'index'], 'readwrite');
  await Promise.all([tx.objectStore('games').delete(saveId), tx.objectStore('index').delete(saveId), tx.done]);
}

/** Number of saves of the old club-management game in this browser (they are not touched). */
export async function countOldSaves(): Promise<number> {
  try {
    // Without `databases()` we cannot tell whether it exists without creating it.
    const known = await indexedDB.databases?.();
    if (!known?.some((d) => d.name === OLD_DB_NAME)) return 0;
    const old = await openDB(OLD_DB_NAME);
    const n = old.objectStoreNames.contains('index') ? await old.count('index') : 0;
    old.close();
    return n;
  } catch {
    return 0;
  }
}

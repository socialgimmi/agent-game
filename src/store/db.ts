import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { GameState } from '../engine/types';

/** Light description of a save, listed without loading the whole game. */
export interface SaveSummary {
  saveId: string;
  saveName: string;
  managerName: string;
  teamName: string;
  season: number;
  /** Next round to play, or null if the season is over. */
  nextRound: number | null;
  updatedAt: number;
  /** Revision of the stored game (see GameMeta.revision). */
  revision?: number;
}

interface CalcioDB extends DBSchema {
  games: { key: string; value: GameState };
  index: { key: string; value: SaveSummary };
}

const DB_NAME = 'calcio-gm';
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
  return (await db()).get('games', saveId);
}

export async function writeGame(game: GameState, summary: SaveSummary): Promise<void> {
  const tx = (await db()).transaction(['games', 'index'], 'readwrite');
  await Promise.all([tx.objectStore('games').put(game, game.meta.saveId), tx.objectStore('index').put(summary, summary.saveId), tx.done]);
}

export async function removeGame(saveId: string): Promise<void> {
  const tx = (await db()).transaction(['games', 'index'], 'readwrite');
  await Promise.all([tx.objectStore('games').delete(saveId), tx.objectStore('index').delete(saveId), tx.done]);
}

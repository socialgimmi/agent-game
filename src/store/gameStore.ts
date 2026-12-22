import { create } from 'zustand';
import { createGame } from '../engine/league/game';
import { SEASON_DAYS } from '../engine/leagues/leagues';
import { nextDay, nextRound, playDay, playRound } from '../engine/league/round';
import { windowStatus } from '../engine/market/window';
import { randomSeed } from '../engine/rng';
import { migrate, parseSave, serializeSave } from '../engine/save';
import type { GameState, Tactics } from '../engine/types';
import { listSaves, readGame, readSummary, removeGame, writeGame, type SaveSummary } from './db';

// ---------------------------------------------------------------------------
// Several tabs on the same save
// ---------------------------------------------------------------------------
// Every change runs as a transaction: under a cross-tab lock (Web Locks API)
// the tab first reloads the save if another tab stored a newer revision, then
// applies the change, stores it with revision + 1 and tells the other tabs
// (BroadcastChannel), which reload it at once. So an action done in any tab is
// never lost or overwritten, and every open tab shows it immediately.

const TAB_ID = Math.random().toString(36).slice(2);
type SyncMessage = { type: 'saved'; saveId: string; revision: number; from: string } | { type: 'list'; from: string };
const channel: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('calcio-gm-sync');

function broadcast(msg: SyncMessage): void {
  try {
    channel?.postMessage(msg);
  } catch {
    // Channel closed: other tabs will catch up on focus.
  }
}

/** Fallback lock for browsers without Web Locks: serialises work inside this tab. */
let localQueue: Promise<unknown> = Promise.resolve();

function withLock<T>(saveId: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (locks?.request) return locks.request(`calcio-gm:${saveId}`, fn) as Promise<T>;
  const run = localQueue.then(fn, fn);
  localQueue = run.catch(() => undefined);
  return run;
}

const revisionOf = (g: GameState): number => g.meta.revision ?? 0;

const LAST_SAVE_KEY = 'calcio-gm:last-save';

function rememberLastSave(id: string | null): void {
  try {
    if (id) localStorage.setItem(LAST_SAVE_KEY, id);
    else localStorage.removeItem(LAST_SAVE_KEY);
  } catch {
    // Storage unavailable (private mode): the save list still works.
  }
}

export function lastSaveId(): string | null {
  try {
    return localStorage.getItem(LAST_SAVE_KEY);
  } catch {
    return null;
  }
}

function summaryOf(game: GameState): SaveSummary {
  return {
    saveId: game.meta.saveId,
    saveName: game.meta.saveName,
    managerName: game.meta.managerName,
    teamName: game.teams[game.meta.userTeamId].name,
    season: game.meta.season,
    nextRound: nextRound(game),
    updatedAt: game.meta.updatedAt,
    revision: revisionOf(game),
  };
}

export interface BusyState {
  label: string;
  /** 0-1 */
  progress?: number;
}

export interface Toast {
  text: string;
  kind: 'ok' | 'err';
  id: number;
}

interface GameStore {
  toast: Toast | null;
  /** Shows a short message at the bottom of the screen. */
  notify(text: string, kind?: 'ok' | 'err'): void;
  /**
   * The current game. The engine mutates it in place; `rev` is bumped after
   * every change so components re-render (cheaper than cloning megabytes).
   */
  game: GameState | null;
  rev: number;
  busy: BusyState | null;
  saves: SaveSummary[];
  error: string | null;

  refreshSaves(): Promise<void>;
  startNewGame(opts: { seed?: string; managerName: string; userTeamId: number }): Promise<void>;
  loadGame(saveId: string): Promise<boolean>;
  closeGame(): void;
  deleteSave(saveId: string): Promise<void>;
  /** Plays the next round and saves. Returns the round played (null at season end). */
  playNextRound(): Promise<number | null>;
  playToEnd(): Promise<void>;
  /** Plays matchdays until a transfer window opens (or the season ends). */
  playToMarket(): Promise<void>;
  setTactics(tactics: Tactics): Promise<void>;
  /** Runs an engine operation on the current game, then saves. */
  mutate<T>(fn: (game: GameState) => T): Promise<T>;
  /** Stores a copy of the current game in a new slot (the current one stays open). */
  saveCopy(name: string): Promise<void>;
  /** JSON text of a save (the current game if no id is given). */
  exportSave(saveId?: string): Promise<{ name: string; json: string } | null>;
  /** Imports a JSON save as a new slot. Throws SaveFormatError on bad files. */
  importSave(json: string): Promise<string>;
  /** Saves the current game (also bumps rev). */
  save(): Promise<void>;
  /** Reloads the current game if another tab stored a newer version. Returns true if it did. */
  syncFromStorage(): Promise<boolean>;
}

export const useGameStore = create<GameStore>((set, get) => ({
  toast: null,
  notify(text, kind = 'ok') {
    const id = Date.now();
    set({ toast: { text, kind, id } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 4500);
  },
  game: null,
  rev: 0,
  busy: null,
  saves: [],
  error: null,

  async refreshSaves() {
    set({ saves: await listSaves() });
  },

  async startNewGame({ seed, managerName, userTeamId }) {
    const now = Date.now();
    const game = createGame({
      seed: seed?.trim() || randomSeed(),
      managerName: managerName.trim() || 'Direttore sportivo',
      userTeamId,
      saveId: `save-${now.toString(36)}`,
      now,
    });
    set({ game, rev: get().rev + 1, error: null });
    rememberLastSave(game.meta.saveId);
    await persist(game);
  },

  async loadGame(saveId) {
    const game = await readGame(saveId);
    if (!game) {
      rememberLastSave(null);
      return false;
    }
    set({ game: migrate(game), rev: get().rev + 1, error: null });
    rememberLastSave(saveId);
    return true;
  },

  closeGame() {
    rememberLastSave(null);
    set({ game: null, rev: get().rev + 1 });
    void get().refreshSaves();
  },

  async deleteSave(saveId) {
    await removeGame(saveId);
    broadcast({ type: 'list', from: TAB_ID });
    if (lastSaveId() === saveId) rememberLastSave(null);
    await get().refreshSaves();
  },

  async save() {
    await transact(() => undefined);
  },

  async syncFromStorage() {
    const game = get().game;
    if (!game) return false;
    return withLock(game.meta.saveId, () => reloadIfStale());
  },

  async playNextRound() {
    const { game, busy } = get();
    if (!game || busy) return null;
    set({ busy: { label: 'Simulazione fino alla prossima partita…' } });
    try {
      // Let the browser paint the busy indicator before the synchronous work.
      await new Promise((r) => setTimeout(r, 0));
      return await transact((g) => playRound(g));
    } finally {
      set({ busy: null });
    }
  },

  async playToEnd() {
    await playUntil(() => false);
  },

  async playToMarket() {
    await playUntil((g) => windowStatus(g).open);
  },

  async mutate(fn) {
    return transact(fn);
  },

  async saveCopy(name) {
    const { game } = get();
    if (!game) return;
    const copy = structuredClone(game);
    const now = Date.now();
    copy.meta.saveId = `save-${now.toString(36)}`;
    copy.meta.saveName = name;
    copy.meta.updatedAt = now;
    copy.meta.revision = 1;
    await writeGame(copy, summaryOf(copy));
    broadcast({ type: 'list', from: TAB_ID });
    await get().refreshSaves();
  },

  async exportSave(saveId) {
    const game = saveId ? await readGame(saveId) : get().game;
    if (!game) return null;
    return { name: game.meta.saveName, json: serializeSave(game) };
  },

  async importSave(json) {
    const game = parseSave(json);
    const now = Date.now();
    // Always a new slot, so an import never overwrites an existing game.
    game.meta.saveId = `save-${now.toString(36)}`;
    game.meta.saveName = `${game.meta.saveName} (importata)`;
    game.meta.updatedAt = now;
    game.meta.revision = 1;
    await writeGame(game, summaryOf(game));
    broadcast({ type: 'list', from: TAB_ID });
    await get().refreshSaves();
    return game.meta.saveId;
  },

  async setTactics(tactics) {
    if (!get().game) return;
    await transact((g) => {
      g.teams[g.meta.userTeamId].tactics = tactics;
    });
  },
}));

/** Stores the game with a new revision and tells the other tabs. */
async function persist(game: GameState): Promise<void> {
  const { set, get } = storeApi();
  game.meta.revision = revisionOf(game) + 1;
  game.meta.updatedAt = Date.now();
  set({ rev: get().rev + 1 });
  try {
    await writeGame(game, summaryOf(game));
    broadcast({ type: 'saved', saveId: game.meta.saveId, revision: revisionOf(game), from: TAB_ID });
  } catch (e) {
    set({ error: `Salvataggio non riuscito: ${(e as Error).message}` });
  }
}

/** Must run under the save's lock. Replaces the in-memory game with the stored one if newer. */
async function reloadIfStale(): Promise<boolean> {
  const { set, get } = storeApi();
  const game = get().game;
  if (!game) return false;
  const summary = await readSummary(game.meta.saveId);
  if (!summary || (summary.revision ?? 0) <= revisionOf(game)) return false;
  const stored = await readGame(game.meta.saveId);
  // The user may have closed or switched game meanwhile.
  if (!stored || get().game?.meta.saveId !== game.meta.saveId) return false;
  set({ game: migrate(stored), rev: get().rev + 1 });
  return true;
}

/** Runs `fn` on the latest version of the current game, then saves it. */
/** Plays matchdays (one transaction each, with a progress bar) until `stop` or the end of the season. */
async function playUntil(stop: (g: GameState) => boolean): Promise<void> {
  const { get, set } = storeApi();
  const { game, busy } = get();
  if (!game || busy) return;
  const first = nextDay(game);
  if (first === null || stop(game)) return;
  try {
    for (;;) {
      const d = nextDay(get().game!);
      if (d === null) break;
      set({ busy: { label: `Simulazione giornata ${Math.floor(d)} di ${SEASON_DAYS}…`, progress: (d - first) / (SEASON_DAYS - first + 1) } });
      await new Promise((res) => setTimeout(res, 0));
      // One transaction per matchday: actions from other tabs fit in between.
      const played = await transact((g) => (nextDay(g) === null ? null : playDay(g)));
      if (played === null || stop(get().game!)) break;
    }
  } finally {
    set({ busy: null });
  }
}

async function transact<T>(fn: (game: GameState) => T): Promise<T> {
  const { get } = storeApi();
  const current = get().game;
  if (!current) throw new Error('No game loaded');
  return withLock(current.meta.saveId, async () => {
    await reloadIfStale();
    const game = get().game!;
    const out = fn(game);
    await persist(game);
    return out;
  });
}

function storeApi() {
  return { set: useGameStore.setState, get: useGameStore.getState };
}

channel?.addEventListener('message', (ev: MessageEvent<SyncMessage>) => {
  const msg = ev.data;
  if (!msg || msg.from === TAB_ID) return;
  const store = useGameStore.getState();
  void store.refreshSaves();
  if (msg.type === 'saved' && store.game?.meta.saveId === msg.saveId && msg.revision > revisionOf(store.game)) void store.syncFromStorage();
});

// Safety net (message missed, channel unsupported): check when the tab comes back into view.
if (typeof window !== 'undefined') {
  const check = () => {
    if (document.visibilityState === 'visible') void useGameStore.getState().syncFromStorage();
  };
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
}

/** Subscribes a component to the current game (re-renders on every change). */
export function useGame(): GameState {
  const game = useGameStore((s) => s.game);
  useGameStore((s) => s.rev);
  if (!game) throw new Error('No game loaded');
  return game;
}

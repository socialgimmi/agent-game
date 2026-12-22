import { create } from 'zustand';
import { createGame } from '../engine/league/game';
import { agentLevel, agentName, type NewAgentOptions } from '../engine/agent/agent';
import { advanceWeek, type WeekReport } from '../engine/agent/week';
import { CALENDAR } from '../engine/config';
import { isWindowOpen } from '../engine/market/window';
import { randomSeed } from '../engine/rng';
import { migrate, packSave, parseSave } from '../engine/save';
import type { GameState } from '../engine/types';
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
const channel: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('calcio-agent-sync');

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
  if (locks?.request) return locks.request(`calcio-agent:${saveId}`, fn) as Promise<T>;
  const run = localQueue.then(fn, fn);
  localQueue = run.catch(() => undefined);
  return run;
}

const revisionOf = (g: GameState): number => g.meta.revision ?? 0;

const LAST_SAVE_KEY = 'calcio-agent:last-save';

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
    agentName: agentName(game.agent),
    level: agentLevel(game.agent).id,
    clients: game.agent.mandates.length,
    season: game.meta.season,
    week: game.meta.week,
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
  startNewGame(opts: { seed?: string; agent: NewAgentOptions }): Promise<void>;
  loadGame(saveId: string): Promise<boolean>;
  closeGame(): void;
  deleteSave(saveId: string): Promise<void>;
  /** Moves the game forward one week and saves. */
  playWeek(): Promise<WeekReport | null>;
  /** Moves forward until something needs the agent (a message, a market window, the end of the season). */
  playToEvent(): Promise<WeekReport | null>;
  /** Runs an engine operation on the current game, then saves. */
  mutate<T>(fn: (game: GameState) => T): Promise<T>;
  /** Stores a copy of the current game in a new slot (the current one stays open). */
  saveCopy(name: string): Promise<void>;
  /** Compact JSON text of a save (the current game if no id is given). */
  exportSave(saveId?: string): Promise<{ name: string; json: string } | null>;
  /** Imports the text of a save (compact or plain) as a new slot. Throws SaveFormatError on bad files. */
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

  async startNewGame({ seed, agent }) {
    const now = Date.now();
    const game = createGame({
      seed: seed?.trim() || randomSeed(),
      agent,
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

  playWeek: () => advance(() => true),
  playToEvent: () => advance((r, opened) => r.seasonEnded || r.messages > 0 || opened),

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
    return { name: game.meta.saveName, json: packSave(game) };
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

/** Plays weeks (one transaction each) until `stop` says so. */
async function advance(stop: (r: WeekReport, windowOpened: boolean) => boolean): Promise<WeekReport | null> {
  const { get, set } = storeApi();
  if (!get().game || get().busy || get().game?.agent.over) return null;
  try {
    for (;;) {
      const g = get().game!;
      const last = g.meta.week === CALENDAR.weeksPerYear;
      set({ busy: { label: last ? 'Ultima giornata, premi e bilanci della stagione…' : `Settimana ${g.meta.week} di ${CALENDAR.weeksPerYear}…`, progress: g.meta.week / CALENDAR.weeksPerYear } });
      // Let the browser paint the busy indicator before the synchronous work.
      await new Promise((res) => setTimeout(res, 0));
      const { report, opened } = await transact((game) => {
        const before = isWindowOpen(game);
        const report = advanceWeek(game);
        return { report, opened: !before && isWindowOpen(game) };
      });
      if (stop(report, opened) || get().game?.agent.over) return report;
    }
  } finally {
    set({ busy: null });
  }
}

/** Runs `fn` on the latest version of the current game, then saves it. */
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

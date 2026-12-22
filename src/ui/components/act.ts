import type { Outcome } from '../../engine/agent/recruit';
import type { GameState } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';

/** Runs an action of the agent and shows its outcome. */
export async function act(fn: (g: GameState) => Outcome): Promise<boolean> {
  const { mutate, notify } = useGameStore.getState();
  const r = await mutate(fn);
  notify(r.ok ? r.message : r.reason, r.ok ? 'ok' : 'err');
  return r.ok;
}

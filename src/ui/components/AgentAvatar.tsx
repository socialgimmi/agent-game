import type { AgentState } from '../../engine/types';
import { Face } from './Face';

/** Face id of the user's agent: far from players' (positive) and coaches' (small negative) ids. */
const AGENT_FACE_ID = -1_000_003;

export function AgentAvatar({ agent, season, size }: { agent: Pick<AgentState, 'regionId' | 'birthYear'>; season: number; size: number }) {
  return <Face player={{ id: AGENT_FACE_ID, regionId: agent.regionId, birthYear: agent.birthYear }} season={season} size={size} />;
}

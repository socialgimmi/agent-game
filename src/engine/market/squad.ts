/**
 * Squad depth of CPU clubs. Real clubs never end up unable to sell because
 * their squad is too short: when a player leaves, they replace him straight
 * away (academy first, then a free agent, then a young professional).
 */

import { GENERATION, TRANSFERS } from '../config';
import { generatePlayer } from '../generator/player';
import { leagueContext } from '../generator/world';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { squadOf, youthOf } from '../league/game';
import { addPlayer } from '../league/roster';
import { neededPosition } from '../positions';
import { ageOf, playerOvr } from '../ratings';
import { Rng } from '../rng';
import { ROLES, type GameState, type Player, type Role } from '../types';
import { promoteToFirstTeam } from '../youth/academy';
import { canAfford, joiningSalary, transferPlayer } from './transfers';

/** Minimum players per role a CPU squad keeps. */
export const MIN_PER_ROLE: Record<Role, number> = { POR: TRANSFERS.minGoalkeepers, DIF: 6, CEN: 6, ATT: 3 };

/** The role a squad is shortest of, relative to the squad template. */
export function neediestRole(squad: Player[]): Role {
  let best: Role = 'CEN';
  let gap = -Infinity;
  for (const r of ROLES) {
    const have = squad.filter((p) => p.role === r).length;
    const g = (GENERATION.rosterTemplate[r] - have) / GENERATION.rosterTemplate[r];
    if (g > gap) {
      gap = g;
      best = r;
    }
  }
  return best;
}

/**
 * Completes a squad: academy players first, then the best affordable free
 * agent. Within the role, the club looks for the position it is shortest of
 * (a left back if it has none...), and takes another position of the role
 * only when it is clearly better (a few OVR points).
 */
export function addPlayerForRole(state: GameState, teamId: number, role: Role, rng: Rng): Player {
  const position = neededPosition(squadOf(state, teamId), role);
  const fitScore = (p: Player) => playerOvr(p) + (p.position === position ? 4 : 0);
  const youth = youthOf(state, teamId)
    .filter((p) => p.role === role)
    .sort((a, b) => fitScore(b) - fitScore(a))[0];
  if (youth && ageOf(youth, state.meta.season) >= 17 && promoteToFirstTeam(state, youth.id).ok) return youth;
  // Not the players the club has just let go.
  const leftNow = new Set(
    state.transfers.filter((t) => t.season === state.meta.season && t.fromTeamId === teamId && t.toTeamId === null).map((t) => t.playerId),
  );
  const pool = Object.values(state.players)
    .filter((p) => !p.retired && p.teamId === null && p.role === role && ageOf(p, state.meta.season) <= 34 && !leftNow.has(p.id))
    .sort((a, b) => fitScore(b) - fitScore(a));
  const affordable = pool.find((p) => canAfford(state, teamId, 0, joiningSalary(state, p, teamId), 0, 5).ok) ?? pool[pool.length - 1];
  if (affordable) {
    transferPlayer(state, affordable, teamId, 0, joiningSalary(state, affordable, teamId));
    return affordable;
  }
  // Nobody available: a new young professional from the club's country.
  const league = LEAGUE_BY_ID[state.teams[teamId].leagueId];
  const p = generatePlayer(rng, {
    id: state.nextPlayerId++,
    role,
    position,
    age: rng.int(18, 21),
    targetOvr: (league?.strength[0] ?? 60) - 6,
    season: state.meta.season,
    teamId,
    ...(league ? leagueContext(league) : {}),
  });
  addPlayer(state, p);
  return p;
}

/**
 * After a CPU club loses a player (sale or loan), it restores its depth: role
 * minimums first, then the squad size, up to TRANSFERS.cpuRefillTo players.
 * The user's club is never touched.
 */
export function replenishSquad(state: GameState, teamId: number | null): number {
  if (teamId === null || teamId === state.meta.userTeamId) return 0;
  const rng = Rng.fromSeed(`${state.meta.seed}:rinforzo:${state.meta.season}:${state.meta.marketDay}:${teamId}:${state.nextPlayerId}`);
  let added = 0;
  for (const role of ROLES) {
    while (squadOf(state, teamId).filter((p) => p.role === role).length < MIN_PER_ROLE[role] && added < 10) {
      addPlayerForRole(state, teamId, role, rng);
      added++;
    }
  }
  while (squadOf(state, teamId).length < TRANSFERS.cpuRefillTo && added < 10) {
    addPlayerForRole(state, teamId, neediestRole(squadOf(state, teamId)), rng);
    added++;
  }
  return added;
}

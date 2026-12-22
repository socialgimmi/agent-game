/**
 * Youth academy ("Primavera"): every club has one, visible to everybody.
 * Academy players do not play league matches; they train during the season
 * (growth depends on the academy level) and can be promoted to the first team. At the age of graduation they must be promoted
 * or leave.
 */

import { GENERATION, POSITION_WEIGHTS, TRAINING, YOUTH } from '../config';
import { leagueContext } from '../generator/world';
import { playerEcon, wageFactor } from '../leagues/economy';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { squadOf, youthOf } from '../league/game';
import { addPlayer } from '../league/roster';
import { transferPlayer } from '../market/transfers';
import { expectedChange } from '../progression/develop';
import { ageOf, clampRating, computeOvr, playerOvr, roundMoney, salaryDemand } from '../ratings';
import type { Rng } from '../rng';
import { ATTRIBUTE_KEYS, USER_AGENT, type GameState, type Player } from '../types';
import { makeYouthPlayer } from './intake';

/**
 * One training session for one academy player.
 */
export function trainPlayer(p: Player, youthLevel: number, season: number, sessionsPerSeason: number, rng: Rng): number {
  const before = playerOvr(p);
  const age = ageOf(p, season);
  const planned = (expectedChange(before, p.potential, age + 1) / sessionsPerSeason) * TRAINING.levelGrowth[youthLevel];
  const weights = POSITION_WEIGHTS[p.position];
  let wsum = 0;
  for (const k of ATTRIBUTE_KEYS) wsum += weights[k] ?? 0;
  const raw = { ...p.attrs };
  for (const k of ATTRIBUTE_KEYS) {
    raw[k] = p.attrs[k] + planned / Math.max(0.01, wsum) + rng.normal(0, 0.5);
  }
  // Fractions accumulate through rounding noise; keep integers.
  for (const k of ATTRIBUTE_KEYS) p.attrs[k] = clampRating(raw[k]);
  const after = computeOvr(p.attrs, p.position);
  p.potential = Math.min(95, Math.max(p.potential, after));
  return after - before;
}

/** Training session for every academy (called every TRAINING.everyRounds rounds). */
export function trainAcademies(state: GameState, rng: Rng, sessionsPerSeason: number): void {
  for (const p of Object.values(state.players)) {
    if (p.retired || p.squad !== 'youth' || p.teamId === null) continue;
    trainPlayer(p, state.teams[p.teamId].finances.youthLevel, state.meta.season, sessionsPerSeason, rng);
  }
}

/** Contract of a player joining the first team from the academy. */
function professionalContract(state: GameState, p: Player): void {
  const start = state.meta.phase === 'offseason' ? state.meta.season : state.meta.season + 1;
  p.contract = {
    salary: roundMoney(salaryDemand(playerOvr(p), ageOf(p, state.meta.season), wageFactor(playerEcon(state, p.teamId)))),
    expiresSeason: Math.max(p.contract.expiresSeason, start + 2),
  };
}

export type YouthAction = { ok: true } | { ok: false; reason: string };

export function promoteToFirstTeam(state: GameState, playerId: number): YouthAction {
  const p = state.players[playerId];
  if (!p || p.squad !== 'youth' || p.teamId === null) return { ok: false, reason: 'Il giocatore non è nel vivaio.' };
  if (squadOf(state, p.teamId).length >= GENERATION.maxRoster) return { ok: false, reason: 'Prima squadra al completo.' };
  p.squad = 'senior';
  if (p.agentId === USER_AGENT) {
    // The club has to agree his first professional contract with the agent; until then the academy one stands.
    p.contract = { ...p.contract, expiresSeason: Math.max(p.contract.expiresSeason, state.meta.season) };
    p.firstPro = true;
  } else professionalContract(state, p);
  return { ok: true };
}

function teamLevel(state: GameState, teamId: number): number {
  const best = squadOf(state, teamId).map(playerOvr).sort((a, b) => b - a).slice(0, 14);
  return best.length ? best.reduce((s, x) => s + x, 0) / best.length : GENERATION.teamStrengthMin;
}

/** New academy players for every club. Returns how many joined. */
export function academyIntake(state: GameState, rng: Rng): number {
  let total = 0;
  // Level of each league (the academy intake leans towards it).
  const leagueLevels = new Map<string, number>();
  for (const t of state.teams) leagueLevels.set(t.leagueId, (leagueLevels.get(t.leagueId) ?? 0) + teamLevel(state, t.id));
  const counts = new Map<string, number>();
  for (const t of state.teams) counts.set(t.leagueId, (counts.get(t.leagueId) ?? 0) + 1);
  for (const team of state.teams) {
    const leagueLevel = (leagueLevels.get(team.leagueId) ?? 0) / (counts.get(team.leagueId) ?? 1);
    const youthLevel = team.finances.youthLevel;
    const n = rng.int(YOUTH.perTeamMin, YOUTH.perTeamMax) + (youthLevel >= 4 ? 1 : 0);
    const level = teamLevel(state, team.id) * (1 - YOUTH.leagueLevelWeight) + leagueLevel * YOUTH.leagueLevelWeight;
    for (let i = 0; i < n; i++) {
      const league = LEAGUE_BY_ID[team.leagueId];
      const p = makeYouthPlayer(rng, {
        id: state.nextPlayerId++,
        teamId: team.id,
        level,
        youthLevel,
        season: state.meta.season,
        ctx: league ? leagueContext(league) : undefined,
      });
      addPlayer(state, p);
      total++;
    }
  }
  return total;
}

/** Academy contracts are renewed automatically while players stay in the academy. */
export function extendAcademyContracts(state: GameState): void {
  for (const p of Object.values(state.players)) {
    if (p.retired || p.squad !== 'youth' || p.teamId === null) continue;
    const wf = wageFactor(playerEcon(state, p.teamId));
    p.contract = { salary: Math.min(p.contract.salary, roundMoney(salaryDemand(playerOvr(p), ageOf(p, state.meta.season), wf))), expiresSeason: Math.max(p.contract.expiresSeason, state.meta.season + 1) };
  }
}

/**
 * CPU academies: graduates are promoted if good enough (else released),
 * the squad is trimmed to YOUTH.squadMax keeping the best prospects.
 */
export function manageCpuAcademies(state: GameState): void {
  for (const team of state.teams) {
    const ranked = squadOf(state, team.id).map(playerOvr).sort((a, b) => b - a);
    const bar = (ranked[17] ?? 0) - 2;
    for (const p of youthOf(state, team.id)) {
      const age = ageOf(p, state.meta.season);
      const ovr = playerOvr(p);
      const ready = ovr >= bar || (age >= 18 && ovr >= bar - 4 && p.potential >= ranked[10]);
      if (ready || age >= YOUTH.graduationAge) {
        if (ready && promoteToFirstTeam(state, p.id).ok) continue;
        if (age >= YOUTH.graduationAge) transferPlayer(state, p, null, 0);
      }
    }
    trimAcademy(state, team.id);
  }
}

/** Keeps the academy within YOUTH.squadMax, releasing the weakest prospects. */
export function trimAcademy(state: GameState, teamId: number): Player[] {
  const academy = youthOf(state, teamId).sort((a, b) => b.potential + playerOvr(b) - (a.potential + playerOvr(a)));
  const released = academy.slice(YOUTH.squadMax);
  for (const p of released) transferPlayer(state, p, null, 0);
  return released;
}

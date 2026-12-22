/**
 * Youth academy ("Primavera"): every club has one, visible to everybody.
 * Academy players do not play league matches; they train during the season
 * (growth depends on the academy level and on the training focus) and can be
 * promoted to the first team. At the age of graduation they must be promoted
 * or leave.
 */

import { GENERATION, POSITION_WEIGHTS, TRAINING, TRANSFERS, YOUTH } from '../config';
import { leagueContext } from '../generator/world';
import { playerEcon, wageFactor } from '../leagues/economy';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { squadOf, youthOf } from '../league/game';
import { addPlayer } from '../league/roster';
import { loanPlayer, maxRoster, transferPlayer } from '../market/transfers';
import { isWindowOpen } from '../market/window';
import { developPlayer, expectedChange } from '../progression/develop';
import { ageOf, clampRating, computeOvr, playerOvr, roundMoney, salaryDemand } from '../ratings';
import { Rng } from '../rng';
import { ATTRIBUTE_KEYS, type AttributeKey, type GameState, type Player, type TrainingFocus, type YouthScouting } from '../types';
import { makeYouthPlayer } from './intake';

/** Default focus for a role. */
export function defaultFocus(p: Player): TrainingFocus {
  return p.role === 'POR' ? 'portiere' : 'bilanciato';
}

function focusFactor(focus: TrainingFocus, k: AttributeKey): number {
  const attrs = TRAINING.focus[focus] ?? [];
  if (attrs.length === 0) return 1;
  return attrs.includes(k) ? TRAINING.focusFactor : TRAINING.otherFactor;
}

/**
 * One training session for one academy player. The planned growth is spread
 * by the focus WITHOUT re-normalising: a focus on the attributes that matter
 * for his role makes the OVR grow faster, an unrelated focus slower.
 */
export function trainPlayer(p: Player, youthLevel: number, season: number, sessionsPerSeason: number, rng: Rng): number {
  const before = playerOvr(p);
  const age = ageOf(p, season);
  const planned = (expectedChange(before, p.potential, age + 1) / sessionsPerSeason) * TRAINING.levelGrowth[youthLevel];
  const focus = p.trainingFocus ?? defaultFocus(p);
  const weights = POSITION_WEIGHTS[p.position];
  let wsum = 0;
  for (const k of ATTRIBUTE_KEYS) wsum += weights[k] ?? 0;
  const raw = { ...p.attrs };
  for (const k of ATTRIBUTE_KEYS) {
    raw[k] = p.attrs[k] + (planned * focusFactor(focus, k)) / Math.max(0.01, wsum) + rng.normal(0, 0.5);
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

/**
 * Potential as estimated by the user's scouts: a range whose width depends on
 * the user's academy level. Deterministic per player, season and level.
 */
export function scoutedPotential(state: GameState, p: Player): { low: number; high: number } {
  const ovr = playerOvr(p);
  if (ageOf(p, state.meta.season) >= 27) return { low: ovr, high: ovr };
  const level = state.teams[state.meta.userTeamId]?.finances.youthLevel ?? 1;
  const err = TRAINING.scoutError[level];
  const r = Rng.fromSeed(`${state.meta.seed}:scout:${p.id}:${state.meta.season}:${level}`);
  const est = p.potential + r.normal(0, err / 2);
  const low = Math.max(ovr, Math.round(est - err));
  const high = Math.max(low, Math.min(99, Math.round(est + err)));
  return { low, high };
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
  if (squadOf(state, p.teamId).length >= maxRoster(state, p.teamId)) return { ok: false, reason: 'Prima squadra al completo.' };
  p.squad = 'senior';
  professionalContract(state, p);
  if (p.teamId === state.meta.userTeamId) {
    state.news.push({
      season: state.meta.season,
      kind: 'youth',
      text: `${p.firstName} ${p.lastName} promosso in prima squadra`,
      teamIds: [p.teamId],
      playerIds: [p.id],
    });
  }
  return { ok: true };
}

export function demoteToAcademy(state: GameState, playerId: number): YouthAction {
  const p = state.players[playerId];
  if (!p || p.squad !== 'senior' || p.teamId === null || p.loan) return { ok: false, reason: 'Giocatore non disponibile.' };
  if (ageOf(p, state.meta.season) >= YOUTH.graduationAge) return { ok: false, reason: `Nel vivaio solo giocatori sotto i ${YOUTH.graduationAge} anni.` };
  if (youthOf(state, p.teamId).length >= YOUTH.squadMax) return { ok: false, reason: 'Vivaio al completo.' };
  if (squadOf(state, p.teamId).length <= TRANSFERS.userMinRoster) return { ok: false, reason: 'Prima squadra troppo corta.' };
  p.squad = 'youth';
  p.transferListed = false;
  const team = state.teams[p.teamId];
  team.tactics = {
    ...team.tactics,
    lineup: team.tactics.lineup.map((id) => (id === p.id ? null : id)),
    bench: team.tactics.bench.filter((id) => id !== p.id),
  };
  return { ok: true };
}

export function setTrainingFocus(state: GameState, playerId: number, focus: TrainingFocus): void {
  const p = state.players[playerId];
  if (p && p.squad === 'youth' && p.teamId === state.meta.userTeamId) p.trainingFocus = focus;
}

/** Releases an academy player (user). */
export function releaseYouth(state: GameState, playerId: number): YouthAction {
  const p = state.players[playerId];
  if (!p || p.squad !== 'youth' || p.teamId !== state.meta.userTeamId) return { ok: false, reason: 'Il giocatore non è nel tuo vivaio.' };
  transferPlayer(state, p, null, 0);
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
    const scouting = team.scouting;
    for (let i = 0; i < n; i++) {
      const league = LEAGUE_BY_ID[team.leagueId];
      // Scouting preferences steer nationality and role; a network abroad widens the net (a little more potential).
      const abroad = scouting && scouting.regionId !== 'any' && scouting.regionId !== league?.country;
      const regionId = scouting && scouting.regionId !== 'any' && rng.chance(YOUTH.scoutRegionChance) ? scouting.regionId : undefined;
      const role = scouting && scouting.role !== 'any' && rng.chance(YOUTH.scoutRoleChance) ? scouting.role : undefined;
      const p = makeYouthPlayer(rng, {
        id: state.nextPlayerId++,
        teamId: team.id,
        level,
        youthLevel,
        season: state.meta.season,
        role,
        regionId,
        potentialBonus: abroad ? YOUTH.scoutAbroadPotential : 0,
        ctx: league ? leagueContext(league) : undefined,
      });
      addPlayer(state, p);
      total++;
      if (team.id === state.meta.userTeamId) {
        state.news.push({
          season: state.meta.season,
          kind: 'youth',
          text: `Nuovo talento nel vivaio: ${p.firstName} ${p.lastName}, ${p.role}, ${ageOf(p, state.meta.season)} anni`,
          teamIds: [team.id],
          playerIds: [p.id],
        });
      }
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
    if (team.id === state.meta.userTeamId) continue;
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

/**
 * Start of season for the user's academy: graduates join the first team if
 * there is room (else they leave), and the academy is trimmed.
 */
export function graduateUserAcademy(state: GameState): void {
  const userId = state.meta.userTeamId;
  for (const p of youthOf(state, userId)) {
    if (ageOf(p, state.meta.season) < YOUTH.graduationAge) continue;
    if (!promoteToFirstTeam(state, p.id).ok) {
      state.news.push({
        season: state.meta.season,
        kind: 'youth',
        text: `${p.firstName} ${p.lastName} lascia il vivaio per limiti di età (prima squadra al completo)`,
        teamIds: [userId],
        playerIds: [p.id],
      });
      transferPlayer(state, p, null, 0);
    }
  }
  for (const p of trimAcademy(state, userId)) {
    state.news.push({ season: state.meta.season, kind: 'youth', text: `${p.firstName} ${p.lastName} lascia il vivaio (rosa giovanile al completo)`, teamIds: [userId], playerIds: [p.id] });
  }
}

// ---------------------------------------------------------------------------
// Scouting and development loans
// ---------------------------------------------------------------------------


export function setScouting(state: GameState, teamId: number, scouting: YouthScouting): void {
  state.teams[teamId].scouting = scouting.regionId === 'any' && scouting.role === 'any' ? undefined : scouting;
}

/**
 * Club where an academy player would play first-team football: a CPU club
 * with room in the squad whose level is a few points above his (he gets
 * minutes and learns), preferably in his club's country.
 */
export function youthLoanTarget(state: GameState, p: Player): number | null {
  const ovr = playerOvr(p);
  const home = LEAGUE_BY_ID[state.teams[p.teamId ?? 0]?.leagueId]?.country;
  let best: { id: number; score: number } | null = null;
  for (const t of state.teams) {
    if (t.id === p.teamId || t.id === state.meta.userTeamId) continue;
    const squad = squadOf(state, t.id);
    if (squad.length >= GENERATION.maxRoster) continue;
    const level = teamLevel(state, t.id);
    const score = Math.abs(level - (ovr + YOUTH.loanLevelGap)) + (LEAGUE_BY_ID[t.leagueId]?.country === home ? 0 : 3);
    if (!best || score < best.score) best = { id: t.id, score };
  }
  return best?.id ?? null;
}

/** Sends an academy player (old enough) on a season-long development loan. */
export function loanYouth(state: GameState, playerId: number): YouthAction & { teamId?: number } {
  const p = state.players[playerId];
  if (!p || p.squad !== 'youth' || p.teamId !== state.meta.userTeamId) return { ok: false, reason: 'Il giocatore non è nel tuo vivaio.' };
  if (ageOf(p, state.meta.season) < YOUTH.loanMinAge) return { ok: false, reason: `In prestito solo dai ${YOUTH.loanMinAge} anni.` };
  if (!isWindowOpen(state)) return { ok: false, reason: 'I prestiti si fanno solo a mercato aperto.' };
  const to = youthLoanTarget(state, p);
  if (to === null) return { ok: false, reason: 'Nessun club disponibile.' };
  loanPlayer(state, p, to, 0);
  if (p.loan) p.loan.youth = true;
  state.news.push({
    season: state.meta.season,
    kind: 'youth',
    text: `${p.firstName} ${p.lastName} va in prestito al ${state.teams[to].name} per giocare con continuità`,
    teamIds: [state.meta.userTeamId, to],
    playerIds: [p.id],
  });
  return { ok: true, teamId: to };
}

/**
 * End of season, before loans end: academy players on loan develop like
 * first-team players, plus a bonus for the minutes they played.
 */
export function developYouthLoans(state: GameState, rng: Rng): void {
  const season = state.meta.season;
  for (const p of Object.values(state.players)) {
    if (p.retired || !p.loan?.youth) continue;
    const apps = p.stats.filter((s) => s.season === season).reduce((a, s) => a + s.appearances, 0);
    const before = playerOvr(p);
    developPlayer(p, ageOf(p, season + 1), rng);
    const sessions = apps >= YOUTH.loanRegularApps ? 2 : apps >= YOUTH.loanRegularApps / 3 ? 1 : 0;
    for (let i = 0; i < sessions; i++) trainPlayer(p, 5, season, 4, rng);
    const after = playerOvr(p);
    if (p.loan.fromTeamId === state.meta.userTeamId && after !== before) {
      state.news.push({
        season,
        kind: 'youth',
        text: `${p.firstName} ${p.lastName} rientra dal prestito: ${apps} presenze, OVR ${before} → ${after}`,
        teamIds: [state.meta.userTeamId],
        playerIds: [p.id],
      });
    }
  }
}

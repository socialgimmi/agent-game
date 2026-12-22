/**
 * Clubs on the market. On every market day (a round played while a window is
 * open, or a day of the summer market) each club may look for a player for
 * its weakest role. Clubs also put surplus players on the transfer list. The
 * agent's clients are left out: their moves go through offers to him.
 */

import { GENERATION, MARKET, TRANSFERS } from '../config';
import { clubPayroll } from '../finance/finance';
import { squadOf } from '../league/game';
import { ageOf, playerOvr, roundMoney, strongestFirst } from '../ratings';
import type { Rng } from '../rng';
import { ROLES, type GameState, type Player, type Role } from '../types';
import { neededPosition } from '../positions';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { isClient } from '../agent/agent';
import { askingPrice, canAfford, canLetGo, joiningSalary, transferPlayer } from './transfers';
import { replenishSquad } from './squad';
import { isWindowOpen } from './window';

function teamLevel(squad: Player[]): number {
  const best = squad.map(playerOvr).sort((a, b) => b - a).slice(0, 14);
  return best.length ? best.reduce((s, x) => s + x, 0) / best.length : 60;
}

function roleStarters(squad: Player[], role: Role): number[] {
  return squad
    .filter((p) => p.role === role)
    .map(playerOvr)
    .sort((a, b) => b - a)
    .slice(0, GENERATION.startersPerRole[role]);
}

/** Role whose starters are weakest relative to the team, and the OVR to beat. */
export function weakestRole(squad: Player[]): { role: Role; target: number } {
  const level = teamLevel(squad);
  let best: { role: Role; gap: number; weakest: number } | null = null;
  for (const r of ROLES) {
    const s = roleStarters(squad, r);
    const n = GENERATION.startersPerRole[r];
    const avg = s.length < n ? 0 : s.reduce((a, b) => a + b, 0) / n;
    const weakest = s.length < n ? 0 : s[s.length - 1];
    const gap = avg - level;
    if (!best || gap < best.gap) best = { role: r, gap, weakest };
  }
  return { role: best!.role, target: best!.weakest + TRANSFERS.cpuUpgradeMargin };
}

/** Puts CPU surplus players on the transfer list (and takes back key players). */
export function cpuListPlayers(state: GameState): void {
  for (const t of state.teams) {
    const ranked = strongestFirst(squadOf(state, t.id));
    const broke = t.finances.cash < 0;
    ranked.forEach((p, i) => {
      if (p.loan) return;
      const surplus = i + 1 >= MARKET.cpuListFromRank && ageOf(p, state.meta.season) >= 24;
      p.transferListed = surplus || (broke && i >= 8 && i < 16);
    });
    // Over the wage budget: the heaviest contracts outside the core go on the list.
    let excess = clubPayroll(state, t.id) - t.finances.wageBudget;
    if (excess > 0) {
      const heavy = ranked.slice(MARKET.cpuProtectedTop).filter((p) => !p.loan).sort((a, b) => b.contract.salary - a.contract.salary);
      for (const p of heavy) {
        if (excess <= 0) break;
        p.transferListed = true;
        excess -= p.contract.salary;
      }
    }
  }
}

export interface MarketDayReport {
  cpuDeals: number;
}

/** One market day. Does nothing when the window is closed. */
export function cpuMarketDay(state: GameState, rng: Rng): MarketDayReport {
  const report: MarketDayReport = { cpuDeals: 0 };
  if (!isWindowOpen(state)) return report;
  cpuListPlayers(state);
  // In the off-season squads may exceed the limit for a while (trimmed later).
  const slack = state.meta.phase === 'offseason' ? 2 : 0;
  const activity = state.meta.phase === 'offseason' ? MARKET.cpuActivityOffseason : MARKET.cpuActivitySeason;
  const moved = new Set(state.transfers.filter((t) => t.season === state.meta.season).map((t) => t.playerId));
  // Clubs do not sell their best players to each other (protects weak teams).
  const protectedIds = new Set<number>();
  for (const t of state.teams) {
    for (const p of strongestFirst(squadOf(state, t.id)).slice(0, MARKET.cpuProtectedTop)) protectedIds.add(p.id);
  }
  const pool = Object.values(state.players).filter(
    (p) => !p.retired && p.teamId !== null && p.squad === 'senior' && !p.loan && !isClient(p) && !moved.has(p.id),
  );
  // Candidates by role, best first, with their OVR (computed once).
  const byRole = new Map<Role, { p: Player; ovr: number }[]>();
  for (const p of pool) {
    if (ageOf(p, state.meta.season) > 31) continue;
    const list = byRole.get(p.role) ?? [];
    list.push({ p, ovr: playerOvr(p) });
    byRole.set(p.role, list);
  }
  for (const list of byRole.values()) list.sort((a, b) => b.ovr - a.ovr);
  const countryOf = (teamId: number) => LEAGUE_BY_ID[state.teams[teamId].leagueId]?.country;

  for (const team of rng.shuffle(state.teams)) {
    if (!rng.chance(activity)) continue;
    const squad = squadOf(state, team.id);
    const { role, target } = weakestRole(squad);
    // Realistic targets: a bit better than the weakest starter, not superstars.
    const list = byRole.get(role) ?? [];
    let lo = 0;
    while (lo < list.length && list[lo].ovr > target + 7) lo++;
    let hi = lo;
    while (hi < list.length && list[hi].ovr >= target) hi++;
    const window = list
      .slice(lo, hi)
      .filter(({ p }) => p.teamId !== team.id && !protectedIds.has(p.id))
      // Players rarely accept a big step down in prestige.
      .filter(({ p }) => state.teams[p.teamId!].reputation - team.reputation <= 30);
    if (window.length === 0) continue;
    const country = countryOf(team.id);
    // Within the role, the club looks above all for the position it is shortest of.
    const wanted = neededPosition(squad, role);
    const posWeight = (p: Player) => (p.position === wanted ? 3 : p.altPositions?.includes(wanted) ? 2 : 1);
    const sample = rng
      .shuffle(window)
      .slice(0, 30)
      .map(({ p, ovr }) => ({
        p,
        ovr,
        w: (countryOf(p.teamId!) === country ? 3 : 1) * (p.teamId === team.id ? 0 : 1) * (p.transferListed ? MARKET.listedInterest : 1) * posWeight(p),
      }));
    // The player he replaces goes on the transfer list: his wages count as freed.
    const replaced = squad.filter((p) => p.role === role && !p.loan).sort((a, b) => playerOvr(a) - playerOvr(b))[0];
    const freed = replaced ? replaced.contract.salary : 0;
    const affordable = sample
      .map((c) => ({ ...c, fee: roundMoney(askingPrice(state, c.p) * rng.float(0.82, 1)) }))
      .filter((c) => canAfford(state, team.id, c.fee, joiningSalary(state, c.p, team.id), freed, slack).ok && canLetGo(state, c.p).ok);
    if (affordable.length === 0) continue;
    const pick = rng.weighted(affordable, (c) => c.w * (1 + c.ovr - target));
    const seller = pick.p.teamId;
    transferPlayer(state, pick.p, team.id, pick.fee, joiningSalary(state, pick.p, team.id));
    replenishSquad(state, seller);
    moved.add(pick.p.id);
    if (replaced) replaced.transferListed = true;
    report.cpuDeals++;
  }
  return report;
}

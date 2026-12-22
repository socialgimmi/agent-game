/**
 * CPU clubs on the market. On every market day (a round played while a window
 * is open, or a day of the summer market) each club may:
 *  - look for a player for its weakest role, among CPU clubs (deal done at
 *    once) and the user's club (an offer arrives in the user's inbox);
 *  - propose one of its surplus players to the user.
 * CPU clubs also put surplus players on the transfer list.
 */

import { GENERATION, MARKET, TRANSFERS } from '../config';
import { clubPayroll } from '../finance/finance';
import { squadOf } from '../league/game';
import { ageOf, playerOvr, roundMoney } from '../ratings';
import type { Rng } from '../rng';
import { ROLES, type GameState, type Player, type Position, type Role } from '../types';
import { positionRating } from '../ai/lineup';
import { FORMATIONS } from '../formations';
import { neededPosition, positionFit } from '../positions';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { addOffer, askingPrice, buyerMax, expireOffers, loanFee } from './negotiation';
import { canAfford, canLetGo, joiningSalary, transferPlayer } from './transfers';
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

/**
 * The weakest slot of a team's formation: the position whose starter rates
 * lowest there (an empty slot counts as 0). Proposals to the user target it.
 */
export function weakestSlot(state: GameState, teamId: number): { pos: Position; target: number } {
  const team = state.teams[teamId];
  const slots = FORMATIONS[team.tactics.formation];
  let best: { pos: Position; rating: number } | null = null;
  slots.forEach((s, i) => {
    if (s.pos === 'GK') return;
    const id = team.tactics.lineup[i];
    const p = id === null || id === undefined ? undefined : state.players[id];
    const rating = p && p.teamId === teamId ? positionRating(p, s.pos) : 0;
    if (!best || rating < best.rating) best = { pos: s.pos, rating };
  });
  const b = best as { pos: Position; rating: number } | null;
  return { pos: b?.pos ?? 'CM', target: Math.round((b?.rating ?? 0) + TRANSFERS.cpuUpgradeMargin) };
}

/** Puts CPU surplus players on the transfer list (and takes back key players). */
export function cpuListPlayers(state: GameState): void {
  for (const t of state.teams) {
    if (t.id === state.meta.userTeamId) continue;
    const ranked = squadOf(state, t.id).sort((a, b) => playerOvr(b) - playerOvr(a));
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
  offersToUser: number;
  proposals: number;
}

/** One market day. Does nothing when the window is closed. */
export function cpuMarketDay(state: GameState, rng: Rng): MarketDayReport {
  const report: MarketDayReport = { cpuDeals: 0, offersToUser: 0, proposals: 0 };
  expireOffers(state);
  if (!isWindowOpen(state)) return report;
  cpuListPlayers(state);
  const userId = state.meta.userTeamId;
  // In the off-season squads may exceed the limit for a while (trimmed later).
  const slack = state.meta.phase === 'offseason' ? 2 : 0;
  const activity = state.meta.phase === 'offseason' ? MARKET.cpuActivityOffseason : MARKET.cpuActivitySeason;
  const moved = new Set(state.transfers.filter((t) => t.season === state.meta.season).map((t) => t.playerId));
  const pending = new Set(
    state.offers.filter((o) => o.status === 'pending' || o.status === 'countered').map((o) => `${o.buyerId}:${o.playerId}`),
  );
  // CPU clubs do not sell their best players to each other (protects weak teams).
  const protectedIds = new Set<number>();
  for (const t of state.teams) {
    if (t.id === userId) continue;
    for (const p of squadOf(state, t.id).sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, MARKET.cpuProtectedTop)) protectedIds.add(p.id);
  }
  const pool = Object.values(state.players).filter(
    (p) => !p.retired && p.teamId !== null && p.squad === 'senior' && !p.loan && !moved.has(p.id),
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

  for (const team of rng.shuffle(state.teams.filter((t) => t.id !== userId))) {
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
      .filter(({ p }) => p.teamId !== team.id && (p.teamId === userId || !protectedIds.has(p.id)) && !pending.has(`${team.id}:${p.id}`))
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
      .map((c) => ({ ...c, fee: c.p.teamId === userId ? roundMoney(c.p.value * rng.float(MARKET.offerFeeMin, MARKET.offerFeeMax)) : roundMoney(askingPrice(state, c.p) * rng.float(0.82, 1)) }))
      .filter((c) => canAfford(state, team.id, c.fee, joiningSalary(state, c.p, team.id), freed, slack).ok && canLetGo(state, c.p).ok);
    if (affordable.length === 0) continue;
    const pick = rng.weighted(affordable, (c) => c.w * (1 + c.ovr - target));
    if (pick.p.teamId === userId) {
      const fee = pick.p.transferListed ? roundMoney(pick.fee * 0.95) : pick.fee;
      addOffer(state, {
        kind: 'transfer',
        playerId: pick.p.id,
        buyerId: team.id,
        sellerId: userId,
        fee,
        salary: joiningSalary(state, pick.p, team.id),
        status: 'pending',
        reserve: Math.max(fee, buyerMax(state, team.id, pick.p, rng)),
        patience: rng.int(1, 3),
      });
      pending.add(`${team.id}:${pick.p.id}`);
      report.offersToUser++;
    } else {
      const seller = pick.p.teamId;
      transferPlayer(state, pick.p, team.id, pick.fee, joiningSalary(state, pick.p, team.id));
      replenishSquad(state, seller);
      moved.add(pick.p.id);
      if (replaced) replaced.transferListed = true;
      report.cpuDeals++;
    }
  }

  // Opportunistic bid: a club with money tries to lure one of the user's good players.
  if (rng.chance(MARKET.opportunisticBidChance)) {
    const targets = squadOf(state, userId)
      .filter((p) => !p.loan && ageOf(p, state.meta.season) <= 30)
      .sort((a, b) => playerOvr(b) - playerOvr(a))
      .slice(0, 15);
    const p = targets.length ? rng.pick(targets) : null;
    if (p) {
      const fee = roundMoney(p.value * rng.float(MARKET.offerFeeMin, MARKET.offerFeeMax));
      const buyers = state.teams.filter((t) => {
        if (t.id === userId || pending.has(`${t.id}:${p.id}`)) return false;
        const squad = squadOf(state, t.id);
        const starters = squad.filter((x) => x.role === p.role).map(playerOvr).sort((a, b) => b - a);
        const weakest = starters[Math.min(starters.length, GENERATION.startersPerRole[p.role]) - 1] ?? 0;
        return playerOvr(p) > weakest && canAfford(state, t.id, fee, joiningSalary(state, p, t.id), 0, slack).ok;
      });
      if (buyers.length > 0) {
        const buyer = rng.pick(buyers);
        addOffer(state, { kind: 'transfer', playerId: p.id, buyerId: buyer.id, sellerId: userId, fee, salary: joiningSalary(state, p, buyer.id), status: 'pending', reserve: Math.max(fee, buyerMax(state, buyer.id, p, rng)), patience: rng.int(1, 3) });
        pending.add(`${buyer.id}:${p.id}`);
        report.offersToUser++;
      }
    }
  }

  // Listed user players attract extra offers even without a precise need.
  for (const p of squadOf(state, userId).filter((x) => x.transferListed && !x.loan)) {
    if (!rng.chance(0.35)) continue;
    const buyers = state.teams.filter(
      (t) => t.id !== userId && !pending.has(`${t.id}:${p.id}`) && canAfford(state, t.id, p.value, joiningSalary(state, p, t.id), 0, slack).ok,
    );
    if (buyers.length === 0) continue;
    const buyer = rng.pick(buyers);
    const loan = rng.chance(0.2) && ageOf(p, state.meta.season) <= 23;
    const fee = loan ? loanFee(p) : roundMoney(p.value * rng.float(0.8, 1.05));
    addOffer(state, {
      kind: loan ? 'loan' : 'transfer',
      playerId: p.id,
      buyerId: buyer.id,
      sellerId: userId,
      fee,
      salary: joiningSalary(state, p, buyer.id),
      status: 'pending',
      reserve: loan ? fee : Math.max(fee, buyerMax(state, buyer.id, p, rng)),
      patience: rng.int(1, 3),
    });
    report.offersToUser++;
  }

  // A CPU club proposes one of its players to the user.
  if (rng.chance(MARKET.proposalChance)) {
    // A player for the weakest position of the user's formation (or one who can play there).
    const need = weakestSlot(state, userId);
    const offers = pool.filter(
      (p) =>
        p.teamId !== userId &&
        p.transferListed &&
        !pending.has(`${userId}:${p.id}`) &&
        (positionFit(p, need.pos) >= 0.9 || rng.chance(0.3)) &&
        positionRating(p, need.pos) >= need.target - 6,
    );
    if (offers.length > 0) {
      const p = rng.pick(offers.sort((a, b) => positionRating(b, need.pos) - positionRating(a, need.pos)).slice(0, 6));
      addOffer(state, {
        kind: 'transfer',
        playerId: p.id,
        buyerId: userId,
        sellerId: p.teamId!,
        fee: roundMoney(askingPrice(state, p) * MARKET.proposalDiscount),
        salary: joiningSalary(state, p, userId),
        status: 'pending',
        proposal: true,
      });
      report.proposals++;
    }
  }
  if (report.offersToUser + report.proposals > 0) {
    state.news.push({
      season: state.meta.season,
      kind: 'offer',
      text: `Mercato: ${report.offersToUser} nuove offerte per i tuoi giocatori, ${report.proposals} proposte di acquisto`,
      teamIds: [userId],
    });
  }
  return report;
}

import { LINEUP } from '../config';
import { FORMATIONS, FORMATION_IDS } from '../formations';
import { positionFit } from '../positions';
import { computeOvr } from '../ratings';
import type { FormationId, Player, Position, Tactics } from '../types';

export function isAvailable(p: Player): boolean {
  return !p.retired && p.injury === null && p.suspension === 0 && !p.intlAway;
}

/** Rating multiplier from physical condition (1 at full fitness). */
export function fitnessFactor(fitness: number): number {
  return 1 - (LINEUP.fitnessImpact * (100 - Math.max(0, Math.min(100, fitness)))) / 100;
}

/**
 * Rating of a player in a slot of the given position, without fitness: the
 * OVR his attributes give in that position, times his fit for it (1 in his
 * natural position, a little less in a learned one, more out of position).
 */
export function positionRating(p: Player, pos: Position): number {
  return computeOvr(p.attrs, pos) * positionFit(p, pos);
}

/** Rating of a player in a slot of the given position, including fitness. */
export function slotRating(p: Player, pos: Position): number {
  return positionRating(p, pos) * fitnessFactor(p.fitness);
}

/** Weight of the place promised in his contract (not when he is on loan elsewhere) and by his coach. */
function promisedFactor(p: Player): number {
  return (p.contract.role && !p.loan ? 1 + LINEUP.promisedRole[p.contract.role] : 1) * (p.favoured ? 1 + LINEUP.favoured : 1);
}

export interface LineupChoice {
  formation: FormationId;
  lineup: (number | null)[];
  /** Sum of the starters' slot ratings: higher is better. */
  score: number;
}

/**
 * Ratings of the available players in each position, and their order by
 * position. Computed once per lineup choice, and only for the positions used:
 * this runs thousands of times a week.
 */
class RatingTable {
  readonly players: Player[];
  private readonly factors: number[];
  private readonly ratings = new Map<Position, number[]>();
  private readonly orders = new Map<Position, number[]>();

  constructor(squad: Player[], previous?: ReadonlySet<number>) {
    this.players = squad.filter(isAvailable);
    this.factors = this.players.map((p) => (previous?.has(p.id) ? 1 + LINEUP.continuityBonus : 1) * promisedFactor(p));
  }

  /** Rating of each player (same order as `players`). */
  at(pos: Position): number[] {
    let r = this.ratings.get(pos);
    if (!r) this.ratings.set(pos, (r = this.players.map((p, i) => slotRating(p, pos) * this.factors[i])));
    return r;
  }

  /** Indexes of the players, best first. */
  order(pos: Position): number[] {
    let o = this.orders.get(pos);
    if (!o) {
      const r = this.at(pos);
      o = r.map((_, i) => i).sort((x, y) => r[y] - r[x] || this.players[x].id - this.players[y].id);
      this.orders.set(pos, o);
    }
    return o;
  }
}

/**
 * Fills the formation slots greedily: repeatedly takes the best remaining
 * (slot, player) pair. Good enough and fast; goalkeepers win the POR slot
 * because of the role-fit penalty on everyone else.
 */
export function pickLineup(formation: FormationId, squad: Player[], previous?: ReadonlySet<number>, table = new RatingTable(squad, previous)): LineupChoice {
  const slots = FORMATIONS[formation];
  const { players } = table;
  const orders = slots.map((s) => table.order(s.pos));
  const ratings = slots.map((s) => table.at(s.pos));
  const lineup: (number | null)[] = slots.map(() => null);
  const cursor = slots.map(() => 0);
  const used = new Uint8Array(players.length);
  let score = 0;
  for (let filled = 0; filled < slots.length; filled++) {
    let bestSlot = -1;
    let best = -1;
    let bestR = -Infinity;
    for (let slot = 0; slot < slots.length; slot++) {
      if (lineup[slot] !== null) continue;
      const order = orders[slot];
      let c = cursor[slot];
      while (c < order.length && used[order[c]]) c++;
      cursor[slot] = c;
      if (c >= order.length) continue;
      const cand = order[c];
      const r = ratings[slot][cand];
      if (r > bestR || (r === bestR && players[cand].id < players[best].id)) {
        bestR = r;
        bestSlot = slot;
        best = cand;
      }
    }
    if (bestSlot < 0) break;
    lineup[bestSlot] = players[best].id;
    used[best] = 1;
    score += bestR;
  }
  return { formation, lineup, score };
}

/** Bench: a backup goalkeeper first, then the best remaining players. */
export function pickBench(squad: Player[], lineup: (number | null)[]): number[] {
  const starters = new Set(lineup.filter((id): id is number => id !== null));
  const rest = squad
    .filter((p) => isAvailable(p) && !starters.has(p.id))
    .map((p) => ({ p, r: slotRating(p, p.position) * promisedFactor(p) }))
    .sort((a, b) => b.r - a.r || a.p.id - b.p.id)
    .map((x) => x.p);
  const bench: Player[] = [];
  const gk = rest.find((p) => p.role === 'POR');
  if (gk) bench.push(gk);
  for (const p of rest) {
    if (bench.length >= LINEUP.benchSize) break;
    if (p !== gk) bench.push(p);
  }
  return bench.map((p) => p.id);
}

/** Deterministic 0-1 preference of a club for a formation. */
function clubTaste(teamId: number, formation: FormationId): number {
  let h = (teamId + 1) * 2654435761;
  for (let i = 0; i < formation.length; i++) h = Math.imul(h ^ formation.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** Best formation and lineup for a squad (used by CPU teams). */
export function bestLineup(
  squad: Player[],
  formations: readonly FormationId[] = FORMATION_IDS,
  previous?: ReadonlySet<number>,
  /** Value of a formation given its lineup score (default: score plus the club's taste). */
  valueOf?: (formation: FormationId, score: number) => number,
): LineupChoice {
  let best: LineupChoice | null = null;
  let bestValue = -Infinity;
  const table = new RatingTable(squad, previous);
  const teamId = squad[0]?.teamId ?? 0;
  for (const f of formations) {
    const choice = pickLineup(f, squad, previous, table);
    // Each club has a stable taste among formations of (nearly) equal value,
    // e.g. 4-2-3-1 rather than 4-5-1: a small bonus, well below one player's rating.
    const value = valueOf ? valueOf(f, choice.score) : choice.score + LINEUP.formationTaste * clubTaste(teamId, f);
    if (value > bestValue) {
      best = choice;
      bestValue = value;
    }
  }
  return best!;
}

/**
 * Full automatic tactics; keeps the given formation unless `chooseFormation`.
 * `previousLineup` (last starting XI) gives regulars a small continuity bonus.
 */
export function autoTactics(
  squad: Player[],
  formation: FormationId,
  chooseFormation: boolean,
  previousLineup?: readonly (number | null)[],
): Tactics {
  const previous = previousLineup ? new Set(previousLineup.filter((id): id is number => id !== null)) : undefined;
  const choice = chooseFormation ? bestLineup(squad, FORMATION_IDS, previous) : pickLineup(formation, squad, previous);
  return {
    formation: choice.formation,
    lineup: choice.lineup,
    bench: pickBench(squad, choice.lineup),
    autoLineup: true,
  };
}

/**
 * Makes a manual lineup playable: unavailable or missing starters are replaced
 * by the best available player for that slot, and the bench is cleaned.
 */
export function repairTactics(tactics: Tactics, squad: Player[]): Tactics {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const slots = FORMATIONS[tactics.formation];
  const lineup = slots.map((_, i) => {
    const id = tactics.lineup[i] ?? null;
    const p = id === null ? undefined : byId.get(id);
    return p && isAvailable(p) ? p.id : null;
  });
  const used = new Set(lineup.filter((id): id is number => id !== null));
  slots.forEach((s, i) => {
    if (lineup[i] !== null) return;
    const candidates = squad.filter((p) => isAvailable(p) && !used.has(p.id));
    if (candidates.length === 0) return;
    const best = candidates.reduce((a, b) => (slotRating(b, s.pos) > slotRating(a, s.pos) ? b : a));
    lineup[i] = best.id;
    used.add(best.id);
  });
  let bench = tactics.bench.filter((id) => {
    const p = byId.get(id);
    return p !== undefined && isAvailable(p) && !used.has(id);
  });
  bench = [...new Set(bench)].slice(0, LINEUP.benchSize);
  if (bench.length < LINEUP.benchSize) {
    const extra = pickBench(squad, [...lineup, ...bench]).filter((id) => !bench.includes(id));
    bench = [...bench, ...extra].slice(0, LINEUP.benchSize);
  }
  return { ...tactics, lineup, bench };
}

import { LINEUP } from '../config';
import { FORMATIONS, FORMATION_IDS } from '../formations';
import { positionFit } from '../positions';
import { computeOvr } from '../ratings';
import { POSITIONS, type FormationId, type Player, type Position, type Tactics } from '../types';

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

export interface LineupChoice {
  formation: FormationId;
  lineup: (number | null)[];
  /** Sum of the starters' slot ratings: higher is better. */
  score: number;
}

/**
 * Fills the formation slots greedily: repeatedly takes the best remaining
 * (slot, player) pair. Good enough and fast; goalkeepers win the POR slot
 * because of the role-fit penalty on everyone else.
 */
/** Ratings of each available player in each position, and players sorted by position (computed once per lineup choice). */
interface RatingCache {
  get(id: number): Record<Position, number> | undefined;
  byPos?: Record<Position, Player[]>;
}

function ratingsFor(available: Player[], previous?: ReadonlySet<number>): RatingCache {
  const cache = new Map<number, Record<Position, number>>() as Map<number, Record<Position, number>> & {
    byPos?: Record<Position, Player[]>;
  };
  for (const p of available) {
    const bonus = previous?.has(p.id) ? 1 + LINEUP.continuityBonus : 1;
    const r = {} as Record<Position, number>;
    for (const pos of POSITIONS) r[pos] = slotRating(p, pos) * bonus;
    cache.set(p.id, r);
  }
  return cache;
}

export function pickLineup(formation: FormationId, squad: Player[], previous?: ReadonlySet<number>, cache?: RatingCache): LineupChoice {
  const slots = FORMATIONS[formation];
  const available = squad.filter(isAvailable);
  const ratings = cache ?? ratingsFor(available, previous);
  // Players sorted by rating for each position (equivalent to sorting all
  // (slot, player) pairs, but much cheaper): then repeatedly fill the slot
  // whose best unused candidate is the strongest.
  let byPos = ratings.byPos;
  if (!byPos) {
    byPos = {} as Record<Position, Player[]>;
    for (const pos of POSITIONS) {
      byPos[pos] = [...available].sort((x, y) => ratings.get(y.id)![pos] - ratings.get(x.id)![pos] || x.id - y.id);
    }
    ratings.byPos = byPos;
  }
  const lists = byPos;
  const lineup: (number | null)[] = slots.map(() => null);
  const used = new Set<number>();
  const cursor = slots.map(() => 0);
  let score = 0;
  for (let filled = 0; filled < slots.length; filled++) {
    let bestSlot = -1;
    let bestPlayer: Player | null = null;
    let bestR = -Infinity;
    slots.forEach((s, slot) => {
      if (lineup[slot] !== null) return;
      const list = lists[s.pos];
      while (cursor[slot] < list.length && used.has(list[cursor[slot]].id)) cursor[slot]++;
      const cand = list[cursor[slot]];
      if (!cand) return;
      const r = ratings.get(cand.id)![s.pos];
      if (r > bestR || (r === bestR && bestPlayer !== null && cand.id < bestPlayer.id)) {
        bestR = r;
        bestSlot = slot;
        bestPlayer = cand;
      }
    });
    if (bestSlot < 0 || !bestPlayer) break;
    lineup[bestSlot] = (bestPlayer as Player).id;
    used.add((bestPlayer as Player).id);
    score += bestR;
  }
  return { formation, lineup, score };
}

/** Bench: a backup goalkeeper first, then the best remaining players. */
export function pickBench(squad: Player[], lineup: (number | null)[]): number[] {
  const starters = new Set(lineup.filter((id): id is number => id !== null));
  const rest = squad
    .filter((p) => isAvailable(p) && !starters.has(p.id))
    .sort((a, b) => slotRating(b, b.position) - slotRating(a, a.position) || a.id - b.id);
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
  const cache = ratingsFor(squad.filter(isAvailable), previous);
  const teamId = squad[0]?.teamId ?? 0;
  for (const f of formations) {
    const choice = pickLineup(f, squad, previous, cache);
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

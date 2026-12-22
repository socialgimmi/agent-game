/**
 * Minute-by-minute probabilistic match simulation.
 *
 * Every minute:
 *  1. team strengths (attack / midfield / defense / goalkeeper) are computed
 *     from the players on the pitch, their slot roles and their energy;
 *  2. possession is split according to midfield strength (+ home bonus);
 *  3. each team may create a chance, with a probability that depends on its
 *     possession, its attack vs the opponent's defense, home advantage and
 *     the score (trailing teams push);
 *  4. a chance becomes a shot (or a penalty / own goal) whose outcome - goal,
 *     saved, wide, blocked - depends on the shooter and the goalkeeper;
 *  5. cards, injuries and substitutions may happen; players get tired.
 *
 * The function is pure: it does not modify the players it receives. Applying
 * the result (stats, injuries, bans, fitness) is done by the league module.
 */

import { fitnessFactor } from '../ai/lineup';
import { INJURIES, MATCH, UNIT_WEIGHTS } from '../config';
import { positionFit } from '../positions';
import { FORMATIONS, FORMATION_STYLE } from '../formations';
import { assistSkill, computeOvr, goalkeeping, penaltySkill, shotSkill } from '../ratings';
import type { Rng } from '../rng';
import type {
  FormationId,
  MatchEvent,
  MatchResult,
  Player,
  PlayerMatchLine,
  Position,
  Role,
  TeamMatchStats,
} from '../types';

export interface MatchSideInput {
  teamId: number;
  formation: FormationId;
  /** One entry per formation slot (null = empty slot, team plays short). */
  lineup: (Player | null)[];
  bench: Player[];
  /** Multiplier on in-match injury risk (training centre), default 1. */
  injuryFactor?: number;
  /** Multipliers on the team units (formation familiarity, training focus, coach), default 1. */
  boost?: UnitBoost;
  /** Multiplier on cards (coach discipline), default 1. */
  cardFactor?: number;
}

export interface UnitBoost {
  attack: number;
  midfield: number;
  defense: number;
}

export interface MatchContext {
  fixtureId: number;
  competitionId: string;
  season: number;
  round: number;
  /** True for neutral venues (no home advantage), e.g. future cup finals. */
  neutral?: boolean;
}

export interface OnPitch {
  p: Player;
  role: Role;
  /** Position of the slot he plays in (his rating and fit depend on it). */
  pos: Position;
  energy: number;
  yellow: boolean;
  line: PlayerMatchLine;
}

export interface Units {
  attack: number;
  midfield: number;
  defense: number;
  keeper: number;
}

interface Side {
  teamId: number;
  injuryFactor: number;
  cardFactor: number;
  boost?: UnitBoost;
  formation: FormationId;
  isHome: boolean;
  onPitch: OnPitch[];
  bench: Player[];
  subsUsed: number;
  plannedSubs: number[];
  lines: PlayerMatchLine[];
  stats: TeamMatchStats;
  units: Units;
}

/**
 * Normalisation per formation: unit weight totals of its 10 outfield slots.
 * Dividing by the full formation (not by who is on the pitch) means a team
 * reduced to ten men really is weaker.
 */
const NORM = Object.fromEntries(
  (Object.keys(FORMATIONS) as FormationId[]).map((f) => {
    const n = { attack: 0, midfield: 0, defense: 0 };
    for (const s of FORMATIONS[f]) {
      if (s.role === 'POR') continue;
      n.attack += UNIT_WEIGHTS[s.role].attack;
      n.midfield += UNIT_WEIGHTS[s.role].midfield;
      n.defense += UNIT_WEIGHTS[s.role].defense;
    }
    return [f, n];
  }),
) as Record<FormationId, { attack: number; midfield: number; defense: number }>;

export function keeperSkill(p: Player): number {
  return goalkeeping(p.attrs);
}

function effectiveFactor(o: OnPitch): number {
  return positionFit(o.p, o.pos) * fitnessFactor(o.energy);
}

export function computeUnits(onPitch: OnPitch[], formation: FormationId, boost?: UnitBoost): Units {
  let attack = 0;
  let midfield = 0;
  let defense = 0;
  let keeper = 0;
  for (const o of onPitch) {
    const f = effectiveFactor(o);
    if (o.role === 'POR') {
      keeper = keeperSkill(o.p) * f;
      continue;
    }
    // Every unit uses the player's rating in his slot's position, so all units
    // are on the same OVR-like scale whatever the formation.
    const rating = computeOvr(o.p.attrs, o.pos) * f;
    const w = UNIT_WEIGHTS[o.role];
    attack += w.attack * rating;
    midfield += w.midfield * rating;
    defense += w.defense * rating;
  }
  // No goalkeeper at all (should not happen): a very poor stand-in value.
  if (keeper === 0) keeper = 20;
  const norm = NORM[formation];
  const style = FORMATION_STYLE[formation];
  return {
    attack: (attack / norm.attack) * style.attack * (boost?.attack ?? 1),
    midfield: (midfield / norm.midfield) * style.midfield * (boost?.midfield ?? 1),
    defense: (defense / norm.defense) * style.defense * (boost?.defense ?? 1),
    keeper,
  };
}

export function newLine(p: Player, teamId: number, role: Role, started: boolean, pos?: Position): PlayerMatchLine {
  return {
    playerId: p.id,
    teamId,
    role,
    ...(pos ? { pos } : {}),
    started,
    minutes: 0,
    goals: 0,
    assists: 0,
    shots: 0,
    saves: 0,
    goalsConceded: 0,
    yellow: 0,
    red: 0,
    rating: 6,
  };
}

function emptyStats(): TeamMatchStats {
  return { goals: 0, shots: 0, shotsOnTarget: 0, possession: 50, yellowCards: 0, redCards: 0 };
}

function buildSide(input: MatchSideInput, isHome: boolean, rng: Rng): Side {
  const slots = FORMATIONS[input.formation];
  const onPitch: OnPitch[] = [];
  const lines: PlayerMatchLine[] = [];
  input.lineup.forEach((p, i) => {
    if (!p) return;
    const line = newLine(p, input.teamId, slots[i].role, true, slots[i].pos);
    lines.push(line);
    onPitch.push({ p, role: slots[i].role, pos: slots[i].pos, energy: p.fitness, yellow: false, line });
  });
  const nPlanned = rng.int(MATCH.plannedSubs[0], MATCH.plannedSubs[1]);
  const plannedSubs = Array.from({ length: nPlanned }, () => rng.int(MATCH.subMinuteRange[0], MATCH.subMinuteRange[1])).sort(
    (a, b) => a - b,
  );
  const side: Side = {
    teamId: input.teamId,
    injuryFactor: input.injuryFactor ?? 1,
    cardFactor: input.cardFactor ?? 1,
    boost: input.boost,
    formation: input.formation,
    isHome,
    onPitch,
    bench: [...input.bench],
    subsUsed: 0,
    plannedSubs,
    lines,
    stats: emptyStats(),
    units: { attack: 0, midfield: 0, defense: 0, keeper: 0 },
  };
  side.units = computeUnits(onPitch, input.formation, input.boost);
  return side;
}

export function pickInjury(rng: Rng): { type: string; matchesRemaining: number } {
  const inj = rng.weighted(INJURIES, (i) => i.weight);
  return { type: inj.type, matchesRemaining: rng.int(inj.min, inj.max) };
}

export function simulateMatch(
  homeInput: MatchSideInput,
  awayInput: MatchSideInput,
  rng: Rng,
  ctx: MatchContext,
): MatchResult {
  const home = buildSide(homeInput, true, rng);
  const away = buildSide(awayInput, false, rng);
  const events: MatchEvent[] = [];
  const score: [number, number] = [0, 0];
  let possessionHome = 0;
  let minutesPlayed = 0;
  const homeAdv = ctx.neutral ? 1 : MATCH.homeAdvantage;
  const midBonus = ctx.neutral ? 0 : MATCH.homeMidfieldBonus;

  let curMinute = 0;
  let curAdded: number | undefined;

  const push = (e: Omit<MatchEvent, 'minute' | 'added'>) => {
    const ev: MatchEvent = { minute: curMinute, ...e };
    if (curAdded) ev.added = curAdded;
    events.push(ev);
  };

  const scoreGoal = (side: Side, other: Side) => {
    side.stats.goals++;
    score[side.isHome ? 0 : 1]++;
    for (const o of other.onPitch) o.line.goalsConceded++;
  };

  /** Best bench player for a slot position, removing him from the bench. */
  const takeFromBench = (side: Side, pos: Position): Player | null => {
    if (side.bench.length === 0 || side.subsUsed >= MATCH.maxSubs) return null;
    let best = 0;
    let bestR = -1;
    side.bench.forEach((p, i) => {
      const r = computeOvr(p.attrs, pos) * positionFit(p, pos) * fitnessFactor(p.fitness);
      if (r > bestR) {
        bestR = r;
        best = i;
      }
    });
    return side.bench.splice(best, 1)[0];
  };

  const substitute = (side: Side, out: OnPitch, incoming: Player) => {
    const idx = side.onPitch.indexOf(out);
    const line = newLine(incoming, side.teamId, out.role, false, out.pos);
    side.lines.push(line);
    side.onPitch[idx] = { p: incoming, role: out.role, pos: out.pos, energy: incoming.fitness, yellow: false, line };
    side.subsUsed++;
    push({ type: 'sub', teamId: side.teamId, playerId: out.p.id, otherPlayerId: incoming.id });
  };

  const removePlayer = (side: Side, o: OnPitch) => {
    side.onPitch.splice(side.onPitch.indexOf(o), 1);
    // If the goalkeeper leaves, someone must go in goal.
    if (o.role === 'POR') {
      const gk = side.bench.find((p) => p.role === 'POR');
      if (gk && side.subsUsed < MATCH.maxSubs && side.onPitch.length > 0) {
        // Sacrifice the most tired outfield player for the reserve goalkeeper.
        const outfield = side.onPitch.filter((x) => x.role !== 'POR');
        const victim = outfield.reduce((a, b) => (b.energy < a.energy ? b : a));
        side.bench.splice(side.bench.indexOf(gk), 1);
        const idx = side.onPitch.indexOf(victim);
        const line = newLine(gk, side.teamId, 'POR', false, 'GK');
        side.lines.push(line);
        side.onPitch[idx] = { p: gk, role: 'POR', pos: 'GK', energy: gk.fitness, yellow: false, line };
        side.subsUsed++;
        push({ type: 'sub', teamId: side.teamId, playerId: victim.p.id, otherPlayerId: gk.id });
      } else if (side.onPitch.length > 0) {
        const stand = side.onPitch.reduce((a, b) => (keeperSkill(b.p) > keeperSkill(a.p) ? b : a));
        stand.role = 'POR';
        stand.pos = 'GK';
      }
    }
  };

  const chance = (side: Side, other: Side) => {
    const r = rng.next();
    if (r < MATCH.ownGoalShare) {
      const defenders = other.onPitch.filter((o) => o.role !== 'POR');
      if (defenders.length === 0) return;
      const og = rng.weighted(defenders, (o) => (o.role === 'DIF' ? 3 : 1));
      scoreGoal(side, other);
      push({ type: 'ownGoal', teamId: side.teamId, playerId: og.p.id, score: [...score] });
      return;
    }
    const outfield = side.onPitch.filter((o) => o.role !== 'POR');
    if (outfield.length === 0) return;
    const keeper = other.units.keeper;
    side.stats.shots++;

    if (r < MATCH.ownGoalShare + MATCH.penaltyShare) {
      const taker = outfield.reduce((a, b) => (penaltySkill(b.p.attrs) > penaltySkill(a.p.attrs) ? b : a));
      taker.line.shots++;
      side.stats.shotsOnTarget++;
      const pGoal = Math.min(0.92, MATCH.penaltyConversion + (penaltySkill(taker.p.attrs) - keeper) / 400);
      if (rng.chance(pGoal)) {
        taker.line.goals++;
        scoreGoal(side, other);
        push({ type: 'penaltyGoal', teamId: side.teamId, playerId: taker.p.id, score: [...score] });
      } else {
        const gk = other.onPitch.find((o) => o.role === 'POR');
        if (gk) gk.line.saves++;
        push({ type: 'shotSaved', teamId: side.teamId, playerId: taker.p.id });
      }
      return;
    }

    const shooter = rng.weighted(
      outfield,
      (o) => MATCH.shooterWeight[o.pos] * Math.pow(shotSkill(o.p.attrs) / 60, MATCH.shooterSkillPower),
    );
    shooter.line.shots++;
    const shooting = shotSkill(shooter.p.attrs) * fitnessFactor(shooter.energy);

    if (rng.chance(MATCH.blockedBase)) {
      push({ type: 'shotBlocked', teamId: side.teamId, playerId: shooter.p.id });
      return;
    }
    const pOnTarget = Math.max(
      0.2,
      Math.min(0.7, MATCH.onTargetBase + (shooting - other.units.defense) * MATCH.onTargetPerPoint),
    );
    if (!rng.chance(pOnTarget)) {
      push({ type: 'shotWide', teamId: side.teamId, playerId: shooter.p.id });
      return;
    }
    side.stats.shotsOnTarget++;
    const pGoal = Math.max(0.05, Math.min(0.8, MATCH.goalBase * Math.exp((shooting - keeper) / MATCH.goalScale)));
    if (rng.chance(pGoal)) {
      shooter.line.goals++;
      let assistId: number | undefined;
      const mates = outfield.filter((o) => o !== shooter);
      if (mates.length > 0 && rng.chance(MATCH.assistShare)) {
        const a = rng.weighted(mates, (o) => MATCH.assistWeight[o.pos] * assistSkill(o.p.attrs));
        a.line.assists++;
        assistId = a.p.id;
      }
      scoreGoal(side, other);
      push({ type: 'goal', teamId: side.teamId, playerId: shooter.p.id, otherPlayerId: assistId, score: [...score] });
    } else {
      const gk = other.onPitch.find((o) => o.role === 'POR');
      if (gk) gk.line.saves++;
      push({ type: 'shotSaved', teamId: side.teamId, playerId: shooter.p.id });
    }
  };

  const cards = (side: Side) => {
    if (side.onPitch.length === 0) return;
    const perMinute = 1 / 93;
    if (rng.chance(MATCH.yellowsPerTeam * side.cardFactor * perMinute)) {
      const o = rng.weighted(side.onPitch, (x) => MATCH.cardWeight[x.role]);
      side.stats.yellowCards++;
      o.line.yellow++;
      if (o.yellow) {
        o.line.red++;
        side.stats.redCards++;
        push({ type: 'red', teamId: side.teamId, playerId: o.p.id, secondYellow: true });
        removePlayer(side, o);
      } else {
        o.yellow = true;
        push({ type: 'yellow', teamId: side.teamId, playerId: o.p.id });
      }
    }
    if (side.onPitch.length > 0 && rng.chance(MATCH.redsPerTeam * side.cardFactor * perMinute)) {
      const o = rng.weighted(side.onPitch, (x) => MATCH.cardWeight[x.role]);
      o.line.red++;
      side.stats.redCards++;
      push({ type: 'red', teamId: side.teamId, playerId: o.p.id });
      removePlayer(side, o);
    }
  };

  const injuries = (side: Side) => {
    const n = side.onPitch.length;
    if (n === 0 || !rng.chance((MATCH.injuryPer90 * side.injuryFactor * n) / 90)) return;
    const o = rng.pick(side.onPitch);
    push({ type: 'injury', teamId: side.teamId, playerId: o.p.id, injury: pickInjury(rng) });
    const incoming = takeFromBench(side, o.pos);
    if (incoming) substitute(side, o, incoming);
    else removePlayer(side, o);
  };

  const plannedSubs = (side: Side, minute: number) => {
    while (side.plannedSubs.length > 0 && side.plannedSubs[0] <= minute) {
      side.plannedSubs.shift();
      // Replace the most tired outfield player who started (booked players first).
      const candidates = side.onPitch.filter((o) => o.role !== 'POR');
      if (candidates.length === 0) return;
      const out = candidates.reduce((a, b) => {
        const sa = a.energy - (a.yellow ? 8 : 0);
        const sb = b.energy - (b.yellow ? 8 : 0);
        return sb < sa ? b : a;
      });
      const incoming = takeFromBench(side, out.pos);
      if (!incoming) return;
      substitute(side, out, incoming);
    }
  };

  const playMinute = (secondHalf: boolean) => {
    minutesPlayed++;
    home.units = computeUnits(home.onPitch, home.formation, home.boost);
    away.units = computeUnits(away.onPitch, away.formation, away.boost);

    const pHome = 1 / (1 + Math.exp(-(home.units.midfield + midBonus - away.units.midfield) / MATCH.possessionScale));
    possessionHome += pHome;

    for (const [side, other, pos] of [
      [home, away, pHome],
      [away, home, 1 - pHome],
    ] as const) {
      let rate =
        MATCH.baseShotPerMinute *
        Math.pow(pos / 0.5, MATCH.possessionWeight) *
        (2 / (1 + Math.exp(-(side.units.attack - other.units.defense) / MATCH.chanceScale)));
      rate *= side.isHome ? homeAdv : 1 / homeAdv;
      if (secondHalf) {
        const deficit = other.stats.goals - side.stats.goals;
        if (deficit > 0) rate *= 1 + MATCH.trailingPush * Math.min(deficit, 3);
      }
      if (rng.chance(Math.min(0.6, rate))) chance(side, other);
    }

    for (const side of [home, away]) {
      cards(side);
      injuries(side);
      for (const o of side.onPitch) {
        o.line.minutes++;
        o.energy = Math.max(0, o.energy - MATCH.energyDrainPerMinute * (1.5 - o.p.attrs.stamina / 100));
      }
    }
  };

  for (const half of [1, 2]) {
    const range = half === 1 ? MATCH.addedTimeFirstHalf : MATCH.addedTimeSecondHalf;
    const added = rng.int(range[0], range[1]);
    for (let m = 1; m <= MATCH.halfLength + added; m++) {
      curMinute = (half - 1) * MATCH.halfLength + Math.min(m, MATCH.halfLength);
      curAdded = m > MATCH.halfLength ? m - MATCH.halfLength : undefined;
      if (half === 2 && !curAdded) {
        plannedSubs(home, curMinute);
        plannedSubs(away, curMinute);
      }
      playMinute(half === 2);
    }
  }

  const possession = Math.round((100 * possessionHome) / minutesPlayed);
  home.stats.possession = possession;
  away.stats.possession = 100 - possession;

  const players = [...home.lines, ...away.lines];
  for (const side of [home, away]) {
    const other = side === home ? away : home;
    const diff = side.stats.goals - other.stats.goals;
    for (const line of side.lines) {
      line.minutes = Math.min(90, line.minutes);
      line.rating = rateLine(line, diff, rng);
    }
  }

  return {
    fixtureId: ctx.fixtureId,
    competitionId: ctx.competitionId,
    season: ctx.season,
    round: ctx.round,
    homeId: home.teamId,
    awayId: away.teamId,
    homeGoals: home.stats.goals,
    awayGoals: away.stats.goals,
    events,
    home: home.stats,
    away: away.stats,
    players,
  };
}

/** Match rating 1-10 from the player's contribution and the team result. */
export function rateLine(l: PlayerMatchLine, goalDiff: number, rng: Rng): number {
  let r = 6.2;
  r += l.goals * 1.0 + l.assists * 0.6;
  r += goalDiff > 0 ? 0.4 : goalDiff < 0 ? -0.35 : 0;
  const played = l.minutes >= 60;
  if (l.role === 'POR') {
    r += l.saves * 0.2 - l.goalsConceded * 0.35;
    if (played && l.goalsConceded === 0) r += 0.6;
  } else if (l.role === 'DIF') {
    r -= l.goalsConceded * 0.2;
    if (played && l.goalsConceded === 0) r += 0.4;
  }
  r -= (l.shots - l.goals) * 0.05;
  r -= l.yellow * 0.3 + l.red * 1.5;
  r += rng.normal(0, 0.35);
  return Math.round(Math.max(3, Math.min(10, r)) * 10) / 10;
}

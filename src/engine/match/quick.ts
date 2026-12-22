import { assistSkill, penaltySkill, shotSkill } from '../ratings';
/**
 * Fast match simulation for the leagues the user is not playing in.
 *
 * It uses the same team units and probabilities as simulate.ts, but in closed
 * form: expected shots from possession and attack-vs-defense, expected goals
 * per shot from shooters vs defense and goalkeeper, then Poisson draws. It
 * produces scorers, assists, cards, injuries, substitutions and ratings, but
 * no minute-by-minute commentary. Roughly 20× faster than the full engine.
 */

import { fitnessFactor } from '../ai/lineup';
import { MATCH } from '../config';
import { FORMATIONS } from '../formations';
import type { Rng } from '../rng';
import type { MatchEvent, MatchResult, Player, PlayerMatchLine, Position, Role, TeamMatchStats } from '../types';
import { computeUnits, newLine, pickInjury, rateLine, type MatchContext, type MatchSideInput, type OnPitch } from './simulate';

interface QSide {
  input: MatchSideInput;
  starters: OnPitch[];
  lines: PlayerMatchLine[];
  /** Players who appeared, with minutes. */
  appeared: { p: Player; role: Role; line: PlayerMatchLine }[];
  stats: TeamMatchStats;
}

function build(input: MatchSideInput): QSide {
  const slots = FORMATIONS[input.formation];
  const starters: OnPitch[] = [];
  const lines: PlayerMatchLine[] = [];
  input.lineup.forEach((p, i) => {
    if (!p) return;
    const line = newLine(p, input.teamId, slots[i].role, true, slots[i].pos);
    lines.push(line);
    starters.push({ p, role: slots[i].role, pos: slots[i].pos, energy: p.fitness, yellow: false, line });
  });
  return {
    input,
    starters,
    lines,
    appeared: starters.map((o) => ({ p: o.p, role: o.role, line: o.line })),
    stats: { goals: 0, shots: 0, shotsOnTarget: 0, possession: 50, yellowCards: 0, redCards: 0 },
  };
}

const shooterW = (o: { p: Player; pos: Position }) => MATCH.shooterWeight[o.pos] * Math.pow(shotSkill(o.p.attrs) / 60, MATCH.shooterSkillPower);

export function quickSimulateMatch(homeIn: MatchSideInput, awayIn: MatchSideInput, rng: Rng, ctx: MatchContext): MatchResult {
  const home = build(homeIn);
  const away = build(awayIn);
  const uH = computeUnits(home.starters, homeIn.formation, homeIn.boost);
  const uA = computeUnits(away.starters, awayIn.formation, awayIn.boost);
  const homeAdv = ctx.neutral ? 1 : MATCH.homeAdvantage;
  const midBonus = ctx.neutral ? 0 : MATCH.homeMidfieldBonus;
  const minutes = 90 + (MATCH.addedTimeFirstHalf[0] + MATCH.addedTimeFirstHalf[1] + MATCH.addedTimeSecondHalf[0] + MATCH.addedTimeSecondHalf[1]) / 2;
  const pH = 1 / (1 + Math.exp(-(uH.midfield + midBonus - uA.midfield) / MATCH.possessionScale));
  home.stats.possession = Math.round(100 * pH);
  away.stats.possession = 100 - home.stats.possession;

  const events: MatchEvent[] = [];
  const goalsFor: number[] = [0, 0];

  [home, away].forEach((side, si) => {
    const other = si === 0 ? away : home;
    const u = si === 0 ? uH : uA;
    const uo = si === 0 ? uA : uH;
    const pos = si === 0 ? pH : 1 - pH;
    const rate =
      MATCH.baseShotPerMinute * Math.pow(pos / 0.5, MATCH.possessionWeight) * (2 / (1 + Math.exp(-(u.attack - uo.defense) / MATCH.chanceScale))) * (si === 0 ? homeAdv : 1 / homeAdv);
    const expShots = Math.min(0.6, rate) * minutes;
    const outfield = side.starters.filter((o) => o.role !== 'POR');
    if (outfield.length === 0) return;
    const keeper = uo.keeper;
    // Per-shooter open-play conversion.
    const conv = outfield.map((o) => {
      const shooting = shotSkill(o.p.attrs) * fitnessFactor(o.energy);
      const pOn = Math.max(0.2, Math.min(0.7, MATCH.onTargetBase + (shooting - uo.defense) * MATCH.onTargetPerPoint));
      const pGoal = Math.max(0.05, Math.min(0.8, MATCH.goalBase * Math.exp((shooting - keeper) / MATCH.goalScale)));
      return { o, w: shooterW(o), pOn, pGoal };
    });
    const wsum = conv.reduce((s, c) => s + c.w, 0) || 1;
    const openConv = (1 - MATCH.blockedBase) * conv.reduce((s, c) => s + c.w * c.pOn * c.pGoal, 0) / wsum;
    const onTargetRate = (1 - MATCH.blockedBase) * conv.reduce((s, c) => s + c.w * c.pOn, 0) / wsum;
    const best = outfield.reduce((a, b) => (penaltySkill(b.p.attrs) > penaltySkill(a.p.attrs) ? b : a));
    const penConv = Math.min(0.92, MATCH.penaltyConversion + (penaltySkill(best.p.attrs) - keeper) / 400);
    const openShare = 1 - MATCH.ownGoalShare - MATCH.penaltyShare;
    const lambda = expShots * (MATCH.ownGoalShare + MATCH.penaltyShare * penConv + openShare * openConv);
    const goals = rng.poisson(lambda);
    side.stats.shots = Math.max(goals, rng.poisson(expShots));
    side.stats.shotsOnTarget = Math.min(side.stats.shots, Math.max(goals, rng.poisson(expShots * onTargetRate)));
    side.stats.goals = goals;
    goalsFor[si] = goals;
    for (let g = 0; g < goals; g++) {
      const r = rng.next() * (MATCH.ownGoalShare + MATCH.penaltyShare * penConv + openShare * openConv);
      const minute = rng.int(1, 90);
      if (r < MATCH.ownGoalShare) {
        const defenders = other.starters.filter((o) => o.role !== 'POR');
        const og = defenders.length ? rng.weighted(defenders, (o) => (o.role === 'DIF' ? 3 : 1)) : other.starters[0];
        if (og) events.push({ minute, type: 'ownGoal', teamId: side.input.teamId, playerId: og.p.id });
        continue;
      }
      if (r < MATCH.ownGoalShare + MATCH.penaltyShare * penConv) {
        best.line.goals++;
        best.line.shots++;
        events.push({ minute, type: 'penaltyGoal', teamId: side.input.teamId, playerId: best.p.id });
        continue;
      }
      const scorer = rng.weighted(conv, (c) => c.w * c.pOn * c.pGoal).o;
      scorer.line.goals++;
      scorer.line.shots++;
      let assistId: number | undefined;
      const mates = outfield.filter((o) => o !== scorer);
      if (mates.length && rng.chance(MATCH.assistShare)) {
        const a = rng.weighted(mates, (o) => MATCH.assistWeight[o.pos] * assistSkill(o.p.attrs));
        a.line.assists++;
        assistId = a.p.id;
      }
      events.push({ minute, type: 'goal', teamId: side.input.teamId, playerId: scorer.p.id, otherPlayerId: assistId });
    }
    // Shots without goal, spread over the shooters.
    for (let k = 0; k < side.stats.shots - goals; k++) rng.weighted(conv, (c) => c.w).o.line.shots++;
  });

  // Substitutions: 2-4 planned changes in the second half.
  for (const side of [home, away]) {
    const bench = [...side.input.bench];
    const n = rng.int(MATCH.plannedSubs[0], MATCH.plannedSubs[1]);
    const candidates = rng.shuffle(side.starters.filter((o) => o.role !== 'POR'));
    for (let k = 0; k < n && k < candidates.length; k++) {
      const out = candidates[k];
      let idx = bench.findIndex((p) => p.position === out.pos);
      if (idx < 0) idx = bench.findIndex((p) => p.role === out.role);
      const incoming = idx >= 0 ? bench.splice(idx, 1)[0] : bench.shift();
      if (!incoming) break;
      const minute = rng.int(MATCH.subMinuteRange[0], MATCH.subMinuteRange[1]);
      out.line.minutes = minute;
      const line = newLine(incoming, side.input.teamId, out.role, false, out.pos);
      line.minutes = 90 - minute;
      side.lines.push(line);
      side.appeared.push({ p: incoming, role: out.role, line });
      events.push({ minute, type: 'sub', teamId: side.input.teamId, playerId: out.p.id, otherPlayerId: incoming.id });
    }
    for (const o of side.starters) if (o.line.minutes === 0) o.line.minutes = 90;
  }

  // Cards and injuries.
  for (const side of [home, away]) {
    const pool = side.appeared;
    const booked = new Set<number>();
    for (let k = rng.poisson(MATCH.yellowsPerTeam * (side.input.cardFactor ?? 1)); k > 0; k--) {
      const a = rng.weighted(pool, (x) => MATCH.cardWeight[x.role] * Math.max(1, x.line.minutes));
      side.stats.yellowCards++;
      a.line.yellow++;
      if (booked.has(a.p.id) && a.line.red === 0) {
        a.line.red++;
        side.stats.redCards++;
        events.push({ minute: rng.int(46, 90), type: 'red', teamId: side.input.teamId, playerId: a.p.id, secondYellow: true });
      } else booked.add(a.p.id);
    }
    if (rng.chance(MATCH.redsPerTeam * (side.input.cardFactor ?? 1))) {
      const a = rng.weighted(pool, (x) => MATCH.cardWeight[x.role]);
      if (a.line.red === 0) {
        a.line.red++;
        side.stats.redCards++;
        events.push({ minute: rng.int(1, 90), type: 'red', teamId: side.input.teamId, playerId: a.p.id });
      }
    }
    const injuryFactor = side.input.injuryFactor ?? 1;
    for (const a of pool) {
      if (rng.chance((MATCH.injuryPer90 * injuryFactor * a.line.minutes) / 90)) {
        events.push({ minute: rng.int(1, 90), type: 'injury', teamId: side.input.teamId, playerId: a.p.id, injury: pickInjury(rng) });
      }
    }
  }

  // Goalkeeper saves, goals conceded, ratings.
  [home, away].forEach((side, si) => {
    const against = goalsFor[1 - si];
    const otherStats = si === 0 ? away.stats : home.stats;
    for (const a of side.appeared) {
      a.line.goalsConceded = Math.round((against * a.line.minutes) / 90);
      if (a.role === 'POR') a.line.saves = Math.max(0, otherStats.shotsOnTarget - against);
    }
    for (const line of side.lines) line.rating = rateLine(line, goalsFor[si] - goalsFor[1 - si], rng);
  });

  events.sort((a, b) => a.minute - b.minute);
  const score: [number, number] = [0, 0];
  for (const e of events) {
    if (e.type === 'goal' || e.type === 'penaltyGoal' || e.type === 'ownGoal') {
      score[e.teamId === home.input.teamId ? 0 : 1]++;
      e.score = [...score];
    }
  }

  return {
    fixtureId: ctx.fixtureId,
    competitionId: ctx.competitionId,
    season: ctx.season,
    round: ctx.round,
    homeId: home.input.teamId,
    awayId: away.input.teamId,
    homeGoals: goalsFor[0],
    awayGoals: goalsFor[1],
    events,
    home: home.stats,
    away: away.stats,
    players: [...home.lines, ...away.lines],
  };
}


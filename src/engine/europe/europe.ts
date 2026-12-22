/**
 * European club competitions on the real model (2024/25 onwards).
 *
 *   league phase (36 clubs, 8 matches each, single table)
 *     1-8  → round of 16
 *     9-24 → knockout play-off (two legs) → round of 16
 *     25-36 eliminated
 *   round of 16, quarter-finals, semi-finals: two legs (aggregate, then penalties)
 *   final: one match at a neutral venue
 *
 * Clubs qualify through last season's league position (places per country in
 * config EUROPE.allocation); the holders of the top two trophies play the
 * top competition. European nights are midweek days (x.5) of the shared
 * calendar. Money: participation fee, results, rounds reached, ranking share
 * and gate receipts (see EUROPE.prizes).
 *
 * These functions MUTATE the state they receive.
 */

import { EUROPE } from '../config';
import { attendance, formFactor, ticketDemand } from '../finance/finance';
import { LEAGUES } from '../leagues/leagues';
import { computeStandings } from '../league/standings';
import { Rng } from '../rng';
import type { EuroStage, EuroSummary, Fixture, GameState, PlayoffTie, StandingRow, Team } from '../types';

export interface EuroCompDef {
  id: string;
  name: string;
  short: string;
  /** Accent colour for badges. */
  color: string;
}

/** Names evoke the real competitions without using their trademarks. */
export const EURO_COMPS: readonly EuroCompDef[] = [
  { id: 'ucl', name: 'Coppa dei Campioni', short: 'Campioni', color: '#1d3a8a' },
  { id: 'uel', name: 'Coppa Europa', short: 'Europa', color: '#e66a00' },
  { id: 'uecl', name: 'Coppa Conference', short: 'Conference', color: '#1a9a55' },
];
export const EURO_BY_ID: Record<string, EuroCompDef> = Object.fromEntries(EURO_COMPS.map((c) => [c.id, c]));

export function isEuroComp(competitionId: string): boolean {
  return competitionId in EURO_BY_ID;
}

export const STAGE_LABEL: Record<EuroStage | 'w', string> = {
  lp: 'Fase campionato',
  po: 'Spareggi',
  r16: 'Ottavi',
  qf: 'Quarti',
  sf: 'Semifinali',
  f: 'Finale',
  w: 'Vincitrice',
};

const KO_STAGES: readonly EuroStage[] = ['po', 'r16', 'qf', 'sf', 'f'];
const STAGE_TIES: Record<string, number> = { po: 8, r16: 8, qf: 4, sf: 2, f: 1 };
/** Round number shown in calendars: league phase 1-8, then 9-17. */
const STAGE_FIRST_ROUND: Record<EuroStage, number> = { lp: 1, po: 9, r16: 11, qf: 13, sf: 15, f: 17 };

// ---------------------------------------------------------------------------
// Coefficients and qualification
// ---------------------------------------------------------------------------

/** Club coefficient: European points of the last five seasons (reputation breaks ties). */
export function clubCoefficient(team: Team): number {
  return (team.record ?? []).slice(-5).reduce((s, r) => s + (r.euro?.points ?? 0), 0);
}

function seedOrder(state: GameState, ids: number[]): number[] {
  return [...ids].sort((a, b) => {
    const ta = state.teams[a];
    const tb = state.teams[b];
    return clubCoefficient(tb) - clubCoefficient(ta) || tb.reputation - ta.reputation || a - b;
  });
}

/**
 * Top-flight clubs of a country in qualification order: last season's final
 * table, then clubs that were not in it (promoted) by reputation.
 */
function countryOrder(state: GameState, leagueId: string, season: number): number[] {
  const current = state.teams.filter((t) => t.leagueId === leagueId);
  const inLeague = new Set(current.map((t) => t.id));
  const last = state.history.find((h) => h.season === season - 1 && h.competitionId === leagueId);
  const fromTable = last ? last.table.map((r) => r.teamId).filter((id) => inLeague.has(id)) : [];
  const seen = new Set(fromTable);
  const rest = current
    .filter((t) => !seen.has(t.id))
    .sort((a, b) => b.reputation - a.reputation || a.id - b.id)
    .map((t) => t.id);
  return [...fromTable, ...rest];
}

/** Holders of a European trophy won last season. */
function holder(state: GameState, compId: string, season: number): number | null {
  return state.europe.find((e) => e.season === season - 1 && e.compId === compId)?.winnerId ?? null;
}

/** Participants of each competition in `season`. Competitions that cannot be filled are left out. */
export function qualifyEurope(state: GameState, season: number): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const tops = LEAGUES.filter((l) => l.level === 1 && state.teams.some((t) => t.leagueId === l.id));
  const lists: Record<string, number[]> = { ucl: [], uel: [], uecl: [] };
  for (const league of tops) {
    const order = countryOrder(state, league.id, season);
    let i = 0;
    const country: Record<string, number[]> = {};
    for (const comp of EURO_COMPS) {
      const n = EUROPE.allocation[comp.id][league.country] ?? 0;
      country[comp.id] = order.slice(i, i + n);
      i += n;
    }
    // The national cup winner plays the second competition (if not already in the top one):
    // the places below move down one step, the last one is lost.
    const cupWinner = state.cups?.find((c) => c.season === season - 1 && c.country === league.country)?.winnerId ?? null;
    if (cupWinner !== null && state.teams[cupWinner]?.leagueId === league.id && !country.ucl.includes(cupWinner) && !country.uel.includes(cupWinner) && country.uel.length > 0) {
      const rest = [...country.uel, ...country.uecl].filter((x) => x !== cupWinner);
      const nUel = country.uel.length;
      const nUecl = country.uecl.length;
      country.uel = [cupWinner, ...rest.slice(0, nUel - 1)];
      country.uecl = rest.slice(nUel - 1, nUel - 1 + nUecl);
    }
    for (const comp of EURO_COMPS) lists[comp.id].push(...country[comp.id]);
  }
  // Trophy holders play the top competition: everyone below them moves down one place.
  for (const champ of [holder(state, 'ucl', season), holder(state, 'uel', season)]) {
    if (champ === null || !state.teams[champ] || lists.ucl.includes(champ)) continue;
    if (!tops.some((l) => l.id === state.teams[champ].leagueId)) continue; // relegated holders do not defend
    for (const id of EURO_COMPS.map((c) => c.id)) lists[id] = lists[id].filter((x) => x !== champ);
    lists.ucl.unshift(champ);
    bumpDown(state, lists, 'ucl', 'uel');
    bumpDown(state, lists, 'uel', 'uecl');
    if (lists.uecl.length > EUROPE.teams) lists.uecl = seedOrder(state, lists.uecl).slice(0, EUROPE.teams);
  }
  for (const comp of EURO_COMPS) {
    if (lists[comp.id].length === EUROPE.teams) out.set(comp.id, lists[comp.id]);
  }
  return out;
}

/** Moves the weakest qualifier of an over-full competition to the next one. */
function bumpDown(state: GameState, lists: Record<string, number[]>, from: string, to: string): void {
  if (lists[from].length <= EUROPE.teams) return;
  const weakest = seedOrder(state, lists[from]).at(-1)!;
  lists[from] = lists[from].filter((x) => x !== weakest);
  lists[to].unshift(weakest);
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

/**
 * Eight league-phase rounds for 36 clubs: rounds of a circle-method round
 * robin on a seeded order (strong and weak clubs alternate, so everyone
 * meets a mix of pots), avoiding clubs of the same country.
 */
function leaguePhasePairings(state: GameState, ids: number[], rng: Rng): { round: number; homeId: number; awayId: number }[] {
  const country = (id: number) => LEAGUES.find((l) => l.id === state.teams[id].leagueId)?.country ?? '';
  let best: { round: number; homeId: number; awayId: number }[] = [];
  let bestScore = Infinity;
  const pots = [0, 1, 2, 3].map((k) => seedOrder(state, ids).slice(k * 9, k * 9 + 9));
  for (let attempt = 0; attempt < 120; attempt++) {
    // Interleave the pots (shuffled inside) so each rotation mixes them.
    const shuffled = pots.map((p) => rng.shuffle(p));
    const order: number[] = [];
    for (let i = 0; i < 9; i++) for (const p of shuffled) order.push(p[i]);
    const n = order.length;
    const fixed = order[0];
    const rot = order.slice(1);
    const out: { round: number; homeId: number; awayId: number }[] = [];
    // Use rounds spread over the whole rotation, so the opponents vary in strength.
    const rounds = [0, 4, 8, 13, 17, 21, 26, 30];
    let r = 0;
    for (let k = 0; k < n - 1 && out.length < (n / 2) * rounds.length; k++) {
      if (rounds.includes(k)) {
        const current = [fixed, ...rot];
        for (let i = 0; i < n / 2; i++) {
          const a = current[i];
          const b = current[n - 1 - i];
          const aHome = (i + r) % 2 === 0;
          out.push({ round: r + 1, homeId: aHome ? a : b, awayId: aHome ? b : a });
        }
        r++;
      }
      rot.unshift(rot.pop()!);
    }
    const score = out.filter((p) => country(p.homeId) === country(p.awayId)).length;
    if (score < bestScore) {
      best = out;
      bestScore = score;
      if (score === 0) break;
    }
  }
  return best;
}

/** Creates this season's European competitions and their league-phase fixtures. Returns the next free fixture id. */
export function scheduleEurope(state: GameState, season: number, firstId: number): number {
  let nextId = firstId;
  const qualified = qualifyEurope(state, season);
  for (const comp of EURO_COMPS) {
    const ids = qualified.get(comp.id);
    if (!ids) continue;
    state.competitions.push({ id: comp.id, name: comp.name, type: 'europe', season, teamIds: ids });
    const rng = Rng.fromSeed(`${state.meta.seed}:europe:${season}:${comp.id}`);
    for (const p of leaguePhasePairings(state, ids, rng)) {
      state.fixtures.push({
        id: nextId++,
        competitionId: comp.id,
        season,
        round: p.round,
        day: EUROPE.days.lp[p.round - 1],
        homeId: p.homeId,
        awayId: p.awayId,
        result: null,
        stage: 'lp',
      });
    }
    // Participation fee.
    for (const id of ids) payUefa(state, id, EUROPE.prizes[comp.id].start);
  }
  return nextId;
}

function payUefa(state: GameState, teamId: number, amount: number): void {
  const f = state.teams[teamId].finances;
  f.cash += amount;
  f.ledger.uefa = (f.ledger.uefa ?? 0) + amount;
}

// ---------------------------------------------------------------------------
// Tables, ties and progression
// ---------------------------------------------------------------------------

export function euroFixtures(state: GameState, compId: string, season = state.meta.season): Fixture[] {
  return state.fixtures.filter((f) => f.competitionId === compId && f.season === season);
}

/** League-phase table. */
export function leaguePhaseTable(state: GameState, compId: string, season = state.meta.season): StandingRow[] {
  return computeStandings(
    state.teams,
    state.fixtures.filter((f) => f.stage === 'lp'),
    compId,
    season,
  );
}

export interface TieState {
  stage: EuroStage;
  tie: number;
  /** Team at home in the first leg (or "home" side of a final). */
  firstId: number;
  secondId: number;
  legs: Fixture[];
  /** Aggregate goals [firstId, secondId] of the legs played. */
  aggregate: [number, number];
  done: boolean;
  winnerId: number | null;
}

export function tieState(fixtures: Fixture[], stage: EuroStage, tie: number): TieState | null {
  const legs = fixtures.filter((f) => f.stage === stage && f.tie === tie).sort((a, b) => (a.leg ?? 1) - (b.leg ?? 1));
  if (legs.length === 0) return null;
  const firstId = legs[0].homeId;
  const secondId = legs[0].awayId;
  const agg: [number, number] = [0, 0];
  for (const f of legs) {
    if (!f.result) continue;
    if (f.homeId === firstId) {
      agg[0] += f.result.homeGoals;
      agg[1] += f.result.awayGoals;
    } else {
      agg[0] += f.result.awayGoals;
      agg[1] += f.result.homeGoals;
    }
  }
  const done = legs.every((f) => f.result !== null);
  let winnerId: number | null = null;
  if (done) {
    if (agg[0] !== agg[1]) winnerId = agg[0] > agg[1] ? firstId : secondId;
    else {
      const last = legs[legs.length - 1];
      if (last.shootout) winnerId = last.shootout[0] > last.shootout[1] ? last.homeId : last.awayId;
    }
  }
  return { stage, tie, firstId, secondId, legs, aggregate: agg, done, winnerId };
}

/**
 * A penalty shoot-out after a level tie (aggregate or one-off final): five
 * kicks each, then sudden death. Goalkeepers and takers are abstracted.
 */
export function shootout(rng: Rng): [number, number] {
  let a = 0;
  let b = 0;
  for (let i = 0; i < 5; i++) {
    if (rng.chance(EUROPE.penaltyScore)) a++;
    if (rng.chance(EUROPE.penaltyScore)) b++;
  }
  while (a === b) {
    const x = rng.chance(EUROPE.penaltyScore);
    const y = rng.chance(EUROPE.penaltyScore);
    a += x ? 1 : 0;
    b += y ? 1 : 0;
  }
  return [a, b];
}

/** After the deciding match of a tie is played: penalties if the aggregate is level. */
export function settleTie(state: GameState, fixture: Fixture): void {
  if (!fixture.stage || fixture.stage === 'lp' || fixture.leg === 1) return;
  const t = tieState(euroFixtures(state, fixture.competitionId, fixture.season), fixture.stage, fixture.tie ?? 0);
  if (!t || !t.done || t.winnerId !== null) return;
  fixture.shootout = shootout(Rng.fromSeed(`${state.meta.seed}:pens:${fixture.season}:${fixture.id}`));
}

function stageComplete(fixtures: Fixture[], stage: EuroStage): boolean {
  const fs = fixtures.filter((f) => f.stage === stage);
  return fs.length > 0 && fs.every((f) => f.result !== null);
}

function stageExists(fixtures: Fixture[], stage: EuroStage): boolean {
  return fixtures.some((f) => f.stage === stage);
}

function addTie(state: GameState, compId: string, stage: EuroStage, tie: number, firstId: number, secondId: number, nextId: () => number): void {
  const days = EUROPE.days[stage];
  const season = state.meta.season;
  const base = STAGE_FIRST_ROUND[stage];
  if (stage === 'f') {
    state.fixtures.push({ id: nextId(), competitionId: compId, season, round: base, day: days[0], homeId: firstId, awayId: secondId, result: null, stage, tie, neutral: true });
    return;
  }
  state.fixtures.push({ id: nextId(), competitionId: compId, season, round: base, day: days[0], homeId: firstId, awayId: secondId, result: null, stage, tie, leg: 1 });
  state.fixtures.push({ id: nextId(), competitionId: compId, season, round: base + 1, day: days[1], homeId: secondId, awayId: firstId, result: null, stage, tie, leg: 2 });
}

/** League-phase position of a club (for home advantage in later rounds). */
function seedPos(table: StandingRow[], id: number): number {
  const i = table.findIndex((r) => r.teamId === id);
  return i < 0 ? 99 : i;
}

/**
 * Creates the next knockout round of every European competition whose
 * current round is over, and pays the money for reaching it. Called after
 * every matchday.
 */
export function advanceEurope(state: GameState): void {
  const season = state.meta.season;
  let id = state.fixtures.reduce((m, f) => Math.max(m, f.id), 0) + 1;
  const nextId = () => id++;
  for (const comp of state.competitions.filter((c) => c.season === season && c.type === 'europe')) {
    const fixtures = euroFixtures(state, comp.id, season);
    const prizes = EUROPE.prizes[comp.id];
    const table = leaguePhaseTable(state, comp.id, season);
    if (stageComplete(fixtures, 'lp') && !stageExists(fixtures, 'po')) {
      // Ranking share: 36 shares for the first, 1 for the last.
      const n = table.length;
      const units = (n * (n + 1)) / 2;
      table.forEach((r, i) => payUefa(state, r.teamId, (prizes.rankPool * (n - i)) / units));
      for (let k = 0; k < 8; k++) {
        const better = table[8 + k].teamId;
        const worse = table[23 - k].teamId;
        addTie(state, comp.id, 'po', k, worse, better, nextId);
        payUefa(state, better, prizes.po);
        payUefa(state, worse, prizes.po);
      }
      for (let k = 0; k < 8; k++) payUefa(state, table[k].teamId, prizes.r16);
      continue;
    }
    // Knockout rounds: winners of the previous round, in bracket order.
    for (let s = 1; s < KO_STAGES.length; s++) {
      const prev = KO_STAGES[s - 1];
      const stage = KO_STAGES[s];
      if (!stageComplete(fixtures, prev) || stageExists(fixtures, stage)) continue;
      const winners = Array.from({ length: STAGE_TIES[prev] }, (_, k) => tieState(fixtures, prev, k)?.winnerId ?? null);
      if (winners.some((w) => w === null)) continue;
      const pairs: [number, number][] = [];
      if (stage === 'r16') {
        // Seed i (0-based) meets the winner of play-off tie 7 - i; bracket order 1,8,4,5,2,7,3,6.
        for (const i of [0, 7, 3, 4, 1, 6, 2, 5]) pairs.push([winners[7 - i]!, table[i].teamId]);
      } else {
        for (let k = 0; k < STAGE_TIES[stage]; k++) {
          const a = winners[2 * k]!;
          const b = winners[2 * k + 1]!;
          // The better league-phase club plays the second leg at home.
          pairs.push(seedPos(table, a) < seedPos(table, b) ? [b, a] : [a, b]);
        }
      }
      pairs.forEach(([first, second], k) => {
        addTie(state, comp.id, stage, k, first, second, nextId);
        if (stage !== 'r16') {
          payUefa(state, first, prizes[stage]);
          payUefa(state, second, prizes[stage]);
        } else {
          // Seeds were paid when the league phase ended; the play-off winners now.
          payUefa(state, first, prizes.r16);
        }
      });
    }
  }
}

/** Money for one European match: result bonus (league phase) and gate receipts for the home club. */
export function euroMatchMoney(state: GameState, f: Fixture, formOf: (teamId: number) => number = () => 1): void {
  if (!f.result || !isEuroComp(f.competitionId)) return;
  const prizes = EUROPE.prizes[f.competitionId];
  if (f.stage === 'lp') {
    const { homeGoals: h, awayGoals: a } = f.result;
    if (h > a) payUefa(state, f.homeId, prizes.win);
    else if (a > h) payUefa(state, f.awayId, prizes.win);
    else {
      payUefa(state, f.homeId, prizes.draw);
      payUefa(state, f.awayId, prizes.draw);
    }
  }
  if (f.neutral) return;
  const team = state.teams[f.homeId];
  const fin = team.finances;
  const crowd = Math.min(fin.stadiumCapacity, Math.round(Math.max(attendance(team, formOf(team.id)), ticketDemand(team, formOf(team.id)) * EUROPE.demandFactor)));
  const gate = crowd * fin.ticketPrice * EUROPE.ticketPriceFactor;
  fin.cash += gate;
  fin.ledger.tickets += gate;
}

/** Furthest stage a club reached (or 'w' if it won) in a competition. */
export function stageReached(fixtures: Fixture[], teamId: number): EuroStage | 'w' {
  const mine = fixtures.filter((f) => f.homeId === teamId || f.awayId === teamId);
  let best: EuroStage = 'lp';
  for (const f of mine) if (f.stage && EURO_ORDER[f.stage] > EURO_ORDER[best]) best = f.stage;
  if (best === 'f') {
    const t = tieState(fixtures, 'f', 0);
    if (t?.winnerId === teamId) return 'w';
  }
  return best;
}
const EURO_ORDER: Record<EuroStage, number> = { lp: 0, po: 1, r16: 2, qf: 3, sf: 4, f: 5 };

/** Coefficient points earned by a club this season. */
export function euroPoints(fixtures: Fixture[], teamId: number): number {
  let pts = 0;
  for (const f of fixtures) {
    if (!f.result || (f.homeId !== teamId && f.awayId !== teamId)) continue;
    const mine = f.homeId === teamId ? f.result.homeGoals : f.result.awayGoals;
    const theirs = f.homeId === teamId ? f.result.awayGoals : f.result.homeGoals;
    if (mine > theirs) pts += EUROPE.coeffWin;
    else if (mine === theirs) pts += EUROPE.coeffDraw;
  }
  return pts + (EUROPE.coeffStage[stageReached(fixtures, teamId)] ?? 0);
}

/** Knockout ties of a competition, as bracket records for the UI. */
export function euroTies(state: GameState, compId: string, season = state.meta.season): PlayoffTie[] {
  const fixtures = euroFixtures(state, compId, season);
  const out: PlayoffTie[] = [];
  for (const stage of KO_STAGES) {
    for (let k = 0; k < STAGE_TIES[stage]; k++) {
      const t = tieState(fixtures, stage, k);
      if (!t) continue;
      const legs: [number, number][] = t.legs
        .filter((f) => f.result)
        .map((f) => (f.homeId === t.firstId ? [f.result!.homeGoals, f.result!.awayGoals] : [f.result!.awayGoals, f.result!.homeGoals]));
      const last = t.legs[t.legs.length - 1];
      const pens = last.shootout ? (last.homeId === t.firstId ? last.shootout : [last.shootout[1], last.shootout[0]]) : null;
      out.push({
        round: STAGE_LABEL[stage],
        homeId: t.firstId,
        awayId: t.secondId,
        legs,
        winnerId: t.winnerId ?? -1,
        note: pens ? `rigori ${pens[0]}-${pens[1]}` : stage === 'f' ? 'campo neutro' : undefined,
      });
    }
  }
  return out;
}

/**
 * European competition a club plays this season, if any. In the off-season,
 * the one it qualified for (the draw is made when the season starts).
 */
export function teamEuroComp(state: GameState, teamId: number, season = state.meta.season): string | null {
  const comp = state.competitions.find((c) => c.season === season && c.type === 'europe' && c.teamIds.includes(teamId));
  if (comp) return comp.id;
  if (state.meta.phase !== 'offseason' || season !== state.meta.season) return null;
  for (const [id, ids] of qualifyEurope(state, season)) if (ids.includes(teamId)) return id;
  return null;
}

/** End of season: archive of each competition (called before fixtures are pruned). */
export function closeEurope(state: GameState, season: number, topScorerOf: (compId: string) => EuroSummary['topScorer']): EuroSummary[] {
  const out: EuroSummary[] = [];
  for (const comp of state.competitions.filter((c) => c.season === season && c.type === 'europe')) {
    const fixtures = euroFixtures(state, comp.id, season);
    const final = tieState(fixtures, 'f', 0);
    if (!final?.winnerId) continue;
    const summary: EuroSummary = {
      season,
      compId: comp.id,
      winnerId: final.winnerId,
      runnerUpId: final.winnerId === final.firstId ? final.secondId : final.firstId,
      table: leaguePhaseTable(state, comp.id, season),
      ties: euroTies(state, comp.id, season),
      topScorer: topScorerOf(comp.id),
    };
    state.europe.push(summary);
    out.push(summary);
    payUefa(state, summary.winnerId, EUROPE.prizes[comp.id].champion);
  }
  return out;
}

/** Form multiplier for European gate receipts (league form). */
export function euroForm(row: StandingRow | undefined): number {
  return formFactor(row);
}

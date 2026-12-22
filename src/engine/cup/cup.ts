/**
 * National cups, one per country (Coppa Italia, Coppa d'Inghilterra, …).
 *
 * Knockout bracket drawn at the start of the season: the clubs of the
 * country's divisions (the best ones, up to CUP.maxEntrants) are seeded by
 * division and reputation; the top seeds get byes into later rounds, as in
 * the real competitions where the big clubs enter later. Single matches
 * (penalties after a draw), two-legged semi-finals in some countries, final
 * at a neutral venue. Rounds are played on free midweek days (x.5) of the
 * shared calendar. The winner gets a place in the second European competition.
 *
 * These functions MUTATE the state they receive.
 */

import { CUP } from '../config';
import { shootout } from '../europe/europe';
import { attendance } from '../finance/finance';
import { LEAGUE_BY_ID, LEAGUES } from '../leagues/leagues';
import { leagueEcon } from '../leagues/economy';
import { Rng } from '../rng';
import type { Competition, CupSummary, Fixture, GameState, PlayoffTie, Team } from '../types';

export function cupId(country: string): string {
  return `cup-${country}`;
}

export function isCupComp(competitionId: string): boolean {
  return competitionId.startsWith('cup-');
}

export function cupName(country: string): string {
  return CUP.names[country] ?? `Coppa nazionale (${country})`;
}

/** Countries with at least one league in the game. */
export function cupCountries(state: Pick<GameState, 'teams'>): string[] {
  const ids = new Set(state.teams.map((t) => LEAGUE_BY_ID[t.leagueId]?.country).filter((c): c is string => !!c));
  return [...new Set(LEAGUES.map((l) => l.country))].filter((c) => ids.has(c));
}

function levelOf(team: Team): number {
  return LEAGUE_BY_ID[team.leagueId]?.level ?? 9;
}

/** Seeding order: division, then last season's position, then reputation. */
function seedValue(team: Team): number {
  const rec = team.record?.at(-1);
  const pos = rec ? rec.position / Math.max(1, rec.size) : 0.5;
  return levelOf(team) * 1000 + Math.round(pos * 100) * 2 - team.reputation;
}

/** Standard bracket positions of seeds 1..size (1 v size, …), so top seeds meet late. */
function bracketSeeds(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Number of rounds of a cup. */
export function cupRounds(comp: Competition): number {
  return Math.round(Math.log2(Math.max(2, comp.bracket?.length ?? 2)));
}

const ROUND_NAMES = ['Finale', 'Semifinali', 'Quarti di finale', 'Ottavi di finale', 'Sedicesimi di finale', 'Trentaduesimi', 'Turno preliminare', 'Primo turno'];

/** Name of round `r` (0 = first round) of a cup with `rounds` rounds. */
export function cupRoundName(rounds: number, r: number): string {
  return ROUND_NAMES[rounds - 1 - r] ?? `Turno ${r + 1}`;
}

function isTwoLeggedSemi(comp: Competition, r: number): boolean {
  return r === cupRounds(comp) - 2 && CUP.twoLeggedSemis.includes(comp.country ?? '');
}

function nextFixtureId(state: GameState): () => number {
  let id = state.fixtures.reduce((m, f) => Math.max(m, f.id), 0) + 1;
  return () => id++;
}

/** Adds the matches of one tie. */
function addCupTie(state: GameState, comp: Competition, r: number, tie: number, a: number, b: number, nextId: () => number): void {
  const rounds = cupRounds(comp);
  const fromEnd = rounds - 1 - r;
  const season = comp.season;
  const final = fromEnd === 0;
  const rng = Rng.fromSeed(`${state.meta.seed}:cup-home:${season}:${comp.id}:${r}:${tie}`);
  const ta = state.teams[a];
  const tb = state.teams[b];
  let home = a;
  let away = b;
  if (CUP.lowerHosts.includes(comp.country ?? '') && levelOf(ta) !== levelOf(tb)) {
    // The smaller club hosts the big one.
    if (levelOf(tb) > levelOf(ta)) [home, away] = [b, a];
  } else if (CUP.lowerHosts.includes(comp.country ?? '')) {
    if (rng.chance(0.5)) [home, away] = [b, a];
  } else if (seedValue(tb) < seedValue(ta)) [home, away] = [b, a];
  if (isTwoLeggedSemi(comp, r)) {
    // The better seed plays the second leg at home.
    const [first, second] = seedValue(ta) < seedValue(tb) ? [b, a] : [a, b];
    state.fixtures.push({ id: nextId(), competitionId: comp.id, season, round: r + 1, day: CUP.semiTwoLegs[0], homeId: first, awayId: second, result: null, cupRound: r, tie, leg: 1 });
    state.fixtures.push({ id: nextId(), competitionId: comp.id, season, round: r + 1, day: CUP.semiTwoLegs[1], homeId: second, awayId: first, result: null, cupRound: r, tie, leg: 2 });
    return;
  }
  const day = CUP.days[fromEnd]?.[0] ?? CUP.days[CUP.days.length - 1][0];
  state.fixtures.push({ id: nextId(), competitionId: comp.id, season, round: r + 1, day, homeId: home, awayId: away, result: null, cupRound: r, tie, ...(final ? { neutral: true } : {}) });
}

/** Draws every national cup of `season` and schedules its first round. */
export function scheduleCups(state: GameState, season: number): void {
  const nextId = nextFixtureId(state);
  for (const country of cupCountries(state)) {
    const id = cupId(country);
    if (state.competitions.some((c) => c.id === id && c.season === season)) continue;
    const max = CUP.maxEntrants[country] ?? CUP.defaultMaxEntrants;
    const teams = state.teams.filter((t) => LEAGUE_BY_ID[t.leagueId]?.country === country).sort((a, b) => seedValue(a) - seedValue(b) || a.id - b.id);
    const entrants = teams.slice(0, max);
    if (entrants.length < 4) continue;
    let size = 2;
    while (size < entrants.length) size *= 2;
    // Some luck in the draw: clubs swap seeds within the same tier (1-2, 3-4, 5-8, 9-16, …) and division.
    const rng = Rng.fromSeed(`${state.meta.seed}:cup-draw:${season}:${country}`);
    const seeded = [...entrants];
    for (let lo = 2; lo < seeded.length; lo *= 2) {
      const hi = Math.min(seeded.length, lo * 2);
      const tier = seeded.slice(lo, hi);
      const byLevel = new Map<number, Team[]>();
      for (const t of tier) byLevel.set(levelOf(t), [...(byLevel.get(levelOf(t)) ?? []), t]);
      const shuffled = new Map([...byLevel].map(([l, ts]) => [l, rng.shuffle(ts)]));
      for (let i = lo; i < hi; i++) seeded[i] = shuffled.get(levelOf(seeded[i]))!.shift()!;
    }
    const bracket = bracketSeeds(size).map((s) => (s <= seeded.length ? seeded[s - 1].id : null));
    const comp: Competition = { id, name: cupName(country), type: 'cup', season, teamIds: entrants.map((t) => t.id), country, bracket };
    state.competitions.push(comp);
    for (let k = 0; k < size / 2; k++) {
      const a = bracket[2 * k];
      const b = bracket[2 * k + 1];
      if (a !== null && b !== null) addCupTie(state, comp, 0, k, a, b, nextId);
    }
  }
}

export interface CupTieState {
  round: number;
  tie: number;
  firstId: number;
  secondId: number;
  legs: Fixture[];
  aggregate: [number, number];
  done: boolean;
  winnerId: number | null;
}

export function cupFixtures(state: Pick<GameState, 'fixtures'>, compId: string, season: number): Fixture[] {
  return state.fixtures.filter((f) => f.competitionId === compId && f.season === season);
}

export function cupTieState(fixtures: Fixture[], round: number, tie: number): CupTieState | null {
  const legs = fixtures.filter((f) => f.cupRound === round && f.tie === tie).sort((a, b) => (a.leg ?? 1) - (b.leg ?? 1));
  if (legs.length === 0) return null;
  const firstId = legs[0].homeId;
  const secondId = legs[0].awayId;
  const agg: [number, number] = [0, 0];
  for (const f of legs) {
    if (!f.result) continue;
    const [x, y] = f.homeId === firstId ? [f.result.homeGoals, f.result.awayGoals] : [f.result.awayGoals, f.result.homeGoals];
    agg[0] += x;
    agg[1] += y;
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
  return { round, tie, firstId, secondId, legs, aggregate: agg, done, winnerId };
}

/** Winner of a tie (byes in the first round), or null if not decided yet. */
function tieWinner(comp: Competition, fixtures: Fixture[], round: number, tie: number): number | null {
  if (round === 0) {
    const a = comp.bracket?.[2 * tie] ?? null;
    const b = comp.bracket?.[2 * tie + 1] ?? null;
    if (a === null || b === null) return a ?? b;
  }
  return cupTieState(fixtures, round, tie)?.winnerId ?? null;
}

/** After the deciding match of a tie: penalties if level (no extra time in this simulation). */
export function settleCupTie(state: GameState, fixture: Fixture): void {
  if (!isCupComp(fixture.competitionId) || fixture.leg === 1 || fixture.cupRound === undefined) return;
  const t = cupTieState(cupFixtures(state, fixture.competitionId, fixture.season), fixture.cupRound, fixture.tie ?? 0);
  if (!t || !t.done || t.winnerId !== null) return;
  fixture.shootout = shootout(Rng.fromSeed(`${state.meta.seed}:cup-pens:${fixture.season}:${fixture.id}`));
}

function payCup(state: GameState, teamId: number, amount: number): void {
  const f = state.teams[teamId].finances;
  f.cash += amount;
  f.ledger.cup = (f.ledger.cup ?? 0) + amount;
}

function countryEcon(country: string | undefined): number {
  const top = LEAGUES.find((l) => l.country === country && l.level === 1);
  return leagueEcon(top?.id);
}

/** Creates the next round of every cup whose current round is over, and pays the prize for reaching it. */
export function advanceCups(state: GameState): void {
  const season = state.meta.season;
  const nextId = nextFixtureId(state);
  for (const comp of state.competitions.filter((c) => c.season === season && c.type === 'cup')) {
    const fixtures = cupFixtures(state, comp.id, season);
    const rounds = cupRounds(comp);
    const econ = countryEcon(comp.country);
    for (let r = 0; r < rounds - 1; r++) {
      const ties = (comp.bracket?.length ?? 2) / 2 ** (r + 1);
      if (fixtures.some((f) => f.cupRound === r + 1)) continue;
      const winners: number[] = [];
      for (let k = 0; k < ties; k++) {
        const w = tieWinner(comp, fixtures, r, k);
        if (w === null) break;
        winners.push(w);
      }
      if (winners.length < ties) break;
      for (let k = 0; k < ties / 2; k++) {
        addCupTie(state, comp, r + 1, k, winners[2 * k], winners[2 * k + 1], nextId);
        const prize = (CUP.prizes[rounds - 2 - r] ?? 0) * econ;
        payCup(state, winners[2 * k], prize);
        payCup(state, winners[2 * k + 1], prize);
      }
      break;
    }
  }
}

/** Gate receipts of a cup match (both finalists share the final's gate). */
export function cupMatchMoney(state: GameState, f: Fixture, formOf: (teamId: number) => number = () => 1): void {
  if (!f.result || !isCupComp(f.competitionId)) return;
  if (f.neutral) {
    const comp = state.competitions.find((c) => c.id === f.competitionId && c.season === f.season);
    const amount = CUP.finalGate * countryEcon(comp?.country);
    payCup(state, f.homeId, amount);
    payCup(state, f.awayId, amount);
    return;
  }
  const team = state.teams[f.homeId];
  const crowd = Math.min(team.finances.stadiumCapacity, attendance(team, formOf(team.id)));
  payCup(state, f.homeId, crowd * team.finances.ticketPrice * CUP.gateFactor);
}

/** Winner of a cup this season, if the final has been played. */
export function cupWinner(state: Pick<GameState, 'fixtures' | 'competitions'>, comp: Competition): number | null {
  const rounds = cupRounds(comp);
  return cupTieState(cupFixtures(state, comp.id, comp.season), rounds - 1, 0)?.winnerId ?? null;
}

/** Ties of a cup as bracket records (first round to final), for the UI. */
export function cupTies(state: Pick<GameState, 'fixtures'>, comp: Competition): PlayoffTie[] {
  const fixtures = cupFixtures(state, comp.id, comp.season);
  const rounds = cupRounds(comp);
  const out: PlayoffTie[] = [];
  for (let r = 0; r < rounds; r++) {
    const ties = (comp.bracket?.length ?? 2) / 2 ** (r + 1);
    for (let k = 0; k < ties; k++) {
      const t = cupTieState(fixtures, r, k);
      if (!t) continue;
      const legs: [number, number][] = t.legs
        .filter((f) => f.result)
        .map((f) => (f.homeId === t.firstId ? [f.result!.homeGoals, f.result!.awayGoals] : [f.result!.awayGoals, f.result!.homeGoals]));
      const last = t.legs[t.legs.length - 1];
      const pens = last.shootout ? (last.homeId === t.firstId ? last.shootout : [last.shootout[1], last.shootout[0]]) : null;
      out.push({
        round: cupRoundName(rounds, r),
        homeId: t.firstId,
        awayId: t.secondId,
        legs,
        winnerId: t.winnerId ?? -1,
        note: pens ? `rigori ${pens[0]}-${pens[1]}` : r === rounds - 1 ? 'campo neutro' : undefined,
      });
    }
  }
  return out;
}

/** National cup a club plays this season. */
export function teamCup(state: Pick<GameState, 'competitions' | 'meta'>, teamId: number, season = state.meta.season): Competition | null {
  return state.competitions.find((c) => c.season === season && c.type === 'cup' && c.teamIds.includes(teamId)) ?? null;
}

/** How far a club went: 'Vincitrice', a round name, or null if it did not enter. */
export function cupRun(state: Pick<GameState, 'competitions' | 'fixtures' | 'meta'>, teamId: number, season = state.meta.season): string | null {
  const comp = teamCup(state, teamId, season);
  if (!comp) return null;
  const rounds = cupRounds(comp);
  const fixtures = cupFixtures(state, comp.id, season).filter((f) => f.homeId === teamId || f.awayId === teamId);
  if (cupWinner(state, comp) === teamId) return 'Vincitrice';
  // Byes: a club enters in the round of its first match.
  const r = fixtures.reduce((m, f) => Math.max(m, f.cupRound ?? 0), -1);
  if (r < 0) return 'In attesa del debutto';
  const t = cupTieState(cupFixtures(state, comp.id, season), r, fixtures.find((f) => f.cupRound === r)?.tie ?? 0);
  if (!t?.done) return `In corsa (${cupRoundName(rounds, r)})`;
  if (t.winnerId === teamId) return `In corsa (${cupRoundName(rounds, r + 1)})`;
  return cupRoundName(rounds, r);
}

/** End of season: archive of every cup and the winner's prize (call before fixtures are pruned). */
export function closeCups(state: GameState, season: number, topScorerOf: (compId: string) => CupSummary['topScorer']): CupSummary[] {
  const out: CupSummary[] = [];
  state.cups ??= [];
  for (const comp of state.competitions.filter((c) => c.season === season && c.type === 'cup')) {
    const winner = cupWinner(state, comp);
    if (winner === null) continue;
    const final = cupTieState(cupFixtures(state, comp.id, season), cupRounds(comp) - 1, 0)!;
    const summary: CupSummary = {
      season,
      compId: comp.id,
      country: comp.country ?? '',
      name: comp.name,
      winnerId: winner,
      runnerUpId: winner === final.firstId ? final.secondId : final.firstId,
      ties: cupTies(state, comp),
      topScorer: topScorerOf(comp.id),
    };
    state.cups.push(summary);
    out.push(summary);
    payCup(state, winner, CUP.winnerPrize * countryEcon(comp.country));
  }
  return out;
}

/** Last season's cup winner of a country (for the European place). */
export function cupHolder(state: Pick<GameState, 'cups'>, country: string, season: number): number | null {
  return state.cups?.find((c) => c.season === season - 1 && c.country === country)?.winnerId ?? null;
}

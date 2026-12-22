/**
 * National teams. They are managed and played by the computer only, but they
 * affect the clubs: the best players of each country are called up during the
 * international breaks (fatigue, injury risk), the Africa Cup takes African
 * players away for a few winter matchdays, and summer tournaments leave the
 * players who took part a little tired at the start of the next season.
 *
 * Calendar on the real four-year cycle (season S ends in the summer of S+1):
 *   - World Cup in the summer of years ≡ 2 (mod 4), qualifiers in the season before it;
 *   - European Championship and Copa América in years ≡ 0 (mod 4), qualifiers for the Euro;
 *   - Africa Cup in January of odd years (mid-season).
 * Otherwise the breaks host friendlies.
 *
 * National matches use a simple Poisson model on the strength of the called-up
 * players (average OVR of the best eleven), with goals credited to players.
 */

import { INTL } from '../config';
import { REGIONS, REGION_BY_ID } from '../generator/regions';
import { doubleRoundRobin } from '../league/schedule';
import { pickInjury } from '../match/simulate';
import { playerOvr, shotSkill } from '../ratings';
import { Rng } from '../rng';
import type { GameState, IntlMatch, IntlState, IntlTournament, NationState, Player, Role } from '../types';

export type Confederation = 'UEFA' | 'CONMEBOL' | 'CAF';

const CONMEBOL = new Set(['br', 'ar', 'uy', 'co']);
const CAF = new Set(['ng', 'sn', 'gh', 'ci', 'ma']);

export function confederationOf(nationId: string): Confederation {
  return CONMEBOL.has(nationId) ? 'CONMEBOL' : CAF.has(nationId) ? 'CAF' : 'UEFA';
}

export const NATION_IDS: readonly string[] = REGIONS.map((r) => r.id);

export interface IntlCompDef {
  id: string;
  name: string;
  short: string;
}

export const INTL_COMPS: Record<string, IntlCompDef> = {
  wc: { id: 'wc', name: 'Campionato del Mondo', short: 'Mondiale' },
  euro: { id: 'euro', name: 'Campionato Europeo', short: 'Europeo' },
  copa: { id: 'copa', name: 'Copa América', short: 'Copa América' },
  afcon: { id: 'afcon', name: "Coppa d'Africa", short: "Coppa d'Africa" },
  wcq: { id: 'wcq', name: 'Qualificazioni Mondiali', short: 'Qual. Mondiali' },
  eurq: { id: 'eurq', name: 'Qualificazioni Europei', short: 'Qual. Europei' },
  friendly: { id: 'friendly', name: 'Amichevole', short: 'Amichevole' },
};

/** Summer of the year after `season`. */
export const isWorldCupSeason = (season: number) => (season + 1) % 4 === 2;
export const isEuroSeason = (season: number) => (season + 1) % 4 === 0;
export const isAfricaCupSeason = (season: number) => (season + 1) % 2 === 1;

export function nationName(id: string): string {
  return REGION_BY_ID[id]?.name ?? id;
}

// ---------------------------------------------------------------------------
// State, call-ups and strength
// ---------------------------------------------------------------------------

export function emptyIntl(): IntlState {
  return { nations: {}, matches: [], tournaments: [], qualifiers: [], nextMatchId: 1 };
}

const QUOTAS: Record<Role, number> = { POR: 3, DIF: 8, CEN: 8, ATT: 4 };
const XI: Record<Role, number> = { POR: 1, DIF: 4, CEN: 4, ATT: 2 };

/** Players of a nationality who play for a club, best first. */
function eligible(state: GameState, nationId: string): Player[] {
  return Object.values(state.players)
    .filter((p) => !p.retired && p.regionId === nationId && p.teamId !== null && p.squad === 'senior')
    .sort((a, b) => playerOvr(b) - playerOvr(a) || a.id - b.id);
}

/** The best available players by role (23 by default): what a coach would call. */
export function callUp(state: GameState, nationId: string, quotas: Record<Role, number> = QUOTAS): Player[] {
  const pool = eligible(state, nationId).filter((p) => !p.injury);
  const out: Player[] = [];
  for (const role of Object.keys(quotas) as Role[]) out.push(...pool.filter((p) => p.role === role).slice(0, quotas[role]));
  return out;
}

/** Average OVR of the best eleven (missing places count as INTL.fillerOvr). */
export function nationStrength(squad: Player[]): number {
  let sum = 0;
  for (const role of Object.keys(XI) as Role[]) {
    const best = squad.filter((p) => p.role === role).map(playerOvr).sort((a, b) => b - a);
    for (let i = 0; i < XI[role]; i++) sum += best[i] ?? INTL.fillerOvr;
  }
  return sum / 11;
}

function ensureNations(state: GameState): void {
  for (const id of NATION_IDS) {
    if (state.intl.nations[id]) continue;
    const strength = nationStrength(callUp(state, id));
    state.intl.nations[id] = { id, elo: Math.round(1500 + (strength - 70) * 25), squad: [], titles: [] };
  }
}

/** Nations ordered by rating (the "world ranking"). */
export function intlRanking(state: GameState): NationState[] {
  ensureNations(state);
  return Object.values(state.intl.nations).sort((a, b) => b.elo - a.elo || a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

interface Side {
  id: string;
  squad: Player[];
  xi: Player[];
  strength: number;
}

function side(state: GameState, id: string, squads: Map<string, Player[]>): Side {
  let squad = squads.get(id);
  if (!squad) {
    squad = callUp(state, id);
    squads.set(id, squad);
  }
  const xi: Player[] = [];
  for (const role of Object.keys(XI) as Role[]) xi.push(...squad.filter((p) => p.role === role).slice(0, XI[role]));
  return { id, squad, xi, strength: nationStrength(squad) };
}

const SCORER_W: Record<Role, number> = { POR: 0, DIF: 0.5, CEN: 1.6, ATT: 4 };

function scorers(s: Side, goals: number, rng: Rng): number[] {
  const out: number[] = [];
  if (s.xi.length === 0) return out;
  for (let i = 0; i < goals; i++) {
    const p = rng.weighted(s.xi, (x) => SCORER_W[x.role] * Math.pow(shotSkill(x.attrs) / 60, 2) + 0.01);
    out.push(p.id);
  }
  return out;
}

function updateElo(state: GameState, m: IntlMatch): void {
  const h = state.intl.nations[m.homeId];
  const a = state.intl.nations[m.awayId];
  if (!h || !a) return;
  const exp = 1 / (1 + Math.pow(10, (a.elo - h.elo - (m.neutral ? 0 : 60)) / 400));
  const res = m.homeGoals > m.awayGoals ? 1 : m.homeGoals < m.awayGoals ? 0 : 0.5;
  const k = INTL.eloK * (m.compId === 'friendly' ? 0.5 : 1) * (1 + Math.min(2, Math.abs(m.homeGoals - m.awayGoals)) * 0.25);
  h.elo = Math.round(h.elo + k * (res - exp));
  a.elo = Math.round(a.elo - k * (res - exp));
}

/** Plays one national match (and credits caps and goals). Knockout matches are settled on penalties. */
function playMatch(
  state: GameState,
  rng: Rng,
  squads: Map<string, Player[]>,
  compId: string,
  stage: string,
  homeId: string,
  awayId: string,
  opts: { neutral?: boolean; knockout?: boolean } = {},
): IntlMatch {
  const H = side(state, homeId, squads);
  const A = side(state, awayId, squads);
  const diff = H.strength - A.strength;
  const adv = opts.neutral ? 1 : 1 + INTL.homeAdvantage;
  const hg = rng.poisson(INTL.baseGoals * Math.exp(diff / (2 * INTL.strengthScale)) * adv);
  const ag = rng.poisson(INTL.baseGoals * Math.exp(-diff / (2 * INTL.strengthScale)));
  const m: IntlMatch = {
    id: state.intl.nextMatchId++,
    compId,
    season: state.meta.season,
    stage,
    homeId,
    awayId,
    homeGoals: hg,
    awayGoals: ag,
    neutral: opts.neutral,
    homeScorers: scorers(H, hg, rng),
    awayScorers: scorers(A, ag, rng),
  };
  if (opts.knockout && hg === ag) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 5; i++) {
      a += rng.chance(0.75) ? 1 : 0;
      b += rng.chance(0.75) ? 1 : 0;
    }
    while (a === b) {
      a += rng.chance(0.75) ? 1 : 0;
      b += rng.chance(0.75) ? 1 : 0;
    }
    m.pens = [a, b];
  }
  for (const s of [H, A]) {
    for (const p of s.xi) p.caps = (p.caps ?? 0) + 1;
    // A few substitutes also win a cap.
    for (const p of s.squad.filter((x) => !s.xi.includes(x) && x.role !== 'POR').slice(0, 3)) p.caps = (p.caps ?? 0) + 1;
  }
  for (const id of [...m.homeScorers, ...m.awayScorers]) {
    const p = state.players[id];
    if (p) p.intlGoals = (p.intlGoals ?? 0) + 1;
  }
  updateElo(state, m);
  state.intl.matches.push(m);
  return m;
}

export function matchWinner(m: IntlMatch): string | null {
  if (m.homeGoals !== m.awayGoals) return m.homeGoals > m.awayGoals ? m.homeId : m.awayId;
  if (m.pens) return m.pens[0] > m.pens[1] ? m.homeId : m.awayId;
  return null;
}

export interface IntlRow {
  nationId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

/** Group table from matches. */
export function intlTable(matches: IntlMatch[], teams: string[]): IntlRow[] {
  const rows = new Map<string, IntlRow>(teams.map((t) => [t, { nationId: t, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }]));
  for (const m of matches) {
    const h = rows.get(m.homeId);
    const a = rows.get(m.awayId);
    if (!h || !a) continue;
    h.played++;
    a.played++;
    h.goalsFor += m.homeGoals;
    h.goalsAgainst += m.awayGoals;
    a.goalsFor += m.awayGoals;
    a.goalsAgainst += m.homeGoals;
    if (m.homeGoals > m.awayGoals) {
      h.won++;
      a.lost++;
      h.points += 3;
    } else if (m.homeGoals < m.awayGoals) {
      a.won++;
      h.lost++;
      a.points += 3;
    } else {
      h.drawn++;
      a.drawn++;
      h.points++;
      a.points++;
    }
  }
  return [...rows.values()].sort(
    (x, y) =>
      y.points - x.points ||
      y.goalsFor - y.goalsAgainst - (x.goalsFor - x.goalsAgainst) ||
      y.goalsFor - x.goalsFor ||
      x.nationId.localeCompare(y.nationId),
  );
}

// ---------------------------------------------------------------------------
// Qualifiers and international breaks
// ---------------------------------------------------------------------------

function byElo(state: GameState, ids: string[]): string[] {
  return [...ids].sort((a, b) => (state.intl.nations[b]?.elo ?? 0) - (state.intl.nations[a]?.elo ?? 0) || a.localeCompare(b));
}

/** Groups of `size` drawn from pots (one team per pot in each group). */
function drawGroups(state: GameState, ids: string[], size: number, rng: Rng, firstLabel = 'A'): { name: string; teams: string[] }[] {
  const ordered = byElo(state, ids);
  const n = Math.ceil(ordered.length / size);
  const groups = Array.from({ length: n }, (_, i) => ({ name: String.fromCharCode(firstLabel.charCodeAt(0) + i), teams: [] as string[] }));
  for (let pot = 0; pot < size; pot++) {
    const members = rng.shuffle(ordered.slice(pot * n, pot * n + n));
    members.forEach((id, i) => groups[i].teams.push(id));
  }
  return groups;
}

/**
 * Start of a season: qualifying groups for the next summer's tournament
 * (World Cup or European Championship), drawn on the current ratings.
 */
export function scheduleIntl(state: GameState, season: number): void {
  ensureNations(state);
  state.intl.qualifiers = state.intl.qualifiers.filter((q) => q.season >= season - 1);
  const rng = Rng.fromSeed(`${state.meta.seed}:intl-draw:${season}`);
  const uefa = NATION_IDS.filter((id) => confederationOf(id) === 'UEFA');
  if (isWorldCupSeason(season)) {
    state.intl.qualifiers.push({ compId: 'wcq', season, groups: [...drawGroups(state, uefa, 4, rng), { name: 'SA', teams: NATION_IDS.filter((id) => CONMEBOL.has(id)) }, { name: 'AF', teams: NATION_IDS.filter((id) => CAF.has(id)) }] });
  } else if (isEuroSeason(season)) {
    state.intl.qualifiers.push({ compId: 'eurq', season, groups: drawGroups(state, uefa, 4, rng) });
  }
}

/** Pairings of a group for qualifying slot `slot` (0-based; double round robin, single for odd groups). */
function groupSlot(state: GameState, season: number, compId: string, group: { name: string; teams: string[] }, slot: number): { homeId: string; awayId: string }[] {
  const idx = group.teams.map((_, i) => i);
  const rr = doubleRoundRobin(idx, Rng.fromSeed(`${state.meta.seed}:intl-rr:${season}:${compId}:${group.name}`));
  const rounds = Math.max(...rr.map((p) => p.round));
  const single = group.teams.length % 2 === 1;
  const use = single ? rounds / 2 : rounds;
  if (slot >= use) return [];
  return rr.filter((p) => p.round === slot + 1).map((p) => ({ homeId: group.teams[p.homeId], awayId: group.teams[p.awayId] }));
}

/** Index of an international break after global matchday `day` (or -1). */
export function breakIndex(day: number): number {
  return INTL.breaks.indexOf(day);
}

/**
 * International break after matchday `day`: call-ups (fatigue, injury risk),
 * two rounds of qualifiers, friendlies for the others. Returns the user's
 * called-up players.
 */
export function internationalBreak(state: GameState, day: number): Player[] {
  const b = breakIndex(day);
  if (b < 0) return [];
  ensureNations(state);
  const season = state.meta.season;
  const rng = Rng.fromSeed(`${state.meta.seed}:intl:${season}:${day}`);
  const squads = new Map<string, Player[]>();
  for (const id of NATION_IDS) {
    const squad = callUp(state, id);
    squads.set(id, squad);
    state.intl.nations[id].squad = squad.map((p) => p.id);
  }
  const quals = state.intl.qualifiers.find((q) => q.season === season);
  for (const slot of [2 * b, 2 * b + 1]) {
    const busy = new Set<string>();
    if (quals) {
      for (const g of quals.groups) {
        for (const p of groupSlot(state, season, quals.compId, g, slot)) {
          playMatch(state, rng, squads, quals.compId, g.name, p.homeId, p.awayId);
          busy.add(p.homeId);
          busy.add(p.awayId);
        }
      }
    }
    // Friendlies between the nations without a qualifier.
    const free = rng.shuffle(NATION_IDS.filter((id) => !busy.has(id)));
    for (let i = 0; i + 1 < free.length; i += 2) playMatch(state, rng, squads, 'friendly', 'Amichevole', free[i], free[i + 1]);
  }
  // Consequences for the clubs.
  const userPlayers: Player[] = [];
  for (const squad of squads.values()) {
    for (const p of squad) {
      p.fitness = Math.max(50, p.fitness - INTL.breakFatigue);
      if (!p.injury && rng.chance(INTL.breakInjury)) {
        p.injury = pickInjury(rng);
        if (p.teamId === state.meta.userTeamId) {
          state.news.push({ season, kind: 'info', text: `${p.firstName} ${p.lastName} si infortuna in nazionale (${p.injury.type}, ${p.injury.matchesRemaining} partite)`, teamIds: [p.teamId], playerIds: [p.id] });
        }
      }
      if (p.teamId === state.meta.userTeamId) userPlayers.push(p);
    }
  }
  if (userPlayers.length > 0) {
    state.news.push({
      season,
      kind: 'info',
      text: `Convocati in nazionale: ${userPlayers.map((p) => `${p.firstName} ${p.lastName} (${REGION_BY_ID[p.regionId]?.code ?? p.regionId})`).join(', ')}`,
      teamIds: [state.meta.userTeamId],
      playerIds: userPlayers.map((p) => p.id),
    });
  }
  return userPlayers;
}

// ---------------------------------------------------------------------------
// Tournaments
// ---------------------------------------------------------------------------

/** Qualifying table of a group this season. */
export function qualifierTables(state: GameState, season = state.meta.season): { compId: string; group: string; rows: IntlRow[] }[] {
  const q = state.intl.qualifiers.find((x) => x.season === season);
  if (!q) return [];
  return q.groups.map((g) => ({
    compId: q.compId,
    group: g.name,
    rows: intlTable(
      state.intl.matches.filter((m) => m.season === season && m.compId === q.compId && m.stage === g.name),
      g.teams,
    ),
  }));
}

/** Who qualified for the summer tournament (qualifiers, or the ratings if none were played). */
function qualified(state: GameState, compId: 'wc' | 'euro', season: number): string[] {
  const tables = qualifierTables(state, season);
  const out: string[] = [];
  if (tables.length === 0) {
    const pool = compId === 'euro' ? NATION_IDS.filter((id) => confederationOf(id) === 'UEFA') : [...NATION_IDS];
    return byElo(state, pool).slice(0, 16);
  }
  if (compId === 'wc') {
    for (const t of tables) out.push(...t.rows.slice(0, t.group === 'SA' || t.group === 'AF' ? 3 : 2).map((r) => r.nationId));
  } else {
    for (const t of tables) out.push(...t.rows.slice(0, 3).map((r) => r.nationId));
    const fourths = tables.map((t) => t.rows[3]).filter((r): r is IntlRow => !!r);
    fourths.sort((a, b) => b.points - a.points || b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst) || b.goalsFor - a.goalsFor);
    out.push(...fourths.slice(0, 16 - out.length).map((r) => r.nationId));
  }
  return out.slice(0, 16);
}

/**
 * One tournament: groups (round robin, single legs, neutral venues), then
 * knockouts. Groups of four with 16 teams (top two to the quarter-finals);
 * smaller tournaments play one group and a final between the first two.
 */
function playTournament(state: GameState, compId: string, teams: string[], rng: Rng): IntlTournament {
  const season = state.meta.season;
  const squads = new Map<string, Player[]>();
  for (const id of teams) {
    const squad = callUp(state, id);
    squads.set(id, squad);
    state.intl.nations[id].squad = squad.map((p) => p.id);
  }
  const host = rng.pick(teams);
  const groups = teams.length >= 16 ? drawGroups(state, teams, 4, rng) : [{ name: 'A', teams: byElo(state, teams) }];
  const neutral = (h: string, a: string) => h !== host && a !== host;
  for (const g of groups) {
    for (let i = 0; i < g.teams.length; i++) {
      for (let j = i + 1; j < g.teams.length; j++) {
        const [h, a] = g.teams[j] === host ? [g.teams[j], g.teams[i]] : [g.teams[i], g.teams[j]];
        playMatch(state, rng, squads, compId, g.name, h, a, { neutral: neutral(h, a) });
      }
    }
  }
  const tables = groups.map((g) => intlTable(state.intl.matches.filter((m) => m.season === season && m.compId === compId && m.stage === g.name), g.teams));
  let round: string[];
  if (groups.length >= 4) {
    // Quarter-finals: A1-B2, B1-A2, C1-D2, D1-C2.
    round = [tables[0][0], tables[1][1], tables[1][0], tables[0][1], tables[2][0], tables[3][1], tables[3][0], tables[2][1]].map((r) => r.nationId);
  } else {
    round = [tables[0][0].nationId, tables[0][1].nationId];
  }
  const names: Record<number, string> = { 8: 'Quarti', 4: 'Semifinale', 2: 'Finale' };
  let final: IntlMatch | null = null;
  while (round.length >= 2) {
    const next: string[] = [];
    for (let i = 0; i < round.length; i += 2) {
      const [h, a] = round[i + 1] === host ? [round[i + 1], round[i]] : [round[i], round[i + 1]];
      const m = playMatch(state, rng, squads, compId, names[round.length] ?? 'Turno', h, a, { neutral: neutral(h, a), knockout: true });
      next.push(matchWinner(m)!);
      if (round.length === 2) final = m;
    }
    round = next;
  }
  const winnerId = round[0];
  const runnerUpId = final ? (final.homeId === winnerId ? final.awayId : final.homeId) : winnerId;
  state.intl.nations[winnerId].titles.push({ compId, season });
  // Top scorer of the tournament.
  const goals = new Map<number, number>();
  for (const m of state.intl.matches.filter((x) => x.season === season && x.compId === compId)) {
    for (const id of [...m.homeScorers, ...m.awayScorers]) goals.set(id, (goals.get(id) ?? 0) + 1);
  }
  const top = [...goals.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const t: IntlTournament = {
    id: compId,
    season,
    name: INTL_COMPS[compId].name,
    hostId: host,
    groups,
    winnerId,
    runnerUpId,
    topScorer: top ? { playerId: top[0], nationId: state.players[top[0]]?.regionId ?? '', goals: top[1] } : null,
  };
  state.intl.tournaments.push(t);
  for (const squad of squads.values()) for (const p of squad) p.intlTired = true;
  const userPlayers = [...squads.values()].flat().filter((p) => p.teamId === state.meta.userTeamId);
  state.news.push({
    season,
    kind: 'award',
    text: `${t.name} ${season + 1}: vince ${nationName(winnerId)} (finale contro ${nationName(runnerUpId)})${t.topScorer ? `; capocannoniere ${state.players[t.topScorer.playerId]?.lastName ?? ''} con ${t.topScorer.goals} gol` : ''}${userPlayers.length ? `. I tuoi convocati: ${userPlayers.length}` : ''}`,
    playerIds: userPlayers.map((p) => p.id),
  });
  return t;
}

/** Summer tournaments at the end of `season` (called by finishSeason). */
export function summerTournaments(state: GameState): IntlTournament[] {
  ensureNations(state);
  const season = state.meta.season;
  const rng = Rng.fromSeed(`${state.meta.seed}:intl-summer:${season}`);
  const out: IntlTournament[] = [];
  if (isWorldCupSeason(season)) out.push(playTournament(state, 'wc', qualified(state, 'wc', season), rng));
  if (isEuroSeason(season)) {
    out.push(playTournament(state, 'euro', qualified(state, 'euro', season), rng));
    out.push(playTournament(state, 'copa', NATION_IDS.filter((id) => CONMEBOL.has(id)), rng));
  }
  return out;
}

/**
 * Africa Cup in January: African players leave their clubs for the matchdays
 * in INTL.winterAway (the tournament is played when they leave) and come back
 * after. Called after every matchday.
 */
export function winterTournament(state: GameState, day: number): void {
  const season = state.meta.season;
  if (!isAfricaCupSeason(season)) return;
  const [from, to] = INTL.winterAway;
  if (day === from - 1) {
    ensureNations(state);
    const teams = NATION_IDS.filter((id) => CAF.has(id));
    const t = playTournament(state, 'afcon', teams, Rng.fromSeed(`${state.meta.seed}:intl-winter:${season}`));
    const away: Player[] = [];
    for (const id of teams) for (const pid of state.intl.nations[id].squad) {
      const p = state.players[pid];
      if (!p) continue;
      p.intlAway = true;
      p.intlTired = false;
      if (p.teamId === state.meta.userTeamId) away.push(p);
    }
    if (away.length) {
      state.news.push({
        season,
        kind: 'info',
        text: `${t.name}: ${away.map((p) => `${p.firstName} ${p.lastName}`).join(', ')} saltano le prossime giornate`,
        teamIds: [state.meta.userTeamId],
        playerIds: away.map((p) => p.id),
      });
    }
  } else if (day === to) {
    for (const p of Object.values(state.players)) if (p.intlAway) p.intlAway = false;
  }
}

/** Keeps the matches of the current and previous season. */
export function pruneIntl(state: GameState): void {
  state.intl.matches = state.intl.matches.filter((m) => m.season >= state.meta.season - 1);
}

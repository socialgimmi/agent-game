/** Clients as people: character, morale, promises, and the situations that need a decision. MUTATES the state. */

import { AGENT, DIRECTORS, MEDIA, PEOPLE, SKILLS, STAFF } from '../config';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import { ageOf } from '../ratings';
import { Rng } from '../rng';
import type { AgentEvent, AgentEventKind, ClientPromise, FamilyWish, GameState, Mandate, Personality, Player, Priority, PromiseKind } from '../types';
import { book, changeTrust, gainReputation, mandateOf, practise, sendMessage, skillOf, spendDays, teamCountryOf } from './agent';
import { relationOf, remember } from './directors';
import { fairSalary, justMoved, squadRoleAt } from './offers';
import { tripCost, type Outcome } from './recruit';
import { changeConduct, crisisEventInfo, crisisIgnored, resolveCrisis } from './media';
import { resolveRival, rivalEventInfo } from './rivals';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ---------------------------------------------------------------------------
// Character
// ---------------------------------------------------------------------------

export function personalityOf(state: Pick<GameState, 'meta'>, p: Pick<Player, 'id' | 'regionId'>): Personality {
  const rng = Rng.fromSeed(`${state.meta.seed}:carattere:${p.id}`);
  const trait = () => clamp(Math.round(rng.normal(50, 20)), 1, 99);
  const priority = rng.weighted(Object.keys(PEOPLE.priorities) as Priority[], (k) => PEOPLE.priorities[k]);
  return {
    priority,
    ambition: clamp(trait() + (priority === 'gloria' ? 15 : 0), 1, 99),
    loyalty: trait(),
    temper: trait(),
    family: { influence: trait(), wish: rng.pick<FamilyWish>(['casa', 'soldi', 'gioco']) },
    ...(p.regionId === 'it' ? { homeZone: rng.pick(['N', 'C', 'S'] as const) } : {}),
  };
}

/** Whether a club is near the player's home (foreigners: in their country). */
export function isHomeClub(state: Pick<GameState, 'teams' | 'meta'>, p: Player, clubId: number): boolean {
  const t = state.teams[clubId];
  if (teamCountryOf(t) !== p.regionId) return false;
  const zone = personalityOf(state, p).homeZone;
  return zone === undefined || t.zone === undefined || t.zone === zone;
}

export function changeMorale(m: Mandate, delta: number): void {
  m.morale = clamp(m.morale + delta, 0, 100);
}

function levelOfClub(state: Pick<GameState, 'teams'>, teamId: number | null): number {
  return teamId === null ? 99 : (LEAGUE_BY_ID[state.teams[teamId].leagueId]?.level ?? 99);
}

// ---------------------------------------------------------------------------
// Promises
// ---------------------------------------------------------------------------

export function newPromise(state: GameState, p: Player, kind: PromiseKind): ClientPromise {
  const now = absoluteWeek(state);
  const weeks = kind === 'squadra' && p.teamId === null ? PEOPLE.promises.free : PEOPLE.promises.weeks[kind];
  return { kind, madeWeek: now, dueWeek: now + weeks, teamId: p.teamId, level: levelOfClub(state, p.teamId), salary: p.contract.salary, matches: 0, starts: 0 };
}

/** Why a promise would make no sense (null = it can be made). */
export function promiseObstacle(state: GameState, p: Player, kind: PromiseKind): string | null {
  const m = mandateOf(state, p.id);
  if (m?.promises.some((x) => x.kind === kind)) return 'Glielo hai già promesso.';
  if (m && m.promises.length >= PEOPLE.promises.max) return 'Prima mantieni le promesse già fatte.';
  if (p.teamId === null && kind !== 'squadra') return 'È senza squadra: ora vuole solo un club.';
  if ((kind === 'squadra' || kind === 'categoria') && justMoved(state, p)) return 'È appena arrivato in questa squadra.';
  if (kind === 'categoria' && levelOfClub(state, p.teamId) === 1) return 'Gioca già nella massima serie.';
  if (kind === 'minutaggio' && p.squad === 'youth') return 'È ancora nel settore giovanile.';
  return null;
}

/** The agent promises something to a client: he is happier now, and expects it. */
export function makePromise(state: GameState, playerId: number, kind: PromiseKind): Outcome {
  const p = state.players[playerId];
  const m = mandateOf(state, playerId);
  if (!p || !m) return { ok: false, reason: 'Non è un tuo assistito.' };
  const obstacle = promiseObstacle(state, p, kind);
  if (obstacle) return { ok: false, reason: obstacle };
  m.promises.push(newPromise(state, p, kind));
  changeTrust(m, PEOPLE.promises.trust);
  changeMorale(m, PEOPLE.promises.morale);
  return { ok: true, message: `${fullName(p)} conta sulla tua parola.` };
}

/** What every mandate starts with, besides its terms. */
export function freshBond(state: GameState): Pick<Mandate, 'morale' | 'promises' | 'seen' | 'bench'> {
  // teamId -1: the first weekly check only takes note of the matches already played.
  return { morale: PEOPLE.moraleStart, promises: [], seen: { season: state.meta.season, teamId: -1, matches: 0, starts: 0 }, bench: 0 };
}

export type PromiseState = 'open' | 'kept' | 'broken';

export function promiseState(state: GameState, p: Player, x: ClientPromise): PromiseState {
  const P = PEOPLE.promises;
  const late = absoluteWeek(state) >= x.dueWeek;
  let kept: boolean;
  if (x.kind === 'squadra') kept = p.teamId !== null && p.teamId !== x.teamId;
  else if (x.kind === 'categoria') kept = p.teamId !== null && p.squad === 'senior' && levelOfClub(state, p.teamId) < x.level;
  else if (x.kind === 'stipendio') kept = p.teamId !== null && p.contract.salary >= x.salary * P.raise;
  else {
    // Playing time is judged at the end, on enough matches (few matches: nobody can complain).
    if (!late) return 'open';
    return x.matches < P.minMatches || x.starts >= x.matches * P.startsShare ? 'kept' : 'broken';
  }
  return kept ? 'kept' : late ? 'broken' : 'open';
}

const PROMISE_TEXT: Record<PromiseKind, string> = { squadra: 'una nuova squadra', minutaggio: 'più minuti in campo', categoria: 'una categoria superiore', stipendio: 'uno stipendio più alto' };

function checkPromises(state: GameState, p: Player, m: Mandate): void {
  const P = PEOPLE.promises;
  m.promises = m.promises.filter((x) => {
    const s = promiseState(state, p, x);
    if (s === 'open') return true;
    const kept = s === 'kept';
    changeTrust(m, (kept ? P.kept : P.broken).trust);
    changeMorale(m, (kept ? P.kept : P.broken).morale);
    if (!kept) gainReputation(state, P.broken.reputation, p.teamId === null ? state.agent.country : teamCountryOf(state.teams[p.teamId]));
    sendMessage(state, {
      kind: 'client',
      title: kept ? `Promessa mantenuta: ${fullName(p)}` : `Promessa non mantenuta: ${fullName(p)}`,
      text: kept ? `Gli avevi promesso ${PROMISE_TEXT[x.kind]}: ora si fida di più.` : `Gli avevi promesso ${PROMISE_TEXT[x.kind]}. È deluso, e la voce gira nell’ambiente.`,
      playerId: p.id,
    });
    return false;
  });
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface EventOption {
  id: string;
  label: string;
  hint: string;
  days?: number;
  cost?: number;
}

export interface EventInfo {
  title: string;
  text: string;
  options: EventOption[];
}

const WISH_PROMISE: Record<FamilyWish, PromiseKind> = { casa: 'squadra', soldi: 'stipendio', gioco: 'minutaggio' };
const share = (p: Player, c: { cost: number; share: number }) => Math.round((c.cost + p.contract.salary * c.share) / 10) * 10;

/** Text and choices of a situation. */
export function eventInfo(state: GameState, e: AgentEvent): EventInfo {
  const p = state.players[e.playerId];
  const name = fullName(p);
  const club = p.teamId === null ? 'il club' : state.teams[p.teamId].name;
  const E = PEOPLE.events;
  const ignore: EventOption = { id: 'ignora', label: 'Lascia correre', hint: 'Ci resterà male.' };
  const promise = (kind: PromiseKind, label: string): EventOption[] =>
    promiseObstacle(state, p, kind) === null ? [{ id: `prometti:${kind}`, label, hint: 'Lo calma subito, ma dovrai mantenere la parola.' }] : [];
  switch (e.kind) {
    case 'panchina':
      return {
        title: `${name} non gioca`,
        text: `Da settimane parte dalla panchina nel ${club} e ti chiede di fare qualcosa.`,
        options: [
          { id: 'club', label: 'Parla con il direttore sportivo', hint: 'Dipende dal vostro rapporto e dalla tua negoziazione.', days: 1 },
          { id: 'calma', label: 'Chiedigli pazienza', hint: 'Dipende dal tuo carisma.' },
          ...promise('minutaggio', 'Promettigli più minuti'),
          ...promise('squadra', 'Promettigli una nuova squadra'),
        ],
      };
    case 'infortunio':
      return {
        title: `${name} è infortunato`,
        text: p.injury ? `Dovrà saltare ancora ${p.injury.matchesRemaining} ${p.injury.matchesRemaining === 1 ? 'partita' : 'partite'}. Si aspetta di sentirti vicino.` : 'È appena rientrato da un infortunio. Si aspetta di sentirti vicino.',
        options: [
          ...(p.injury ? [{ id: 'specialista', label: 'Paga uno specialista', hint: 'Recupera prima, e lo apprezzerà molto.', cost: share(p, E.specialist) }] : []),
          { id: 'visita', label: 'Vai a trovarlo', hint: 'Un gesto che conta.', days: 1, cost: tripCost(state, p) },
          ignore,
        ],
      };
    case 'vuoleAndare':
      return {
        title: `${name} vuole andarsene`,
        text: `Non è più felice nel ${club} e chiede di cambiare squadra.`,
        options: [
          ...promise('squadra', 'Promettigli una nuova squadra'),
          { id: 'convinci', label: 'Convincilo a restare', hint: 'Dipende dal tuo carisma e da quanto è attaccato alla squadra.' },
          ignore,
        ],
      };
    case 'famiglia': {
      const wish = personalityOf(state, p).family.wish;
      const text = {
        casa: 'La famiglia lo vorrebbe più vicino a casa e insiste per un cambio di squadra.',
        soldi: 'La famiglia pensa che guadagni troppo poco e dà la colpa a te.',
        gioco: 'La famiglia è convinta che non giochi quanto merita.',
      }[wish];
      return {
        title: `La famiglia di ${name} vuole parlarti`,
        text,
        options: [
          { id: 'incontra', label: 'Incontra la famiglia', hint: 'Contano carisma e competenza legale.', days: 1, cost: tripCost(state, p) },
          ...promise(WISH_PROMISE[wish], { casa: 'Prometti una nuova squadra', soldi: 'Prometti uno stipendio migliore', gioco: 'Prometti più minuti' }[wish]),
          ignore,
        ],
      };
    }
    case 'personale':
      return {
        title: `${name} attraversa un momento difficile`,
        text: 'Problemi fuori dal campo gli tolgono il sonno. Non ne ha parlato con il club, solo con te.',
        options: [
          { id: 'aiuta', label: 'Seguilo di persona e paga un aiuto', hint: 'Non lo dimenticherà.', days: 1, cost: share(p, E.help) },
          { id: 'consiglia', label: 'Dagli un consiglio al telefono', hint: 'Dipende dal tuo carisma.' },
          ignore,
        ],
      };
    case 'scandalo':
      return {
        title: `Bufera su ${name}`,
        text: `Una lite in un locale è finita sui giornali e il ${club} è furioso.`,
        options: [
          { id: 'difendi', label: 'Difendilo pubblicamente', hint: 'Se funziona ti sarà grato; se va male ci rimetti anche tu. Contano carisma e contatti.', days: 1 },
          { id: 'scuse', label: 'Fagli chiedere scusa e pagare la multa', hint: 'Il club apprezza, lui meno.' },
          ignore,
        ],
      };
    case 'crisi':
      return crisisEventInfo(e, p);
    case 'rivale':
      return rivalEventInfo(state, e, p);
  }
}

export function openEvents(state: Pick<GameState, 'agent' | 'players'>): AgentEvent[] {
  return state.agent.events.filter((e) => state.players[e.playerId]);
}

/** Why an option cannot be chosen now (null = it can). */
export function optionObstacle(state: Pick<GameState, 'agent'>, o: EventOption): string | null {
  if ((o.days ?? 0) > state.agent.time) return 'Non hai più tempo questa settimana.';
  if ((o.cost ?? 0) > state.agent.cash) return 'Non hai abbastanza soldi.';
  return null;
}

export function resolveEvent(state: GameState, eventId: number, optionId: string): Outcome {
  const a = state.agent;
  const e = a.events.find((x) => x.id === eventId);
  const p = e && state.players[e.playerId];
  const m = e && mandateOf(state, e.playerId);
  if (!e || !p || !m) return { ok: false, reason: 'La situazione è già chiusa.' };
  const option = eventInfo(state, e).options.find((o) => o.id === optionId);
  if (!option) return { ok: false, reason: 'Scelta non più disponibile.' };
  const obstacle = optionObstacle(state, option);
  if (obstacle) return { ok: false, reason: obstacle };
  const name = fullName(p);
  a.events = a.events.filter((x) => x.id !== eventId);
  if (optionId.startsWith('prometti:')) return makePromise(state, p.id, optionId.slice(9) as PromiseKind);
  spendDays(state, option.days ?? 0);
  if (optionId !== 'ignora') practise(state, 'charisma', SKILLS.practice.event);
  if (e.kind === 'scandalo' && optionId === 'difendi') practise(state, 'marketing', SKILLS.practice.event);
  if (option.cost) book(state, optionId === 'denuncia' ? 'legal' : 'support', -option.cost, `${option.label}: ${name}`, p.id);
  if (e.kind === 'rivale') return resolveRival(state, e, p, m, optionId);
  if (e.kind === 'crisi') return resolveCrisis(state, e, p, m, optionId);
  const rng = Rng.fromSeed(`${state.meta.seed}:evento:${e.id}:${optionId}`);
  const skill = (k: 'charisma' | 'negotiation' | 'legal' | 'network') => skillOf(a, k) - AGENT.baseSkill;
  const who = personalityOf(state, p);
  const feel = (trust: number, morale: number) => {
    changeTrust(m, trust);
    changeMorale(m, morale);
  };
  const country = p.teamId === null ? a.country : teamCountryOf(state.teams[p.teamId]);
  const result = (ok: boolean, good: string, bad: string): Outcome => ({ ok: true, message: ok ? good : bad });
  switch (optionId) {
    case 'club': {
      if (p.teamId === null) return { ok: true, message: 'Nel frattempo ha lasciato il club.' };
      const ok = rng.chance(clamp(0.4 + relationOf(state, p.teamId).score * 0.003 + skill('negotiation') * 0.005, 0.1, 0.9));
      feel(ok ? 6 : -1, ok ? 12 : -2);
      remember(state, p.teamId, DIRECTORS.memory.mediation, `Sei intervenuto per ${name}.`);
      return result(ok, `Il direttore sportivo ti ascolta e parla con ${name}: si sente di nuovo considerato.`, `Il club non vuole interferenze. ${name} apprezza poco il risultato.`);
    }
    case 'calma': {
      const ok = rng.chance(clamp(0.5 + skill('charisma') * 0.007 - (who.temper - 50) * 0.004, 0.1, 0.9));
      feel(ok ? 1 : -5, ok ? 7 : -4);
      return result(ok, `${name} accetta di aspettare.`, `${name} pensa che tu non stia facendo abbastanza.`);
    }
    case 'specialista':
      if (p.injury) {
        p.injury.matchesRemaining = Math.max(1, Math.floor(p.injury.matchesRemaining * (1 - PEOPLE.events.specialist.recovery)));
      }
      feel(8, 8);
      return { ok: true, message: `${name} recupera più in fretta e ti ringrazia.` };
    case 'visita':
      feel(5, 6);
      return { ok: true, message: `${name} ha apprezzato la visita.` };
    case 'convinci': {
      const ok = rng.chance(clamp(0.4 + skill('charisma') * 0.006 + (who.loyalty - 50) * 0.005, 0.1, 0.9));
      feel(ok ? 2 : -6, ok ? 14 : -4);
      return result(ok, `${name} decide di riprovarci.`, `${name} non cambia idea e si sente poco ascoltato.`);
    }
    case 'incontra': {
      const ok = rng.chance(clamp(0.55 + skill('charisma') * 0.004 + skill('legal') * 0.005, 0.15, 0.95));
      feel(ok ? 9 : -2, ok ? 5 : -1);
      return result(ok, 'La famiglia si fida di nuovo di te.', 'La famiglia resta scettica.');
    }
    case 'aiuta':
      feel(11, 16);
      return { ok: true, message: `${name} si rimette in piedi, anche grazie a te.` };
    case 'consiglia': {
      const ok = rng.chance(clamp(0.4 + skill('charisma') * 0.007, 0.1, 0.85));
      feel(ok ? 4 : -4, ok ? 7 : -8);
      return result(ok, `Le tue parole hanno aiutato ${name}.`, `${name} si aspettava di più.`);
    }
    case 'difendi': {
      const ok = rng.chance(clamp(0.45 + skill('charisma') * 0.004 + skill('network') * 0.005, 0.1, 0.9));
      feel(ok ? 10 : 2, ok ? 6 : -4);
      gainReputation(state, ok ? 0.3 : -0.7, country);
      return result(ok, `La tua versione convince tutti: ${name} ti è grato.`, 'La difesa non regge e i giornali se la prendono anche con te.');
    }
    case 'scuse':
      feel(-2, -5);
      if (p.teamId !== null) remember(state, p.teamId, 5, `Hai gestito bene il caso ${p.lastName}.`);
      return { ok: true, message: 'Il caso si sgonfia in pochi giorni.' };
    default:
      ignored(state, e, p, m);
      return { ok: true, message: `${name} se ne ricorderà.` };
  }
}

function ignored(state: GameState, e: AgentEvent, p: Player, m: Mandate): void {
  const I = PEOPLE.events.ignored;
  const weight = e.kind === 'famiglia' ? personalityOf(state, p).family.influence / 50 : 1;
  changeTrust(m, I.trust * weight);
  changeMorale(m, I.morale);
}

/** A situation arises: the agent finds it in his mail. */
export function openEvent(state: GameState, m: Mandate, kind: AgentEventKind, extra: Pick<AgentEvent, 'rivalId'> = {}): void {
  const now = absoluteWeek(state);
  const e: AgentEvent = { id: state.agent.nextId++, kind, playerId: m.playerId, week: now, expiresWeek: now + PEOPLE.events.decideWeeks, ...extra };
  if (kind === 'scandalo') changeConduct(m, MEDIA.scandalConduct);
  state.agent.events.push(e);
  m.lastEvent = now;
  const { title, text } = eventInfo(state, e);
  sendMessage(state, { kind: 'client', title, text: `${text} Aspetta una tua decisione.`, playerId: m.playerId, eventId: e.id });
}

// ---------------------------------------------------------------------------
// Every week
// ---------------------------------------------------------------------------

/** Matches played by each club in the season (all competitions). */
function matchesByClub(state: GameState, clubs: ReadonlySet<number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const f of state.fixtures) {
    if (f.season !== state.meta.season || f.result === null) continue;
    if (clubs.has(f.homeId)) out.set(f.homeId, (out.get(f.homeId) ?? 0) + 1);
    if (clubs.has(f.awayId)) out.set(f.awayId, (out.get(f.awayId) ?? 0) + 1);
  }
  return out;
}

/** What he played and earns changes how the client feels; promises come due; situations arise. */
export function peopleWeek(state: GameState, rng: Rng): void {
  const a = state.agent;
  const now = absoluteWeek(state);
  const season = state.meta.season;
  const M = PEOPLE.morale;
  const E = PEOPLE.events;
  // Situations left without an answer.
  for (const e of a.events) {
    const p = state.players[e.playerId];
    const m = mandateOf(state, e.playerId);
    if (!p || !m || e.expiresWeek > now) continue;
    if (e.kind === 'rivale') {
      resolveRival(state, e, p, m, 'ignora');
      continue;
    }
    if (e.kind === 'crisi') {
      crisisIgnored(state, e, p, m);
      continue;
    }
    ignored(state, e, p, m);
    sendMessage(state, { kind: 'client', title: `${fullName(p)} aspettava una risposta`, text: 'Non ti sei fatto sentire: ci è rimasto male.', playerId: p.id });
  }
  a.events = a.events.filter((e) => e.expiresWeek > now && mandateOf(state, e.playerId));

  const mental = a.staff.find((s) => s.role === 'mental')?.skill ?? 0;
  const played = matchesByClub(state, new Set(a.mandates.map((m) => state.players[m.playerId]?.teamId).filter((x): x is number => x != null)));
  for (const m of a.mandates) {
    const p = state.players[m.playerId];
    if (!p || p.retired) continue;
    const who = personalityOf(state, p);
    const starts = p.stats.filter((s) => s.season === season && s.teamId === p.teamId).reduce((n, s) => n + s.starts, 0);
    const total = p.teamId === null ? 0 : (played.get(p.teamId) ?? 0);
    // A new season or a new club starts a new count.
    if (p.teamId !== m.seen.teamId) m.seen = { season, teamId: p.teamId, matches: total, starts };
    else if (m.seen.season !== season) m.seen = { season, teamId: p.teamId, matches: 0, starts: 0 };
    if (total === m.seen.matches && p.teamId === null) m.bench = 0;
    const matches = total - m.seen.matches;
    const started = Math.min(matches, starts - m.seen.starts);
    m.seen = { season, teamId: p.teamId, matches: total, starts };
    const role = p.teamId === null || p.squad === 'youth' ? null : squadRoleAt(state, p, p.teamId);
    if (p.teamId === null) changeMorale(m, M.noClub);
    else if (matches > 0 && role) {
      const k = who.priority === 'minutaggio' ? M.minutesFactor : 1;
      if (p.injury || p.suspension > 0) changeMorale(m, M.injured * matches);
      else {
        changeMorale(m, k * (started * M.started + (matches - started) * M.benched[role]));
        m.bench = started > 0 ? 0 : m.bench + matches;
        for (const x of m.promises) {
          x.matches += matches;
          x.starts += started;
        }
      }
    }
    if (p.teamId !== null && p.squad === 'senior' && p.contract.salary < fairSalary(state, p, p.teamId) * M.underpaidBelow) changeMorale(m, M.underpaid * (who.priority === 'soldi' ? 2 : 1));
    changeMorale(m, (M.rest - m.morale) * M.drift);
    if (m.morale >= M.happyFrom) changeTrust(m, M.happyTrust);
    else if (m.morale < M.unhappyBelow) changeTrust(m, M.unhappyTrust);
    checkPromises(state, p, m);

    // At most one situation at a time, with some peace between two of them.
    if (a.events.some((e) => e.playerId === p.id) || (m.lastEvent !== undefined && now - m.lastEvent < E.cooldownWeeks)) continue;
    const roll = (chance: number) => rng.chance(chance);
    if (p.injury && p.injury.matchesRemaining >= E.injury.matches) {
      if (roll(E.injury.chance)) openEvent(state, m, 'infortunio');
    } else if (p.teamId !== null && !p.loan && p.squad === 'senior' && m.morale < E.leave.morale && !m.promises.some((x) => x.kind === 'squadra')) {
      if (roll(E.leave.chance)) openEvent(state, m, 'vuoleAndare');
    } else if (role && role !== 'riserva' && !p.injury && p.suspension === 0 && m.bench >= E.bench.matches && !m.promises.some((x) => x.kind === 'minutaggio')) {
      if (roll(E.bench.chance)) openEvent(state, m, 'panchina');
    } else if (roll(E.family * (who.family.influence / 50) * (ageOf(p, season) < 23 ? 2 : 1))) openEvent(state, m, 'famiglia');
    else if (roll(E.personal * (1 - mental * STAFF.personal))) openEvent(state, m, 'personale');
    else if (p.teamId !== null && ageOf(p, season) >= AGENT.adultAge && roll(E.scandal * (who.temper / 50))) openEvent(state, m, 'scandalo');
  }
}

// ---------------------------------------------------------------------------
// Rumours
// ---------------------------------------------------------------------------

export function rumourObstacle(state: GameState, p: Player): string | null {
  const m = mandateOf(state, p.id);
  if (!m) return 'Non è un tuo assistito.';
  if (p.loan) return 'È in prestito fino a fine stagione.';
  if (justMoved(state, p)) return 'Ha cambiato squadra da poco: nessuno ci crederebbe.';
  if (m.rumorWeek !== undefined && absoluteWeek(state) - m.rumorWeek < PEOPLE.rumour.cooldownWeeks) return 'I giornali ne hanno già parlato da poco.';
  if (state.agent.time < 1) return 'Non hai più tempo questa settimana.';
  return null;
}

/** The agent feeds the press a story about a client: more clubs may show up, but his own may find out who spoke. */
export function spreadRumour(state: GameState, playerId: number): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = rumourObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  const m = mandateOf(state, playerId)!;
  const R = PEOPLE.rumour;
  const now = absoluteWeek(state);
  const net = skillOf(state.agent, 'network') - AGENT.baseSkill;
  const rng = Rng.fromSeed(`${state.meta.seed}:voce:${now}:${p.id}`);
  spendDays(state, 1);
  practise(state, 'network', SKILLS.practice.rumour);
  practise(state, 'marketing', SKILLS.practice.rumour / 2);
  const works = rng.chance(clamp(R.base + net * R.perNetwork, 0.1, 0.95));
  m.rumorWeek = now;
  if (works) state.agent.buzz = [...state.agent.buzz.filter((id) => id !== p.id), p.id];
  state.news.push({ season: state.meta.season, kind: 'rumor', text: works ? `Voci di mercato: più club seguono ${fullName(p)}` : `Voci di mercato su ${fullName(p)}, ma nessuno conferma`, teamIds: p.teamId === null ? [] : [p.teamId], playerIds: [p.id] });
  let extra = '';
  if (p.teamId !== null && rng.chance(clamp(R.traced + net * R.tracedPerNetwork, 0.05, 0.9))) {
    remember(state, p.teamId, DIRECTORS.memory.rumour, `Ha scoperto che le voci su ${p.lastName} venivano da te.`);
    changeTrust(m, R.tracedTrust);
    extra = ` Però ${state.teams[p.teamId].name} ha capito che venivano da te.`;
  }
  return { ok: true, message: (works ? `I giornali parlano di ${fullName(p)}: la prossima settimana potrebbero arrivare altri club.` : 'La notizia è passata inosservata.') + extra };
}


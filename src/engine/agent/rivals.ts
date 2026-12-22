/** Rival agents: real clients, attempts to take the user's, truces. MUTATES the state. */

import { AGENT, FEDERATION, RIVALS } from '../config';
import { generateName, REGION_BY_ID } from '../generator/regions';
import { ageOf, playerOvr } from '../ratings';
import { Rng } from '../rng';
import { OTHER_AGENT, USER_AGENT, type AgentEvent, type GameState, type Mandate, type Player, type Rival, type RivalStyle } from '../types';
import { book, changeTrust, mandateOf, practise, reputationIn, sendMessage, skillOf, spendDays } from './agent';
import { sanction } from './federation';
import { fairSalary, squadRoleAt } from './offers';
import { openEvent, type EventInfo } from './people';
import { endMandate, formatShare, isMinor, playerCountry, tripCost, type Outcome } from './recruit';
import { knowledgeOf } from './scouting';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const STYLES = Object.keys(RIVALS.styles) as RivalStyle[];

// --- Who they are ---------------------------------------------------------------

export function rivalById(state: Pick<GameState, 'agent'>, id: number | null | undefined): Rival | undefined {
  return state.agent.rivals.find((r) => r.id === id);
}

/** The player is represented by somebody else. */
export function hasOtherAgent(p: Pick<Player, 'agentId'>): boolean {
  return p.agentId != null && p.agentId !== USER_AGENT;
}

export function rivalClients(state: Pick<GameState, 'players'>, id: number): Player[] {
  return Object.values(state.players).filter((p) => p.agentId === id && !p.retired);
}

export function hasPact(state: Pick<GameState, 'agent' | 'meta'>, r: Rival): boolean {
  return (r.pactUntil ?? 0) > absoluteWeek(state);
}

export function changeRelation(r: Rival, delta: number): void {
  r.relation = clamp(r.relation + delta, -100, 100);
}

/** The rivals of a career, with their clients. */
export function createRivals(state: GameState): void {
  const rng = Rng.fromSeed(`${state.meta.seed}:rivali`);
  const rivals: Rival[] = [];
  const names = new Set<string>();
  const add = (country: string | null, reputation: number) => {
    let name: string;
    do {
      const n = generateName(rng, REGION_BY_ID[country ?? rng.pick(RIVALS.foreign.countries)] ?? REGION_BY_ID.it);
      name = `${n.firstName} ${n.lastName}`;
    } while (names.has(name));
    names.add(name);
    // Every style appears before one is repeated.
    rivals.push({ id: rivals.length + 1, name, country, style: styles[rivals.length % styles.length], reputation: Math.round(reputation), relation: 0, taken: 0, lost: 0 });
  };
  const styles = rng.shuffle([...STYLES]);
  const { local, foreign, world } = RIVALS;
  for (let i = 0; i < local.count; i++) add(state.agent.country, local.reputation[0] + ((local.reputation[1] - local.reputation[0]) * i) / (local.count - 1));
  for (const c of foreign.countries) if (c !== state.agent.country) add(c, rng.int(...foreign.reputation));
  for (let i = 0; i < world.count; i++) add(null, rng.int(...world.reputation));
  state.agent.rivals = rivals;
  fillRivals(state, rng);
}

/** Rivals take over players who already have a small agent, until their agency is full. */
export function fillRivals(state: GameState, rng: Rng): void {
  const C = RIVALS.clientOvr;
  const counts = new Map<number, number>();
  const pool: { p: Player; ovr: number; country: string }[] = [];
  for (const p of Object.values(state.players)) {
    if (p.retired || !hasOtherAgent(p)) continue;
    if (p.agentId === OTHER_AGENT) pool.push({ p, ovr: playerOvr(p), country: playerCountry(state, p) });
    else counts.set(p.agentId!, (counts.get(p.agentId!) ?? 0) + 1);
  }
  for (const r of state.agent.rivals) {
    const missing = Math.round(RIVALS.clients.base + r.reputation * RIVALS.clients.perReputation) - (counts.get(r.id) ?? 0);
    if (missing <= 0) continue;
    const centre = C.from + r.reputation * C.perReputation;
    const maxAge = RIVALS.styles[r.style].maxAge;
    const fit = pool.filter((x) => x.p.agentId === OTHER_AGENT && (r.country === null || x.country === r.country) && Math.abs(x.ovr - centre) <= C.range && ageOf(x.p, state.meta.season) <= maxAge);
    for (const x of rng.shuffle(fit).slice(0, missing)) x.p.agentId = r.id;
  }
}

/** Every summer: reputations move, grudges fade, empty places are filled. */
export function rivalsNewSeason(state: GameState): void {
  const rng = Rng.fromSeed(`${state.meta.seed}:rivali:${state.meta.season}`);
  for (const r of state.agent.rivals) {
    r.reputation = clamp(Math.round(r.reputation + rng.normal(0, RIVALS.yearlyDrift)), 8, 98);
    r.relation = Math.round(r.relation * RIVALS.relation.yearlyFade);
  }
  fillRivals(state, rng);
}

// --- They come for the clients ------------------------------------------------------

/** Mandate with another agent in its last season: only then he can be contacted by the rules. */
export function otherMandateEnding(state: Pick<GameState, 'meta'>, p: Pick<Player, 'id'>): boolean {
  return (state.meta.season + p.id) % 2 === 0;
}

/** Owed to the agent whose running mandate is broken. */
export function indemnityFor(p: Player): number {
  const I = RIVALS.indemnity;
  return Math.round(Math.max(I.min, (p.teamId === null ? 0 : p.contract.salary) * I.share) / 10) * 10;
}

/** Chance that a client leaves for the rival. */
export function leaveChance(state: GameState, m: Mandate, r: Rival, met: boolean): number {
  const L = RIVALS.leave;
  const country = playerCountry(state, state.players[m.playerId]);
  const meeting = met ? L.meeting + (skillOf(state.agent, 'charisma') - AGENT.baseSkill) * L.perCharisma : 0;
  return clamp(L.base + (m.trust - 50) * L.perTrust + (r.reputation - reputationIn(state.agent, country)) * L.perReputation + meeting, L.min, L.max);
}

function loseClient(state: GameState, p: Player, m: Mandate, r: Rival): void {
  const running = m.expiresSeason > state.meta.season;
  endMandate(state, p.id);
  p.agentId = r.id;
  r.taken++;
  r.reputation = Math.min(98, r.reputation + 1);
  state.agent.refusals[p.id] = absoluteWeek(state) + AGENT.approach.cooldownWeeks * 2;
  const paid = running && !isMinor(state, p) ? indemnityFor(p) : 0;
  book(state, 'indemnity', paid, `Indennizzo da ${r.name} per ${fullName(p)}`, p.id);
  sendMessage(state, { kind: 'mandate', title: `${fullName(p)} passa a ${r.name}`, text: `Ha scelto un altro procuratore.${paid > 0 ? ` Il mandato era ancora in corso: ti spettano ${paid.toLocaleString('it-IT')} € di indennizzo.` : ''}`, playerId: p.id });
}

export function rivalEventInfo(state: GameState, e: AgentEvent, p: Player): EventInfo {
  const r = rivalById(state, e.rivalId);
  const m = mandateOf(state, p.id);
  const name = fullName(p);
  if (!r || !m) return { title: `Un rivale cerca ${name}`, text: 'Il contatto è già finito.', options: [{ id: 'ignora', label: 'Chiudi', hint: '' }] };
  const theirs = RIVALS.styles[r.style].commission;
  const pitch: Record<RivalStyle, string> = {
    squalo: 'gli promette una squadra più importante entro pochi mesi',
    paterno: 'gli propone di seguirlo come un figlio',
    affarista: `gli chiede solo il ${formatShare(theirs)} di commissione`,
    mediatico: 'gli promette copertine e sponsor',
    talenti: 'dice di saper far crescere i giovani meglio di te',
  };
  const irregular = m.expiresSeason > state.meta.season;
  return {
    title: `${r.name} vuole portarti via ${name}`,
    text: `Lo ha chiamato e ${pitch[r.style]}.${irregular ? ' Il tuo mandato non è in scadenza: per le regole non potrebbe farlo.' : ''}`,
    options: [
      { id: 'incontra', label: `Incontra ${name}`, hint: 'Contano la sua fiducia e il tuo carisma.', days: 1, cost: tripCost(state, p) },
      ...(m.commission > theirs ? [{ id: 'abbassa', label: `Abbassa la commissione al ${formatShare(theirs)}`, hint: 'Resta di sicuro, ma guadagnerai meno sui prossimi contratti.' }] : []),
      ...(irregular ? [{ id: 'denuncia', label: 'Denuncia il rivale alla federazione', hint: 'Conta la competenza legale. Se funziona, il rivale deve fermarsi.', cost: RIVALS.complaint.cost }] : []),
      { id: 'ignora', label: 'Lascia decidere lui', hint: 'Se non si fida di te, se ne va.' },
    ],
  };
}

/** The user's answer (days and money already paid). Also called with 'ignora' when he does not answer. */
export function resolveRival(state: GameState, e: AgentEvent, p: Player, m: Mandate, optionId: string): Outcome {
  const r = rivalById(state, e.rivalId);
  const name = fullName(p);
  if (!r) return { ok: true, message: 'Il rivale si è ritirato.' };
  const rng = Rng.fromSeed(`${state.meta.seed}:rivale:${e.id}:${optionId}`);
  if (optionId === 'abbassa') {
    m.commission = Math.min(m.commission, RIVALS.styles[r.style].commission);
    changeTrust(m, RIVALS.stayedTrust);
    return { ok: true, message: `${name} resta con te, al ${formatShare(m.commission)}.` };
  }
  if (optionId === 'denuncia') {
    const C = RIVALS.complaint;
    changeRelation(r, RIVALS.relation.complaint);
    practise(state, 'legal', 1);
    if (rng.chance(Math.min(0.95, C.base + skillOf(state.agent, 'legal') * C.perLegal))) {
      r.reputation = Math.max(5, r.reputation + C.reputation);
      return { ok: true, message: `La federazione ti dà ragione: ${r.name} deve lasciare in pace ${name}.` };
    }
  }
  if (rng.chance(leaveChance(state, m, r, optionId === 'incontra'))) {
    loseClient(state, p, m, r);
    return { ok: false, reason: `${optionId === 'denuncia' ? 'La denuncia non basta. ' : ''}${name} ti lascia per ${r.name}.` };
  }
  changeTrust(m, optionId === 'incontra' ? RIVALS.stayedTrust : 0);
  return { ok: true, message: `${name} resta con te.` };
}

/** Every week: rivals look at the user's clients and at the players he is following. */
export function rivalsWeek(state: GameState, rng: Rng): void {
  const a = state.agent;
  const season = state.meta.season;
  const busy = new Set(a.events.map((e) => e.playerId));
  for (const r of a.rivals) {
    const S = RIVALS.styles[r.style];
    const works = (p: Player) => r.country === null || playerCountry(state, p) === r.country;
    // 1. The user's clients.
    if (a.mandates.length >= RIVALS.minClients && !hasPact(state, r) && rng.chance(S.steal * (1 + Math.max(0, -r.relation) / 40))) {
      const centre = RIVALS.clientOvr.from + r.reputation * RIVALS.clientOvr.perReputation;
      const targets = a.mandates.filter((m) => {
        const p = state.players[m.playerId];
        return p && !p.retired && !busy.has(p.id) && m.trust < RIVALS.safeTrust && works(p) && ageOf(p, season) <= S.maxAge && playerOvr(p) >= centre - RIVALS.clientOvr.range * 1.5 && (m.startSeason < season || state.meta.week > 26);
      });
      if (targets.length > 0) {
        const m = rng.weighted(targets, (x) => (100 - x.trust) * (x.expiresSeason <= season ? RIVALS.lastSeasonWeight : 1));
        busy.add(m.playerId);
        openEvent(state, m, 'rivale', { rivalId: r.id });
      }
    }
    // 2. Free players the user is following.
    if (r.country === a.country && rng.chance(RIVALS.signFollowed)) {
      const wanted = [...new Set([...state.shortlist, ...Object.keys(a.seen).map(Number)])]
        .map((id) => state.players[id])
        .filter((p) => p && !p.retired && p.agentId == null && ageOf(p, season) >= AGENT.minAge && ageOf(p, season) <= S.maxAge && works(p) && (state.shortlist.includes(p.id) || knowledgeOf(state, p.id) >= 1));
      if (wanted.length > 0) {
        const p = rng.pick(wanted);
        p.agentId = r.id;
        if (state.shortlist.includes(p.id)) sendMessage(state, { kind: 'info', title: `${r.name} ti ha anticipato`, text: `${fullName(p)}, che seguivi, ha firmato con lui.`, playerId: p.id });
      }
    }
  }
}

/** A client who has lost his trust finds somebody else, if a rival is interested. */
export function moveToRival(state: GameState, p: Player, rng: Rng): Rival | null {
  const country = playerCountry(state, p);
  const near = state.agent.rivals.filter((r) => (r.country === null || r.country === country) && Math.abs(RIVALS.clientOvr.from + r.reputation * RIVALS.clientOvr.perReputation - playerOvr(p)) <= RIVALS.clientOvr.range * 1.5);
  if (near.length === 0) return null;
  const r = rng.pick(near);
  p.agentId = r.id;
  r.taken++;
  return r;
}

// --- The user goes for theirs -----------------------------------------------------------

/** What makes a player listen although he already has an agent. */
export function rivalFactors(state: GameState, p: Player): { label: string; effect: number }[] {
  if (!hasOtherAgent(p)) return [];
  const A = RIVALS.approach;
  const r = rivalById(state, p.agentId);
  const out = [{ label: r ? `Ha già un procuratore: ${r.name}` : 'Ha già un procuratore', effect: A.base - (r ? RIVALS.styles[r.style].loyalty : 0) }];
  if (r) out.push({ label: 'La tua reputazione rispetto al suo procuratore', effect: clamp((reputationIn(state.agent, playerCountry(state, p)) - r.reputation) * A.perReputation, -0.2, 0.2) });
  const unhappy = p.teamId !== null && p.squad === 'senior' && (p.contract.salary < fairSalary(state, p, p.teamId) * A.underpaidBelow || squadRoleAt(state, p, p.teamId) === 'riserva');
  if (unhappy) out.push({ label: 'Non è contento di come è seguito', effect: A.unhappy });
  return out;
}

/** Consequences of meeting somebody else's client: the other agent, the federation, the indemnity. Returns a note for the user. */
export function afterRivalApproach(state: GameState, p: Player, previous: number, signed: boolean): string {
  const R = RIVALS.relation;
  const r = rivalById(state, previous);
  const regular = otherMandateEnding(state, p);
  let note = '';
  if (r) {
    if (hasPact(state, r)) {
      delete r.pactUntil;
      changeRelation(r, R.brokenPact);
      note += ` Hai rotto la tregua con ${r.name}.`;
    }
    changeRelation(r, signed ? R.stolen : R.tried);
    if (signed) {
      r.lost++;
      r.reputation = Math.max(5, r.reputation - 1);
    }
  }
  if (!regular) {
    if (signed) {
      const due = indemnityFor(p);
      book(state, 'indemnity', -due, `Indennizzo al vecchio procuratore di ${fullName(p)}`, p.id);
      note += ` Paghi ${due.toLocaleString('it-IT')} € di indennizzo.`;
    }
    const C = FEDERATION.contact;
    const found = Math.max(0.05, C.found + skillOf(state.agent, 'legal') * C.perLegal);
    if (Rng.fromSeed(`${state.meta.seed}:contatto:${absoluteWeek(state)}:${p.id}`).chance(found)) note += ` ${sanction(state, C.points, `Hai contattato ${fullName(p)} mentre aveva un mandato in corso.`)}`;
  }
  return note;
}

// --- Truces ----------------------------------------------------------------------------------

export function pactChance(state: GameState, r: Rival): number {
  const P = RIVALS.pact;
  return clamp(P.base + r.relation * P.perRelation + (skillOf(state.agent, 'charisma') - AGENT.baseSkill) * P.perCharisma, 0.02, 0.95);
}

export function pactObstacle(state: GameState, r: Rival): string | null {
  const now = absoluteWeek(state);
  if (hasPact(state, r)) return 'Siete già d’accordo.';
  if (state.agent.rivals.filter((x) => hasPact(state, x)).length >= RIVALS.pact.max) return `Puoi avere al massimo ${RIVALS.pact.max} tregue.`;
  if ((r.pactFrom ?? 0) > now) return `Ne riparlerete tra ${r.pactFrom! - now} settimane.`;
  if (state.agent.time < 1) return 'Non hai più tempo questa settimana.';
  return null;
}

/** For a year neither approaches the other's clients. */
export function proposePact(state: GameState, rivalId: number): Outcome {
  const r = rivalById(state, rivalId);
  if (!r) return { ok: false, reason: 'Procuratore non trovato.' };
  const obstacle = pactObstacle(state, r);
  if (obstacle) return { ok: false, reason: obstacle };
  const now = absoluteWeek(state);
  const chance = pactChance(state, r);
  spendDays(state, 1);
  r.pactFrom = now + RIVALS.pact.cooldownWeeks;
  if (!Rng.fromSeed(`${state.meta.seed}:tregua:${now}:${r.id}`).chance(chance)) return { ok: false, reason: `${r.name} non si fida di te.` };
  r.pactUntil = now + 52;
  changeRelation(r, RIVALS.relation.pact);
  return { ok: true, message: `Tregua con ${r.name}: per un anno non cercherà i tuoi assistiti.` };
}

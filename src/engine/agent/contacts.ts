/** Calls and lunches with sporting directors and coaches: how relations are built, and what they are for. MUTATES the state. */

import { AGENT, CONTACTS, DIRECTORS, GENERATION, SKILLS } from '../config';
import { coachName, teamCoach } from '../coach/coach';
import { squadOf } from '../league/game';
import { ageOf, playerOvr } from '../ratings';
import { Rng } from '../rng';
import { ROLES, type Coach, type ContactAction, type ContactKind, type GameState, type Player, type Role } from '../types';
import { book, clientsOf, countAction, levelIn, limitObstacle, mandateOf, practise, sendMessage, skillOf, teamCountryOf, worksIn } from './agent';
import { coachRelationOf, directorOf, relationOf, remember, rememberCoach } from './directors';
import { suspensionObstacle } from './federation';
import { interestedClubs, makeOffer, searchObstacle, squadRoleAt } from './offers';
import { changeMorale } from './people';
import type { Outcome } from './recruit';
import { observe } from './scouting';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const AREA: Record<Role, string> = { POR: 'la porta', DIF: 'la difesa', CEN: 'il centrocampo', ATT: 'l’attacco' };
const DEPARTMENT: Record<Role, string> = { POR: 'portieri', DIF: 'difensori', CEN: 'centrocampisti', ATT: 'attaccanti' };

export const CONTACT_ACTIONS: Record<ContactKind, readonly ContactAction[]> = {
  ds: ['chiama', 'pranzo', 'chiarisci', 'esigenze', 'proposta'],
  mister: ['chiama', 'pranzo', 'chiarisci', 'giovani', 'spazio'],
};
/** Actions about one of the agent's clients. */
export const ABOUT_CLIENT: readonly ContactAction[] = ['proposta', 'spazio'];
const isFavour = (x: ContactAction) => x === 'esigenze' || x === 'proposta' || x === 'giovani' || x === 'spazio';

/** `id`: the club for a director, the coach's own id for a coach. */
export function contactScore(state: Pick<GameState, 'agent'>, kind: ContactKind, id: number): number {
  return (kind === 'ds' ? relationOf(state, id) : coachRelationOf(state, id)).score;
}

export function contactName(state: GameState, kind: ContactKind, id: number): string {
  return kind === 'ds' ? directorOf(state, id).name : coachName(state.coaches[id]);
}

function clubOf(state: GameState, kind: ContactKind, id: number): number | null {
  return kind === 'ds' ? id : (state.coaches[id]?.teamId ?? null);
}

const contactKey = (kind: ContactKind, id: number, action: ContactAction) => `${kind}:${id}:${isFavour(action) ? 'favore' : 'cortesia'}`;

/** Why the agent cannot reach this person at all (null = he can). */
export function reachObstacle(state: GameState, kind: ContactKind, id: number): string | null {
  const suspended = suspensionObstacle(state);
  if (suspended) return suspended;
  if (kind === 'mister' && (!state.coaches[id] || state.coaches[id].retired)) return 'Si è ritirato.';
  const club = clubOf(state, kind, id);
  if (club === null) return 'È senza squadra: potrai sentirlo quando tornerà ad allenare.';
  const team = state.teams[club];
  const country = teamCountryOf(team);
  if (!worksIn(state.agent, country)) return 'Lavora in un paese in cui non puoi ancora operare.';
  if (team.reputation > levelIn(state.agent, country).maxClubReputation) return 'Non risponde ancora a un procuratore poco conosciuto: ti serve più reputazione.';
  return null;
}

/** Clients an action can be about. */
export function contactClients(state: GameState, kind: ContactKind, id: number, action: ContactAction): Player[] {
  const club = clubOf(state, kind, id);
  return clientsOf(state).filter((p) => (action === 'spazio' ? p.teamId === club && p.squad === 'senior' && !p.favoured : p.teamId !== club && searchObstacle(state, p) === null));
}

export function contactCost(state: GameState, kind: ContactKind, id: number, action: ContactAction): number {
  if (action !== 'pranzo' && action !== 'chiarisci') return 0;
  const club = clubOf(state, kind, id);
  return club !== null && teamCountryOf(state.teams[club]) !== state.agent.country ? CONTACTS.cost * CONTACTS.abroadFactor : CONTACTS.cost;
}

/** Why an action cannot be done now (null = it can). */
export function contactObstacle(state: GameState, kind: ContactKind, id: number, action: ContactAction): string | null {
  const reach = reachObstacle(state, kind, id);
  if (reach) return reach;
  const score = contactScore(state, kind, id);
  if (action === 'chiarisci' ? score > CONTACTS.clarify.below : score < DIRECTORS.closedBelow) return action === 'chiarisci' ? 'Non c’è niente da chiarire.' : 'Non vuole più parlare con te: prima dovete chiarirvi.';
  const needed = CONTACTS.favours[action];
  if (needed !== undefined && score < needed) return needed > 0 ? 'Vi conoscete troppo poco: serve un buon rapporto.' : 'Il vostro rapporto è troppo teso per chiedergli un favore.';
  const until = state.agent.contacts[contactKey(kind, id, action)] ?? 0;
  const wait = until - absoluteWeek(state);
  if (wait > 0) return `Lo hai sentito da poco: riprova tra ${wait} ${wait === 1 ? 'settimana' : 'settimane'}.`;
  const limit = limitObstacle(state, 'contact');
  if (limit) return limit;
  if (ABOUT_CLIENT.includes(action) && contactClients(state, kind, id, action).length === 0) return action === 'spazio' ? 'Non allena nessun tuo assistito a cui possa dare più spazio.' : 'Nessun assistito può cambiare squadra adesso.';
  if (state.agent.cash < contactCost(state, kind, id, action)) return 'Non hai abbastanza soldi.';
  return null;
}

/** Chance that it goes well. */
export function contactChance(state: GameState, kind: ContactKind, id: number, action: ContactAction, p?: Player): number {
  const C = CONTACTS;
  const score = contactScore(state, kind, id);
  const charisma = (skillOf(state.agent, 'charisma') - AGENT.baseSkill) * C.perSkill;
  const network = (skillOf(state.agent, 'network') - AGENT.baseSkill) * C.perSkill;
  const chance = {
    chiama: C.courtesy.chiama.base + charisma,
    pranzo: C.courtesy.pranzo.base + charisma,
    chiarisci: C.clarify.base + charisma,
    esigenze: 1,
    giovani: 1,
    proposta: C.proposal.base + score * C.proposal.perPoint + network,
    spazio: C.space.base + score * C.space.perPoint + charisma + (p && p.teamId !== null ? C.space.byRole[squadRoleAt(state, p, p.teamId)] : 0),
  }[action];
  return chance >= 1 ? 1 : clamp(chance, C.min, C.max);
}

/** Level a player needs to be useful to a club, by department, and the weakest department. */
export function clubNeeds(state: GameState, clubId: number): { role: Role; squad: number; starter: number }[] {
  const squad = squadOf(state, clubId);
  return ROLES.map((role) => {
    const levels = squad.filter((p) => p.role === role).map(playerOvr).sort((a, b) => b - a);
    const n = GENERATION.startersPerRole[role];
    return { role, starter: levels[n - 1] ?? 0, squad: levels[n * 2 - 1] ?? 0 };
  }).sort((a, b) => a.starter - b.starter);
}

export function contact(state: GameState, kind: ContactKind, id: number, action: ContactAction, playerId?: number): Outcome {
  if (!CONTACT_ACTIONS[kind].includes(action)) return { ok: false, reason: 'Non è una richiesta per lui.' };
  const obstacle = contactObstacle(state, kind, id, action);
  if (obstacle) return { ok: false, reason: obstacle };
  const about = ABOUT_CLIENT.includes(action) ? contactClients(state, kind, id, action).find((p) => p.id === playerId) : undefined;
  if (ABOUT_CLIENT.includes(action) && !about) return { ok: false, reason: 'Scegli uno dei tuoi assistiti.' };
  const C = CONTACTS;
  const now = absoluteWeek(state);
  const name = contactName(state, kind, id);
  const club = clubOf(state, kind, id)!;
  const team = state.teams[club];
  const feel = (change: number, text: string) => (kind === 'ds' ? remember(state, id, change, text) : rememberCoach(state, id, change, text));
  const score = contactScore(state, kind, id);
  const chance = contactChance(state, kind, id, action, about);
  const cost = contactCost(state, kind, id, action);
  const rng = Rng.fromSeed(`${state.meta.seed}:contatto:${now}:${kind}:${id}:${action}:${playerId ?? ''}`);
  const works = rng.chance(chance);
  countAction(state, 'contact');
  if (action === 'proposta') countAction(state, 'proposal');
  state.agent.contacts[contactKey(kind, id, action)] = now + (isFavour(action) ? C.favourWeeks : C.courtesyWeeks);
  if (cost > 0) book(state, 'contacts', -cost, `Pranzo con ${name} (${team.name})`);
  practise(state, 'network', SKILLS.practice.contact);

  switch (action) {
    case 'chiama':
    case 'pranzo': {
      const G = C.courtesy[action];
      if (!works) return { ok: true, message: `${name} è stato gentile, ma non è scattata nessuna intesa.` };
      // The better they know each other, the less a courtesy adds.
      feel(G.gain * (1 - Math.max(0, score) / 100), action === 'chiama' ? 'Vi siete sentiti al telefono.' : 'Avete pranzato insieme.');
      return { ok: true, message: action === 'chiama' ? `Bella telefonata con ${name}: si ricorderà di te.` : `Pranzo riuscito: ora ${name} ti conosce meglio.` };
    }
    case 'chiarisci':
      if (!works) {
        feel(C.clarify.failed, 'Un chiarimento finito male.');
        return { ok: true, message: `${name} ti ha ascoltato, ma non ha cambiato idea su di te.` };
      }
      feel(-score * C.clarify.recovers, 'Vi siete chiariti.');
      return { ok: true, message: `Vi siete chiariti: ${name} è disposto a ricominciare.` };
    case 'esigenze': {
      const needs = clubNeeds(state, club);
      sendMessage(state, {
        kind: 'info',
        title: `Che cosa cerca ${team.name}`,
        text: `${name} ti ha detto che il reparto da rinforzare per primo è ${AREA[needs[0].role]}. Livello minimo per interessare, e per giocare titolare: ${needs.map((n) => `${DEPARTMENT[n.role]} ${n.squad} e ${n.starter}`).join('; ')}.`,
        teamId: club,
      });
      return { ok: true, message: `${name} ti ha spiegato che cosa cerca: trovi tutto nella posta.` };
    }
    case 'giovani': {
      const season = state.meta.season;
      const young = Object.values(state.players)
        .filter((p) => p.teamId === club && !p.retired && mandateOf(state, p.id) === undefined && ageOf(p, season) >= AGENT.minAge && ageOf(p, season) <= C.young.maxAge)
        .map((p) => ({ p, v: p.potential + rng.normal(0, C.young.noise) }))
        .sort((x, y) => y.v - x.v)
        .slice(0, C.young.count)
        .map((x) => x.p);
      if (young.length === 0) return { ok: true, message: `${name} al momento non ha giovani da segnalarti.` };
      for (const p of young) observe(state, p.id, C.young.points);
      sendMessage(state, { kind: 'info', title: `I giovani di ${team.name}`, text: `${name} ti ha parlato dei ragazzi che lo convincono di più: ora le tue stime su di loro sono più precise.`, playerIds: young.map((p) => p.id), teamId: club });
      return { ok: true, message: `${name} ti ha parlato dei suoi giovani: li trovi nella posta.` };
    }
    case 'proposta': {
      const p = about!;
      const interest = interestedClubs(state, p).find((x) => x.clubId === club);
      if (!interest) return { ok: true, message: `${name} ti ringrazia, ma ${team.name} non ha bisogno di ${fullName(p)} o non può permetterselo.` };
      const offer = works ? makeOffer(state, p, club, p.teamId === null ? 'free' : 'transfer', interest.fee, rng) : null;
      return { ok: true, message: offer ? `${name} si fida di te: ${team.name} fa subito un’offerta per ${fullName(p)}.` : `A ${name} ${fullName(p)} piace, ma per ora non fa un’offerta.` };
    }
    case 'spazio': {
      const p = about!;
      if (!works) {
        feel(C.space.refused, `Hai insistito per far giocare ${p.lastName}.`);
        return { ok: true, message: `${name} non vuole consigli sulla formazione.` };
      }
      p.favoured = true;
      state.agent.favours.push({ playerId: p.id, coachId: id, until: now + C.space.weeks });
      const m = mandateOf(state, p.id);
      if (m) changeMorale(m, C.space.morale);
      return { ok: true, message: `${name} darà più fiducia a ${fullName(p)} per ${C.space.weeks} settimane, anche se nessuno gli garantisce il posto.` };
    }
  }
}

/** Weekly: favours that end, coaches who change club or retire. */
export function contactsWeek(state: GameState): void {
  const a = state.agent;
  const now = absoluteWeek(state);
  a.favours = a.favours.filter((f) => {
    const p = state.players[f.playerId];
    if (p && !p.retired && f.until > now && p.favoured && p.teamId !== null && teamCoach(state, p.teamId)?.id === f.coachId) return true;
    if (p) delete p.favoured;
    return false;
  });
  for (const [key, until] of Object.entries(a.contacts)) if (until <= now) delete a.contacts[key];
  for (const id of Object.keys(a.coachRelations).map(Number)) {
    const r = a.coachRelations[id];
    const coach: Coach | undefined = state.coaches[id];
    if (!coach || coach.retired) {
      delete a.coachRelations[id];
      continue;
    }
    if (coach.teamId === r.clubId) continue;
    r.clubId = coach.teamId;
    if (Math.abs(r.score) < CONTACTS.knownFrom || coach.teamId === null) continue;
    sendMessage(state, { kind: 'info', title: `${coachName(coach)} allena ${state.teams[coach.teamId].name}`, text: r.score > 0 ? 'Avete un buon rapporto: ora hai un amico in più in quel club.' : 'Non avete un buon rapporto: in quel club sarà più difficile piazzare i tuoi assistiti.', teamId: coach.teamId });
  }
}


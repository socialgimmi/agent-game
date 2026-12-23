/** Fame and conduct of the clients: performances, social networks, interviews, crises. MUTATES the state. */

import { AGENT, CONTACTS, MEDIA, SKILLS } from '../config';
import { playerSeasonTotals } from '../league/stats';
import { playerOvr } from '../ratings';
import { Rng } from '../rng';
import type { AgentEvent, GameState, InterviewTone, Mandate, Player, SocialStyle } from '../types';
import { changeTrust, mandateOf, practise, sendMessage, skillOf } from './agent';
import { remember, rememberCoachOf } from './directors';
import { changeMorale, openEvent, type EventInfo } from './people';
import type { Outcome } from './recruit';
import { absoluteWeek } from './time';

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function changeFame(m: Mandate, delta: number): void {
  m.fame = clamp(m.fame + delta, 0, 100);
}

export function changeConduct(m: Mandate, delta: number): void {
  m.conduct = clamp(m.conduct + delta, 0, 100);
}

/** Fame a player has by himself: his club, his level, how the season is going. */
export function naturalFame(state: Pick<GameState, 'teams' | 'meta'>, p: Player): number {
  const F = MEDIA.fame;
  const club = p.teamId === null ? 0 : state.teams[p.teamId].reputation * (p.squad === 'youth' ? 0.3 : 1);
  const t = playerSeasonTotals(p, state.meta.season);
  const form = t.appearances < F.minApps ? 0 : clamp(((t.goals + t.assists) / t.appearances) * F.contribution + (t.avgRating - F.rating) * F.perRating, -F.maxForm, F.maxForm);
  return clamp(club * F.perClub + Math.max(0, playerOvr(p) - F.fromOvr) * F.perOvr + form, 0, 100);
}

/** What a new client starts with. */
export function freshImage(state: Pick<GameState, 'teams' | 'meta'>, p: Player): Pick<Mandate, 'fame' | 'conduct' | 'social'> {
  return { fame: Math.round(naturalFame(state, p)), conduct: MEDIA.conductStart, social: 'normale' };
}

/** Every week fame follows performances and habits; the web can explode. */
export function mediaWeek(state: GameState, rng: Rng): void {
  const a = state.agent;
  const marketing = (skillOf(a, 'marketing') - AGENT.baseSkill) * MEDIA.fame.perMarketing;
  for (const m of a.mandates) {
    const p = state.players[m.playerId];
    if (!p || p.retired) continue;
    const S = MEDIA.social[m.social];
    const target = clamp(naturalFame(state, p) + S.fame + marketing, 0, 100);
    changeFame(m, (target - m.fame) * MEDIA.fame.drift);
    changeConduct(m, S.conduct);
    if (rng.chance(S.crisis) && !a.events.some((e) => e.playerId === p.id)) openEvent(state, m, 'crisi');
  }
}

export function setSocial(state: GameState, playerId: number, social: SocialStyle): Outcome {
  const m = mandateOf(state, playerId);
  if (!m) return { ok: false, reason: 'Non è un tuo assistito.' };
  m.social = social;
  return { ok: true, message: { riservato: 'Userà poco i social.', normale: 'Userà i social con misura.', provocatorio: 'Sui social si farà notare.' }[social] };
}

// --- Interviews --------------------------------------------------------------------

export function interviewObstacle(state: GameState, p: Player): string | null {
  const m = mandateOf(state, p.id);
  if (!m) return 'Non è un tuo assistito.';
  if (p.teamId === null) return 'È senza squadra: i giornali non sono interessati.';
  const wait = m.interviewWeek === undefined ? 0 : m.interviewWeek + MEDIA.interview.cooldownWeeks - absoluteWeek(state);
  if (wait > 0) return `Ha parlato da poco: riprova tra ${wait} ${wait === 1 ? 'settimana' : 'settimane'}.`;
  return null;
}

export function interviewChance(state: Pick<GameState, 'agent'>): number {
  const a = state.agent;
  const skill = (skillOf(a, 'marketing') + skillOf(a, 'network')) / 2 - AGENT.baseSkill;
  return clamp(MEDIA.interview.base + skill * MEDIA.interview.perSkill, 0.2, 0.95);
}

export function giveInterview(state: GameState, playerId: number, tone: InterviewTone): Outcome {
  const p = state.players[playerId];
  if (!p) return { ok: false, reason: 'Giocatore non disponibile.' };
  const obstacle = interviewObstacle(state, p);
  if (obstacle) return { ok: false, reason: obstacle };
  const m = mandateOf(state, playerId)!;
  const I = MEDIA.interview;
  const T = MEDIA.tones[tone];
  const now = absoluteWeek(state);
  const good = Rng.fromSeed(`${state.meta.seed}:intervista:${now}:${p.id}`).chance(interviewChance(state));
  practise(state, 'marketing', SKILLS.practice.media);
  m.interviewWeek = now;
  changeFame(m, good ? T.fame : I.badFame);
  changeConduct(m, good ? T.conduct : I.badConduct);
  changeMorale(m, good ? T.morale : -2);
  changeTrust(m, good ? T.trust : -2);
  remember(state, p.teamId!, good ? T.club : T.badClub, good ? `Intervista di ${p.lastName}.` : `Un’intervista di ${p.lastName} finita male.`);
  rememberCoachOf(state, p.teamId, good ? CONTACTS.memory.goodInterview : CONTACTS.memory.badInterview, good ? `Una bella intervista di ${p.lastName}.` : `Le polemiche dopo l’intervista di ${p.lastName}.`);
  if (good && tone === 'ambizione') state.agent.buzz = [...state.agent.buzz.filter((id) => id !== p.id), p.id];
  const said: Record<InterviewTone, string> = { elogio: 'parla bene del suo club', ambizione: 'dice di sognare un grande club', difesa: 'chiede più rispetto' };
  state.news.push({ season: state.meta.season, kind: 'rumor', text: `Intervista: ${fullName(p)} ${said[tone]}${good ? '' : ', e scoppia la polemica'}`, teamIds: [p.teamId!], playerIds: [p.id] });
  if (!good) return { ok: true, message: `L’intervista è andata male: le parole di ${fullName(p)} fanno discutere.` };
  return { ok: true, message: { elogio: 'Bella intervista: il club ha apprezzato.', ambizione: 'Se ne parla molto: altri club potrebbero farsi avanti, ma il suo non è contento.', difesa: `${fullName(p)} si è sentito difeso; il club un po’ meno.` }[tone] };
}

// --- Crises on the web ------------------------------------------------------------------

export function crisisEventInfo(e: AgentEvent, p: Player): EventInfo {
  const name = fullName(p);
  const what = ['Un suo commento contro i tifosi sta girando ovunque.', 'Un video girato in vacanza prima di una partita importante è diventato virale.', 'Una vecchia frase riemersa sui social ha scatenato la polemica.'];
  return {
    title: `Tempesta social su ${name}`,
    text: what[e.id % what.length],
    options: [
      { id: 'scuseSocial', label: 'Fagli pubblicare delle scuse', hint: 'Spegne il caso. Lui non ne è felice.' },
      { id: 'spiega', label: 'Spiega tutto alla stampa', hint: 'Contano marketing e contatti. Se va male, peggiora.' },
      { id: 'cavalca', label: 'Cavalca la polemica', hint: 'Più famoso, ma condotta e rapporto con il club ne risentono.' },
      { id: 'ignora', label: 'Non fare niente', hint: 'La condotta ne risente.' },
    ],
  };
}

export function resolveCrisis(state: GameState, e: AgentEvent, p: Player, m: Mandate, optionId: string): Outcome {
  const name = fullName(p);
  switch (optionId) {
    case 'scuseSocial':
      changeConduct(m, -2);
      changeMorale(m, -4);
      return { ok: true, message: 'Le scuse bastano: in pochi giorni nessuno ne parla più.' };
    case 'spiega': {
      practise(state, 'marketing', SKILLS.practice.media);
      const good = Rng.fromSeed(`${state.meta.seed}:crisi:${e.id}`).chance(interviewChance(state));
      changeConduct(m, good ? 3 : -14);
      changeFame(m, 2);
      changeTrust(m, good ? 6 : 1);
      return { ok: true, message: good ? `La tua versione convince: ${name} ne esce bene.` : 'La spiegazione alimenta la polemica.' };
    }
    case 'cavalca':
      changeFame(m, 7);
      changeConduct(m, -15);
      if (p.teamId !== null) remember(state, p.teamId, -6, `Hai alimentato la polemica su ${p.lastName}.`);
      return { ok: true, message: `Tutti parlano di ${name}, nel bene e nel male.` };
    default:
      changeConduct(m, -9);
      changeTrust(m, -3);
      return { ok: true, message: 'La polemica si spegne lentamente.' };
  }
}

export function crisisIgnored(state: GameState, e: AgentEvent, p: Player, m: Mandate): void {
  resolveCrisis(state, e, p, m, 'ignora');
  sendMessage(state, { kind: 'client', title: `La polemica su ${fullName(p)}`, text: 'Nessuno l’ha gestita: la sua immagine ne esce peggiorata.', playerId: p.id });
}

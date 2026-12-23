import { REGION_BY_ID } from '../engine/generator/regions';
import { weekDate } from '../engine/agent/time';
import type { AgentBackground, AgentSkillKey, AttributeKey, MatchEvent, Player, Role } from '../engine/types';

export const ROLE_LABEL: Record<Role, string> = { POR: 'Portiere', DIF: 'Difensore', CEN: 'Centrocampista', ATT: 'Attaccante' };

export const ATTRIBUTE_LABEL: Record<AttributeKey, string> = {
  pace: 'Velocità',
  stamina: 'Resistenza',
  strength: 'Forza',
  finishing: 'Finalizzazione',
  longShots: 'Tiro da fuori',
  heading: 'Colpo di testa',
  passing: 'Passaggio',
  vision: 'Visione di gioco',
  crossing: 'Cross',
  dribbling: 'Dribbling',
  ballControl: 'Controllo di palla',
  tackling: 'Contrasto',
  marking: 'Marcatura',
  positioning: 'Posizione',
  composure: 'Freddezza',
  diving: 'Tuffo',
  handling: 'Presa',
  reflexes: 'Riflessi',
};

export const ATTRIBUTE_SHORT: Record<AttributeKey, string> = {
  pace: 'VEL',
  stamina: 'RES',
  strength: 'FOR',
  finishing: 'FIN',
  longShots: 'TDF',
  heading: 'TES',
  passing: 'PAS',
  vision: 'VIS',
  crossing: 'CRO',
  dribbling: 'DRI',
  ballControl: 'CON',
  tackling: 'CTR',
  marking: 'MAR',
  positioning: 'POS',
  composure: 'FRE',
  diving: 'TUF',
  handling: 'PRE',
  reflexes: 'RIF',
};

export function money(x: number): string {
  const sign = x < 0 ? '−' : '';
  const a = Math.abs(x);
  if (a >= 1_000_000) return `${sign}€${(a / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1).replace('.', ',')} mln`;
  if (a >= 100_000) return `${sign}€${Math.round(a / 1_000)}k`;
  return euro(x);
}

/** Exact amount, with thousands separators. */
export function euro(x: number): string {
  return `${x < 0 ? '−' : ''}€${String(Math.round(Math.abs(x))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export function percent(x: number): string {
  return `${(Math.round(x * 1000) / 10).toString().replace('.', ',')}%`;
}

const DAY = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "19 ago 2027": first day of a week of the season. */
export function weekLabel(season: number, week: number): string {
  return DAY.format(weekDate(season, week));
}

export const LEVEL_LABEL: Record<string, string> = {
  esordiente: 'Esordiente',
  locale: 'Procuratore locale',
  nazionale: 'Procuratore nazionale',
  internazionale: 'Procuratore internazionale',
  super: 'Super-agente',
};

export const BACKGROUND_LABEL: Record<AgentBackground, string> = {
  exCalciatore: 'Ex calciatore dilettante',
  avvocato: 'Avvocato',
  commerciale: 'Commerciale',
  giornalista: 'Giornalista',
};

export const SKILL_LABEL: Record<AgentSkillKey, string> = {
  negotiation: 'Negoziazione',
  scouting: 'Scouting',
  charisma: 'Carisma',
  legal: 'Competenza legale',
  marketing: 'Marketing',
  network: 'Rete di contatti',
};

export function fullName(p: Player): string {
  return `${p.firstName} ${p.lastName}`;
}

export function shortName(p: Player): string {
  return `${p.firstName[0]}. ${p.lastName}`;
}

export function regionName(id: string): string {
  return REGION_BY_ID[id]?.name ?? id;
}

export function regionCode(id: string): string {
  return REGION_BY_ID[id]?.code ?? id;
}

export function minuteLabel(e: Pick<MatchEvent, 'minute' | 'added'>): string {
  return e.added ? `${e.minute}+${e.added}'` : `${e.minute}'`;
}

export function textRatingClass(x: number): string {
  return ratingClass(x).replace('r-', 't-');
}

export function seasonLabel(s: number): string {
  return `${s}/${String(s + 1).slice(2)}`;
}

export function signedMoney(x: number): string {
  return `${x >= 0 ? '+' : '−'}${money(Math.abs(x))}`;
}

/** CSS class for a 0-100 rating. */
export function ratingClass(x: number): string {
  if (x >= 80) return 'r-top';
  if (x >= 70) return 'r-good';
  if (x >= 60) return 'r-ok';
  if (x >= 50) return 'r-low';
  return 'r-bad';
}

/** Text without accents and capitals, for searches. */
export function plain(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

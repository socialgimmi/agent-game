import { REGION_BY_ID } from '../engine/generator/regions';
import type { AttributeKey, MatchEvent, Player, Role } from '../engine/types';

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
  if (a >= 1_000) return `${sign}€${Math.round(a / 1_000)}k`;
  return `${sign}€${Math.round(a)}`;
}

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

export const FOCUS_LABEL: Record<string, string> = {
  bilanciato: 'Bilanciato',
  tecnica: 'Tecnica',
  tiro: 'Tiro',
  difesa: 'Difesa',
  fisico: 'Fisico',
  portiere: 'Portiere',
};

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

/** "Direttore sportivo Rossi", or just the title when no real name was chosen. */
export function directorLabel(name: string): string {
  return ['Allenatore', 'Direttore sportivo', ''].includes(name.trim()) ? 'Direttore sportivo' : `Direttore sportivo ${name}`;
}

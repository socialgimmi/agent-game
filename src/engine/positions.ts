import { ALT_POSITION_CHANCE, ALT_POSITION_FIT, GENERATION, POSITION_FIT, POSITION_SHARE } from './config';
import type { Rng } from './rng';
import { POSITIONS, type Player, type Position, type Role } from './types';

/** Short Italian label of each position (as in Italian football games). */
export const POSITION_LABEL: Record<Position, string> = {
  GK: 'POR',
  LB: 'TS',
  CB: 'DC',
  RB: 'TD',
  DM: 'CDC',
  CM: 'CC',
  AM: 'COC',
  LW: 'AS',
  RW: 'AD',
  ST: 'ATT',
};

/** Full Italian name of each position. */
export const POSITION_NAME: Record<Position, string> = {
  GK: 'Portiere',
  LB: 'Terzino sinistro',
  CB: 'Difensore centrale',
  RB: 'Terzino destro',
  DM: 'Centrocampista difensivo',
  CM: 'Centrocampista centrale',
  AM: 'Centrocampista offensivo',
  LW: 'Ala sinistra',
  RW: 'Ala destra',
  ST: 'Centravanti',
};

/** Macro role of each position (used for squad depth, units and filters). */
export const POSITION_ROLE: Record<Position, Role> = {
  GK: 'POR',
  LB: 'DIF',
  CB: 'DIF',
  RB: 'DIF',
  DM: 'CEN',
  CM: 'CEN',
  AM: 'CEN',
  LW: 'ATT',
  RW: 'ATT',
  ST: 'ATT',
};

export function positionsOfRole(role: Role): Position[] {
  return POSITIONS.filter((p) => POSITION_ROLE[p] === role);
}

export function isPosition(x: string): x is Position {
  return (POSITIONS as readonly string[]).includes(x);
}

/** How well a player fits a position (1 = natural position). */
export function positionFit(p: Pick<Player, 'position' | 'altPositions'>, pos: Position): number {
  if (p.position === pos) return 1;
  const base = POSITION_FIT[p.position][pos];
  return p.altPositions?.includes(pos) ? Math.max(base, ALT_POSITION_FIT) : base;
}

/** Random position within a role, following POSITION_SHARE. */
export function randomPosition(rng: Rng, role: Role): Position {
  return rng.weighted(positionsOfRole(role), (p) => POSITION_SHARE[p]);
}

/**
 * The position of a role a squad is shortest of: target = role template ×
 * position share. Used to keep two full backs, two wingers etc. per club.
 */
export function neededPosition(squad: readonly Pick<Player, 'position'>[], role: Role): Position {
  let best = positionsOfRole(role)[0];
  let gap = -Infinity;
  for (const pos of positionsOfRole(role)) {
    const target = GENERATION.rosterTemplate[role] * POSITION_SHARE[pos];
    const have = squad.filter((p) => p.position === pos).length;
    const g = (target - have) / target;
    if (g > gap) {
      gap = g;
      best = pos;
    }
  }
  return best;
}

/**
 * Order in which a generated squad fills a role, so that the starters cover
 * a back four, a balanced midfield and the attack, then depth alternates.
 */
export const SQUAD_POSITION_ORDER: Record<Role, Position[]> = {
  POR: ['GK'],
  DIF: ['CB', 'LB', 'RB', 'CB', 'CB', 'LB', 'RB', 'CB', 'CB', 'LB'],
  CEN: ['CM', 'DM', 'AM', 'CM', 'DM', 'CM', 'AM', 'DM', 'CM', 'AM'],
  ATT: ['ST', 'LW', 'RW', 'ST', 'LW', 'RW', 'ST'],
};

export function squadPosition(role: Role, index: number): Position {
  const order = SQUAD_POSITION_ORDER[role];
  return order[index % order.length];
}

/** Closely related positions (fit ≥ 0.86), candidates for a second position. */
function relatedPositions(pos: Position): Position[] {
  if (pos === 'GK') return [];
  return POSITIONS.filter((q) => q !== pos && q !== 'GK' && POSITION_FIT[pos][q] >= 0.86);
}

/** Up to two learned positions for a new player. */
export function randomAltPositions(rng: Rng, pos: Position): Position[] {
  const out: Position[] = [];
  for (const q of rng.shuffle(relatedPositions(pos))) {
    if (out.length >= 2) break;
    if (rng.chance(ALT_POSITION_CHANCE)) out.push(q);
  }
  return out;
}

/** Positions sorted from natural to learned, for display. */
export function playerPositions(p: Pick<Player, 'position' | 'altPositions'>): Position[] {
  return [p.position, ...(p.altPositions ?? [])];
}

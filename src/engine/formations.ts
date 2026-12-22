import { FORMATION_STYLE_COEF } from './config';
import { POSITION_LABEL } from './positions';
import type { FormationId, Position, Role } from './types';

/**
 * A formation is a list of 11 slots. Each slot has the role it requires and a
 * position on a pitch drawn left-to-right as seen from the team's own goal:
 * x = 0 (own goal) .. 100 (opponent goal), y = 0 (left) .. 100 (right).
 *
 * Formations are written with tactical labels: TS/TD terzini, DC difensore
 * centrale, QS/QD quinti (esterni di una difesa a 5), MED mediano, CC
 * centrocampista centrale, ES/ED esterni di centrocampo, TRQ trequartista,
 * AS/AD ali, SP seconda punta, ATT punta. Each label gives the slot a macro
 * role (how the player feeds attack, midfield and defence) and a playing
 * position (how he is rated there, see LABEL_POS); the pitch shows the
 * position's label (POR, TS, DC, TD, CDC, CC, COC, AS, AD, ATT).
 */
export interface FormationSlot {
  /** Macro role of the slot: decides how the player feeds attack, midfield and defence. */
  role: Role;
  /** Position the slot asks for: decides the player's rating and out-of-position penalty. */
  pos: Position;
  /** Short Italian label of the position, shown on the pitch. */
  label: string;
  x: number;
  y: number;
}

const GK: FormationSlot = { role: 'POR', pos: 'GK', label: 'POR', x: 5, y: 50 };

/** Role of each label: wide midfielders and trequartisti are CEN, wingers and second strikers ATT. */
const LABEL_ROLE: Record<string, Role> = {
  TS: 'DIF', TD: 'DIF', DC: 'DIF', QS: 'DIF', QD: 'DIF',
  MED: 'CEN', CC: 'CEN', ES: 'CEN', ED: 'CEN', TRQ: 'CEN',
  AS: 'ATT', AD: 'ATT', SP: 'ATT', ATT: 'ATT',
};

/**
 * Position asked by each tactical label: wing-backs play as full backs,
 * wide midfielders as wingers, the mediano as defensive midfielder, the
 * trequartista and the second striker as attacking midfielders.
 */
const LABEL_POS: Record<string, Position> = {
  TS: 'LB', TD: 'RB', DC: 'CB', QS: 'LB', QD: 'RB',
  MED: 'DM', CC: 'CM', ES: 'LW', ED: 'RW', TRQ: 'AM',
  AS: 'LW', AD: 'RW', SP: 'AM', ATT: 'ST',
};

/** A horizontal line of players at depth x, spread evenly across the pitch. */
function line(labels: string, x: number): FormationSlot[] {
  const list = labels.split(' ');
  const n = list.length;
  return list.map((label, i) => {
    const pos = LABEL_POS[label];
    return { role: LABEL_ROLE[label], pos, label: POSITION_LABEL[pos], x, y: Math.round(((i + 1) * 100) / (n + 1)) };
  });
}

const D4 = line('TS DC DC TD', 24);
const D3 = line('DC DC DC', 24);
const D5 = line('QS DC DC DC QD', 25);

export const FORMATIONS: Record<FormationId, FormationSlot[]> = {
  // Difesa a 4
  '4-4-2': [GK, ...D4, ...line('ES CC CC ED', 52), ...line('ATT ATT', 80)],
  '4-3-3': [GK, ...D4, ...line('CC MED CC', 50), ...line('AS ATT AD', 80)],
  '4-2-3-1': [GK, ...D4, ...line('MED MED', 43), ...line('ES TRQ ED', 64), ...line('ATT', 84)],
  '4-1-4-1': [GK, ...D4, ...line('MED', 38), ...line('ES CC CC ED', 57), ...line('ATT', 83)],
  '4-5-1': [GK, ...D4, ...line('ES CC MED CC ED', 52), ...line('ATT', 82)],
  '4-3-1-2': [GK, ...D4, ...line('CC MED CC', 46), ...line('TRQ', 64), ...line('ATT ATT', 82)],
  '4-3-2-1': [GK, ...D4, ...line('CC MED CC', 45), ...line('TRQ TRQ', 65), ...line('ATT', 84)],
  '4-4-1-1': [GK, ...D4, ...line('ES CC CC ED', 50), ...line('SP', 68), ...line('ATT', 84)],
  '4-2-2-2': [GK, ...D4, ...line('MED MED', 44), ...line('TRQ TRQ', 63), ...line('ATT ATT', 82)],
  '4-1-2-1-2': [GK, ...D4, ...line('MED', 38), ...line('CC CC', 52), ...line('TRQ', 66), ...line('ATT ATT', 83)],
  '4-2-4': [GK, ...D4, ...line('CC CC', 48), ...line('AS ATT ATT AD', 78)],
  // Difesa a 3
  '3-5-2': [GK, ...D3, ...line('ES CC MED CC ED', 52), ...line('ATT ATT', 80)],
  '3-4-3': [GK, ...D3, ...line('ES CC CC ED', 52), ...line('AS ATT AD', 80)],
  '3-4-1-2': [GK, ...D3, ...line('ES CC CC ED', 50), ...line('TRQ', 66), ...line('ATT ATT', 83)],
  '3-4-2-1': [GK, ...D3, ...line('ES CC CC ED', 48), ...line('TRQ TRQ', 66), ...line('ATT', 84)],
  '3-1-4-2': [GK, ...D3, ...line('MED', 38), ...line('ES CC CC ED', 56), ...line('ATT ATT', 81)],
  '3-2-4-1': [GK, ...D3, ...line('MED MED', 42), ...line('ES TRQ TRQ ED', 63), ...line('ATT', 84)],
  '3-3-3-1': [GK, ...D3, ...line('CC MED CC', 44), ...line('AS TRQ AD', 64), ...line('ATT', 84)],
  '3-3-1-3': [GK, ...D3, ...line('CC MED CC', 46), ...line('TRQ', 62), ...line('AS ATT AD', 82)],
  '3-2-5': [GK, ...D3, ...line('MED MED', 44), ...line('AS TRQ ATT TRQ AD', 76)],
  '3-3-4': [GK, ...D3, ...line('CC MED CC', 48), ...line('AS ATT ATT AD', 79)],
  // Difesa a 5
  '5-3-2': [GK, ...D5, ...line('CC MED CC', 52), ...line('ATT ATT', 80)],
  '5-4-1': [GK, ...D5, ...line('ES CC CC ED', 52), ...line('ATT', 82)],
  '5-2-3': [GK, ...D5, ...line('CC CC', 48), ...line('AS ATT AD', 78)],
  '5-1-3-1': [GK, ...D5, ...line('MED', 40), ...line('CC TRQ CC', 58), ...line('ATT', 82)],
  '5-3-1-1': [GK, ...D5, ...line('CC MED CC', 48), ...line('SP', 66), ...line('ATT', 83)],
};

export const FORMATION_IDS = Object.keys(FORMATIONS) as FormationId[];

export function isFormation(id: string): id is FormationId {
  return Object.prototype.hasOwnProperty.call(FORMATIONS, id);
}

export function roleCounts(formation: FormationId): Record<Role, number> {
  const c: Record<Role, number> = { POR: 0, DIF: 0, CEN: 0, ATT: 0 };
  for (const s of FORMATIONS[formation]) c[s.role]++;
  return c;
}

/**
 * Style of a formation, derived from its shape: attacking players (forwards,
 * plus half of the advanced midfielders) push the attack and leave the
 * defence more exposed; defenders (plus half of the holding midfielders) do
 * the opposite; more midfielders win possession. 4-4-2 is the neutral shape.
 * Units are averages (see computeUnits), so this is the only effect of
 * piling players in one line: keep the coefficients small.
 */
export function formationStyle(formation: FormationId): { attack: number; midfield: number; defense: number } {
  let att = 0;
  let def = 0;
  let mid = 0;
  for (const s of FORMATIONS[formation]) {
    if (s.role === 'ATT') att += 1;
    if (s.role === 'DIF') def += 1;
    if (s.role === 'CEN') {
      mid += 1;
      if (s.x >= 60) att += 0.5;
      if (s.x <= 40) def += 0.5;
    }
  }
  const k = FORMATION_STYLE_COEF;
  const a = att - 2;
  const d = def - 4;
  return {
    attack: 1 + k.attackPerForward * a - k.crossPenalty * d,
    midfield: 1 + k.midfieldPerPlayer * (mid - 4),
    defense: 1 + k.defensePerDefender * d - k.crossPenalty * a,
  };
}

export const FORMATION_STYLE = Object.fromEntries(FORMATION_IDS.map((f) => [f, formationStyle(f)])) as Record<
  FormationId,
  { attack: number; midfield: number; defense: number }
>;

/** Formations grouped by the number of defenders (for menus). */
export function formationGroups(): { label: string; ids: FormationId[] }[] {
  return [
    { label: 'Difesa a 4', ids: FORMATION_IDS.filter((f) => f.startsWith('4')) },
    { label: 'Difesa a 3', ids: FORMATION_IDS.filter((f) => f.startsWith('3')) },
    { label: 'Difesa a 5', ids: FORMATION_IDS.filter((f) => f.startsWith('5')) },
  ];
}

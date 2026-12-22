import { POSITION_NAME } from '../../engine/positions';
import { POSITIONS, ROLES, type Player, type Position, type Role } from '../../engine/types';
import { ROLE_LABEL } from '../format';

/** '' = everyone, a Role = the whole department, a Position = who can play there. */
export type PositionFilterValue = '' | Role | Position;

const POS_ORDER = Object.fromEntries(POSITIONS.map((p, i) => [p, i])) as Record<Position, number>;

/** Sort key: goalkeepers first, then back to front, left to right. */
export function positionOrder(p: Player): number {
  return POS_ORDER[p.position];
}

export function matchesPosition(p: Player, f: PositionFilterValue): boolean {
  if (!f) return true;
  if ((ROLES as readonly string[]).includes(f)) return p.role === f;
  return p.position === f || !!p.altPositions?.includes(f as Position);
}

export function PositionFilter({ value, onChange }: { value: PositionFilterValue; onChange: (v: PositionFilterValue) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as PositionFilterValue)} aria-label="Ruolo" data-testid="position-filter">
      <option value="">Tutti i ruoli</option>
      <optgroup label="Reparto">
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </optgroup>
      <optgroup label="Posizione">
        {POSITIONS.map((p) => (
          <option key={p} value={p}>
            {POSITION_NAME[p]}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

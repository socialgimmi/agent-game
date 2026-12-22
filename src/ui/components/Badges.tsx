import { POSITION_LABEL, POSITION_NAME, POSITION_ROLE } from '../../engine/positions';
import { estimatePlayer, type Range } from '../../engine/agent/estimate';
import type { GameState, Player, Position } from '../../engine/types';
import { ratingClass } from '../format';

export function Ovr({ value, size }: { value: number; size?: 'lg' }) {
  return <span className={`ovr ${ratingClass(value)} ${size ?? ''}`}>{value}</span>;
}

/** Middle of the estimated range: used to sort without giving away the real value. */
export function levelOf(game: GameState, p: Player): number {
  const { ovr } = estimatePlayer(game, p);
  return (ovr.low + ovr.high) / 2;
}

function RangeBadge({ range, exact, size, title }: { range: Range; exact: boolean; size?: 'lg'; title: string }) {
  if (exact) return <Ovr value={range.high} size={size} />;
  return (
    <span className={`ovr est ${ratingClass((range.low + range.high) / 2)} ${size ?? ''}`} title={title}>
      {range.low === range.high ? range.low : `${range.low}–${range.high}`}
    </span>
  );
}

/** Current level of a player as the agent sees it: exact for his clients, a range for the others. */
export function LevelCell({ game, p, size }: { game: GameState; p: Player; size?: 'lg' }) {
  const e = estimatePlayer(game, p);
  return <RangeBadge range={e.ovr} exact={e.exact} size={size} title="Livello stimato: può essere sbagliato" />;
}

/** Middle of the estimated potential, for sorting: never the real value. */
export function potentialOf(game: GameState, p: Player): number {
  const { potential } = estimatePlayer(game, p);
  return (potential.low + potential.high) / 2;
}

export function PotentialCell({ game, p }: { game: GameState; p: Player }) {
  const { potential } = estimatePlayer(game, p);
  return (
    <span className="pot-range" title="Potenziale stimato: può essere sbagliato">
      {potential.low === potential.high ? potential.low : `${potential.low}–${potential.high}`}
    </span>
  );
}

export function RoleBadge({ role }: { role: string }) {
  return <span className={`role role-${role}`}>{role}</span>;
}

/** Playing position, coloured by its role; learned positions follow in small type. */
export function PosBadge({ pos, alt }: { pos: Position; alt?: readonly Position[] }) {
  return (
    <>
      <span className={`role role-${POSITION_ROLE[pos]}`} title={POSITION_NAME[pos]}>
        {POSITION_LABEL[pos]}
      </span>
      {alt && alt.length > 0 && (
        <span className="pos-alt" title={`Gioca anche: ${alt.map((a) => POSITION_NAME[a]).join(', ')}`}>
          {alt.map((a) => POSITION_LABEL[a]).join(' · ')}
        </span>
      )}
    </>
  );
}

export function StatusBadges({ p, season }: { p: Player; season?: number }) {
  return (
    <>
      {p.injury && (
        <span className="badge injury" title={`${p.injury.type}: ${p.injury.matchesRemaining} giornate`}>
          ✚ {p.injury.matchesRemaining}g
        </span>
      )}
      {p.suspension > 0 && <span className="badge susp">Squal. {p.suspension}</span>}
      {p.intlAway && <span className="badge loan" title="Impegnato con la nazionale in Coppa d'Africa">Nazionale</span>}
      {p.loan && <span className="badge loan">Prestito</span>}
      {p.transferListed && <span className="badge listed">In vendita</span>}
      {season !== undefined && p.squad === 'senior' && p.teamId !== null && p.contract.expiresSeason <= season && <span className="badge">Scade</span>}
    </>
  );
}

export function FitnessBar({ value }: { value: number }) {
  const v = Math.round(value);
  return (
    <span className="fitness" title={`Condizione ${v}%`}>
      <span style={{ width: `${v}%` }} className={v >= 85 ? 'ok' : v >= 70 ? 'mid' : 'low'} />
    </span>
  );
}

const LABEL = { W: 'V', D: 'N', L: 'P' } as const;
export function FormChips({ form }: { form: ('W' | 'D' | 'L')[] }) {
  return (
    <span className="form">
      {form.map((r, i) => (
        <span key={i} className={`chip-res chip-${r}`}>
          {LABEL[r]}
        </span>
      ))}
    </span>
  );
}

export function LevelDots({ level, max = 5 }: { level: number; max?: number }) {
  return (
    <span className="level-dots" title={`Livello ${level} di ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < level ? 'on' : ''} />
      ))}
    </span>
  );
}

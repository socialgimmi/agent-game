import type { ReactNode } from 'react';
import { FORMATIONS } from '../../engine/formations';
import type { FormationId } from '../../engine/types';

interface Props {
  formation: FormationId;
  renderSlot: (index: number) => ReactNode;
  onSlotClick?: (index: number) => void;
  selected?: number | null;
}

/** Simple vertical pitch: own goal at the bottom, attack upwards. */
export function Pitch({ formation, renderSlot, onSlotClick, selected }: Props) {
  const slots = FORMATIONS[formation];
  // Slot width depends on how many players share the same line.
  const perLine = (x: number) => slots.filter((s) => s.x === x).length;
  return (
    <div className="pitch" data-testid="pitch">
      <div className="pitch-line half" />
      <div className="pitch-circle" />
      <div className="pitch-box top" />
      <div className="pitch-box bottom" />
      {slots.map((s, i) => (
        <button
          key={i}
          type="button"
          className={`slot ${selected === i ? 'selected' : ''}`}
          style={{
            top: `${100 - s.x * 0.9 - 6}%`,
            left: `${s.y}%`,
            width: `${Math.min(25, 100 / (perLine(s.x) + 1) - 1.5)}%`,
          }}
          onClick={() => onSlotClick?.(i)}
          data-testid={`slot-${i}`}
        >
          <span className="slot-label">{s.label}</span>
          {renderSlot(i)}
        </button>
      ))}
    </div>
  );
}

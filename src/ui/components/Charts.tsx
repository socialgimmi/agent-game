import { useState } from 'react';

/**
 * Single-series line chart (e.g. OVR by season): 2px line, 8px markers,
 * recessive grid, crosshair + tooltip on hover. One series: no legend, the
 * card title names it.
 */
export function LineChart({ points, format = (v) => String(v), height = 180 }: { points: { label: string; value: number }[]; format?: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return <p className="muted small">Nessun dato.</p>;
  const W = 560;
  const H = height;
  const pad = { l: 34, r: 14, t: 12, b: 26 };
  const vals = points.map((p) => p.value);
  const lo = Math.floor((Math.min(...vals) - 3) / 5) * 5;
  const hi = Math.ceil((Math.max(...vals) + 3) / 5) * 5;
  const x = (i: number) => pad.l + (points.length === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (points.length - 1));
  const y = (v: number) => pad.t + ((hi - v) * (H - pad.t - pad.b)) / Math.max(1, hi - lo);
  const ticks = Array.from({ length: Math.floor((hi - lo) / 5) + 1 }, (_, i) => lo + i * 5).filter((_, i, a) => a.length <= 6 || i % 2 === 0);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.value)}`).join(' ');
  const area = `${d} L ${x(points.length - 1)} ${H - pad.b} L ${x(0)} ${H - pad.b} Z`;
  return (
    <div style={{ position: 'relative' }} onMouseLeave={() => setHover(null)}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Andamento">
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="axis-label" x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <text key={p.label} className="axis-label" x={x(i)} y={H - 6} textAnchor="middle">
            {p.label}
          </text>
        ))}
        <path className="series-area" d={area} />
        <path className="series" d={d} />
        {hover !== null && <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />}
        {points.map((p, i) => (
          <circle key={i} className="dot" cx={x(i)} cy={y(p.value)} r={hover === i ? 6 : 4} />
        ))}
        {points.map((_, i) => (
          <rect
            key={`hit-${i}`}
            x={x(i) - (W - pad.l - pad.r) / Math.max(1, points.length - 1) / 2}
            y={0}
            width={(W - pad.l - pad.r) / Math.max(1, points.length - 1)}
            height={H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(points[hover].value) / H) * 100}%` }}>
          <b>{points[hover].label}</b> · {format(points[hover].value)}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars for a few magnitudes; value labels in text colour. */
export function BarList({ rows, max, kind, format }: { rows: { label: string; value: number }[]; max: number; kind: 'in' | 'out'; format: (v: number) => string }) {
  return (
    <div className="barlist">
      {rows.map((r) => (
        <div key={r.label} className="bl-row" title={`${r.label}: ${format(r.value)}`}>
          <span className="muted">{r.label}</span>
          <span className="bl-track">
            <span className={`bl-fill ${kind}`} style={{ display: 'block', width: `${max > 0 ? Math.max(0.5, (100 * r.value) / max) : 0}%` }} />
          </span>
          <span className="num">{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

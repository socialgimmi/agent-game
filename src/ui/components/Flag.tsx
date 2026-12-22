import { REGION_BY_ID } from '../../engine/generator/regions';

const STAR = 'M0 -5 L1.5 -1.6 L5 -1.6 L2.2 0.7 L3.2 4.3 L0 2.2 L-3.2 4.3 L-2.2 0.7 L-5 -1.6 L-1.5 -1.6 Z';

/** Simplified national flag (stripes + main symbol). */
export function Flag({ regionId, size = 18, title = true }: { regionId: string; size?: number; title?: boolean }) {
  const region = REGION_BY_ID[regionId];
  if (!region) return null;
  const f = region.flag;
  const W = 30;
  const H = 20;
  const ratios = f.ratios ?? f.stripes.map(() => 1);
  const total = ratios.reduce((a, b) => a + b, 0);
  const span = f.dir === 'h' ? H : W;
  const starts = ratios.map((_, i) => (span * ratios.slice(0, i).reduce((a, b) => a + b, 0)) / total);
  const stripes = f.stripes.map((c, i) => {
    const pos = starts[i];
    const len = (span * ratios[i]) / total;
    return f.dir === 'h' ? <rect key={i} x={0} y={pos} width={W} height={len + 0.2} fill={c} /> : <rect key={i} x={pos} y={0} width={len + 0.2} height={H} fill={c} />;
  });
  const sc = f.symbolColor ?? '#ffffff';
  let symbol = null;
  switch (f.symbol) {
    case 'circle':
      symbol = <circle cx={(W * ratios[0]) / total} cy={H / 2} r={4} fill={sc} />;
      break;
    case 'cross':
      symbol = (
        <g fill={sc}>
          <rect x={13} y={4} width={4} height={12} />
          <rect x={9} y={8} width={12} height={4} />
        </g>
      );
      break;
    case 'stgeorge':
      symbol = (
        <g fill={sc}>
          <rect x={12.5} y={0} width={5} height={H} />
          <rect x={0} y={7.5} width={W} height={5} />
        </g>
      );
      break;
    case 'nordic':
      symbol = (
        <g>
          <rect x={8} y={0} width={5} height={H} fill={sc} />
          <rect x={0} y={7.5} width={W} height={5} fill={sc} />
          {f.symbolColor2 && (
            <>
              <rect x={9.4} y={0} width={2.2} height={H} fill={f.symbolColor2} />
              <rect x={0} y={8.9} width={W} height={2.2} fill={f.symbolColor2} />
            </>
          )}
        </g>
      );
      break;
    case 'diamond':
      symbol = (
        <g>
          <path d="M15 2.5 L27 10 L15 17.5 L3 10 Z" fill={sc} />
          <circle cx={15} cy={10} r={4.2} fill={f.symbolColor2 ?? '#002776'} />
        </g>
      );
      break;
    case 'star':
      symbol = <path transform={`translate(15 10.3) scale(${f.dir === 'v' ? 0.75 : 1.05})`} d={STAR} fill={sc} />;
      break;
    case 'canton':
      symbol = (
        <g>
          <rect x={0} y={0} width={11.1} height={11.1} fill="#0d5eaf" />
          <rect x={4.4} y={0} width={2.2} height={11.1} fill={sc} />
          <rect x={0} y={4.4} width={11.1} height={2.2} fill={sc} />
        </g>
      );
      break;
    case 'crescent':
      symbol = (
        <g>
          <circle cx={11} cy={10} r={5} fill={sc} />
          <circle cx={12.3} cy={10} r={4} fill={f.stripes[0]} />
          <path transform="translate(17.6 10) scale(0.55)" d={STAR} fill={sc} />
        </g>
      );
      break;
    case 'sun':
      symbol = <circle cx={15} cy={10} r={2.8} fill={sc} />;
      break;
    case 'checker':
      symbol = (
        <g>
          {[0, 1, 2].flatMap((r) =>
            [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={12 + c * 2} y={6 + r * 2} width={2} height={2} fill={(r + c) % 2 === 0 ? sc : '#ffffff'} />),
          )}
        </g>
      );
      break;
  }
  return (
    <svg className="flag" viewBox={`0 0 ${W} ${H}`} width={size} height={(size * H) / W} role="img" aria-label={region.name}>
      {title && <title>{region.name}</title>}
      <clipPath id={`flag-${regionId}`}>
        <rect width={W} height={H} rx={2.5} />
      </clipPath>
      <g clipPath={`url(#flag-${regionId})`}>
        {stripes}
        {symbol}
      </g>
      <rect width={W} height={H} rx={2.5} fill="none" stroke="#000" strokeOpacity="0.15" />
    </svg>
  );
}

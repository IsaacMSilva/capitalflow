import { useId, useMemo, useState, type PointerEvent } from 'react';

export interface Series {
  name: string;
  color: string;
  values: number[];
  /** Área preenchida embaixo da linha. */
  fill?: boolean;
  dashed?: boolean;
}

interface LineProps {
  series: Series[];
  /** Rótulo de cada ponto do eixo X (mesmo tamanho das séries). */
  labels: string[];
  format: (n: number) => string;
  height?: number;
  /** Quantos rótulos mostrar no eixo X. */
  ticks?: number;
  ariaLabel: string;
  /** Eixo Y começando no zero (bom para saldos; ruim para preços, que ficariam achatados). */
  fromZero?: boolean;
}

const W = 640;

function niceTicks(min: number, max: number, count = 4) {
  if (min === max) return [min];
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

/** Gráfico de linhas/áreas em SVG com cursor que mostra os valores do ponto. */
export function LineChart({ series, labels, format, height = 260, ticks = 6, ariaLabel, fromZero = false }: LineProps) {
  const id = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;
  const pad = { l: 64, r: 16, t: 14, b: 28 };
  const H = height;

  const { min, max, yTicks } = useMemo(() => {
    const all = series.flatMap((s) => s.values).filter(Number.isFinite);
    let lo = Math.min(...all);
    let hi = Math.max(...all);
    if (fromZero && lo >= 0) lo = 0;
    else {
      const m = (hi - lo) * 0.08 || Math.abs(hi) * 0.02 || 1;
      lo -= m;
      hi += m;
    }
    const t = niceTicks(lo, hi);
    return { min: lo, max: hi, yTicks: t };
  }, [series, fromZero]);

  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const xTickIdx = n <= ticks ? labels.map((_, i) => i) : Array.from({ length: ticks }, (_, k) => Math.round((k * (n - 1)) / (ticks - 1)));

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          {series.map((s, k) => (
            <linearGradient key={k} id={`${id}-${k}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={s.color} stopOpacity="0.28" />
              <stop offset="1" stopColor={s.color} stopOpacity="0.02" />
            </linearGradient>
          ))}
        </defs>
        {yTicks.map((t) => (
          <g key={t} className="chart-grid">
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{format(t)}</text>
          </g>
        ))}
        {xTickIdx.map((i) => (
          <text key={i} className="chart-x" x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{labels[i]}</text>
        ))}
        {series.map((s, k) =>
          s.fill ? <path key={`a${k}`} className="chart-area" d={`${path(s.values)} L${x(n - 1)} ${y(min)} L${x(0)} ${y(min)}Z`} fill={`url(#${id}-${k})`} /> : null,
        )}
        {series.map((s, k) => (
          <path key={`l${k}`} className="chart-line" d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2.4"
            strokeDasharray={s.dashed ? '5 5' : undefined} pathLength={s.dashed ? undefined : 1} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {hover !== null && (
          <g className="chart-cursor">
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />
            {series.map((s, k) => <circle key={k} cx={x(hover)} cy={y(s.values[hover]!)} r="4.5" fill={s.color} />)}
          </g>
        )}
      </svg>
      <figcaption className="chart-legend">
        {hover !== null ? <b className="chart-when">{labels[hover]}</b> : null}
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} className={s.dashed ? 'dashed' : ''} />
            {s.name}
            {hover !== null && <strong>{format(s.values[hover]!)}</strong>}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export interface Slice {
  label: string;
  value: number;
  color: string;
}

/** Rosca de alocação. O centro mostra o total ou a fatia apontada. */
export function Donut({ slices, format, center }: { slices: Slice[]; format: (n: number) => string; center: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const R = 70;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const active = hover === null ? null : slices[hover];
  return (
    <div className="donut">
      <svg viewBox="0 0 180 180" role="img" aria-label={`Alocação: ${slices.map((s) => `${s.label} ${((s.value / total) * 100).toFixed(1)}%`).join(', ')}`}>
        <circle cx="90" cy="90" r={R} fill="none" stroke="var(--line)" strokeWidth="22" />
        {total > 0 &&
          slices.map((s, i) => {
            const len = (s.value / total) * C;
            const el = (
              <circle key={s.label} cx="90" cy="90" r={R} fill="none" stroke={s.color} strokeWidth={hover === i ? 28 : 22}
                strokeDasharray={`${Math.max(len - 1.5, 0)} ${C}`} strokeDashoffset={-acc} transform="rotate(-90 90 90)"
                className="donut-slice" style={{ animationDelay: `${i * 70}ms` }}
                onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
            );
            acc += len;
            return el;
          })}
        <text x="90" y="84" textAnchor="middle" className="donut-label">{active ? active.label : center}</text>
        <text x="90" y="104" textAnchor="middle" className="donut-value">{format(active ? active.value : total)}</text>
      </svg>
      <ul className="donut-legend">
        {slices.map((s, i) => (
          <li key={s.label} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} className={hover === i ? 'on' : ''}>
            <i style={{ background: s.color }} />
            <span>{s.label}</span>
            <b>{total ? ((s.value / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : 0}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Barras verticais pequenas (ex.: IPCA de cada mês). Valores negativos descem a partir da linha do zero. */
export function MiniBars({ values, labels, format, ariaLabel }: { values: number[]; labels: string[]; format: (n: number) => string; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const pos = Math.max(0, ...values);
  const neg = Math.max(0, ...values.map((v) => -v));
  const span = pos + neg || 1;
  const zero = (neg / span) * 100; // distância da linha do zero até a base, em %
  return (
    <div className="minibars" role="img" aria-label={ariaLabel}>
      <div className="minibars-plot">
        {neg > 0 && <i className="minibars-zero" style={{ bottom: `${zero}%` }} />}
        {values.map((v, i) => (
          <span key={i} className={`minibar-col ${hover === i ? 'on' : ''}`} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
            <span
              className={`minibar ${v < 0 ? 'neg' : ''}`}
              style={{
                height: `${Math.max((Math.abs(v) / span) * 100, 1.5)}%`,
                ...(v < 0 ? { top: `${100 - zero}%` } : { bottom: `${zero}%` }),
                animationDelay: `${i * 40}ms`,
              }}
            />
            {hover === i && <em>{labels[i]}: {format(v)}</em>}
          </span>
        ))}
      </div>
      <div className="minibars-x"><span>{labels[0]}</span><span>{labels.at(-1)}</span></div>
    </div>
  );
}

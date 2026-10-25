import { useId, useMemo, useRef, useState } from 'react';
import { fmtDate, fmtDateTime } from '../lib/format.js';

/**
 * Lightweight SVG charts. No chart library: they only need to draw what CareCall shows —
 * vitals over time against a normal range, and grouped/stacked bars for dashboards.
 */

function niceRange(min, max, pad = 0.08) {
  if (min === max) return [min - 1, max + 1];
  const span = max - min;
  return [min - span * pad, max + span * pad];
}

function ticks(min, max, count = 4) {
  const step = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(step));
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= step) ?? step;
  const start = Math.ceil(min / nice) * nice;
  const out = [];
  for (let v = start; v <= max + 1e-9; v += nice) out.push(Math.round(v * 100) / 100);
  return out;
}

/**
 * series: [{ label, color, points: [{ t: ISO, y: number }] }]
 * band: [low, high] shaded "normal range"
 */
export function LineChart({ series, band, height = 220, unit = '', ariaLabel, yDomain }) {
  const id = useId();
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const width = 640;
  const m = { t: 12, r: 14, b: 26, l: 40 };
  const all = series.flatMap((s) => s.points);

  const { x, y, yTicks, xTicks } = useMemo(() => {
    if (!all.length) return {};
    const ts = all.map((p) => new Date(p.t).getTime());
    const ys = all.map((p) => p.y).concat(band ?? []);
    const [t0, t1] = [Math.min(...ts), Math.max(...ts)];
    const [y0, y1] = yDomain ?? niceRange(Math.min(...ys), Math.max(...ys));
    const xs = (t) => m.l + ((t - t0) / Math.max(1, t1 - t0)) * (width - m.l - m.r);
    const yScale = (v) => m.t + (1 - (v - y0) / (y1 - y0)) * (height - m.t - m.b);
    const xt = [];
    const days = (t1 - t0) / 86_400_000;
    const n = Math.min(5, Math.max(2, Math.round(days)));
    for (let i = 0; i <= n; i++) xt.push(t0 + ((t1 - t0) * i) / n);
    return { x: xs, y: yScale, yTicks: ticks(y0, y1), xTicks: xt };
  }, [all, band, height, yDomain]);

  if (!all.length) {
    return (
      <div className="empty small" style={{ height }}>
        No readings yet
      </div>
    );
  }

  const onMove = (e) => {
    const rect = ref.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    let best = null;
    for (const s of series) {
      for (const p of s.points) {
        const d = Math.abs(x(new Date(p.t).getTime()) - px);
        if (!best || d < best.d) best = { d, p, s };
      }
    }
    setHover(best);
  };

  return (
    <div style={{ position: 'relative' }}>
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label={ariaLabel}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        style={{ display: 'block', touchAction: 'pan-y' }}
      >
        <title>{ariaLabel}</title>
        {band && (
          <rect x={m.l} width={width - m.l - m.r} y={y(band[1])} height={Math.max(0, y(band[0]) - y(band[1]))} fill="var(--ok-soft)" opacity="0.7" />
        )}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={width - m.r} y1={y(v)} y2={y(v)} stroke="var(--chart-grid)" />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">
              {v}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--ink-3)">
            {fmtDate(t)}
          </text>
        ))}
        {series.map((s, i) => {
          const pts = s.points.map((p) => [x(new Date(p.t).getTime()), y(p.y)]);
          const d = pts.map(([px, py], j) => `${j ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
          return (
            <g key={s.label}>
              <path d={d} fill="none" stroke={s.color ?? `var(--chart-${i + 1})`} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
              {pts.length <= 40 &&
                pts.map(([px, py], j) => <circle key={j} cx={px} cy={py} r="2.6" fill={s.color ?? `var(--chart-${i + 1})`} />)}
            </g>
          );
        })}
        {hover && (
          <g pointerEvents="none">
            <line x1={x(new Date(hover.p.t).getTime())} x2={x(new Date(hover.p.t).getTime())} y1={m.t} y2={height - m.b} stroke="var(--line-strong)" strokeDasharray="3 3" />
            <circle cx={x(new Date(hover.p.t).getTime())} cy={y(hover.p.y)} r="5" fill="var(--surface)" stroke={hover.s.color ?? 'var(--chart-1)'} strokeWidth="2.5" />
          </g>
        )}
      </svg>
      {hover && (
        <div
          id={id}
          className="small"
          style={{
            position: 'absolute',
            top: 0,
            left: `${(x(new Date(hover.p.t).getTime()) / width) * 100}%`,
            transform: `translateX(${x(new Date(hover.p.t).getTime()) > width * 0.7 ? '-105%' : '8px'})`,
            background: 'var(--ink)',
            color: 'var(--bg)',
            padding: '6px 10px',
            borderRadius: 8,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <strong>
            {hover.p.y}
            {unit && ` ${unit}`}
          </strong>{' '}
          {series.length > 1 && <span style={{ opacity: 0.75 }}>{hover.s.label} · </span>}
          <span style={{ opacity: 0.75 }}>{fmtDateTime(hover.p.t)}</span>
        </div>
      )}
      {series.length > 1 && (
        <div className="row wrap small" style={{ marginTop: 6, '--gap': '14px' }}>
          {series.map((s, i) => (
            <span key={s.label} className="row" style={{ '--gap': '6px' }}>
              <span style={{ width: 12, height: 3, borderRadius: 2, background: s.color ?? `var(--chart-${i + 1})` }} />
              {s.label}
            </span>
          ))}
          {band && (
            <span className="row muted" style={{ '--gap': '6px' }}>
              <span style={{ width: 12, height: 10, borderRadius: 2, background: 'var(--ok-soft)' }} />
              Healthy range
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Stacked bar chart. data: [{ label, values: { key: number } }], keys: [{ key, label, color }]
 */
export function BarChart({ data, keys, height = 220, format = (v) => v, ariaLabel }) {
  const [hover, setHover] = useState(null);
  const width = 640;
  const m = { t: 12, r: 10, b: 28, l: 52 };
  const totals = data.map((d) => keys.reduce((s, k) => s + (d.values[k.key] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const yT = ticks(0, max * 1.08, 4);
  const top = Math.max(max * 1.08, yT.at(-1) ?? max);
  const y = (v) => m.t + (1 - v / top) * (height - m.t - m.b);
  const band = (width - m.l - m.r) / data.length;
  const barW = Math.min(46, band * 0.62);

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={ariaLabel} style={{ display: 'block' }}>
        <title>{ariaLabel}</title>
        {yT.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={width - m.r} y1={y(v)} y2={y(v)} stroke="var(--chart-grid)" />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">
              {format(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = m.l + band * i + band / 2;
          let acc = 0;
          return (
            <g key={d.label} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={cx - band / 2} y={m.t} width={band} height={height - m.t - m.b} fill={hover === i ? 'var(--surface-sunk)' : 'transparent'} />
              {keys.map((k, ki) => {
                const v = d.values[k.key] ?? 0;
                const y1 = y(acc + v);
                const h = y(acc) - y1;
                acc += v;
                return h > 0 ? <rect key={k.key} x={cx - barW / 2} y={y1} width={barW} height={h} rx={ki === keys.length - 1 ? 3 : 0} fill={k.color ?? `var(--chart-${ki + 1})`} /> : null;
              })}
              <text x={cx} y={height - 8} textAnchor="middle" fontSize="11" fill="var(--ink-3)">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          className="small"
          style={{
            position: 'absolute',
            top: 0,
            left: `${((m.l + band * hover + band / 2) / width) * 100}%`,
            transform: 'translateX(-50%)',
            background: 'var(--ink)',
            color: 'var(--bg)',
            padding: '6px 10px',
            borderRadius: 8,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <strong>{data[hover].label}</strong>
          {keys.map((k) => (
            <div key={k.key}>
              {k.label}: {format(data[hover].values[k.key] ?? 0)}
            </div>
          ))}
        </div>
      )}
      {keys.length > 1 && (
        <div className="row wrap small" style={{ marginTop: 6, '--gap': '14px' }}>
          {keys.map((k, i) => (
            <span key={k.key} className="row" style={{ '--gap': '6px' }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: k.color ?? `var(--chart-${i + 1})` }} />
              {k.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tiny inline trend line for tiles. */
export function Sparkline({ values, width = 120, height = 34, color = 'var(--brand)' }) {
  if (!values || values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (width - 4) + 2).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Horizontal bar list — good for "top conditions" style rankings. */
export function BarList({ items, valueLabel = (v) => v }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="list" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.map((i) => (
        <li key={i.label} style={{ border: 0, padding: 0 }}>
          <div className="row between small" style={{ marginBottom: 4 }}>
            <span className="strong">{i.label}</span>
            <span className="muted num">{valueLabel(i.value)}</span>
          </div>
          <div className="meter">
            <span style={{ width: `${(i.value / max) * 100}%`, background: i.color ?? 'var(--brand)' }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

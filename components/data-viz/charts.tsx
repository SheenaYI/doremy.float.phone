'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';
import styles from './charts.module.css';

export type ChartPoint = { label: string; value: number; color?: string };
const safe = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0;
const pct = (n: number) => Math.min(100, safe(n));
export const VIZ_COLORS = ['#729e8b', '#9bbdc3', '#c4af88', '#7eada4'];

export function Metric({ value, unit, label, children }: { value: ReactNode; unit?: string; label?: string; children?: ReactNode }) {
  return <div className={styles.metric}>{label && <span>{label}</span>}<div><strong>{value}</strong>{unit && <small>{unit}</small>}</div>{children}</div>;
}

export function Sparkline({ points, label, area = false }: { points: ChartPoint[]; label: string; area?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (!points.length) return <ChartEmpty label="还没有趋势记录" />;
  const max = Math.max(1, ...points.map(p => safe(p.value)));
  const coords = points.map((p, i) => `${points.length > 1 ? 4 + i / (points.length - 1) * 232 : 120},${62 - safe(p.value) / max * 52}`);
  return <svg className={styles.spark} viewBox="0 0 240 72" role="img" aria-label={label}>
    <title>{points.map(p => `${p.label}：${p.value}`).join('；')}</title>
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
    {area && <polygon points={`4,72 ${coords.join(' ')} 236,72`} fill={`url(#${id})`}/>}
    <polyline points={coords.join(' ')} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>;
}

export function CapsuleBar({ points, label, onSelect, formatValue = String, compact = false }: { points: ChartPoint[]; label: string; onSelect?: (point: ChartPoint, index: number) => void; formatValue?: (value: number) => string; compact?: boolean }) {
  const max = Math.max(1, ...points.map(p => safe(p.value)));
  const Tag = onSelect ? 'button' : 'div';
  if (!points.length) return <ChartEmpty label="还没有记录" />;
  return <div className={styles.bars} data-compact={compact} role="group" aria-label={label}>{points.map((p, i) => <Tag key={`${p.label}-${i}`} className={styles.barItem} onClick={onSelect ? () => onSelect(p, i) : undefined} aria-label={`${p.label}：${formatValue(p.value)}`} title={`${p.label} · ${formatValue(p.value)}`}>
    <span className={styles.barTrack}><i style={{ height: `${safe(p.value) / max * 100}%`, background: p.color || (i === points.length - 1 ? 'var(--viz-accent,#729e8b)' : 'var(--viz-secondary,#abcabc)') }}/></span><small>{p.label}</small>
  </Tag>)}</div>;
}

export function MultiRing({ rings, label, children }: { rings: ChartPoint[]; label: string; children?: ReactNode }) {
  const shown = rings.slice(0, 4);
  return <div className={styles.rings}><svg viewBox="0 0 140 140" role="img" aria-label={label}><title>{shown.map(r => `${r.label}：${Math.round(pct(r.value))}%`).join('；') || '暂无进度'}</title>{shown.map((r, i) => {
    const radius = 60 - i * 13, length = 2 * Math.PI * radius;
    return <g key={`${r.label}-${i}`} fill="none" strokeWidth="8.5"><circle cx="70" cy="70" r={radius} stroke="var(--viz-track,#e5eeea)"/><circle cx="70" cy="70" r={radius} stroke={r.color || VIZ_COLORS[i]} strokeDasharray={`${length * pct(r.value) / 100} ${length}`} strokeLinecap="round" transform="rotate(-90 70 70)"/></g>;
  })}</svg>{children && <div className={styles.ringCenter}>{children}</div>}</div>;
}

export function SegmentedProgress({ value, label, segments = 18 }: { value: number; label: string; segments?: number }) {
  const count = Math.max(1, Math.min(40, Math.floor(segments)));
  return <div className={styles.segments} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct(value))} aria-valuemin={0} aria-valuemax={100}>{Array.from({ length: count }, (_, i) => <i key={i} style={{ background: pct(value) >= (i + 1) / count * 100 ? 'var(--viz-accent,#729e8b)' : undefined }}/>)}</div>;
}

export function HeatmapCalendar({ points, label, onSelect }: { points: ChartPoint[]; label: string; onSelect?: (point: ChartPoint) => void }) {
  const max = Math.max(1, ...points.map(p => safe(p.value)));
  return <div><div className={styles.heatmap} role="group" aria-label={label}>{points.map(p => <button type="button" key={p.label} title={`${p.label} · ${p.value} 条记录`} aria-label={`${p.label}，${p.value} 条记录`} onClick={onSelect ? () => onSelect(p) : undefined} disabled={!onSelect} style={{ '--heat-level': p.value > 0 ? .25 + safe(p.value) / max * .75 : 0 } as CSSProperties}/>)}</div><div className={styles.legend}><span>少</span>{[0, .25, .5, .75, 1].map(v => <i key={v} style={{ '--heat-level': v } as CSSProperties}/>)}<span>多</span></div></div>;
}

export function Timeline({ items, empty = '还没有留下记录' }: { items: { id: string; date: string; title: string; detail?: ReactNode }[]; empty?: string }) {
  if (!items.length) return <ChartEmpty label={empty}/>;
  return <ol className={styles.timeline}>{items.map(item => <li key={item.id}><time>{item.date}</time><strong>{item.title}</strong>{item.detail && <div>{item.detail}</div>}</li>)}</ol>;
}

/** Decorative only; never implies that heart rate or health data has been measured. */
export function Waveform() {
  return <svg className={styles.wave} viewBox="0 0 180 64" aria-hidden="true"><path d="M1 34h30l11-15 12 31L69 5l16 58 16-29h78" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
export function ChartEmpty({ label }: { label: string }) { return <p className={styles.empty}>{label}</p>; }

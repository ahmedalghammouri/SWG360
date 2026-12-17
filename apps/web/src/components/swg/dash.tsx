'use client';

/**
 * Dashboard widgets in the spirit of MES360's command centre: trend cards with
 * a sparkline, change against the previous period and a target bar; a gauge
 * trio; a live floor map. Shared by the main dashboard and the department views.
 */
import Link from 'next/link';
import { useId } from 'react';
import { motion } from 'framer-motion';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { fmtNum, useTx } from '@/lib/swg';
import { Chart } from './chart';

export const GOOD = '#1f8a5c';
export const WARN = '#f5b800';
export const BAD = '#e34948';
export const INFO = '#2a78d6';

/** A tiny area line of the last days; gaps (no data) are skipped. */
export function Sparkline({ data, color = GOOD, height = 36 }: { data: Array<number | null | undefined>; color?: string; height?: number }) {
  const id = useId().replace(/:/g, '');
  const pts = data.map((v, i) => [i, v == null ? null : Number(v)] as const);
  const vals = pts.map((p) => p[1]).filter((v): v is number => v != null);
  if (vals.length < 2) return <div style={{ height }} />;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const w = 100;
  const x = (i: number) => (data.length > 1 ? (i / (data.length - 1)) * w : 0);
  const y = (v: number) => (max === min ? height / 2 : height - 3 - ((v - min) / (max - min)) * (height - 6));
  const line = pts.filter((p) => p[1] != null).map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(2)},${y(p[1] as number).toFixed(2)}`).join(' ');
  const firstX = x(pts.find((p) => p[1] != null)![0]);
  const lastP = [...pts].reverse().find((p) => p[1] != null)!;
  const area = `${line} L${x(lastP[0]).toFixed(2)},${height} L${firstX.toFixed(2)},${height} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#g${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(lastP[0])} cy={y(lastP[1] as number)} r={2.2} fill={color} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** KPI card: value, change against the previous period, target and sparkline. */
export function TrendCard({ label, value, unit, delta, upIsGood = true, target, current, spark, color, icon: Icon, hint, href, deltaLabel }: {
  label: string; value: React.ReactNode; unit?: string; delta?: number | null; upIsGood?: boolean; target?: number; current?: number | null;
  spark?: Array<number | null | undefined>; color?: string; icon?: React.ElementType; hint?: React.ReactNode; href?: string; deltaLabel?: string;
}) {
  const { tx } = useTx();
  const good = delta == null || delta === 0 ? null : (delta > 0) === upIsGood;
  const onTarget = target != null && current != null ? current >= target : null;
  const accent = color ?? (onTarget === false ? WARN : GOOD);
  const body = (
    <motion.div
      variants={{ hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 } }}
      className={cn('relative h-full overflow-hidden rounded-xl border bg-card px-4 pt-3.5 pb-2 shadow-sm', href && 'hover:border-brand-500/40 hover:shadow-md transition')}
    >
      <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: accent }} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
        {Icon && <span className="p-1.5 rounded-md" style={{ background: `${accent}1a`, color: accent }}><Icon className="w-3.5 h-3.5" /></span>}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-[28px] leading-none font-bold tabular-nums tracking-tight">{value}</span>
        {unit && <span className="text-sm text-muted-foreground font-medium">{unit}</span>}
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[11px] min-h-[16px]">
        {delta != null && (
          <span className={cn('inline-flex items-center gap-0.5 font-semibold', good == null ? 'text-muted-foreground' : good ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
            {delta > 0 ? <TrendingUp className="w-3 h-3" /> : delta < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
            {delta > 0 ? '+' : ''}{fmtNum(delta, 1)}%
          </span>
        )}
        {delta != null && <span className="text-muted-foreground">{deltaLabel ?? tx('vs previous period')}</span>}
        {delta == null && hint && <span className="text-muted-foreground truncate">{hint}</span>}
      </div>
      {target != null && current != null && (
        <div className="mt-2">
          <div className="h-1 rounded-full bg-muted overflow-hidden">
            <motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, (current / target) * 100)}%` }} transition={{ duration: 0.8, ease: 'easeOut' }}
              className="h-full rounded-full" style={{ background: onTarget ? GOOD : current / target >= 0.85 ? WARN : BAD }} />
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">{tx('Target')} {target}{unit ?? ''}</div>
        </div>
      )}
      {spark && <div className="mt-1.5 -mx-1"><Sparkline data={spark} color={accent} /></div>}
      {delta != null && hint && <div className="text-[11px] text-muted-foreground truncate -mt-0.5 mb-0.5">{hint}</div>}
    </motion.div>
  );
  return href ? <Link href={href} className="block h-full">{body}</Link> : body;
}

/** Three gauges side by side (efficiency, quality, delivery) and their product. */
export function GaugeTrio({ items, height = 210 }: { items: Array<{ label: string; value: number | null; max?: number; target?: number }>; height?: number }) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const track = dark ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.16)';
  const text = dark ? '#e2e8f0' : '#0f172a';
  const sub = dark ? 'rgba(226,232,240,0.6)' : 'rgba(30,41,59,0.6)';
  const n = items.length;
  return (
    <Chart height={height} option={{
      tooltip: { show: false },
      series: items.map((it, i) => {
        const max = it.max ?? 100;
        const v = it.value == null ? 0 : Math.min(it.value, max);
        const target = it.target ?? 95;
        const color = it.value == null ? track : it.value >= target ? GOOD : it.value >= target * 0.85 ? WARN : BAD;
        return {
          type: 'gauge', center: [`${((i + 0.5) / n) * 100}%`, '56%'], radius: n >= 3 ? '56%' : '74%', startAngle: 210, endAngle: -30, min: 0, max,
          progress: { show: true, width: 11, roundCap: true, itemStyle: { color } },
          axisLine: { roundCap: true, lineStyle: { width: 11, color: [[1, track]] } },
          pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
          anchor: { show: false },
          title: { show: true, offsetCenter: [0, '72%'], color: sub, fontSize: 11 },
          detail: { valueAnimation: true, offsetCenter: [0, '2%'], fontSize: n >= 3 ? 19 : 22, fontWeight: 700, color: text, formatter: () => (it.value == null ? '—' : `${Math.round(it.value * 10) / 10}%`) },
          data: [{ value: v, name: it.label }],
        };
      }),
    } as never} />
  );
}

export type FloorState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';
export const STATE_COLOR: Record<FloorState, string> = {
  running: '#10b981', paused: '#f59e0b', blocked: '#e11d48', andon: '#e11d48', down: '#be123c', planned: '#0ea5e9', idle: '#94a3b8',
};

/** Areas of the plant with a chip per station coloured by its live state. */
export function FloorMap({ areas, pick }: {
  areas: Array<{ code: string; name: string; nameAr?: string | null; running: number; attention: number; units: number; stations: Array<{ id: string; code: string; state: FloorState }> }>;
  pick: (o: Record<string, unknown>) => string;
}) {
  const { tx } = useTx();
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {areas.map((a) => (
        <Link key={a.code} href={`/shop-floor?area=${a.code}`} className={cn('rounded-lg border p-2.5 hover:bg-muted/40 transition', a.attention ? 'border-rose-500/40' : '')}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium truncate">{pick(a as unknown as Record<string, unknown>)}</span>
            <span className="text-[10px] text-muted-foreground font-mono shrink-0">{a.code}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {a.stations.map((s) => (
              <span key={s.id} title={`${s.code} · ${tx(s.state === 'andon' ? 'Andon call' : s.state.charAt(0).toUpperCase() + s.state.slice(1))}`}
                className={cn('inline-flex items-center gap-1 rounded px-1.5 h-5 text-[10px] font-mono border', s.state === 'andon' && 'animate-pulse')}
                style={{ borderColor: `${STATE_COLOR[s.state]}66`, background: `${STATE_COLOR[s.state]}1a`, color: STATE_COLOR[s.state] }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: STATE_COLOR[s.state] }} />{s.code}
              </span>
            ))}
          </div>
          <div className="mt-1.5 flex gap-3 text-[10px] text-muted-foreground">
            <span>{a.running} {tx('running')}</span><span>{a.units} {tx('units')}</span>
            {a.attention > 0 && <span className="text-rose-600 dark:text-rose-400 font-medium">{a.attention} {tx('need attention')}</span>}
          </div>
        </Link>
      ))}
    </div>
  );
}

/** Stagger container for a grid of cards. */
export function Stagger({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }} className={className}>
      {children}
    </motion.div>
  );
}

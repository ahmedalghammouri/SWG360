'use client';

/**
 * The building blocks every SWG360 screen shares: page header, KPI tile,
 * status pill, section card, data table, problem list, scan box and the
 * e-signature dialog. They keep the screens consistent and short.
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Inbox, Loader2, PenLine, ScanLine, XCircle } from 'lucide-react';

import { cn } from '@/lib/utils';
import { TONE_CLASS, TONE_DOT, humanize, toneOf, useTx, type Tone } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TablePagination } from '@/components/ui/table-pagination';
import { InfoTip } from '@/components/swg/info-tip';

// ─────────────────────────────────────────────────────────── layout

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('p-5 lg:p-6 space-y-5 max-w-[1680px] mx-auto', className)} style={{ animation: 'mes-fade-up 0.25s ease forwards' }}>{children}</div>;
}

/**
 * `subtitle` is a short line of live context (a date, a count, a job).
 * `info` is an explanation: it waits behind an (i) beside the title and opens on a click.
 */
export function PageHeader({ title, subtitle, info, wideInfo, icon: Icon, actions, eyebrow }: {
  title: React.ReactNode; subtitle?: React.ReactNode; info?: React.ReactNode; wideInfo?: boolean; icon?: React.ElementType; actions?: React.ReactNode; eyebrow?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        {Icon && (
          <div className="mt-0.5 w-10 h-10 rounded-xl bg-brand-700/10 dark:bg-brand-400/10 border border-brand-700/15 flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5 text-brand-700 dark:text-brand-300" />
          </div>
        )}
        <div className="min-w-0">
          {eyebrow && <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-0.5">{eyebrow}</div>}
          <h1 className="text-xl font-bold tracking-tight text-foreground">{title}{info && <InfoTip className="ms-1.5 -mt-0.5" size="md" wide={wideInfo}>{info}</InfoTip>}</h1>
          {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, subtitle, info, actions, children, className, bodyClassName, icon: Icon }: {
  title?: React.ReactNode; subtitle?: React.ReactNode; info?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string; icon?: React.ElementType;
}) {
  return (
    <section className={cn('rounded-xl border bg-card shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b">
          <div className="flex items-center gap-2 min-w-0">
            {Icon && <Icon className="w-4 h-4 text-brand-600 dark:text-brand-300 shrink-0" />}
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <h2 className="text-sm font-semibold truncate">{title}</h2>
                {info && <InfoTip>{info}</InfoTip>}
              </div>
              {subtitle && <p className="text-xs text-muted-foreground truncate">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────── status

export function StatusPill({ status, tone, label, className }: { status?: string | null; tone?: Tone; label?: string; className?: string }) {
  const { tx } = useTx();
  const t = tone ?? toneOf(status);
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', TONE_CLASS[t], className)}>
      <span className={cn('w-1.5 h-1.5 rounded-full', TONE_DOT[t])} />
      {label ?? tx(humanize(status))}
    </span>
  );
}

export function Kpi({ label, value, unit, hint, tone = 'neutral', icon: Icon, href }: {
  label: string; value: React.ReactNode; unit?: string; hint?: React.ReactNode; tone?: Tone; icon?: React.ElementType; href?: string;
}) {
  const ring: Record<Tone, string> = {
    neutral: 'text-foreground', info: 'text-sky-600 dark:text-sky-300', progress: 'text-brand-700 dark:text-brand-300',
    good: 'text-emerald-600 dark:text-emerald-300', warn: 'text-amber-600 dark:text-amber-300', bad: 'text-rose-600 dark:text-rose-300', muted: 'text-muted-foreground',
  };
  const body = (
    <div className={cn('rounded-xl border bg-card px-4 py-3 shadow-sm h-full', href && 'hover:border-brand-500/40 hover:shadow transition')}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
        {Icon && <Icon className={cn('w-4 h-4', ring[tone])} />}
      </div>
      <div className={cn('mt-1 text-2xl font-bold font-mono tabular-nums', ring[tone])}>
        {value}{unit && <span className="ms-1 text-xs font-normal text-muted-foreground">{unit}</span>}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground truncate">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Bar({ value, tone = 'progress', className }: { value: number; tone?: Tone; className?: string }) {
  return (
    <div className={cn('h-1.5 rounded-full bg-muted overflow-hidden', className)}>
      <div className={cn('h-full rounded-full transition-all duration-500', TONE_DOT[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────── table

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell?: (row: T) => React.ReactNode;
  className?: string;
  align?: 'start' | 'end' | 'center';
}

// ─────────────────────────────────────────────────────────── paging

export const PAGE_SIZES = [10, 25, 50, 100];

/** Client-side paging for a list that is already loaded: the page's rows plus the pager state. */
export function usePaged<T>(rows: T[] | undefined, initial = 25) {
  const [page, setPage] = useState(1);
  const [limit, setLimitState] = useState(initial);
  const total = rows?.length ?? 0;
  const pages = Math.max(1, Math.ceil(total / limit));
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  const current = Math.min(page, pages);
  const pageRows = (rows ?? []).slice((current - 1) * limit, current * limit);
  const setLimit = (n: number) => { setLimitState(n); setPage(1); };
  return { pageRows, page: current, setPage, limit, setLimit, total };
}

/** Page buttons and a rows-per-page choice; hidden while everything fits on the smallest page. */
export function Pager({ paged, className }: { paged: { page: number; setPage: (p: number) => void; limit: number; setLimit: (n: number) => void; total: number }; className?: string }) {
  if (paged.total <= PAGE_SIZES[0]) return null;
  return (
    <TablePagination page={paged.page} total={paged.total} limit={paged.limit} onPageChange={paged.setPage}
      limitOptions={PAGE_SIZES} onLimitChange={paged.setLimit} className={cn('px-2 flex-wrap gap-2', className)} />
  );
}

export function DataTable<T extends Record<string, any>>({ rows, columns, onRowClick, rowHref, empty, loading, dense, rowClassName, pageSize = 25 }: {
  rows: T[] | undefined; columns: Column<T>[]; onRowClick?: (r: T) => void; rowHref?: (r: T) => string; empty?: React.ReactNode; loading?: boolean; dense?: boolean;
  rowClassName?: (r: T) => string | undefined;
  /** Rows per page; false shows every row (short fixed lists). */
  pageSize?: number | false;
}) {
  const { tx } = useTx();
  const paged = usePaged(rows, pageSize || 100000);
  if (loading) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  if (!rows?.length) return <Empty>{empty ?? tx('Nothing to show')}</Empty>;
  return (
    <div className="overflow-x-auto -mx-4">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">
            {columns.map((c) => (
              <th key={c.key} className={cn('px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap text-start', c.align === 'end' && 'text-end', c.align === 'center' && 'text-center', c.className)}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {paged.pageRows.map((r, i) => {
            const href = rowHref?.(r);
            const clickable = !!(onRowClick || href);
            return (
              <tr
                key={(r.id as string) ?? i}
                className={cn('border-b last:border-0', clickable && 'cursor-pointer hover:bg-muted/50', rowClassName?.(r))}
                onClick={() => { if (onRowClick) onRowClick(r); else if (href) window.location.assign(href); }}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-4 align-middle', dense ? 'py-1.5' : 'py-2.5', c.align === 'end' && 'text-end', c.align === 'center' && 'text-center', c.className)}>
                    {c.cell ? c.cell(r) : String(r[c.key] ?? '—')}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {pageSize !== false && <Pager paged={paged} className="mx-4 mt-1" />}
    </div>
  );
}

export function Empty({ children, icon: Icon = Inbox }: { children: React.ReactNode; icon?: React.ElementType }) {
  return (
    <div className="py-10 flex flex-col items-center justify-center text-center gap-2 text-muted-foreground">
      <Icon className="w-7 h-7 opacity-40" />
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function Loading() {
  return <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>;
}

// ─────────────────────────────────────────────────────────── feedback

export function Problems({ title, problems, tone = 'bad' }: { title: string; problems?: string[]; tone?: 'bad' | 'warn' | 'good' }) {
  const { tx } = useTx();
  const Icon = tone === 'good' ? CheckCircle2 : tone === 'warn' ? AlertTriangle : XCircle;
  const cls = tone === 'good' ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-200' : tone === 'warn' ? 'border-amber-500/30 bg-amber-500/5 text-amber-900 dark:text-amber-200' : 'border-rose-500/30 bg-rose-500/5 text-rose-800 dark:text-rose-200';
  return (
    <div className={cn('rounded-lg border px-3 py-2.5 text-sm', cls)}>
      <div className="flex items-center gap-2 font-medium"><Icon className="w-4 h-4 shrink-0" />{tx(title)}</div>
      {!!problems?.length && (
        <ul className="mt-1.5 ms-6 list-disc space-y-0.5 text-[13px] opacity-90">{problems.map((p) => <li key={p}>{tx(p)}</li>)}</ul>
      )}
    </div>
  );
}

/** Text field that behaves like a barcode reader target: focused, Enter submits, clears after. */
export function ScanBox({ onScan, placeholder, busy, autoFocus = true }: { onScan: (code: string) => void; placeholder?: string; busy?: boolean; autoFocus?: boolean }) {
  const { tx } = useTx();
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) ref.current?.focus({ preventScroll: true }); }, [autoFocus, busy]);
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => { e.preventDefault(); const code = v.trim(); if (code) { onScan(code); setV(''); } }}
    >
      <div className="relative flex-1">
        <ScanLine className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-brand-600" />
        <Input ref={ref} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder ?? tx('Scan or type a QR / serial / lot')} className="ps-9 font-mono placeholder:font-sans h-10" />
      </div>
      <Button type="submit" disabled={busy || !v.trim()} className="h-10">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : tx('Scan')}</Button>
    </form>
  );
}

// ─────────────────────────────────────────────────────────── e-signature

/**
 * A signed step asks for the signature PIN, states what the signature means,
 * and passes the PIN to the action. The API checks it and stores the record hash.
 */
export function SignDialog({ open, onOpenChange, title, meaning, onSign, busy, error }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; meaning: string; onSign: (pin: string) => void; busy?: boolean; error?: string | null;
}) {
  const { tx } = useTx();
  const [pin, setPin] = useState('');
  useEffect(() => { if (open) setPin(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PenLine className="w-4 h-4 text-brand-600" />{title}</DialogTitle>
          <DialogDescription>{meaning}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); if (pin) onSign(pin); }} className="space-y-3">
          <Input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} placeholder={tx('Signature PIN')} className="font-mono tracking-widest text-center text-lg h-11" />
          {error && <div className="text-sm text-rose-600">{error}</div>}
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><InfoTip size="xs">{tx('Your PIN re-confirms who you are. The record is hashed and kept with your signature.')}</InfoTip>{tx('Signed with your PIN')}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={!pin || busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Sign')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Small key-value grid for record headers. */
export function Facts({ items, cols = 4 }: { items: Array<[React.ReactNode, React.ReactNode]>; cols?: 2 | 3 | 4 | 6 }) {
  const grid = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4', 6: 'sm:grid-cols-3 lg:grid-cols-6' }[cols];
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3', grid)}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{k}</dt>
          <dd className="text-sm font-medium truncate"><bdi>{v ?? '—'}</bdi></dd>
        </div>
      ))}
    </dl>
  );
}

export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <bdi className={cn('font-mono text-[13px] whitespace-nowrap', className)}>{children}</bdi>;
}

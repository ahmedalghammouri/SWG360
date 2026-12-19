'use client';

/**
 * Administration overview: is the plant ready to run a real order, what is
 * still missing, and the way into each section. Every line is counted from the
 * plant's own records and links to the screen that fixes it.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDashed, PartyPopper } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { apiProblem, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Bar, Loading, Problems, Section, StatusPill } from '@/components/swg/ui';
import { ADMIN_MODULES, useAdminGroups } from '@/components/swg/admin';

interface Check {
  key: string; group: string; level: 'required' | 'recommended'; title: string; ok: boolean;
  detail: string; detailKey: string; detailVars: Record<string, string | number>; href: string; count: number | null;
}
interface Readiness {
  plant: { code: string; name: string; nameAr: string | null };
  ready: boolean;
  required: { done: number; total: number };
  recommended: { done: number; total: number };
  checks: Check[];
}

const GROUPS: Array<[string, string]> = [
  ['plant', 'Plant'], ['people', 'People and sign-ins'], ['process', 'Process'], ['quality', 'Quality setup'], ['business', 'Customers and items'],
];

export default function AdminOverviewPage() {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const groups = useAdminGroups();
  const canSee = has('admin:read');
  const ready = useQuery({ queryKey: ['plant-readiness'], queryFn: () => api.get<Readiness>('/plant/readiness'), enabled: canSee, retry: false });
  const r = ready.data;
  const missing = r?.checks.filter((c) => !c.ok && c.level === 'required') ?? [];
  const advised = r?.checks.filter((c) => !c.ok && c.level === 'recommended') ?? [];
  const pct = r ? Math.round((r.required.done / Math.max(1, r.required.total)) * 100) : 0;

  return (
    <div className="space-y-5">
      {canSee && (ready.isLoading ? <Loading /> : ready.error ? <Problems title={apiProblem(ready.error).message} /> : r && (
        <>
          <section className={cn('rounded-xl border shadow-sm p-5', r.ready ? 'bg-emerald-500/5 border-emerald-500/30' : 'bg-card')}>
            <div className="flex flex-wrap items-center gap-5">
              <div className={cn('w-14 h-14 rounded-2xl flex items-center justify-center shrink-0', r.ready ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600')}>
                {r.ready ? <PartyPopper className="w-7 h-7" /> : <AlertTriangle className="w-7 h-7" />}
              </div>
              <div className="flex-1 min-w-[240px]">
                <h2 className="text-lg font-bold tracking-tight">
                  {r.ready ? tx('The plant is ready to run a real order') : tx('{{n}} things are still needed before the first real order', { n: missing.length })}
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {tx('{{done}} of {{total}} required items are in place', { done: r.required.done, total: r.required.total })}
                  {' · '}
                  {tx('{{done}} of {{total}} recommended', { done: r.recommended.done, total: r.recommended.total })}
                </p>
                <Bar value={pct} tone={r.ready ? 'good' : 'warn'} className="mt-3 h-2 max-w-xl" />
              </div>
              <div className="text-end">
                <div className={cn('text-4xl font-bold tabular-nums', r.ready ? 'text-emerald-600' : 'text-amber-600')}>{pct}%</div>
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Ready')}</div>
              </div>
            </div>
            {missing.length > 0 && (
              <ul className="mt-4 grid gap-2 md:grid-cols-2">
                {missing.map((c) => (
                  <li key={c.key}>
                    <Link href={c.href} className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 hover:bg-amber-500/10 transition group">
                      <CircleDashed className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{tx(c.title)}</span>
                        <span className="block text-xs text-muted-foreground truncate">{tx(c.detailKey, c.detailVars)}</span>
                      </span>
                      <span className="text-xs font-medium text-brand-700 dark:text-brand-300 flex items-center gap-1 shrink-0">{tx('Set up')}<ArrowRight className="w-3.5 h-3.5 rtl:rotate-180 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 transition" /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {r.ready && advised.length > 0 && (
              <p className="mt-3 text-sm text-muted-foreground">{tx('Recommended next')}: {advised.map((c) => tx(c.title)).join(' · ')}</p>
            )}
          </section>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {GROUPS.map(([key, title]) => {
              const items = r.checks.filter((c) => c.group === key);
              const done = items.filter((c) => c.ok).length;
              return (
                <Section key={key} title={tx(title)} actions={<StatusPill tone={done === items.length ? 'good' : items.some((c) => !c.ok && c.level === 'required') ? 'warn' : 'info'} label={`${done}/${items.length}`} />} bodyClassName="p-2">
                  <ul>
                    {items.map((c) => (
                      <li key={c.key}>
                        <Link href={c.href} className="flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-muted/60 transition">
                          {c.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" /> : <CircleDashed className={cn('w-4 h-4 mt-0.5 shrink-0', c.level === 'required' ? 'text-amber-600' : 'text-muted-foreground')} />}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2 text-sm font-medium">
                              {tx(c.title)}
                              {!c.ok && <span className={cn('text-[10px] font-semibold uppercase tracking-wider rounded-full px-1.5 py-0.5', c.level === 'required' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-muted text-muted-foreground')}>{tx(c.level === 'required' ? 'Needed' : 'Recommended')}</span>}
                            </span>
                            <span className="block text-xs text-muted-foreground">{tx(c.detailKey, c.detailVars)}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Section>
              );
            })}
          </div>
        </>
      ))}

      <div>
        <h2 className="text-sm font-semibold mb-2.5">{tx('Set up the plant')}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => (
            <section key={g.key} className="rounded-xl border bg-card shadow-sm overflow-hidden">
              <Link href={g.pages[0].href} className="group flex items-start gap-3 p-4 hover:bg-muted/40 transition">
                <span className="w-9 h-9 rounded-lg bg-brand-600/10 text-brand-700 dark:text-brand-300 flex items-center justify-center shrink-0"><g.icon className="w-[18px] h-[18px]" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{tx(g.title)}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5 leading-relaxed">{tx(g.hint)}</span>
                </span>
                <ArrowRight className="w-4 h-4 mt-1 text-muted-foreground rtl:rotate-180 opacity-0 group-hover:opacity-100 transition" />
              </Link>
              <ul className="border-t px-2 py-1.5 flex flex-wrap gap-1">
                {g.pages.map((p) => (
                  <li key={p.key}>
                    <Link href={p.href} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition">
                      <p.icon className="w-3.5 h-3.5" />{tx(p.title)}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {has(ADMIN_MODULES.need ?? []) && (
            <Link href={ADMIN_MODULES.href} className="group rounded-xl border bg-card shadow-sm p-4 flex items-start gap-3 hover:bg-muted/40 transition">
              <span className="w-9 h-9 rounded-lg bg-brand-600/10 text-brand-700 dark:text-brand-300 flex items-center justify-center shrink-0"><ADMIN_MODULES.icon className="w-[18px] h-[18px]" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{tx(ADMIN_MODULES.title)}</span>
                <span className="block text-xs text-muted-foreground mt-0.5 leading-relaxed">{tx(ADMIN_MODULES.hint)}</span>
              </span>
              <ArrowRight className="w-4 h-4 mt-1 text-muted-foreground rtl:rotate-180 opacity-0 group-hover:opacity-100 transition" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

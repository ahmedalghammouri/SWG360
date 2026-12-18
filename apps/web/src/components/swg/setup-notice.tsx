'use client';

/**
 * A line on the main dashboard while the plant is still missing something an
 * order needs (nobody who can plan, no customer, no approved routing). Only
 * people who can open Administration see it, and it goes away by itself once
 * the last required item is in place.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ClipboardList } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';

interface Readiness { ready: boolean; required: { done: number; total: number }; checks: Array<{ key: string; level: string; ok: boolean; title: string }> }

export function SetupNotice() {
  const { tx, lang } = useTx();
  const canSee = useAuthStore((s) => s.hasPermission)('admin:read');
  const q = useQuery({ queryKey: ['plant-readiness'], queryFn: () => api.get<Readiness>('/plant/readiness'), enabled: canSee, retry: false, staleTime: 60_000 });
  const r = q.data;
  if (!canSee || !r || r.ready) return null;
  const missing = r.checks.filter((c) => !c.ok && c.level === 'required');
  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  return (
    <Link href="/admin" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 hover:bg-amber-500/15 transition">
      <span className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0"><ClipboardList className="w-5 h-5" /></span>
      <span className="flex-1 min-w-[220px]">
        <span className="block text-sm font-semibold">{tx('{{n}} things are still needed before the first real order', { n: missing.length })}</span>
        <span className="block text-xs text-muted-foreground mt-0.5">{missing.slice(0, 4).map((c) => tx(c.title)).join(' · ')}{missing.length > 4 ? ' …' : ''}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-200">{tx('Finish the setup')}<Arrow className="w-4 h-4" /></span>
    </Link>
  );
}

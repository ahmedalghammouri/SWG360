'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Database, Lock, Search } from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { useMeta } from '@/lib/meta';
import { modelLabel } from '@/lib/registry';
import { useTx } from '@/lib/swg';
import { Input } from '@/components/ui/input';
import { Empty, Loading, Page, PageHeader, Section } from '@/components/swg/ui';

export default function RecordsPage() {
  const { tx, lang } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const { data: meta, isLoading } = useMeta();
  const [q, setQ] = useState('');

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (meta?.models ?? [])
      .filter((m) => has(`${m.permission}:read`))
      .filter((m) => !term || m.name.toLowerCase().includes(term) || m.table.includes(term) || (m.doc ?? '').toLowerCase().includes(term));
  }, [meta, q, has]);

  return (
    <Page>
      <PageHeader
        icon={Database}
        title={tx('Records')}
        subtitle={tx('Every table of the data model, grouped by domain. Open one to browse, filter, add or edit its records.')}
        actions={<Link href="/data-model" className="text-sm text-brand-700 dark:text-brand-300 hover:underline">{tx('Data model and ERD')}</Link>}
      />
      <div className="relative max-w-md">
        <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Find a table, e.g. torque, lot, permit')} className="ps-9" />
      </div>
      {isLoading ? <Loading /> : !visible.length ? <Empty>{tx('No tables match')}</Empty> : (
        <div className="space-y-5">
          {meta!.domains.map((d) => {
            const models = visible.filter((m) => m.domain === d.key);
            if (!models.length) return null;
            return (
              <Section key={d.key} title={lang === 'ar' ? d.titleAr : d.title} subtitle={tx(d.desc)} bodyClassName="p-3">
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {models.map((m) => (
                    <Link key={m.name} href={`/data/${m.slug}`} className="group rounded-lg border bg-card px-3 py-2.5 hover:border-brand-500/50 hover:bg-brand-500/5 transition">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm group-hover:text-brand-700 dark:group-hover:text-brand-300">{tx(modelLabel(m.name))}</span>
                        {m.readOnly && <span title={tx('Written by its workflow')} className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground"><Lock className="w-3 h-3" />{tx('workflow')}</span>}
                      </div>
                      <bdi className="block font-mono text-[11px] text-muted-foreground">{m.table}</bdi>
                      {m.doc && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{tx(m.doc)}</p>}
                    </Link>
                  ))}
                </div>
              </Section>
            );
          })}
        </div>
      )}
    </Page>
  );
}

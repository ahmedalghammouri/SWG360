'use client';

/**
 * The 16 reports the client listed (SOR §15): daily production, shift, downtime,
 * material consumption, operator productivity, rework, short material, weekly
 * production, machine and capacity utilization, delayed orders, monthly
 * production, inventory consumption, quality summary, delivery performance and
 * orders summary. Each runs for a date range and downloads as CSV.
 */
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Download, FileBarChart } from 'lucide-react';

import { api, apiClient } from '@/services/api.client';
import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable, Empty, Loading, Mono, Page, PageHeader, Section } from '@/components/swg/ui';

type Any = Record<string, any>;
const FREQ: Record<string, string> = { DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly' };
const day = (d: Date) => d.toISOString().slice(0, 10);
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v);

function Reports() {
  const { tx, lang } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const cat = useQuery({ queryKey: ['report-catalogue'], queryFn: () => api.get<Any[]>('/analytics/reports') });
  const code = sp.get('code') ?? cat.data?.[0]?.code;
  const def = cat.data?.find((r) => r.code === code);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const params = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  const rep = useQuery({ queryKey: ['report', code, params], enabled: !!code, queryFn: () => api.get<Any>(`/analytics/reports/${code}`, { params }) });
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const r = await apiClient.get(`/analytics/reports/${code}/csv`, { params, responseType: 'blob' });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${code}-${day(new Date())}.csv`; a.click();
      URL.revokeObjectURL(url);
    } finally { setBusy(false); }
  };

  if (cat.isLoading) return <Page><Loading /></Page>;
  const r = rep.data;
  const cell = (v: unknown) => (v == null ? '—' : typeof v === 'number' ? fmtNum(v, Number.isInteger(v) ? 0 : 1) : typeof v === 'boolean' ? (v ? tx('Yes') : tx('No')) : isDate(v) ? fmtDate(v, true) : String(v));

  return (
    <Page className="max-w-none">
      <PageHeader icon={FileBarChart} eyebrow={tx('Performance')} title={tx('Reports')} subtitle={tx('The reports the client asked for, by date range, with CSV download')} />
      <div className="grid gap-4 xl:grid-cols-[300px_1fr]">
        <Section title={tx('Report catalogue')} bodyClassName="p-2">
          {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((f) => (
            <div key={f} className="mb-2">
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx(FREQ[f])}</div>
              {(cat.data ?? []).filter((x) => x.frequency === f).map((x) => (
                <button key={x.code} onClick={() => router.replace(`/reports?code=${x.code}`)} className={cn('w-full text-start rounded-lg px-3 py-2 text-sm', x.code === code ? 'bg-brand-600/10 ring-1 ring-brand-600/40 font-medium' : 'hover:bg-muted')}>
                  {lang === 'ar' && x.titleAr ? x.titleAr : x.title}
                </button>
              ))}
            </div>
          ))}
        </Section>

        {!def ? <Empty>{tx('Pick a report')}</Empty> : (
          <Section title={lang === 'ar' && def.titleAr ? def.titleAr : def.title}
            subtitle={r ? `${fmtDate(r.from, true)} – ${fmtDate(r.to, true)}` : undefined}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tx('From')} />
                <Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} aria-label={tx('To')} />
                <Button size="sm" variant="outline" disabled={busy || !r} onClick={download}><Download className="w-4 h-4" />CSV</Button>
              </div>
            }>
            {rep.isLoading ? <Loading /> : !r ? <Empty>{tx('No data')}</Empty> : (
              <>
                {r.summary && (
                  <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {Object.entries(r.summary as Record<string, unknown>).map(([k, v]) => (
                      <div key={k} className="rounded-lg border bg-muted/30 px-3 py-2">
                        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx(sumLabel(k))}</div>
                        {Array.isArray(v) ? <ul className="text-xs mt-1 space-y-0.5">{v.map((x, i) => <li key={i}>{String(x)}</li>)}</ul> : <div className="font-mono font-semibold">{cell(v)}</div>}
                      </div>
                    ))}
                  </div>
                )}
                <DataTable dense rows={r.rows as Any[]} empty={tx('Nothing in this period')}
                  columns={(r.columns as Any[]).map((c) => ({ key: c.key, header: tx(c.label), align: typeof (r.rows as Any[])[0]?.[c.key] === 'number' ? 'end' as const : undefined, cell: (row: Any) => (typeof row[c.key] === 'string' && /^[A-Z0-9][A-Z0-9-]{3,}$/.test(row[c.key]) ? <Mono>{row[c.key]}</Mono> : cell(row[c.key])) }))} />
              </>
            )}
          </Section>
        )}
      </div>
    </Page>
  );
}


/** Summary keys arrive as camelCase ("unitsFinished") or as status codes ("NCR OPEN", "RELEASED"). */
const sumLabel = (k: string) =>
  /^[A-Z0-9_ ]+$/.test(k)
    ? humanize(k.replace(/ /g, '_'))
    : k.replace(/Pct$/, ' %').replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export default function ReportsPage() {
  return <Suspense fallback={<Loading />}><Reports /></Suspense>;
}

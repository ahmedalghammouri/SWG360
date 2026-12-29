'use client';

/**
 * Report centre. The reports the client listed (SOR §15) and the ones added
 * since, each for a period, shown as the document it becomes: brand band,
 * plant, period, opening figures, chart, table, page numbers. The same report
 * goes out as a PDF, as a formatted Excel workbook, as CSV or to the printer.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, FileBarChart, FileDown, FileSpreadsheet, FileText, Loader2, Printer, Search } from 'lucide-react';

import { api, apiClient } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { Empty, Loading, Page, PageHeader } from '@/components/swg/ui';
import { A4, MAX_DOC_ROWS, ReportDocument, excelLabels, pagesToPdf, type Report, type ReportDocumentHandle } from '@/components/reports/report-document';

interface Entry { code: string; title: string; titleAr: string; frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ON_DEMAND'; days: number }
const FREQ: Record<Entry['frequency'], string> = { DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', ON_DEMAND: 'On demand' };
type PresetKey = 'default' | 'today' | 'yesterday' | 'week' | 'month' | 'last30' | 'custom';
const PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: 'default', label: 'Usual period' }, { key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This week' }, { key: 'month', label: 'This month' }, { key: 'last30', label: 'Last 30 days' }, { key: 'custom', label: 'Other dates' },
];
const DAY = 86_400_000;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The dates a preset stands for; the week starts on Sunday, as the plant's does. */
function periodOf(key: PresetKey, from: string, to: string): { from?: string; to?: string } {
  const now = new Date();
  const today = startOfDay(now);
  switch (key) {
    case 'today': return { from: today.toISOString(), to: now.toISOString() };
    case 'yesterday': return { from: new Date(+today - DAY).toISOString(), to: today.toISOString() };
    case 'week': return { from: new Date(+today - today.getDay() * DAY).toISOString(), to: now.toISOString() };
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), to: now.toISOString() };
    case 'last30': return { from: new Date(+today - 30 * DAY).toISOString(), to: now.toISOString() };
    case 'custom': return { ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}), ...(to ? { to: new Date(+new Date(`${to}T00:00:00`) + DAY).toISOString() } : {}) };
    default: return {};
  }
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Reports() {
  const { tx, lang } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const cat = useQuery({ queryKey: ['report-catalogue'], queryFn: () => api.get<Entry[]>('/analytics/reports') });
  const code = sp.get('code') ?? cat.data?.[0]?.code;
  const def = cat.data?.find((r) => r.code === code);
  const [find, setFind] = useState('');
  const [preset, setPreset] = useState<PresetKey>('default');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const params = useMemo(() => periodOf(preset, from, to), [preset, from, to]);
  const rep = useQuery({ queryKey: ['report', code, preset, from, to], enabled: !!code, queryFn: () => api.get<Report>(`/analytics/reports/${code}`, { params }) });
  const r = rep.data;
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | 'csv' | null>(null);
  const [generatedAt, setGeneratedAt] = useState(() => new Date());
  useEffect(() => { if (rep.dataUpdatedAt) setGeneratedAt(new Date(rep.dataUpdatedAt)); }, [rep.dataUpdatedAt]);

  // The page is shown as wide as the pane allows, never larger than it is.
  const pane = useRef<HTMLDivElement>(null);
  const doc = useRef<ReportDocumentHandle>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [def?.code]);
  const pageW = A4[r?.orientation ?? 'portrait'].w;
  const scale = width ? Math.min(1, (width - 32) / pageW) : 1;

  const plant = (lang === 'ar' && user?.factory?.nameAr ? user.factory.nameAr : user?.factory?.name) ?? '';
  const by = (lang === 'ar' && user?.nameAr ? user.nameAr : user?.name) ?? '';
  const fileBase = r ? `${r.code}_${ymd(new Date(r.from))}_${ymd(new Date(r.to))}` : 'report';
  const failed = () => toast({ title: tx('The file could not be made. Try again.'), variant: 'destructive' });

  const pdf = async () => {
    if (!r || !doc.current) return;
    setBusy('pdf');
    try { await pagesToPdf(doc.current.pages(), r.orientation, `${fileBase}.pdf`); } catch { failed(); } finally { setBusy(null); }
  };
  const xlsx = async () => {
    if (!r) return;
    setBusy('xlsx');
    try {
      const res = await apiClient.post(`/analytics/reports/${r.code}/xlsx`, { ...params, lang, labels: excelLabels(r, tx), chartPng: doc.current?.chartPng() ?? null }, { responseType: 'blob' });
      save(res.data as Blob, `${fileBase}.xlsx`);
    } catch { failed(); } finally { setBusy(null); }
  };
  const csv = async () => {
    if (!r) return;
    setBusy('csv');
    try {
      const res = await apiClient.get(`/analytics/reports/${r.code}/csv`, { params, responseType: 'blob' });
      save(res.data as Blob, `${fileBase}.csv`);
    } catch { failed(); } finally { setBusy(null); }
  };

  // Printing: a copy of the pages, alone on the sheet, with the chart as a picture.
  const [printing, setPrinting] = useState<string | null | false>(false);
  const print = () => setPrinting(doc.current?.chartPng() ?? null);
  useEffect(() => {
    if (printing === false) return;
    let on = true;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    // The copy is laid out and its chart picture decoded before the printer is called.
    const t = setTimeout(() => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>('#report-print img')];
      Promise.all(imgs.map((i) => i.decode().catch(() => undefined))).then(() => { if (on) window.print(); });
    }, 200);
    return () => { on = false; clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [printing]);

  if (cat.isLoading) return <Page><Loading /></Page>;
  const q = find.trim().toLowerCase();
  const shown = (cat.data ?? []).filter((x) => !q || x.title.toLowerCase().includes(q) || (x.titleAr ?? '').includes(find.trim()));

  return (
    <Page className="max-w-none">
      <PageHeader icon={FileBarChart} eyebrow={tx('Performance')} title={tx('Report centre')}
        info={tx('Every report for the period you choose, shown as the document it becomes. PDF, Excel, CSV and the printer carry the same figures.')} />

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)] items-start">
        {/* the catalogue */}
        <div className="rounded-xl border bg-card shadow-sm xl:sticky xl:top-20">
          <div className="p-2 border-b">
            <div className="relative">
              <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder={tx('Find a report')} className="h-9 ps-8" />
            </div>
          </div>
          <div className="p-2 max-h-[70vh] overflow-y-auto">
            {(['DAILY', 'WEEKLY', 'MONTHLY', 'ON_DEMAND'] as const).map((f) => {
              const list = shown.filter((x) => x.frequency === f);
              if (!list.length) return null;
              return (
                <div key={f} className="mb-2">
                  <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx(FREQ[f])}</div>
                  {list.map((x) => (
                    <button key={x.code} onClick={() => router.replace(`/reports?code=${x.code}`)}
                      className={cn('w-full text-start rounded-lg px-3 py-2 text-sm flex items-center gap-2', x.code === code ? 'bg-brand-600/10 ring-1 ring-brand-600/40 font-medium' : 'hover:bg-muted')}>
                      <FileText className={cn('w-4 h-4 shrink-0', x.code === code ? 'text-brand-700 dark:text-brand-300' : 'text-muted-foreground')} />
                      <span className="min-w-0 truncate">{lang === 'ar' && x.titleAr ? x.titleAr : x.title}</span>
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && <div className="px-3 py-6 text-sm text-muted-foreground text-center">{tx('No report with these words')}</div>}
          </div>
        </div>

        {/* the report */}
        {!def ? <Empty>{tx('Pick a report')}</Empty> : (
          <div className="min-w-0 space-y-3">
            <div className="rounded-xl border bg-card shadow-sm px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <CalendarDays className="w-4 h-4 text-muted-foreground" />
              <div className="flex flex-wrap items-center gap-1">
                {PRESETS.map((p) => (
                  <button key={p.key} onClick={() => setPreset(p.key)}
                    className={cn('rounded-md px-2.5 py-1 text-xs font-medium border', preset === p.key ? 'bg-brand-700 text-white border-brand-700' : 'bg-background hover:bg-muted text-foreground')}>
                    {tx(p.label)}
                  </button>
                ))}
              </div>
              {preset === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tx('From')} />
                  <span className="text-muted-foreground text-xs">–</span>
                  <Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} aria-label={tx('To')} />
                </div>
              )}
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={!r || !!busy} onClick={pdf} data-guide="report-pdf">{busy === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}PDF</Button>
                <Button size="sm" variant="outline" disabled={!r || !!busy} onClick={xlsx}>{busy === 'xlsx' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}Excel</Button>
                <Button size="sm" variant="outline" disabled={!r || !!busy} onClick={csv}>{busy === 'csv' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}CSV</Button>
                <Button size="sm" variant="outline" disabled={!r || !!busy} onClick={print}><Printer className="w-4 h-4" />{tx('Print')}</Button>
              </div>
            </div>

            <div ref={pane} className="rounded-xl border bg-slate-200/60 dark:bg-slate-900/60 p-4 overflow-hidden min-h-[320px]">
              {rep.isLoading ? <Loading /> : rep.isError ? <Empty>{tx('This report could not be read for these dates.')}</Empty> : !r ? <Empty>{tx('No data')}</Empty> : (
                <ReportDocument ref={doc} key={`${r.code}-${r.from}-${r.to}-${lang}`} report={r} plant={plant} by={by} generatedAt={generatedAt} scale={scale} />
              )}
            </div>
            {r && r.rows.length > MAX_DOC_ROWS && <p className="text-xs text-muted-foreground">{tx('The first {{n}} of {{all}} rows are shown here. The Excel file carries every row.', { n: MAX_DOC_ROWS, all: r.rows.length })}</p>}
          </div>
        )}
      </div>

      {printing !== false && r && createPortal(
        <div id="report-print">
          <style>{`
            @media screen { #report-print { position: fixed; inset-inline-start: 0; top: 0; width: 0; height: 0; overflow: hidden; opacity: 0; pointer-events: none; } }
            @media print {
              @page { size: A4 ${r.orientation}; margin: 0; }
              html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; width: auto !important; height: auto !important; overflow: visible !important; }
              body > *:not(#report-print) { display: none !important; }
              #report-print [data-report-fit] { break-after: page; break-inside: avoid; overflow: hidden; }
              #report-print [data-report-fit]:last-child { break-after: auto; }
              #report-print [data-report-page] { box-shadow: none !important; }
            }
          `}</style>
          <ReportDocument report={r} plant={plant} by={by} generatedAt={generatedAt} chartImage={printing} gap={0} />
        </div>,
        document.body,
      )}
    </Page>
  );
}

export default function ReportsPage() {
  return <Suspense fallback={<Loading />}><Reports /></Suspense>;
}

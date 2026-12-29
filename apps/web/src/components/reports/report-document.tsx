'use client';

/**
 * A report as a document: A4 pages with the brand band, the plant, the period,
 * who made it and when, the figures that open the report, its chart, the table
 * and a footer with page numbers. What is on the screen is what the PDF, the
 * print-out and the Excel file carry.
 *
 * The pages use fixed sizes and plain colours on white on purpose: a report
 * reads the same in the dark theme, on paper and in a PDF.
 */
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { EChartsOption } from 'echarts';
import type EChartsReact from 'echarts-for-react';

import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false }) as unknown as typeof EChartsReact;

export type ColType = 'text' | 'code' | 'num' | 'pct' | 'date' | 'datetime' | 'bool' | 'enum';
export interface ReportColumn { key: string; label: string; type: ColType; total?: boolean }
export interface ReportHighlight { label: string; code?: boolean; value: number | string | null; unit?: string; kind: 'num' | 'pct' | 'text'; tone?: 'good' | 'warn' | 'bad' | 'neutral' }
export interface ReportChart {
  type: 'bar' | 'line' | 'pie'; title: string; categories: string[]; translate?: boolean; translateSeries?: boolean;
  series: Array<{ name: string; data: Array<number | null>; stack?: string }>; unit?: string; horizontal?: boolean;
}
export interface Report {
  code: string; title: string; titleAr: string; frequency: string; from: string; to: string;
  columns: ReportColumn[]; rows: Array<Record<string, unknown>>; summary?: Record<string, unknown>;
  highlights: ReportHighlight[]; chart: ReportChart | null; totals: Record<string, number> | null; orientation: 'portrait' | 'landscape';
}

/** A4 at 96 dpi, a hair under, so a page never spills on the sheet after it when printed. */
export const A4 = { portrait: { w: 793, h: 1122 }, landscape: { w: 1122, h: 793 } };
const PAD = { x: 40, top: 30, bottom: 26 };
const BRAND = '#0B5134';
const AMBER = '#F5B800';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#dfe6e2';
const TONE: Record<string, string> = { good: '#0f7b4f', warn: '#b45309', bad: '#b91c1c', neutral: INK };
const PALETTE = ['#0B5134', '#F5B800', '#2a78d6', '#e34948', '#7c5cd6', '#0ea5a4', '#eb6834', '#64748b'];
const CHART_H = 220;
/** The preview and the PDF carry this many rows at most; the Excel file carries every row. */
export const MAX_DOC_ROWS = 600;

const isCode = (v: string) => /^[A-Z][A-Z0-9_]{2,}$/.test(v);
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const isoInstant = /^\d{4}-\d{2}-\d{2}T/;

/** The words a report shows: codes said in words, yes and no, the few fixed words of the reports. */
export function useReportWords() {
  const { tx } = useTx();
  return useMemo(() => {
    const word = (v: string) => (isCode(v) ? tx(humanize(v)) : tx(v));
    const cell = (c: ReportColumn, v: unknown): string => {
      if (v == null || v === '' || v === '-') return '—';
      if (typeof v === 'boolean') return tx(v ? 'Yes' : 'No');
      if (typeof v === 'number') return c.type === 'pct' ? `${v.toFixed(1)}%` : fmtNum(v, Number.isInteger(v) ? 0 : 1);
      const s = String(v);
      if (c.type === 'datetime' && isoInstant.test(s)) return fmtDate(s, true);
      if (isoInstant.test(s) || isoDay.test(s)) return fmtDate(s);
      if (c.type === 'enum') return word(s);
      if (s === 'Period' || s === 'no ETA') return tx(s);
      return s;
    };
    return { word, cell };
  }, [tx]);
}

/** Every English word the Excel file may print, with the words the screen shows for it. */
export function excelLabels(r: Report, tx: (k: string, v?: Record<string, unknown>) => string): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (k: string, v?: string) => { const shown = v ?? tx(k); if (shown && shown !== k) out[k] = shown; };
  ['Report', 'Chart', 'Period', 'Generated', 'By', 'Total', 'Yes', 'No', 'Nothing in this period', 'no ETA', 'h', 'min', 'days'].forEach((k) => add(k));
  r.columns.forEach((c) => add(c.label));
  r.highlights.forEach((h) => (h.code ? add(h.label, tx(humanize(h.label))) : add(h.label)));
  if (r.chart) add(r.chart.title);
  const enums = r.columns.filter((c) => c.type === 'enum').map((c) => c.key);
  for (const row of r.rows) for (const k of enums) { const v = row[k]; if (typeof v === 'string' && !(v in out)) add(v, isCode(v) ? tx(humanize(v)) : tx(v)); }
  return out;
}

function chartOption(c: ReportChart, say: (s: string) => string, word: (s: string) => string): EChartsOption {
  const cats = c.translate ? c.categories.map(word) : c.categories.map((x) => (isoDay.test(x) ? x.slice(5) : x));
  const names = c.series.map((s) => (c.translateSeries ? word(s.name) : say(s.name)));
  const text = { color: '#334155', fontSize: 10, fontFamily: 'inherit' };
  const base: EChartsOption = { animation: false, color: PALETTE, textStyle: { fontFamily: 'inherit' } };
  if (c.type === 'pie') {
    return {
      ...base,
      legend: { orient: 'vertical', right: 8, top: 'middle', textStyle: text, icon: 'roundRect', itemWidth: 10, itemHeight: 10 },
      series: [{ type: 'pie', radius: ['42%', '72%'], center: ['36%', '52%'], avoidLabelOverlap: true, label: { formatter: '{c}', ...text, fontWeight: 600 }, labelLine: { length: 8, length2: 6 }, data: cats.map((name, i) => ({ name, value: c.series[0].data[i] ?? 0 })) }],
    };
  }
  const value = { type: 'value' as const, axisLabel: text, splitLine: { lineStyle: { color: '#e8eeea' } } };
  const category = { type: 'category' as const, data: cats, axisLabel: { ...text, interval: 0, width: c.horizontal ? 150 : 84, overflow: 'truncate' as const, rotate: !c.horizontal && cats.length > 9 ? 35 : 0 }, axisLine: { lineStyle: { color: '#cbd5d0' } }, axisTick: { show: false }, inverse: !!c.horizontal };
  return {
    ...base,
    grid: { left: 6, right: 28, top: c.series.length > 1 ? 26 : 10, bottom: 4, containLabel: true },
    legend: c.series.length > 1 ? { top: 0, textStyle: text, icon: 'roundRect', itemWidth: 10, itemHeight: 10 } : undefined,
    xAxis: c.horizontal ? value : category,
    yAxis: c.horizontal ? category : value,
    series: c.series.map((s, i) => ({
      name: names[i], type: c.type, data: s.data, stack: s.stack, barMaxWidth: 26, smooth: false, symbolSize: 5, lineStyle: { width: 2 },
      itemStyle: c.type === 'bar' && !s.stack ? { borderRadius: c.horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0] } : undefined,
      label: c.type === 'bar' && !s.stack && c.series.length <= 2 && cats.length <= 14 ? { show: true, position: c.horizontal ? 'right' : 'top', fontSize: 9, color: '#475569' } : undefined,
    })),
  } as EChartsOption;
}

interface Layout { pages: number[][]; }

export interface ReportDocumentHandle {
  /** the page elements, in order, at their real size */
  pages: () => HTMLElement[];
  /** the chart as a PNG picture, if the report has one */
  chartPng: () => string | null;
}

export const ReportDocument = forwardRef<ReportDocumentHandle, { report: Report; plant: string; by: string; generatedAt: Date; scale?: number; chartImage?: string | null; gap?: number }>(
  function ReportDocument({ report: r, plant, by, generatedAt, scale = 1, chartImage, gap = 18 }, ref) {
    const { tx, lang, isRtl } = useTx();
    const { cell, word } = useReportWords();
    const size = A4[r.orientation];
    const rows = useMemo(() => r.rows.slice(0, MAX_DOC_ROWS), [r.rows]);
    const measure = useRef<HTMLDivElement>(null);
    const root = useRef<HTMLDivElement>(null);
    const chart = useRef<EChartsReact>(null);
    const [layout, setLayout] = useState<Layout | null>(null);
    const [fontsReady, setFontsReady] = useState(0);

    useEffect(() => { let on = true; document.fonts?.ready.then(() => on && setFontsReady((n) => n + 1)); return () => { on = false; }; }, []);

    // Measure the opening block and every row once, then fill the pages.
    useLayoutEffect(() => {
      const m = measure.current;
      if (!m) return;
      const topH = (m.querySelector('[data-m="top"]') as HTMLElement | null)?.offsetHeight ?? 0;
      const headH = (m.querySelector('[data-m="head"]') as HTMLElement | null)?.offsetHeight ?? 0;
      const bandH = (m.querySelector('[data-m="band"]') as HTMLElement | null)?.offsetHeight ?? 0;
      const footH = (m.querySelector('[data-m="foot"]') as HTMLElement | null)?.offsetHeight ?? 0;
      const totalH = (m.querySelector('[data-m="total"]') as HTMLElement | null)?.offsetHeight ?? 0;
      const rowH = [...m.querySelectorAll<HTMLElement>('[data-m="row"]')].map((x) => x.offsetHeight);
      const room = size.h - PAD.top - PAD.bottom - bandH - footH - headH - 8;
      const pages: number[][] = [[]];
      let left = room - topH;
      rowH.forEach((h, i) => {
        if (h > left && pages[pages.length - 1].length) { pages.push([]); left = room; }
        pages[pages.length - 1].push(i);
        left -= h;
      });
      if (totalH && totalH > left && pages[pages.length - 1].length) pages.push([]);
      setLayout({ pages });
    }, [r, rows, size.h, lang, fontsReady]);

    useImperativeHandle(ref, () => ({
      pages: () => [...(root.current?.querySelectorAll<HTMLElement>('[data-report-page]') ?? [])],
      chartPng: () => {
        try { return chart.current?.getEchartsInstance().getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' }) ?? null; } catch { return null; }
      },
    }), []);

    const title = lang === 'ar' && r.titleAr ? r.titleAr : r.title;
    const option = useMemo(() => (r.chart ? chartOption(r.chart, tx, word) : null), [r.chart, tx, word]);
    const align = (c: ReportColumn): 'start' | 'end' | 'center' => (c.type === 'num' || c.type === 'pct' ? 'end' : c.type === 'bool' || c.type === 'enum' ? 'center' : 'start');
    const th: React.CSSProperties = { background: BRAND, color: '#fff', fontWeight: 600, fontSize: 10, padding: '7px 6px', border: `1px solid ${BRAND}`, lineHeight: 1.25, verticalAlign: 'middle' };
    const td: React.CSSProperties = { fontSize: 10, padding: '5px 6px', borderBottom: `1px solid ${LINE}`, borderInline: `1px solid ${LINE}`, lineHeight: 1.3, verticalAlign: 'middle', wordBreak: 'break-word' };

    const band = (small?: boolean) => (
      <div data-m="band" style={{ paddingBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 30, height: 30, borderRadius: 7, background: BRAND, color: AMBER, fontWeight: 800, fontSize: 10, display: 'grid', placeItems: 'center', letterSpacing: 0 }}>I360</div>
            <div dir="ltr" style={{ fontWeight: 700, fontSize: 15, color: BRAND }}>Industry<span style={{ color: '#c99700' }}>360°</span></div>
          </div>
          <div style={{ textAlign: 'end', fontSize: 10, color: MUTED, lineHeight: 1.35 }}>
            <div style={{ color: INK, fontWeight: 600, fontSize: 11 }}><bdi>{plant}</bdi></div>
            {small && <div><bdi>{title}</bdi></div>}
          </div>
        </div>
        <div style={{ marginTop: 8, height: 3, background: `linear-gradient(90deg, ${BRAND} 0, ${BRAND} 72%, ${AMBER} 72%, ${AMBER} 100%)` }} />
      </div>
    );

    const top = (live: boolean) => (
      <div data-m="top" style={{ paddingBottom: 12 }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: INK, lineHeight: 1.25 }}><bdi>{title}</bdi></div>
        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: '2px 18px', fontSize: 10.5, color: MUTED }}>
          <span>{tx('Period')}: <b style={{ color: INK, fontWeight: 600 }}>{fmtDate(r.from)} – {fmtDate(r.to)}</b></span>
          <span>{tx('Generated')}: <b style={{ color: INK, fontWeight: 600 }}>{fmtDate(generatedAt.toISOString(), true)}</b></span>
          <span>{tx('By')}: <b style={{ color: INK, fontWeight: 600 }}><bdi>{by}</bdi></b></span>
        </div>
        {r.highlights.length > 0 && (
          <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: `repeat(${Math.min(r.highlights.length, r.orientation === 'landscape' ? 6 : r.highlights.length > 4 ? 3 : r.highlights.length)}, minmax(0, 1fr))`, gap: 8 }}>
            {r.highlights.map((h, i) => (
              <div key={i} style={{ border: `1px solid ${LINE}`, borderRadius: 8, padding: '8px 10px', background: '#fafcfb', borderInlineStart: `3px solid ${h.tone && h.tone !== 'neutral' ? TONE[h.tone] : BRAND}` }}>
                <div style={{ fontSize: 9.5, color: MUTED, lineHeight: 1.3 }}>{h.code ? word(h.label) : tx(h.label)}</div>
                <div style={{ marginTop: 2, fontSize: 18, fontWeight: 700, color: TONE[h.tone ?? 'neutral'], lineHeight: 1.2 }}>
                  <bdi dir="ltr">{h.value == null ? '—' : typeof h.value === 'number' ? (h.kind === 'pct' ? `${h.value.toFixed(1)}%` : fmtNum(h.value, Number.isInteger(h.value) ? 0 : 1)) : h.value}</bdi>
                  {h.unit && h.value != null && <span style={{ marginInlineStart: 4, fontSize: 10, fontWeight: 500, color: MUTED }}>{tx(h.unit)}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
        {r.chart && (
          <div style={{ marginTop: 12, border: `1px solid ${LINE}`, borderRadius: 8, padding: '8px 10px 6px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 600, color: INK, marginBottom: 2 }}>{tx(r.chart.title)}{r.chart.unit ? <span style={{ color: MUTED, fontWeight: 400 }}> ({tx(r.chart.unit)})</span> : null}</div>
            <div dir="ltr" style={{ height: CHART_H }}>
              {!live ? null : chartImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={chartImage} alt="" style={{ width: '100%', height: CHART_H, objectFit: 'contain' }} />
              ) : option ? <ReactECharts ref={chart} option={option} style={{ height: CHART_H, width: '100%' }} notMerge opts={{ renderer: 'canvas' }} /> : null}
            </div>
          </div>
        )}
      </div>
    );

    const head = () => (
      <thead data-m="head">
        <tr>{r.columns.map((c) => <th key={c.key} style={{ ...th, textAlign: align(c) === 'start' ? 'start' : 'center' }}>{tx(c.label)}</th>)}</tr>
      </thead>
    );
    const row = (i: number) => (
      <tr key={i} data-m="row" style={{ background: i % 2 ? '#f5f8f6' : '#fff' }}>
        {r.columns.map((c) => {
          const v = rows[i][c.key];
          const shown = cell(c, v);
          return (
            <td key={c.key} style={{ ...td, textAlign: align(c), fontFamily: c.type === 'code' ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : undefined, fontSize: c.type === 'code' ? 9.5 : 10, whiteSpace: c.type === 'num' || c.type === 'pct' || c.type === 'code' ? 'nowrap' : undefined }}>
              {c.type === 'num' || c.type === 'pct' || c.type === 'code' ? <bdi dir="ltr">{shown}</bdi> : <bdi>{shown}</bdi>}
            </td>
          );
        })}
      </tr>
    );
    const total = () => (r.totals ? (
      <tr key="total" data-m="total">
        {r.columns.map((c, k) => (
          <td key={c.key} style={{ ...td, fontWeight: 700, background: '#eaf2ee', borderTop: `2px solid ${BRAND}`, textAlign: c.total ? 'end' : 'start' }}>
            {c.total ? <bdi dir="ltr">{fmtNum(r.totals![c.key], Number.isInteger(r.totals![c.key]) ? 0 : 1)}</bdi> : k === 0 ? tx('Total') : ''}
          </td>
        ))}
      </tr>
    ) : null);
    const foot = (n: number, of: number) => (
      <div data-m="foot" style={{ marginTop: 'auto', paddingTop: 8, borderTop: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', fontSize: 9, color: MUTED }}>
        <span dir="ltr">Industry360 · {r.code}</span>
        <span>{fmtDate(generatedAt.toISOString(), true)}</span>
        <span>{tx('Page {{n}} of {{of}}', { n, of })}</span>
      </div>
    );
    const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' };
    const pageStyle: React.CSSProperties = { width: size.w, height: size.h, background: '#fff', color: INK, padding: `${PAD.top}px ${PAD.x}px ${PAD.bottom}px`, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative', letterSpacing: 0 };
    const pages = layout?.pages ?? [[]];
    const cut = r.rows.length > rows.length;

    return (
      <div ref={root} dir={isRtl ? 'rtl' : 'ltr'} style={{ position: 'relative' }}>
        {/* the ruler: the same blocks at the same width, never seen */}
        <div ref={measure} aria-hidden style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', insetInlineStart: 0, top: 0, width: size.w - PAD.x * 2, height: 0, overflow: 'hidden' }}>
          {band()}{top(false)}
          <table style={tableStyle}>{head()}<tbody>{rows.map((_, i) => row(i))}{total()}</tbody></table>
          {foot(1, 1)}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: gap * scale }}>
          {pages.map((idx, p) => (
            <div key={p} data-report-fit style={{ width: size.w * scale, height: size.h * scale }}>
              <div data-report-page style={{ ...pageStyle, transform: scale === 1 ? undefined : `scale(${scale})`, transformOrigin: isRtl ? 'top right' : 'top left', boxShadow: '0 1px 3px rgba(15,23,42,.12), 0 8px 24px rgba(15,23,42,.08)' }}>
                {band(p > 0)}
                {p === 0 && top(true)}
                {(idx.length > 0 || p === 0) && (
                  <table style={tableStyle}>
                    {head()}
                    <tbody>
                      {idx.map((i) => row(i))}
                      {!rows.length && <tr><td colSpan={r.columns.length} style={{ ...td, textAlign: 'center', color: MUTED, padding: '18px 6px' }}>{tx('Nothing in this period')}</td></tr>}
                      {p === pages.length - 1 && total()}
                    </tbody>
                  </table>
                )}
                {p === pages.length - 1 && cut && <div style={{ marginTop: 8, fontSize: 9.5, color: MUTED }}>{tx('The first {{n}} of {{all}} rows are shown here. The Excel file carries every row.', { n: rows.length, all: r.rows.length })}</div>}
                {foot(p + 1, pages.length)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  },
);

/** The pages of a report as a PDF file, one A4 page each, exactly as the screen shows them. */
export async function pagesToPdf(pages: HTMLElement[], orientation: 'portrait' | 'landscape', filename: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const pdf = new jsPDF({ orientation, unit: 'pt', format: 'a4', compress: true });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();
  for (let i = 0; i < pages.length; i++) {
    const mark = `report-page-${i}`;
    pages[i].setAttribute('data-capture', mark);
    const canvas = await html2canvas(pages[i], {
      scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true,
      // The screen may show the page smaller than it is: the copy that is pictured is at full size, without its shadow.
      onclone: (doc) => {
        const el = doc.querySelector<HTMLElement>(`[data-capture="${mark}"]`);
        if (el) { el.style.transform = 'none'; el.style.boxShadow = 'none'; const fit = el.parentElement; if (fit) { fit.style.width = 'auto'; fit.style.height = 'auto'; } }
      },
    });
    pages[i].removeAttribute('data-capture');
    if (i) pdf.addPage('a4', orientation);
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, w, h, undefined, 'FAST');
  }
  pdf.setProperties({ title: filename.replace(/\.pdf$/, ''), creator: 'Industry360' });
  pdf.save(filename);
}

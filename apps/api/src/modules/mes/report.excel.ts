/**
 * A report as an Excel workbook a manager can send on as it is: the plant and
 * the brand on top, the period, who made it and when, the figures that open
 * the report, then the table with typed cells (numbers stay numbers, dates
 * stay dates, percentages stay percentages), a totals row, a filter on the
 * header and a page set-up that prints on A4. On an Arabic screen the sheet
 * reads right to left and carries the words the screen shows.
 */
import { Workbook, type Borders, type Fill, type Worksheet } from 'exceljs';

import type { PresentedReport, ReportColumn } from './report.present';

export interface ExcelContext {
  lang: 'en' | 'ar';
  /** English word or label → the words the reader's screen shows */
  labels: Record<string, string>;
  plant: string;
  by: string;
  timeZone: string;
  generatedAt: Date;
  /** the chart of the screen as a PNG data URL, put on a sheet of its own */
  chartPng?: string | null;
}

const BRAND = 'FF0B5134';
const AMBER = 'FFF5B800';
const INK = 'FF0F172A';
const MUTED = 'FF64748B';
const LINE = 'FFD9E0DD';
const ZEBRA = 'FFF5F8F6';
const TONE: Record<string, string> = { good: 'FF0F7B4F', warn: 'FFB45309', bad: 'FFB91C1C', neutral: INK };
const fill = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = (argb = LINE) => ({ style: 'thin' as const, color: { argb } });
const box: Partial<Borders> = { top: thin(), bottom: thin(), left: thin(), right: thin() };

const ACRONYMS = /\b(hse|afc|ncr|fat|sat|iqc|ipqc|ppe|loto|hv|lv|mv|itp|capa|ecn|bom|qc|qa|id|pdf|ip|sld|ga|ptw|erp|oem|ai|cad|rtv|wip|otd|fpy|ct|cnc|ctq|mes|kpi|prif|mtbf|mttr)\b/gi;
/** IN_PROGRESS → In progress, as the screen says a code before it translates it. */
export const humanize = (s: string) => (s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ')).replace(ACRONYMS, (w) => w.toUpperCase());

/** The instant as wall-clock time of the plant, in a Date whose UTC fields carry it (Excel has no time zones). */
export function wallClock(d: Date, timeZone: string): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second));
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const isoInstant = /^\d{4}-\d{2}-\d{2}T/;

export async function reportWorkbook(r: PresentedReport, ctx: ExcelContext): Promise<Buffer> {
  const L = (s: string) => ctx.labels[s] ?? s;
  const word = (v: string) => ctx.labels[v] ?? ctx.labels[humanize(v)] ?? (/^[A-Z][A-Z0-9_]+$/.test(v) ? humanize(v) : v);
  const rtl = ctx.lang === 'ar';
  const wb = new Workbook();
  wb.creator = 'Industry360';
  wb.created = ctx.generatedAt;
  wb.title = rtl && r.titleAr ? r.titleAr : r.title;

  const cols = r.columns;
  const n = Math.max(cols.length, 4);
  const ws = wb.addWorksheet(L('Report').slice(0, 28), {
    views: [{ rightToLeft: rtl, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: r.orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
  });
  const font = rtl ? 'Segoe UI' : 'Calibri';
  const whenText = (d: Date) => wallClock(d, ctx.timeZone).toISOString().slice(0, 16).replace('T', ' ');
  const dayText = (iso: string) => wallClock(new Date(iso), ctx.timeZone).toISOString().slice(0, 10);

  // ── the band: brand and plant
  ws.mergeCells(1, 1, 1, n);
  const band = ws.getCell(1, 1);
  band.value = { richText: [{ text: 'Industry', font: { name: font, bold: true, size: 14, color: { argb: 'FFFFFFFF' } } }, { text: '360°', font: { name: font, bold: true, size: 14, color: { argb: AMBER } } }, { text: `   ${ctx.plant}`, font: { name: font, size: 11, color: { argb: 'FFE2E8F0' } } }] };
  band.fill = fill(BRAND);
  band.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1, readingOrder: rtl ? 'rtl' : 'ltr' };
  ws.getRow(1).height = 30;

  // ── title, period, who and when
  ws.mergeCells(2, 1, 2, n);
  const title = ws.getCell(2, 1);
  title.value = rtl && r.titleAr ? r.titleAr : r.title;
  title.font = { name: font, bold: true, size: 16, color: { argb: INK } };
  title.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1 };
  ws.getRow(2).height = 28;
  ws.mergeCells(3, 1, 3, n);
  const meta = ws.getCell(3, 1);
  meta.value = `${L('Period')}: ${dayText(r.from)} – ${dayText(r.to)}     ${L('Generated')}: ${whenText(ctx.generatedAt)}     ${L('By')}: ${ctx.by}`;
  meta.font = { name: font, size: 10, color: { argb: MUTED } };
  meta.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1 };
  ws.getRow(3).height = 18;
  ws.mergeCells(4, 1, 4, n);
  ws.getCell(4, 1).border = { top: { style: 'medium', color: { argb: AMBER } } };
  ws.getRow(4).height = 6;

  // ── the figures that open the report: a label over its value, as many per line as there are columns
  let row = 5;
  const hs = r.highlights;
  for (let i = 0; i < hs.length; i += n) {
    const part = hs.slice(i, i + n);
    part.forEach((h, k) => {
      const lab = ws.getCell(row, k + 1);
      lab.value = h.code ? word(h.label) : L(h.label);
      lab.font = { name: font, size: 9, color: { argb: MUTED } };
      lab.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      lab.border = { top: thin(), left: thin(), right: thin() };
      lab.fill = fill('FFFAFBFA');
      const val = ws.getCell(row + 1, k + 1);
      if (h.value == null) val.value = '—';
      else if (h.kind === 'pct' && typeof h.value === 'number') { val.value = h.value / 100; val.numFmt = '0.0%'; }
      else if (typeof h.value === 'number') { val.value = h.value; val.numFmt = Number.isInteger(h.value) ? '#,##0' : '#,##0.0'; if (h.unit) val.numFmt += ` "${L(h.unit)}"`; }
      else val.value = h.value;
      val.font = { name: font, bold: true, size: 13, color: { argb: TONE[h.tone ?? 'neutral'] } };
      val.alignment = { horizontal: 'center', vertical: 'middle' };
      val.border = { bottom: thin(), left: thin(), right: thin() };
      val.fill = fill('FFFAFBFA');
    });
    ws.getRow(row).height = 24;
    ws.getRow(row + 1).height = 24;
    row += 2;
  }
  if (hs.length) row += 1;

  // ── the table
  const headerRow = row;
  cols.forEach((c, i) => {
    const cell = ws.getCell(headerRow, i + 1);
    cell.value = L(c.label);
    cell.font = { name: font, bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(BRAND);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = box;
  });
  ws.getRow(headerRow).height = 30;

  const widths = cols.map((c) => Math.max(8, Math.min(30, L(c.label).length + 2)));
  const ints = new Map(cols.map((c) => [c.key, r.rows.every((x) => x[c.key] == null || Number.isInteger(x[c.key]))]));
  const put = (ri: number, ci: number, c: ReportColumn, v: unknown) => {
    const cell = ws.getCell(ri, ci);
    let shown = '';
    if (v == null || v === '') { cell.value = null; }
    else if (c.type === 'pct' && typeof v === 'number') { cell.value = v / 100; cell.numFmt = '0.0%'; shown = '100.0%'; }
    else if (typeof v === 'number') { cell.value = v; cell.numFmt = ints.get(c.key) ? '#,##0' : '#,##0.0'; shown = v.toFixed(1); }
    else if (typeof v === 'boolean') { cell.value = L(v ? 'Yes' : 'No'); shown = String(cell.value); }
    else if (c.type === 'datetime' && typeof v === 'string' && isoInstant.test(v)) { cell.value = wallClock(new Date(v), ctx.timeZone); cell.numFmt = 'dd mmm yyyy hh:mm'; shown = '00 mmm 0000 00:00'; }
    else if (typeof v === 'string' && isoInstant.test(v)) { cell.value = wallClock(new Date(v), ctx.timeZone); cell.numFmt = 'dd mmm yyyy'; shown = '00 mmm 0000'; }
    else if (typeof v === 'string' && isoDay.test(v)) { cell.value = new Date(`${v}T00:00:00Z`); cell.numFmt = 'dd mmm yyyy'; shown = '00 mmm 0000'; }
    else if (c.type === 'enum' && typeof v === 'string') { cell.value = word(v); shown = String(cell.value); }
    else { cell.value = ctx.labels[String(v)] ?? String(v); shown = String(cell.value); }
    const numeric = typeof cell.value === 'number';
    cell.alignment = { vertical: 'middle', horizontal: numeric ? 'right' : c.type === 'bool' || c.type === 'enum' ? 'center' : rtl ? 'right' : 'left', wrapText: c.type === 'text' && shown.length > 40 };
    cell.font = { name: c.type === 'code' ? 'Consolas' : font, size: 10, color: { argb: INK } };
    cell.border = { bottom: thin(), left: thin(), right: thin() };
    widths[ci - 1] = Math.max(widths[ci - 1], Math.min(46, shown.length + 2));
  };
  r.rows.forEach((x, i) => {
    const ri = headerRow + 1 + i;
    cols.forEach((c, k) => put(ri, k + 1, c, x[c.key]));
    if (i % 2) for (let k = 1; k <= cols.length; k++) ws.getCell(ri, k).fill = fill(ZEBRA);
  });
  let last = headerRow + r.rows.length;
  if (!r.rows.length) {
    ws.mergeCells(headerRow + 1, 1, headerRow + 1, n);
    const none = ws.getCell(headerRow + 1, 1);
    none.value = L('Nothing in this period');
    none.font = { name: font, italic: true, size: 10, color: { argb: MUTED } };
    none.alignment = { horizontal: 'center' };
    last = headerRow + 1;
  }
  if (r.totals) {
    last += 1;
    cols.forEach((c, k) => {
      const cell = ws.getCell(last, k + 1);
      if (k === 0 && !c.total) cell.value = L('Total');
      else if (c.total) { cell.value = r.totals![c.key]; cell.numFmt = ints.get(c.key) ? '#,##0' : '#,##0.0'; cell.alignment = { horizontal: 'right' }; }
      cell.font = { name: font, bold: true, size: 10, color: { argb: INK } };
      cell.fill = fill('FFEAF2EE');
      cell.border = { top: { style: 'medium', color: { argb: BRAND } }, bottom: thin(), left: thin(), right: thin() };
    });
  }
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  if (r.rows.length) ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + r.rows.length, column: cols.length } };
  ws.views = [{ rightToLeft: rtl, showGridLines: false, state: 'frozen', ySplit: headerRow }];
  ws.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
  ws.headerFooter.oddFooter = `&L&8Industry360 · ${r.code}&C&8${whenText(ctx.generatedAt)}&R&8&P / &N`;

  // ── the chart of the screen, on a sheet of its own
  const m = ctx.chartPng ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(ctx.chartPng) : null;
  if (m && r.chart) chartSheet(wb, L('Chart').slice(0, 28), L(r.chart.title), m[1], rtl, font);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

function chartSheet(wb: Workbook, name: string, title: string, base64: string, rtl: boolean, font: string): Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ rightToLeft: rtl, showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true } });
  ws.mergeCells(1, 1, 1, 12);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { name: font, bold: true, size: 14, color: { argb: INK } };
  t.alignment = { horizontal: rtl ? 'right' : 'left', vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 26;
  const image = wb.addImage({ base64, extension: 'png' });
  ws.addImage(image, { tl: { col: 0.2, row: 2 }, ext: { width: 860, height: 380 } });
  return ws;
}

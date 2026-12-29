/**
 * How a report is presented: what kind of value every column holds, which
 * columns add up, the figures that open the report and the chart that goes
 * with it. The numbers come from the report itself (analytics.service), this
 * file only says how to read them, so the screen, the PDF and the Excel file
 * show the same report.
 *
 * Labels are English sentences: the screen says them in the reader's language
 * and hands the same words to the Excel export.
 */

export type ColType = 'text' | 'code' | 'num' | 'pct' | 'date' | 'datetime' | 'bool' | 'enum';
export interface ReportColumn { key: string; label: string; type: ColType; total?: boolean }
export interface ReportHighlight {
  label: string;
  /** the label is a code (a department) the screen says in words */
  code?: boolean;
  value: number | string | null;
  unit?: string;
  kind: 'num' | 'pct' | 'text';
  tone?: 'good' | 'warn' | 'bad' | 'neutral';
}
export interface ReportChart {
  type: 'bar' | 'line' | 'pie';
  title: string;
  categories: string[];
  /** the categories are codes (a department, a status) the screen says in words */
  translate?: boolean;
  /** the series names are codes too */
  translateSeries?: boolean;
  series: Array<{ name: string; data: Array<number | null>; stack?: string }>;
  unit?: string;
  horizontal?: boolean;
}
export interface PresentedReport {
  code: string; title: string; titleAr: string; frequency: string; from: string; to: string;
  columns: ReportColumn[];
  rows: Array<Record<string, unknown>>;
  summary?: Record<string, unknown>;
  highlights: ReportHighlight[];
  chart: ReportChart | null;
  /** the sum of every column that adds up, by column key */
  totals: Record<string, number> | null;
  orientation: 'portrait' | 'landscape';
}

type Row = Record<string, unknown>;
type RawReport = Omit<PresentedReport, 'columns' | 'highlights' | 'chart' | 'totals' | 'orientation'> & { columns: Array<{ key: string; label: string }> };

/** column key → type, with `+` after the type when the column adds up */
const COLS: Record<string, Record<string, string>> = {
  // units worked do not add up: one unit is worked by several departments
  production: { dept: 'enum', operations: 'num+', units: 'num', stdHours: 'num+', actualHours: 'num+', efficiency: 'pct' },
  shift: { shift: 'text', dept: 'enum', directHours: 'num+', waitingHours: 'num+', reworkHours: 'num+' },
  downtime: { start: 'datetime', source: 'text', kind: 'enum', cause: 'text', minutes: 'num+', open: 'bool' },
  oee: { date: 'text', department: 'enum', plannedH: 'num', operatingH: 'num', availability: 'pct', performance: 'pct', quality: 'pct', oee: 'pct', target: 'text', status: 'enum', topLoss: 'text' },
  material: { itemNo: 'code', description: 'text', uom: 'text', issued: 'num', returned: 'num', scrapped: 'num', net: 'num' },
  'operator-productivity': { name: 'text', department: 'enum', operations: 'num+', hours: 'num+', earnedHours: 'num+', efficiency: 'pct' },
  rework: { ref: 'code', unit: 'code', ncr: 'code', order: 'text', qty: 'num+', hours: 'num+', status: 'enum' },
  'short-material': { order: 'code', job: 'code', warehouse: 'text', itemNo: 'code', description: 'text', required: 'num', available: 'num', short: 'num', replenishment: 'enum', ref: 'code', eta: 'text', status: 'enum', owner: 'text' },
  'machine-utilization': { machine: 'text', type: 'enum', availableHours: 'num+', runHours: 'num+', downHours: 'num+', utilization: 'pct', breakdowns: 'num+', nextPm: 'text' },
  'capacity-utilization': { dept: 'enum', people: 'num+', capacityHours: 'num+', bookedHours: 'num+', utilization: 'pct', openLoadHours: 'num+' },
  'delayed-orders': { orderNo: 'code', job: 'code', project: 'code', tag: 'code', plannedEnd: 'text', status: 'enum', prep: 'enum', daysLate: 'num', reason: 'text' },
  'quality-summary': { kpi: 'text', department: 'enum', value: 'num', unit: 'text', target: 'text', status: 'enum', basis: 'text' },
  'delivery-performance': { orderNo: 'code', project: 'code', tag: 'code', required: 'text', ready: 'text', onTime: 'bool', daysVariance: 'num' },
  'orders-summary': { orderNo: 'code', job: 'code', item: 'code', type: 'enum', tag: 'code', quantity: 'num+', units: 'num+', prep: 'enum', status: 'enum', plannedEnd: 'text' },
};
const FAMILY: Record<string, string> = {
  'daily-production': 'production', 'weekly-production': 'production', 'monthly-production': 'production',
  'material-consumption': 'material', 'inventory-consumption': 'material',
};

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const r1 = (n: number) => Math.round(n * 10) / 10;
const sum = (rows: Row[], key: string) => r1(rows.reduce((a, r) => a + num(r[key]), 0));
const pctOf = (a: number, b: number) => (b ? r1((a / b) * 100) : null);
const tally = (rows: Row[], key: string) => {
  const m = new Map<string, number>();
  for (const r of rows) { const k = String(r[key] ?? '-'); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
const top = <T,>(rows: T[], by: (r: T) => number, n: number) => [...rows].sort((a, b) => by(b) - by(a)).slice(0, n);
const H = (label: string, value: number | string | null, kind: ReportHighlight['kind'] = 'num', extra: Partial<ReportHighlight> = {}): ReportHighlight => ({ label, value, kind, ...extra });
const toneUp = (v: number | null, good: number, warn: number): ReportHighlight['tone'] => (v == null ? 'neutral' : v >= good ? 'good' : v >= warn ? 'warn' : 'bad');
const toneDown = (v: number | null, good: number, warn: number): ReportHighlight['tone'] => (v == null ? 'neutral' : v <= good ? 'good' : v <= warn ? 'warn' : 'bad');

function shape(family: string, r: RawReport): { highlights: ReportHighlight[]; chart: ReportChart | null } {
  const rows = r.rows;
  const s = (r.summary ?? {}) as Record<string, unknown>;
  switch (family) {
    case 'production': {
      const std = sum(rows, 'stdHours'), act = sum(rows, 'actualHours');
      const eff = pctOf(std, act);
      return {
        highlights: [
          H('Units finished', num(s.unitsFinished)), H('Operations completed', sum(rows, 'operations')),
          H('Standard hours', std, 'num', { unit: 'h' }), H('Actual hours', act, 'num', { unit: 'h' }),
          H('Efficiency', eff, 'pct', { tone: toneUp(eff, 95, 85) }), H('Busbar pieces', num(s.busbarPieces)),
        ],
        chart: rows.length ? { type: 'bar', title: 'Standard against actual hours by department', categories: rows.map((x) => String(x.dept)), translate: true, unit: 'h', series: [{ name: 'Standard hours', data: rows.map((x) => num(x.stdHours)) }, { name: 'Actual hours', data: rows.map((x) => num(x.actualHours)) }] } : null,
      };
    }
    case 'shift': {
      const direct = sum(rows, 'directHours'), waiting = sum(rows, 'waitingHours'), rework = sum(rows, 'reworkHours');
      const all = direct + waiting + rework;
      return {
        highlights: [
          H('Direct hours', direct, 'num', { unit: 'h' }), H('Waiting hours', waiting, 'num', { unit: 'h', tone: toneDown(pctOf(waiting, all), 5, 10) }),
          H('Rework hours', rework, 'num', { unit: 'h', tone: toneDown(pctOf(rework, all), 3, 6) }), H('Productive share', pctOf(direct, all), 'pct', { tone: toneUp(pctOf(direct, all), 90, 80) }),
          H('Shift handovers', Array.isArray(s.handovers) ? s.handovers.length : 0),
        ],
        chart: rows.length ? { type: 'bar', title: 'Hours by department and kind', categories: rows.map((x) => String(x.dept)), translate: true, unit: 'h', series: [{ name: 'Direct hours', data: rows.map((x) => num(x.directHours)), stack: 'h' }, { name: 'Waiting hours', data: rows.map((x) => num(x.waitingHours)), stack: 'h' }, { name: 'Rework hours', data: rows.map((x) => num(x.reworkHours)), stack: 'h' }] } : null,
      };
    }
    case 'downtime': {
      const by = new Map<string, number>();
      for (const x of rows) by.set(String(x.cause), (by.get(String(x.cause)) ?? 0) + num(x.minutes));
      const causes = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      const longest = rows.reduce((a, x) => Math.max(a, num(x.minutes)), 0);
      return {
        highlights: [
          H('Stops', rows.length), H('Hours lost', r1(sum(rows, 'minutes') / 60), 'num', { unit: 'h', tone: rows.length ? 'warn' : 'good' }),
          H('Still open', rows.filter((x) => x.open === true).length, 'num', { tone: rows.some((x) => x.open === true) ? 'bad' : 'good' }),
          H('Longest stop', r1(longest), 'num', { unit: 'min' }), H('Machine breakdowns', rows.filter((x) => x.kind === 'BREAKDOWN').length),
        ],
        chart: causes.length ? { type: 'bar', horizontal: true, title: 'Minutes lost by cause', categories: causes.map(([k]) => k), unit: 'min', series: [{ name: 'Minutes', data: causes.map(([, v]) => r1(v)) }] } : null,
      };
    }
    case 'oee': {
      const period = rows.filter((x) => x.date === 'Period');
      const days = [...new Set(rows.filter((x) => x.date !== 'Period').map((x) => String(x.date)))].sort();
      const depts = [...new Set(period.map((x) => String(x.department)))];
      return {
        highlights: period.map((x) => H(String(x.department), x.oee == null ? null : num(x.oee), 'pct', { code: true, tone: x.status === 'ON_TARGET' ? 'good' : x.status === 'OFF_TARGET' ? 'bad' : 'neutral' })),
        chart: days.length ? { type: 'line', title: 'OEE by day', categories: days, unit: '%', translateSeries: true, series: depts.map((d) => ({ name: d, data: days.map((day) => { const hit = rows.find((x) => x.date === day && x.department === d); return hit?.oee == null ? null : num(hit.oee); }) })) } : null,
      };
    }
    case 'material': {
      const best = top(rows, (x) => num(x.net), 10).filter((x) => num(x.net) > 0);
      return {
        highlights: [H('Items consumed', rows.length), H('Items returned to stock', rows.filter((x) => num(x.returned) > 0).length), H('Items with scrap', rows.filter((x) => num(x.scrapped) > 0).length, 'num', { tone: rows.some((x) => num(x.scrapped) > 0) ? 'warn' : 'good' })],
        chart: best.length ? { type: 'bar', horizontal: true, title: 'Most consumed items', categories: best.map((x) => String(x.itemNo)), series: [{ name: 'Net consumed', data: best.map((x) => num(x.net)) }] } : null,
      };
    }
    case 'operator-productivity': {
      const hours = sum(rows, 'hours'), earned = sum(rows, 'earnedHours');
      const best = top(rows, (x) => num(x.earnedHours), 10);
      return {
        highlights: [H('Operators', rows.length), H('Hours booked', hours, 'num', { unit: 'h' }), H('Standard hours earned', earned, 'num', { unit: 'h' }), H('Efficiency', pctOf(earned, hours), 'pct', { tone: toneUp(pctOf(earned, hours), 95, 85) })],
        chart: best.length ? { type: 'bar', horizontal: true, title: 'Standard hours earned by operator', categories: best.map((x) => String(x.name)), unit: 'h', series: [{ name: 'Standard hours earned', data: best.map((x) => num(x.earnedHours)) }, { name: 'Hours booked', data: best.map((x) => num(x.hours)) }] } : null,
      };
    }
    case 'rework': {
      const st = tally(rows, 'status');
      return {
        highlights: [H('Rework orders', rows.length, 'num', { tone: rows.length ? 'warn' : 'good' }), H('Pieces or units', sum(rows, 'qty')), H('Labour hours', sum(rows, 'hours'), 'num', { unit: 'h' }), H('Tied to an NCR', rows.filter((x) => x.ncr && x.ncr !== '-').length)],
        chart: st.length ? { type: 'pie', title: 'Rework by status', categories: st.map(([k]) => k), translate: true, series: [{ name: 'Rework orders', data: st.map(([, v]) => v) }] } : null,
      };
    }
    case 'short-material': {
      const st = tally(rows, 'status');
      return {
        highlights: [H('Open shortages', rows.length, 'num', { tone: rows.length ? 'warn' : 'good' }), H('Critical', num(s.critical), 'num', { tone: num(s.critical) ? 'bad' : 'good' }), H('Without an arrival date', rows.filter((x) => x.eta === 'no ETA').length, 'num', { tone: rows.some((x) => x.eta === 'no ETA') ? 'bad' : 'good' }), H('Work orders affected', new Set(rows.map((x) => x.order)).size)],
        chart: st.length ? { type: 'pie', title: 'Shortages by status', categories: st.map(([k]) => k), translate: true, series: [{ name: 'Shortages', data: st.map(([, v]) => v) }] } : null,
      };
    }
    case 'machine-utilization': {
      const avail = sum(rows, 'availableHours'), run = sum(rows, 'runHours');
      return {
        highlights: [H('Machines', rows.length), H('Run hours', run, 'num', { unit: 'h' }), H('Utilization', pctOf(run, avail), 'pct'), H('Unplanned stop hours', sum(rows, 'downHours'), 'num', { unit: 'h', tone: sum(rows, 'downHours') ? 'warn' : 'good' }), H('Breakdowns', sum(rows, 'breakdowns'), 'num', { tone: sum(rows, 'breakdowns') ? 'bad' : 'good' })],
        chart: rows.length ? { type: 'bar', horizontal: true, title: 'Utilization by machine', categories: rows.map((x) => String(x.machine)), unit: '%', series: [{ name: 'Utilization', data: rows.map((x) => (x.utilization == null ? null : num(x.utilization))) }] } : null,
      };
    }
    case 'capacity-utilization': {
      const cap = sum(rows, 'capacityHours'), booked = sum(rows, 'bookedHours');
      return {
        highlights: [H('People', sum(rows, 'people')), H('Capacity', cap, 'num', { unit: 'h' }), H('Booked', booked, 'num', { unit: 'h' }), H('Utilization', pctOf(booked, cap), 'pct'), H('Open load', sum(rows, 'openLoadHours'), 'num', { unit: 'h' })],
        chart: rows.length ? { type: 'bar', title: 'Capacity against booked hours', categories: rows.map((x) => String(x.dept)), translate: true, unit: 'h', series: [{ name: 'Capacity', data: rows.map((x) => num(x.capacityHours)) }, { name: 'Booked', data: rows.map((x) => num(x.bookedHours)) }, { name: 'Open load', data: rows.map((x) => num(x.openLoadHours)) }] } : null,
      };
    }
    case 'delayed-orders': {
      const worst = top(rows, (x) => num(x.daysLate), 12);
      return {
        highlights: [H('Delayed orders', rows.length, 'num', { tone: rows.length ? 'bad' : 'good' }), H('Average delay', rows.length ? r1(sum(rows, 'daysLate') / rows.length) : null, 'num', { unit: 'days' }), H('Longest delay', rows.length ? num(worst[0].daysLate) : null, 'num', { unit: 'days' }), H('Still open', rows.filter((x) => !['COMPLETED', 'CLOSED'].includes(String(x.status))).length)],
        chart: worst.length ? { type: 'bar', horizontal: true, title: 'Days late by work order', categories: worst.map((x) => String(x.orderNo)), unit: 'days', series: [{ name: 'Days late', data: worst.map((x) => num(x.daysLate)) }] } : null,
      };
    }
    case 'quality-summary': {
      const st = tally(rows.filter((x) => x.status === 'ON_TARGET' || x.status === 'OFF_TARGET'), 'status');
      const on = rows.filter((x) => x.status === 'ON_TARGET').length, off = rows.filter((x) => x.status === 'OFF_TARGET').length;
      const ncrs = Object.entries(s).filter(([k]) => k.startsWith('NCR ')).reduce((a, [, v]) => a + num(v), 0);
      return {
        highlights: [H('KPIs on target', on, 'num', { tone: 'good' }), H('KPIs off target', off, 'num', { tone: off ? 'bad' : 'good' }), H('KPIs without data', rows.filter((x) => x.status === 'NO_DATA').length), H('NCRs raised', ncrs, 'num', { tone: ncrs ? 'warn' : 'good' })],
        chart: st.length ? { type: 'pie', title: 'Quality KPIs against target', categories: st.map(([k]) => k), translate: true, series: [{ name: 'KPIs', data: st.map(([, v]) => v) }] } : null,
      };
    }
    case 'delivery-performance': {
      const judged = rows.filter((x) => x.onTime != null);
      const late = judged.filter((x) => x.onTime === false).length;
      const list = top(rows.filter((x) => x.daysVariance != null), (x) => num(x.daysVariance), 14);
      return {
        highlights: [H('On-time delivery', s.onTimePct == null ? null : num(s.onTimePct), 'pct', { tone: toneUp(s.onTimePct == null ? null : num(s.onTimePct), 95, 85) }), H('Orders ready', rows.length), H('On time', judged.length - late, 'num', { tone: 'good' }), H('Late', late, 'num', { tone: late ? 'bad' : 'good' })],
        chart: list.length ? { type: 'bar', horizontal: true, title: 'Days against the required date', categories: list.map((x) => String(x.orderNo)), unit: 'days', series: [{ name: 'Days +/-', data: list.map((x) => num(x.daysVariance)) }] } : null,
      };
    }
    case 'orders-summary': {
      const st = tally(rows, 'status');
      return {
        highlights: [H('Work orders', rows.length), H('Units ordered', sum(rows, 'quantity')), H('Units released', sum(rows, 'units')), H('In progress', rows.filter((x) => x.status === 'IN_PROGRESS').length), H('Not released yet', rows.filter((x) => ['PLANNED', 'RELEASE_BLOCKED'].includes(String(x.status))).length)],
        chart: st.length ? { type: 'pie', title: 'Work orders by status', categories: st.map(([k]) => k), translate: true, series: [{ name: 'Work orders', data: st.map(([, v]) => v) }] } : null,
      };
    }
  }
  return { highlights: [], chart: null };
}

/** Add to a report what the screen, the PDF and the Excel file need to lay it out. */
export function presentReport(r: RawReport): PresentedReport {
  const family = FAMILY[r.code] ?? r.code;
  const types = COLS[family] ?? {};
  const first = r.rows[0] ?? {};
  const columns: ReportColumn[] = r.columns.map((c) => {
    const t = types[c.key];
    const type = (t ? t.replace('+', '') : typeof first[c.key] === 'number' ? 'num' : typeof first[c.key] === 'boolean' ? 'bool' : 'text') as ColType;
    return { key: c.key, label: c.label, type, ...(t?.endsWith('+') ? { total: true } : {}) };
  });
  const adding = columns.filter((c) => c.total);
  const totals = adding.length && r.rows.length > 1 ? Object.fromEntries(adding.map((c) => [c.key, sum(r.rows, c.key)])) : null;
  const { highlights, chart } = shape(family, r);
  return { ...r, columns, highlights, chart, totals, orientation: columns.length > 7 ? 'landscape' : 'portrait' };
}

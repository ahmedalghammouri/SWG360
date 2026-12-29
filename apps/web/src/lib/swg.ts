'use client';

/**
 * Shared helpers for the SWG360 screens: translation by English key, status
 * colours, number and date formatting, and API error unpacking.
 */
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { AxiosError } from 'axios';
import { useBreadcrumbStore } from '@/store/breadcrumb-store';
import i18n from '@/lib/i18n';

/**
 * `tx('Release gate')` — English is the key; Arabic comes from locales/ar/swg.json.
 * Interpolation works as usual: `tx('{{n}} panels', { n: 3 })`.
 */
export function useTx() {
  const { t, i18n } = useTranslation('swg');
  const tx = useCallback(
    (key: string, vars?: Record<string, unknown>) =>
      t(key, { keySeparator: false, nsSeparator: false, defaultValue: key, ...(vars ?? {}) }) as string,
    [t],
  );
  const lang = (i18n.language || 'en') as 'en' | 'ar';
  /** Pick the Arabic field of a record when the UI is Arabic and the field exists. */
  const pick = useCallback(
    (row: object | null | undefined, field = 'name') => {
      if (!row) return '';
      const r = row as Record<string, unknown>;
      const ar = r[`${field}Ar`];
      return String((lang === 'ar' && ar ? ar : r[field]) ?? '');
    },
    [lang],
  );
  /** Server text that starts with a count ("3 skills covered") → the "{{n}} skills covered" key. */
  const txN = useCallback(
    (s: string) => {
      const m = /^(\d+) (.+)$/.exec(s);
      return m ? tx(`{{n}} ${m[2]}`, { n: Number(m[1]) }) : tx(s);
    },
    [tx],
  );
  return { tx, txN, lang, isRtl: lang === 'ar', pick };
}

// ─────────────────────────────────────────────────────────── statuses

export type Tone = 'neutral' | 'info' | 'progress' | 'good' | 'warn' | 'bad' | 'muted';

const TONES: Record<string, Tone> = {
  // panel and order life cycle
  PLANNED: 'neutral', RELEASED: 'info', RELEASE_BLOCKED: 'bad', KITTED: 'info', IN_ASSEMBLY: 'progress', IN_PROGRESS: 'progress',
  IN_TEST: 'progress', TESTED: 'good', FAT_PASSED: 'good', RELEASED_FOR_DISPATCH: 'good', SHIPPED: 'muted', COMPLETED: 'good',
  CLOSED: 'muted', CANCELLED: 'muted', ON_HOLD: 'bad', SCRAPPED: 'bad',
  // operations
  WAITING: 'neutral', READY: 'info', PAUSED: 'warn', BLOCKED: 'bad', SKIPPED: 'muted',
  // results
  PASS: 'good', PASSED: 'good', ACCEPTED: 'good', FAIL: 'bad', FAILED: 'bad', REJECTED: 'bad', PENDING: 'warn', NA: 'muted',
  PASSED_WITH_PUNCH: 'warn', SCHEDULED: 'info',
  // quality
  OPEN: 'bad', UNDER_REVIEW: 'warn', DISPOSITIONED: 'warn', REWORK: 'warn', VERIFICATION: 'warn', ACTIVE: 'bad', RELEASED_HOLD: 'good',
  // safety
  REQUESTED: 'warn', APPROVED: 'info', SUSPENDED: 'warn', EXPIRED: 'muted', ACKNOWLEDGED: 'warn', ESCALATED: 'bad', FALSE_POSITIVE: 'muted',
  CRITICAL: 'bad', HIGH: 'bad', MEDIUM: 'warn', LOW: 'info', INFO: 'muted', MINOR: 'warn', MAJOR: 'bad',
  // materials
  AVAILABLE: 'good', RESERVED: 'info', QUARANTINE: 'warn', INSTALLED: 'muted', CONSUMED: 'muted',
  // documents and data book
  AFC: 'good', DRAFT: 'neutral', IFA: 'warn', SUPERSEDED: 'muted', COMPLETE: 'good', PARTIAL: 'warn', MISSING: 'bad', NOT_APPLICABLE: 'muted',
  // integration
  SENT: 'info', DEAD_LETTER: 'bad', VALID: 'good', DUE_SOON: 'warn', OVERDUE: 'bad', OUT_OF_SERVICE: 'bad',
  // order risk
  LATE: 'bad', AT_RISK: 'warn', ON_TRACK: 'good', DONE: 'muted', UNPLANNED: 'neutral',
  // shipments
  PACKING: 'progress', DISPATCHED: 'good', DELIVERED: 'muted',
  // client flow: preparation, copper shop, equipment, approvals, shipping preparation
  INSPECTED: 'good', PENDING_PREPARATION: 'neutral', PACKAGE_REVIEW: 'warn', PACKAGE_APPROVED: 'info', MATERIAL_REQUESTED: 'info',
  MATERIAL_SHORT: 'bad', MATERIAL_READY: 'info', READY_FOR_PRODUCTION: 'good', CORRECTION: 'bad',
  ISSUED: 'info', IN_REVIEW: 'warn', CONFIRMED: 'good', NO_STOCK: 'bad', ACTION_ASSIGNED: 'warn', RESOLVED: 'good',
  DRAWING_CHECKED: 'info', AT_VENDOR: 'warn', INSPECTION: 'warn', PACKED: 'info', TRANSFERRED: 'muted', RECEIVED: 'neutral',
  RUNNING: 'good', IDLE: 'neutral', DOWN: 'bad', MAINTENANCE: 'warn', RETIRED: 'muted',
  NOT_REQUIRED: 'muted', NOT_STARTED: 'neutral', READY_FOR_SHIPMENT: 'good', ACTION_DONE: 'warn', VERIFIED: 'good', REOPENED: 'bad',
  RETURNED: 'info', SHORTAGE: 'bad', ON_TARGET: 'good', OFF_TARGET: 'bad', NO_TARGET: 'muted', NO_DATA: 'muted',
  BREAKDOWN: 'bad', PREVENTIVE: 'info', CORRECTIVE: 'warn', ARCHIVED: 'muted',
};

export const toneOf = (status?: string | null): Tone => (status ? TONES[status] ?? 'neutral' : 'muted');

export const TONE_CLASS: Record<Tone, string> = {
  neutral: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20',
  info: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
  progress: 'bg-brand-500/10 text-brand-700 dark:text-brand-300 border-brand-500/25',
  good: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  warn: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
  bad: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  muted: 'bg-muted text-muted-foreground border-border',
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: 'bg-slate-400', info: 'bg-sky-500', progress: 'bg-brand-500', good: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-rose-500', muted: 'bg-slate-300',
};

/** "RELEASED_FOR_DISPATCH" → "Released for dispatch" (then translated by the caller). */
const ACRONYMS = /\b(hse|afc|ncr|fat|sat|iqc|ipqc|ppe|loto|hv|lv|mv|itp|capa|ecn|bom|qc|qa|id|pdf|ip|sld|ga|ptw|erp|oem|ai|cad|rtv|wip|otd|fpy|ct|cnc|ctq|mes|kpi|prif|mtbf|mttr)\b/gi;
export const humanize = (s?: string | null) =>
  s ? (s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ')).replace(ACRONYMS, (w) => w.toUpperCase()) : '';

// ─────────────────────────────────────────────────────────── formatting

export const fmtNum = (n: unknown, digits = 0) =>
  n == null || n === '' || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits ? 0 : 0 });

export const fmtPct = (n: unknown) => (n == null ? '—' : `${Number(n).toFixed(1)}%`);

/** Arabic UI: Arabic month names, Gregorian calendar, Western digits (as on the shop floor). */
const isAr = () => (i18n.language || 'en').startsWith('ar');
export const dateLocale = () => (isAr() ? 'ar-u-nu-latn-ca-gregory' : 'en-GB');

export function fmtDate(d: unknown, withTime = false) {
  if (!d) return '—';
  const date = new Date(String(d));
  if (Number.isNaN(+date)) return '—';
  const day = date.toLocaleDateString(dateLocale(), { day: '2-digit', month: 'short', year: 'numeric' });
  return withTime ? `${day} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : day;
}

export function fmtAgo(d: unknown) {
  if (!d) return '—';
  const ar = isAr();
  const mins = Math.round((Date.now() - +new Date(String(d))) / 60000);
  if (mins < 1) return ar ? 'الآن' : 'now';
  if (mins < 60) return ar ? `${mins} د` : `${mins} min`;
  const h = Math.round(mins / 60);
  if (h < 48) return ar ? `${h} س` : `${h} h`;
  return ar ? `${Math.round(h / 24)} يوم` : `${Math.round(h / 24)} d`;
}

// ─────────────────────────────────────────────────────────── API errors

export interface ApiProblem { status: number; message: string; problems: string[] }

/** A sentence of the API with numbered blanks and what goes in them (apps/api/src/common/say.ts). */
export interface SaidKey { key: string; vars?: Record<string, string | number | SaidKey>; ar?: string }
/** A sentence of the API (apps/api/src/common/say.ts) in the language of the screen. */
export const sayIn = (k: SaidKey): string => {
  // A name from the records with its own Arabic (a routing step) is shown in it on an Arabic screen.
  if (k.ar && isAr()) return k.ar;
  const vars: Record<string, unknown> = {};
  // A value from the records (a serial, a position like -K1) keeps its own direction inside an Arabic sentence.
  for (const [n, v] of Object.entries(k.vars ?? {})) vars[n] = v && typeof v === 'object' ? sayIn(v as SaidKey) : isAr() ? `\u2068${v}\u2069` : v;
  return i18n.t(k.key, { ns: 'swg', keySeparator: false, nsSeparator: false, defaultValue: k.key, ...vars }) as string;
};

/** A sentence the API sent with its blanks (a `say` value: { message, i18n }), in the screen's language. */
export const saidText = (s: { message?: string; i18n?: SaidKey } | null | undefined): string => (s?.i18n?.key ? sayIn(s.i18n) : s?.message ?? '');

/**
 * The API answers a refused workflow step with a message and, often, every
 * reason. Where it also sends the sentence with its blanks (`i18n`), the reason
 * is given in the language of the screen.
 */
export function apiProblem(e: unknown): ApiProblem {
  const ax = e as AxiosError<{ message?: string | string[]; problems?: string[]; i18n?: SaidKey; i18nProblems?: Array<SaidKey | null> }>;
  const body = ax?.response?.data;
  const msg = Array.isArray(body?.message) ? body!.message.join('; ') : body?.message ?? ax?.message ?? 'Request failed';
  const problems = (body?.problems ?? []).map((text, i) => { const k = body?.i18nProblems?.[i]; return k?.key ? sayIn(k) : text; });
  return { status: ax?.response?.status ?? 0, message: body?.i18n?.key ? sayIn(body.i18n) : String(msg), problems };
}

/** Rows of a paged data-API answer, whatever the shape. */
export function rowsOf<T = Record<string, unknown>>(d: unknown): T[] {
  if (Array.isArray(d)) return d as T[];
  const o = d as { rows?: T[]; data?: T[]; items?: T[] } | null;
  return o?.rows ?? o?.data ?? o?.items ?? [];
}

/** Name a dynamic route segment (an id) in the top breadcrumb, e.g. a UUID → "26-04721". */
export function useCrumb(segment: string | undefined, label: string | null | undefined) {
  const setLabel = useBreadcrumbStore((s) => s.setLabel);
  useEffect(() => { if (segment && label) setLabel(segment, label); }, [segment, label, setLabel]);
}

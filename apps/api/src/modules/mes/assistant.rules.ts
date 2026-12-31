import { createHash } from 'crypto';

/**
 * The rules of the AI assistant that hold without a database or a model:
 * how a reading of the plant is cut down to what a model can take, what stands
 * in front of each question, how a conversation is kept so that it can be sent
 * back as it was, and the limits one person works under.
 */

export type Lang = 'en' | 'ar';

export const ASSISTANT_LIMITS = {
  /** characters of one question */
  questionChars: 2000,
  /** readings in a row the model may ask for before it has to answer */
  rounds: 8,
  /** questions in one conversation; a longer one starts anew */
  turns: 24,
  /** characters of a stored conversation; past it the conversation is full */
  transcriptChars: 350_000,
  /** questions of one person */
  perMinute: 6,
  perHour: 60,
  /** characters of one reading handed to the model */
  readingChars: 12_000,
  /** the most the model may write for one answer, its thinking included */
  maxTokens: 16_000,
  /** conversations shown in the list of one person */
  listed: 50,
} as const;

/* ------------------------------------------------------------------ */
/* The language of a question                                         */
/* ------------------------------------------------------------------ */

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN = /[A-Za-z]/g;

/** Arabic when a good part of the letters are Arabic; the person's own language when the question has no letters. */
export function languageOf(text: string, fallback: Lang): Lang {
  const ar = (text.match(ARABIC) ?? []).length;
  const latin = (text.match(LATIN) ?? []).length;
  if (ar + latin === 0) return fallback;
  return ar > 0 && ar / (ar + latin) >= 0.4 ? 'ar' : 'en';
}

/** The first line of a question as the name of its conversation. */
export function titleOf(question: string, max = 64): string {
  const one = question.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/* ------------------------------------------------------------------ */
/* What stands in front of a question                                 */
/* ------------------------------------------------------------------ */

function partsOf(at: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'long' });
  return Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value])) as Record<string, string>;
}

/** 2026-12-30 11:05 in the plant's zone. */
export function plantTime(at: Date, timeZone: string): string {
  const p = partsOf(at, timeZone);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** A screen path the browser sent, kept only when it reads as one of ours. */
export function screenOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const path = raw.split(/[?#]/)[0];
  return /^\/[A-Za-z0-9\-/]{0,80}$/.test(path) ? path : null;
}

export interface Stamp {
  now: Date;
  timeZone: string;
  role: string;
  lang: Lang;
  screen?: string | null;
  /** readings this person's permissions do not open */
  closed: string[];
}

/**
 * The facts of the moment, written in front of the question and stored with it.
 * They live in the message and not in the instructions, so that the
 * instructions stay word for word the same for every person and every day.
 * The person is told by role only: neither their name nor the plant's is
 * needed for an answer, so neither is sent.
 */
export function stampOf(s: Stamp, question: string): string {
  const p = partsOf(s.now, s.timeZone);
  const lines = [
    '[Context, written by the system]',
    `Time at the plant: ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}, ${p.weekday} (${s.timeZone})`,
    `Asked by: ${s.role.toLowerCase().replace(/_/g, ' ')}`,
    `Answer in: ${s.lang === 'ar' ? 'Arabic' : 'English'}`,
  ];
  if (s.screen) lines.push(`Screen open: ${s.screen}`);
  if (s.closed.length) lines.push(`Readings closed to this person: ${s.closed.join(', ')}`);
  return `${lines.join('\n')}\n\n[Question]\n${question.trim()}`;
}

/** The question as the person typed it, out of a stored message. */
export function questionOf(stamped: string): string {
  const at = stamped.indexOf('\n[Question]\n');
  return at < 0 ? stamped : stamped.slice(at + '\n[Question]\n'.length);
}

/**
 * True when a sentence that came from outside (the provider's account of a refused request) carries a piece of the
 * question: a run of the question's own characters, 24 by default, or the whole of a shorter question. The words of
 * a question are kept in the conversation only, so such a sentence is not written into a log or a note.
 */
export function repeats(sentence: string, question: string, run = 24): boolean {
  const one = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
  const s = one(sentence), q = one(question);
  if (q.length < 12 || s.length < 12) return false;
  if (q.length <= run) return s.includes(q);
  for (let i = 0; i + run <= q.length; i++) if (s.includes(q.slice(i, i + run))) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* A reading, cut down for the model                                  */
/* ------------------------------------------------------------------ */

export interface CompactOptions {
  lang: Lang;
  timeZone: string;
  /** rows of a list that are kept */
  list?: number;
  /** characters of the whole reading */
  budget?: number;
}

/** What a screen needs and an answer does not. */
const DROP = new Set([
  'id', 'factoryId', 'updatedAt', 'deletedAt', 'may', 'can', 'canSave', 'tookMs', 'metadata', 'settings', 'i18n', 'i18nProblems',
  'color', 'href', 'link', 'storageKey', 'sha256', 'sortOrder', 'passwordHash', 'pinHash',
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const DEPTH = 7;
const TEXT = 400;

const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length);

function when(iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const p = partsOf(at, timeZone);
  const day = `${p.year}-${p.month}-${p.day}`;
  // a date kept as midnight, of the plant or of UTC, is a day and not a moment
  if ((p.hour === '00' && p.minute === '00') || /T00:00:00(?:\.0+)?Z$/.test(iso)) return day;
  return `${day} ${p.hour}:${p.minute}`;
}

function shrink(v: unknown, o: Required<Pick<CompactOptions, 'lang' | 'timeZone' | 'list'>>, depth: number): unknown {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? (Number.isInteger(v) ? v : Math.round(v * 100) / 100) : undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    if (UUID.test(v)) return undefined;
    if (ISO.test(v)) return when(v, o.timeZone);
    return v.length > TEXT ? `${v.slice(0, TEXT)}…` : v;
  }
  if (depth >= DEPTH) return undefined;
  if (Array.isArray(v)) {
    const kept = v.map((x) => shrink(x, o, depth + 1)).filter((x) => !empty(x));
    if (kept.length <= o.list) return kept;
    return [...kept.slice(0, o.list), `(${kept.length - o.list} more not shown)`];
  }
  if (typeof v === 'object') {
    const src = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, raw] of Object.entries(src)) {
      if (DROP.has(k)) continue;
      // a name and its Arabic stand side by side: the answer needs the one of its language
      if (k.endsWith('Ar') && k.length > 2) {
        const base = k.slice(0, -2);
        if (base in src) continue;
        if (o.lang !== 'ar') continue;
        const lone = shrink(raw, o, depth + 1);
        if (!empty(lone)) out[base] = lone;
        continue;
      }
      const ar = src[`${k}Ar`];
      const pick = o.lang === 'ar' && !empty(ar) ? ar : raw;
      const val = shrink(pick, o, depth + 1);
      if (!empty(val)) out[k] = val;
    }
    return out;
  }
  return undefined;
}

/**
 * A reading of the plant as text for the model: what only the screen needs is
 * left out, moments are told in the plant's time, names are in the language of
 * the question, long lists and long texts are cut and say so. When the whole
 * is still too long the lists are cut shorter, and at the end the text itself.
 */
export function compact(value: unknown, opts: CompactOptions): string {
  const budget = opts.budget ?? ASSISTANT_LIMITS.readingChars;
  // through JSON first: dates become text, decimals become what they print as
  const plain: unknown = value === undefined ? null : JSON.parse(JSON.stringify(value));
  let list = Math.max(1, opts.list ?? 12);
  for (;;) {
    const text = JSON.stringify(shrink(plain, { lang: opts.lang, timeZone: opts.timeZone, list }, 0) ?? {});
    if (text.length <= budget) return text;
    if (list <= 3) return `${text.slice(0, budget)}… [cut: this reading is longer than can be read at once; ask for a narrower one]`;
    list = Math.ceil(list / 2);
  }
}

/* ------------------------------------------------------------------ */
/* What the model may ask of a reading                                */
/* ------------------------------------------------------------------ */

export type Prop =
  | { type: 'string'; description: string; enum?: readonly string[]; maxLength?: number }
  | { type: 'boolean'; description: string }
  | { type: 'integer'; description: string; minimum?: number; maximum?: number };

export interface InputShape { properties: Record<string, Prop>; required?: readonly string[] }

/** The shape as the model is given it. */
export function schemaOf(shape: InputShape) {
  return { type: 'object' as const, properties: shape.properties, required: [...(shape.required ?? [])], additionalProperties: false };
}

/**
 * What the model asked for, checked against the shape before anything is read.
 * The input arrives as it was streamed and nothing upstream has checked it.
 */
export function checkInput(shape: InputShape, input: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; problems: string[] } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, problems: ['the input is not an object'] };
  const src = input as Record<string, unknown>;
  const problems: string[] = [];
  const value: Record<string, unknown> = {};
  for (const k of Object.keys(src)) if (!(k in shape.properties)) problems.push(`"${k}" is not a field of this reading`);
  for (const [k, p] of Object.entries(shape.properties)) {
    const v = src[k];
    if (v === undefined || v === null) {
      if (shape.required?.includes(k)) problems.push(`"${k}" is required`);
      continue;
    }
    if (p.type === 'string') {
      if (typeof v !== 'string') { problems.push(`"${k}" must be text`); continue; }
      const t = v.trim();
      if (!t) { if (shape.required?.includes(k)) problems.push(`"${k}" is required`); continue; }
      if (t.length > (p.maxLength ?? 120)) { problems.push(`"${k}" is longer than ${p.maxLength ?? 120} characters`); continue; }
      if (p.enum && !p.enum.includes(t)) { problems.push(`"${k}" must be one of ${p.enum.join(', ')}`); continue; }
      value[k] = t;
    } else if (p.type === 'boolean') {
      if (typeof v !== 'boolean') { problems.push(`"${k}" must be true or false`); continue; }
      value[k] = v;
    } else {
      if (typeof v !== 'number' || !Number.isInteger(v)) { problems.push(`"${k}" must be a whole number`); continue; }
      if (p.minimum !== undefined && v < p.minimum) { problems.push(`"${k}" must be at least ${p.minimum}`); continue; }
      if (p.maximum !== undefined && v > p.maximum) { problems.push(`"${k}" must be at most ${p.maximum}`); continue; }
      value[k] = v;
    }
  }
  return problems.length ? { ok: false, problems } : { ok: true, value };
}

/* ------------------------------------------------------------------ */
/* The conversation as the model takes it back                        */
/* ------------------------------------------------------------------ */

/** A block of a message; only its kind matters here, the rest goes back as it came. */
export interface Block { type: string; [k: string]: unknown }
export interface Turn { role: 'user' | 'assistant'; content: string | Block[] }

const isThinking = (b: Block) => b.type === 'thinking' || b.type === 'redacted_thinking';

/**
 * What the instructions, the readings on offer and the model were when a
 * conversation was last answered. The thinking the model left in a
 * conversation belongs to exactly those; when one of them changed with a new
 * release or a new setting, the thinking is taken out before the conversation
 * goes on.
 */
export function fingerprint(system: string, tools: unknown, model: string): string {
  return createHash('sha256').update(JSON.stringify([system, tools, model])).digest('hex').slice(0, 16);
}

/** The conversation without any of the model's thinking: all of it, never a part. */
export function withoutThinking(turns: Turn[]): { turns: Turn[]; removed: number } {
  let removed = 0;
  const out = turns.map((t): Turn => {
    if (t.role !== 'assistant' || !Array.isArray(t.content)) return t;
    const kept = t.content.filter((b) => !isThinking(b));
    if (kept.length === t.content.length) return t;
    removed += t.content.length - kept.length;
    return { role: t.role, content: kept.length ? kept : [{ type: 'text', text: '…' }] };
  });
  return { turns: out, removed };
}

export const hasThinking = (turns: Turn[]) => turns.some((t) => t.role === 'assistant' && Array.isArray(t.content) && t.content.some(isThinking));

/**
 * An answer as it goes back into the conversation. Normally word for word.
 * When another model took over part way (a "fallback" block marks the place),
 * what the first model thought and the readings it asked for before that
 * place are left out, its text and the mark stay where they were, and
 * everything after the mark goes back whole.
 */
export function echoOf(content: Block[]): Block[] {
  const last = content.map((b) => b.type).lastIndexOf('fallback');
  if (last < 0) return content;
  return content.filter((b, i) => i >= last || b.type === 'text' || b.type === 'fallback');
}

/** The readings an answer asks for: only those of the model that finished it. */
export function readingsOf(content: Block[]): Array<Block & { id: string; name: string; input: unknown }> {
  const last = content.map((b) => b.type).lastIndexOf('fallback');
  return content.filter((b, i) => i > last && b.type === 'tool_use') as Array<Block & { id: string; name: string; input: unknown }>;
}

/** The words of an answer. */
export function textOf(content: Block[]): string {
  return content.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text as string).join('').trim();
}

/** A stored conversation, read back; anything that is not one reads as empty. */
export function parseTranscript(raw: string | null | undefined): Turn[] {
  try {
    const v: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((t): t is Turn => !!t && typeof t === 'object' && ((t as Turn).role === 'user' || (t as Turn).role === 'assistant') && (typeof (t as Turn).content === 'string' || Array.isArray((t as Turn).content)));
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Limits of one person                                               */
/* ------------------------------------------------------------------ */

/** So many questions a minute and an hour for each person, counted in memory. */
export class RateWindow {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly perMinute: number, private readonly perHour: number) {}

  /** Counts one question, or says how long to wait. */
  take(key: string, now = Date.now()): { ok: true } | { ok: false; waitSec: number } {
    const kept = (this.hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    const lastMinute = kept.filter((t) => now - t < 60_000);
    let wait = 0;
    if (lastMinute.length >= this.perMinute) wait = Math.max(wait, 60_000 - (now - lastMinute[0]));
    if (kept.length >= this.perHour) wait = Math.max(wait, 3_600_000 - (now - kept[0]));
    if (wait > 0) {
      this.hits.set(key, kept);
      return { ok: false, waitSec: Math.ceil(wait / 1000) };
    }
    kept.push(now);
    this.hits.set(key, kept);
    return { ok: true };
  }
}

/* ------------------------------------------------------------------ */
/* The line to the browser                                            */
/* ------------------------------------------------------------------ */

export interface Source { href: string; en: string; ar: string }

/** What the browser is told while an answer is made. */
export type AssistantEvent =
  | { type: 'start'; conversationId: string; title: string; model: string }
  | { type: 'reading'; id: string; tool: string; en: string; ar: string }
  | { type: 'read'; id: string; ok: boolean }
  | { type: 'text'; delta: string }
  /** what was written so far was a remark before a reading, not the answer */
  | { type: 'retract' }
  | { type: 'sources'; sources: Source[] }
  | { type: 'done'; conversationId: string; turnId: string | null; status: TurnStatus; model: string; note?: { en: string; ar: string } }
  | { type: 'error'; code: string; en: string; ar: string };

export type TurnStatus = 'DONE' | 'STOPPED' | 'REFUSED' | 'CUT' | 'FAILED';

export const frame = (e: AssistantEvent) => `data: ${JSON.stringify(e)}\n\n`;

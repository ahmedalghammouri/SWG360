/**
 * An answer of the AI chat assistant as it arrives: the events the API sends
 * while the model reads and writes (apps/api/src/modules/mes/assistant.rules.ts),
 * and what a question on the screen looks like after each of them.
 * Nothing here touches the network or the page, so it is tested as it is.
 */

export interface Source { href: string; en: string; ar: string }
export interface Said { en: string; ar: string }

export type TurnStatus = 'DONE' | 'STOPPED' | 'REFUSED' | 'CUT' | 'FAILED';

export type AssistantEvent =
  | { type: 'start'; conversationId: string; title: string; model: string }
  | { type: 'reading'; id: string; tool: string; en: string; ar: string }
  | { type: 'read'; id: string; ok: boolean }
  | { type: 'text'; delta: string }
  | { type: 'retract' }
  | { type: 'sources'; sources: Source[] }
  | { type: 'done'; conversationId: string; turnId: string | null; status: TurnStatus; model: string; note?: Said }
  | { type: 'error'; code: string; en: string; ar: string };

export interface ChatReading { id: string; tool: string; en: string; ar: string; state: 'reading' | 'ok' | 'failed' }

/** One question on the screen, with its answer as far as it has come. */
export interface ChatTurn {
  /** the screen's own name for it, before the server has one */
  key: string;
  id: string | null;
  question: string;
  answer: string;
  /** ASKING while the answer is on its way */
  status: 'ASKING' | TurnStatus;
  readings: ChatReading[];
  sources: Source[];
  note: Said | null;
  model: string | null;
  at: string | null;
}

export const newTurn = (key: string, question: string, at: string | null = null): ChatTurn =>
  ({ key, id: null, question, answer: '', status: 'ASKING', readings: [], sources: [], note: null, model: null, at });

/** What the person is told when an answer did not come whole and the server's own words are not at hand. */
export const NOTES: Record<Exclude<TurnStatus, 'DONE'> | 'LOST', Said> = {
  STOPPED: { en: 'Stopped.', ar: 'أُوقفت الإجابة.' },
  REFUSED: { en: 'The AI model declined to answer this question.', ar: 'امتنع نموذج الذكاء الاصطناعي عن إجابة هذا السؤال.' },
  CUT: { en: 'The answer was cut at the length limit. Ask for the rest, or for a narrower answer.', ar: 'قُطعت الإجابة عند حد الطول. اطلب الباقي أو اطلب إجابة أضيق.' },
  FAILED: { en: 'The assistant could not answer. Try again.', ar: 'تعذّر على المساعد الإجابة. حاول مرة أخرى.' },
  LOST: { en: 'The connection to the server was lost before the answer ended. Try again.', ar: 'انقطع الاتصال بالخادم قبل اكتمال الإجابة. حاول مرة أخرى.' },
};

/**
 * The events in what has arrived so far, and the rest that is not a whole
 * event yet. An event is a "data:" line closed by an empty line; a line that
 * starts with a colon only keeps the connection open.
 */
export function readFrames(buffer: string): { events: AssistantEvent[]; rest: string } {
  const events: AssistantEvent[] = [];
  const text = buffer.replace(/\r\n/g, '\n');
  let from = 0;
  for (;;) {
    const end = text.indexOf('\n\n', from);
    if (end < 0) break;
    const data = text.slice(from, end).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    from = end + 2;
    if (!data) continue;
    try {
      const e = JSON.parse(data) as AssistantEvent;
      if (e && typeof e === 'object' && typeof e.type === 'string') events.push(e);
    } catch {
      // a frame that is not ours is passed over
    }
  }
  return { events, rest: text.slice(from) };
}

/** The question on the screen after one more event. */
export function applyEvent(turn: ChatTurn, e: AssistantEvent): ChatTurn {
  switch (e.type) {
    case 'start':
      return { ...turn, model: e.model };
    case 'reading': {
      const reading: ChatReading = { id: e.id, tool: e.tool, en: e.en, ar: e.ar, state: 'reading' };
      return { ...turn, readings: [...turn.readings.filter((r) => r.id !== e.id), reading] };
    }
    case 'read':
      return { ...turn, readings: turn.readings.map((r) => (r.id === e.id ? { ...r, state: e.ok ? 'ok' : 'failed' } : r)) };
    case 'text':
      return { ...turn, answer: turn.answer + e.delta };
    case 'retract':
      return { ...turn, answer: '' };
    case 'sources':
      return { ...turn, sources: e.sources };
    case 'done':
      return {
        ...turn, id: e.turnId, status: e.status, model: e.model || turn.model, note: e.note ?? null,
        // a reading the answer ended in the middle of did not finish
        readings: turn.readings.map((r) => (r.state === 'reading' ? { ...r, state: 'failed' } : r)),
      };
    case 'error':
      return { ...turn, status: 'FAILED', note: { en: e.en, ar: e.ar } };
    default:
      return turn;
  }
}

/** A question as it stands once its answer stopped arriving without a word of the server on how it ended. */
export function endWithout(turn: ChatTurn, why: 'STOPPED' | 'LOST'): ChatTurn {
  if (turn.status !== 'ASKING') return turn;
  return {
    ...turn, status: why === 'STOPPED' ? 'STOPPED' : 'FAILED', note: NOTES[why],
    readings: turn.readings.map((r) => (r.state === 'reading' ? { ...r, state: 'failed' } : r)),
  };
}

/** A question of an earlier day, as the server kept it. */
export interface StoredTurn { id: string; question: string; answer: string; status: string; sources: unknown; model: string | null; createdAt: string }

export function fromStored(t: StoredTurn): ChatTurn {
  const status: TurnStatus = t.status === 'DONE' || t.status === 'STOPPED' || t.status === 'REFUSED' || t.status === 'CUT' ? t.status : 'FAILED';
  const sources = Array.isArray(t.sources) ? (t.sources as Source[]).filter((s) => s && typeof s.href === 'string' && s.href.startsWith('/')) : [];
  return { key: t.id, id: t.id, question: t.question, answer: t.answer ?? '', status, readings: [], sources, note: status === 'DONE' ? null : NOTES[status], model: t.model, at: t.createdAt };
}

/** A path of this system, and nothing that leads out of it. */
export function screenPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const path = raw.split(/[?#]/)[0];
  return /^\/[A-Za-z0-9\-/]{0,80}$/.test(path) && !path.startsWith('//') && !path.startsWith('/assistant') ? path : null;
}

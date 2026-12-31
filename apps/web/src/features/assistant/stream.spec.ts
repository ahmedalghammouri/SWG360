import { type AssistantEvent, NOTES, applyEvent, endWithout, fromStored, newTurn, readFrames, screenPath } from './stream';
import { SUGGESTIONS, suggestionsFor } from './suggestions';

const frame = (e: AssistantEvent) => `data: ${JSON.stringify(e)}\n\n`;

describe('the events of an answer as they arrive', () => {
  it('are read whole, however the network cuts them', () => {
    const all = frame({ type: 'start', conversationId: 'c1', title: 'Late?', model: 'claude-opus-5-6' }) + ': waiting\n\n' + frame({ type: 'text', delta: 'Three\n\norders — ثلاثة' });
    for (let cut = 0; cut <= all.length; cut++) {
      const first = readFrames(all.slice(0, cut));
      const second = readFrames(first.rest + all.slice(cut));
      expect([...first.events, ...second.events]).toEqual([
        { type: 'start', conversationId: 'c1', title: 'Late?', model: 'claude-opus-5-6' },
        { type: 'text', delta: 'Three\n\norders — ثلاثة' },
      ]);
      expect(second.rest).toBe('');
    }
  });

  it('pass over a line that only keeps the connection open and a frame that is not ours', () => {
    const r = readFrames(': waiting\n\ndata: not json\n\nevent: x\ndata: {"type":"retract"}\n\ndata: {"no":"type"}\n\ndata: {"type":"te');
    expect(r.events).toEqual([{ type: 'retract' }]);
    expect(r.rest).toBe('data: {"type":"te');
  });

  it('are read with Windows line ends as well', () => {
    expect(readFrames('data: {"type":"retract"}\r\n\r\n').events).toEqual([{ type: 'retract' }]);
  });
});

describe('a question on the screen, event by event', () => {
  const run = (...events: AssistantEvent[]) => events.reduce(applyEvent, newTurn('k', 'Which orders are late?'));

  it('starts as asked, with nothing read and nothing written', () => {
    expect(newTurn('k', 'q')).toMatchObject({ status: 'ASKING', answer: '', readings: [], sources: [], note: null, id: null });
  });

  it('shows each reading while it is made and how it ended', () => {
    const t = run(
      { type: 'start', conversationId: 'c1', title: 't', model: 'claude-opus-5-6' },
      { type: 'reading', id: 'a', tool: 'orders_and_plan', en: 'Reading the production plan', ar: 'قراءة خطة الإنتاج' },
      { type: 'reading', id: 'b', tool: 'quality_analysis', en: 'Reading the quality analysis', ar: 'قراءة تحليل الجودة' },
      { type: 'read', id: 'a', ok: true },
      { type: 'read', id: 'b', ok: false },
    );
    expect(t.model).toBe('claude-opus-5-6');
    expect(t.readings.map((r) => [r.tool, r.state])).toEqual([['orders_and_plan', 'ok'], ['quality_analysis', 'failed']]);
    expect(t.status).toBe('ASKING');
  });

  it('writes the answer as it comes and takes back a remark made before a reading', () => {
    const t = run(
      { type: 'text', delta: 'Let me look. ' },
      { type: 'retract' },
      { type: 'text', delta: 'Three orders ' },
      { type: 'text', delta: 'are late.' },
    );
    expect(t.answer).toBe('Three orders are late.');
  });

  it('ends with the screens it was read from, the model that wrote it and the server’s name for it', () => {
    const t = run(
      { type: 'text', delta: 'Three.' },
      { type: 'sources', sources: [{ href: '/schedule', en: 'Production schedule', ar: 'جدول الإنتاج' }] },
      { type: 'done', conversationId: 'c1', turnId: 't9', status: 'DONE', model: 'claude-opus-5-6' },
    );
    expect(t).toMatchObject({ status: 'DONE', id: 't9', model: 'claude-opus-5-6', note: null, sources: [{ href: '/schedule' }] });
  });

  it('keeps the note of an answer that did not come whole, and closes a reading left open', () => {
    const t = run(
      { type: 'reading', id: 'a', tool: 'forecast', en: 'Reading the delivery forecast', ar: 'قراءة توقع التسليم' },
      { type: 'done', conversationId: 'c1', turnId: 't9', status: 'FAILED', model: 'claude-opus-5-6', note: { en: 'The AI provider is busy right now. Try again in a minute.', ar: 'مزوّد الذكاء الاصطناعي مشغول الآن. حاول بعد دقيقة.' } },
    );
    expect(t.status).toBe('FAILED');
    expect(t.note?.ar).toContain('مشغول');
    expect(t.readings[0].state).toBe('failed');
  });

  it('takes an error of the server for a failed answer', () => {
    expect(run({ type: 'error', code: 'failed', en: 'The assistant could not answer. Try again.', ar: 'تعذّر' })).toMatchObject({ status: 'FAILED', note: { ar: 'تعذّر' } });
  });

  it('ends by itself when the person stopped it or the line dropped, and only while it was still on its way', () => {
    const asking = run({ type: 'text', delta: 'Three or' });
    expect(endWithout(asking, 'STOPPED')).toMatchObject({ status: 'STOPPED', answer: 'Three or', note: NOTES.STOPPED });
    expect(endWithout(asking, 'LOST')).toMatchObject({ status: 'FAILED', note: NOTES.LOST });
    const done = run({ type: 'done', conversationId: 'c', turnId: 't', status: 'DONE', model: 'm' });
    expect(endWithout(done, 'LOST')).toBe(done);
  });
});

describe('a question of an earlier day', () => {
  const stored = { id: 't1', question: 'q', answer: 'a', status: 'DONE', sources: [{ href: '/schedule', en: 'Production schedule', ar: 'جدول الإنتاج' }], model: 'claude-opus-5-6', createdAt: '2026-12-30T08:00:00.000Z' };

  it('is shown as it was kept', () => {
    expect(fromStored(stored)).toMatchObject({ key: 't1', id: 't1', status: 'DONE', answer: 'a', note: null, sources: [{ href: '/schedule' }], at: stored.createdAt });
  });
  it('gets the usual note of how it ended', () => {
    expect(fromStored({ ...stored, status: 'STOPPED' }).note).toEqual(NOTES.STOPPED);
    expect(fromStored({ ...stored, status: 'CUT' }).note).toEqual(NOTES.CUT);
    expect(fromStored({ ...stored, status: 'SOMETHING_NEW' })).toMatchObject({ status: 'FAILED', note: NOTES.FAILED });
  });
  it('links only to screens of this system', () => {
    const t = fromStored({ ...stored, sources: [{ href: 'https://example.com', en: 'x', ar: 'x' }, { href: '/twin', en: 'Digital twin', ar: 'التوأم الرقمي' }, null, 'x'] });
    expect(t.sources.map((s) => s.href)).toEqual(['/twin']);
    expect(fromStored({ ...stored, sources: 'nothing' }).sources).toEqual([]);
  });
});

describe('the screen a question is asked from', () => {
  it('is told as a path of this system, without what follows the question mark', () => {
    expect(screenPath('/jobs/12579?tab=units')).toBe('/jobs/12579');
    expect(screenPath('/quality/analytics')).toBe('/quality/analytics');
  });
  it('is left out when it is the assistant itself, another site, or not a path', () => {
    expect(screenPath('/assistant')).toBeNull();
    expect(screenPath('//example.com/x')).toBeNull();
    expect(screenPath('https://example.com')).toBeNull();
    expect(screenPath('/a b')).toBeNull();
    expect(screenPath(null)).toBeNull();
    expect(screenPath('')).toBeNull();
  });
});

describe('the questions offered before the first one', () => {
  const all = SUGGESTIONS.map((s) => ({ name: s.reading, open: true }));

  it('are written in both languages and each lean on a reading of its own', () => {
    expect(new Set(SUGGESTIONS.map((s) => s.reading)).size).toBe(SUGGESTIONS.length);
    for (const s of SUGGESTIONS) {
      expect(s.question.en.length).toBeGreaterThan(15);
      expect(s.question.ar).toMatch(/[\u0600-\u06FF]/);
      expect(s.title.ar).toMatch(/[\u0600-\u06FF]/);
    }
  });
  it('are six at most, in their order', () => {
    expect(suggestionsFor(all).map((s) => s.reading)).toEqual(SUGGESTIONS.slice(0, 6).map((s) => s.reading));
  });
  it('leave out what the person’s account does not open', () => {
    const quality = suggestionsFor(all.map((r) => ({ ...r, open: ['quality_analysis', 'my_inbox', 'plant_overview'].includes(r.name) })));
    expect(quality.map((s) => s.reading)).toEqual(['quality_analysis', 'plant_overview', 'my_inbox']);
    expect(suggestionsFor(undefined)).toEqual([]);
  });
});

import { ForbiddenException, HttpException, Logger } from '@nestjs/common';

import type { AssistantModel, ModelCall, ModelReason, ModelReply } from './assistant.model';
import { ASSISTANT_SYSTEM } from './assistant.prompt';
import { ASSISTANT_LIMITS, type AssistantEvent, type Block, type Turn, hasThinking } from './assistant.rules';
import { AssistantService } from './assistant.service';
import { ASSISTANT_TOOLS } from './assistant.tools';

/* ------------------------------------------------------------------ */
/* A plant, a database and a model that stand in for the real ones    */
/* ------------------------------------------------------------------ */

type Row = Record<string, any>;

// what the service writes to the server's log is not what these tests look at
beforeAll(() => Logger.overrideLogger(false));
afterAll(() => Logger.overrideLogger(['log', 'warn', 'error']));

/** The few tables the assistant keeps, in memory. */
function database() {
  const conversations: Row[] = [];
  const turns: Row[] = [];
  const audits: Row[] = [];
  let n = 0;
  /** The plant's own record: its hour, and its module switches as Administration keeps them. */
  const plantRow: Row = { name: 'Dammam Plant', nameAr: 'مصنع الدمام', timezone: 'Asia/Riyadh', settings: null };
  const mine = (where: Row) => (c: Row) => (!where.id || c.id === where.id) && c.userId === where.userId && c.factoryId === where.factoryId;
  const prisma = {
    assistantConversation: {
      findMany: async ({ where }: Row) => conversations.filter(mine(where)).sort((a, b) => b.lastAt - a.lastAt),
      findFirst: async ({ where }: Row) => conversations.find(mine(where)) ?? null,
      create: async ({ data }: Row) => {
        const c = { id: `c${++n}`, transcript: '[]', turns: 0, bound: null, model: null, lastAt: new Date(), ...data };
        conversations.push(c);
        return c;
      },
      update: async ({ where, data }: Row) => {
        const c = conversations.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries<any>(data)) c[k] = v && typeof v === 'object' && 'increment' in v ? c[k] + v.increment : v;
        return c;
      },
      delete: async ({ where }: Row) => { conversations.splice(conversations.findIndex((c) => c.id === where.id), 1); },
    },
    assistantTurn: {
      findMany: async ({ where }: Row) => turns.filter((t) => t.conversationId === where.conversationId),
      create: async ({ data }: Row) => { const t = { id: `t${++n}`, createdAt: new Date(), ...data }; turns.push(t); return { id: t.id }; },
    },
    auditLog: { create: async ({ data }: Row) => { audits.push(data); return data; } },
    user: { findUnique: async () => ({ name: 'Khalid Al-Otaibi', nameAr: 'خالد العتيبي', language: 'en' }) },
    factory: { findUnique: async () => plantRow },
  };
  return { prisma, conversations, turns, audits, plantRow };
}

type Step = (call: ModelCall, on: { text: (d: string) => void; again: () => void }, signal: AbortSignal) => ModelReply | Promise<ModelReply>;

/** The door to the model, answering from a script and keeping every request it was sent. */
class ScriptedModel {
  enabled = true;
  name = 'claude-opus-5-6';
  readonly calls: ModelCall[] = [];
  readonly script: Step[] = [];
  settings() { return { enabled: this.enabled, model: this.name, provider: 'Anthropic', via: null }; }
  async ask(call: ModelCall, on: { text: (d: string) => void; again: () => void }, signal: AbortSignal): Promise<ModelReply> {
    this.calls.push(JSON.parse(JSON.stringify(call)) as ModelCall);
    const step = this.script.shift();
    if (!step) throw new Error('the script of the test ran out');
    return step(call, on, signal);
  }
  failureOf(e: unknown) { return { kind: (e as { kind?: string })?.kind ?? 'other', ...(e as { at?: object })?.at } as ReturnType<AssistantModel['failureOf']>; }
  reasonOf(e: unknown): ModelReason | null { return (e as { why?: ModelReason })?.why ?? null; }
}

const reply = (content: Block[], stopReason: string, over: Partial<ModelReply> = {}): ModelReply =>
  ({ content, stopReason, refusal: null, model: 'claude-opus-5-6', inputTokens: 100, outputTokens: 20, cachedTokens: 60, ...over });
const thought = (n: number): Block => ({ type: 'thinking', thinking: '', signature: `sig-${n}` });
const words = (text: string): Block => ({ type: 'text', text });
const use = (id: string, name: string, input: unknown = {}): Block => ({ type: 'tool_use', id, name, input });

/** The model writes an answer. */
const answers = (text: string, ...before: Block[]): Step => (_c, on) => { on.text(text); return reply([...before, words(text)], 'end_turn'); };
/** The model stops to ask for readings. */
const asks = (...blocks: Block[]): Step => () => reply(blocks, 'tool_use');
/** The request fails the way the door names it; a refusal can carry the provider's own account of it. */
const fails = (kind: string, why?: ModelReason, at?: { status: number; requestId: string }): Step => () => { throw Object.assign(new Error(`model ${kind}`), { kind, why, at }); };

const ALL = ['assistant:use', 'cockpit:read', 'production:read', 'quality:read', 'prep:read', 'safety:read', 'vision:read'];

function plant(over: { permissions?: string[]; role?: string; id?: string } = {}) {
  const store = database();
  const model = new ScriptedModel();
  const readers = {
    kpi: { cockpit: jest.fn(async (_factoryId: string) => ({ kpis: { wipPanels: 17, fpy: 90.9 }, orders: { active: 17 }, id: 'never shown' })) },
    inbox: { inbox: jest.fn(async (_u: unknown) => ({ counts: { total: 1 }, items: [{ id: 'x', kind: 'ncr-disposition', ref: 'NCR-0607', title: 'Decide the disposition', since: '2026-12-28T10:15:00.000Z' }] })) },
    qualityAnalytics: { analytics: jest.fn(async (_u: unknown, q: { days?: string }) => ({ days: Number(q.days), headline: { firstTime: { value: 96.8 } } })) },
    schedule: { plan: jest.fn(async (_u: unknown): Promise<unknown> => { throw new ForbiddenException('The plan is closed for stock-taking'); }) },
    oee: { live: jest.fn(async (_u: unknown): Promise<unknown> => { throw new Error('connect ECONNREFUSED postgres://plant:secret@db'); }) },
  };
  const none = {} as never;
  const service = new AssistantService(
    { prisma: store.prisma } as never, model as unknown as AssistantModel,
    readers.kpi as never, readers.schedule as never, none, none, none, readers.qualityAnalytics as never, none, none, none, readers.oee as never, none, none, readers.inbox as never,
  );
  const user = { id: over.id ?? 'u1', name: 'Khalid Al-Otaibi', role: over.role ?? 'PLANT_MANAGER', factoryId: 'f1', permissions: over.permissions ?? ALL };

  /** Asks one question and waits for its end; gives back what the browser was told. */
  const ask = async (question: string, conversationId?: string, signal: AbortSignal = new AbortController().signal, as = user) => {
    const events: AssistantEvent[] = [];
    const job = await service.begin(as, { question, conversationId, screen: '/cockpit' });
    await job.run((e) => events.push(e), signal);
    const done = events.find((e) => e.type === 'done') as Extract<AssistantEvent, { type: 'done' }>;
    return { events, done, kinds: events.map((e) => e.type), conversationId: job.conversationId, text: events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('') };
  };
  return { ...store, model, readers, service, user, ask };
}

const refusal = async (p: Promise<unknown>) => {
  try { await p; } catch (e) {
    const r = (e as HttpException).getResponse() as { message?: string; i18n?: { key: string } } | string;
    return { status: (e as HttpException).getStatus(), key: typeof r === 'string' ? r : r.i18n?.key ?? r.message };
  }
  throw new Error('it was not refused');
};

/** The messages of the request with that number, as the model was sent them. */
const sent = (m: ScriptedModel, n: number) => m.calls[n].messages as Turn[];
const results = (t: Turn) => (t.content as Block[]).filter((b) => b.type === 'tool_result');

/* ------------------------------------------------------------------ */

describe('the AI assistant: whether it is on and for whom', () => {
  it('is off without a key on the server and says which model answers when it is on', async () => {
    const p = plant();
    expect(await p.service.status(p.user)).toMatchObject({ enabled: true, connected: true, switchedOff: false, model: 'claude-opus-5-6', provider: 'Anthropic' });
    p.model.enabled = false;
    expect(await p.service.status(p.user)).toMatchObject({ enabled: false, connected: false, switchedOff: false });
  });

  it('is off for a plant that switched it off, key or no key, and on again when the plant switches it back', async () => {
    const p = plant();
    p.plantRow.settings = { modules: { assistant: false, copper: false } };
    expect(await p.service.status(p.user)).toMatchObject({ enabled: false, connected: true, switchedOff: true });
    // another module switched off does not touch it
    p.plantRow.settings = { modules: { copper: false } };
    expect(await p.service.status(p.user)).toMatchObject({ enabled: true, switchedOff: false });
    p.plantRow.settings = { modules: { assistant: true } };
    expect((await p.service.status(p.user)).enabled).toBe(true);
  });

  it('tells each person which readings their account opens', async () => {
    const p = plant({ permissions: ['assistant:use', 'cockpit:read'] });
    const open = Object.fromEntries((await p.service.status(p.user)).readings.map((r) => [r.name, r.open]));
    expect(open.plant_overview).toBe(true);
    expect(open.quality_analysis).toBe(false);
    expect(open.orders_and_plan).toBe(false);
    // what waits for the person needs no permission of its own
    expect(open.my_inbox).toBe(true);
    expect(Object.keys(open)).toHaveLength(ASSISTANT_TOOLS.length);
  });

  it('is closed to an account without the permission to ask', async () => {
    const p = plant({ permissions: ['cockpit:read'], role: 'OPERATOR' });
    await expect(p.service.status(p.user)).rejects.toThrow(ForbiddenException);
    await expect(p.service.begin(p.user, { question: 'How is the plant?' })).rejects.toThrow(ForbiddenException);
    await expect(p.service.conversations(p.user)).rejects.toThrow(ForbiddenException);
    expect(p.model.calls).toHaveLength(0);
  });
});

describe('the AI assistant: what is refused before anything is sent', () => {
  it('a question while no key is set', async () => {
    const p = plant();
    p.model.enabled = false;
    expect(await refusal(p.service.begin(p.user, { question: 'How is the plant?' }))).toEqual({ status: 503, key: 'The AI chat assistant is not connected on this server' });
    expect(p.conversations).toHaveLength(0);
  });

  it('a question in a plant that switched the assistant off: nothing is kept and nothing is sent', async () => {
    const p = plant();
    p.plantRow.settings = { modules: { assistant: false } };
    expect(await refusal(p.service.begin(p.user, { question: 'How is the plant?' }))).toEqual({ status: 403, key: 'The AI chat assistant is switched off for this plant' });
    expect(p.conversations).toHaveLength(0);
    expect(p.model.calls).toHaveLength(0);
    // the person is not left marked as waiting for an answer
    p.plantRow.settings = null;
    p.model.script.push(answers('Fine.'));
    expect((await p.ask('How is the plant?')).done.status).toBe('DONE');
  });

  it('an empty question and one past the length limit', async () => {
    const p = plant();
    expect(await refusal(p.service.begin(p.user, { question: '   ' }))).toEqual({ status: 400, key: 'Write a question first' });
    expect(await refusal(p.service.begin(p.user, { question: 42 }))).toEqual({ status: 400, key: 'Write a question first' });
    expect(await refusal(p.service.begin(p.user, { question: 'a'.repeat(ASSISTANT_LIMITS.questionChars + 1) }))).toEqual({ status: 400, key: 'The question is longer than {{1}} characters' });
    expect(p.model.calls).toHaveLength(0);
  });

  it('a second question while the first is being answered, and no longer once it ended', async () => {
    const p = plant();
    p.model.script.push(answers('first'), answers('second'));
    const first = await p.service.begin(p.user, { question: 'one' });
    expect(await refusal(p.service.begin(p.user, { question: 'two' }))).toEqual({ status: 409, key: 'Wait for the answer in progress, or stop it' });
    await first.run(() => undefined, new AbortController().signal);
    expect((await p.ask('two')).done.status).toBe('DONE');
  });

  it('frees the person again when the browser left before the answer began, or when the question was refused', async () => {
    const p = plant();
    p.model.script.push(answers('fine'));
    (await p.service.begin(p.user, { question: 'one' })).drop();
    await refusal(p.service.begin(p.user, { question: 'two', conversationId: 'not mine' }));
    expect((await p.ask('three')).done.status).toBe('DONE');
  });

  it('a conversation of somebody else', async () => {
    const p = plant();
    p.model.script.push(answers('fine'));
    const mine = await p.ask('one');
    const other = { ...p.user, id: 'u2' };
    expect(await refusal(p.service.begin(other, { question: 'two', conversationId: mine.conversationId }))).toMatchObject({ status: 404 });
    expect(await refusal(p.service.conversation(other, mine.conversationId))).toMatchObject({ status: 404 });
    expect(await refusal(p.service.remove(other, mine.conversationId))).toMatchObject({ status: 404 });
    expect(await p.service.conversations(other)).toEqual([]);
    expect(p.conversations).toHaveLength(1);
  });

  it('a conversation that is full', async () => {
    const p = plant();
    p.model.script.push(answers('fine'));
    const { conversationId } = await p.ask('one');
    p.conversations[0].turns = ASSISTANT_LIMITS.turns;
    expect(await refusal(p.service.begin(p.user, { question: 'two', conversationId }))).toEqual({ status: 409, key: 'This conversation is full. Start a new one' });
    expect((await p.service.conversation(p.user, conversationId)).full).toBe(true);
  });

  it('more questions a minute than the server allows one person', async () => {
    process.env.ASSISTANT_PER_MINUTE = '2';
    try {
      const p = plant();
      p.model.script.push(answers('a'), answers('b'), answers('c'));
      await p.ask('one');
      await p.ask('two');
      const r = await refusal(p.service.begin(p.user, { question: 'three' }));
      expect(r).toEqual({ status: 429, key: 'Too many questions. Try again in {{1}} seconds' });
      // another person is not held back
      expect((await p.ask('three', undefined, undefined, { ...p.user, id: 'u2' })).done.status).toBe('DONE');
      expect((await p.service.status(p.user)).limits.perMinute).toBe(2);
    } finally {
      delete process.env.ASSISTANT_PER_MINUTE;
    }
  });
});

describe('the AI assistant: a question, its readings and its answer', () => {
  it('reads through the plant’s own service in the person’s name and answers from it', async () => {
    const p = plant();
    p.model.script.push(asks(thought(1), use('r1', 'plant_overview')), answers('17 units are in work.', thought(2)));
    const r = await p.ask('How is the plant?');

    expect(r.kinds).toEqual(['start', 'reading', 'read', 'text', 'sources', 'done']);
    expect(r.events[1]).toMatchObject({ tool: 'plant_overview', en: 'Reading the main dashboard', ar: 'قراءة اللوحة الرئيسية' });
    expect(r.events[2]).toEqual({ type: 'read', id: 'r1', ok: true });
    expect(r.events[4]).toEqual({ type: 'sources', sources: [{ href: '/cockpit', en: 'Main dashboard', ar: 'اللوحة الرئيسية' }] });
    expect(r.done).toMatchObject({ status: 'DONE', model: 'claude-opus-5-6' });
    expect(r.done.note).toBeUndefined();
    expect(p.readers.kpi.cockpit).toHaveBeenCalledWith('f1');

    // the first request: the standing instructions, every reading on offer, the stamped question
    expect(p.model.calls[0].system).toBe(ASSISTANT_SYSTEM);
    expect(p.model.calls[0].tools).toHaveLength(ASSISTANT_TOOLS.length);
    expect(p.model.calls[0].answerNow).toBe(false);
    const first = sent(p.model, 0);
    expect(first).toHaveLength(1);
    expect(first[0].content).toMatch(/^\[Context, written by the system\]\nTime at the plant: \d{4}-\d\d-\d\d \d\d:\d\d, \w+ \(Asia\/Riyadh\)\nAsked by: plant manager\nAnswer in: English\nScreen open: \/cockpit\n\n\[Question\]\nHow is the plant\?$/);
    // the person is told by role: neither their name nor the plant's leaves with the question
    expect(JSON.stringify(p.model.calls)).not.toMatch(/Khalid|Otaibi|Dammam/);

    // the second request: what the model wrote goes back as it was, then the reading in one message
    const second = sent(p.model, 1);
    expect(second).toHaveLength(3);
    expect(second[1]).toEqual({ role: 'assistant', content: [thought(1), use('r1', 'plant_overview')] });
    expect(results(second[2])).toEqual([{ type: 'tool_result', tool_use_id: 'r1', content: '{"kpis":{"wipPanels":17,"fpy":90.9},"orders":{"active":17}}' }]);

    // kept: the turn the person saw, and the conversation as the model takes it back
    expect(p.turns).toHaveLength(1);
    expect(p.turns[0]).toMatchObject({ question: 'How is the plant?', answer: '17 units are in work.', status: 'DONE', model: 'claude-opus-5-6', inputTokens: 200, outputTokens: 40, cachedTokens: 120, screen: '/cockpit' });
    expect(p.turns[0].tools).toMatchObject([{ tool: 'plant_overview', ok: true }]);
    const kept = JSON.parse(p.conversations[0].transcript) as Turn[];
    expect(kept).toHaveLength(4);
    expect(kept.slice(0, 3)).toEqual(second);
    expect(kept[3]).toEqual({ role: 'assistant', content: [thought(2), words('17 units are in work.')] });
    expect(p.conversations[0]).toMatchObject({ turns: 1, title: 'How is the plant?', language: 'en', model: 'claude-opus-5-6' });
    expect(p.conversations[0].bound).toMatch(/^[0-9a-f]{16}$/);
    expect(p.audits.at(-1)).toMatchObject({ action: 'ASSISTANT_QUESTION', module: 'assistant', userId: 'u1', factoryId: 'f1' });
    expect(p.audits.at(-1)!.newValues).toMatchObject({ status: 'DONE', readings: [{ tool: 'plant_overview', ok: true }] });
    // the audit keeps how it went, never what was asked or answered
    expect(JSON.stringify(p.audits)).not.toContain('How is the plant');
    expect(JSON.stringify(p.audits)).not.toContain('17 units');
  });

  it('asks for an Arabic answer to an Arabic question', async () => {
    const p = plant();
    p.model.script.push(answers('بخير'));
    await p.ask('ما حال المصنع اليوم؟');
    const stamp = sent(p.model, 0)[0].content as string;
    expect(stamp).toContain('Asked by: plant manager');
    expect(stamp).toContain('Answer in: Arabic');
    expect(stamp).not.toMatch(/خالد|الدمام/);
    expect(p.conversations[0].language).toBe('ar');
  });

  it('sends every reading of one request back in one message, in the order asked', async () => {
    const p = plant();
    p.model.script.push(asks(use('a', 'plant_overview'), use('b', 'my_inbox')), answers('done'));
    const r = await p.ask('overview and my inbox');
    const back = sent(p.model, 1)[2];
    expect(back.role).toBe('user');
    expect(results(back).map((b) => b.tool_use_id)).toEqual(['a', 'b']);
    expect(String(results(back)[1].content)).toContain('"since":"2026-12-28 13:15"');
    expect(r.kinds).toEqual(['start', 'reading', 'read', 'reading', 'read', 'text', 'sources', 'done']);
    expect((r.events.find((e) => e.type === 'sources') as { sources: unknown[] }).sources).toHaveLength(2);
    expect(p.readers.inbox.inbox).toHaveBeenCalledWith(p.user);
  });

  it('names a source once however often it was read', async () => {
    const p = plant();
    p.model.script.push(asks(use('a', 'plant_overview')), asks(use('b', 'plant_overview')), answers('done'));
    const r = await p.ask('twice');
    expect((r.events.find((e) => e.type === 'sources') as { sources: unknown[] }).sources).toHaveLength(1);
    expect(p.readers.kpi.cockpit).toHaveBeenCalledTimes(2);
  });

  it('takes back a remark the model wrote before it went to read', async () => {
    const p = plant();
    p.model.script.push((_c, on) => { on.text('Let me look. '); return reply([words('Let me look. '), use('a', 'plant_overview')], 'tool_use'); }, answers('17 units.'));
    const r = await p.ask('How is the plant?');
    expect(r.kinds).toEqual(['start', 'text', 'retract', 'reading', 'read', 'text', 'sources', 'done']);
    expect(p.turns[0].answer).toBe('17 units.');
  });

  it('lets the model read eight times and then asks it to answer with what it holds', async () => {
    const p = plant();
    for (let i = 0; i < ASSISTANT_LIMITS.rounds; i++) p.model.script.push(asks(use(`r${i}`, 'plant_overview')));
    p.model.script.push(answers('That is what I found.'));
    const r = await p.ask('keep reading');
    expect(r.done.status).toBe('DONE');
    expect(p.model.calls).toHaveLength(ASSISTANT_LIMITS.rounds + 1);
    expect(p.model.calls.map((c) => c.answerNow)).toEqual([...Array(ASSISTANT_LIMITS.rounds).fill(false), true]);
  });
});

describe('the AI assistant: a reading that is not made', () => {
  it('one the person’s account does not open: the plant’s service is never asked and the model is told why', async () => {
    const p = plant({ permissions: ['assistant:use', 'cockpit:read'] });
    p.model.script.push(asks(use('q', 'quality_analysis', { days: 30 })), answers('Your account does not open quality.'));
    const r = await p.ask('How is quality?');
    expect(p.readers.qualityAnalytics.analytics).not.toHaveBeenCalled();
    expect(results(sent(p.model, 1)[2])).toEqual([{ type: 'tool_result', tool_use_id: 'q', is_error: true, content: 'The person asking has no permission for this reading (it needs quality:read). Their account does not open this part of the system.' }]);
    expect(r.events).toContainEqual({ type: 'read', id: 'q', ok: false });
    expect(r.kinds).not.toContain('sources');
    expect(sent(p.model, 0)[0].content).toContain('Readings closed to this person: orders_and_plan, order_detail, work_cycle');
    expect(p.turns[0].tools).toMatchObject([{ tool: 'quality_analysis', ok: false }]);
  });

  it('one asked for with an input that does not fit: nothing is read and the model is told what is wrong', async () => {
    const p = plant();
    p.model.script.push(asks(use('q', 'quality_analysis', { days: 7, everything: true })), answers('sorry'));
    await p.ask('quality of the week');
    expect(p.readers.qualityAnalytics.analytics).not.toHaveBeenCalled();
    const [back] = results(sent(p.model, 1)[2]);
    expect(back.is_error).toBe(true);
    const told = JSON.parse(String(back.content));
    expect(told.INVALID_JSON).toBe('{"days":7,"everything":true}');
    expect(told.problems).toEqual(expect.arrayContaining(['"everything" is not a field of this reading', '"days" must be at least 30']));
  });

  it('one that does not exist: the model is told, the browser is shown nothing', async () => {
    const p = plant();
    p.model.script.push(asks(use('x', 'delete_everything', { sure: true })), answers('I cannot do that.'));
    const r = await p.ask('delete everything');
    expect(results(sent(p.model, 1)[2])).toEqual([{ type: 'tool_result', tool_use_id: 'x', is_error: true, content: 'There is no reading called "delete_everything".' }]);
    expect(r.kinds).toEqual(['start', 'text', 'done']);
  });

  it('one the plant’s service refuses: the model is told the reason the service gave', async () => {
    const p = plant();
    p.model.script.push(asks(use('o', 'orders_and_plan')), answers('The plan is closed.'));
    await p.ask('late orders');
    expect(results(sent(p.model, 1)[2])[0]).toMatchObject({ is_error: true, content: 'The system refused this reading: The plan is closed for stock-taking' });
  });

  it('one that breaks inside the system: the model is told so, and nothing of the fault leaves the plant', async () => {
    const p = plant();
    p.model.script.push(asks(use('o', 'oee')), answers('That part could not be read.'));
    const r = await p.ask('oee today');
    const [back] = results(sent(p.model, 1)[2]);
    expect(back).toMatchObject({ is_error: true, content: 'This reading failed inside the system. Say that this part could not be read right now.' });
    expect(JSON.stringify(p.model.calls)).not.toContain('postgres://');
    expect(JSON.stringify(r.events)).not.toContain('postgres://');
    expect(r.done.status).toBe('DONE');
  });

  it('one inside a reply that did not stop to read: a request cut off half way is never carried out', async () => {
    const p = plant();
    p.model.script.push(() => reply([words('The plan '), use('o', 'plant_overview', { half: 'cu' })], 'max_tokens'));
    const r = await p.ask('overview');
    expect(p.readers.kpi.cockpit).not.toHaveBeenCalled();
    expect(r.done.status).toBe('CUT');
    // and such a reply is not kept in the conversation: a request without its result cannot be sent back
    expect(p.conversations[0].transcript).toBe('[]');
    expect(p.conversations[0].turns).toBe(0);
  });
});

describe('the AI assistant: a conversation that goes on', () => {
  it('sends the earlier questions and answers back exactly as they were, the model’s thinking included', async () => {
    const p = plant();
    p.model.script.push(asks(thought(1), use('r1', 'plant_overview')), answers('17 units.', thought(2)), answers('Yes.', thought(3)));
    const one = await p.ask('How is the plant?');
    const before = p.conversations[0].transcript;
    await p.ask('Is that good?', one.conversationId);

    const third = sent(p.model, 2);
    expect(JSON.stringify(third.slice(0, 4))).toBe(before);
    expect(third).toHaveLength(5);
    expect(third[4].content).toMatch(/\[Question\]\nIs that good\?$/);
    expect(p.conversations).toHaveLength(1);
    expect(p.conversations[0].turns).toBe(2);
    // only ever added to
    expect(p.conversations[0].transcript.startsWith(before.slice(0, -1))).toBe(true);
    const seen = await p.service.conversation(p.user, one.conversationId);
    expect(seen.turns.map((t: Row) => [t.question, t.answer, t.status])).toEqual([['How is the plant?', '17 units.', 'DONE'], ['Is that good?', 'Yes.', 'DONE']]);
    expect(seen.full).toBe(false);
  });

  it('gives every person the same instructions and the same readings on offer; what differs stands in the question', async () => {
    const p = plant();
    p.model.script.push(answers('a'), answers('b'));
    await p.ask('one');
    await p.ask('two', undefined, undefined, { ...p.user, id: 'u2', role: 'QUALITY_MANAGER', permissions: ['assistant:use', 'quality:read'] });
    expect(p.model.calls[1].system).toBe(p.model.calls[0].system);
    expect(JSON.stringify(p.model.calls[1].tools)).toBe(JSON.stringify(p.model.calls[0].tools));
    expect(sent(p.model, 1)[0].content).toContain('quality manager');
    expect(p.conversations[0].bound).toBe(p.conversations[1].bound);
    // nothing of the person or the day stands in the instructions
    expect(ASSISTANT_SYSTEM).not.toMatch(/Khalid|Dammam|2026|2027/);
  });

  it('leaves the model’s earlier thinking out, all of it, once the model was changed on the server', async () => {
    const p = plant();
    p.model.script.push(asks(thought(1), use('r1', 'plant_overview')), answers('17 units.', thought(2)), answers('Yes.', thought(3)), answers('Still yes.'));
    const one = await p.ask('How is the plant?');
    const boundBefore = p.conversations[0].bound;
    p.model.name = 'claude-opus-5-5';
    await p.ask('Is that good?', one.conversationId);

    const third = sent(p.model, 2);
    expect(hasThinking(third)).toBe(false);
    expect(third[1].content).toEqual([use('r1', 'plant_overview')]);
    expect(third[3].content).toEqual([words('17 units.')]);
    // kept that way from here on, under the new mark; the new answer's own thinking stays
    expect(p.conversations[0].bound).not.toBe(boundBefore);
    const kept = JSON.parse(p.conversations[0].transcript) as Turn[];
    expect(hasThinking(kept.slice(0, 4))).toBe(false);
    expect(kept[5].content).toEqual([thought(3), words('Yes.')]);
    await p.ask('And now?', one.conversationId);
    expect(JSON.stringify(sent(p.model, 3).slice(0, 6))).toBe(JSON.stringify(kept));
  });

  it('when the provider refuses the conversation as it was kept: removes the earlier thinking for good and asks once more', async () => {
    const p = plant();
    p.model.script.push(answers('17 units.', thought(1)), fails('request'), answers('Yes.'));
    const one = await p.ask('How is the plant?');
    const r = await p.ask('Is that good?', one.conversationId);

    expect(r.done.status).toBe('DONE');
    expect(p.model.calls).toHaveLength(3);
    expect(hasThinking(sent(p.model, 1))).toBe(true);
    expect(hasThinking(sent(p.model, 2))).toBe(false);
    expect(sent(p.model, 2)).toHaveLength(3);
    expect(hasThinking(JSON.parse(p.conversations[0].transcript))).toBe(false);
    expect(p.conversations[0].turns).toBe(2);
  });

  it('the log of that second try carries what the provider wrote about the conversation', async () => {
    const p = plant();
    const warn = jest.spyOn((p.service as unknown as { logger: Logger }).logger, 'warn');
    p.model.script.push(answers('17 units.', thought(1)), fails('request', { type: 'invalid_request_error', code: null, said: 'messages.1.content.0: the thinking block cannot be read with this key' }), answers('Yes.'));
    const one = await p.ask('How is the plant?');
    await p.ask('Is that good?', one.conversationId);
    expect(warn).toHaveBeenCalledWith(`Assistant: the provider refused conversation ${one.conversationId} as it was kept (messages.1.content.0: the thinking block cannot be read with this key); its earlier thinking was removed and the question is asked once more`);
  });

  it('asks once more only once, and not at all when there is no thinking to remove', async () => {
    const p = plant();
    p.model.script.push(answers('17 units.', thought(1)), fails('request'), fails('request'));
    const one = await p.ask('How is the plant?');
    const again = await p.ask('Is that good?', one.conversationId);
    expect(again.done.status).toBe('FAILED');
    expect(p.model.calls).toHaveLength(3);
    // the thinking was removed and stays removed, the failed question added nothing
    expect(hasThinking(JSON.parse(p.conversations[0].transcript))).toBe(false);
    expect(p.conversations[0].turns).toBe(1);

    const q = plant();
    q.model.script.push(fails('request'));
    expect((await q.ask('How is the plant?')).done.status).toBe('FAILED');
    expect(q.model.calls).toHaveLength(1);
  });
});

describe('the AI assistant: an answer that does not come whole', () => {
  it('stopped by the person: what was written is kept for them to see, the conversation stays as it was', async () => {
    const p = plant();
    p.model.script.push(answers('17 units.'));
    const one = await p.ask('How is the plant?');
    const before = p.conversations[0].transcript;

    const stop = new AbortController();
    p.model.script.push((_c, on) => { on.text('The late orders are '); stop.abort(); throw Object.assign(new Error('aborted'), { kind: 'stopped' }); });
    const r = await p.ask('Which orders are late?', one.conversationId, stop.signal);
    expect(r.done).toMatchObject({ status: 'STOPPED', note: { en: 'Stopped.', ar: 'أُوقفت الإجابة.' } });
    expect(p.turns[1]).toMatchObject({ question: 'Which orders are late?', answer: 'The late orders are ', status: 'STOPPED' });
    expect(p.conversations[0].transcript).toBe(before);
    expect(p.conversations[0].turns).toBe(1);

    // and the person can ask again at once
    p.model.script.push(answers('Three.'));
    expect((await p.ask('Which orders are late?', one.conversationId)).done.status).toBe('DONE');
    expect(sent(p.model, 2)).toHaveLength(3);
  });

  it('stopped between two readings: no further request is made', async () => {
    const p = plant();
    const stop = new AbortController();
    p.model.script.push(() => { stop.abort(); return reply([use('a', 'plant_overview')], 'tool_use'); });
    const r = await p.ask('overview', undefined, stop.signal);
    expect(r.done.status).toBe('STOPPED');
    expect(p.model.calls).toHaveLength(1);
  });

  it('declined by the model: says so and keeps nothing in the conversation', async () => {
    const p = plant();
    p.model.script.push((_c, on) => { on.text('I can'); return reply([words('I can')], 'refusal', { refusal: 'cyber' }); });
    const r = await p.ask('something the model declines');
    expect(r.done).toMatchObject({ status: 'REFUSED', note: { en: 'The AI model declined to answer this question.' } });
    expect(p.turns[0]).toMatchObject({ status: 'REFUSED', answer: 'I can' });
    expect(p.conversations[0].transcript).toBe('[]');
  });

  it('cut at the length limit: the part that was written stays, with a note', async () => {
    const p = plant();
    p.model.script.push(() => reply([words('The first half')], 'max_tokens'));
    const r = await p.ask('a very long report');
    expect(r.done).toMatchObject({ status: 'CUT' });
    expect(r.done.note?.ar).toContain('قُطعت الإجابة');
    expect(p.conversations[0].turns).toBe(1);
    expect(JSON.parse(p.conversations[0].transcript)).toHaveLength(2);
  });

  it('written by another model that took over: its name is kept, and the first model’s thinking and requests do not go back', async () => {
    const p = plant();
    const mark: Block = { type: 'fallback', from: { model: 'claude-opus-5-6' }, to: { model: 'claude-opus-4-8' } };
    p.model.script.push(
      () => reply([thought(1), words('The plan '), use('dropped', 'plant_overview'), mark, thought(2), use('kept', 'my_inbox')], 'tool_use', { model: 'claude-opus-4-8' }),
      (_c, on) => { on.text('has one item waiting.'); return reply([words('has one item waiting.')], 'end_turn', { model: 'claude-opus-4-8' }); },
    );
    const r = await p.ask('what waits for me');
    expect(r.done).toMatchObject({ status: 'DONE', model: 'claude-opus-4-8' });
    // only the model that finished the reply is read for
    expect(p.readers.kpi.cockpit).not.toHaveBeenCalled();
    expect(p.readers.inbox.inbox).toHaveBeenCalledTimes(1);
    const second = sent(p.model, 1);
    expect(second[1].content).toEqual([words('The plan '), mark, thought(2), use('kept', 'my_inbox')]);
    expect(results(second[2]).map((b) => b.tool_use_id)).toEqual(['kept']);
    expect(p.turns[0].model).toBe('claude-opus-4-8');
  });

  it.each([
    ['key', 'The AI provider refused the key of this plant'],
    ['credit', 'has no credit to use, or has reached its spending limit'],
    ['request', 'The AI provider did not accept the request'],
    ['busy', 'The AI provider is busy right now'],
    ['offline', 'could not reach the AI provider'],
    ['model', 'The AI model named in the settings was not found'],
    ['other', 'The assistant could not answer'],
  ])('a request that fails (%s): tells the person what to do and keeps the question beside the conversation', async (kind, sentence) => {
    const p = plant();
    p.model.script.push(fails(kind));
    const r = await p.ask('How is the plant?');
    expect(r.done.status).toBe('FAILED');
    expect(r.done.note?.en).toContain(sentence);
    expect(r.done.note?.ar).toBeTruthy();
    expect(p.turns[0]).toMatchObject({ status: 'FAILED', question: 'How is the plant?' });
    expect(p.conversations[0]).toMatchObject({ turns: 0, transcript: '[]' });
  });

  describe('a request the provider refused', () => {
    const low: ModelReason = { type: 'invalid_request_error', code: null, said: 'Your credit balance is too low to access the Anthropic API.' };

    it('an administrator reads the provider\'s own sentence on the screen, in one piece inside the Arabic line', async () => {
      const p = plant({ permissions: [...ALL, 'admin:read'] });
      p.model.script.push(fails('request', low));
      const r = await p.ask('How is the plant?');
      expect(r.done.status).toBe('FAILED');
      expect(r.done.note?.en).toBe(`The AI provider did not accept the request. The reason is written in the server's log for the administrator. The provider's message: "${low.said}"`);
      expect(r.done.note?.ar).toContain(`نص رسالة المزوّد: «\u2068${low.said}\u2069»`);
    });

    it('anybody else is told whom to turn to, without the provider\'s sentence', async () => {
      const p = plant();
      p.model.script.push(fails('request', low));
      const r = await p.ask('How is the plant?');
      expect(r.done.note).toEqual({ en: 'The AI provider did not accept the request. The reason is written in the server\'s log for the administrator.', ar: 'لم يقبل مزوّد الذكاء الاصطناعي الطلب. السبب مكتوب في سجل الخادم لمدير النظام.' });
    });

    it('a refusal without a sentence leaves the administrator the usual note', async () => {
      const p = plant({ permissions: [...ALL, 'admin:read'] });
      p.model.script.push(fails('key', { type: 'permission_error', code: null, said: null }));
      expect((await p.ask('How is the plant?')).done.note?.en).toBe('The AI provider refused the key of this plant. The administrator needs to check the assistant\'s key on the server.');
    });

    it('the server\'s log names the refusal and carries the provider\'s sentence, and never the question', async () => {
      const p = plant();
      const warn = jest.spyOn((p.service as unknown as { logger: Logger }).logger, 'warn');
      p.model.script.push(fails('credit', { type: 'rate_limit_error', code: 'enforced_spend_limit_reached', said: 'You have reached your API usage limits.' }, { status: 429, requestId: 'req_7' }));
      await p.ask('How many orders are late at Orbit Works?');
      expect(warn).toHaveBeenCalledWith('Assistant: request to the model failed (credit 429, rate_limit_error, enforced_spend_limit_reached, request req_7): You have reached your API usage limits.');
      expect(warn.mock.calls.flat().join(' ')).not.toContain('Orbit');
    });

    it('a sentence that repeats words of the question is neither shown nor logged', async () => {
      const p = plant({ permissions: [...ALL, 'admin:read'] });
      const warn = jest.spyOn((p.service as unknown as { logger: Logger }).logger, 'warn');
      p.model.script.push(fails('request', { type: 'invalid_request_error', code: null, said: 'messages.0.content: "How many orders are late at Orbit Works?" is not accepted' }, { status: 400, requestId: 'req_8' }));
      const r = await p.ask('How many orders are late at Orbit Works?');
      expect(r.done.note?.en).toBe('The AI provider did not accept the request. The reason is written in the server\'s log for the administrator.');
      expect(warn).toHaveBeenCalledWith('Assistant: request to the model failed (request 400, invalid_request_error, request req_8): the provider\'s sentence is left out, it repeats words of the question');
      expect(warn.mock.calls.flat().join(' ')).not.toContain('Orbit');
    });

    it('a failure that is no refusal is logged by its name alone', async () => {
      const p = plant();
      const warn = jest.spyOn((p.service as unknown as { logger: Logger }).logger, 'warn');
      p.model.script.push(fails('offline'));
      await p.ask('How is the plant?');
      expect(warn).toHaveBeenCalledWith('Assistant: request to the model failed (offline): Error');
    });
  });

  it('a conversation too long for the model: says to start a new one', async () => {
    const p = plant();
    p.model.script.push(() => reply([], 'model_context_window_exceeded'));
    expect((await p.ask('one more')).done.note?.en).toBe('This conversation has become too long for the model. Start a new one.');
  });

  it('an answer with no words: counts as failed and is not kept', async () => {
    const p = plant();
    p.model.script.push(() => reply([thought(1)], 'end_turn'));
    expect((await p.ask('anything')).done.status).toBe('FAILED');
    expect(p.conversations[0].turns).toBe(0);
  });
});

describe('the AI assistant: a person’s own conversations', () => {
  it('lists them, shows one as it was seen, and removes one with its questions', async () => {
    const p = plant();
    p.model.script.push(asks(use('a', 'plant_overview')), answers('17 units.'), answers('fine'));
    const one = await p.ask('How is the plant?');
    await p.ask('Another conversation');
    expect((await p.service.conversations(p.user)).map((c: Row) => c.title).sort()).toEqual(['Another conversation', 'How is the plant?']);

    const seen = await p.service.conversation(p.user, one.conversationId);
    expect(seen).toMatchObject({ id: one.conversationId, title: 'How is the plant?', full: false });
    expect(seen.turns[0]).toMatchObject({ question: 'How is the plant?', answer: '17 units.', status: 'DONE', sources: [{ href: '/cockpit' }] });

    expect(await p.service.remove(p.user, one.conversationId)).toEqual({ removed: true });
    expect(p.conversations.map((c) => c.title)).toEqual(['Another conversation']);
    expect(p.audits.at(-1)).toMatchObject({ action: 'ASSISTANT_CONVERSATION_DELETE', entityId: one.conversationId });
  });
});

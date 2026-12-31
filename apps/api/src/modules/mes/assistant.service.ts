import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { say } from '../../common/say';
import { moduleStates } from '../setup/plant-modules';
import { AiService } from './ai.service';
import { AnalyticsService } from './analytics.service';
import { AssistantModel, type ModelFailure, type ModelReply } from './assistant.model';
import { ASSISTANT_SYSTEM } from './assistant.prompt';
import {
  ASSISTANT_LIMITS, RateWindow, type AssistantEvent, type Block, type Lang, type Source, type Turn, type TurnStatus,
  checkInput, compact, echoOf, fingerprint, hasThinking, languageOf, parseTranscript, readingsOf, repeats, schemaOf, screenOf, stampOf, textOf, titleOf, withoutThinking,
} from './assistant.rules';
import { ASSISTANT_TOOLS, type Readers, type ToolContext, toolByName } from './assistant.tools';
import { ClipsService } from './clips.service';
import { type Actor, can, factoryOf, requirePermission } from './common';
import { MesCore } from './core.service';
import { InboxService } from './inbox.service';
import { JourneyService } from './journey.service';
import { KpiService } from './kpi.service';
import { OeeService } from './oee.service';
import { OrdersService } from './orders.service';
import { PrepService } from './prep.service';
import { QualityAnalyticsService } from './quality-analytics.service';
import { QualityCentreService } from './quality-centre.service';
import { ScheduleService } from './schedule.service';
import { TwinService } from './twin.service';

type Note = { en: string; ar: string };

/** What the person is told when an answer did not come whole. */
const NOTES = {
  stopped: { en: 'Stopped.', ar: 'أُوقفت الإجابة.' },
  refused: { en: 'The AI model declined to answer this question.', ar: 'امتنع نموذج الذكاء الاصطناعي عن إجابة هذا السؤال.' },
  cut: { en: 'The answer was cut at the length limit. Ask for the rest, or for a narrower answer.', ar: 'قُطعت الإجابة عند حد الطول. اطلب الباقي أو اطلب إجابة أضيق.' },
  key: { en: 'The AI provider refused the key of this plant. The administrator needs to check the assistant\'s key on the server.', ar: 'رفض مزوّد الذكاء الاصطناعي مفتاح هذا المصنع. على مدير النظام مراجعة مفتاح المساعد على الخادم.' },
  credit: { en: 'The plant\'s account at the AI provider has no credit to use, or has reached its spending limit. The administrator needs to check the account at the provider.', ar: 'حساب المصنع لدى مزوّد الذكاء الاصطناعي ليس به رصيد متاح، أو بلغ حدّ الإنفاق. على مدير النظام مراجعة الحساب لدى المزوّد.' },
  busy: { en: 'The AI provider is busy right now. Try again in a minute.', ar: 'مزوّد الذكاء الاصطناعي مشغول الآن. حاول بعد دقيقة.' },
  offline: { en: 'The plant\'s server could not reach the AI provider. Check the server\'s connection to the internet.', ar: 'تعذّر على خادم المصنع الوصول إلى مزوّد الذكاء الاصطناعي. راجع اتصال الخادم بالإنترنت.' },
  model: { en: 'The AI model named in the settings was not found. The administrator needs to check the model\'s name on the server.', ar: 'لم يُعثر على نموذج الذكاء الاصطناعي المسمّى في الإعدادات. على مدير النظام مراجعة اسم النموذج على الخادم.' },
  long: { en: 'This conversation has become too long for the model. Start a new one.', ar: 'أصبحت هذه المحادثة أطول مما يقرؤه النموذج. ابدأ محادثة جديدة.' },
  request: { en: 'The AI provider did not accept the request. The reason is written in the server\'s log for the administrator.', ar: 'لم يقبل مزوّد الذكاء الاصطناعي الطلب. السبب مكتوب في سجل الخادم لمدير النظام.' },
  failed: { en: 'The assistant could not answer. Try again.', ar: 'تعذّر على المساعد الإجابة. حاول مرة أخرى.' },
} satisfies Record<string, Note>;

/** What a refused request is called on the screen, by the kind of refusal. */
const REFUSALS: Partial<Record<ModelFailure, Note>> = { key: NOTES.key, credit: NOTES.credit, busy: NOTES.busy, offline: NOTES.offline, model: NOTES.model, request: NOTES.request };

interface Reading { tool: string; input: Record<string, unknown>; ok: boolean; ms: number }

const positive = (raw: string | undefined, usual: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : usual;
};

/** One question on its way to an answer. */
interface Job {
  user: Actor;
  factoryId: string;
  conversation: { id: string; title: string; bound: string | null; transcript: string; turns: number };
  question: string;
  stamped: string;
  lang: Lang;
  timeZone: string;
  screen: string | null;
}

/**
 * The AI assistant: a person asks about the plant in their own words, the
 * model reads what it needs through the plant's own services in that
 * person's name, and answers.
 *
 * What leaves the plant is the question, the few lines of context in front of
 * it (the plant's time, the person's role, the language, the screen that is
 * open) and the readings the model asked for; it goes to the model's provider
 * under the plant's own key. The person's name and the plant's are not sent. What stays is everything else, the conversation
 * included: it is kept here, with its owner, and read by nobody else.
 *
 * The conversation is kept in the form the model takes it back and is only
 * ever added to. The model leaves notes of its own in it (its thinking) that
 * hold only while everything before them is unchanged, so a question whose
 * answer did not finish adds nothing: it is kept beside the conversation for
 * the person to see, and the conversation itself stays as it was.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  /** Questions of one person a minute and an hour. The server's settings ASSISTANT_PER_MINUTE and ASSISTANT_PER_HOUR change them. */
  private readonly perMinute = positive(process.env.ASSISTANT_PER_MINUTE, ASSISTANT_LIMITS.perMinute);
  private readonly perHour = positive(process.env.ASSISTANT_PER_HOUR, ASSISTANT_LIMITS.perHour);
  private readonly rate = new RateWindow(this.perMinute, this.perHour);
  /** one answer at a time for each person */
  private readonly busy = new Set<string>();
  /** The readings as the model is offered them: the same list for everybody, so that the instructions and the list never differ between two people. A reading closed to somebody answers so when it is asked for. */
  private readonly offered = ASSISTANT_TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: schemaOf(t.input), eager_input_streaming: true }));
  private readonly readers: Readers;

  constructor(
    private readonly core: MesCore,
    private readonly model: AssistantModel,
    kpi: KpiService, schedule: ScheduleService, orders: OrdersService, journey: JourneyService, twin: TwinService,
    qualityAnalytics: QualityAnalyticsService, qualityCentre: QualityCentreService, ai: AiService, analytics: AnalyticsService,
    oee: OeeService, prep: PrepService, clips: ClipsService, inbox: InboxService,
  ) {
    this.readers = { prisma: core.prisma, kpi, schedule, orders, journey, twin, qualityAnalytics, qualityCentre, ai, analytics, oee, prep, clips, inbox };
  }

  private get prisma() { return this.core.prisma; }

  private bound() { return fingerprint(ASSISTANT_SYSTEM, this.offered, this.model.settings().model); }

  /**
   * The sentence the provider wrote about a request it refused, when it can be written down: never one that
   * repeats words of the question, which stay in the conversation alone.
   */
  private saidOf(e: unknown, question: string): string | null {
    const said = this.model.reasonOf(e)?.said ?? null;
    return said && !repeats(said, question) ? said : null;
  }

  // ───────────────────────────────────────────────────────────── reading

  /** Whether the assistant is on, which model answers, and what this person may ask it about. */
  async status(user: Actor) {
    requirePermission(user, 'assistant:use');
    const s = this.model.settings();
    const plant = await this.plantOf(factoryOf(user));
    return {
      // on only when the server holds a key and the plant has not switched the assistant off
      enabled: s.enabled && plant.on, connected: s.enabled, switchedOff: !plant.on, model: s.model, provider: s.provider, via: s.via,
      limits: { questionChars: ASSISTANT_LIMITS.questionChars, turns: ASSISTANT_LIMITS.turns, perMinute: this.perMinute, perHour: this.perHour },
      readings: ASSISTANT_TOOLS.map((t) => ({ name: t.name, en: t.doing.en, ar: t.doing.ar, open: t.needs.every((p) => can(user, p)) })),
    };
  }

  /** The plant's hour and its own switch for the assistant (Administration, Modules): switched off, nothing is asked of the model. */
  private async plantOf(factoryId: string) {
    const f = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true, settings: true } });
    return { timeZone: f?.timezone || 'Asia/Riyadh', on: moduleStates(f?.settings).assistant !== false };
  }

  /** The person's own conversations, newest first. */
  async conversations(user: Actor) {
    requirePermission(user, 'assistant:use');
    return this.prisma.assistantConversation.findMany({
      where: { userId: user.id, factoryId: factoryOf(user) }, orderBy: { lastAt: 'desc' }, take: ASSISTANT_LIMITS.listed,
      select: { id: true, title: true, turns: true, lastAt: true, language: true },
    });
  }

  private async own(user: Actor, id: string) {
    const c = await this.prisma.assistantConversation.findFirst({ where: { id, userId: user.id, factoryId: factoryOf(user) } });
    if (!c) throw new NotFoundException(say`Conversation not found`);
    return c;
  }

  private full(c: { turns: number; transcript: string }) {
    return c.turns >= ASSISTANT_LIMITS.turns || c.transcript.length > ASSISTANT_LIMITS.transcriptChars;
  }

  /** One conversation as the person saw it: each question with its answer, where it was read from, and how it ended. */
  async conversation(user: Actor, id: string) {
    requirePermission(user, 'assistant:use');
    const c = await this.own(user, id);
    const turns = await this.prisma.assistantTurn.findMany({
      where: { conversationId: c.id }, orderBy: { createdAt: 'asc' },
      select: { id: true, question: true, answer: true, status: true, sources: true, model: true, createdAt: true },
    });
    return { id: c.id, title: c.title, lastAt: c.lastAt, full: this.full(c), turns };
  }

  /** A person removes a conversation of their own; its questions and answers go with it. */
  async remove(user: Actor, id: string) {
    requirePermission(user, 'assistant:use');
    const c = await this.own(user, id);
    await this.prisma.assistantConversation.delete({ where: { id: c.id } });
    await this.audit(user, c.factoryId, 'ASSISTANT_CONVERSATION_DELETE', c.id, { turns: c.turns });
    return { removed: true };
  }

  private async audit(user: Actor, factoryId: string, action: string, id: string, values: Record<string, unknown>) {
    await this.prisma.auditLog.create({ data: { factoryId, userId: user.id, action, module: 'assistant', entityType: 'AssistantConversation', entityId: id, newValues: values as Prisma.InputJsonValue } }).catch(() => undefined);
  }

  // ───────────────────────────────────────────────────────────── asking

  /**
   * Takes a question in. Everything that can refuse it does so here, as an
   * ordinary refusal, before a single word is streamed. What comes back runs
   * the answer and tells the browser how it goes.
   */
  async begin(user: Actor, body: { conversationId?: unknown; question?: unknown; screen?: unknown }) {
    requirePermission(user, 'assistant:use');
    const factoryId = factoryOf(user);
    if (!this.model.settings().enabled) throw new ServiceUnavailableException(say`The AI chat assistant is not connected on this server`);
    const plant = await this.plantOf(factoryId);
    if (!plant.on) throw new ForbiddenException(say`The AI chat assistant is switched off for this plant`);
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) throw new BadRequestException(say`Write a question first`);
    if (question.length > ASSISTANT_LIMITS.questionChars) throw new BadRequestException(say`The question is longer than ${ASSISTANT_LIMITS.questionChars} characters`);
    if (this.busy.has(user.id)) throw new ConflictException(say`Wait for the answer in progress, or stop it`);
    this.busy.add(user.id);
    try {
      let conv = typeof body.conversationId === 'string' && body.conversationId ? await this.own(user, body.conversationId) : null;
      if (conv && this.full(conv)) throw new ConflictException(say`This conversation is full. Start a new one`);

      const take = this.rate.take(user.id);
      if (!take.ok) throw new HttpException(say`Too many questions. Try again in ${take.waitSec} seconds`, HttpStatus.TOO_MANY_REQUESTS);

      const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { language: true } });
      const lang = languageOf(question, me?.language === 'ar' ? 'ar' : 'en');
      const timeZone = plant.timeZone;
      const screen = screenOf(body.screen);
      const stamped = stampOf({
        now: new Date(), timeZone, lang, screen, role: user.role,
        closed: ASSISTANT_TOOLS.filter((t) => !t.needs.every((p) => can(user, p))).map((t) => t.name),
      }, question);

      if (!conv) conv = await this.prisma.assistantConversation.create({ data: { factoryId, userId: user.id, title: titleOf(question), language: lang } });
      const job: Job = { user, factoryId, conversation: conv, question, stamped, lang, timeZone, screen };
      return {
        conversationId: conv.id,
        /** Makes the answer and tells the browser how it goes. Never throws: what goes wrong is told as the end of the answer. */
        run: async (tell: (e: AssistantEvent) => void, signal: AbortSignal) => {
          try {
            await this.answer(job, tell, signal);
          } finally {
            this.busy.delete(user.id);
          }
        },
        /** When the answer is never run: the browser left before it began. */
        drop: () => { this.busy.delete(user.id); },
      };
    } catch (e) {
      this.busy.delete(user.id);
      throw e;
    }
  }

  private async answer(job: Job, tell: (e: AssistantEvent) => void, signal: AbortSignal) {
    const started = Date.now();
    const { conversation: conv } = job;
    const settings = this.model.settings();
    const bound = this.bound();
    tell({ type: 'start', conversationId: conv.id, title: conv.title, model: settings.model });

    // The conversation as it was last answered. When the instructions, the readings on offer or the model changed
    // since then, the model's earlier thinking no longer holds: all of it is taken out, once, and the conversation
    // is kept that way from here on.
    let history = parseTranscript(conv.transcript);
    if (conv.bound && conv.bound !== bound && hasThinking(history)) {
      history = withoutThinking(history).turns;
      this.logger.log(`Assistant: conversation ${conv.id} goes on under changed instructions, readings or model; its earlier thinking is left out`);
    }
    const messages: Turn[] = [...history, { role: 'user', content: job.stamped }];

    const ctx: ToolContext = { user: job.user, lang: job.lang, timeZone: job.timeZone, s: this.readers };
    const readings: Reading[] = [];
    const sources: Source[] = [];
    const tokens = { input: 0, output: 0, cached: 0 };
    let status: TurnStatus = 'FAILED';
    let note: Note | undefined = NOTES.failed;
    let answer = '';
    let written = '';
    let answeredBy = settings.model;
    let complete = false;
    let cleared = false;

    try {
      for (let round = 0; round <= ASSISTANT_LIMITS.rounds; round++) {
        if (signal.aborted) { status = 'STOPPED'; note = NOTES.stopped; break; }
        written = '';
        let reply: ModelReply;
        try {
          reply = await this.model.ask(
            { system: ASSISTANT_SYSTEM, tools: this.offered, messages, answerNow: round === ASSISTANT_LIMITS.rounds },
            { text: (delta) => { written += delta; tell({ type: 'text', delta }); }, again: () => { if (written) tell({ type: 'retract' }); written = ''; } },
            signal,
          );
        } catch (e) {
          // A request the provider calls invalid, in a conversation that carries earlier thinking: the thinking is
          // what a changed key, account or model makes invalid. It is taken out for good, here and in what is
          // stored, and the question is asked once more.
          if (!cleared && this.model.failureOf(e).kind === 'request' && hasThinking(messages)) {
            cleared = true;
            const clean = withoutThinking(messages).turns;
            messages.splice(0, messages.length, ...clean);
            history = withoutThinking(history).turns;
            await this.prisma.assistantConversation.update({ where: { id: conv.id }, data: { transcript: JSON.stringify(history) } }).catch(() => undefined);
            if (written) tell({ type: 'retract' });
            const said = this.saidOf(e, job.question);
            this.logger.warn(`Assistant: the provider refused conversation ${conv.id} as it was kept${said ? ` (${said})` : ''}; its earlier thinking was removed and the question is asked once more`);
            round -= 1;
            continue;
          }
          throw e;
        }
        tokens.input += reply.inputTokens; tokens.output += reply.outputTokens; tokens.cached += reply.cachedTokens;
        answeredBy = reply.model || answeredBy;
        const echo = echoOf(reply.content);

        // Readings are made only when the model stopped to ask for them. A reply that ended any other way (declined,
        // cut at the length limit) can hold a request that was cut off half way: it is never carried out.
        if (reply.stopReason === 'tool_use') {
          const asked = readingsOf(reply.content);
          if (written) tell({ type: 'retract' });
          messages.push({ role: 'assistant', content: echo });
          const results: Block[] = [];
          for (const block of asked) {
            const r = await this.read(ctx, block, tell);
            readings.push(r.reading);
            if (r.source && !sources.some((s) => s.href === r.source!.href)) sources.push(r.source);
            results.push(r.result);
          }
          // every reading of one request goes back in one message
          messages.push({ role: 'user', content: results });
          continue;
        }
        if (reply.stopReason === 'pause_turn') {
          // the provider paused a long turn: the reply goes back as it is and the turn goes on
          messages.push({ role: 'assistant', content: echo });
          continue;
        }
        if (reply.stopReason === 'end_turn' || reply.stopReason === 'stop_sequence') {
          answer = textOf(echo);
          messages.push({ role: 'assistant', content: echo });
          status = 'DONE'; note = undefined; complete = !!answer;
          if (!answer) { status = 'FAILED'; note = NOTES.failed; }
          break;
        }
        if (reply.stopReason === 'max_tokens') {
          answer = textOf(echo);
          status = answer ? 'CUT' : 'FAILED'; note = answer ? NOTES.cut : NOTES.failed;
          // a cut answer of words only can stay in the conversation; one that was cut inside a request for a reading cannot
          if (answer && !echo.some((b) => b.type === 'tool_use')) { messages.push({ role: 'assistant', content: echo }); complete = true; }
          break;
        }
        if (reply.stopReason === 'refusal') {
          answer = written;
          status = 'REFUSED'; note = NOTES.refused;
          this.logger.warn(`Assistant: the model declined a question (${reply.refusal ?? 'unnamed'}), conversation ${conv.id}`);
          break;
        }
        if (reply.stopReason === 'model_context_window_exceeded') { status = 'FAILED'; note = NOTES.long; break; }
        this.logger.warn(`Assistant: the model stopped with "${reply.stopReason}", conversation ${conv.id}`);
        status = 'FAILED'; note = NOTES.failed;
        break;
      }
    } catch (e) {
      const f = this.model.failureOf(e);
      const why = this.model.reasonOf(e);
      const said = this.saidOf(e, job.question);
      answer = written;
      if (f.kind === 'stopped') { status = 'STOPPED'; note = NOTES.stopped; }
      else {
        status = 'FAILED';
        const usual = REFUSALS[f.kind] ?? NOTES.failed;
        // The provider's own sentence tells one refusal from another (no credit, a field it does not take, a key
        // without access): an administrator reads it here, everybody else is told whom to turn to. It is quoted as
        // the provider wrote it, kept in one piece inside the Arabic line.
        note = said && can(job.user, 'admin:read')
          ? { en: `${usual.en} The provider's message: "${said}"`, ar: `${usual.ar} نص رسالة المزوّد: «\u2068${said}\u2069»` }
          : usual;
        // never the key, never the question: the kind of failure, the provider's names for it, what the provider
        // needs to find the request, and the sentence the provider wrote about it
        const names = [`${f.kind}${f.status ? ` ${f.status}` : ''}`, why?.type, why?.code, f.requestId ? `request ${f.requestId}` : null].filter(Boolean).join(', ');
        this.logger.warn(`Assistant: request to the model failed (${names}): ${said ?? (why?.said ? 'the provider\'s sentence is left out, it repeats words of the question' : e instanceof Error ? e.name : 'error')}`);
      }
    }

    // What the person saw is kept in every case. The conversation itself takes the question and its answer only
    // when the answer finished; otherwise it stays as it was.
    const turn = await this.prisma.assistantTurn.create({
      data: {
        conversationId: conv.id, question: job.question, answer, status,
        sources: sources as unknown as Prisma.InputJsonValue, tools: readings as unknown as Prisma.InputJsonValue,
        model: answeredBy, inputTokens: tokens.input, outputTokens: tokens.output, cachedTokens: tokens.cached, ms: Date.now() - started, screen: job.screen,
      },
      select: { id: true },
    }).catch((e) => { this.logger.error(`Assistant: could not keep a turn: ${e instanceof Error ? e.message : e}`); return null; });
    await this.prisma.assistantConversation.update({
      where: { id: conv.id },
      data: complete
        ? { transcript: JSON.stringify(messages), bound, turns: { increment: 1 }, lastAt: new Date(), model: answeredBy, language: job.lang }
        : { lastAt: new Date() },
    }).catch((e) => this.logger.error(`Assistant: could not keep a conversation: ${e instanceof Error ? e.message : e}`));
    await this.audit(job.user, job.factoryId, 'ASSISTANT_QUESTION', conv.id, {
      turnId: turn?.id ?? null, status, model: answeredBy, readings: readings.map((r) => ({ tool: r.tool, ok: r.ok })), inputTokens: tokens.input, outputTokens: tokens.output,
    });

    if (sources.length) tell({ type: 'sources', sources });
    tell({ type: 'done', conversationId: conv.id, turnId: turn?.id ?? null, status, model: answeredBy, ...(note ? { note } : {}) });
  }

  /**
   * One reading the model asked for. The person's permissions decide first,
   * then what was asked is checked against the reading's shape, then the
   * plant's own service is asked in that person's name. Whatever goes wrong
   * is told to the model as the result, so that it can say so or ask again.
   */
  private async read(ctx: ToolContext, block: { id: string; name: string; input: unknown }, tell: (e: AssistantEvent) => void): Promise<{ result: Block; reading: Reading; source?: Source }> {
    const started = Date.now();
    const tool = toolByName.get(block.name);
    const input = block.input && typeof block.input === 'object' && !Array.isArray(block.input) ? (block.input as Record<string, unknown>) : {};
    let shown = false;
    const fail = (text: string) => {
      if (shown) tell({ type: 'read', id: block.id, ok: false });
      return { result: { type: 'tool_result', tool_use_id: block.id, is_error: true, content: text } as Block, reading: { tool: block.name, input, ok: false, ms: Date.now() - started } };
    };
    if (!tool) return fail(`There is no reading called "${block.name}".`);
    tell({ type: 'reading', id: block.id, tool: tool.name, en: tool.doing.en, ar: tool.doing.ar });
    shown = true;

    const missing = tool.needs.filter((p) => !can(ctx.user, p));
    if (missing.length) return fail(`The person asking has no permission for this reading (it needs ${missing.join(', ')}). Their account does not open this part of the system.`);
    const checked = checkInput(tool.input, block.input ?? {});
    if (!checked.ok) return fail(JSON.stringify({ INVALID_JSON: JSON.stringify(block.input ?? null).slice(0, 600), problems: checked.problems }));

    try {
      const raw = await tool.run(ctx, checked.value);
      const text = compact(raw, { lang: ctx.lang, timeZone: ctx.timeZone, list: tool.list, budget: tool.budget });
      tell({ type: 'read', id: block.id, ok: true });
      return { result: { type: 'tool_result', tool_use_id: block.id, content: text }, reading: { tool: tool.name, input: checked.value, ok: true, ms: Date.now() - started }, source: tool.source(checked.value) };
    } catch (e) {
      if (e instanceof HttpException) {
        const r = e.getResponse();
        const m = typeof r === 'string' ? r : (r as { message?: string | string[] }).message;
        return fail(`The system refused this reading: ${Array.isArray(m) ? m.join('; ') : m ?? e.message}`);
      }
      this.logger.error(`Assistant: reading ${tool.name} failed: ${e instanceof Error ? e.message : e}`);
      return fail('This reading failed inside the system. Say that this part could not be read right now.');
    }
  }
}

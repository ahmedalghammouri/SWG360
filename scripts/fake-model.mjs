#!/usr/bin/env node
/**
 * A stand-in for the AI model, for the checks of the assistant.
 *
 * The checks must not need a real key, cost money or depend on what a model
 * happens to write. This server speaks the streaming form of the Messages API
 * that the official client library reads, refuses what the real API refuses
 * among the things the assistant relies on, and answers from a script: the
 * words of the question decide which reading it asks for and what it writes.
 * Its answers quote figures out of the readings it was handed, so a check can
 * tell that the reading really went through the plant's services.
 *
 * What a run against it proves: the conversation loop, the readings and their
 * permissions, the stream to the browser, what is kept and what is not. What
 * it cannot prove: how well a real model answers. That is seen on a server
 * with a real key.
 *
 * Usage:
 *   node scripts/fake-model.mjs [port]          (default 4010)
 *   import { startStandIn } from './fake-model.mjs'
 *
 * The API under test is started with
 *   ASSISTANT_API_KEY=stand-in-not-a-real-key ASSISTANT_BASE_URL=http://127.0.0.1:4010
 *
 * Words in a question that steer it (English or Arabic):
 *   late / متأخر            orders_and_plan {late_only}       quotes the late orders
 *   forecast / توقع          forecast                          quotes the forecast totals
 *   cost / تكلفة             quality_analysis                  quotes the cost of poor quality
 *   quality / جودة           quality_analysis                  quotes first-time pass
 *   waiting for me / ينتظرني  my_inbox                          quotes the count
 *   safety / سلامة           safety_and_cameras                quotes the number of alerts
 *   overview / حال المصنع     plant_overview                    quotes units in work
 *   two readings             plant_overview and my_inbox in one request
 *   bad input                a reading asked with a wrong input, then asked again properly
 *   unknown reading          a reading that does not exist, then an answer
 *   keep reading             asks for a reading every time, until readings are withdrawn
 *   think                    an answer with a thinking block; a later request that changed anything before it is refused (400)
 *   takes over               an answer a fallback model finished (a "fallback" block in the middle)
 *   decline                  the model declines (stop reason "refusal")
 *   cut short                the answer stops at the length limit
 *   slowly / ببطء            a long answer, written slowly (for the stop button); in Arabic when the question is
 *   provider busy            the provider answers 529 every time
 *   no credit                the provider answers 402 "billing_error" every time, with a sentence about the account
 *   not accepted             the provider answers 400 "invalid_request_error" every time, with a sentence about the request
 *   markdown                 an answer with a list, a table and bold text
 *   read <name> {input}      the reading of that name with that input (JSON, optional); the answer says how long it was and what it holds
 *   anything else            a plain answer, no reading
 */
import { createHash } from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const STAND_IN_KEY = 'stand-in-not-a-real-key';
const FALLBACK_MODEL = 'stand-in-fallback-model';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (v) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');

/** The tools as a set keyed by name: their order in the list does not count. */
const toolsKey = (tools) => sha([...(tools ?? [])].map((t) => JSON.stringify(t)).sort());

/** What everything before message `i` was: the instructions, the tools on offer and every earlier message. A thinking block carries this as its signature. */
const prefixOf = (body, i) => sha([body.system ?? '', toolsKey(body.tools), body.messages.slice(0, i)]).slice(0, 40);

function refuse(res, status, type, message) {
  res.writeHead(status, { 'content-type': 'application/json', 'request-id': `req_standin_${Date.now()}` });
  res.end(JSON.stringify({ type: 'error', error: { type, message } }));
}

/** The request as the real API would judge it, for the things the assistant relies on. A string is the reason it is refused. */
function judge(req, body) {
  if (typeof body.model !== 'string' || !body.model) return 'model: field required';
  if (typeof body.max_tokens !== 'number') return 'max_tokens: field required';
  if (!Array.isArray(body.messages) || !body.messages.length) return 'messages: at least one message is required';
  if (body.messages[0].role !== 'user') return 'messages: first message must use the "user" role';
  for (const k of ['temperature', 'top_p', 'top_k']) if (k in body) return `${k}: sampling parameters are not supported on this model`;
  if (body.thinking && body.thinking.type !== 'adaptive') return `thinking.type: "${body.thinking.type}" is not supported on this model; use "adaptive" or omit the field`;
  if (body.tool_choice && (body.tool_choice.type === 'any' || body.tool_choice.type === 'tool')) return 'tool_choice: forcing a tool is not supported with thinking on';
  const beta = String(req.headers['anthropic-beta'] ?? '');
  if (body.fallbacks !== undefined && !beta.split(',').map((s) => s.trim()).includes('server-side-fallback-2026-07-01')) return 'fallbacks: this field needs the server-side-fallback-2026-07-01 beta';
  if (body.stream !== true) return 'the stand-in answers streaming requests only';
  for (const t of body.tools ?? []) if (!t.name || !t.input_schema || t.input_schema.type !== 'object') return 'tools: each tool needs a name and an object input_schema';
  for (let i = 0; i < body.messages.length; i++) {
    const m = body.messages[i];
    if (m.role !== 'user' && m.role !== 'assistant') return `messages.${i}.role: must be "user" or "assistant"`;
    if (i > 0 && body.messages[i - 1].role === m.role) return `messages.${i}: roles must alternate`;
    if (typeof m.content !== 'string' && !Array.isArray(m.content)) return `messages.${i}.content: must be text or a list of blocks`;
    if (Array.isArray(m.content)) {
      for (const b of m.content) if (b.type === 'text' && !String(b.text ?? '').trim()) return `messages.${i}: text content blocks must contain non-whitespace text`;
    }
    if (m.role === 'assistant' && Array.isArray(m.content)) {
      const asked = m.content.filter((b) => b.type === 'tool_use').map((b) => b.id);
      if (asked.length) {
        const next = body.messages[i + 1];
        const answered = next && Array.isArray(next.content) ? next.content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id) : [];
        const missing = asked.filter((id) => !answered.includes(id));
        if (missing.length) return `messages.${i}: tool_use ids were found without tool_result blocks immediately after: ${missing.join(', ')}`;
      }
      // the check of preserved thinking: a thinking block holds only while everything before it is what it was
      for (const b of m.content) {
        if (b.type === 'thinking' && b.signature && b.signature !== prefixOf(body, i)) return `messages.${i}: a thinking block does not match the conversation that produced it (the content before it was changed)`;
      }
    }
  }
  return null;
}

/** The question of the turn in progress: the last message of the person that is words, and what came back since. */
function turnOf(body) {
  let at = -1;
  for (let i = body.messages.length - 1; i >= 0; i--) {
    if (body.messages[i].role === 'user' && typeof body.messages[i].content === 'string') { at = i; break; }
  }
  const stamped = at >= 0 ? body.messages[at].content : '';
  const mark = stamped.indexOf('\n[Question]\n');
  const question = (mark >= 0 ? stamped.slice(mark + 12) : stamped).trim();
  const arabic = /Answer in: Arabic/.test(stamped) || /[\u0600-\u06FF]/.test(question);
  const results = [];
  const calls = [];
  for (const m of body.messages.slice(at + 1)) {
    if (!Array.isArray(m.content)) continue;
    for (const b of m.content) {
      if (b.type === 'tool_use') calls.push(b);
      if (b.type === 'tool_result') results.push(b);
    }
  }
  return { question, stamped, arabic, results, calls, earlierTurns: body.messages.slice(0, Math.max(0, at)).filter((m) => m.role === 'user' && typeof m.content === 'string').length };
}

const parse = (r) => { try { return JSON.parse(typeof r.content === 'string' ? r.content : JSON.stringify(r.content)); } catch { return null; } };

/** What the script answers to this request: blocks to write, and how the reply ends. */
function script(body) {
  const t = turnOf(body);
  const q = t.question.toLowerCase();
  const has = (...words) => words.some((w) => q.includes(w));
  const ar = t.arabic;
  const noTools = body.tool_choice?.type === 'none' || !(body.tools ?? []).length;
  const call = (name, input = {}) => ({ blocks: [{ type: 'tool_use', name, input }], stop: 'tool_use' });
  const say = (text, extra = {}) => ({ blocks: [{ type: 'text', text }], stop: 'end_turn', ...extra });
  const last = t.results.at(-1);
  const data = last ? parse(last) : null;
  const refused = last?.is_error ? String(typeof last.content === 'string' ? last.content : '') : null;

  if (has('provider busy')) return { http: 529 };
  if (has('no credit')) return { http: 402, type: 'billing_error', message: 'Stand-in: the credit balance of this account is too low to use the API.' };
  if (has('not accepted')) return { http: 400, type: 'invalid_request_error', message: 'Stand-in: output_config.effort: this value is refused on purpose.' };
  if (has('decline')) return { blocks: [], stop: 'refusal', details: { type: 'refusal', category: 'general_harms', explanation: 'Stand-in: declined on purpose.' } };
  if (has('cut short')) return { blocks: [{ type: 'text', text: 'This answer begins and then stops at the length limit because the stand-in was told to cut it' }], stop: 'max_tokens' };
  if (has('slowly', 'ببطء')) return { blocks: [{ type: 'text', text: Array.from({ length: 60 }, (_, i) => `${ar ? 'كلمة' : 'word'}${i + 1}`).join(' ') }], stop: 'end_turn', delay: 120 };
  if (has('markdown')) {
    return say(['Here is the **short answer** first.', '', '- first point with `WO-12579-002`', '- second point', '', '| Order | Late |', '|---|---|', '| WO-26-0193 | yes |', '| WO-12552-001 | no |', '', '1. one', '2. two', '', '<script>alert(1)</script> and [a link](https://example.com) stay plain text.'].join('\n'));
  }
  if (has('takes over')) {
    return {
      blocks: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'The first model began this answer' }, { type: 'fallback', from: { model: body.model }, to: { model: FALLBACK_MODEL }, trigger: { type: 'refusal' } }, { type: 'text', text: ' and the fallback model finished it.' }],
      stop: 'end_turn', model: FALLBACK_MODEL,
    };
  }
  if (has('think')) {
    return { blocks: [{ type: 'thinking', thinking: '' }, { type: 'text', text: `Thought about it. This conversation held ${t.earlierTurns} earlier question(s).` }], stop: 'end_turn' };
  }

  // "read <name> {input}": that reading, by name, and what came back in short
  const named = /^read\s+([a-z_]+)\s*(\{.*\})?\s*$/i.exec(t.question);
  if (named) {
    if (!t.results.length) {
      let input = {};
      try { input = named[2] ? JSON.parse(named[2]) : {}; } catch { input = { unreadable: named[2] }; }
      return call(named[1], input);
    }
    return say(refused ? `Refused: ${refused}` : `Read ${named[1]}: ${String(last.content).length} characters; holds: ${Object.keys(data ?? {}).join(', ')}.`);
  }

  // a reading came back refused or failed: say so, as a model would
  if (refused && !has('bad input', 'unknown reading')) return say(ar ? `تعذّرت القراءة: ${refused}` : `That reading was not available: ${refused}`);

  if (has('keep reading')) return noTools ? say(`Read ${t.results.length} times and was then told to answer with what it holds.`) : call('plant_overview');
  if (has('two readings')) {
    if (t.results.length >= 2) {
      const [a, b] = t.results.map(parse);
      return say(`Two readings in one request: ${a?.kpis?.wipPanels ?? '?'} units in work; ${b?.counts?.total ?? '?'} item(s) waiting for you.`);
    }
    return { blocks: [{ type: 'tool_use', name: 'plant_overview', input: {} }, { type: 'tool_use', name: 'my_inbox', input: {} }], stop: 'tool_use' };
  }
  if (has('bad input')) {
    if (!t.results.length) return call('quality_analysis', { days: 'many', colour: 'blue' });
    if (t.results.length === 1) return call('quality_analysis', { days: 30 });
    return say(`After a refused input, the second reading gave first-time pass ${data?.headline?.firstTime?.value ?? '?'}%.`);
  }
  if (has('unknown reading')) return t.results.length ? say(`The reading was refused: ${refused ?? 'no reason given'}`) : call('delete_everything', { confirm: true });

  if (has('late', 'متأخر')) {
    if (!data) return call('orders_and_plan', { late_only: true });
    const list = (data.orders ?? []).map((o) => o.orderNo).join(', ') || (ar ? 'لا يوجد' : 'none');
    return say(ar ? `الخطة فيها ${data.totals?.lateOrders ?? '?'} أمر متأخر: ${list}.` : `The plan has ${data.totals?.lateOrders ?? '?'} late order(s): ${list}.`);
  }
  if (has('forecast', 'توقع')) {
    if (!data) return call('forecast', { late_or_at_risk_only: true });
    return say(ar ? `التوقع: ${data.kpis?.late ?? '?'} متأخر و${data.kpis?.onTime ?? '?'} في موعده من ${data.kpis?.orders ?? '?'} أمر.` : `The forecast sees ${data.kpis?.late ?? '?'} late and ${data.kpis?.onTime ?? '?'} on time of ${data.kpis?.orders ?? '?'} orders.`);
  }
  if (has('cost', 'تكلفة')) {
    if (!data) return call('quality_analysis', { days: 30 });
    const c = data.costOfPoorQuality ?? {};
    return say(ar ? `تكلفة الجودة الرديئة ${c.total ?? '?'} ريال بسعر ${c.rates?.labourSarPerHour ?? '?'} ريال للساعة و${c.rates?.scrapSarPerKg ?? '?'} ريال للكيلوجرام.` : `Cost of poor quality: ${c.total ?? '?'} SAR at ${c.rates?.labourSarPerHour ?? '?'} SAR an hour and ${c.rates?.scrapSarPerKg ?? '?'} SAR a kilogram.`);
  }
  if (has('quality', 'جودة')) {
    if (!data) return call('quality_analysis', {});
    return say(ar ? `نسبة النجاح من أول مرة ${data.headline?.firstTime?.value ?? '?'}٪ خلال ${data.days ?? '?'} يوما.` : `First-time pass is ${data.headline?.firstTime?.value ?? '?'}% over ${data.days ?? '?'} days.`);
  }
  if (has('waiting for me', 'ينتظرني')) {
    if (!data) return call('my_inbox');
    return say(ar ? `ينتظرك ${data.counts?.total ?? 0} بند.` : `${data.counts?.total ?? 0} item(s) wait for you.`);
  }
  if (has('safety', 'سلامة')) {
    if (!data) return call('safety_and_cameras');
    return say(ar ? `آخر تنبيهات السلامة: ${(data.alerts ?? []).length}.` : `Latest safety alerts read: ${(data.alerts ?? []).length}.`);
  }
  if (has('overview', 'حال المصنع')) {
    if (!data) return call('plant_overview');
    return say(ar ? `في المصنع ${data.kpis?.wipPanels ?? '?'} وحدة تحت التنفيذ.` : `${data.kpis?.wipPanels ?? '?'} units are in work.`);
  }
  return say(ar ? 'هذا رد النموذج البديل المستخدم في الفحوص، دون أي قراءة.' : `This is the stand-in model of the checks answering without a reading. Earlier questions in this conversation: ${t.earlierTurns}.`);
}

function write(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
}

async function stream(res, body, plan, seen) {
  const id = `msg_standin_${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const size = Math.ceil(JSON.stringify(body).length / 4);
  // the part of the request seen before reads from the cache, as on the real API
  const cached = seen ? Math.min(size, seen) : 0;
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_standin_${id}` });
  write(res, 'message_start', { message: { id, type: 'message', role: 'assistant', model: plan.model ?? body.model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { input_tokens: size - cached, cache_creation_input_tokens: 0, cache_read_input_tokens: cached, output_tokens: 1 } } });
  let out = 0;
  const assistantAt = body.messages.length;
  for (let index = 0; index < plan.blocks.length; index++) {
    const b = plan.blocks[index];
    if (res.destroyed) return;
    if (b.type === 'text') {
      write(res, 'content_block_start', { index, content_block: { type: 'text', text: '', citations: null } });
      const words = b.text.match(/\S+\s*|\s+/g) ?? [];
      for (const w of words) {
        if (res.destroyed) return;
        write(res, 'content_block_delta', { index, delta: { type: 'text_delta', text: w } });
        out += 1;
        if (plan.delay) await sleep(plan.delay);
      }
    } else if (b.type === 'tool_use') {
      write(res, 'content_block_start', { index, content_block: { type: 'tool_use', id: `toolu_standin_${id.slice(-6)}_${index}`, name: b.name, input: {} } });
      const json = JSON.stringify(b.input ?? {});
      // in two pieces, as a model writes it
      const cut = Math.ceil(json.length / 2);
      write(res, 'content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: json.slice(0, cut) } });
      write(res, 'content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: json.slice(cut) } });
      out += 20;
    } else if (b.type === 'thinking') {
      write(res, 'content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
      // what this thinking belongs to: everything that came before the reply it is in
      write(res, 'content_block_delta', { index, delta: { type: 'signature_delta', signature: prefixOf(body, assistantAt) } });
      out += 30;
    } else if (b.type === 'fallback') {
      write(res, 'content_block_start', { index, content_block: b });
    }
    write(res, 'content_block_stop', { index });
  }
  write(res, 'message_delta', { delta: { stop_reason: plan.stop, stop_sequence: null, stop_details: plan.details ?? null }, usage: { output_tokens: Math.max(1, out) } });
  write(res, 'message_stop', {});
  res.end();
}

/**
 * Starts the stand-in. `requests` holds what each request was, for a check to
 * look at: the model asked for, the beta headers, the question, how many
 * messages came, whether caching and fallbacks were asked for. `last.body` is
 * the last request whole. Over HTTP the same two are GET /__requests and
 * GET /__last, and DELETE /__requests empties the list.
 */
export function startStandIn(port = 4010, { key = STAND_IN_KEY } = {}) {
  const requests = [];
  /** the last request as it came, whole: what exactly was sent to the model */
  const last = { body: null };
  const seenPrefix = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    if (req.method === 'GET' && url.pathname === '/__requests') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(requests));
    }
    if (req.method === 'GET' && url.pathname === '/__last') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(last.body));
    }
    if (req.method === 'DELETE' && url.pathname === '/__requests') {
      requests.length = 0;
      res.writeHead(204);
      return res.end();
    }
    if (req.method !== 'POST' || url.pathname !== '/v1/messages') return refuse(res, 404, 'not_found_error', `Not found: ${req.method} ${url.pathname}`);
    const given = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || String(req.headers['x-api-key'] ?? '');
    if (given !== key) return refuse(res, 401, 'authentication_error', 'invalid x-api-key');
    if (!req.headers['anthropic-version']) return refuse(res, 400, 'invalid_request_error', 'anthropic-version: header is required');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return refuse(res, 400, 'invalid_request_error', 'The request body is not valid JSON'); }
      const t = Array.isArray(body?.messages) ? turnOf(body) : { question: '' };
      const entry = {
        at: new Date().toISOString(), model: body?.model, beta: String(req.headers['anthropic-beta'] ?? ''), version: String(req.headers['anthropic-version']),
        question: t.question, messages: body?.messages?.length ?? 0, tools: (body?.tools ?? []).map((x) => x.name), system: sha(body?.system ?? '').slice(0, 12),
        cache: !!body?.cache_control, fallbacks: body?.fallbacks ?? null, effort: body?.output_config?.effort ?? null, toolChoice: body?.tool_choice?.type ?? null, thinking: body?.thinking ?? null,
        thinkingBlocks: (body?.messages ?? []).reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((b) => b.type === 'thinking').length : 0), 0),
        refused: null,
      };
      requests.push(entry);
      last.body = body;
      const why = judge(req, body);
      if (why) { entry.refused = why; return refuse(res, 400, 'invalid_request_error', why); }
      const plan = script(body);
      if (plan.http) return refuse(res, plan.http, plan.type ?? 'overloaded_error', plan.message ?? 'Overloaded');
      const prefix = sha([body.system ?? '', toolsKey(body.tools)]);
      const seen = seenPrefix.get(prefix) ?? 0;
      seenPrefix.set(prefix, Math.ceil(JSON.stringify([body.system, body.tools]).length / 4));
      stream(res, body, plan, seen).catch(() => res.destroy());
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ port: server.address().port, requests, last, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || process.env.STAND_IN_PORT || 4010);
  startStandIn(port).then((s) => console.log(`Stand-in model listening on http://127.0.0.1:${s.port} (key: ${STAND_IN_KEY})`));
}

import { createServer, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';

import { APIConnectionError, APIError, APIUserAbortError } from '@anthropic-ai/sdk';

import { AssistantModel, type ModelCall, withoutKeys } from './assistant.model';

/**
 * The door to the model, tried against a few lines of server that speak the
 * provider's streaming format. No request of these tests leaves the machine,
 * and none of them tells how the real model answers.
 */

const VARS = ['ASSISTANT_API_KEY', 'ASSISTANT_MODEL', 'ASSISTANT_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_LOG'] as const;
const before: Record<string, string | undefined> = {};
beforeAll(() => { for (const v of VARS) before[v] = process.env[v]; });
afterAll(() => { for (const v of VARS) if (before[v] === undefined) delete process.env[v]; else process.env[v] = before[v]; });
beforeEach(() => { for (const v of VARS) delete process.env[v]; });

interface Got { path: string; headers: IncomingMessage['headers']; body: Record<string, any> }
type Events = Array<Record<string, unknown>>;

const start = { type: 'message_start', message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0, cache_creation_input_tokens: 30, cache_read_input_tokens: 400 } } };
const end = (stop_reason: string, extra: Record<string, unknown> = {}): Events => [
  { type: 'message_delta', delta: { stop_reason, stop_sequence: null, ...extra }, usage: { output_tokens: 7 } },
  { type: 'message_stop' },
];
const textReply = (...parts: string[]): Events => [
  start,
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  ...parts.map((text) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })),
  { type: 'content_block_stop', index: 0 },
  ...end('end_turn'),
];
const toolReply = (json: string[]): Events => [
  start,
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_test', name: 'quality_analysis', input: {} } },
  ...json.map((partial_json) => ({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json } })),
  { type: 'content_block_stop', index: 0 },
  ...end('tool_use'),
];

/** A server that answers each request with the next reply of its list and keeps what it was sent. */
async function provider(replies: Array<Events | { status: number; error?: Record<string, unknown> }>) {
  const got: Got[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      got.push({ path: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : {} });
      const next = replies.shift() ?? { status: 500 };
      if (!Array.isArray(next)) {
        res.writeHead(next.status, { 'content-type': 'application/json', 'request-id': 'req_test', 'retry-after-ms': '1' });
        res.end(JSON.stringify({ type: 'error', error: next.error ?? { type: 'error', message: 'refused by the test' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_test' });
      for (const e of next) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { got, address, close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) };
}

const call = (over: Partial<ModelCall> = {}): ModelCall => ({
  system: 'standing instructions',
  tools: [{ name: 'quality_analysis', description: 'quality', input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false }, eager_input_streaming: true }],
  messages: [{ role: 'user', content: 'How is quality?' }],
  answerNow: false,
  ...over,
});
const quiet = { text: () => undefined, again: () => undefined };
const never = () => new AbortController().signal;

describe('the door to the AI model: its settings', () => {
  it('is off without the product’s own key, whatever key the machine holds for something else', () => {
    process.env.ANTHROPIC_API_KEY = 'a-key-of-the-machine';
    process.env.ANTHROPIC_AUTH_TOKEN = 'a-token-of-the-machine';
    expect(new AssistantModel().settings()).toEqual({ enabled: false, model: 'claude-opus-5-6', provider: 'Anthropic', via: null });
  });
  it('is on with the product’s key and answers with the model the server names', () => {
    process.env.ASSISTANT_API_KEY = '  product-key  ';
    expect(new AssistantModel().settings()).toMatchObject({ enabled: true, model: 'claude-opus-5-6' });
    process.env.ASSISTANT_MODEL = 'claude-opus-5-5';
    expect(new AssistantModel().settings().model).toBe('claude-opus-5-5');
    process.env.ASSISTANT_API_KEY = '   ';
    expect(new AssistantModel().settings().enabled).toBe(false);
  });
  it('names the address the requests go to when it is not the provider’s own', () => {
    process.env.ASSISTANT_API_KEY = 'product-key';
    expect(new AssistantModel().settings().via).toBeNull();
    process.env.ASSISTANT_BASE_URL = 'https://api.anthropic.com/';
    expect(new AssistantModel().settings().via).toBeNull();
    process.env.ASSISTANT_BASE_URL = 'http://127.0.0.1:4010';
    expect(new AssistantModel().settings().via).toBe('127.0.0.1:4010');
    process.env.ASSISTANT_BASE_URL = 'https://gateway.plant.example/claude';
    expect(new AssistantModel().settings().via).toBe('gateway.plant.example');
  });
});

describe('the door to the AI model: what it sends and what it hands back', () => {
  it('sends the product’s key to the product’s address and nothing the machine holds for another program', async () => {
    const p = await provider([textReply('First-time pass ', 'is 96.8%.')]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      process.env.ANTHROPIC_API_KEY = 'a-key-of-the-machine';
      process.env.ANTHROPIC_AUTH_TOKEN = 'a-token-of-the-machine';
      process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9';
      process.env.ANTHROPIC_CUSTOM_HEADERS = 'x-of-the-machine: yes\nauthorization: Bearer a-token-of-the-machine';
      process.env.ANTHROPIC_LOG = 'debug';
      const logged = jest.spyOn(console, 'debug').mockImplementation(() => undefined);
      const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);

      const written: string[] = [];
      const r = await new AssistantModel().ask(call(), { text: (d) => written.push(d), again: () => undefined }, never());

      expect(p.got).toHaveLength(1);
      const { path, headers, body } = p.got[0];
      expect(path).toMatch(/^\/v1\/messages/);
      const credentials = [headers.authorization, headers['x-api-key']].filter(Boolean).join(' ');
      expect(credentials).toContain('product-key');
      expect(JSON.stringify(headers)).not.toContain('of-the-machine');
      expect(process.env.ANTHROPIC_CUSTOM_HEADERS).toContain('x-of-the-machine');
      // the library writes no request and no reply to the server's log, whatever the machine asks of it
      expect(logged).not.toHaveBeenCalled();
      expect(info).not.toHaveBeenCalled();
      logged.mockRestore(); info.mockRestore();

      // the request: thinking left to the model, its depth set, a fallback when the model declines, the prefix cached, streamed
      expect(body).toMatchObject({
        model: 'claude-opus-5-6', max_tokens: 16000, stream: true, system: 'standing instructions',
        output_config: { effort: 'medium' }, fallbacks: 'default', cache_control: { type: 'ephemeral' },
        messages: [{ role: 'user', content: 'How is quality?' }],
      });
      expect(body.tools[0]).toMatchObject({ name: 'quality_analysis', eager_input_streaming: true });
      expect(String(headers['anthropic-beta'])).toContain('server-side-fallback-2026-07-01');
      for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'tool_choice', 'betas', 'metadata']) expect(k in body).toBe(false);

      // the reply: the words as they were written, how it ended, who wrote it, what it cost
      expect(written.join('')).toBe('First-time pass is 96.8%.');
      expect(r).toEqual({
        content: [expect.objectContaining({ type: 'text', text: 'First-time pass is 96.8%.' })],
        stopReason: 'end_turn', refusal: null, model: 'claude-opus-5-6', inputTokens: 440, outputTokens: 7, cachedTokens: 400,
      });
    } finally {
      await p.close();
    }
  });

  it('asks for an answer without further readings only when told that the model has read enough', async () => {
    const p = await provider([textReply('ok'), textReply('ok')]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      const door = new AssistantModel();
      await door.ask(call(), quiet, never());
      await door.ask(call({ answerNow: true }), quiet, never());
      expect('tool_choice' in p.got[0].body).toBe(false);
      expect(p.got[1].body.tool_choice).toEqual({ type: 'none' });
    } finally {
      await p.close();
    }
  });

  it('hands back a request for a reading with its input, and names why the model declined when it did', async () => {
    const p = await provider([toolReply(['{"days"', ': 90}']), [start, ...end('refusal', { stop_details: { type: 'refusal', category: 'cyber' } })]]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      const door = new AssistantModel();
      const asked = await door.ask(call(), quiet, never());
      expect(asked.stopReason).toBe('tool_use');
      expect(asked.content).toEqual([expect.objectContaining({ type: 'tool_use', id: 'toolu_test', name: 'quality_analysis', input: { days: 90 } })]);
      const declined = await door.ask(call(), quiet, never());
      expect(declined).toMatchObject({ stopReason: 'refusal', content: [] });
      expect(declined.refusal).toBeTruthy();
    } finally {
      await p.close();
    }
  });

  it('asks again when a reply cannot be read to its end, and tells the screen to take back what was written', async () => {
    const p = await provider([toolReply(['{"days": 9', '0, oops']), textReply('ok')]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      let again = 0;
      const r = await new AssistantModel().ask(call(), { text: () => undefined, again: () => { again += 1; } }, never());
      expect(again).toBe(1);
      expect(p.got).toHaveLength(2);
      expect(r.stopReason).toBe('end_turn');
    } finally {
      await p.close();
    }
  });
});

describe('the door to the AI model: what went wrong, by the kind of error', () => {
  const made = (status: number) => APIError.generate(status, { type: 'error', error: { type: 'x', message: 'm' } }, 'm', new Headers({ 'request-id': 'req_9' }));
  const door = new AssistantModel();

  it.each([
    [401, 'key'], [403, 'key'], [402, 'credit'], [404, 'model'], [400, 'request'], [413, 'other'], [429, 'busy'], [500, 'busy'], [529, 'busy'],
  ])('an answer of %i from the provider is "%s"', (status, kind) => {
    expect(door.failureOf(made(status))).toEqual({ kind, status, requestId: 'req_9' });
  });
  it('the month\'s spending cap is an account without credit, not a busy provider', () => {
    const capped = APIError.generate(429, { type: 'error', error: { type: 'rate_limit_error', message: 'You have reached your API usage limits.', details: { error_code: 'enforced_spend_limit_reached' } } }, undefined, new Headers({ 'request-id': 'req_9' }));
    expect(door.failureOf(capped)).toEqual({ kind: 'credit', status: 429, requestId: 'req_9' });
    // any other cause of a 429 is still a provider to try again in a minute
    const ramp = APIError.generate(429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down', details: { error_code: 'ramp_limit_exceeded' } } }, undefined, new Headers({ 'request-id': 'req_9' }));
    expect(door.failureOf(ramp).kind).toBe('busy');
  });
  it('a stop by the person, a line that does not connect, and anything else', () => {
    expect(door.failureOf(new APIUserAbortError())).toEqual({ kind: 'stopped' });
    expect(door.failureOf(new APIConnectionError({ message: 'no route' }))).toEqual({ kind: 'offline' });
    expect(door.failureOf(new Error('anything'))).toEqual({ kind: 'other' });
    expect(door.failureOf('text')).toEqual({ kind: 'other' });
  });

  describe('the provider\'s own account of a refusal', () => {
    const refused = (status: number, error: Record<string, unknown>) => APIError.generate(status, { type: 'error', error }, undefined, new Headers({ 'request-id': 'req_9' }));

    it('gives the provider\'s names for the error and the sentence it wrote', () => {
      expect(door.reasonOf(refused(400, { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' })))
        .toEqual({ type: 'invalid_request_error', code: null, said: 'Your credit balance is too low to access the Anthropic API.' });
      expect(door.reasonOf(refused(429, { type: 'rate_limit_error', message: 'You have reached your API usage limits.', details: { error_code: 'enforced_spend_limit_reached' } })))
        .toEqual({ type: 'rate_limit_error', code: 'enforced_spend_limit_reached', said: 'You have reached your API usage limits.' });
    });
    it('keeps the sentence on one line and short', () => {
      const r = door.reasonOf(refused(400, { type: 'invalid_request_error', message: `tools.3.custom.input_schema:\n   not valid\t${'x'.repeat(400)}` }));
      expect(r?.said).toHaveLength(300);
      expect(r?.said?.startsWith('tools.3.custom.input_schema: not valid x')).toBe(true);
    });
    it('has no sentence where the provider wrote none', () => {
      expect(door.reasonOf(refused(403, { type: 'permission_error' }))).toEqual({ type: 'permission_error', code: null, said: null });
    });
    it('masks anything shaped like a key, and this plant\'s own key, before the sentence is kept or shown', () => {
      // built here so that no text shaped like a key stands in the file
      const shaped = ['sk', 'ant', 'api03', 'Zm9vYmFyMTIzNDU2Nzg5MA'].join('-');
      process.env.ASSISTANT_API_KEY = 'plant-key-0123456789';
      const mine = new AssistantModel();
      expect(mine.reasonOf(refused(401, { type: 'authentication_error', message: `invalid x-api-key: ${shaped}` }))?.said).toBe('invalid x-api-key: [key]');
      expect(mine.reasonOf(refused(401, { type: 'authentication_error', message: 'the key plant-key-0123456789 has no access' }))?.said).toBe('the key [key] has no access');
      expect(withoutKeys('nothing to hide: sk-1 and task-force-0123456789 stay')).toBe('nothing to hide: sk-1 and task-force-0123456789 stay');
      // a key too short to be one is not looked for, so that ordinary words are not cut out of a sentence
      expect(withoutKeys('the key is short', 'key')).toBe('the key is short');
    });
    it('is only for a refusal: not for a provider in trouble, a stop, a lost line or anything else', () => {
      expect(door.reasonOf(refused(500, { type: 'api_error', message: 'internal' }))).toBeNull();
      expect(door.reasonOf(refused(529, { type: 'overloaded_error', message: 'overloaded' }))).toBeNull();
      expect(door.reasonOf(new APIUserAbortError())).toBeNull();
      expect(door.reasonOf(new APIConnectionError({ message: 'no route' }))).toBeNull();
      expect(door.reasonOf(new Error('anything'))).toBeNull();
      expect(door.reasonOf('text')).toBeNull();
    });
  });

  it('a refused key comes back as that, at once and without a second try', async () => {
    const p = await provider([{ status: 401 }]);
    try {
      process.env.ASSISTANT_API_KEY = 'wrong-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      const d = new AssistantModel();
      const e = await d.ask(call(), quiet, never()).catch((x: unknown) => x);
      expect(d.failureOf(e)).toMatchObject({ kind: 'key', status: 401 });
      expect(p.got).toHaveLength(1);
    } finally {
      await p.close();
    }
  });

  it('an account without credit comes back as that, with the provider\'s sentence, at once and without a second try', async () => {
    const p = await provider([{ status: 402, error: { type: 'billing_error', message: 'Your credit balance is too low to access the API.' } }]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      const d = new AssistantModel();
      const e = await d.ask(call(), quiet, never()).catch((x: unknown) => x);
      expect(d.failureOf(e)).toEqual({ kind: 'credit', status: 402, requestId: 'req_test' });
      expect(d.reasonOf(e)).toEqual({ type: 'billing_error', code: null, said: 'Your credit balance is too low to access the API.' });
      expect(p.got).toHaveLength(1);
    } finally {
      await p.close();
    }
  });

  it('a request the provider does not accept comes back with the sentence that says why', async () => {
    const p = await provider([{ status: 400, error: { type: 'invalid_request_error', message: 'Unexpected value(s) `x` for the `anthropic-beta` header.' } }]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      const d = new AssistantModel();
      const e = await d.ask(call(), quiet, never()).catch((x: unknown) => x);
      expect(d.failureOf(e)).toEqual({ kind: 'request', status: 400, requestId: 'req_test' });
      expect(d.reasonOf(e)).toEqual({ type: 'invalid_request_error', code: null, said: 'Unexpected value(s) `x` for the `anthropic-beta` header.' });
      expect(p.got).toHaveLength(1);
    } finally {
      await p.close();
    }
  });

  it('a stop by the person ends the request and is named a stop', async () => {
    const p = await provider([textReply('never read')]);
    try {
      process.env.ASSISTANT_API_KEY = 'product-key';
      process.env.ASSISTANT_BASE_URL = p.address;
      const stop = new AbortController();
      stop.abort();
      const d = new AssistantModel();
      const e = await d.ask(call(), quiet, stop.signal).catch((x: unknown) => x);
      expect(d.failureOf(e)).toEqual({ kind: 'stopped' });
    } finally {
      await p.close();
    }
  });

  it('a server nobody answers at is named offline', async () => {
    process.env.ASSISTANT_API_KEY = 'product-key';
    process.env.ASSISTANT_BASE_URL = 'http://127.0.0.1:9';
    const d = new AssistantModel();
    // one try is enough to see the kind of error; the library's own waits between tries are not what is tested
    (d as unknown as { client(): { maxRetries: number } }).client().maxRetries = 0;
    const e = await d.ask(call(), quiet, never()).catch((x: unknown) => x);
    expect(d.failureOf(e)).toEqual({ kind: 'offline' });
  }, 20_000);
});

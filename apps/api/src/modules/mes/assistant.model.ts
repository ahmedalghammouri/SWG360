import { Injectable } from '@nestjs/common';
import Anthropic, {
  APIConnectionError, APIError, APIUserAbortError, AuthenticationError, BadRequestError, InternalServerError, NotFoundError,
  PaymentRequiredError, PermissionDeniedError, RateLimitError,
} from '@anthropic-ai/sdk';

import { ASSISTANT_LIMITS, type Block, type Turn } from './assistant.rules';

/** One request to the model: the standing instructions, the readings on offer and the conversation so far. */
export interface ModelCall {
  system: string;
  tools: unknown[];
  messages: Turn[];
  /** the model has read enough: it answers with what it holds */
  answerNow: boolean;
}

export interface ModelReply {
  content: Block[];
  stopReason: string | null;
  /** why the model declined, when it did */
  refusal: string | null;
  /** the model that wrote the answer: another one than asked for when the first declined and a fallback took over */
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

/** Why a request to the model did not come back with an answer. */
export type ModelFailure = 'stopped' | 'key' | 'credit' | 'busy' | 'offline' | 'model' | 'request' | 'other';

/** The provider's own account of a refusal: its names for the error and the sentence it wrote about it. */
export interface ModelReason { type: string | null; code: string | null; said: string | null }

export interface ModelSettings {
  enabled: boolean; model: string; provider: string;
  /** The address the requests go to when it is not the provider's own: a gateway of the plant, or the stand-in of the checks. */
  via: string | null;
}

/**
 * A key is never written anywhere. A sentence that comes from outside is not trusted to keep to that: this plant's
 * own key and anything shaped like a provider's key are taken out of it before it is kept or shown.
 */
export function withoutKeys(text: string, own = ''): string {
  const plain = own.length >= 8 ? text.split(own).join('[key]') : text;
  return plain.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[key]');
}

/**
 * The door to the AI model. Everything that knows the provider's library is
 * behind it; the assistant itself works with plain requests and replies, and
 * a test can stand another door in its place.
 *
 * The assistant runs on Claude through the Messages API, with the plant's own
 * key: ASSISTANT_API_KEY on the server. Without a key the assistant is off.
 * The key, the address and the model are the product's own settings and are
 * always handed to the client by name, so that no ANTHROPIC_* variable of the
 * machine it runs on can stand in for them.
 */
@Injectable()
export class AssistantModel {
  private made: { key: string; baseURL: string; client: Anthropic } | null = null;

  private env() {
    return {
      key: (process.env.ASSISTANT_API_KEY ?? '').trim(),
      model: (process.env.ASSISTANT_MODEL ?? '').trim() || 'claude-opus-5-6',
      baseURL: (process.env.ASSISTANT_BASE_URL ?? '').trim() || 'https://api.anthropic.com',
    };
  }

  settings(): ModelSettings {
    const e = this.env();
    let via: string | null = null;
    try { const host = new URL(e.baseURL).host; if (host !== 'api.anthropic.com') via = host; } catch { via = e.baseURL; }
    return { enabled: !!e.key, model: e.model, provider: 'Anthropic', via };
  }

  private client(): Anthropic {
    const e = this.env();
    if (!this.made || this.made.key !== e.key || this.made.baseURL !== e.baseURL) {
      // The library reads a few variables of the machine by itself. The key, the address and the log level are
      // handed over by name, which keeps theirs unread; the one for extra headers has no such option, so it is
      // put aside while the client is made. At "warn" the library never writes a request or a reply to the log.
      const held = process.env.ANTHROPIC_CUSTOM_HEADERS;
      delete process.env.ANTHROPIC_CUSTOM_HEADERS;
      try {
        this.made = {
          key: e.key, baseURL: e.baseURL,
          client: new Anthropic({ apiKey: e.key, authToken: null, baseURL: e.baseURL, logLevel: 'warn', maxRetries: 2, timeout: 120_000, streamIdleTimeout: 120_000 }),
        };
      } finally {
        if (held !== undefined) process.env.ANTHROPIC_CUSTOM_HEADERS = held;
      }
    }
    return this.made.client;
  }

  /**
   * Asks once and hands the words on as they are written. The model's
   * thinking is always on and its depth is set by the effort; a request the
   * model's safety checks decline is run again by the provider on a fallback
   * model inside the same call, so a false alarm does not leave the person
   * without an answer.
   */
  async ask(call: ModelCall, on: { text: (delta: string) => void; again: () => void }, signal: AbortSignal): Promise<ModelReply> {
    const client = this.client();
    const { model } = this.env();
    for (let attempt = 0; ; attempt++) {
      const stream = client.beta.messages.stream({
        model,
        max_tokens: ASSISTANT_LIMITS.maxTokens,
        system: call.system,
        tools: call.tools as Anthropic.Beta.BetaToolUnion[],
        messages: call.messages as unknown as Anthropic.Beta.BetaMessageParam[],
        output_config: { effort: 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // the instructions, the readings on offer and the conversation so far are the same from one request to the next
        cache_control: { type: 'ephemeral' },
        ...(call.answerNow ? { tool_choice: { type: 'none' as const } } : {}),
      }, { signal });
      stream.on('text', on.text);
      try {
        const m = await stream.finalMessage();
        const details = m.stop_details as { type?: string; category?: string | null } | null | undefined;
        return {
          content: m.content as unknown as Block[],
          stopReason: m.stop_reason,
          refusal: m.stop_reason === 'refusal' ? (details?.category ?? 'unnamed') : null,
          model: m.model,
          inputTokens: m.usage.input_tokens + (m.usage.cache_creation_input_tokens ?? 0) + (m.usage.cache_read_input_tokens ?? 0),
          outputTokens: m.usage.output_tokens,
          cachedTokens: m.usage.cache_read_input_tokens ?? 0,
        };
      } catch (e) {
        // What the API itself answered (a refused key, a limit, a dropped line, a stop by the person) is never taken
        // for anything else. What is left is a reply the library could not read to its end, such as the input of a
        // reading that is not JSON at all: that is asked again, twice at most.
        if (e instanceof APIError || attempt >= 2) throw e;
        on.again();
      }
    }
  }

  /** What went wrong, by the kind of error the library raised and never by its wording. */
  failureOf(e: unknown): { kind: ModelFailure; status?: number; requestId?: string | null } {
    if (e instanceof APIUserAbortError) return { kind: 'stopped' };
    if (e instanceof AuthenticationError || e instanceof PermissionDeniedError) return { kind: 'key', status: e.status, requestId: e.requestID };
    // An account with a billing problem, or one that has spent what its tier allows for the month: asking again
    // does not help until somebody sees to the account, so it is not called "busy".
    if (e instanceof PaymentRequiredError || (e instanceof RateLimitError && e.errorCode === 'enforced_spend_limit_reached')) {
      return { kind: 'credit', status: e.status, requestId: e.requestID };
    }
    if (e instanceof RateLimitError || e instanceof InternalServerError) return { kind: 'busy', status: e.status, requestId: e.requestID };
    if (e instanceof NotFoundError) return { kind: 'model', status: e.status, requestId: e.requestID };
    if (e instanceof BadRequestError) return { kind: 'request', status: e.status, requestId: e.requestID };
    if (e instanceof APIConnectionError) return { kind: 'offline' };
    if (e instanceof APIError) return { kind: 'other', status: e.status, requestId: e.requestID };
    return { kind: 'other' };
  }

  /**
   * The provider's own account of a refusal, for the server's log and for an administrator: the names it gives the
   * error and the sentence it wrote. The sentence speaks of the form of the request or of the account ("credit
   * balance is too low", a field it does not take), which is what tells one refused request from another. Its
   * wording can change, so nothing is decided by it: the kind of failure comes from failureOf alone. Only a
   * refusal (an answer in the 400s) has one. Anything in it that is shaped like a key is masked.
   */
  reasonOf(e: unknown): ModelReason | null {
    if (!(e instanceof APIError) || typeof e.status !== 'number' || e.status < 400 || e.status > 499) return null;
    const said = typeof e.apiMessage === 'string' ? withoutKeys(e.apiMessage.replace(/\s+/g, ' ').trim(), this.env().key).slice(0, 300) : '';
    return { type: e.type ?? null, code: e.errorCode ?? null, said: said || null };
  }
}

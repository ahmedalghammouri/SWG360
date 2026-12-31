'use client';

/**
 * The conversation with the AI chat assistant that is open in this browser.
 *
 * It lives beside the page and not inside it: an answer names the screens it
 * was read from, the person opens one of them, and finds the conversation
 * where they left it when they come back, the answer still arriving if it had
 * not ended. It belongs to the signed-in person and is emptied when another
 * person signs in on the same browser.
 *
 * The answer itself arrives as a stream of events (see ./stream.ts) over a
 * fetch request: axios in a browser hands a reply on only once it is whole.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { apiProblem } from '@/lib/swg';
import { api, apiBase, authHeader } from '@/services/api.client';

import { type ChatTurn, type StoredTurn, applyEvent, endWithout, fromStored, newTurn, readFrames } from './stream';

export interface ChatState {
  owner: string | null;
  conversationId: string | null;
  title: string | null;
  turns: ChatTurn[];
  /** an answer is on its way */
  busy: boolean;
  /** the conversation took all the questions it can hold */
  full: boolean;
  /** an earlier conversation is being opened */
  opening: boolean;
  /** the server says the assistant is not connected */
  off: boolean;
}

const EMPTY: ChatState = { owner: null, conversationId: null, title: null, turns: [], busy: false, full: false, opening: false, off: false };

let state: ChatState = EMPTY;
const listeners = new Set<() => void>();
let live: AbortController | null = null;
let serial = 0;

function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const get = () => state;

const replace = (turn: ChatTurn) => set({ turns: state.turns.map((t) => (t.key === turn.key ? turn : t)) });

interface Asked { conversationId: string | null; question: string; screen: string | null }

const post = (body: Asked, signal: AbortSignal) => fetch(`${apiBase}/assistant/chat`, {
  method: 'POST', signal,
  headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...authHeader() },
  body: JSON.stringify({ question: body.question, ...(body.conversationId ? { conversationId: body.conversationId } : {}), ...(body.screen ? { screen: body.screen } : {}) }),
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A refusal of the API, with the sentence it is known by (apps/api/src/modules/mes/assistant.service.ts). */
interface Refusal { message?: string; i18n?: { key?: string } }
const IN_PROGRESS = 'Wait for the answer in progress, or stop it';
const FULL = 'This conversation is full. Start a new one';

/** Asks a question in the open conversation and shows the answer as it arrives. */
export async function ask(question: string, screen: string | null = null) {
  const text = question.trim();
  if (!text || state.busy) return;
  const owner = state.owner;
  const stop = new AbortController();
  live = stop;
  let turn = newTurn(`local-${++serial}`, text, new Date().toISOString());
  set({ turns: [...state.turns, turn], busy: true });

  // what arrives between two paints of the screen is drawn once
  let waiting: ReturnType<typeof setTimeout> | null = null;
  const mine = () => state.owner === owner && state.turns.some((t) => t.key === turn.key);
  const paint = () => { waiting = null; if (mine()) replace(turn); };
  const soon = () => { if (waiting === null) waiting = setTimeout(paint, 40); };
  const now = () => { if (waiting !== null) clearTimeout(waiting); paint(); };

  try {
    const asked: Asked = { conversationId: state.conversationId, question: text, screen };
    let res = await post(asked, stop.signal);
    if (res.status === 401) {
      // the session's key ran out: an ordinary request renews it, then the question is asked once more
      await api.get('/assistant/status').catch(() => undefined);
      res = await post(asked, stop.signal);
    }
    let refused: Refusal | null = null;
    if (res.status === 409) {
      refused = (await res.json().catch(() => null)) as Refusal | null;
      if (refused?.i18n?.key === IN_PROGRESS) {
        // the answer stopped a moment ago is still being put away on the server
        await wait(700);
        res = await post(asked, stop.signal);
        refused = null;
      }
    }
    if (!res.ok || !res.body) {
      const data = refused ?? ((await res.json().catch(() => null)) as Refusal | null);
      const p = apiProblem({ response: { status: res.status, data } });
      turn = { ...turn, status: 'FAILED', note: { en: p.message, ar: p.message } };
      now();
      if (res.status === 503) set({ off: true });
      if (data?.i18n?.key === FULL) set({ full: true });
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = readFrames(buffer);
      buffer = rest;
      for (const e of events) {
        if (e.type === 'start' && state.owner === owner && mine()) set({ conversationId: e.conversationId, title: state.title ?? e.title });
        turn = applyEvent(turn, e);
      }
      if (events.some((e) => e.type !== 'text')) now(); else if (events.length) soon();
    }
    // the stream closed without saying how the answer ended
    turn = endWithout(turn, 'LOST');
    now();
  } catch {
    turn = endWithout(turn, stop.signal.aborted ? 'STOPPED' : 'LOST');
    now();
  } finally {
    if (live === stop) live = null;
    if (state.owner === owner) set({ busy: false });
  }
}

/** Stops the answer that is on its way; what was written stays on the screen. */
export function stop() {
  live?.abort();
}

/** Opens an earlier conversation of the person. */
export async function openConversation(id: string) {
  if (state.busy || state.opening) return;
  const owner = state.owner;
  set({ opening: true });
  try {
    const c = await api.get<{ id: string; title: string; full: boolean; turns: StoredTurn[] }>(`/assistant/conversations/${id}`);
    if (state.owner !== owner) return;
    set({ conversationId: c.id, title: c.title, full: c.full, turns: c.turns.map(fromStored) });
  } finally {
    if (state.owner === owner) set({ opening: false });
  }
}

/** Puts the open conversation aside and starts with an empty one. */
export function newConversation() {
  if (state.busy) return;
  set({ conversationId: null, title: null, turns: [], full: false });
}

/** The conversation open in this browser, for the person signed in. */
export function useAssistantChat(userId: string | null | undefined) {
  const s = useSyncExternalStore(subscribe, get, get);
  const qc = useQueryClient();

  // another person signed in on this browser: nothing of the one before stays
  useEffect(() => {
    if ((userId ?? null) === state.owner) return;
    live?.abort();
    live = null;
    state = { ...EMPTY, owner: userId ?? null };
    listeners.forEach((l) => l());
  }, [userId]);

  // the list of conversations changes when an answer ends
  useEffect(() => {
    if (!s.busy) void qc.invalidateQueries({ queryKey: ['assistant-conversations'] });
  }, [s.busy, qc]);

  // the server said the assistant is off: ask again whether it is
  useEffect(() => {
    if (s.off) { void qc.invalidateQueries({ queryKey: ['assistant-status'] }); set({ off: false }); }
  }, [s.off, qc]);

  return s;
}

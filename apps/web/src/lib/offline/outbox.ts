'use client';

/**
 * The tablet's outbox: shop-floor actions that wait on the tablet while the
 * network is down, and are sent in the order they were tapped when it returns.
 *
 * Every action gets an id when the operator taps (sent as X-Idempotency-Key);
 * a kept action also carries the time of the tap (X-Occurred-At, X-Sent-At). The server does an id's work once
 * and answers a resend with the first answer, so an action whose answer was
 * lost can be sent again safely: no second labour segment, scan or torque
 * attempt. The server books start, pause, complete and the clock at the time
 * of the tap (apps/api/src/common/event-time.ts).
 *
 * An action the server refuses on replay (the unit went on hold meanwhile, a
 * check is missing) stays here as refused, with the server's reason, until the
 * operator tries it again or drops it. Later actions are still sent.
 *
 * The outbox lives in localStorage, per person: a shared tablet sends only the
 * signed-in person's actions, with their session.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AxiosError } from 'axios';

import { apiClient } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { nextAction, outcomeOf, type ActionKind, type QueuedAction } from './queue';

export type { ActionKind, QueuedAction } from './queue';

interface OutboxState {
  items: QueuedAction[];
  add: (a: QueuedAction) => void;
  patch: (id: string, p: Partial<QueuedAction>) => void;
  remove: (id: string) => void;
}

export const useOutbox = create<OutboxState>()(
  persist(
    (set) => ({
      items: [],
      add: (a) => set((s) => ({ items: [...s.items, a] })),
      patch: (id, p) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...p } : i)) })),
      remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
    }),
    {
      name: 'swg360-tablet-outbox',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ items: s.items }),
      // A send cut off by a reload is sent again (the server knows the id).
      onRehydrateStorage: () => (s) => { if (s) s.items = s.items.map((i) => (i.state === 'sending' ? { ...i, state: 'waiting' } : i)); },
    },
  ),
);

/** An id the server accepts (8-100 of A-Z a-z 0-9 _ -). crypto.randomUUID needs https; getRandomValues does not. */
export function newActionId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return `tab-${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}

const me = () => useAuthStore.getState().user?.id ?? null;
const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

// ─────────────────────────────────────────────────────────── listeners

export type OutboxEvent = { type: 'sent'; item: QueuedAction; data: unknown } | { type: 'refused'; item: QueuedAction };
const listeners = new Set<(e: OutboxEvent) => void>();
/** Hear when a kept action was sent or refused (the screens refresh). */
export function onOutbox(fn: (e: OutboxEvent) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
const emit = (e: OutboxEvent) => listeners.forEach((fn) => { try { fn(e); } catch { /* a screen's problem is not the outbox's */ } });

// ─────────────────────────────────────────────────────────── sending

/**
 * A kept action carries the time of the tap and the time it is sent, both on
 * the tablet's clock: the server books it by how long it was held. An action
 * sent straight away carries neither and is booked when it arrives.
 */
function post(a: QueuedAction, kept: boolean) {
  const headers: Record<string, string> = { 'X-Idempotency-Key': a.id };
  if (kept) { headers['X-Occurred-At'] = a.at; headers['X-Sent-At'] = new Date().toISOString(); }
  return apiClient.post(a.path, a.body ?? {}, { headers, timeout: 15_000 }).then((r) => r.data as unknown);
}

export interface ActionInput { kind: ActionKind; path: string; body?: Record<string, unknown>; panelId?: string; operationId?: string; where?: string }
export type Sent<T> = { queued: false; data: T } | { queued: true; item: QueuedAction };

/**
 * Send a shop-floor action now, or keep it on the tablet when there is no
 * network (or earlier actions are still waiting, so the order holds). A refusal
 * from a reachable server is thrown as usual.
 */
export async function sendAction<T = unknown>(input: ActionInput): Promise<Sent<T>> {
  const userId = me() ?? 'anonymous';
  const item: QueuedAction = { ...input, id: newActionId(), userId, at: new Date().toISOString(), state: 'waiting', tries: 0 };
  const ahead = useOutbox.getState().items.some((i) => i.userId === userId && i.state !== 'refused');
  if (!isOnline() || ahead) {
    useOutbox.getState().add(item);
    void flushOutbox();
    return { queued: true, item };
  }
  try {
    return { queued: false, data: (await post(item, false)) as T };
  } catch (e) {
    const ax = e as AxiosError;
    if (outcomeOf(ax.response?.status, ax.response?.data) !== 'retry') throw e;
    // The server may or may not have it: keep it with the same id, the resend is safe.
    useOutbox.getState().add(item);
    retrySoon();
    return { queued: true, item };
  }
}

let running: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let backoff = 5_000;

function retrySoon() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; void flushOutbox(); }, backoff);
  backoff = Math.min(backoff * 2, 60_000);
}

/** Send what waits, in order, one at a time. One run at a time. */
export function flushOutbox(): Promise<void> {
  if (!running) running = run().finally(() => { running = null; });
  return running;
}

async function run() {
  const store = useOutbox.getState;
  for (;;) {
    if (!isOnline()) return;
    const userId = me();
    if (!userId) return;
    const next = nextAction(store().items, userId);
    if (!next) { backoff = 5_000; return; }
    store().patch(next.id, { state: 'sending', tries: next.tries + 1 });
    try {
      const data = await post(next, true);
      store().remove(next.id);
      backoff = 5_000;
      emit({ type: 'sent', item: next, data });
    } catch (e) {
      const ax = e as AxiosError;
      const status = ax.response?.status;
      if (outcomeOf(status, ax.response?.data) === 'retry') {
        store().patch(next.id, { state: 'waiting' });
        retrySoon();
        return;
      }
      const refused: QueuedAction = { ...next, state: 'refused', refusal: { status: status ?? 0, data: ax.response?.data ?? null } };
      store().patch(next.id, { state: 'refused', refusal: refused.refusal });
      emit({ type: 'refused', item: refused });
    }
  }
}

/** Send a refused action again, at the end of the line (same id, same tap time). */
export function retryAction(id: string) {
  const s = useOutbox.getState();
  const a = s.items.find((i) => i.id === id);
  if (!a) return;
  s.remove(id);
  s.add({ ...a, state: 'waiting', refusal: undefined });
  void flushOutbox();
}

export function dropAction(id: string) { useOutbox.getState().remove(id); }

/** Starts the outbox on a screen: sends on reconnect, on sign-in and every 20 s while something waits. */
export function startOutbox() {
  const kick = () => { backoff = 5_000; void flushOutbox(); };
  window.addEventListener('online', kick);
  const every = setInterval(() => { if (useOutbox.getState().items.some((i) => i.state === 'waiting')) void flushOutbox(); }, 20_000);
  const unsubAuth = useAuthStore.subscribe((s, prev) => { if (s.user?.id && s.user?.id !== prev.user?.id) kick(); });
  kick();
  return () => { window.removeEventListener('online', kick); clearInterval(every); unsubAuth(); };
}

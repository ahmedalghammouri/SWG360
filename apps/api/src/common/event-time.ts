import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * When the operator did it.
 *
 * The operator tablet keeps shop-floor actions while the network is down and
 * sends them in order when it returns, each with the time it was tapped
 * (`X-Occurred-At`). Times that are booked from the action (a step's start and
 * end, labour and waiting minutes, the clock) use that time instead of the
 * moment the request arrives, so twenty minutes without network do not move
 * twenty minutes of work. Everything else keeps the server clock. A request
 * sent straight away carries no such time and is booked when it arrives.
 *
 *   const now = eventNow();   // the tablet's time inside a resent action, else new Date()
 */
const store = new AsyncLocalStorage<{ at: Date }>();

/** The time of the action being handled: the operator's time for a resent action, otherwise now. */
export function eventNow(): Date {
  const at = store.getStore()?.at;
  return at ? new Date(at) : new Date();
}

/** Run `fn` (and everything it awaits) with `at` as the time of the action. */
export function withEventTime<T>(at: Date | null, fn: () => T): T {
  return at ? store.run({ at }, fn) : fn();
}

/** The longest a tablet may hold an action before it is sent: one shift. */
export const MAX_HELD_HOURS = 12;

/**
 * When a kept action was done, on the server's clock. The tablet sends the
 * time of the tap (`X-Occurred-At`) and the time it sent the action
 * (`X-Sent-At`), both on its own clock; the difference is how long it was
 * held, so a tablet clock that is wrong does not move the booking. Without
 * `X-Sent-At` the tap time is taken as it is, and a tap time in the future is
 * taken as now. Returns `'too-old'` for an action held longer than
 * MAX_HELD_HOURS, which is refused: a supervisor records it instead.
 */
export function readOccurredAt(raw: unknown, sentRaw?: unknown, now = new Date()): Date | null | 'too-old' {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const tapped = new Date(raw);
  if (Number.isNaN(+tapped)) return null;
  const sent = typeof sentRaw === 'string' ? new Date(sentRaw) : null;
  const held = sent && !Number.isNaN(+sent) ? Math.max(0, +sent - +tapped) : Math.max(0, +now - +tapped);
  if (held > MAX_HELD_HOURS * 3_600_000) return 'too-old';
  return new Date(+now - held);
}

/** Never before `floor` (a labour segment cannot end before it started). */
export const notBefore = (at: Date, floor: Date) => (+at < +floor ? new Date(floor) : at);

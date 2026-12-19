/**
 * The decisions of the tablet's outbox, without the browser: what an answer
 * means for a kept action, which action goes next, and what the step screen
 * shows while actions wait (lib/offline/outbox.ts sends them).
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

export type ActionKind = 'start' | 'pause' | 'complete' | 'scan' | 'torque' | 'checkpoint' | 'wiring' | 'clock-in' | 'clock-out';

export interface QueuedAction {
  /** The action id, sent as X-Idempotency-Key. */
  id: string;
  userId: string;
  kind: ActionKind;
  path: string;
  body?: Record<string, unknown>;
  /** When the operator tapped (ISO), sent as X-Occurred-At. */
  at: string;
  panelId?: string;
  operationId?: string;
  /** What it was done on, as the operator saw it (e.g. "26-04721M1 · step 30"), for the list of kept actions. */
  where?: string;
  state: 'waiting' | 'sending' | 'refused';
  tries: number;
  /** The server's answer when it refused the action on replay. */
  refusal?: { status: number; data: unknown };
}

const STILL_SAVING = 'This action is still being saved; try again in a moment';

/**
 * What an answer means for a kept action: `retry` when the server was not
 * reached or could not answer yet (send it again later, same id), `refused`
 * when the server said no (show the reason to the operator).
 */
export function outcomeOf(status: number | undefined, data?: unknown): 'retry' | 'refused' {
  if (!status) return 'retry';
  if ([401, 408, 425, 429, 502, 503, 504].includes(status)) return 'retry';
  const key = (data as { i18n?: { key?: string } } | null)?.i18n?.key;
  if (status === 409 && key === STILL_SAVING) return 'retry';
  return 'refused';
}

/** The next action of this person to send: the oldest that is not refused. */
export function nextAction(items: QueuedAction[], userId: string) {
  return items.find((i) => i.userId === userId && i.state !== 'refused') ?? null;
}

/** Actions not sent yet (refused ones are not: the server's state stands for them). */
export const pending = (items: QueuedAction[]) => items.filter((i) => i.state !== 'refused');

// ─────────────────────────────────────────────────────────── what the screen shows

/** Pass/fail of a measured value against its limits, as the server judges it. */
export function judgeValue(v: number, lower?: number | null, upper?: number | null) {
  if (lower != null && v < lower) return 'FAIL';
  if (upper != null && v > upper) return 'FAIL';
  return 'PASS';
}

/** Torque within its tolerance (±10% unless the record says otherwise). */
export function judgeTorque(actual: number, target: number, tolP = 10) {
  return Math.abs(actual - target) <= (target * tolP) / 100 ? 'PASS' : 'FAIL';
}

/**
 * The steps of a unit as they will be once the kept actions are sent: a step
 * started, paused or completed on the tablet shows so, a recorded check or
 * torque shows with a "waiting to send" mark, a scan shows as waiting to be
 * checked, and a step whose predecessors are now all complete shows ready
 * (unless the completed step needs a supervisor's approval first).
 *
 * The records of the server are not changed; this is a copy for the screen.
 */
export function overlaySteps(operations: Any[], items: QueuedAction[]): Any[] {
  const kept = pending(items);
  if (!kept.length) return operations;
  const ops = operations.map((o) => ({ ...o }));
  const byId = new Map(ops.map((o) => [o.id, o]));
  for (const a of kept) {
    const op = a.operationId ? byId.get(a.operationId) : undefined;
    if (!op) continue;
    op.queued = (op.queued ?? 0) + 1;
    const b = (a.body ?? {}) as Any;
    switch (a.kind) {
      case 'start':
        op.status = 'IN_PROGRESS';
        op.startedAt = op.startedAt ?? a.at;
        break;
      case 'pause':
        op.status = 'PAUSED';
        break;
      case 'complete':
        op.status = 'COMPLETED';
        op.completedAt = a.at;
        break;
      case 'checkpoint': {
        op.requiredCheckpoints = (op.requiredCheckpoints ?? []).map((cp: Any) => {
          if (cp.id !== b.checkpointId) return cp;
          const result = b.result ?? (typeof b.valueNum === 'number' ? judgeValue(b.valueNum, cp.lowerLimit, cp.upperLimit) : 'PASS');
          return { ...cp, result: { id: `queued-${a.id}`, result, valueNum: b.valueNum ?? null, queued: true, verifiedById: null, performedBy: null } };
        });
        break;
      }
      case 'torque': {
        const attempts = (op.torque ?? []).filter((t: Any) => t.jointRef === b.jointRef).length;
        op.torque = [...(op.torque ?? []), {
          id: `queued-${a.id}`, jointRef: b.jointRef, targetNm: b.targetNm, actualNm: b.actualNm, toleranceP: 10,
          result: judgeTorque(Number(b.actualNm), Number(b.targetNm)), attempt: attempts + 1, queued: true, source: 'MANUAL', tool: null,
        }];
        break;
      }
      case 'scan':
        op.queuedScans = [...(op.queuedScans ?? []), { id: a.id, code: b.code, designBomLineId: b.designBomLineId ?? null }];
        break;
      case 'wiring':
        op.queuedWiring = [...(op.queuedWiring ?? []), { id: a.id, wireNo: b.wireNo, result: b.result, markerOk: b.markerOk }];
        break;
      default:
        break;
    }
  }
  // A step waiting only for steps now complete on the tablet can start.
  const done = (o: Any | undefined) => !!o && (o.status === 'COMPLETED' || o.status === 'SKIPPED');
  for (const op of ops) {
    if (op.status !== 'WAITING') continue;
    const deps: Any[] = op.panelOperationDependenciesAsOperation ?? [];
    if (!deps.length) continue;
    const preds = deps.map((d) => byId.get(d.predecessorId ?? d.predecessor?.id));
    const anyNewlyDone = preds.some((p) => p?.queued && p.status === 'COMPLETED');
    const needsApproval = preds.some((p) => p?.queued && p.routingOperation?.requiresApproval);
    if (anyNewlyDone && !needsApproval && preds.every(done)) op.status = 'READY';
  }
  return ops;
}

/** The clock of today as it will be once a kept clock-in or clock-out is sent. */
export function overlayAttendance<T extends { clockIn: string; clockOut: string | null } | null>(attendance: T, items: QueuedAction[]) {
  let a: { clockIn: string; clockOut: string | null } | null = attendance;
  for (const i of pending(items)) {
    if (i.kind === 'clock-in') a = { clockIn: i.at, clockOut: null };
    if (i.kind === 'clock-out' && a) a = { ...a, clockOut: i.at };
  }
  return a;
}

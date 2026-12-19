import { judgeTorque, nextAction, outcomeOf, overlayAttendance, overlaySteps, type QueuedAction } from './queue';

const act = (p: Partial<QueuedAction> & Pick<QueuedAction, 'kind'>): QueuedAction => ({
  id: `tab-${Math.random().toString(16).slice(2, 12)}`, userId: 'u1', path: '/x', at: '2026-12-19T07:00:00.000Z', state: 'waiting', tries: 0, ...p,
});

describe('outcomeOf', () => {
  it('sends again later when the server was not reached or could not answer yet', () => {
    expect(outcomeOf(undefined)).toBe('retry');
    expect(outcomeOf(0)).toBe('retry');
    for (const s of [401, 408, 429, 502, 503, 504]) expect(outcomeOf(s)).toBe('retry');
    expect(outcomeOf(409, { i18n: { key: 'This action is still being saved; try again in a moment' } })).toBe('retry');
  });
  it('shows a refusal of the server to the operator', () => {
    expect(outcomeOf(409, { message: 'Operation is completed', i18n: { key: 'Operation is {{1}}' } })).toBe('refused');
    expect(outcomeOf(400)).toBe('refused');
    expect(outcomeOf(404)).toBe('refused');
    expect(outcomeOf(500)).toBe('refused');
  });
});

describe('nextAction', () => {
  it('takes the oldest of this person that is not refused', () => {
    const a = act({ kind: 'start', state: 'refused' });
    const b = act({ kind: 'torque', userId: 'u2' });
    const c = act({ kind: 'checkpoint' });
    const d = act({ kind: 'complete' });
    expect(nextAction([a, b, c, d], 'u1')).toBe(c);
    expect(nextAction([a, b, c, d], 'u2')).toBe(b);
    expect(nextAction([a], 'u1')).toBeNull();
  });
});

describe('overlaySteps', () => {
  const ops = () => [
    { id: 'op10', opNo: 10, status: 'READY', torque: [], requiredCheckpoints: [{ id: 'cp1', lowerLimit: 1, upperLimit: 5, result: null }], routingOperation: { requiresApproval: false }, panelOperationDependenciesAsOperation: [] },
    { id: 'op20', opNo: 20, status: 'WAITING', torque: [], requiredCheckpoints: [], routingOperation: { requiresApproval: false }, panelOperationDependenciesAsOperation: [{ predecessorId: 'op10', predecessor: { opNo: 10, status: 'READY' } }] },
  ];

  it('leaves the server records alone when nothing waits', () => {
    const o = ops();
    expect(overlaySteps(o, [])).toBe(o);
  });

  it('shows a step started, its checks and torque, then completed, and the next step ready', () => {
    const o = ops();
    const shown = overlaySteps(o, [
      act({ kind: 'start', operationId: 'op10' }),
      act({ kind: 'checkpoint', operationId: 'op10', body: { checkpointId: 'cp1', valueNum: 7 } }),
      act({ kind: 'torque', operationId: 'op10', body: { jointRef: 'J1', targetNm: 70, actualNm: 72 } }),
      act({ kind: 'torque', operationId: 'op10', body: { jointRef: 'J1', targetNm: 70, actualNm: 90 } }),
      act({ kind: 'complete', operationId: 'op10', at: '2026-12-19T07:40:00.000Z' }),
    ]);
    expect(shown[0].status).toBe('COMPLETED');
    expect(shown[0].startedAt).toBe('2026-12-19T07:00:00.000Z');
    expect(shown[0].completedAt).toBe('2026-12-19T07:40:00.000Z');
    expect(shown[0].queued).toBe(5);
    expect(shown[0].requiredCheckpoints[0].result).toMatchObject({ result: 'FAIL', valueNum: 7, queued: true });
    expect(shown[0].torque.map((t: { attempt: number; result: string }) => [t.attempt, t.result])).toEqual([[1, 'PASS'], [2, 'FAIL']]);
    expect(shown[1].status).toBe('READY');
    // the server's copy is untouched
    expect(o[0].status).toBe('READY');
    expect(o[0].torque).toHaveLength(0);
  });

  it('does not open the next step when the completed one waits for a supervisor', () => {
    const o = ops();
    o[0].routingOperation.requiresApproval = true;
    const shown = overlaySteps(o, [act({ kind: 'start', operationId: 'op10' }), act({ kind: 'complete', operationId: 'op10' })]);
    expect(shown[1].status).toBe('WAITING');
  });

  it('ignores refused actions: the server state stands', () => {
    const shown = overlaySteps(ops(), [act({ kind: 'start', operationId: 'op10', state: 'refused' })]);
    expect(shown[0].status).toBe('READY');
  });

  it('lists scans as waiting to be checked', () => {
    const shown = overlaySteps(ops(), [act({ kind: 'scan', operationId: 'op10', body: { code: 'SN-1', designBomLineId: 'l1' } })]);
    expect(shown[0].queuedScans).toEqual([expect.objectContaining({ code: 'SN-1', designBomLineId: 'l1' })]);
  });
});

describe('overlayAttendance', () => {
  it('shows a kept clock-in and clock-out', () => {
    const inn = act({ kind: 'clock-in', at: '2026-12-19T04:00:00.000Z' });
    const out = act({ kind: 'clock-out', at: '2026-12-19T13:00:00.000Z' });
    expect(overlayAttendance(null, [inn])).toEqual({ clockIn: inn.at, clockOut: null });
    expect(overlayAttendance({ clockIn: 'x', clockOut: null }, [out])).toEqual({ clockIn: 'x', clockOut: out.at });
  });
});

describe('judgeTorque', () => {
  it('passes within ±10%', () => {
    expect(judgeTorque(77, 70)).toBe('PASS');
    expect(judgeTorque(77.5, 70)).toBe('FAIL');
  });
});

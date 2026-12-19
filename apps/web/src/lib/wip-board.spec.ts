import { filterPanels, groupPanels, isLate, NO_STAGE, sortPanels, summarize, type WipPanel } from './wip-board';

const NOW = +new Date('2026-12-19T12:00:00Z');
const stage = (code: string, sortOrder: number) => ({ code, name: code, nameAr: null, sortOrder, color: '#123456' });

function panel(over: Partial<WipPanel> & { serialNo: string }, due?: string, project = 'P1'): WipPanel {
  return {
    id: over.serialNo, tag: `T-${over.serialNo}`, status: 'IN_ASSEMBLY', progress: 50, opsDone: 1, opsTotal: 2,
    productionOrder: { orderNo: `JO-${over.serialNo}`, plannedEnd: due, priority: 3, salesOrderLine: { salesOrder: { project: { code: project, name: `Project ${project}` } } } },
    currentArea: null, currentStation: null, holds: [], current: null, stage: stage('ASM', 2),
    ...over,
  };
}

describe('WIP board', () => {
  const a = panel({ serialNo: 'A', current: { opNo: 10, name: 'Busbar fit', status: 'IN_PROGRESS' } }, '2026-12-25');
  const b = panel({ serialNo: 'B', holds: [{ holdNo: 'H-1', reason: 'Missing breaker' }], stage: stage('KIT', 1) }, '2026-12-10', 'P2');
  const c = panel({ serialNo: 'C', stage: null, currentArea: { code: 'TEST', name: 'Test bay' } }, '2026-12-01');
  const all = [a, b, c];

  it('counts the header tiles', () => {
    expect(summarize(all, NOW)).toEqual({ total: 3, working: 1, held: 1, late: 2, avgProgress: 50 });
  });

  it('treats a panel with no due date as not late', () => {
    expect(isLate(panel({ serialNo: 'X' }), NOW)).toBe(false);
  });

  it('searches serial, step, hold reason and project, every word', () => {
    expect(filterPanels(all, { q: 'busbar' }, NOW).map((p) => p.serialNo)).toEqual(['A']);
    expect(filterPanels(all, { q: 'breaker p2' }, NOW).map((p) => p.serialNo)).toEqual(['B']);
    expect(filterPanels(all, { q: 'breaker p1' }, NOW)).toHaveLength(0);
    expect(filterPanels(all, { project: 'P1', quick: 'late' }, NOW).map((p) => p.serialNo)).toEqual(['C']);
  });

  it('puts held panels first, then by due date', () => {
    expect(sortPanels(all, 'due').map((p) => p.serialNo)).toEqual(['B', 'C', 'A']);
  });

  it('builds columns in routing order with a catch-all first', () => {
    const cols = groupPanels(all, 'stage', [], NOW);
    expect(cols.map((col) => col.key)).toEqual([NO_STAGE, 'KIT', 'ASM']);
    expect(cols[1]).toMatchObject({ held: 1, late: 1 });
  });

  it('keeps emptied columns while filtering', () => {
    const cols = groupPanels([a], 'stage', all, NOW);
    expect(cols.map((col) => [col.key, col.panels.length])).toEqual([[NO_STAGE, 0], ['KIT', 0], ['ASM', 1]]);
  });

  it('groups by where the panel stands, unplaced last', () => {
    expect(groupPanels(all, 'location', [], NOW).map((col) => col.key)).toEqual(['TEST', NO_STAGE]);
  });
});

/**
 * The WIP board's decisions, kept apart from the screen so they can be tested:
 * which panels a filter keeps, how they are ordered, how they fall into
 * columns (by stage or by where they stand) and what the header tiles count.
 */

export interface WipStage { code: string; name: string; nameAr: string | null; sortOrder: number; color: string | null }
export interface WipPanel {
  id: string; serialNo: string; tag: string; status: string; progress: number; opsDone: number; opsTotal: number;
  productionOrder: { orderNo: string; plannedEnd?: string | null; priority: number; salesOrderLine: { salesOrder: { project: { code: string; name: string } } } };
  currentArea?: { code: string; name: string; nameAr?: string | null } | null;
  currentStation?: { code: string } | null;
  holds: Array<{ holdNo: string; reason: string }>;
  current: { opNo: number; name: string; nameAr?: string | null; status: string; startedAt?: string | null } | null;
  stage: WipStage | null;
}

export type WipQuick = 'all' | 'working' | 'held' | 'late';
export type WipSort = 'due' | 'priority' | 'progress' | 'serial';
export type WipGroup = 'stage' | 'location';

export interface WipFilter { q?: string; project?: string; quick?: WipQuick }

const DAY = 86_400_000;

export const isHeld = (p: WipPanel) => p.holds.length > 0 || p.status === 'ON_HOLD';
export const isWorking = (p: WipPanel) => p.current?.status === 'IN_PROGRESS';

/** Past its due date (the job's planned end) and still in the building. */
export const isLate = (p: WipPanel, now = Date.now()) => {
  const due = p.productionOrder.plannedEnd;
  return !!due && +new Date(due) < now;
};

/** Due within the next three days. */
export const isDueSoon = (p: WipPanel, now = Date.now()) => {
  const due = p.productionOrder.plannedEnd;
  if (!due) return false;
  const t = +new Date(due);
  return t >= now && t - now <= 3 * DAY;
};

export const projectOf = (p: WipPanel) => p.productionOrder.salesOrderLine.salesOrder.project;

/** Text the search box looks through: serial, tag, job, project, the step and where it stands. */
function haystack(p: WipPanel) {
  const pr = projectOf(p);
  return [
    p.serialNo, p.tag, p.productionOrder.orderNo, pr.code, pr.name,
    p.current?.name, p.current?.nameAr, p.currentStation?.code, p.currentArea?.code, p.currentArea?.name, p.currentArea?.nameAr,
    ...p.holds.map((h) => `${h.holdNo} ${h.reason}`),
  ].filter(Boolean).join(' ').toLowerCase();
}

/** Search and project apply first; the tiles count what is left; then the quick filter narrows. */
export function scopePanels(panels: WipPanel[], f: Omit<WipFilter, 'quick'>) {
  const words = (f.q ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return panels.filter((p) => {
    if (f.project && f.project !== 'all' && projectOf(p).code !== f.project) return false;
    if (!words.length) return true;
    const h = haystack(p);
    return words.every((w) => h.includes(w));
  });
}

export function quickFilter(panels: WipPanel[], quick: WipQuick = 'all', now = Date.now()) {
  if (quick === 'working') return panels.filter(isWorking);
  if (quick === 'held') return panels.filter(isHeld);
  if (quick === 'late') return panels.filter((p) => isLate(p, now));
  return panels;
}

export function filterPanels(panels: WipPanel[], f: WipFilter, now = Date.now()) {
  return quickFilter(scopePanels(panels, f), f.quick, now);
}

export function summarize(panels: WipPanel[], now = Date.now()) {
  const n = panels.length;
  return {
    total: n,
    working: panels.filter(isWorking).length,
    held: panels.filter(isHeld).length,
    late: panels.filter((p) => isLate(p, now)).length,
    avgProgress: n ? Math.round(panels.reduce((s, p) => s + (p.progress || 0), 0) / n) : 0,
  };
}

const dueTime = (p: WipPanel) => (p.productionOrder.plannedEnd ? +new Date(p.productionOrder.plannedEnd) : Number.POSITIVE_INFINITY);

/** Held panels first in every order, since someone has to act on them. */
export function sortPanels(panels: WipPanel[], sort: WipSort = 'due') {
  const by: Record<WipSort, (a: WipPanel, b: WipPanel) => number> = {
    due: (a, b) => dueTime(a) - dueTime(b) || a.productionOrder.priority - b.productionOrder.priority,
    priority: (a, b) => a.productionOrder.priority - b.productionOrder.priority || dueTime(a) - dueTime(b),
    progress: (a, b) => b.progress - a.progress,
    serial: () => 0,
  };
  return [...panels].sort((a, b) => Number(isHeld(b)) - Number(isHeld(a)) || by[sort](a, b) || a.serialNo.localeCompare(b.serialNo));
}

export interface WipColumn {
  key: string;
  /** Stage or area record (for its Arabic name), or null for the catch-all column. */
  label: { name: string; nameAr?: string | null } | null;
  code?: string;
  color: string | null;
  panels: WipPanel[];
  held: number;
  late: number;
}

export const NO_STAGE = '__none';

/**
 * Columns from the panels themselves: every stage (or area) that holds a panel,
 * in routing order (or by area code), and one more for panels with none.
 * `keep` lists column keys to show even when a filter empties them, so the board
 * does not jump while someone types in the search box.
 */
export function groupPanels(panels: WipPanel[], group: WipGroup = 'stage', keep: WipPanel[] = [], now = Date.now()): WipColumn[] {
  const keyOf = (p: WipPanel) => (group === 'stage' ? p.stage?.code : p.currentArea?.code) ?? NO_STAGE;
  const cols = new Map<string, WipColumn & { order: number | string }>();
  const ensure = (p: WipPanel) => {
    const key = keyOf(p);
    if (cols.has(key)) return cols.get(key)!;
    const col = key === NO_STAGE
      ? { key, label: null, color: null, order: group === 'stage' ? -Infinity : '\uffff', panels: [], held: 0, late: 0 }
      : group === 'stage'
        ? { key, code: key, label: p.stage!, color: p.stage!.color, order: p.stage!.sortOrder, panels: [], held: 0, late: 0 }
        : { key, code: key, label: p.currentArea!, color: null, order: key, panels: [], held: 0, late: 0 };
    cols.set(key, col);
    return col;
  };
  for (const p of keep) ensure(p);
  for (const p of panels) {
    const c = ensure(p);
    c.panels.push(p);
    if (isHeld(p)) c.held += 1;
    if (isLate(p, now)) c.late += 1;
  }
  return [...cols.values()]
    .sort((a, b) => (typeof a.order === 'number' && typeof b.order === 'number' ? a.order - b.order : String(a.order).localeCompare(String(b.order))))
    .map(({ order: _order, ...c }) => c);
}

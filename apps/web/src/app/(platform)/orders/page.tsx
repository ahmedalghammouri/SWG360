'use client';

/**
 * Orders and planning: every order in the sequence the plant works them, with
 * its dates, what the forecast expects and what holds it. From here a planner
 * enters a job, changes priority and dates, stops, resumes, cancels and
 * releases an order; Engineering keeps the package the order is built from.
 */
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarRange, ClipboardList, FilePlus2, FolderKanban, Hammer, Layers, PackageSearch, PauseCircle, Search, Truck } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TabBar } from '@/components/swg/admin';
import { Bar, DataTable, Empty, Kpi, Loading, Mono, Page, PageHeader, Problems, Section, StatusPill, type Column } from '@/components/swg/ui';
import type { ForecastOrder } from '@/components/twin/types';
import { useOrdersForecast } from '@/components/orders/forecast';
import { NewJobDialog } from '@/components/orders/new-job-dialog';
import { OrderSheet, PriorityChip } from '@/components/orders/order-sheet';
import { dueOf, type PlanOrder, type Planning, type Scope, fmtDay } from '@/components/orders/types';

type Filter = 'all' | 'unreleased' | 'floor' | 'hold' | 'late';
const UNRELEASED = ['PLANNED', 'RELEASE_BLOCKED'];

/** What the forecast expects for an order, against its due date. */
function Expected({ fc }: { fc?: ForecastOrder }) {
  const { tx } = useTx();
  if (!fc) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="whitespace-nowrap">
      <div className={cn('text-sm', fc.late && 'font-medium text-rose-600')}>{fmtDay(fc.finish)}</div>
      {fc.slackDays != null && (
        <div className={cn('text-[11px]', fc.late ? 'text-rose-600' : fc.atRisk ? 'text-amber-600' : 'text-muted-foreground')}>
          {fc.late ? tx('{{n}} days late', { n: fmtNum(Math.abs(fc.slackDays), 1) }) : fc.atRisk ? tx('At risk: {{n}}%', { n: fc.risk }) : tx('{{n}} days to spare', { n: fmtNum(fc.slackDays, 1) })}
        </div>
      )}
      {fc.waitsAt && (
        <div className="text-[11px] text-muted-foreground" title={tx('Where the order waits longest: {{h}} h in all', { h: fmtNum(fc.waitsAt.hours, 1) })}>
          {fc.waitsAt.people ? tx('Waits for people at {{s}}', { s: fc.waitsAt.station }) : tx('Waits at {{s}}', { s: fc.waitsAt.station })}
        </div>
      )}
    </div>
  );
}

function Orders() {
  const { tx, pick } = useTx();
  const sp = useSearchParams();
  const [scope, setScope] = useState<Scope>('open');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState<string | null>(sp.get('id'));
  const [creating, setCreating] = useState(false);

  const board = useQuery({ queryKey: ['planning', scope], queryFn: () => api.get<Planning>('/production/planning', { params: { scope } }), refetchInterval: 60_000, placeholderData: keepPreviousData });
  const forecast = useOrdersForecast(scope === 'open' || !!sel);
  const byId = useMemo(() => new Map((forecast.data?.orders ?? []).map((o) => [o.id, o])), [forecast.data]);
  const orders = useMemo(() => board.data?.orders ?? [], [board.data]);

  // The open order is kept in the address, so a notification or a colleague's link opens the same one.
  const open = useCallback((id: string | null) => {
    setSel(id);
    const u = new URL(window.location.href);
    if (id) u.searchParams.set('id', id); else u.searchParams.delete('id');
    window.history.replaceState(window.history.state, '', u);
  }, []);
  const inList = orders.find((o) => o.id === sel);
  const one = useQuery({ queryKey: ['planning-order', sel], queryFn: () => api.get<PlanOrder>(`/production/orders/${sel}`), enabled: !!sel && !inList, retry: false });
  const current = inList ?? (sel ? one.data : undefined);

  const isLate = (o: PlanOrder) => { const f = byId.get(o.id); return !!f && (f.late || f.atRisk); };
  const counts = {
    unreleased: orders.filter((o) => UNRELEASED.includes(o.status)).length,
    floor: orders.filter((o) => !UNRELEASED.includes(o.status)).length,
    hold: orders.filter((o) => o.onHold).length,
    late: orders.filter(isLate).length,
  };
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return orders.filter((o) => {
      if (scope === 'open') {
        if (filter === 'unreleased' && !UNRELEASED.includes(o.status)) return false;
        if (filter === 'floor' && UNRELEASED.includes(o.status)) return false;
        if (filter === 'hold' && !o.onHold) return false;
        if (filter === 'late') { const f = byId.get(o.id); if (!f || !(f.late || f.atRisk)) return false; }
      }
      if (!words.length) return true;
      const text = [o.orderNo, o.jobNo, o.tag, o.description, o.title, o.project.code, o.project.name, o.project.nameAr, o.customer?.name, o.customer?.nameAr, o.family.code, o.prifNo].filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [orders, scope, filter, search, byId]);

  const orderCell = (o: PlanOrder) => (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5"><Mono className="font-semibold">{o.orderNo}</Mono>{o.onHold && <PauseCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-label={tx('On hold')} />}</div>
      <div className="text-xs text-muted-foreground truncate max-w-[200px]"><bdi>{o.tag ?? o.description}</bdi></div>
    </div>
  );
  const projectCell = (o: PlanOrder) => (
    <div className="min-w-0"><Mono>{o.project.code}</Mono><div className="text-xs text-muted-foreground truncate max-w-[180px]">{pick(o.customer) || pick(o.project)}</div></div>
  );
  const familyCell = (o: PlanOrder) => <span className="text-sm whitespace-nowrap"><bdi>{o.family.code}</bdi> × {o.quantity}</span>;

  const columns: Array<Column<PlanOrder>> = scope === 'open' ? [
    { key: 'priority', header: tx('Priority'), cell: (o) => <PriorityChip value={o.priority} /> },
    { key: 'orderNo', header: tx('Order'), cell: orderCell },
    { key: 'project', header: tx('Project'), cell: projectCell },
    { key: 'family', header: tx('Family'), cell: familyCell },
    {
      key: 'due', header: tx('Due date'), cell: (o) => (
        <div className="whitespace-nowrap">
          <div className="text-sm">{dueOf(o) ? fmtDay(dueOf(o)) : '—'}</div>
          <div className="text-[11px] text-muted-foreground">{o.plannedStart ? tx('Start {{date}}', { date: fmtDay(o.plannedStart) }) : tx('Starts when ready')}</div>
        </div>
      ),
    },
    { key: 'finish', header: tx('Expected finish'), cell: (o) => <Expected fc={byId.get(o.id)} /> },
    {
      key: 'progress', header: tx('Progress'), cell: (o) => (UNRELEASED.includes(o.status)
        ? (
          <div>
            <StatusPill status={o.prepStatus} />
            {o.package && !o.package.ready && <div className="mt-0.5 text-[11px] text-muted-foreground">{!o.package.bom && !o.package.documents ? tx('Engineering package not entered') : tx('Engineering: {{a}} of {{b}} documents approved', { a: o.package.approved, b: o.package.documents })}</div>}
          </div>
        )
        : <div className="w-28"><Bar value={o.progress} tone={byId.get(o.id)?.late ? 'bad' : 'progress'} /><div className="text-[11px] text-muted-foreground mt-0.5">{o.progress}% · {tx('{{a}} of {{b}} units', { a: o.units.length, b: o.quantity })}</div></div>),
    },
    { key: 'status', header: tx('Status'), cell: (o) => <div className="flex flex-wrap gap-1"><StatusPill status={o.status} />{o.onHold && <StatusPill tone="bad" label={tx('On hold')} />}</div> },
  ] : scope === 'done' ? [
    { key: 'orderNo', header: tx('Order'), cell: orderCell },
    { key: 'project', header: tx('Project'), cell: projectCell },
    { key: 'family', header: tx('Family'), cell: familyCell },
    { key: 'due', header: tx('Due date'), cell: (o) => <span className="text-sm whitespace-nowrap">{dueOf(o) ? fmtDay(dueOf(o)) : '—'}</span> },
    { key: 'completed', header: tx('Completed'), cell: (o) => <span className="text-sm whitespace-nowrap">{o.completedAt ? fmtDay(o.completedAt) : '—'}</span> },
    { key: 'status', header: tx('Status'), cell: (o) => <StatusPill status={o.status} /> },
  ] : [
    { key: 'orderNo', header: tx('Order'), cell: orderCell },
    { key: 'project', header: tx('Project'), cell: projectCell },
    { key: 'family', header: tx('Family'), cell: familyCell },
    { key: 'cancelled', header: tx('Cancelled'), cell: (o) => <span className="text-sm whitespace-nowrap">{o.cancelled ? fmtDay(o.cancelled.at) : '—'}</span> },
    { key: 'by', header: tx('By'), cell: (o) => <span className="text-sm">{o.cancelled?.by ? pick(o.cancelled.by) : '—'}</span> },
    { key: 'reason', header: tx('Reason'), cell: (o) => <span className="text-sm text-muted-foreground line-clamp-2 max-w-[360px]"><bdi>{o.cancelled?.reason || '—'}</bdi></span> },
  ];

  // ?new=1 (the Quick Action dock's "New job") opens the new-job form once the page knows the user may create.
  const canCreate = !!board.data?.may?.create;
  const wantsNew = sp.get('new') === '1';
  useEffect(() => {
    if (!wantsNew || !canCreate) return;
    setCreating(true);
    const u = new URL(window.location.href);
    u.searchParams.delete('new');
    window.history.replaceState(window.history.state, '', u);
  }, [wantsNew, canCreate]);
  const canProjects = useAuthStore((st) => st.hasPermission('master:read'));
  if (board.isLoading) return <Page><Loading /></Page>;
  const may = board.data?.may;
  const totals = board.data?.totals ?? { open: 0, done: 0, cancelled: 0 };
  const nothingYet = !totals.open && !totals.done && !totals.cancelled;
  const tile = (f: Filter) => ({ onClick: () => { setScope('open'); setFilter(filter === f && scope === 'open' ? 'all' : f); }, className: cn('text-start rounded-xl transition', scope === 'open' && filter === f && 'ring-2 ring-brand-600/60') });

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={ClipboardList}
        eyebrow={tx('Plan')}
        title={tx('Orders and planning')}
        info={tx('Enter a job, set its priority and its dates, stop it, cancel it and release it to the floor. The schedule and the forecast follow every change at once.')}
        actions={
          <>
            <Button asChild variant="outline" size="sm"><Link href="/schedule"><CalendarRange className="w-4 h-4" />{tx('Production schedule')}</Link></Button>
            <Button asChild variant="outline" size="sm"><Link href="/preparation"><PackageSearch className="w-4 h-4" />{tx('Production preparation')}</Link></Button>
            {canProjects && <Button asChild variant="outline" size="sm" title={tx('Add, change or delete projects')}><Link href="/admin/business/projects"><FolderKanban className="w-4 h-4" />{tx('Projects')}</Link></Button>}
            {may?.create && <Button size="sm" onClick={() => setCreating(true)}><FilePlus2 className="w-4 h-4" />{tx('New job')}</Button>}
          </>
        }
      />
      {board.isError && <Problems title="The orders could not be loaded" />}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <button type="button" {...tile('all')}><Kpi label={tx('Open orders')} value={fmtNum(totals.open)} icon={Layers} hint={tx('In working sequence')} /></button>
        <button type="button" {...tile('unreleased')}><Kpi label={tx('Not released yet')} value={fmtNum(counts.unreleased)} icon={PackageSearch} hint={tx('In preparation')} /></button>
        <button type="button" {...tile('floor')}><Kpi label={tx('On the floor')} value={fmtNum(counts.floor)} icon={Hammer} tone="progress" hint={tx('Released or in work')} /></button>
        <button type="button" {...tile('hold')}><Kpi label={tx('On hold')} value={fmtNum(counts.hold)} icon={PauseCircle} tone={counts.hold ? 'bad' : 'muted'} hint={tx('Stopped with a reason')} /></button>
        <button type="button" {...tile('late')}><Kpi label={tx('Late or at risk')} value={forecast.data ? fmtNum(counts.late) : '—'} icon={AlertTriangle} tone={!forecast.data ? 'muted' : counts.late ? 'bad' : 'good'} hint={tx('By the forecast')} /></button>
        <Kpi label={tx('Last finish')} value={forecast.data?.kpis.lastFinish ? <span className="block font-sans text-lg leading-8 whitespace-nowrap">{fmtDay(forecast.data.kpis.lastFinish)}</span> : '—'} icon={Truck} hint={tx('Expected by the forecast')} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar<Scope> value={scope} onChange={(s) => { setScope(s); setFilter('all'); }} tabs={[
          { key: 'open', label: `${tx('Open')} · ${totals.open}` }, { key: 'done', label: `${tx('Completed')} · ${totals.done}` }, { key: 'cancelled', label: `${tx('Cancelled')} · ${totals.cancelled}` },
        ]} />
        <div className="relative w-full sm:w-80">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tx('Search order, job, tag, project or customer')} className="ps-9 h-9" />
        </div>
      </div>

      <Section
        title={scope === 'open' ? tx('Orders in working sequence') : scope === 'done' ? tx('Completed orders') : tx('Cancelled orders')}
        info={scope === 'open' ? tx('By priority, then due date. Open an order to change its plan or to stop it.') : scope === 'cancelled' ? tx('A cancelled order keeps its number and history. Open it to reopen it.') : undefined}
        bodyClassName="p-0 px-4"
        actions={scope === 'open' && filter !== 'all' ? <Button variant="ghost" size="sm" onClick={() => setFilter('all')}>{tx('Show all')}</Button> : undefined}
      >
        {nothingYet ? (
          <Empty icon={ClipboardList}>
            <div className="space-y-3 max-w-md">
              <p>{tx('No order yet. A job arrives from the ERP link, or is entered here by hand: job number, project, and one item per panel type.')}</p>
              {may?.create && <Button size="sm" onClick={() => setCreating(true)}><FilePlus2 className="w-4 h-4" />{tx('Enter the first job')}</Button>}
            </div>
          </Empty>
        ) : (
          <DataTable
            rows={shown}
            columns={columns}
            onRowClick={(o) => open(o.id)}
            rowClassName={(o) => cn(o.id === sel && 'bg-brand-500/5', o.onHold && scope === 'open' && 'bg-rose-500/[0.04]')}
            empty={search.trim() || filter !== 'all' ? tx('No order matches') : tx('Nothing to show')}
          />
        )}
      </Section>

      {sel && <OrderSheet order={current} loading={one.isLoading && !inList} forecast={current ? byId.get(current.id) : undefined} base={forecast.data} onClose={() => open(null)} />}
      {creating && <NewJobDialog base={forecast.data} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setScope('open'); setFilter('all'); open(id); }} />}
    </Page>
  );
}

export default function OrdersPage() {
  return <Suspense fallback={<Loading />}><Orders /></Suspense>;
}

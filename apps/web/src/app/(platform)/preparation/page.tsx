'use client';

/**
 * Production preparation (client steps PP-01..PP-11): the production package is
 * built from ERP and engineering data, reviewed by the Production Supervisor,
 * steel and material availability is confirmed by the warehouse coordinator,
 * shortages go on the Short Material Report for the material planner, and the
 * work order is approved for production and released to the floor.
 */
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Download, FileStack, PackageSearch, PauseCircle, PlayCircle, Rocket, Send, Truck, XCircle } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useModules } from '@/lib/plant';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { DataTable, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Pager, Section, SignDialog, StatusPill, usePaged } from '@/components/swg/ui';
import { HoldDialog, HoldLine, ResumeDialog } from '@/components/orders/order-dialogs';
import { WAITING_APPROVAL, type OrderHold } from '@/components/orders/types';
import { InfoTip } from '@/components/swg/info-tip';

type Any = Record<string, any>;

const STAGES = ['PENDING_PREPARATION', 'PACKAGE_REVIEW', 'PACKAGE_APPROVED', 'MATERIAL_REQUESTED', 'MATERIAL_SHORT', 'MATERIAL_READY', 'READY_FOR_PRODUCTION', 'ON_HOLD'];

function Preparation() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  // The sample job stands in for Oracle on the sample plant only; a real plant receives jobs from its ERP link.
  const { demo } = useModules();
  const [filter, setFilter] = useState<string>('ALL');
  const board = useQuery({ queryKey: ['prep-board'], queryFn: () => api.get<Any>('/prep/board') });
  const orders: Any[] = board.data?.orders ?? [];
  const id = sp.get('id') ?? orders.find((o) => o.prepStatus !== 'READY_FOR_PRODUCTION')?.id ?? orders[0]?.id;
  // An order on hold keeps its preparation stage; the hold is a record of its own.
  const shown = filter === 'ALL' ? orders : filter === 'ON_HOLD' ? orders.filter((o) => o.onHold) : orders.filter((o) => o.prepStatus === filter);

  const pShown = usePaged<Any>(shown, 10);
  // PP-01/PP-02: a released job with its engineering package from ERP (Oracle simulated until it is connected).
  const receive = useAction(async () => api.post<Any>('/erp/inbound/work-orders', await api.get<Any>('/erp/sample')), {
    success: (r) => tx('{{prif}}: {{n}} work order(s) received from ERP', { prif: r.prifNo, n: r.orders?.length ?? 0 }),
    onDone: (r) => r.orders?.[0]?.id && router.replace(`/preparation?id=${r.orders[0].id}`),
  });
  if (board.isLoading) return <Page><Loading /></Page>;
  const counts: Record<string, number> = board.data?.counts ?? {};

  return (
    <Page className="max-w-none">
      <PageHeader icon={PackageSearch} eyebrow={tx('Plan')} title={tx('Production preparation')}
        info={tx('From the released job to a work order that is ready for production: package review, material availability, Short Material Report and approval')}
        actions={has('master:write') && demo ? (
          <Button size="sm" variant="outline" disabled={receive.isPending} onClick={() => receive.mutate()}>
            <Download className="w-4 h-4 me-1.5" />{tx('Receive job from ERP (simulated)')}
          </Button>
        ) : undefined} />

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 xl:grid-cols-8">
        {STAGES.map((s) => (
          <button key={s} onClick={() => setFilter(filter === s ? 'ALL' : s)} className="text-start">
            <Kpi label={tx(s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()))} value={counts[s] ?? 0}
              tone={s === 'MATERIAL_SHORT' || s === 'ON_HOLD' ? (counts[s] ? 'bad' : 'muted') : s === 'READY_FOR_PRODUCTION' ? 'good' : filter === s ? 'progress' : 'neutral'} />
          </button>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[400px_1fr]">
        <Section title={tx('Work orders')} subtitle={filter === 'ALL' ? tx('All preparation stages') : tx(filter.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()))} bodyClassName="p-2 max-h-[72vh] overflow-y-auto">
          {!shown.length ? <Empty>{tx('No work orders at this stage')}</Empty> : <>{pShown.pageRows.map((o) => (
            <button key={o.id} onClick={() => router.replace(`/preparation?id=${o.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', o.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
              <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{o.orderNo}</Mono><span className="flex items-center gap-1">{o.onHold && o.prepStatus !== 'ON_HOLD' && <StatusPill tone="bad" label={tx('On hold')} />}<StatusPill status={o.prepStatus} /></span></div>
              <div className="text-xs text-muted-foreground mt-0.5 truncate">
                {o.project?.code} · {tx('Job')} <Mono>{o.jobNo}</Mono> · {tx('Item')} <Mono>{o.itemNo}</Mono> · {pick(o.family)}
              </div>
              <div className="flex gap-3 text-[11px] text-muted-foreground mt-1">
                <span>{tx('Package')} {o.package?.total ?? 0}{o.package?.problems ? <b className="text-rose-600"> · {o.package.problems} {tx('to correct')}</b> : null}</span>
                <span>{tx('Start')} {fmtDate(o.plannedStart)}</span>
                {!!o.openShortages && <span className="text-rose-600 font-medium">{o.openShortages} {tx('short')}</span>}
              </div>
            </button>
          ))}<Pager paged={pShown} /></>}
        </Section>
        {id ? <OrderPrep id={id} canWrite={has('prep:write')} canApprove={has('prep:approve')} canResume={has('prep:approve') || has('production:release')} /> : <Empty>{tx('Pick a work order')}</Empty>}
      </div>
    </Page>
  );
}

function OrderPrep({ id, canWrite, canApprove, canResume }: { id: string; canWrite: boolean; canApprove: boolean; canResume: boolean }) {
  const { tx, txN, pick } = useTx();
  const q = useQuery({ queryKey: ['prep-order', id], queryFn: () => api.get<Any>(`/prep/orders/${id}`) });
  const [signing, setSigning] = useState<null | 'review' | 'approve' | 'override'>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [holding, setHolding] = useState<null | 'hold' | 'resume'>(null);
  const [plan, setPlan] = useState<Record<string, { type: string; ref: string; eta: string }>>({});

  const intake = useAction(() => api.post(`/prep/orders/${id}/intake`), { success: tx('Production package built') });
  const review = useAction((v: { decision: 'APPROVE' | 'CORRECTION'; pin?: string; itemId?: string; comment?: string }) => api.post(`/prep/orders/${id}/review`, v), { quiet: true, success: tx('Package review recorded'), onDone: () => setSigning(null) });
  const issue = useAction(() => api.post(`/prep/orders/${id}/material-requests`), { success: tx('Material requests sent to the warehouses') });
  const line = useAction((v: { id: string; availability: string; confirmedQty?: number; storageLocation?: string }) => api.post(`/prep/lines/${v.id}`, v), { success: tx('Availability recorded') });
  const confirm = useAction((rid: string) => api.post(`/prep/requests/${rid}/confirm`), { success: tx('Material request confirmed') });
  const evaluate = useAction(() => api.post<Any>(`/prep/orders/${id}/evaluate`), { success: (r) => (!r?.complete ? tx('Waiting for every warehouse to confirm') : r?.shortCount ? tx('Short Material Report raised') : tx('All material available')) });
  const planShort = useAction((v: { id: string; replenishment: string; ref?: string; eta?: string }) => api.post(`/prep/shortages/${v.id}/plan`, v), { success: tx('Replenishment planned') });
  const resolve = useAction((sid: string) => api.post(`/prep/shortages/${sid}/resolve`), { success: tx('Shortage resolved') });
  const approve = useAction((v: { pin: string; override?: boolean; note?: string }) => api.post<Any>(`/prep/orders/${id}/approve`, v), { quiet: true, success: tx('Approved for production and released'), onDone: () => setSigning(null) });

  if (q.isLoading) return <Loading />;
  const o: Any | undefined = q.data?.order;
  const r: Any | undefined = q.data?.readiness;
  if (!o) return <Empty>{tx('Pick a work order')}</Empty>;
  const sol = o.salesOrderLine ?? {};
  const items: Any[] = o.productionPackageItems ?? [];
  const reqs: Any[] = o.materialRequests ?? [];
  // On-hand stock the ERP last reported, by item: a suggestion for the warehouse, never a reservation.
  const stock: Record<string, { total: number; asOf: string; locations: Array<{ code: string; quantity: number }> }> = q.data?.stock ?? {};
  /** The availability the ERP stock suggests for a line, with the location that holds the most. */
  const fromErp = (l: Any) => {
    const s = stock[l.itemId];
    if (!s) return null;
    const need = Number(l.requiredQty);
    const at = s.locations[0]?.code;
    return s.total >= need ? { availability: 'AVAILABLE', confirmedQty: need, storageLocation: at }
      : s.total > 0 ? { availability: 'PARTIAL', confirmedQty: s.total, storageLocation: at }
      : { availability: 'NO_STOCK', confirmedQty: 0 };
  };
  const shorts: Any[] = o.shortageItems ?? [];
  const blocking = (r?.checks ?? []).filter((c: Any) => c.blocking && !c.ok).length;
  // Holds on the whole order (a hold on one unit belongs to the quality screen). Planning's own kinds are lifted with Resume.
  const holds: OrderHold[] = (o.holds ?? []).filter((h: Any) => !h.panelId).map((h: Any) => ({
    id: h.id, holdNo: h.holdNo, type: h.type, reason: h.reason, since: h.createdAt, by: h.placedBy ?? null,
    planning: h.target === 'PRODUCTION_ORDER' && !h.ncrId && ['CUSTOMER', 'MATERIAL', 'ENGINEERING'].includes(h.type),
  }));
  const legacyHold = !holds.length && o.prepStatus === 'ON_HOLD';
  const open = !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status);

  return (
    <div className="space-y-4 min-w-0">
      <Section title={<span className="flex items-center gap-2"><Mono>{o.orderNo}</Mono><StatusPill status={o.prepStatus} /><StatusPill status={o.status} /></span>}
        actions={
          <div className="flex flex-wrap gap-2">
            {canWrite && o.prepStatus === 'PENDING_PREPARATION' && <Button size="sm" onClick={() => intake.mutate()} disabled={intake.isPending}><FileStack className="w-4 h-4" />{tx('Build package')}</Button>}
            {canWrite && ['PACKAGE_APPROVED', 'MATERIAL_REQUESTED'].includes(o.prepStatus) && !reqs.length && <Button size="sm" onClick={() => issue.mutate()} disabled={issue.isPending}><Send className="w-4 h-4" />{tx('Send material requests')}</Button>}
            {canWrite && reqs.length > 0 && ['MATERIAL_REQUESTED', 'MATERIAL_SHORT', 'PACKAGE_APPROVED'].includes(o.prepStatus) && <Button size="sm" variant="outline" onClick={() => evaluate.mutate()} disabled={evaluate.isPending}><ClipboardCheck className="w-4 h-4" />{tx('Evaluate availability')}</Button>}
            {canApprove && o.status !== 'IN_PROGRESS' && !['PENDING_PREPARATION', 'PACKAGE_REVIEW'].includes(o.prepStatus) && (
              r?.canApprove
                ? <Button size="sm" onClick={() => { setSignErr(null); setSigning('approve'); }}><Rocket className="w-4 h-4" />{tx('Approve for production')}</Button>
                : <Button size="sm" variant="outline" className="text-amber-700" onClick={() => { setSignErr(null); setSigning('override'); }}><AlertTriangle className="w-4 h-4" />{tx('Authorized override')}</Button>
            )}
          </div>
        }>
        <Facts cols={4} items={[
          [tx('Project'), <span key="p"><Mono>{sol.salesOrder?.project?.code ?? ''}</Mono> <bdi>{pick(sol.salesOrder?.project)}</bdi></span>],
          [tx('Job / item'), o.jobNo ? <Link key="j" href={`/jobs/${encodeURIComponent(o.jobNo)}`} className="underline underline-offset-2" title={tx('Job journey')}><Mono>{o.jobNo} / {o.itemNo}</Mono></Link> : <Mono key="j">{o.jobNo} / {o.itemNo}</Mono>],
          [tx('Unit tag'), sol.tag ?? '—'],
          [tx('Family'), pick(o.family) || '—'],
          [tx('PRIF'), o.prif?.prifNo ?? '—'],
          [tx('Planned start'), fmtDate(o.plannedStart)],
          [tx('FAT date'), fmtDate(o.fatDate)],
          [tx('Planned end'), fmtDate(o.plannedEnd)],
          [tx('EDC steel parts'), fmtDate(o.edcSteelParts)],
          [tx('ETA purchased parts'), fmtDate(o.etaPurchased)],
          [tx('Rating'), sol.ratedCurrentA ? `${sol.ratedCurrentA} A · ${sol.shortCircuitKa ?? '—'} kA · ${sol.ipRating ?? ''}` : '—'],
          [tx('Package approved by'), o.packageApprovedBy?.name ? `${o.packageApprovedBy.name} · ${fmtDate(o.packageApprovedAt)}` : '—'],
        ]} />
        {(holds.length > 0 || legacyHold) && (
          <div className="mt-3 space-y-2">
            {holds.map((h) => <HoldLine key={h.id} h={h} />)}
            {legacyHold && <HoldLine h={{ holdNo: '', type: 'CUSTOMER', reason: o.holdReason ?? tx('On hold') }} />}
            <div className="flex flex-wrap items-center gap-2">
              {canResume && (legacyHold || holds.some((h) => h.planning)) && <Button size="sm" variant="outline" className="text-emerald-700 dark:text-emerald-400" onClick={() => setHolding('resume')}><PlayCircle className="w-4 h-4" />{tx('Resume')}</Button>}
              <InfoTip className="self-start">{tx('While it is on hold the order cannot be released and none of its units can start a step.')}</InfoTip>
            </div>
          </div>
        )}
      </Section>

      <div className="grid gap-4 2xl:grid-cols-2">
        <Section title={tx('Readiness for production')} icon={Rocket} subtitle={blocking ? tx('{{n}} blocking check(s) open', { n: blocking }) : tx('All blocking checks met')}>
          <ul className="space-y-2">
            {(r?.checks ?? []).map((c: Any) => (
              <li key={c.key} className="flex items-start gap-2.5 text-sm">
                {c.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" /> : c.blocking ? <XCircle className="w-4 h-4 mt-0.5 text-rose-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" />}
                <div><div>{tx(c.label)}{!c.blocking && <span className="ms-1 text-[11px] text-muted-foreground">({tx('advisory')})</span>}</div>{c.detail && <div className="text-xs text-muted-foreground">{txN(c.detail)}</div>}</div>
              </li>
            ))}
          </ul>
          {o.readinessOverride && <p className="mt-3 text-xs text-amber-700">{tx('Released by authorized override')}: {o.readinessNote}</p>}
          {canApprove && open && !legacyHold && (
            <div className="mt-4">
              <Button variant="outline" size="sm" onClick={() => setHolding('hold')}><PauseCircle className="w-4 h-4" />{tx('Put on hold')}</Button>
            </div>
          )}
        </Section>

        <Section title={tx('Production package')} icon={FileStack} info={tx('Reviewed by the Production Supervisor before material is requested')}
          actions={canApprove && o.prepStatus === 'PACKAGE_REVIEW' && (
            <Button size="sm" onClick={() => { setSignErr(null); setSigning('review'); }}><CheckCircle2 className="w-4 h-4" />{tx('Approve package')}</Button>
          )}>
          {!items.length ? <Empty>{tx('The package is built at intake from ERP and engineering data')}</Empty> : (
            <ul className="divide-y">
              {items.map((it: Any, i: number) => (
                <li key={i} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm truncate">{tx(it.title)} {it.revision && <span className="text-xs text-muted-foreground">{tx('rev')} {it.revision}</span>}</div>
                    <div className="text-[11px] text-muted-foreground">{tx(humanize(it.type))}{it.isMandatory ? ` · ${tx('mandatory')}` : ''}{it.comment && it.comment !== WAITING_APPROVAL ? ` · ${it.comment}` : ''}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {it.comment === WAITING_APPROVAL ? <StatusPill tone="warn" label={tx('Waiting for approval')} /> : <StatusPill status={it.status} />}
                    {canApprove && o.prepStatus === 'PACKAGE_REVIEW' && it.status !== 'CORRECTION' && (
                      <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => review.mutate({ decision: 'CORRECTION', itemId: it.id, comment: comment || tx('Correction needed') })}>{tx('Return')}</Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canApprove && o.prepStatus === 'PACKAGE_REVIEW' && <Input className="mt-3" placeholder={tx('Comment for a returned document')} value={comment} onChange={(e) => setComment(e.target.value)} />}
        </Section>
      </div>

      <Section title={tx('Material requests')} icon={Truck} info={tx('Steel and material warehouses confirm availability, quantity and storage location')}>
        {!reqs.length ? <Empty>{tx('No material request yet')}</Empty> : (
          <div className="space-y-4">
            {reqs.map((m: Any) => {
              const open = (m.materialRequestLines ?? []).filter((l: Any) => l.availability === 'PENDING').length;
              return (
                <div key={m.id} className="rounded-lg border">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-muted/30">
                    <div className="flex items-center gap-2 text-sm"><Mono className="font-semibold">{m.mrNo}</Mono><StatusPill status={m.status} /><span className="text-muted-foreground">{tx(m.warehouse === 'STEEL' ? 'Steel warehouse' : 'Material warehouse')}</span>
                      <span className="text-xs text-muted-foreground">{tx('Needed by')} {fmtDate(m.neededBy)}{m.confirmedBy ? ` · ${tx('confirmed by')} ${m.confirmedBy.name}` : ''}</span></div>
                    {canWrite && m.status !== 'CONFIRMED' && <Button size="sm" variant="outline" disabled={!!open || confirm.isPending} onClick={() => confirm.mutate(m.id)}>{tx('Confirm request')}</Button>}
                  </div>
                  <DataTable dense rows={m.materialRequestLines} columns={[
                    { key: 'item', header: tx('Item'), cell: (l) => <span><Mono>{l.item?.itemNo}</Mono> <span className="text-xs text-muted-foreground">{l.item?.description}</span></span> },
                    { key: 'requiredQty', header: tx('Required'), align: 'end', cell: (l) => fmtNum(l.requiredQty) },
                    { key: 'confirmedQty', header: tx('Confirmed'), align: 'end', cell: (l) => (l.confirmedQty == null ? '—' : fmtNum(l.confirmedQty)) },
                    { key: 'storageLocation', header: tx('Location'), cell: (l) => l.storageLocation ?? '—' },
                    { key: 'erp', header: tx('ERP stock'), align: 'end', cell: (l) => {
                      const s = stock[l.itemId];
                      if (!s) return <span className="text-xs text-muted-foreground">—</span>;
                      return (
                        <span title={s.locations.map((x) => `${x.code}: ${fmtNum(x.quantity)}`).join('\n')} className={cn('text-xs', s.total >= Number(l.requiredQty) ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}>
                          <Mono>{fmtNum(s.total)}</Mono>{s.locations[0] ? ` · ${s.locations[0].code}` : ''}
                          <span className="block text-[10px] text-muted-foreground">{tx('as of')} {fmtDate(s.asOf, true)}</span>
                        </span>
                      );
                    } },
                    { key: 'availability', header: tx('Availability'), cell: (l) => <StatusPill status={l.availability} /> },
                    ...(canWrite && m.status !== 'CONFIRMED' ? [{ key: 'act', header: '', align: 'end' as const, cell: (l: Any) => (
                      <div className="flex justify-end gap-1">
                        {fromErp(l) && <Button size="sm" variant="outline" title={tx('Record what the ERP stock says; check the shelf before you confirm the request')} onClick={() => line.mutate({ id: l.id, ...fromErp(l)! })}>{tx('Use ERP stock')}</Button>}
                        <Button size="sm" variant="ghost" className="text-emerald-700" onClick={() => line.mutate({ id: l.id, availability: 'AVAILABLE', confirmedQty: Number(l.requiredQty) })}>{tx('Available')}</Button>
                        <Button size="sm" variant="ghost" className="text-amber-700" onClick={() => line.mutate({ id: l.id, availability: 'PARTIAL', confirmedQty: Math.max(0, Number(l.requiredQty) - 1) })}>{tx('Partial')}</Button>
                        <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => line.mutate({ id: l.id, availability: 'NO_STOCK', confirmedQty: 0 })}>{tx('No stock')}</Button>
                      </div>) }] : []),
                  ]} />
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section title={tx('Short Material Report')} icon={AlertTriangle} info={tx('Generated by Industry360; the material planner assigns Kanban, purchase request or a transfer from another order')}>
        {!shorts.length ? <p className="text-sm text-muted-foreground">{tx('No shortage on this work order')}</p> : (
          <DataTable rows={shorts} columns={[
            { key: 'item', header: tx('Item'), cell: (s) => <span><Mono>{s.item?.itemNo}</Mono> <span className="text-xs text-muted-foreground">{s.item?.description}</span></span> },
            { key: 'warehouse', header: tx('Warehouse'), cell: (s) => tx(s.warehouse === 'STEEL' ? 'Steel' : 'Material') },
            { key: 'q', header: tx('Required / available / short'), align: 'end', cell: (s) => <Mono>{fmtNum(s.requiredQty)} / {fmtNum(s.availableQty)} / <b className="text-rose-600">{fmtNum(s.shortQty)}</b></Mono> },
            { key: 'replenishment', header: tx('Replenishment'), cell: (s) => s.replenishment && s.replenishment !== 'NONE' ? <span>{tx(s.replenishment.replace(/_/g, ' ').toLowerCase().replace(/^./, (c: string) => c.toUpperCase()))} <Mono>{s.replenishmentRef}</Mono></span> : '—' },
            { key: 'eta', header: tx('ETA'), cell: (s) => fmtDate(s.eta) },
            { key: 'owner', header: tx('Owner'), cell: (s) => s.owner?.name ?? '—' },
            { key: 'status', header: tx('Status'), cell: (s) => <StatusPill status={s.status} /> },
            { key: 'act', header: '', align: 'end', cell: (s) => s.status === 'RESOLVED' || !canWrite ? null : (
              <div className="flex justify-end gap-1 items-center">
                {s.status === 'OPEN' || s.status === 'CRITICAL' ? (
                  <>
                    <SelectMenu size="sm" value={plan[s.id]?.type ?? 'KANBAN'} onValueChange={(v) => setPlan((p) => ({ ...p, [s.id]: { ...(p[s.id] ?? { ref: '', eta: '' }), type: v } }))}
                      options={['KANBAN', 'PURCHASE_REQUEST', 'TRANSFER_FROM_ORDER'].map((x) => ({ value: x, label: tx(x.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())) }))} />
                    <Input className="h-8 w-24" placeholder={tx('Ref')} value={plan[s.id]?.ref ?? ''} onChange={(e) => setPlan((p) => ({ ...p, [s.id]: { ...(p[s.id] ?? { type: 'KANBAN', eta: '' }), ref: e.target.value } }))} />
                    <Input className="h-8 w-36" type="date" value={plan[s.id]?.eta ?? ''} onChange={(e) => setPlan((p) => ({ ...p, [s.id]: { ...(p[s.id] ?? { type: 'KANBAN', ref: '' }), eta: e.target.value } }))} />
                    <Button size="sm" variant="outline" onClick={() => planShort.mutate({ id: s.id, replenishment: plan[s.id]?.type ?? 'KANBAN', ref: plan[s.id]?.ref || undefined, eta: plan[s.id]?.eta || undefined })}>{tx('Plan')}</Button>
                  </>
                ) : <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => resolve.mutate(s.id)}><PlayCircle className="w-4 h-4" />{tx('Material received')}</Button>}
              </div>) },
          ]} />
        )}
      </Section>

      <SignDialog open={!!signing} onOpenChange={(v) => !v && setSigning(null)}
        title={signing === 'review' ? `${tx('Approve package')} ${o.orderNo}` : `${tx('Approve for production')} ${o.orderNo}`}
        meaning={signing === 'review' ? tx('I reviewed the production package (drawings, BOM, wire list, work instructions, ITP) and it is complete and current.')
          : signing === 'override' ? tx('Not every readiness check is met. I authorize releasing this work order to production and accept the open items.')
            : tx('Package, material and manpower are confirmed. I approve this work order for production and release it to the floor.')}
        busy={review.isPending || approve.isPending} error={signErr}
        onSign={(pin) => {
          const onError = (e: unknown) => setSignErr(apiProblem(e).message + (apiProblem(e).problems.length ? ` — ${apiProblem(e).problems.join(' · ')}` : ''));
          if (signing === 'review') review.mutate({ decision: 'APPROVE', pin }, { onError });
          else approve.mutate({ pin, override: signing === 'override' || undefined, note: signing === 'override' ? tx('Authorized override') : undefined }, { onError });
        }} />
      {holding === 'hold' && <HoldDialog order={{ id, orderNo: o.orderNo }} via="preparation" unitsOnFloor={o.status === 'IN_PROGRESS' || o.status === 'RELEASED' ? o.quantity : 0} onClose={() => setHolding(null)} />}
      {holding === 'resume' && <ResumeDialog order={{ id, orderNo: o.orderNo }} holds={holds} legacyNote={legacyHold ? o.holdReason : null} onClose={() => setHolding(null)} />}
    </div>
  );
}

export default function PreparationPage() {
  return <Suspense fallback={<Loading />}><Preparation /></Suspense>;
}

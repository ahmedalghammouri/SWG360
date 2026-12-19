'use client';

/**
 * One order, opened from the planning board: what holds it, when it is
 * expected, what may be done to it now (each button is there only when the
 * person's role and the state of the order allow the step), its release gate
 * or its units on the floor, and who changed what.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Ban, CalendarClock, CalendarRange, CheckCircle2, ExternalLink, FileStack, History, Loader2, PackageSearch, PauseCircle, PlayCircle, Rocket, RotateCcw, XCircle,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { apiProblem, fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Bar, Facts, Loading, Mono, Problems, StatusPill } from '@/components/swg/ui';
import type { ForecastOrder, TwinForecast } from '@/components/twin/types';
import { FinishLine, PromiseLine } from './forecast';
import { CancelOrderDialog, HoldDialog, HoldLine, ReopenDialog, ResumeDialog } from './order-dialogs';
import { ChangePlanDialog } from './plan-dialog';
import { PackageDialog, docKindLabel } from './package-dialog';
import { dueOf, priorityLabel, priorityTone, type HistoryEntry, type PlanOrder, fmtDay } from './types';
import { InfoTip } from '@/components/swg/info-tip';

interface GateCheck { key: string; label: string; ok: boolean; blocking: boolean; detail?: string; items?: Array<Record<string, unknown>> }

/** One reason the gate is shut, worded for the planner. */
function GateItem({ it }: { it: Record<string, any> }) {
  const { tx } = useTx();
  if ('short' in it) return (
    <span><Mono className="text-[12px]">{it.itemNo}</Mono> {it.description}: {tx('need')} {it.required}, {tx('have')} {it.available}, <b className="text-rose-600">{tx('short')} {it.short}</b>{it.poNo && <> · {it.poNo} {tx('promised')} {fmtDay(it.promisedDate)}</>}</span>
  );
  if ('docNo' in it) return <span><Mono className="text-[12px]">{it.docNo}</Mono> {tx('rev')} {it.revision} · {tx(humanize(it.status))}</span>;
  return <span>{Object.entries(it).filter(([k, v]) => v != null && typeof v !== 'object' && !/id$/i.test(k)).map(([, v]) => String(v)).join(' · ')}</span>;
}

export function PriorityChip({ value, className }: { value: number; className?: string }) {
  const { tx } = useTx();
  return <StatusPill tone={priorityTone(value)} label={`${value} · ${tx(priorityLabel(value))}`} className={className} />;
}

// ─────────────────────────────────────────────────────────── history

const ACTION_LABEL: Record<string, string> = {
  JOB_CREATE: 'Job entered', ORDER_PLAN_UPDATE: 'Plan changed', ORDER_HOLD: 'Put on hold', ORDER_RESUME: 'Resumed', ORDER_CANCEL: 'Cancelled', ORDER_REOPEN: 'Reopened',
  ORDER_PACKAGE_SAVE: 'Engineering package saved', ORDER_PACKAGE_APPROVE: 'Approved for construction', PACKAGE_REVIEW: 'Production package reviewed',
  READINESS_APPROVE: 'Approved for production', ORDER_RELEASE: 'Release to the floor asked',
};
const FIELD_LABEL: Record<string, string> = { priority: 'Priority', plannedStart: 'Planned start', plannedEnd: 'Due date', quantity: 'Quantity', tag: 'Unit tag', description: 'Description' };

function HistoryList({ orderId }: { orderId: string }) {
  const { tx, pick } = useTx();
  const q = useQuery({ queryKey: ['order-history', orderId], queryFn: () => api.get<HistoryEntry[]>(`/production/orders/${orderId}/history`) });
  if (q.isLoading) return <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>;
  const rows = q.data ?? [];
  if (!rows.length) return <p className="text-sm text-muted-foreground">{tx('No change recorded yet')}</p>;
  const show = (k: string, v: unknown) => (v == null || v === '' ? tx('none') : k === 'plannedStart' || k === 'plannedEnd' ? fmtDay(String(v)) : String(v));
  const detail = (h: HistoryEntry): React.ReactNode => {
    const a = h.after ?? {}, b = h.before ?? {};
    if (h.action === 'ORDER_PLAN_UPDATE') {
      return Object.keys(a).filter((k) => FIELD_LABEL[k]).map((k) => <span key={k} className="block">{tx(FIELD_LABEL[k])}: <bdi>{show(k, b[k])}</bdi> → <bdi className="font-medium text-foreground">{show(k, a[k])}</bdi></span>);
    }
    if (h.action === 'ORDER_PACKAGE_SAVE') {
      const bom = a.bom as { revision?: string; lines?: number; wires?: number } | null | undefined;
      return [bom ? tx('BOM rev {{rev}}: {{n}} lines, {{w}} wires', { rev: bom.revision, n: bom.lines, w: bom.wires }) : '', a.documents != null ? tx('{{n}} document(s)', { n: a.documents }) : '', a.nameplates != null ? tx('{{n}} name plate(s)', { n: a.nameplates }) : ''].filter(Boolean).join(' · ');
    }
    if (h.action === 'PACKAGE_REVIEW') return [a.decision === 'CORRECTION' ? tx('Returned for correction') : a.decision === 'APPROVE' ? tx('Approved') : '', a.comment ? String(a.comment) : ''].filter(Boolean).join(': ');
    if (h.action === 'READINESS_APPROVE') return a.override ? `${tx('Authorized override')}${a.note ? `: ${String(a.note)}` : ''}` : null;
    if (h.action === 'JOB_CREATE') return Array.isArray(a.orders) ? (a.orders as string[]).join(', ') : null;
    const text = a.reason ?? a.note;
    return text ? <bdi>{String(text)}</bdi> : null;
  };
  return (
    <ol className="space-y-2.5">
      {rows.map((h) => {
        const extra = detail(h);
        return (
          <li key={h.id} className="flex gap-2.5 text-sm">
            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0" />
            <div className="min-w-0">
              <div className="font-medium">{tx(ACTION_LABEL[h.action] ?? humanize(h.action))}</div>
              {extra && <div className="text-xs text-muted-foreground break-words">{extra}</div>}
              <div className="text-[11px] text-muted-foreground">{h.by ? pick(h.by) : tx('System')} · {fmtDate(h.at, true)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ─────────────────────────────────────────────────────────── the release gate

function ReleaseGate({ order }: { order: PlanOrder }) {
  const { tx } = useTx();
  const qc = useQueryClient();
  const gate = useQuery({ queryKey: ['gate', order.id], queryFn: () => api.get<{ checks: GateCheck[]; canRelease: boolean }>(`/production/orders/${order.id}/gate`) });
  const release = useMutation({
    mutationFn: () => api.post<{ released: boolean; panelsCreated?: number }>(`/production/orders/${order.id}/release`),
    onSuccess: () => { qc.invalidateQueries({ refetchType: 'active' }); },
  });
  return (
    <div className="space-y-3">
      {gate.isLoading ? <Loading /> : (
        <ul className="space-y-2">
          {gate.data?.checks.map((c) => (
            <li key={c.key} className={cn('rounded-lg border px-3 py-2', !c.ok && c.blocking && 'border-rose-500/30 bg-rose-500/5', !c.ok && !c.blocking && 'border-amber-500/30 bg-amber-500/5')}>
              <div className="flex items-start gap-2">
                {c.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" /> : c.blocking ? <XCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />}
                <div className="min-w-0">
                  <div className="text-sm font-medium">{tx(c.label)}</div>
                  {c.detail && <div className="text-xs text-muted-foreground"><bdi>{c.detail}</bdi></div>}
                  {!c.ok && !!c.items?.length && (
                    <ul className="mt-1 text-xs space-y-0.5">
                      {c.items.filter((it) => it.ok !== true).slice(0, 6).map((it, i) => <li key={i} className="text-[12px] text-muted-foreground"><GateItem it={it} /></li>)}
                    </ul>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {release.data && !release.data.released && <Problems title={tx('Release refused: the order is now marked release blocked')} />}
      {release.data?.released && <Problems tone="good" title={tx('Released: {{n}} panels created with serials, QR codes and travelers', { n: release.data.panelsCreated })} />}
      {release.isError && <Problems title={apiProblem(release.error).message} problems={apiProblem(release.error).problems} />}
      {order.can.release && (
        <Button className="w-full" disabled={release.isPending || !gate.data} onClick={() => release.mutate()} variant={gate.data?.canRelease ? 'default' : 'outline'}>
          {release.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
          {gate.data?.canRelease ? tx('Release to the floor') : tx('Try release (will be blocked)')}
        </Button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── the sheet

function Block({ title, icon: Icon, children, actions }: { title: string; icon?: React.ElementType; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{Icon && <Icon className="w-3.5 h-3.5" />}{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

type Doing = null | 'plan' | 'hold' | 'resume' | 'cancel' | 'reopen' | 'package';

export function OrderSheet({ order, loading, forecast, base, maxQuantity, onClose }: {
  order: PlanOrder | null | undefined; loading?: boolean; forecast?: ForecastOrder; base?: TwinForecast; maxQuantity?: number; onClose: () => void;
}) {
  const { tx, pick, isRtl } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const [doing, setDoing] = useState<Doing>(null);
  const o = order;
  const unreleased = !!o && ['PLANNED', 'RELEASE_BLOCKED'].includes(o.status);
  const due = o ? dueOf(o) : null;
  const pkg = o?.package;

  return (
    <>
      <Sheet open onOpenChange={(open) => { if (!open && !doing) onClose(); }}>
        <SheetContent side={isRtl ? 'left' : 'right'} className="w-full sm:max-w-2xl overflow-y-auto">
          {!o ? (
            <>
              <SheetHeader><SheetTitle>{tx('Work order')}</SheetTitle><SheetDescription>{loading ? tx('Loading') : tx('This order was not found in this plant')}</SheetDescription></SheetHeader>
              {loading && <Loading />}
            </>
          ) : (
            <>
              <SheetHeader className="pe-12">
                <SheetTitle className="flex flex-wrap items-center gap-2">
                  <Mono className="text-base">{o.orderNo}</Mono>
                  <StatusPill status={o.status} />
                  {o.onHold && <StatusPill tone="bad" label={tx('On hold')} />}
                  {!['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status) && <PriorityChip value={o.priority} />}
                </SheetTitle>
                <SheetDescription><bdi>{o.tag}</bdi>{o.description ? <> · <bdi>{o.description}</bdi></> : null} · {pick(o.family)} × {o.quantity}</SheetDescription>
              </SheetHeader>

              <div className="px-6 py-4 space-y-5">
                {o.cancelled && (
                  <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                    <div className="flex items-center gap-2 font-medium"><Ban className="w-4 h-4 text-muted-foreground" />{tx('Cancelled on {{date}}', { date: fmtDay(o.cancelled.at) })}{o.cancelled.by ? ` · ${pick(o.cancelled.by)}` : ''}</div>
                    <p className="mt-1"><bdi>{o.cancelled.reason}</bdi></p>
                  </div>
                )}
                {(o.holds.length > 0 || o.holdNote) && (
                  <div className="space-y-2">
                    {o.holds.map((h) => <HoldLine key={h.id} h={h} />)}
                    {o.holdNote && !o.holds.length && <HoldLine h={{ holdNo: '', type: 'CUSTOMER', reason: o.holdNote }} />}
                    {o.holds.some((h) => !h.planning) && (
                      <p className="flex items-center gap-1 text-xs">
                        <Link href="/quality" className="font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">{tx('Quality control centre')}</Link>
                        <InfoTip>{tx('A quality or safety hold is released from the quality screen, after its cause is settled.')}</InfoTip>
                      </p>
                    )}
                  </div>
                )}
                {o.unitsOnHold > 0 && <Problems tone="warn" title={tx('{{n}} unit(s) of this order are on hold on the floor', { n: o.unitsOnHold })} />}

                {/* what may be done now */}
                <div className="flex flex-wrap gap-2">
                  {o.can.plan && <Button size="sm" onClick={() => setDoing('plan')}><CalendarClock className="w-4 h-4" />{tx('Change the plan')}</Button>}
                  {o.can.resume && <Button size="sm" variant="outline" className="text-emerald-700 dark:text-emerald-400" onClick={() => setDoing('resume')}><PlayCircle className="w-4 h-4" />{tx('Resume')}</Button>}
                  {o.can.hold && <Button size="sm" variant="outline" onClick={() => setDoing('hold')}><PauseCircle className="w-4 h-4" />{tx('Put on hold')}</Button>}
                  {has('engineering:read') && o.orderType !== 'REWORK' && <Button size="sm" variant="outline" onClick={() => setDoing('package')}><FileStack className="w-4 h-4" />{tx('Engineering package')}</Button>}
                  {o.can.reopen && <Button size="sm" variant="outline" onClick={() => setDoing('reopen')}><RotateCcw className="w-4 h-4" />{tx('Reopen')}</Button>}
                  {o.can.cancel && <Button size="sm" variant="outline" className="text-rose-700 dark:text-rose-400" onClick={() => setDoing('cancel')}><Ban className="w-4 h-4" />{tx('Cancel order')}</Button>}
                  {!o.can.cancel && o.can.hold && o.units.length > 0 && has('production:release') && (
                    <InfoTip className="self-center">{tx('An order with units on the floor is not cancelled: put it on hold, and quality decides what happens to its units.')}</InfoTip>
                  )}
                </div>

                <Block title={tx('When')} icon={CalendarClock}>
                  <div className="rounded-lg border px-3 py-2.5 space-y-2">
                    <Facts cols={3} items={[
                      [tx('Planned start'), o.plannedStart ? fmtDay(o.plannedStart) : tx('As soon as it is ready')],
                      [tx('Due date'), due ? fmtDay(due) : tx('None')],
                      [o.completedAt ? tx('Completed') : tx('Released'), o.completedAt ? fmtDay(o.completedAt) : o.releasedAt ? fmtDay(o.releasedAt) : tx('Not yet')],
                    ]} />
                    {o.fatDate && o.plannedEnd && <p className="text-[11px] text-muted-foreground">{tx('A FAT is booked for {{date}}: the schedule works to that date', { date: fmtDay(o.fatDate) })} · {tx('Planned end')} {fmtDay(o.plannedEnd)}</p>}
                    {forecast ? (
                      <div className="border-t pt-2">
                        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Expected finish')}</div>
                        <FinishLine o={forecast} />
                        <PromiseLine o={forecast} className="mt-1.5" />
                      </div>
                    ) : !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status) && base ? (
                      <p className="border-t pt-2 text-xs text-muted-foreground">{tx('The forecast has no date for this order yet.')}</p>
                    ) : null}
                  </div>
                </Block>

                <Block title={tx('Order')}>
                  <Facts cols={3} items={[
                    [tx('Project'), <span key="p"><Mono>{o.project.code}</Mono> {pick(o.project)}</span>],
                    [tx('Customer'), pick(o.customer) || '—'],
                    [tx('Job / item'), o.jobNo ? <Link key="j" href={`/jobs/${encodeURIComponent(o.jobNo)}`} className="underline underline-offset-2" title={tx('Job journey')}><Mono>{o.jobNo} / {o.itemNo}</Mono></Link> : '—'],
                    [tx('PRIF'), o.prifNo ? <Mono key="f">{o.prifNo}</Mono> : '—'],
                    [tx('Routing'), <span key="r" className="inline-flex items-center gap-1.5"><Mono>{o.routing.code}</Mono><StatusPill status={o.routing.status} /></span>],
                    [tx('Source'), o.fromErp ? tx('Received from the ERP') : tx('Entered by hand')],
                  ]} />
                  {o.title && <p className="text-sm text-muted-foreground"><bdi>{o.title}</bdi></p>}
                </Block>

                {unreleased && pkg && (
                  <Block title={tx('Engineering package')} icon={FileStack}
                    actions={has('engineering:read') ? <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setDoing('package')}>{o.can.pkg ? tx('Enter or change') : tx('Open the package')}</Button> : undefined}>
                    <div className="rounded-lg border px-3 py-2.5 space-y-1.5 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{tx('Bill of materials')}</span>
                        {pkg.bom ? <><span className="text-xs text-muted-foreground">{tx('rev')} <bdi>{pkg.bom.revision}</bdi> · {tx('{{n}} lines', { n: pkg.bom.lineCount })}</span><StatusPill status={pkg.bom.status} label={pkg.bom.status === 'IN_REVIEW' ? tx('Waiting for approval') : undefined} /></> : <StatusPill tone="bad" label={tx('Not entered')} />}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{tx('Documents')}</span>
                        <span className="text-xs text-muted-foreground">{tx('{{a}} of {{b}} approved', { a: pkg.approved, b: pkg.documents })}</span>
                        {pkg.missing.map((t) => <StatusPill key={t} tone="bad" label={`${tx('Missing')}: ${tx(docKindLabel(t))}`} />)}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{tx('Production package')}</span>
                        <StatusPill tone={pkg.supervisorApproved ? 'good' : 'neutral'} label={pkg.supervisorApproved ? tx('Approved by the supervisor') : tx('Not reviewed by the supervisor yet')} />
                        <Link href={`/preparation?id=${o.id}`} className="text-xs font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">{tx('Production preparation')}</Link>
                      </div>
                    </div>
                  </Block>
                )}

                {unreleased && <Block title={tx('Release gate')} icon={Rocket}><ReleaseGate order={o} /></Block>}

                {o.units.length > 0 && (
                  <Block title={tx('Units on the floor')}>
                    <div className="flex items-center gap-2"><Bar value={o.progress} className="flex-1" /><span className="text-xs tabular-nums text-muted-foreground">{o.progress}%</span></div>
                    <div className="space-y-1.5">
                      {o.units.map((p) => (
                        <Link key={p.id} href={`/station/traveler/${p.id}`} className="flex items-center justify-between rounded-lg border px-3 py-2 hover:bg-muted/40">
                          <div><Mono className="font-semibold">{p.serialNo}</Mono><div className="text-xs text-muted-foreground"><bdi>{p.tag}</bdi></div></div>
                          <StatusPill status={p.status} />
                        </Link>
                      ))}
                    </div>
                  </Block>
                )}

                {o.copper.length > 0 && (
                  <Block title={tx('Copper work orders')}>
                    <div className="flex flex-wrap gap-2">
                      {o.copper.map((c) => <Link key={c.cwoNo} href="/copper" className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm hover:bg-muted/40"><Mono>{c.cwoNo}</Mono><StatusPill status={c.status} /></Link>)}
                    </div>
                  </Block>
                )}

                <div className="flex flex-wrap gap-2">
                  {unreleased && has('prep:read') && <Button asChild size="sm" variant="outline"><Link href={`/preparation?id=${o.id}`}><PackageSearch className="w-4 h-4" />{tx('Open in preparation')}</Link></Button>}
                  {!['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status) && <Button asChild size="sm" variant="outline"><Link href="/schedule"><CalendarRange className="w-4 h-4" />{tx('Open the schedule')}</Link></Button>}
                  <Button asChild size="sm" variant="ghost"><Link href={`/data/production-orders/${o.id}`}><ExternalLink className="w-4 h-4" />{tx('Full record')}</Link></Button>
                </div>

                <Block title={tx('Who changed what')} icon={History}><HistoryList orderId={o.id} /></Block>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {o && doing === 'plan' && <ChangePlanDialog order={o} base={base} maxQuantity={maxQuantity} onClose={() => setDoing(null)} />}
      {o && doing === 'hold' && <HoldDialog order={o} unitsOnFloor={o.units.length} onClose={() => setDoing(null)} />}
      {o && doing === 'resume' && <ResumeDialog order={o} holds={o.holds} legacyNote={o.holdNote} onClose={() => setDoing(null)} />}
      {o && doing === 'cancel' && <CancelOrderDialog order={o} onClose={() => setDoing(null)} />}
      {o && doing === 'reopen' && <ReopenDialog order={o} onClose={() => setDoing(null)} />}
      {o && doing === 'package' && <PackageDialog orderId={o.id} onClose={() => setDoing(null)} />}
    </>
  );
}

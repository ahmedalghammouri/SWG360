'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardCheck, Play, CheckCheck, ShieldCheck, ScanLine, FileText, PauseOctagon, Lock, CircleDot, CheckCircle2, XCircle, Loader2, BookOpen, GitBranch,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useBreadcrumbStore } from '@/store/breadcrumb-store';
import { apiProblem, fmtAgo, fmtDate, humanize, rowsOf, useTx, type ApiProblem } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Bar, Empty, Facts, Loading, Mono, Page, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { useStationChoice } from '@/lib/station';

/* eslint-disable @typescript-eslint/no-explicit-any */
import { Precheck } from '@/components/swg/precheck';
import { UnitRecords } from '@/components/swg/unit-records';
import { StepGuide, UnitEvidence } from '@/components/swg/step-guide';
import { CheckpointRow, PauseMenu, ScanPanel, TorquePanel, WiringPanel } from '@/components/swg/step-work';

type Any = Record<string, any>;

export default function TravelerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const search = useSearchParams();
  const { stationId } = useStationChoice();
  const can = useAuthStore((s) => s.hasPermission);
  const setLabel = useBreadcrumbStore((s) => s.setLabel);

  const t = useQuery({ queryKey: ['traveler', id], queryFn: () => api.get<Any>(`/production/traveler/${id}`), refetchInterval: 20_000 });
  const tools = useQuery({ queryKey: ['tools'], queryFn: () => api.get('/data/tools', { params: { pageSize: 100, sort: 'assetNo:asc' } }).then((d) => rowsOf<Any>(d)) });
  const reasons = useQuery({ queryKey: ['reasons-all'], queryFn: () => api.get('/data/reason-codes', { params: { pageSize: 100 } }).then((d) => rowsOf<Any>(d)) });

  const ops: Any[] = t.data?.operations ?? [];
  const [opId, setOpId] = useState<string | null>(search.get('op'));
  const op = ops.find((o) => o.id === opId) ?? ops.find((o) => ['IN_PROGRESS', 'PAUSED'].includes(o.status)) ?? ops.find((o) => o.status === 'READY') ?? ops[0];
  useEffect(() => { if (t.data?.panel) setLabel(id, t.data.panel.serialNo); }, [t.data, id, setLabel]);

  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const [flash, setFlash] = useState<{ tone: 'good' | 'bad' | 'warn'; title: string; detail?: string } | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['traveler', id] }); qc.invalidateQueries({ queryKey: ['queue'] }); };
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: Any }) => api.post<Any>(path, body ?? {}),
    onMutate: () => { setProblem(null); },
    onSuccess: () => refresh(),
    onError: (e) => setProblem(apiProblem(e)),
  });
  const run = (path: string, body?: Any, ok?: string) => act.mutate({ path, body }, { onSuccess: () => ok && setFlash({ tone: 'good', title: ok }) });

  const [sign, setSign] = useState<null | { title: string; meaning: string; path: string; body?: Any }>(null);
  const [signErr, setSignErr] = useState<string | null>(null);

  if (t.isLoading) return <Page><Loading /></Page>;
  if (t.isError || !t.data) return <Page><Problems title={apiProblem(t.error).message} /></Page>;

  const p = t.data.panel;
  const po = p.productionOrder;
  const project = po.salesOrderLine.salesOrder.project;
  const done = ops.filter((o) => o.status === 'COMPLETED').length;
  const held = p.holds?.length > 0;
  const mine = op && ['IN_PROGRESS', 'PAUSED'].includes(op.status);
  const stage = op?.stage?.code as string | undefined;

  return (
    <Page className="max-w-[1800px]">
      {/* Panel header */}
      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 px-5 py-4 bg-gradient-to-r from-brand-700/10 via-transparent to-transparent">
          <div className="w-12 h-12 rounded-xl bg-brand-700 text-white flex items-center justify-center"><ClipboardCheck className="w-6 h-6" /></div>
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('E-traveler')}</div>
            <div className="flex items-center gap-2 flex-wrap"><Mono className="text-2xl font-bold">{p.serialNo}</Mono><span className="text-lg text-muted-foreground">{p.tag}</span><StatusPill status={p.status} /></div>
          </div>
          <div className="flex-1 min-w-[260px]"><Bar value={ops.length ? (done / ops.length) * 100 : 0} tone={held ? 'bad' : 'progress'} /><div className="text-xs text-muted-foreground mt-1">{done}/{ops.length} {tx('operations complete')}</div></div>
          <div className="flex gap-2">
            <Link href={`/trace?panel=${p.id}`}><Button variant="outline" size="sm"><GitBranch className="w-4 h-4" />{tx('Trace')}</Button></Link>
            <Link href={`/databook/${p.id}`}><Button variant="outline" size="sm"><BookOpen className="w-4 h-4" />{tx('Data book')}</Button></Link>
          </div>
        </div>
        <div className="px-5 py-3 border-t">
          <Facts cols={6} items={[
            [tx('Order'), <Mono key="o">{po.orderNo}</Mono>],
            [tx('Project'), <span key="p"><Mono>{project.code}</Mono> <bdi>{pick(project)}</bdi></span>],
            [tx('Customer'), project.customer?.name],
            [tx('Rating'), `${p.ratedCurrentA ?? '—'} A · ${p.shortCircuitKa ?? '—'} kA · ${p.ipRating ?? ''}`],
            [tx('Form'), p.formOfSeparation ?? '—'],
            [tx('Location'), p.currentStation?.code ?? p.currentArea?.code ?? '—'],
          ]} />
        </div>
        {(held || p.ncrs?.length > 0) && (
          <div className="px-5 py-2.5 border-t bg-rose-500/5 text-sm text-rose-700 dark:text-rose-300 flex flex-wrap gap-x-6 gap-y-1">
            {p.holds.map((h: Any) => <span key={h.id} className="flex items-center gap-1.5"><PauseOctagon className="w-4 h-4" /><Mono>{h.holdNo}</Mono> {h.reason}</span>)}
            {p.ncrs.map((n: Any) => <Link key={n.id} href={`/quality/ncr/${n.id}`} className="flex items-center gap-1.5 hover:underline"><XCircle className="w-4 h-4" /><Mono>{n.ncrNo}</Mono> {n.title}</Link>)}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[300px_1fr_320px] gap-4 items-start">
        {/* Operations */}
        <Section title={tx('Operations')} bodyClassName="p-2">
          <ol className="space-y-1">
            {ops.map((o) => {
              const icon = o.status === 'COMPLETED' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : o.status === 'IN_PROGRESS' ? <Loader2 className="w-4 h-4 text-brand-600 animate-spin" /> : o.status === 'WAITING' ? <Lock className="w-4 h-4 text-muted-foreground/60" /> : <CircleDot className={cn('w-4 h-4', o.status === 'READY' ? 'text-sky-600' : 'text-amber-600')} />;
              return (
                <li key={o.id}>
                  <button onClick={() => { setOpId(o.id); setProblem(null); setFlash(null); }} className={cn('w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-start hover:bg-muted/50', op?.id === o.id && 'bg-brand-500/10 ring-1 ring-brand-500/30')}>
                    <span className="mt-0.5">{icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5"><span className="font-mono text-xs text-muted-foreground">{o.opNo}</span><span className="text-sm font-medium truncate">{pick(o)}</span></span>
                      <span className="flex items-center gap-1.5 mt-0.5">
                        <span className="w-2 h-2 rounded-full" style={{ background: o.stage.color ?? '#1f8a5c' }} /><span className="text-[11px] text-muted-foreground">{pick(o.stage)}</span>
                        {o.isHoldPoint && <span className="text-[10px] font-semibold text-amber-700 bg-amber-500/10 rounded px-1">{tx('HOLD POINT')}</span>}
                        {o.routingOperation.requiresPermit && <span className="text-[10px] font-semibold text-rose-700 bg-rose-500/10 rounded px-1">{tx('PERMIT')}</span>}
                        {o.routingOperation.isCritical && <span className="text-[10px] font-semibold text-violet-700 bg-violet-500/10 rounded px-1">{tx('CRITICAL')}</span>}
                        {o.routingOperation.selfInspection && <span className="text-[10px] font-semibold text-teal-700 bg-teal-500/10 rounded px-1">{tx('SELF-INSPECTION')}</span>}
                        {o.clientStep && <span className="text-[10px] font-mono text-muted-foreground">{o.clientStep}</span>}
                        {o.approvalStatus === 'PENDING' && <span className="text-[10px] font-semibold text-sky-700 bg-sky-500/10 rounded px-1">{tx('APPROVAL')}</span>}
                      </span>
                      {o.performedBy && <span className="block text-[11px] text-muted-foreground mt-0.5">{o.performedBy.name}{o.verifiedBy ? ` · ✓ ${o.verifiedBy.name}` : ''}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </Section>

        {/* Operation workspace */}
        {op ? (
          <div className="space-y-4">
            <Section
              title={<span className="flex items-center gap-2"><span className="font-mono text-muted-foreground">{op.opNo}</span>{pick(op)}<StatusPill status={op.status} /></span>}
              subtitle={[pick(op.stage), op.routingOperation.skill ? `${tx('Skill')}: ${pick(op.routingOperation.skill)} ≥ ${op.routingOperation.minSkillLevel}` : null, op.stdMinutes ? `${tx('Std')} ${op.stdMinutes} ${tx('min')}` : null].filter(Boolean).join(' · ')}
              actions={
                <div className="flex flex-wrap gap-2">
                  {['READY', 'PAUSED'].includes(op.status) && can('production:execute') && (
                    <Button size="sm" onClick={() => run(`/production/operations/${op.id}/start`, stationId ? { stationId } : {}, tx('Operation started'))} disabled={act.isPending}><Play className="w-4 h-4" />{tx('Start')}</Button>
                  )}
                  {op.status === 'IN_PROGRESS' && can('production:execute') && (
                    <>
                      <PauseMenu reasons={(reasons.data ?? []).filter((r) => r.kind === 'WAITING' || r.kind === 'PAUSE')} onPause={(reasonCodeId, note) => run(`/production/operations/${op.id}/pause`, { reasonCodeId, note }, tx('Paused; waiting time is recorded'))} />
                      <Button size="sm" onClick={() => run(`/production/operations/${op.id}/complete`, {}, tx('Operation complete'))} disabled={act.isPending}><CheckCheck className="w-4 h-4" />{tx('Complete')}</Button>
                    </>
                  )}
                  {op.isHoldPoint && !op.verifiedById && op.status === 'IN_PROGRESS' && can('quality:write') && (
                    <Button size="sm" variant="outline" className="border-amber-500/50" onClick={() => setSign({ title: tx('Release hold point'), meaning: tx('I verified this operation and release the hold point.'), path: `/production/operations/${op.id}/verify` })}><ShieldCheck className="w-4 h-4" />{tx('QC verify')}</Button>
                  )}
                </div>
              }
            >
              {problem && <div className="mb-3"><Problems title={problem.message} problems={problem.problems} /></div>}
              {flash && !problem && <div className="mb-3"><Problems tone={flash.tone} title={flash.title} problems={flash.detail ? [flash.detail] : undefined} /></div>}
              {op.panelOperationDependenciesAsOperation?.length > 0 && op.status === 'WAITING' && (
                <div className="text-sm text-muted-foreground mb-3">{tx('Waiting for operations')}: {op.panelOperationDependenciesAsOperation.map((d: Any) => d.predecessor.opNo).join(', ')}</div>
              )}
              <Facts cols={4} items={[
                [tx('Started'), op.startedAt ? fmtDate(op.startedAt, true) : '—'],
                [tx('Completed'), op.completedAt ? fmtDate(op.completedAt, true) : '—'],
                [tx('Station'), op.station?.code ?? '—'],
                [tx('Labour'), op.operationLabours?.length ? op.operationLabours.map((l: Any) => `${l.employee.name}${l.minutes ? ` ${l.minutes}m` : ''}`).join(', ') : '—'],
                ...(op.clientStep ? [[tx('Client step'), <Mono key="cs">{op.clientStep}</Mono>] as [string, React.ReactNode]] : []),
                ...(op.department ? [[tx('Department'), tx(humanize(op.department))] as [string, React.ReactNode]] : []),
                ...(op.approvalStatus && op.approvalStatus !== 'NOT_REQUIRED' ? [[tx('Stage approval'), <StatusPill key="ap" status={op.approvalStatus} />] as [string, React.ReactNode]] : []),
              ]} />
              {op.routingOperation.selfInspection && op.status !== 'COMPLETED' && (
                <div className="mt-3 text-xs rounded-md bg-teal-500/10 text-teal-800 dark:text-teal-300 px-3 py-2">{tx('Self-inspection step: the operator who did the work answers the self-inspection checklist below before completing.')}</div>
              )}
            </Section>

            {['READY', 'PAUSED', 'IN_PROGRESS'].includes(op.status) && can('production:execute') && <Precheck target={{ panelId: id, operationId: op.id }} compact />}

            <StepGuide opId={op.id} onChange={refresh} />

            {/* Scan-to-verify */}
            {op.bomLines.length > 0 && (
              <ScanPanel op={op} enabled={op.status === 'IN_PROGRESS'} onDone={refresh} />
            )}

            {/* Torque */}
            {(stage === 'BUSBAR' || op.torque.length > 0) && (
              <TorquePanel op={op} tools={tools.data ?? []} enabled={op.status === 'IN_PROGRESS'} onDone={refresh} />
            )}

            {/* Wiring */}
            {stage === 'WIRING' && <WiringPanel op={op} enabled={op.status === 'IN_PROGRESS'} />}

            {/* Checkpoints */}
            {op.requiredCheckpoints.length > 0 && (
              <Section title={tx('Checkpoints')} icon={ClipboardCheck} info={tx('Mandatory checks of this operation (ITP)')}>
                <div className="space-y-2">
                  {op.requiredCheckpoints.map((cp: Any) => (
                    <CheckpointRow key={cp.id} cp={cp} opId={op.id} enabled={!!mine} tools={tools.data ?? []} onDone={refresh}
                      onVerify={(resultId) => setSign({ title: tx('Second-person verification'), meaning: `${pick(cp)}: ${tx('I witnessed this result.')}`, path: `/production/checkpoint-results/${resultId}/verify` })} />
                  ))}
                </div>
              </Section>
            )}
          </div>
        ) : <Section><Empty>{tx('No operations')}</Empty></Section>}

        {/* Right rail */}
        <div className="space-y-4">
          <UnitRecords panelId={id} operationId={op?.id} />
          <Section title={tx('Drawings for construction')} icon={FileText}>
            {t.data.documents.length ? (
              <ul className="space-y-1.5">
                {t.data.documents.map((d: Any) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0"><Mono>{d.document.docNo}</Mono> <span className="text-muted-foreground">{tx(humanize(d.document.type))}</span><div className="text-xs text-muted-foreground truncate">{tx(d.document.title)}</div></span>
                    <span className="text-xs font-mono shrink-0">rev {d.revision}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>{tx('No AFC drawings')}</Empty>}
          </Section>
          <Section title={tx('Scan log')} icon={ScanLine}>
            {t.data.scans.length ? (
              <ul className="space-y-1.5 max-h-[420px] overflow-auto -me-2 pe-2">
                {t.data.scans.map((s: Any) => (
                  <li key={s.id} className={cn('rounded-md border px-2 py-1.5 text-xs', s.result === 'REJECTED' ? 'border-rose-500/30 bg-rose-500/5' : 'border-emerald-500/20')}>
                    <div className="flex justify-between gap-2"><Mono className="text-xs">{s.scannedCode.replace(/^SWG360:(IU|L):/, '')}</Mono><span className="text-muted-foreground">{fmtAgo(s.createdAt)}</span></div>
                    <div className={s.result === 'REJECTED' ? 'text-rose-700 dark:text-rose-300' : 'text-muted-foreground'}>{s.rejectReason ? `${tx(s.rejectReason.replace(/_/g, ' ').toLowerCase())}: ` : ''}{s.message}</div>
                  </li>
                ))}
              </ul>
            ) : <Empty>{tx('No scans yet')}</Empty>}
          </Section>
        </div>
      </div>

      {/* Every step that asks for photos: how it should look beside what was done */}
      <UnitEvidence panelId={id} />

      <SignDialog
        open={!!sign}
        onOpenChange={(o) => { if (!o) { setSign(null); setSignErr(null); } }}
        title={sign?.title ?? ''}
        meaning={sign?.meaning ?? ''}
        busy={act.isPending}
        error={signErr}
        onSign={(pin) => {
          if (!sign) return;
          setSignErr(null);
          act.mutate({ path: sign.path, body: { ...(sign.body ?? {}), pin } }, {
            onSuccess: () => { setSign(null); setFlash({ tone: 'good', title: tx('Signed') }); },
            onError: (e) => setSignErr(apiProblem(e).message),
          });
        }}
      />
    </Page>
  );
}

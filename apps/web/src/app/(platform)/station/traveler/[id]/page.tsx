'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardCheck, Play, Pause, CheckCheck, ShieldCheck, ScanLine, Wrench, Cable, FileText, PauseOctagon, Lock, CircleDot, CheckCircle2, XCircle, Loader2, BookOpen, GitBranch,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useBreadcrumbStore } from '@/store/breadcrumb-store';
import { apiProblem, fmtAgo, fmtDate, humanize, rowsOf, useTx, type ApiProblem } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Bar, Empty, Facts, Loading, Mono, Page, Problems, ScanBox, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { useStationChoice } from '@/lib/station';

/* eslint-disable @typescript-eslint/no-explicit-any */
import { Precheck } from '@/components/swg/precheck';
import { UnitRecords } from '@/components/swg/unit-records';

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
            [tx('Project'), <span key="p"><Mono>{project.code}</Mono> {project.name}</span>],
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
              <Section title={tx('Checkpoints')} icon={ClipboardCheck} subtitle={tx('Mandatory checks of this operation (ITP)')}>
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

// ─────────────────────────────────────────────────────────── pause

function PauseMenu({ reasons, onPause }: { reasons: Any[]; onPause: (reasonCodeId: string, note?: string) => void }) {
  const { tx, pick } = useTx();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}><Pause className="w-4 h-4" />{tx('Pause')}</Button>
      {open && (
        <div className="absolute end-0 z-20 mt-1 w-64 rounded-lg border bg-popover p-1 shadow-lg">
          {reasons.map((r) => (
            <button key={r.id} className="w-full text-start rounded px-2 py-1.5 text-sm hover:bg-muted" onClick={() => { setOpen(false); onPause(r.id, pick(r)); }}>
              <Mono className="text-xs text-muted-foreground">{r.code}</Mono> {pick(r)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── scan-to-verify

function ScanPanel({ op, enabled, onDone }: { op: Any; enabled: boolean; onDone: () => void }) {
  const { tx } = useTx();
  const lines: Any[] = op.bomLines;
  const open = lines.filter((l) => l.mustScan && !l.done);
  const [lineId, setLineId] = useState<string | null>(null);
  const picked = lines.find((l) => l.id === lineId) ?? open[0];
  const [last, setLast] = useState<Any | null>(null);
  const scan = useMutation({
    mutationFn: (code: string) => api.post<Any>(`/production/operations/${op.id}/scan`, { code, designBomLineId: picked?.id }),
    onSuccess: (r) => { setLast(r); onDone(); if (r.result === 'ACCEPTED') setLineId(null); },
    onError: (e) => setLast({ result: 'REJECTED', message: apiProblem(e).message }),
  });
  const mustScan = lines.filter((l) => l.mustScan);
  const doneCount = mustScan.filter((l) => l.done).length;

  return (
    <Section title={tx('Scan-to-verify')} icon={ScanLine} subtitle={`${doneCount}/${mustScan.length} ${tx('positions fitted')}`}>
      {enabled && open.length > 0 && (
        <div className="mb-3 space-y-2">
          <div className="text-sm">{tx('Position')}: <b className="font-mono">{picked?.position ?? `${tx('line')} ${picked?.lineNo}`}</b> — {picked?.item.itemNo} {picked?.item.description}</div>
          <ScanBox onScan={(c) => scan.mutate(c)} busy={scan.isPending} placeholder={tx('Scan the part label (serial or lot)')} />
        </div>
      )}
      {last && (
        <div className={cn('mb-3 rounded-lg border-2 px-4 py-3', last.result === 'ACCEPTED' ? 'border-emerald-500 bg-emerald-500/10' : 'border-rose-500 bg-rose-500/10')}>
          <div className={cn('flex items-center gap-2 text-lg font-bold', last.result === 'ACCEPTED' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300')}>
            {last.result === 'ACCEPTED' ? <CheckCircle2 className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
            {last.result === 'ACCEPTED' ? tx('Accepted') : `${tx('Blocked')}${last.reason ? ` · ${tx(last.reason.replace(/_/g, ' ').toLowerCase())}` : ''}`}
          </div>
          <div className="text-sm mt-1">{last.message}</div>
        </div>
      )}
      <div className="overflow-x-auto -mx-4">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground"><th className="px-4 py-1.5 text-start">{tx('Pos.')}</th><th className="px-2 py-1.5 text-start">{tx('Item')}</th><th className="px-2 py-1.5 text-end">{tx('Qty')}</th><th className="px-2 py-1.5 text-start">{tx('Fitted')}</th><th className="px-4 py-1.5" /></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} onClick={() => l.mustScan && !l.done && setLineId(l.id)} className={cn('border-b last:border-0', l.mustScan && !l.done && 'cursor-pointer hover:bg-muted/50', picked?.id === l.id && enabled && 'bg-brand-500/10')}>
                <td className="px-4 py-1.5 font-mono">{l.position ?? '—'}</td>
                <td className="px-2 py-1.5"><Mono>{l.item.itemNo}</Mono> <span className="text-muted-foreground text-xs">{l.item.description}</span></td>
                <td className="px-2 py-1.5 text-end font-mono">{Number(l.quantity)}</td>
                <td className="px-2 py-1.5 font-mono text-xs">{l.installed.map((i: Any) => i.inventoryUnit?.serialNo ?? i.inventoryUnit?.lotNo).join(', ') || '—'}</td>
                <td className="px-4 py-1.5 text-end">{l.mustScan ? (l.done ? <CheckCircle2 className="w-4 h-4 text-emerald-600 inline" /> : <span className="text-[11px] text-amber-700">{tx('scan')}</span>) : <span className="text-[11px] text-muted-foreground">{tx('bulk')}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── torque

function TorquePanel({ op, tools, enabled, onDone }: { op: Any; tools: Any[]; enabled: boolean; onDone: () => void }) {
  const { tx } = useTx();
  const torqueTools = tools.filter((x) => ['TORQUE_WRENCH', 'SMART_TORQUE_TOOL'].includes(x.type));
  const [f, setF] = useState({ jointRef: '', targetNm: '70', actualNm: '', toolId: '' });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!f.toolId && torqueTools.length) setF((x) => ({ ...x, toolId: torqueTools.find((t) => t.calibrationStatus === 'VALID')?.id ?? torqueTools[0].id })); }, [torqueTools, f.toolId]);
  const m = useMutation({
    mutationFn: () => api.post<Any>(`/production/operations/${op.id}/torque`, { jointRef: f.jointRef, targetNm: Number(f.targetNm), actualNm: Number(f.actualNm), toolId: f.toolId || undefined }),
    onSuccess: () => { setErr(null); setF((x) => ({ ...x, actualNm: '' })); onDone(); },
    onError: (e) => setErr(apiProblem(e).message),
  });
  const latest = new Map<string, Any>();
  for (const r of op.torque) latest.set(r.jointRef, r);
  return (
    <Section title={tx('Torque')} icon={Wrench} subtitle={tx('Calibrated tools only; the latest attempt per joint decides (±10%)')}>
      {enabled && (
        <form className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <Input placeholder={tx('Joint, e.g. L1-J1')} value={f.jointRef} onChange={(e) => setF({ ...f, jointRef: e.target.value })} className="font-mono" />
          <Input placeholder={tx('Target Nm')} value={f.targetNm} onChange={(e) => setF({ ...f, targetNm: e.target.value })} inputMode="decimal" />
          <Input placeholder={tx('Actual Nm')} value={f.actualNm} onChange={(e) => setF({ ...f, actualNm: e.target.value })} inputMode="decimal" />
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={f.toolId} onChange={(e) => setF({ ...f, toolId: e.target.value })}>
            {torqueTools.map((x) => <option key={x.id} value={x.id}>{x.assetNo} · {x.calibrationStatus}</option>)}
          </select>
          <Button type="submit" disabled={!f.jointRef || !f.actualNm || m.isPending}>{tx('Record')}</Button>
        </form>
      )}
      {err && <div className="mb-3"><Problems title={err} /></div>}
      {op.torque.length ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {[...latest.values()].map((r) => (
            <div key={r.id} className={cn('rounded-lg border px-3 py-2', r.result === 'PASS' ? 'border-emerald-500/30' : 'border-rose-500/50 bg-rose-500/5')}>
              <div className="flex justify-between"><Mono className="font-semibold">{r.jointRef}</Mono><StatusPill status={r.result} /></div>
              <div className="font-mono text-lg">{Number(r.actualNm).toFixed(1)} <span className="text-xs text-muted-foreground">/ {r.targetNm} Nm</span></div>
              <div className="text-[11px] text-muted-foreground">{tx('attempt')} {r.attempt} · {r.tool?.assetNo ?? r.source}</div>
            </div>
          ))}
        </div>
      ) : <Empty>{tx('No torque recorded')}</Empty>}
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── wiring

function WiringPanel({ op, enabled }: { op: Any; enabled: boolean }) {
  const { tx } = useTx();
  const [wire, setWire] = useState('');
  const [log, setLog] = useState<Any[]>([]);
  const m = useMutation({
    mutationFn: (body: Any) => api.post<Any>(`/production/operations/${op.id}/wiring`, body),
    onSuccess: (r) => { setLog((l) => [r, ...l].slice(0, 12)); setWire(''); },
  });
  if (!enabled) return null;
  return (
    <Section title={tx('Point-to-point wiring check')} icon={Cable}>
      <div className="flex flex-wrap gap-2">
        <Input placeholder={tx('Wire number')} value={wire} onChange={(e) => setWire(e.target.value)} className="w-48 font-mono" />
        <Button variant="outline" disabled={!wire || m.isPending} onClick={() => m.mutate({ wireNo: wire, result: 'PASS', markerOk: true })}><CheckCircle2 className="w-4 h-4 text-emerald-600" />{tx('Pass')}</Button>
        <Button variant="outline" disabled={!wire || m.isPending} onClick={() => m.mutate({ wireNo: wire, result: 'PASS', markerOk: false })}>{tx('Pass, marker missing')}</Button>
        <Button variant="outline" disabled={!wire || m.isPending} onClick={() => m.mutate({ wireNo: wire, result: 'FAIL', markerOk: true })}><XCircle className="w-4 h-4 text-rose-600" />{tx('Fail')}</Button>
      </div>
      {log.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{log.map((r) => <StatusPill key={r.id} status={r.result} label={`${r.wireNo}${r.markerOk ? '' : ' ⚑'}`} />)}</div>}
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── checkpoints

function CheckpointRow({ cp, opId, enabled, tools, onDone, onVerify }: { cp: Any; opId: string; enabled: boolean; tools: Any[]; onDone: () => void; onVerify: (resultId: string) => void }) {
  const { tx, pick } = useTx();
  const r = cp.result;
  const measured = cp.type === 'MEASUREMENT' || cp.type === 'TORQUE';
  const [val, setVal] = useState('');
  const [toolId, setToolId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (body: Any) => api.post(`/production/operations/${opId}/checkpoint`, { checkpointId: cp.id, toolId: toolId || undefined, ...body }),
    onSuccess: () => { setErr(null); setVal(''); onDone(); },
    onError: (e) => setErr(apiProblem(e).message),
  });
  const limits = [cp.lowerLimit != null ? `≥ ${cp.lowerLimit}` : null, cp.upperLimit != null ? `≤ ${cp.upperLimit}` : null].filter(Boolean).join(' ');
  const needsVerify = cp.requiresSecondPerson && r && r.result === 'PASS' && !r.verifiedById;
  const instruments = useMemo(() => tools.filter((x) => x.calibrationStatus !== 'OVERDUE'), [tools]);
  return (
    <div className={cn('rounded-lg border px-3 py-2.5', r?.result === 'PASS' && 'border-emerald-500/30', r?.result === 'FAIL' && 'border-rose-500/40 bg-rose-500/5')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]">
          <div className="text-sm font-medium flex items-center gap-2">{pick(cp)}{cp.requiresSecondPerson && <span className="text-[10px] font-semibold text-amber-700 bg-amber-500/10 rounded px-1">{tx('2nd person')}</span>}</div>
          <div className="text-xs text-muted-foreground"><Mono className="text-xs">{cp.code}</Mono> · {tx(humanize(cp.type))}{limits && ` · ${limits} ${cp.unit ?? ''}`}{cp.clause ? ` · ${cp.clause}` : ''}</div>
        </div>
        {r && (
          <div className="text-end">
            <StatusPill status={r.result} label={`${tx(r.result === 'PASS' ? 'Pass' : r.result === 'FAIL' ? 'Fail' : r.result)}${r.valueNum != null ? ` · ${r.valueNum} ${cp.unit ?? ''}` : ''}`} />
            <div className="text-[11px] text-muted-foreground mt-0.5">{r.performedBy?.name}{r.verifiedById ? ` · ✓ ${tx('verified')}` : ''}</div>
          </div>
        )}
        {enabled && (
          <div className="flex items-center gap-2">
            {measured ? (
              <>
                <Input value={val} onChange={(e) => setVal(e.target.value)} placeholder={cp.unit ?? tx('value')} className="w-24 font-mono" inputMode="decimal" />
                <select className="h-9 rounded-md border bg-background px-2 text-xs w-28" value={toolId} onChange={(e) => setToolId(e.target.value)}>
                  <option value="">{tx('Instrument')}</option>
                  {instruments.map((x) => <option key={x.id} value={x.id}>{x.assetNo}</option>)}
                </select>
                <Button size="sm" disabled={!val || m.isPending} onClick={() => m.mutate({ valueNum: Number(val) })}>{tx('Record')}</Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate({ result: 'PASS' })}><CheckCircle2 className="w-4 h-4 text-emerald-600" />{tx('Pass')}</Button>
                <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate({ result: 'FAIL' })}><XCircle className="w-4 h-4 text-rose-600" />{tx('Fail')}</Button>
              </>
            )}
          </div>
        )}
        {needsVerify && <Button size="sm" variant="outline" className="border-amber-500/50" onClick={() => onVerify(r.id)}><ShieldCheck className="w-4 h-4" />{tx('Verify')}</Button>}
      </div>
      {err && <div className="mt-2 text-sm text-rose-600">{err}</div>}
    </div>
  );
}

'use client';

/**
 * The step screen of the operator tablet: one unit, one step at a time, inside
 * the tablet's own frame. Big Start, Pause and Complete; before Complete, the
 * list of what is still left, in the words the server would refuse with; the
 * work of the step (scan, torque, wiring, checks) with touch-sized controls;
 * a call for help that carries the unit and the step; the guide of the step
 * (what to do with its drawings and pictures, and the photos it asks for, each
 * beside how it should look); drawings and records below. Supervisors keep the full e-traveler on the desktop.
 *
 * Without network the step goes on: Start, Pause, Complete, scans, torque and
 * checks are kept on the tablet and shown as they will be (lib/offline/queue.ts
 * overlaySteps), then sent in order when the network returns.
 */
import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCheck, CheckCircle2, ChevronDown, CircleDot, CloudOff, ClipboardCheck, FileText, ListChecks, Loader2, Lock, Megaphone, Pause, PauseOctagon, Play, ShieldCheck, X, XCircle,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useStationChoice } from '@/lib/station';
import { apiProblem, fmtDate, humanize, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Bar, Mono, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { Precheck } from '@/components/swg/precheck';
import { UnitRecords } from '@/components/swg/unit-records';
import { CheckpointRow, ScanPanel, TorquePanel, WiringPanel } from '@/components/swg/step-work';
import { AndonButtons } from '@/components/swg/andon';
import { StepGuide } from '@/components/swg/step-guide';
import { sendAction, useOutbox } from '@/lib/offline/outbox';
import { overlaySteps } from '@/lib/offline/queue';
import { useOnline } from '@/lib/offline/use-send';
import { InfoTip } from '@/components/swg/info-tip';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;
interface Left { operationId: string; status: string; canComplete: boolean; message: string; problems: string[] }

/** Every control inside the step's work panels gets a finger-sized target. */
const TOUCH = '[&_button]:min-h-11 [&_button]:px-4 [&_button]:text-sm [&_input]:h-11 [&_input]:text-base [&_select]:h-11 [&_select]:text-sm';

export default function TabletUnitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const search = useSearchParams();
  const can = useAuthStore((s) => s.hasPermission);
  const { stationId } = useStationChoice();

  const t = useQuery({ queryKey: ['traveler', id], queryFn: () => api.get<Any>(`/production/traveler/${id}`), refetchInterval: 20_000 });
  const tools = useQuery({ queryKey: ['tools'], queryFn: () => api.get('/data/tools', { params: { pageSize: 100, sort: 'assetNo:asc' } }).then((d) => rowsOf<Any>(d)) });
  const reasons = useQuery({ queryKey: ['reasons-all'], queryFn: () => api.get('/data/reason-codes', { params: { pageSize: 100 } }).then((d) => rowsOf<Any>(d)) });

  // The steps as they will be once what is kept on the tablet is sent.
  const online = useOnline();
  const kept = useOutbox((s) => s.items);
  const ops: Any[] = useMemo(() => overlaySteps(t.data?.operations ?? [], kept.filter((a) => a.panelId === id)), [t.data, kept, id]);
  const [opId, setOpId] = useState<string | null>(search.get('op'));
  const op = ops.find((o) => o.id === opId) ?? ops.find((o) => ['IN_PROGRESS', 'PAUSED'].includes(o.status)) ?? ops.find((o) => o.status === 'READY') ?? ops.find((o) => o.status !== 'COMPLETED') ?? ops[0];
  const open = !!op && ['IN_PROGRESS', 'PAUSED'].includes(op.status);
  // Without network, or while this step's actions wait to be sent, the server checks what is left when they arrive.
  const keptHere = !online || !!op?.queued;
  const left = useQuery({
    queryKey: ['step-left', op?.id, op?.status],
    queryFn: () => api.get<Left>(`/production/operations/${op!.id}/left`),
    enabled: open && !keptHere,
  });

  // The pre-check of the shift (drawings, tools, safety) folds away once it is done.
  const pcTarget = op ? { panelId: id, operationId: op.id } : null;
  const pc = useQuery({ queryKey: ['precheck', JSON.stringify(pcTarget)], queryFn: () => api.get<Any>('/floor/precheck', { params: pcTarget }), enabled: !!pcTarget && ['READY', 'PAUSED', 'IN_PROGRESS'].includes(op?.status) });
  const [showPrecheck, setShowPrecheck] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['traveler', id] }); qc.invalidateQueries({ queryKey: ['step-left'] }); qc.invalidateQueries({ queryKey: ['hub-me'] }); };
  const [pauseOpen, setPauseOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [sign, setSign] = useState<null | { title: string; meaning: string; path: string }>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  useEffect(() => { setStepsOpen(false); }, [op?.id]);

  const keptSaid = tx('No network: kept on the tablet and sent when the network returns. Your time counts from when you tapped.');
  const step = (kind: 'start' | 'pause' | 'complete', body?: Record<string, unknown>) =>
    sendAction({ kind, path: `/production/operations/${op!.id}/${kind}`, body, panelId: id, operationId: op!.id, where: `${t.data?.panel?.serialNo ?? ''} · ${op!.opNo}` });
  const start = useAction(() => step('start', stationId ? { stationId } : {}), { success: (r) => (r.queued ? keptSaid : tx('Step started. Your time is booked from now.')), onDone: refresh });
  const pause = useAction((r: { id: string; note: string }) => step('pause', { reasonCodeId: r.id, note: r.note }), { success: (r) => (r.queued ? keptSaid : tx('Paused; waiting time is recorded')), onDone: () => { setPauseOpen(false); refresh(); } });
  const complete = useAction(() => step('complete'), { success: (r) => (r.queued ? keptSaid : tx('Step complete')), onDone: refresh });
  const signIt = useAction((pin: string) => api.post(sign!.path, { pin }), { quiet: true, success: tx('Signed'), onDone: () => { setSign(null); refresh(); } });

  if (t.isLoading) return <div className="py-24 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>;
  if (t.isError || !t.data) return <div className="mx-auto max-w-3xl p-6"><Problems title={apiProblem(t.error).message} /></div>;

  const p = t.data.panel;
  const done = ops.filter((o) => o.status === 'COMPLETED').length;
  const held = p.holds?.length > 0;
  const stage = op?.stage?.code as string | undefined;
  const mayRun = can('production:execute');
  const pauseReasons = (reasons.data ?? []).filter((r) => r.kind === 'WAITING' || r.kind === 'PAUSE');
  const andonStation = op?.station?.id ?? stationId;
  const busy = start.isPending || pause.isPending || complete.isPending;

  return (
    <div className="mx-auto max-w-7xl p-3 sm:p-5 space-y-4">
      {/* The unit */}
      <div className="rounded-2xl border bg-card shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 sm:px-5 py-4">
          <div className="w-12 h-12 rounded-xl bg-brand-700 text-white flex items-center justify-center shrink-0"><ClipboardCheck className="w-6 h-6" /></div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap"><Mono className="text-2xl sm:text-3xl font-bold">{p.serialNo}</Mono><span className="text-lg text-muted-foreground">{p.tag}</span><StatusPill status={p.status} /></div>
            <div className="text-sm text-muted-foreground mt-0.5"><Mono>{p.productionOrder.orderNo}</Mono> · <bdi>{pick(p.productionOrder.salesOrderLine.salesOrder.project)}</bdi>{p.currentStation ? <> · <Mono>{p.currentStation.code}</Mono></> : null}</div>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Bar value={ops.length ? (done / ops.length) * 100 : 0} tone={held ? 'bad' : 'progress'} />
            <div className="text-sm text-muted-foreground mt-1">{tx('{{a}} of {{b}} steps done', { a: done, b: ops.length })}</div>
          </div>
        </div>
        {(held || p.ncrs?.length > 0) && (
          <div className="px-5 py-3 border-t bg-rose-500/10 text-rose-700 dark:text-rose-300 space-y-1">
            {p.holds.map((h: Any) => <div key={h.id} className="flex items-center gap-2 font-semibold"><PauseOctagon className="w-5 h-5 shrink-0" />{tx('On hold')}: <Mono>{h.holdNo}</Mono> <span className="font-normal" dir="auto">{h.reason}</span></div>)}
            {p.ncrs.map((n: Any) => <div key={n.id} className="flex items-center gap-2 text-sm"><XCircle className="w-4 h-4 shrink-0" /><Mono>{n.ncrNo}</Mono> <span dir="auto">{n.title}</span></div>)}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[270px_1fr] items-start">
        {/* Steps: a list beside the step on a wide screen, a drop-down on a narrow one */}
        <div className="rounded-2xl border bg-card shadow-sm">
          <button type="button" onClick={() => setStepsOpen((v) => !v)} className="lg:pointer-events-none w-full flex items-center gap-2 px-4 h-14 text-base font-semibold">
            <ListChecks className="w-5 h-5 text-brand-600" />{tx('Steps')}<span className="text-sm font-normal text-muted-foreground">{done}/{ops.length}</span>
            <ChevronDown className={cn('w-5 h-5 ms-auto lg:hidden transition', stepsOpen && 'rotate-180')} />
          </button>
          <ol className={cn('p-2 pt-0 space-y-1 lg:block lg:max-h-[calc(100vh-260px)] lg:overflow-auto', stepsOpen ? 'block' : 'hidden')}>
            {ops.map((o) => {
              const icon = o.status === 'COMPLETED' ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : o.status === 'IN_PROGRESS' ? <Loader2 className="w-5 h-5 text-brand-600 animate-spin" /> : o.status === 'WAITING' ? <Lock className="w-5 h-5 text-muted-foreground/60" /> : <CircleDot className={cn('w-5 h-5', o.status === 'READY' ? 'text-sky-600' : 'text-amber-600')} />;
              return (
                <li key={o.id}>
                  <button type="button" onClick={() => setOpId(o.id)} className={cn('w-full flex items-start gap-2.5 rounded-xl px-3 py-2.5 min-h-12 text-start hover:bg-muted/50 active:scale-[0.99] transition', op?.id === o.id && 'bg-brand-500/10 ring-1 ring-brand-500/40')}>
                    <span className="mt-0.5">{icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5"><span className="font-mono text-xs text-muted-foreground">{o.opNo}</span><span className="text-sm font-medium line-clamp-2">{pick(o)}</span></span>
                      {o.station?.code && <span className="block text-[11px] text-muted-foreground font-mono">{o.station.code}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {op ? (
          <div className="space-y-4 min-w-0">
            {/* The step and its buttons */}
            <div className="rounded-2xl border-2 border-brand-500/30 bg-card shadow-sm p-4 sm:p-5">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-muted-foreground flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: op.stage.color ?? '#1f8a5c' }} />{pick(op.stage)}{op.clientStep ? <Mono className="text-xs">{op.clientStep}</Mono> : null}</div>
                  <h1 className="text-xl sm:text-2xl font-bold mt-1"><span className="font-mono text-muted-foreground me-2">{op.opNo}</span>{pick(op)}</h1>
                  <div className="text-sm text-muted-foreground mt-1">
                    {[op.station?.code, op.stdMinutes ? tx('Standard {{n}} min', { n: op.stdMinutes }) : null, op.routingOperation.skill ? `${tx('Skill')}: ${pick(op.routingOperation.skill)} ≥ ${op.routingOperation.minSkillLevel}` : null, op.startedAt ? `${tx('Started')} ${fmtDate(op.startedAt, true)}` : null].filter(Boolean).join(' · ')}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {op.isHoldPoint && <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 rounded-md px-2 py-1">{tx('HOLD POINT')}: {tx('quality checks it before it is complete')}</span>}
                    {op.routingOperation.requiresPermit && <span className="text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-500/10 rounded-md px-2 py-1">{tx('PERMIT')}: {tx(humanize(op.routingOperation.requiresPermit))}</span>}
                    {op.routingOperation.selfInspection && <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 bg-teal-500/10 rounded-md px-2 py-1">{tx('SELF-INSPECTION')}</span>}
                  </div>
                </div>
                <StatusPill status={op.status} className="text-sm px-3 py-1" />
              </div>

              {op.status === 'WAITING' && op.panelOperationDependenciesAsOperation?.length > 0 && (
                <div className="mt-3 rounded-xl bg-muted/60 px-4 py-3 text-base">{tx('Waiting for steps')}: <Mono>{op.panelOperationDependenciesAsOperation.map((d: Any) => d.predecessor.opNo).join(', ')}</Mono></div>
              )}

              <div className="mt-4 grid gap-3 grid-cols-2 sm:grid-cols-4">
                {['READY', 'PAUSED'].includes(op.status) && mayRun && (
                  <BigButton tone="go" icon={Play} label={op.status === 'PAUSED' ? tx('Resume') : tx('Start')} disabled={busy || held} onClick={() => start.mutate()} className="col-span-2" />
                )}
                {op.status === 'IN_PROGRESS' && mayRun && (
                  <>
                    <BigButton tone="plain" icon={Pause} label={tx('Pause')} disabled={busy} onClick={() => setPauseOpen(true)} />
                    <BigButton tone="go" icon={CheckCheck} label={tx('Complete')} disabled={busy || (!keptHere && (left.isLoading || !left.data?.canComplete))} onClick={() => complete.mutate()} />
                  </>
                )}
                {op.isHoldPoint && !op.verifiedById && op.status === 'IN_PROGRESS' && can('quality:write') && online && !op.queued && (
                  <BigButton tone="plain" icon={ShieldCheck} label={tx('QC verify')} onClick={() => setSign({ title: tx('Release hold point'), meaning: tx('I verified this operation and release the hold point.'), path: `/production/operations/${op.id}/verify` })} />
                )}
                <BigButton tone="help" icon={Megaphone} label={tx('Call for help')} onClick={() => setHelpOpen(true)} className={cn(!(['READY', 'PAUSED', 'IN_PROGRESS'].includes(op.status) && mayRun) && 'col-span-2')} />
              </div>
              {held && ['READY', 'PAUSED'].includes(op.status) && <div className="mt-2 text-sm text-rose-600">{tx('The unit is on hold: no step can start until the hold is lifted.')}</div>}

              {/* What is left before Complete */}
              {open && keptHere && (
                <div className="mt-4 rounded-xl border-2 border-amber-500/40 bg-amber-500/5 px-4 py-3" data-testid="kept-note">
                  <div className="flex items-center gap-2 font-semibold"><CloudOff className="w-5 h-5 text-amber-600" />{online ? tx('Sending what you did on this step') : tx('No network: keep working')}</div>
                  <div className="mt-1 text-sm">{tx('The server checks what is left before Complete when your actions arrive. If it refuses one, the tablet tells you why.')}</div>
                </div>
              )}
              {open && !keptHere && left.data && (
                <div className={cn('mt-4 rounded-xl border-2 px-4 py-3', left.data.canComplete ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-amber-500/40 bg-amber-500/5')}>
                  <div className="flex items-center gap-2 font-semibold">
                    {left.data.canComplete ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <ListChecks className="w-5 h-5 text-amber-600" />}
                    {left.data.canComplete ? tx('Nothing left: the step can be completed') : op.status === 'PAUSED' ? tx('Left to do once you resume') : tx('Left to do before Complete')}
                  </div>
                  {!left.data.canComplete && (
                    <ul className="mt-2 space-y-1.5">
                      {apiProblemLike(left.data).problems.map((x) => <li key={x} className="flex items-start gap-2 text-base"><X className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" /><span dir="auto">{x}</span></li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {['READY', 'PAUSED', 'IN_PROGRESS'].includes(op.status) && mayRun && (pc.data?.ready && !showPrecheck ? (
              <button type="button" onClick={() => setShowPrecheck(true)} className="w-full flex items-center gap-2 rounded-2xl border bg-card px-4 h-14 text-start shadow-sm">
                <ShieldCheck className="w-5 h-5 text-emerald-600" /><span className="font-semibold">{tx('Before you start')}</span><span className="text-sm text-muted-foreground">{tx('Pre-check complete for this shift')}</span>
                <ChevronDown className="w-5 h-5 ms-auto" />
              </button>
            ) : <div className={TOUCH}><Precheck target={{ panelId: id, operationId: op.id }} compact /></div>)}

            {/* How to do the step: drawings, pictures, what goes in and out, and the photos it asks for */}
            <StepGuide opId={op.id} touch onChange={refresh} />

            <div className={cn('space-y-4', TOUCH)}>
              {op.bomLines.length > 0 && <ScanPanel op={op} enabled={op.status === 'IN_PROGRESS'} onDone={refresh} />}
              {(stage === 'BUSBAR' || op.torque.length > 0) && <TorquePanel op={op} tools={tools.data ?? []} enabled={op.status === 'IN_PROGRESS'} onDone={refresh} />}
              {stage === 'WIRING' && <WiringPanel op={op} enabled={op.status === 'IN_PROGRESS'} />}
              {op.requiredCheckpoints.length > 0 && (
                <Section title={tx('Checkpoints')} icon={ClipboardCheck} info={tx('Mandatory checks of this operation (ITP)')}>
                  <div className="space-y-2">
                    {op.requiredCheckpoints.map((cp: Any) => (
                      <CheckpointRow key={cp.id} cp={cp} opId={op.id} panelId={id} enabled={op.status === 'IN_PROGRESS'} tools={tools.data ?? []} onDone={refresh}
                        onVerify={(resultId) => setSign({ title: tx('Second-person verification'), meaning: `${pick(cp)}: ${tx('I witnessed this result.')}`, path: `/production/checkpoint-results/${resultId}/verify` })} />
                    ))}
                  </div>
                </Section>
              )}
            </div>

            {/* Drawings and records of the unit, folded away until asked for */}
            <div className="rounded-2xl border bg-card shadow-sm">
              <button type="button" onClick={() => setRecordsOpen((v) => !v)} className="w-full flex items-center gap-2 px-4 h-14 text-base font-semibold">
                <FileText className="w-5 h-5 text-brand-600" />{tx('Drawings and records of the unit')}
                <span className="text-sm font-normal text-muted-foreground">{t.data.documents.length} {tx('drawings')}</span>
                <ChevronDown className={cn('w-5 h-5 ms-auto transition', recordsOpen && 'rotate-180')} />
              </button>
              {recordsOpen && (
                <div className={cn('p-3 pt-0 grid gap-4 xl:grid-cols-2', TOUCH)}>
                  <Section title={tx('Drawings for construction')} icon={FileText}>
                    {t.data.documents.length ? (
                      <ul className="space-y-2">
                        {t.data.documents.map((d: Any) => (
                          <li key={d.id} className="flex items-center justify-between gap-2">
                            <span className="min-w-0"><Mono>{d.document.docNo}</Mono> <span className="text-muted-foreground text-sm">{tx(humanize(d.document.type))}</span><div className="text-sm text-muted-foreground truncate" dir="auto">{tx(d.document.title)}</div></span>
                            <span className="text-xs font-mono shrink-0">rev {d.revision}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <div className="text-muted-foreground text-sm">{tx('No AFC drawings')}</div>}
                  </Section>
                  <UnitRecords panelId={id} operationId={op.id} />
                </div>
              )}
            </div>
          </div>
        ) : <div className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">{tx('No operations')}</div>}
      </div>

      {/* Pause: one tile per reason */}
      <Dialog open={pauseOpen} onOpenChange={setPauseOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle className="text-xl flex items-center gap-1.5">{tx('Why do you pause?')}<InfoTip>{tx('The waiting time is booked to this reason until you resume.')}</InfoTip></DialogTitle></DialogHeader>
          <div className="grid gap-2.5 sm:grid-cols-2 max-h-[60vh] overflow-auto">
            {pauseReasons.map((r) => (
              <button key={r.id} type="button" disabled={pause.isPending} onClick={() => pause.mutate({ id: r.id, note: pick(r) })}
                className="min-h-16 rounded-xl border-2 px-4 py-3 text-start text-base font-semibold hover:bg-muted active:scale-[0.98] disabled:opacity-50 transition">
                {pick(r)}<div className="text-xs font-normal text-muted-foreground font-mono">{r.code}</div>
              </button>
            ))}
            {!pauseReasons.length && <div className="text-muted-foreground">{tx('No pause reasons are set up. Ask your administrator.')}</div>}
          </div>
        </DialogContent>
      </Dialog>

      {/* Call for help from this step */}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle className="text-xl flex items-center gap-1.5">{tx('Call for help')}<InfoTip>{tx('The call names this unit and step. You see on the tablet home when someone answers.')}</InfoTip></DialogTitle></DialogHeader>
          {!online && <div className="rounded-xl border-2 border-amber-500/40 bg-amber-500/10 px-4 py-3 font-semibold text-amber-900 dark:text-amber-200">{tx('No network: a call cannot reach anyone now. Call your supervisor in person.')}</div>}
          <AndonButtons stationId={andonStation} panelId={p.id} operationId={op?.id} onDone={() => setHelpOpen(false)} />
          {!andonStation && <Link href="/hub/station" className="text-brand-600 font-semibold">{tx('Choose your station')}</Link>}
        </DialogContent>
      </Dialog>

      <SignDialog
        open={!!sign}
        onOpenChange={(o) => { if (!o) { setSign(null); setSignErr(null); } }}
        title={sign?.title ?? ''}
        meaning={sign?.meaning ?? ''}
        busy={signIt.isPending}
        error={signErr}
        onSign={(pin) => { setSignErr(null); signIt.mutate(pin, { onError: (e) => setSignErr(apiProblem(e).message) }); }}
      />
    </div>
  );
}

/** The "left" answer has the shape of a refusal; read it the same way, in the screen's language. */
function apiProblemLike(body: Left) {
  return apiProblem({ response: { status: 200, data: body } });
}

function BigButton({ icon: Icon, label, onClick, disabled, tone, className }: { icon: React.ElementType; label: string; onClick: () => void; disabled?: boolean; tone: 'go' | 'plain' | 'help'; className?: string }) {
  const cls = tone === 'go' ? 'bg-brand-600 text-white hover:bg-brand-700 border-brand-600' : tone === 'help' ? 'border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20' : 'bg-background hover:bg-accent';
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cn('h-16 rounded-2xl border-2 flex items-center justify-center gap-2.5 text-lg font-bold active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 transition', cls, className)}>
      <Icon className="w-6 h-6" />{label}
    </button>
  );
}

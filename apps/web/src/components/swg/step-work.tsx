'use client';

/**
 * The work of one step: pause with a reason, scan-to-verify, torque per joint,
 * the point-to-point wiring check and the checkpoints. Used by the e-traveler on
 * the desktop and by the step screen of the operator tablet. On the tablet, what
 * is recorded without network is kept and sent later (useSend); it shows with a
 * "waiting to send" mark until the server has it.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Cable, CheckCircle2, Clock3, Pause, ScanLine, ShieldCheck, Wrench, XCircle } from 'lucide-react';

import { apiProblem, humanize, useTx, saidText } from '@/lib/swg';
import { useSend } from '@/lib/offline/use-send';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Empty, Mono, Problems, ScanBox, Section, StatusPill } from '@/components/swg/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

/** Kept on the tablet, not on the server yet. */
export function WaitingMark({ className }: { className?: string }) {
  const { tx } = useTx();
  return <span className={cn('inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300', className)} data-testid="waiting-mark"><Clock3 className="w-3.5 h-3.5" />{tx('waiting to send')}</span>;
}

// ─────────────────────────────────────────────────────────── pause

export function PauseMenu({ reasons, onPause }: { reasons: Any[]; onPause: (reasonCodeId: string, note?: string) => void }) {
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

export function ScanPanel({ op, enabled, onDone }: { op: Any; enabled: boolean; onDone: () => void }) {
  const { tx } = useTx();
  const send = useSend();
  const lines: Any[] = op.bomLines;
  const queuedScans: Any[] = op.queuedScans ?? [];
  const kept = (l: Any) => queuedScans.some((q) => q.designBomLineId === l.id);
  const open = lines.filter((l) => l.mustScan && !l.done && !kept(l));
  const [lineId, setLineId] = useState<string | null>(null);
  const picked = lines.find((l) => l.id === lineId) ?? open[0];
  const [last, setLast] = useState<Any | null>(null);
  const scan = useMutation({
    mutationFn: (code: string) => send<Any>({ kind: 'scan', path: `/production/operations/${op.id}/scan`, body: { code, designBomLineId: picked?.id }, panelId: op.panelId, operationId: op.id, where: `${op.opNo} · ${picked?.position ?? code}` }),
    onSuccess: (s) => {
      onDone();
      if (s.queued) { setLast({ result: 'KEPT', message: tx('No network: the scan is kept on the tablet and checked when the network returns.') }); setLineId(null); return; }
      setLast(s.data); if (s.data.result === 'ACCEPTED') setLineId(null);
    },
    onError: (e) => setLast({ result: 'REJECTED', message: apiProblem(e).message }),
  });
  const mustScan = lines.filter((l) => l.mustScan);
  const doneCount = mustScan.filter((l) => l.done).length;

  return (
    <Section title={tx('Scan-to-verify')} icon={ScanLine} subtitle={`${doneCount}/${mustScan.length} ${tx('positions fitted')}`}>
      {enabled && open.length > 0 && (
        <div className="mb-3 space-y-2">
          <div className="text-sm">{tx('Position')}: <b className="font-mono"><bdi>{picked?.position ?? `${tx('line')} ${picked?.lineNo}`}</bdi></b> — {picked?.item.itemNo} {picked?.item.description}</div>
          <ScanBox onScan={(c) => scan.mutate(c)} busy={scan.isPending} placeholder={tx('Scan the part label (serial or lot)')} />
        </div>
      )}
      {last && (
        <div className={cn('mb-3 rounded-lg border-2 px-4 py-3', last.result === 'ACCEPTED' ? 'border-emerald-500 bg-emerald-500/10' : last.result === 'KEPT' ? 'border-amber-500 bg-amber-500/10' : 'border-rose-500 bg-rose-500/10')}>
          <div className={cn('flex items-center gap-2 text-lg font-bold', last.result === 'ACCEPTED' ? 'text-emerald-700 dark:text-emerald-300' : last.result === 'KEPT' ? 'text-amber-800 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300')}>
            {last.result === 'ACCEPTED' ? <CheckCircle2 className="w-6 h-6" /> : last.result === 'KEPT' ? <Clock3 className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
            {last.result === 'ACCEPTED' ? tx('Accepted') : last.result === 'KEPT' ? tx('Kept on the tablet') : `${tx('Blocked')}${last.reason ? ` · ${tx(last.reason.replace(/_/g, ' ').toLowerCase())}` : ''}`}
          </div>
          <div className="text-sm mt-1">{saidText(last)}</div>
        </div>
      )}
      <div className="overflow-x-auto -mx-4">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground"><th className="px-4 py-1.5 text-start">{tx('Pos.')}</th><th className="px-2 py-1.5 text-start">{tx('Item')}</th><th className="px-2 py-1.5 text-end">{tx('Qty')}</th><th className="px-2 py-1.5 text-start">{tx('Fitted')}</th><th className="px-4 py-1.5" /></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} onClick={() => l.mustScan && !l.done && setLineId(l.id)} className={cn('border-b last:border-0', l.mustScan && !l.done && 'cursor-pointer hover:bg-muted/50', picked?.id === l.id && enabled && 'bg-brand-500/10')}>
                <td className="px-4 py-1.5 font-mono"><bdi>{l.position ?? '—'}</bdi></td>
                <td className="px-2 py-1.5"><Mono>{l.item.itemNo}</Mono> <span className="text-muted-foreground text-xs">{l.item.description}</span></td>
                <td className="px-2 py-1.5 text-end font-mono">{Number(l.quantity)}</td>
                <td className="px-2 py-1.5 font-mono text-xs">{[...l.installed.map((i: Any) => i.inventoryUnit?.serialNo ?? i.inventoryUnit?.lotNo), ...queuedScans.filter((q) => q.designBomLineId === l.id).map((q) => q.code)].join(', ') || '—'}</td>
                <td className="px-4 py-1.5 text-end">{l.mustScan ? (l.done ? <CheckCircle2 className="w-4 h-4 text-emerald-600 inline" /> : kept(l) ? <WaitingMark /> : <span className="text-[11px] text-amber-700">{tx('scan')}</span>) : <span className="text-[11px] text-muted-foreground">{tx('bulk')}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── torque

export function TorquePanel({ op, tools, enabled, onDone }: { op: Any; tools: Any[]; enabled: boolean; onDone: () => void }) {
  const { tx } = useTx();
  const send = useSend();
  const torqueTools = tools.filter((x) => ['TORQUE_WRENCH', 'SMART_TORQUE_TOOL'].includes(x.type));
  const [f, setF] = useState({ jointRef: '', targetNm: '70', actualNm: '', toolId: '' });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!f.toolId && torqueTools.length) setF((x) => ({ ...x, toolId: torqueTools.find((t) => t.calibrationStatus === 'VALID')?.id ?? torqueTools[0].id })); }, [torqueTools, f.toolId]);
  const m = useMutation({
    mutationFn: () => send<Any>({ kind: 'torque', path: `/production/operations/${op.id}/torque`, body: { jointRef: f.jointRef, targetNm: Number(f.targetNm), actualNm: Number(f.actualNm), toolId: f.toolId || undefined }, panelId: op.panelId, operationId: op.id, where: `${op.opNo} · ${f.jointRef}` }),
    onSuccess: () => { setErr(null); setF((x) => ({ ...x, actualNm: '' })); onDone(); },
    onError: (e) => setErr(apiProblem(e).message),
  });
  const latest = new Map<string, Any>();
  for (const r of op.torque) latest.set(r.jointRef, r);
  return (
    <Section title={tx('Torque')} icon={Wrench} info={tx('Calibrated tools only; the latest attempt per joint decides (±10%)')}>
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
              {r.queued ? <WaitingMark /> : <div className="text-[11px] text-muted-foreground">{tx('attempt')} {r.attempt} · {r.tool?.assetNo ?? r.source}</div>}
            </div>
          ))}
        </div>
      ) : <Empty>{tx('No torque recorded')}</Empty>}
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── wiring

export function WiringPanel({ op, enabled }: { op: Any; enabled: boolean }) {
  const { tx } = useTx();
  const [wire, setWire] = useState('');
  const send = useSend();
  const [log, setLog] = useState<Any[]>([]);
  const m = useMutation({
    mutationFn: (body: Any) => send<Any>({ kind: 'wiring', path: `/production/operations/${op.id}/wiring`, body, panelId: op.panelId, operationId: op.id, where: `${op.opNo} · ${body.wireNo}` }).then((s) => (s.queued ? { ...body, id: s.item.id, queued: true } : s.data)),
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
      {log.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{log.map((r) => <StatusPill key={r.id} status={r.queued ? 'PENDING' : r.result} label={`${r.wireNo}${r.markerOk ? '' : ' ⚑'}${r.queued ? ` · ${tx('waiting to send')}` : ''}`} />)}</div>}
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── checkpoints

export function CheckpointRow({ cp, opId, panelId, enabled, tools, onDone, onVerify }: { cp: Any; opId: string; panelId?: string; enabled: boolean; tools: Any[]; onDone: () => void; onVerify: (resultId: string) => void }) {
  const { tx, pick } = useTx();
  const send = useSend();
  const r = cp.result;
  const measured = cp.type === 'MEASUREMENT' || cp.type === 'TORQUE';
  const [val, setVal] = useState('');
  const [toolId, setToolId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (body: Any) => send({ kind: 'checkpoint', path: `/production/operations/${opId}/checkpoint`, body: { checkpointId: cp.id, toolId: toolId || undefined, ...body }, panelId: panelId, operationId: opId, where: cp.code }),
    onSuccess: () => { setErr(null); setVal(''); onDone(); },
    onError: (e) => setErr(apiProblem(e).message),
  });
  const limits = [cp.lowerLimit != null ? `≥ ${cp.lowerLimit}` : null, cp.upperLimit != null ? `≤ ${cp.upperLimit}` : null].filter(Boolean).join(' ');
  const needsVerify = cp.requiresSecondPerson && r && r.result === 'PASS' && !r.verifiedById && !r.queued;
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
            {r.queued ? <div className="mt-0.5"><WaitingMark /></div> : <div className="text-[11px] text-muted-foreground mt-0.5">{r.performedBy?.name}{r.verifiedById ? ` · ✓ ${tx('verified')}` : ''}</div>}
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

'use client';

/**
 * Copper and busbar shop (client steps CS-01..CS-22, BB-01..BB-09): copper work
 * orders per item number, drawing control, material issue by bar length with
 * heat-number verification, CNC cut / punch / bend / plate with measured values
 * against tolerance, inspection, packing and transfer to the assembly bay;
 * plus Steel Center outsourcing, gate passes, scrap by weight and waste disposal.
 */
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Check, Factory, FileCheck2, Flame, PackageCheck, Play, Recycle, ScanLine, Send, Ticket, Truck, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Bar, DataTable, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Pager, Problems, Section, SignDialog, StatusPill, usePaged } from '@/components/swg/ui';
import { Precheck } from '@/components/swg/precheck';

type Any = Record<string, any>;
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

function Copper() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const board = useQuery({ queryKey: ['copper-board'], queryFn: () => api.get<Any>('/copper/board') });
  const orders: Any[] = board.data?.orders ?? [];
  const id = sp.get('id') ?? orders.find((o) => o.status === 'IN_PROGRESS')?.id ?? orders[0]?.id;

  const decideScrap = useAction((v: { id: string; approve: boolean }) => api.post(`/copper/scrap/${v.id}/decide`, v), { success: tx('Scrap decision recorded') });
  const decideWaste = useAction((v: { id: string; action: string }) => api.post(`/copper/waste/${v.id}/decide`, v), { success: tx('Waste request updated') });
  const decidePass = useAction((v: { id: string; action: string }) => api.post(`/copper/gate-passes/${v.id}`, v), { success: tx('Gate pass updated') });
  const outsource = useAction((v: { id: string; step: 'approve' | 'dispatch' }) => api.post(`/copper/outsourcing/${v.id}/${v.step}`), { success: tx('Outsourcing updated') });
  const returnOut = useAction((v: { id: string; qtyReturned: number }) => api.post(`/copper/outsourcing/${v.id}/return`, { qtyReturned: v.qtyReturned, result: 'PASS' }), { success: tx('Returned material inspected') });

  const pOrders = usePaged<Any>(orders, 10);
  if (board.isLoading) return <Page><Loading /></Page>;
  const d = board.data ?? {};
  const machines: Any[] = d.machines ?? [];
  const canApprove = has('copper:approve');

  return (
    <Page className="max-w-none">
      <PageHeader icon={Flame} eyebrow={tx('Build')} title={tx('Copper and busbar shop')}
        subtitle={tx('Copper work orders per item number, identified by job and drawing control number; two shifts with overtime to 19:00')} />

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 xl:grid-cols-6">
        <Kpi label={tx('Open copper WOs')} value={orders.length} icon={Factory} />
        <Kpi label={tx('In progress')} value={orders.filter((o) => o.status === 'IN_PROGRESS').length} tone="progress" />
        <Kpi label={tx('Machines down')} value={machines.filter((m) => m.status === 'DOWN').length} tone={machines.some((m) => m.status === 'DOWN') ? 'bad' : 'good'} href="/equipment" />
        <Kpi label={tx('Scrap to approve')} value={(d.scrap ?? []).length} tone={(d.scrap ?? []).length ? 'warn' : 'muted'} />
        <Kpi label={tx('At Steel Center / vendor')} value={(d.outsourcing ?? []).length} tone="info" />
        <Kpi label={tx('Gate passes open')} value={(d.passes ?? []).length} tone="info" />
      </div>

      <div className="flex flex-wrap gap-2">
        {machines.map((m) => (
          <div key={m.id} className="rounded-lg border bg-card px-3 py-2 text-xs flex items-center gap-2">
            <Mono className="font-semibold">{m.code}</Mono><span className="text-muted-foreground">{pick(m)}</span><StatusPill status={m.status} />
          </div>
        ))}
      </div>

      <Tabs defaultValue="orders">
        <TabsList>
          <TabsTrigger value="orders">{tx('Copper work orders')}</TabsTrigger>
          <TabsTrigger value="scrap">{tx('Scrap and waste')}</TabsTrigger>
          <TabsTrigger value="out">{tx('Outsourcing and gate passes')}</TabsTrigger>
        </TabsList>

        <TabsContent value="orders">
          <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
            <Section title={tx('Copper work orders')} bodyClassName="p-2">
              {!orders.length ? <Empty>{tx('No open copper work order')}</Empty> : <>{pOrders.pageRows.map((o) => (
                <button key={o.id} onClick={() => router.replace(`/copper?id=${o.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', o.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                  <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{o.cwoNo}</Mono><StatusPill status={o.status} /></div>
                  <div className="text-xs text-muted-foreground mt-0.5 truncate"><Mono>{o.drawingControlNo}</Mono> · {o.quantity} {tx('pcs')} · {tx(o.finish === 'TIN' ? 'Tin plated' : human(o.finish))} · {tx('Due')} {fmtDate(o.dueDate)}</div>
                  <div className="flex items-center gap-2 mt-1.5"><Bar value={o.progress} className="flex-1" /><span className="text-[11px] text-muted-foreground w-9 text-end">{o.progress}%</span></div>
                  {o.current && <div className="text-[11px] mt-1 text-brand-700 dark:text-brand-300 truncate">{o.current.seq} · {pick(o.current)}</div>}
                </button>
              ))}<Pager paged={pOrders} /></>}
            </Section>
            {id ? <CopperOrder id={id} /> : <Empty>{tx('Pick a copper work order')}</Empty>}
          </div>
        </TabsContent>

        <TabsContent value="scrap" className="space-y-4">
          <Section title={tx('Scrap requests')} icon={Recycle} subtitle={tx('Copper scrap is recorded by weight and approved by the Production Manager')}>
            <DataTable rows={d.scrap} empty={tx('No scrap waiting for approval')} columns={[
              { key: 'requestNo', header: tx('Request'), cell: (r) => <Mono>{r.requestNo}</Mono> },
              { key: 'cwo', header: tx('Copper WO'), cell: (r) => <Mono>{r.cwo?.cwoNo ?? '—'}</Mono> },
              { key: 'kind', header: tx('Kind'), cell: (r) => tx(human(r.kind)) },
              { key: 'item', header: tx('Item'), cell: (r) => <Mono>{r.item?.itemNo ?? '—'}</Mono> },
              { key: 'weightKg', header: tx('Weight'), align: 'end', cell: (r) => (r.weightKg != null ? `${fmtNum(r.weightKg, 1)} kg` : '—') },
              { key: 'description', header: tx('Reason'), cell: (r) => r.description ?? '—' },
              { key: 'act', header: '', align: 'end', cell: (r) => canApprove && (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => decideScrap.mutate({ id: r.id, approve: true })}><Check className="w-4 h-4" />{tx('Approve')}</Button>
                  <Button size="sm" variant="outline" className="text-rose-700" onClick={() => decideScrap.mutate({ id: r.id, approve: false })}><X className="w-4 h-4" />{tx('Reject')}</Button>
                </div>) },
            ]} />
          </Section>
          <Section title={tx('Waste disposal')} subtitle={tx('Plating chemicals, coating residue and copper dust go out through an approved contractor')}>
            <DataTable rows={d.waste} empty={tx('No waste disposal request')} columns={[
              { key: 'requestNo', header: tx('Request'), cell: (r) => <Mono>{r.requestNo}</Mono> },
              { key: 'wasteType', header: tx('Waste'), cell: (r) => tx(human(r.wasteType)) },
              { key: 'quantity', header: tx('Quantity'), align: 'end', cell: (r) => `${fmtNum(r.quantity)} ${r.unit ?? ''}` },
              { key: 'sourceOperation', header: tx('Source'), cell: (r) => r.sourceOperation ?? '—' },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              { key: 'act', header: '', align: 'end', cell: (r) => canApprove && (
                r.status === 'REQUESTED'
                  ? <div className="flex justify-end gap-1"><Button size="sm" variant="outline" onClick={() => decideWaste.mutate({ id: r.id, action: 'APPROVE' })}>{tx('Approve')}</Button><Button size="sm" variant="ghost" className="text-rose-700" onClick={() => decideWaste.mutate({ id: r.id, action: 'REJECT' })}>{tx('Reject')}</Button></div>
                  : <Button size="sm" variant="outline" onClick={() => decideWaste.mutate({ id: r.id, action: 'DISPOSED' })}>{tx('Mark disposed')}</Button>) },
            ]} />
          </Section>
        </TabsContent>

        <TabsContent value="out" className="space-y-4">
          <Section title={tx('Outsourcing')} icon={Truck} subtitle={tx('Steel Center is a separate entity: documents carry quantity and serial numbers; returned material is inspected')}>
            <DataTable rows={d.outsourcing} empty={tx('Nothing outsourced')} columns={[
              { key: 'requestNo', header: tx('Request'), cell: (r) => <Mono>{r.requestNo}</Mono> },
              { key: 'cwo', header: tx('Copper WO'), cell: (r) => <Mono>{r.cwo?.cwoNo ?? '—'}</Mono> },
              { key: 'to', header: tx('To'), cell: (r) => (r.isSteelCenter ? tx('Steel Center') : r.supplier?.name ?? '—') },
              { key: 'service', header: tx('Service'), cell: (r) => tx(human(r.service)) },
              { key: 'qtySent', header: tx('Qty sent'), align: 'end' },
              { key: 'serialNos', header: tx('Serial numbers'), cell: (r) => <span className="text-xs">{r.serialNos ?? '—'}</span> },
              { key: 'expectedReturnAt', header: tx('Expected back'), cell: (r) => fmtDate(r.expectedReturnAt) },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              { key: 'act', header: '', align: 'end', cell: (r) => (
                r.status === 'REQUESTED' && canApprove ? <Button size="sm" variant="outline" onClick={() => outsource.mutate({ id: r.id, step: 'approve' })}>{tx('Approve')}</Button>
                  : r.status === 'APPROVED' ? <Button size="sm" variant="outline" onClick={() => outsource.mutate({ id: r.id, step: 'dispatch' })}><Send className="w-4 h-4" />{tx('Dispatch')}</Button>
                    : r.status === 'DISPATCHED' ? <Button size="sm" variant="outline" onClick={() => returnOut.mutate({ id: r.id, qtyReturned: r.qtySent })}>{tx('Receive back')}</Button> : null) },
            ]} />
          </Section>
          <Section title={tx('Gate passes')} icon={Ticket} subtitle={tx('Material leaving or returning to the plant')}>
            <DataTable rows={d.passes} empty={tx('No open gate pass')} columns={[
              { key: 'passNo', header: tx('Gate pass'), cell: (r) => <Mono>{r.passNo}</Mono> },
              { key: 'direction', header: tx('Direction'), cell: (r) => tx(human(r.direction)) },
              { key: 'purpose', header: tx('Purpose') },
              { key: 'destination', header: tx('Destination'), cell: (r) => r.destination ?? '—' },
              { key: 'itemsText', header: tx('Items'), cell: (r) => <span className="text-xs">{r.itemsText ?? '—'}</span> },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              { key: 'act', header: '', align: 'end', cell: (r) => (
                r.status === 'REQUESTED' && canApprove ? <div className="flex justify-end gap-1"><Button size="sm" variant="outline" onClick={() => decidePass.mutate({ id: r.id, action: 'APPROVE' })}>{tx('Approve')}</Button><Button size="sm" variant="ghost" className="text-rose-700" onClick={() => decidePass.mutate({ id: r.id, action: 'REJECT' })}>{tx('Reject')}</Button></div>
                  : r.status === 'APPROVED' ? <Button size="sm" variant="outline" onClick={() => decidePass.mutate({ id: r.id, action: r.exitAt ? 'RETURN' : 'EXIT' })}>{r.exitAt ? tx('Record return') : tx('Record exit')}</Button> : null) },
            ]} />
          </Section>
        </TabsContent>
      </Tabs>
    </Page>
  );
}

function CopperOrder({ id }: { id: string }) {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['cwo', id], queryFn: () => api.get<Any>(`/copper/orders/${id}`) });
  const [code, setCode] = useState('');
  const [len, setLen] = useState('');
  const [heat, setHeat] = useState<Record<string, string>>({});
  const [meas, setMeas] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[] | null>(null);
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);

  const fail = (e: unknown) => { const p = apiProblem(e); setProblems([p.message, ...p.problems]); };
  const check = useAction(() => api.post(`/copper/orders/${id}/check-drawing`), { success: tx('Drawing control number verified') });
  const request = useAction(() => api.post(`/copper/orders/${id}/request-material`), { success: tx('Copper requested from the warehouse') });
  const issue = useAction(() => api.post(`/copper/orders/${id}/issue`, { code, lengthMm: Number(len) || undefined }), { success: tx('Copper issued'), onDone: () => { setCode(''); setLen(''); } });
  const verify = useAction((v: { id: string; heatNo: string }) => api.post(`/copper/issues/${v.id}/verify-heat`, { heatNo: v.heatNo }), { success: tx('Heat number verified') });
  const start = useAction((v: { id: string; machineId?: string }) => api.post(`/copper/ops/${v.id}/start`, { machineId: v.machineId }), { quiet: true, success: tx('Operation started'), onDone: () => setProblems(null) });
  const complete = useAction((v: { id: string; qtyDone: number; measured: Record<string, number> }) => api.post(`/copper/ops/${v.id}/complete`, v), { quiet: true, success: tx('Operation completed'), onDone: () => setProblems(null) });
  const inspect = useAction((pin: string) => api.post(`/copper/orders/${id}/inspect`, { result: 'PASS', pin }), { quiet: true, success: tx('Busbars accepted'), onDone: () => setSigning(false) });
  const pack = useAction(() => api.post(`/copper/orders/${id}/pack`), { success: tx('Packed') });
  const transfer = useAction(() => api.post(`/copper/orders/${id}/transfer`, {}), { success: tx('Transferred to the assembly bay') });
  const receive = useAction(() => api.post(`/copper/orders/${id}/receive`), { success: tx('Received at the assembly bay') });

  if (q.isLoading) return <Loading />;
  const w = q.data;
  if (!w) return <Empty>{tx('Pick a copper work order')}</Empty>;
  const ops: Any[] = w.copperOperations ?? [];
  const exec = has('copper:execute');

  return (
    <div className="space-y-4 min-w-0">
      <Section title={<span className="flex items-center gap-2"><Mono>{w.cwoNo}</Mono><StatusPill status={w.status} /></span>}
        actions={
          <div className="flex flex-wrap gap-2">
            {has('copper:write') && w.status === 'RECEIVED' && <Button size="sm" onClick={() => check.mutate()}><FileCheck2 className="w-4 h-4" />{tx('Check drawing')}</Button>}
            {has('copper:write') && ['DRAWING_CHECKED', 'MATERIAL_SHORT'].includes(w.status) && !w.materialRequests?.length && <Button size="sm" variant="outline" onClick={() => request.mutate()}>{tx('Request copper')}</Button>}
            {has('quality:write') && w.status === 'INSPECTION' && <Button size="sm" onClick={() => { setSignErr(null); setSigning(true); }}><Check className="w-4 h-4" />{tx('Accept busbars')}</Button>}
            {exec && w.status === 'ACCEPTED' && <Button size="sm" onClick={() => pack.mutate()}><PackageCheck className="w-4 h-4" />{tx('Pack')}</Button>}
            {exec && w.status === 'PACKED' && <Button size="sm" onClick={() => transfer.mutate()}><ArrowRightLeft className="w-4 h-4" />{tx('Transfer to assembly')}</Button>}
            {has('production:execute') && w.status === 'TRANSFERRED' && !w.receivedBy && <Button size="sm" variant="outline" onClick={() => receive.mutate()}>{tx('Confirm receipt')}</Button>}
          </div>
        }>
        <Facts cols={4} items={[
          [tx('Job / item'), <Mono key="j">{w.jobNo} / {w.itemNo}</Mono>],
          [tx('Drawing control no.'), <Mono key="d">{w.drawingControlNo}</Mono>],
          [tx('Drawing'), w.drawingRevision ? `${w.drawingRevision.document?.docNo} ${tx('rev')} ${w.drawingRevision.revision}` : '—'],
          [tx('Work order'), w.productionOrder?.orderNo ?? '—'],
          [tx('Pieces'), w.quantity],
          [tx('Required length'), w.requiredLengthMm ? `${fmtNum(w.requiredLengthMm)} mm` : '—'],
          [tx('Finish'), tx(w.finish === 'TIN' ? 'Tin plated' : human(w.finish))],
          [tx('Shift'), w.shift ?? '—'],
          [tx('Due'), fmtDate(w.dueDate)],
          [tx('Standard / actual'), `${fmtNum(w.stdMinutes)} / ${w.actualMinutes == null ? '—' : fmtNum(w.actualMinutes)} min`],
          [tx('Good / rework'), `${w.goodQty ?? '—'} / ${w.reworkQty ?? 0}`],
          [tx('Scrap'), `${fmtNum(w.scrapKg ?? 0, 1)} kg`],
        ]} />
      </Section>

      {problems && <Problems title={problems[0]} problems={problems.slice(1)} />}
      {exec && ['MATERIAL_READY', 'IN_PROGRESS'].includes(w.status) && <Precheck target={{ cwoId: id }} />}

      <Section title={tx('Copper issued')} icon={ScanLine} subtitle={tx('Bars are issued by length; the heat number on the bar must match the mill certificate')}>
        <DataTable dense rows={w.copperMaterialIssues} empty={tx('No copper issued yet')} columns={[
          { key: 'item', header: tx('Item'), cell: (r) => <span><Mono>{r.item?.itemNo}</Mono> <span className="text-xs text-muted-foreground">{pick(r.item, 'description')}</span></span> },
          { key: 'batchNo', header: tx('Lot'), cell: (r) => <Mono>{r.batchNo ?? '—'}</Mono> },
          { key: 'heatNo', header: tx('Heat no.'), cell: (r) => <Mono>{r.heatNo ?? '—'}</Mono> },
          { key: 'bars', header: tx('Bars × length'), align: 'end', cell: (r) => `${r.barCount ?? '—'} × ${fmtNum(r.lengthMm)} mm` },
          { key: 'issuedBy', header: tx('Issued by'), cell: (r) => `${r.issuedBy?.name ?? '—'} · ${fmtDate(r.issuedAt)}` },
          { key: 'verified', header: tx('Heat verified'), cell: (r) => r.verifiedAt ? <StatusPill status="PASS" label={`${r.verifiedBy?.name ?? ''}`} /> : exec ? (
            <div className="flex gap-1"><Input className="h-8 w-28" placeholder={tx('Heat no.')} value={heat[r.id] ?? ''} onChange={(e) => setHeat({ ...heat, [r.id]: e.target.value })} /><Button size="sm" variant="outline" onClick={() => verify.mutate({ id: r.id, heatNo: heat[r.id] ?? '' })}>{tx('Verify')}</Button></div>) : <StatusPill status="PENDING" /> },
        ]} />
        {has('materials:write') && ['DRAWING_CHECKED', 'MATERIAL_READY', 'MATERIAL_SHORT', 'IN_PROGRESS'].includes(w.status) && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Input className="w-56" placeholder={tx('Scan lot / bar label')} value={code} onChange={(e) => setCode(e.target.value)} />
            <Input className="w-36" type="number" placeholder={tx('Length mm')} value={len} onChange={(e) => setLen(e.target.value)} />
            <Button disabled={!code.trim() || issue.isPending} onClick={() => issue.mutate()}>{tx('Issue copper')}</Button>
          </div>
        )}
      </Section>

      <Section title={tx('Operations')} icon={Play} subtitle={tx('Measured values are checked against the drawing tolerance; out of tolerance blocks the next step and raises an NCR')}>
        <ul className="divide-y">
          {ops.map((op) => {
            const params = Object.entries((op.parameters ?? {}) as Record<string, Any>);
            return (
              <li key={op.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm"><Mono className="text-muted-foreground">{op.seq}</Mono><span className="font-medium">{pick(op)}</span>{op.clientStep && <Mono className="text-[11px] text-muted-foreground">{op.clientStep}</Mono>}<StatusPill status={op.status} /></div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {op.machine ? <><Mono>{op.machine.code}</Mono> {op.machine.status !== 'RUNNING' && op.machine.status !== 'IDLE' ? <b className="text-rose-600">{tx(human(op.machine.status))}</b> : null} · </> : null}
                    {tx('Std')} {fmtNum(op.stdMinutes)} {tx('min')}{op.actualMinutes != null ? ` · ${tx('actual')} ${fmtNum(op.actualMinutes, 1)} ${tx('min')}` : ''}
                    {op.operator ? ` · ${op.operator.name}` : ''}{op.qtyDone != null && op.status === 'COMPLETED' ? ` · ${op.qtyDone}/${op.qtyPlanned} ${tx('pcs')}` : ''}
                  </div>
                  {params.map(([k, p]) => (
                    <div key={k} className="text-xs mt-1">{tx(p.label ?? k)}: <Mono>{p.nominal} ± {p.tol} {p.unit}</Mono>{op.measured?.[k] != null && <> → <Mono className={Math.abs(op.measured[k] - p.nominal) > p.tol ? 'text-rose-600' : 'text-emerald-700'}>{op.measured[k]}</Mono></>}</div>
                  ))}
                </div>
                {exec && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {op.status === 'READY' && <Button size="sm" onClick={() => start.mutate({ id: op.id, machineId: op.machineId ?? undefined }, { onError: fail })}><Play className="w-4 h-4" />{tx('Start')}</Button>}
                    {op.status === 'IN_PROGRESS' && (
                      <>
                        {params.map(([k, p]) => <Input key={k} className="h-8 w-24" type="number" placeholder={`${tx(p.label ?? k)}`} value={meas[`${op.id}.${k}`] ?? ''} onChange={(e) => setMeas({ ...meas, [`${op.id}.${k}`]: e.target.value })} />)}
                        <Input className="h-8 w-20" type="number" placeholder={tx('Qty')} value={done[op.id] ?? String(op.qtyPlanned ?? '')} onChange={(e) => setDone({ ...done, [op.id]: e.target.value })} />
                        <Button size="sm" onClick={() => complete.mutate({ id: op.id, qtyDone: Number(done[op.id] ?? op.qtyPlanned ?? 0), measured: Object.fromEntries(params.filter(([k]) => meas[`${op.id}.${k}`] !== undefined && meas[`${op.id}.${k}`] !== '').map(([k]) => [k, Number(meas[`${op.id}.${k}`])])) }, { onError: fail })}><Check className="w-4 h-4" />{tx('Complete')}</Button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      {!!w.inspections?.length && (
        <Section title={tx('Copper inspection')}>
          {w.inspections.map((i: Any) => (
            <div key={i.id} className="text-sm flex flex-wrap items-center gap-2"><Mono>{i.inspectionNo}</Mono><StatusPill status={i.result} />{i.inspector?.name} · {fmtDate(i.completedAt, true)}
              <span className="text-xs text-muted-foreground">{(i.inspectionResults ?? []).map((x: Any) => `${x.label ?? x.fieldKey}: ${x.result}`).join(' · ')}</span></div>
          ))}
        </Section>
      )}

      <SignDialog open={signing} onOpenChange={setSigning} title={`${tx('Accept busbars')} ${w.cwoNo}`}
        meaning={tx('I inspected the busbars against the drawing: dimensions, holes, bends and plating are within tolerance.')}
        busy={inspect.isPending} error={signErr} onSign={(pin) => inspect.mutate(pin, { onError: (e) => setSignErr(apiProblem(e).message) })} />
    </div>
  );
}

export default function CopperPage() {
  return <Suspense fallback={<Loading />}><Copper /></Suspense>;
}

'use client';

/**
 * One copper work order: drawing check, copper issue by bar length with heat-number
 * verification, CNC / bending / plating operations with measured values against the
 * drawing tolerance, inspection, packing and transfer (CS-07..CS-19, BB-02..BB-09),
 * plus the requests a copper crew raises (scrap, returns, waste, services, gate passes).
 * Used on the platform copper screen and on the station terminal of the copper shop.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Check, FileCheck2, PackageCheck, Play, ScanLine, Send } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, fmtNum, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { DataTable, Empty, Facts, Loading, Mono, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { Precheck } from '@/components/swg/precheck';

type Any = Record<string, any>;
export const isReturn = (r: Any) => r.kind === 'USABLE_OFFCUT' || r.kind === 'EXCESS_RETURN';
export const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export function CopperOrder({ id }: { id: string }) {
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
          { key: 'bars', header: tx('Bars / total length'), align: 'end', cell: (r) => `${r.barCount ?? '—'} / ${fmtNum(r.lengthMm)} mm` },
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

      {(exec || has('copper:write')) && <CopperRequests w={w} />}

      <SignDialog open={signing} onOpenChange={setSigning} title={`${tx('Accept busbars')} ${w.cwoNo}`}
        meaning={tx('I inspected the busbars against the drawing: dimensions, holes, bends and plating are within tolerance.')}
        busy={inspect.isPending} error={signErr} onSign={(pin) => inspect.mutate(pin, { onError: (e) => setSignErr(apiProblem(e).message) })} />
    </div>
  );
}

type ReqKind = 'SCRAP' | 'USABLE_OFFCUT' | 'EXCESS_RETURN' | 'WASTE' | 'SERVICE' | 'GATE_PASS';

/** Requests raised from a copper work order: scrap (CS-21), returns to stock (Q20), chemical waste (CS-22),
 *  Steel Center or vendor service (CS-17, CS-23) and gate passes (CS-24). */
function CopperRequests({ w }: { w: Any }) {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const exec = has('copper:execute');
  const plan = has('copper:write');
  const kinds: ReqKind[] = [...(exec ? (['SCRAP', 'USABLE_OFFCUT', 'EXCESS_RETURN', 'WASTE'] as ReqKind[]) : []), ...(plan ? (['SERVICE', 'GATE_PASS'] as ReqKind[]) : [])];
  const label: Record<ReqKind, string> = {
    SCRAP: tx('Scrap (by weight)'), USABLE_OFFCUT: tx('Usable offcut back to stock'), EXCESS_RETURN: tx('Excess material back to stock'),
    WASTE: tx('Chemical waste disposal'), SERVICE: tx('Steel Center / vendor service'), GATE_PASS: tx('Gate pass'),
  };
  const [kind, setKind] = useState<ReqKind>(kinds[0] ?? 'SCRAP');
  const [f, setF] = useState({ weightKg: '', quantity: '', note: '', wasteType: 'PLATING_CHEMICAL', unit: 'L', service: 'SHOT_BLAST', direction: 'RETURNABLE_OUT', destination: 'Steel Center', vehicleNo: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
  const send = useAction(() => {
    if (kind === 'SCRAP' || kind === 'USABLE_OFFCUT' || kind === 'EXCESS_RETURN') {
      return api.post<Any>('/copper/scrap', { cwoId: w.id, kind, weightKg: num(f.weightKg), quantity: num(f.quantity), description: f.note || undefined });
    }
    if (kind === 'WASTE') return api.post<Any>('/copper/waste', { cwoId: w.id, wasteType: f.wasteType, quantity: num(f.quantity), unit: f.unit, note: f.note || undefined });
    if (kind === 'SERVICE') return api.post<Any>(`/copper/orders/${w.id}/outsource`, { service: f.service, qtySent: num(f.quantity) });
    return api.post<Any>('/copper/gate-passes', { direction: f.direction, purpose: f.note || `${w.cwoNo} ${tx('busbars')}`, destination: f.destination || undefined, itemsText: `${w.cwoNo} ${w.jobNo}/${w.itemNo}`, quantity: num(f.quantity), vehicleNo: f.vehicleNo || undefined });
  }, { success: (r) => `${r?.requestNo ?? r?.passNo ?? ''} ${tx('raised')}`.trim(), onDone: () => setF((s) => ({ ...s, weightKg: '', quantity: '', note: '', vehicleNo: '' })) });
  if (!kinds.length) return null;
  const hint: Record<ReqKind, string> = {
    SCRAP: tx('Recorded by weight; the Production Manager approves it'),
    USABLE_OFFCUT: tx('Goes back to stock after the quality check'),
    EXCESS_RETURN: tx('Goes back to stock after the quality check'),
    WASTE: tx('Plating chemicals, coating residue and copper dust go out through an approved contractor'),
    SERVICE: tx('Tracked through dispatch, return and inspection'),
    GATE_PASS: tx('Approved by the copper supervisor before the material leaves the gate'),
  };
  const ready = kind === 'SCRAP' ? !!num(f.weightKg) : kind === 'USABLE_OFFCUT' || kind === 'EXCESS_RETURN' ? !!(num(f.weightKg) || num(f.quantity)) : !!num(f.quantity);
  return (
    <Section title={tx('Raise a request')} icon={Send} subtitle={hint[kind]}>
      <div className="flex flex-wrap items-center gap-2">
        <SelectMenu size="md" value={kind} onValueChange={(v) => setKind(v as ReqKind)} options={kinds.map((k) => ({ value: k, label: label[k] }))} />
        {(kind === 'SCRAP' || kind === 'USABLE_OFFCUT' || kind === 'EXCESS_RETURN') && (
          <Input type="number" min={0} step="0.1" className="w-28" placeholder={tx('Weight kg')} value={f.weightKg} onChange={set('weightKg')} />
        )}
        {kind !== 'SCRAP' && (
          <Input type="number" min={0} step="0.1" className="w-28" placeholder={kind === 'WASTE' ? tx('Quantity') : kind === 'EXCESS_RETURN' || kind === 'USABLE_OFFCUT' ? tx('Length m') : tx('Pieces')} value={f.quantity} onChange={set('quantity')} />
        )}
        {kind === 'WASTE' && (
          <>
            <SelectMenu size="md" value={f.wasteType} onValueChange={(v) => setF((s) => ({ ...s, wasteType: v }))}
              options={['PLATING_CHEMICAL', 'COATING_RESIDUE', 'CLEANING_SOLVENT', 'COPPER_DUST', 'OTHER'].map((x) => ({ value: x, label: tx(human(x)) }))} />
            <SelectMenu size="md" value={f.unit} onValueChange={(v) => setF((s) => ({ ...s, unit: v }))} options={['L', 'kg'].map((x) => ({ value: x, label: x }))} />
          </>
        )}
        {kind === 'SERVICE' && (
          <SelectMenu size="md" value={f.service} onValueChange={(v) => setF((s) => ({ ...s, service: v }))}
            options={['SHOT_BLAST', 'SHEARING', 'BENDING', 'MILLING', 'NOTCHING', 'PUNCHING', 'PLATING', 'OTHER'].map((x) => ({ value: x, label: tx(human(x)) }))} />
        )}
        {kind === 'GATE_PASS' && (
          <>
            <SelectMenu size="md" value={f.direction} onValueChange={(v) => setF((s) => ({ ...s, direction: v }))}
              options={['RETURNABLE_OUT', 'OUT', 'IN'].map((x) => ({ value: x, label: tx(human(x)) }))} />
            <Input className="w-40" placeholder={tx('Destination')} value={f.destination} onChange={set('destination')} />
            <Input className="w-32" placeholder={tx('Vehicle no.')} value={f.vehicleNo} onChange={set('vehicleNo')} />
          </>
        )}
        {kind !== 'SERVICE' && <Input className="w-64" placeholder={kind === 'GATE_PASS' ? tx('Purpose') : tx('Reason / note')} value={f.note} onChange={set('note')} />}
        <Button disabled={!ready || send.isPending} onClick={() => send.mutate()}><Send className="w-4 h-4" />{tx('Raise')}</Button>
      </div>
    </Section>
  );
}

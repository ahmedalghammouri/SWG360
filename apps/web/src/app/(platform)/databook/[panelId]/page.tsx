'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, CheckCircle2, CircleDashed, FileSignature, Printer, RefreshCw } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, humanize, useCrumb, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Bar, Loading, Mono, Page, Problems, SignDialog, StatusPill } from '@/components/swg/ui';
import { Qr } from '@/components/swg/qr';

type Any = Record<string, any>;

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  const { tx } = useTx();
  if (!rows.length) return <p className="text-sm text-muted-foreground italic">{tx('No records')}</p>;
  return (
    <table className="w-full text-[12.5px] border-collapse">
      <thead><tr>{head.map((h) => <th key={h} className="border-b-2 border-foreground/20 px-2 py-1 text-start font-semibold">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-foreground/10 break-inside-avoid">{r.map((c, j) => <td key={j} className="px-2 py-1 align-top">{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

export default function DataBookPage() {
  const { panelId } = useParams<{ panelId: string }>();
  const { tx, pick, lang } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['databook', panelId], queryFn: () => api.get<Any>(`/databook/${panelId}`) });
  useCrumb(panelId, q.data?.panel?.serialNo);
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);
  const compile = useAction(() => api.post<Any>(`/databook/${panelId}/compile`), { success: (r) => `${tx('Compiled')} · ${Number(r.completeness ?? r.dossier?.completeness ?? 0)}%` });
  const release = useAction((pin: string) => api.post(`/databook/${panelId}/release`, { pin }), { quiet: true, success: tx('Released for dispatch, passport published'), onDone: () => setSigning(false) });

  if (q.isLoading) return <Page><Loading /></Page>;
  if (q.error || !q.data) return <Page><Problems title={apiProblem(q.error).message} /></Page>;
  const t = q.data;
  const p = t.panel;
  const o = p.productionOrder;
  const proj = o.salesOrderLine.salesOrder.project;
  const d = t.dossier;
  const sections: Any[] = d?.dossierSections ?? [];
  const sec = (code: string) => sections.find((s) => s.code === code);
  const passportUrl = t.passport ? `${typeof window !== 'undefined' ? window.location.origin : ''}/passport/${t.passport.publicToken}` : null;
  const certs = t.components.flatMap((c: Any) => (c.inventoryUnit?.inventoryUnitCertificates ?? []).map((x: Any) => ({ ...x.certificate, item: c.item.itemNo, unit: c.inventoryUnit.serialNo ?? c.inventoryUnit.lotNo })));
  const checks = t.operations.flatMap((op: Any) => op.checkpointResults.map((r: Any) => ({ ...r, op })));

  const Block = ({ code, n, children }: { code: string; n: number; children: React.ReactNode }) => {
    const s = sec(code);
    return (
      <section className="break-inside-avoid-page mb-7">
        <div className="flex items-center justify-between border-b-2 border-brand-700 pb-1 mb-2">
          <h2 className="font-bold text-[15px]"><span className="text-brand-700 me-2">{n}.</span>{s ? (lang === 'ar' ? s.titleAr : s.title) : code}</h2>
          {s && <span className={cn('inline-flex items-center gap-1 text-[11px] font-semibold', s.status === 'COMPLETE' ? 'text-emerald-600' : 'text-amber-600')}>{s.status === 'COMPLETE' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <CircleDashed className="w-3.5 h-3.5" />}{tx(humanize(s.status))} · {s.itemCount}</span>}
        </div>
        {children}
      </section>
    );
  };

  return (
    <Page className="max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Link href="/databook" className="text-sm text-muted-foreground hover:underline">{tx('Data books')}</Link>
          {d && <StatusPill status={d.status} />}
          {d && <div className="w-40"><Bar value={Number(d.completeness)} tone={d.status === 'RELEASED' ? 'good' : 'progress'} /></div>}
          {d && <span className="text-sm font-mono">{Number(d.completeness)}%</span>}
        </div>
        <div className="flex gap-2">
          {d?.status !== 'RELEASED' && has('test:read') && <Button variant="outline" disabled={compile.isPending} onClick={() => compile.mutate()}><RefreshCw className="w-4 h-4" />{tx('Compile')}</Button>}
          {d?.status === 'COMPLETE' && has('quality:approve') && <Button onClick={() => { setSignErr(null); setSigning(true); }}><FileSignature className="w-4 h-4" />{tx('Release for dispatch')}</Button>}
          <Button variant="outline" onClick={() => window.print()}><Printer className="w-4 h-4" />{tx('Print / PDF')}</Button>
        </div>
      </div>

      <article className="rounded-xl border bg-white text-slate-900 shadow-sm p-10 print:p-0 print:border-0 print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b-4 border-brand-700 pb-5 mb-6">
          <div>
            <div className="flex items-center gap-2 text-brand-700 font-bold tracking-wide text-xs uppercase"><BookOpen className="w-4 h-4" />{tx('Manufacturing data book')}</div>
            <h1 className="text-2xl font-bold mt-1"><Mono className="text-2xl">{p.serialNo}</Mono> · {p.tag}</h1>
            <div className="text-sm text-slate-600 mt-1">{proj.code} {proj.name} · {proj.customer?.name}</div>
            <div className="text-xs text-slate-500 mt-2">{tx('Order')} {o.orderNo} · {pick(o.family)} · {tx('Template')} {d?.templateCode ?? '—'} · {tx('Compiled')} {fmtDate(d?.compiledAt, true)}</div>
          </div>
          <div className="text-end shrink-0">
            {passportUrl ? <><Qr text={passportUrl} size={110} className="ms-auto border" /><div className="text-[10px] text-slate-500 mt-1">{tx('Digital passport')}</div></> : <div className="text-xs text-slate-500 w-28">{tx('The passport QR appears when quality releases the data book.')}</div>}
          </div>
        </header>

        <Block code="IDENTITY" n={1}>
          <Table head={[tx('Rated current'), tx('Short-circuit'), tx('Voltage'), tx('IP'), tx('Form'), tx('Standard')]} rows={[[`${p.ratedCurrentA} A`, `${p.shortCircuitKa} kA`, p.ratedVoltageV ? `${p.ratedVoltageV} V` : '—', p.ipRating ?? '—', p.formOfSeparation ?? '—', o.family?.standard ?? '—']]} />
        </Block>
        <Block code="DRAWINGS" n={2}>
          <Table head={[tx('Document'), tx('Type'), tx('Rev'), tx('Status'), tx('Customer code'), tx('AFC')]} rows={t.documents.map((x: Any) => [<Mono key="d" className="text-[12px]">{x.document?.docNo}</Mono>, x.document?.type, x.revision, tx(humanize(x.status)), tx(humanize(x.customerCode)), fmtDate(x.afcAt)])} />
        </Block>
        <Block code="ASBUILT" n={3}>
          <Table head={[tx('Pos.'), tx('Item'), tx('Description'), tx('Make'), tx('Serial / lot'), tx('Qty'), tx('Fitted by')]} rows={t.components.map((c: Any) => [c.position ?? '—', <Mono key="i" className="text-[12px]">{c.item.itemNo}</Mono>, pick(c.item, 'description'), c.item.manufacturer?.name ?? '', c.inventoryUnit?.serialNo ?? c.inventoryUnit?.lotNo ?? tx('bulk'), Number(c.quantity), `${c.installedBy?.name ?? ''} ${fmtDate(c.installedAt)}`])} />
        </Block>
        <Block code="CERTS" n={4}>
          <Table head={[tx('Certificate'), tx('Type'), tx('Issuer'), tx('Issued'), tx('For')]} rows={certs.map((c: Any) => [c.certNo ?? '—', tx(humanize(c.type)), c.issuer ?? '—', fmtDate(c.issuedAt), `${c.item} ${c.unit}`])} />
        </Block>
        <Block code="INSPECTION" n={5}>
          <Table head={[tx('Op'), tx('Check'), tx('Result'), tx('Value'), tx('By'), tx('Verified')]} rows={checks.map((r: Any) => [r.op.opNo, `${r.checkpoint?.code ?? ''} ${pick(r.checkpoint)}`, tx(humanize(r.result)), r.valueNum != null ? `${r.valueNum} ${r.unit ?? r.checkpoint?.unit ?? ''}` : r.valueText ?? '', r.performedBy?.name ?? '', r.verifiedBy?.name ?? (r.op.verifiedBy?.name && r.op.isHoldPoint ? r.op.verifiedBy.name : '')])} />
        </Block>
        <Block code="TORQUE" n={6}>
          <Table head={[tx('Joint'), tx('Target'), tx('Actual'), tx('Attempt'), tx('Result'), tx('Tool'), tx('By')]} rows={t.torque.map((r: Any) => [r.jointRef, `${r.targetNm} Nm ±${r.toleranceP}%`, `${r.actualNm} Nm`, r.attempt, tx(humanize(r.result)), r.tool?.assetNo ?? '', r.performedBy?.name ?? ''])} />
        </Block>
        <Block code="WIRING" n={7}>
          <Table head={[tx('Wire'), tx('Result'), tx('Marker'), tx('Checked by'), tx('Time')]} rows={t.wiring.map((w: Any) => [w.wireNo, tx(humanize(w.result)), w.markerOk ? '✓' : '✗', w.checkedBy?.name ?? '', fmtDate(w.createdAt, true)])} />
        </Block>
        <Block code="ROUTINE" n={8}>
          {t.testRuns.map((r: Any) => (
            <div key={r.id} className="mb-3">
              <div className="text-[12.5px] font-semibold mb-1">{r.runNo} · {tx('attempt')} {r.attempt} · {tx(humanize(r.status))} {r.certificateNo && `· ${tx('certificate')} ${r.certificateNo}`} · {r.tester?.name} · {fmtDate(r.completedAt, true)}</div>
              <Table head={[tx('Clause'), tx('Test'), tx('Value'), tx('Result')]} rows={r.testResults.map((x: Any) => [x.testPlanItem.clause, pick(x.testPlanItem), x.valueNum != null ? `${x.valueNum} ${x.testPlanItem.unit ?? ''}` : '', tx(humanize(x.result))])} />
            </div>
          ))}
          {!t.testRuns.length && <p className="text-sm text-slate-500 italic">{tx('Not tested yet')}</p>}
        </Block>
        <Block code="NCR" n={9}>
          <Table head={[tx('NCR'), tx('Title'), tx('Disposition'), tx('Status'), tx('Closed')]} rows={t.ncrs.map((n: Any) => [n.ncrNo, n.title, n.disposition ? tx(humanize(n.disposition)) : '—', tx(humanize(n.status)), fmtDate(n.closedAt)])} />
        </Block>
        <Block code="FAT" n={10}>
          <Table head={[tx('FAT'), tx('Result'), tx('Witness'), tx('Signed'), tx('Punch items')]} rows={t.fat.map((f: Any) => [f.fat.fatNo, tx(humanize(f.result)), f.fat.customerWitness ?? '—', fmtDate(f.fat.witnessSignedAt), f.fat.punchItems.map((x: Any) => `${x.category}: ${x.description} (${tx(humanize(x.status))})`).join('; ') || '—'])} />
        </Block>
        <Block code="CALIBRATION" n={11}>
          <Table head={[tx('Asset'), tx('Instrument'), tx('Calibration due')]} rows={t.tools.map((x: Any) => [x.assetNo, x.name, fmtDate(x.calibrationDue)])} />
        </Block>
        <Block code="DOC" n={12}>
          <p className="text-[12.5px] mb-3">{tx('We declare that this assembly was built to the approved drawings, tested to {{standard}} and inspected to the approved ITP. Every record above was captured at the time of work and signed electronically.', { standard: o.family?.standard ?? 'IEC 62271-200 / IEC 61439' })}</p>
          <Table head={[tx('Signed by'), tx('Role'), tx('Meaning'), tx('Record'), tx('Time'), tx('Hash')]} rows={t.signatures.map((s: Any) => [s.user?.name, s.user?.jobTitle ?? '', tx(humanize(s.meaning)), s.entityType, fmtDate(s.signedAt, true), <Mono key="h" className="text-[10px]">{String(s.recordHash).slice(0, 16)}</Mono>])} />
          {d?.releasedAt && <div className="mt-4 rounded-lg border-2 border-emerald-600 p-3 text-sm"><b>{tx('Released for dispatch')}</b> {tx('by')} {d.releasedBy?.name} · {fmtDate(d.releasedAt, true)}</div>}
        </Block>
        <footer className="text-[10px] text-slate-400 border-t pt-2 flex justify-between"><span>SWG360 · Industry360</span><span>{p.serialNo} · {fmtDate(new Date().toISOString(), true)}</span></footer>
      </article>

      <SignDialog open={signing} onOpenChange={setSigning} title={`${tx('Release')} ${p.serialNo}`}
        meaning={tx('I approve this data book; the panel is released for dispatch and its digital passport is published.')}
        busy={release.isPending} error={signErr} onSign={(pin) => release.mutate(pin, { onError: (e) => { const x = apiProblem(e); setSignErr([x.message, ...x.problems].join(' · ')); } })} />
    </Page>
  );
}

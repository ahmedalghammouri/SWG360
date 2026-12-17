'use client';

/**
 * Shipping preparation and record archive (client steps SH-01..SH-04): after FAT
 * the operator removes temporary fixings, split-shipment components are tagged,
 * the shipping kit is checked, the unit is packed and inspected for damage, the
 * logistics coordinator confirms it ready for shipment, and quality archives the
 * Manufacturing Record and closes the work order.
 */
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Archive, Box, Check, PackageCheck, PackageOpen, ShieldCheck, Tag, Truck, Wrench, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Pager, Problems, Section, StatusPill, usePaged } from '@/components/swg/ui';

type Any = Record<string, any>;
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

function Shipping() {
  const { tx } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const board = useQuery({ queryKey: ['shipping-board'], queryFn: () => api.get<Any>('/shipping/board') });
  const units: Any[] = board.data?.units ?? [];
  const id = sp.get('id') ?? units[0]?.id;
  const unit = units.find((u) => u.id === id);

  const pUnits = usePaged<Any>(units, 10);
  const pArchived = usePaged<Any>(board.data?.archived, 10);
  if (board.isLoading) return <Page><Loading /></Page>;
  return (
    <Page className="max-w-none">
      <PageHeader icon={PackageCheck} eyebrow={tx('Ship')} title={tx('Shipping preparation')}
        subtitle={tx('Temporary fixings removed, split-shipment tags, shipping kit, packing and damage check, then the Manufacturing Record is archived (SH-01..SH-04)')} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Kpi label={tx('Units after FAT')} value={units.filter((u) => !u.shippingPrep).length} tone="info" />
        <Kpi label={tx('In preparation')} value={units.filter((u) => u.shippingPrep?.status === 'IN_PROGRESS').length} tone="progress" />
        <Kpi label={tx('Ready for shipment')} value={units.filter((u) => ['READY_FOR_SHIPMENT', 'RELEASED'].includes(u.shippingPrep?.status)).length} tone="good" />
        <Kpi label={tx('Records archived')} value={(board.data?.archived ?? []).length} tone="muted" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <Section title={tx('Units')} bodyClassName="p-2">
            {!units.length ? <Empty>{tx('No unit after FAT')}</Empty> : <>{pUnits.pageRows.map((u) => (
              <button key={u.id} onClick={() => router.replace(`/shipping?id=${u.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', u.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{u.serialNo}</Mono><StatusPill status={u.shippingPrep?.status ?? 'NOT_STARTED'} /></div>
                <div className="text-xs text-muted-foreground mt-0.5">{u.tag} · {u.productionOrder?.salesOrderLine?.salesOrder?.project?.code}</div>
              </button>
            ))}<Pager paged={pUnits} /></>}
          </Section>
          <Section title={tx('Archived records')} icon={Archive} bodyClassName="p-2">
            {!(board.data?.archived ?? []).length ? <Empty>{tx('Nothing archived yet')}</Empty> : <>{pArchived.pageRows.map((a: Any) => (
              <div key={a.id} className="px-2 py-1.5 text-xs flex items-center justify-between gap-2">
                <span><Mono className="font-semibold">{a.serialNo}</Mono> {a.tag}</span>
                <span className="text-muted-foreground" title={a.dossier?.recordHash}>{fmtDate(a.archivedAt)} · <Mono>{a.dossier?.recordHash?.slice(0, 10) ?? '—'}</Mono></span>
              </div>
            ))}<Pager paged={pArchived} /></>}
          </Section>
        </div>
        {!unit ? <Empty>{tx('Pick a unit')}</Empty> : <UnitPrep u={unit} />}
      </div>
    </Page>
  );
}

function UnitPrep({ u }: { u: Any }) {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const sp: Any | null = u.shippingPrep ?? null;
  const [split, setSplit] = useState(false);
  const [component, setComponent] = useState('');
  const [tagNo, setTagNo] = useState('');
  const [damage, setDamage] = useState(false);
  const [damageNote, setDamageNote] = useState('');
  const [problems, setProblems] = useState<string[] | null>(null);
  const fail = (e: unknown) => { const p = apiProblem(e); setProblems([p.message, ...p.problems]); };

  const open = useAction(() => api.post(`/shipping/panels/${u.id}/open`, { splitShipment: split }), { success: tx('Shipping preparation opened') });
  const temp = useAction(() => api.post(`/shipping/${sp!.id}/remove-temporary`), { success: tx('Temporary fixings removed') });
  const tag = useAction(() => api.post(`/shipping/${sp!.id}/tags`, { component, tagNo: tagNo || undefined }), { success: tx('Component tagged'), onDone: () => { setComponent(''); setTagNo(''); } });
  const kit = useAction((v: { id: string; present: boolean }) => api.post(`/shipping/kit/${v.id}`, { present: v.present }));
  const startPack = useAction(() => api.post(`/shipping/${sp!.id}/packing/start`), { success: tx('Packing started') });
  const donePack = useAction(() => api.post(`/shipping/${sp!.id}/packing/complete`, { packedCorrectly: true, damageFound: damage, damageNote: damageNote || undefined }), { success: tx('Packing completed') });
  const verifyDamage = useAction(() => api.post(`/shipping/${sp!.id}/damage/verify`), { success: tx('Damage repair verified') });
  const ready = useAction(() => api.post(`/shipping/${sp!.id}/ready`), { quiet: true, success: tx('Ready for shipment'), onDone: () => setProblems(null) });
  const archive = useAction(() => api.post<Any>(`/shipping/panels/${u.id}/archive`), { quiet: true, success: tx('Manufacturing Record archived and work order closed'), onDone: () => setProblems(null) });

  const exec = has('production:execute') || has('dispatch:execute');
  const kitItems: Any[] = sp?.shippingKitItems ?? [];
  const Step = ({ n, title, done, children }: { n: string; title: string; done: boolean; children?: React.ReactNode }) => (
    <li className="py-3 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <span className={cn('w-6 h-6 rounded-full grid place-items-center text-[11px] font-bold shrink-0', done ? 'bg-emerald-500/15 text-emerald-700' : 'bg-muted text-muted-foreground')}>{done ? <Check className="w-3.5 h-3.5" /> : n}</span>
        <div className="text-sm font-medium">{title}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </li>
  );

  return (
    <div className="space-y-4 min-w-0">
      <Section title={<span className="flex items-center gap-2"><Mono>{u.serialNo}</Mono><StatusPill status={u.status} />{sp && <StatusPill status={sp.status} />}</span>}>
        <Facts cols={4} items={[
          [tx('Customer tag'), u.tag ?? '—'],
          [tx('Work order'), u.productionOrder?.orderNo ?? '—'],
          [tx('Project'), u.productionOrder?.salesOrderLine?.salesOrder?.project?.code ?? '—'],
          [tx('Coordinator'), sp?.coordinator?.name ?? '—'],
          [tx('Manufacturing Record'), u.dossier ? `${tx(human(u.dossier.status))} · ${u.dossier.completeness ?? 0}%` : '—'],
          [tx('Split shipment'), sp ? (sp.splitShipment ? tx('Yes') : tx('No')) : '—'],
          [tx('Packing'), sp?.packingCompletedAt ? fmtDate(sp.packingCompletedAt, true) : sp?.packingStartedAt ? tx('In progress') : '—'],
          [tx('Ready since'), fmtDate(sp?.readyAt, true)],
        ]} />
      </Section>
      {problems && <Problems title={problems[0]} problems={problems.slice(1)} />}

      {!sp ? (
        <Section title={tx('Open shipping preparation')} icon={PackageOpen}>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />{tx('Split shipment (components shipped loose)')}</label>
            {has('dispatch:execute') && <Button onClick={() => open.mutate()} disabled={open.isPending}><PackageOpen className="w-4 h-4" />{tx('Open', { context: 'action' })}</Button>}
          </div>
        </Section>
      ) : (
        <Section title={tx('Shipping preparation steps')} icon={Truck}>
          <ul className="divide-y">
            <Step n="1" title={tx('Remove temporary fixings and transport aids (SH-01)')} done={!!sp.tempRemoved}>
              {sp.tempRemoved ? <span className="text-xs text-muted-foreground">{fmtDate(sp.tempRemovedAt, true)}</span> : exec && <Button size="sm" onClick={() => temp.mutate()}><Wrench className="w-4 h-4" />{tx('Done')}</Button>}
            </Step>
            {sp.splitShipment && (
              <Step n="2" title={tx('Tag split-shipment components (SH-02)')} done={(sp.splitShipmentTags ?? []).length > 0}>
                <div className="flex flex-wrap gap-1.5 items-center">
                  {(sp.splitShipmentTags ?? []).map((t: Any) => <span key={t.id} className="text-xs rounded border px-1.5 py-0.5"><Tag className="w-3 h-3 inline me-1" />{t.component} <Mono>{t.tagNo}</Mono></span>)}
                  {exec && sp.status === 'IN_PROGRESS' && <><Input className="h-8 w-40" placeholder={tx('Component')} value={component} onChange={(e) => setComponent(e.target.value)} /><Input className="h-8 w-32" placeholder={tx('Tag no. (auto)')} value={tagNo} onChange={(e) => setTagNo(e.target.value)} /><Button size="sm" variant="outline" disabled={!component.trim()} onClick={() => tag.mutate()}>{tx('Tag')}</Button></>}
                </div>
              </Step>
            )}
            <Step n="3" title={tx('Shipping kit complete')} done={kitItems.filter((k) => k.isRequired).every((k) => k.isPresent)}>
              <ul className="space-y-1 w-full sm:w-auto">
                {kitItems.map((k) => (
                  <li key={k.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" disabled={!exec || sp.status !== 'IN_PROGRESS'} checked={!!k.isPresent} onChange={(e) => kit.mutate({ id: k.id, present: e.target.checked })} />
                    <span>{tx(k.description)}</span>{k.isRequired && <span className="text-[10px] text-muted-foreground">({tx('required')})</span>}
                  </li>
                ))}
              </ul>
            </Step>
            <Step n="4" title={tx('Pack and check for damage (SH-03)')} done={!!sp.packingCompletedAt}>
              {!sp.packingStartedAt ? exec && <Button size="sm" onClick={() => startPack.mutate()}><Box className="w-4 h-4" />{tx('Start packing')}</Button>
                : !sp.packingCompletedAt ? exec && (
                  <>
                    <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={damage} onChange={(e) => setDamage(e.target.checked)} />{tx('Damage found')}</label>
                    {damage && <Input className="h-8 w-56" placeholder={tx('Describe the damage')} value={damageNote} onChange={(e) => setDamageNote(e.target.value)} />}
                    <Button size="sm" onClick={() => donePack.mutate()}><PackageCheck className="w-4 h-4" />{tx('Packing complete')}</Button>
                  </>)
                  : sp.damageFound ? <span className="flex items-center gap-2 text-sm text-rose-600"><X className="w-4 h-4" />{sp.damageNote ?? tx('Damage found')}{has('quality:write') && <Button size="sm" variant="outline" onClick={() => verifyDamage.mutate()}>{tx('Repair verified')}</Button>}</span>
                    : <span className="text-xs text-muted-foreground">{fmtDate(sp.packingCompletedAt, true)}</span>}
            </Step>
            <Step n="5" title={tx('Ready for shipment')} done={['READY_FOR_SHIPMENT', 'RELEASED'].includes(sp.status)}>
              {sp.status === 'IN_PROGRESS' && has('dispatch:execute') && <Button size="sm" onClick={() => ready.mutate(undefined, { onError: fail })}><Truck className="w-4 h-4" />{tx('Confirm ready')}</Button>}
            </Step>
            <Step n="6" title={tx('Archive the Manufacturing Record and close the work order (SH-04)')} done={!!u.archivedAt}>
              {!u.archivedAt && ['READY_FOR_SHIPMENT', 'RELEASED'].includes(sp.status) && has('quality:approve') && <Button size="sm" onClick={() => archive.mutate(undefined, { onError: fail })}><ShieldCheck className="w-4 h-4" />{tx('Archive record')}</Button>}
            </Step>
          </ul>
        </Section>
      )}

      {u.dossier && (
        <Section title={tx('Manufacturing Record')}>
          <DataTable dense rows={[u.dossier]} columns={[
            { key: 'status', header: tx('Status'), cell: (d) => <StatusPill status={d.status} /> },
            { key: 'completeness', header: tx('Complete'), align: 'end', cell: (d) => `${d.completeness ?? 0}%` },
            { key: 'recordHash', header: tx('Record hash'), cell: (d) => <Mono className="text-xs">{d.recordHash ?? '—'}</Mono> },
            { key: 'open', header: '', align: 'end', cell: () => <a className="text-sm text-brand-700 dark:text-brand-300" href={`/databook/${u.id}`}>{tx('Open', { context: 'action' })}</a> },
          ]} />
        </Section>
      )}
    </div>
  );
}

export default function ShippingPage() {
  return <Suspense fallback={<Loading />}><Shipping /></Suspense>;
}

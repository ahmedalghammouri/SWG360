'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Check, ClipboardList, FileSignature, Plus, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Empty, Facts, Loading, Mono, Page, PageHeader, Section, SignDialog, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const rows = (res: string, params: Record<string, unknown>) => api.get(`/data/${res}`, { params: { pageSize: 100, ...params } }).then((d) => rowsOf<Any>(d));

function Fat() {
  const { tx } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const fats = useQuery({ queryKey: ['fats'], queryFn: () => rows('fat-events', { sort: 'scheduledAt:desc' }) });
  const id = sp.get('id') ?? fats.data?.[0]?.id;
  const fat = fats.data?.find((f) => f.id === id);
  const panels = useQuery({ queryKey: ['fat-panels', id], enabled: !!id, queryFn: () => rows('fat-panels', { fatId: id }) });
  const punch = useQuery({ queryKey: ['punch', id], enabled: !!id, queryFn: () => rows('punch-items', { fatId: id, sort: 'itemNo:asc' }) });
  const orderPanels = useQuery({ queryKey: ['order-panels', fat?.productionOrderId], enabled: !!fat?.productionOrderId, queryFn: () => rows('panel-units', { productionOrderId: fat!.productionOrderId, sort: 'serialNo:asc' }) });

  const [desc, setDesc] = useState('');
  const [cat, setCat] = useState('B');
  const [punchPanel, setPunchPanel] = useState('');
  const [witness, setWitness] = useState('');
  const [minutes, setMinutes] = useState('');
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);

  const result = useAction((v: { panelId: string; result: 'PASS' | 'FAIL' }) => api.post(`/test/fat/${id}/result`, v), { success: tx('Witnessed result recorded') });
  const addPunch = useAction(() => api.post(`/test/fat/${id}/punch`, { description: desc, category: cat, panelId: punchPanel || undefined }), { success: tx('Punch item added'), onDone: () => setDesc('') });
  const closePunch = useAction((pid: string) => api.post(`/test/punch/${pid}/close`), { success: tx('Punch item closed') });
  const close = useAction((pin: string) => api.post<Any>(`/test/fat/${id}/close`, { pin, witness: witness || undefined, minutes: minutes || undefined }), { quiet: true, success: (r) => `${r.fatNo} · ${r.status}`, onDone: () => setSigning(false) });

  if (fats.isLoading) return <Page><Loading /></Page>;
  const canRun = has('test:execute');
  const live = fat && ['SCHEDULED', 'IN_PROGRESS'].includes(fat.status) && canRun;
  const resultOf = new Map((panels.data ?? []).map((p) => [p.panelId, p.result]));
  const openA = (punch.data ?? []).filter((p) => p.status === 'OPEN' && p.category === 'A').length;

  return (
    <Page className="max-w-none">
      <PageHeader icon={BadgeCheck} title={tx('Factory acceptance')} subtitle={tx('Customer-witnessed FAT: results per panel, punch list by category, and a signed witness record')} />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Section title={tx('FAT events')} bodyClassName="p-2">
          {!fats.data?.length ? <Empty>{tx('No FAT scheduled')}</Empty> : fats.data.map((f) => (
            <button key={f.id} onClick={() => router.replace(`/fat?id=${f.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', f.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
              <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{f.fatNo}</Mono><StatusPill status={f.status} /></div>
              <div className="text-xs text-muted-foreground mt-0.5">{f.project?.code} · {f.productionOrder?.orderNo ?? '—'} · {fmtDate(f.scheduledAt)}</div>
            </button>
          ))}
        </Section>

        {!fat ? <Empty>{tx('Pick a FAT')}</Empty> : (
          <div className="space-y-4 min-w-0">
            <Section title={<span className="flex items-center gap-2"><Mono>{fat.fatNo}</Mono><StatusPill status={fat.status} /></span>} actions={live && <Button onClick={() => { setSignErr(null); setSigning(true); }}><FileSignature className="w-4 h-4" />{tx('Close with witness signature')}</Button>}>
              <Facts items={[
                [tx('Project'), `${fat.project?.code ?? ''} ${fat.project?.name ?? ''}`],
                [tx('Order'), fat.productionOrder?.orderNo ?? '—'],
                [tx('Scheduled'), fmtDate(fat.scheduledAt, true)],
                [tx('Lead'), fat.lead?.name ?? '—'],
                [tx('Customer witness'), fat.customerWitness ?? '—'],
                [tx('Witness signed'), fmtDate(fat.witnessSignedAt, true)],
              ]} cols={3} />
              {fat.minutes && <p className="mt-3 text-sm rounded-lg bg-muted/50 p-3">{fat.minutes}</p>}
            </Section>

            <Section title={tx('Panels witnessed')} icon={ClipboardList}>
              {!orderPanels.data?.length ? <Empty>{tx('No panels on this order')}</Empty> : (
                <ul className="divide-y">
                  {orderPanels.data.map((p) => {
                    const res = resultOf.get(p.id);
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div><Mono className="font-semibold">{p.serialNo}</Mono> <span className="text-sm text-muted-foreground">{p.tag}</span> <StatusPill status={p.status} className="ms-2" /></div>
                        <div className="flex items-center gap-2">
                          {res && <StatusPill status={res} />}
                          {live && (
                            <>
                              <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => result.mutate({ panelId: p.id, result: 'PASS' })}><Check className="w-4 h-4" />{tx('Pass')}</Button>
                              <Button size="sm" variant="outline" className="text-rose-700" onClick={() => result.mutate({ panelId: p.id, result: 'FAIL' })}><X className="w-4 h-4" />{tx('Fail')}</Button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            <Section title={tx('Punch list')} subtitle={tx('Category A blocks acceptance; B and C are closed after FAT under the punch list')}>
              {!punch.data?.length ? <p className="text-sm text-muted-foreground">{tx('No punch items')}</p> : (
                <ul className="divide-y mb-3">
                  {punch.data.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="flex items-start gap-3">
                        <span className={cn('mt-0.5 w-6 h-6 rounded-md grid place-items-center text-xs font-bold', p.category === 'A' ? 'bg-rose-500/15 text-rose-600' : p.category === 'B' ? 'bg-amber-500/15 text-amber-600' : 'bg-muted')}>{p.category}</span>
                        <div><div className="text-sm">{p.itemNo}. {p.description}</div><div className="text-xs text-muted-foreground">{p.panel?.serialNo ?? tx('whole order')}{p.closedAt ? ` · ${tx('closed')} ${fmtDate(p.closedAt)}` : ''}</div></div>
                      </div>
                      <div className="flex items-center gap-2"><StatusPill status={p.status} />{p.status === 'OPEN' && canRun && <Button size="sm" variant="outline" onClick={() => closePunch.mutate(p.id)}>{tx('Close')}</Button>}</div>
                    </li>
                  ))}
                </ul>
              )}
              {live && (
                <div className="flex flex-wrap gap-2 items-center">
                  <Input className="flex-1 min-w-[240px]" placeholder={tx('Describe the punch item')} value={desc} onChange={(e) => setDesc(e.target.value)} />
                  <SelectMenu size="md" value={cat} onValueChange={setCat} options={['A', 'B', 'C'].map((c) => ({ value: c, label: `${tx('Category')} ${c}` }))} />
                  <SelectMenu size="md" value={punchPanel} onValueChange={setPunchPanel} options={[{ value: '', label: tx('Whole order') }, ...(orderPanels.data ?? []).map((p) => ({ value: p.id, label: p.serialNo }))]} />
                  <Button disabled={!desc.trim() || addPunch.isPending} onClick={() => addPunch.mutate()}><Plus className="w-4 h-4" />{tx('Add')}</Button>
                </div>
              )}
            </Section>

            {live && (
              <Section title={tx('Witness record')}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input placeholder={tx('Customer witness name and company')} value={witness} onChange={(e) => setWitness(e.target.value)} />
                  <Textarea rows={2} placeholder={tx('Minutes of the FAT')} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
                </div>
                {openA > 0 && <p className="mt-2 text-sm text-rose-600">{openA} {tx('category A item(s) open: closing now records the FAT as failed.')}</p>}
              </Section>
            )}
          </div>
        )}
      </div>

      <SignDialog open={signing} onOpenChange={setSigning} title={`${tx('Close')} ${fat?.fatNo ?? ''}`}
        meaning={tx('I witnessed this factory acceptance test with the customer; the results and punch list are as recorded.')}
        busy={close.isPending} error={signErr} onSign={(pin) => close.mutate(pin, { onError: (e) => setSignErr(apiProblem(e).message) })} />
    </Page>
  );
}

export default function FatPage() {
  return <Suspense fallback={<Loading />}><Fat /></Suspense>;
}

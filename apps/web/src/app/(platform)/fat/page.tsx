'use client';

/**
 * Factory acceptance (client steps FAT-01..FAT-03, CA-01..CA-02): units approved
 * at IQI are scheduled for a customer-witnessed FAT-1; findings are raised per
 * unit and department, corrected, and verified by someone other than the person
 * who corrected them; FAT-2 is scheduled only when every finding is verified and
 * every NCR is closed. Closing a round needs the witness record and a signature.
 */
import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CalendarPlus, Check, ClipboardList, FileSignature, Gauge, Play, Plus, RotateCcw, Wrench, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Pager, Problems, Section, SignDialog, StatusPill, usePaged } from '@/components/swg/ui';

type Any = Record<string, any>;
const DEPTS = ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY', 'ENGINEERING'];
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const inDays = (n: number) => { const d = new Date(Date.now() + n * 86400000); d.setHours(10, 0, 0, 0); return d.toISOString().slice(0, 16); };

function Fat() {
  const { tx } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const board = useQuery({ queryKey: ['fat-board'], queryFn: () => api.get<Any>('/fat/board') });
  const events: Any[] = board.data?.events ?? [];
  const ready: Any[] = board.data?.ready ?? [];
  const id = sp.get('id') ?? events.find((e) => ['IN_PROGRESS', 'SCHEDULED'].includes(e.status))?.id ?? events[0]?.id;
  const fat = events.find((f) => f.id === id);
  const fat2Of = useMemo(() => new Map(events.filter((e) => e.previousFat).map((e) => [e.previousFat.fatNo, e])), [events]);

  const [pick, setPick] = useState<string[]>([]);
  const [when, setWhen] = useState(inDays(3));
  const [witnessNew, setWitnessNew] = useState('');
  const canRun = has('test:execute');
  const schedule = useAction(() => {
    const units = ready.filter((u) => pick.includes(u.id));
    return api.post<Any>('/fat', { projectId: units[0]?.productionOrder?.salesOrderLine?.salesOrder?.projectId, productionOrderId: units[0]?.productionOrderId, panelIds: pick, scheduledAt: new Date(when).toISOString(), customerWitness: witnessNew || undefined });
  }, { success: (r) => `${r.fatNo} ${tx('scheduled')}`, onDone: (r) => { setPick([]); router.replace(`/fat?id=${r.id}`); } });

  const pEvents = usePaged<Any>(events, 10);
  const pReady = usePaged<Any>(ready, 10);
  if (board.isLoading) return <Page><Loading /></Page>;
  const projectOfPick = ready.find((u) => u.id === pick[0])?.productionOrder?.salesOrderLine?.salesOrder?.projectId;

  return (
    <Page className="max-w-none">
      <PageHeader icon={BadgeCheck} eyebrow={tx('Prove')} title={tx('Factory acceptance')}
        info={tx('Customer-witnessed FAT-1, findings by department with corrective action and independent verification, then FAT-2')} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Kpi label={tx('Units ready for FAT')} value={ready.length} tone={ready.length ? 'warn' : 'muted'} />
        <Kpi label={tx('FATs scheduled or running')} value={events.filter((e) => ['SCHEDULED', 'IN_PROGRESS'].includes(e.status)).length} tone="info" />
        <Kpi label={tx('Open findings')} value={events.reduce((a, e) => a + (e.punchItems ?? []).filter((p: Any) => !['VERIFIED', 'CLOSED'].includes(p.status)).length, 0)} tone="warn" />
        <Kpi label={tx('First-time pass')} value={`${events.filter((e) => e.round === 1 && e.status === 'PASSED').length}/${events.filter((e) => e.round === 1 && ['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'].includes(e.status)).length}`} tone="good" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <Section title={tx('Ready for FAT')} icon={CalendarPlus} info={tx('Approved at IQI')}>
            {!ready.length ? <p className="text-sm text-muted-foreground">{tx('No unit waiting for FAT')}</p> : (
              <>
                <ul className="space-y-1 mb-3">
                  {<>{pReady.pageRows.map((u) => {
                    const other = projectOfPick && u.productionOrder?.salesOrderLine?.salesOrder?.projectId !== projectOfPick;
                    return (
                      <li key={u.id}>
                        <label className={cn('flex items-center gap-2 text-sm', other && 'opacity-40')}>
                          <input type="checkbox" disabled={!!other || !canRun} checked={pick.includes(u.id)} onChange={(e) => setPick(e.target.checked ? [...pick, u.id] : pick.filter((x) => x !== u.id))} />
                          <Mono className="font-semibold">{u.serialNo}</Mono><span className="text-xs text-muted-foreground truncate">{u.tag}</span>
                        </label>
                      </li>
                    );
                  })}<Pager paged={pReady} /></>}
                </ul>
                {canRun && (
                  <div className="space-y-2">
                    <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                    <Input placeholder={tx('Customer witness name and company')} value={witnessNew} onChange={(e) => setWitnessNew(e.target.value)} />
                    <Button className="w-full" disabled={!pick.length || schedule.isPending} onClick={() => schedule.mutate()}><CalendarPlus className="w-4 h-4" />{tx('Schedule FAT-1 for {{n}} unit(s)', { n: pick.length })}</Button>
                  </div>
                )}
              </>
            )}
          </Section>
          <Section title={tx('FAT events')} bodyClassName="p-2">
            {!events.length ? <Empty>{tx('No FAT scheduled')}</Empty> : <>{pEvents.pageRows.map((f) => (
              <button key={f.id} onClick={() => router.replace(`/fat?id=${f.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', f.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5"><Mono className="font-semibold">{f.fatNo}</Mono><span className="text-[10px] rounded bg-muted px-1.5 py-0.5 font-semibold">FAT-{f.round ?? 1}</span></span><StatusPill status={f.status} /></div>
                <div className="text-xs text-muted-foreground mt-0.5">{f.project?.code} · {(f.fatPanels ?? []).map((p: Any) => p.panel?.serialNo).join(', ') || '—'} · {fmtDate(f.scheduledAt)}</div>
              </button>
            ))}<Pager paged={pEvents} /></>}
          </Section>
        </div>

        {!fat ? <Empty>{tx('Pick a FAT')}</Empty> : <FatDetail fat={fat} fat2={fat2Of.get(fat.fatNo)} canRun={canRun} />}
      </div>
    </Page>
  );
}

function FatDetail({ fat, fat2, canRun }: { fat: Any; fat2?: Any; canRun: boolean }) {
  const { tx, pick } = useTx();
  const router = useRouter();
  const id = fat.id;
  const [desc, setDesc] = useState('');
  const [cat, setCat] = useState('B');
  const [dept, setDept] = useState('ELECTRICAL');
  const [panelId, setPanelId] = useState('');
  const [ncr, setNcr] = useState(false);
  const [ca, setCa] = useState<Record<string, string>>({});
  const [witness, setWitness] = useState(fat.customerWitness ?? '');
  const [minutes, setMinutes] = useState('');
  const [accepted, setAccepted] = useState(true);
  const [when2, setWhen2] = useState(inDays(5));
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[] | null>(null);

  const start = useAction(() => api.post(`/fat/${id}/start`), { success: tx('FAT started') });
  const result = useAction((v: { panelId: string; result: 'PASS' | 'FAIL' }) => api.post(`/test/fat/${id}/result`, v), { success: tx('Witnessed result recorded') });
  // FAT tests from the family's FAT database (IEC 62271-200 routine tests and CTQs); a PASS needs a passed run.
  const tests = useAction((panelId: string) => api.post<Any>('/test/runs', { panelId }), { success: (r) => `${r.runNo}: ${tx('enter the measured values')}`, onDone: (r) => router.push(`/test/runs/${r.id}`) });
  const addPunch = useAction(() => api.post(`/test/fat/${id}/punch`, { description: desc, category: cat, department: dept, panelId: panelId || undefined, ncr: ncr || undefined }), { success: tx('Finding added'), onDone: () => { setDesc(''); setNcr(false); } });
  const action = useAction((v: { id: string; correctiveAction: string }) => api.post(`/fat/findings/${v.id}/action`, { correctiveAction: v.correctiveAction }), { success: tx('Corrective action recorded') });
  const verify = useAction((v: { id: string; ok: boolean }) => api.post(`/fat/findings/${v.id}/verify`, { ok: v.ok, note: v.ok ? undefined : tx('Not acceptable at verification') }), { success: tx('Verification recorded') });
  const close = useAction((pin: string) => api.post<Any>(`/test/fat/${id}/close`, { pin, witness: witness || undefined, minutes: minutes || undefined, customerAccepted: accepted }), { quiet: true, success: (r) => `${r.fatNo} · ${tx(human(r.status))}`, onDone: () => setSigning(false) });
  const fat2Go = useAction(() => api.post<Any>(`/fat/${id}/fat2`, { scheduledAt: new Date(when2).toISOString(), customerWitness: witness || undefined }), { quiet: true, success: (r) => `${r.fatNo} ${tx('scheduled')}`, onDone: (r) => { setProblems(null); router.replace(`/fat?id=${r.id}`); } });

  const live = fat.status === 'IN_PROGRESS' && canRun;
  const closed = ['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'].includes(fat.status);
  const punch: Any[] = fat.punchItems ?? [];
  const openA = punch.filter((p) => !['VERIFIED', 'CLOSED'].includes(p.status) && p.category === 'A').length;
  const needFat2 = fat.round === 1 && ['PASSED_WITH_PUNCH', 'FAILED'].includes(fat.status) && !fat2;

  return (
    <div className="space-y-4 min-w-0">
      <Section title={<span className="flex items-center gap-2"><Mono>{fat.fatNo}</Mono><span className="text-[10px] rounded bg-muted px-1.5 py-0.5 font-semibold">FAT-{fat.round ?? 1}</span><StatusPill status={fat.status} /></span>}
        actions={
          <div className="flex gap-2">
            {canRun && fat.status === 'SCHEDULED' && <Button size="sm" onClick={() => start.mutate()}><Play className="w-4 h-4" />{tx('Start FAT')}</Button>}
            {live && <Button size="sm" onClick={() => { setSignErr(null); setSigning(true); }}><FileSignature className="w-4 h-4" />{tx('Close with witness signature')}</Button>}
            {fat2 && <Button size="sm" variant="outline" onClick={() => router.replace(`/fat?id=${fat2.id}`)}>{fat2.fatNo} (FAT-2)</Button>}
          </div>
        }>
        <Facts cols={3} items={[
          [tx('Project'), <span key="p"><Mono>{fat.project?.code ?? ''}</Mono> <bdi>{pick(fat.project)}</bdi></span>],
          [tx('Scheduled'), fmtDate(fat.scheduledAt, true)],
          [tx('Lead'), fat.lead?.name ?? '—'],
          [tx('Customer witness'), fat.customerWitness ?? '—'],
          [tx('Witness signed'), fmtDate(fat.witnessSignedAt, true)],
          [tx('Customer accepted'), fat.customerAccepted == null ? '—' : fat.customerAccepted ? tx('Yes') : tx('No')],
          [tx('Previous round'), fat.previousFat?.fatNo ?? '—'],
          [tx('Started'), fmtDate(fat.startedAt, true)],
          [tx('Completed'), fmtDate(fat.completedAt, true)],
        ]} />
        {fat.minutes && <p className="mt-3 text-sm rounded-lg bg-muted/50 p-3">{fat.minutes}</p>}
      </Section>

      {needFat2 && canRun && (
        <Section title={tx('FAT-2')} icon={RotateCcw} info={tx('Allowed once every finding is corrected and verified and every NCR is closed')}>
          {problems && <div className="mb-3"><Problems title={problems[0]} problems={problems.slice(1)} /></div>}
          <div className="flex flex-wrap gap-2">
            <Input type="datetime-local" className="w-56" value={when2} onChange={(e) => setWhen2(e.target.value)} />
            <Button onClick={() => fat2Go.mutate(undefined, { onError: (e) => { const p = apiProblem(e); setProblems([p.message, ...p.problems]); } })}><CalendarPlus className="w-4 h-4" />{tx('Schedule FAT-2')}</Button>
          </div>
        </Section>
      )}

      <Section title={tx('Units witnessed')} icon={ClipboardList}>
        {!fat.fatPanels?.length ? <Empty>{tx('No unit on this FAT')}</Empty> : (
          <ul className="divide-y">
            {fat.fatPanels.map((fp: Any) => (
              <li key={fp.id} className="flex items-center justify-between gap-3 py-2.5">
                <div><Mono className="font-semibold">{fp.panel?.serialNo}</Mono> <span className="text-sm text-muted-foreground">{fp.panel?.tag}</span> <StatusPill status={fp.panel?.status} className="ms-2" /></div>
                <div className="flex items-center gap-2">
                  {fp.result && <StatusPill status={fp.result} />}
                  {live && (
                    <>
                      <Button size="sm" variant="outline" disabled={tests.isPending} onClick={() => tests.mutate(fp.panelId ?? fp.panel?.id)} title={tx('Record the measured values of the FAT test database')}><Gauge className="w-4 h-4" />{tx('FAT tests')}</Button>
                      <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => result.mutate({ panelId: fp.panelId ?? fp.panel?.id, result: 'PASS' })}><Check className="w-4 h-4" />{tx('Pass')}</Button>
                      <Button size="sm" variant="outline" className="text-rose-700" onClick={() => result.mutate({ panelId: fp.panelId ?? fp.panel?.id, result: 'FAIL' })}><X className="w-4 h-4" />{tx('Fail')}</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={tx('Findings')} icon={Wrench} info={tx('Category A blocks acceptance. Each finding goes to its department, is corrected, then verified by another person')}>
        {!punch.length ? <p className="text-sm text-muted-foreground">{tx('No findings')}</p> : (
          <ul className="divide-y mb-3">
            {punch.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className={cn('mt-0.5 w-6 h-6 rounded-md grid place-items-center text-xs font-bold shrink-0', p.category === 'A' ? 'bg-rose-500/15 text-rose-600' : p.category === 'B' ? 'bg-amber-500/15 text-amber-600' : 'bg-muted')}>{p.category}</span>
                    <div className="min-w-0">
                      <div className="text-sm">{p.itemNo}. {p.description}</div>
                      <div className="text-xs text-muted-foreground">{p.panel?.serialNo ?? tx('whole order')}{p.department ? ` · ${tx(human(p.department))}` : ''}{p.ncr ? ` · ${p.ncr.ncrNo} (${tx(human(p.ncr.status))})` : ''}</div>
                      {p.correctiveAction && <div className="text-xs mt-1 whitespace-pre-line"><b>{tx('Corrective action')}:</b> {p.correctiveAction}{p.actionBy ? ` — ${p.actionBy.name} ${fmtDate(p.actionAt)}` : ''}</div>}
                      {p.verifiedBy && <div className="text-xs text-emerald-700 mt-0.5">{tx('Verified by')} {p.verifiedBy.name} · {fmtDate(p.verifiedAt)}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0"><StatusPill status={p.status} /></div>
                </div>
                {canRun && ['OPEN', 'REOPENED'].includes(p.status) && (
                  <div className="mt-2 flex gap-2 ms-9">
                    <Input className="h-8" placeholder={tx('Corrective action taken')} value={ca[p.id] ?? ''} onChange={(e) => setCa({ ...ca, [p.id]: e.target.value })} />
                    <Button size="sm" variant="outline" disabled={!ca[p.id]?.trim()} onClick={() => action.mutate({ id: p.id, correctiveAction: ca[p.id].trim() })}>{tx('Record')}</Button>
                  </div>
                )}
                {canRun && p.status === 'ACTION_DONE' && (
                  <div className="mt-2 flex gap-2 ms-9">
                    <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => verify.mutate({ id: p.id, ok: true })}><Check className="w-4 h-4" />{tx('Verified')}</Button>
                    <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => verify.mutate({ id: p.id, ok: false })}><RotateCcw className="w-4 h-4" />{tx('Reopen')}</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {live && (
          <div className="flex flex-wrap gap-2 items-center">
            <Input className="flex-1 min-w-[240px]" placeholder={tx('Describe the finding')} value={desc} onChange={(e) => setDesc(e.target.value)} />
            <SelectMenu size="md" value={cat} onValueChange={setCat} options={['A', 'B', 'C'].map((c) => ({ value: c, label: `${tx('Category')} ${c}` }))} />
            <SelectMenu size="md" value={dept} onValueChange={setDept} options={DEPTS.map((d) => ({ value: d, label: tx(human(d)) }))} />
            <SelectMenu size="md" value={panelId} onValueChange={setPanelId} options={[{ value: '', label: tx('Whole order') }, ...(fat.fatPanels ?? []).map((fp: Any) => ({ value: fp.panelId ?? fp.panel?.id, label: fp.panel?.serialNo }))]} />
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={ncr} onChange={(e) => setNcr(e.target.checked)} />{tx('Raise NCR')}</label>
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
          <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />{tx('The customer accepts the units (subject to open findings)')}</label>
          {openA > 0 && <p className="mt-2 text-sm text-rose-600">{openA} {tx('category A item(s) open: closing now records the FAT as failed.')}</p>}
        </Section>
      )}
      {closed && !needFat2 && !fat2 && fat.round === 1 && fat.status === 'PASSED' && <p className="text-sm text-emerald-700">{tx('Passed without findings: no FAT-2 needed.')}</p>}

      <SignDialog open={signing} onOpenChange={setSigning} title={`${tx('Close')} ${fat.fatNo}`}
        meaning={tx('I witnessed this factory acceptance test with the customer; the results and findings are as recorded.')}
        busy={close.isPending} error={signErr} onSign={(pin) => close.mutate(pin, { onError: (e) => setSignErr(apiProblem(e).message) })} />
    </div>
  );
}

export default function FatPage() {
  return <Suspense fallback={<Loading />}><Fat /></Suspense>;
}

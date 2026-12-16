'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, Check, FileSignature, FlaskConical, Gauge, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, humanize, rowsOf, useCrumb, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Facts, Loading, Mono, Page, PageHeader, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;

const limitText = (i: Any) =>
  i.lowerLimit != null && i.upperLimit != null ? `${i.lowerLimit} – ${i.upperLimit}` : i.upperLimit != null ? `≤ ${i.upperLimit}` : i.lowerLimit != null ? `≥ ${i.lowerLimit}` : i.expectedText ?? '';

export default function TestRunPage() {
  const { id } = useParams<{ id: string }>();
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const run = useQuery({ queryKey: ['test-run', id], queryFn: () => api.get<Any>(`/test/runs/${id}`) });
  const tools = useQuery({ queryKey: ['tools'], queryFn: () => api.get('/data/tools', { params: { pageSize: 100, sort: 'assetNo:asc' } }).then((d) => rowsOf<Any>(d)) });
  useCrumb(id, run.data?.runNo);
  const [values, setValues] = useState<Record<string, string>>({});
  const [toolOf, setToolOf] = useState<Record<string, string>>({});
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);

  const record = useAction((v: { r: Any; pass?: boolean }) => api.post<Any>(`/test/results/${v.r.id}`, {
    valueNum: values[v.r.id] !== undefined && values[v.r.id] !== '' ? Number(values[v.r.id]) : undefined, pass: v.pass, toolId: toolOf[v.r.id] || undefined,
  }), { success: (r) => (r.ncr ? `${tx('Fail recorded')} · ${r.ncr.ncrNo} ${tx('opened')}` : tx('Reading recorded')) });
  const complete = useAction((pin: string) => api.post<Any>(`/test/runs/${id}/complete`, { pin }), {
    quiet: true, success: (r) => (r.status === 'PASSED' ? `${tx('Passed')} · ${r.certificateNo}` : tx('Run closed as failed')), onDone: () => setSigning(false),
  });

  if (run.isLoading) return <Page><Loading /></Page>;
  if (run.error || !run.data) return <Page><Problems title={apiProblem(run.error).message} /></Page>;
  const r = run.data;
  const live = r.status === 'IN_PROGRESS' && has('test:execute');
  const done = r.testResults.filter((x: Any) => x.result !== 'PENDING').length;
  const fails = r.testResults.filter((x: Any) => x.result === 'FAIL').length;

  return (
    <Page>
      <PageHeader
        icon={FlaskConical}
        eyebrow={<Link href="/test" className="hover:underline">{tx('Test bay')}</Link>}
        title={<span className="flex items-center gap-3"><Mono className="text-xl">{r.runNo}</Mono><StatusPill status={r.status} /></span>}
        subtitle={`${r.testPlan.code} v${r.testPlan.version} · ${r.testPlan.title}`}
        actions={live && <Button onClick={() => { setSignErr(null); setSigning(true); }}><FileSignature className="w-4 h-4" />{tx('Sign and close run')}</Button>}
      />
      <Section>
        <Facts cols={6} items={[
          [tx('Panel'), <Link key="p" href={`/station/traveler/${r.panel.id}`} className="hover:underline"><Mono>{r.panel.serialNo}</Mono> {r.panel.tag}</Link>],
          [tx('Order'), <Mono key="o">{r.panel.productionOrder?.orderNo}</Mono>],
          [tx('Attempt'), r.attempt],
          [tx('Tester'), r.tester?.name],
          [tx('Ambient'), `${r.ambientC ?? '—'} °C · ${r.humidityPct ?? '—'} %RH`],
          [tx('HV permit'), r.permit ? <Mono key="pm">{r.permit.permitNo}</Mono> : '—'],
          [tx('Progress'), `${done}/${r.testResults.length}`],
          [tx('Failures'), <span key="f" className={fails ? 'text-rose-600 font-semibold' : ''}>{fails}</span>],
          [tx('Started'), fmtDate(r.startedAt, true)],
          [tx('Completed'), fmtDate(r.completedAt, true)],
          [tx('Certificate'), r.certificateNo ? <Mono key="c">{r.certificateNo}</Mono> : '—'],
          [tx('Standard'), r.testPlan.standard],
        ]} />
      </Section>

      <Section title={tx('Test items')} subtitle={tx('A value outside the limits fails the item and opens an NCR with a hold on the panel')} bodyClassName="p-0">
        <div className="divide-y">
          {r.testResults.map((x: Any) => {
            const i = x.testPlanItem;
            const numeric = i.lowerLimit != null || i.upperLimit != null;
            const instruments = (tools.data ?? []).filter((t) => !i.instrumentType || t.type === i.instrumentType);
            return (
              <div key={x.id} className={cn('grid gap-3 px-4 py-3 md:grid-cols-[110px_1fr_auto] items-center', x.result === 'FAIL' && 'bg-rose-500/5')}>
                <div><Mono className="font-semibold">{i.clause}</Mono><div className="text-[11px] text-muted-foreground">{i.isMandatory ? tx('mandatory') : tx('optional')}</div></div>
                <div>
                  <div className="font-medium">{pick(i)}</div>
                  <div className="text-xs text-muted-foreground">{i.method}{numeric && <> · {tx('limit')} <b>{limitText(i)} {i.unit}</b></>}{i.instrumentType && <> · {tx(humanize(i.instrumentType))}</>}</div>
                  {x.result !== 'PENDING' && (
                    <div className="text-xs mt-1 flex flex-wrap items-center gap-2">
                      {x.valueNum != null && <span className="font-mono text-sm font-semibold">{x.valueNum} {i.unit}</span>}
                      {x.tool && <span className="inline-flex items-center gap-1 text-muted-foreground"><Gauge className="w-3 h-3" />{x.tool.assetNo}</span>}
                      {x.ncrs?.map((n: Any) => <Link key={n.id} href={`/quality/ncr/${n.id}`} className="inline-flex items-center gap-1 text-rose-600 hover:underline"><AlertOctagon className="w-3 h-3" />{n.ncrNo}</Link>)}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 justify-end">
                  {live && x.result === 'PENDING' ? (
                    <>
                      {!!instruments.length && (
                        <SelectMenu size="md" value={toolOf[x.id] ?? ''} onValueChange={(v) => setToolOf((s) => ({ ...s, [x.id]: v }))}
                          placeholder={tx('Instrument')} options={instruments.map((t) => ({ value: t.id, label: <span>{t.assetNo} <span className="text-muted-foreground text-xs">{t.calibrationStatus === 'OVERDUE' ? tx('overdue') : fmtDate(t.calibrationDue)}</span></span>, text: t.assetNo }))} />
                      )}
                      {numeric ? (
                        <>
                          <Input type="number" step="any" className="w-28 font-mono" placeholder={i.unit ?? ''} value={values[x.id] ?? ''} onChange={(e) => setValues((s) => ({ ...s, [x.id]: e.target.value }))} />
                          <Button size="sm" disabled={!values[x.id] || record.isPending} onClick={() => record.mutate({ r: x })}>{tx('Record')}</Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="outline" className="text-emerald-700 border-emerald-500/40" disabled={record.isPending} onClick={() => record.mutate({ r: x, pass: true })}><Check className="w-4 h-4" />{tx('Pass')}</Button>
                          <Button size="sm" variant="outline" className="text-rose-700 border-rose-500/40" disabled={record.isPending} onClick={() => record.mutate({ r: x, pass: false })}><X className="w-4 h-4" />{tx('Fail')}</Button>
                        </>
                      )}
                    </>
                  ) : <StatusPill status={x.result} />}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <SignDialog
        open={signing} onOpenChange={setSigning}
        title={`${tx('Close run')} ${r.runNo}`}
        meaning={fails ? tx('I performed these tests; the panel failed and goes to rework before a retest.') : tx('I performed these tests and the results are true; the certificate is issued in my name.')}
        busy={complete.isPending} error={signErr}
        onSign={(pin) => complete.mutate(pin, { onError: (e) => { const p = apiProblem(e); setSignErr([p.message, ...p.problems].join(' · ')); } })}
      />
    </Page>
  );
}

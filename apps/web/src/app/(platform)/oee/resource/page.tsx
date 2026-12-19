'use client';

/**
 * OEE of one copper machine or one mechanical or electrical workstation: the
 * figure against its department's target, its three factors, the time model,
 * where its availability went, how it moved day by day and the stops recorded
 * on it, with the other machines or workstations of its department one click
 * away. Reached from the OEE page and from each object's card in the digital twin.
 */
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Box, Cog, Gauge, ListTree, MonitorSmartphone, PauseOctagon, TrendingUp } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Empty, Loading, Mono, Page, PageHeader, Section } from '@/components/swg/ui';
import {
  DEPT_LABEL, FactorBars, LossPareto, OEE_RANGES, OeeFig, OeeGauge, OeeStatusPill, OeeStops, OeeTrend, TimeModel, hoursText, oeeColor, oeeRangeParams, pctText, targetLabel,
  type OeeDept, type OeeFactors, type OeeResult, type OeeStop,
} from '@/components/swg/oee';
import { InfoTip } from '@/components/swg/info-tip';

interface Resource {
  kind: 'machine' | 'station'; id: string; code: string; name: string; nameAr: string | null; area: string | null; type: string | null; status: string | null;
  department: OeeDept; people?: number; kpi: string; target: number | null; targetText: string | null; frequency: string;
  result: OeeResult; from: string; to: string; timeZone: string; bucket: 'day' | 'week'; day: string | null; isToday: boolean;
  trend: Array<OeeFactors & { at: string }>; stops: OeeStop[]; siblings: Array<{ id: string; code: string; name: string; nameAr: string | null; oee: number | null }>;
}

function ResourcePage() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const kind = sp.get('kind') === 'machine' ? 'machine' : 'station';
  const id = sp.get('id') ?? '';
  const range = sp.get('range') ?? '7';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const go = (patch: Record<string, string>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) p.set(k, v);
    router.replace(`/oee/resource?${p.toString()}`);
  };
  const params = useMemo(() => ({ kind, id, ...oeeRangeParams(range, from, to) }), [kind, id, range, from, to]);
  const q = useQuery({
    queryKey: ['oee-resource', params], queryFn: () => api.get<Resource & { status: string }>('/oee/resource', { params }), enabled: !!id,
    placeholderData: keepPreviousData, refetchInterval: range === 'today' ? 30_000 : range === '7' ? 120_000 : false, retry: false,
  });
  const d = q.data;
  const r = d?.result;
  const Icon = kind === 'machine' ? Cog : MonitorSmartphone;

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={Icon} eyebrow={`${tx('OEE')} · ${kind === 'machine' ? tx('Machine') : tx('Workstation')}`}
        title={d ? `${d.code} · ${pick(d)}` : tx('OEE')}
        subtitle={d ? `${tx(DEPT_LABEL[d.department])} · ${d.kpi}${d.area ? ` · ${d.area}` : ''}${d.people ? ` · ${tx('{{n}} people worked here', { n: d.people })}` : ''}` : undefined}
        actions={(
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="inline-flex rounded-lg border p-0.5 bg-muted/40">
              {OEE_RANGES.map((x) => (
                <button key={x.key} onClick={() => go({ range: x.key })} className={cn('px-2.5 h-7 rounded-md text-xs font-medium', range === x.key ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{tx(x.label)}</button>
              ))}
            </div>
            {range === 'custom' && (
              <>
                <Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tx('From')} />
                <Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} aria-label={tx('To')} />
              </>
            )}
            {range === 'today' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 h-7 text-xs text-emerald-700 dark:text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />{tx('Live')}
              </span>
            )}
          </div>
        )}
      />

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {d && <Link href={`/oee?department=${d.department}&range=${range}`} className="inline-flex items-center gap-1 rounded-lg border px-3 h-8 text-sm hover:bg-muted"><ArrowLeft className="w-4 h-4 rtl:rotate-180" />{tx(DEPT_LABEL[d.department])}</Link>}
        <Link href="/twin" className="inline-flex items-center gap-1 rounded-lg border px-3 h-8 text-sm hover:bg-muted"><Box className="w-4 h-4" />{tx('Digital twin')}</Link>
        {d && <span className="ms-auto text-xs text-muted-foreground">{range === 'today' && !d.isToday ? `${tx('Today is not a working day: showing the last working day')} · ` : ''}{fmtDate(d.from, true)} – {fmtDate(d.to, true)} · {d.timeZone}</span>}
      </div>

      {d && d.siblings.length > 1 && (
        <div className="flex flex-wrap gap-1.5 print:hidden">
          {d.siblings.map((s) => (
            <button key={s.id} onClick={() => go({ id: s.id })} title={pick(s)}
              className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 h-7 text-xs', s.id === d.id ? 'bg-brand-600/10 ring-1 ring-brand-600/40 font-semibold' : 'hover:bg-muted')}>
              <Mono className="text-[11px]">{s.code}</Mono>
              <span className="font-mono" style={{ color: oeeColor(s.oee, d.target) }}>{pctText(s.oee)}</span>
            </button>
          ))}
        </div>
      )}

      {!id ? <Empty>{tx('Pick a machine or a workstation from the OEE page or the digital twin')}</Empty>
        : q.isError ? <Empty>{tx('No OEE for this object: OEE is measured for the copper machines and the mechanical and electrical workstations')}</Empty>
        : !d || !r ? <Loading /> : (
          <>
            <div className="grid gap-4 grid-cols-1 xl:grid-cols-[minmax(320px,1fr)_2fr]">
              <Section icon={Gauge} title={`${d.code} · ${kind === 'machine' ? tx('Machine OEE') : tx('Workstation OEE')}`}
                info={kind === 'machine' ? tx('Run time, ideal cycle time and good pieces') : tx('Time in use, speed against standard, right first time')}
                actions={<OeeStatusPill status={d.status} />}>
                <OeeGauge value={r.oee} target={d.target} height={200} label={`${tx('Target')} ${targetLabel(d.targetText, tx)}`} />
                <FactorBars f={r} />
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <OeeFig l={tx('Planned production time')} v={hoursText(r.time.planned)} />
                  <OeeFig l={kind === 'machine' ? tx('Run time') : tx('Time in use')} v={hoursText(r.time.operating)} />
                  <OeeFig l={r.count?.unit === 'pieces' ? tx('Pieces made') : tx('Steps finished')} v={fmtNum(r.count?.total ?? 0, 0)} />
                  <OeeFig l={r.count?.unit === 'pieces' ? tx('Good pieces') : tx('Right first time')} v={fmtNum(r.count?.good ?? 0, 0)} />
                </div>
                {r.performanceRaw != null && r.performanceRaw > 100 && (
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-800 dark:text-amber-200">{tx('Performance capped at 100%')}<InfoTip size="xs">{tx('The work was done faster than its standard time ({{p}}%). Performance is counted as 100%; the standard times may be too long.', { p: fmtNum(r.performanceRaw, 1) })}</InfoTip></span>
                )}
              </Section>
              <Section icon={ListTree} title={tx('Time model')} info={tx('Planned production time less each loss, down to the fully productive time; OEE is the last bar ÷ the first')}>
                <TimeModel r={r} height={300} />
              </Section>
            </div>
            <div className="grid gap-4 grid-cols-1 xl:grid-cols-2">
              <Section icon={TrendingUp} title={tx('OEE trend')} subtitle={d.bucket === 'week' ? tx('By week') : tx('By day')}>
                <OeeTrend trend={d.trend} target={d.target} />
              </Section>
              <Section icon={PauseOctagon} title={tx('Availability losses')} info={kind === 'machine' ? tx('Stops by reason, and time with no job on the machine') : tx('Stops and waiting at the workstation by reason, and time with no work there')}>
                <LossPareto losses={r.losses} />
              </Section>
            </div>
            <Section icon={PauseOctagon} title={tx('Stops recorded')} info={kind === 'machine' ? tx('Downtime of this machine in the period') : tx('Stops of this workstation in the period')}>
              <OeeStops stops={d.stops} />
            </Section>
          </>
        )}
    </Page>
  );
}

export default function Page_() {
  return <Suspense fallback={<Page><Loading /></Page>}><ResourcePage /></Suspense>;
}

'use client';

/**
 * Jobs of the plant: find one by its job number, a work order, the project, a
 * tag or the PRIF title, and follow it end to end on its journey page.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Route, Search } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, useTx } from '@/lib/swg';
import { jobHref, type JobRow } from '@/lib/inbox';
import { Input } from '@/components/ui/input';
import { Bar, Empty, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

export default function JobsPage() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const jobs = useQuery({
    queryKey: ['jobs', q, all],
    queryFn: () => api.get<{ jobs: JobRow[] }>('/jobs', { params: { q: q || undefined, scope: all ? 'all' : 'open' } }),
    placeholderData: (prev) => prev,
  });
  const rows = jobs.data?.jobs ?? [];

  return (
    <Page>
      <PageHeader icon={Route} eyebrow={tx('Planning')} title={tx('Job journey')}
        subtitle={tx('Follow one job from the PRIF to the archived record: its work orders, units and stages, where each order stands and who it waits on')} />
      <Section>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (rows.length === 1) router.push(jobHref(rows[0].jobNo)); }}>
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute start-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} className="ps-8" placeholder={tx('Job number, work order, project, tag or title')} autoFocus />
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {tx('Include finished jobs')}
          </label>
        </form>
      </Section>
      {jobs.isLoading ? <Loading /> : !rows.length ? (
        <Section><Empty icon={Route}>{q ? tx('No job matches') : tx('No open job')}</Empty></Section>
      ) : (
        <Section bodyClassName="p-0" title={tx('{{n}} job(s)', { n: rows.length })}>
          <ul className="divide-y">
            {rows.map((j) => (
              <li key={j.jobNo}>
                <Link href={jobHref(j.jobNo)} className="px-4 py-3 flex flex-wrap items-center gap-4 hover:bg-muted/40">
                  <div className="w-24 shrink-0"><Mono className="text-sm font-semibold">{j.jobNo}</Mono><div className="text-[11px] text-muted-foreground">{j.prifNo ?? ''}</div></div>
                  <div className="flex-1 min-w-[220px]">
                    <div className="text-sm font-medium truncate">{j.title ?? pick(j.project)}</div>
                    <div className="text-xs text-muted-foreground truncate">{j.project.code} · {pick(j.project)}</div>
                  </div>
                  <div className="w-40 text-xs text-muted-foreground">
                    {tx('{{o}} order(s), {{u}} unit(s)', { o: j.orders, u: j.units })}
                    <Bar value={j.units ? (j.shipped / j.units) * 100 : 0} tone={j.done ? 'good' : 'progress'} className="mt-1" />
                  </div>
                  <div className="w-32 text-xs">{tx('Due')} {fmtDate(j.plannedEnd)}</div>
                  <div className="flex gap-1.5">
                    {j.done ? <StatusPill status="DONE" label={tx('Finished')} /> : j.released < j.orders ? <StatusPill status="PACKAGE_REVIEW" label={tx('In preparation')} /> : <StatusPill status="IN_PROGRESS" />}
                    {j.onHold && <StatusPill status="ON_HOLD" />}
                    {j.late && <StatusPill status="LATE" />}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Page>
  );
}

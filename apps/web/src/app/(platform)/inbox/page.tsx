'use client';

/**
 * Waiting for me: every item the user's role may act on now, or that is
 * assigned to them, from every flow of the plant (package review, material,
 * shortages, readiness, tasks, stage approvals, hold points, NCRs, IQI, FAT
 * findings, data books, shipping, permits). Each opens the screen where it is
 * done; nothing is decided here, so the rules stay in their own screens.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlarmClock, ArrowRight, Inbox as InboxIcon, Route, Siren, UserCheck } from 'lucide-react';

import { cn } from '@/lib/utils';
import { fmtAgo, fmtDate, sayIn, useTx } from '@/lib/swg';
import { AREAS, itemTone, jobHref, KIND_ICON, useInbox, type InboxArea, type InboxItem } from '@/lib/inbox';
import { Button } from '@/components/ui/button';
import { Empty, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Filter = 'all' | 'mine' | 'urgent';

export default function InboxPage() {
  const { tx } = useTx();
  const inbox = useInbox();
  const [area, setArea] = useState<InboxArea | 'all'>('all');
  const [filter, setFilter] = useState<Filter>('all');

  const items = inbox.data?.items ?? [];
  const shown = useMemo(
    () => items.filter((i) => (area === 'all' || i.area === area) && (filter === 'all' || (filter === 'mine' ? i.mine : i.urgent || i.overdue))),
    [items, area, filter],
  );
  const areas = AREAS.filter((a) => items.some((i) => i.area === a.key));

  if (inbox.isLoading) return <Page><Loading /></Page>;
  const c = inbox.data?.counts;

  return (
    <Page>
      <PageHeader icon={InboxIcon} eyebrow={tx('My work')} title={tx('Waiting for me')}
        subtitle={tx('What your role may act on now, and what is assigned to you; each item opens the screen where it is done')}
        actions={<Button asChild variant="outline" size="sm"><Link href="/jobs"><Route className="w-4 h-4 me-1" />{tx('Follow a job')}</Link></Button>} />

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Kpi label={tx('Waiting')} value={c?.total ?? 0} icon={InboxIcon} tone={c?.total ? 'progress' : 'good'} />
        <Kpi label={tx('Assigned to me')} value={c?.mine ?? 0} icon={UserCheck} tone={c?.mine ? 'info' : 'neutral'} />
        <Kpi label={tx('Urgent')} value={c?.urgent ?? 0} icon={Siren} tone={c?.urgent ? 'warn' : 'neutral'} />
        <Kpi label={tx('Overdue')} value={c?.overdue ?? 0} icon={AlarmClock} tone={c?.overdue ? 'bad' : 'neutral'} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Chip on={area === 'all'} onClick={() => setArea('all')}>{tx('All areas')} <b>{items.length}</b></Chip>
        {areas.map((a) => (
          <Chip key={a.key} on={area === a.key} onClick={() => setArea(a.key)}>
            <a.icon className="w-3.5 h-3.5" />{tx(a.label)} <b>{c?.byArea[a.key] ?? 0}</b>
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-border" />
        <Chip on={filter === 'all'} onClick={() => setFilter('all')}>{tx('Everything')}</Chip>
        <Chip on={filter === 'mine'} onClick={() => setFilter('mine')}>{tx('Assigned to me')}</Chip>
        <Chip on={filter === 'urgent'} onClick={() => setFilter('urgent')}>{tx('Urgent or overdue')}</Chip>
      </div>

      {!shown.length ? (
        <Section><Empty icon={InboxIcon}>{inbox.data?.note ? tx(inbox.data.note) : items.length ? tx('Nothing matches this filter') : tx('Nothing waits for you now')}</Empty></Section>
      ) : (
        (area === 'all' ? areas : AREAS.filter((a) => a.key === area)).map((a) => {
          const rows = shown.filter((i) => i.area === a.key);
          if (!rows.length) return null;
          return (
            <Section key={a.key} icon={a.icon} title={tx(a.label)} subtitle={tx('{{n}} item(s)', { n: rows.length })} bodyClassName="p-0">
              <ul className="divide-y" data-testid={`inbox-${a.key}`}>
                {rows.map((i) => <Item key={`${i.kind}-${i.id}`} item={i} label={inbox.data?.kinds[i.kind]?.label ?? i.kind} />)}
              </ul>
            </Section>
          );
        })
      )}
      {inbox.data && <p className="text-[11px] text-muted-foreground">{tx('Read from the records at {{t}}; refreshed every minute', { t: fmtDate(inbox.data.generatedAt, true) })}</p>}
    </Page>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition', on ? 'bg-brand-600 text-white border-brand-600' : 'bg-card hover:bg-muted')}>
      {children}
    </button>
  );
}

function Item({ item, label }: { item: InboxItem; label: string }) {
  const { tx } = useTx();
  const Icon = KIND_ICON[item.kind] ?? InboxIcon;
  const tone = itemTone(item);
  return (
    <li className="px-4 py-3 flex flex-wrap items-center gap-3">
      <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-muted-foreground" /></div>
      <div className="flex-1 min-w-[240px]">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={tone} label={tx(label)} />
          <Mono className="text-xs">{item.ref}</Mono>
          {item.mine && <StatusPill tone="progress" label={tx('Assigned to me')} />}
          {item.urgent && !item.overdue && <StatusPill tone="warn" label={tx('Urgent')} />}
        </div>
        <div className="mt-1 text-sm font-medium">{sayIn(item.i18n)}</div>
        <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span>{tx('Waiting {{t}}', { t: fmtAgo(item.since) })}</span>
          {item.due && <span className={cn(item.overdue && 'text-rose-600 dark:text-rose-300 font-medium')}>{item.overdue ? tx('Overdue since {{d}}', { d: fmtDate(item.due) }) : tx('Needed by {{d}}', { d: fmtDate(item.due) })}</span>}
          <span>{tx('Waits on')}: {tx(item.waitsOn)}</span>
          {item.jobNo && <Link href={jobHref(item.jobNo)} className="text-primary hover:underline">{tx('Job')} {item.jobNo}</Link>}
        </div>
      </div>
      <Button asChild size="sm"><Link href={item.link}>{tx('Open screen')} <ArrowRight className="w-3.5 h-3.5 ms-1 rtl:rotate-180" /></Link></Button>
    </li>
  );
}

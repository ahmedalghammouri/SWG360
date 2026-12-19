'use client';

/**
 * One panel on the WIP board: a card for the board and a row for the list.
 * The coloured edge is the panel's stage (rose when it is held), the footer
 * says where it stands and when it is due.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarClock, Flag, FolderKanban, MapPin, PauseOctagon, Timer } from 'lucide-react';

import { cn } from '@/lib/utils';
import { fmtAgo, fmtDate, useTx } from '@/lib/swg';
import { isDueSoon, isHeld, isLate, projectOf, type WipPanel } from '@/lib/wip-board';
import { Bar, StatusPill } from '@/components/swg/ui';

export const panelHref = (p: WipPanel) => `/station/traveler/${p.id}`;
const HELD = '#e11d48';
export const stageColor = (p: WipPanel) => (isHeld(p) ? HELD : p.stage?.color ?? '#1f8a5c');

export function PriorityFlag({ value, className }: { value: number; className?: string }) {
  const { tx } = useTx();
  if (value > 2) return null;
  return (
    <span
      title={tx('Priority')}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-px text-[10px] font-bold',
        value <= 1 ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
        className,
      )}
    >
      <Flag className="w-3 h-3" />P{value}
    </span>
  );
}

export function DueChip({ p, className }: { p: WipPanel; className?: string }) {
  const { tx } = useTx();
  const due = p.productionOrder.plannedEnd;
  if (!due) return null;
  const late = isLate(p);
  const soon = !late && isDueSoon(p);
  return (
    <span
      title={late ? tx('Late') : tx('Due date')}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap',
        late ? 'text-rose-600 dark:text-rose-300 font-semibold' : soon ? 'text-amber-700 dark:text-amber-300 font-medium' : 'text-muted-foreground',
        className,
      )}
    >
      <CalendarClock className="w-3 h-3 shrink-0" />{fmtDate(due)}
    </span>
  );
}

export function Where({ p, className }: { p: WipPanel; className?: string }) {
  const { pick } = useTx();
  const code = p.currentStation?.code ?? p.currentArea?.code;
  if (!code) return null;
  return (
    <span className={cn('inline-flex items-center gap-1 min-w-0', className)} title={p.currentArea ? pick(p.currentArea) : undefined}>
      <MapPin className="w-3 h-3 shrink-0" /><span className="truncate font-mono">{code}</span>
    </span>
  );
}

export function WipCard({ p, compact }: { p: WipPanel; compact?: boolean }) {
  const { tx, pick } = useTx();
  const held = isHeld(p);
  const project = projectOf(p);

  return (
    <Link
      href={panelHref(p)}
      className={cn(
        'group relative block overflow-hidden rounded-xl border bg-card shadow-sm outline-none transition',
        'hover:-translate-y-px hover:shadow-md hover:border-brand-500/40 focus-visible:ring-2 focus-visible:ring-brand-500/60',
        held && 'border-rose-500/40 bg-rose-500/[0.03]',
        compact ? 'ps-3.5 pe-2.5 py-2' : 'ps-4 pe-3 py-3',
      )}
    >
      <span className="absolute inset-y-0 start-0 w-1" style={{ background: stageColor(p) }} />

      {/* serial, flags, status */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-sm font-semibold tracking-tight truncate">{p.serialNo}</span>
            <PriorityFlag value={p.productionOrder.priority} />
          </div>
          {!compact && <div className="text-xs text-muted-foreground truncate">{p.tag}</div>}
        </div>
        {compact
          ? <Where p={p} className="text-[11px] text-muted-foreground max-w-[45%]" />
          : <StatusPill status={p.status} className="shrink-0" />}
      </div>

      {/* job and project */}
      {!compact && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-muted-foreground" title={project.name}>
            <FolderKanban className="w-3 h-3" />{project.code}
          </span>
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-muted-foreground">{p.productionOrder.orderNo}</span>
        </div>
      )}

      {/* the step it is on */}
      {p.current && (compact ? (
        <div className="mt-1 flex items-center gap-1.5 text-xs min-w-0">
          <span className="font-mono text-[10px] text-muted-foreground shrink-0">{p.current.opNo}</span>
          <span className="truncate">{pick(p.current)}</span>
        </div>
      ) : (
        <div className="mt-2.5 rounded-lg bg-muted/50 px-2.5 py-2">
          <div className="flex items-start gap-2 text-sm leading-snug">
            <span className="mt-px rounded bg-background px-1 font-mono text-[10px] text-muted-foreground border shrink-0">{p.current.opNo}</span>
            <span className="line-clamp-2 font-medium">{pick(p.current)}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <StatusPill status={p.current.status} />
            {p.current.startedAt && (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Timer className="w-3 h-3" />{fmtAgo(p.current.startedAt)}</span>
            )}
          </div>
        </div>
      ))}

      {/* progress, where, due */}
      <div className={compact ? 'mt-1.5' : 'mt-3'}>
        <div className="flex items-center gap-2">
          <Bar value={p.progress} tone={held ? 'bad' : p.progress >= 100 ? 'good' : 'progress'} className="flex-1" />
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground w-9 text-end">{p.progress}%</span>
        </div>
        {!compact && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="whitespace-nowrap">{p.opsDone}/{p.opsTotal} {tx('operations')}</span>
            <div className="flex items-center gap-2.5 min-w-0">
              <Where p={p} />
              <DueChip p={p} />
            </div>
          </div>
        )}
      </div>

      {held && p.holds.length > 0 && (
        <div className={cn('flex items-start gap-1.5 rounded-lg bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs', compact ? 'mt-1.5 px-2 py-1' : 'mt-2.5 px-2.5 py-1.5')}>
          <PauseOctagon className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span className={compact ? 'truncate' : 'line-clamp-2'}>{p.holds.map((h) => `${h.holdNo}: ${h.reason}`).join(' · ')}</span>
        </div>
      )}
    </Link>
  );
}

/** The list view: a table on wider screens, compact cards on a phone. */
export function WipList({ panels }: { panels: WipPanel[] }) {
  const { tx, pick } = useTx();
  const router = useRouter();
  return (
    <>
      <div className="md:hidden space-y-2">
        {panels.map((p) => <WipCard key={p.id} p={p} compact />)}
      </div>
      <div className="hidden md:block rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr className="border-b text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5 text-start">{tx('Panel')}</th>
                <th className="px-3 py-2.5 text-start">{tx('Job')}</th>
                <th className="px-3 py-2.5 text-start">{tx('Stage')}</th>
                <th className="px-3 py-2.5 text-start">{tx('Current step')}</th>
                <th className="px-3 py-2.5 text-start w-40">{tx('Progress')}</th>
                <th className="px-3 py-2.5 text-start hidden lg:table-cell">{tx('Location')}</th>
                <th className="px-3 py-2.5 text-start">{tx('Due date')}</th>
                <th className="px-4 py-2.5 text-start hidden xl:table-cell">{tx('Status')}</th>
              </tr>
            </thead>
            <tbody>
              {panels.map((p) => {
                const held = isHeld(p);
                return (
                  <tr key={p.id} onClick={() => router.push(panelHref(p))} className={cn('border-b last:border-0 cursor-pointer transition-colors hover:bg-muted/50', held && 'bg-rose-500/[0.04]')}>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="w-1 self-stretch rounded-full" style={{ background: stageColor(p) }} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Link href={panelHref(p)} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold hover:underline">{p.serialNo}</Link>
                            <PriorityFlag value={p.productionOrder.priority} />
                          </div>
                          <div className="text-xs text-muted-foreground truncate max-w-[14rem]">{p.tag}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      <div className="font-mono">{p.productionOrder.orderNo}</div>
                      <div className="font-mono text-muted-foreground" title={projectOf(p).name}>{projectOf(p).code}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {p.stage ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium"><span className="w-2 h-2 rounded-full" style={{ background: p.stage.color ?? '#1f8a5c' }} />{pick(p.stage)}</span>
                      ) : <span className="text-xs text-muted-foreground">{tx('Not started')}</span>}
                    </td>
                    <td className="px-3 py-2.5 min-w-[12rem]">
                      {p.current ? (
                        <div className="min-w-0">
                          <div className="text-xs truncate max-w-[18rem]"><span className="font-mono text-muted-foreground me-1">{p.current.opNo}</span>{pick(p.current)}</div>
                          <div className="mt-0.5 flex items-center gap-2"><StatusPill status={p.current.status} />{p.current.startedAt && <span className="text-[11px] text-muted-foreground">{fmtAgo(p.current.startedAt)}</span>}</div>
                        </div>
                      ) : <span className="text-muted-foreground">—</span>}
                      {held && p.holds.length > 0 && <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-300 truncate max-w-[18rem]"><PauseOctagon className="inline w-3 h-3 me-1 -mt-px" />{p.holds.map((h) => h.reason).join(' · ')}</div>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2"><Bar value={p.progress} tone={held ? 'bad' : 'progress'} className="flex-1" /><span className="font-mono text-[11px] tabular-nums text-muted-foreground w-9 text-end">{p.progress}%</span></div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">{p.opsDone}/{p.opsTotal} {tx('operations')}</div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground hidden lg:table-cell"><Where p={p} /></td>
                    <td className="px-3 py-2.5 text-xs"><DueChip p={p} /></td>
                    <td className="px-4 py-2.5 hidden xl:table-cell"><StatusPill status={p.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

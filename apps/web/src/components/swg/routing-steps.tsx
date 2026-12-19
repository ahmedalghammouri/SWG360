'use client';

/**
 * The order of the steps of a routing. A step starts when every step it waits
 * for is finished; a step that waits for nothing can start as soon as the
 * order is released. This cell shows what a step waits for and lets a process
 * engineer change it.
 */
import * as Popover from '@radix-ui/react-popover';
import { useQuery } from '@tanstack/react-query';
import { Check, Loader2, Pencil } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import type { Row } from '@/components/swg/manage';
import { InfoTip } from '@/components/swg/info-tip';

interface Step { id: string; opNo: number; name: string; nameAr: string | null }
interface Dep { id: string; operationId: string; predecessorId: string }
interface List<T> { rows: T[]; total: number }

function useRoutingOrder(routingId: string) {
  const steps = useQuery({
    queryKey: ['data', 'routing-operations', 'order', routingId],
    queryFn: () => api.get<List<Step>>('/data/routing-operations', { params: { routingId, pageSize: 200, sort: 'opNo:asc' } }).then((r) => r.rows),
  });
  const ids = (steps.data ?? []).map((s) => s.id);
  const deps = useQuery({
    queryKey: ['data', 'routing-op-dependencies', 'order', routingId, ids.join(',')],
    enabled: ids.length > 0,
    queryFn: async () => {
      const out: Dep[] = [];
      for (let i = 0; i < ids.length; i += 40) {
        for (let page = 1; ; page++) {
          const r = await api.get<List<Dep>>('/data/routing-op-dependencies', { params: { operationId__in: ids.slice(i, i + 40).join(','), pageSize: 200, page } });
          out.push(...r.rows);
          if (r.rows.length < 200) break;
        }
      }
      return out;
    },
  });
  return { steps: steps.data ?? [], deps: deps.data ?? [], loading: steps.isLoading || deps.isLoading };
}

export function StepAfter({ step }: { step: Row }) {
  const { tx, pick } = useTx();
  const canWrite = useAuthStore((s) => s.hasPermission)('config:write');
  const routingId = String(step.routingId);
  const { steps, deps, loading } = useRoutingOrder(routingId);
  const mine = deps.filter((d) => d.operationId === step.id);
  const waits = mine.map((d) => steps.find((s) => s.id === d.predecessorId)).filter((s): s is Step => !!s).sort((a, b) => a.opNo - b.opNo);
  const toggle = useAction(
    (other: Step) => {
      const dep = mine.find((d) => d.predecessorId === other.id);
      return dep ? api.delete(`/data/routing-op-dependencies/${dep.id}`) : api.post('/data/routing-op-dependencies', { operationId: step.id, predecessorId: other.id });
    },
  );
  if (loading) return <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />;
  const chips = waits.length
    ? waits.map((s) => <span key={s.id} className="inline-flex items-center rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px] font-mono" title={pick(s)}>{s.opNo}</span>)
    : <span className="text-[11px] text-muted-foreground">{tx('At release')}</span>;
  if (!canWrite) return <div className="flex flex-wrap items-center gap-1">{chips}</div>;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="group/after flex flex-wrap items-center gap-1 rounded-md px-1 py-0.5 -mx-1 hover:bg-muted" aria-label={tx('Change what this step waits for')}>
          {chips}<Pencil className="w-3 h-3 text-muted-foreground opacity-0 group-hover/after:opacity-100" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-[100] w-72 rounded-lg border bg-popover shadow-lg p-1.5">
          <div className="px-2 py-1.5 text-xs text-muted-foreground">{tx('Step {{n}} starts after', { n: String(step.opNo) })}</div>
          <div className="max-h-64 overflow-y-auto">
            {steps.filter((s) => s.id !== step.id).map((s) => {
              const on = mine.some((d) => d.predecessorId === s.id);
              return (
                <button key={s.id} type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}
                  className={cn('w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted disabled:opacity-60', on && 'bg-brand-500/10')}>
                  <span className={cn('w-4 h-4 rounded border flex items-center justify-center shrink-0', on ? 'bg-brand-600 border-brand-600 text-white' : 'border-input')}>{on && <Check className="w-3 h-3" />}</span>
                  <span className="font-mono text-xs text-muted-foreground w-8 shrink-0">{s.opNo}</span>
                  <span className="truncate">{pick(s)}</span>
                </button>
              );
            })}
          </div>
          <InfoTip className="self-start mt-1">{tx('With nothing ticked, the step can start as soon as the order is released.')}</InfoTip>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

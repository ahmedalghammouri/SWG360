'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useToast } from '@/components/ui/use-toast';
import { apiProblem, useTx } from '@/lib/swg';

/**
 * A workflow step behind a button: runs the call, says what happened, refreshes
 * the open screens, and shows every reason the API gave when it refuses.
 */
export function useAction<A = void, R = unknown>(fn: (a: A) => Promise<R>, opts?: { success?: string | ((r: R) => string); onDone?: (r: R) => void; quiet?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { tx } = useTx();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.invalidateQueries({ refetchType: 'active' });
      if (opts?.success) toast({ title: typeof opts.success === 'function' ? opts.success(r) : opts.success, variant: 'success' });
      opts?.onDone?.(r);
    },
    onError: (e) => {
      if (opts?.quiet) return;
      const p = apiProblem(e);
      // Refusals come from the API in English; the ones with an Arabic key read in Arabic.
      toast({ title: tx(p.message), description: p.problems.length ? p.problems.map((x) => tx(x)).join(' · ') : undefined, variant: 'destructive' });
    },
  });
}

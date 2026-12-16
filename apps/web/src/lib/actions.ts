'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useToast } from '@/components/ui/use-toast';
import { apiProblem } from '@/lib/swg';

/**
 * A workflow step behind a button: runs the call, says what happened, refreshes
 * the open screens, and shows every reason the API gave when it refuses.
 */
export function useAction<A = void, R = unknown>(fn: (a: A) => Promise<R>, opts?: { success?: string | ((r: R) => string); onDone?: (r: R) => void; quiet?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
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
      toast({ title: p.message, description: p.problems.length ? p.problems.join(' · ') : undefined, variant: 'destructive' });
    },
  });
}

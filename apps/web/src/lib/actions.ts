'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useToast } from '@/components/ui/use-toast';
import { useRefusal } from '@/lib/said';
import { useTx } from '@/lib/swg';

/**
 * A workflow step behind a button: runs the call, says what happened, refreshes
 * the open screens, and shows every reason the API gave when it refuses.
 */
export function useAction<A = void, R = unknown>(fn: (a: A) => Promise<R>, opts?: { success?: string | ((r: R) => string); onDone?: (r: R) => void; quiet?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const refusal = useRefusal();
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
      // No answer at all: the network (or the server) is down, and nothing was done.
      if (!(e as { response?: unknown })?.response) {
        toast({ title: tx('No network. This was not sent; try again when the network is back.'), variant: 'destructive' });
        return;
      }
      // Refusals come from the API in English; a sentence with blanks (common/say.ts) or a known sentence reads in Arabic.
      const r = refusal(e);
      toast({ title: r.title, description: r.problems.length ? r.problems.join(' · ') : undefined, variant: 'destructive' });
    },
  });
}

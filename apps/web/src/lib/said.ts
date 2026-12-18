'use client';

import { useCallback } from 'react';

import { apiProblem, useTx } from '@/lib/swg';

/** A sentence of the API with numbered blanks and what goes in them (apps/api/src/common/say.ts). */
export interface SaidKey { key: string; vars?: Record<string, string | number | SaidKey> }

/**
 * Why the API refused, in the language of the screen. apiProblem() already
 * reads a refusal written with `say` (its sentence with blanks) in the
 * screen's language; an older refusal has the English text only and is looked
 * up here as it is.
 */
export function useRefusal() {
  const { tx } = useTx();
  return useCallback((error: unknown) => {
    const p = apiProblem(error);
    return { status: p.status, title: tx(p.message), problems: p.problems.map((x) => tx(x)) };
  }, [tx]);
}

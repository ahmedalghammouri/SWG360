'use client';

import { useCallback } from 'react';

import { apiProblem, useTx } from '@/lib/swg';

/** A sentence of the API with numbered blanks and what goes in them (apps/api/src/common/say.ts). */
export interface SaidKey { key: string; vars?: Record<string, string | number | SaidKey> }

/**
 * Why the API refused, in the language of the screen. A refusal written with
 * `say` carries its sentence with blanks beside the English text; an older
 * refusal has the text only and is looked up as it is.
 */
export function useRefusal() {
  const { tx } = useTx();
  const said = useCallback((k: SaidKey): string => {
    const vars: Record<string, unknown> = {};
    for (const [n, v] of Object.entries(k.vars ?? {})) vars[n] = v && typeof v === 'object' ? said(v) : v;
    return tx(k.key, vars);
  }, [tx]);
  return useCallback((error: unknown) => {
    const p = apiProblem(error);
    const body = (error as { response?: { data?: { i18n?: SaidKey; i18nProblems?: Array<SaidKey | null> } } })?.response?.data;
    const title = body?.i18n?.key ? said(body.i18n) : tx(p.message);
    const problems = p.problems.map((text, i) => { const k = body?.i18nProblems?.[i]; return k?.key ? said(k) : tx(text); });
    return { status: p.status, title, problems };
  }, [said, tx]);
}

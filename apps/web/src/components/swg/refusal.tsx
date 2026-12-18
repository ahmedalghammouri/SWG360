'use client';

import { useRefusal } from '@/lib/said';
import { Problems } from '@/components/swg/ui';

/**
 * Why the API refused, in the language of the screen (lib/said.ts), for a
 * dialog to show beside its form. Planning, quality and the tablet use it.
 */
export function ApiRefusal({ error }: { error: unknown }) {
  const refusal = useRefusal();
  if (!error) return null;
  const r = refusal(error);
  return <Problems title={r.title} problems={r.problems} />;
}

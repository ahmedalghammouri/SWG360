'use client';

/**
 * The AI chat assistant, one click away from any screen. It carries the
 * screen the person is on, so a question such as "what does this job wait
 * for?" can be answered about the job they were looking at.
 *
 * The button shows the assistant's own mark, which blinks and signals quietly
 * and greets the pointer; on a wide screen it also says what it is for. Its
 * name for a screen reader is those same words, so that what is read out is
 * what is seen; the tooltip says the longer name. It is there only for a
 * person who may ask and only while the assistant is connected on this
 * server: a plant that runs without it sees nothing of it in the top bar.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { AssistantMark } from '@/components/assistant/mark';
import { screenPath } from '@/features/assistant/stream';

export function AssistantButton() {
  const { tx } = useTx();
  const pathname = usePathname();
  const may = useAuthStore((s) => s.hasPermission)('assistant:use');
  const status = useQuery({
    queryKey: ['assistant-status'], queryFn: () => api.get<{ enabled: boolean }>('/assistant/status'),
    enabled: may, staleTime: 5 * 60_000, retry: false,
  });
  if (!may || !status.data?.enabled || pathname.startsWith('/assistant')) return null;
  const from = screenPath(pathname);
  return (
    <Link
      href={from ? `/assistant?from=${encodeURIComponent(from)}` : '/assistant'} title={tx('Ask the AI chat assistant')} aria-label={tx('Ask the assistant')} data-testid="assistant-button"
      className="aim-host inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-brand-700/15 bg-brand-700/[0.06] pe-[5px] ps-[5px] text-[12px] font-semibold text-brand-700 transition-colors hover:border-brand-700/30 hover:bg-brand-700/[0.11] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 dark:border-brand-300/20 dark:bg-brand-300/10 dark:text-brand-300 dark:hover:border-brand-300/35 dark:hover:bg-brand-300/[0.16] xl:pe-3"
    >
      <AssistantMark size={22} state="calm" />
      <span className="hidden whitespace-nowrap xl:inline">{tx('Ask the assistant')}</span>
    </Link>
  );
}

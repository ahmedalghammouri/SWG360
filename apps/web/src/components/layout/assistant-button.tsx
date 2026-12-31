'use client';

/**
 * The AI chat assistant, one click away from any screen. It carries the
 * screen the person is on, so a question such as "what does this job wait
 * for?" can be answered about the job they were looking at.
 *
 * The button is there only for a person who may ask and only while the
 * assistant is connected on this server: a plant that runs without it sees
 * nothing of it in the top bar.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { MessagesSquare } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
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
    <Button asChild variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground">
      <Link href={from ? `/assistant?from=${encodeURIComponent(from)}` : '/assistant'} title={tx('Ask the AI chat assistant')} aria-label={tx('Ask the AI chat assistant')} data-testid="assistant-button">
        <MessagesSquare size={15} />
      </Link>
    </Button>
  );
}

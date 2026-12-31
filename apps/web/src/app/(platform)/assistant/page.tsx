'use client';

/**
 * AI chat assistant: a person asks about the plant in their own words and is
 * answered from the figures of this system. The model behind it reads through
 * the system's own services with the permissions of the person asking, never
 * changes anything, and each answer names the screens it was read from.
 *
 * The answer arrives as it is written. The conversation is kept on the
 * plant's server and belongs to the person; the question and the figures read
 * for it go to the AI model's provider under the plant's own key, which the
 * screen says where the person types (see "What is sent").
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, MessageSquarePlus, ShieldCheck, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { useRefusal } from '@/lib/said';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DeleteDialog } from '@/components/ui/delete-dialog';
import { Loading, Problems } from '@/components/swg/ui';
import {
  type AssistantStatus, Composer, ConversationList, type ConversationRow, Disconnected, PrivacyDialog, PrivacyLine, TurnView, Welcome,
} from '@/components/assistant/chat';
import { ask, newConversation, openConversation, stop, useAssistantChat } from '@/features/assistant/chat-store';
import { screenPath } from '@/features/assistant/stream';
import { suggestionsFor } from '@/features/assistant/suggestions';
import { AssistantGlyph } from '@/components/assistant/mark';

export default function AssistantPage() {
  const { tx } = useTx();
  const refusal = useRefusal();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  // the screen the person came from, when they opened the assistant from its button in the top bar
  const from = screenPath(useSearchParams().get('from'));

  const chat = useAssistantChat(user?.id);
  const status = useQuery({ queryKey: ['assistant-status'], queryFn: () => api.get<AssistantStatus>('/assistant/status'), staleTime: 60_000 });
  const on = !!status.data?.enabled;
  const list = useQuery({ queryKey: ['assistant-conversations'], queryFn: () => api.get<ConversationRow[]>('/assistant/conversations'), enabled: on });

  const [privacy, setPrivacy] = useState(false);
  const [history, setHistory] = useState(false);
  const [removing, setRemoving] = useState<ConversationRow | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/assistant/conversations/${id}`),
    onSuccess: (_d, id) => {
      if (id === chat.conversationId) newConversation();
      setRemoving(null);
      void qc.invalidateQueries({ queryKey: ['assistant-conversations'] });
    },
  });

  // The thread follows the answer down while the person is at its end, and stays put once they scroll up to read.
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const onScroll = () => {
    const el = thread.current;
    if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };
  useEffect(() => {
    const el = thread.current;
    if (!el) return;
    // an empty conversation is read from its top: on a low screen the welcome is taller than the room it has
    if (!chat.turns.length) el.scrollTop = 0;
    else if (follow.current) el.scrollTop = el.scrollHeight;
  }, [chat.turns]);

  const send = useCallback((q: string) => {
    follow.current = true;
    void ask(q, from);
  }, [from]);
  const open = (id: string) => { setHistory(false); follow.current = true; void openConversation(id); };
  const fresh = () => { setHistory(false); newConversation(); };

  if (status.isLoading) return <div className="p-6"><Loading /></div>;
  if (!status.data) return <div className="p-6"><Problems title={refusal(status.error).title} /></div>;
  // a plant that switched the assistant off: the notice of a switched-off module stands in for this page
  if (status.data.switchedOff) return null;

  const empty = chat.turns.length === 0;
  const lastKey = chat.turns[chat.turns.length - 1]?.key;
  const rail = (heading: boolean) => (
    <ConversationList rows={list.data} openId={chat.conversationId} onOpen={open} onNew={fresh} onRemove={setRemoving} busy={chat.busy || chat.opening} className="h-full" heading={heading} />
  );

  return (
    <div className="flex h-full min-h-0" data-testid="assistant-page">
      {/* earlier conversations, beside the thread on a wide screen */}
      {on && <aside className="hidden w-[272px] shrink-0 border-e bg-muted/20 lg:block">{rail(true)}</aside>}

      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-background/70 px-4 py-3 backdrop-blur lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-brand-700/15 bg-brand-700/10 dark:bg-brand-400/10">
              <AssistantGlyph className="h-5 w-5 text-brand-700 dark:text-brand-300" />
            </div>
            <div className="min-w-0">
              <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('Performance')}</div>
              <h1 className="truncate text-xl font-bold tracking-tight text-foreground">{tx('AI chat assistant')}</h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {on && (
              <span className="hidden items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-[11.5px] text-muted-foreground shadow-sm sm:inline-flex" title={tx('The AI model that answers')} data-testid="assistant-model">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span className="font-medium text-foreground/80">{status.data.provider}</span>
                <span className="font-mono text-[10.5px]" dir="ltr">{status.data.model}</span>
              </span>
            )}
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setPrivacy(true)} data-guide="assistant-sent"><ShieldCheck className="h-4 w-4" />{tx('What is sent')}</Button>
            {on && <Button variant="outline" size="sm" className="gap-1.5 lg:hidden" onClick={() => setHistory(true)} data-testid="assistant-history"><History className="h-4 w-4" />{tx('Your conversations')}</Button>}
            {on && !empty && <Button variant="outline" size="sm" className="hidden gap-1.5 sm:inline-flex lg:hidden" onClick={fresh} disabled={chat.busy}><MessageSquarePlus className="h-4 w-4" />{tx('New conversation')}</Button>}
          </div>
        </header>

        {!on ? (
          <div className="min-h-0 flex-1 overflow-y-auto"><Disconnected /></div>
        ) : (
          <>
            <div ref={thread} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto" data-testid="assistant-thread">
              {chat.opening ? <div className="p-8"><Loading /></div>
                : empty ? <Welcome suggestions={suggestionsFor(status.data.readings)} onAsk={send} disabled={chat.busy} />
                  : (
                    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6">
                      {chat.turns.map((t) => <TurnView key={t.key} turn={t} last={t.key === lastKey} onAgain={send} canAsk={!chat.busy && !chat.full} />)}
                    </div>
                  )}
            </div>

            {/* the box stays at the foot of the screen; the room under it is the quick-action handle's */}
            <div className="shrink-0 bg-gradient-to-t from-background via-background to-background/0 px-4 pb-12 pt-2">
              <div className="mx-auto w-full max-w-3xl space-y-2">
                {chat.full && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-[12.5px] text-amber-800 dark:text-amber-300" data-testid="assistant-full">
                    <span>{tx('This conversation is full. Start a new one')}</span>
                    <Button size="sm" variant="outline" className="h-7 gap-1.5" onClick={fresh}><MessageSquarePlus className="h-3.5 w-3.5" />{tx('New conversation')}</Button>
                  </div>
                )}
                <Composer onAsk={send} onStop={stop} busy={chat.busy} disabled={chat.full || chat.opening} limit={status.data.limits.questionChars} autoFocus />
                <PrivacyLine onMore={() => setPrivacy(true)} />
              </div>
            </div>
          </>
        )}

        {/* earlier conversations, over the thread on a narrow screen */}
        {history && (
          <div className="absolute inset-0 z-20 flex lg:hidden">
            <div className="flex h-full w-[min(86%,320px)] flex-col border-e bg-background shadow-2xl">
              <div className="flex items-center justify-between border-b px-3 py-2">
                <span className="text-sm font-semibold">{tx('Your conversations')}</span>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setHistory(false)} aria-label={tx('Close')}><X className="h-4 w-4" /></Button>
              </div>
              <div className="min-h-0 flex-1">{rail(false)}</div>
            </div>
            <button type="button" aria-label={tx('Close')} className={cn('flex-1 bg-black/30 backdrop-blur-[1px]')} onClick={() => setHistory(false)} />
          </div>
        )}
      </section>

      <PrivacyDialog open={privacy} onOpenChange={setPrivacy} status={status.data} />
      <DeleteDialog
        open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)} isDeleting={remove.isPending}
        title={tx('Delete this conversation')}
        description={removing ? tx('"{{title}}" and its answers are removed for good.', { title: removing.title }) : undefined}
      />
    </div>
  );
}

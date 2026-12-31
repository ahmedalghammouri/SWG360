'use client';

/**
 * The AI chat assistant as a window over the screen: pressed from its floating
 * button, it opens beside that button and the person asks without leaving the
 * screen they are on, as the tour guide's card does. The screen under it stays
 * in use, and the window stays open from one screen to the next, so a question
 * is always about the screen in view.
 *
 * It is the same conversation as on the assistant's own screen: the full
 * screen, with the earlier conversations, is one press away in its head.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Maximize2, MessageSquarePlus, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { Loading } from '@/components/swg/ui';
import { type AssistantStatus, Composer, PrivacyDialog, PrivacyLine, TurnView, Welcome } from '@/components/assistant/chat';
import { AssistantMark } from '@/components/assistant/mark';
import { ask, newConversation, stop, useAssistantChat } from '@/features/assistant/chat-store';
import { suggestionsFor } from '@/features/assistant/suggestions';

export const POPUP_ID = 'swg360-assistant-popup';

export function AssistantPopup({ from, onClose }: { from: string | undefined; onClose: () => void }) {
  const { tx } = useTx();
  const user = useAuthStore((s) => s.user);
  const chat = useAssistantChat(user?.id);
  const status = useQuery({ queryKey: ['assistant-status'], queryFn: () => api.get<AssistantStatus>('/assistant/status'), staleTime: 60_000 });
  const [privacy, setPrivacy] = useState(false);

  // The thread follows the answer down while the person is at its end, and stays put once they scroll up to read.
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const onScroll = () => {
    const el = thread.current;
    if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  useEffect(() => {
    const el = thread.current;
    if (!el) return;
    if (!chat.turns.length) el.scrollTop = 0;
    else if (follow.current) el.scrollTop = el.scrollHeight;
  }, [chat.turns]);

  const send = useCallback((q: string) => {
    follow.current = true;
    void ask(q, from);
  }, [from]);

  const s = status.data;
  const empty = chat.turns.length === 0;
  const lastKey = chat.turns[chat.turns.length - 1]?.key;
  const full = from ? `/assistant?from=${encodeURIComponent(from)}` : '/assistant';
  const head = 'grid h-8 w-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-40';

  return (
    <div
      id={POPUP_ID} role="dialog" aria-label={tx('AI chat assistant')} data-testid="assistant-popup"
      onKeyDown={(e) => { if (e.key === 'Escape' && !privacy) { e.stopPropagation(); onClose(); } }}
      className="aim-pop fixed bottom-[84px] end-5 z-[44] flex h-[min(640px,calc(100dvh-6.5rem))] w-[410px] flex-col overflow-hidden rounded-2xl border border-brand-700/20 bg-background shadow-[0_24px_60px_-18px_rgba(11,81,52,0.55),0_4px_14px_rgba(0,0,0,0.12)] max-sm:inset-x-3 max-sm:w-auto print:hidden dark:border-brand-300/20 dark:shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9)]"
    >
      <header className="flex shrink-0 items-center gap-2.5 bg-brand-700 px-3 py-2.5 text-white dark:bg-brand-800">
        <span className="aim-host grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white">
          <AssistantMark size={28} state={chat.busy ? 'busy' : 'live'} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-bold leading-tight">{tx('AI chat assistant')}</div>
          {s?.enabled && <div className="truncate text-[11px] leading-tight text-white/70" data-testid="assistant-popup-model"><span>{s.provider}</span> <span className="font-mono" dir="ltr">{s.model}</span></div>}
        </div>
        {!empty && <button type="button" className={head} onClick={() => newConversation()} disabled={chat.busy} title={tx('New conversation')} aria-label={tx('New conversation')} data-testid="assistant-popup-new"><MessageSquarePlus className="h-4 w-4" /></button>}
        <Link href={full} className={head} onClick={onClose} title={tx('Open the full screen')} aria-label={tx('Open the full screen')} data-testid="assistant-popup-full"><Maximize2 className="h-4 w-4" /></Link>
        <button type="button" className={head} onClick={onClose} title={tx('Close')} aria-label={tx('Close')} data-testid="assistant-popup-close"><X className="h-4 w-4" /></button>
      </header>

      {!s ? <div className="p-6"><Loading /></div> : (
        <>
          <div ref={thread} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto" data-testid="assistant-popup-thread">
            {chat.opening ? <div className="p-6"><Loading /></div>
              : empty ? <Welcome compact suggestions={suggestionsFor(s.readings).slice(0, 4)} onAsk={send} disabled={chat.busy} />
                : (
                  <div className="space-y-6 px-3 py-4">
                    {chat.turns.map((t) => <TurnView key={t.key} turn={t} last={t.key === lastKey} onAgain={send} canAsk={!chat.busy && !chat.full} />)}
                  </div>
                )}
          </div>
          <div className="shrink-0 space-y-1.5 border-t bg-background px-3 pb-2.5 pt-2.5">
            {chat.full && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-1.5 text-[12px] text-amber-800 dark:text-amber-300">
                <span>{tx('This conversation is full. Start a new one')}</span>
                <button type="button" className="font-semibold underline underline-offset-2" onClick={() => newConversation()}>{tx('New conversation')}</button>
              </div>
            )}
            <Composer onAsk={send} onStop={stop} busy={chat.busy} disabled={chat.full || chat.opening} limit={s.limits.questionChars} autoFocus />
            <PrivacyLine onMore={() => setPrivacy(true)} />
          </div>
        </>
      )}
      <PrivacyDialog open={privacy} onOpenChange={setPrivacy} status={s} />
    </div>
  );
}

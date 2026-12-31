'use client';

/**
 * The AI chat assistant, one click away from any screen: a round button that
 * floats in the corner of the page, where a chat is looked for. Pressed, it
 * opens the chat as a window over the screen (components/assistant/popup.tsx)
 * and does not take the person away from what they were doing; pressed again,
 * it closes it. The question carries the screen the person is on, so "what
 * does this job wait for?" can be answered about the job in view.
 *
 * The button carries the assistant's own mark, which blinks, signals quietly
 * and greets the pointer, and the whole button floats a little, as the tour
 * guide's chip does. The place to press holds still under it: a person, or a
 * test that presses for one, never has to catch a moving target. Pointed at,
 * or reached by the keyboard, the button rests and opens out to say what it
 * is for. Its name for a screen reader is those same words, so that what is
 * read out is what is seen, and no second tooltip is drawn over them.
 *
 * It is there only for a person who may ask and only while the assistant is
 * connected on this server: a plant that runs without it sees nothing of it.
 * It stays out of print, off its own screen, and under an open window of the
 * page or the menu drawn over a narrow screen.
 *
 * It stands at the foot of the end side, under the place the tour guide's
 * card takes, so the two never cover each other. The top bar holds the
 * guide's own button instead (features/demo-guide/bar-slot.tsx), and only
 * while the guide is switched on in this browser.
 *
 * A floating button covers what lies under it, and a list ends with its page
 * numbers on that very side. So a page that scrolls is given a little room
 * after its last line, enough to bring that line clear of the button. A page
 * that fits its screen, such as the digital twin, is left as it is.
 */
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { AssistantMark } from '@/components/assistant/mark';
import { AssistantPopup, POPUP_ID } from '@/components/assistant/popup';
import { screenPath } from '@/features/assistant/stream';

/** Set on the page area while room is kept after its last line (the height is in globals.css). */
const ROOM = 'data-launcher-room';

/** Keeps room after the last line of a page that scrolls, for as long as the button floats over it. */
function useRoomAtPageEnd(on: boolean) {
  useEffect(() => {
    const main = on ? document.querySelector('main') : null;
    if (!main) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const kept = main.hasAttribute(ROOM);
      const room = kept ? parseFloat(getComputedStyle(main, '::after').height) || 0 : 0;
      // The page's own height, without the room: a page that fits its screen keeps fitting it.
      const scrolls = main.scrollHeight - room > main.clientHeight + 1;
      if (scrolls !== kept) main.toggleAttribute(ROOM, scrolls);
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(look); };
    // A page grows as its figures arrive and changes with every screen: look again whenever the
    // page area or what it holds changes size, and whenever another screen is put into it.
    const sizes = new ResizeObserver(soon);
    const watch = () => { sizes.disconnect(); sizes.observe(main); for (const el of Array.from(main.children)) sizes.observe(el); soon(); };
    const screens = new MutationObserver(watch);
    screens.observe(main, { childList: true });
    watch();
    return () => { cancelAnimationFrame(frame); sizes.disconnect(); screens.disconnect(); main.removeAttribute(ROOM); };
  }, [on]);
}

export function AssistantLauncher() {
  const { tx } = useTx();
  const pathname = usePathname();
  const may = useAuthStore((s) => s.hasPermission)('assistant:use');
  const status = useQuery({
    queryKey: ['assistant-status'], queryFn: () => api.get<{ enabled: boolean }>('/assistant/status'),
    enabled: may, staleTime: 5 * 60_000, retry: false,
  });
  const shown = may && !!status.data?.enabled && !pathname.startsWith('/assistant');
  useRoomAtPageEnd(shown);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // the assistant's own screen holds the conversation itself: the window has nothing to add there
  useEffect(() => { if (!shown) setOpen(false); }, [shown]);
  if (!shown) return null;
  const from = screenPath(pathname);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <>
      {open && <AssistantPopup from={from ?? undefined} onClose={close} />}
      {/* The button is the place to press and it holds still; what floats is the body drawn inside it. */}
      <button
        ref={button} type="button" onClick={() => setOpen((v) => !v)} aria-label={tx('Ask the assistant')} aria-expanded={open} aria-controls={open ? POPUP_ID : undefined}
        data-testid="assistant-button" data-open={open || undefined}
        className="aim-host aim-launcher group/launcher fixed bottom-5 end-5 z-[44] block rounded-full focus-visible:outline-none print:hidden"
      >
        <span className="aim-launcher-body flex h-[52px] items-center rounded-full border border-brand-700/15 bg-card/95 p-[5px] text-[13px] font-semibold text-brand-700 shadow-[0_12px_30px_-10px_rgba(11,81,52,0.55),0_2px_6px_rgba(11,81,52,0.14)] backdrop-blur transition-[box-shadow,border-color] duration-200 group-hover/launcher:border-brand-700/35 group-hover/launcher:shadow-[0_16px_36px_-10px_rgba(11,81,52,0.7),0_3px_8px_rgba(11,81,52,0.18)] group-focus-visible/launcher:ring-2 group-focus-visible/launcher:ring-brand-600/50 dark:border-brand-300/25 dark:text-brand-300 dark:shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8),0_2px_6px_rgba(0,0,0,0.4)]">
          <span className="aim-launcher-label">{tx('Ask the assistant')}</span>
          <span className="aim-launcher-face grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-brand-700/[0.08] dark:bg-brand-300/[0.14]">
            <AssistantMark size={34} state="calm" />
          </span>
        </span>
      </button>
    </>
  );
}

'use client';

/**
 * A small (i) beside a title or a label. The explanation behind it opens on a
 * click (or tap on the tablet) and closes on a click outside or Escape, so the
 * screen shows the work and the explanation is there for whoever asks for it.
 */
import React from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Info } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useTx } from '@/lib/swg';

export function InfoTip({ children, className, size = 'sm', label, side = 'bottom', align = 'start', wide }: {
  children: React.ReactNode;
  className?: string;
  size?: 'xs' | 'sm' | 'md';
  /** What a screen reader says for the button; "More information" when left out. */
  label?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  /** A longer explanation (a method, a formula): a wider panel that scrolls. */
  wide?: boolean;
}) {
  const { tx } = useTx();
  if (children == null || children === false || children === '') return null;
  const icon = size === 'xs' ? 'w-3 h-3' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label ?? tx('More information')}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground/70 transition',
            'hover:text-brand-700 dark:hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
            'data-[state=open]:text-brand-700 dark:data-[state=open]:text-brand-300',
            size === 'xs' ? 'p-0.5' : 'p-1',
            className,
          )}
        >
          <Info className={icon} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          onClick={(e) => e.stopPropagation()}
          className={cn('z-[60] rounded-lg', wide ? 'w-[min(44rem,calc(100vw-24px))] max-h-[70vh] overflow-y-auto' : 'max-w-[min(22rem,calc(100vw-24px))]',
            'border bg-popover px-3.5 py-2.5 text-xs leading-relaxed text-popover-foreground shadow-lg animate-in fade-in-0 zoom-in-95')}
        >
          <div className="flex gap-2">
            <Info className="mt-0.5 w-3.5 h-3.5 shrink-0 text-brand-600 dark:text-brand-300" />
            <div className="min-w-0 whitespace-pre-line">{children}</div>
          </div>
          <Popover.Arrow className="fill-popover" width={10} height={5} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

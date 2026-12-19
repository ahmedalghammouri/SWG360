'use client';

/**
 * "What waits for me now" in the header: a count of the items the user's
 * role may act on or that are assigned to them, and the first of them. The
 * full list is the /inbox page.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Inbox as InboxIcon, PartyPopper } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { fmtAgo, fmtDate, sayIn, TONE_DOT, useTx } from '@/lib/swg';
import { itemTone, KIND_ICON, useInbox, type InboxItem } from '@/lib/inbox';

const SHOWN = 8;

export function InboxButton() {
  const { tx } = useTx();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const inbox = useInbox();
  const items = inbox.data?.items ?? [];
  const total = inbox.data?.counts.total ?? 0;
  const hot = (inbox.data?.counts.overdue ?? 0) + (inbox.data?.counts.urgent ?? 0) > 0;

  const go = (href: string) => { setOpen(false); router.push(href); };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground relative" title={tx('Waiting for me')} aria-label={tx('Waiting for me')} data-testid="inbox-button">
          <InboxIcon size={15} />
          {total > 0 && (
            <span className={cn('absolute -top-0.5 -end-0.5 min-w-4 h-4 px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center', hot ? 'bg-destructive' : 'bg-brand-600')}>
              {total > 99 ? '99+' : total}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[400px] p-0 overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2.5 border-b border-border/60">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <InboxIcon size={14} className="text-primary" />
            {tx('Waiting for me')}
            {total > 0 && <span className="text-[11px] font-medium text-muted-foreground">{tx('{{n}} item(s)', { n: total })}</span>}
          </div>
          {(inbox.data?.counts.mine ?? 0) > 0 && <span className="text-[11px] text-muted-foreground">{tx('{{n}} assigned to me', { n: inbox.data!.counts.mine })}</span>}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {inbox.isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">{tx('Loading…')}</div>
          ) : !items.length ? (
            <div className="py-10 text-center">
              <PartyPopper className="w-7 h-7 mx-auto mb-2 text-muted-foreground/40" />
              <div className="text-sm text-muted-foreground">{inbox.data?.note ? tx(inbox.data.note) : tx('Nothing waits for you now')}</div>
            </div>
          ) : (
            items.slice(0, SHOWN).map((i) => <Row key={`${i.kind}-${i.id}`} item={i} onOpen={() => go(i.link)} />)
          )}
        </div>
        <div className="flex items-center justify-between px-3 py-2 border-t border-border/60 bg-muted/20">
          <Link href="/inbox" onClick={() => setOpen(false)} className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1">
            {total > SHOWN ? tx('See all {{n}}', { n: total }) : tx('Open my inbox')} <ArrowRight size={12} className="rtl:rotate-180" />
          </Link>
          <Link href="/jobs" onClick={() => setOpen(false)} className="text-xs text-muted-foreground hover:text-foreground">{tx('Follow a job')}</Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Row({ item, onOpen }: { item: InboxItem; onOpen: () => void }) {
  const { tx } = useTx();
  const Icon = KIND_ICON[item.kind] ?? InboxIcon;
  return (
    <button onClick={onOpen} className="w-full text-start flex items-start gap-3 px-3 py-2.5 border-b border-border/40 hover:bg-foreground/[0.04] transition-colors">
      <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center shrink-0 mt-0.5 relative">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <span className={cn('absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full', TONE_DOT[itemTone(item)])} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-medium leading-snug line-clamp-2">{sayIn(item.i18n)}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground">
          <span>{fmtAgo(item.since)}</span>
          {item.due && <span className={cn(item.overdue && 'text-rose-600 dark:text-rose-300 font-medium')}>{item.overdue ? tx('Overdue') : tx('Due')} {fmtDate(item.due)}</span>}
          {item.mine && <span className="text-brand-700 dark:text-brand-300 font-medium">{tx('Assigned to me')}</span>}
          {item.jobNo && <span className="font-mono">{tx('Job')} {item.jobNo}</span>}
        </div>
      </div>
    </button>
  );
}

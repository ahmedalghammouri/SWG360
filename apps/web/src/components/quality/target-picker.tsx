'use client';

/**
 * Find what an NCR or a hold names by typing or scanning: a unit by its serial
 * number or tag, a work order, a lot or serial of material, an item. The API
 * searches this plant only.
 */
import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Box, ClipboardList, Loader2, Package, Search, Server, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Mono, StatusPill } from '@/components/swg/ui';
import { TARGET_LABEL, type Target, type TargetKind, type Targets } from './types';

const ICON: Record<TargetKind, React.ElementType> = { PANEL: Server, PRODUCTION_ORDER: ClipboardList, INVENTORY_UNIT: Package, ITEM: Box };

export function TargetPicker({ kinds, value, onChange, autoFocus }: { kinds: TargetKind[]; value: Target | null; onChange: (t: Target | null) => void; autoFocus?: boolean }) {
  const { tx } = useTx();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const found = useQuery({ queryKey: ['quality-targets', q], queryFn: () => api.get<Targets>('/quality/targets', { params: { q } }), enabled: q.length >= 2, staleTime: 10_000 });

  if (value) {
    const Icon = ICON[value.kind];
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2">
        <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2"><span className="text-[11px] text-muted-foreground">{tx(TARGET_LABEL[value.kind])}</span><Mono className="font-semibold">{value.ref}</Mono>{value.status && <StatusPill status={value.status} />}</div>
          <div className="text-xs text-muted-foreground truncate"><bdi>{value.detail}</bdi></div>
        </div>
        <button type="button" onClick={() => onChange(null)} className="rounded p-1 hover:bg-muted" aria-label={tx('Pick another')}><X className="w-4 h-4" /></button>
      </div>
    );
  }

  const d = found.data;
  const rows: Target[] = [];
  if (d && kinds.includes('PANEL')) for (const p of d.panels) rows.push({ kind: 'PANEL', id: p.id, ref: p.serialNo, detail: `${p.tag} · ${p.productionOrder.orderNo}`, status: p.status, steps: p.panelOperations });
  if (d && kinds.includes('PRODUCTION_ORDER')) for (const o of d.orders) rows.push({ kind: 'PRODUCTION_ORDER', id: o.id, ref: o.orderNo, detail: tx('{{n}} unit(s)', { n: o.quantity }), status: o.status });
  if (d && kinds.includes('INVENTORY_UNIT')) for (const u of d.units) rows.push({ kind: 'INVENTORY_UNIT', id: u.id, ref: u.lotNo ?? u.serialNo ?? '', detail: `${u.item.itemNo} ${u.item.description}${u.supplier ? ` · ${u.supplier.name}` : ''}`, status: u.status, itemId: u.item.id, supplierId: u.supplier?.id });
  if (d && kinds.includes('ITEM')) for (const i of d.items) rows.push({ kind: 'ITEM', id: i.id, ref: i.itemNo, detail: i.description });

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input value={text} onChange={(e) => setText(e.target.value)} autoFocus={autoFocus} className="ps-9" dir="auto"
          placeholder={tx(kinds.length === 1 ? 'Type or scan the number' : 'Type or scan a serial number, a tag, an order, a lot or an item')} />
        {found.isFetching && <Loader2 className="absolute end-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-muted-foreground" />}
      </div>
      {q.length >= 2 && !found.isFetching && d && !rows.length && <p className="text-xs text-muted-foreground px-1">{tx('Nothing in this plant matches')}</p>}
      {!!rows.length && (
        <ul className="max-h-56 overflow-y-auto rounded-lg border divide-y">
          {rows.map((r) => {
            const Icon = ICON[r.kind];
            return (
              <li key={`${r.kind}-${r.id}`}>
                <button type="button" onClick={() => { onChange(r); setText(''); }} className={cn('w-full flex items-center gap-3 px-3 py-2 text-start hover:bg-muted')}>
                  <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-[11px] text-muted-foreground w-20 shrink-0">{tx(TARGET_LABEL[r.kind])}</span>
                  <Mono className="font-semibold shrink-0">{r.ref}</Mono>
                  <span className="text-xs text-muted-foreground truncate flex-1"><bdi>{r.detail}</bdi></span>
                  {r.status && <span className="text-[11px] text-muted-foreground shrink-0">{tx(humanize(r.status))}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

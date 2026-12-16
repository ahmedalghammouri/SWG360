'use client';

import Link from 'next/link';

import { refHint, refLabel, type Meta } from '@/lib/meta';
import type { RegField } from '@/lib/registry';
import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { Mono, StatusPill } from '@/components/swg/ui';

export const STATUSY = /status|result|verdict|severity|disposition|stage|state/i;

/** One value of a record, shown by its type: reference as a link, status as a pill, numbers aligned. */
export function CellValue({ meta, f, row }: { meta?: Meta; f: RegField; row: Record<string, unknown> }) {
  const { tx } = useTx();
  const v = row[f.name];
  if (f.kind === 'ref') {
    const l = refLabel(meta, f, row);
    if (!l) return <span className="text-muted-foreground">—</span>;
    const target = meta?.models.find((m) => m.name === f.ref);
    const hint = refHint(meta, f, row);
    return (
      <Link href={`/data/${target?.slug}/${v}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
        <bdi>{l}</bdi>{hint && <span className="block text-[11px] text-muted-foreground leading-tight">{/^[A-Z][A-Z0-9_]+$/.test(hint) ? tx(humanize(hint)) : hint}</span>}
      </Link>
    );
  }
  if (v == null || v === '') return <span className="text-muted-foreground">—</span>;
  if (f.kind === 'enum') return STATUSY.test(f.name) ? <StatusPill status={String(v)} /> : <span>{tx(humanize(String(v)))}</span>;
  if (f.type === 'Boolean') return <span>{v ? tx('Yes') : tx('No')}</span>;
  if (f.type === 'DateTime') return <span className="whitespace-nowrap">{fmtDate(v, /At$/.test(f.name))}</span>;
  if (['Int', 'Float', 'Decimal', 'BigInt'].includes(f.type)) return <span className="tabular-nums">{fmtNum(v, f.type === 'Int' ? 0 : 2)}</span>;
  const s = String(v);
  if (/No$|Code$|code$|^code|serial|lot|^sku/i.test(f.name)) return <Mono>{s}</Mono>;
  return <span className="line-clamp-2 max-w-[28ch]">{s}</span>;
}

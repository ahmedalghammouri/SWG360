'use client';

import { useEffect, useMemo, useState, useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { cn } from '@/lib/utils';
import { fieldLabel, type RegField } from '@/lib/registry';
import { SYSTEM_FIELDS, type Meta, type MetaModel } from '@/lib/meta';
import { humanize, useTx } from '@/lib/swg';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { InfoTip } from '@/components/swg/info-tip';
import { shortHint } from '@/components/swg/form-bits';

interface Option { id: string; label: string; labelAr?: string | null; hint: string | null; hintAr?: string | null }

/** Searchable picker for a reference field, asking the data API as you type. */
export function RefPicker({ meta, target, value, onChange, placeholder }: {
  meta: Meta; target: string; value: string | null; onChange: (id: string | null) => void; placeholder?: string;
}) {
  const { tx, lang } = useTx();
  const model = meta.models.find((m) => m.name === target);
  const slug = model?.slug ?? target;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q), 250); return () => clearTimeout(t); }, [q]);

  const list = useQuery({
    queryKey: ['options', slug, term], enabled: open,
    queryFn: () => api.get<Option[]>(`/data/${slug}/options`, { params: term ? { q: term } : {} }),
  });
  const current = useQuery({
    queryKey: ['options', slug, 'id', value], enabled: !!value,
    queryFn: () => api.get<Option[]>(`/data/${slug}/options`, { params: { ids: value } }),
  });
  const named = (o?: Option) => (o ? (lang === 'ar' && o.labelAr) || o.label : undefined);
  const label = named(current.data?.[0]);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="w-full h-9 rounded-md border bg-background px-3 text-sm flex items-center justify-between gap-2 text-start hover:bg-muted/40">
          <span className={cn('truncate', !value && 'text-muted-foreground')}>{value ? (label ?? '…') : (placeholder ?? tx('Select…'))}</span>
          <span className="flex items-center gap-1 shrink-0">
            {value && <X className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); onChange(null); }} />}
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-[100] w-[var(--radix-popover-trigger-width)] min-w-[260px] rounded-lg border bg-popover shadow-lg p-1.5">
          <div className="relative mb-1">
            <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search…')} className="h-8 ps-8 text-sm" />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {list.isLoading ? <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin" /></div>
              : !list.data?.length ? <div className="py-4 text-center text-xs text-muted-foreground">{tx('No matches')}</div>
              : list.data.map((o) => (
                <button key={o.id} type="button" onClick={() => { onChange(o.id); setOpen(false); }} className={cn('w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted', o.id === value && 'bg-brand-500/10')}>
                  <span className="min-w-0"><span className="block truncate">{named(o)}</span>{o.hint && <span className="block truncate text-[11px] text-muted-foreground">{(lang === 'ar' && o.hintAr) || (/^[A-Z][A-Z0-9_]+$/.test(o.hint) ? tx(humanize(o.hint)) : o.hint)}</span>}</span>
                  {o.id === value && <Check className="w-4 h-4 text-brand-600 shrink-0" />}
                </button>
              ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const LONG_TEXT = /description|notes?$|reason|instruction|comment|hazards|controls|minutes|remarks|body|address/i;

/** Fields a person fills in on a form: no system columns, no lists. */
export function editableFields(m: MetaModel) {
  return m.fields.filter((f) => !SYSTEM_FIELDS.has(f.name) && !f.list && !(f.name.endsWith('Hash')) && f.name !== 'passwordHash');
}

export const isRequired = (f: RegField) => !f.optional && f.default == null && f.type !== 'Boolean';

function toInput(f: RegField, v: unknown): string {
  if (v == null) return '';
  if (f.type === 'DateTime') {
    // The picker works in the reader's own clock; cutting the UTC text moved the time by the zone offset on every save.
    const d = new Date(String(v));
    if (Number.isNaN(+d)) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  if (f.kind === 'json') return JSON.stringify(v, null, 2);
  return String(v);
}

/** Values typed in the form, converted to what the API expects. Empty strings become null. */
export function toPayload(fields: RegField[], values: Record<string, string>) {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (!(f.name in values)) continue;
    const raw = values[f.name];
    if (raw === '' || raw == null) { out[f.name] = null; continue; }
    if (f.type === 'Boolean') out[f.name] = raw === 'true';
    else if (['Int', 'Float', 'Decimal', 'BigInt'].includes(f.type)) out[f.name] = Number(raw);
    else if (f.type === 'DateTime') out[f.name] = new Date(raw).toISOString();
    else if (f.kind === 'json') { try { out[f.name] = JSON.parse(raw); } catch { out[f.name] = raw; } }
    else out[f.name] = raw;
  }
  return out;
}

export function initialValues(fields: RegField[], row?: Record<string, unknown> | null) {
  const v: Record<string, string> = {};
  for (const f of fields) v[f.name] = row ? toInput(f, row[f.name]) : (f.type === 'Boolean' ? (f.default === 'true' ? 'true' : 'false') : '');
  return v;
}

/** The fields of a guided form: the chosen ones in the chosen order, or every editable field. */
export function formFields(model: MetaModel, only?: string[]): RegField[] {
  const all = editableFields(model);
  if (!only) return all;
  return only.map((n) => all.find((f) => f.name === n)).filter((f): f is RegField => !!f);
}

/**
 * A form generated from the data model: one control per field, by its type.
 * `only` picks and orders the fields of a guided form; `pickers` turns a plain
 * text field that holds another record's id into a search box for that table;
 * `labels` and `hints` word a field the way the screen's reader says it.
 */
export function RecordFields({ meta, model, values, onChange, only, pickers, labels, hints, choices, docs = true }: {
  meta: Meta; model: MetaModel; values: Record<string, string>; onChange: (name: string, v: string) => void;
  only?: string[]; pickers?: Record<string, string>; labels?: Record<string, string>; hints?: Record<string, string>;
  /** false = show only the hints the screen wrote, not the data model's own notes (which are written for integrators). */
  docs?: boolean;
  /** Field name → the values a free-text field may take here, as a drop-down. */
  choices?: Record<string, Array<{ value: string; label: string }>>;
}) {
  const { tx } = useTx();
  const fields = useMemo(() => formFields(model, only), [model, only]);
  const base = useId();
  return (
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `${base}-${f.name}`;
        const hint = hints?.[f.name] ?? (docs ? f.doc : undefined);
        const hintText = hint ? tx(hint) : undefined;
        const label = (
          <div className="flex items-center gap-0.5">
            <Label htmlFor={id} className="text-xs font-medium">
              {tx(labels?.[f.name] ?? fieldLabel(f.name))}{isRequired(f) && <span className="text-rose-500"> *</span>}
            </Label>
            {hintText && !shortHint(hintText) && <InfoTip size="xs">{hintText}</InfoTip>}
          </div>
        );
        const v = values[f.name] ?? '';
        const wide = f.kind === 'json' || (f.type === 'String' && LONG_TEXT.test(f.name));
        let control: React.ReactNode;
        if (pickers?.[f.name]) {
          control = <RefPicker meta={meta} target={pickers[f.name]} value={v || null} onChange={(id) => onChange(f.name, id ?? '')} />;
        } else if (choices?.[f.name]) {
          const opts = choices[f.name].map((o) => ({ value: o.value, label: tx(o.label) }));
          // A value saved before the list existed stays selectable.
          if (v && !opts.some((o) => o.value === v)) opts.unshift({ value: v, label: v });
          control = <SelectMenu fullWidth size="md" value={v} onValueChange={(x) => onChange(f.name, x)} options={f.optional ? [{ value: '', label: '—' }, ...opts] : opts} placeholder={tx('Select…')} />;
        } else if (f.kind === 'ref' && f.ref) {
          control = <RefPicker meta={meta} target={f.ref} value={v || null} onChange={(id) => onChange(f.name, id ?? '')} />;
        } else if (f.kind === 'enum') {
          const opts = (meta.enums[f.type] ?? []).map((e) => ({ value: e, label: tx(humanize(e)) }));
          control = <SelectMenu fullWidth size="md" value={v} onValueChange={(x) => onChange(f.name, x)} options={f.optional ? [{ value: '', label: '—' }, ...opts] : opts} placeholder={tx('Select…')} />;
        } else if (f.type === 'Boolean') {
          control = (
            <label className="flex items-center gap-2 h-9 text-sm">
              <input id={id} type="checkbox" className="w-4 h-4 accent-brand-600" checked={v === 'true'} onChange={(e) => onChange(f.name, e.target.checked ? 'true' : 'false')} />
              {tx('Yes')}
            </label>
          );
        } else if (f.kind === 'json') {
          control = <Textarea id={id} rows={4} className="font-mono text-xs" value={v} onChange={(e) => onChange(f.name, e.target.value)} />;
        } else if (wide) {
          control = <Textarea id={id} rows={3} value={v} onChange={(e) => onChange(f.name, e.target.value)} />;
        } else {
          const type = f.type === 'DateTime' ? 'datetime-local' : ['Int', 'Float', 'Decimal', 'BigInt'].includes(f.type) ? 'number' : /^(start|end)Time$/.test(f.name) ? 'time' : 'text';
          control = <Input id={id} type={type} step={f.type === 'Int' ? 1 : 'any'} value={v} onChange={(e) => onChange(f.name, e.target.value)} dir={/Ar$/.test(f.name) ? 'rtl' : undefined} />;
        }
        return (
          <div key={f.name} className={cn('space-y-1.5', wide && 'sm:col-span-2')}>
            {label}
            {control}
            {hintText && shortHint(hintText) && <p className="text-[11px] text-muted-foreground">{hintText}</p>}
          </div>
        );
      })}
    </div>
  );
}

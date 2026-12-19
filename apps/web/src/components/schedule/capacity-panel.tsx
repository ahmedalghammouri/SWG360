'use client';

/**
 * What the plan is built on, beside the stations: the shifts each department
 * works, planned overtime, who can do the steps that ask for a skill on each
 * shift, and the stations and machines that are stopped. The schedule and the
 * forecast read the same records, so a change here moves both at once.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, CalendarPlus, Loader2, Trash2, UsersRound, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Field } from '@/components/swg/form-bits';
import { Loading, Mono, Section, StatusPill } from '@/components/swg/ui';
import { InfoTip } from '@/components/swg/info-tip';

export interface Capacity {
  timeZone: string;
  canEdit: boolean;
  labourOn: boolean;
  departments: Array<{ key: string; department: string | null; uses: string[]; shifts: string[]; hoursPerDay: number }>;
  days: Array<{ date: string; day: string; hours: Record<string, number>; overtime: boolean }>;
  shifts: Array<{ id: string; code: string; name: string; start: string; end: string; breakMinutes: number; workDays: string | null; isActive: boolean; inSchedule: boolean; main: 'DAY' | 'COPPER' | null; department: string | null; people: number }>;
  overtime: Array<{ id: string; department: string | null; from: string; to: string; start: string; end: string; reason: string | null; by: string | null; hours: number }>;
  labour: Array<{ key: string; skill: { code: string; name: string; nameAr: string | null }; level: number; steps: number; hours: number; people: number; shifts: Array<{ shift: string; people: number }>; counted: boolean }>;
  down: Array<{ id: string; code: string; machine: boolean; kind: string; since: string; from: string; until: string; expected: boolean; booked: boolean; note: string | null }>;
}

const DEPARTMENTS = ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY', 'WAREHOUSE', 'SHIPPING'];

/** A plant-local date (YYYY-MM-DD) a number of days from today. */
const dayFrom = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); return d.toISOString().slice(0, 10); };
/** An instant as the value of a datetime-local input on this screen's clock. */
const localInput = (iso: string) => { const d = new Date(iso); const p = (x: number) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

export function CapacityPanel() {
  const { tx, pick } = useTx();
  const q = useQuery({ queryKey: ['schedule-capacity'], queryFn: () => api.get<Capacity>('/schedule/capacity'), staleTime: 30_000 });
  const c = q.data;
  const deptName = (d: string | null) => (d ? tx(humanize(d)) : tx('Every department'));

  const labour = useAction((on: boolean) => api.patch('/schedule/capacity', { labour: on }), { success: (r) => ((r as { labour: boolean }).labour ? tx('The plan now counts the qualified people on shift.') : tx('The plan now counts the stations alone.')) });
  const remove = useAction((id: string) => api.delete(`/schedule/overtime/${id}`), { success: tx('Overtime taken off the plan.') });

  if (q.isLoading) return <Section title={tx('Capacity: shifts, overtime and people')} icon={CalendarClock}><Loading /></Section>;
  if (!c) return null;
  const rows = c.departments;

  return (
    <Section
      title={tx('Capacity: shifts, overtime and people')}
      info={tx('What the plan is built on besides the stations. The schedule, the forecast and the delivery date all use it.')}
      icon={CalendarClock}
      actions={
        <label className={cn('flex items-center gap-2 text-xs', !c.canEdit && 'opacity-60')}>
          <Checkbox checked={c.labourOn} disabled={!c.canEdit || labour.isPending} onCheckedChange={(v) => labour.mutate(v === true)} />
          {tx('Count the qualified people on shift')}
        </label>
      }
    >
      <div className="space-y-6">
        {/* ── working hours, next two weeks */}
        <div className="space-y-2">
          <h4 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Working hours, next two weeks')}<InfoTip className="normal-case tracking-normal">{tx('Hours above the normal day come from planned overtime.')}</InfoTip></h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="px-2 py-1 text-start font-medium">{tx('Department')}</th>
                  {c.days.map((d) => (
                    <th key={d.date} className={cn('px-1 py-1 text-center font-medium whitespace-nowrap', d.overtime && 'text-amber-700 dark:text-amber-300')}>
                      <div>{tx(d.day)}</div><div className="tabular-nums">{d.date.slice(8)}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t">
                    <td className="px-2 py-1.5">
                      <div className="font-medium">{r.department ? deptName(r.department) : r.uses.length ? r.uses.filter(Boolean).map((u) => tx(humanize(u))).join(tx(', ')) : tx('Every department')}</div>
                      <div className="text-[11px] text-muted-foreground">{tx('Shifts')}: {r.shifts.join(' + ')} · {tx('{{h}} h a day', { h: fmtNum(r.hoursPerDay, 1) })}</div>
                    </td>
                    {c.days.map((d) => {
                      const h = d.hours[r.key] ?? 0;
                      return <td key={d.date} className={cn('px-1 py-1.5 text-center tabular-nums', !h && 'text-muted-foreground/50', h > r.hoursPerDay + 0.05 && 'font-semibold text-amber-700 dark:text-amber-300')}>{h ? fmtNum(h, 1) : '—'}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* ── shifts */}
          <div className="space-y-2">
            <h4 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Shifts')}<InfoTip className="normal-case tracking-normal">
              {tx('A second or night shift is planned when it is marked "in the schedule". Shifts and the shift of each person are kept under')}{' '}
              <Link href="/admin/people/shifts" className="underline underline-offset-2">{tx('Administration, People, Shifts')}</Link>.
            </InfoTip></h4>
            <ul className="divide-y rounded-lg border">
              {c.shifts.filter((s) => s.isActive).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="flex items-center gap-2"><Mono className="font-semibold">{s.code}</Mono><span className="truncate">{s.name}</span></span>
                    <span className="block text-[11px] text-muted-foreground" dir="ltr">{s.start}–{s.end} · {s.workDays}{s.breakMinutes ? ` · ${s.breakMinutes}′` : ''}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{tx('{{n}} people', { n: s.people })}</span>
                    {s.main === 'DAY' && <StatusPill tone="good" label={tx('Main shift')} />}
                    {s.main === 'COPPER' && <StatusPill tone="good" label={tx('Copper shop shift')} />}
                    {!s.main && s.inSchedule && <StatusPill tone="info" label={s.department ? tx('Planned for {{d}}', { d: deptName(s.department) }) : tx('Planned for every department')} />}
                    {!s.main && !s.inSchedule && <StatusPill tone="muted" label={tx('Not planned')} />}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* ── overtime */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Planned overtime')}</h4>
            {c.overtime.length ? (
              <ul className="divide-y rounded-lg border">
                {c.overtime.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{deptName(o.department)}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {o.from === o.to ? fmtDate(o.from) : `${fmtDate(o.from)} → ${fmtDate(o.to)}`} · <bdi dir="ltr">{o.start}–{o.end}</bdi> · {tx('{{h}} h in all', { h: fmtNum(o.hours, 1) })}{o.reason ? ` · ${o.reason}` : ''}
                      </span>
                    </span>
                    {c.canEdit && <Button variant="ghost" size="sm" className="text-rose-700" disabled={remove.isPending} onClick={() => remove.mutate(o.id)} aria-label={tx('Take the overtime off the plan')}><Trash2 className="w-4 h-4" /></Button>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{tx('No overtime planned.')}</p>}
            {c.canEdit && <OvertimeForm />}
          </div>
        </div>

        {/* ── people */}
        <div className="space-y-2">
          <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><UsersRound className="w-3.5 h-3.5" />{tx('Qualified people for the open steps')}<InfoTip className="normal-case tracking-normal">{tx('Each step that asks for a skill takes one person who has it at that level or higher, on shift, for as long as it runs. An expired certificate does not count.')}</InfoTip></h4>
          {!c.labourOn && <p className="text-xs text-amber-700 dark:text-amber-300">{tx('The plan does not count people now: each station works as many units as its crews, whoever is on shift.')}</p>}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2 text-start">{tx('Skill')}</th>
                  <th className="px-3 py-2 text-end">{tx('Level')}</th>
                  <th className="px-3 py-2 text-end">{tx('Open steps')}</th>
                  <th className="px-3 py-2 text-end">{tx('Hours')}</th>
                  <th className="px-3 py-2 text-start">{tx('People by shift')}</th>
                </tr>
              </thead>
              <tbody>
                {c.labour.map((l) => (
                  <tr key={l.key} className="border-b last:border-0">
                    <td className="px-3 py-2"><div className="font-medium">{pick(l.skill)}</div><Mono className="text-[11px] text-muted-foreground">{l.skill.code}</Mono></td>
                    <td className="px-3 py-2 text-end tabular-nums">{l.level}+</td>
                    <td className="px-3 py-2 text-end tabular-nums">{l.steps}</td>
                    <td className="px-3 py-2 text-end tabular-nums">{fmtNum(l.hours, 1)}</td>
                    <td className="px-3 py-2">
                      {l.counted ? (
                        <span className="flex flex-wrap gap-1.5">{l.shifts.map((s) => <StatusPill key={s.shift} tone={s.people <= 1 ? 'warn' : 'neutral'} label={`${s.shift}: ${s.people}`} />)}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="w-3.5 h-3.5" />{tx('Nobody recorded with this skill: the step is planned on its station alone')}</span>
                      )}
                    </td>
                  </tr>
                ))}
                {!c.labour.length && <tr><td colSpan={5} className="px-3 py-3 text-sm text-muted-foreground">{tx('No open step asks for a skill.')}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── stopped */}
        <div className="space-y-2">
          <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><Wrench className="w-3.5 h-3.5" />{tx('Stopped stations and machines')}</h4>
          {c.down.length ? (
            <ul className="divide-y rounded-lg border">{c.down.map((d) => <DownRow key={`${d.id}:${d.code}`} d={d} canEdit={c.canEdit} />)}</ul>
          ) : <p className="text-sm text-muted-foreground">{tx('Nothing is stopped. A breakdown reported at a machine or station closes it in the plan until it is expected back.')}</p>}
        </div>
      </div>
    </Section>
  );
}

function OvertimeForm() {
  const { tx } = useTx();
  const [f, setF] = useState({ department: '', from: dayFrom(0), to: dayFrom(0), start: '17:00', end: '19:00', reason: '' });
  const add = useAction(() => api.post('/schedule/overtime', { ...f, department: f.department || null, reason: f.reason || undefined }), {
    success: tx('Overtime planned. The schedule and the forecast use it now.'),
    onDone: () => setF((x) => ({ ...x, reason: '' })),
  });
  return (
    <form className="grid grid-cols-2 sm:grid-cols-6 gap-2 rounded-lg border border-dashed p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
      <Field label={tx('Department')} className="col-span-2 sm:col-span-2">
        <SelectMenu fullWidth size="md" value={f.department} onValueChange={(v) => setF((x) => ({ ...x, department: v }))}
          options={[{ value: '', label: tx('Every department') }, ...DEPARTMENTS.map((d) => ({ value: d, label: tx(humanize(d)) }))]} />
      </Field>
      <Field label={tx('From')} className="sm:col-span-2"><Input type="date" value={f.from} onChange={(e) => setF((x) => ({ ...x, from: e.target.value, to: x.to < e.target.value ? e.target.value : x.to }))} /></Field>
      <Field label={tx('Until')} className="sm:col-span-2"><Input type="date" value={f.to} min={f.from} onChange={(e) => setF((x) => ({ ...x, to: e.target.value }))} /></Field>
      <Field label={tx('Starts')} className="sm:col-span-1"><Input type="time" dir="ltr" value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} /></Field>
      <Field label={tx('Ends')} className="sm:col-span-1"><Input type="time" dir="ltr" value={f.end} onChange={(e) => setF((x) => ({ ...x, end: e.target.value }))} /></Field>
      <Field label={tx('Why')} className="col-span-2 sm:col-span-3"><Input value={f.reason} maxLength={200} dir="auto" placeholder={tx('For example: catch up on job 24017 before FAT')} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
      <div className="col-span-2 sm:col-span-1 flex items-end">
        <Button type="submit" size="sm" className="w-full" disabled={add.isPending}>{add.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarPlus className="w-4 h-4" />}{tx('Plan it')}</Button>
      </div>
      <p className="col-span-2 sm:col-span-6 text-[11px] text-muted-foreground">{tx('The hours are added on every date of the range, a Friday or Saturday too. An end at or before the start runs into the next morning.')}</p>
    </form>
  );
}

function DownRow({ d, canEdit }: { d: Capacity['down'][number]; canEdit: boolean }) {
  const { tx } = useTx();
  const [back, setBack] = useState(localInput(d.until));
  const save = useAction(() => api.patch(`/schedule/downtimes/${d.id}`, { expectedEndAt: new Date(back).toISOString() }), { success: tx('Saved. The plan keeps it closed until then.') });
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="flex items-center gap-2"><Mono className="font-semibold">{d.code}</Mono><StatusPill tone={d.kind === 'PLANNED' ? 'info' : 'bad'} label={tx(humanize(d.kind))} />{d.machine && <span className="text-[11px] text-muted-foreground">{tx('machine')}</span>}</span>
        <span className="block text-[11px] text-muted-foreground">
          {d.booked ? tx('Booked from {{a}}', { a: fmtDate(d.from, true) }) : tx('Stopped since {{a}}', { a: fmtDate(d.since, true) })} · {d.expected || d.booked ? tx('back {{b}}', { b: fmtDate(d.until, true) }) : tx('back about {{b}}, as past stops lasted', { b: fmtDate(d.until, true) })}
          {d.note ? ` · ${d.note}` : ''}
        </span>
      </span>
      {canEdit && !d.booked && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className="text-[11px] text-muted-foreground" htmlFor={`back-${d.id}-${d.code}`}>{tx('Expected back')}</label>
          <Input id={`back-${d.id}-${d.code}`} type="datetime-local" className="h-8 w-48" value={back} onChange={(e) => setBack(e.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={save.isPending || !back}>{tx('Save')}</Button>
        </form>
      )}
    </li>
  );
}

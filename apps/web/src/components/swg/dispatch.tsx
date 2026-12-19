'use client';

/**
 * From the plan to the station and the person (shop floor, supervisor):
 *  - the day's plan: approve it (each step held at its station and start) or release it;
 *  - give one step: the qualified people on shift, best first and why, who is left out and why, the teams;
 *  - give many steps at once: a unit, a stage, a department or the whole shift, to a person, a team or the best qualified each;
 *  - an absent person: their open steps with suggested replacements.
 * The API's reasons arrive as sentences with blanks (common/say.ts) and read in the screen's language.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Lock, LockOpen, Sparkles, UserMinus, Users, Wand2 } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, saidText, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SelectMenu } from '@/components/ui/select-menu';
import { Mono } from '@/components/swg/ui';

interface Said { message: string; i18n?: { key: string; vars?: Record<string, unknown> } }
interface PersonRow {
  id: string; employeeNo: string; name: string; nameAr: string | null; team: { code: string; name: string } | null;
  onShift: boolean; busyNow: boolean; loadMin: number; level: number | null; qualified: boolean; score: number; reasons: Said[]; notes: Said[];
}
interface Candidates {
  operationId: string; serial: string; opNo: number; name: string; nameAr: string | null;
  skill: { code: string | null; name: string | null; nameAr: string | null; level: number } | null;
  anyOnShift: boolean; suggested: string | null; current: { employeeId: string | null; teamId: string | null } | null;
  eligible: PersonRow[]; excluded: PersonRow[];
  teams: Array<{ id: string; code: string; name: string; members: number; qualified: number; onShift: number; inArea: boolean }>;
}
export interface DayPlan { date: string; workingDay: boolean; approved: boolean; held: number; at: string | null; by: { name: string; nameAr: string | null } | null }
interface BulkResult { asked: number; given: number; refused: number; results: Array<{ operationId: string; serial: string | null; opNo: number | null; ok: boolean; to?: string | null; reason?: Said }> }

const said = (s: Said | undefined) => saidText(s as never);
/** Minutes as the screen reads them: "45 min", "2.5 h". */
const useHours = () => { const { tx } = useTx(); return (m: number) => (m >= 60 ? tx('{{n}} h', { n: Math.round(m / 6) / 10 }) : tx('{{n}} min', { n: m })); };

// ───────────────────────────────────────────────────────────── day plan

export function DayPlanBar({ plan, canApprove, today }: { plan: DayPlan; canApprove: boolean; today: boolean }) {
  const { tx, pick } = useTx();
  const approve = useAction(() => api.post<{ held: number; keptPins: number }>('/shop-floor/day-plan/approve', { date: plan.date }), {
    success: (r) => tx('Plan approved: {{n}} steps held at their station and start', { n: r.held }),
  });
  const release = useAction(() => api.post<{ released: number }>('/shop-floor/day-plan/release', { date: plan.date }), {
    success: (r) => tx('Plan released: {{n}} steps back to the scheduler', { n: r.released }),
  });
  return (
    <div className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3', plan.approved ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-amber-500/40 bg-amber-500/5')}>
      {plan.approved ? <Lock className="w-5 h-5 text-emerald-600" /> : <LockOpen className="w-5 h-5 text-amber-600" />}
      <div className="flex-1 min-w-[16rem]">
        <div className="font-semibold text-sm">
          {today ? tx('Today\'s plan') : tx('Plan for {{d}}', { d: fmtDate(plan.date) })}
          {' · '}
          {plan.approved ? tx('approved') : tx('not approved yet')}
        </div>
        <div className="text-xs text-muted-foreground">
          {plan.approved
            ? tx('{{n}} steps held at their station and start by {{who}}, {{when}}', { n: plan.held, who: plan.by ? pick(plan.by) : '—', when: plan.at ? fmtDate(plan.at, true) : '—' })
            : tx('The schedule still moves steps between stations. Approve it so every station and tablet shows the same plan all day.')}
        </div>
      </div>
      {canApprove && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => approve.mutate()} disabled={approve.isPending || !plan.workingDay}>
            {approve.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}{plan.approved ? tx('Approve again') : tx('Approve the plan')}
          </Button>
          {plan.approved && <Button size="sm" variant="outline" onClick={() => release.mutate()} disabled={release.isPending}>{tx('Release the plan')}</Button>}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── one step

function PersonLine({ p, suggested, onPick, busy }: { p: PersonRow; suggested?: boolean; onPick?: () => void; busy?: boolean }) {
  const { tx, lang } = useTx();
  const hours = useHours();
  return (
    <li className={cn('flex items-center gap-3 px-3 py-2', suggested && 'bg-brand-500/5')}>
      <span className={cn('w-2 h-2 rounded-full shrink-0', p.onShift ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate flex items-center gap-1.5">
          {lang === 'ar' && p.nameAr ? p.nameAr : p.name} <Mono className="text-[11px] text-muted-foreground">{p.employeeNo}</Mono>
          {suggested && <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 text-white px-1.5 py-0.5 text-[10px]"><Sparkles className="w-3 h-3" />{tx('Suggested')}</span>}
        </div>
        <div className="text-[11px] text-muted-foreground truncate">
          {p.team ? tx(p.team.name) : tx('No team')}
          {p.level != null && <> · {tx('level {{n}}', { n: p.level })}</>}
          {' · '}{tx('{{h}} already given', { h: hours(p.loadMin) })}
          {[...p.reasons, ...p.notes].map((r, i) => <span key={i} className={cn(p.reasons.includes(r) ? 'text-rose-600' : 'text-amber-600')}> · {said(r)}</span>)}
        </div>
      </div>
      {onPick && <Button size="sm" variant={suggested ? 'default' : 'outline'} onClick={onPick} disabled={busy}>{tx('Give')}</Button>}
    </li>
  );
}

/** Give one step to a qualified person or a team, with the suggestion and who is left out. */
export function AssignDialog({ operationId, open, onOpenChange }: { operationId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { tx, pick } = useTx();
  const [showOut, setShowOut] = useState(false);
  const q = useQuery({ queryKey: ['candidates', operationId], queryFn: () => api.get<Candidates>(`/shop-floor/tasks/${operationId}/candidates`), enabled: open && !!operationId });
  const give = useAction((to: { employeeId?: string | null; teamId?: string | null }) => api.post(`/shop-floor/tasks/${operationId}/assign`, to), {
    success: tx('Task assigned'), onDone: () => onOpenChange(false),
  });
  const c = q.data;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{c ? <><Mono>{c.serial}</Mono> · {c.opNo} {pick(c)}</> : tx('Give the step')}</DialogTitle>
          <DialogDescription>
            {c?.skill ? tx('Needs {{skill}} at level {{n}} or above. Only qualified people can be given it.', { skill: pick({ name: c.skill.name ?? c.skill.code ?? '', nameAr: c.skill.nameAr }), n: c.skill.level }) : tx('No skill needed for this step.')}
            {c && !c.anyOnShift && <> {tx('Nobody has clocked in yet: every qualified person is shown.')}</>}
          </DialogDescription>
        </DialogHeader>
        {q.isLoading || !c ? <div className="py-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : (
          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">{c.anyOnShift ? tx('Qualified and on shift') : tx('Qualified')} · {c.eligible.length}</div>
              {c.eligible.length ? (
                <ul className="divide-y rounded-lg border">
                  {c.eligible.map((p) => <PersonLine key={p.id} p={p} suggested={p.id === c.suggested} busy={give.isPending} onPick={() => give.mutate({ employeeId: p.id })} />)}
                </ul>
              ) : <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{tx('Nobody on shift is qualified for this step. Give it to a team, or train someone.')}</div>}
            </div>
            {!!c.teams.length && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">{tx('Or give it to a team: any qualified member takes it at the tablet')}</div>
                <div className="flex flex-wrap gap-2">
                  {c.teams.map((t) => (
                    <Button key={t.id} size="sm" variant={c.current?.teamId === t.id ? 'default' : 'outline'} disabled={give.isPending} onClick={() => give.mutate({ teamId: t.id })}>
                      <Users />{tx(t.name)} <span className="text-[10px] opacity-70">{tx('{{q}} qualified, {{s}} on shift', { q: t.qualified, s: t.onShift })}</span>
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {!!c.excluded.length && (
              <div>
                <button type="button" className="text-xs text-brand-600 hover:underline" onClick={() => setShowOut((v) => !v)}>
                  {showOut ? tx('Hide the people left out') : tx('Why are the others not listed? ({{n}})', { n: c.excluded.length })}
                </button>
                {showOut && <ul className="mt-1 divide-y rounded-lg border opacity-80">{c.excluded.map((p) => <PersonLine key={p.id} p={p} />)}</ul>}
              </div>
            )}
            {(c.current?.employeeId || c.current?.teamId) && (
              <Button size="sm" variant="ghost" onClick={() => give.mutate({ employeeId: null, teamId: null })} disabled={give.isPending}><UserMinus />{tx('Take the step back')}</Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────────────────────────────────────── many steps

interface BulkTask { operationId: string | null; unitId: string | null; serial: string; stage: string; department: string | null; status: string }

/** Give the steps of a unit, a stage, a department or the whole shift at once. */
export function BulkAssignBar({ tasks, crew, teams }: {
  tasks: BulkTask[];
  crew: Array<{ id: string; name: string; nameAr: string | null; employeeNo: string; onShift: boolean }>;
  teams: Array<{ id: string; code: string; name: string }>;
}) {
  const { tx, lang } = useTx();
  const [by, setBy] = useState('all');
  const [what, setWhat] = useState('');
  const [to, setTo] = useState('auto');
  const [only, setOnly] = useState(true);
  const [result, setResult] = useState<BulkResult | null>(null);
  const units = useMemo(() => [...new Map(tasks.filter((t) => t.unitId).map((t) => [t.unitId!, t.serial])).entries()], [tasks]);
  const stages = useMemo(() => [...new Set(tasks.map((t) => t.stage))].sort(), [tasks]);
  const depts = useMemo(() => [...new Set(tasks.map((t) => t.department).filter((d): d is string => !!d))].sort(), [tasks]);
  const whatOptions = by === 'unit' ? units.map(([id, serial]) => ({ value: id, label: serial })) : by === 'stage' ? stages.map((s) => ({ value: s, label: s })) : by === 'department' ? depts.map((d) => ({ value: d, label: tx(d) })) : [];
  const run = useAction((b: Record<string, unknown>) => api.post<BulkResult>('/shop-floor/assign/bulk', b), {
    success: (r) => tx('{{g}} of {{a}} steps given', { g: r.given, a: r.asked }), onDone: (r) => setResult(r),
  });
  const go = () => {
    const body: Record<string, unknown> = { onlyUnassigned: only, scope: by === 'unit' ? 'open' : 'today' };
    if (by === 'unit') body.unitId = what;
    if (by === 'stage') body.stage = what;
    if (by === 'department') body.department = what;
    if (to === 'auto') body.auto = true;
    else if (to.startsWith('t:')) body.teamId = to.slice(2);
    else body.employeeId = to.slice(2);
    run.mutate(body);
  };
  return (
    <div className="rounded-xl border bg-card/60 px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Wand2 className="w-4 h-4 text-brand-600" /><span className="font-semibold">{tx('Give many steps')}</span>
        <SelectMenu size="md" value={by} onValueChange={(v) => { setBy(v); setWhat(''); }} options={[
          { value: 'all', label: tx('The whole shift') }, { value: 'unit', label: tx('One unit') }, { value: 'stage', label: tx('One stage') }, { value: 'department', label: tx('One department') },
        ]} />
        {by !== 'all' && <SelectMenu size="md" value={what} onValueChange={setWhat} placeholder={tx('Choose')} options={whatOptions} />}
        <span className="text-muted-foreground">{tx('to')}</span>
        <SelectMenu size="md" value={to} onValueChange={setTo} options={[
          { value: 'auto', label: tx('The best qualified person for each step') },
          ...teams.map((t) => ({ value: `t:${t.id}`, label: `${tx('Team')}: ${tx(t.name)}` })),
          ...crew.map((c) => ({ value: `e:${c.id}`, label: `${lang === 'ar' && c.nameAr ? c.nameAr : c.name} · ${c.employeeNo}${c.onShift ? '' : ` (${tx('off shift')})`}` })),
        ]} />
        <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{tx('Only steps nobody has')}</label>
        <Button size="sm" onClick={go} disabled={run.isPending || (by !== 'all' && !what)}>{run.isPending && <Loader2 className="animate-spin" />}{tx('Give')}</Button>
      </div>
      {result && (
        <div className="text-xs">
          <span className="text-emerald-600">{tx('{{g}} of {{a}} steps given', { g: result.given, a: result.asked })}</span>
          {result.refused > 0 && <ul className="mt-1 space-y-0.5 text-rose-600">{result.results.filter((r) => !r.ok).slice(0, 8).map((r) => <li key={r.operationId}><Mono className="text-[11px]">{r.serial} · {r.opNo}</Mono> {said(r.reason)}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── absence

interface Absence {
  employee: { id: string; employeeNo: string; name: string; nameAr: string | null; onShift: boolean; clockedOut: boolean };
  tasks: Array<{ operationId: string; serial: string; opNo: number; name: string; nameAr: string | null; status: string; start: string | null; station: string | null; suggestions: PersonRow[] }>;
}

/** A person is absent: their open steps, each with the suggested replacement; give one or all. */
export function AbsenceDialog({ employeeId, open, onOpenChange }: { employeeId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { tx, pick, lang } = useTx();
  const q = useQuery({ queryKey: ['absence', employeeId], queryFn: () => api.get<Absence>(`/shop-floor/absence/${employeeId}`), enabled: open && !!employeeId });
  const give = useAction((items: Array<{ operationId: string; employeeId: string }>) => api.post<BulkResult>('/shop-floor/assign/bulk', { items }), {
    success: (r) => tx('{{g}} of {{a}} steps given', { g: r.given, a: r.asked }),
  });
  const a = q.data;
  const all = (a?.tasks ?? []).filter((t) => t.suggestions[0]).map((t) => ({ operationId: t.operationId, employeeId: t.suggestions[0].id }));
  const name = (p: { name: string; nameAr: string | null }) => (lang === 'ar' && p.nameAr ? p.nameAr : p.name);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{a ? tx('{{name}} is absent: cover the steps', { name: name(a.employee) }) : tx('Absence')}</DialogTitle>
          <DialogDescription>{tx('The steps given to this person that nobody has started, each with a qualified replacement on shift.')}</DialogDescription>
        </DialogHeader>
        {q.isLoading || !a ? <div className="py-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : !a.tasks.length ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tx('No open step is given to this person.')}</div>
        ) : (
          <div className="space-y-3">
            <ul className="divide-y rounded-lg border">
              {a.tasks.map((t) => {
                const best = t.suggestions[0];
                return (
                  <li key={t.operationId} className="px-3 py-2 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm"><Mono className="font-semibold">{t.serial}</Mono> · {t.opNo} {pick(t)}</div>
                      <div className="text-[11px] text-muted-foreground">{t.station ?? '—'} · {t.start ? fmtDate(t.start, true) : '—'}</div>
                    </div>
                    {best ? (
                      <div className="text-end">
                        <div className="text-xs">{name(best)} <Mono className="text-[11px] text-muted-foreground">{best.employeeNo}</Mono></div>
                        {t.suggestions.length > 1 && <div className="text-[10px] text-muted-foreground">{tx('or')} {t.suggestions.slice(1).map((s) => name(s)).join(lang === 'ar' ? '، ' : ', ')}</div>}
                      </div>
                    ) : <span className="text-xs text-rose-600">{tx('Nobody qualified on shift')}</span>}
                    {best && <Button size="sm" variant="outline" disabled={give.isPending} onClick={() => give.mutate([{ operationId: t.operationId, employeeId: best.id }])}>{tx('Give')}</Button>}
                  </li>
                );
              })}
            </ul>
            {all.length > 1 && <Button onClick={() => give.mutate(all)} disabled={give.isPending}>{give.isPending && <Loader2 className="animate-spin" />}{tx('Give all {{n}} to the suggested people', { n: all.length })}</Button>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

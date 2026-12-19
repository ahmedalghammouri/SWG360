'use client';

/**
 * Roles: what each role may see and do. Pick a role, switch its permissions on
 * or off by area, and save. The two administrator roles always hold everything,
 * so a plant can never lock itself out. A changed role can be put back to the
 * standard set it shipped with.
 */
import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, KeyRound, Loader2, Lock, RotateCcw, Save, Undo2, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { ROLE_NOTE, byRoleOrder } from '@/lib/roles';
import { apiProblem, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SelectMenu } from '@/components/ui/select-menu';
import { Loading, Problems } from '@/components/swg/ui';
import { ConfirmDialog, Toggle, roleKey } from '@/components/swg/form-bits';
import { AdminGuard } from '@/components/swg/admin';
import { InfoTip } from '@/components/swg/info-tip';

interface Perm { id: string; key: string; label: string; labelAr: string | null; description: string | null; category: string }
interface Catalog {
  roles: string[]; fixedRoles: string[]; total: number;
  categories: Array<{ category: string; permissions: Perm[] }>;
  /** role → the permission keys of its standard set */
  defaults: Record<string, string[]>;
  /** role → active users who hold it here */
  userCounts: Record<string, number>;
}
type Matrix = Record<string, string[]>;

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export default function AdminRolesPage() {
  return (
    <AdminGuard need={['rbac:manage']}>
      <RolesScreen />
    </AdminGuard>
  );
}

function RolesScreen() {
  const { tx, lang } = useTx();
  const catalog = useQuery({ queryKey: ['rbac-catalog'], queryFn: () => api.get<Catalog>('/rbac/permissions') });
  const matrix = useQuery({ queryKey: ['rbac-matrix'], queryFn: () => api.get<Matrix>('/rbac/matrix') });
  const [chosen, setChosen] = useState<string | null>(null);
  /** Unsaved edits, per role, as the whole set of permission ids. */
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [resetting, setResetting] = useState(false);

  const roles = useMemo(() => [...(catalog.data?.roles ?? [])].sort(byRoleOrder), [catalog.data?.roles]);
  const fixed = catalog.data?.fixedRoles ?? [];
  const role = chosen ?? roles.find((r) => !fixed.includes(r)) ?? roles[0] ?? '';
  const isFixed = fixed.includes(role);
  const perms = useMemo(() => (catalog.data?.categories ?? []).flatMap((c) => c.permissions), [catalog.data?.categories]);
  const idOfKey = useMemo(() => new Map(perms.map((p) => [p.key, p.id])), [perms]);

  const saved = (r: string) => matrix.data?.[r] ?? [];
  const current = (r: string) => drafts[r] ?? saved(r);
  const dirty = (r: string) => !!drafts[r] && !same(drafts[r], saved(r));
  const standard = (r: string) => (catalog.data?.defaults?.[r] ?? []).map((k) => idOfKey.get(k)).filter((x): x is string => !!x);

  const setFor = (r: string, ids: string[]) => setDrafts((d) => {
    const next = { ...d };
    if (same(ids, saved(r))) delete next[r]; else next[r] = ids;
    return next;
  });
  const toggle = (id: string, on: boolean) => {
    const now = current(role);
    setFor(role, on ? [...new Set([...now, id])] : now.filter((x) => x !== id));
  };
  const setGroup = (ids: string[], on: boolean) => {
    const now = current(role);
    setFor(role, on ? [...new Set([...now, ...ids])] : now.filter((x) => !ids.includes(x)));
  };
  const dropDraft = (r: string) => setDrafts((d) => { const next = { ...d }; delete next[r]; return next; });

  const save = useAction((r: string) => api.put(`/rbac/roles/${r}`, { permissionIds: current(r) }).then(() => r), {
    success: tx('Role saved'), onDone: (r) => dropDraft(r),
  });
  const reset = useAction((r: string) => api.post(`/rbac/roles/${r}/reset`).then(() => r), {
    success: tx('Role put back to the standard set'), quiet: true, onDone: (r) => { dropDraft(r); setResetting(false); },
  });

  if (catalog.isLoading || matrix.isLoading) return <Loading />;
  const failed = catalog.error ?? matrix.error;
  if (failed) return <Problems title={apiProblem(failed).message} />;

  const now = current(role);
  const std = standard(role);
  const offStandard = !isFixed && !same(saved(role), std);
  const roleName = (r: string) => tx(roleKey(r));
  const permLabel = (p: Perm) => (lang === 'ar' && p.labelAr) || p.label;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-4 items-start">
      {/* Roles */}
      <section className="rounded-xl border bg-card shadow-sm lg:sticky lg:top-4">
        <header className="flex items-center gap-2 px-4 py-3 border-b">
          <KeyRound className="w-4 h-4 text-brand-600 dark:text-brand-300" />
          <h2 className="text-sm font-semibold">{tx('Roles')}</h2>
          <span className="ms-auto text-xs text-muted-foreground">{fmtNum(roles.length)}</span>
        </header>
        <div className="p-2 lg:hidden">
          <SelectMenu fullWidth size="md" value={role} onValueChange={setChosen} options={roles.map((r) => ({ value: r, label: roleName(r) }))} />
        </div>
        <ul className="hidden lg:block p-1.5 max-h-[calc(100vh-15rem)] overflow-y-auto">
          {roles.map((r) => {
            const on = r === role;
            return (
              <li key={r}>
                <button type="button" onClick={() => setChosen(r)} aria-current={on}
                  className={cn('w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-start transition', on ? 'bg-brand-600/10 text-brand-800 dark:text-brand-200' : 'hover:bg-muted')}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{roleName(r)}</span>
                      {fixed.includes(r) && <Lock className="w-3 h-3 text-muted-foreground shrink-0" />}
                      {dirty(r) && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title={tx('Unsaved changes')} />}
                    </span>
                    <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{tx('{{n}} of {{total}} permissions', { n: current(r).length, total: perms.length })}</span>
                      {!!catalog.data?.userCounts?.[r] && <span className="inline-flex items-center gap-0.5"><Users className="w-3 h-3" />{fmtNum(catalog.data.userCounts[r])}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Permissions of the chosen role */}
      <section className="rounded-xl border bg-card shadow-sm min-w-0">
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 border-b">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              {roleName(role)}
              {ROLE_NOTE[role] && <InfoTip>{tx(ROLE_NOTE[role])}</InfoTip>}
              {isFixed && <span className="inline-flex items-center gap-1 rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"><Lock className="w-3 h-3" />{tx('Fixed')}</span>}
              {offStandard && !dirty(role) && <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">{tx('Changed from the standard set')}</span>}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              {tx('{{n}} of {{total}} permissions', { n: now.length, total: perms.length })}
              {' · '}
              {tx('Active users')}: {fmtNum(catalog.data?.userCounts?.[role] ?? 0)}
            </p>
          </div>
          {!isFixed && (
            <div className="flex flex-wrap items-center gap-2">
              {offStandard && !dirty(role) && (
                <Button variant="outline" size="sm" onClick={() => { reset.reset(); setResetting(true); }}><RotateCcw className="w-4 h-4" />{tx('Back to the standard set')}</Button>
              )}
              {dirty(role) && <Button variant="outline" size="sm" onClick={() => dropDraft(role)} disabled={save.isPending}><Undo2 className="w-4 h-4" />{tx('Discard changes')}</Button>}
              <Button size="sm" onClick={() => save.mutate(role)} disabled={!dirty(role) || save.isPending}>
                {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{tx('Save')}
              </Button>
            </div>
          )}
        </header>

        {isFixed ? (
          <div className="px-4 pt-3"><Problems tone="good" title="This role always holds every permission, so someone can always administer the plant. It cannot be changed." /></div>
        ) : (
          <p className="px-4 pt-3 text-xs text-muted-foreground">{tx('A saved change applies at once. The menus of a signed-in person follow the next time they open the system.')}</p>
        )}

        <div className="p-4 columns-1 xl:columns-2 gap-3 [&>*]:mb-3 [&>*]:break-inside-avoid">
          {(catalog.data?.categories ?? []).map((c) => {
            const ids = c.permissions.map((p) => p.id);
            const held = ids.filter((id) => now.includes(id)).length;
            return (
              <div key={c.category} className="rounded-lg border">
                <div className="flex items-center justify-between gap-2 px-3 py-2 border-b bg-muted/30 rounded-t-lg">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx(c.category)}</h3>
                  <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="tabular-nums">{held}/{ids.length}</span>
                    {!isFixed && (
                      <button type="button" className="font-medium text-brand-700 dark:text-brand-300 hover:underline" onClick={() => setGroup(ids, held !== ids.length)}>
                        {tx(held === ids.length ? 'None' : 'All')}
                      </button>
                    )}
                  </span>
                </div>
                <ul className="divide-y">
                  {c.permissions.map((p) => {
                    const on = isFixed || now.includes(p.id);
                    const inStd = std.includes(p.id);
                    return (
                      <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm flex flex-wrap items-center gap-x-2">
                            <span>{permLabel(p)}</span>
                            {!isFixed && on !== inStd && (
                              <span className={cn('rounded px-1 text-[10px] font-medium', on ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300')}>
                                {tx(on ? 'Added' : 'Taken away')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono" dir="ltr">{p.key}</div>
                        </div>
                        {isFixed ? <Check className="w-4 h-4 text-emerald-600 shrink-0" /> : <Toggle checked={on} onChange={(v) => toggle(p.id, v)} label={permLabel(p)} />}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <ConfirmDialog
        open={resetting} onOpenChange={(o) => { if (!o) setResetting(false); }} danger={false}
        title={tx('Back to the standard set')} confirmLabel={tx('Put it back')} busy={reset.isPending}
        body={tx('{{role}} will hold exactly the permissions it shipped with. Changes made to this role are dropped.', { role: roleName(role) })}
        error={reset.error ? tx(apiProblem(reset.error).message) : null}
        onConfirm={() => reset.mutate(role)}
      />
    </div>
  );
}

'use client';

/**
 * Users: everyone who can sign in to the plant. An administrator adds a user,
 * gives the role, the first password and the signature PIN, links the sign-in
 * to the employee record, and can deactivate, unlock, remove or bring back an
 * account. Nobody can hand out a role above their own; the API holds the same
 * rules, so this screen only hides what would be refused anyway.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as Popover from '@radix-ui/react-popover';
import {
  BadgeCheck, Ban, Check, ChevronDown, Copy, Fingerprint, KeyRound, Loader2, LockOpen, MoreHorizontal, Pencil, Plus,
  RotateCcw, Search, ShieldAlert, Sparkles, Trash2, UserCheck, UserX, Users, X,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { ROLE_NOTE, byRoleOrder } from '@/lib/roles';
import { apiProblem, fmtAgo, fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { TablePagination } from '@/components/ui/table-pagination';
import { Loading, PAGE_SIZES, Problems } from '@/components/swg/ui';
import {
  ConfirmDialog, Field, PasswordInput, PasswordRules, PinInput, generatePassword, passwordOk, pinOk, roleKey,
} from '@/components/swg/form-bits';
import { AdminGuard } from '@/components/swg/admin';
import { InfoTip } from '@/components/swg/info-tip';

interface EmployeeRef { id: string; employeeNo: string; name: string; nameAr: string | null }
interface EmployeeRow extends EmployeeRef { department: string | null; jobTitle: string | null; badgeNo: string | null; language: string | null }

interface UserRow {
  id: string; name: string; nameAr: string | null; email: string; role: string;
  department: string | null; jobTitle: string | null; phone: string | null; language: string;
  isActive: boolean; lastLoginAt: string | null; createdAt: string; deletedAt: string | null; lockedAt: string | null;
  factoryId: string | null; badgeNo: string | null;
  factory: { code: string; name: string; nameAr: string | null } | null;
  employee: EmployeeRef | null;
  hasPin: boolean;
}
interface UsersAnswer {
  data: UserRow[]; total: number; page: number; limit: number;
  summary: { active: number; inactive: number; removed: number; withoutPin: number };
  assignableRoles: string[];
}

type StatusFilter = '' | 'active' | 'inactive' | 'nopin' | 'removed';
type Open =
  | { kind: 'create' }
  | { kind: 'edit' | 'password' | 'pin' | 'remove' | 'deactivate'; user: UserRow };

/** The API keeps an account locked for 30 minutes after repeated wrong passwords. */
const LOCK_MS = 30 * 60 * 1000;
const isLocked = (u: UserRow) => !!u.lockedAt && Date.now() - +new Date(u.lockedAt) < LOCK_MS;
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function AdminUsersPage() {
  return (
    <AdminGuard need={['users:read']}>
      <UsersScreen />
    </AdminGuard>
  );
}

function UsersScreen() {
  const { tx, pick } = useTx();
  const me = useAuthStore((s) => s.user);
  const has = useAuthStore((s) => s.hasPermission);
  const canManage = has('users:manage');

  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[0]);
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => { const t = setTimeout(() => { setTerm(q.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);

  const list = useQuery({
    queryKey: ['admin-users', term, role, status, page, limit],
    queryFn: () => api.get<UsersAnswer>('/users', { params: { page, limit, ...(term ? { search: term } : {}), ...(role ? { role } : {}), ...(status ? { status } : {}) } }),
    placeholderData: keepPreviousData,
  });
  const data = list.data;
  const rows = data?.data ?? [];
  const assignable = useMemo(() => [...(data?.assignableRoles ?? [])].sort(byRoleOrder), [data?.assignableRoles]);
  const roleName = (r: string) => tx(roleKey(r));

  const unlock = useAction((u: UserRow) => api.post(`/users/${u.id}/unlock`), { success: tx('Account unlocked') });
  const activate = useAction((u: UserRow) => api.patch(`/users/${u.id}`, { isActive: true }), { success: tx('Account activated') });
  const restore = useAction((u: UserRow) => api.post(`/users/${u.id}/restore`), { success: tx('User restored') });
  const deactivate = useAction((u: UserRow) => api.patch(`/users/${u.id}`, { isActive: false }), { success: tx('Account deactivated'), quiet: true, onDone: () => setOpen(null) });
  const remove = useAction((u: UserRow) => api.delete(`/users/${u.id}`), { success: tx('User removed'), quiet: true, onDone: () => setOpen(null) });

  /** A caller manages only the roles within their reach, and never their own role or status. */
  const reach = (u: UserRow) => canManage && assignable.includes(u.role);

  const chips: Array<{ key: StatusFilter; label: string; count?: number; tone?: string }> = [
    { key: '', label: 'All', count: data ? data.summary.active + data.summary.inactive : undefined },
    { key: 'active', label: 'Active', count: data?.summary.active },
    { key: 'inactive', label: 'Inactive', count: data?.summary.inactive },
    { key: 'nopin', label: 'No signature PIN', count: data?.summary.withoutPin, tone: 'warn' },
    { key: 'removed', label: 'Removed', count: data?.summary.removed },
  ];

  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b">
        <div className="flex items-start gap-2.5 min-w-0">
          <Users className="w-4 h-4 mt-0.5 text-brand-600 dark:text-brand-300 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold flex items-center gap-1">{tx('Users and sign-in')}<InfoTip>{tx('Everyone who can sign in to this plant. The role decides what a person sees and may do; the signature PIN signs inspections, tests and approvals.')}</InfoTip></h2>
          </div>
        </div>
        {canManage && <Button size="sm" onClick={() => setOpen({ kind: 'create' })}><Plus className="w-4 h-4" />{tx('Add user')}</Button>}
      </header>

      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b">
        <div className="relative w-full sm:w-64">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search name, email or department')} className="ps-9 h-8 text-sm" />
        </div>
        <SelectMenu
          value={role} onValueChange={(v) => { setRole(v); setPage(1); }}
          options={[{ value: '', label: tx('All roles'), text: tx('All roles') }, ...Object.keys(ROLE_NOTE).map((r) => ({ value: r, label: roleName(r) }))]}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((c) => (
            <button key={c.key || 'all'} type="button" onClick={() => { setStatus(c.key); setPage(1); }} aria-pressed={status === c.key}
              className={cn('inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition',
                status === c.key ? 'border-brand-600 bg-brand-600 text-white' : 'bg-card text-muted-foreground hover:text-foreground hover:bg-muted',
                c.tone === 'warn' && status !== c.key && !!c.count && 'border-amber-500/40 text-amber-700 dark:text-amber-300')}>
              {tx(c.label)}
              {c.count != null && <span className={cn('tabular-nums rounded px-1', status === c.key ? 'bg-white/20' : 'bg-muted')}>{fmtNum(c.count)}</span>}
            </button>
          ))}
        </div>
      </div>

      {list.isLoading ? <Loading /> : list.error ? <div className="p-4"><Problems title={apiProblem(list.error).message} /></div> : !rows.length ? (
        <div className="py-10 px-4 text-center text-sm text-muted-foreground">
          {term || role || status ? tx('Nothing matches the search') : tx('No users yet')}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                {['User', 'Role', 'Department', 'Employee record', 'Signature PIN', 'Status', 'Last sign-in'].map((h) => (
                  <th key={h} className="px-4 py-2 text-start text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{tx(h)}</th>
                ))}
                <th className="px-4 py-2 w-px" />
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const mine = u.id === me?.id;
                const within = reach(u);
                const removed = !!u.deletedAt;
                const locked = !removed && isLocked(u);
                return (
                  <tr key={u.id} className={cn('border-b last:border-0', within && !removed && 'cursor-pointer hover:bg-muted/50', (removed || !u.isActive) && 'opacity-60')}
                    onClick={() => { if (within && !removed) setOpen({ kind: 'edit', user: u }); }}>
                    <td className="px-4 py-2 align-middle">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-full bg-brand-600/10 text-brand-700 dark:text-brand-300 text-xs font-semibold flex items-center justify-center shrink-0">
                          {(u.name || '?').split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('')}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 font-medium">
                            <span className="truncate">{pick(u)}</span>
                            {mine && <span className="rounded bg-brand-600/10 text-brand-700 dark:text-brand-300 px-1.5 text-[10px] font-semibold">{tx('You')}</span>}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground" dir="ltr">{u.email}</span>
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2 align-middle whitespace-nowrap">
                      <span className="inline-flex items-center rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium">{roleName(u.role)}</span>
                    </td>
                    <td className="px-4 py-2 align-middle">
                      <span className="block">{u.department ? tx(u.department) : '—'}</span>
                      {u.jobTitle && <span className="block text-xs text-muted-foreground">{u.jobTitle}</span>}
                    </td>
                    <td className="px-4 py-2 align-middle whitespace-nowrap">
                      {u.employee ? <span className="font-mono text-xs">{u.employee.employeeNo}</span> : <span className="text-xs text-muted-foreground">{tx('Not linked')}</span>}
                    </td>
                    <td className="px-4 py-2 align-middle whitespace-nowrap">
                      {u.hasPin
                        ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"><BadgeCheck className="w-4 h-4" />{tx('Set')}</span>
                        : <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"><ShieldAlert className="w-4 h-4" />{tx('Not set')}</span>}
                    </td>
                    <td className="px-4 py-2 align-middle whitespace-nowrap">
                      <StatusTag tone={removed ? 'muted' : locked ? 'bad' : u.isActive ? 'good' : 'warn'}>
                        {tx(removed ? 'Removed' : locked ? 'Locked' : u.isActive ? 'Active' : 'Inactive')}
                      </StatusTag>
                    </td>
                    <td className="px-4 py-2 align-middle whitespace-nowrap text-xs text-muted-foreground" title={u.lastLoginAt ? fmtDate(u.lastLoginAt, true) : undefined}>
                      {u.lastLoginAt ? fmtAgo(u.lastLoginAt) : tx('Never')}
                    </td>
                    <td className="px-2 py-1 align-middle" onClick={(e) => e.stopPropagation()}>
                      {within && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" aria-label={`${tx('Actions')}: ${u.name}`} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted data-[state=open]:bg-muted">
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56">
                            {removed ? (
                              <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => restore.mutate(u)}><RotateCcw className="w-4 h-4" />{tx('Restore user')}</DropdownMenuItem>
                            ) : (
                              <>
                                <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => setOpen({ kind: 'edit', user: u })}><Pencil className="w-4 h-4" />{tx('Edit details')}</DropdownMenuItem>
                                <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => setOpen({ kind: 'password', user: u })}><KeyRound className="w-4 h-4" />{tx('Set a new password')}</DropdownMenuItem>
                                <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => setOpen({ kind: 'pin', user: u })}><Fingerprint className="w-4 h-4" />{tx(u.hasPin ? 'Change signature PIN' : 'Set signature PIN')}</DropdownMenuItem>
                                {locked && <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => unlock.mutate(u)}><LockOpen className="w-4 h-4" />{tx('Unlock account')}</DropdownMenuItem>}
                                {!mine && (
                                  <>
                                    <DropdownMenuSeparator />
                                    {u.isActive
                                      ? <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => { deactivate.reset(); setOpen({ kind: 'deactivate', user: u }); }}><UserX className="w-4 h-4" />{tx('Deactivate account')}</DropdownMenuItem>
                                      : <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => activate.mutate(u)}><UserCheck className="w-4 h-4" />{tx('Activate account')}</DropdownMenuItem>}
                                    <DropdownMenuItem className="gap-2 cursor-pointer text-rose-600 focus:text-rose-600" onClick={() => { remove.reset(); setOpen({ kind: 'remove', user: u }); }}><Trash2 className="w-4 h-4" />{tx('Remove user')}</DropdownMenuItem>
                                  </>
                                )}
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(data?.total ?? 0) > PAGE_SIZES[0] && (
        <TablePagination page={page} total={data?.total ?? 0} limit={limit} onPageChange={setPage} isLoading={list.isFetching}
          limitOptions={PAGE_SIZES} onLimitChange={(n) => { setLimit(n); setPage(1); }} className="flex-wrap gap-2 px-2" />
      )}

      {open && (open.kind === 'create' || open.kind === 'edit') && (
        <UserDialog user={open.kind === 'edit' ? open.user : null} roles={assignable} isSelf={open.kind === 'edit' && open.user.id === me?.id} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'password' && <PasswordDialog user={open.user} onClose={() => setOpen(null)} />}
      {open?.kind === 'pin' && <PinDialog user={open.user} onClose={() => setOpen(null)} />}

      <ConfirmDialog
        open={open?.kind === 'deactivate'} onOpenChange={(o) => { if (!o) setOpen(null); }}
        title={tx('Deactivate account')} confirmLabel={tx('Deactivate')} busy={deactivate.isPending}
        body={open?.kind === 'deactivate' ? tx('{{name}} will be signed out now and cannot sign in until the account is activated again. Nothing is deleted.', { name: open.user.name }) : undefined}
        error={deactivate.error ? tx(apiProblem(deactivate.error).message) : null}
        onConfirm={() => { if (open?.kind === 'deactivate') deactivate.mutate(open.user); }}
      />
      <ConfirmDialog
        open={open?.kind === 'remove'} onOpenChange={(o) => { if (!o) setOpen(null); }}
        title={tx('Remove user')} confirmLabel={tx('Remove')} busy={remove.isPending}
        body={open?.kind === 'remove' ? tx('{{name}} will no longer be able to sign in. Signatures and records made by this user stay as they are, and the user can be restored later from the Removed list.', { name: open.user.name }) : undefined}
        error={remove.error ? tx(apiProblem(remove.error).message) : null}
        onConfirm={() => { if (open?.kind === 'remove') remove.mutate(open.user); }}
      />
    </section>
  );
}

function StatusTag({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'muted'; children: React.ReactNode }) {
  const cls = {
    good: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
    warn: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
    bad: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20',
    muted: 'bg-muted text-muted-foreground border-border',
  }[tone];
  return <span className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium', cls)}>{children}</span>;
}

// ─────────────────────────────────────────────────────────── add and edit

interface UserForm {
  name: string; nameAr: string; email: string; role: string; department: string; jobTitle: string;
  phone: string; badgeNo: string; language: string; password: string; pin: string;
}

function UserDialog({ user, roles, isSelf, onClose }: { user: UserRow | null; roles: string[]; isSelf: boolean; onClose: () => void }) {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const creating = !user;
  const [v, setV] = useState<UserForm>(() => ({
    name: user?.name ?? '', nameAr: user?.nameAr ?? '', email: user?.email ?? '', role: user?.role ?? '',
    department: user?.department ?? '', jobTitle: user?.jobTitle ?? '', phone: user?.phone ?? '', badgeNo: user?.badgeNo ?? '',
    language: user?.language ?? 'en', password: '', pin: '',
  }));
  const [employee, setEmployee] = useState<EmployeeRef | null>(user?.employee ?? null);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof UserForm>(k: K, value: UserForm[K]) => setV((x) => ({ ...x, [k]: value }));

  const problems = {
    name: v.name.trim().length < 2 ? 'Enter the name' : null,
    email: !EMAIL_RULE.test(v.email.trim()) ? 'Enter a valid email address' : null,
    role: !v.role ? 'Choose a role' : null,
    password: creating && !passwordOk(v.password) ? 'The password does not meet the rules yet' : null,
    pin: creating && v.pin && !pinOk(v.pin) ? 'The PIN is 4 to 8 digits' : null,
  };
  const blocked = Object.values(problems).some(Boolean);

  const save = useAction(() => {
    const body: Record<string, unknown> = {
      name: v.name.trim(), nameAr: v.nameAr.trim() || null, email: v.email.trim().toLowerCase(),
      department: v.department.trim() || null, jobTitle: v.jobTitle.trim() || null, phone: v.phone.trim() || null,
      badgeNo: v.badgeNo.trim() || null, language: v.language,
    };
    // The API refuses a change of one's own role, so it is not sent for the signed-in user.
    if (!isSelf) body.role = v.role;
    if ((employee?.id ?? null) !== (user?.employee?.id ?? null)) body.employeeId = employee?.id ?? null;
    if (creating) return api.post('/users', { ...body, password: v.password, ...(v.pin ? { pin: v.pin } : {}) });
    return api.patch(`/users/${user.id}`, body);
  }, { success: tx(creating ? 'User added' : 'Saved'), quiet: true, onDone: () => { if (creating) setCreated(true); else onClose(); } });
  const failure = save.error ? apiProblem(save.error) : null;
  // A new sign-in ends on a hand-over step: the administrator sees what to give the person.
  const [created, setCreated] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(v.password); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the field stays visible to copy by hand */ }
  };

  /** Choosing the employee record fills what the form does not have yet. */
  const chooseEmployee = (e: EmployeeRow | null) => {
    setEmployee(e);
    if (!e || !creating) return;
    setV((x) => ({
      ...x,
      name: x.name || e.name, nameAr: x.nameAr || (e.nameAr ?? ''), jobTitle: x.jobTitle || (e.jobTitle ?? ''),
      department: x.department || (e.department ? humanize(e.department) : ''), badgeNo: x.badgeNo || (e.badgeNo ?? ''),
      language: e.language === 'ar' || e.language === 'en' ? e.language : x.language,
    }));
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>{tx('The sign-in is ready')}</DialogTitle>
              <DialogDescription>{tx('Hand these over in person. {{name}} can change the password from My account after the first sign-in.', { name: v.name.trim() })}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Field label={tx('Email')}><Input readOnly value={v.email.trim().toLowerCase()} dir="ltr" onFocus={(e) => e.currentTarget.select()} /></Field>
              <Field label={tx('First password')}>
                <div className="flex gap-2">
                  <Input readOnly value={v.password} dir="ltr" className="font-mono" onFocus={(e) => e.currentTarget.select()} />
                  <Button type="button" variant="outline" className="shrink-0" onClick={copy}>{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{tx(copied ? 'Copied' : 'Copy')}</Button>
                </div>
              </Field>
              {!v.pin && <p className="text-xs text-muted-foreground">{tx('No signature PIN yet: the person sets one from My account before signing inspections, tests or approvals.')}</p>}
              <DialogFooter><Button type="button" onClick={onClose}>{tx('Done')}</Button></DialogFooter>
            </div>
          </>
        ) : (<>
        <DialogHeader>
          <DialogTitle>{creating ? tx('Add user') : `${tx('Edit')}: ${user.name}`}</DialogTitle>
          <DialogDescription>{creating ? tx('The person signs in with the email and the password you set here, and can change the password afterwards.') : tx('Change the details, the role or the employee link. Password and signature PIN have their own actions.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (!blocked) save.mutate(); }}>
          {has('workforce:read') && (
            <Field label={tx('Employee record')} hint={tx('Links the sign-in to the person in People, so bookings, skills and hours follow the same person.')}>
              <EmployeePicker value={employee} onChange={chooseEmployee} />
            </Field>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={tx('Name')} required error={tried && problems.name ? tx(problems.name) : null}>
              <Input value={v.name} onChange={(e) => set('name', e.target.value)} maxLength={120} autoComplete="off" />
            </Field>
            <Field label={tx('Name in Arabic')}>
              <Input value={v.nameAr} onChange={(e) => set('nameAr', e.target.value)} maxLength={120} dir="rtl" autoComplete="off" />
            </Field>
            <Field label={tx('Email')} required hint={tx('The sign-in name')} error={tried && problems.email ? tx(problems.email) : null}>
              <Input type="email" value={v.email} onChange={(e) => set('email', e.target.value)} maxLength={160} dir="ltr" autoComplete="off" />
            </Field>
            <Field label={tx('Role')} required hint={isSelf ? tx('You cannot change your own role') : v.role ? tx(ROLE_NOTE[v.role] ?? '') : tx('The role decides what the person sees and may do')} error={tried && problems.role ? tx(problems.role) : null}>
              <SelectMenu
                fullWidth size="md" value={v.role} onValueChange={(r) => set('role', r)} disabled={isSelf} placeholder={tx('Choose a role')}
                options={(roles.includes(v.role) || !v.role ? roles : [v.role, ...roles]).map((r) => ({
                  value: r, text: tx(roleKey(r)),
                  label: <span className="block py-0.5"><span className="block font-medium">{tx(roleKey(r))}</span><span className="block text-[11px] text-muted-foreground whitespace-normal">{tx(ROLE_NOTE[r] ?? '')}</span></span>,
                }))}
              />
            </Field>
            <Field label={tx('Department')}>
              <Input value={v.department} onChange={(e) => set('department', e.target.value)} maxLength={80} />
            </Field>
            <Field label={tx('Job title')}>
              <Input value={v.jobTitle} onChange={(e) => set('jobTitle', e.target.value)} maxLength={120} />
            </Field>
            <Field label={tx('Phone')}>
              <Input value={v.phone} onChange={(e) => set('phone', e.target.value)} maxLength={40} dir="ltr" inputMode="tel" />
            </Field>
            <Field label={tx('Badge number')} hint={tx('Printed on the badge the person scans at a workstation')}>
              <Input value={v.badgeNo} onChange={(e) => set('badgeNo', e.target.value)} maxLength={40} dir="ltr" />
            </Field>
            <Field label={tx('Language')} hint={tx('The language the screens open in for this person')}>
              <SelectMenu fullWidth size="md" value={v.language} onValueChange={(l) => set('language', l)} options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} />
            </Field>
          </div>

          {creating && (
            <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={tx('First password')} required error={tried && problems.password ? tx(problems.password) : null}>
                  <div className="flex gap-2">
                    <div className="flex-1"><PasswordInput value={v.password} onChange={(p) => set('password', p)} /></div>
                    <Button type="button" variant="outline" className="shrink-0" title={tx('Generate a password')} onClick={() => set('password', generatePassword())}><Sparkles className="w-4 h-4" />{tx('Generate')}</Button>
                  </div>
                </Field>
                <Field label={tx('Signature PIN')} hint={tx('Optional now. 4 to 8 digits; the person can set their own from My account.')} error={tried && problems.pin ? tx(problems.pin) : null}>
                  <PinInput value={v.pin} onChange={(p) => set('pin', p)} />
                </Field>
              </div>
              <PasswordRules value={v.password} />
            </div>
          )}

          {failure && <Problems title={failure.message} problems={failure.problems} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx(creating ? 'Add user' : 'Save')}</Button>
          </DialogFooter>
        </form>
        </>)}
      </DialogContent>
    </Dialog>
  );
}

/** Employee records that have no sign-in yet, searched by name, number or badge. */
function EmployeePicker({ value, onChange }: { value: EmployeeRef | null; onChange: (e: EmployeeRow | null) => void }) {
  const { tx, pick } = useTx();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const list = useQuery({
    queryKey: ['employees-without-sign-in', term], enabled: open,
    queryFn: () => api.get<{ rows: EmployeeRow[] }>('/data/employees', { params: { pageSize: 30, sort: 'name:asc', userId__null: 'true', isActive: 'true', ...(term ? { q: term } : {}) } }),
  });
  const rows = list.data?.rows ?? [];
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="w-full h-10 rounded-md border bg-background px-3 text-sm flex items-center justify-between gap-2 text-start hover:bg-muted/40">
          <span className={cn('truncate', !value && 'text-muted-foreground')}>
            {value ? <><span className="font-mono text-xs me-2">{value.employeeNo}</span>{pick(value)}</> : tx('Not linked to an employee record')}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {value && <X className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); onChange(null); }} />}
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-[100] w-[var(--radix-popover-trigger-width)] min-w-[280px] rounded-lg border bg-popover shadow-lg p-1.5">
          <div className="relative mb-1">
            <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search…')} className="h-8 ps-8 text-sm" />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {list.isLoading ? <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin" /></div>
              : !rows.length ? <div className="py-4 px-2 text-center text-xs text-muted-foreground">{tx(term ? 'No matches' : 'Every employee record already has a sign-in')}</div>
              : rows.map((e) => (
                <button key={e.id} type="button" onClick={() => { onChange(e); setOpen(false); }}
                  className={cn('w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted', e.id === value?.id && 'bg-brand-600/10')}>
                  <span className="min-w-0">
                    <span className="block truncate"><span className="font-mono text-xs me-2">{e.employeeNo}</span>{pick(e)}</span>
                    {(e.jobTitle || e.department) && <span className="block truncate text-[11px] text-muted-foreground">{[e.jobTitle, e.department && tx(humanize(e.department))].filter(Boolean).join(' · ')}</span>}
                  </span>
                  {e.id === value?.id && <Check className="w-4 h-4 text-brand-600 shrink-0" />}
                </button>
              ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ─────────────────────────────────────────────────────────── password and PIN

function PasswordDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const { tx } = useTx();
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const save = useAction(() => api.post(`/users/${user.id}/password`, { password }), { quiet: true, onDone: () => setDone(true) });
  const failure = save.error ? apiProblem(save.error) : null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(password); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the field stays visible to copy by hand */ }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx('Set a new password')}</DialogTitle>
          <DialogDescription>{done
            ? tx('The new password is set. {{name}} was signed out everywhere and signs in with it from now on.', { name: user.name })
            : tx('{{name}} will be signed out everywhere and must sign in with the new password. Hand it over in person.', { name: user.name })}</DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="space-y-4">
            <div className="flex gap-2">
              <Input readOnly value={password} dir="ltr" className="font-mono" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" className="shrink-0" onClick={copy}>{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{tx(copied ? 'Copied' : 'Copy')}</Button>
            </div>
            <DialogFooter><Button type="button" onClick={onClose}>{tx('Done')}</Button></DialogFooter>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (passwordOk(password)) save.mutate(); }}>
            <Field label={tx('New password')} required error={tried && !passwordOk(password) ? tx('The password does not meet the rules yet') : null}>
              <div className="flex gap-2">
                <div className="flex-1"><PasswordInput value={password} onChange={setPassword} /></div>
                <Button type="button" variant="outline" className="shrink-0" onClick={() => setPassword(generatePassword())}><Sparkles className="w-4 h-4" />{tx('Generate')}</Button>
              </div>
            </Field>
            <PasswordRules value={password} />
            {failure && <Problems title={failure.message} problems={failure.problems} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{tx('Cancel')}</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Set password')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PinDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const { tx } = useTx();
  const [pin, setPin] = useState('');
  const [tried, setTried] = useState(false);
  const save = useAction((value: string | null) => api.post(`/users/${user.id}/pin`, { pin: value }), {
    success: (r) => tx((r as { hasPin?: boolean })?.hasPin ? 'Signature PIN set' : 'Signature PIN cleared'), quiet: true, onDone: onClose,
  });
  const failure = save.error ? apiProblem(save.error) : null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx(user.hasPin ? 'Change signature PIN' : 'Set signature PIN')}</DialogTitle>
          <DialogDescription>{tx('{{name}} types this PIN to sign inspections, tests and approvals. The person can change it from My account.', { name: user.name })}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (pinOk(pin)) save.mutate(pin); }}>
          <Field label={tx('New PIN')} required hint={tx('4 to 8 digits')} error={tried && !pinOk(pin) ? tx('The PIN is 4 to 8 digits') : null}>
            <PinInput value={pin} onChange={setPin} />
          </Field>
          {failure && <Problems title={failure.message} problems={failure.problems} />}
          <DialogFooter className="gap-2 sm:justify-between">
            {user.hasPin
              ? <Button type="button" variant="ghost" className="text-rose-600 hover:text-rose-600" disabled={save.isPending} onClick={() => save.mutate(null)}><Ban className="w-4 h-4" />{tx('Clear the PIN')}</Button>
              : <span />}
            <span className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{tx('Cancel')}</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Save')}</Button>
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

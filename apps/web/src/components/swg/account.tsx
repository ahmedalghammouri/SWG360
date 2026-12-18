'use client';

/**
 * My account: who I am here, my language, my password and my signature PIN.
 * The same panel serves the desktop (/account) and the tablet (/hub/account).
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, KeyRound, Languages, Loader2, PenLine, ShieldCheck, UserRound } from 'lucide-react';

import { api } from '@/services/api.client';
import { authService } from '@/services/auth.service';
import { useAuthStore, type User } from '@/store/auth-store';
import { useFactoryStore } from '@/store/factory-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';
import { setLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loading, Problems, Section, StatusPill } from '@/components/swg/ui';
import { Field, PasswordInput, PasswordRules, PinInput, passwordOk, pinOk, roleKey } from '@/components/swg/form-bits';

interface Me extends User {
  hasPin: boolean;
  badgeNo?: string | null;
  lastLoginAt?: string | null;
  passwordChangedAt?: string | null;
  employee?: { id: string; employeeNo: string; name: string; nameAr: string | null } | null;
}

export function AccountPanel({ touch = false }: { touch?: boolean }) {
  const { tx, pick, lang } = useTx();
  const router = useRouter();
  const { user, setUser, logout } = useAuthStore();
  const clearFactory = useFactoryStore((s) => s.clearFactory);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/users/me') });
  const h = touch ? 'h-12 text-base' : 'h-9';

  // ── profile
  const [profile, setProfile] = useState({ name: '', nameAr: '', phone: '' });
  useEffect(() => {
    if (me.data) setProfile({ name: me.data.name ?? '', nameAr: me.data.nameAr ?? '', phone: me.data.phone ?? '' });
  }, [me.data]);
  const saveProfile = useAction(
    () => api.patch<Me>('/users/me', profile),
    { success: tx('Profile saved'), onDone: (u) => { if (user) setUser({ ...user, name: u.name, nameAr: u.nameAr, phone: u.phone }); } },
  );
  const setLanguage = useAction(
    (lng: 'en' | 'ar') => { setLocale(lng); return api.patch<Me>('/users/me', { language: lng }); },
    { onDone: (u) => { if (user) setUser({ ...user, language: u.language }); } },
  );

  // ── password
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwDone, setPwDone] = useState(false);
  const pwReady = !!pw.current && passwordOk(pw.next) && pw.next === pw.again && pw.next !== pw.current;
  const changePassword = async () => {
    setPwBusy(true); setPwError(null);
    try {
      await authService.changePassword(pw.current, pw.next);
      setPwDone(true);
      // Changing the password ends every open session, this one included: sign in again with the new one.
      setTimeout(() => { logout(); clearFactory(); router.replace('/'); }, 2500);
    } catch (e) {
      setPwError(apiProblem(e).message);
    } finally { setPwBusy(false); }
  };

  // ── signature PIN
  const [pin, setPin] = useState({ password: '', pin: '', again: '' });
  const pinReady = !!pin.password && pinOk(pin.pin) && pin.pin === pin.again;
  const savePin = useAction(
    () => api.patch<{ hasPin: boolean }>('/users/me/pin', { currentPassword: pin.password, pin: pin.pin }),
    { success: tx('Signature PIN saved'), onDone: () => setPin({ password: '', pin: '', again: '' }) },
  );

  if (me.isLoading) return <Loading />;
  if (me.error || !me.data) return <Problems title={apiProblem(me.error).message} />;
  const u = me.data;

  return (
    <div className={cn('grid gap-4', touch ? 'lg:grid-cols-2' : 'xl:grid-cols-2')}>
      <Section title={tx('Who I am here')} icon={UserRound} className="xl:col-span-2 lg:col-span-2">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-brand-600/10 text-brand-700 dark:text-brand-300 flex items-center justify-center text-lg font-bold shrink-0">
            {(u.name ?? '?').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-semibold truncate">{pick(u)}</div>
            <div className="text-sm text-muted-foreground truncate"><bdi>{u.email}</bdi></div>
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 text-sm">
            <div><dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Role')}</dt><dd className="font-medium">{tx(roleKey(u.role))}</dd></div>
            <div><dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Plant')}</dt><dd className="font-medium">{u.factory ? `${u.factory.code} · ${pick(u.factory)}` : tx('All plants')}</dd></div>
            <div><dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Employee')}</dt><dd className="font-medium">{u.employee ? <bdi>{u.employee.employeeNo}</bdi> : <span className="text-muted-foreground">{tx('Not linked')}</span>}</dd></div>
            <div><dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Last sign-in')}</dt><dd className="font-medium">{fmtDate(u.lastLoginAt, true)}</dd></div>
          </dl>
        </div>
        {!u.employee && u.role === 'OPERATOR' && (
          <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{tx('Your sign-in is not linked to an employee record yet. Ask your administrator to link it, so your work is booked to you.')}</p>
        )}
      </Section>

      <Section title={tx('Profile and language')} icon={Languages}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (profile.name.trim().length >= 2) saveProfile.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tx('Name')} required><Input className={h} value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} /></Field>
            <Field label={tx('Name in Arabic')}><Input className={h} dir="rtl" value={profile.nameAr} onChange={(e) => setProfile((p) => ({ ...p, nameAr: e.target.value }))} /></Field>
            <Field label={tx('Phone')}><Input className={h} dir="ltr" inputMode="tel" value={profile.phone} onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))} /></Field>
            <Field label={tx('Language')}>
              <div className="flex gap-2">
                {(['en', 'ar'] as const).map((l) => (
                  <button key={l} type="button" onClick={() => setLanguage.mutate(l)} disabled={setLanguage.isPending}
                    className={cn('flex-1 rounded-md border text-sm font-medium transition', h, lang === l ? 'border-brand-600 bg-brand-600/10 text-brand-700 dark:text-brand-300' : 'hover:bg-muted')}>
                    {l === 'en' ? 'English' : 'العربية'}
                  </button>
                ))}
              </div>
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" className={touch ? 'h-12 px-6 text-base' : undefined} disabled={saveProfile.isPending || profile.name.trim().length < 2}>
              {saveProfile.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Save profile')}
            </Button>
          </div>
        </form>
      </Section>

      <Section title={tx('Signature PIN')} icon={PenLine} actions={<StatusPill tone={u.hasPin ? 'good' : 'warn'} label={tx(u.hasPin ? 'PIN is set' : 'No PIN yet')} />}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pinReady) savePin.mutate(); }}>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {tx('You sign inspections, approvals and releases with this PIN. It works like your handwritten signature: choose it yourself and keep it to yourself.')}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={tx('Your password')} required><PasswordInput className={h} value={pin.password} onChange={(v) => setPin((p) => ({ ...p, password: v }))} autoComplete="current-password" /></Field>
            <Field label={tx(u.hasPin ? 'New PIN' : 'PIN')} required hint={tx('4 to 8 digits')}><PinInput className={h} value={pin.pin} onChange={(v) => setPin((p) => ({ ...p, pin: v }))} /></Field>
            <Field label={tx('Repeat the PIN')} required error={pin.again && pin.again !== pin.pin ? tx('The two PINs are not the same') : undefined}><PinInput className={h} value={pin.again} onChange={(v) => setPin((p) => ({ ...p, again: v }))} /></Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" className={touch ? 'h-12 px-6 text-base' : undefined} disabled={!pinReady || savePin.isPending}>
              {savePin.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}{tx(u.hasPin ? 'Change PIN' : 'Set PIN')}
            </Button>
          </div>
        </form>
      </Section>

      <Section title={tx('Password')} icon={KeyRound} className="xl:col-span-2 lg:col-span-2" subtitle={u.passwordChangedAt ? `${tx('Last changed')} ${fmtDate(u.passwordChangedAt)}` : undefined}>
        {pwDone ? (
          <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
            <BadgeCheck className="w-5 h-5 shrink-0" />{tx('Password changed. Sign in again with the new password.')}
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pwReady) void changePassword(); }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={tx('Current password')} required><PasswordInput className={h} value={pw.current} onChange={(v) => setPw((p) => ({ ...p, current: v }))} autoComplete="current-password" /></Field>
              <Field label={tx('New password')} required error={pw.next && pw.next === pw.current ? tx('Choose a password you have not used here') : undefined}><PasswordInput className={h} value={pw.next} onChange={(v) => setPw((p) => ({ ...p, next: v }))} /></Field>
              <Field label={tx('Repeat the new password')} required error={pw.again && pw.again !== pw.next ? tx('The two passwords are not the same') : undefined}><PasswordInput className={h} value={pw.again} onChange={(v) => setPw((p) => ({ ...p, again: v }))} /></Field>
            </div>
            <PasswordRules value={pw.next} />
            {pwError && <Problems title={pwError} />}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[11px] text-muted-foreground">{tx('Changing your password signs you out everywhere. You sign in again with the new one.')}</p>
              <Button type="submit" className={touch ? 'h-12 px-6 text-base' : undefined} disabled={!pwReady || pwBusy}>
                {pwBusy && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Change password')}
              </Button>
            </div>
          </form>
        )}
      </Section>
    </div>
  );
}

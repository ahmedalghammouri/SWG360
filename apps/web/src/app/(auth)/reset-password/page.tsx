'use client';

/** The page the emailed link opens: choose a new password, then sign in with it. */
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2 } from 'lucide-react';

import { authService } from '@/services/auth.service';
import { apiProblem, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Problems } from '@/components/swg/ui';
import { Field, PasswordInput, PasswordRules, passwordOk } from '@/components/swg/form-bits';
import { AuthCard } from '@/components/swg/auth-card';

// useSearchParams() needs a Suspense boundary for the static prerender.
export default function ResetPasswordPage() {
  return <Suspense><ResetPassword /></Suspense>;
}

function ResetPassword() {
  const { tx } = useTx();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState<{ message: string; problems: string[] } | null>(null);

  const toSignIn = <Link href="/login" className="block"><Button className="w-full h-11">{tx('Sign in')}</Button></Link>;

  if (!token) {
    return (
      <AuthCard title={tx('Set a new password')}>
        <Problems tone="warn" title="This link is not complete. Open the link from the email again, or ask for a new one." />
        <div className="mt-4"><Link href="/forgot-password" className="block"><Button variant="outline" className="w-full">{tx('Ask for a new link')}</Button></Link></div>
      </AuthCard>
    );
  }
  if (done) {
    return (
      <AuthCard title={tx('Password changed')}>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 flex gap-3 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{tx('Your new password is set and every open session was signed out. Sign in with the new password.')}</p>
        </div>
        <div className="mt-4">{toSignIn}</div>
      </AuthCard>
    );
  }

  const mismatch = again !== password;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!passwordOk(password) || mismatch) return;
    setBusy(true); setFailure(null);
    try { await authService.resetPassword(token, password); setDone(true); }
    catch (err) { const p = apiProblem(err); setFailure({ message: p.message, problems: p.problems }); }
    finally { setBusy(false); }
  };

  return (
    <AuthCard title={tx('Set a new password')} subtitle={tx('Choose the password you will sign in with from now on.')}>
      <form method="post" onSubmit={submit} className="space-y-4">
        <Field label={tx('New password')} required error={tried && !passwordOk(password) ? tx('The password does not meet the rules yet') : null}>
          <PasswordInput value={password} onChange={setPassword} className="h-11" />
        </Field>
        <PasswordRules value={password} />
        <Field label={tx('New password again')} required error={tried && mismatch ? tx('The two passwords are not the same') : null}>
          <PasswordInput value={again} onChange={setAgain} className="h-11" />
        </Field>
        {failure && (
          <div className="space-y-2">
            <Problems title={failure.message} problems={failure.problems} />
            {/expired|invalid/i.test(failure.message) && <Link href="/forgot-password" className="block"><Button type="button" variant="outline" className="w-full">{tx('Ask for a new link')}</Button></Link>}
          </div>
        )}
        <Button type="submit" className="w-full h-11" disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Set password')}</Button>
      </form>
    </AuthCard>
  );
}

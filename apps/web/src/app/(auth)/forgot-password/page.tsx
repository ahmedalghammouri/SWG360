'use client';

/**
 * Forgot password. A plant with a mail server sends a link that is good for one
 * hour. A plant without one says so plainly and points to the administrator,
 * who can set a new password in Administration, Users.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Mail, UserCog } from 'lucide-react';

import { api } from '@/services/api.client';
import { authService } from '@/services/auth.service';
import { apiProblem, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loading, Problems } from '@/components/swg/ui';
import { Field } from '@/components/swg/form-bits';
import { AuthCard } from '@/components/swg/auth-card';

const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function ForgotPasswordPage() {
  const { tx, lang } = useTx();
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;
  const status = useQuery({ queryKey: ['setup-status'], queryFn: () => api.get<{ emailReset?: boolean }>('/setup/status'), retry: 1 });
  const [email, setEmail] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!EMAIL_RULE.test(email.trim())) return;
    setBusy(true); setFailure(null);
    try { await authService.forgotPassword(email.trim().toLowerCase()); setSent(true); }
    catch (err) { setFailure(apiProblem(err).message); }
    finally { setBusy(false); }
  };

  const back = (
    <Link href="/login" className="block">
      <Button type="button" variant="ghost" className="w-full"><BackArrow className="w-4 h-4" />{tx('Back to sign-in')}</Button>
    </Link>
  );

  if (status.isLoading) return <AuthCard title={tx('Forgot password?')}><Loading /></AuthCard>;

  // No mail server: nothing would arrive, so the page must not pretend.
  if (!status.data?.emailReset) {
    return (
      <AuthCard title={tx('Forgot password?')}>
        <div className="rounded-lg border bg-muted/30 p-4 flex gap-3">
          <UserCog className="w-5 h-5 text-brand-600 dark:text-brand-300 shrink-0 mt-0.5" />
          <div className="text-sm leading-relaxed">
            <p className="font-medium">{tx('Ask your plant administrator for a new password')}</p>
            <p className="text-muted-foreground mt-1">{tx('This plant does not send passwords by email. An administrator sets a new one for you in Administration, Users, and you can change it after you sign in.')}</p>
          </div>
        </div>
        <div className="mt-4">{back}</div>
      </AuthCard>
    );
  }

  if (sent) {
    return (
      <AuthCard title={tx('Check your email')}>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 flex gap-3 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{tx('If this email belongs to an active account, a link to set a new password is on its way. The link works for one hour.')}</p>
        </div>
        <div className="mt-4">{back}</div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={tx('Forgot password?')} subtitle={tx('Enter the email you sign in with and we will send a link to set a new password.')}>
      <form method="post" onSubmit={submit} className="space-y-4">
        <Field label={tx('Email address')} required error={tried && !EMAIL_RULE.test(email.trim()) ? tx('Enter a valid email address') : null}>
          <div className="relative">
            <Mail className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className="ps-9 h-11" dir="ltr" autoComplete="email" />
          </div>
        </Field>
        {failure && <Problems title={failure} />}
        <Button type="submit" className="w-full h-11" disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Send the link')}</Button>
        {back}
      </form>
    </AuthCard>
  );
}

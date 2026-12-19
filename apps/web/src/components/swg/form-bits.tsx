'use client';

/**
 * Small form pieces shared by the setup wizard, the account page and the
 * administration screens: a labelled field, password and PIN inputs with their
 * rules, an on/off switch and a confirmation dialog.
 */
import React, { useState, cloneElement, isValidElement, useId } from 'react';
import { AlertTriangle, Check, Eye, EyeOff, Loader2, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InfoTip } from '@/components/swg/info-tip';

/** A hint short enough to sit under its field ("4 to 8 digits"); a longer one is an explanation and goes behind an (i). */
export const shortHint = (h: React.ReactNode) => typeof h !== 'string' || h.length <= 40;

export function Field({ label, hint, error, required, children, className }: {
  label: React.ReactNode; hint?: React.ReactNode; error?: React.ReactNode; required?: boolean; children: React.ReactNode; className?: string;
}) {
  // The label names its control for screen readers and focuses it on click, when the control is one input.
  const auto = useId();
  const single = isValidElement<{ id?: string }>(children) ? children : null;
  const id = single ? single.props.id ?? auto : undefined;
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center gap-0.5">
        <Label htmlFor={id} className="text-xs font-medium">{label}{required && <span className="text-rose-500"> *</span>}</Label>
        {hint && !shortHint(hint) && <InfoTip size="xs">{hint}</InfoTip>}
      </div>
      {single && !single.props.id ? cloneElement(single, { id }) : children}
      {error ? <p className="text-[11px] text-rose-600">{error}</p> : hint && shortHint(hint) ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── password

/** The same rule the API enforces: eight characters with a capital letter, a digit and a symbol. */
export const PASSWORD_RULES: Array<{ key: string; label: string; test: (p: string) => boolean }> = [
  { key: 'len', label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { key: 'upper', label: 'A capital letter', test: (p) => /[A-Z]/.test(p) },
  { key: 'digit', label: 'A digit', test: (p) => /[0-9]/.test(p) },
  { key: 'symbol', label: 'A symbol from ! @ # $ % ^ & *', test: (p) => /[!@#$%^&*]/.test(p) },
];
export const passwordOk = (p: string) => PASSWORD_RULES.every((r) => r.test(p));

/** A random password that passes the rules, for an administrator to hand to a user. Leaves out look-alike characters. */
export function generatePassword(length = 12): string {
  // Rejection sampling keeps every value equally likely.
  const randInt = (n: number) => {
    const a = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / n) * n;
    do { crypto.getRandomValues(a); } while (a[0] >= limit);
    return a[0] % n;
  };
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%^&*'];
  const all = sets.join('');
  const out = sets.map((chars) => chars[randInt(chars.length)]);
  while (out.length < length) out.push(all[randInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}
export const pinOk = (p: string) => /^\d{4,8}$/.test(p);

export function PasswordRules({ value }: { value: string }) {
  const { tx } = useTx();
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.key} className={cn('flex items-center gap-1.5', ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>
            {ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5 opacity-50" />}{tx(r.label)}
          </li>
        );
      })}
    </ul>
  );
}

export function PasswordInput({ value, onChange, placeholder, autoComplete = 'new-password', className, id }: {
  value: string; onChange: (v: string) => void; placeholder?: string; autoComplete?: string; className?: string; id?: string;
}) {
  const { tx } = useTx();
  const [show, setShow] = useState(false);
  return (
    <div className="relative" dir="ltr">
      <Input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete={autoComplete} className={cn('pr-10', className)} dir="ltr" />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={tx(show ? 'Hide' : 'Show')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

/** Digits only, 4 to 8, shown as dots. */
export function PinInput({ value, onChange, placeholder, className, id }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; id?: string }) {
  return (
    <Input id={id} type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder={placeholder ?? '••••'}
      className={cn('font-mono tracking-[0.4em] placeholder:tracking-normal', className)} dir="ltr" />
  );
}

// ─────────────────────────────────────────────────────────── switch

export function Toggle({ checked, onChange, disabled, label, size = 'md' }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; size?: 'md' | 'lg' }) {
  const big = size === 'lg';
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 disabled:opacity-50 disabled:cursor-not-allowed',
        big ? 'h-7 w-12' : 'h-6 w-10',
        checked ? 'bg-brand-600 border-brand-600' : 'bg-muted border-border',
      )}
    >
      <span className={cn('inline-block rounded-full bg-white shadow transition-transform', big ? 'h-5 w-5' : 'h-4 w-4', checked ? (big ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-5 rtl:-translate-x-5') : 'translate-x-1 rtl:-translate-x-1')} />
    </button>
  );
}

// ─────────────────────────────────────────────────────────── confirm

export function ConfirmDialog({ open, onOpenChange, title, body, confirmLabel, onConfirm, busy, danger = true, error, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; body?: React.ReactNode; confirmLabel?: string; onConfirm: () => void;
  busy?: boolean; danger?: boolean; error?: React.ReactNode; children?: React.ReactNode;
}) {
  const { tx } = useTx();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {danger && <span className="w-8 h-8 rounded-lg bg-rose-500/10 flex items-center justify-center shrink-0"><AlertTriangle className="w-4 h-4 text-rose-600" /></span>}
            {title}
          </DialogTitle>
          {body && <DialogDescription className="pt-1 leading-relaxed">{body}</DialogDescription>}
        </DialogHeader>
        {children}
        {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</div>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{tx('Cancel')}</Button>
          <Button type="button" variant={danger ? 'destructive' : 'default'} onClick={onConfirm} disabled={busy}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}{confirmLabel ?? tx('Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Role keys read as people say them: QC_INSPECTOR is "QC inspector". */
export const roleKey = (role?: string | null) => {
  if (!role) return '';
  const s = role.replace(/_/g, ' ').toLowerCase();
  return (s.charAt(0).toUpperCase() + s.slice(1)).replace(/\b(qc|hse)\b/gi, (w) => w.toUpperCase());
};

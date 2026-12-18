'use client';

/**
 * First-run setup. A new installation has no company, plant or user, so nobody
 * can sign in: this wizard creates them, with a starter library to work from.
 * It is open only until the first administrator exists; after that the API
 * refuses it for ever and this page sends people to sign in.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Building2, CalendarClock, Check, Factory, Languages, LibraryBig, Loader2, LogIn, ShieldCheck, UserRoundCog,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { apiProblem, useTx } from '@/lib/swg';
import { DAY_LABEL, PACK_LABELS, WEEK_DAYS, cityPosition, timeZones } from '@/lib/plant';
import { setLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Problems } from '@/components/swg/ui';
import { Field, PasswordInput, PasswordRules, PinInput, passwordOk, pinOk } from '@/components/swg/form-bits';

interface Status { needsSetup: boolean; demo: boolean; factories: number; tokenRequired: boolean }
interface Result { factory: { id: string; code: string; name: string; nameAr?: string | null }; admin: { email: string; name: string }; created: Record<string, number> }

const STEPS = [
  { key: 'plant', title: 'Company and plant', hint: 'Who you are and where you build', icon: Building2 },
  { key: 'hours', title: 'Working hours', hint: 'The schedule plans against them', icon: CalendarClock },
  { key: 'admin', title: 'Administrator', hint: 'The first person who signs in', icon: UserRoundCog },
  { key: 'library', title: 'Starter library', hint: 'A working base you then make yours', icon: LibraryBig },
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "Riyadh Switchgear Plant" → "RSP"; one word → its first three letters. */
function suggestCode(name: string) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return (words.length === 1 ? words[0].slice(0, 3) : words.map((w) => w[0]).join('').slice(0, 6)).padEnd(2, 'X');
}

export default function SetupPage() {
  const { tx, lang } = useTx();
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; problems: string[] } | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const zones = useMemo(() => timeZones(), []);

  const [f, setF] = useState({
    companyName: '', companyNameAr: '',
    plantName: '', plantNameAr: '', plantCode: '', codeTouched: false, city: '', timezone: 'Asia/Riyadh',
    shiftStart: '07:00', shiftEnd: '17:00', breakMinutes: '60', workDays: ['SUN', 'MON', 'TUE', 'WED', 'THU'] as string[],
    adminName: '', adminNameAr: '', email: '', password: '', password2: '', pin: '', pin2: '',
    layout: true, process: true, token: '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    api.get<Status>('/setup/status').then(setStatus).catch((e) => setStatusError(apiProblem(e).message));
  }, []);

  // What still stops each step, in the reader's words.
  const problems: string[][] = [
    [
      ...(f.companyName.trim().length < 2 ? ['Enter the company name'] : []),
      ...(f.plantName.trim().length < 2 ? ['Enter the plant name'] : []),
      ...(!/^[A-Z0-9][A-Z0-9-]{1,11}$/.test(f.plantCode) ? ['The plant code is 2 to 12 capital letters or digits'] : []),
    ],
    [
      ...(!HHMM.test(f.shiftStart) || !HHMM.test(f.shiftEnd) ? ['Enter the shift start and end'] : f.shiftStart >= f.shiftEnd ? ['The shift must end after it starts'] : []),
      ...(!f.workDays.length ? ['Choose at least one working day'] : []),
      ...(!/^\d+$/.test(f.breakMinutes) || Number(f.breakMinutes) > 240 ? ['The break is between 0 and 240 minutes'] : []),
    ],
    [
      ...(f.adminName.trim().length < 2 ? ['Enter the administrator name'] : []),
      ...(!EMAIL.test(f.email.trim()) ? ['Enter a valid email address'] : []),
      ...(!passwordOk(f.password) ? ['The password does not meet the rules yet'] : f.password !== f.password2 ? ['The two passwords are not the same'] : []),
      ...(f.pin && !pinOk(f.pin) ? ['The signature PIN is 4 to 8 digits'] : f.pin !== f.pin2 ? ['The two PINs are not the same'] : []),
    ],
    [
      ...(status?.tokenRequired && !f.token.trim() ? ['Enter the setup code'] : []),
    ],
  ];
  const [showProblems, setShowProblems] = useState(false);
  const stepProblems = problems[step] ?? [];
  const last = step === STEPS.length - 1;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.post<Result>('/setup', {
        token: f.token.trim() || undefined,
        company: { name: f.companyName.trim(), nameAr: f.companyNameAr.trim() || undefined },
        plant: {
          code: f.plantCode, name: f.plantName.trim(), nameAr: f.plantNameAr.trim() || undefined, city: f.city.trim() || undefined, timezone: f.timezone,
          ...(cityPosition(f.city) ?? {}),
          shiftStart: f.shiftStart, shiftEnd: f.shiftEnd, breakMinutes: Number(f.breakMinutes), workDays: f.workDays,
        },
        admin: { name: f.adminName.trim(), nameAr: f.adminNameAr.trim() || undefined, email: f.email.trim().toLowerCase(), password: f.password, pin: f.pin || undefined, language: lang },
        packs: { layout: f.layout, process: f.process },
      });
      setDone(r);
    } catch (e) {
      const p = apiProblem(e);
      setError({ message: p.message, problems: p.problems });
      if (p.status === 409) setStatus((s) => (s ? { ...s, needsSetup: false } : s));
    } finally { setBusy(false); }
  };

  const next = () => {
    if (stepProblems.length) { setShowProblems(true); return; }
    setShowProblems(false);
    if (last) void submit(); else setStep((s) => s + 1);
  };

  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen flex items-stretch bg-background">
      {/* Brand and steps */}
      <aside className="hidden lg:flex lg:w-[380px] xl:w-[420px] shrink-0 relative overflow-hidden bg-gradient-to-br from-[#041a10] via-[#05150d] to-[#020c07] text-white">
        <div className="absolute inset-0 industrial-grid opacity-20" />
        <div className="relative z-10 flex flex-col justify-between p-10 w-full">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent-300 to-accent-500 flex items-center justify-center font-black text-[11px] tracking-tight text-brand-800">SWG</div>
            <div>
              <div className="font-bold text-xl tracking-tight"><span>SWG</span><span className="text-accent-400">360°</span></div>
              <div className="text-brand-300/80 text-[11px] font-medium tracking-widest uppercase">{tx('First-time setup')}</div>
            </div>
          </div>
          <ol className="space-y-5">
            {STEPS.map((s, i) => {
              const state = done || i < step ? 'done' : i === step ? 'now' : 'todo';
              return (
                <li key={s.key} className="flex items-start gap-3.5">
                  <span className={cn('mt-0.5 w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition',
                    state === 'done' ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300' : state === 'now' ? 'bg-accent-400/20 border-accent-400/60 text-accent-300' : 'border-white/15 text-white/40')}>
                    {state === 'done' ? <Check className="w-4 h-4" /> : <s.icon className="w-4 h-4" />}
                  </span>
                  <div>
                    <div className={cn('text-sm font-semibold', state === 'todo' && 'text-white/50')}>{tx(s.title)}</div>
                    <div className="text-xs text-white/45">{tx(s.hint)}</div>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="text-xs text-white/35 leading-relaxed">{tx('Everything created here can be edited or deleted later in Administration. Nothing is sent outside this server.')}</p>
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <div className="flex items-center justify-between px-6 sm:px-10 pt-6">
          <div className="lg:hidden font-bold text-lg"><span>SWG</span><span className="text-accent-600">360°</span></div>
          <div className="ms-auto">
            <button onClick={() => setLocale(lang === 'ar' ? 'en' : 'ar')} className="flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted transition">
              <Languages className="w-4 h-4" />{lang === 'ar' ? 'English' : 'العربية'}
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-start sm:items-center justify-center px-6 sm:px-10 py-8">
          <div className="w-full max-w-2xl">
            {statusError ? (
              <Problems title={tx('The server did not answer. Check that the API is running, then reload this page.')} problems={[statusError]} />
            ) : !status ? (
              <div className="py-24 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>
            ) : done ? (
              <div className="space-y-6">
                <div className="flex items-start gap-4">
                  <span className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0"><BadgeCheck className="w-6 h-6" /></span>
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight">{tx('{{plant}} is ready to sign in', { plant: (lang === 'ar' && done.factory.nameAr) || done.factory.name })}</h1>
                    <p className="text-sm text-muted-foreground mt-1">{tx('Sign in as {{email}} with the password you chose.', { email: done.admin.email })}</p>
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">{tx('Created for you')}</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {Object.entries(done.created).filter(([, n]) => n > 0).map(([k, n]) => (
                      <div key={k} className="rounded-lg border px-3 py-2">
                        <div className="text-lg font-bold tabular-nums">{n}</div>
                        <div className="text-[11px] text-muted-foreground leading-tight">{tx(PACK_LABELS[k] ?? k)}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                  <div className="font-semibold mb-1.5">{tx('What comes next')}</div>
                  <ol className="list-decimal ms-5 space-y-1 text-muted-foreground">
                    <li>{tx('Open Administration. Its checklist shows what the plant still needs before the first order.')}</li>
                    <li>{tx('Add your employees and give the planner, quality, supervisors and operators their sign-in.')}</li>
                    <li>{tx('Add your customers and projects, then review the routings and checkpoints of the starter library.')}</li>
                  </ol>
                </div>
                <Button className="h-11 px-6" onClick={() => router.push(`/login?factory=${encodeURIComponent(done.factory.code)}`)}><LogIn className="w-4 h-4" />{tx('Sign in')}</Button>
              </div>
            ) : !status.needsSetup ? (
              <div className="space-y-5 text-center sm:text-start">
                <span className="inline-flex w-12 h-12 rounded-2xl bg-brand-600/10 text-brand-700 dark:text-brand-300 items-center justify-center"><ShieldCheck className="w-6 h-6" /></span>
                <h1 className="text-2xl font-bold tracking-tight">{tx('This system is already set up')}</h1>
                <p className="text-sm text-muted-foreground">{tx('The first administrator exists, so setup is closed. Sign in, or ask your administrator for a sign-in.')}</p>
                <Button asChild className="h-11 px-6"><Link href="/"><LogIn className="w-4 h-4" />{tx('Go to sign in')}</Link></Button>
              </div>
            ) : (
              <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); next(); }}>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300">{tx('Step {{n}} of {{total}}', { n: step + 1, total: STEPS.length })}</div>
                  <h1 className="text-2xl font-bold tracking-tight mt-1">{tx(STEPS[step].title)}</h1>
                  <p className="text-sm text-muted-foreground mt-1">
                    {tx([
                      'Start with the company and the plant you are setting up. You can add more plants later.',
                      'The production schedule and the labour screens plan against these hours. You can change them at any time.',
                      'This person gets full access and creates everyone else. Use a real mailbox: it is the sign-in name.',
                      'Start from a ready switchgear library instead of an empty system. Everything in it stays editable.',
                    ][step])}
                  </p>
                  <div className="mt-3 h-1.5 rounded-full bg-muted overflow-hidden lg:hidden"><div className="h-full bg-brand-600 rounded-full transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
                </div>

                {step === 0 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={tx('Company name')} required><Input autoFocus className="h-10" value={f.companyName} onChange={(e) => set('companyName', e.target.value)} /></Field>
                    <Field label={tx('Company name in Arabic')}><Input className="h-10" dir="rtl" value={f.companyNameAr} onChange={(e) => set('companyNameAr', e.target.value)} /></Field>
                    <Field label={tx('Plant name')} required>
                      <Input className="h-10" value={f.plantName} onChange={(e) => setF((x) => ({ ...x, plantName: e.target.value, plantCode: x.codeTouched ? x.plantCode : suggestCode(e.target.value) }))} />
                    </Field>
                    <Field label={tx('Plant name in Arabic')}><Input className="h-10" dir="rtl" value={f.plantNameAr} onChange={(e) => set('plantNameAr', e.target.value)} /></Field>
                    <Field label={tx('Plant code')} required hint={tx('A short code people will see everywhere, for example RYD. It cannot be changed later.')}>
                      <Input className="h-10 font-mono uppercase" dir="ltr" maxLength={12} value={f.plantCode} onChange={(e) => setF((x) => ({ ...x, codeTouched: true, plantCode: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }))} />
                    </Field>
                    <Field label={tx('City')}><Input className="h-10" value={f.city} onChange={(e) => set('city', e.target.value)} /></Field>
                    <Field label={tx('Time zone')} className="sm:col-span-2" hint={tx('Shift times, due dates and reports use the plant clock.')}>
                      <SelectMenu fullWidth size="md" className="h-10" value={f.timezone} onValueChange={(v) => set('timezone', v)} options={zones.map((z) => ({ value: z, label: z }))} />
                    </Field>
                  </div>
                )}

                {step === 1 && (
                  <div className="space-y-4">
                    <Field label={tx('Working days')} required>
                      <div className="flex flex-wrap gap-2">
                        {WEEK_DAYS.map((d) => {
                          const on = f.workDays.includes(d);
                          return (
                            <button key={d} type="button" onClick={() => set('workDays', on ? f.workDays.filter((x) => x !== d) : WEEK_DAYS.filter((x) => x === d || f.workDays.includes(x)))}
                              className={cn('h-10 px-3.5 rounded-lg border text-sm font-medium transition', on ? 'border-brand-600 bg-brand-600 text-white' : 'hover:bg-muted text-muted-foreground')}>
                              {tx(DAY_LABEL[d])}
                            </button>
                          );
                        })}
                      </div>
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field label={tx('Shift starts')} required><Input className="h-10" type="time" dir="ltr" value={f.shiftStart} onChange={(e) => set('shiftStart', e.target.value)} /></Field>
                      <Field label={tx('Shift ends')} required><Input className="h-10" type="time" dir="ltr" value={f.shiftEnd} onChange={(e) => set('shiftEnd', e.target.value)} /></Field>
                      <Field label={tx('Break (minutes)')} required><Input className="h-10" type="number" min={0} max={240} dir="ltr" value={f.breakMinutes} onChange={(e) => set('breakMinutes', e.target.value)} /></Field>
                    </div>
                    <p className="text-xs text-muted-foreground">{tx('A second shift, overtime patterns and holidays are added later in Administration, People.')}</p>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label={tx('Full name')} required><Input autoFocus className="h-10" value={f.adminName} onChange={(e) => set('adminName', e.target.value)} autoComplete="name" /></Field>
                      <Field label={tx('Name in Arabic')}><Input className="h-10" dir="rtl" value={f.adminNameAr} onChange={(e) => set('adminNameAr', e.target.value)} /></Field>
                      <Field label={tx('Email')} required className="sm:col-span-2" hint={tx('This is the sign-in name.')}><Input className="h-10" type="email" dir="ltr" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="username" /></Field>
                      <Field label={tx('Password')} required><PasswordInput className="h-10" value={f.password} onChange={(v) => set('password', v)} /></Field>
                      <Field label={tx('Repeat the password')} required error={f.password2 && f.password2 !== f.password ? tx('The two passwords are not the same') : undefined}><PasswordInput className="h-10" value={f.password2} onChange={(v) => set('password2', v)} /></Field>
                    </div>
                    <PasswordRules value={f.password} />
                    <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
                      <div>
                        <div className="text-sm font-semibold">{tx('Signature PIN')} <span className="font-normal text-muted-foreground">· {tx('optional')}</span></div>
                        <p className="text-xs text-muted-foreground mt-0.5">{tx('Approvals and releases are signed with a PIN. You can also set it later from My account.')}</p>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={tx('PIN')} hint={tx('4 to 8 digits')}><PinInput className="h-10" value={f.pin} onChange={(v) => set('pin', v)} /></Field>
                        <Field label={tx('Repeat the PIN')} error={f.pin2 && f.pin2 !== f.pin ? tx('The two PINs are not the same') : undefined}><PinInput className="h-10" value={f.pin2} onChange={(v) => set('pin2', v)} /></Field>
                      </div>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-3">
                    <PackCard
                      checked disabled icon={ShieldCheck}
                      title={tx('Essentials')} tag={tx('Always included')}
                      body={tx('Units of measure, the day shift from your working hours, reasons for waiting, andon calls, scrap and holds, the KPI catalogue, and the roles with their permissions.')}
                    />
                    <PackCard
                      checked={f.layout} onChange={(v) => set('layout', v)} icon={Factory}
                      title={tx('Plant layout')} tag={tx('9 bays · 16 workstations · 9 stock locations')}
                      body={tx('Warehouse, sheet metal, copper shop, electrical assembly, final assembly, high-voltage test, FAT area and dispatch, with the workstations operators sign in at. Rename, add or remove them to match your floor.')}
                    />
                    <PackCard
                      checked={f.process} onChange={(v) => set('process', v)} icon={LibraryBig}
                      title={tx('Switchgear process library')} tag={tx('4 product families · 4 routings · 18 checkpoints · 2 test plans')}
                      body={tx('Low-voltage and medium-voltage panel families with their routings step by step, quality checkpoints, defect codes, skills, inspection and test plans to IEC 61439 and IEC 62271-200, and safety notices.')}
                    />
                    {!f.layout && f.process && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">{tx('Without the layout, the routing steps have no workstation yet. Administration will ask you to add the bays and workstations.')}</p>
                    )}
                    {status.tokenRequired && (
                      <Field label={tx('Setup code')} required hint={tx('The code your installer set on the server (SETUP_TOKEN).')}>
                        <Input className="h-10 font-mono" dir="ltr" value={f.token} onChange={(e) => set('token', e.target.value)} autoComplete="off" />
                      </Field>
                    )}
                    <div className="rounded-xl border p-4 text-sm">
                      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{tx('You are about to create')}</div>
                      <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{tx('Company')}</dt><dd className="font-medium truncate">{(lang === 'ar' && f.companyNameAr.trim()) || f.companyName}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{tx('Plant')}</dt><dd className="font-medium truncate"><bdi>{f.plantCode}</bdi> · {(lang === 'ar' && f.plantNameAr.trim()) || f.plantName}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{tx('Working hours')}</dt><dd className="font-medium" dir="ltr">{f.shiftStart} – {f.shiftEnd}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{tx('Administrator')}</dt><dd className="font-medium truncate"><bdi>{f.email}</bdi></dd></div>
                      </dl>
                    </div>
                  </div>
                )}

                {showProblems && stepProblems.length > 0 && <Problems tone="warn" title="Complete this step first" problems={stepProblems} />}
                {error && <Problems title={error.message} problems={error.problems} />}

                <div className="flex items-center justify-between pt-2">
                  <Button type="button" variant="ghost" className={cn('h-11', step === 0 && 'invisible')} onClick={() => { setShowProblems(false); setError(null); setStep((s) => Math.max(0, s - 1)); }}>
                    <BackArrow className="w-4 h-4" />{tx('Back')}
                  </Button>
                  <Button type="submit" className="h-11 px-6" disabled={busy}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : last ? <BadgeCheck className="w-4 h-4" /> : null}
                    {last ? tx('Create the plant') : tx('Continue')}
                    {!last && <Arrow className="w-4 h-4" />}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function PackCard({ checked, onChange, disabled, icon: Icon, title, tag, body }: {
  checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean; icon: React.ElementType; title: string; tag: string; body: string;
}) {
  return (
    <label className={cn('flex gap-3.5 rounded-xl border p-4 transition', disabled ? 'bg-muted/30' : 'cursor-pointer hover:border-brand-500/50', checked && !disabled && 'border-brand-600/60 bg-brand-600/5')}>
      <input type="checkbox" className="mt-1 w-4 h-4 accent-brand-600 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Icon className="w-4 h-4 text-brand-600 dark:text-brand-300" />
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-[11px] rounded-full border px-2 py-0.5 text-muted-foreground">{tag}</span>
        </div>
        <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{body}</p>
      </div>
    </label>
  );
}

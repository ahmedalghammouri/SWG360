'use client';

/**
 * Side panels of the digital twin: the details of whatever is selected (unit,
 * area, terminal, machine, person, camera) with links to its record, the
 * alerts of the floor, and the legend of the unit colours.
 */
import Link from 'next/link';
import {
  AlertTriangle, ArrowRight, Ban, Camera, CircleAlert, ClipboardX, Clock, Cog, Crosshair, ExternalLink, FileWarning, GitBranch, HardHat, Hourglass,
  Gauge, MonitorSmartphone, Move, PackageX, TabletSmartphone, PauseOctagon, ShieldAlert, ShieldCheck, Siren, Users, Wrench, X, Zap,
} from 'lucide-react';

import { dateLocale, fmtAgo, fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Bar, Mono, StatusPill } from '@/components/swg/ui';
import { Attachments } from '@/components/ui/attachments';
import { FactorBars, oeeColor, pctText } from '@/components/swg/oee';
import {
  ALERT_LABEL, DEPT_COLOR, DUE_LEGEND, HEAT_FLOOR, HEAT_LABELS, HEAT_RAMP, HOLD_COLOR, MACHINE_COLOR, PERSON_STATE, PLANNED_COLOR, SEVERITY_COLOR, STATION_COLOR, UNIT_COLOR, jobColor, progressColor, unitColor,
  type AlertKind, type AreaMode, type ColorMode, type TwinAlert, type TwinArea, type TwinCamera, type TwinMachine, type TwinPerson, type TwinPick, type TwinState, type TwinStation, type TwinTeam, type TwinUnit,
} from './types';
import type { Frame, ReplayIndex } from './frame';
import type { TwinReplay } from './types';

type Tx = (key: string, vars?: Record<string, unknown>) => string;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
let plantZone: string | undefined;
/** Times on the twin are plant times, whatever the time zone of the browser. */
export function setPlantZone(tz: string | undefined) { plantZone = tz; }
export const fmtTime = (d: string | number | Date, seconds = false) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), timeZone: plantZone });
/** The day of a moment at the plant, short: Mon 14 Dec. */
export const fmtDay = (d: string | number | Date) => new Date(d).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: plantZone });
/** The day in few letters, for where there is little room: the weekday and the day of the month. */
export const fmtDayShort = (d: string | number | Date) => new Date(d).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', timeZone: plantZone });
/** A day as its number and month, for a narrow place: 4 Jan. */
export const fmtDayMonth = (d: string | number | Date) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', timeZone: plantZone });
/** The day of the month alone, for the narrowest places: many days side by side on a time line. */
export const fmtDayNumber = (d: string | number | Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', timeZone: plantZone });
/** A time of the day, with its day in front when the replay holds more than one. */
export const fmtWhen = (d: string | number | Date, withDay: boolean) => (withDay ? `${fmtDay(d)} ${fmtTime(d)}` : fmtTime(d));
/**
 * The face of a run that may hold a day's name beside its figures (Sun 20 Dec 16:42). In English it is the
 * fixed-pitch face, so rows line up. Arabic words keep the text face: a typewriter face spreads Arabic letters apart.
 */
export const dayFace = () => (dateLocale().startsWith('ar') ? 'tabular-nums' : 'font-mono');

/** A number with its unit. The number is written left to right and the unit follows the page, so that in Arabic the unit comes after the number as it is read. */
export function Qty({ n, unit, className }: { n: string | number; unit: string; className?: string }) {
  return <span className={cn('whitespace-nowrap', className)}><span dir="ltr" className="font-mono">{n}</span> {unit}</span>;
}

// ─────────────────────────────────────────────────────────── small parts

export function Stat({ label, value, tone }: { label: string; value: number | string; tone?: 'good' | 'bad' | 'warn' }) {
  return (
    <div className="rounded-lg border px-2.5 py-2">
      <div className="text-[11px] leading-tight text-muted-foreground">{label}</div>
      <div className={cn('text-lg font-bold font-mono tabular-nums', tone === 'bad' && 'text-rose-600', tone === 'good' && 'text-emerald-600', tone === 'warn' && 'text-amber-600')}>{value}</div>
    </div>
  );
}

export function Card({ title, onClose, children, icon: Icon }: { title: React.ReactNode; onClose?: () => void; children: React.ReactNode; icon?: React.ElementType }) {
  const { tx } = useTx();
  return (
    <div className="rounded-lg border p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold flex items-center gap-1.5 min-w-0">{Icon && <Icon className="w-4 h-4 shrink-0 text-muted-foreground" />}<span className="min-w-0 break-words">{title}</span></div>
        {onClose && <button onClick={onClose} title={tx('Close')} className="text-muted-foreground hover:text-foreground shrink-0"><X className="w-4 h-4" /></button>}
      </div>
      {children}
    </div>
  );
}

/** OEE on an object's card: the figure, its three factors and the way to its own analysis. */
function OeeBlock({ title, sub, f, target, href }: { title: string; sub?: string; f: { oee: number | null; availability: number | null; performance: number | null; quality: number | null }; target?: number | null; href: string }) {
  const { tx } = useTx();
  return (
    <div className="rounded-md border p-2 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0"><div className="text-[11px] text-muted-foreground">{title}</div>{sub && <div className="text-[10px] text-muted-foreground truncate">{sub}</div>}</div>
        <span className="font-mono text-lg font-bold tabular-nums" style={{ color: oeeColor(f.oee, target) }} dir="ltr">{pctText(f.oee)}</span>
      </div>
      <FactorBars f={f} compact />
      <Link href={href} className="inline-flex items-center gap-1 text-xs text-brand-700 dark:text-brand-300 hover:underline"><Gauge className="w-3.5 h-3.5" />{tx('OEE details')}<ArrowRight className="w-3 h-3 rtl:rotate-180" /></Link>
    </div>
  );
}

export function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{k}</div>
      <div className="break-words">{children}</div>
    </div>
  );
}

export function LinkBtn({ href, children, icon: Icon = ArrowRight }: { href: string; children: React.ReactNode; icon?: React.ElementType }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 rounded-md bg-brand-700 px-2.5 h-7 text-xs font-medium text-white hover:bg-brand-800">
      {children}<Icon className={cn('w-3.5 h-3.5', Icon === ArrowRight && 'rtl:rotate-180')} />
    </Link>
  );
}

/** A link that opens a floor screen (station HMI, station or team tablet) in a new browser tab. */
export function TabBtn({ href, children, icon: Icon = ExternalLink, tone = 'brand' }: { href: string; children: React.ReactNode; icon?: React.ElementType; tone?: 'brand' | 'sky' }) {
  return (
    <a href={href} target="_blank" rel="noopener" className={cn('inline-flex items-center gap-1 rounded-md px-2.5 h-7 text-xs font-medium text-white', tone === 'sky' ? 'bg-sky-600 hover:bg-sky-700' : 'bg-brand-700 hover:bg-brand-800')}>
      <Icon className="w-3.5 h-3.5" />{children}<ExternalLink className="w-3 h-3 opacity-70" />
    </a>
  );
}

export function TextBtn({ onClick, children, icon: Icon }: { onClick: () => void; children: React.ReactNode; icon?: React.ElementType }) {
  return <button onClick={onClick} className="inline-flex items-center gap-1 rounded-md border px-2.5 h-7 text-xs font-medium hover:bg-muted">{Icon && <Icon className="w-3.5 h-3.5" />}{children}</button>;
}

const TONE_TEXT: Record<string, string> = { good: 'text-emerald-600', warn: 'text-amber-600', bad: 'text-rose-600', info: 'text-sky-600' };

// ─────────────────────────────────────────────────────────── details: live

export function UnitCard({ unit, data, onClose, onZoom, onMove }: { unit: TwinUnit; data: TwinState; onClose: () => void; onZoom: () => void; onMove?: () => void }) {
  const { tx, pick, lang } = useTx();
  const area = data.areas.find((a) => a.code === (unit.slot?.area ?? unit.area));
  return (
    <Card title={<span dir="ltr" className="font-mono">{unit.serial}</span>} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2"><span className="w-3 h-3 rounded-sm" style={{ background: unitColor(unit) }} /><StatusPill status={unit.status} /><span className="text-xs text-muted-foreground" dir="ltr">{unit.tag}</span></div>
      <Row k={tx('Order')}><Mono className="text-xs">{unit.orderNo}</Mono>{unit.jobNo && <> · <Mono className="text-xs">{unit.jobNo}</Mono></>}</Row>
      {unit.project && <Row k={tx('Project')}><Mono className="text-xs">{unit.project.code}</Mono> {unit.project.name}</Row>}
      <Row k={tx('Position')}>
        {area ? pick(area) : '—'}{unit.slot && <> · <Mono className="text-xs">{unit.slot.id}</Mono></>}
        {unit.slot?.kind === 'kit' && <span className="ms-1 text-xs text-muted-foreground">({tx('kit waiting for a bay')})</span>}
        {unit.slot?.kind === 'extra' && <span className="ms-1 text-xs text-amber-600">({tx('outside the marked positions')})</span>}
      </Row>
      <div>
        <div className="flex justify-between text-xs text-muted-foreground"><span>{tx('Progress')}</span><span dir="ltr">{unit.opsDone}/{unit.opsTotal} · {unit.progress}%</span></div>
        <Bar value={unit.progress} className="mt-1" />
      </div>
      {unit.current && <Row k={tx('Current step')}><Mono className="text-xs">{unit.current.step ?? unit.current.opNo}</Mono> {pick(unit.current)} <StatusPill status={unit.current.status} className="ms-1" /></Row>}
      {unit.current?.blockedReason && <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs"><Ban className="inline w-3.5 h-3.5 text-amber-600 me-1" />{tx(unit.current.blockedReason)}</div>}
      {unit.next && <Row k={tx('Next step')}><Mono className="text-xs">{unit.next.step ?? unit.next.opNo}</Mono> <span className="text-muted-foreground">{pick(unit.next)}</span></Row>}
      {unit.stage && <Row k={tx('Stage')}>{pick(unit.stage)}</Row>}
      {unit.crew && (
        <Row k={tx('Crew on it')}>
          <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{(lang === 'ar' ? unit.crew.peopleAr : unit.crew.people).join('، ')}</span>
          <div className="text-xs text-muted-foreground" dir="ltr">{unit.crew.stations.join(' · ')}</div>
        </Row>
      )}
      {unit.testing && <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs"><Zap className="inline w-3.5 h-3.5 text-amber-600 me-1" />{tx('Under test now')}</div>}
      {unit.packing && <Row k={tx('Packing')}>{unit.packing.packed ? tx('Packed') : unit.packing.started ? tx('Being packed') : tx('Not started')}</Row>}
      {unit.holds.length > 0 && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs space-y-1">
          {unit.holds.map((h) => <div key={h.holdNo} className="flex gap-1.5"><PauseOctagon className="w-3.5 h-3.5 text-rose-600 shrink-0" /><span><Mono className="text-xs">{h.holdNo}</Mono> {h.reason}</span></div>)}
        </div>
      )}
      {unit.ncrs.length > 0 && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs space-y-1">
          {unit.ncrs.map((n) => <Link key={n.id} href={`/quality/ncr/${n.id}`} className="flex gap-1.5 hover:underline"><FileWarning className="w-3.5 h-3.5 text-amber-600 shrink-0" /><span><Mono className="text-xs">{n.ncrNo}</Mono> {n.title}</span></Link>)}
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {unit.plannedEnd && <Row k={tx('Planned end')}><span className={cn(unit.late && 'text-rose-600 font-semibold')}>{fmtDate(unit.plannedEnd)}{unit.late ? ` · ${tx('{{n}} day(s) late', { n: unit.lateDays })}` : ''}</span></Row>}
        {unit.daysInPlant != null && <Row k={tx('In the plant')}>{tx('{{n}} day(s)', { n: unit.daysInPlant })}</Row>}
        {(unit.findings > 0 || unit.snags > 0) && <Row k={tx('Open points')}>{unit.findings > 0 && <span>{tx('{{n}} FAT finding(s)', { n: unit.findings })}</span>}{unit.findings > 0 && unit.snags > 0 && ' · '}{unit.snags > 0 && <span>{tx('{{n}} snag(s)', { n: unit.snags })}</span>}</Row>}
        {unit.ratedCurrentA && <Row k={tx('Rated values')}><span dir="ltr">{unit.ratedVoltageV ? `${unit.ratedVoltageV / 1000} kV · ` : ''}{unit.ratedCurrentA} A</span></Row>}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <LinkBtn href={`/station/traveler/${unit.id}`}>{tx('Open traveler')}</LinkBtn>
        <LinkBtn href={`/genealogy?code=${encodeURIComponent(unit.serial)}`} icon={GitBranch}>{tx('Genealogy')}</LinkBtn>
        <TextBtn onClick={onZoom} icon={Crosshair}>{tx('Zoom to unit')}</TextBtn>
        {onMove && <TextBtn onClick={onMove} icon={Move}>{tx('Move unit')}</TextBtn>}
      </div>
    </Card>
  );
}

export function AreaCard({ area, data, frame, live, onClose, onPick, onZoom, canEdit }: { area: TwinArea; data: TwinState; frame: Frame; live: boolean; onClose: () => void; onPick: (p: TwinPick) => void; onZoom: () => void; canEdit: boolean }) {
  const { tx, pick } = useTx();
  const units = frame.units.filter((u) => u.area === area.code);
  const cams = data.cameras.filter((c) => c.area === area.code);
  const zones = data.zones.filter((z) => z.area === area.code);
  return (
    <Card title={pick(area)} onClose={onClose}>
      <Row k={tx('Area')}>
        <span dir="ltr">{area.areaM2?.toLocaleString('en-US') ?? '—'} m²{area.craneT ? ` · ${area.craneT} t` : ''}</span>
        {area.craneT ? <span className="ms-1 text-xs text-muted-foreground">({tx('crane')})</span> : null}
        {area.restricted && <span className="ms-2 text-rose-600 text-xs font-semibold">{tx('Restricted')}</span>}
        {area.energised && live && <span className="ms-2 rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-semibold text-black"><Zap className="inline w-3 h-3" /> {tx('High voltage on')}</span>}
      </Row>
      {live && area.facts.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {area.facts.map((f) => (
            <div key={f.k} className="rounded-md border px-2 py-1.5">
              <div className="text-[11px] leading-tight text-muted-foreground">{tx(f.k)}</div>
              <div className={cn('font-mono font-bold tabular-nums', f.tone && TONE_TEXT[f.tone])} dir="ltr">{f.v}</div>
            </div>
          ))}
        </div>
      )}
      {zones.filter((z) => z.active || !live).map((z) => <div key={z.id} className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs"><ShieldAlert className="inline w-3.5 h-3.5 text-rose-600 me-1" /><Mono className="text-xs">{z.code}</Mono> {z.name}{z.requiresPermit ? ` · ${tx('permit required')}` : ''}</div>)}
      {live && area.oeeDept && (() => {
        const d = data.oee?.departments.find((x) => x.department === area.oeeDept);
        return d ? (
          <OeeBlock title={tx('Live OEE')} sub={`${tx(d.department === 'COPPER' ? 'Copper / busbar' : d.department === 'ELECTRICAL' ? 'Electrical' : 'Mechanical')} · ${d.code} · ${tx('Target')} ${d.targetText ?? '—'}`}
            f={d} target={d.target} href={`/oee?department=${d.department}&range=today`} />
        ) : null;
      })()}
      <Row k={tx('Units')}>{units.length} {area.positions ? <span className="text-muted-foreground">/ {area.positions} {tx('positions')}</span> : null}{live && area.people ? <span className="ms-2 text-muted-foreground"><HardHat className="inline w-3.5 h-3.5" /> {area.people}</span> : null}</Row>
      {units.length > 0 && (
        <div className="space-y-1 max-h-52 overflow-y-auto pe-1">
          {units.map((u) => (
            <button key={u.id} onClick={() => onPick({ kind: 'unit', id: u.id })} className="w-full flex items-center justify-between rounded-md border px-2 py-1 hover:bg-muted/50">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: u.color }} /><Mono className="text-xs">{u.serial}</Mono></span>
              <span className="text-xs text-muted-foreground" dir="ltr">{u.slot} · {u.progress}%{u.held ? ' · ⏸' : ''}</span>
            </button>
          ))}
        </div>
      )}
      {live && area.rows.length > 0 && (
        <div className="space-y-1 max-h-44 overflow-y-auto pe-1">
          {area.rows.map((r) => {
            const body = <><Mono className="text-xs shrink-0">{r.code}</Mono><span className="truncate text-xs text-muted-foreground">{pick(r, 'text')}</span>{r.status && <StatusPill status={r.status} className="ms-auto shrink-0" />}</>;
            return r.link ? <Link key={r.code} href={r.link} className="flex items-center gap-2 rounded-md border px-2 py-1 hover:bg-muted/50">{body}</Link> : <div key={r.code} className="flex items-center gap-2 rounded-md border px-2 py-1">{body}</div>;
          })}
        </div>
      )}
      {data.machines.filter((m) => m.area === area.code).length > 0 && (
        <div className="space-y-1">
          {data.machines.filter((m) => m.area === area.code).map((m) => {
            const st = frame.machine[m.id] ?? m.status;
            return (
              <button key={m.id} onClick={() => onPick({ kind: 'machine', id: m.id })} className="w-full flex items-center justify-between text-xs hover:underline">
                <span className="inline-flex items-center gap-1.5 min-w-0"><Cog className="w-3.5 h-3.5 shrink-0" /><Mono className="text-xs">{m.code}</Mono><span className="truncate">{pick(m)}</span></span>
                <span className="font-medium shrink-0" style={{ color: MACHINE_COLOR[st] }}>{tx(humanize(st))}</span>
              </button>
            );
          })}
        </div>
      )}
      {live && data.stations.filter((s) => s.area === area.code).length > 0 && (
        <div className="space-y-1">
          {data.stations.filter((s) => s.area === area.code).map((s) => (
            <button key={s.id} onClick={() => onPick({ kind: 'station', id: s.id })} className="w-full flex items-center justify-between text-xs hover:underline">
              <span className="inline-flex items-center gap-1.5 min-w-0"><MonitorSmartphone className="w-3.5 h-3.5 shrink-0" /><Mono className="text-xs">{s.code}</Mono><span className="truncate">{pick(s)}</span></span>
              <span className="font-medium shrink-0" style={{ color: STATION_COLOR[s.state] }}>{tx(cap(s.state))}</span>
            </button>
          ))}
        </div>
      )}
      {cams.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {cams.map((c) => <button key={c.id} onClick={() => onPick({ kind: 'camera', id: c.id })} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-muted/50"><Camera className="w-3 h-3" /><span dir="ltr" className="font-mono">{c.code}</span></button>)}
        </div>
      )}
      {live && area.tools.length > 0 && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs space-y-1">
          <div className="font-semibold inline-flex items-center gap-1"><Wrench className="w-3.5 h-3.5" />{tx('Tools due for calibration')}</div>
          {area.tools.map((t) => <div key={t.assetNo}><Mono className="text-xs">{t.assetNo}</Mono> {t.name} · {fmtDate(t.due)}</div>)}
        </div>
      )}
      <Attachments entityType="Area" entityId={area.id} title={tx('Site photos and videos')} readOnly={!canEdit} accept="image/*,video/mp4,video/quicktime,application/pdf" />
      <div className="flex flex-wrap gap-2 pt-1">
        <LinkBtn href={AREA_LINK[area.type] ?? `/shop-floor?area=${area.code}`}>{tx(AREA_LINK_LABEL[area.type] ?? 'Shop floor')}</LinkBtn>
        <TextBtn onClick={onZoom} icon={Crosshair}>{tx('Zoom to area')}</TextBtn>
      </div>
    </Card>
  );
}
const AREA_LINK: Record<string, string> = { STORES: '/materials', BUSBAR: '/copper', COPPER: '/copper', PLATING: '/copper', HV_TEST: '/test', FAT: '/fat', DISPATCH: '/shipping' };
const AREA_LINK_LABEL: Record<string, string> = { STORES: 'Materials', BUSBAR: 'Copper shop', COPPER: 'Copper shop', PLATING: 'Copper shop', HV_TEST: 'Testing', FAT: 'FAT', DISPATCH: 'Shipping' };

export function StationCard({ station, areaName, live = true, onClose, onPick }: { station: TwinStation; areaName: string; live?: boolean; onClose: () => void; onPick: (p: TwinPick) => void }) {
  const { tx, pick, lang } = useTx();
  return (
    <Card title={<><Mono>{station.code}</Mono> {pick(station)}</>} onClose={onClose} icon={MonitorSmartphone}>
      <Row k={tx('State')}><span className="font-semibold" style={{ color: STATION_COLOR[station.state] }}>{tx(cap(station.state))}</span> · {areaName}{station.loadToday != null && <span className="ms-2 whitespace-nowrap text-xs text-muted-foreground">{tx('load today')} <span dir="ltr">{station.loadToday}%</span></span>}</Row>
      {station.andon && <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs"><AlertTriangle className="inline w-3.5 h-3.5 text-rose-600 me-1" />{tx('Andon call')}: {lang === 'ar' ? station.andon.reasonAr ?? station.andon.reason : station.andon.reason} · {station.andon.minutes} {tx('min')}</div>}
      {station.downtime && <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs">{tx('Down')}: {lang === 'ar' ? station.downtime.reasonAr ?? station.downtime.reason : station.downtime.reason} · {station.downtime.minutes} {tx('min')}</div>}
      {station.current.length ? station.current.map((c) => (
        <button key={c.panelId + c.opNo} onClick={() => onPick({ kind: 'unit', id: c.panelId })} className="w-full text-start rounded-md border p-2 hover:bg-muted/50 text-xs space-y-0.5">
          <div><Mono className="text-xs font-semibold">{c.serial}</Mono> · <Mono className="text-xs">{c.opNo}</Mono> {pick(c)}</div>
          <div className="text-muted-foreground">{(lang === 'ar' ? c.peopleAr : c.people).join('، ') || '—'}{c.pct != null ? ` · ${c.pct}% ${tx('of standard')}` : ''}</div>
        </button>
      )) : <div className="text-xs text-muted-foreground">{tx('Nothing in work on this station now')}</div>}
      {station.next.length > 0 && (
        <Row k={tx('Next')}>
          {station.next.map((n) => <div key={n.serial + n.opNo} className="text-xs"><Mono className="text-xs">{n.serial}</Mono> <span className="text-muted-foreground">{pick(n)}</span></div>)}
        </Row>
      )}
      {live && station.oee && <OeeBlock title={tx('Live OEE of this workstation')} sub={tx('Work centre: time in use, speed against standard, right first time')} f={station.oee} target={70} href={`/oee/resource?kind=station&id=${station.id}&range=today`} />}
      <div className="flex flex-wrap gap-2">
        <TabBtn href={`/hmi/station/${encodeURIComponent(station.code)}`} icon={MonitorSmartphone}>{tx('Station screen (HMI)')}</TabBtn>
        <TabBtn href={`/hub/station?station=${encodeURIComponent(station.code)}`} icon={TabletSmartphone} tone="sky">{tx('Station tablet')}</TabBtn>
        <LinkBtn href={`/shop-floor?area=${station.area}`}>{tx('Shop floor')}</LinkBtn>
      </div>
    </Card>
  );
}

export function MachineCard({ machine, status, areaName, live, onClose }: { machine: TwinMachine; status: string; areaName: string; live: boolean; onClose: () => void }) {
  const { tx, pick, lang } = useTx();
  return (
    <Card title={<><Mono>{machine.code}</Mono> {pick(machine)}</>} onClose={onClose} icon={Cog}>
      <Row k={tx('State')}><span className="font-semibold" style={{ color: MACHINE_COLOR[status] ?? undefined }}>{tx(humanize(status))}</span> · {areaName}{machine.make && <span className="ms-2 text-xs text-muted-foreground">{machine.make}</span>}</Row>
      {live && machine.downtime && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs">
          <div className="font-semibold">{lang === 'ar' ? machine.downtime.reasonAr ?? machine.downtime.reason : machine.downtime.reason} · {fmtAgo(machine.downtime.since)}</div>
          {machine.downtime.note && <div className="text-muted-foreground">{machine.downtime.note}</div>}
        </div>
      )}
      {live && machine.job && (
        <Row k={tx('On the machine now')}>
          <Link href={`/copper?id=${machine.job.cwoId}`} className="hover:underline"><Mono className="text-xs font-semibold">{machine.job.cwoNo}</Mono></Link> {lang === 'ar' ? machine.job.stepAr ?? machine.job.step : machine.job.step}
          <div className="text-xs text-muted-foreground">{(lang === 'ar' ? machine.job.operatorAr : machine.job.operator) ?? machine.job.operator ?? '—'}{machine.job.since ? ` · ${fmtAgo(machine.job.since)}` : ''} · {machine.job.qty} {tx('pcs')}</div>
        </Row>
      )}
      {live && machine.queue.length > 0 && (
        <Row k={tx('Waiting for this machine')}>
          {machine.queue.map((q) => <div key={q.cwoId} className="text-xs"><Link href={`/copper?id=${q.cwoId}`} className="hover:underline"><Mono className="text-xs">{q.cwoNo}</Mono></Link> <span className="text-muted-foreground">{lang === 'ar' ? q.stepAr ?? q.step : q.step}</span></div>)}
        </Row>
      )}
      {live && machine.oee && <OeeBlock title={tx('Live OEE of this machine')} sub={tx('CU-OEE · run time, ideal cycle, good pieces')} f={machine.oee} href={`/oee/resource?kind=machine&id=${machine.id}&range=today`} />}
      {machine.nextPmDue && <Row k={tx('Next PM')}>{fmtDate(machine.nextPmDue)}</Row>}
      <div className="flex flex-wrap gap-2"><LinkBtn href="/equipment" icon={Cog}>{tx('Equipment')}</LinkBtn>{machine.oee && <LinkBtn href={`/oee/resource?kind=machine&id=${machine.id}`} icon={Gauge}>OEE</LinkBtn>}</div>
    </Card>
  );
}

export function PersonCard({ person, areaName, onClose, onPick, tablet }: { person: TwinPerson; areaName: string; onClose: () => void; onPick: (p: TwinPick) => void; tablet?: TwinTeam | null }) {
  const { tx, pick } = useTx();
  const color = DEPT_COLOR[(person.department ?? '').toUpperCase()] ?? '#d9f99d';
  return (
    <Card title={pick(person)} onClose={onClose} icon={HardHat}>
      <div className="flex flex-wrap items-center gap-2 text-xs"><span className="w-3 h-3 rounded-sm border" style={{ background: color }} /><Mono className="text-xs">{person.no}</Mono><span>{person.jobTitle ? tx(person.jobTitle) : ''}</span><span className="text-muted-foreground">{person.department ? tx(humanize(person.department)) : ''}</span></div>
      <Row k={tx('State')}><span className="font-semibold">{tx(PERSON_STATE[person.state])}</span>{person.clockIn && <span className="ms-2 text-xs text-muted-foreground">{tx('clocked in')} <span dir="ltr">{fmtTime(person.clockIn)}</span></span>}</Row>
      {person.team && <Row k={tx('Team')}>{person.team}</Row>}
      {tablet && (
        <button onClick={() => onPick({ kind: 'team', id: tablet.id })} className="w-full flex items-center gap-2 rounded-md border border-sky-500/40 bg-sky-500/5 p-2 text-xs text-start hover:bg-sky-500/10">
          <TabletSmartphone className="w-4 h-4 text-sky-600 shrink-0" /><span>{tx('Carries the team tablet')} <Mono className="text-xs">{tablet.device}</Mono></span>
        </button>
      )}
      <Row k={tx('Where')}>
        {person.at.kind === 'unit' ? <button className="hover:underline" onClick={() => onPick({ kind: 'unit', id: person.at.id })}>{tx('At unit')} <Mono className="text-xs">{person.at.code}</Mono></button>
          : person.at.kind === 'machine' ? <button className="hover:underline" onClick={() => onPick({ kind: 'machine', id: person.at.id })}>{tx('At machine')} <Mono className="text-xs">{person.at.code}</Mono></button>
          : areaName}
      </Row>
      {person.task && (
        <Row k={tx('Booked on')}>
          <Mono className="text-xs">{person.task.serial}</Mono>{person.task.opNo != null && <> · <Mono className="text-xs">{person.task.opNo}</Mono></>} {pick(person.task)}
          <div className="text-xs text-muted-foreground">{person.task.minutes != null ? `${person.task.minutes} ${tx('min')}` : ''}{person.task.reason ? ` · ${pick(person.task, 'reason')}` : ''}</div>
        </Row>
      )}
      <div className="rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground flex gap-1.5"><ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Position by task: the person is shown at the unit or machine of the current booking. Nobody is tracked.')}</div>
      <div className="flex flex-wrap gap-2"><LinkBtn href="/labour">{tx('Labour tracking')}</LinkBtn></div>
    </Card>
  );
}

export function TeamCard({ team, data, areaName, onClose, onPick }: { team: TwinTeam; data: TwinState; areaName: string; onClose: () => void; onPick: (p: TwinPick) => void }) {
  const { tx, lang } = useTx();
  const crew = data.people.filter((p) => p.team === team.name);
  const carrier = team.carrier ? data.people.find((p) => p.id === team.carrier) : undefined;
  return (
    <Card title={<><Mono>{team.device}</Mono> {team.name}</>} onClose={onClose} icon={TabletSmartphone}>
      <Row k={tx('Where')}>
        {carrier ? <button className="hover:underline" onClick={() => onPick({ kind: 'person', id: carrier.id })}>{tx('With {{name}}', { name: (lang === 'ar' && carrier.nameAr) || carrier.name })}</button>
          : <span>{tx('On its charging dock')} · {areaName}</span>}
      </Row>
      <Row k={tx('Crew')}><span className="font-semibold">{team.working}</span> {tx('at work')} · {team.onShift} {tx('on shift')} · {team.members} {tx('members')}</Row>
      {team.units.length > 0 && (
        <Row k={tx('Units now')}>
          {team.units.map((s) => { const u = data.units.find((x) => x.serial === s); return u ? <button key={s} onClick={() => onPick({ kind: 'unit', id: u.id })} className="me-2 hover:underline"><Mono className="text-xs">{s}</Mono></button> : <Mono key={s} className="text-xs me-2">{s}</Mono>; })}
        </Row>
      )}
      {crew.length > 0 && (
        <div className="space-y-1">
          {crew.map((p) => (
            <button key={p.id} onClick={() => onPick({ kind: 'person', id: p.id })} className="w-full flex items-center justify-between text-xs hover:underline">
              <span>{(lang === 'ar' && p.nameAr) || p.name}</span><span className="text-muted-foreground">{p.task ? <Mono className="text-xs">{p.task.serial}</Mono> : tx(PERSON_STATE[p.state])}</span>
            </button>
          ))}
        </div>
      )}
      <div className="rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground flex gap-1.5"><TabletSmartphone className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('The team tablet goes with the team leader, else with a member at work; with nobody on shift it rests on its dock.')}</div>
      <div className="flex flex-wrap gap-2">
        <TabBtn href={`/hub/team?team=${encodeURIComponent(team.code)}`} icon={TabletSmartphone} tone="sky">{tx('Open the team tablet')}</TabBtn>
        <LinkBtn href="/shop-floor">{tx('Shop floor')}</LinkBtn>
      </div>
    </Card>
  );
}

export function CameraCard({ cam, areaName, onClose }: { cam: TwinCamera; areaName: string; onClose: () => void }) {
  const { tx } = useTx();
  return (
    <Card title={<><Mono>{cam.code}</Mono> {cam.name}</>} onClose={onClose} icon={Camera}>
      <Row k={tx('Purpose')}>{tx(humanize(cam.purpose))} · {areaName}</Row>
      <div className={cn('rounded-md border p-2 text-xs', cam.privacyOk ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-amber-500/40 bg-amber-500/5')}>
        {cam.privacyOk ? <ShieldCheck className="inline w-3.5 h-3.5 text-emerald-600 me-1" /> : <ShieldAlert className="inline w-3.5 h-3.5 text-amber-600 me-1" />}
        {cam.privacyOk ? tx('Privacy and compliance gate passed') : tx('Privacy and compliance gate not passed yet: video analytics stay off')}
      </div>
      <div className="flex flex-wrap gap-2"><LinkBtn href="/vision">{tx('Vision')}</LinkBtn><LinkBtn href="/safety" icon={ShieldAlert}>{tx('Safety')}</LinkBtn></div>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────── details: replay

export function ReplayUnitCard({ id, replay, ix, t, frame, areaName, onClose, onZoom }: { id: string; replay: TwinReplay; ix: ReplayIndex; t: number; frame: Frame; areaName: (code: string) => string; onClose: () => void; onZoom: () => void }) {
  const { tx, pick, lang } = useTx();
  const u = replay.units.find((x) => x.id === id);
  const fu = frame.units.find((x) => x.id === id);
  if (!u) return <Card title={tx('Unit')} onClose={onClose}><div className="text-xs text-muted-foreground">{tx('This unit was not in the plant on that day')}</div></Card>;
  const ops = u.ops.filter((o) => +new Date(o.from) <= t && t < +new Date(o.to));
  const crew = ix.people.filter((p) => p.work.some((w) => w.unitId === id && w.from <= t && t < w.to));
  const multi = ix.span > 1;
  return (
    <Card title={<span dir="ltr" className="font-mono">{u.serial}</span>} onClose={onClose}>
      <div className="text-xs text-muted-foreground" dir="ltr">{u.tag}{u.jobNo ? ` · ${u.jobNo}` : ''}</div>
      {fu ? <Row k={tx('Position')}>{areaName(fu.area)} · <Mono className="text-xs">{fu.slot}</Mono></Row> : <div className="text-xs text-muted-foreground">{tx('Not on the floor at this time')}</div>}
      {fu && <div><div className="flex justify-between text-xs text-muted-foreground"><span>{tx('Progress')}</span><span dir="ltr">{fu.progress}%</span></div><Bar value={fu.progress} className="mt-1" /></div>}
      {ops.length > 0 && <Row k={tx('In work at this time')}>{ops.map((o) => <div key={o.opNo} className="text-xs"><Mono className="text-xs">{o.opNo}</Mono> {pick(o)}</div>)}</Row>}
      {crew.length > 0 && <Row k={tx('Crew on it')}><span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{crew.map((p) => (lang === 'ar' && p.nameAr) || p.name).join('، ')}</span></Row>}
      {fu?.held && <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs"><PauseOctagon className="inline w-3.5 h-3.5 text-rose-600 me-1" />{u.holds.filter((h) => +new Date(h.from) <= t && t < +new Date(h.to)).map((h) => h.reason).join(' · ')}</div>}
      <Row k={multi ? tx('Where it stood that week') : tx('Where it stood that day')}>
        {u.stays.map((s) => <div key={s.from} className="text-xs"><span dir="ltr" className={dayFace()}>{fmtWhen(s.from, multi)}–{fmtWhen(s.to, multi && fmtDay(s.to) !== fmtDay(s.from))}</span> {areaName(s.area)} · <Mono className="text-xs">{s.slot.id}</Mono></div>)}
      </Row>
      <div className="flex flex-wrap gap-2 pt-1">
        <LinkBtn href={`/station/traveler/${u.id}`}>{tx('Open traveler')}</LinkBtn>
        {fu && <TextBtn onClick={onZoom} icon={Crosshair}>{tx('Zoom to unit')}</TextBtn>}
      </div>
    </Card>
  );
}

export function ReplayPersonCard({ id, replay, t, onClose }: { id: string; replay: TwinReplay; t: number; onClose: () => void }) {
  const { tx, pick } = useTx();
  const p = replay.people.find((x) => x.id === id);
  if (!p) return <Card title={tx('Person')} onClose={onClose}><div className="text-xs text-muted-foreground">{tx('Not on shift on that day')}</div></Card>;
  const seg = p.work.find((w) => +new Date(w.from) <= t && t < +new Date(w.to));
  const multi = (replay.span ?? 1) > 1;
  const present = p.present ?? (p.in ? [{ from: p.in, to: p.out ?? replay.to }] : []);
  return (
    <Card title={pick(p)} onClose={onClose} icon={HardHat}>
      <div className="text-xs"><Mono className="text-xs">{p.no}</Mono> <span className="text-muted-foreground">{p.department ? tx(humanize(p.department)) : ''}</span></div>
      {multi
        ? <Row k={tx('On the floor')}><div className="space-y-0.5">{present.map((x) => <div key={x.from} dir="ltr" className={cn(dayFace(), 'text-xs')}>{fmtDay(x.from)} {fmtTime(x.from)} – {fmtTime(x.to)}</div>)}{!present.length && <span className="text-xs text-muted-foreground">—</span>}</div></Row>
        : <Row k={tx('Shift')}><span dir="ltr" className="font-mono text-xs">{p.in ? fmtTime(p.in) : '—'} – {p.out ? fmtTime(p.out) : '…'}</span></Row>}
      <Row k={tx('At this time')}>{seg ? <><Mono className="text-xs">{seg.subject}</Mono> {pick(seg, 'label')}</> : <span className="text-muted-foreground">{tx('No booking')}</span>}</Row>
      <Row k={multi ? tx('Bookings that week') : tx('Bookings that day')}>
        <div className="max-h-48 overflow-y-auto space-y-0.5 pe-1">
          {p.work.map((w) => <div key={w.from + w.subject} className={cn('text-xs', w === seg && 'font-semibold')}><span dir="ltr" className={dayFace()}>{fmtWhen(w.from, multi)}–{fmtTime(w.to)}</span> <Mono className="text-xs">{w.subject}</Mono> <span className="text-muted-foreground">{pick(w, 'label')}</span></div>)}
        </div>
      </Row>
      <div className="rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground flex gap-1.5"><ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Position by task: the person is shown at the unit or machine of the current booking. Nobody is tracked.')}</div>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────── alerts

const ALERT_ICON: Record<AlertKind, React.ElementType> = {
  hold: PauseOctagon, 'lot-hold': PackageX, andon: Siren, 'machine-down': Cog, blocked: Ban, shortage: PackageX, safety: ShieldAlert, permit: ShieldCheck,
  ncr: FileWarning, late: Clock, finding: ClipboardX, calibration: Wrench, maintenance: Hourglass,
};

export function alertText(a: TwinAlert, tx: Tx, lang: 'en' | 'ar'): string {
  if (a.kind === 'late') return tx('{{n}} day(s) late', { n: Number(a.text) || 0 });
  if (a.kind === 'finding') return tx('{{n}} FAT finding(s)', { n: Number(a.text) || 0 });
  if (a.kind === 'maintenance') return a.since ? `${tx('Next PM')} ${fmtDate(a.since)}` : '';
  if (a.kind === 'safety' && a.text) { const [type, ...rest] = a.text.split(': '); return [tx(humanize(type)), rest.join(': ')].filter(Boolean).join(': '); }
  return (lang === 'ar' && a.textAr) || a.text || '';
}

export function AlertsList({ alerts, onLocate, compact = false }: { alerts: TwinAlert[]; onLocate: (a: TwinAlert) => void; compact?: boolean }) {
  const { tx, lang } = useTx();
  if (!alerts.length) return <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground"><ShieldCheck className="mx-auto mb-1 w-5 h-5 text-emerald-600" />{tx('Nothing on the floor needs attention')}</div>;
  return (
    <div className="space-y-1.5">
      {alerts.map((a) => {
        const Icon = ALERT_ICON[a.kind] ?? CircleAlert;
        return (
          <div key={a.id} className="flex items-stretch rounded-md border overflow-hidden bg-card">
            <span className="w-1 shrink-0" style={{ background: SEVERITY_COLOR[a.severity] }} />
            <button onClick={() => onLocate(a)} className="flex-1 min-w-0 text-start px-2 py-1.5 hover:bg-muted/50" title={tx('Show on the plant')}>
              <div className="flex items-center gap-1.5 text-xs">
                <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: SEVERITY_COLOR[a.severity] }} />
                <span className="font-semibold">{tx(ALERT_LABEL[a.kind])}</span>
                <span dir="ltr" className="font-mono truncate">{a.subject}</span>
                {a.since && a.kind !== 'maintenance' && a.kind !== 'late' && <span className="ms-auto shrink-0 text-[11px] text-muted-foreground">{fmtAgo(a.since)}</span>}
              </div>
              {!compact && <div className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{alertText(a, tx, lang)}</div>}
            </button>
            {a.link && !compact && <Link href={a.link} title={tx('Open')} className="grid place-items-center px-2 border-s text-muted-foreground hover:bg-muted/50 hover:text-foreground"><ExternalLink className="w-3.5 h-3.5" /></Link>}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── legend

const STATUS_LEGEND: Array<[string, string]> = [
  ['RELEASED', 'Released / kitted'], ['IN_ASSEMBLY', 'In assembly'], ['INSPECTED', 'Inspected'], ['IN_TEST', 'In test'], ['TESTED', 'Tested'], ['FAT_PASSED', 'FAT passed'], ['RELEASED_FOR_DISPATCH', 'Released for dispatch'],
];

export function Legend({ mode, jobs, replay, areaMode = 'type', dark = false, forecast = false }: { mode: ColorMode; jobs: string[]; replay: boolean; areaMode?: AreaMode; dark?: boolean; forecast?: boolean }) {
  const { tx } = useTx();
  const dot = (c: string, l: string, round = false) => <span key={l} className="inline-flex items-center gap-1"><span className={cn('w-2.5 h-2.5', round ? 'rounded-full' : 'rounded-sm')} style={{ background: c }} />{l}</span>;
  return (
    <div className="pointer-events-none flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-background/85 px-3 py-2 text-[11px] shadow backdrop-blur-sm">
      {mode === 'status' && !replay && STATUS_LEGEND.map(([k, l]) => dot(UNIT_COLOR[k], tx(l)))}
      {mode === 'status' && replay && [dot('#10b981', tx('In work')), dot('#64748b', tx('Waiting')), ...(forecast ? [dot(PLANNED_COLOR, tx('Not released yet'))] : [])]}
      {mode === 'job' && jobs.slice(0, 12).map((j) => dot(jobColor(j, jobs), j))}
      {mode === 'progress' && (
        <span className="inline-flex items-center gap-1.5">{tx('Progress')} <span dir="ltr" className="inline-flex items-center gap-1">0%<span className="h-2.5 w-24 rounded-sm" style={{ background: `linear-gradient(90deg, ${progressColor(0)}, ${progressColor(50)}, ${progressColor(100)})` }} />100%</span></span>
      )}
      {mode === 'due' && DUE_LEGEND.map(([c, l]) => dot(c, tx(l)))}
      <span className="inline-flex items-center gap-1 font-semibold text-rose-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: HOLD_COLOR }} />{tx('On hold')}</span>
      {areaMode !== 'type' && (
        <div className="basis-full flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-1.5 mt-0.5">
          <span className="font-semibold">{areaMode === 'load' ? tx('Floor: load of the area') : areaMode === 'oee' ? tx('Floor: live OEE') : tx('Floor: work held up')}</span>
          <span dir="ltr" className="inline-flex items-center">
            <span className="inline-flex flex-col items-center"><span className="h-2.5 w-7 border border-foreground/30" style={{ background: dark ? HEAT_FLOOR.dark : HEAT_FLOOR.light }} /><span className="text-[10px] leading-tight">{areaMode === 'oee' ? '—' : '0'}</span></span>
            {HEAT_RAMP[areaMode][dark ? 'dark' : 'light'].map((c, i) => (
              <span key={c} className="inline-flex flex-col items-center"><span className="h-2.5 w-12 border-y border-e border-foreground/30" style={{ background: c }} /><span className="text-[10px] leading-tight">{HEAT_LABELS[areaMode][i]}</span></span>
            ))}
          </span>
          <span className="text-muted-foreground">{areaMode === 'load' ? tx('units against unit positions, or machines running') : areaMode === 'oee' ? tx('Availability × Performance × Quality of the department that works in the bay; target 70%') : tx('units late, on hold or blocked, or machines down')}</span>
        </div>
      )}
    </div>
  );
}

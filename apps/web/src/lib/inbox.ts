'use client';

/**
 * The role inbox and the Job journey (GET /me/inbox, GET /jobs, GET /jobs/:jobNo).
 * The API sends each sentence with its blanks (`i18n`), so the screen reads it
 * in its own language through sayIn().
 */
import type { ElementType } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2, ClipboardCheck, ClipboardList, Factory, FileCheck2, FlaskConical, HardHat, Package, PackageCheck, PenLine,
  ShieldAlert, ShieldCheck, Tag, Truck, Wrench,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { type SaidKey, type Tone } from '@/lib/swg';

export type InboxArea = 'preparation' | 'production' | 'quality' | 'test' | 'shipping' | 'safety';

export interface InboxItem {
  kind: string;
  area: InboxArea;
  id: string;
  ref: string;
  title: string;
  i18n: SaidKey;
  jobNo: string | null;
  link: string;
  since: string;
  due: string | null;
  ageHours: number;
  overdue: boolean;
  urgent: boolean;
  mine: boolean;
  waitsOn: string;
}

export interface Inbox {
  generatedAt: string;
  note: string | null;
  counts: { total: number; mine: number; urgent: number; overdue: number; byKind: Record<string, number>; byArea: Record<string, number> };
  kinds: Record<string, { area: InboxArea; label: string; waitsOn: string }>;
  items: InboxItem[];
}

/** The order the areas are shown in, as work flows through the plant. */
export const AREAS: Array<{ key: InboxArea; label: string; icon: ElementType }> = [
  { key: 'preparation', label: 'Preparation', icon: ClipboardList },
  { key: 'production', label: 'Production', icon: Factory },
  { key: 'quality', label: 'Quality', icon: ShieldCheck },
  { key: 'test', label: 'Test and FAT', icon: FlaskConical },
  { key: 'shipping', label: 'Data book and shipping', icon: Truck },
  { key: 'safety', label: 'Safety', icon: HardHat },
];

export const KIND_ICON: Record<string, ElementType> = {
  'prif-schedule': ClipboardList, 'package-correction': PenLine, 'package-review': ClipboardCheck, 'material-confirm': Package, 'shortage-plan': ShieldAlert,
  'readiness-approval': CheckCircle2, 'release-blocked': ShieldAlert, task: Wrench, 'stage-approval': ClipboardCheck, 'hold-point': ShieldCheck, rework: Wrench,
  'customer-tag': Tag, 'ncr-disposition': ShieldAlert, 'ncr-close': ShieldCheck, 'iqi-start': ClipboardCheck, 'iqi-approval': FileCheck2, 'capa-action': PenLine,
  'test-ready': FlaskConical, 'fat-schedule': FlaskConical, 'fat-run': FlaskConical, 'fat-finding': Wrench, 'fat-verify': ShieldCheck,
  'databook-release': FileCheck2, 'shipping-prep': PackageCheck, dispatch: Truck, archive: FileCheck2, 'permit-approval': HardHat,
};

export const itemTone = (i: Pick<InboxItem, 'urgent' | 'overdue' | 'mine'>): Tone => (i.overdue ? 'bad' : i.urgent ? 'warn' : i.mine ? 'progress' : 'neutral');

/** The caller's inbox, shared by the header and the page; refreshed every minute. */
export function useInbox(enabled = true) {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ['inbox', user?.id],
    queryFn: () => api.get<Inbox>('/me/inbox'),
    enabled: enabled && !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

// ─────────────────────────────────────────────────────────── journey

export type PhaseState = 'done' | 'current' | 'todo' | 'blocked';

export interface Gate {
  key: string;
  label: string;
  i18n: SaidKey;
  waitsOn: string;
  people: string[];
  /** the same people by their Arabic name, where the record has one */
  peopleAr?: string[];
  since: string | null;
  link: string | null;
  blocked: boolean;
}

export interface Forecast { finish: string; safe: string; due: string | null; late: boolean; atRisk: boolean; slackDays: number | null }

export interface JourneyStage { code: string; name: string; nameAr: string | null; color: string | null; phase: string; ops: number; done: number; state: 'done' | 'approval' | 'blocked' | 'working' | 'ready' | 'waiting'; finishedAt: string | null }

export interface JourneyUnit {
  id: string; serialNo: string; tag: string; status: string; shipPrepStatus: string; archivedAt: string | null; phase: string; progress: number;
  currentStage: { code: string; name: string; nameAr: string | null } | null;
  stages: JourneyStage[];
  dossier: { status: string; completeness: number } | null;
  holds: Array<{ holdNo: string; type: string; reason: string; createdAt: string }>;
  ncrs: Array<{ id: string; ncrNo: string; status: string; severity: string; disposition: string | null }>;
  forecast: Forecast | null;
  gate: Gate;
}

export interface JourneyOrder {
  id: string; orderNo: string; itemNo: string | null; tag: string; description: string | null; family: { code: string; name: string; nameAr: string | null };
  quantity: number; status: string; prepStatus: string; priority: number; orderType: string;
  plannedStart: string | null; plannedEnd: string | null; fatDate: string | null; releasedAt: string | null; completedAt: string | null;
  packageApprovedAt: string | null; packageApprovedBy: { name: string; nameAr: string | null } | null;
  progress: number; forecast: Forecast | null; late: boolean;
  gate: Gate;
  phases: Array<{ key: string; label: string; state: PhaseState; units: number }>;
  holds: Array<{ holdNo: string; type: string; reason: string; since: string; by: { name: string; nameAr: string | null } | null }>;
  requests: Array<{ mrNo: string; warehouse: string; status: string }>;
  shortages: Array<{ itemNo: string; status: string; eta: string | null; owner: { name: string; nameAr: string | null } | null }>;
  copper: Array<{ cwoNo: string; status: string; dueDate: string | null }>;
  fat: Array<{ id: string; fatNo: string; round: number; status: string; scheduledAt: string; openFindings: number }>;
  units: JourneyUnit[];
}

export interface Journey {
  jobNo: string;
  title: string | null;
  project: { code: string; name: string; nameAr: string | null } | null;
  customer: { name: string; nameAr: string | null } | null;
  prif: { id: string; prifNo: string; title: string; status: string; priority: number; scheduledAt: string | null; requiredDate: string | null; edcSteelParts: string | null; etaPurchased: string | null; masterPlanner: { name: string; nameAr: string | null } | null; createdAt: string } | null;
  summary: {
    orders: number; units: number; unitsDone: number; progress: number; plannedFinish: string | null; forecastFinish: string | null; safeFinish: string | null;
    late: boolean; atRisk: boolean; waitingOn: Array<{ waitsOn: string; count: number }>; blocked: number;
  };
  forecast: { available: boolean; generatedAt: string | null };
  phases: Array<{ key: string; label: string }>;
  orders: JourneyOrder[];
}

export interface JobRow {
  jobNo: string; title: string | null; prifNo: string | null; project: { code: string; name: string; nameAr: string | null }; orders: number; priority: number;
  units: number; shipped: number; released: number; onHold: boolean; plannedEnd: string | null; late: boolean; done: boolean; createdAt: string;
}

export const jobHref = (jobNo: string) => `/jobs/${encodeURIComponent(jobNo)}`;

/** The people a gate names, in the language of the screen. */
export const gatePeople = (gate: Pick<Gate, 'people' | 'peopleAr'>, lang: string): string[] => (lang === 'ar' && gate.peopleAr?.length ? gate.peopleAr : gate.people);

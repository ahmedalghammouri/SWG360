'use client';
import i18n from '@/lib/i18n';

import { useQuery } from '@tanstack/react-query';

import { api } from '@/services/api.client';
import type { RegDomain, RegField } from '@/lib/registry';

/** A model as the data API describes it: registry entry plus access and display hints. */
export interface MetaModel {
  name: string;
  table: string;
  slug: string;
  domain: string;
  doc: string | null;
  permission: string;
  readOnly: boolean;
  display: string;
  secondary: string | null;
  tenant: boolean;
  soft: boolean;
  fields: RegField[];
  back: Array<{ name: string; model: string; one: boolean }>;
}
export interface Meta { domains: RegDomain[]; enums: Record<string, string[]>; models: MetaModel[] }

export function useMeta() {
  return useQuery({ queryKey: ['data-meta'], queryFn: () => api.get<Meta>('/data/meta'), staleTime: Infinity });
}

/** System columns every table carries; forms and default tables leave them out. */
export const SYSTEM_FIELDS = new Set(['id', 'factoryId', 'createdAt', 'updatedAt', 'deletedAt', 'createdById']);

/** The readable label of a referenced row as the data API includes it ({ id, <display>, <secondary> }). */
export function refLabel(meta: Meta | undefined, f: RegField, row: Record<string, unknown>): string | null {
  const rel = f.relField ? (row[f.relField] as Record<string, unknown> | null | undefined) : null;
  if (!rel) return null;
  const target = meta?.models.find((m) => m.name === f.ref);
  // A record named by its name (a person) reads in Arabic when it has an Arabic name.
  if (target?.display === 'name' && (i18n.language || '').startsWith('ar') && rel.nameAr) return String(rel.nameAr);
  const v = target ? rel[target.display] : Object.values(rel).find((x, i) => i > 0 && typeof x === 'string');
  return v == null ? String(rel.id ?? '') : String(v);
}

export function refHint(meta: Meta | undefined, f: RegField, row: Record<string, unknown>): string | null {
  const rel = f.relField ? (row[f.relField] as Record<string, unknown> | null | undefined) : null;
  const target = meta?.models.find((m) => m.name === f.ref);
  if (!rel || !target?.secondary) return null;
  const ar = target.secondary === 'name' && (i18n.language || '').startsWith('ar') ? rel.nameAr : null;
  const v = ar ?? rel[target.secondary];
  return v == null ? null : String(v);
}

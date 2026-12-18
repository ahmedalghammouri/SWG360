/**
 * The data model, as generated from tools/datamodel/model.py (the same file the
 * API reads). Screens use it to label fields, pick enum values and draw the ERD.
 */
import raw from './registry.generated.json';

export interface RegField {
  name: string;
  kind: 'scalar' | 'enum' | 'ref' | 'json';
  type: string;
  ref: string | null;
  relField: string | null;
  optional: boolean;
  list: boolean;
  unique: boolean;
  default: string | null;
  doc: string | null;
}
export interface RegModel {
  name: string;
  delegate: string;
  table: string;
  domain: string;
  doc: string | null;
  soft: boolean;
  ts: boolean;
  created: boolean;
  tenant: boolean;
  label: string | null;
  fields: RegField[];
  uniques: string[][];
  back: Array<{ name: string; model: string; one: boolean }>;
}
export interface RegDomain { key: string; title: string; titleAr: string; desc: string }

const R = raw as unknown as { domains: RegDomain[]; enums: Record<string, string[]>; models: Record<string, RegModel> };

export const DOMAINS = R.domains;
export const ENUMS = R.enums;
export const MODELS = Object.values(R.models);

export const slugOf = (m: RegModel) => m.table.replace(/_/g, '-');
export const modelByName = (name: string) => R.models[name];
export const modelBySlug = (slug: string) => MODELS.find((m) => slugOf(m) === slug || m.name.toLowerCase() === slug.toLowerCase());
export const modelsOf = (domain: string) => MODELS.filter((m) => m.domain === domain);

/** "productionOrderId" → "Production order"; "qrCode" → "QR code". */
export function fieldLabel(name: string): string {
  // "nameAr" → "Name in Arabic"
  if (/^[a-z][A-Za-z]*[a-z]Ar$/.test(name)) return `${fieldLabel(name.slice(0, -2))} in Arabic`;
  const base = name.replace(/Id$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  const s = base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
  return s.replace(/\b(qr|ncr|fat|itp|ecn|bom|afc|iqc|ppe|loto|ptw|ip|ka|kv|oem|erp|uom|sld|ga|pdpl|capa|rtv|api|url|id)\b/gi, (w) => w.toUpperCase());
}

/** "ProductionOrder" → "Production order" */
export const modelLabel = (name: string) => fieldLabel(name.charAt(0).toLowerCase() + name.slice(1));

/** Domain → permission resource, as the API maps it (src/modules/data/registry.ts). */
export function domainPermission(domain: string, model?: string) {
  if (domain === 'platform') return ['Enterprise', 'Factory', 'Area', 'Station'].includes(model ?? '') ? 'plant' : 'admin';
  if (domain === 'records') return 'trace';
  if (domain === 'ai') return 'vision';
  return domain;
}

import { createHash } from 'crypto';

/**
 * Master data the MES takes from the ERP (and HR) in one neutral shape,
 * whichever ERP sends it: by API, by a polling adapter or by an Excel file.
 * One description per kind drives the check of a record, the Excel template
 * and its column help, so the three channels can never disagree.
 */
export const MASTER_KINDS = ['item-classes', 'items', 'customers', 'projects', 'stock', 'skills', 'employees'] as const;
export type MasterKind = (typeof MASTER_KINDS)[number];
export type MasterRecord = Record<string, unknown>;

export type FieldType = 'text' | 'number' | 'int' | 'bool' | 'date' | 'enum' | 'skills';

export interface FieldSpec {
  key: string;
  type: FieldType;
  required?: boolean;
  values?: readonly string[];
  /** What goes in the column, for the Excel template. */
  help: string;
  helpAr: string;
}

export interface KindSpec {
  kind: MasterKind;
  label: string;
  labelAr: string;
  /** Permission to send this kind. */
  permission: string;
  /** Field that names a record; also its unique key in the MES. */
  key: string;
  /** Second key field (stock: item and location). */
  key2?: string;
  fields: FieldSpec[];
}

const TRACKING = ['NONE', 'LOT', 'SERIAL'] as const;
const CRITICALITY = ['CRITICAL', 'MAJOR', 'MINOR'] as const;
const PROJECT_STATUS = ['TENDER', 'ACTIVE', 'ON_HOLD', 'CLOSED', 'CANCELLED'] as const;
const EMPLOYMENT = ['PERMANENT', 'CONTRACT', 'AGENCY', 'TRAINEE'] as const;
const WAREHOUSE = ['STEEL', 'MATERIAL', 'COPPER'] as const;

const erpId: FieldSpec = { key: 'erpId', type: 'text', help: 'Id of the record in the ERP (kept for the reply)', helpAr: 'رقم السجل في نظام ERP' };
const active: FieldSpec = { key: 'isActive', type: 'bool', help: 'yes / no (default yes)', helpAr: 'نعم / لا (الافتراضي نعم)' };

export const KINDS: Record<MasterKind, KindSpec> = {
  'item-classes': {
    kind: 'item-classes', label: 'Item classes', labelAr: 'فئات الأصناف', permission: 'master:write', key: 'code',
    fields: [
      { key: 'code', type: 'text', required: true, help: 'Class code, e.g. BREAKER', helpAr: 'رمز الفئة مثل BREAKER' },
      { key: 'name', type: 'text', required: true, help: 'Name', helpAr: 'الاسم' },
      { key: 'nameAr', type: 'text', help: 'Arabic name', helpAr: 'الاسم بالعربية' },
      { key: 'tracking', type: 'enum', values: TRACKING, help: 'NONE, LOT or SERIAL', helpAr: 'NONE أو LOT أو SERIAL' },
      { key: 'criticality', type: 'enum', values: CRITICALITY, help: 'CRITICAL, MAJOR or MINOR', helpAr: 'CRITICAL أو MAJOR أو MINOR' },
      { key: 'iqcRequired', type: 'bool', help: 'Incoming inspection needed: yes / no', helpAr: 'يحتاج فحص استلام: نعم / لا' },
      { key: 'scanToVerify', type: 'bool', help: 'Must be scanned before install: yes / no', helpAr: 'يجب مسحه قبل التركيب: نعم / لا' },
    ],
  },
  items: {
    kind: 'items', label: 'Items', labelAr: 'الأصناف', permission: 'master:write', key: 'itemNo',
    fields: [
      { key: 'itemNo', type: 'text', required: true, help: 'Item number as in the ERP', helpAr: 'رقم الصنف كما في ERP' },
      { key: 'description', type: 'text', required: true, help: 'Description', helpAr: 'الوصف' },
      { key: 'descriptionAr', type: 'text', help: 'Arabic description', helpAr: 'الوصف بالعربية' },
      { key: 'uom', type: 'text', required: true, help: 'Unit of measure code, e.g. EA, M, KG', helpAr: 'رمز وحدة القياس مثل EA أو M أو KG' },
      { key: 'itemClass', type: 'text', help: 'Item class code', helpAr: 'رمز فئة الصنف' },
      { key: 'manufacturer', type: 'text', help: 'Manufacturer code', helpAr: 'رمز الشركة المصنعة' },
      { key: 'mpn', type: 'text', help: 'Manufacturer part number', helpAr: 'رقم القطعة لدى المصنع' },
      { key: 'tracking', type: 'enum', values: TRACKING, help: 'NONE, LOT or SERIAL', helpAr: 'NONE أو LOT أو SERIAL' },
      { key: 'criticality', type: 'enum', values: CRITICALITY, help: 'CRITICAL, MAJOR or MINOR', helpAr: 'CRITICAL أو MAJOR أو MINOR' },
      { key: 'ratingA', type: 'number', help: 'Rated current (A)', helpAr: 'التيار المقنن (أمبير)' },
      { key: 'ratingV', type: 'number', help: 'Rated voltage (V)', helpAr: 'الجهد المقنن (فولت)' },
      erpId, active,
    ],
  },
  customers: {
    kind: 'customers', label: 'Customers', labelAr: 'العملاء', permission: 'master:write', key: 'code',
    fields: [
      { key: 'code', type: 'text', required: true, help: 'Customer number', helpAr: 'رقم العميل' },
      { key: 'name', type: 'text', required: true, help: 'Name', helpAr: 'الاسم' },
      { key: 'nameAr', type: 'text', help: 'Arabic name', helpAr: 'الاسم بالعربية' },
      { key: 'country', type: 'text', help: 'Country code, e.g. SA', helpAr: 'رمز الدولة مثل SA' },
      erpId,
    ],
  },
  projects: {
    kind: 'projects', label: 'Projects', labelAr: 'المشاريع', permission: 'master:write', key: 'code',
    fields: [
      { key: 'code', type: 'text', required: true, help: 'Project number', helpAr: 'رقم المشروع' },
      { key: 'name', type: 'text', required: true, help: 'Name', helpAr: 'الاسم' },
      { key: 'nameAr', type: 'text', help: 'Arabic name', helpAr: 'الاسم بالعربية' },
      { key: 'customer', type: 'text', required: true, help: 'Customer number (a customer the MES knows)', helpAr: 'رقم العميل (عميل معروف في النظام)' },
      { key: 'endUser', type: 'text', help: 'End user', helpAr: 'المستخدم النهائي' },
      { key: 'consultant', type: 'text', help: 'Consultant', helpAr: 'الاستشاري' },
      { key: 'siteLocation', type: 'text', help: 'Site', helpAr: 'الموقع' },
      { key: 'status', type: 'enum', values: PROJECT_STATUS, help: 'TENDER, ACTIVE, ON_HOLD, CLOSED or CANCELLED', helpAr: 'TENDER أو ACTIVE أو ON_HOLD أو CLOSED أو CANCELLED' },
      erpId,
    ],
  },
  stock: {
    kind: 'stock', label: 'Stock on hand', labelAr: 'المخزون المتاح', permission: 'materials:write', key: 'itemNo', key2: 'location',
    fields: [
      { key: 'itemNo', type: 'text', required: true, help: 'Item number', helpAr: 'رقم الصنف' },
      { key: 'location', type: 'text', required: true, help: 'ERP stock location (subinventory, locator or bin)', helpAr: 'موقع المخزون في ERP (مخزن فرعي أو رف)' },
      { key: 'quantity', type: 'number', required: true, help: 'On-hand quantity', helpAr: 'الكمية المتاحة' },
      { key: 'warehouse', type: 'enum', values: WAREHOUSE, help: 'STEEL, MATERIAL or COPPER', helpAr: 'STEEL أو MATERIAL أو COPPER' },
    ],
  },
  skills: {
    kind: 'skills', label: 'Skills', labelAr: 'المهارات', permission: 'workforce:write', key: 'code',
    fields: [
      { key: 'code', type: 'text', required: true, help: 'Skill code, e.g. LV_WIRING', helpAr: 'رمز المهارة مثل LV_WIRING' },
      { key: 'name', type: 'text', required: true, help: 'Name', helpAr: 'الاسم' },
      { key: 'nameAr', type: 'text', help: 'Arabic name', helpAr: 'الاسم بالعربية' },
      { key: 'maxLevel', type: 'int', help: 'Highest level (default 4)', helpAr: 'أعلى مستوى (الافتراضي 4)' },
      { key: 'requiresCertificate', type: 'bool', help: 'Needs a certificate: yes / no', helpAr: 'تحتاج شهادة: نعم / لا' },
      { key: 'validityMonths', type: 'int', help: 'Months a certificate stays valid', helpAr: 'مدة صلاحية الشهادة بالأشهر' },
    ],
  },
  employees: {
    kind: 'employees', label: 'Employees and skills', labelAr: 'الموظفون ومهاراتهم', permission: 'workforce:write', key: 'employeeNo',
    fields: [
      { key: 'employeeNo', type: 'text', required: true, help: 'Employee number in HR', helpAr: 'الرقم الوظيفي في نظام الموارد البشرية' },
      { key: 'name', type: 'text', required: true, help: 'Name', helpAr: 'الاسم' },
      { key: 'nameAr', type: 'text', help: 'Arabic name', helpAr: 'الاسم بالعربية' },
      { key: 'badgeNo', type: 'text', help: 'Badge number', helpAr: 'رقم البطاقة' },
      { key: 'jobTitle', type: 'text', help: 'Job title', helpAr: 'المسمى الوظيفي' },
      { key: 'department', type: 'text', help: 'Department', helpAr: 'القسم' },
      { key: 'employmentType', type: 'enum', values: EMPLOYMENT, help: 'PERMANENT, CONTRACT, AGENCY or TRAINEE', helpAr: 'PERMANENT أو CONTRACT أو AGENCY أو TRAINEE' },
      { key: 'costCenter', type: 'text', help: 'Cost centre code', helpAr: 'رمز مركز التكلفة' },
      { key: 'supervisor', type: 'text', help: 'Employee number of the supervisor', helpAr: 'الرقم الوظيفي للمشرف' },
      { key: 'hiredAt', type: 'date', help: 'Hire date', helpAr: 'تاريخ التعيين' },
      { key: 'skills', type: 'skills', help: 'All skills held, e.g. LV_WIRING:3, BUSBAR_TORQUE:2 (leave empty to keep the current ones)', helpAr: 'كل المهارات مثل LV_WIRING:3, BUSBAR_TORQUE:2 (اتركه فارغاً لإبقاء الحالية)' },
      active,
    ],
  },
};

export const isMasterKind = (k: string): k is MasterKind => (MASTER_KINDS as readonly string[]).includes(k);

export interface Problem {
  /** 1-based record number in the message, or the Excel row. */
  record: number;
  field: string | null;
  code: 'REQUIRED' | 'NOT_A_NUMBER' | 'NOT_A_WHOLE_NUMBER' | 'NOT_A_DATE' | 'NOT_YES_NO' | 'NOT_ALLOWED' | 'BAD_SKILLS' | 'DUPLICATE' | 'UNKNOWN' | 'NEGATIVE' | 'NOT_AN_OBJECT' | 'LEVEL_TOO_HIGH';
  value?: string;
}

export interface SkillHeld { skill: string; level: number; certifiedAt?: Date; validUntil?: Date; certificateRef?: string }

const TRUE_WORDS = new Set(['true', 'yes', 'y', '1', 'x', 'نعم']);
const FALSE_WORDS = new Set(['false', 'no', 'n', '0', 'لا']);

const empty = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '');
const text = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();

/** One cell or JSON value to its field type; a string is a reason it is not valid. */
export function coerce(f: FieldSpec, v: unknown): { value: unknown } | { code: Problem['code'] } {
  switch (f.type) {
    case 'text':
      return { value: text(v) };
    case 'number':
    case 'int': {
      const n = typeof v === 'number' ? v : Number(text(v).replace(/,/g, ''));
      if (!Number.isFinite(n)) return { code: 'NOT_A_NUMBER' };
      if (f.type === 'int' && !Number.isInteger(n)) return { code: 'NOT_A_WHOLE_NUMBER' };
      return { value: n };
    }
    case 'bool': {
      if (typeof v === 'boolean') return { value: v };
      const w = text(v).toLowerCase();
      if (TRUE_WORDS.has(w)) return { value: true };
      if (FALSE_WORDS.has(w)) return { value: false };
      return { code: 'NOT_YES_NO' };
    }
    case 'date': {
      const d = v instanceof Date ? v : new Date(text(v));
      return Number.isNaN(d.getTime()) ? { code: 'NOT_A_DATE' } : { value: d };
    }
    case 'enum': {
      const w = text(v).toUpperCase().replace(/[\s-]+/g, '_');
      return f.values!.includes(w) ? { value: w } : { code: 'NOT_ALLOWED' };
    }
    case 'skills':
      return skillsOf(v);
  }
}

/** "LV_WIRING:3, BUSBAR_TORQUE:2" or [{ skill, level, ... }] to the skills an employee holds. */
function skillsOf(v: unknown): { value: SkillHeld[] } | { code: Problem['code'] } {
  const list: SkillHeld[] = [];
  if (Array.isArray(v)) {
    for (const s of v) {
      const o = (typeof s === 'string' ? parsePair(s) : s) as Record<string, unknown> | null;
      const skill = o && (o.skill ?? o.code);
      const level = o ? Number(o.level ?? 1) : NaN;
      if (!o || empty(skill) || !Number.isInteger(level) || level < 1) return { code: 'BAD_SKILLS' };
      list.push({
        skill: text(skill), level,
        certifiedAt: o.certifiedAt ? new Date(String(o.certifiedAt)) : undefined, validUntil: o.validUntil ? new Date(String(o.validUntil)) : undefined,
        certificateRef: o.certificateRef ? String(o.certificateRef) : undefined,
      });
    }
  } else {
    for (const part of text(v).split(/[,;\n،؛]+/).map((s) => s.trim()).filter(Boolean)) {
      const o = parsePair(part);
      if (!o) return { code: 'BAD_SKILLS' };
      list.push(o);
    }
  }
  if (list.some((s) => (s.certifiedAt && Number.isNaN(s.certifiedAt.getTime())) || (s.validUntil && Number.isNaN(s.validUntil.getTime())))) return { code: 'BAD_SKILLS' };
  if (new Set(list.map((s) => s.skill)).size !== list.length) return { code: 'BAD_SKILLS' };
  return { value: list };
}

function parsePair(s: string): SkillHeld | null {
  const m = /^\s*([A-Za-z0-9_.\-]+)\s*(?:[:=]\s*(\d+))?\s*$/.exec(s);
  if (!m) return null;
  const level = m[2] ? Number(m[2]) : 1;
  return level >= 1 ? { skill: m[1], level } : null;
}

/**
 * Checks the records of one message against the kind's description. Returns
 * the clean records (typed values, unknown fields dropped) and every problem,
 * numbered by record (`at`: the first number, or the Excel row of each).
 * Nothing here touches the database.
 */
export function normalise(kind: MasterKind, raw: unknown[], at: number | number[] = 1): { records: MasterRecord[]; numbers: number[]; problems: Problem[]; ignored: string[] } {
  const spec = KINDS[kind];
  const known = new Set(spec.fields.map((f) => f.key));
  const ignored = new Set<string>();
  const problems: Problem[] = [];
  const records: MasterRecord[] = [];
  const numbers: number[] = [];
  const seen = new Map<string, number>();
  raw.forEach((r, i) => {
    const n = Array.isArray(at) ? at[i] ?? i + 1 : at + i;
    if (!r || typeof r !== 'object' || Array.isArray(r)) { problems.push({ record: n, field: null, code: 'NOT_AN_OBJECT' }); return; }
    const src = r as Record<string, unknown>;
    for (const k of Object.keys(src)) if (!known.has(k)) ignored.add(k);
    const out: MasterRecord = {};
    let ok = true;
    for (const f of spec.fields) {
      const v = src[f.key];
      if (empty(v)) {
        if (f.required) { problems.push({ record: n, field: f.key, code: 'REQUIRED' }); ok = false; }
        continue;
      }
      const c = coerce(f, v);
      if ('code' in c) { problems.push({ record: n, field: f.key, code: c.code, value: text(v).slice(0, 80) }); ok = false; continue; }
      out[f.key] = c.value;
    }
    if (kind === 'stock' && typeof out.quantity === 'number' && out.quantity < 0) { problems.push({ record: n, field: 'quantity', code: 'NEGATIVE', value: String(out.quantity) }); ok = false; }
    if (!ok) return;
    const key = keyOf(spec, out);
    if (seen.has(key)) { problems.push({ record: n, field: spec.key, code: 'DUPLICATE', value: key }); return; }
    seen.set(key, n);
    records.push(out);
    numbers.push(n);
  });
  return { records, numbers, problems, ignored: [...ignored] };
}

export const keyOf = (spec: KindSpec, r: MasterRecord) => (spec.key2 ? `${r[spec.key]} @ ${r[spec.key2]}` : String(r[spec.key]));

/** JSON with sorted keys, so the same content always gives the same text. */
export function stable(v: unknown): string {
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/**
 * The idempotency key of a master-data message: the sender's message id when
 * it gives one, otherwise a hash of the content, so an exact resend (the same
 * call retried, the same file uploaded twice) is recognised and not applied again.
 */
export function idempotencyKey(factoryId: string, kind: MasterKind, content: { messageId?: string; records: MasterRecord[]; mode?: string; asOf?: string }) {
  if (content.messageId) return `MD:${factoryId}:${kind}:id:${content.messageId}`;
  const hash = createHash('sha256').update(stable({ records: content.records, mode: content.mode, asOf: content.asOf })).digest('hex').slice(0, 32);
  return `MD:${factoryId}:${kind}:sha:${hash}`;
}

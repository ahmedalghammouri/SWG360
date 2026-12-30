import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { Workbook, stream as xlsxStream, type CellValue, type DataValidation } from 'exceljs';
import { Readable } from 'stream';

import { PrismaService } from '../../database/prisma.service';
import { holds } from '../../common/rbac/admin';
import { refuseFootage } from './data.rules';
import { DataService, displayField, type Actor, type Delegate } from './data.service';
import {
  HIDDEN_FIELDS, REGISTRY, RESTRICTED_FIELDS, WORKFLOW_ONLY, permissionResource, slugOf,
  type FieldMeta, type ModelMeta,
} from './registry';

/**
 * Excel templates, exports and imports for every table of the generic data API.
 *
 * A template carries the table's own columns: row 1 holds the column keys the
 * importer reads, row 2 says in the reader's language what goes in each column
 * (required or not, type, allowed values, which record a reference names) and
 * data starts on row 3. Enum, yes/no and reference columns get drop-down lists
 * from the "Lists" sheet. An export is the same layout filled with the current
 * records plus their record id, so it can be edited and imported back.
 *
 * An import runs twice through the same code: a check that writes nothing and
 * names every problem by Excel row and column, then the commit, which runs only
 * when the check is clean and writes every row in one transaction. Rows are
 * matched to existing records by the id column or the table's unique key and
 * updated (an empty cell keeps the current value); other rows are created.
 */

export interface ExcelOptions {
  /** none = blank import template, all = export of the records (filters and search apply). */
  rows?: 'none' | 'all';
  lang?: string;
  /** Field name -> column label in the reader's language, as the screen shows it. */
  labels?: Record<string, string>;
  /** Model name -> table name in the reader's language. */
  models?: Record<string, string>;
  /** List filters and search of the screen the export was asked from. */
  query?: Record<string, string>;
}

export interface ImportProblem { row: number | null; column: string | null; code: string; detail?: string }

export interface ImportReport {
  model: string;
  sheet: string;
  rows: number;
  create: number;
  update: number;
  unchanged: number;
  errorCount: number;
  errors: ImportProblem[];
  ignoredColumns: string[];
  preview: Array<{ row: number; action: 'create' | 'update' | 'unchanged'; key: string }>;
  committed: boolean;
}

type Lang = 'en' | 'ar';

const MAX_ROWS = 2000;
const MAX_EXPORT = 10000;
const MAX_LIST = 2000;
const TEMPLATE_ROWS = 500;
const MAX_ERRORS = 300;
const MAX_UNPACKED = 80 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Columns the server owns, never imported. */
const SKIP = new Set(['id', 'factoryId', 'createdAt', 'updatedAt', 'deletedAt', 'createdById']);
/** Unique fields that are secrets or machine keys, never used to find a record. */
const NOT_A_KEY = /token|hash|key$/i;

const GREEN = 'FF0B5134';
const AMBER = 'FFF5B800';
const INK = 'FF1F2937';
const MUTED = 'FF475569';
const FONT = 'Arial';

const TRUE_WORDS = new Set(['true', 'yes', 'y', '1', 'x', 'نعم', '✓', '✔']);
const FALSE_WORDS = new Set(['false', 'no', 'n', '0', 'لا']);

const WORDS = {
  en: {
    data: 'Data', instructions: 'Instructions',
    required: 'Required', optional: 'Optional', yes: 'Yes', no: 'No',
    text: 'Text', number: 'Number', integer: 'Whole number', date: 'Date yyyy-mm-dd', datetime: 'Date and time yyyy-mm-dd hh:mm',
    bool: 'Yes or No', pick: 'Pick from the list', recordId: 'Record id · keep it to update this record',
    ref: (key: string, model: string) => `${key} (${model})`,
    template: (model: string) => `${model}: import template`,
    export: (model: string) => `${model}: export`,
    made: (when: string, who: string) => `Made ${when}${who ? ` by ${who}` : ''} · SWG360 by Industry360`,
    or: ' or ', idColumn: 'the id column', noKey: 'the id column only (this table has no unique key)',
    columns: 'Columns', colKey: 'Column key', colLabel: 'Column', colReq: 'Required', colWhat: 'What to write', colNotes: 'Notes',
    steps: (model: string, keys: string, data: string) => [
      `Fill one record per row on the "${data}" sheet, starting at row 3. Row 1 holds the column keys the system reads: do not change them. Row 2 explains each column.`,
      'Amber columns are required for a new record. Green columns are optional.',
      'A column with a drop-down list takes one of the listed values. The "Lists" sheet shows every allowed value.',
      'A reference column takes the code of the linked record as the "Lists" sheet shows it (for example an item number or an employee number).',
      'Dates: yyyy-mm-dd (for example 2027-01-31). Date and time: yyyy-mm-dd hh:mm. Yes/No columns: Yes or No.',
      `Records that already exist are found by ${keys} and updated. An empty cell keeps the current value. Every other row creates a new record.`,
      `To load the file: Records > ${model} > Excel > Import from Excel. The system checks the whole file first and names every problem by row and column. Nothing is saved until the file is clean and you press Import.`,
      `Up to ${MAX_ROWS.toLocaleString('en')} rows per file, saved as .xlsx.`,
    ],
  },
  ar: {
    data: 'البيانات', instructions: 'التعليمات',
    required: 'مطلوب', optional: 'اختياري', yes: 'نعم', no: 'لا',
    text: 'نص', number: 'رقم', integer: 'رقم صحيح', date: 'تاريخ yyyy-mm-dd', datetime: 'تاريخ ووقت yyyy-mm-dd hh:mm',
    bool: 'نعم أو لا', pick: 'اختر من القائمة', recordId: 'رقم السجل · اتركه كما هو لتحديث السجل',
    ref: (key: string, model: string) => `${key} (${model})`,
    template: (model: string) => `${model}: قالب الاستيراد`,
    export: (model: string) => `${model}: تصدير`,
    made: (when: string, who: string) => `أُنشئ في ${when}${who ? ` بواسطة ${who}` : ''} · SWG360 من Industry360`,
    or: ' أو ', idColumn: 'عمود رقم السجل', noKey: 'عمود رقم السجل فقط (هذا الجدول ليس له مفتاح فريد)',
    columns: 'الأعمدة', colKey: 'مفتاح العمود', colLabel: 'العمود', colReq: 'مطلوب', colWhat: 'ماذا تكتب', colNotes: 'ملاحظات',
    steps: (model: string, keys: string, data: string) => [
      `اكتب سجلاً واحداً في كل صف في ورقة «${data}» ابتداءً من الصف 3. الصف 1 فيه مفاتيح الأعمدة التي يقرأها النظام فلا تغيّرها، والصف 2 يشرح كل عمود.`,
      'الأعمدة الصفراء مطلوبة عند إضافة سجل جديد، والأعمدة الخضراء اختيارية.',
      'العمود الذي فيه قائمة منسدلة يقبل قيمة من القائمة، وورقة «Lists» فيها كل القيم المسموحة.',
      'عمود الربط يأخذ رمز السجل المرتبط كما في ورقة «Lists» (مثل رقم الصنف أو رقم الموظف).',
      'التاريخ بصيغة yyyy-mm-dd (مثل 2027-01-31)، والتاريخ والوقت بصيغة yyyy-mm-dd hh:mm، وأعمدة نعم/لا تأخذ نعم أو لا.',
      `السجلات الموجودة يتعرف عليها النظام من ${keys} ويحدّثها، والخلية الفارغة تُبقي القيمة الحالية، وأي صف آخر يُنشئ سجلاً جديداً.`,
      `لرفع الملف: السجلات ← ${model} ← Excel ← استيراد من Excel. النظام يفحص الملف كله أولاً ويحدد كل مشكلة برقم الصف والعمود، ولا يُحفظ شيء حتى يكون الملف سليماً وتضغط استيراد.`,
      `حتى ${MAX_ROWS.toLocaleString('en')} صف في الملف الواحد، بصيغة ‎.xlsx.`,
    ],
  },
} as const;

/** "productionOrderId" -> "Production order" (same rule as the web's fieldLabel). */
function fieldLabel(name: string) {
  const base = name.replace(/Id$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  const s = base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
  return s.replace(/\b(qr|ncr|fat|itp|ecn|bom|afc|iqc|ppe|loto|ptw|ip|ka|kv|oem|erp|uom|sld|ga|pdpl|capa|rtv|api|url|id)\b/gi, (w) => w.toUpperCase());
}
const modelLabel = (name: string) => fieldLabel(name.charAt(0).toLowerCase() + name.slice(1));

const clean = (s: unknown, max = 120) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

const isStringField = (m: ModelMeta, name: string) => m.fields.some((f) => f.name === name && f.kind === 'scalar' && f.type === 'String');

/** The field a reference column names its record by: a one-field unique key, else the label. */
export function refKeyOf(t: ModelMeta): string | null {
  for (const u of t.uniques) {
    const rest = u.filter((x) => x !== 'factoryId');
    if (rest.length === 1 && isStringField(t, rest[0])) return rest[0];
  }
  const fu = t.fields.find((f) => f.unique && f.kind === 'scalar' && f.type === 'String' && !NOT_A_KEY.test(f.name));
  if (fu) return fu.name;
  const d = displayField(t);
  if (d !== 'id' && isStringField(t, d)) return d;
  if (t.label && t.label !== 'id' && isStringField(t, t.label)) return t.label;
  return null;
}

/** Unique keys that find an existing record of the table, without the factory. */
function matchKeys(m: ModelMeta): string[][] {
  const out = m.uniques.map((u) => u.filter((x) => x !== 'factoryId')).filter((u) => u.length);
  for (const f of m.fields) {
    if (f.unique && !NOT_A_KEY.test(f.name) && !out.some((u) => u.length === 1 && u[0] === f.name)) out.push([f.name]);
  }
  return out;
}

/** A field default that is a plain value (not now() or uuid()), as the import would store it. */
function literalDefault(f: FieldMeta): string | null {
  if (f.default == null || /\(/.test(f.default)) return null;
  return f.default.replace(/^"|"$/g, '');
}

// ─────────────────────────────────────────────────────────── time zone

const FORMATS = new Map<string, Intl.DateTimeFormat>();
function offsetMinutes(tz: string, at: Date): number {
  try {
    let fmt = FORMATS.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      FORMATS.set(tz, fmt);
    }
    const parts = fmt.formatToParts(at);
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
    return Math.round((asUtc - at.getTime()) / 60000);
  } catch {
    return 0;
  }
}
/** Excel has no time zone: a cell shows the factory's wall-clock time. */
const toWall = (d: Date, tz: string) => new Date(d.getTime() + offsetMinutes(tz, d) * 60000);
const fromWall = (d: Date, tz: string) => new Date(d.getTime() - offsetMinutes(tz, d) * 60000);

/** Fields whose time of day matters, shown with hours and minutes. */
const hasTime = (f: FieldMeta) => /At$|time|clock|start|end|shipped|received/i.test(f.name) && !/date$|due$|expir|hired|birth|valid/i.test(f.name);

// ─────────────────────────────────────────────────────────── workbook safety

/**
 * Reads the zip directory before the workbook is opened, so a small upload
 * that unpacks to gigabytes is refused instead of filling the memory.
 */
export function guardZip(buf: Buffer) {
  const bad = () => new BadRequestException('This is not an Excel workbook (.xlsx)');
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw bad();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw bad();
  const entries = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || off === 0xffffffff || entries > 5000) throw new BadRequestException('The workbook has too many parts');
  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw bad();
    const size = buf.readUInt32LE(off + 24);
    if (size === 0xffffffff) throw new BadRequestException('The workbook is too large once unpacked');
    total += size;
    off += 46 + buf.readUInt16LE(off + 28) + buf.readUInt16LE(off + 30) + buf.readUInt16LE(off + 32);
  }
  if (total > MAX_UNPACKED) throw new BadRequestException('The workbook is too large once unpacked');
}

/** The plain value of a cell: rich text, links and formulas give their text or result. */
function plain(v: CellValue | undefined): unknown {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as Array<{ text: string }>).map((t) => t.text).join('');
    if ('formula' in o || 'sharedFormula' in o) return plain(o.result as CellValue);
    if ('hyperlink' in o) return plain(o.text as CellValue);
    if ('error' in o) return null;
    return null;
  }
  return v;
}

export interface SheetRows { name: string; rows: Array<{ number: number; values: unknown[] }>; more: number }

/**
 * Reads every sheet's filled rows with the streaming reader, which skips
 * comments, drawings and other parts that spreadsheet tools write in their
 * own ways. Stops keeping rows past the import limit but counts them.
 */
export async function readSheets(file: Buffer): Promise<SheetRows[]> {
  const out: SheetRows[] = [];
  try {
    const reader = new xlsxStream.xlsx.WorkbookReader(Readable.from(file), {
      sharedStrings: 'cache', styles: 'cache', hyperlinks: 'ignore', worksheets: 'emit', entries: 'ignore',
    });
    for await (const ws of reader) {
      const sheet: SheetRows = { name: (ws as unknown as { name?: string }).name ?? '', rows: [], more: 0 };
      for await (const row of ws) {
        const values = ((row.values as CellValue[]) ?? []).map((v) => plain(v));
        if (!values.some((v) => !isEmpty(v))) continue;
        if (sheet.rows.length > MAX_ROWS + 5) { sheet.more += 1; continue; }
        sheet.rows.push({ number: row.number, values });
      }
      out.push(sheet);
    }
  } catch {
    throw new BadRequestException('This is not an Excel workbook (.xlsx)');
  }
  return out;
}

const isEmpty = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '');
const textOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' && Number.isInteger(v) ? String(v) : String(v ?? '')).trim();

type Parsed = { ok: true; value: unknown } | { ok: false; code: string; detail?: string };

// ─────────────────────────────────────────────────────────── service

interface Column { key: string; field: FieldMeta; required: boolean }

interface PlanRow {
  row: number;
  action: 'create' | 'update' | 'unchanged';
  id?: string;
  data: Record<string, unknown>;
  old?: Record<string, unknown>;
  key: string;
  /** References to records created by this same file, set once they exist. */
  pending: Array<{ field: string; value: string }>;
  /** Fields whose cell was filled, valid or not. */
  filled: Set<string>;
  bad?: boolean;
}

class RowFailure extends Error {
  constructor(readonly row: number, readonly cause: unknown) { super('row failed'); }
}

@Injectable()
export class ExcelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly data: DataService,
    private readonly events: EventEmitter2,
  ) {}

  private can(user: Actor, key: string) {
    return holds(user, key);
  }

  /** The table's columns for a template, an export or an import, in sheet order. */
  columns(m: ModelMeta, user: Actor): Column[] {
    const hidden = new Set(HIDDEN_FIELDS[m.name] ?? []);
    const restricted = new Set((RESTRICTED_FIELDS[m.name] ?? []).filter((r) => !this.can(user, r.permission)).map((r) => r.field));
    const fields = m.fields.filter((f) => !SKIP.has(f.name) && !hidden.has(f.name) && !restricted.has(f.name) && f.type !== 'Json' && !f.list);
    const cols = fields.map((f) => ({ key: f.kind === 'ref' && f.relField ? f.relField : f.name, field: f, required: !f.optional && f.default == null }));
    const label = displayField(m);
    const rank = (c: Column) => (c.field.name === label ? 0 : c.required ? 1 : 2);
    return cols.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
  }

  private async timeZone(user: Actor) {
    if (!user.factoryId) return 'Asia/Riyadh';
    const f = await this.prisma.factory.findUnique({ where: { id: user.factoryId }, select: { timezone: true } });
    return f?.timezone || 'Asia/Riyadh';
  }

  // ───────────────────────────────────────────────────────── template / export

  async workbook(user: Actor, resource: string, opts: ExcelOptions): Promise<{ buffer: Buffer; filename: string }> {
    const m = this.data.resolve(resource);
    this.data.assertCan(user, m, 'read');
    const exporting = opts.rows === 'all';
    if (!exporting) {
      this.data.assertCan(user, m, 'write');
      if (WORKFLOW_ONLY.has(m.name)) throw new ForbiddenException(`${m.name} records are written by their workflow, not imported`);
    }
    const lang: Lang = opts.lang === 'ar' ? 'ar' : 'en';
    const W = WORDS[lang];
    const fl = (n: string) => clean(opts.labels?.[n]) || fieldLabel(n);
    const ml = (n: string) => clean(opts.models?.[n]) || modelLabel(n);
    const cols = this.columns(m, user);
    const tz = await this.timeZone(user);

    // Records of an export, each reference with the key it is named by.
    let records: Record<string, unknown>[] = [];
    if (exporting) {
      const include: Record<string, unknown> = {};
      for (const c of cols) {
        const f = c.field;
        if (f.kind !== 'ref' || !f.ref || !f.relField) continue;
        const t = REGISTRY.models[f.ref];
        const select: Record<string, boolean> = { id: true };
        const key = refKeyOf(t);
        if (key) select[key] = true;
        const disp = displayField(t);
        if (disp !== 'id') select[disp] = true;
        include[f.relField] = { select };
      }
      const query = Object.fromEntries(Object.entries(opts.query ?? {}).map(([k, v]) => [k, String(v)]));
      records = await this.data.delegate(m).findMany({
        where: this.data.whereFor(m, user, query),
        orderBy: this.data.orderBy(m, query.sort),
        take: MAX_EXPORT,
        include,
      });
    }

    const wb = new Workbook();
    wb.creator = 'SWG360 by Industry360';
    wb.created = new Date();
    const ws = wb.addWorksheet(W.data, {
      properties: { tabColor: { argb: GREEN } },
      views: [{ state: 'frozen', xSplit: 1, ySplit: 2, rightToLeft: lang === 'ar', activeCell: 'A3' }],
    });
    const ins = wb.addWorksheet(W.instructions, { properties: { tabColor: { argb: INK } }, views: [{ rightToLeft: lang === 'ar', showGridLines: false }] });
    const lists = wb.addWorksheet('Lists', { properties: { tabColor: { argb: AMBER } }, views: [{ rightToLeft: lang === 'ar' }] });
    const lastRow = 2 + Math.max(TEMPLATE_ROWS, records.length + 200);
    let listCol = 0;
    const validations = (ws as unknown as { dataValidations: { add(address: string, v: DataValidation): void } }).dataValidations;

    const whatOf = (c: Column): string => {
      const f = c.field;
      if (f.kind === 'enum') return W.pick;
      if (f.kind === 'ref' && f.ref) {
        const t = REGISTRY.models[f.ref];
        const key = refKeyOf(t);
        return W.ref(key ? fl(key) : 'ID', ml(t.name));
      }
      switch (f.type) {
        case 'Int': return W.integer;
        case 'Float': case 'Decimal': return W.number;
        case 'Boolean': return W.bool;
        case 'DateTime': return hasTime(f) ? W.datetime : W.date;
        default: return W.text;
      }
    };

    const all = exporting ? [...cols, null] : cols; // null = the record id column of an export
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      const col = i + 1;
      const head = ws.getCell(1, col);
      const hint = ws.getCell(2, col);
      if (!c) {
        head.value = 'id';
        head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF94A3B8' } };
        head.font = { name: FONT, bold: true, color: { argb: 'FFFFFFFF' } };
        hint.value = W.recordId;
        ws.getColumn(col).width = 38;
        continue;
      }
      const f = c.field;
      head.value = c.key;
      head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? AMBER : GREEN } };
      head.font = { name: FONT, bold: true, color: { argb: c.required ? INK : 'FFFFFFFF' } };
      if (f.doc) head.note = clean(f.doc, 500);
      hint.value = `${fl(f.name)} · ${c.required ? W.required : W.optional} · ${whatOf(c)}`;

      const column = ws.getColumn(col);
      if (f.type === 'DateTime') column.numFmt = hasTime(f) ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd';
      else if (f.kind === 'scalar' && f.type === 'String') column.numFmt = '@';

      // Drop-down list from the Lists sheet.
      let values: string[] = [];
      let notes: string[] | null = null;
      if (f.kind === 'enum') values = REGISTRY.enums[f.type] ?? [];
      else if (f.type === 'Boolean') values = [W.yes, W.no];
      else if (f.kind === 'ref' && f.ref) {
        const t = REGISTRY.models[f.ref];
        const key = refKeyOf(t);
        if (key && this.can(user, `${permissionResource(t)}:read`)) {
          const disp = displayField(t);
          const select: Record<string, boolean> = { [key]: true };
          if (disp !== key && disp !== 'id') select[disp] = true;
          const rows = await this.data.delegate(t).findMany({ where: this.data.baseWhere(t, user), select, orderBy: { [key]: 'asc' }, take: MAX_LIST });
          values = rows.map((r) => String(r[key] ?? '')).filter(Boolean);
          if (disp !== key && disp !== 'id') notes = rows.filter((r) => r[key]).map((r) => String(r[disp] ?? ''));
        }
      }
      if (values.length) {
        listCol += 1;
        const lc = listCol;
        const lh = lists.getCell(1, lc);
        lh.value = c.key;
        lh.font = { name: FONT, bold: true, color: { argb: 'FFFFFFFF' } };
        lh.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
        values.forEach((v, j) => { lists.getCell(j + 2, lc).value = v; });
        lists.getColumn(lc).width = Math.min(40, Math.max(14, ...values.slice(0, 200).map((v) => v.length + 2)));
        if (notes) {
          listCol += 1;
          const nh = lists.getCell(1, listCol);
          nh.value = fl(displayField(REGISTRY.models[f.ref!]));
          nh.font = { name: FONT, italic: true, color: { argb: MUTED } };
          notes.forEach((v, j) => { lists.getCell(j + 2, listCol).value = v; });
          lists.getColumn(listCol).width = 36;
        }
        const letter = lists.getColumn(lc).letter;
        validations.add(`${column.letter}3:${column.letter}${lastRow}`, {
          type: 'list',
          allowBlank: true,
          formulae: [`Lists!$${letter}$2:$${letter}$${values.length + 1}`],
          showErrorMessage: true,
          errorStyle: f.kind === 'enum' ? 'stop' : 'warning',
          errorTitle: c.key,
          error: f.kind === 'enum' ? W.pick : whatOf(c),
        });
      }
    }

    // Data rows of an export.
    const canReadRef = new Map<string, boolean>();
    const longest = all.map(() => 0);
    records.forEach((r, ri) => {
      const row = ws.getRow(ri + 3);
      all.forEach((c, i) => {
        if (!c) { row.getCell(i + 1).value = String(r.id); return; }
        const f = c.field;
        let v: unknown = r[f.name];
        if (f.kind === 'ref' && f.ref && f.relField) {
          const t = REGISTRY.models[f.ref];
          const rel = r[f.relField] as Record<string, unknown> | null;
          if (!rel) { v = null; } else {
            if (!canReadRef.has(t.name)) canReadRef.set(t.name, this.can(user, `${permissionResource(t)}:read`));
            const key = refKeyOf(t);
            const disp = displayField(t);
            v = (canReadRef.get(t.name) && key ? rel[key] : null) ?? (disp !== 'id' ? rel[disp] : null) ?? rel.id;
          }
        } else if (v instanceof Date) v = toWall(v, tz);
        else if (Prisma.Decimal.isDecimal(v)) v = Number(String(v));
        else if (typeof v === 'boolean') v = v ? W.yes : W.no;
        else if (typeof v === 'bigint') v = Number(v);
        row.getCell(i + 1).value = v == null ? null : (v as CellValue);
        if (ri < 300 && v != null) longest[i] = Math.max(longest[i], v instanceof Date ? 16 : textOf(v).length);
      });
    });

    // Header and hint rows, widths.
    const r1 = ws.getRow(1);
    r1.height = 20;
    r1.alignment = { vertical: 'middle' };
    const r2 = ws.getRow(2);
    r2.height = 46;
    for (let i = 1; i <= all.length; i++) {
      const h = ws.getCell(2, i);
      h.font = { name: FONT, italic: true, size: 9, color: { argb: MUTED } };
      h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      h.alignment = { wrapText: true, vertical: 'top' };
      h.border = { bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } } };
      const c = all[i - 1];
      if (!c) continue;
      ws.getColumn(i).width = Math.min(42, Math.max(14, c.key.length + 3, fl(c.field.name).length + 2, longest[i - 1] + 2));
    }
    for (let ri = 3; ri < 3 + records.length; ri++) ws.getRow(ri).font = { name: FONT };

    // Instructions.
    const modelName = ml(m.name);
    const keys = matchKeys(m).map((u) => u.map(fl).join(' + '));
    if (exporting) keys.unshift(W.idColumn);
    ins.columns = [{ width: 3 }, { width: 24 }, { width: 26 }, { width: 12 }, { width: 38 }, { width: 60 }];
    ins.mergeCells('B1:F1');
    const title = ins.getCell('B1');
    title.value = exporting ? W.export(modelName) : W.template(modelName);
    title.font = { name: FONT, bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
    title.alignment = { vertical: 'middle', indent: 1 };
    ins.getRow(1).height = 34;
    ins.mergeCells('B2:F2');
    const when = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
    ins.getCell('B2').value = W.made(when, clean(user.name));
    ins.getCell('B2').font = { name: FONT, size: 9, color: { argb: MUTED } };
    ins.getCell('B2').border = { bottom: { style: 'medium', color: { argb: AMBER } } };
    let r = 4;
    const steps = W.steps(modelName, keys.length ? keys.join(W.or) : W.noKey, W.data);
    steps.forEach((s, i) => {
      ins.getCell(r, 2).value = i + 1;
      ins.getCell(r, 2).font = { name: FONT, bold: true, color: { argb: GREEN } };
      ins.getCell(r, 2).alignment = { horizontal: 'center', vertical: 'top' };
      ins.mergeCells(r, 3, r, 6);
      ins.getCell(r, 3).value = s;
      ins.getCell(r, 3).font = { name: FONT, size: 10 };
      ins.getCell(r, 3).alignment = { wrapText: true, vertical: 'top' };
      ins.getRow(r).height = Math.max(18, Math.ceil(s.length / 110) * 15);
      r += 1;
    });
    r += 1;
    ins.getCell(r, 2).value = W.columns;
    ins.getCell(r, 2).font = { name: FONT, bold: true, size: 12, color: { argb: GREEN } };
    r += 1;
    [W.colKey, W.colLabel, W.colReq, W.colWhat, W.colNotes].forEach((h, i) => {
      const cell = ins.getCell(r, i + 2);
      cell.value = h;
      cell.font = { name: FONT, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
    });
    r += 1;
    for (const c of cols) {
      const f = c.field;
      const enumValues = f.kind === 'enum' ? (REGISTRY.enums[f.type] ?? []) : [];
      const what = enumValues.length ? `${W.pick}: ${enumValues.slice(0, 14).join(', ')}${enumValues.length > 14 ? ', …' : ''}` : whatOf(c);
      const vals = [c.key, fl(f.name), c.required ? W.required : W.optional, what, clean(f.doc, 400)];
      vals.forEach((v, i) => {
        const cell = ins.getCell(r, i + 2);
        cell.value = v;
        cell.font = { name: FONT, size: 10, bold: i === 0, color: { argb: i === 2 && c.required ? 'FFB45309' : INK } };
        cell.alignment = { wrapText: true, vertical: 'top' };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } } };
      });
      if (c.required) ins.getCell(r, 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      r += 1;
    }

    if (!listCol) lists.state = 'hidden';
    // Printing: the instructions fit one page wide, the data sheet prints landscape with its key rows repeated.
    ins.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, printTitlesRow: '1:2', margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };

    const buffer = Buffer.from(await wb.xlsx.writeBuffer() as ArrayBuffer);
    const day = new Date().toISOString().slice(0, 10);
    return { buffer, filename: `${slugOf(m)}-${exporting ? 'export' : 'template'}-${day}.xlsx` };
  }

  // ───────────────────────────────────────────────────────── import

  async importFile(user: Actor, resource: string, file: Buffer | undefined, commit: boolean, fileName?: string): Promise<ImportReport> {
    const m = this.data.resolve(resource);
    this.data.assertCan(user, m, 'write');
    if (WORKFLOW_ONLY.has(m.name)) throw new ForbiddenException(`${m.name} records are written by their workflow, not imported`);
    if (!file?.length) throw new BadRequestException('No file provided');
    guardZip(file);
    const sheets = await readSheets(file);

    const cols = this.columns(m, user);
    const byKey = new Map<string, Column>();
    for (const c of cols) {
      byKey.set(c.field.name.toLowerCase(), c);
      byKey.set(c.key.toLowerCase(), c);
    }
    const known = (s: string) => byKey.has(s) || s === 'id';

    // The sheet and row that hold the column keys: the first with the most known keys.
    let best: { sheet: SheetRows; index: number; hits: number } | null = null;
    for (const sheet of sheets) {
      sheet.rows.forEach((r, index) => {
        if (r.number > 5) return;
        const hits = r.values.filter((v) => known(textOf(v).toLowerCase())).length;
        if (hits > (best?.hits ?? 0)) best = { sheet, index, hits };
      });
    }
    if (!best) throw new BadRequestException('No column of this table was found. Row 1 of the sheet must hold the column keys of the template');
    const { sheet, index: headIndex } = best as { sheet: SheetRows; index: number; hits: number };

    const map: Array<{ col: number; c: Column | null }> = [];
    const ignored: string[] = [];
    const seenCols = new Set<string>();
    sheet.rows[headIndex].values.forEach((v, col) => {
      const h = textOf(v);
      if (!h) return;
      const k = h.toLowerCase();
      if (k === 'id') { map.push({ col, c: null }); return; }
      const c = byKey.get(k);
      if (!c || seenCols.has(c.field.name)) { ignored.push(h); return; }
      seenCols.add(c.field.name);
      map.push({ col, c });
    });

    // Rows under the keys, without the template's explanation row.
    let body = sheet.rows.slice(headIndex + 1);
    const hint = body[0];
    if (hint && hint.number === sheet.rows[headIndex].number + 1) {
      const texts = hint.values.map(textOf).filter(Boolean);
      if (texts.length && texts.filter((t) => t.includes(' · ')).length >= Math.max(1, texts.length * 0.8)) body = body.slice(1);
    }

    const report: ImportReport = {
      model: m.name, sheet: sheet.name, rows: 0, create: 0, update: 0, unchanged: 0,
      errorCount: 0, errors: [], ignoredColumns: ignored, preview: [], committed: false,
    };
    const problem = (p: ImportProblem) => {
      report.errorCount += 1;
      if (report.errors.length < MAX_ERRORS) report.errors.push(p);
    };

    // Raw rows.
    const raw: Array<{ row: number; id: string | null; values: Map<Column, unknown> }> = [];
    for (const xr of body) {
      let id: string | null = null;
      const values = new Map<Column, unknown>();
      for (const { col, c } of map) {
        const v = xr.values[col];
        if (isEmpty(v)) continue;
        if (!c) id = textOf(v);
        else values.set(c, typeof v === 'string' ? v.trim() : v);
      }
      if (!values.size && !id) continue;
      raw.push({ row: xr.number, id, values });
    }
    report.rows = raw.length + sheet.more;
    if (!raw.length) { problem({ row: null, column: null, code: 'no_rows' }); return report; }
    if (report.rows > MAX_ROWS) { problem({ row: null, column: null, code: 'too_many_rows', detail: String(MAX_ROWS) }); return report; }
    if (m.tenant && !user.factoryId) { problem({ row: null, column: null, code: 'no_factory' }); return report; }

    const tz = await this.timeZone(user);
    const selfKey = refKeyOf(m);
    const selfKeyCol = selfKey ? cols.find((c) => c.field.name === selfKey) : undefined;
    const keysInFile = new Set<string>();
    if (selfKeyCol) for (const x of raw) { const v = x.values.get(selfKeyCol); if (!isEmpty(v)) keysInFile.add(textOf(v).toLowerCase()); }

    // References, resolved in batches per target table.
    const refs = new Map<string, Map<string, { id?: string; code?: string }>>();
    for (const c of cols) {
      if (c.field.kind !== 'ref' || !c.field.ref) continue;
      const t = REGISTRY.models[c.field.ref];
      const vals = new Set<string>();
      for (const x of raw) { const v = x.values.get(c); if (!isEmpty(v)) vals.add(textOf(v)); }
      if (!vals.size) continue;
      const known = refs.get(t.name) ?? new Map<string, { id?: string; code?: string }>();
      refs.set(t.name, known);
      await this.resolveRefs(user, t, [...vals].filter((v) => !known.has(v)), known);
    }

    // Parse every row.
    const plan: PlanRow[] = [];
    for (const x of raw) {
      const data: Record<string, unknown> = {};
      const pending: PlanRow['pending'] = [];
      let bad = false;
      for (const [c, v] of x.values) {
        const f = c.field;
        if (f.kind === 'ref' && f.ref) {
          const text = textOf(v);
          const hit = refs.get(f.ref)?.get(text);
          if (hit?.id) data[f.name] = hit.id;
          else if (f.ref === m.name && keysInFile.has(text.toLowerCase()) && hit?.code !== 'ref_ambiguous') pending.push({ field: f.name, value: text });
          else { bad = true; problem({ row: x.row, column: c.key, code: hit?.code ?? 'ref_not_found', detail: text }); }
          continue;
        }
        const p = this.parse(f, v, tz);
        if (p.ok) data[f.name] = p.value;
        else { bad = true; problem({ row: x.row, column: c.key, code: p.code, detail: p.detail }); }
      }
      if (x.id && !UUID.test(x.id)) { bad = true; problem({ row: x.row, column: 'id', code: 'id_not_found', detail: x.id }); }
      const keyText = selfKeyCol ? textOf(x.values.get(selfKeyCol)) : '';
      const filled = new Set([...x.values.keys()].map((c) => c.field.name));
      plan.push({ row: x.row, action: 'create', id: x.id ?? undefined, data, pending, filled, key: keyText || x.id || '', bad });
    }

    // Existing records: by id, then by the first unique key the row fills.
    const d = this.data.delegate(m);
    const base = this.data.baseWhere(m, user);
    const ids = plan.filter((p) => p.id && UUID.test(p.id)).map((p) => p.id!);
    const byId = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < ids.length; i += 500) {
      for (const r of await d.findMany({ where: { ...base, id: { in: ids.slice(i, i + 500) } } })) byId.set(String(r.id), r);
    }
    const keys = matchKeys(m);
    const fieldOf = (n: string) => m.fields.find((f) => f.name === n);
    const keyValue = (p: PlanRow, u: string[]) => {
      const out: Record<string, unknown> = {};
      for (const n of u) {
        let v = p.data[n];
        if (v == null) {
          const f = fieldOf(n);
          const lit = f ? literalDefault(f) : null;
          if (f && lit != null) { const parsed = this.parse(f, lit, tz); if (parsed.ok) v = parsed.value; }
        }
        if (v == null) return null;
        out[n] = v;
      }
      return out;
    };
    const seen = new Map<string, number>();
    for (const p of plan) {
      let existing: Record<string, unknown> | null = null;
      let sig: string | null = null;
      if (p.id) {
        if (!UUID.test(p.id)) continue;
        existing = byId.get(p.id) ?? null;
        if (!existing) { problem({ row: p.row, column: 'id', code: 'id_not_found', detail: p.id }); p.bad = true; continue; }
      } else {
        for (const u of keys) {
          const kv = keyValue(p, u);
          if (!kv) continue;
          sig = u.map((n) => `${n}=${kv[n] instanceof Date ? (kv[n] as Date).getTime() : String(kv[n])}`).join('&');
          existing = await d.findFirst({ where: { ...base, ...kv } });
          break;
        }
      }
      // Two rows for the same record, found by id, by key or new with the same key.
      if (existing) sig = `id:${String(existing.id)}`;
      if (sig) {
        const first = seen.get(sig);
        if (first != null) { problem({ row: p.row, column: null, code: 'duplicate_in_file', detail: String(first) }); p.bad = true; continue; }
        seen.set(sig, p.row);
      }
      if (!existing) {
        // A new record needs every required column, reported with the row's other problems.
        for (const c of cols) {
          const n = c.field.name;
          if (c.required && p.data[n] == null && !p.pending.some((x) => x.field === n) && !p.filled.has(n)) {
            problem({ row: p.row, column: c.key, code: 'required' });
            p.bad = true;
          }
        }
      }
      if (p.bad) continue;
      if (existing) {
        p.id = String(existing.id);
        const changed: Record<string, unknown> = {};
        const old: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(p.data)) {
          const f = fieldOf(k);
          if (!f || this.same(f, existing[k], v)) continue;
          changed[k] = v;
          old[k] = existing[k];
        }
        p.data = changed;
        p.old = old;
        p.action = Object.keys(changed).length || p.pending.length ? 'update' : 'unchanged';
      } else {
        p.action = 'create';
      }
    }

    const good = plan.filter((p) => !p.bad);
    report.create = good.filter((p) => p.action === 'create').length;
    report.update = good.filter((p) => p.action === 'update').length;
    report.unchanged = good.filter((p) => p.action === 'unchanged').length;
    report.preview = good.slice(0, 50).map((p) => ({ row: p.row, action: p.action, key: p.key }));
    report.errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
    if (!commit || report.errorCount || !(report.create + report.update)) return report;

    // Commit: every row in one transaction, then the audit trail.
    try {
      await this.prisma.$transaction(async (tx) => {
        const td = (tx as unknown as Record<string, Delegate>)[m.delegate];
        for (const p of good) {
          if (p.action === 'unchanged') continue;
          try {
            if (p.action === 'create') {
              const data = { ...p.data };
              if (m.tenant) data.factoryId = user.factoryId;
              if (m.fields.some((f) => f.name === 'createdById' && f.ref === 'User')) data.createdById = user.id;
              refuseFootage(m.name, data);
              const created = await td.create({ data });
              p.id = String(created.id);
            } else if (Object.keys(p.data).length) {
              if (m.name === 'Attachment') refuseFootage(m.name, p.data, await td.findFirst({ where: { id: p.id } }));
              await td.update({ where: { id: p.id }, data: p.data });
            }
          } catch (e) {
            throw new RowFailure(p.row, e);
          }
        }
        for (const p of good) {
          for (const x of p.pending) {
            const hits = await td.findMany({ where: { ...base, [selfKey!]: { equals: x.value, mode: 'insensitive' } }, select: { id: true }, take: 2 });
            if (hits.length !== 1) throw new RowFailure(p.row, new Error(`${x.field}: ${x.value} not found`));
            try {
              await td.update({ where: { id: p.id }, data: { [x.field]: hits[0].id } });
            } catch (e) {
              throw new RowFailure(p.row, e);
            }
            p.data[x.field] = hits[0].id;
          }
        }
      }, { timeout: 120_000, maxWait: 15_000 });
    } catch (e) {
      if (!(e instanceof RowFailure)) throw e;
      problem({ row: e.row, column: null, code: 'db', detail: this.dbMessage(e.cause) });
      return report;
    }
    report.committed = true;

    const json = (v: unknown) => (v == null ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
    const action = m.name.toUpperCase();
    const written = good.filter((p) => p.action !== 'unchanged');
    await this.prisma.auditLog.createMany({
      data: [
        {
          factoryId: user.factoryId, userId: user.id, action: `${action}_IMPORT`, module: m.domain, entityType: m.name,
          newValues: json({ file: clean(fileName, 200) || null, rows: report.rows, created: report.create, updated: report.update, unchanged: report.unchanged }),
        },
        ...written.map((p) => ({
          factoryId: user.factoryId, userId: user.id, action: `${action}_${p.action === 'create' ? 'CREATE' : 'UPDATE'}`,
          module: m.domain, entityType: m.name, entityId: p.id ?? null,
          oldValues: json(p.old), newValues: json(p.data), metadata: json({ source: 'excel', row: p.row }),
        })),
      ],
    }).catch(() => undefined);
    this.events.emit('data.changed', { model: m.name, slug: slugOf(m), action: 'imported', id: null, factoryId: user.factoryId });
    return report;
  }

  /** Looks up reference values by record id, by the target's key, then by its name, case ignored. */
  private async resolveRefs(user: Actor, t: ModelMeta, values: string[], out: Map<string, { id?: string; code?: string }>) {
    if (!values.length) return;
    const d = this.data.delegate(t);
    const base = this.data.baseWhere(t, user);
    const key = refKeyOf(t);
    const disp = displayField(t);
    const uuids = values.filter((v) => UUID.test(v));
    for (let i = 0; i < uuids.length; i += 500) {
      for (const r of await d.findMany({ where: { ...base, id: { in: uuids.slice(i, i + 500) } }, select: { id: true } })) {
        out.set(String(r.id), { id: String(r.id) });
      }
    }
    let rest = values.filter((v) => !out.has(v));
    if (key && rest.length) {
      for (let i = 0; i < rest.length; i += 500) {
        const rows = await d.findMany({ where: { ...base, [key]: { in: rest.slice(i, i + 500) } }, select: { id: true, [key]: true } });
        const groups = new Map<string, string[]>();
        for (const r of rows) { const k = String(r[key]); groups.set(k, [...(groups.get(k) ?? []), String(r.id)]); }
        for (const [k, list] of groups) out.set(k, list.length === 1 ? { id: list[0] } : { code: 'ref_ambiguous' });
      }
      rest = rest.filter((v) => !out.has(v));
    }
    const fields = [key, disp !== key && disp !== 'id' && isStringField(t, disp) ? disp : null].filter((x): x is string => !!x);
    for (const v of rest.slice(0, 300)) {
      if (!fields.length) break;
      const rows = await d.findMany({ where: { ...base, OR: fields.map((f) => ({ [f]: { equals: v, mode: 'insensitive' } })) }, select: { id: true }, take: 2 });
      if (rows.length === 1) out.set(v, { id: String(rows[0].id) });
      else if (rows.length > 1) out.set(v, { code: 'ref_ambiguous' });
    }
  }

  /** One cell to the value Prisma stores, or the reason it cannot be. */
  parse(f: FieldMeta, v: unknown, tz: string): Parsed {
    if (f.kind === 'enum') {
      const allowed = REGISTRY.enums[f.type] ?? [];
      const norm = textOf(v).toUpperCase().replace(/[\s-]+/g, '_');
      const hit = allowed.find((a) => a === norm);
      return hit ? { ok: true, value: hit } : { ok: false, code: 'invalid_enum', detail: allowed.slice(0, 20).join(', ') };
    }
    switch (f.type) {
      case 'Boolean': {
        if (typeof v === 'boolean') return { ok: true, value: v };
        if (typeof v === 'number') return { ok: true, value: v !== 0 };
        const s = textOf(v).toLowerCase();
        if (TRUE_WORDS.has(s)) return { ok: true, value: true };
        if (FALSE_WORDS.has(s)) return { ok: true, value: false };
        return { ok: false, code: 'invalid_bool' };
      }
      case 'Int': {
        const n = typeof v === 'number' ? v : /^-?\d+(\.0+)?$/.test(textOf(v).replace(/,/g, '')) ? Number(textOf(v).replace(/,/g, '')) : NaN;
        return Number.isInteger(n) && Math.abs(n) <= 2147483647 ? { ok: true, value: n } : { ok: false, code: 'invalid_integer' };
      }
      case 'Float':
      case 'Decimal': {
        const s = typeof v === 'number' ? String(v) : textOf(v).replace(/,/g, '');
        if (!/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(s) || !Number.isFinite(Number(s))) return { ok: false, code: 'invalid_number' };
        return { ok: true, value: f.type === 'Float' ? Number(s) : String(Number(s)) };
      }
      case 'DateTime': {
        const wall = this.wallDate(v);
        return wall ? { ok: true, value: fromWall(wall, tz) } : { ok: false, code: 'invalid_date' };
      }
      case 'String':
        return { ok: true, value: textOf(v) };
      default:
        return { ok: true, value: v };
    }
  }

  /** A cell as the wall-clock date and time it shows (UTC fields hold local time). */
  private wallDate(v: unknown): Date | null {
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
    if (typeof v === 'number') return v > 0 && v < 2958466 ? new Date(Math.round((v - 25569) * 86400000)) : null;
    const s = textOf(v);
    let y: number, mo: number, d: number, h = 0, mi = 0, se = 0;
    let x = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (x) { [y, mo, d] = [+x[1], +x[2], +x[3]]; if (x[4]) { h = +x[4]; mi = +x[5]; se = +(x[6] ?? 0); } }
    else {
      x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(s);
      if (!x) return null;
      [d, mo, y] = [+x[1], +x[2], +x[3]];
      if (x[4]) { h = +x[4]; mi = +x[5]; }
    }
    const t = new Date(Date.UTC(y, mo - 1, d, h, mi, se));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || h > 23 || mi > 59) return null;
    return t;
  }

  private same(f: FieldMeta, a: unknown, b: unknown) {
    if (a == null || b == null) return a == null && b == null;
    if (f.type === 'DateTime') return new Date(a as string).getTime() === new Date(b as string).getTime();
    if (f.type === 'Decimal' || f.type === 'Float' || f.type === 'Int') return Number(String(a)) === Number(String(b));
    return String(a) === String(b);
  }

  private dbMessage(e: unknown): string {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') return `Duplicate value for ${(e.meta?.target as string[] | undefined)?.join(', ') ?? 'a unique field'}`;
      if (e.code === 'P2003') return 'A referenced record does not exist';
      if (e.code === 'P2025') return 'Record not found';
      return e.code;
    }
    if (e instanceof Prisma.PrismaClientValidationError) return e.message.split('\n').slice(-1)[0];
    return e instanceof Error ? e.message : 'Could not be saved';
  }
}

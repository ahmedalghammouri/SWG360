import { BadRequestException, Injectable } from '@nestjs/common';
import { Workbook, type DataValidation } from 'exceljs';

import { guardZip, readSheets } from '../../data/excel.service';
import { type Actor, factoryOf } from '../common';
import { KINDS, type KindSpec } from './master-data.kinds';
import { MasterDataService, type Envelope } from './master-data.service';

const GREEN = 'FF0B5134';
const AMBER = 'FFF5B800';
const INK = 'FF1F2937';
const TEMPLATE_ROWS = 500;
const MAX_ROWS = 2000;

const WORDS = {
  en: { data: 'Data', how: 'How to fill', required: 'required', optional: 'optional', lines: (k: KindSpec) => [
    `${k.label}: one row per record, from row 3. Row 1 holds the column keys SWG360 reads; do not change them. Row 2 says what goes in each column.`,
    `Amber columns are required. An empty optional cell keeps what SWG360 already holds.`,
    `Records are matched by ${k.key2 ? `${k.key} and ${k.key2}` : k.key}: a known one is updated, a new one is created.`,
    'Upload the file on the Integration page. SWG360 first checks every row and names each problem by row and column; nothing is saved until the whole file is clean.',
    'Uploading the same file again changes nothing: it is recognised as a resend.',
  ] },
  ar: { data: 'البيانات', how: 'طريقة التعبئة', required: 'إلزامي', optional: 'اختياري', lines: (k: KindSpec) => [
    `${k.labelAr}: صف لكل سجل ابتداءً من الصف 3. الصف 1 فيه مفاتيح الأعمدة التي يقرأها النظام، لا تغيّرها. الصف 2 يشرح محتوى كل عمود.`,
    'الأعمدة الكهرمانية إلزامية. الخلية الاختيارية الفارغة تُبقي القيمة الحالية في النظام.',
    `تتم مطابقة السجلات بالحقل ${k.key2 ? `${k.key} و ${k.key2}` : k.key}: السجل الموجود يُحدَّث والجديد يُنشأ.`,
    'ارفع الملف من صفحة التكامل. يفحص النظام كل الصفوف أولاً ويذكر كل مشكلة بالصف والعمود، ولا يُحفظ شيء حتى يصبح الملف كله سليماً.',
    'رفع الملف نفسه مرة أخرى لا يغيّر شيئاً: يُعرف أنه إعادة إرسال.',
  ] },
};

/**
 * Excel templates and uploads for ERP and HR master data, for a plant whose
 * ERP cannot call the API yet: someone exports from the ERP, pastes into the
 * template and uploads it. The rows go through the same check, idempotency
 * and sync log as an ERP message (MasterDataService.sync).
 */
@Injectable()
export class MasterDataExcel {
  constructor(private readonly master: MasterDataService) {}

  async template(user: Actor, kind: string, lang?: string): Promise<{ buffer: Buffer; filename: string }> {
    const k = KINDS[this.master.requireKind(user, kind)];
    const L = lang === 'ar' ? 'ar' : 'en';
    const W = WORDS[L];
    const wb = new Workbook();
    wb.creator = 'SWG360 by Industry360';
    wb.created = new Date();
    const ws = wb.addWorksheet(W.data, { properties: { tabColor: { argb: GREEN } }, views: [{ state: 'frozen', ySplit: 2, rightToLeft: L === 'ar', activeCell: 'A3' }] });
    const validations = (ws as unknown as { dataValidations: { add(address: string, v: DataValidation): void } }).dataValidations;
    k.fields.forEach((f, i) => {
      const col = i + 1;
      const head = ws.getCell(1, col);
      head.value = f.key;
      head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f.required ? AMBER : GREEN } };
      head.font = { name: 'Arial', bold: true, color: { argb: f.required ? INK : 'FFFFFFFF' } };
      const hint = ws.getCell(2, col);
      hint.value = `${L === 'ar' ? f.helpAr : f.help} · ${f.required ? W.required : W.optional}`;
      hint.font = { name: 'Arial', italic: true, color: { argb: 'FF475569' }, size: 9 };
      hint.alignment = { wrapText: true, vertical: 'top' };
      ws.getColumn(col).width = Math.min(48, Math.max(14, f.key.length + 6, f.type === 'skills' ? 36 : 0));
      if (f.type === 'text' || f.type === 'skills') ws.getColumn(col).numFmt = '@';
      if (f.type === 'date') ws.getColumn(col).numFmt = 'yyyy-mm-dd';
      const list = f.type === 'enum' ? [...f.values!] : f.type === 'bool' ? ['yes', 'no'] : null;
      if (list) {
        const letter = ws.getColumn(col).letter;
        validations.add(`${letter}3:${letter}${TEMPLATE_ROWS + 2}`, { type: 'list', allowBlank: true, formulae: [`"${list.join(',')}"`], showErrorMessage: true });
      }
    });
    ws.getRow(2).height = 42;
    const how = wb.addWorksheet(W.how, { views: [{ rightToLeft: L === 'ar', showGridLines: false }] });
    how.getColumn(1).width = 120;
    W.lines(k).forEach((line, i) => { const c = how.getCell(i + 1, 1); c.value = line; c.alignment = { wrapText: true }; c.font = { name: 'Arial' }; });
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, filename: `swg360-${k.kind}-template.xlsx` };
  }

  /**
   * Reads the first sheet: row 1 the column keys, then one record per row
   * (the explanation row of the template is skipped). `commit` false checks
   * the file and saves nothing.
   */
  async import(user: Actor, kind: string, file: Buffer | undefined, opts: { commit: boolean; fileName?: string; asOf?: string; mode?: string; system?: string }) {
    const k = KINDS[this.master.requireKind(user, kind)];
    const factoryId = factoryOf(user);
    if (!file?.length) throw new BadRequestException('Choose an Excel file (.xlsx)');
    guardZip(file);
    const sheets = await readSheets(file);
    const sheet = sheets.find((s) => s.rows.length) ?? null;
    if (!sheet) throw new BadRequestException('The workbook has no rows');
    if (sheet.more || sheet.rows.length > MAX_ROWS + 2) throw new BadRequestException(`At most ${MAX_ROWS} rows in one file`);
    const [head, ...rest] = sheet.rows;
    const cols = new Map<number, string>();
    head.values.forEach((v, i) => { const key = String(v ?? '').trim(); if (k.fields.some((f) => f.key === key)) cols.set(i, key); });
    const missing = k.fields.filter((f) => f.required && ![...cols.values()].includes(f.key)).map((f) => f.key);
    if (missing.length) throw new BadRequestException(`Row 1 must hold the column keys of the template; missing: ${missing.join(', ')}`);
    const help = new Set(k.fields.flatMap((f) => [f.help, f.helpAr]));
    const data = rest.filter((r) => !(r.number === head.number + 1 && r.values.some((v) => typeof v === 'string' && help.has(v.split(' · ')[0]))));
    const records = data.map((r) => {
      const o: Record<string, unknown> = {};
      for (const [i, key] of cols) o[key] = r.values[i];
      return o;
    });
    const env: Envelope = { records, asOf: opts.asOf || undefined, mode: (opts.mode as Envelope['mode']) || undefined };
    const system = await this.master.systemOf(factoryId, k.kind, opts.system || undefined);
    return this.master.sync(factoryId, k.kind, env, { system, channel: 'EXCEL', check: !opts.commit, userId: user.id, rows: data.map((r) => r.number), fileName: opts.fileName });
  }
}

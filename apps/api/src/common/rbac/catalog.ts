/**
 * The SWG360 permission catalogue and the default role matrix.
 *
 * Two callers:
 *  - the demo seed (prisma/seed.ts) calls seedRbac with { force: true };
 *  - the API calls syncRbacCatalog when it starts (RbacBootstrap), so a plant
 *    that never ran the demo seed, or one that is upgraded to a release with
 *    new permissions, has the catalogue without any manual step.
 *
 * Edits made in the Access Control screen survive: the role matrix is written
 * only when it is empty, and a later release grants only the permissions it
 * adds. SUPER_ADMIN and FACTORY_ADMIN always hold everything.
 *
 * `<resource>:read|write` keys also guard the generic data API: each domain of
 * the data model maps to one resource (see src/modules/data/registry.ts).
 */
import type { PrismaClient, UserRole } from '@prisma/client';
import { ADMIN_ROLES } from './admin';

/** The seed passes a PrismaClient, the API its PrismaService: both fit. */
type Db = Pick<PrismaClient, 'permission' | 'rolePermission'>;

type PermDef = { key: string; label: string; labelAr: string; category: string; description?: string };

const P = (key: string, label: string, labelAr: string, category: string, description?: string): PermDef => ({ key, label, labelAr, category, description });

export const PERMISSION_CATALOG: PermDef[] = [
  P('platform:access', 'Use the desktop platform', 'استخدام المنصة', 'Access', 'Without it a user is kept on the station terminal'),
  P('station:operate', 'Operate a station terminal', 'تشغيل محطة العمل', 'Access'),
  P('cockpit:read', 'View cockpit and KPIs', 'عرض لوحة القيادة والمؤشرات', 'Insight'),
  P('reports:read', 'View reports', 'عرض التقارير', 'Insight'),
  P('datamodel:read', 'View the data model', 'عرض نموذج البيانات', 'Insight'),
  P('assistant:use', 'Ask the AI chat assistant', 'سؤال مساعد المحادثة الذكي', 'Insight', 'The assistant reads only what the person may read. The question and the figures it reads for the answer go to the AI model provider'),

  P('plant:read', 'View plant model', 'عرض نموذج المصنع', 'Plant'),
  P('plant:write', 'Edit factories, bays and stations', 'تعديل المصنع والعنابر والمحطات', 'Plant'),

  P('workforce:read', 'View workforce', 'عرض القوى العاملة', 'Workforce'),
  P('workforce:write', 'Edit employees, teams, shifts, skills', 'تعديل الموظفين والفرق والورديات والمهارات', 'Workforce'),
  P('workforce:cost', 'See labour cost rates', 'رؤية تكلفة العمالة', 'Workforce', 'HR-restricted'),

  P('master:read', 'View items, partners and orders', 'عرض الأصناف والشركاء والطلبات', 'Master data'),
  P('master:write', 'Edit items, partners and orders', 'تعديل الأصناف والشركاء والطلبات', 'Master data'),

  P('engineering:read', 'View drawings and documents', 'عرض المخططات والمستندات', 'Engineering'),
  P('engineering:write', 'Issue documents, BOMs, ECNs, TQs', 'إصدار المستندات وقوائم المواد وأوامر التغيير', 'Engineering'),
  P('engineering:approve', 'Approve revisions and ECNs', 'اعتماد المراجعات وأوامر التغيير', 'Engineering'),

  P('config:read', 'View routings, checks, ITPs, tools', 'عرض المسارات ونقاط الفحص والأدوات', 'Configuration'),
  P('config:write', 'Edit routings, checks, ITPs, tools', 'تعديل المسارات ونقاط الفحص والأدوات', 'Configuration'),

  P('production:read', 'View production', 'عرض الإنتاج', 'Production'),
  P('production:write', 'Plan production orders', 'تخطيط أوامر الإنتاج', 'Production'),
  P('production:release', 'Release orders to the floor', 'إصدار الأوامر للورشة', 'Production'),
  P('production:approve', 'Approve completed stages and release to the next department', 'اعتماد المراحل المكتملة وتسليمها للقسم التالي', 'Production'),
  P('production:execute', 'Execute operations (start, scan, torque, complete)', 'تنفيذ العمليات', 'Production'),

  P('materials:read', 'View stock, receipts, kits', 'عرض المخزون والاستلامات والأطقم', 'Materials'),
  P('materials:write', 'Receive, kit and move stock', 'الاستلام والتجهيز ونقل المخزون', 'Materials'),

  P('trace:read', 'View genealogy and execution records', 'عرض التتبع وسجلات التنفيذ', 'Traceability'),

  P('quality:read', 'View quality', 'عرض الجودة', 'Quality'),
  P('quality:write', 'Inspect, raise NCRs, verify hold points', 'الفحص وفتح عدم المطابقة والتحقق', 'Quality'),
  P('quality:approve', 'Disposition NCRs, release holds and data books', 'قرارات الجودة والإفراج', 'Quality'),

  P('test:read', 'View tests, FAT, data books, shipments', 'عرض الاختبارات والقبول والشحن', 'Test and dispatch'),
  P('test:write', 'Edit test plans, FAT, shipments', 'تعديل خطط الاختبار والشحنات', 'Test and dispatch'),
  P('test:execute', 'Run tests and FAT', 'تنفيذ الاختبارات والقبول', 'Test and dispatch'),
  P('dispatch:execute', 'Load and dispatch shipments', 'تحميل وشحن الطلبيات', 'Test and dispatch'),

  P('prep:read', 'View production preparation and material readiness', 'عرض تحضير الإنتاج وجاهزية المواد', 'Preparation'),
  P('prep:write', 'PRIF, material requests, availability and shortages', 'نموذج PRIF وطلبات المواد والتوفر والنواقص', 'Preparation'),
  P('prep:approve', 'Approve production packages and readiness', 'اعتماد حزمة الإنتاج والجاهزية', 'Preparation'),

  P('copper:read', 'View the copper shop', 'عرض ورشة النحاس', 'Copper shop'),
  P('copper:write', 'Plan copper work orders, outsourcing, gate passes', 'تخطيط أوامر النحاس والتعهيد وتصاريح البوابة', 'Copper shop'),
  P('copper:execute', 'Execute copper operations', 'تنفيذ عمليات النحاس', 'Copper shop'),
  P('copper:approve', 'Approve scrap and copper transfers', 'اعتماد الخردة وتحويلات النحاس', 'Copper shop'),

  P('equipment:read', 'View machines, downtime and maintenance', 'عرض الآلات والتوقفات والصيانة', 'Equipment'),
  P('equipment:write', 'Record downtime and maintenance', 'تسجيل التوقفات والصيانة', 'Equipment'),

  P('safety:read', 'View safety', 'عرض السلامة', 'Safety'),
  P('safety:write', 'Permits, LOTO, observations, incidents', 'تصاريح العمل والعزل والملاحظات والحوادث', 'Safety'),

  P('vision:read', 'View cameras and AI findings', 'عرض الكاميرات ونتائج الذكاء الاصطناعي', 'AI vision'),
  P('vision:write', 'Configure cameras and models, review findings', 'إعداد الكاميرات والنماذج ومراجعة النتائج', 'AI vision'),

  P('governance:read', 'View privacy and integration', 'عرض الخصوصية والتكامل', 'Governance'),
  P('governance:write', 'Edit retention, endpoints, retry messages', 'تعديل الاحتفاظ ونقاط التكامل', 'Governance'),

  P('admin:read', 'View users, sessions, audit trail', 'عرض المستخدمين وسجل التدقيق', 'Administration'),
  P('admin:write', 'Edit platform records', 'تعديل سجلات المنصة', 'Administration'),
  P('users:read', 'View users', 'عرض المستخدمين', 'Administration'),
  P('users:manage', 'Create and edit users', 'إنشاء وتعديل المستخدمين', 'Administration'),
  P('rbac:manage', 'Edit roles and permissions', 'تعديل الأدوار والصلاحيات', 'Administration'),
  P('notifications:read', 'View notifications', 'عرض الإشعارات', 'Administration'),
  P('notifications:manage', 'Manage notification rules', 'إدارة قواعد الإشعارات', 'Administration'),
];

const ALL = PERMISSION_CATALOG.map((p) => p.key);
const READS = ALL.filter((k) => k.endsWith(':read') && !k.startsWith('admin:') && k !== 'users:read');
const BASE = ['platform:access', 'cockpit:read', 'reports:read', 'datamodel:read', 'notifications:read', 'plant:read', 'assistant:use'];

export const ROLE_MATRIX: Record<UserRole, string[]> = {
  SUPER_ADMIN: ALL,
  FACTORY_ADMIN: ALL,
  PLANT_MANAGER: [...BASE, ...READS, 'production:release', 'workforce:cost', 'users:read', 'admin:read', 'notifications:manage'],
  PRODUCTION_MANAGER: [...BASE, ...READS, 'production:approve', 'prep:write', 'prep:approve', 'copper:write', 'copper:execute', 'copper:approve', 'equipment:write', 'production:write', 'production:release', 'production:execute', 'materials:write', 'workforce:write', 'config:write', 'safety:write', 'quality:write'],
  PRODUCTION_SUPERVISOR: [...BASE, 'station:operate', 'dispatch:execute', 'production:approve', 'prep:read', 'prep:write', 'prep:approve', 'production:release', 'copper:read', 'copper:write', 'copper:execute', 'equipment:read', 'equipment:write', 'production:read', 'production:write', 'production:execute', 'materials:read', 'workforce:read', 'workforce:write', 'quality:read', 'quality:write', 'trace:read', 'test:read', 'safety:read', 'safety:write', 'config:read', 'engineering:read', 'master:read', 'vision:read'],
  PLANNER: [...BASE, 'prep:read', 'prep:write', 'copper:read', 'copper:write', 'equipment:read', 'production:read', 'production:write', 'production:release', 'master:read', 'master:write', 'materials:read', 'engineering:read', 'config:read', 'trace:read', 'test:read', 'test:write', 'quality:read', 'workforce:read'],
  DESIGN_ENGINEER: [...BASE, 'engineering:read', 'engineering:write', 'engineering:approve', 'config:read', 'config:write', 'master:read', 'production:read', 'trace:read', 'quality:read'],
  QUALITY_MANAGER: [...BASE, ...READS, 'quality:write', 'quality:approve', 'test:write', 'test:execute', 'config:write', 'vision:write', 'engineering:approve'],
  QC_INSPECTOR: [...BASE, 'station:operate', 'copper:read', 'copper:execute', 'quality:read', 'quality:write', 'production:read', 'trace:read', 'test:read', 'materials:read', 'vision:read', 'vision:write', 'engineering:read', 'config:read'],
  TEST_ENGINEER: [...BASE, 'station:operate', 'test:read', 'test:write', 'test:execute', 'quality:read', 'quality:write', 'production:read', 'production:execute', 'trace:read', 'safety:read', 'safety:write', 'engineering:read', 'config:read'],
  STOREKEEPER: [...BASE, 'station:operate', 'prep:read', 'prep:write', 'copper:read', 'config:read', 'materials:read', 'materials:write', 'master:read', 'production:read', 'production:execute', 'quality:read', 'trace:read'],
  HSE_OFFICER: [...BASE, 'copper:read', 'safety:read', 'safety:write', 'vision:read', 'vision:write', 'governance:read', 'workforce:read', 'production:read'],
  LOGISTICS: [...BASE, 'test:read', 'test:write', 'dispatch:execute', 'production:read', 'production:execute', 'trace:read', 'materials:read', 'master:read'],
  MASTER_PLANNER: [...BASE, 'prep:read', 'prep:write', 'production:read', 'production:write', 'master:read', 'master:write', 'materials:read', 'engineering:read', 'config:read', 'copper:read', 'copper:write', 'test:read', 'quality:read', 'trace:read', 'equipment:read'],
  MATERIAL_PLANNER: [...BASE, 'prep:read', 'prep:write', 'production:read', 'materials:read', 'materials:write', 'master:read', 'copper:read', 'engineering:read', 'config:read', 'trace:read'],
  DEPARTMENT_LEADER: [...BASE, 'station:operate', 'production:approve', 'prep:read', 'production:read', 'production:write', 'production:execute', 'copper:read', 'copper:execute', 'materials:read', 'workforce:read', 'quality:read', 'quality:write', 'trace:read', 'safety:read', 'config:read', 'engineering:read', 'equipment:read', 'equipment:write'],
  QUALITY_SUPERVISOR: [...BASE, ...READS, 'station:operate', 'quality:write', 'quality:approve', 'test:write', 'test:execute', 'copper:read', 'vision:write'],
  QUALITY_ENGINEER: [...BASE, ...READS, 'station:operate', 'quality:write', 'test:write', 'test:execute', 'config:write'],
  WAREHOUSE_COORDINATOR: [...BASE, 'station:operate', 'dispatch:execute', 'prep:read', 'prep:write', 'materials:read', 'materials:write', 'master:read', 'production:read', 'copper:read', 'copper:write', 'test:read', 'trace:read', 'config:read'],
  MANAGEMENT: [...BASE, ...READS],
  // Station-locked: no platform:access, so the web keeps them on the terminal.
  OPERATOR: ['station:operate', 'copper:read', 'copper:execute', 'equipment:read', 'plant:read', 'production:read', 'production:execute', 'engineering:read', 'quality:read', 'materials:read', 'safety:read', 'notifications:read', 'config:read'],
  VIEWER: [...BASE, ...READS],
};

export async function seedRbac(prisma: Db, opts: { force?: boolean } = {}) {
  for (const [i, p] of PERMISSION_CATALOG.entries()) {
    const [resource, action] = p.key.split(':');
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { label: p.label, labelAr: p.labelAr, category: p.category, description: p.description, resource, action, sortOrder: i },
      create: { key: p.key, label: p.label, labelAr: p.labelAr, category: p.category, description: p.description, resource, action, sortOrder: i },
    });
  }
  const existing = await prisma.rolePermission.count();
  let grants = 0;
  if (existing === 0 || opts.force) {
    await prisma.rolePermission.deleteMany();
    const perms = await prisma.permission.findMany();
    const byKey = new Map(perms.map((p) => [p.key, p.id]));
    for (const [role, keys] of Object.entries(ROLE_MATRIX)) {
      const ids = [...new Set(keys)].map((k) => byKey.get(k)).filter((x): x is string => !!x);
      await prisma.rolePermission.createMany({ data: ids.map((permissionId) => ({ role: role as UserRole, permissionId })) });
      grants += ids.length;
    }
  }
  return { permissions: PERMISSION_CATALOG.length, grants };
}

/** Every role, in the order the Access Control matrix shows them. */
export const ALL_ROLES = Object.keys(ROLE_MATRIX) as UserRole[];

/** Roles whose grants are fixed: they always hold the whole catalogue. */
export const FIXED_ROLES: UserRole[] = [...ADMIN_ROLES];

/**
 * Bring the database in line with the catalogue without undoing an
 * administrator's edits. Safe to run on every start:
 *  - permissions are created or relabelled by key;
 *  - an empty role matrix gets the defaults;
 *  - a permission that is new in this release is granted to the roles that
 *    hold it by default, and nothing else changes for the other roles;
 *  - the two fixed administrator roles always hold everything.
 */
export async function syncRbacCatalog(prisma: Db) {
  const before = await prisma.permission.findMany();
  const known = new Map(before.map((p) => [p.key, p]));
  const added: string[] = [];
  for (const [i, p] of PERMISSION_CATALOG.entries()) {
    const [resource, action] = p.key.split(':');
    const data = { label: p.label, labelAr: p.labelAr, category: p.category, description: p.description ?? null, resource, action, sortOrder: i };
    const cur = known.get(p.key);
    if (!cur) {
      await prisma.permission.create({ data: { key: p.key, ...data } });
      added.push(p.key);
    } else if (cur.label !== data.label || cur.labelAr !== data.labelAr || cur.category !== data.category || (cur.description ?? null) !== data.description || cur.sortOrder !== i) {
      await prisma.permission.update({ where: { key: p.key }, data });
    }
  }
  const perms = await prisma.permission.findMany({ select: { id: true, key: true } });
  const idOf = new Map(perms.map((p) => [p.key, p.id]));
  const grants = await prisma.rolePermission.findMany({ select: { role: true, permissionId: true } });
  const has = new Set(grants.map((g) => `${g.role}|${g.permissionId}`));
  const firstRun = grants.length === 0;
  const rows: Array<{ role: UserRole; permissionId: string }> = [];
  for (const role of ALL_ROLES) {
    const fixed = FIXED_ROLES.includes(role);
    for (const key of new Set(ROLE_MATRIX[role])) {
      const permissionId = idOf.get(key);
      if (!permissionId || has.has(`${role}|${permissionId}`)) continue;
      if (firstRun || fixed || added.includes(key)) rows.push({ role, permissionId });
    }
  }
  if (rows.length) await prisma.rolePermission.createMany({ data: rows, skipDuplicates: true });
  return { permissions: PERMISSION_CATALOG.length, added: added.length, granted: rows.length, firstRun };
}

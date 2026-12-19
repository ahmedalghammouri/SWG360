/**
 * Runtime view of the SWG360 data model.
 *
 * `registry.generated.json` is written by tools/datamodel/gen.py from the same
 * model.py that writes schema.prisma, so the generic data API can never drift
 * from the database: a field that is not in the schema is not in the registry.
 */
import raw from './registry.generated.json';

export type FieldKind = 'scalar' | 'enum' | 'ref';

export interface FieldMeta {
  name: string;
  kind: FieldKind;
  type: string;
  ref: string | null;
  relField: string | null;
  optional: boolean;
  list: boolean;
  unique: boolean;
  default: string | null;
  doc: string | null;
}

export interface ModelMeta {
  name: string;
  delegate: string;
  table: string;
  domain: string;
  doc: string;
  soft: boolean;
  ts: boolean;
  created: boolean;
  tenant: boolean;
  label: string;
  fields: FieldMeta[];
  uniques: string[][];
  back: Array<{ name: string; model: string; one: boolean }>;
}

export interface DomainMeta { key: string; title: string; titleAr: string | null; desc: string }

interface Registry {
  domains: DomainMeta[];
  enums: Record<string, string[]>;
  models: Record<string, ModelMeta>;
}

export const REGISTRY = raw as unknown as Registry;

/** URL slug of a model: its table name in kebab case (panel_units -> panel-units). */
export const slugOf = (m: ModelMeta) => m.table.replace(/_/g, '-');

const BY_SLUG = new Map<string, ModelMeta>();
for (const m of Object.values(REGISTRY.models)) {
  BY_SLUG.set(slugOf(m), m);
  BY_SLUG.set(m.name, m);
  BY_SLUG.set(m.table, m);
}

export function findModel(resource: string): ModelMeta | undefined {
  return BY_SLUG.get(resource);
}

/**
 * Permission resource that guards a model. Domains map to the permission
 * catalogue; the plant model is separated from user administration.
 */
const PLANT_MODELS = new Set(['Enterprise', 'Factory', 'Area', 'Station']);
const DOMAIN_PERMISSION: Record<string, string> = {
  workforce: 'workforce',
  master: 'master',
  engineering: 'engineering',
  config: 'config',
  production: 'production',
  materials: 'materials',
  records: 'trace',
  quality: 'quality',
  test: 'test',
  safety: 'safety',
  ai: 'vision',
  governance: 'governance',
  prep: 'prep',
  copper: 'copper',
  equipment: 'equipment',
  analytics: 'config',
};

/** Records read under another domain's permission than the one they sit in. */
const MODEL_PERMISSION: Record<string, string> = {
  // Camera safety alerts are acted on by HSE, supervisors and test engineers.
  SafetyAlert: 'safety',
  // Chemical waste is raised in the copper shop and approved by HSE.
  WasteDisposalRequest: 'copper',
  KpiSnapshot: 'cockpit',
  // Current transformers are recorded and labelled by the operator at the step (PX-16..PX-19).
  CtRecord: 'production',
};

export function permissionResource(m: ModelMeta): string {
  if (MODEL_PERMISSION[m.name]) return MODEL_PERMISSION[m.name];
  if (m.domain === 'platform') return PLANT_MODELS.has(m.name) ? 'plant' : 'admin';
  return DOMAIN_PERMISSION[m.domain] ?? m.domain;
}

/**
 * Records written only by workflow services (scan, torque, test, dispatch,
 * posting, audit). They are evidence: the generic API may read them, never
 * create, edit or delete them.
 */
export const WORKFLOW_ONLY = new Set([
  'User', 'UserSession', 'RolePermission', 'Permission', 'AuditLog', 'ESignature', 'Notification',
  'ScanEvent', 'InstalledComponent', 'TorqueRecord', 'CheckpointResult', 'OperationToolUse', 'GenealogyEdge',
  'MaterialTransaction', 'IntegrationMessage', 'StockLevel', 'PanelLocationEvent', 'DocumentViewLog', 'DispatchScan',
  'TestResult', 'PanelOperation', 'PanelOperationDependency', 'Passport', 'Dossier', 'DossierSection',
  'OperatorPrecheck', 'SafetyAcknowledgement', 'KpiSnapshot', 'CopperOperation', 'CopperMaterialIssue', 'CtRecord', 'ClientAction',
]);

/** Fields never sent to a client, whoever asks. */
export const HIDDEN_FIELDS: Record<string, string[]> = {
  User: ['passwordHash', 'pinHash', 'mfaSecret', 'passwordResetToken', 'passwordResetExpiry'],
  UserSession: ['refreshToken'],
  IntegrationEndpoint: [],
};

/** Fields shown only with an extra permission (HR-restricted cost data). */
export const RESTRICTED_FIELDS: Record<string, { field: string; permission: string }[]> = {
  Employee: [{ field: 'hourlyCost', permission: 'workforce:cost' }],
};

/** Fields the server owns; a client value is ignored. */
export const SERVER_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', 'factoryId']);

/**
 * For a model without its own factoryId, the relation path to an ancestor
 * that has one (DesignBomLine -> designBom.factoryId). Used to keep every
 * read and write inside the caller's factory.
 */
const TENANT_PATH = new Map<string, string[] | null>();

function computeTenantPath(m: ModelMeta, depth = 0, seen = new Set<string>()): string[] | null {
  if (m.tenant) return [];
  if (depth > 3 || seen.has(m.name)) return null;
  seen.add(m.name);
  for (const f of m.fields) {
    if (f.kind !== 'ref' || f.optional || !f.ref || !f.relField) continue;
    const target = REGISTRY.models[f.ref];
    if (!target) continue;
    const rest = computeTenantPath(target, depth + 1, seen);
    if (rest) return [f.relField, ...rest];
  }
  return null;
}

export function tenantPath(m: ModelMeta): string[] | null {
  if (!TENANT_PATH.has(m.name)) TENANT_PATH.set(m.name, computeTenantPath(m));
  return TENANT_PATH.get(m.name) ?? null;
}

/** Prisma `where` fragment that keeps a query inside one factory. */
export function tenantWhere(m: ModelMeta, factoryId: string | null): Record<string, unknown> {
  if (!factoryId) return {};
  // The plant record itself and its company: a plant user sees and edits only their own.
  if (m.name === 'Factory') return { id: factoryId };
  if (m.name === 'Enterprise') return { factories: { some: { id: factoryId } } };
  const path = tenantPath(m);
  if (path == null) return {};
  let where: Record<string, unknown> = { factoryId };
  for (let i = path.length - 1; i >= 0; i--) where = { [path[i]]: where };
  return where;
}

/** String fields used by free-text search: the label first, then names and codes. */
export function searchFields(m: ModelMeta): string[] {
  const strings = m.fields.filter((f) => f.kind === 'scalar' && f.type === 'String' && !f.list);
  const prio = ['code', 'name', 'nameAr', 'title', 'description', 'tag', 'serialNo', 'lotNo', 'mpn'];
  const out = new Set<string>();
  if (strings.some((f) => f.name === m.label)) out.add(m.label);
  for (const p of prio) if (strings.some((f) => f.name === p)) out.add(p);
  for (const f of strings) if (out.size < 6 && /No$|Ref$|Code$/.test(f.name)) out.add(f.name);
  return [...out];
}

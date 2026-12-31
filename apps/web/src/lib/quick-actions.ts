/**
 * The one map of SWG360's workspaces. The sidebar, the Apps page and the Quick
 * Action dock all read their categories from here, so the three never drift.
 *
 * The categories follow how a switchgear panel moves through the plant (ISA-95
 * level 3): watch the floor, measure it, plan and engineer the work, build it,
 * feed it with materials and tools, prove it, trace it, ship it, keep people
 * safe, and run the plant's master data.
 */
import {
  Gauge, ClipboardList, LayoutGrid, Clock, TabletSmartphone, Boxes, FlaskConical, BadgeCheck, ShieldAlert, GitBranch,
  BookOpen, Truck, HardHat, ScanEye, Table2, Network, ArrowLeftRight, Users, Bell, FolderKanban, FileStack, ListTree,
  GitPullRequest, MessageSquareWarning, Route, ListChecks, ClipboardCheck, TestTube2, Wrench, UserCog, Award, Factory,
  Package, Building2, Camera, Archive, CalendarClock, Cable, Map,
  PackageSearch, Flame, Cog, ClipboardSignature, ScanSearch, PackageCheck, BarChart3, Target, FileBarChart, Brain,
  ChartGantt, Tablet, Workflow, SlidersHorizontal, KeyRound, Box, Activity, Inbox, Grip, FilePlus2,
  Radar, CalendarRange, Hammer, ShieldCheck, Settings2, LineChart, Waypoints,
} from 'lucide-react';

import { AssistantGlyph } from '@/components/assistant/mark';

export interface QuickAction {
  label: string;
  href: string;
  icon: React.ElementType;
  tone: string;
  newTab?: boolean;
  /** Live count shown on the dock icon (a key of the sidebar's counts). */
  countKey?: string;
}
export interface QuickActionGroup { category: string; icon: React.ElementType; accent: string; actions: QuickAction[] }

/** The categories, in menu order. `key` is the English label (also the i18n key in 'nav'). */
export const NAV_CATEGORIES = {
  operations: { key: 'Live operations', icon: Radar, accent: 'text-emerald-500' },
  performance: { key: 'Performance & analytics', icon: BarChart3, accent: 'text-indigo-500' },
  planning: { key: 'Planning & engineering', icon: CalendarRange, accent: 'text-sky-500' },
  execution: { key: 'Production execution', icon: Hammer, accent: 'text-brand-500' },
  materials: { key: 'Materials & equipment', icon: Boxes, accent: 'text-orange-500' },
  quality: { key: 'Quality assurance', icon: ShieldCheck, accent: 'text-teal-500' },
  trace: { key: 'Traceability & records', icon: GitBranch, accent: 'text-violet-500' },
  shipping: { key: 'Shipping & delivery', icon: Truck, accent: 'text-amber-500' },
  safety: { key: 'Safety & AI', icon: HardHat, accent: 'text-rose-500' },
  admin: { key: 'Administration', icon: Settings2, accent: 'text-slate-500' },
} as const;

const C = NAV_CATEGORIES;
const group = (c: { key: string; icon: React.ElementType; accent: string }, actions: QuickAction[]): QuickActionGroup =>
  ({ category: c.key, icon: c.icon, accent: c.accent, actions });

/** The Apps page: every workspace and the most used record lists, in the sidebar's categories. */
export const QUICK_ACTION_GROUPS: QuickActionGroup[] = [
  group(C.operations, [
    { label: 'Main dashboard', href: '/cockpit', icon: Gauge, tone: 'text-emerald-600' },
    { label: 'Shop floor', href: '/shop-floor', icon: Factory, tone: 'text-emerald-700' },
    { label: 'Digital twin', href: '/twin', icon: Box, tone: 'text-teal-600' },
    { label: 'WIP board', href: '/wip', icon: LayoutGrid, tone: 'text-indigo-500' },
    { label: 'Waiting for me', href: '/inbox', icon: Inbox, tone: 'text-sky-600' },
  ]),
  group(C.performance, [
    { label: 'Department dashboards', href: '/dashboards', icon: BarChart3, tone: 'text-indigo-600' },
    { label: 'OEE', href: '/oee', icon: Activity, tone: 'text-emerald-700' },
    { label: 'KPIs', href: '/kpis', icon: Target, tone: 'text-emerald-600' },
    { label: 'Reports', href: '/reports', icon: FileBarChart, tone: 'text-sky-600' },
    { label: 'AI centre', href: '/insights', icon: Brain, tone: 'text-purple-600' },
    { label: 'AI chat assistant', href: '/assistant', icon: AssistantGlyph, tone: 'text-emerald-700' },
  ]),
  group(C.planning, [
    { label: 'Orders and planning', href: '/orders', icon: ClipboardList, tone: 'text-sky-600' },
    { label: 'Production schedule', href: '/schedule', icon: ChartGantt, tone: 'text-sky-600' },
    { label: 'Production preparation', href: '/preparation', icon: PackageSearch, tone: 'text-sky-700' },
    { label: 'Work cycle', href: '/cycle', icon: Waypoints, tone: 'text-emerald-700' },
    { label: 'Job journey', href: '/jobs', icon: Route, tone: 'text-indigo-600' },
    { label: 'Engineering changes', href: '/engineering/ecn', icon: GitPullRequest, tone: 'text-fuchsia-600' },
    { label: 'Projects', href: '/data/projects', icon: FolderKanban, tone: 'text-sky-500' },
    { label: 'Production orders', href: '/data/production-orders', icon: ClipboardList, tone: 'text-sky-700' },
    { label: 'Drawings & documents', href: '/data/documents', icon: FileStack, tone: 'text-violet-600' },
    { label: 'Design BOMs', href: '/data/design-boms', icon: ListTree, tone: 'text-violet-500' },
    { label: 'Technical queries', href: '/data/technical-queries', icon: MessageSquareWarning, tone: 'text-pink-600' },
    { label: 'Routings', href: '/data/routing-templates', icon: Workflow, tone: 'text-indigo-600' },
  ]),
  group(C.execution, [
    { label: 'Operator tablet', href: '/hub', icon: Tablet, tone: 'text-brand-500' },
    { label: 'Station terminal', href: '/station', icon: TabletSmartphone, tone: 'text-brand-600' },
    { label: 'Copper and busbar shop', href: '/copper', icon: Flame, tone: 'text-orange-700' },
    { label: 'Approvals and handover', href: '/approvals', icon: ClipboardSignature, tone: 'text-brand-700' },
    { label: 'Labour tracking', href: '/labour', icon: Clock, tone: 'text-amber-600' },
    { label: 'Employees', href: '/data/employees', icon: UserCog, tone: 'text-lime-700' },
    { label: 'Skills', href: '/data/employee-skills', icon: Award, tone: 'text-lime-600' },
    { label: 'Shifts', href: '/data/shifts', icon: CalendarClock, tone: 'text-yellow-600' },
  ]),
  group(C.materials, [
    { label: 'Materials & IQC', href: '/materials', icon: Boxes, tone: 'text-orange-600' },
    { label: 'Equipment and calibration', href: '/equipment', icon: Cog, tone: 'text-slate-700' },
    { label: 'Items', href: '/data/items', icon: Package, tone: 'text-orange-500' },
    { label: 'Tools & calibration', href: '/data/tools', icon: Wrench, tone: 'text-slate-600' },
  ]),
  group(C.quality, [
    { label: 'Integrated quality inspection', href: '/iqi', icon: ScanSearch, tone: 'text-teal-600' },
    { label: 'Test bay', href: '/test', icon: FlaskConical, tone: 'text-cyan-600' },
    { label: 'Factory acceptance', href: '/fat', icon: BadgeCheck, tone: 'text-emerald-600' },
    { label: 'Quality control centre', href: '/quality', icon: ShieldAlert, tone: 'text-rose-600' },
    { label: 'Quality analysis', href: '/quality/analytics', icon: LineChart, tone: 'text-emerald-600' },
    { label: 'Checkpoints', href: '/data/checkpoint-definitions', icon: ListChecks, tone: 'text-teal-600' },
    { label: 'Inspection & test plans', href: '/data/itps', icon: ClipboardCheck, tone: 'text-teal-700' },
    { label: 'Test plans', href: '/data/test-plans', icon: TestTube2, tone: 'text-cyan-600' },
  ]),
  group(C.trace, [
    { label: 'Genealogy', href: '/genealogy', icon: Workflow, tone: 'text-indigo-500' },
    { label: 'Trace search', href: '/trace', icon: GitBranch, tone: 'text-indigo-600' },
    { label: 'Data books', href: '/databook', icon: BookOpen, tone: 'text-emerald-700' },
  ]),
  group(C.shipping, [
    { label: 'Shipping preparation', href: '/shipping', icon: PackageCheck, tone: 'text-amber-700' },
    { label: 'Dispatch', href: '/dispatch', icon: Truck, tone: 'text-amber-600' },
    { label: 'Customers', href: '/data/customers', icon: Building2, tone: 'text-amber-700' },
  ]),
  group(C.safety, [
    { label: 'Permits, LOTO & alerts', href: '/safety', icon: HardHat, tone: 'text-rose-600' },
    { label: 'AI vision', href: '/vision', icon: ScanEye, tone: 'text-purple-600' },
    { label: 'Cameras', href: '/data/cameras', icon: Camera, tone: 'text-purple-500' },
  ]),
  group(C.admin, [
    { label: 'Plant readiness', href: '/admin', icon: SlidersHorizontal, tone: 'text-brand-600' },
    { label: 'Users and sign-in', href: '/admin/users', icon: Users, tone: 'text-blue-600' },
    { label: 'Roles and permissions', href: '/admin/roles', icon: KeyRound, tone: 'text-blue-700' },
    { label: 'Records', href: '/data', icon: Table2, tone: 'text-slate-600' },
    { label: 'Data model', href: '/data-model', icon: Network, tone: 'text-brand-700' },
    { label: 'Plant model', href: '/data/areas', icon: Factory, tone: 'text-emerald-700' },
    { label: 'ERP integration', href: '/integration', icon: ArrowLeftRight, tone: 'text-red-600' },
    { label: 'Integration endpoints', href: '/data/integration-endpoints', icon: Cable, tone: 'text-red-500' },
    { label: 'Retention policies', href: '/data/retention-policies', icon: Archive, tone: 'text-stone-600' },
    { label: 'Digital twin scenes', href: '/data/twin-scenes', icon: Map, tone: 'text-teal-600' },
    { label: 'Notifications', href: '/notifications', icon: Bell, tone: 'text-yellow-600' },
  ]),
];

/**
 * The Quick Action dock at the foot of every page: the dozen moves people make
 * all day, one per step of the panel's life. A thin divider separates the groups.
 * The full catalogue stays on the Apps page (first icon).
 */
export const DOCK_GROUPS: QuickAction[][] = [
  [
    { label: 'Apps', href: '/apps', icon: Grip, tone: 'text-brand-600' },
    { label: 'Waiting for me', href: '/inbox', icon: Inbox, tone: 'text-sky-500', countKey: 'inbox' },
  ],
  [
    { label: 'Main dashboard', href: '/cockpit', icon: Gauge, tone: 'text-emerald-500' },
    { label: 'Shop floor', href: '/shop-floor', icon: Factory, tone: 'text-emerald-600', newTab: true },
    { label: 'Digital twin', href: '/twin', icon: Box, tone: 'text-teal-500' },
  ],
  [
    { label: 'New job', href: '/orders?new=1', icon: FilePlus2, tone: 'text-sky-500' },
    { label: 'Orders and planning', href: '/orders', icon: ClipboardList, tone: 'text-sky-600', countKey: 'blockedOrders' },
    { label: 'Production schedule', href: '/schedule', icon: ChartGantt, tone: 'text-indigo-500' },
  ],
  [
    { label: 'Operator tablet', href: '/hub', icon: Tablet, tone: 'text-brand-500' },
    { label: 'Station terminal', href: '/station', icon: TabletSmartphone, tone: 'text-brand-600', countKey: 'openAndon' },
  ],
  [
    { label: 'Quality control centre', href: '/quality', icon: ShieldAlert, tone: 'text-rose-500', countKey: 'openNcrs' },
    { label: 'Test bay', href: '/test', icon: FlaskConical, tone: 'text-cyan-500' },
  ],
  [
    { label: 'OEE', href: '/oee', icon: Activity, tone: 'text-fuchsia-500' },
    { label: 'Dispatch', href: '/dispatch', icon: Truck, tone: 'text-amber-500' },
  ],
];

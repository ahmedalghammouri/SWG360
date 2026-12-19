/**
 * The app launcher's catalogue: every workspace and the most used record lists,
 * grouped the same way as the sidebar.
 */
import {
  Gauge, ClipboardList, LayoutGrid, Clock, TabletSmartphone, Boxes, FlaskConical, BadgeCheck, ShieldAlert, GitBranch,
  BookOpen, Truck, HardHat, ScanEye, Table2, Network, ArrowLeftRight, Users, Bell, FolderKanban, FileStack, ListTree,
  GitPullRequest, MessageSquareWarning, Route, ListChecks, ClipboardCheck, TestTube2, Wrench, UserCog, Award, Factory,
  Package, Building2, Camera, Archive, CalendarClock, Cable, Map,
  PackageSearch, Flame, Cog, ClipboardSignature, ScanSearch, PackageCheck, BarChart3, Target, FileBarChart, Brain,
  ChartGantt, Tablet, Workflow, SlidersHorizontal, KeyRound,
} from 'lucide-react';

export interface QuickAction { label: string; href: string; icon: React.ElementType; tone: string; newTab?: boolean }
export interface QuickActionGroup { category: string; icon: React.ElementType; accent: string; actions: QuickAction[] }

export const QUICK_ACTION_GROUPS: QuickActionGroup[] = [
  {
    category: 'Plan', icon: ClipboardList, accent: 'text-sky-500',
    actions: [
      { label: 'Main dashboard', href: '/cockpit', icon: Gauge, tone: 'text-emerald-600' },
      { label: 'Shop floor', href: '/shop-floor', icon: Factory, tone: 'text-emerald-700' },
      { label: 'Orders and planning', href: '/orders', icon: ClipboardList, tone: 'text-sky-600' },
      { label: 'Production preparation', href: '/preparation', icon: PackageSearch, tone: 'text-sky-700' },
      { label: 'Production schedule', href: '/schedule', icon: ChartGantt, tone: 'text-sky-600' },
      { label: 'WIP board', href: '/wip', icon: LayoutGrid, tone: 'text-indigo-500' },
      { label: 'Labour tracking', href: '/labour', icon: Clock, tone: 'text-amber-600' },
      { label: 'Projects', href: '/data/projects', icon: FolderKanban, tone: 'text-sky-500' },
      { label: 'Production orders', href: '/data/production-orders', icon: ClipboardList, tone: 'text-sky-700' },
    ],
  },
  {
    category: 'Engineering', icon: FileStack, accent: 'text-violet-500',
    actions: [
      { label: 'Drawings & documents', href: '/data/documents', icon: FileStack, tone: 'text-violet-600' },
      { label: 'Design BOMs', href: '/data/design-boms', icon: ListTree, tone: 'text-violet-500' },
      { label: 'Engineering changes', href: '/engineering/ecn', icon: GitPullRequest, tone: 'text-fuchsia-600' },
      { label: 'Technical queries', href: '/data/technical-queries', icon: MessageSquareWarning, tone: 'text-pink-600' },
      { label: 'Routings', href: '/data/routing-templates', icon: Route, tone: 'text-indigo-600' },
      { label: 'Checkpoints', href: '/data/checkpoint-definitions', icon: ListChecks, tone: 'text-teal-600' },
      { label: 'Inspection & test plans', href: '/data/itps', icon: ClipboardCheck, tone: 'text-teal-700' },
      { label: 'Test plans', href: '/data/test-plans', icon: TestTube2, tone: 'text-cyan-600' },
    ],
  },
  {
    category: 'Build', icon: TabletSmartphone, accent: 'text-brand-500',
    actions: [
      { label: 'Operator tablet', href: '/hub', icon: Tablet, tone: 'text-brand-500' },
      { label: 'Station terminal', href: '/station', icon: TabletSmartphone, tone: 'text-brand-600' },
      { label: 'Copper and busbar shop', href: '/copper', icon: Flame, tone: 'text-orange-700' },
      { label: 'Approvals and shift handover', href: '/approvals', icon: ClipboardSignature, tone: 'text-brand-700' },
      { label: 'Equipment and calibration', href: '/equipment', icon: Cog, tone: 'text-slate-700' },
      { label: 'Materials & IQC', href: '/materials', icon: Boxes, tone: 'text-orange-600' },
      { label: 'Items', href: '/data/items', icon: Package, tone: 'text-orange-500' },
      { label: 'Tools & calibration', href: '/data/tools', icon: Wrench, tone: 'text-slate-600' },
      { label: 'Employees', href: '/data/employees', icon: UserCog, tone: 'text-lime-700' },
      { label: 'Skills', href: '/data/employee-skills', icon: Award, tone: 'text-lime-600' },
      { label: 'Shifts', href: '/data/shifts', icon: CalendarClock, tone: 'text-yellow-600' },
    ],
  },
  {
    category: 'Prove', icon: BadgeCheck, accent: 'text-emerald-500',
    actions: [
      { label: 'Integrated quality inspection', href: '/iqi', icon: ScanSearch, tone: 'text-teal-600' },
      { label: 'Test bay', href: '/test', icon: FlaskConical, tone: 'text-cyan-600' },
      { label: 'Factory acceptance', href: '/fat', icon: BadgeCheck, tone: 'text-emerald-600' },
      { label: 'Quality control centre', href: '/quality', icon: ShieldAlert, tone: 'text-rose-600' },
      { label: 'Genealogy', href: '/genealogy', icon: Workflow, tone: 'text-indigo-500' },
      { label: 'Traceability', href: '/trace', icon: GitBranch, tone: 'text-indigo-600' },
      { label: 'Data books', href: '/databook', icon: BookOpen, tone: 'text-emerald-700' },
    ],
  },
  {
    category: 'Ship', icon: Truck, accent: 'text-amber-500',
    actions: [
      { label: 'Shipping preparation', href: '/shipping', icon: PackageCheck, tone: 'text-amber-700' },
      { label: 'Dispatch', href: '/dispatch', icon: Truck, tone: 'text-amber-600' },
      { label: 'Customers', href: '/data/customers', icon: Building2, tone: 'text-amber-700' },
    ],
  },
  {
    category: 'Performance', icon: BarChart3, accent: 'text-indigo-500',
    actions: [
      { label: 'Department dashboards', href: '/dashboards', icon: BarChart3, tone: 'text-indigo-600' },
      { label: 'KPIs', href: '/kpis', icon: Target, tone: 'text-emerald-600' },
      { label: 'OEE', href: '/oee', icon: Gauge, tone: 'text-emerald-700' },
      { label: 'Reports', href: '/reports', icon: FileBarChart, tone: 'text-sky-600' },
      { label: 'Insights', href: '/insights', icon: Brain, tone: 'text-purple-600' },
    ],
  },
  {
    category: 'Safety & AI', icon: HardHat, accent: 'text-rose-500',
    actions: [
      { label: 'Permits, LOTO & alerts', href: '/safety', icon: HardHat, tone: 'text-rose-600' },
      { label: 'AI vision', href: '/vision', icon: ScanEye, tone: 'text-purple-600' },
      { label: 'Cameras', href: '/data/cameras', icon: Camera, tone: 'text-purple-500' },
    ],
  },
  {
    category: 'Data', icon: Table2, accent: 'text-slate-500',
    actions: [
      { label: 'Records', href: '/data', icon: Table2, tone: 'text-slate-600' },
      { label: 'Data model', href: '/data-model', icon: Network, tone: 'text-brand-700' },
      { label: 'Plant model', href: '/data/areas', icon: Factory, tone: 'text-emerald-700' },
      { label: 'ERP integration', href: '/integration', icon: ArrowLeftRight, tone: 'text-red-600' },
      { label: 'Integration endpoints', href: '/data/integration-endpoints', icon: Cable, tone: 'text-red-500' },
      { label: 'Retention policies', href: '/data/retention-policies', icon: Archive, tone: 'text-stone-600' },
      { label: 'Digital twin scenes', href: '/data/twin-scenes', icon: Map, tone: 'text-teal-600' },
      { label: 'Administration', href: '/admin', icon: SlidersHorizontal, tone: 'text-brand-600' },
      { label: 'Users and sign-in', href: '/admin/users', icon: Users, tone: 'text-blue-600' },
      { label: 'Roles and permissions', href: '/admin/roles', icon: KeyRound, tone: 'text-blue-700' },
      { label: 'Notifications', href: '/notifications', icon: Bell, tone: 'text-yellow-600' },
    ],
  },
];

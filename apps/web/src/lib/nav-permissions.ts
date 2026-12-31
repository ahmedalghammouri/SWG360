/**
 * Central route → permission map for nav/route gating on the web client.
 *
 * A single source of truth: the sidebar filters items through `routePermission`,
 * and any page-level guard can reuse it. Matching is longest-prefix, so
 * `/production/oee` inherits `/production`'s permission unless a more specific
 * entry exists. Routes with no entry are treated as "always visible" (to any
 * signed-in platform user) — e.g. `/apps`, `/notifications`, profile pages.
 *
 * Keys must match the backend permission catalog (apps/api/prisma/seeds/rbac.ts).
 * The generic /data/<resource> pages are gated by the API per domain, and the
 * menu shows each domain only to holders of its read permission.
 */

// Longest-prefix wins. Order here is irrelevant; the matcher sorts by length.
const ROUTE_PERMISSIONS: Record<string, string | string[]> = {
  '/cockpit': 'cockpit:read',
  '/shop-floor': 'production:read',
  '/schedule': 'production:read',
  '/genealogy': 'trace:read',
  '/hub': 'station:operate',
  '/preparation': 'prep:read',
  '/copper': 'copper:read',
  '/approvals': 'production:read',
  '/equipment': 'equipment:read',
  '/iqi': 'quality:read',
  '/shipping': 'production:read',
  '/dashboards': 'cockpit:read',
  '/kpis': 'cockpit:read',
  '/oee': 'cockpit:read',
  '/reports': 'cockpit:read',
  '/insights': 'cockpit:read',
  '/assistant': 'assistant:use',
  '/wip': 'production:read',
  '/cycle': 'production:read',
  '/twin': 'production:read',
  '/hmi': 'production:read',
  '/orders': 'production:read',
  '/labour': 'workforce:read',
  '/station': 'station:operate',
  '/materials': 'materials:read',
  '/test': 'test:read',
  '/fat': 'test:read',
  '/quality': 'quality:read',
  '/engineering': 'engineering:read',
  '/trace': 'trace:read',
  '/databook': 'test:read',
  '/dispatch': 'test:read',
  '/safety': 'safety:read',
  '/vision': 'vision:read',
  '/integration': 'governance:read',
  '/data-model': 'datamodel:read',
  '/users': 'users:read',
  // Administration opens for anyone who manages a part of the plant; each section checks its own permission.
  '/admin': ['admin:read', 'plant:write', 'workforce:write', 'config:write', 'master:write', 'users:read', 'rbac:manage'],
  '/admin/plant': 'plant:read',
  '/admin/people': 'workforce:read',
  '/admin/process': 'config:read',
  '/admin/quality': 'config:read',
  '/admin/business': 'master:read',
  '/admin/users': 'users:read',
  '/admin/roles': 'rbac:manage',
  '/admin/modules': 'admin:read',
  '/notifications/rules': 'notifications:manage',
};

const SORTED_PREFIXES = Object.keys(ROUTE_PERMISSIONS).sort((a, b) => b.length - a.length);

/**
 * The permission required to view a route, or null when the route is ungated.
 * A list means any one of them opens the route.
 */
export function routePermission(href: string | undefined): string | string[] | null {
  if (!href) return null;
  for (const prefix of SORTED_PREFIXES) {
    if (href === prefix || href.startsWith(`${prefix}/`)) return ROUTE_PERMISSIONS[prefix];
  }
  return null;
}

type NavLike = {
  href?: string;
  section?: string;
  permission?: string | string[];
  children?: NavLike[];
};

/**
 * Prune a nav tree to what `has(permission)` allows:
 *  • a leaf (href, no children) is kept only if its route permission is granted;
 *  • a group is kept only if at least one descendant survives;
 *  • a section header is kept only if a real item follows it before the next section.
 */
export function filterNavByPermission<T extends NavLike>(items: T[], has: (perm: string | string[]) => boolean): T[] {
  const pruned: T[] = [];
  for (const item of items) {
    if (item.section) { pruned.push(item); continue; } // decide sections in the post-pass

    if (item.children?.length) {
      const kids = filterNavByPermission(item.children as T[], has);
      if (kids.length) pruned.push({ ...item, children: kids });
      continue;
    }

    const required = item.permission ?? routePermission(item.href);
    if (!required || has(required)) pruned.push(item);
  }

  // Drop section headers that ended up with no visible items beneath them
  // (i.e. the next entry is another section header, or the list ends).
  return pruned.filter((item, i) => {
    if (!item.section) return true;
    const next = pruned[i + 1];
    return !!next && !next.section;
  });
}

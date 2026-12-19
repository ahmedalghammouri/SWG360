/**
 * The two administrator roles hold every permission there is, including any
 * permission a later release adds, without anybody granting it.
 *
 * Every permission check in the API goes through `holds()` (or `isAdmin()` for
 * a role-based rule), so an administrator is never refused for a missing grant
 * or for not having the role a step names. Rules that are not about access stay
 * on for everyone: a unit on hold, a step waiting for its predecessor, and the
 * four-eyes rules (nobody verifies or approves their own work).
 *
 * SUPER_ADMIN works across the company's plants; FACTORY_ADMIN inside its own
 * plant (the tenant guard keeps that boundary).
 */
export const ADMIN_ROLES = ['SUPER_ADMIN', 'FACTORY_ADMIN'] as const;

export function isAdmin(role: string | null | undefined): boolean {
  return !!role && (ADMIN_ROLES as readonly string[]).includes(role);
}

/** Does this user hold the permission? Administrators hold every permission. */
export function holds(user: { role: string; permissions?: string[] | null } | null | undefined, permission: string): boolean {
  if (!user) return false;
  return isAdmin(user.role) || !!user.permissions?.includes(permission);
}

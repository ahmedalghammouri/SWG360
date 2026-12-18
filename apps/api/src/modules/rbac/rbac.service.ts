import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import type { UserRole } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { invalidatePermissionCache } from '../../common/rbac/permission-cache';
import { ALL_ROLES, FIXED_ROLES, ROLE_MATRIX } from '../../common/rbac/catalog';

/** Every role of the catalogue: the columns of the admin matrix. */
const ROLES: UserRole[] = ALL_ROLES;

@Injectable()
export class RbacService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The full permission catalog, grouped by category for the admin UI, with the
   * standard set of every role (so the screen can show what was changed) and how
   * many active users hold each role where the caller works.
   */
  async getCatalog(caller?: { enterpriseId: string; factoryId: string | null }) {
    const perms = await this.prisma.permission.findMany({
      // Catalogue order: areas appear as a person meets them (access, production ... administration).
      orderBy: [{ sortOrder: 'asc' }],
      select: { id: true, key: true, label: true, labelAr: true, description: true, category: true, resource: true, action: true },
    });
    const categories: { category: string; permissions: typeof perms }[] = [];
    for (const p of perms) {
      let bucket = categories.find((c) => c.category === p.category);
      if (!bucket) { bucket = { category: p.category, permissions: [] }; categories.push(bucket); }
      bucket.permissions.push(p);
    }
    const defaults: Record<string, string[]> = {};
    for (const role of ROLES) defaults[role] = [...new Set(ROLE_MATRIX[role])];

    const userCounts: Record<string, number> = {};
    if (caller) {
      const counts = await this.prisma.user.groupBy({
        by: ['role'],
        where: {
          enterpriseId: caller.enterpriseId, deletedAt: null, isActive: true,
          ...(caller.factoryId ? { OR: [{ factoryId: caller.factoryId }, { factoryId: null }] } : {}),
        },
        _count: { _all: true },
      });
      for (const c of counts) userCounts[c.role] = c._count._all;
    }
    return { roles: ROLES, fixedRoles: FIXED_ROLES, categories, total: perms.length, defaults, userCounts };
  }

  /** role → Set of granted permissionIds, as a plain map the UI can index. */
  async getMatrix(): Promise<Record<string, string[]>> {
    const grants = await this.prisma.rolePermission.findMany({
      select: { role: true, permissionId: true },
    });
    const matrix: Record<string, string[]> = {};
    for (const role of ROLES) matrix[role] = [];
    for (const g of grants) (matrix[g.role] ??= []).push(g.permissionId);
    return matrix;
  }

  /** Toggle a single (role, permission) grant. SUPER_ADMIN/FACTORY_ADMIN are not
   *  editable here — they always hold everything (guardrail against self-lockout). */
  async setGrant(role: UserRole, permissionId: string, granted: boolean) {
    this.assertEditable(role);
    const perm = await this.prisma.permission.findUnique({ where: { id: permissionId } });
    if (!perm) throw new NotFoundException('Permission not found');

    if (granted) {
      await this.prisma.rolePermission.upsert({
        where: { role_permissionId: { role, permissionId } },
        create: { role, permissionId },
        update: {},
      });
    } else {
      await this.prisma.rolePermission.deleteMany({ where: { role, permissionId } });
    }
    invalidatePermissionCache(role);
    return { role, permissionId, granted };
  }

  /** Replace a role's ENTIRE grant set with the given permission ids (bulk save). */
  async setRoleGrants(role: UserRole, permissionIds: string[]) {
    this.assertEditable(role);
    const valid = await this.prisma.permission.findMany({
      where: { id: { in: permissionIds } }, select: { id: true },
    });
    const ids = valid.map((v) => v.id);
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { role } }),
      this.prisma.rolePermission.createMany({
        data: ids.map((permissionId) => ({ role, permissionId })),
        skipDuplicates: true,
      }),
    ]);
    invalidatePermissionCache(role);
    return { role, count: ids.length };
  }

  /** Put a role back to the standard set it ships with. */
  async resetRole(role: UserRole) {
    this.assertEditable(role);
    const perms = await this.prisma.permission.findMany({ where: { key: { in: [...new Set(ROLE_MATRIX[role])] } }, select: { id: true } });
    return this.setRoleGrants(role, perms.map((p) => p.id));
  }

  private assertEditable(role: UserRole) {
    if (!ROLES.includes(role)) throw new NotFoundException('Role not found');
    if (FIXED_ROLES.includes(role)) {
      throw new ForbiddenException(`${role} permissions are fixed and cannot be edited`);
    }
  }
}

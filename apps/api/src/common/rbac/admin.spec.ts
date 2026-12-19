import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';

import { RbacGuard } from '../guards/rbac.guard';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { can } from '../../modules/mes/common';
import { holds, isAdmin } from './admin';
import { FIXED_ROLES, ROLE_MATRIX, PERMISSION_CATALOG } from './catalog';

function ctx(user: unknown, meta: Record<string, unknown>): { guard: RbacGuard; context: ExecutionContext } {
  const reflector = { getAllAndOverride: (key: string) => meta[key] } as unknown as Reflector;
  const context = {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
  return { guard: new RbacGuard(reflector), context };
}

describe('administrators hold every permission', () => {
  it('both admin roles are administrators, no other role is', () => {
    expect(isAdmin('SUPER_ADMIN')).toBe(true);
    expect(isAdmin('FACTORY_ADMIN')).toBe(true);
    for (const r of Object.keys(ROLE_MATRIX).filter((r) => !FIXED_ROLES.includes(r as never))) expect(isAdmin(r)).toBe(false);
    expect(isAdmin(undefined)).toBe(false);
  });

  it('an admin holds a permission that is not in its grants, even one added later', () => {
    for (const role of ['SUPER_ADMIN', 'FACTORY_ADMIN']) {
      expect(holds({ role, permissions: [] }, 'future:thing')).toBe(true);
      expect(can({ id: 'u', role, factoryId: 'F', permissions: [] }, 'quality:approve')).toBe(true);
    }
    expect(holds({ role: 'PLANNER', permissions: ['production:read'] }, 'quality:approve')).toBe(false);
    expect(holds({ role: 'PLANNER', permissions: ['production:read'] }, 'production:read')).toBe(true);
  });

  it('the default matrix gives both admin roles the whole catalogue', () => {
    const all = PERMISSION_CATALOG.map((p) => p.key).sort();
    expect([...ROLE_MATRIX.SUPER_ADMIN].sort()).toEqual(all);
    expect([...ROLE_MATRIX.FACTORY_ADMIN].sort()).toEqual(all);
  });

  it('the guard lets a FACTORY_ADMIN through a permission and a role it was never given', () => {
    const { guard, context } = ctx({ role: 'FACTORY_ADMIN', permissions: [] }, { [PERMISSIONS_KEY]: ['rbac:manage', 'not:yet:granted'], [ROLES_KEY]: ['HSE_OFFICER'] });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('the guard still refuses another role without the permission', () => {
    const { guard, context } = ctx({ role: 'PLANNER', permissions: ['production:read'] }, { [PERMISSIONS_KEY]: ['rbac:manage'] });
    expect(() => guard.canActivate(context)).toThrow('Insufficient permissions');
  });
});

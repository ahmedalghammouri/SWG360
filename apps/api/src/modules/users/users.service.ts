import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { Prisma, UserRole } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { resolveRolePermissions } from '../../common/rbac/permission-cache';
import { ALL_ROLES } from '../../common/rbac/catalog';

/** The signed-in caller, as the JWT strategy attaches it to the request. */
export interface Caller {
  id: string;
  enterpriseId: string;
  factoryId: string | null;
  role: string;
}

// Seniority rank per role — used to answer "who is at a level UNDER me?" so a
// manager/supervisor can assign job orders down the hierarchy but not sideways/up.
const ROLE_RANK: Record<UserRole, number> = {
  SUPER_ADMIN: 100,
  FACTORY_ADMIN: 90,
  PLANT_MANAGER: 80,
  MANAGEMENT: 75,
  PRODUCTION_MANAGER: 70,
  QUALITY_MANAGER: 70,
  MASTER_PLANNER: 62,
  DEPARTMENT_LEADER: 60,
  QUALITY_SUPERVISOR: 60,
  PRODUCTION_SUPERVISOR: 60,
  QUALITY_ENGINEER: 55,
  MATERIAL_PLANNER: 55,
  PLANNER: 55,
  DESIGN_ENGINEER: 55,
  TEST_ENGINEER: 55,
  HSE_OFFICER: 55,
  QC_INSPECTOR: 50,
  STOREKEEPER: 45,
  WAREHOUSE_COORDINATOR: 45,
  LOGISTICS: 45,
  OPERATOR: 40,
  VIEWER: 10,
};

/** Same rule as the self-service password change (auth/dto/change-password.dto.ts). */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*]).{8,}$/;
export const PASSWORD_HINT = 'Password needs at least 8 characters with an uppercase letter, a number and one of !@#$%^&*';
const PIN_RULE = /^\d{4,8}$/;
export const PIN_HINT = 'Signature PIN must be 4 to 8 digits';
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function assertPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || !PASSWORD_RULE.test(password)) throw new BadRequestException(PASSWORD_HINT);
}
export function assertPin(pin: unknown): asserts pin is string {
  if (typeof pin !== 'string' || !PIN_RULE.test(pin)) throw new BadRequestException(PIN_HINT);
}

/** What a list or a user card shows. Never a hash, a secret or a reset token. */
const PUBLIC_SELECT = {
  id: true, name: true, nameAr: true, email: true, role: true,
  department: true, jobTitle: true, phone: true, language: true,
  isActive: true, lastLoginAt: true, createdAt: true, deletedAt: true, lockedAt: true,
  avatarUrl: true, factoryId: true, badgeNo: true,
  factory: { select: { code: true, name: true, nameAr: true } },
  employee: { select: { id: true, employeeNo: true, name: true, nameAr: true } },
} satisfies Prisma.UserSelect;

/**
 * Drop every credential from a full user row, and say whether a signature PIN is set.
 * Safe to apply twice: a row that was already cleaned keeps what it says about the PIN.
 */
export function safeUser<T extends Record<string, unknown>>(user: T) {
  const { passwordHash, pinHash, mfaSecret, passwordResetToken, passwordResetExpiry, ...safe } = user;
  void passwordHash; void mfaSecret; void passwordResetToken; void passwordResetExpiry;
  return { ...safe, hasPin: 'pinHash' in user ? !!pinHash : (user as { hasPin?: unknown }).hasPin === true };
}

export interface UserInput {
  email?: string;
  name?: string;
  nameAr?: string | null;
  role?: string;
  department?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  language?: string;
  isActive?: boolean;
  factoryId?: string | null;
  badgeNo?: string | null;
  /** Link the login to an employee record of the plant (null removes the link). */
  employeeId?: string | null;
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Users the caller may assign work (e.g. a job order) to: everyone in the
   * caller's factory whose role rank is strictly BELOW the caller's — so a
   * Production Manager/Supervisor can pick any operator (and other sub-roles)
   * without needing full user-management access. SUPER_ADMIN (no factory) sees
   * every active user. Returns lightweight rows for a picker.
   */
  async findAssignable(factoryId: string | null, callerRole: string) {
    const callerRank = ROLE_RANK[callerRole as UserRole] ?? 0;
    // Roles that sit below the caller in the hierarchy.
    const belowRoles = (Object.keys(ROLE_RANK) as UserRole[]).filter(
      (r) => ROLE_RANK[r] < callerRank,
    );
    if (belowRoles.length === 0) return [];

    const users = await this.prisma.user.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        role: { in: belowRoles },
        ...(factoryId ? { factoryId } : {}),
      },
      select: { id: true, name: true, role: true, jobTitle: true, department: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
    return users;
  }

  // ───────────────────────────────────────────────────────────── scope and rules

  /**
   * Whoever can sign in to the caller's plant: its own users, plus the enterprise
   * administrators, who belong to no single plant. Without a plant context the
   * caller sees the whole enterprise. (Kept under AND so a search can add its own OR.)
   */
  private scope(caller: Caller): Prisma.UserWhereInput {
    if (!caller.factoryId) return { enterpriseId: caller.enterpriseId };
    return { enterpriseId: caller.enterpriseId, AND: [{ OR: [{ factoryId: caller.factoryId }, { factoryId: null }] }] };
  }

  /** Roles the caller may give or take away. Nobody can hand out more than they hold. */
  assignableRoles(caller: Caller): UserRole[] {
    if (caller.role === 'SUPER_ADMIN') return ALL_ROLES;
    if (caller.role === 'FACTORY_ADMIN') return ALL_ROLES.filter((r) => r !== 'SUPER_ADMIN');
    const rank = ROLE_RANK[caller.role as UserRole] ?? 0;
    return ALL_ROLES.filter((r) => ROLE_RANK[r] < rank);
  }

  private assertMayManageRole(caller: Caller, role: string) {
    if (!ALL_ROLES.includes(role as UserRole)) throw new BadRequestException(`Unknown role ${role}`);
    if (!this.assignableRoles(caller).includes(role as UserRole)) {
      throw new ForbiddenException(`Your role cannot manage a ${role} user`);
    }
  }

  /** The target user, inside the caller's scope and within the caller's reach. */
  private async target(caller: Caller, id: string, opts: { removed?: boolean } = {}) {
    const user = await this.prisma.user.findFirst({ where: { id, ...this.scope(caller), ...(opts.removed ? {} : { deletedAt: null }) } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** A plant must keep at least one administrator who can still sign in. */
  private async assertNotLastAdmin(user: { id: string; role: UserRole; factoryId: string | null; enterpriseId: string }) {
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'FACTORY_ADMIN') return;
    const others = await this.prisma.user.count({
      where: {
        id: { not: user.id }, deletedAt: null, isActive: true, enterpriseId: user.enterpriseId,
        OR: [{ role: 'SUPER_ADMIN' }, ...(user.factoryId ? [{ role: 'FACTORY_ADMIN' as UserRole, factoryId: user.factoryId }] : [])],
      },
    });
    if (!others) throw new ConflictException('This is the last administrator who can sign in. Add another administrator first');
  }

  // ───────────────────────────────────────────────────────────── reads

  async findAll(caller: Caller, filters: {
    search?: string; role?: string; status?: string; page?: number; limit?: number;
  }) {
    const { search, role, status } = filters;
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(200, Math.max(1, filters.limit ?? 20));
    if (role && !ALL_ROLES.includes(role as UserRole)) throw new BadRequestException(`Unknown role ${role}`);

    const base: Prisma.UserWhereInput = this.scope(caller);
    const where: Prisma.UserWhereInput = {
      ...base,
      ...(status === 'removed' ? { deletedAt: { not: null } } : { deletedAt: null }),
      ...(status === 'active' ? { isActive: true } : {}),
      ...(status === 'inactive' ? { isActive: false } : {}),
      ...(status === 'nopin' ? { isActive: true, pinHash: null } : {}),
      ...(role ? { role: role as UserRole } : {}),
      ...(search ? {
        OR: [
          { name: { contains: search, mode: 'insensitive' as const } },
          { nameAr: { contains: search, mode: 'insensitive' as const } },
          { email: { contains: search, mode: 'insensitive' as const } },
          { department: { contains: search, mode: 'insensitive' as const } },
        ],
      } : {}),
    };

    const [total, rows, active, inactive, removed, withoutPin] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: { ...PUBLIC_SELECT, pinHash: true },
        orderBy: { name: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where: { ...base, deletedAt: null, isActive: true } }),
      this.prisma.user.count({ where: { ...base, deletedAt: null, isActive: false } }),
      this.prisma.user.count({ where: { ...base, deletedAt: { not: null } } }),
      this.prisma.user.count({ where: { ...base, deletedAt: null, isActive: true, pinHash: null } }),
    ]);

    const data = rows.map(({ pinHash, ...u }) => ({ ...u, hasPin: !!pinHash }));
    return {
      data, total, page, limit,
      summary: { active, inactive, removed, withoutPin },
      assignableRoles: this.assignableRoles(caller),
    };
  }

  /** The caller's own profile, with the permission set that drives the menus. */
  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        factory: { select: { id: true, code: true, name: true, nameAr: true, color: true } },
        enterprise: { select: { id: true, code: true, name: true } },
        employee: { select: { id: true, employeeNo: true, name: true, nameAr: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    // The role's live permission-key set drives frontend nav/route gating.
    const permissions = await resolveRolePermissions(this.prisma, user.role);
    return { ...safeUser(user), permissions };
  }

  /** Another user's card, for people who administer users. */
  async findOne(caller: Caller, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, ...this.scope(caller) },
      select: { ...PUBLIC_SELECT, pinHash: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const { pinHash, ...rest } = user;
    return { ...rest, hasPin: !!pinHash };
  }

  // ───────────────────────────────────────────────────────────── writes

  async create(caller: Caller, body: UserInput & { password?: string; pin?: string | null }) {
    const email = (body.email ?? '').trim().toLowerCase();
    if (!EMAIL_RULE.test(email)) throw new BadRequestException('Enter a valid email address');
    const name = (body.name ?? '').trim();
    if (!name) throw new BadRequestException('Name is required');
    const role = body.role ?? 'OPERATOR';
    this.assertMayManageRole(caller, role);
    assertPassword(body.password);
    if (body.pin != null && body.pin !== '') assertPin(body.pin);

    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists?.deletedAt) throw new ConflictException('A removed user already has this email. Restore that user instead');
    if (exists) throw new ConflictException('Email already registered');

    // An enterprise admin places the user; everyone else creates inside their own plant.
    const factoryId = role === 'SUPER_ADMIN' ? null
      : caller.role === 'SUPER_ADMIN' && body.factoryId !== undefined ? body.factoryId
      : caller.factoryId;
    if (role !== 'SUPER_ADMIN' && !factoryId) throw new BadRequestException('Choose the plant this user works in');
    if (factoryId && !(await this.prisma.factory.count({ where: { id: factoryId, enterpriseId: caller.enterpriseId } }))) {
      throw new BadRequestException('Plant not found');
    }

    const user = await this.prisma.user.create({
      data: {
        enterpriseId: caller.enterpriseId,
        factoryId,
        email,
        name,
        nameAr: body.nameAr?.trim() || null,
        role: role as UserRole,
        department: body.department?.trim() || null,
        jobTitle: body.jobTitle?.trim() || null,
        phone: body.phone?.trim() || null,
        badgeNo: body.badgeNo?.trim() || null,
        language: body.language === 'ar' ? 'ar' : body.language === 'en' ? 'en' : role === 'OPERATOR' ? 'ar' : 'en',
        passwordHash: await bcrypt.hash(body.password, 12),
        pinHash: body.pin ? await bcrypt.hash(body.pin, 10) : null,
      },
    });
    if (body.employeeId) await this.linkEmployee(user.id, user.factoryId, body.employeeId);
    return this.findOne(caller, user.id);
  }

  async update(caller: Caller, id: string, body: UserInput) {
    const user = await this.target(caller, id);
    // Both the role the user has now and the one asked for must be within reach.
    this.assertMayManageRole(caller, user.role);

    const data: Prisma.UserUncheckedUpdateInput = {};
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) throw new BadRequestException('Name is required');
      data.name = name;
    }
    for (const k of ['nameAr', 'department', 'jobTitle', 'phone', 'badgeNo'] as const) {
      if (body[k] !== undefined) data[k] = body[k] == null ? null : String(body[k]).trim() || null;
    }
    if (body.language !== undefined) {
      if (body.language !== 'en' && body.language !== 'ar') throw new BadRequestException('Language must be en or ar');
      data.language = body.language;
    }
    if (body.email !== undefined) {
      const email = String(body.email).trim().toLowerCase();
      if (!EMAIL_RULE.test(email)) throw new BadRequestException('Enter a valid email address');
      if (email !== user.email) {
        if (await this.prisma.user.count({ where: { email, id: { not: id } } })) throw new ConflictException('Email already registered');
        data.email = email;
      }
    }
    if (body.role !== undefined && body.role !== user.role) {
      if (id === caller.id) throw new ForbiddenException('You cannot change your own role');
      this.assertMayManageRole(caller, body.role);
      await this.assertNotLastAdmin(user);
      data.role = body.role as UserRole;
      if (body.role === 'SUPER_ADMIN') data.factoryId = null;
      else if (!user.factoryId && !body.factoryId) {
        // An enterprise administrator who becomes a plant user joins the plant the change is made in.
        if (!caller.factoryId) throw new BadRequestException('Choose the plant this user works in');
        data.factoryId = caller.factoryId;
      }
    }
    if (body.isActive !== undefined && !!body.isActive !== user.isActive) {
      if (!body.isActive) {
        if (id === caller.id) throw new ForbiddenException('You cannot deactivate your own account');
        await this.assertNotLastAdmin(user);
      }
      data.isActive = !!body.isActive;
      if (body.isActive) { data.failedLoginAttempts = 0; data.lockedAt = null; }
    }
    if (body.factoryId !== undefined && body.factoryId !== user.factoryId) {
      if (caller.role !== 'SUPER_ADMIN') throw new ForbiddenException('Only an enterprise administrator can move a user to another plant');
      if (body.factoryId && !(await this.prisma.factory.count({ where: { id: body.factoryId, enterpriseId: caller.enterpriseId } }))) {
        throw new BadRequestException('Plant not found');
      }
      data.factoryId = body.factoryId;
    }

    if (Object.keys(data).length) await this.prisma.user.update({ where: { id }, data });
    if (body.employeeId !== undefined) {
      const factoryId = (data.factoryId as string | null | undefined) ?? user.factoryId;
      await this.linkEmployee(id, factoryId, body.employeeId);
    }
    // A role or status change takes effect now, not when the token expires.
    if (data.role !== undefined || data.isActive === false) await this.revokeSessions(id);
    return this.findOne(caller, id);
  }

  /** One login per employee record: moves the link, never duplicates it. */
  private async linkEmployee(userId: string, factoryId: string | null, employeeId: string | null) {
    const current = await this.prisma.employee.findFirst({ where: { userId } });
    if (!employeeId) {
      if (current) await this.prisma.employee.update({ where: { id: current.id }, data: { userId: null } });
      return;
    }
    if (current?.id === employeeId) return;
    const emp = await this.prisma.employee.findFirst({ where: { id: employeeId, ...(factoryId ? { factoryId } : {}) } });
    if (!emp) throw new BadRequestException('Employee record not found in this plant');
    if (emp.userId && emp.userId !== userId) throw new ConflictException('This employee record already has a login');
    await this.prisma.$transaction([
      ...(current ? [this.prisma.employee.update({ where: { id: current.id }, data: { userId: null } })] : []),
      this.prisma.employee.update({ where: { id: emp.id }, data: { userId } }),
    ]);
  }

  /** Self-service profile update — only safe, user-owned fields (never role/isActive/factory). */
  /** The signed-in user edits their own profile: contact details, language and notification choices only. */
  async updateProfile(id: string, data: {
    name?: string; nameAr?: string; department?: string; jobTitle?: string;
    phone?: string; language?: string; timezone?: string;
    notifyEmail?: boolean; notifyWhatsapp?: boolean; notifySMS?: boolean;
  }) {
    const allowed: Record<string, unknown> = {};
    const text = (key: 'name' | 'nameAr' | 'department' | 'jobTitle' | 'phone', max: number, required = false) => {
      if (data?.[key] === undefined) return;
      const v = String(data[key] ?? '').trim().slice(0, max);
      if (required && v.length < 2) throw new BadRequestException('Name is required');
      allowed[key] = v || null;
    };
    text('name', 120, true); text('nameAr', 120); text('department', 80); text('jobTitle', 120); text('phone', 40);
    if (data?.language !== undefined) {
      if (data.language !== 'en' && data.language !== 'ar') throw new BadRequestException('Language must be English or Arabic');
      allowed.language = data.language;
    }
    if (data?.timezone !== undefined) {
      const tz = String(data.timezone).trim();
      try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); } catch { throw new BadRequestException('Time zone is not valid'); }
      allowed.timezone = tz;
    }
    for (const key of ['notifyEmail', 'notifyWhatsapp', 'notifySMS'] as const) {
      if (data?.[key] !== undefined) allowed[key] = data[key] === true || (data[key] as unknown) === 'true';
    }
    const user = await this.prisma.user.update({ where: { id }, data: allowed });
    return safeUser(user);
  }

  /** The signed-in user sets or changes their own signature PIN, proving who they are with the password. */
  async setOwnPin(id: string, currentPassword: unknown, pin: unknown) {
    assertPin(pin);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.user.update({ where: { id }, data: { pinHash: await bcrypt.hash(pin, 10) } });
    return { hasPin: true };
  }

  /** An administrator gives a user a new password; every open session of that user ends. */
  async resetPassword(caller: Caller, id: string, password: unknown) {
    const user = await this.target(caller, id);
    this.assertMayManageRole(caller, user.role);
    assertPassword(password);
    await this.prisma.user.update({
      where: { id },
      data: {
        passwordHash: await bcrypt.hash(password, 12), passwordChangedAt: new Date(),
        passwordResetToken: null, passwordResetExpiry: null, failedLoginAttempts: 0, lockedAt: null,
      },
    });
    await this.revokeSessions(id);
    return { ok: true };
  }

  /** An administrator sets or clears a user's signature PIN (the user can change it afterwards). */
  async setPin(caller: Caller, id: string, pin: unknown) {
    const user = await this.target(caller, id);
    this.assertMayManageRole(caller, user.role);
    if (pin == null || pin === '') {
      await this.prisma.user.update({ where: { id }, data: { pinHash: null } });
      return { hasPin: false };
    }
    assertPin(pin);
    await this.prisma.user.update({ where: { id }, data: { pinHash: await bcrypt.hash(pin, 10) } });
    return { hasPin: true };
  }

  /** Clear a lock placed after repeated wrong passwords. */
  async unlock(caller: Caller, id: string) {
    const user = await this.target(caller, id);
    this.assertMayManageRole(caller, user.role);
    await this.prisma.user.update({ where: { id }, data: { failedLoginAttempts: 0, lockedAt: null } });
    return { ok: true };
  }

  /**
   * Remove a user from the plant. The row stays (signatures, audit trail and
   * records keep pointing at a real person) but the account can no longer sign in.
   */
  async remove(caller: Caller, id: string) {
    const user = await this.target(caller, id);
    if (id === caller.id) throw new ForbiddenException('You cannot remove your own account');
    this.assertMayManageRole(caller, user.role);
    await this.assertNotLastAdmin(user);
    await this.prisma.user.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    await this.linkEmployee(id, user.factoryId, null);
    await this.revokeSessions(id);
    return { ok: true };
  }

  /** Bring a removed user back: the account can sign in again with its old password. */
  async restore(caller: Caller, id: string) {
    const user = await this.target(caller, id, { removed: true });
    this.assertMayManageRole(caller, user.role);
    if (!user.deletedAt) return this.findOne(caller, id);
    await this.prisma.user.update({ where: { id }, data: { deletedAt: null, isActive: true, failedLoginAttempts: 0, lockedAt: null } });
    return this.findOne(caller, id);
  }

  private async revokeSessions(userId: string) {
    await this.prisma.userSession.updateMany({ where: { userId }, data: { isRevoked: true } });
  }
}

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { holds } from '../../common/rbac/admin';

export interface Actor {
  id: string;
  name?: string | null;
  role: string;
  factoryId: string | null;
  permissions?: string[];
}

/** Workflows act inside one factory; a SUPER_ADMIN must pick one first. */
export function factoryOf(user: Actor): string {
  if (!user.factoryId) throw new BadRequestException('Select a factory to work in');
  return user.factoryId;
}

export function can(user: Actor, permission: string): boolean {
  return holds(user, permission);
}

export function requirePermission(user: Actor, permission: string) {
  if (!can(user, permission)) throw new ForbiddenException(`Missing permission ${permission}`);
}

type CountDelegate = { count: (a: unknown) => Promise<number>; findFirst: (a: unknown) => Promise<Record<string, unknown> | null> };

/**
 * Next human-readable number in a factory, e.g. NCR-0417. Numbers are
 * per factory and per prefix; callers retry on the unique index if two
 * people raise the same kind of record in the same millisecond.
 */
export async function nextNo(
  prisma: PrismaService | Prisma.TransactionClient,
  delegate: string,
  field: string,
  factoryId: string,
  prefix: string,
  width = 4,
): Promise<string> {
  const d = (prisma as unknown as Record<string, CountDelegate>)[delegate];
  const where = { factoryId, [field]: { startsWith: `${prefix}-` } };
  // The highest number in use, not only the count: imported or loaded records may have left gaps.
  const [n, last] = await Promise.all([d.count({ where }), d.findFirst({ where, orderBy: { [field]: 'desc' }, select: { [field]: true } })]);
  const m = typeof last?.[field] === 'string' ? /^(\d+)/.exec(String(last[field]).slice(prefix.length + 1)) : null;
  const top = Math.max(n, m ? Number(m[1]) : 0);
  return `${prefix}-${String(top + 1).padStart(width, '0')}`;
}

export const minutesBetween = (a: Date, b: Date) => Math.max(0, (b.getTime() - a.getTime()) / 60000);

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** A result against limits: PASS inside [lower, upper], FAIL outside. */
export function judge(value: number, lower: number | null | undefined, upper: number | null | undefined): 'PASS' | 'FAIL' {
  if (lower != null && value < lower) return 'FAIL';
  if (upper != null && value > upper) return 'FAIL';
  return 'PASS';
}

/** Statuses a panel reaches only through their own flow; recompute keeps them. */
export const ACTIVE_HOLD = { status: 'ACTIVE' as const };

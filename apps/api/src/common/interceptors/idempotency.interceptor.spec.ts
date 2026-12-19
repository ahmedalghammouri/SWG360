import { ConflictException, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { firstValueFrom, defer, of, throwError } from 'rxjs';

import { eventNow, MAX_HELD_HOURS, readOccurredAt } from '../event-time';
import { IdempotencyInterceptor } from './idempotency.interceptor';

/** client_actions in memory, with the unique key the database enforces. */
function fakePrisma() {
  const rows = new Map<string, Record<string, unknown>>();
  const clientAction = {
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      if (rows.has(data.key as string)) throw new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' });
      const row = { ...data, status: null, response: null, createdAt: new Date() };
      rows.set(data.key as string, row);
      return row;
    }),
    findUnique: jest.fn(async ({ where }: { where: { key: string } }) => rows.get(where.key) ?? null),
    update: jest.fn(async ({ where, data }: { where: { key: string }; data: Record<string, unknown> }) => {
      const row = { ...rows.get(where.key), ...data };
      rows.set(where.key, row);
      return row;
    }),
    deleteMany: jest.fn(async ({ where }: { where: { key?: string; status?: null } }) => {
      if (where.key && rows.get(where.key)?.status === null) { rows.delete(where.key); return { count: 1 }; }
      return { count: 0 };
    }),
  };
  return { rows, prisma: { clientAction } };
}

function ctx(headers: Record<string, string>, user = { id: 'u1', factoryId: 'f1' }, path = '/api/v1/production/operations/op1/start') {
  const res = { headers: {} as Record<string, string>, setHeader(k: string, v: string) { this.headers[k] = v; } };
  const req = { method: 'POST', originalUrl: path, url: path, headers, user };
  return {
    res,
    context: { getType: () => 'http', switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ExecutionContext,
  };
}

describe('IdempotencyInterceptor', () => {
  it('does the work once and answers a resend with the first answer', async () => {
    const { prisma } = fakePrisma();
    const icpt = new IdempotencyInterceptor(prisma as never);
    let runs = 0;
    const next: CallHandler = { handle: () => defer(() => { runs += 1; return of({ ok: true, run: runs }); }) };

    const a = ctx({ 'x-idempotency-key': 'tab-0001-aaaa' });
    expect(await firstValueFrom(icpt.intercept(a.context, next))).toEqual({ ok: true, run: 1 });
    const b = ctx({ 'x-idempotency-key': 'tab-0001-aaaa' });
    expect(await firstValueFrom(icpt.intercept(b.context, next))).toEqual({ ok: true, run: 1 });
    expect(runs).toBe(1);
    expect(b.res.headers['Idempotent-Replayed']).toBe('true');
  });

  it('keeps nothing for a refused action, so it can be tried again', async () => {
    const { prisma, rows } = fakePrisma();
    const icpt = new IdempotencyInterceptor(prisma as never);
    const refuse: CallHandler = { handle: () => throwError(() => new ConflictException('On hold')) };
    await expect(firstValueFrom(icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0002-bbbb' }).context, refuse))).rejects.toThrow('On hold');
    expect(rows.size).toBe(0);
    const ok: CallHandler = { handle: () => of({ ok: true }) };
    expect(await firstValueFrom(icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0002-bbbb' }).context, ok))).toEqual({ ok: true });
  });

  it('refuses an id that was used by another person or for another action', async () => {
    const { prisma } = fakePrisma();
    const icpt = new IdempotencyInterceptor(prisma as never);
    const ok: CallHandler = { handle: () => of({ ok: true }) };
    await firstValueFrom(icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0003-cccc' }).context, ok));
    await expect(firstValueFrom(icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0003-cccc' }, { id: 'u2', factoryId: 'f1' }).context, ok))).rejects.toThrow('already used');
    await expect(firstValueFrom(icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0003-cccc' }, undefined, '/api/v1/production/operations/op1/complete').context, ok))).rejects.toThrow('already used');
  });

  it('leaves requests without an action id alone', async () => {
    const { prisma } = fakePrisma();
    const icpt = new IdempotencyInterceptor(prisma as never);
    let runs = 0;
    const next: CallHandler = { handle: () => defer(() => of(++runs)) };
    await firstValueFrom(icpt.intercept(ctx({}).context, next));
    await firstValueFrom(icpt.intercept(ctx({}).context, next));
    expect(runs).toBe(2);
    expect(prisma.clientAction.create).not.toHaveBeenCalled();
  });

  it('gives the handler the time the operator tapped', async () => {
    const { prisma } = fakePrisma();
    const icpt = new IdempotencyInterceptor(prisma as never);
    const tapped = new Date(Date.now() - 25 * 60_000);
    let seen: Date | null = null;
    const next: CallHandler = { handle: () => defer(async () => { await Promise.resolve(); seen = eventNow(); return { ok: true }; }) };
    await firstValueFrom(icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0004-dddd', 'x-occurred-at': tapped.toISOString() }).context, next));
    expect(seen).toEqual(tapped);
    // outside the request the clock is the server's again
    expect(Math.abs(+eventNow() - Date.now())).toBeLessThan(1000);
  });

  it('refuses an action kept on the tablet for longer than a shift', () => {
    const { prisma } = fakePrisma();
    const icpt = new IdempotencyInterceptor(prisma as never);
    const old = new Date(Date.now() - (MAX_HELD_HOURS + 1) * 3_600_000).toISOString();
    expect(() => icpt.intercept(ctx({ 'x-idempotency-key': 'tab-0005-eeee', 'x-occurred-at': old }).context, { handle: () => of(1) })).toThrow(ConflictException);
  });
});

describe('readOccurredAt', () => {
  const now = new Date('2026-12-19T08:00:00Z');
  it('books a kept action at its tap, by how long the tablet held it', () => {
    // the tablet's clock is 3 minutes behind; it held the action 25 minutes
    expect(readOccurredAt('2026-12-19T07:32:00Z', '2026-12-19T07:57:00Z', now)).toEqual(new Date('2026-12-19T07:35:00Z'));
    expect(readOccurredAt('2026-12-19T07:30:00Z', undefined, now)).toEqual(new Date('2026-12-19T07:30:00Z'));
  });
  it('keeps the server clock without a tap time, and for a tap time in the future', () => {
    expect(readOccurredAt(undefined, undefined, now)).toBeNull();
    expect(readOccurredAt('not a date', undefined, now)).toBeNull();
    expect(readOccurredAt('2026-12-19T08:05:00Z', undefined, now)).toEqual(now);
  });
  it('says too-old past a shift', () => {
    expect(readOccurredAt('2026-12-18T19:00:00Z', undefined, now)).toBe('too-old');
    expect(readOccurredAt('2026-12-18T19:00:00Z', '2026-12-19T07:59:00Z', now)).toBe('too-old');
  });
});

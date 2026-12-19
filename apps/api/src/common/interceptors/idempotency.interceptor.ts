import {
  BadRequestException, CallHandler, ConflictException, ExecutionContext, Injectable, Logger, NestInterceptor, UnprocessableEntityException,
} from '@nestjs/common';
import { type ClientAction, Prisma } from '@prisma/client';
import { defer, from, Observable, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';

import { PrismaService } from '../../database/prisma.service';
import { MAX_HELD_HOURS, readOccurredAt, withEventTime } from '../event-time';
import { say, word } from '../say';

/** Header names, lower case as Node gives them. */
export const IDEMPOTENCY_HEADER = 'x-idempotency-key';
export const OCCURRED_AT_HEADER = 'x-occurred-at';
export const SENT_AT_HEADER = 'x-sent-at';
const KEY_SHAPE = /^[A-Za-z0-9_-]{8,100}$/;
/** How long an answer is kept for a resend. A tablet holds an action one shift at most. */
const KEEP_DAYS = 14;

/**
 * Exactly-once shop-floor actions.
 *
 * The operator tablet sends every action with an id it made when the operator
 * tapped (`X-Idempotency-Key`). When the network drops, the tablet keeps the
 * action and sends it again later; when only the answer was lost, the server
 * has already done the work. So the first request with an id does the work and
 * keeps its answer; a resend with the same id gets that answer back and changes
 * nothing (no second labour segment, torque attempt or scan).
 *
 * A refused action keeps nothing: the reason goes back to the tablet, and the
 * operator may try the same action again once the cause is fixed.
 *
 * Registered before the audit interceptor, so a resend is not audited twice.
 * Requests without the header are untouched.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Idempotency');
  private lastSweep = 0;

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<{
      method: string; originalUrl?: string; url: string; headers: Record<string, string | string[] | undefined>;
      user?: { id?: string; factoryId?: string | null }; factoryId?: string | null;
    }>();
    const res = context.switchToHttp().getResponse<{ setHeader?: (k: string, v: string) => void }>();
    const raw = req.headers[IDEMPOTENCY_HEADER];
    const key = Array.isArray(raw) ? raw[0] : raw;
    if (!key || req.method === 'GET' || !req.user?.id) return next.handle();
    if (!KEY_SHAPE.test(key)) throw new BadRequestException(word('The action id is not valid'));

    const occurred = readOccurredAt(req.headers[OCCURRED_AT_HEADER], req.headers[SENT_AT_HEADER]);
    if (occurred === 'too-old') {
      throw new ConflictException(say`This action was kept on the tablet for more than ${MAX_HELD_HOURS} hours; ask your supervisor to record it`);
    }
    const userId = req.user.id;
    const path = (req.originalUrl ?? req.url).split('?')[0];
    const method = req.method;

    return from(this.claim(key, { userId, method, path, factoryId: req.factoryId ?? req.user.factoryId ?? null, occurredAt: occurred })).pipe(
      mergeMap((prior) => {
        if (prior) {
          if (prior.userId !== userId || prior.path !== path || prior.method !== method) {
            return throwError(() => new UnprocessableEntityException(word('This action id was already used for another action')));
          }
          if (prior.status == null) return throwError(() => new ConflictException(word('This action is still being saved; try again in a moment')));
          res.setHeader?.('Idempotent-Replayed', 'true');
          return of(prior.response);
        }
        // The handler and everything it awaits see the tablet's time (common/event-time.ts).
        const work = new Observable<unknown>((sub) => withEventTime(occurred, () => next.handle().subscribe(sub)));
        return work.pipe(
          mergeMap((answer) => defer(() => this.keep(key, answer)).pipe(mergeMap(() => of(answer)))),
          catchError((e: unknown) => defer(() => this.release(key)).pipe(mergeMap(() => throwError(() => e)))),
        );
      }),
    );
  }

  /** Takes the id for this request; returns the earlier record when the id is already taken. */
  private async claim(key: string, d: { userId: string; method: string; path: string; factoryId: string | null; occurredAt: Date | null }): Promise<ClientAction | null> {
    this.sweep();
    try {
      await this.prisma.clientAction.create({ data: { key, ...d } });
      return null;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const prior = await this.prisma.clientAction.findUnique({ where: { key } });
        // A request that never finished (the server stopped mid-way) does not block the id for ever.
        if (prior && prior.status == null && Date.now() - +prior.createdAt > 120_000) {
          const freed = await this.prisma.clientAction.deleteMany({ where: { key, status: null, createdAt: prior.createdAt } });
          if (freed.count) return this.claim(key, d);
        }
        return prior;
      }
      throw e;
    }
  }

  private async keep(key: string, answer: unknown) {
    const response = answer === undefined ? Prisma.JsonNull : (JSON.parse(JSON.stringify(answer)) as Prisma.InputJsonValue);
    await this.prisma.clientAction.update({ where: { key }, data: { status: 200, response } }).catch((e) => this.logger.error(`Could not keep the answer of ${key}: ${String(e)}`));
  }

  private async release(key: string) {
    await this.prisma.clientAction.deleteMany({ where: { key, status: null } }).catch(() => undefined);
  }

  /** Old answers go, at most once an hour. */
  private sweep() {
    const now = Date.now();
    if (now - this.lastSweep < 3_600_000) return;
    this.lastSweep = now;
    this.prisma.clientAction.deleteMany({ where: { createdAt: { lt: new Date(now - KEEP_DAYS * 86_400_000) } } }).catch(() => undefined);
  }
}

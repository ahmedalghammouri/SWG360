import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { IntegrationEndpoint, IntegrationSystem, Prisma } from '@prisma/client';

import { PrismaService } from '../../../database/prisma.service';
import { say } from '../../../common/say';
import { type Actor, factoryOf, requirePermission } from '../common';
import { ADAPTERS, ERP_PROFILES, OUTBOUND_TYPES, adapterFor } from './adapters';
import { KINDS, MASTER_KINDS, isMasterKind, type MasterKind } from './master-data.kinds';
import { MasterDataService } from './master-data.service';

const HOUR = 3600_000;
const TEST_TIMEOUT_MS = 5000;
/** A connection test older than this no longer counts for the switch to live. */
const TEST_VALID_MS = 24 * HOUR;
const STOCK_FRESH_MS = 24 * HOUR;
const SYSTEMS: IntegrationSystem[] = ['ORACLE_EBS', 'ORACLE_FUSION', 'GENERIC_ERP', 'HR', 'CAD', 'TEST_SET', 'TORQUE_TOOL', 'ATTENDANCE', 'EMAIL'];

export interface EndpointConfig {
  mode?: 'live' | 'simulate' | 'folder';
  note?: string;
  path?: string;
  profile?: string;
  lastTest?: { ok: boolean; at: string; status?: number; ms?: number; error?: string; url?: string };
  poll?: { enabled: boolean; everyMinutes: number; kinds: MasterKind[]; lastPolledAt?: string; lastResult?: Record<string, string> };
  [k: string]: unknown;
}
const cfg = (e: Pick<IntegrationEndpoint, 'config'>) => (e.config ?? {}) as EndpointConfig;

export interface ReadinessCheck { key: string; ok: boolean; blocking: boolean; detail?: string; vars?: Record<string, string | number> }

/**
 * The connections of a plant to its ERP and HR: the ERP profile, each
 * endpoint's address, a connection test and the switch between simulated and
 * live delivery, the polling schedule for an ERP that does not push, the
 * sync log, and the checklist of what is still missing before go-live.
 * Real addresses and credentials are the client's to give; until then every
 * endpoint stays simulated and nothing is posted anywhere.
 */
@Injectable()
export class ConnectionsService {
  private readonly logger = new Logger(ConnectionsService.name);
  private polling = false;

  constructor(private readonly prisma: PrismaService, private readonly master: MasterDataService) {}

  // ─────────────────────────────────────────────────────────── profile and endpoints

  async overview(user: Actor) {
    requirePermission(user, 'governance:read');
    const factoryId = factoryOf(user);
    const [factory, endpoints] = await Promise.all([
      this.prisma.factory.findUniqueOrThrow({ where: { id: factoryId }, select: { erpProfile: true } }),
      this.prisma.integrationEndpoint.findMany({ where: { factoryId }, orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      erpProfile: factory.erpProfile,
      profiles: ERP_PROFILES.map((s) => ({ system: s, label: ADAPTERS[s]!.label, transport: ADAPTERS[s]!.transport, mapped: ADAPTERS[s]!.mapped })),
      endpoints: endpoints.map((e) => ({ ...e, adapter: { label: adapterFor(e.system).label, transport: adapterFor(e.system).transport } })),
      kinds: this.master.kinds(),
    };
  }

  /** Which ERP the plant posts to. Messages already in the outbox keep the system they were written for. */
  async setProfile(user: Actor, body: { erpProfile: string }) {
    requirePermission(user, 'governance:write');
    const factoryId = factoryOf(user);
    if (!ERP_PROFILES.includes(body?.erpProfile as IntegrationSystem)) throw new BadRequestException(say`Unknown ERP profile ${body?.erpProfile ?? ''}`);
    await this.prisma.factory.update({ where: { id: factoryId }, data: { erpProfile: body.erpProfile as IntegrationSystem } });
    return { erpProfile: body.erpProfile };
  }

  async createEndpoint(user: Actor, body: { system: string; name: string; baseUrl?: string; note?: string }) {
    requirePermission(user, 'governance:write');
    const factoryId = factoryOf(user);
    if (!SYSTEMS.includes(body?.system as IntegrationSystem)) throw new BadRequestException(say`Unknown system ${body?.system ?? ''}`);
    if (!body.name?.trim()) throw new BadRequestException('Give the connection a name');
    const baseUrl = body.baseUrl ? this.url(body.baseUrl) : null;
    // A new connection always starts simulated: live needs a passing test first.
    return this.prisma.integrationEndpoint.create({ data: { factoryId, system: body.system as IntegrationSystem, name: body.name.trim(), baseUrl, config: { mode: 'simulate', note: body.note } as Prisma.InputJsonValue } });
  }

  /**
   * Edit an endpoint: its address, on/off, the live/simulate switch and the
   * polling schedule. Going live needs an address and a passing connection
   * test from the last 24 hours; a changed address needs a new test.
   */
  async updateEndpoint(user: Actor, id: string, body: { name?: string; baseUrl?: string | null; isActive?: boolean; mode?: string; poll?: { enabled?: boolean; everyMinutes?: number; kinds?: string[] } }) {
    requirePermission(user, 'governance:write');
    const e = await this.endpoint(user, id);
    const c = { ...cfg(e) };
    const data: Prisma.IntegrationEndpointUpdateInput = {};
    if (body.name !== undefined) { if (!body.name.trim()) throw new BadRequestException('Give the connection a name'); data.name = body.name.trim(); }
    if (body.isActive !== undefined) data.isActive = !!body.isActive;
    let baseUrl = e.baseUrl;
    if (body.baseUrl !== undefined) {
      baseUrl = body.baseUrl ? this.url(body.baseUrl) : null;
      if (baseUrl !== e.baseUrl) { data.baseUrl = baseUrl; delete c.lastTest; if (c.mode === 'live') c.mode = 'simulate'; }
    }
    if (body.mode !== undefined) {
      if (!['live', 'simulate'].includes(body.mode)) throw new BadRequestException('mode is live or simulate');
      if (body.mode === 'live') {
        if (!baseUrl) throw new ConflictException(say`${e.name} has no address: enter the ERP address first`);
        const t = c.lastTest;
        if (!t?.ok || Date.now() - Date.parse(t.at) > TEST_VALID_MS) throw new ConflictException(say`Test the connection to ${e.name} first: going live needs a passing test from the last 24 hours`);
      }
      c.mode = body.mode as 'live' | 'simulate';
    }
    if (body.poll !== undefined) {
      const kinds = body.poll.kinds ?? c.poll?.kinds ?? [];
      const bad = kinds.filter((k) => !isMasterKind(k));
      if (bad.length) throw new BadRequestException(say`Unknown master data ${bad.join(', ')}`);
      const every = Math.round(Number(body.poll.everyMinutes ?? c.poll?.everyMinutes ?? 60));
      if (!Number.isFinite(every) || every < 5 || every > 1440) throw new BadRequestException('Poll every 5 to 1440 minutes');
      c.poll = { ...c.poll, enabled: !!(body.poll.enabled ?? c.poll?.enabled), everyMinutes: every, kinds: kinds as MasterKind[] };
    }
    data.config = c as Prisma.InputJsonValue;
    return this.prisma.integrationEndpoint.update({ where: { id: e.id }, data });
  }

  /**
   * Can the MES reach the endpoint? One GET to its address with a short
   * timeout. Any HTTP answer below 500 means reachable (401/403 means the
   * credentials still have to be set up); the result is kept on the endpoint.
   */
  async test(user: Actor, id: string) {
    requirePermission(user, 'governance:write');
    const e = await this.endpoint(user, id);
    const at = new Date().toISOString();
    let result: NonNullable<EndpointConfig['lastTest']>;
    if (!e.baseUrl) result = { ok: false, at, error: 'No address' };
    else {
      const t0 = Date.now();
      try {
        const res = await fetch(e.baseUrl, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TEST_TIMEOUT_MS) });
        await res.body?.cancel().catch(() => undefined);
        result = { ok: res.status < 500, at, status: res.status, ms: Date.now() - t0, url: e.baseUrl, ...(res.status === 401 || res.status === 403 ? { error: 'Reachable; credentials not accepted yet' } : res.status >= 500 ? { error: `HTTP ${res.status}` } : {}) };
      } catch (err) {
        const cause = (err as { cause?: { code?: string } }).cause?.code;
        result = { ok: false, at, ms: Date.now() - t0, url: e.baseUrl, error: (err as Error).name === 'TimeoutError' ? `No answer in ${TEST_TIMEOUT_MS / 1000} s` : cause ?? (err as Error).message };
      }
    }
    await this.prisma.integrationEndpoint.update({ where: { id: e.id }, data: { config: { ...cfg(e), lastTest: result } as Prisma.InputJsonValue, ...(result.ok ? { lastSuccessAt: new Date() } : {}) } });
    return result;
  }

  // ─────────────────────────────────────────────────────────── polling

  /** Due polls, every minute. Only live endpoints with polling switched on are read. */
  @Cron(CronExpression.EVERY_MINUTE)
  async tick() {
    if (this.polling) return;
    this.polling = true;
    try {
      const endpoints = await this.prisma.integrationEndpoint.findMany({ where: { isActive: true } });
      for (const e of endpoints) {
        const p = cfg(e).poll;
        if (!p?.enabled || cfg(e).mode !== 'live') continue;
        if (p.lastPolledAt && Date.now() - Date.parse(p.lastPolledAt) < p.everyMinutes * 60_000) continue;
        await this.poll(e).catch((err) => this.logger.warn(`poll ${e.name}: ${(err as Error).message}`));
      }
    } finally {
      this.polling = false;
    }
  }

  async pollNow(user: Actor, id: string) {
    requirePermission(user, 'governance:write');
    return this.poll(await this.endpoint(user, id), true);
  }

  /**
   * One poll: ask the endpoint's adapter for each kind changed since the last
   * poll and load what it returns through the same check, idempotency and log
   * as a pushed message. An adapter that cannot read a kind yet says so.
   */
  private async poll(e: IntegrationEndpoint, manual = false) {
    const c = cfg(e);
    const kinds = c.poll?.kinds ?? [];
    const adapter = adapterFor(e.system);
    const since = c.poll?.lastPolledAt ? new Date(c.poll.lastPolledAt) : null;
    const result: Record<string, string> = {};
    if (c.mode !== 'live') {
      for (const k of kinds) result[k] = 'simulated: nothing read';
    } else {
      for (const k of kinds) {
        if (!adapter.pull) { result[k] = 'not available for this system'; continue; }
        try {
          const got = await adapter.pull(k, { endpoint: e, since });
          if (!got) { result[k] = 'not available until the ERP endpoint is agreed'; continue; }
          const r = await this.master.sync(e.factoryId, k, { records: got.records, asOf: got.asOf, mode: got.mode }, { system: e.system, channel: 'POLL' });
          result[k] = r.duplicate ? 'no change' : `${r.create} new, ${r.update} changed`;
        } catch (err) {
          result[k] = `failed: ${(err as Error).message}`;
        }
      }
    }
    const poll = { enabled: !!c.poll?.enabled, everyMinutes: c.poll?.everyMinutes ?? 60, kinds, lastPolledAt: new Date().toISOString(), lastResult: result };
    await this.prisma.integrationEndpoint.update({ where: { id: e.id }, data: { config: { ...c, poll } as Prisma.InputJsonValue } });
    return { endpoint: e.name, manual, ...poll };
  }

  // ─────────────────────────────────────────────────────────── sync log and readiness

  /** Master data received, newest first: each message with what it changed, or why it was refused. */
  async syncLog(user: Actor, kind?: string) {
    requirePermission(user, 'governance:read');
    const factoryId = factoryOf(user);
    const types = (kind && isMasterKind(kind) ? [kind] : [...MASTER_KINDS]).map((k) => `MASTER_DATA_${k.toUpperCase().replace(/-/g, '_')}`);
    const rows = await this.prisma.integrationMessage.findMany({
      where: { factoryId, direction: 'INBOUND', messageType: { in: types } }, orderBy: { createdAt: 'desc' }, take: 100,
      select: { id: true, system: true, messageType: true, entityType: true, status: true, lastError: true, createdAt: true, updatedAt: true, response: true, idempotencyKey: true },
    });
    return rows.map((r) => {
      const res = (r.response ?? {}) as Record<string, unknown>;
      return {
        id: r.id, kind: r.entityType, system: r.system, status: r.status, at: r.createdAt, lastError: r.lastError, channel: res.channel ?? null,
        received: res.received ?? null, create: res.create ?? 0, update: res.update ?? 0, unchanged: res.unchanged ?? 0, removed: res.removed ?? 0, skipped: res.skipped ?? 0,
        problems: Array.isArray(res.problems) ? res.problems.length : 0, resends: res.resends ?? 0, lastResendAt: res.lastResendAt ?? null,
      };
    });
  }

  /**
   * What the plant still needs before the ERP link goes live: the ERP chosen
   * and mapped, an endpoint with an address that answers and is switched to
   * live, a healthy outbox, and master data loaded and fresh. Each check is a
   * key the screen words in the reader's language, with its numbers.
   */
  async readiness(user: Actor) {
    requirePermission(user, 'governance:read');
    const factoryId = factoryOf(user);
    const [factory, endpoints, parked, stuck, items, classes, customers, projects, employees, skilled, skills, stock, lastSync] = await Promise.all([
      this.prisma.factory.findUniqueOrThrow({ where: { id: factoryId }, select: { erpProfile: true } }),
      this.prisma.integrationEndpoint.findMany({ where: { factoryId, isActive: true } }),
      this.prisma.integrationMessage.count({ where: { factoryId, direction: 'OUTBOUND', status: 'DEAD_LETTER' } }),
      this.prisma.integrationMessage.count({ where: { factoryId, direction: 'OUTBOUND', status: 'FAILED', createdAt: { lt: new Date(Date.now() - HOUR) } } }),
      this.prisma.item.count({ where: { factoryId } }),
      this.prisma.itemClass.count({ where: { factoryId } }),
      this.prisma.customer.count({ where: { factoryId } }),
      this.prisma.project.count({ where: { factoryId } }),
      this.prisma.employee.count({ where: { factoryId, isActive: true } }),
      this.prisma.employee.count({ where: { factoryId, isActive: true, employeeSkills: { some: {} } } }),
      this.prisma.skill.count({ where: { factoryId } }),
      this.prisma.stockLevel.aggregate({ where: { factoryId }, _max: { asOf: true }, _count: { _all: true } }),
      this.prisma.integrationMessage.groupBy({ by: ['entityType'], where: { factoryId, direction: 'INBOUND', status: 'ACKNOWLEDGED', messageType: { startsWith: 'MASTER_DATA_' } }, _max: { updatedAt: true } }),
    ]);
    const profile = factory.erpProfile;
    const chosen = !!profile && profile !== 'GENERIC_ERP';
    const adapter = profile ? adapterFor(profile) : null;
    const unmapped = adapter ? OUTBOUND_TYPES.filter((t) => !adapter.mapped.includes(t)) : [...OUTBOUND_TYPES];
    const erp = endpoints.find((e) => e.system === (profile ?? 'ORACLE_FUSION'));
    const c = erp ? cfg(erp) : null;
    const tested = !!c?.lastTest?.ok && Date.now() - Date.parse(c.lastTest.at) < TEST_VALID_MS;
    const synced = (k: MasterKind) => lastSync.find((s) => s.entityType === k)?._max.updatedAt ?? null;
    const via = (k: MasterKind) => (synced(k) ? 'synced' : 'not synced yet');
    const stockAt = stock._max.asOf;
    const checks: ReadinessCheck[] = [
      { key: 'erp-chosen', ok: chosen, blocking: true, detail: profile ?? 'none', vars: { profile: profile ?? '—' } },
      { key: 'erp-mapped', ok: !!adapter && adapter.transport !== 'none' && !unmapped.length, blocking: true, detail: unmapped.join(', ') || undefined, vars: { n: OUTBOUND_TYPES.length - unmapped.length, of: OUTBOUND_TYPES.length } },
      { key: 'endpoint', ok: !!erp?.baseUrl, blocking: true, detail: erp ? erp.name : undefined, vars: { name: erp?.name ?? '—' } },
      { key: 'connection', ok: tested, blocking: true, detail: c?.lastTest?.error ?? (c?.lastTest ? `HTTP ${c.lastTest.status}` : undefined), vars: { at: c?.lastTest?.at ?? '' } },
      { key: 'live', ok: c?.mode === 'live' && adapter?.transport === 'rest', blocking: true, detail: c?.mode ?? 'simulate', vars: { mode: c?.mode ?? 'simulate' } },
      { key: 'outbox', ok: !parked && !stuck, blocking: false, vars: { parked, stuck } },
      { key: 'item-classes', ok: classes > 0, blocking: false, detail: via('item-classes'), vars: { n: classes } },
      { key: 'items', ok: items > 0, blocking: true, detail: via('items'), vars: { n: items } },
      { key: 'customers', ok: customers > 0, blocking: true, detail: via('customers'), vars: { n: customers } },
      { key: 'projects', ok: projects > 0, blocking: true, detail: via('projects'), vars: { n: projects } },
      { key: 'skills', ok: skills > 0, blocking: false, detail: via('skills'), vars: { n: skills } },
      { key: 'employees', ok: employees > 0 && skilled === employees, blocking: false, detail: via('employees'), vars: { n: employees, skilled } },
      { key: 'stock', ok: !!stockAt && Date.now() - stockAt.getTime() < STOCK_FRESH_MS, blocking: false, detail: stockAt ? stockAt.toISOString() : 'no snapshot', vars: { n: stock._count._all, at: stockAt?.toISOString() ?? '' } },
      { key: 'polling', ok: endpoints.some((e) => cfg(e).poll?.enabled) || !!synced('items'), blocking: false, vars: {} },
    ];
    const lastByKind = Object.fromEntries(MASTER_KINDS.map((k) => [k, synced(k)]));
    return { ready: checks.every((x) => x.ok || !x.blocking), checks, lastByKind, labels: Object.fromEntries(MASTER_KINDS.map((k) => [k, KINDS[k].label])) };
  }

  // ─────────────────────────────────────────────────────────── helpers

  private async endpoint(user: Actor, id: string) {
    const e = await this.prisma.integrationEndpoint.findFirst({ where: { id, factoryId: factoryOf(user) } });
    if (!e) throw new NotFoundException('Connection not found');
    return e;
  }

  private url(v: string) {
    let u: URL;
    try { u = new URL(v.trim()); } catch { throw new BadRequestException(say`${v} is not a web address`); }
    if (!['http:', 'https:'].includes(u.protocol)) throw new BadRequestException('The address starts with https:// (or http://)');
    if (u.username || u.password) throw new BadRequestException('Keep credentials out of the address; the client\'s integration user is set up on the server');
    return u.toString();
  }
}

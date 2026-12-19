import type { IntegrationEndpoint, IntegrationMessage, IntegrationSystem } from '@prisma/client';

import type { MasterKind, MasterRecord } from '../master-data.kinds';

/** A neutral MES event as the outbox holds it. */
export type OutboundMessage = Pick<IntegrationMessage, 'system' | 'messageType' | 'payload'>;

/** What the ERP receives: the resource (REST path, or interface table) and the body. */
export interface Mapped { resource: string; body: Record<string, unknown> }

/** The MES events the workflows put in the outbox. An adapter maps each of them, or passes it through. */
export const OUTBOUND_TYPES = ['WORK_ORDER_RELEASE', 'MATERIAL_ISSUE_TO_WIP', 'MATERIAL_RETURN_FROM_WIP', 'OPERATION_COMPLETION', 'SHIP_CONFIRM'] as const;

export interface PullContext {
  endpoint: IntegrationEndpoint;
  /** Records changed after this time; null on the first poll. */
  since: Date | null;
}

export interface PullResult { records: MasterRecord[]; asOf?: string; mode?: 'FULL' | 'DELTA' }

/**
 * One ERP product. The MES speaks one neutral language (its events and its
 * master-data records); an adapter translates that to and from one ERP.
 * Adding an ERP is adding an adapter here: no workflow changes.
 */
export interface ErpAdapter {
  system: IntegrationSystem;
  label: string;
  /**
   * How live delivery works: `rest` posts to `baseUrl + resource`;
   * `interface-table` rows are written by a database link the client's ERP team
   * owns, so the MES keeps simulating; `none` has no live delivery yet.
   */
  transport: 'rest' | 'interface-table' | 'none';
  /** Outbound event types this adapter maps to a real ERP resource; the rest pass through unchanged. */
  mapped: readonly string[];
  /** Outbound: a neutral MES event to what this ERP expects. */
  map(m: OutboundMessage): Mapped;
  /**
   * Inbound polling, for an ERP that does not push. Returns neutral records,
   * or null while this adapter cannot read that kind (no endpoint agreed yet).
   */
  pull?(kind: MasterKind, ctx: PullContext): Promise<PullResult | null>;
}

export const payloadOf = (m: OutboundMessage) => (m.payload ?? {}) as Record<string, unknown>;

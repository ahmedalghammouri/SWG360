import type { IntegrationSystem } from '@prisma/client';

import { neutralAdapter, passThrough } from './neutral.adapter';
import { oracleEbsAdapter } from './oracle-ebs.adapter';
import { oracleFusionAdapter } from './oracle-fusion.adapter';
import type { ErpAdapter } from './types';

export * from './types';

/**
 * The ERP adapters the MES ships with. SAP (IDoc / OData) or another ERP is
 * one more entry here once the client has chosen it.
 */
export const ADAPTERS: Partial<Record<IntegrationSystem, ErpAdapter>> = {
  ORACLE_EBS: oracleEbsAdapter,
  ORACLE_FUSION: oracleFusionAdapter,
  GENERIC_ERP: neutralAdapter,
};

/** ERP profiles a plant can choose on the integration page. */
export const ERP_PROFILES = Object.keys(ADAPTERS) as IntegrationSystem[];

export function adapterFor(system: IntegrationSystem): ErpAdapter {
  return ADAPTERS[system] ?? passThrough(system);
}

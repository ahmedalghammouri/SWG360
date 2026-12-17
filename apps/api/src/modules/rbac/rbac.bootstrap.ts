import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { syncRbacCatalog } from '../../common/rbac/catalog';
import { invalidatePermissionCache } from '../../common/rbac/permission-cache';

/**
 * Applies the permission catalogue when the API starts, so a plant that was
 * never seeded with the demo data can sign in and work, and an upgraded plant
 * receives the permissions a new release adds. See catalog.ts for the rules
 * that keep an administrator's own edits.
 */
@Injectable()
export class RbacBootstrap implements OnModuleInit {
  private readonly logger = new Logger(RbacBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      const r = await syncRbacCatalog(this.prisma);
      invalidatePermissionCache();
      if (r.firstRun || r.added || r.granted) {
        this.logger.log(`Permission catalogue applied: ${r.permissions} permissions, ${r.added} new, ${r.granted} grants added${r.firstRun ? ' (first run)' : ''}`);
      }
    } catch (e) {
      // A database that is not reachable yet fails the health check on its own;
      // the catalogue is applied on the next start.
      this.logger.error(`Permission catalogue was not applied: ${(e as Error).message}`);
    }
  }
}

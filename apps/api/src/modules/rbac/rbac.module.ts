import { Module } from '@nestjs/common';
import { RbacService } from './rbac.service';
import { RbacController } from './rbac.controller';
import { RbacBootstrap } from './rbac.bootstrap';

@Module({
  controllers: [RbacController],
  providers: [RbacService, RbacBootstrap],
  exports: [RbacService],
})
export class RbacModule {}

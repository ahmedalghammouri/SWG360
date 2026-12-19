import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { CacheModule } from '@nestjs/cache-manager';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';

import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { RbacModule } from './modules/rbac/rbac.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { WebSocketGatewayModule } from './gateways/websocket.module';
import { HealthModule } from './modules/health/health.module';
import { AttachmentsModule } from './modules/attachments/attachments.module';
import { DataModule } from './modules/data/data.module';
import { MesModule } from './modules/mes/mes.module';
import { SetupModule } from './modules/setup/setup.module';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RbacGuard } from './common/guards/rbac.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { configuration } from './config/configuration';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration], envFilePath: ['.env.local', '.env'] }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ ttl: config.get<number>('THROTTLE_TTL', 60) * 1000, limit: config.get<number>('THROTTLE_LIMIT', 2000) }],
      }),
    }),
    // In-process cache: one plant, one API node. Swap for Redis when scaling out.
    CacheModule.register({ isGlobal: true, ttl: 30_000 }),
    ScheduleModule.forRoot(),
    // '.' delimiter so listeners can subscribe to 'swg.**'.
    EventEmitterModule.forRoot({ wildcard: true, delimiter: '.' }),

    DatabaseModule,
    AuthModule,
    UsersModule,
    RbacModule,
    NotificationsModule,
    DataModule,
    MesModule,
    SetupModule,
    WebSocketGatewayModule,
    HealthModule,
    AttachmentsModule,
  ],
  providers: [
    // Order matters: authenticate, resolve tenant, enforce RBAC, then throttle.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: RbacGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // A resent tablet action is answered before the audit trail sees it, so it is recorded once.
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}

import {
  Injectable, UnauthorizedException, BadRequestException, Logger, ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';

import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../database/prisma.service';
import { resolveRolePermissions } from '../../common/rbac/permission-cache';
import { safeUser } from '../users/users.service';
import { KpiService } from '../mes/kpi.service';
import type { User, Factory } from '@prisma/client';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  enterpriseId: string;
  factoryId: string | null;
  factoryCode: string | null;
  /** Issued at, in seconds: set by the signer. */
  iat?: number;
  /** The password this token was issued under (the time it was last changed, 0 if never). */
  pv?: number;
}

/** A password change ends every token issued under the old password: this value is what a token is checked against. */
export const passwordVersion = (user: { passwordChangedAt?: Date | null }): number => user.passwordChangedAt?.getTime() ?? 0;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    // The landing page shows plant KPIs from the same engine as the cockpit,
    // so the map and the cockpit can never disagree.
    private readonly kpi: KpiService,
  ) {}

  // Validates credentials — factoryCode optional (SUPER_ADMIN can omit or specify any)
  async validateUser(email: string, password: string, factoryCode?: string): Promise<User | null> {
    const user = await this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null },
    });

    if (!user || !user.isActive) return null;

    // Check account lock
    if (user.lockedAt) {
      const lockDuration = 30 * 60 * 1000; // 30 minutes
      if (new Date().getTime() - user.lockedAt.getTime() < lockDuration) {
        return null;
      }
      // Auto-unlock after 30 min
      await this.prisma.user.update({ where: { id: user.id }, data: { lockedAt: null, failedLoginAttempts: 0 } });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      await this.recordFailedLogin(user.id);
      return null;
    }

    // Factory validation — non-SUPER_ADMIN must belong to the requested factory
    if (factoryCode && user.role !== 'SUPER_ADMIN') {
      const factory = await this.prisma.factory.findUnique({ where: { code: factoryCode.toUpperCase() } });
      if (!factory || user.factoryId !== factory.id) {
        this.logger.warn(`User ${email} attempted login to factory ${factoryCode} but is assigned elsewhere`);
        return null;
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lastLoginAt: new Date() },
    });

    return user;
  }

  async login(
    user: User,
    factoryCode?: string,
  ): Promise<{ user: object; accessToken: string; refreshToken: string }> {
    // Determine effective factory for this session
    let effectiveFactoryId: string | null = user.factoryId;
    let effectiveFactoryCode: string | null = null;

    if (factoryCode) {
      const factory = await this.prisma.factory.findUnique({ where: { code: factoryCode.toUpperCase() } });
      if (factory) {
        effectiveFactoryId = factory.id;
        effectiveFactoryCode = factory.code;
      }
    } else if (user.factoryId) {
      const factory = await this.prisma.factory.findUnique({ where: { id: user.factoryId } });
      effectiveFactoryCode = factory?.code ?? null;
    }

    // An enterprise administrator who names no plant: with one plant, that is the
    // plant they work in; with several, they pick one on the map (no plant context yet).
    let sessionFactory: Factory | null = null;
    if (user.role === 'SUPER_ADMIN' && !effectiveFactoryCode) {
      const plants = await this.prisma.factory.findMany({ where: { isActive: true }, take: 2, orderBy: { createdAt: 'asc' } });
      sessionFactory = plants.length === 1 ? plants[0] : null;
      effectiveFactoryId = sessionFactory?.id ?? null;
      effectiveFactoryCode = sessionFactory?.code ?? null;
    }

    const tokens = await this.generateTokens(user, effectiveFactoryId, effectiveFactoryCode);
    await this.createSession(user.id, tokens.refreshToken, effectiveFactoryId);

    this.logger.log(`User ${user.email} logged in (factory: ${effectiveFactoryCode ?? 'all'})`);

    // Return enriched user profile with factory info + the role's permission set
    // (so the web app can gate nav / hard-lock hub roles immediately on login).
    const userWithFactory = await this.prisma.user.findUnique({
      where: { id: user.id },
      include: { factory: true, enterprise: true },
    });
    const permissions = await resolveRolePermissions(this.prisma, user.role);

    const profile = this.sanitizeUser(userWithFactory!) as Record<string, unknown>;
    return {
      // The plant of the session, when the person has no plant of their own.
      user: { ...profile, factory: profile.factory ?? sessionFactory, permissions },
      ...tokens,
    };
  }

  async refreshTokens(refreshToken: string): Promise<AuthTokens & { user: object }> {
    try {
      const payload = this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET') ?? this.config.get<string>('jwt.refreshSecret'),
      });

      const sessions = await this.prisma.userSession.findMany({
        where: { userId: payload.sub, expiresAt: { gt: new Date() }, isRevoked: false },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });

      // Verify token hash against stored sessions
      let validSession: typeof sessions[0] | null = null;
      for (const session of sessions) {
        const match = await bcrypt.compare(refreshToken, session.refreshToken);
        if (match) { validSession = session; break; }
      }

      if (!validSession) throw new UnauthorizedException('Invalid or expired refresh token');

      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: payload.sub },
        include: { factory: true, enterprise: true },
      });
      // A removed or deactivated account gets no new token, whatever its sessions say.
      if (user.deletedAt || !user.isActive) throw new UnauthorizedException('User account is not active');

      const tokens = await this.generateTokens(user, payload.factoryId, payload.factoryCode);

      // Rotate refresh token
      await this.prisma.userSession.update({
        where: { id: validSession.id },
        data: {
          refreshToken: await bcrypt.hash(tokens.refreshToken, 6),
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      const permissions = await resolveRolePermissions(this.prisma, user.role);
      return { user: { ...this.sanitizeUser(user), permissions }, ...tokens };
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  async logout(userId: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { userId },
      data: { isRevoked: true },
    });
    this.logger.log(`User ${userId} logged out`);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) throw new BadRequestException('Current password is incorrect');

    const newHash = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newHash, passwordChangedAt: new Date() },
    });

    await this.prisma.userSession.updateMany({ where: { userId }, data: { isRevoked: true } });
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null, isActive: true },
    });

    // Always return success to prevent user enumeration attacks
    if (!user) return;

    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: hashedToken,
        passwordResetExpiry: expiry,
      },
    });

    const baseUrl = (this.config.get<string>('appUrl') || 'http://localhost:4000').replace(/\/+$/, '');
    const resetUrl = `${baseUrl}/reset-password?token=${resetToken}`;

    this.logger.log(`Password reset requested for ${email}, reset URL generated`);

    // Import lazily to avoid circular dep — notifications service sends the email
    this.eventEmitter.emit('auth.password-reset.requested', {
      email: user.email,
      name: user.name,
      resetToken,
      resetUrl,
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const user = await this.prisma.user.findFirst({
      where: {
        passwordResetToken: hashedToken,
        passwordResetExpiry: { gt: new Date() },
        deletedAt: null,
      },
    });

    if (!user) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        passwordResetToken: null,
        passwordResetExpiry: null,
        passwordChangedAt: new Date(),
        failedLoginAttempts: 0,
        lockedAt: null,
      },
    });

    // Revoke all sessions for security
    await this.prisma.userSession.updateMany({
      where: { userId: user.id },
      data: { isRevoked: true },
    });

    this.logger.log(`Password reset completed for user ${user.email}`);
  }

  // Returns list of factories available for login (for factory selector population)
  async getFactoriesForSelector(): Promise<Array<{
    id: string; code: string; name: string; nameAr: string | null;
    city: string | null; cityAr: string | null; lat: number | null; lng: number | null;
    color: string; glowColor: string; isActive: boolean;
  }>> {
    return this.prisma.factory.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, nameAr: true, city: true, cityAr: true, lat: true, lng: true, color: true, glowColor: true, isActive: true },
      orderBy: { code: 'asc' },
    });
  }

  /**
   * Public landing-page overview: every active factory with live switchgear
   * KPIs (WIP panels, first-pass test yield, on-time delivery, open NCRs,
   * safety alerts) plus a network summary. Powers the factory-selector map.
   * A KPI with no data is null, never zero: a zero yield is a claim.
   */
  async getFactoriesOverview() {
    const factories = await this.prisma.factory.findMany({
      where: { isActive: true },
      select: {
        id: true, code: true, name: true, nameAr: true, city: true, cityAr: true, lat: true, lng: true,
        color: true, glowColor: true, isActive: true, areaM2: true, twinLevel: true,
      },
      orderBy: { code: 'asc' },
    });
    const kpis = await this.kpi.factoryKpis(factories.map((f) => f.id));
    const enriched = factories.map((f) => ({ ...f, kpis: kpis.get(f.id)! }));
    const mean = (xs: Array<number | null>) => {
      const real = xs.filter((n): n is number => n != null);
      return real.length ? Math.round((real.reduce((a, b) => a + b, 0) / real.length) * 10) / 10 : null;
    };
    return {
      windowDays: 30,
      factories: enriched,
      summary: {
        totalFactories: factories.length,
        wipPanels: enriched.reduce((a, f) => a + f.kpis.wipPanels, 0),
        avgFpy: mean(enriched.map((f) => f.kpis.fpy)),
        avgOtd: mean(enriched.map((f) => f.kpis.otd)),
        openNcrs: enriched.reduce((a, f) => a + f.kpis.openNcrs, 0),
        safetyAlerts: enriched.reduce((a, f) => a + f.kpis.safetyAlerts, 0),
        totalEmployees: enriched.reduce((a, f) => a + f.kpis.employees, 0),
      },
    };
  }

  private async generateTokens(
    user: User,
    factoryId: string | null,
    factoryCode: string | null,
  ): Promise<AuthTokens> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      enterpriseId: user.enterpriseId,
      factoryId,
      factoryCode,
      pv: passwordVersion(user),
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        expiresIn: this.config.get<string>('JWT_EXPIRES_IN') ?? this.config.get<string>('jwt.expiresIn') ?? '8h',
      }),
      this.jwtService.signAsync(payload, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET') ?? this.config.get<string>('jwt.refreshSecret'),
        expiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN') ?? this.config.get<string>('jwt.refreshExpiresIn') ?? '30d',
      }),
    ]);

    return { accessToken, refreshToken };
  }

  private async createSession(userId: string, refreshToken: string, factoryId?: string | null): Promise<void> {
    const hashedToken = await bcrypt.hash(refreshToken, 6);
    await this.prisma.userSession.create({
      data: {
        userId,
        refreshToken: hashedToken,
        factoryId: factoryId ?? null,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    // Clean expired / revoked sessions
    await this.prisma.userSession.deleteMany({
      where: {
        userId,
        OR: [{ expiresAt: { lt: new Date() } }, { isRevoked: true }],
      },
    });
  }

  private async recordFailedLogin(userId: string): Promise<void> {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginAttempts: { increment: 1 } },
    });

    if (user.failedLoginAttempts >= 5) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { lockedAt: new Date() },
      });
      this.logger.warn(`Account locked for user ${userId} after 5 failed attempts`);
    }
  }

  /** A user as the client may see it: no hash, secret or reset token; `hasPin` says whether a signature PIN is set. */
  sanitizeUser(user: any) {
    return safeUser(user);
  }
}

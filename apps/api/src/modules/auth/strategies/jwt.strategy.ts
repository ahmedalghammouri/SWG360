import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../../../database/prisma.service';
import { passwordVersion, type JwtPayload } from '../auth.service';
import { resolveRolePermissions } from '../../../common/rbac/permission-cache';
import { safeUser } from '../../users/users.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('jwt.secret'),
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null, isActive: true },
    });

    if (!user) throw new UnauthorizedException('User account is not active');

    // A password change (an administrator's reset, the person's own change, a reset link)
    // ends every session at once, not hours later when the token expires. A token carries
    // the password it was issued under; one issued before this check existed is judged by
    // its issue time instead (whole seconds).
    const version = passwordVersion(user);
    const stale = typeof payload.pv === 'number'
      ? payload.pv !== version
      : !!version && typeof payload.iat === 'number' && payload.iat * 1000 + 999 < version;
    if (stale) throw new UnauthorizedException('Signed out: the password was changed');

    // Resolve the role's live permission set (cached) so the global RbacGuard can
    // enforce @RequirePermissions. Administrators hold every permission (common/rbac/admin.ts).
    const permissions = await resolveRolePermissions(this.prisma, user.role);

    // Attach the account so guards can read factoryId, role and permissions. Credentials never
    // travel with the request: nothing downstream needs them (a signature re-reads the PIN hash
    // itself), and a route that answered with the signed-in user would otherwise leak them.
    return {
      ...safeUser(user),
      factoryId: payload.factoryId,
      factoryCode: payload.factoryCode,
      enterpriseId: payload.enterpriseId,
      permissions,
    };
  }
}

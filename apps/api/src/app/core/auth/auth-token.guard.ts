import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { managedProfile, managedSessionCookie } from './prod-managed-auth';

@Injectable()
export class AuthTokenGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authorization = request.headers.authorization as string | undefined;

    if (authorization?.startsWith('Bearer ')) {
      const token = authorization.slice('Bearer '.length).trim();

      const authenticatedUser = await this.authService.resolveToken(token);

      if (!authenticatedUser) {
        throw new UnauthorizedException('Token invalide');
      }

      request.user = authenticatedUser;

      return true;
    }

    // Session Better Auth gérée par Neon : acceptée uniquement quand le profil de
    // production est attesté. Sans profil, le comportement reste celui d'avant.
    const cookie = managedSessionCookie(request.headers.cookie as string | undefined);
    if (cookie && managedProfile()) {
      const managedUser = await this.authService.resolveManagedSession(cookie);
      if (managedUser) {
        request.user = managedUser;
        return true;
      }
      throw new UnauthorizedException('Session invalide');
    }

    throw new UnauthorizedException('Token manquant');
  }
}

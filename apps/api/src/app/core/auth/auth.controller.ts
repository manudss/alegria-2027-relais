import { Body, Controller, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { assertManagedOrigin, managedProfile } from './prod-managed-auth';
import { AuthService } from './auth.service';
import { LoginDto } from './auth.types';
import { Public } from './public.decorator';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Session Better Auth gérée par Neon quand le profil de production est attesté :
   * la session part uniquement en cookies host-only strict. Sans profil attesté,
   * la connexion historique par jeton reste le seul chemin, inchangé.
   */
  @ApiOperation({ summary: 'Authentifier un utilisateur (session managée, sinon jeton historique)' })
  @Public()
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!managedProfile()) return this.authService.login(dto);
    assertManagedOrigin(req.headers.origin);
    const { user, cookies } = await this.authService.loginManaged(dto.email.trim().toLowerCase(), dto.password);
    res.setHeader('Set-Cookie', cookies);
    return { user };
  }

  @ApiOperation({ summary: 'Fermer la session managée' })
  @Public()
  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!managedProfile()) return;
    assertManagedOrigin(req.headers.origin);
    res.setHeader('Set-Cookie', await this.authService.logoutManaged(req.headers.cookie));
  }
}

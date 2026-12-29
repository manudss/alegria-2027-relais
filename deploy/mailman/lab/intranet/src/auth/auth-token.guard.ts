import { CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
export class AuthTokenGuard implements CanActivate {
 canActivate(ctx:ExecutionContext){
  const request = ctx.switchToHttp().getRequest();
  if(request.headers.authorization !== `Bearer ${process.env.FIXTURE_HTTP_TOKEN}`) throw new UnauthorizedException();
  // La garde reelle attache l utilisateur authentifie ; le banc s en sert desormais pour
  // borner la portee des ecritures de rattachement.
  request.user = { id: 1, roles: [] };
  return true;
 }
}

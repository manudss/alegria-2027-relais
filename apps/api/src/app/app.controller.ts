import { Controller, Get, Query } from '@nestjs/common';
import { AppService } from './app.service';
import { DbActivityService } from './db-activity.service';
import { NeonActivityService } from './neon-activity.service';
import { Public } from './core/auth/public.decorator';

@Public()
@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly dbActivity: DbActivityService,
    private readonly neonActivity: NeonActivityService,
  ) {}

  @Get()
  getData() {
    return this.appService.getData();
  }

  // Page de controle dediee au monitoring : aucune requete vers la base, aucun
  // acces au moindre service. Les sondes externes ne visent que celle-ci.
  @Get('ping')
  getPing() {
    return { status: 'ok' };
  }

  // Version deployee : le sha, la date de construction de l image, la date de
  // mise en service et le slot qui sert cette instance. Sert a verifier une
  // bascule sans passer par la machine.
  @Get('version')
  getVersion() {
    return this.appService.getVersion();
  }

  @Get('health')
  getHealth() {
    return this.appService.getHealth();
  }

  // Etat de la base observe passivement : cette route ne lance aucune requete,
  // elle relaie le resultat de la derniere requete du trafic reel.
  @Get('db-status')
  getDatabaseStatus() {
    return this.dbActivity.snapshot();
  }

  // Activite du compute Neon relevee sur le plan de controle : cette route lit
  // un fichier de releves et ne fait aucune requete vers la base.
  @Get('neon-activity')
  getNeonActivity(@Query('hours') hours?: string) {
    const parsed = Number(hours);
    const windowHours = Number.isFinite(parsed) && parsed > 0 && parsed <= 168 ? parsed : 24;
    return this.neonActivity.summary(windowHours);
  }
}

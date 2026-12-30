import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { DbActivityService } from './db-activity.service';
import { Public } from './core/auth/public.decorator';

@Public()
@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly dbActivity: DbActivityService,
  ) {}

  @Get()
  getData() {
    return this.appService.getData();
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
}

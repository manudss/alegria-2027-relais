import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FirstAccessController, MailTemplatesController } from './first-access.controller';
import { FirstAccessService } from './first-access.service';
import { MailTemplatesService } from './mail-templates.service';

@Module({
  imports: [AuthModule],
  controllers: [FirstAccessController, MailTemplatesController],
  providers: [FirstAccessService, MailTemplatesService],
  exports: [FirstAccessService, MailTemplatesService],
})
export class FirstAccessModule {}

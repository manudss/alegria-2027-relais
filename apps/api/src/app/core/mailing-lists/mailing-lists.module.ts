import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import {
  MailingList,
  MailingListDeliveryPreference,
  MailingListSyncRun,
  MailingListSyncState,
  VolunteerTeam,
} from '../entities';
import { MailmanArchiveController } from './mailman-archive.controller';
import { MailingListsController } from './mailing-lists.controller';
import { MailingListSyncRunner } from './mailing-list-sync.runner';
import { MailingListsService } from './mailing-lists.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MailingList,
      MailingListDeliveryPreference,
      MailingListSyncState,
      MailingListSyncRun,
      VolunteerTeam,
    ]),
    AuthModule,
  ],
  controllers: [MailingListsController, MailmanArchiveController],
  providers: [MailingListsService, MailingListSyncRunner],
  exports: [MailingListsService],
})
export class MailingListsModule {}

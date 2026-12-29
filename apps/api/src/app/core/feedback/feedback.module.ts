import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import {
  FeedbackAttachment,
  FeedbackEvent,
  FeedbackReport,
  FeedbackVote,
} from '../entities';
import { FeedbackAttachmentsService } from './feedback-attachments.service';
import { FeedbackPublicController } from './feedback-public.controller';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([FeedbackReport, FeedbackAttachment, FeedbackVote, FeedbackEvent]),
    AuthModule,
    ThrottlerModule.forRoot([{ name: 'feedback-public', ttl: 3_600_000, limit: 5 }]),
  ],
  controllers: [FeedbackController, FeedbackPublicController],
  providers: [FeedbackService, FeedbackAttachmentsService],
  exports: [FeedbackService],
})
export class FeedbackModule {}

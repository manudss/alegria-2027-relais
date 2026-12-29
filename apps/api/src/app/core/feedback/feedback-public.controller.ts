import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { FeedbackService } from './feedback.service';
import type { CreateFeedbackInput } from './feedback.types';

/**
 * Le seul point d'entrée sans session : la page de connexion. Personne ne peut entrer quand la
 * connexion échoue, et ce formulaire est le seul moyen de le dire.
 *
 * Trois garde-fous, tous fermés par défaut : cinq envois par heure et par adresse, une adresse de
 * réponse obligatoire, un champ piège que seul un robot remplit.
 */
@ApiTags('Feedback')
@Public()
@Controller('feedback')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 5, ttl: 3_600_000 } })
export class FeedbackPublicController {
  constructor(private readonly feedback: FeedbackService) {}

  @ApiOperation({ summary: 'Signaler depuis la page de connexion, sans session' })
  @Post('public')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: { ip?: string }, @Body() body: CreateFeedbackInput) {
    return this.feedback.create(null, body, req.ip ?? '');
  }
}

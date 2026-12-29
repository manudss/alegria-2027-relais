import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { PublicGeocodeCandidate } from '@mej-allegria/shared';
import { Public } from '../auth/public.decorator';
import { GeocodingService } from '../places/geocoding.service';
import { GeocodeDto } from '../places/places.types';

/**
 * Recherche d'adresse pour le formulaire public des familles d'accueil : la famille situe
 * son hébergement sur une carte. Même service que l'intranet (Nominatim côté serveur, file
 * unique d'une requête par seconde, cache), lancé sur clic uniquement et limité par adresse IP.
 */
@ApiTags('Inscriptions publiques')
@Public()
@Controller('public/geocode')
@UseGuards(ThrottlerGuard)
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
@Throttle({ default: { limit: 10, ttl: 600_000 } })
export class PublicGeocodeController {
  constructor(private readonly geocoder: GeocodingService) {}

  @ApiOperation({
    summary: 'Situer une adresse (formulaire famille d’accueil), sur clic uniquement',
  })
  @Post()
  @HttpCode(HttpStatus.OK)
  search(@Body() dto: GeocodeDto): Promise<PublicGeocodeCandidate[]> {
    return this.geocoder.search(dto.query);
  }
}

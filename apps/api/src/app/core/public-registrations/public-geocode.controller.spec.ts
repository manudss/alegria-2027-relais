import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PublicGeocodeController } from './public-geocode.controller';
import { GeocodingService } from '../places/geocoding.service';

const candidate = {
  label: '23 Rue Pierre et Dominique Ponchardier, Saint-Étienne',
  latitude: 45.4339,
  longitude: 4.3953,
  address: '23 Rue Pierre et Dominique Ponchardier',
  postalCode: '42000',
  city: 'Saint-Étienne',
  country: 'France',
};

describe('POST /api/public/geocode', () => {
  let app: INestApplication;
  let url: string;
  const geocoder = { search: vi.fn() };
  beforeEach(async () => {
    geocoder.search.mockReset().mockResolvedValue([candidate]);
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 600_000, limit: 5 }])],
      controllers: [PublicGeocodeController],
      providers: [{ provide: GeocodingService, useValue: geocoder }],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/api/public/geocode`;
  });
  afterEach(async () => {
    await app?.close();
  });
  const post = (body: unknown) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('situe une adresse sans authentification', async () => {
    const response = await post({ query: '23 rue Ponchardier 42000 Saint-Étienne' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([candidate]);
    expect(geocoder.search).toHaveBeenCalledWith('23 rue Ponchardier 42000 Saint-Étienne');
  });

  it('refuse une adresse trop courte ou des champs en trop', async () => {
    expect((await post({ query: 'abc' })).status).toBe(400);
    expect((await post({ query: '23 rue Ponchardier', limit: 50 })).status).toBe(400);
    expect(geocoder.search).not.toHaveBeenCalled();
  });

  it('limite les recherches à dix par dix minutes', async () => {
    for (let i = 0; i < 10; i++)
      expect((await post({ query: `adresse numéro ${i}` })).status).toBe(200);
    expect((await post({ query: 'adresse numéro 11' })).status).toBe(429);
  });
});

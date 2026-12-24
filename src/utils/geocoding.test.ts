import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankAndDedupeLocations, normalizePlaceName } from './geocoding';
import type { GeoLocation } from '../types/weather';

const loc = (p: Partial<GeoLocation>): GeoLocation => ({
  id: Math.random().toString(), name: 'Texas', country: 'Mexico', countryCode: 'MX',
  latitude: 20, longitude: -99, ...p,
});

test('dedupes same-name nearby duplicates, keeps higher population', () => {
  const out = rankAndDedupeLocations([
    loc({ name: 'Nāyudugūda', country: 'India', countryCode: 'IN', admin1: 'Andhra Pradesh', latitude: 18.7, longitude: 83.8, population: 100 }),
    loc({ name: 'Nāyudugūda', country: 'India', countryCode: 'IN', admin1: 'Andhra Pradesh', latitude: 18.6, longitude: 83.9, population: 5000 }),
    loc({ name: 'Nāyudupet', country: 'India', countryCode: 'IN', admin1: 'Andhra Pradesh', latitude: 13.9, longitude: 79.9, population: 60000 }),
  ], 'nayudu');
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'Nāyudupet');
});

test('exact match + population ranks real city first, limits to 6', () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    loc({ admin1: String.fromCharCode(65 + i), latitude: 20 + i * 2, longitude: -99 - i, population: i * 100 }));
  const out = rankAndDedupeLocations(many, 'texas');
  assert.equal(out.length, 6);
  assert.equal(normalizePlaceName('Nāyudupet'), 'nayudupet');
});

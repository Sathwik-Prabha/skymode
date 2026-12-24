import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankAndDedupeLocations, normalizePlaceName, providerLocations, locationSubtitle, parseLocation } from './geocoding';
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

test('Open-Meteo removes non-settlements and only falls back to administrative codes', () => {
  const row = { ...loc({ name: 'Tokyo' }), feature_code: 'PPLC' };
  const pois = ['AIRP', 'AIRH', 'HLL', 'MT', 'RD', 'HST', 'MNMT', 'PRK', 'RSTN', 'POI', 'UNKNOWN']
    .map((feature_code, i) => ({ ...row, name: 'Tokyo ' + i, latitude: i, feature_code }));
  const admin = ['PCLI', 'ADM1', 'ADM2'].map((feature_code, i) => ({
    ...row, name: 'Region ' + i, latitude: 40 + i, feature_code,
  }));
  assert.deepEqual(providerLocations(pois, 'Tokyo', false), []);
  assert.deepEqual(providerLocations([...pois, ...admin, row], 'Tokyo', false)?.map(p => p.name), ['Tokyo']);
  assert.deepEqual(providerLocations(admin, 'Region', false)?.map(p => p.featureCode), ['PCLI', 'ADM1', 'ADM2']);
  for (const feature_code of ['PPL', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4', 'PPLC', 'PPLG', 'PPLL', 'PPLR', 'PPLS', 'PPLX']) {
    assert.ok(parseLocation({ ...row, feature_code }));
  }
});

test('Nominatim ignores POIs even when their address contains a city', () => {
  const row = { lat: '1', lon: '2', address: { city: 'Singapore' }, type: 'city' };
  for (const kind of ['aeroway', 'highway', 'historic', 'tourism', 'amenity', 'natural', 'railway',
    'leisure', 'man_made', 'shop', 'building', 'boundary']) {
    assert.equal(parseLocation({ ...row, class: kind }, true), null);
  }
  assert.equal(parseLocation({ ...row, class: 'place', type: 'locality' }, true), null);
  for (const type of ['city', 'town', 'village', 'hamlet', 'municipality', 'suburb', 'quarter', 'island']) {
    assert.ok(parseLocation({ ...row, class: 'place', type }, true));
  }
});

test('München preserves the major localized match ahead of small literal and prefix matches', () => {
  const rows = [
    { name: 'Munich', admin1: 'Bavaria', country: 'Germany', feature_code: 'PPLA', population: 1505005, latitude: 48.13743, longitude: 11.57549 },
    { name: 'München', admin1: 'Brandenburg', country: 'Germany', feature_code: 'PPL', latitude: 51.60698, longitude: 13.31243 },
    { name: 'Münchendorf', country: 'Austria', feature_code: 'PPLA3', population: 3247, latitude: 48.03333, longitude: 16.38333 },
  ];
  const results = providerLocations(rows, 'München', false)!;
  assert.equal(results.length, 3);
  assert.equal(results[0].name, 'Munich');
  assert.equal(results[0].country, 'Germany');
});

test('Nominatim ranks settlements by importance before boundaries and preserves Naidupeta coordinates', () => {
  const boundary = { name: 'Naidupeta Mandal', class: 'boundary', type: 'administrative',
    lat: '13.9289179', lon: '79.8327094', importance: 0.99,
    address: { state: 'Andhra Pradesh', country: 'India' } };
  const village = { class: 'place', type: 'village', name: 'Naidupeta', lat: '19.2051516', lon: '83.4202006',
    importance: 0.1, address: { state: 'Odisha', country: 'India' } };
  const town = { ...village, lat: '17.2597046', lon: '80.9333538', type: 'town', importance: 0.4,
    address: { state: 'Telangana', country: 'India' } };
  const results = providerLocations([boundary, village, town], 'Naidupeta', true)!;
  assert.deepEqual(results.map(p => p.admin1), ['Telangana', 'Odisha', 'Andhra Pradesh']);
  assert.equal(results[2].name + ', ' + locationSubtitle(results[2]), 'Naidupeta, Andhra Pradesh, India');
  assert.equal(results[2].latitude, 13.9289179);
  assert.equal(results[2].longitude, 79.8327094);
  const nearby = { ...town, address: boundary.address, lat: '13.90742', lon: '79.89465' };
  const deduped = providerLocations([boundary, nearby], 'Naidupeta', true)!;
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].latitude, 13.90742);
  for (const unit of ['Mandal', 'Tehsil', 'Taluk', 'Subdistrict', 'Municipality', 'District']) {
    assert.equal(parseLocation({ ...boundary, name: 'Example ' + unit }, true)?.name, 'Example');
    assert.equal(parseLocation({ ...village, name: 'Example ' + unit }, true)?.name, 'Example ' + unit);
  }
});

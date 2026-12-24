import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePlaceName, openMeteoLocations, parseCoordinates, photonLocations, rankAndDedupeLocations, searchPlaceProviders } from './geocoding';
import type { GeoLocation } from '../types/weather';

const place = (name: string, latitude: number, longitude: number, rest: Partial<GeoLocation> = {}): GeoLocation => ({
  id: name + latitude + longitude, name, latitude, longitude, country: 'India', ...rest,
});

test('only nearby same-name hits merge and retain both providers’ metadata', () => {
  const places = rankAndDedupeLocations([
    place('Tirupati', 13.63551, 79.41989, { population: 295323 }),
    place('Tirumāla', 13.68333, 79.35, { population: 18013, timezone: 'Asia/Kolkata', elevation: 900 }),
    place('Tirumala', 13.68682, 79.3524, { id: 'osm_node_2', admin1: 'Andhra Pradesh', admin2: 'Tirupati district', osmAttribution: true }),
    place('Tirumala', 16, 79),
    place('Tirumalagiri', 11.65535, 78.07604),
  ], 'Tirumala!');
  assert.deepEqual(places.map(p => p.name), ['Tirumāla','Tirumala','Tirumalagiri','Tirupati']);
  assert.deepEqual([places[0].population, places[0].timezone, places[0].elevation, places[0].admin1, places[0].admin2, places[0].osmAttribution],
    [18013, 'Asia/Kolkata', 900, 'Andhra Pradesh', 'Tirupati district', true]);
  assert.equal(rankAndDedupeLocations([place('Test', 0, 179.99), place('Test', 0, -179.99)], 'test').length, 1);
});

test('normalized exact and prefix outrank fuzzy, then population and settlement rank decide ties', () => {
  const places = rankAndDedupeLocations([
    place('Bogota', 40, -74, { population: 8000 }), place('Bogotá', 4, -74, { population: 8000000 }),
    place('Bogota', -5, -74, { placeRank: 4 }), place('Bogota', 12, -74, { placeRank: 3 }),
    place('Bogota East', 5, -74), place('Alias', 7, -74, { population: 99999999 }),
  ], 'Bogota');
  assert.deepEqual(places.map(p => p.latitude), [4, 40, -5, 12, 5, 7]);
  assert.equal(normalizePlaceName('(( Tromsø  ))'), 'tromso');
  assert.equal(normalizePlaceName('Nāyudupet'), 'nayudupet');
});

test('coordinate parser preserves values and checks valid world bounds and full input', () => {
  for (const [query, latitude, longitude] of [
    ['13.6833, 79.3472', 13.6833, 79.3472], ['-33.8688 151.2093', -33.8688, 151.2093], ['-90, +180', -90, 180],
  ] as const) assert.deepEqual([parseCoordinates(query)?.latitude, parseCoordinates(query)?.longitude], [latitude, longitude]);
  for (const query of ['91, 3','0 -181','NaN, 3','3, 4, 5','Tokyo','3,','3,,4','3e1, 4','1 2x']) {
    assert.equal(parseCoordinates(query), null);
  }
});

test('Photon includes landmarks and neighborhoods while excluding address noise', () => {
  const feature = (name: string, type: string, osm_key: string, osm_value: string) => ({
    properties: { name, type, osm_key, osm_value, state: 'Karnataka', city: 'Nearby City' },
    geometry: { type: 'Point', coordinates: [77.6, 13.4] },
  });
  const rows = photonLocations({ features: [
    feature('Hill', 'other', 'natural', 'peak'),
    feature('District', 'locality', 'place', 'neighbourhood'),
    feature('House', 'house', 'building', 'yes'),
    feature('Road', 'street', 'highway', 'residential'),
  ] });
  assert.deepEqual(rows.map(row => row.name), ['Hill', 'District']);
  assert.deepEqual([rows[0].latitude, rows[0].longitude, rows[0].admin2], [13.4, 77.6, 'Nearby City']);
  assert.deepEqual(openMeteoLocations({ results: [
    { name: 'Bad', feature_code: 'PPL', latitude: 95, longitude: 1 },
    { name: 'MÃ¼nchen', feature_code: 'PPL', latitude: 0, longitude: 0 },
  ] }), []);
});

test('singular landform lookup uses provider coordinates and leaves the exact namesake first', async () => {
  const requests: URL[] = [];
  const rows = await searchPlaceProviders('Example Hills', async url => {
    const u = new URL(url);
    requests.push(u);
    if (u.searchParams.has('name')) {
      return { results: [{ name: 'Example Hills', feature_code: 'PPL', latitude: 45, longitude: 40 }] };
    }
    return { features: u.searchParams.get('q') === 'Example Hill' ? [{
      properties: { name: 'Example Hill', osm_key: 'natural', osm_value: 'peak', type: 'other' },
      geometry: { type: 'Point', coordinates: [10, 20] },
    }] : [] };
  });
  assert.equal(requests.length, 3);
  assert.deepEqual(rows.map(p => [p.name, p.latitude, p.longitude]),
    [['Example Hills', 45, 40], ['Example Hill', 20, 10]]);
});

test('empty provider responses never manufacture a match for any place name', async () => {
  for (const query of ['Nandi Hills', 'Naidupeta', 'Nayudupeta', 'Ooty']) {
    const rows = await searchPlaceProviders(query, async url => url.includes('photon') ? { features: [] } : {});
    assert.deepEqual(rows, []);
  }
});

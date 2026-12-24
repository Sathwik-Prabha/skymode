import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchController, idleSuggestions, searchError, searchLocations, type SearchState } from '../services/locationSearch';
import { locationKey, locationSubtitle, normalizeQuery, parseLocation, rankAndDedupeLocations } from './geocoding';
import type { GeoLocation } from '../types/weather';

const paris = { feature_code: 'PPL', id: '1', name: 'Paris', admin1: 'Texas', country: 'United States', latitude: 33.66, longitude: -95.55 };
let clock = Date.now();
function tick(t: test.TestContext) {
  clock += 2000;
  t.mock.method(Date, 'now', () => clock);
}

test('normalizes Unicode, punctuation and invisible characters and skips unusable input', async t => {
  const fn = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [paris] }));
  for (const raw of ['', '   ', '\u200b\u0000', 'Å', '东', ' , , ', '😄!?', 'a.', 'a\u0301']) {
    assert.deepEqual(await searchLocations(raw), []);
  }
  assert.equal(fn.mock.callCount(), 0);
  assert.equal(normalizeQuery(' , São\u200b  Paulo , , ,  Brasil, '), 'São Paulo, Brasil');
  assert.equal(Array.from(normalizeQuery('𠮷'.repeat(110))).length, 100);
  await searchLocations('  東\u0000京  ');
  const request = new URL(String(fn.mock.calls[0].arguments[0]));
  assert.deepEqual(Object.fromEntries(request.searchParams), { name: '東京', count: '10', language: 'en', format: 'json' });
});

for (const [query, town, region, country] of [
  ['Naidupeta, India', 'Naidupeta', 'Andhra Pradesh', 'India'],
  ['Paris, Texas', 'Paris', 'Texas', 'United States'],
  ['Nellore', 'Nellore', 'Andhra Pradesh', 'India'],
  ['Łódź', 'Łódź', 'Łódź', 'Poland'],
]) {
  test('submitted search falls back to clean settlement labels for ' + query, async t => {
    tick(t);
    const requests: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      requests.push(url);
      assert.equal(new Headers(options.headers).has('User-Agent'), false);
      if (url.includes('photon.komoot.io')) return Response.json({ features: [] });
      if (url.includes('geocoding-api.open-meteo.com')) return Response.json({ generationtime_ms: 1 });
      return Response.json([
        { class: 'shop', type: 'supermarket', lat: '30', lon: '40', address: { city: 'Shop' } },
        { class: 'boundary', type: 'administrative', osm_type: 'relation', osm_id: 48, name: 'Ward 42', lat: '12.5', lon: '-10',
          address: { town, state: region, country }, display_name: 'Ward 42, 777777, junk' },
      ]);
    });
    assert.deepEqual(await searchLocations(query, undefined, false), []);
    assert.ok(requests.some(url => url.includes('photon.komoot.io')));
    assert.ok(!requests.some(url => url.includes('nominatim')));
    const count = requests.length;
    const results = await searchLocations(query, undefined, true);
    assert.equal(requests.length, count + 1);
    assert.equal(requests.at(-1), 'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&accept-language=en&limit=8&q=' + encodeURIComponent(query));
    assert.equal(results.length, 1);
    assert.equal(results[0].name, town);
    assert.equal(locationSubtitle(results[0]), town === region ? country : region + ', ' + country);
    assert.deepEqual(await searchLocations('  ' + query.toUpperCase()), results);
    assert.equal(requests.length, count + 1);
  });
}

test('invalid coordinates, malformed or garbled names and empty addresses are excluded', () => {
  assert.equal(parseLocation({}), null);
  for (const row of [null, { name: {} }, { name: '\u200b ' }, { name: 'MÃ¼nchen' },
    { name: 'Jal�' }, { latitude: null }, { latitude: Infinity }, { latitude: -91 },
    { longitude: 181 }, { longitude: NaN }, { longitude: '2' }]) {
    assert.equal(parseLocation(row === null ? row : { ...paris, ...row }), null);
  }
  for (const lat of ['', ' ', '12oops', '0x10', '91', null]) {
    assert.equal(parseLocation({ class: 'place', type: 'city', lat, lon: '2', address: { city: 'Name' } }, true), null);
  }
  assert.equal(parseLocation({ lat: '1', lon: '2', display_name: 'Ward 22, 12345' }, true), null);
  assert.ok(parseLocation({ ...paris, latitude: -90, longitude: 180 }));
  const clean = parseLocation({ ...paris, name: 'Gun\u202etur', admin1: 'Guntur, Andhra Pradesh', country: 'India' })!;
  assert.equal(clean.name, 'Guntur');
  assert.equal(locationSubtitle(clean), 'Andhra Pradesh, India');
  assert.equal(locationSubtitle({ ...paris, name: 'Singapore', admin1: 'SINGAPORE', country: 'Singapore' }), '');
});

test('label and proximity independently suppress duplicates, including across the date line', () => {
  const out = rankAndDedupeLocations([
    { ...paris, name: 'Páris', admin1: 'Téxas', latitude: 10 },
    { ...paris, name: 'Different spelling', latitude: 33.8, longitude: -95.41 },
    { ...paris, population: 5000 },
    { ...paris, admin1: 'Other', latitude: 34 },
    { ...paris, name: 'West', longitude: -179.95 },
    { ...paris, name: 'East', longitude: 179.95 },
  ], 'Paris');
  assert.equal(out.length, 3);
  assert.equal(out[0].population, 5000);
  assert.equal(new Set(out.map(locationKey)).size, 3);
});

test('a stale success or failure cannot replace a newer response even if abort is ignored', async () => {
  const states: SearchState[] = [];
  const pending: { resolve: (locations: GeoLocation[]) => void; reject: (error: Error) => void; signal?: AbortSignal }[] = [];
  const search = createSearchController(state => states.push(state), (_query, signal) =>
    new Promise((resolve, reject) => pending.push({ resolve, reject, signal })));
  for (const query of ['First town', 'Second town', 'Third town']) search.start(query, true);
  assert.equal(pending[0].signal?.aborted, true);
  pending[2].resolve([paris]);
  await Promise.resolve();
  pending[0].resolve([]);
  pending[1].reject(new Error('stale'));
  await Promise.resolve();
  assert.deepEqual(states.map(s => s.status), ['loading', 'loading', 'loading', 'ready']);
  assert.deepEqual(states.at(-1)?.results, [paris]);
});

test('typing debounces for 350ms and cancellation clears a pending search', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const queries: string[] = [];
  const search = createSearchController(() => {}, async query => { queries.push(query); return []; });
  search.start('Ber');
  t.mock.timers.tick(200);
  search.start('Berlin');
  t.mock.timers.tick(349);
  assert.equal(queries.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(queries, ['Berlin']);
  search.start('London');
  search.cancel();
  t.mock.timers.tick(500);
  assert.equal(queries.length, 1);
});

test('empty, rate-limited, malformed and offline responses stay distinct and errors are not cached', async t => {
  tick(t);
  const replies = [new Response('', { status: 429 }), new Response('bad json'), Response.json({ results: [{}] }),
    Response.json({ features: [] }), Response.json({ results: [] }), new Response('', { status: 503 }),
    new Response('', { status: 502 }), Response.json({}), Response.json({}), Response.json({ features: [] })];
  t.mock.method(globalThis, 'fetch', async () => {
    const response = replies.shift();
    if (!response) throw new TypeError('offline');
    return response;
  });
  for (let i = 0; i < 4; i++) await assert.rejects(searchLocations('Unknown city'), { message: searchError });
  clock += 1001;
  assert.deepEqual(await searchLocations('Unknown city'), []);
  await assert.rejects(searchLocations('Offline city'), { message: searchError });
});

test('five-second timeout aborts a stalled response body and surfaces a retryable error', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal: AbortSignal | null | undefined;
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (!_url.includes('photon')) return Response.json({});
    signal = init.signal;
    return { ok: true, json: () => { started(); return new Promise(() => {}); } };
  });
  const pending = searchLocations('Slow city');
  await reading;
  t.mock.timers.tick(5000);
  await assert.rejects(pending, { message: searchError });
  assert.ok(signal?.aborted);
});

test('query cache serves instant hits, expires after ten minutes and retains at most fifty entries', async t => {
  tick(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ results: [{ ...paris, population: 25000 }] }); });
  for (let i = 0; i <= 50; i++) await searchLocations('Cache ' + i);
  const states: SearchState[] = [];
  createSearchController(state => states.push(state)).start('cache  50');
  assert.equal(states[0].status, 'ready');
  await searchLocations('Cache 0');
  assert.equal(calls, 52);
  clock += 600001;
  await searchLocations('Cache 50');
  assert.equal(calls, 53);
});

test('POI-only results enable submitted fallback without reporting an upstream outage', async t => {
  tick(t);
  const replies = [
    { results: [{ ...paris, name: 'City Heliport', feature_code: 'AIRH' }] },
    { features: [] },
    [{ class: 'highway', type: 'motorway', address: { city: 'City' }, lat: '1', lon: '2' }],
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()));
  assert.deepEqual(await searchLocations('POI only', undefined, false), []);
  assert.equal(replies.length, 1);
  assert.deepEqual(await searchLocations('POI only', undefined, true), []);
  assert.equal(replies.length, 0);
});

test('empty dashboard focus shows six popular cities before distinct recents', () => {
  const { items, popularCount } = idleSuggestions('', [paris], true);
  assert.equal(popularCount, 6);
  assert.deepEqual(items.map(x => x.name), ['London', 'New York', 'Tokyo', 'Mumbai', 'Singapore', 'Dubai', 'Paris']);
  assert.equal(idleSuggestions(' ', items.slice(0, 1), true).items.length, 6);
  assert.equal(idleSuggestions('a', [], true).popularCount, 0);
  assert.equal(idleSuggestions('', [], false).popularCount, 0);
});

test('automatic Photon fallback maps lon/lat, filters POIs, cleans boundaries and caches', async t => {
  const feature = (osm_key: string, osm_value: string, name: string, coordinates: number[]) => ({
    geometry: { type: 'Point', coordinates },
    properties: { osm_key, osm_value, name, state: 'Tamil Nadu', country: 'India', countrycode: 'in' },
  });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    if (calls.length === 1) return Response.json({});
    return Response.json({ features: [
      feature('boundary', 'administrative', 'Example Taluk', [79, 13]),
      feature('place', 'town', 'Local', [80, 12]),
      feature('place', 'suburb', 'Local suburb', [80.01, 12.01]),
      feature('place', 'town', 'Invalid', [0, 91]),
      ...['aeroway', 'highway', 'natural', 'shop', 'amenity', 'historic', 'tourism', 'place']
        .map(key => feature(key, 'monument', 'POI', [15, 35])),
    ] });
  });
  const rows = await searchLocations('Local alias');
  assert.deepEqual(rows.map(x => [x.name, x.latitude, x.longitude]), [['Local', 12, 80], ['Example', 13, 79]]);
  assert.ok(rows.every(x => x.id.startsWith('osm_') && x.countryCode === 'IN'));
  assert.deepEqual(await searchLocations('local alias'), rows);
  assert.equal(calls.length, 2);
  assert.equal(calls[1], 'https://photon.komoot.io/api/?q=Local%20alias&limit=8&lang=en');
});

test('weak villages trigger Photon but close matches and two-character inputs do not', async t => {
  const fn = t.mock.method(globalThis, 'fetch', async (url: string) => url.includes('photon')
    ? Response.json({ features: [] })
    : Response.json({ results: [{ ...paris, population: 50 }] }));
  for (const query of ['Pa', 'Paris', 'Parix']) await searchLocations(query);
  assert.equal(fn.mock.callCount(), 4);
  assert.match(String(fn.mock.calls[3].arguments[0]), /photon/);
});

test('major cities outrank small prefix matches and capitals win comparable populations', () => {
  const places = rankAndDedupeLocations([
    { ...paris, name: 'Kölnerdorf', population: 100, latitude: 10 },
    { ...paris, name: 'Small town', population: 1000, latitude: 20 },
    { ...paris, name: 'Cologne', population: 1000000, featureCode: 'PPLA' },
    { ...paris, name: 'Capital', population: 1000, latitude: 40, featureCode: 'PPLC' },
  ], 'Köln');
  assert.deepEqual(places.map(x => x.name), ['Cologne', 'Capital', 'Small town', 'Kölnerdorf']);
});

test('empty historical spelling still queries Photon and keeps the familiar city first', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    return Response.json(url.includes('photon') ? { features: [] } : {});
  });
  assert.equal((await searchLocations('Bombay'))[0].name, 'Mumbai');
  assert.equal(calls.length, 2);
  assert.match(calls[1], /photon/);
});

test('a two-character Korean alias retries Open-Meteo without contacting OSM', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(new URL(url).searchParams.get('name')!);
    return Response.json(calls.length === 1 ? {} : { results: [{ ...paris, name: 'Seoul' }] });
  });
  assert.equal((await searchLocations('서울'))[0].name, 'Seoul');
  assert.deepEqual(calls, ['서울', 'Seoul']);
});

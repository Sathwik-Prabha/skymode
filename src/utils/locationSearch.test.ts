import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchController, idleSuggestions, searchLocations, type SearchState } from '../services/locationSearch';
import { normalizeQuery } from './geocoding';
import type { GeoLocation } from '../types/weather';

const paris = { feature_code: 'PPL', id: '1', name: 'Paris', admin1: 'Texas', country: 'United States', latitude: 33.66, longitude: -95.55 };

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

test('typing debounces for 275ms and cancellation clears a pending search', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const queries: string[] = [];
  const search = createSearchController(() => {}, async query => { queries.push(query); return []; });
  search.start('Ber');
  t.mock.timers.tick(200);
  search.start('Berlin');
  t.mock.timers.tick(274);
  assert.equal(queries.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(queries, ['Berlin']);
  search.start('London');
  search.cancel();
  t.mock.timers.tick(500);
  assert.equal(queries.length, 1);
});

test('empty dashboard focus shows six popular cities before distinct recents', () => {
  const { items, popularCount } = idleSuggestions('', [paris], true);
  assert.equal(popularCount, 6);
  assert.deepEqual(items.map(x => x.name), ['London', 'New York', 'Tokyo', 'Mumbai', 'Singapore', 'Dubai', 'Paris']);
  assert.equal(idleSuggestions(' ', items.slice(0, 1), true).items.length, 6);
  assert.equal(idleSuggestions('a', [], true).popularCount, 0);
  assert.equal(idleSuggestions('', [], false).popularCount, 0);
});


test('normalized two-character queries start both engines before either settles', async t => {
  let release!: (r: Response) => void;
  const openMeteo = new Promise<Response>(resolve => { release = resolve; });
  const requests: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const u = new URL(url);
    requests.push(u);
    return u.hostname.startsWith('photon') ? Response.json({ features: [] }) : openMeteo;
  });
  for (const raw of ['', ' ', 'Å', 'a.', '😄!?']) assert.deepEqual(await searchLocations(raw), []);
  assert.equal(requests.length, 0);
  assert.equal(normalizeQuery(' , São\u200b  Paulo , , ,  Brasil, '), 'São Paulo, Brasil');
  const result = searchLocations('  東\u0000京  ');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].searchParams.get('name'), '東京');
  assert.equal(requests[1].searchParams.get('q'), '東京');
  assert.equal(requests[1].searchParams.get('limit'), '12');
  assert.deepEqual(requests[1].searchParams.getAll('layer'), ['locality','district','city','county','state','country','other']);
  release(Response.json({ results: [paris] }));
  assert.equal((await result)[0].name, 'Paris');
});

test('direct coordinates render immediately without network requests', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected fetch'); });
  const states: SearchState[] = [];
  createSearchController(state => states.push(state)).start('-33.8688 151.2093');
  assert.equal(states[0].status, 'ready');
  assert.equal(states[0].results[0].longitude, 151.2093);
  assert.equal((await searchLocations('13.6833, 79.3472'))[0].latitude, 13.6833);
  assert.equal(fetch.mock.callCount(), 0);
});

test('query cache serves case-insensitive hits and expires after five minutes', async t => {
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  const requests = t.mock.method(globalThis, 'fetch', async (url: string) => Response.json(
    url.includes('photon') ? { features: [] } : { results: [paris] }
  ));
  await searchLocations('Cache village');
  await searchLocations(' cache  village ');
  assert.equal(requests.mock.callCount(), 2);
  clock += 300001;
  await searchLocations('Cache village');
  assert.equal(requests.mock.callCount(), 4);
});

test('five-second Photon timeout aborts a stalled response body and keeps Open-Meteo hits', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal: AbortSignal | null | undefined;
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (!url.includes('photon')) return { ok: true, json: async () => ({ results: [paris] }) };
    signal = init.signal;
    return { ok: true, json: () => { started(); return new Promise(() => {}); } };
  });
  const pending = searchLocations('Slow city');
  await reading;
  t.mock.timers.tick(5000);
  assert.equal((await pending)[0].name, 'Paris');
  assert.ok(signal?.aborted);
});

test('Photon results survive an Open-Meteo outage', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string) => url.includes('photon')
    ? Response.json({ features: [{
        properties: { name: 'Example Village', osm_key: 'place', osm_value: 'village' },
        geometry: { type: 'Point', coordinates: [5, 6] },
      }] })
    : new Response('', { status: 503 }));
  assert.equal((await searchLocations('Example Village'))[0].name, 'Example Village');
});

test('provider outages are distinct from empty results and retrying can recover', async t => {
  let outage = true;
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (outage) return new Response('', { status: 503 });
    return Response.json(url.includes('photon') ? { features: [] } : {});
  });
  await assert.rejects(searchLocations('Retry a missing village'));
  outage = false;
  assert.deepEqual(await searchLocations('Retry a missing village'), []);
  assert.equal(fetch.mock.callCount(), 4);
});

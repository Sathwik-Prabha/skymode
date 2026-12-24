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


test('normalized two-character queries use the Worker first', async t => {
  const requests: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requests.push(new URL(url));
    return Response.json({ results: [paris] });
  });
  for (const raw of ['', ' ', 'Å', 'a.', '😄!?']) assert.deepEqual(await searchLocations(raw), []);
  assert.equal(requests.length, 0);
  assert.equal(normalizeQuery(' , São\u200b  Paulo , , ,  Brasil, '), 'São Paulo, Brasil');
  assert.equal((await searchLocations('  東\u0000京  '))[0].name, 'Paris');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].pathname, '/geocode');
  assert.equal(requests[0].searchParams.get('q'), '東京');
  assert.equal(requests[0].searchParams.get('limit'), '12');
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
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [paris] }));
  await searchLocations('Cache village');
  await searchLocations(' cache  village ');
  assert.equal(requests.mock.callCount(), 1);
  clock += 300001;
  await searchLocations('Cache village');
  assert.equal(requests.mock.callCount(), 2);
});

test('five-second Worker timeout aborts a stalled response body and keeps Open-Meteo hits', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal: AbortSignal | null | undefined;
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (new URL(url).pathname !== '/geocode') return { ok: true, json: async () => ({ results: [paris] }) };
    signal = init.signal;
    return { ok: true, json: () => { started(); return new Promise(() => {}); } };
  });
  const pending = searchLocations('Slow city');
  await reading;
  t.mock.timers.tick(5000);
  assert.equal((await pending)[0].name, 'Paris');
  assert.ok(signal?.aborted);
});

test('Worker failure falls back to direct Open-Meteo only', async t => {
  const requests: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const request = new URL(url);
    requests.push(request);
    return request.pathname === '/geocode'
      ? new Response('', { status: 503 })
      : Response.json({ results: [paris] });
  });
  assert.equal((await searchLocations('Fallback village'))[0].name, 'Paris');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].hostname, 'geocoding-api.open-meteo.com');
  assert.equal(requests[1].searchParams.get('name'), 'Fallback village');
});

test('abort stops the Worker request without calling fallback', async t => {
  const controller = new AbortController();
  const requests = t.mock.method(globalThis, 'fetch', (_url: string, { signal }: RequestInit) =>
    new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason))));
  const result = searchLocations('Canceled village', controller.signal);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(requests.mock.callCount(), 1);
});

test('provider outages are distinct from empty results and retrying can recover', async t => {
  let outage = true;
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (outage) return new Response('', { status: 503 });
    return Response.json({ results: [] });
  });
  await assert.rejects(searchLocations('Retry a missing village'));
  outage = false;
  assert.deepEqual(await searchLocations('Retry a missing village'), []);
  assert.equal(fetch.mock.callCount(), 3);
});

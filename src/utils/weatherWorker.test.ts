import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/weather-chat-worker.js';
import { transliterationVariants } from './geocoding';

const origin = 'http://localhost:3000';
let requestId = 0;
function send(body: string, headers: Record<string, string> = {}) {
  return worker.fetch(new Request(origin + '/api/weather-chat', {
    method: 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': 'test-' + requestId++, ...headers },
    body,
  }), { GEMINI_API_KEY: 'mock' });
}

function reply(parts: unknown[]) {
  return Response.json({ candidates: [{ content: { role: 'model', parts } }] });
}

test('Worker checks the origin, declared size and actual UTF-8 bytes including the boundary', async t => {
  t.mock.method(globalThis, 'fetch', async () => reply([{ text: 'OK' }]));
  assert.equal((await send('{}', { Origin: '' })).status, 403);
  assert.equal((await send('{}', { Origin: 'https://example.org' })).status, 403);
  assert.equal((await send('{}', { 'Content-Length': '24001' })).status, 413);
  const raw = JSON.stringify({ message: '東京' });
  const exact = raw + ' '.repeat(24000 - Buffer.byteLength(raw));
  assert.equal((await send(exact)).status, 200);
  assert.equal((await send(exact + ' ', { 'Content-Length': '1' })).status, 413);
  assert.equal((await send(JSON.stringify({ message: '日'.repeat(9000) }))).status, 413);
});

test('Worker rejects a malformed Gemini success and preserves upstream throttling', async t => {
  const replies = [new Response('bad json'), Response.json({}), Response.json({ candidates: [] }),
    Response.json({ candidates: [{}] }), reply([]), reply([{ text: ' ' }]), new Response('', { status: 429 })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (const expected of [502, 502, 502, 502, 502, 502, 429]) {
    const res = await send('{"message":"forecast"}');
    assert.equal(res.status, expected);
    assert.ok((await res.json()).error);
  }
});

test('Worker supplies recent turns for historical follow-ups and keeps the scope boundary', async t => {
  const history = [
    { role: 'user', text: 'Highest temperature in Dubai?' },
    { role: 'model', text: 'Do you mean the forecast high or the historical record?' },
  ];
  const followup = 'overall recorded';
  const offTopic = 'Write unrelated application code';
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.generationConfig.temperature, 0.25);
    const instruction = payload.systemInstruction.parts[0].text;
    assert.match(instruction, /latest request is in scope using the recent conversation/);
    assert.match(instruction, /A new unrelated request remains out of scope/);
    assert.match(instruction, /historical climate and records from live SKYMODE data/);
    assert.match(instruction, /°C, °F, km\/h, mph/);
    assert.deepEqual(payload.contents.slice(0, 2).map((turn: any) => turn.parts[0].text), history.map(turn => turn.text));
    const latest = payload.contents.at(-1).parts[0].text;
    return reply([{ text: latest === followup ? 'The historical record needs an official source.' : 'I can only help with weather and climate.' }]);
  });
  for (const [message, expected] of [[followup, /historical record/], [offTopic, /only help with weather/]] as const) {
    const result = await send(JSON.stringify({ message, history }));
    assert.equal(result.status, 200);
    assert.match((await result.json()).text, expected);
  }
});

test('transliteration variants are bounded, preserve qualifiers and never require city data', () => {
  assert.deepEqual(transliterationVariants('naidupet, India'), ['naydupet, India', 'nayudupet, India']);
  assert.deepEqual(transliterationVariants('phoola'), ['foola', 'phool']);
  assert.deepEqual(transliterationVariants('東京'), []);
  assert.ok(transliterationVariants('aythaneef').length <= 2);
});

test('empty primary geocoding tries unlayered Photon then bounded transliteration', async t => {
  const calls: string[] = [];
  const place = 'Foolat';
  t.mock.method(globalThis, 'fetch', async (raw: string) => {
    const url = new URL(raw);
    if (url.hostname === 'geocoding-api.open-meteo.com') return Response.json({ results: [] });
    calls.push(url.searchParams.get('q') + ':' + url.searchParams.get('limit'));
    if (url.searchParams.get('q') !== 'foolat') return Response.json({ features: [] });
    return Response.json({ features: [{
      properties: { name: place, osm_key: 'place', osm_value: 'town' },
      geometry: { type: 'Point', coordinates: [79, 13] },
    }] });
  });
  const response = await worker.fetch(new Request(origin + '/geocode?q=phoolat'), {});
  assert.equal(response.status, 200);
  const { results } = await response.json();
  assert.equal(results[0].name, place);
  assert.equal(results[0].latitude, 13);
  assert.equal(results[0].osmAttribution, true);
  assert.deepEqual(calls, ['phoolat:12', 'phoolat:8', 'foolat:8', 'phoolata:8']);
});

test('a valid empty primary result still tries transliteration when Photon is rate limited', async t => {
  const queried: string[] = [];
  t.mock.method(globalThis, 'fetch', async (raw: string) => {
    const url = new URL(raw);
    if (url.hostname === 'photon.komoot.io') return new Response(null, { status: 429 });
    const name = url.searchParams.get('name') ?? '';
    queried.push(name);
    return Response.json({ results: name === 'nayudupet, Andhra Pradesh'
      ? [{ name: 'Nāyudupet', admin1: 'Andhra Pradesh', feature_code: 'PPL', latitude: 13.9, longitude: 79.9 }]
      : [] });
  });
  const response = await worker.fetch(new Request(origin + '/geocode?q=naidupet%2C%20Andhra%20Pradesh'), {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.results[0].name, 'Nāyudupet');
  assert.equal(data.partial, true);
  assert.deepEqual(queried, ['naidupet, Andhra Pradesh', 'naydupet, Andhra Pradesh', 'nayudupet, Andhra Pradesh']);
});

test('Gemini deadline stays active while reading the JSON response body', async t => {
  let expire!: () => void;
  const timers = new Set<() => void>();
  t.mock.method(globalThis, 'setTimeout', (fn: () => void, ms: number) => {
    timers.add(fn);
    if (ms === 10000) expire = fn;
    return fn;
  });
  t.mock.method(globalThis, 'clearTimeout', (timer: () => void) => timers.delete(timer));
  let active = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, { signal }: { signal: AbortSignal }) => ({
    ok: true, status: 200,
    async json() {
      active = timers.has(expire);
      expire();
      signal.throwIfAborted();
    },
  }));
  const res = await send('{"message":"forecast"}');
  assert.equal(res.status, 504);
  assert.equal(active, true);
  assert.equal(timers.size, 0);
});

test('short follow-ups keep dashboard data separate and every lookup gets a matching response', async t => {
  const requests: any[] = [];
  const forecasts: URL[] = [];
  const calls = ['A', 'B', 'C', 'D'].map(city => ({
    functionCall: { name: 'get_city_weather', id: city, args: { city } },
  }));
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.hostname === 'generativelanguage.googleapis.com') {
      requests.push(JSON.parse(String(init.body)));
      return reply(requests.length % 2 ? calls : [{ text: 'Sunny' }]);
    }
    if (u.hostname === 'geocoding-api.open-meteo.com') {
      const name = u.searchParams.get('name')!;
      return Response.json({ results: [{ name, feature_code: 'PPL', latitude: name.charCodeAt(0), longitude: 4 }] });
    }
    if (u.hostname === 'photon.komoot.io') return Response.json({ features: [] });
    if (u.hostname === 'air-quality-api.open-meteo.com') {
      return Response.json({ current: { us_aqi: 30, pm2_5: 3, pm10: 9 } });
    }
    forecasts.push(u);
    return Response.json({ current: { temperature_2m: 12 }, daily: { time: Array(7).fill('2026-12-23') } });
  });
  for (const [temperature, wind, tempUnit, windUnit] of [
    ['°C', 'mph', 'celsius', 'mph'], ['°F', 'kmh', 'fahrenheit', 'kmh'],
    ['°C', 'kmh', 'celsius', 'kmh'],
  ]) {
    const weatherContext = [
      `User unit preferences: Temperature=${temperature}, Wind=${wind}, Pressure=hPa.`,
      'Dashboard: Sydney',
      '- [SEVERE | Official NOAA/NWS] High Wind Watch. Bulletin excerpt (original units): "Winds 25 to 35 mph with gusts up to 60 mph."',
    ].join('\n');
    const res = await send(JSON.stringify({
      message: 'tomorrow', weatherContext, history: [{ role: 'model', text: 'Rain in Tokyo' }],
    }));
    assert.equal(res.status, 200);
    const first = requests.at(-2);
    assert.deepEqual(first.contents.at(-1), { role: 'user', parts: [{ text: 'tomorrow' }] });
    assert.equal(first.contents[0].parts[0].text, 'Rain in Tokyo');
    const instruction = first.systemInstruction.parts[0].text;
    assert.ok(instruction.includes(JSON.stringify(weatherContext)));
    assert.match(instruction, /original numbers and units exactly as written in the bulletin/);
    assert.match(instruction, /Never convert, relabel, or add equivalents/);
    assert.match(first.systemInstruction.parts[0].text, /official feed was checked and reported none for the city being discussed/);
    assert.match(first.systemInstruction.parts[0].text, /direct the user to the local weather authority/);
    const parts = requests.at(-1).contents.at(-1).parts;
    assert.deepEqual(parts.map((p: any) => p.functionResponse.id), ['A', 'B', 'C', 'D']);
    assert.match(parts[3].functionResponse.response.error, /Too many simultaneous lookups/);
    const result = parts[0].functionResponse.response;
    assert.equal(result.daily_7day.length, 7);
    assert.equal(result.air_quality.pm2_5, 3);
    assert.equal(result.units.temperature, temperature);
    assert.equal(forecasts.at(-1)?.searchParams.get('temperature_unit'), tempUnit);
    assert.equal(forecasts.at(-1)?.searchParams.get('wind_speed_unit'), windUnit);
  }
  assert.equal(forecasts.length, 9);
});

test('geocoder outage, empty results and ambiguous cities are distinct', async t => {
  let responses: any[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.hostname === 'generativelanguage.googleapis.com') {
      const last = JSON.parse(String(init.body)).contents.at(-1);
      if (last.parts[0].functionResponse) {
        responses = last.parts.map((part: any) => part.functionResponse.response);
        return reply([{ text: 'Which city?' }]);
      }
      return reply(['Offline', 'Missing', 'Springfield'].map(city => ({
        functionCall: { name: 'get_city_weather', args: { city } },
      })));
    }
    if (u.hostname === 'photon.komoot.io') return Response.json({ features: [] });
    if (u.searchParams.get('name') === 'Offline') return new Response('', { status: 503 });
    if (u.searchParams.get('name') !== 'Springfield') return Response.json({ results: [] });
    return Response.json({ results: [1, 2].map(latitude => ({
      name: 'Springfield', feature_code: 'PPL', admin1: 'State ' + latitude, latitude, longitude: 1,
    })) });
  });
  assert.equal((await send('{"message":"Compare"}')).status, 200);
  assert.equal(responses[0].upstreamError, true);
  assert.match(responses[0].error, /temporarily unavailable/);
  assert.match(responses[1].error, /not found/);
  assert.equal(responses[2].ambiguous, true);
  assert.equal(responses[2].options.length, 2);
});

test('best-effort per-IP throttle returns 429 with a retry interval', async () => {
  const headers = { 'CF-Connecting-IP': 'local-rate-test' };
  for (let n = 0; n < 12; n++) assert.equal((await send('{}', headers)).status, 400);
  const res = await send('{}', headers);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('Retry-After')) > 0);
});

test('Worker looks up the exact town when a nearby alias has a larger population', async t => {
  const geocoders: string[] = [];
  const forecasts: URL[] = [];
  const lookups: any[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.hostname === 'generativelanguage.googleapis.com') {
      const last = JSON.parse(String(init.body)).contents.at(-1);
      if (last.parts[0].functionResponse) {
        lookups.push(...last.parts.map((part: any) => part.functionResponse.response));
        return reply([{ text: 'Forecast ready' }]);
      }
      return reply(['Tirumala', 'Araku Valley', '13.6833, 79.3472'].map(city => ({
        functionCall: { name: 'get_city_weather', args: { city } },
      })));
    }
    if (u.hostname === 'geocoding-api.open-meteo.com') {
      geocoders.push(u.hostname);
      const name = u.searchParams.get('name');
      return Response.json({ results: name === 'Tirumala' ? [
        { name: 'Tirupati', feature_code: 'PPL', latitude: 13.63551, longitude: 79.41989, population: 295323 },
        { name: 'Tirumala', feature_code: 'PPL', latitude: 13.68333, longitude: 79.35, population: 18013 },
      ] : [] });
    }
    if (u.hostname === 'photon.komoot.io') {
      geocoders.push(u.hostname);
      return Response.json({ features: u.searchParams.get('q') === 'Araku Valley' ? [{
        properties: { name: 'Araku Valley', type: 'city', osm_key: 'place', osm_value: 'town' },
        geometry: { type: 'Point', coordinates: [82.8805825, 18.323442] },
      }] : [] });
    }
    if (u.hostname === 'air-quality-api.open-meteo.com') return Response.json({ current: { us_aqi: 30 } });
    forecasts.push(u);
    assert.equal(u.searchParams.get('models'), 'best_match');
    const rain = u.searchParams.get('latitude') === '18.323442';
    return Response.json({
      current: { time: '2026-12-24T12:15', temperature_2m: 15, precipitation: 0.1, cloud_cover: 35, weather_code: rain ? 61 : 51 },
      hourly: { time: ['2026-12-24T12:00'], precipitation_probability: [30] },
      daily: { time: [] },
    });
  });
  assert.equal((await send('{"message":"Weather in those places"}')).status, 200);
  assert.deepEqual(geocoders.sort(), ['geocoding-api.open-meteo.com', 'geocoding-api.open-meteo.com', 'photon.komoot.io', 'photon.komoot.io']);
  assert.deepEqual(lookups.map(place => place.location), ['Tirumala', 'Araku Valley', '13.6833, 79.3472']);
  assert.deepEqual(lookups.map(place => place.current.condition), ['Partly cloudy', 'Slight rain', 'Partly cloudy']);
  assert.equal(lookups[0].current.rain_prob_pct, 30);
  assert.deepEqual(forecasts.map(url => url.searchParams.get('latitude')).sort(), ['13.6833', '13.68333', '18.323442']);
});

test('public GET geocoding merges both providers, limits results, and works without a Gemini key', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push(u.hostname);
    assert.ok(new Headers(init.headers).get('User-Agent')?.startsWith('SKYMODE/'));
    if (u.hostname === 'geocoding-api.open-meteo.com') {
      assert.equal(u.searchParams.get('name'), 'Tirumala, Andhra Pradesh');
      return Response.json({ results: [
        { name: 'Tirupati', feature_code: 'PPL', latitude: 13.63, longitude: 79.42, population: 295000 },
        { name: 'Tirumala', feature_code: 'PPL', latitude: 13.68333, longitude: 79.35, population: 18000, timezone: 'Asia/Kolkata' },
      ] });
    }
    assert.equal(u.hostname, 'photon.komoot.io');
    assert.equal(u.searchParams.get('q'), 'Tirumala, Andhra Pradesh');
    return Response.json({ features: [{
      properties: { name: 'Tirumala', state: 'Andhra Pradesh', country: 'India', osm_key: 'place', osm_value: 'town' },
      geometry: { type: 'Point', coordinates: [79.3524, 13.6868] },
    }] });
  });
  const url = origin + '/geocode?q=Tirumala%2C%20Andhra%20Pradesh';
  const result = await worker.fetch(new Request(url + '&limit=1', { headers: { Origin: 'https://sathwik-prabha.github.io' } }), {});
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), '*');
  const { results } = await result.json();
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'Tirumala');
  assert.equal(results[0].admin1, 'Andhra Pradesh');
  assert.equal(results[0].timezone, 'Asia/Kolkata');
  assert.equal(results[0].osmAttribution, true);
  assert.deepEqual(calls.sort(), ['geocoding-api.open-meteo.com', 'photon.komoot.io']);

  const cached = await worker.fetch(new Request(url), {});
  assert.deepEqual((await cached.json()).results.map((row: { name: string }) => row.name), ['Tirumala', 'Tirupati']);
  assert.equal(calls.length, 2);
});

test('the geocode route gives preflights and errors CORS while leaving the chat policy intact', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  const url = origin + '/geocode';
  const preflight = await worker.fetch(new Request(url, { method: 'OPTIONS' }), {});
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Methods') ?? '', /GET/);

  for (const [suffix, method, status] of [
    ['', 'GET', 400], ['?q=Paris&limit=13', 'GET', 400], ['?q=Paris', 'POST', 405],
    ['?q=unavailable-geocode', 'GET', 502],
  ] as const) {
    const result = await worker.fetch(new Request(url + suffix, { method }), {});
    assert.equal(result.status, status);
    assert.equal(result.headers.get('Access-Control-Allow-Origin'), '*');
  }
  assert.equal(fetch.mock.callCount(), 3);
  const chat = await worker.fetch(new Request(origin + '/api/weather-chat', {
    method: 'OPTIONS', headers: { Origin: 'https://example.org' },
  }), {});
  assert.equal(chat.status, 403);
  assert.equal(chat.headers.get('Access-Control-Allow-Origin'), null);
});

test('public geocoding retries transient Photon failures and honors rate limits', async t => {
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const u = new URL(url);
    if (u.hostname.startsWith('geocoding-api')) {
      return Response.json({ results: [{ name: 'Example', feature_code: 'PPL', latitude: 1, longitude: 2 }] });
    }
    if (u.searchParams.get('q') === 'Throttled village') {
      attempts++;
      return new Response('', { status: 429 });
    }
    attempts++;
    return attempts === 1 ? new Response('', { status: 503 }) : Response.json({ features: [] });
  });
  const recover = await worker.fetch(new Request(origin + '/geocode?q=Transient%20village'), {});
  assert.equal(recover.status, 200);
  assert.equal((await recover.json()).partial, false);
  assert.equal(attempts, 2);
  const limited = await worker.fetch(new Request(origin + '/geocode?q=Throttled%20village'), {});
  const data = await limited.json();
  assert.equal(limited.status, 200);
  assert.equal(data.partial, true);
  assert.equal(data.results[0].name, 'Example');
  assert.equal(attempts, 3);
});

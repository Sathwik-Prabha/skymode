import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AlertFeedStatus, GeoLocation } from '../types/weather';
import { fetchWeatherAndAqi } from '../services/openMeteo';
import { fetchClimateNormals } from '../services/climateNormals';
import { fetchPushConfiguration } from '../services/pushConfiguration';
import { LifestyleCards } from '../components/LifestyleCards';
import { computeClimateNormalsFromArchive } from './climate';
import { buildSevenDayGardenPlan } from './gardenPlanner';
import { cachedForecastMessage, computeBestOutdoorWindow, formatLiveLocalIso, normalizeOpenMeteoWeather } from './weather';
import { buildWeatherContextSummary } from './weatherChat';
import { getWeatherSafety } from './weatherSafety';

const loc: GeoLocation = { id: 'trust-fixture', name: 'Test City', country: 'US', latitude: 41.1, longitude: -73.2, timezone: 'America/New_York' };
const forecast = {
  timezone: loc.timezone,
  current: { time: '2026-12-24T12:00', temperature_2m: 21, is_day: 1, weather_code: 0 },
  hourly: {
    time: ['2026-12-24T12:00', '2026-12-24T13:00', '2026-12-24T14:00'],
    temperature_2m: [21, 21, 22], wind_speed_10m: [5, 6, 5], precipitation_probability: [0, 0, 0],
  },
  daily: { time: ['2026-12-24'], temperature_2m_max: [24], temperature_2m_min: [16] },
};

test('the dashboard forecast resolves before a stalled AQI request and AQI times out independently', async t => {
  let aqiSignal: AbortSignal | undefined;
  const timeout = new AbortController();
  const original = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', (ms: number) => ms === 4000 ? timeout.signal : original(ms));
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (!url.includes('air-quality-api')) return Response.json(forecast);
    aqiSignal = init.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      aqiSignal?.addEventListener('abort', () => reject(aqiSignal?.reason), { once: true });
    });
  });
  let update!: (available: boolean) => void;
  const updated = new Promise<boolean>(resolve => { update = resolve; });
  const bundle = await fetchWeatherAndAqi(loc, { forceRefresh: true, onAirQuality: data => update(data.available) });
  assert.equal(bundle.current.temperatureC, 21);
  assert.ok(aqiSignal && !aqiSignal.aborted);
  assert.equal(bundle.airQuality.available, false);
  timeout.abort(new DOMException('AQI deadline', 'TimeoutError'));
  assert.equal(await updated, false);
});

test('AQI can arrive after a usable forecast without replacing forecast timestamp', async t => {
  const location = { ...loc, latitude: 41.2 };
  let reply!: (response: Response) => void;
  t.mock.method(globalThis, 'fetch', async (url: string) => url.includes('air-quality-api')
    ? new Promise<Response>(resolve => { reply = resolve; }) : Response.json(forecast));
  let publish!: (value: number | null) => void;
  const update = new Promise<number | null>(resolve => { publish = resolve; });
  const bundle = await fetchWeatherAndAqi(location, { forceRefresh: true, onAirQuality: data => publish(data.usAqi) });
  assert.equal(bundle.airQuality.usAqi, null);
  reply(Response.json({ current: { us_aqi: 160 } }));
  assert.equal(await update, 160);
  const cached = await fetchWeatherAndAqi(location);
  assert.equal(cached.fetchedAt, bundle.fetchedAt);
  assert.equal(cached.airQuality.usAqi, 160);
});

test('online upstream failure surfaces stale time and absence of cache is an error', async t => {
  const location = { ...loc, latitude: 41.3 };
  let outage = false;
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    outage ? new Response('', { status: 503 }) : Response.json(url.includes('air-quality-api') ? {} : forecast));
  const live = await fetchWeatherAndAqi(location, { forceRefresh: true });
  assert.equal(cachedForecastMessage(live), null);
  outage = true;
  const stale = await fetchWeatherAndAqi(location, { forceRefresh: true });
  assert.equal(stale.fromCache, true);
  assert.equal(stale.fetchedAt, live.fetchedAt);
  assert.match(cachedForecastMessage(stale) ?? '', /Stale \/ Cached forecast — last updated .*America\/New_York/);
  await assert.rejects(fetchWeatherAndAqi({ ...loc, latitude: 43.1 }), /503/);
});

test('fresh persisted forecast on a normal reload has no stale banner, but offline reuse does', async t => {
  const city = { ...loc, latitude: 41.7 };
  const saved = normalizeOpenMeteoWeather(forecast, null, city, Date.now() - 60_000);
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify(saved) },
  });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const request = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Fresh cache should not request an update');
  });
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const connection = { onLine: true };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: connection });
  t.after(() => {
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  const reloaded = await fetchWeatherAndAqi(city);
  assert.equal(reloaded.fetchedAt, saved.fetchedAt);
  assert.equal(cachedForecastMessage(reloaded), null);
  connection.onLine = false;
  assert.match(cachedForecastMessage(await fetchWeatherAndAqi(city)) ?? '', /Stale \/ Cached forecast/);
  assert.equal(request.mock.callCount(), 0);
});

test('archive pins ERA5, reports actual coverage and exposes HTTP 429 as unavailable', async t => {
  const time = Array.from({ length: 5 }, (_, i) => '2008-12-' + (20 + i));
  const raw = { daily: { time, temperature_2m_mean: time.map(() => 20) } };
  const baseline = computeClimateNormalsFromArchive(raw, '2026-12-24');
  assert.equal(baseline.baselinePeriod, '2008');
  assert.equal(baseline.yearsCovered, 1);
  assert.equal(baseline.sampleCount, 5);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(new URL(url).searchParams.get('models'), 'era5');
    return new Response('', { status: 429 });
  });
  await assert.rejects(fetchClimateNormals(loc, '2026-12-24', { forceRefresh: true }), /Climate normals temporarily unavailable.*rate limited/i);
});

test('missing garden readings stay unknown and cannot produce ideal planting or dry-week watering', () => {
  const day = normalizeOpenMeteoWeather(forecast, null, loc).daily[0];
  const unknown = buildSevenDayGardenPlan([day]);
  assert.equal(unknown.days[0].precipMm, null);
  assert.equal(unknown.days[0].precipProb, null);
  assert.equal(unknown.days[0].windMaxKmh, null);
  assert.equal(unknown.weeklyRainMm, null);
  assert.equal(unknown.supplementalWaterMm, null);
  assert.equal(unknown.days[0].isOptimalDay, false);
  assert.equal(unknown.days[0].wateringAction, 'check-soil');
  const dry = buildSevenDayGardenPlan([{ ...day, precipitationSumMm: 0, precipitationProbabilityMax: 0, windSpeedMaxKmh: 0 }]);
  assert.equal(dry.weeklyRainMm, 0);
  assert.equal(dry.days[0].plantingRating, 'ideal');
});

test('a static build does not request an Express push endpoint', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string) => Response.json({ publicKey: 'test-public-key' }));
  assert.equal(await fetchPushConfiguration(false), null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await fetchPushConfiguration(true), 'test-public-key');
  assert.equal(fetch.mock.calls[0].arguments[0], '/api/push/public-key');
});

test('official warning and Unhealthy AQI 160 reach clothing, outdoor, garden and Assistant context', () => {
  const bundle = normalizeOpenMeteoWeather(forecast, { current: { us_aqi: 160 } }, loc);
  const alerts: AlertFeedStatus = {
    officialFeedStatus: 'live', officialProvider: 'NOAA/NWS', note: '', checkedAt: Date.now(),
    alerts: [{
      id: 'https://api.weather.gov/alerts/test-warning', event: 'Flood Warning', severity: 'severe',
      urgency: 'Immediate', headline: 'Flood Warning', description: 'Heavy rain', instruction: null,
      areaDesc: loc.name, senderName: 'NOAA/NWS', expires: '2099-01-01T00:00:00Z', effective: null, source: 'nws',
    }],
  };
  const safety = getWeatherSafety(bundle, alerts);
  for (const status of [getWeatherSafety(bundle, null), getWeatherSafety({ ...bundle, airQuality: { ...bundle.airQuality, usAqi: null } }, alerts), safety]) {
    assert.equal(computeBestOutdoorWindow(bundle.hourly, 'C', 'kmh', status.reasons).available, false);
  }
  const html = renderToStaticMarkup(createElement(LifestyleCards, { bundle, safety, tempUnit: 'C', windUnit: 'kmh' }));
  assert.match(html, /Outfit Planner/);
  assert.match(html, /Outdoor timing guidance is paused/);
  assert.match(html, /Garden planner · outdoor guidance paused/);
  assert.match(html, /US EPA AQI 160 — Unhealthy/);
  assert.match(html, /https:\/\/api.weather.gov\/alerts\/test-warning/);
  const context = buildWeatherContextSummary(bundle, alerts, [], {
    tempUnit: 'C', windUnit: 'kmh', distanceUnit: 'km', pressureUnit: 'hPa', aqiScale: 'eu',
  });
  assert.match(context, /US EPA AQI 160 — Unhealthy/);
  assert.match(context, /Official warning: Flood Warning/);
});

test('city wall-clock strings cross DST without using the browser timezone', () => {
  assert.equal(formatLiveLocalIso(new Date('2026-03-08T06:59:00Z'), 'America/New_York'), '2026-03-08T01:59');
  assert.equal(formatLiveLocalIso(new Date('2026-03-08T07:00:00Z'), 'America/New_York'), '2026-03-08T03:00');
});

test('invalid and missing readings stay unknown instead of becoming benign weather codes', () => {
  const raw = structuredClone(forecast);
  const bundle = normalizeOpenMeteoWeather({
    ...raw,
    current: { ...raw.current, weather_code: null, precipitation: -1 },
    hourly: { ...raw.hourly, precipitation_probability: [null, 101, 0] },
  }, { current: { us_aqi: -1, european_aqi: 0 } }, loc);
  assert.equal(bundle.current.weatherCode, -1);
  assert.equal(bundle.current.precipitationMm, null);
  assert.deepEqual(bundle.hourly.map(h => h.precipitationProbability), [null, null, 0]);
  assert.equal(bundle.airQuality.usAqi, null);
  assert.equal(bundle.airQuality.europeanAqi, 0);
});


test('outdoor timing requires a complete forecast window and accepts measured zeroes', () => {
  const hourly = normalizeOpenMeteoWeather(forecast, null, loc, 0).hourly;
  const full = hourly.map(hour => ({ ...hour, weatherCode: 0, precipitationProbability: 0, windSpeedKmh: 0 }));
  assert.equal(computeBestOutdoorWindow(full, 'C').available, true);
  const incomplete = full.map((hour, index) => index === 1 ? { ...hour, windSpeedKmh: null } : hour);
  assert.equal(computeBestOutdoorWindow(incomplete, 'C').available, false);
});

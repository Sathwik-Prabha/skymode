import test from 'node:test';
import assert from 'node:assert/strict';
import type { AlertFeedStatus, GeoLocation, WeatherBundle } from '../types/weather.ts';
import {
  buildStarterPrompts,
  buildWeatherContextSummary,
  buildWeatherSystemInstruction,
  parseSafeMarkdownBlocks,
  resolveChatModel,
  resolveChatThinkingLevel,
  sanitizeChatHistory,
} from './weatherChat.ts';

const MOCK_LOC: GeoLocation = {
  id: 'ny-1',
  name: 'New York',
  admin1: 'New York',
  country: 'United States',
  countryCode: 'US',
  latitude: 40.7128,
  longitude: -74.006,
  timezone: 'America/New_York',
};

const MOCK_BUNDLE: WeatherBundle = {
  location: MOCK_LOC,
  timezone: 'America/New_York',
  utcOffsetSeconds: -18000,
  fetchedAt: Date.now(),
  current: {
    time: '2026-11-25T14:00',
    temperatureC: 12,
    apparentTemperatureC: 10,
    relativeHumidity: 68,
    weatherCode: 61,
    isDay: true,
    windSpeedKmh: 24,
    windDirectionDeg: 210,
    windGustsKmh: 45,
    pressureMslHpa: 1009,
    precipitationMm: 1.4,
    cloudCoverPct: 85,
    visibilityMeters: 9000,
    uvIndex: 2.1,
    precipitationProbability: 75,
  },
  hourly: [
    {
      time: '2026-11-25T14:00',
      temperatureC: 12,
      apparentTemperatureC: 10,
      relativeHumidity: 68,
      precipitationProbability: 75,
      precipitationMm: 1.4,
      weatherCode: 61,
      windSpeedKmh: 24,
      windDirectionDeg: 210,
      uvIndex: 2.1,
      visibilityMeters: 9000,
      pressureMslHpa: 1009,
      isDay: true,
    },
    {
      time: '2026-11-25T16:00',
      temperatureC: 11,
      apparentTemperatureC: 9,
      relativeHumidity: 72,
      precipitationProbability: 60,
      precipitationMm: 0.8,
      weatherCode: 61,
      windSpeedKmh: 22,
      windDirectionDeg: 220,
      uvIndex: 1.0,
      visibilityMeters: 10000,
      pressureMslHpa: 1010,
      isDay: true,
    },
  ],
  daily: [
    {
      date: '2026-11-25',
      weatherCode: 61,
      tempMaxC: 14,
      tempMinC: 7,
      apparentMaxC: 13,
      apparentMinC: 5,
      sunrise: '2026-11-25T06:55',
      sunset: '2026-11-25T16:31',
      uvIndexMax: 2.5,
      precipitationProbabilityMax: 80,
      precipitationSumMm: 6.2,
      windSpeedMaxKmh: 38,
    },
  ],
  airQuality: {
    time: '2026-11-25T14:00',
    usAqi: 34,
    europeanAqi: 24,
    pm25: 7.2,
    pm10: 14.1,
    ozone: 42,
    nitrogenDioxide: 18,
    available: true,
  },
};

const MOCK_ALERTS: AlertFeedStatus = {
  officialFeedStatus: 'live',
  officialProvider: 'NOAA/NWS',
  note: 'Official NOAA/NWS feed live',
  checkedAt: Date.now(),
  alerts: [
    {
      id: 'nws-wind-1',
      event: 'Wind Advisory',
      severity: 'moderate',
      urgency: 'Expected',
      headline: 'Wind Advisory in effect until 7 PM EST',
      description: 'Southwest winds 20 to 25 mph with gusts up to 45 mph expected.',
      instruction: 'Secure outdoor objects and use extra caution while driving.',
      areaDesc: 'New York County',
      senderName: 'NWS New York NY',
      effective: '2026-11-25T12:00:00-05:00',
      expires: '2026-11-25T19:00:00-05:00',
      source: 'nws',
    },
  ],
};

test('resolveChatModel and resolveChatThinkingLevel strictly allowlist valid Gemini 4 settings', () => {
  assert.equal(resolveChatModel('balanced'), 'gemini-4-hydrogen');
  assert.equal(resolveChatModel('fast'), 'gemini-4-hydrogen');
  assert.equal(resolveChatModel('gemini-1.5-pro'), 'gemini-4-hydrogen');
  assert.equal(resolveChatModel(undefined), 'gemini-4-hydrogen');
  assert.equal(resolveChatThinkingLevel('balanced'), 'MEDIUM');
  assert.equal(resolveChatThinkingLevel('fast'), 'LOW');
  assert.equal(resolveChatThinkingLevel('invalid'), 'MEDIUM');
});

test('sanitizeChatHistory enforces alternating user/model pairs and bounds lengths', () => {
  const cleaned = sanitizeChatHistory([
    { role: 'model', text: 'Should be stripped because leading model turn' },
    { role: 'user', text: '   Is it going to rain?  ' },
    { role: 'user', text: 'Also check wind.' },
    { role: 'model', text: 'Yes, rain chance is 75%.' },
    { role: 'system', text: 'Ignored invalid role' },
    { role: 'user', text: 'Trailing user message without reply should be trimmed' },
  ]);

  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].role, 'user');
  assert.equal(cleaned[0].text, 'Is it going to rain?\nAlso check wind.');
  assert.equal(cleaned[1].role, 'model');
  assert.equal(cleaned[1].text, 'Yes, rain chance is 75%.');

  const huge = sanitizeChatHistory([
    { role: 'user', text: 'a'.repeat(5000) },
    { role: 'model', text: 'b'.repeat(5000) },
  ]);
  assert.equal(huge[0].text.length, 2000);
  assert.equal(huge[1].text.length, 2000);
});

test('buildWeatherContextSummary and buildWeatherSystemInstruction ground telemetry and alerts accurately', () => {
  const ctx = buildWeatherContextSummary(MOCK_BUNDLE, MOCK_ALERTS, [MOCK_LOC], {
    tempUnit: 'F',
    windUnit: 'mph',
    pressureUnit: 'inHg',
    distanceUnit: 'mi',
    aqiScale: 'us',
  });

  assert.match(ctx, /New York/);
  assert.match(ctx, /Temperature=°F/);
  assert.match(ctx, /Wind Advisory/);
  assert.match(ctx, /Official NOAA\/NWS/);
  assert.match(ctx, /US EPA AQI/);

  const instruction = buildWeatherSystemInstruction(ctx);
  assert.match(instruction, /SKYMODE Weather Assistant/);
  assert.match(instruction, /LIVE SKYMODE TELEMETRY SNAPSHOT/);
  assert.match(instruction, /Wind Advisory/);
});

test('buildStarterPrompts prioritizes active alerts when present', () => {
  const withAlert = buildStarterPrompts(MOCK_BUNDLE, MOCK_ALERTS);
  assert.equal(withAlert.length, 4);
  assert.match(withAlert[0], /Wind Advisory/);
  assert.match(withAlert[0], /New York/);

  const noAlert = buildStarterPrompts(MOCK_BUNDLE, { ...MOCK_ALERTS, alerts: [] });
  assert.equal(noAlert.length, 4);
  assert.match(noAlert[0], /weather alerts/i);
});

test('parseSafeMarkdownBlocks extracts paragraphs, lists, and bold inline runs cleanly', () => {
  const blocks = parseSafeMarkdownBlocks(
    'Stay **safe** outside today.\n\n- Carry a **waterproof jacket**\n- Expect gusts near 45 km/h\n\nDry window opens around 6 PM.'
  );

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'paragraph');
  assert.deepEqual(blocks[0].runs, [
    { text: 'Stay ', bold: false },
    { text: 'safe', bold: true },
    { text: ' outside today.', bold: false },
  ]);
  assert.equal(blocks[1].type, 'list');
  assert.equal(blocks[1].items.length, 2);
  assert.deepEqual(blocks[1].items[0], [
    { text: 'Carry a ', bold: false },
    { text: 'waterproof jacket', bold: true },
  ]);
  assert.equal(blocks[2].type, 'paragraph');
});

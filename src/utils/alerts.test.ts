import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveOpenMeteoAdvisories,
  formatAlertTimestamp,
  mergeAndSortAlerts,
  normalizeNwsAlerts,
} from './alerts';
import type { WeatherBundle } from '../types/weather';

function makeCalmBundle(overrides?: Partial<WeatherBundle>): WeatherBundle {
  return {
    location: {
      id: '5128581',
      name: 'New York',
      country: 'United States',
      countryCode: 'US',
      latitude: 40.71,
      longitude: -74.01,
      timezone: 'America/New_York',
    },
    timezone: 'America/New_York',
    utcOffsetSeconds: -18000,
    current: {
      time: '2026-11-20T12:00',
      temperatureC: 18,
      apparentTemperatureC: 18,
      relativeHumidity: 50,
      weatherCode: 1,
      isDay: true,
      windSpeedKmh: 12,
      windDirectionDeg: 180,
      windGustsKmh: 18,
      pressureMslHpa: 1018,
      precipitationMm: 0,
      cloudCoverPct: 15,
      visibilityMeters: 16000,
      uvIndex: 4,
      precipitationProbability: 5,
    },
    hourly: Array.from({ length: 12 }, (_, i) => ({
      time: `2026-11-20T${String(12 + i).padStart(2, '0')}:00`,
      temperatureC: 18,
      apparentTemperatureC: 18,
      relativeHumidity: 50,
      precipitationProbability: 5,
      precipitationMm: 0,
      weatherCode: 1,
      windSpeedKmh: 12,
      windDirectionDeg: 180,
      uvIndex: 3,
      visibilityMeters: 16000,
      pressureMslHpa: 1018,
      isDay: i < 6,
    })),
    daily: [],
    airQuality: {
      time: '2026-11-20T12:00',
      usAqi: 38,
      europeanAqi: 22,
      pm25: 6.2,
      pm10: 11.4,
      ozone: 42,
      nitrogenDioxide: 12,
      available: true,
    },
    fetchedAt: Date.now(),
    ...overrides,
  };
}

test('normalizeNwsAlerts parses real GeoJSON warnings and filters expired/test alerts', () => {
  const nowMs = Date.parse('2026-11-21T06:00:00Z');
  const raw = {
    type: 'FeatureCollection',
    features: [
      {
        id: 'urn:oid:1',
        properties: {
          id: 'urn:oid:1',
          status: 'Actual',
          event: 'Flood Watch',
          severity: 'Severe',
          urgency: 'Future',
          headline: 'Flood Watch issued until 2:00PM EST',
          description: 'Heavy rain could produce localized flooding.',
          instruction: 'Monitor forecasts and avoid flooded roads.',
          areaDesc: 'Duval County',
          senderName: 'NWS Jacksonville FL',
          effective: '2026-11-21T01:17:00-05:00',
          expires: '2026-11-21T14:00:00-05:00',
        },
      },
      {
        id: 'urn:oid:2',
        properties: {
          status: 'Test',
          event: 'Required Weekly Test',
          severity: 'Minor',
          expires: '2026-11-21T18:00:00Z',
        },
      },
      {
        id: 'urn:oid:3',
        properties: {
          status: 'Actual',
          event: 'Expired Wind Advisory',
          severity: 'Moderate',
          expires: '2026-11-20T10:00:00Z',
        },
      },
    ],
  };

  const alerts = normalizeNwsAlerts(raw, nowMs);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].event, 'Flood Watch');
  assert.equal(alerts[0].severity, 'severe');
  assert.equal(alerts[0].source, 'nws');
  assert.equal(alerts[0].hazardKey, 'rain');
  assert.equal(normalizeNwsAlerts(null).length, 0);
});

test('deriveOpenMeteoAdvisories stays silent in calm conditions, uses Forecast-based notice labels, and never fabricates expires', () => {
  const calm = makeCalmBundle();
  assert.equal(deriveOpenMeteoAdvisories(calm).length, 0);

  const stormy = makeCalmBundle({
    current: {
      ...makeCalmBundle().current,
      weatherCode: 96,
      windGustsKmh: 85,
      visibilityMeters: 400,
    },
    airQuality: {
      ...makeCalmBundle().airQuality,
      usAqi: 175,
    },
  });

  const advisories = deriveOpenMeteoAdvisories(stormy);
  const events = advisories.map((a) => a.event);
  assert.ok(events.includes('Forecast-based thunderstorm & hail notice'));
  assert.ok(events.includes('Forecast-based high wind notice'));
  assert.ok(!events.includes('Forecast-based air quality notice'));
  assert.ok(events.includes('Forecast-based low visibility notice'));
  assert.ok(advisories.every((a) => a.source === 'open-meteo-derived'));
  assert.ok(advisories.every((a) => a.expires === null), 'Derived notices must never fabricate expiration times');
  assert.ok(advisories.every((a) => Boolean(a.windowLabel)), 'Derived notices must specify evaluated window');
  assert.ok(advisories.every((a) => a.event.startsWith('Forecast-based ')));
});

test('mergeAndSortAlerts ranks severity properly and deduplicates overlapping hazards in favor of official alerts', () => {
  const official = normalizeNwsAlerts(
    {
      features: [
        {
          id: 'nws-rain',
          properties: {
            status: 'Actual',
            event: 'Flood Watch',
            severity: 'Severe',
            urgency: 'Future',
            headline: 'Official Flood Watch',
            expires: '2099-01-01T00:00:00Z',
          },
        },
      ],
    },
    Date.now()
  );

  const bundle = makeCalmBundle({
    current: {
      ...makeCalmBundle().current,
      weatherCode: 65,
      precipitationMm: 14,
      apparentTemperatureC: 43,
    },
  });
  const derived = deriveOpenMeteoAdvisories(bundle);
  const merged = mergeAndSortAlerts(official, derived);

  // Extreme heat notice (extreme) should sort first, official Flood Watch (severe) should suppress derived rain notice
  assert.equal(merged.length, 2);
  assert.equal(merged[0].event, 'Forecast-based extreme heat notice');
  assert.equal(merged[1].event, 'Flood Watch');
  assert.equal(merged[1].source, 'nws');
});

test('formatAlertTimestamp renders offset ISO and local Open-Meteo ISO cleanly with timezone', () => {
  const formattedOffset = formatAlertTimestamp('2026-11-21T14:00:00-05:00', 'America/New_York');
  assert.match(formattedOffset, /Nov 21.*2:00\s*PM.*EST/i);

  const formattedLocal = formatAlertTimestamp('2026-11-20T19:30', 'Europe/Paris');
  assert.match(formattedLocal, /Nov 20.*7:30\s*PM/i);
  assert.equal(formatAlertTimestamp(null, 'UTC'), '—');
});

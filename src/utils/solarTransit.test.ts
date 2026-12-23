import test from 'node:test';
import assert from 'node:assert/strict';
import type { WeatherBundle } from '../types/weather.ts';
import { computeSolarTransit } from './solarTransit.ts';

function makeBundle(overrides?: {
  sunrise?: string | null;
  sunset?: string | null;
  tomorrowSunrise?: string | null;
  isDay?: boolean;
}): WeatherBundle {
  const sunrise = overrides && 'sunrise' in overrides ? overrides.sunrise ?? null : '2026-11-25T06:54';
  const sunset = overrides && 'sunset' in overrides ? overrides.sunset ?? null : '2026-11-25T16:30';
  const tomorrowSunrise =
    overrides && 'tomorrowSunrise' in overrides ? overrides.tomorrowSunrise ?? null : '2026-11-26T06:55';

  return {
    location: {
      id: 'ny',
      name: 'New York',
      country: 'United States',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
    },
    timezone: 'America/New_York',
    utcOffsetSeconds: -18000,
    fetchedAt: Date.now(),
    current: {
      time: '2026-11-25T11:42',
      temperatureC: 11,
      apparentTemperatureC: 9,
      relativeHumidity: 60,
      weatherCode: 1,
      isDay: overrides?.isDay ?? true,
      windSpeedKmh: 14,
      windDirectionDeg: 280,
      windGustsKmh: 22,
      pressureMslHpa: 1018,
      precipitationMm: 0,
      cloudCoverPct: 20,
      visibilityMeters: 16000,
      uvIndex: 3,
      precipitationProbability: 10,
    },
    hourly: [],
    daily: [
      {
        date: '2026-11-25',
        weatherCode: 1,
        tempMaxC: 13,
        tempMinC: 5,
        apparentMaxC: 12,
        apparentMinC: 3,
        sunrise,
        sunset,
        uvIndexMax: 3.1,
        precipitationProbabilityMax: 15,
        precipitationSumMm: 0,
        windSpeedMaxKmh: 20,
      },
      {
        date: '2026-11-26',
        weatherCode: 2,
        tempMaxC: 12,
        tempMinC: 4,
        apparentMaxC: 11,
        apparentMinC: 2,
        sunrise: tomorrowSunrise,
        sunset: '2026-11-26T16:29',
        uvIndexMax: 2.9,
        precipitationProbabilityMax: 10,
        precipitationSumMm: 0,
        windSpeedMaxKmh: 18,
      },
    ],
    airQuality: {
      time: null,
      usAqi: null,
      europeanAqi: null,
      pm25: null,
      pm10: null,
      ozone: null,
      nitrogenDioxide: null,
      available: false,
    },
  };
}

test('computeSolarTransit places sun at exact zenith at solar noon with 100% relative altitude', () => {
  const bundle = makeBundle(); // 06:54 to 16:30 => 9h 36m => midpoint 11:42
  const transit = computeSolarTransit(bundle, '24h', new Date(), '2026-11-25T11:42');

  assert.equal(transit.available, true);
  assert.equal(transit.isAboveHorizon, true);
  assert.equal(transit.phase, 'solar-noon');
  assert.equal(transit.progressPct, 50);
  assert.equal(transit.relativeAltitudePct, 100);
  assert.equal(transit.daylightLabel, '9h 36m');
  assert.equal(transit.solarNoonIso, '2026-11-25T11:42');
  assert.equal(transit.arc.sunX, transit.arc.centerX);
  assert.equal(transit.arc.sunY, transit.arc.horizonY - transit.arc.radiusY);
  assert.ok(transit.arc.traversedPathD && transit.arc.traversedPathD.includes('A 122 76'));
  assert.ok(transit.arc.traversedFillD && transit.arc.traversedFillD.endsWith('Z'));
});

test('computeSolarTransit detects golden hour near sunrise and sunset with accurate countdowns', () => {
  const bundle = makeBundle();

  const dawn = computeSolarTransit(bundle, '24h', new Date(), '2026-11-25T07:10');
  assert.equal(dawn.isAboveHorizon, true);
  assert.equal(dawn.phase, 'golden-morning');
  assert.ok(dawn.arc.sunX > dawn.arc.sunriseX && dawn.arc.sunX < dawn.arc.centerX);
  assert.ok(dawn.arc.sunY < dawn.arc.horizonY);

  const dusk = computeSolarTransit(bundle, '24h', new Date(), '2026-11-25T16:00');
  assert.equal(dusk.isAboveHorizon, true);
  assert.equal(dusk.phase, 'golden-evening');
  assert.equal(dusk.statusCountdownLabel, '30m to sunset');
  assert.ok(dusk.arc.sunX > dusk.arc.centerX && dusk.arc.sunX < dusk.arc.sunsetX);
});

test('computeSolarTransit places sun smoothly below horizon before sunrise and after sunset', () => {
  const bundle = makeBundle({ isDay: false });

  const preDawn = computeSolarTransit(bundle, '24h', new Date(), '2026-11-25T06:24');
  assert.equal(preDawn.isAboveHorizon, false);
  assert.equal(preDawn.phase, 'pre-dawn');
  assert.equal(preDawn.statusCountdownLabel, '30m to sunrise');
  assert.ok(preDawn.arc.sunX < preDawn.arc.sunriseX);
  assert.ok(preDawn.arc.sunY > preDawn.arc.horizonY);
  assert.equal(preDawn.arc.traversedPathD, null);

  const night = computeSolarTransit(bundle, '24h', new Date(), '2026-11-25T21:00');
  assert.equal(night.isAboveHorizon, false);
  assert.equal(night.phase, 'night');
  assert.equal(night.statusCountdownLabel, '9h 55m to sunrise');
  assert.ok(night.arc.sunX > night.arc.sunsetX);
  assert.ok(night.arc.sunY > night.arc.horizonY);
});

test('computeSolarTransit labels Morning before solar noon, Afternoon noon-5, Evening 5 PM+ before sunset', () => {
  // Los Angeles Dec: sunrise 06:55, sunset 16:48, solar noon ~11:51
  const la = makeBundle({ sunrise: '2026-12-23T06:55', sunset: '2026-12-23T16:48' });
  const morning = computeSolarTransit(la, '24h', new Date(), '2026-12-23T08:06');
  assert.equal(morning.phase, 'morning');
  assert.equal(morning.phaseLabel, 'Morning ascent');

  const afternoon = computeSolarTransit(la, '24h', new Date(), '2026-12-23T14:00');
  assert.equal(afternoon.phase, 'afternoon');
  assert.equal(afternoon.phaseLabel, 'Afternoon descent');

  // Johannesburg Dec: sunrise 05:13, sunset 19:00 — 18:11 is Evening, not Afternoon
  const joburg = makeBundle({ sunrise: '2026-12-23T05:13', sunset: '2026-12-23T19:00' });
  const evening = computeSolarTransit(joburg, '24h', new Date(), '2026-12-23T18:11');
  assert.equal(evening.phase, 'evening');
  assert.equal(evening.phaseLabel, 'Evening descent');
  assert.equal(evening.statusCountdownLabel, '49m to sunset');

  // Berlin Dec: sunset 15:55 — 17:15 is after sunset / night
  const berlin = makeBundle({ sunrise: '2026-12-23T08:15', sunset: '2026-12-23T15:55', isDay: false });
  const night = computeSolarTransit(berlin, '24h', new Date(), '2026-12-23T17:15');
  assert.equal(night.phase, 'night');
  assert.equal(night.phaseLabel, 'After sunset');
});

test('computeSolarTransit degrades gracefully when sunrise or sunset is missing', () => {
  const bundle = makeBundle({ sunrise: null, sunset: null });
  const transit = computeSolarTransit(bundle, '12h', new Date(), '2026-11-25T12:00');

  assert.equal(transit.available, false);
  assert.equal(Number.isFinite(transit.arc.sunX), true);
  assert.equal(Number.isFinite(transit.arc.sunY), true);
  assert.equal(transit.daylightLabel, 'Unavailable');
});

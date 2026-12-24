import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTwelveHourOutfitPlan } from './outfitPlanner';
import type { HourlyPoint, WeatherBundle } from '../types/weather';

function makeHour(
  hour: number,
  tempC: number,
  opts?: {
    feelsC?: number;
    precipProb?: number;
    precipMm?: number;
    weatherCode?: number;
    windKmh?: number;
    uv?: number;
    isDay?: boolean;
  }
): HourlyPoint {
  const day = 21 + Math.floor(hour / 24);
  const hr = hour % 24;
  return {
    time: `2026-11-${String(day).padStart(2, '0')}T${String(hr).padStart(2, '0')}:00`,
    temperatureC: tempC,
    apparentTemperatureC: opts?.feelsC ?? tempC,
    relativeHumidity: 55,
    precipitationProbability: opts?.precipProb ?? 5,
    precipitationMm: opts?.precipMm ?? 0,
    weatherCode: opts?.weatherCode ?? 0,
    windSpeedKmh: opts?.windKmh ?? 10,
    windDirectionDeg: 180,
    uvIndex: opts?.uv ?? (hr >= 9 && hr <= 15 ? 3.5 : 0),
    visibilityMeters: 16000,
    pressureMslHpa: 1016,
    isDay: opts?.isDay ?? (hr >= 7 && hr <= 17),
  };
}

function makeBundle(hourly: HourlyPoint[]): WeatherBundle {
  const first = hourly[0];
  return {
    location: {
      id: '5128581',
      name: 'New York',
      country: 'United States',
      latitude: 40.71,
      longitude: -74.01,
      timezone: 'America/New_York',
    },
    timezone: 'America/New_York',
    utcOffsetSeconds: -18000,
    fetchedAt: 1700000000000,
    current: {
      time: first?.time ?? '2026-11-21T11:00',
      temperatureC: first?.temperatureC ?? 18,
      apparentTemperatureC: first?.apparentTemperatureC ?? 18,
      relativeHumidity: 55,
      weatherCode: first?.weatherCode ?? 0,
      isDay: first?.isDay ?? true,
      windSpeedKmh: first?.windSpeedKmh ?? 10,
      windDirectionDeg: 180,
      windGustsKmh: 16,
      pressureMslHpa: 1016,
      precipitationMm: first?.precipitationMm ?? 0,
      cloudCoverPct: 20,
      visibilityMeters: 16000,
      uvIndex: first?.uvIndex ?? 2,
      precipitationProbability: first?.precipitationProbability ?? 5,
    },
    hourly,
    daily: [],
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

test('buildTwelveHourOutfitPlan recommends packable warm layers and rain shell when afternoon cools and turns wet', () => {
  // 12 hours: starts 19°C dry at 11 AM, cools to 9°C with 80% rain arriving at 5 PM (index 6)
  const hourly = Array.from({ length: 14 }, (_, i) =>
    makeHour(11 + i, 19 - i, {
      feelsC: 19 - i,
      precipProb: i >= 6 ? 80 : 5,
      precipMm: i >= 6 ? 2.4 : 0,
      weatherCode: i >= 6 ? 61 : 1,
    })
  );

  const plan = buildTwelveHourOutfitPlan(makeBundle(hourly), 'C', 'kmh');
  assert.equal(plan.available, true);
  assert.equal(plan.hours.length, 12);
  assert.equal(plan.blocks.length, 3);
  assert.match(plan.trendSummary, /Feels cooling 19° → 8°/);
  assert.equal(plan.wetStartLabel, '5 PM');
  assert.match(plan.precipSummary, /Precipitation signal from 5 PM · 80% peak precipitation probability/);

  const midLayer = plan.fullDayLayers.find((l) => l.slot === 'mid');
  assert.ok(midLayer, 'should include a mid layer for cooling trend');
  assert.equal(midLayer.timing, 'pack-later');

  const outerLayer = plan.fullDayLayers.find((l) => l.slot === 'outer');
  assert.ok(outerLayer, 'should include a rain outer shell');
  assert.equal(outerLayer.timing, 'pack-later');
  assert.match(outerLayer.timingLabel, /Needed by 5 PM/);

  // Block 0 (first 4h: 11 AM - 2 PM) should be dry, while Block 2 (7 PM - 10 PM) should be rainy
  assert.equal(plan.blocks[0].hasRain, false);
  assert.equal(plan.blocks[2].hasRain, true);
});

test('buildTwelveHourOutfitPlan handles hot dry sunny days and converts labels cleanly to Fahrenheit', () => {
  const hourly = Array.from({ length: 12 }, (_, i) =>
    makeHour(9 + i, 26 + Math.min(5, i), {
      feelsC: 27 + Math.min(5, i),
      precipProb: 5,
      uv: 7.5,
      isDay: true,
    })
  );

  const planF = buildTwelveHourOutfitPlan(makeBundle(hourly), 'F', 'mph');
  assert.equal(planF.available, true);
  assert.equal(planF.precipSummary, 'Low modeled precipitation over the next 12 hours');
  assert.match(planF.trendSummary, /Feels warming 81° → 90°/);

  const base = planF.fullDayLayers.find((l) => l.slot === 'base');
  assert.ok(base);
  assert.match(base.suggestion, /linen|light/i);

  const gear = planF.fullDayLayers.find((l) => l.slot === 'accessories');
  assert.ok(gear);
  assert.match(gear.suggestion, /Sunglasses|SPF/i);
});

test('buildTwelveHourOutfitPlan handles freezing snow conditions and sparse hourly fallback', () => {
  const snowyHourly = Array.from({ length: 12 }, (_, i) =>
    makeHour(8 + i, -2 - (i % 3), {
      feelsC: -5,
      precipProb: 70,
      precipMm: 1.8,
      weatherCode: 73,
    })
  );
  const snowPlan = buildTwelveHourOutfitPlan(makeBundle(snowyHourly), 'C', 'kmh');
  assert.equal(snowPlan.headline, 'Insulated winter layers');
  const outer = snowPlan.fullDayLayers.find((l) => l.slot === 'outer');
  assert.ok(outer && /parka|winter coat/i.test(outer.suggestion));

  // Fallback when hourly data is empty
  const emptyPlan = buildTwelveHourOutfitPlan(makeBundle([]), 'C', 'kmh');
  assert.equal(emptyPlan.available, false);
  assert.equal(emptyPlan.blocks.length, 0);
  assert.ok(emptyPlan.fullDayLayers.length >= 2);

  // Imperial distance unit formats expected rainfall in inches when rain probability < 35%
  const lowProbWetHourly = Array.from({ length: 12 }, (_, i) =>
    makeHour(10 + i, 16, {
      feelsC: 16,
      precipProb: 20,
      precipMm: 0.6,
      weatherCode: 61,
    })
  );
  const imperialRainPlan = buildTwelveHourOutfitPlan(makeBundle(lowProbWetHourly), 'F', 'mph', 'mi');
  const imperialOuter = imperialRainPlan.fullDayLayers.find((l) => l.slot === 'outer');
  assert.ok(imperialOuter && /in precipitation expected/.test(imperialOuter.reason));
});

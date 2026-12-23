import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClimateAnomalyReport,
  circularDayDistance,
  computeClimateNormalsFromArchive,
  extractMonthDay,
  formatPrecipAmount,
  formatSignedPrecipDelta,
  formatSignedTempDelta,
} from './climate';
import type { WeatherBundle } from '../types/weather';

function makeArchivePayload(years: number[], month: number, days: number[], tempBase: number, precipBase: number) {
  const time: string[] = [];
  const temperature_2m_mean: number[] = [];
  const temperature_2m_max: number[] = [];
  const temperature_2m_min: number[] = [];
  const precipitation_sum: number[] = [];

  for (const yr of years) {
    for (const day of days) {
      time.push(`${yr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
      const offset = (yr - years[0]) * 0.1;
      const meanT = tempBase + offset;
      temperature_2m_mean.push(meanT);
      temperature_2m_max.push(meanT + 4);
      temperature_2m_min.push(meanT - 4);
      precipitation_sum.push(day % 2 === 0 ? precipBase : 0);
    }
  }

  return {
    daily: {
      time,
      temperature_2m_mean,
      temperature_2m_max,
      temperature_2m_min,
      precipitation_sum,
    },
  };
}

function makeSampleBundle(overrides?: {
  tempC?: number;
  highC?: number;
  lowC?: number;
  dailyPrecips?: number[];
}): WeatherBundle {
  const highC = overrides?.highC ?? 19;
  const lowC = overrides?.lowC ?? 11;
  const tempC = overrides?.tempC ?? 17;
  const dailyPrecips = overrides?.dailyPrecips ?? [0, 0, 2, 0, 1, 0, 0];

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
      time: '2026-11-21T12:00',
      temperatureC: tempC,
      apparentTemperatureC: tempC - 1,
      relativeHumidity: 50,
      weatherCode: 0,
      isDay: true,
      windSpeedKmh: 10,
      windDirectionDeg: 180,
      windGustsKmh: 16,
      pressureMslHpa: 1015,
      precipitationMm: dailyPrecips[0] ?? 0,
      cloudCoverPct: 10,
      visibilityMeters: 16000,
      uvIndex: 3,
      precipitationProbability: 10,
    },
    hourly: [],
    daily: dailyPrecips.map((p, idx) => ({
      date: `2026-11-${String(21 + idx).padStart(2, '0')}`,
      weatherCode: p > 0 ? 61 : 0,
      tempMaxC: highC,
      tempMinC: lowC,
      apparentMaxC: highC,
      apparentMinC: lowC,
      sunrise: '2026-11-21T06:49',
      sunset: '2026-11-21T16:33',
      uvIndexMax: 3,
      precipitationProbabilityMax: p > 0 ? 60 : 5,
      precipitationSumMm: p,
      windSpeedMaxKmh: 15,
    })),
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

test('extractMonthDay and circularDayDistance handle calendar parsing and Dec/Jan wrap-around', () => {
  assert.deepEqual(extractMonthDay('2026-11-21T11:45'), { month: 11, day: 21, key: '11-21' });
  assert.equal(circularDayDistance(11, 21, 11, 28), 7);
  assert.equal(circularDayDistance(12, 29, 1, 2), 4);
  assert.equal(circularDayDistance(1, 3, 12, 30), 4);
});

test('computeClimateNormalsFromArchive computes 1991–2020 seasonal normals and rejects malformed data', () => {
  const years = [1991, 2000, 2010, 2020];
  const raw = makeArchivePayload(years, 11, [15, 18, 21, 24, 27], 8.0, 6.0);
  // Add an out-of-window July date that must be ignored
  raw.daily.time.push('2005-07-15');
  raw.daily.temperature_2m_mean.push(35.0);
  raw.daily.temperature_2m_max.push(40.0);
  raw.daily.temperature_2m_min.push(30.0);
  raw.daily.precipitation_sum.push(50.0);

  const baseline = computeClimateNormalsFromArchive(raw, '2026-11-21', 7, 1700000000000);
  assert.equal(baseline.baselinePeriod, '1991–2020');
  assert.equal(baseline.centerMonthDay, '11-21');
  assert.equal(baseline.windowDays, 15);
  assert.equal(baseline.sampleCount, 20);
  assert.equal(baseline.yearsCovered, 4);
  // 2 of 5 days per year are even (18, 24) with 6mm -> avg 2.4mm/day, 40% wet days
  assert.ok(baseline.normalDailyPrecipMm !== null);
  assert.ok(Math.abs(baseline.normalDailyPrecipMm - 2.4) < 0.01);
  assert.ok(baseline.normal7DayPrecipMm !== null);
  assert.ok(Math.abs(baseline.normal7DayPrecipMm - 16.8) < 0.05);
  assert.equal(baseline.wetDayFrequencyPct, 40);
  assert.ok(baseline.normalMeanC > 8.5 && baseline.normalMeanC < 10.5);
  assert.ok(baseline.tempP90C >= baseline.tempP10C);

  assert.throws(() => computeClimateNormalsFromArchive({}, '2026-11-21'), /daily observations/i);
});

test('buildClimateAnomalyReport classifies warm/cold temperature and dry/wet precipitation anomalies accurately', () => {
  const baseline = {
    baselinePeriod: '1991–2020',
    centerMonthDay: '11-21',
    windowDays: 15,
    sampleCount: 450,
    yearsCovered: 30,
    normalMeanC: 9.0,
    normalHighC: 13.0,
    normalLowC: 5.0,
    tempP10C: 3.5,
    tempP90C: 14.5,
    normalDailyPrecipMm: 3.0,
    normal7DayPrecipMm: 21.0,
    wetDayFrequencyPct: 32,
    fetchedAt: 1700000000000,
  };

  // Warm + dry scenario (mean = 15°C vs 9°C norm = +6°C; 7-day precip = 3mm vs 21mm norm = -86%)
  const warmDry = buildClimateAnomalyReport(
    makeSampleBundle({ tempC: 17, highC: 19, lowC: 11, dailyPrecips: [0, 0, 2, 0, 1, 0, 0] }),
    baseline
  );
  assert.equal(warmDry.tempAnomalyC, 6);
  assert.equal(warmDry.tempTier, 'much-warmer');
  assert.ok(warmDry.tempGaugePct > 70);
  assert.equal(warmDry.sevenDayPrecipMm, 3);
  assert.equal(warmDry.sevenDayPrecipDeltaMm, -18);
  assert.equal(warmDry.sevenDayPrecipPctDiff, -86);
  assert.equal(warmDry.sevenDayPrecipTier, 'much-drier');
  assert.ok(warmDry.sevenDayPrecipGaugePct !== null);
  assert.ok(warmDry.sevenDayPrecipGaugePct < 25);

  // Cold + wet scenario (mean = 4°C vs 9°C norm = -5°C; 7-day precip = 45mm vs 21mm norm)
  const coldWet = buildClimateAnomalyReport(
    makeSampleBundle({ tempC: 5, highC: 7, lowC: 1, dailyPrecips: [10, 8, 7, 5, 5, 5, 5] }),
    baseline
  );
  assert.equal(coldWet.tempAnomalyC, -5);
  assert.equal(coldWet.tempTier, 'much-colder');
  assert.ok(coldWet.tempGaugePct < 30);
  assert.equal(coldWet.sevenDayPrecipTier, 'much-wetter');
  assert.ok(coldWet.sevenDayPrecipGaugePct !== null);
  assert.ok(coldWet.sevenDayPrecipGaugePct > 75);
});

test('signed delta formatters scale Celsius/Fahrenheit and mm/inches without offset errors', () => {
  assert.equal(formatSignedTempDelta(5, 'C'), '+5.0°C');
  assert.equal(formatSignedTempDelta(5, 'F'), '+9.0°F');
  assert.equal(formatSignedTempDelta(-2.5, 'F'), '-4.5°F');
  assert.equal(formatSignedTempDelta(-0.01, 'C'), '0.0°C');

  assert.equal(formatPrecipAmount(25.4, 'km'), '25.4 mm');
  assert.equal(formatPrecipAmount(25.4, 'mi'), '1.00 in');
  assert.equal(formatSignedPrecipDelta(-12.7, 'km'), '-12.7 mm');
  assert.equal(formatSignedPrecipDelta(-12.7, 'mi'), '-0.50 in');
});

test('missing archive fields remain unavailable without inventing highs, lows or dry days', () => {
  const { daily } = makeArchivePayload([2020], 11, [18, 19, 20, 21, 22], 10, 2);
  const baseline = computeClimateNormalsFromArchive({
    daily: { time: daily.time, temperature_2m_mean: daily.temperature_2m_mean },
  }, '2026-11-21');
  assert.equal(baseline.normalMeanC, 10);
  assert.equal(baseline.normalHighC, null);
  assert.equal(baseline.normalLowC, null);
  assert.equal(baseline.normalDailyPrecipMm, null);
  assert.equal(baseline.normal7DayPrecipMm, null);
  assert.equal(baseline.wetDayFrequencyPct, null);
  const report = buildClimateAnomalyReport(makeSampleBundle(), baseline);
  assert.equal(report.sevenDayPrecipDeltaMm, null);
  assert.equal(report.todayPrecipTier, null);
  assert.throws(() => computeClimateNormalsFromArchive({ daily: { time: daily.time } }, '2026-11-21'), /Insufficient/);
});

test('partial precipitation uses only valid days and counts genuine zeroes', () => {
  const { daily } = makeArchivePayload([2020], 11, [18, 19, 20, 21, 22], 10, 2);
  const baseline = computeClimateNormalsFromArchive({
    daily: { ...daily, precipitation_sum: [null, 4, 0, -1, null] },
  }, '2026-11-21');
  assert.equal(baseline.normalDailyPrecipMm, 2);
  assert.equal(baseline.wetDayFrequencyPct, 50);
  const bundle = makeSampleBundle({ dailyPrecips: [4, 0, 3] });
  bundle.daily[0].precipitationSumMm = null;
  bundle.current.precipitationMm = 12;
  const report = buildClimateAnomalyReport(bundle, baseline);
  assert.equal(report.todayPrecipMm, null);
  assert.equal(report.todayPrecipDeltaMm, null);
  assert.equal(report.precipDays, 2);
  assert.equal(report.sevenDayPrecipMm, 3);
  assert.equal(report.sevenDayPrecipDeltaMm, -1);
  for (const day of bundle.daily) day.precipitationSumMm = null;
  const missing = buildClimateAnomalyReport(bundle, baseline);
  assert.equal(missing.sevenDayPrecipMm, null);
  assert.equal(missing.sevenDayPrecipTier, null);
});

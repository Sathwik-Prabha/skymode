import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNaturalSummary,
  buildNextSixHoursTimeline,
  calculateDewPointC,
  celsiusToFahrenheit,
  classifyAqi,
  computeBestOutdoorWindow,
  computeDaylightInfo,
  computePressureTrend,
  degreesToCompass,
  formatCityClock,
  formatCityClockParts,
  formatLocalDateShort,
  formatLocalIsoHour,
  formatLocationSubtitle,
  formatPressure,
  formatRelativeUpdated,
  formatTemp,
  formatTempPrecise,
  formatVisibility,
  formatWind,
  getMoonPhaseInfo,
  getOutfitRecommendations,
  getTodaysVibe,
  getWeatherCondition,
  getWindDirectionInfo,
  normalizeOpenMeteoWeather,
} from './weather';
import type { GeoLocation, HourlyPoint } from '../types/weather';

const SAMPLE_LOC: GeoLocation = {
  id: '2950159',
  name: 'Berlin',
  admin1: 'Berlin',
  country: 'Germany',
  countryCode: 'DE',
  latitude: 52.52,
  longitude: 13.41,
  timezone: 'Europe/Berlin',
};

function makeSampleForecast() {
  const hourlyTimes = Array.from({ length: 28 }, (_, i) => {
    const day = 20 + Math.floor((10 + i) / 24);
    const hr = (10 + i) % 24;
    return `2026-11-${String(day).padStart(2, '0')}T${String(hr).padStart(2, '0')}:00`;
  });

  return {
    timezone: 'Europe/Berlin',
    utc_offset_seconds: 3600,
    current: {
      time: '2026-11-20T12:15',
      temperature_2m: 19.4,
      apparent_temperature: 18.6,
      relative_humidity_2m: 55,
      is_day: 1,
      precipitation: 0,
      weather_code: 0,
      cloud_cover: 10,
      pressure_msl: 1016.2,
      wind_speed_10m: 12.5,
      wind_direction_10m: 225,
      wind_gusts_10m: 21.0,
    },
    hourly: {
      time: hourlyTimes,
      temperature_2m: hourlyTimes.map((_, i) => 17 + (i % 6)),
      apparent_temperature: hourlyTimes.map((_, i) => 16.5 + (i % 6)),
      relative_humidity_2m: hourlyTimes.map(() => 55),
      precipitation_probability: hourlyTimes.map<number>((_, i) => (i === 5 ? 60 : 10)),
      precipitation: hourlyTimes.map(() => 0),
      weather_code: hourlyTimes.map(() => 0),
      pressure_msl: hourlyTimes.map((_, i) => 1016 + i * 0.6),
      visibility: hourlyTimes.map(() => 18500),
      wind_speed_10m: hourlyTimes.map(() => 11),
      wind_direction_10m: hourlyTimes.map(() => 225),
      uv_index: hourlyTimes.map((_, i) => (i < 6 ? 4.2 : 0)),
      is_day: hourlyTimes.map((_, i) => (i < 8 ? 1 : 0)),
    },
    daily: {
      time: ['2026-11-20', '2026-11-21'],
      weather_code: [0, 61],
      temperature_2m_max: [22.1, 16.0],
      temperature_2m_min: [11.4, 9.2],
      apparent_temperature_max: [21.5, 15.0],
      apparent_temperature_min: [10.0, 8.1],
      sunrise: ['2026-11-20T07:38', '2026-11-21T07:40'],
      sunset: ['2026-11-20T16:05', '2026-11-21T16:04'],
      uv_index_max: [4.5, 2.0],
      precipitation_probability_max: [15, 75],
      precipitation_sum: [0, 6.4],
      wind_speed_10m_max: [18, 28],
    },
  };
}

test('unit conversions handle Celsius, Fahrenheit, wind, pressure, visibility, and nulls', () => {
  assert.equal(celsiusToFahrenheit(0), 32);
  assert.equal(celsiusToFahrenheit(100), 212);
  assert.equal(celsiusToFahrenheit(-40), -40);
  assert.equal(formatTemp(20.4, 'C'), '20°');
  assert.equal(formatTemp(20, 'F'), '68°');
  assert.equal(formatTemp(null, 'C'), '—');

  assert.equal(formatWind(100, 'kmh'), '100 km/h');
  assert.equal(formatWind(100, 'mph'), '62 mph');
  assert.equal(formatWind(null, 'mph'), 'Unavailable');

  assert.equal(formatPressure(1013.25, 'hPa'), '1013 hPa');
  assert.equal(formatPressure(1013.25, 'inHg'), '29.92 inHg');

  assert.equal(formatVisibility(15000, 'km'), '15 km');
  assert.equal(formatVisibility(4500, 'km'), '4.5 km');
  assert.equal(formatVisibility(16093, 'mi'), '10 mi');
  assert.equal(degreesToCompass(0), 'N');
  assert.equal(degreesToCompass(225), 'SW');
  assert.equal(degreesToCompass(-90), 'W');
});

test('WMO weather codes respect day/night states and unknown codes gracefully', () => {
  const clearDay = getWeatherCondition(0, true);
  const clearNight = getWeatherCondition(0, false);
  assert.equal(clearDay.atmosphere, 'sunny');
  assert.equal(clearDay.iconType, 'clear-day');
  assert.equal(clearNight.atmosphere, 'clear-night');
  assert.equal(clearNight.iconType, 'clear-night');

  const storm = getWeatherCondition(95, true);
  assert.equal(storm.atmosphere, 'thunderstorm');

  const unknown = getWeatherCondition(999, false);
  assert.equal(unknown.label, 'Variable conditions');
  assert.equal(unknown.atmosphere, 'clear-night');
});

test('timezone and local ISO formatters work accurately across distinct timezones', () => {
  const fixedInstant = new Date('2026-11-20T12:00:00Z');
  const tokyo = formatCityClock(fixedInstant, 'Asia/Tokyo');
  const nyc = formatCityClock(fixedInstant, 'America/New_York');
  assert.match(tokyo.time, /9:00\s*PM/i);
  assert.match(nyc.time, /7:00\s*AM/i);

  assert.equal(formatLocalIsoHour('2026-11-20T00:00'), '12 AM');
  assert.equal(formatLocalIsoHour('2026-11-20T15:30', true), '3:30 PM');
  assert.equal(formatLocalIsoHour('2026-11-20T00:00', false, '24h'), '00:00');
  assert.equal(formatLocalIsoHour('2026-11-20T15:30', true, '24h'), '15:30');
  assert.equal(formatLocalIsoHour('2026-11-20T09:05', false, '24h'), '09:05');
  assert.equal(formatLocalIsoHour(null), '—');

  const tokyo24 = formatCityClock(fixedInstant, 'Asia/Tokyo', '24h');
  assert.match(tokyo24.time, /21:00/);

  // Live hero clock parts: seconds included, city timezone, 12h/24h respected
  const withSeconds = new Date('2026-11-20T12:34:56Z');
  const nycParts = formatCityClockParts(withSeconds, 'America/New_York');
  assert.deepEqual(
    { hour: nycParts.hour, minute: nycParts.minute, second: nycParts.second, period: nycParts.period },
    { hour: 7, minute: 34, second: 56, period: 'AM' }
  );
  const tokyoParts = formatCityClockParts(withSeconds, 'Asia/Tokyo', '24h');
  assert.deepEqual(
    { hour: tokyoParts.hour, minute: tokyoParts.minute, second: tokyoParts.second, period: tokyoParts.period },
    { hour: 21, minute: 34, second: 56, period: '' }
  );

  const day0 = formatLocalDateShort('2026-11-20', 0);
  const day1 = formatLocalDateShort('2026-11-21', 1);
  assert.equal(day0.dayName, 'Today');
  assert.equal(day1.dayName, 'Sat');
});

test('normalizeOpenMeteoWeather parses valid payloads and matches current hour metrics', () => {
  const bundle = normalizeOpenMeteoWeather(
    makeSampleForecast(),
    { current: { time: '2026-11-20T12:00', us_aqi: 42, european_aqi: 24, pm2_5: 8.4, pm10: 14.2 } },
    SAMPLE_LOC,
    1700000000000
  );

  assert.equal(bundle.timezone, 'Europe/Berlin');
  assert.equal(bundle.current.temperatureC, 19.4);
  assert.equal(bundle.current.visibilityMeters, 18500);
  assert.equal(bundle.current.uvIndex, 4.2);
  assert.equal(bundle.hourly.length, 24);
  assert.equal(bundle.hourly[0].time, '2026-11-20T12:00');
  assert.equal(bundle.daily.length, 2);
  assert.equal(bundle.airQuality.available, true);
  assert.equal(bundle.airQuality.usAqi, 42);
  assert.equal(bundle.airQuality.europeanAqi, 24);
});

test('trace drizzle uses cloud cover for the hero, Now and future hours without changing measurements', () => {
  const payload = makeSampleForecast();
  payload.current.weather_code = 51;
  payload.current.precipitation = 0.1;
  payload.hourly.precipitation_probability.fill(1);
  payload.hourly.precipitation.fill(0.1);
  payload.hourly.weather_code.splice(3, 4, 53, 55, 51, 53);
  const clouds = payload.hourly.time.map(() => 0);
  clouds.splice(3, 4, 24, 25, 64, 65);
  const bundle = normalizeOpenMeteoWeather({
    ...payload, hourly: { ...payload.hourly, cloud_cover: clouds },
  }, null, SAMPLE_LOC);
  assert.equal(getWeatherCondition(bundle.current.weatherCode, true).label, 'Mainly clear');
  assert.deepEqual(bundle.hourly.slice(0, 5).map(h => h.weatherCode), [1, 1, 2, 2, 3]);
  assert.equal(bundle.current.precipitationMm, 0.1);
  assert.equal(bundle.hourly[1].precipitationProbability, 1);
  assert.equal(payload.current.weather_code, 51);
});

test('drizzle at either threshold and other wet weather codes stay intact', () => {
  for (const [code, probability, mm] of [
    [51, 40, 0.1], [51, 1, 0.2], [53, 1, 0.2], [55, 90, 1], [56, 1, 0], [61, 0, 0], [80, 1, 0.1], [95, 0, 0],
  ]) {
    const payload = makeSampleForecast();
    payload.current.weather_code = code;
    payload.current.precipitation = mm;
    payload.hourly.precipitation_probability.fill(probability);
    payload.hourly.precipitation.fill(mm);
    payload.hourly.weather_code.fill(code);
    const bundle = normalizeOpenMeteoWeather({
      ...payload, hourly: { ...payload.hourly, cloud_cover: payload.hourly.time.map(() => 10) },
    }, null, SAMPLE_LOC);
    assert.equal(bundle.current.weatherCode, code);
    assert.equal(bundle.hourly[1].weatherCode, code);
  }
});

test('missing evidence or a probability from another hour cannot suppress drizzle', () => {
  const payload = makeSampleForecast();
  payload.current.weather_code = 51;
  payload.hourly.weather_code.fill(51);
  for (const overrides of [{ precipitation: null }, { cloud_cover: null }, { time: '2026-11-21T23:15' }]) {
    const bundle = normalizeOpenMeteoWeather({
      ...payload, current: { ...payload.current, ...overrides },
    }, null, SAMPLE_LOC);
    assert.equal(bundle.current.weatherCode, 51);
    assert.ok(bundle.hourly.length > 0);
    assert.ok(bundle.hourly.every(hour => hour.weatherCode === 51));
  }
  assert.equal(normalizeOpenMeteoWeather({ current: payload.current }, null, SAMPLE_LOC).current.weatherCode, 51);
});

test('current light drizzle uses all four cloud categories below 40% without altering rain chance', () => {
  for (const [cloudCover, code] of [[0, 0], [10, 1], [25, 2], [65, 3]]) {
    const payload = makeSampleForecast();
    Object.assign(payload.current, { weather_code: 51, precipitation: 0.1, cloud_cover: cloudCover });
    payload.hourly.precipitation_probability.fill(39);
    payload.hourly.weather_code.fill(51);
    const bundle = normalizeOpenMeteoWeather(payload, null, SAMPLE_LOC);
    assert.equal(bundle.current.weatherCode, code);
    assert.equal(bundle.hourly[0].weatherCode, code);
    assert.equal(bundle.hourly[1].weatherCode, 51);
    assert.equal(bundle.current.precipitationProbability, 39);
  }
});

test('normalizeOpenMeteoWeather rejects malformed payloads and handles missing optional fields', () => {
  assert.throws(() => normalizeOpenMeteoWeather({}, null, SAMPLE_LOC), /missing current temperature/i);

  const sparse = {
    timezone: 'UTC',
    current: {
      time: '2026-11-20T12:00',
      temperature_2m: 10,
      weather_code: 3,
      is_day: 1,
    },
    hourly: { time: [], temperature_2m: [] },
    daily: { time: [], temperature_2m_max: [], temperature_2m_min: [] },
  };
  const bundle = normalizeOpenMeteoWeather(sparse, null, SAMPLE_LOC);
  assert.equal(bundle.current.relativeHumidity, null);
  assert.equal(bundle.current.visibilityMeters, null);
  assert.equal(bundle.airQuality.available, false);
  assert.equal(bundle.airQuality.usAqi, null);
  assert.equal(bundle.hourly.length, 0);
});

test('AQI scale classification explicitly distinguishes US EPA AQI vs European EAQI', () => {
  const usGood = classifyAqi(45, 'us');
  assert.equal(usGood.scaleName, 'US EPA AQI');
  assert.equal(usGood.label, 'Good');

  const euMod = classifyAqi(45, 'eu');
  assert.equal(euMod.scaleName, 'European AQI (EAQI)');
  assert.equal(euMod.label, 'Moderate');

  const missing = classifyAqi(null, 'us');
  assert.equal(missing.level, 'unknown');
  assert.equal(missing.label, 'Unavailable');
});

test('Conditions snapshot, outfit guide, natural summary, and best outdoor window derive from real data', () => {
  const bundle = normalizeOpenMeteoWeather(makeSampleForecast(), null, SAMPLE_LOC);
  const summary = buildNaturalSummary(bundle, 'C', 'kmh');
  assert.match(summary, /Clear sky at 19°/);

  const vibe = getTodaysVibe(bundle);
  assert.equal(vibe.headline, 'Clear sky');

  const outfit = getOutfitRecommendations(bundle, 'F', 'mph');
  assert.ok(outfit.items.length >= 2);
  assert.match(outfit.items[0].reason, /°F/);
  assert.match(outfit.disclaimer, /not personalized health or medical advice/i);

  const windowResult = computeBestOutdoorWindow(bundle.hourly, 'C');
  assert.equal(windowResult.available, true);
  assert.ok(windowResult.startTime);
  assert.ok(windowResult.criteria.length >= 3);

  const emptyWindow = computeBestOutdoorWindow([] as HourlyPoint[], 'C');
  assert.equal(emptyWindow.available, false);
});

test('pressure trend, daylight progress, dew point, location disambiguation, and stale detection', () => {
  const bundle = normalizeOpenMeteoWeather(makeSampleForecast(), null, SAMPLE_LOC);
  assert.equal(computePressureTrend(bundle.hourly), 'Rising');

  const daylight = computeDaylightInfo('2026-11-20T07:00', '2026-11-20T19:00', '2026-11-20T13:00', true);
  assert.equal(daylight.progress, 0.5);
  assert.equal(daylight.durationLabel, '12h 0m');
  assert.equal(daylight.isDaylight, true);

  const dew = calculateDewPointC(20, 50);
  assert.ok(dew !== null && Math.round(dew) === 9);

  assert.equal(
    formatLocationSubtitle({
      id: '1',
      name: 'Paris',
      admin1: 'Texas',
      country: 'United States',
      latitude: 33.66,
      longitude: -95.55,
    }),
    'Texas, United States'
  );

  // Deduplicates when admin1 matches city name (e.g. Berlin, Berlin, Germany -> Germany)
  assert.equal(formatLocationSubtitle(SAMPLE_LOC), 'Germany');

  const fresh = formatRelativeUpdated(100000, 120000);
  assert.equal(fresh.isStale, false);
  const stale = formatRelativeUpdated(0, 25 * 60 * 1000);
  assert.equal(stale.isStale, true);
});

test('getMoonPhaseInfo calculates accurate phases, illumination, and descriptions from dates', () => {
  // Known New Moon: Jan 11, 2024 11:57 UTC
  const newMoon = getMoonPhaseInfo(new Date(Date.UTC(2024, 0, 11, 11, 57)));
  assert.equal(newMoon.phaseKey, 'new-moon');
  assert.equal(newMoon.name, 'New Moon');
  assert.ok(newMoon.illuminationPct <= 2);

  // Known First Quarter: Jan 18, 2024 03:53 UTC
  const firstQ = getMoonPhaseInfo(new Date(Date.UTC(2024, 0, 18, 3, 53)));
  assert.equal(firstQ.phaseKey, 'first-quarter');
  assert.ok(firstQ.illuminationPct >= 40 && firstQ.illuminationPct <= 60);

  // Known Full Moon: Jan 25, 2024 17:54 UTC
  const fullMoon = getMoonPhaseInfo(new Date(Date.UTC(2024, 0, 25, 17, 54)));
  assert.equal(fullMoon.phaseKey, 'full-moon');
  assert.equal(fullMoon.name, 'Full Moon');
  assert.ok(fullMoon.illuminationPct >= 98);

  // Known Last Quarter: Feb 2, 2024 23:18 UTC
  const lastQ = getMoonPhaseInfo(new Date(Date.UTC(2024, 1, 2, 23, 18)));
  assert.equal(lastQ.phaseKey, 'last-quarter');
  assert.ok(lastQ.illuminationPct >= 40 && lastQ.illuminationPct <= 60);

  // Local Open-Meteo ISO string with UTC offset parses cleanly without NaN
  const localParsed = getMoonPhaseInfo('2024-01-25T12:54', -5 * 3600);
  assert.equal(localParsed.phaseKey, 'full-moon');
  assert.ok(localParsed.description.length > 10);
});

test('getWindDirectionInfo computes compass bearings, cardinal names, airflow rotation, and null fallback', () => {
  const north = getWindDirectionInfo(0);
  assert.equal(north.available, true);
  assert.equal(north.degrees, 0);
  assert.equal(north.compass, 'N');
  assert.equal(north.cardinalName, 'North');
  assert.equal(north.fromRotationDeg, 0);
  assert.equal(north.flowRotationDeg, 180);

  const southwest = getWindDirectionInfo(225);
  assert.equal(southwest.compass, 'SW');
  assert.equal(southwest.cardinalName, 'Southwest');
  assert.equal(southwest.flowRotationDeg, 45);

  const wrap = getWindDirectionInfo(-90);
  assert.equal(wrap.compass, 'W');
  assert.equal(wrap.degrees, 270);
  assert.equal(wrap.flowRotationDeg, 90);

  const missing = getWindDirectionInfo(null);
  assert.equal(missing.available, false);
  assert.equal(missing.degrees, null);
  assert.equal(missing.compass, '—');
});

test('buildNextSixHoursTimeline slices 6 hours, detects condition shifts, and formats units cleanly', () => {
  const makePt = (
    hour: number,
    tempC: number,
    weatherCode: number,
    isDay: boolean,
    precipProb: number | null = 10
  ): HourlyPoint => ({
    time: `2026-11-20T${String(hour).padStart(2, '0')}:00`,
    temperatureC: tempC,
    apparentTemperatureC: tempC,
    relativeHumidity: 60,
    precipitationProbability: precipProb,
    precipitationMm: weatherCode >= 61 ? 1.5 : 0,
    weatherCode,
    windSpeedKmh: 12,
    windDirectionDeg: 210,
    uvIndex: isDay ? 3 : 0,
    visibilityMeters: 15000,
    pressureMslHpa: 1014,
    isDay,
  });

  const hourly: HourlyPoint[] = [
    makePt(13, 18, 0, true, 5),     // Now: Clear
    makePt(14, 19, 2, true, 15),    // +1h: Partly cloudy -> Clouds build
    makePt(15, 19, 2, true, 25),    // +2h: Partly cloudy (steady)
    makePt(16, 17, 61, true, 75),   // +3h: Rain -> Rain starts
    makePt(17, 16, 61, false, 70),  // +4h: Rain (steady)
    makePt(18, 15, 0, false, 10),   // +5h: Clear -> Dries & clears
    makePt(19, 14, 0, false, 5),    // +6h: excluded by 6-hour limit
  ];

  const timelineC = buildNextSixHoursTimeline(hourly, 'C');
  assert.equal(timelineC.items.length, 6);
  assert.equal(timelineC.items[0].timeLabel, 'Now');
  assert.equal(timelineC.items[0].isCurrent, true);
  assert.equal(timelineC.items[0].isConditionChange, false);
  assert.equal(timelineC.items[0].tempDeltaDisplay, null);

  assert.equal(timelineC.items[1].timeLabel, '2 PM');
  assert.equal(timelineC.items[1].isConditionChange, true);
  assert.equal(timelineC.items[1].changeNote, 'Clouds build');
  assert.equal(timelineC.items[1].tempDeltaDisplay, '+1°');

  assert.equal(timelineC.items[2].isConditionChange, false);
  assert.equal(timelineC.items[2].changeNote, null);
  assert.equal(timelineC.items[2].tempDeltaDisplay, null);

  assert.equal(timelineC.items[3].timeLabel, '4 PM');
  assert.equal(timelineC.items[3].isConditionChange, true);
  assert.equal(timelineC.items[3].changeNote, 'Rain starts');
  assert.equal(timelineC.items[3].tempDeltaDisplay, '-2°');

  assert.equal(timelineC.items[5].timeLabel, '6 PM');
  assert.equal(timelineC.items[5].isConditionChange, true);
  assert.equal(timelineC.items[5].changeNote, 'Dries & clears');

  assert.equal(timelineC.changeCount, 3);
  assert.equal(timelineC.tempRangeLabel, '18° → 15°');
  assert.equal(timelineC.headlineNote, 'Clouds build at 2 PM');
  assert.equal(timelineC.minTempC, 15);
  assert.equal(timelineC.maxTempC, 19);

  // Fahrenheit formatting
  const timelineF = buildNextSixHoursTimeline(hourly, 'F');
  assert.equal(timelineF.items[0].tempDisplay, '64°');
  assert.equal(timelineF.tempRangeLabel, '64° → 59°');

  // Steady conditions with warming trend & dusk transition
  const steadyWarm: HourlyPoint[] = [
    makePt(14, 15, 0, true, 0),
    makePt(15, 17, 0, true, 0),
    makePt(16, 19, 0, true, 0),
  ];
  const warmSummary = buildNextSixHoursTimeline(steadyWarm, 'C');
  assert.equal(warmSummary.changeCount, 0);
  assert.equal(warmSummary.headlineNote, 'Warming · steady clear');

  const duskTransition: HourlyPoint[] = [
    makePt(17, 16, 0, true, 0),
    makePt(18, 15, 0, false, 0),
  ];
  const duskSummary = buildNextSixHoursTimeline(duskTransition, 'C');
  assert.equal(duskSummary.items[1].isConditionChange, true);
  assert.equal(duskSummary.items[1].changeNote, 'After dusk');
  assert.equal(duskSummary.headlineNote, 'After dusk at 6 PM');

  // Empty array handled gracefully
  const empty = buildNextSixHoursTimeline([], 'C');
  assert.equal(empty.items.length, 0);
  assert.equal(empty.tempRangeLabel, null);
  assert.equal(empty.changeCount, 0);
});

test('normalizeOpenMeteoWeather keeps Hero current weather and Now timeline consistent when hourly code diverges', () => {
  const nyLoc: GeoLocation = {
    id: '5128581',
    name: 'New York',
    admin1: 'New York',
    country: 'United States',
    countryCode: 'US',
    latitude: 40.7128,
    longitude: -74.006,
    timezone: 'America/New_York',
  };

  const payload = makeSampleForecast();
  payload.timezone = 'America/New_York';
  payload.utc_offset_seconds = -18000;
  // Simulate Open-Meteo 15-min current observation = Mainly clear (1) at 12:45,
  // while top-of-hour 12:00 hourly model code = Overcast (3) and 13:00 = Overcast (3).
  payload.current.time = '2026-11-20T12:45';
  payload.current.weather_code = 1;
  payload.current.temperature_2m = 13.4;
  payload.current.is_day = 1;
  payload.hourly.weather_code = payload.hourly.time.map(() => 3);
  payload.hourly.temperature_2m = payload.hourly.time.map(() => 11.2);

  const bundle = normalizeOpenMeteoWeather(payload, null, nyLoc, 1700000000000);
  const heroCond = getWeatherCondition(bundle.current.weatherCode, bundle.current.isDay);
  const timeline = buildNextSixHoursTimeline(bundle.hourly, 'C', 6, bundle.current);

  assert.equal(heroCond.label, 'Mainly clear');
  assert.equal(bundle.hourly[0].time, '2026-11-20T12:00');
  assert.equal(bundle.hourly[0].weatherCode, 1);
  assert.equal(bundle.hourly[0].temperatureC, 13.4);
  assert.equal(timeline.items[0].timeLabel, 'Now');
  assert.equal(timeline.items[0].conditionLabel, 'Mainly clear');
  assert.equal(timeline.items[0].tempDisplay, '13°');

  // Next hour (+1h) must retain genuine Open-Meteo hourly model data (no invented values)
  assert.equal(bundle.hourly[1].time, '2026-11-20T13:00');
  assert.equal(bundle.hourly[1].weatherCode, 3);
  assert.equal(bundle.hourly[1].temperatureC, 11.2);
  assert.equal(timeline.items[1].conditionLabel, 'Overcast');
  assert.equal(timeline.items[1].isConditionChange, true);
  assert.equal(timeline.items[1].changeNote, 'Turns overcast');
});

test('accuracy regressions: precise temps, hourly cloud_cover, 3-hour outdoor scoring, and grounded vibe copy', () => {
  assert.equal(formatTempPrecise(5.0, 'C'), '5.0°');
  assert.equal(formatTempPrecise(6.24, 'C'), '6.2°');
  assert.equal(formatTempPrecise(0, 'F'), '32.0°');
  assert.equal(formatTempPrecise(-0.02, 'C'), '0.0°');

  // Hourly cloud_cover is normalized when present
  const payload = makeSampleForecast();
  (payload.hourly as Record<string, unknown>).cloud_cover = payload.hourly.time.map((_, i) => i * 5);
  const bundle = normalizeOpenMeteoWeather(payload, null, SAMPLE_LOC, 1700000000000);
  assert.equal(bundle.hourly[0].cloudCoverPct, 10); // anchored to current.cloud_cover = 10
  assert.equal(bundle.hourly[1].cloudCoverPct, 15); // index 3 in raw array

  // Best outdoor window scores the full 3-hour reported slice (avoids selecting a 3rd hour thunderstorm)
  const makePt = (hr: number, code: number, rainProb: number | null): HourlyPoint => ({
    time: `2026-11-20T${String(hr).padStart(2, '0')}:00`,
    temperatureC: 20,
    apparentTemperatureC: 20,
    relativeHumidity: 50,
    precipitationProbability: rainProb,
    precipitationMm: code >= 95 ? 12 : 0,
    weatherCode: code,
    windSpeedKmh: 8,
    windDirectionDeg: 180,
    uvIndex: 3,
    visibilityMeters: 16000,
    pressureMslHpa: 1016,
    isDay: true,
  });
  const hourlyWithStorm: HourlyPoint[] = [
    makePt(10, 0, 5),
    makePt(11, 0, 5),
    makePt(12, 95, 95), // sudden storm on 3rd hour — must NOT be included in best window
    makePt(13, 0, 5),
    makePt(14, 0, 5),
    makePt(15, 0, 5),
  ];
  const win = computeBestOutdoorWindow(hourlyWithStorm, 'F', 'mph');
  assert.equal(win.startTime, '2026-11-20T13:00');
  assert.equal(win.endTime, '2026-11-20T15:00');
  assert.equal(win.maxRainProb, 5);
  assert.ok(win.criteria.some((c) => c.includes('59°F–77°F')));
  assert.ok(win.criteria.some((c) => c.includes('≤ 12 mph')));

  // Clear-night vibe respects actual cloud cover and haze instead of hardcoding "low cloud cover"
  const cloudyNightBundle = normalizeOpenMeteoWeather(payload, null, SAMPLE_LOC);
  cloudyNightBundle.current.isDay = false;
  cloudyNightBundle.current.weatherCode = 2;
  cloudyNightBundle.current.cloudCoverPct = 65;
  const nightVibe = getTodaysVibe(cloudyNightBundle, '2026-11-20T22:00', false);
  assert.match(nightVibe.subline, /65%/);
});





test('equal solar events preserve polar night and midnight sun in dashboard and hourly labels', () => {
  for (const isDay of [false, true]) {
    const raw = makeSampleForecast();
    const midnight = '2026-11-20T00:00';
    raw.daily.sunrise[0] = raw.daily.sunset[0] = midnight;
    raw.current.is_day = Number(isDay);
    const { current, hourly, daily } = normalizeOpenMeteoWeather(raw, null, SAMPLE_LOC);
    const daylight = computeDaylightInfo(midnight, midnight, current.time, current.isDay);
    assert.equal(daily[0].sunrise, null);
    assert.equal(daily[0].sunset, null);
    assert.equal(daylight.isDaylight, isDay);
    assert.equal(getWeatherCondition(current.weatherCode, daylight.isDaylight).label, isDay ? 'Clear sky' : 'Clear night');
    assert.equal(hourly[0].isDay, isDay);
    assert.equal(getWeatherCondition(1, isDay).label, 'Mainly clear');
  }
});

test('clearing requires a cloudier or wet predecessor and no increase in cloud cover', () => {
  const { hourly } = normalizeOpenMeteoWeather(makeSampleForecast(), null, SAMPLE_LOC);
  function shift(from: number, to: number, before: number, after: number) {
    return buildNextSixHoursTimeline([
      { ...hourly[0], weatherCode: from, cloudCoverPct: before },
      { ...hourly[1], weatherCode: to, cloudCoverPct: after },
    ], 'C');
  }
  for (const pair of [[0, 1], [1, 0], [2, 1], [3, 0], [45, 1], [61, 0]]) {
    const timeline = shift(pair[0], pair[1], 14, 44);
    assert.doesNotMatch(timeline.headlineNote, /clears/i);
    assert.doesNotMatch(timeline.items[1].changeNote ?? '', /clears/i);
  }
  assert.equal(shift(0, 1, 14, 10).items[1].changeNote, null);
  assert.equal(shift(3, 1, 90, 20).items[1].changeNote, 'Clears up');
  assert.equal(shift(45, 0, 20, 20).items[1].changeNote, 'Clears up');
  assert.equal(shift(61, 0, 80, 10).items[1].changeNote, 'Dries & clears');
});

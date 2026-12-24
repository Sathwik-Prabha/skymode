import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSky3DTelemetry,
  computeAtmosphereBufferScale,
  computeAuroraIntensity,
  computeAuroraRibbonParams,
  computeCosmosDepth,
  computeDynamicScatteringParams,
  computeRainbowIntensity,
  computeSnowCircleOfConfusion,
  computeSolarAngles,
  computeVolumetricSnowParams,
  generateLightningPath,
  groundHeightAt,
  windSpeedToAnemometerRadPerSec,
} from './sky3d';
import type { WeatherBundle } from '../types/weather';

function makeBundle(latitude = 40.71): WeatherBundle {
  return {
    location: {
      id: 'nyc',
      name: 'New York',
      country: 'United States',
      latitude,
      longitude: -74.0,
    },
    timezone: 'America/New_York',
    utcOffsetSeconds: -18000,
    fetchedAt: Date.now(),
    current: {
      time: '2026-11-21T13:00',
      temperatureC: 14,
      apparentTemperatureC: 12,
      relativeHumidity: 62,
      weatherCode: 0,
      isDay: true,
      windSpeedKmh: 18,
      windDirectionDeg: 225,
      windGustsKmh: 25,
      pressureMslHpa: 1018,
      precipitationMm: 0,
      cloudCoverPct: 12,
      visibilityMeters: 16000,
      uvIndex: 4,
      precipitationProbability: 5,
    },
    hourly: [
      {
        time: '2026-11-21T13:00',
        temperatureC: 14,
        apparentTemperatureC: 12,
        relativeHumidity: 62,
        precipitationProbability: 5,
        precipitationMm: 0,
        weatherCode: 0,
        windSpeedKmh: 18,
        windDirectionDeg: 225,
        uvIndex: 4,
        visibilityMeters: 16000,
        pressureMslHpa: 1018,
        isDay: true,
      },
      {
        time: '2026-11-21T20:00',
        temperatureC: 9,
        apparentTemperatureC: 7,
        relativeHumidity: 84,
        precipitationProbability: 85,
        precipitationMm: 4.2,
        weatherCode: 63,
        windSpeedKmh: 32,
        windDirectionDeg: 180,
        uvIndex: 0,
        visibilityMeters: 6000,
        pressureMslHpa: 1012,
        isDay: false,
      },
    ],
    daily: [
      {
        date: '2026-11-21',
        weatherCode: 0,
        tempMaxC: 16,
        tempMinC: 7,
        apparentMaxC: 14,
        apparentMinC: 5,
        sunrise: '2026-11-21T06:49',
        sunset: '2026-11-21T16:33',
        uvIndexMax: 4,
        precipitationProbabilityMax: 85,
        precipitationSumMm: 6.4,
        windSpeedMaxKmh: 34,
      },
    ],
    airQuality: {
      time: '2026-11-21T13:00',
      usAqi: 38,
      europeanAqi: 24,
      pm25: 7.2,
      pm10: 12.1,
      ozone: 42,
      nitrogenDioxide: 14,
      available: true,
    },
  };
}

test('groundHeightAt creates a flat central plateau for the observatory and smooth surrounding hills', () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(3.2, -2.5), 0);
  assert.ok(Number.isFinite(groundHeightAt(15, -18)));
  assert.ok(groundHeightAt(0, -32) > 0);
});

test('computeSolarAngles produces positive noon elevation and negative night depression', () => {
  const noon = computeSolarAngles(12, '2026-11-21T06:49', '2026-11-21T16:33');
  assert.equal(noon.isNight, false);
  assert.ok(noon.elevationRad > 0.6);

  const midnight = computeSolarAngles(23, '2026-11-21T06:49', '2026-11-21T16:33');
  assert.equal(midnight.isNight, true);
  assert.ok(midnight.elevationRad < 0);
});

test('buildSky3DTelemetry maps live hours, wind kinetics, cosmos mode, and preview atmosphere modes accurately', () => {
  const bundle = makeBundle();

  const liveSunny = buildSky3DTelemetry(bundle, 0, 'live');
  assert.equal(liveSunny.atmosphere, 'sunny');
  assert.equal(liveSunny.precipType, 'none');
  assert.equal(liveSunny.isNight, false);
  assert.equal(liveSunny.auroraIntensity, 0);
  assert.ok(liveSunny.anemometerRadPerSec > windSpeedToAnemometerRadPerSec(0));

  const liveRainyHour = buildSky3DTelemetry(bundle, 1, 'live');
  assert.equal(liveRainyHour.atmosphere, 'rainy');
  assert.equal(liveRainyHour.precipType, 'rain');
  assert.equal(liveRainyHour.isNight, true);
  assert.ok(liveRainyHour.anemometerRadPerSec > liveSunny.anemometerRadPerSec);

  const stormPreview = buildSky3DTelemetry(bundle, 0, 'thunderstorm');
  assert.equal(stormPreview.precipType, 'storm');
  assert.equal(stormPreview.lightningActive, true);

  const snowPreview = buildSky3DTelemetry(bundle, 0, 'snow');
  assert.equal(snowPreview.precipType, 'snow');
  assert.ok(snowPreview.precipIntensity > 0.5);

  const cosmosPreview = buildSky3DTelemetry(bundle, 0, 'cosmos');
  assert.equal(cosmosPreview.isNight, true);
  assert.equal(cosmosPreview.timeLabel, 'Universe');
  assert.ok(cosmosPreview.auroraIntensity > 0.9);
  assert.equal(cosmosPreview.cosmosDepth, 1.0);
  assert.equal(cosmosPreview.meteorRate, 1.0);
  assert.ok(cosmosPreview.moonPhaseName.length > 0);
});

test('computeAuroraIntensity and computeCosmosDepth scale cleanly by mode, latitude, and cloud cover', () => {
  assert.equal(computeAuroraIntensity(false, 0.1, 64, 'sunny'), 0);
  assert.ok(computeAuroraIntensity(true, 0.1, 64, 'live') > computeAuroraIntensity(true, 0.1, 20, 'live'));
  assert.ok(computeAuroraIntensity(true, 0.1, 40, 'cosmos') > 0.9);
  assert.equal(computeCosmosDepth(false, 0.1, 'sunny'), 0);
  assert.equal(computeCosmosDepth(true, 0.2, 'cosmos'), 1.0);
});

test('computeRainbowIntensity triggers only during sunlit daytime rain and generateLightningPath produces branching 3D segments', () => {
  assert.ok(computeRainbowIntensity(false, 'rain', 0.28, 0.65) > 0.2);
  assert.equal(computeRainbowIntensity(true, 'rain', 0.28, 0.65), 0);
  assert.equal(computeRainbowIntensity(false, 'none', 0.28, 0.2), 0);

  const segments = generateLightningPath(
    { x: 0, y: 40, z: -70 },
    { x: 2, y: 0, z: -66 },
    42.5,
    12
  );
  // 12 main trunk segments + 3 branches * 4 segments = 24 segments
  assert.equal(segments.length, 24);
  assert.equal(segments[0].y1, 40);
  assert.ok(segments.every((s) => Number.isFinite(s.x1) && Number.isFinite(s.y2) && s.intensity > 0));
});

test('computeAtmosphereBufferScale and computeDynamicScatteringParams optimize mobile resolution and prevent snow whiteout', () => {
  assert.ok(computeAtmosphereBufferScale(true, false) < computeAtmosphereBufferScale(false, false));
  assert.equal(computeAtmosphereBufferScale(true, false), 0.55);
  assert.equal(computeAtmosphereBufferScale(false, false), 0.75);

  const bundle = makeBundle();
  const snowTel = buildSky3DTelemetry(bundle, 0, 'snow');
  const snowParams = computeDynamicScatteringParams(snowTel);
  assert.ok(snowParams.sunVisibility < 0.6, 'snow sun visibility should stay restrained to avoid full-brightness whiteout');
  assert.equal(snowParams.snowHalo, 1.0);
  assert.ok(snowParams.lighthouseBeam >= 0.85);
  assert.equal(snowParams.iceFloeVisibility, 1.0);
  assert.ok(snowParams.snowAccumulation >= 0.9);

  const sunnyTel = buildSky3DTelemetry(bundle, 0, 'sunny');
  const sunnyParams = computeDynamicScatteringParams(sunnyTel);
  assert.equal(sunnyParams.sunVisibility, 1.0);
  assert.equal(sunnyParams.seabirdActivity, 1.0);
  assert.equal(sunnyParams.iceFloeVisibility, 0);

  const rainTel = buildSky3DTelemetry(bundle, 0, 'rainy');
  const rainParams = computeDynamicScatteringParams(rainTel);
  assert.ok(rainParams.rainVirga > 0.7);
  assert.ok(rainParams.lighthouseBeam >= 0.8);
});

test('computeSnowCircleOfConfusion and computeVolumetricSnowParams model realistic DoF blur, wind drift, and depth accumulation', () => {
  // Exact focal plane stays razor sharp (CoC === 0)
  assert.equal(computeSnowCircleOfConfusion(13.8, 13.8, 0.88), 0);

  // Foreground flakes close to camera lens produce strong bokeh blur
  const nearCoC = computeSnowCircleOfConfusion(4.2, 13.8, 0.88);
  const midCoC = computeSnowCircleOfConfusion(13.2, 13.8, 0.88);
  const farCoC = computeSnowCircleOfConfusion(36.0, 13.8, 0.88);
  assert.ok(nearCoC > 0.75, 'foreground flakes near camera should exhibit strong bokeh DoF blur');
  assert.ok(midCoC < 0.12, 'mid-field flakes near focal distance should stay sharp');
  assert.ok(farCoC > 0.45 && farCoC < nearCoC, 'far flakes should soften with moderate far-field DoF blur');

  const bundle = makeBundle();
  const snowTel = buildSky3DTelemetry(bundle, 0, 'snow');
  const snowHorizon = computeVolumetricSnowParams(snowTel, 'overview');
  const snowCoast = computeVolumetricSnowParams(snowTel, 'tower');

  assert.ok(snowHorizon.snowIntensity > 0.85);
  assert.ok(snowHorizon.fallSpeed > 1.2 && snowHorizon.fallSpeed < 2.8, 'snow fall speed stays slow and buoyant, distinct from rain');
  assert.ok(Math.hypot(snowHorizon.windDriftX, snowHorizon.windDriftZ) > 0.75, 'wind drift vector reflects active coastal wind');
  assert.ok(snowHorizon.turbulenceAmp >= 0.55);
  assert.ok(snowHorizon.accumulationDepth >= 0.85);
  assert.ok(snowCoast.focusDistance < snowHorizon.focusDistance, 'coast camera brings focal plane closer');

  const rainTel = buildSky3DTelemetry(bundle, 0, 'rainy');
  const rainSnowParams = computeVolumetricSnowParams(rainTel, 'overview');
  assert.equal(rainSnowParams.snowIntensity, 0);
  assert.equal(rainSnowParams.accumulationDepth, 0);
});

test('computeAuroraRibbonParams triggers flowing 3D aurora strictly during nighttime with low cloud cover', () => {
  const bundle = makeBundle(40.71);

  // Night preview (low clouds) triggers active procedural aurora ribbons
  const clearNightTel = buildSky3DTelemetry(bundle, 0, 'clear-night');
  const nightRibbon = computeAuroraRibbonParams(clearNightTel);
  assert.equal(nightRibbon.active, true);
  assert.ok(nightRibbon.intensity > 0.5, 'clear-night mode should display luminous aurora ribbons');
  assert.ok(nightRibbon.waveSpeed > 0.4);
  assert.ok(nightRibbon.waveAmplitude > 0.9);
  assert.ok(nightRibbon.cloudAttenuation > 0.6);

  // Cosmos preview triggers maximum intensity aurora ribbons
  const cosmosTel = buildSky3DTelemetry(bundle, 0, 'cosmos');
  const cosmosRibbon = computeAuroraRibbonParams(cosmosTel);
  assert.equal(cosmosRibbon.active, true);
  assert.ok(cosmosRibbon.intensity > 0.9);

  // Live clear night triggers even at mid-latitude, while heavy clouds suppress completely
  assert.ok(computeAuroraIntensity(true, 0.15, 30, 'live') > 0.3);
  assert.equal(computeAuroraIntensity(true, 0.72, 68, 'live'), 0);

  // Daytime sunny, snow, coastal rain, and heavy-cloud thunderstorm keep aurora off
  assert.equal(computeAuroraRibbonParams(buildSky3DTelemetry(bundle, 0, 'sunny')).active, false);
  assert.equal(computeAuroraRibbonParams(buildSky3DTelemetry(bundle, 0, 'snow')).active, false);
  assert.equal(computeAuroraRibbonParams(buildSky3DTelemetry(bundle, 0, 'rainy')).active, false);
  assert.equal(
    computeAuroraRibbonParams(buildSky3DTelemetry(bundle, 0, 'thunderstorm')).active,
    false
  );
  // Live rainy night (hour 1 in makeBundle) must not trigger aurora
  const liveRainyNight = buildSky3DTelemetry(bundle, 1, 'live');
  assert.equal(liveRainyNight.isNight, true);
  assert.equal(computeAuroraRibbonParams(liveRainyNight).active, false);
});

test('buildSky3DTelemetry uses real hourly cloudCoverPct and distinguishes preview modes & missing telemetry', () => {
  const bundle = makeBundle(40.71);
  bundle.hourly[1].cloudCoverPct = 84;

  const liveHour0 = buildSky3DTelemetry(bundle, 0, 'live');
  assert.equal(liveHour0.isPreviewMode, false);
  assert.equal(liveHour0.cloudCoverageReported, true);
  assert.equal(liveHour0.windSpeedReported, true);
  assert.equal(liveHour0.cloudCoverage, 0.12);

  const liveHour1 = buildSky3DTelemetry(bundle, 1, 'live');
  assert.equal(liveHour1.cloudCoverageReported, true);
  assert.equal(liveHour1.cloudCoverage, 0.84);

  // When hourly cloudCoverPct and wind are null, do not claim them as reported
  bundle.current.windSpeedKmh = null;
  bundle.current.windDirectionDeg = null;
  bundle.hourly[1].cloudCoverPct = null;
  bundle.hourly[1].windSpeedKmh = null;
  bundle.hourly[1].windDirectionDeg = null;
  const missingTel = buildSky3DTelemetry(bundle, 1, 'live');
  assert.equal(missingTel.cloudCoverageReported, false);
  assert.equal(missingTel.windSpeedReported, false);
  assert.equal(missingTel.windDirectionReported, false);

  // Preview modes clearly flag isPreviewMode = true
  const snowPreview = buildSky3DTelemetry(bundle, 0, 'snow');
  assert.equal(snowPreview.isPreviewMode, true);
  assert.equal(snowPreview.cloudCoverageReported, false);
});





test('live 3D syncs city-local time, not stale bundle time, and respects clock format', () => {
  const bundle = makeBundle();
  bundle.current.time = '2026-11-21T23:00';
  bundle.current.isDay = false;
  const morning = buildSky3DTelemetry(bundle, 0, 'live', {
    liveLocalIso: '2026-11-21T09:00',
  });
  assert.equal(morning.isNight, false);
  assert.ok(morning.sunElevationRad > 0);
  const scrubbed = buildSky3DTelemetry(bundle, 1, 'live', {
    liveLocalIso: '2026-11-21T09:00',
    clockFormat: '24h',
  });
  assert.equal(scrubbed.timeLabel, '20:00');
  assert.equal(scrubbed.isNight, true);
});

test('polar solar angles follow the current and scrubbed is_day flag even at noon and midnight', () => {
  for (const isDay of [false, true]) {
    const bundle = makeBundle(69.65);
    bundle.daily[0].sunrise = bundle.daily[0].sunset = '2026-11-21T00:00';
    bundle.current.isDay = isDay;
    bundle.current.time = isDay ? '2026-11-21T00:00' : '2026-11-21T12:00';
    const live = buildSky3DTelemetry(bundle);
    assert.equal(live.label, isDay ? 'Clear sky' : 'Clear night');
    assert.equal(live.isNight, !isDay);
    assert.equal(live.sunElevationRad > 0, isDay);
    Object.assign(bundle.hourly[1], { isDay: !isDay, weatherCode: 1, precipitationMm: 0 });
    const future = buildSky3DTelemetry(bundle, 1);
    assert.equal(future.isNight, isDay);
    assert.equal(future.label, 'Mainly clear');
  }
});

test('fog and low visibility attenuate celestial light, hide constellations and leave previews unaffected', () => {
  const bundle = makeBundle(69.65);
  Object.assign(bundle.current, { isDay: false, time: '2026-11-21T23:00', cloudCoverPct: 10 });
  const clear = buildSky3DTelemetry(bundle);
  assert.equal(clear.showStarField, true);
  assert.equal(clear.celestialVisibility, 1);
  for (const [weatherCode, visibilityMeters] of [[45, null], [48, 5000], [0, 1000], [45, 700], [0, 0]]) {
    Object.assign(bundle.current, { weatherCode, visibilityMeters });
    const fog = buildSky3DTelemetry(bundle);
    assert.equal(fog.showStarField, false);
    assert.ok(fog.celestialVisibility < 0.25);
    assert.ok(fog.mistOpacity > 0.5);
    assert.equal(fog.meteorRate, 0);
    assert.equal(fog.auroraIntensity, 0);
    assert.equal(fog.cloudCoverage, 0.1);
    assert.equal(buildSky3DTelemetry(bundle, 0, 'cosmos').mistOpacity, 0);
  }
  Object.assign(bundle.hourly[1], { weatherCode: 0, precipitationMm: 0, visibilityMeters: 900 });
  const haze = buildSky3DTelemetry(bundle, 1);
  bundle.hourly[1].visibilityMeters = 200;
  assert.ok(buildSky3DTelemetry(bundle, 1).celestialVisibility < haze.celestialVisibility);
  bundle.hourly[1].visibilityMeters = 1001;
  assert.equal(buildSky3DTelemetry(bundle, 1).mistOpacity, 0);
});

test('a fresh night observation takes precedence over a conflicting daylight window', () => {
  const bundle = makeBundle();
  bundle.current.isDay = false;
  const sky = buildSky3DTelemetry(bundle, 0, 'live', { liveLocalIso: '2026-11-21T13:05' });
  assert.equal(sky.isNight, true);
  assert.equal(sky.label, 'Clear night');
});

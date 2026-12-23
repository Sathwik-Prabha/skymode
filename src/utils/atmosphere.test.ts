import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSkyPhaseLabel,
  getWeatherMoodStyle,
  parseLocalIsoMinutes,
  resolveAtmosphereBackdrop,
  resolveAtmospherePhase,
  resolveContrastMode,
  resolveSkySceneFromLocalIso,
  resolveSolarSkyScene,
  resolveWmoWeatherCondition,
} from './atmosphere';

test('parseLocalIsoMinutes extracts exact minutes since midnight and rejects malformed timestamps', () => {
  assert.equal(parseLocalIsoMinutes('2026-11-22T06:30'), 390);
  assert.equal(parseLocalIsoMinutes('2026-11-22T00:00'), 0);
  assert.equal(parseLocalIsoMinutes('2026-11-22T23:59'), 1439);
  assert.equal(parseLocalIsoMinutes(null), null);
  assert.equal(parseLocalIsoMinutes('2026-11-22'), null);
});

test('resolveAtmospherePhase detects dawn, golden hour, day, dusk, and night from actual sunrise/sunset', () => {
  const sunrise = 7 * 60; // 07:00
  const sunset = 17 * 60 + 30; // 17:30

  assert.equal(
    resolveAtmospherePhase({ isDay: false, localMinutes: 2 * 60, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'night'
  );
  assert.equal(
    resolveAtmospherePhase({ isDay: false, localMinutes: 6 * 60 + 40, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'dawn'
  );
  assert.equal(
    resolveAtmospherePhase({ isDay: true, localMinutes: 8 * 60 + 10, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'golden-hour'
  );
  assert.equal(
    resolveAtmospherePhase({ isDay: true, localMinutes: 12 * 60 + 30, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'day'
  );
  assert.equal(
    resolveAtmospherePhase({ isDay: true, localMinutes: 16 * 60 + 15, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'golden-hour'
  );
  assert.equal(
    resolveAtmospherePhase({ isDay: true, localMinutes: 17 * 60 + 15, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'dusk'
  );
  assert.equal(
    resolveAtmospherePhase({ isDay: false, localMinutes: 21 * 60, sunriseMinutes: sunrise, sunsetMinutes: sunset }),
    'night'
  );
});

test('formatSkyPhaseLabel says Morning before solar noon, not Afternoon (LA 8:06 AM regression)', () => {
  // Los Angeles Dec: sunrise 6:55, sunset 16:48, local 8:06 -> golden-hour/day side
  assert.equal(formatSkyPhaseLabel('golden-hour', true, 8 * 60 + 6, 6 * 60 + 55, 16 * 60 + 48), 'Morning');
  assert.equal(formatSkyPhaseLabel('day', true, 9 * 60 + 58, 7 * 60 + 8, 18 * 60 + 3), 'Morning'); // Texas 9:58 AM
  assert.equal(formatSkyPhaseLabel('day', true, 14 * 60, 6 * 60 + 55, 16 * 60 + 48), 'Afternoon');
  assert.equal(formatSkyPhaseLabel('golden-hour', true, 16 * 60 + 15, 7 * 60, 17 * 60 + 30), 'Evening');
  assert.equal(formatSkyPhaseLabel('dawn', false, 6 * 60 + 40, 7 * 60, 17 * 60 + 30), 'Morning');
  assert.equal(formatSkyPhaseLabel('dusk', true, 17 * 60 + 15, 7 * 60, 17 * 60 + 30), 'Evening');
  assert.equal(formatSkyPhaseLabel('night', false, 23 * 60, 7 * 60, 17 * 60 + 30), 'Nighttime');
  // Missing solar times: clock-noon fallback
  assert.equal(formatSkyPhaseLabel('day', true, 8 * 60), 'Morning');
  assert.equal(formatSkyPhaseLabel('day', true, 13 * 60), 'Afternoon');
});

test('phase label + theme audit: Morning 8 AM, Afternoon noon-4, Evening 5-7 before sunset, Night after sunset', () => {
  const audit = (local: string, sunrise: string, sunset: string, isDay: boolean) => {
    const localMin = parseLocalIsoMinutes(`2026-12-23T${local}`);
    const sunriseMin = parseLocalIsoMinutes(`2026-12-23T${sunrise}`);
    const sunsetMin = parseLocalIsoMinutes(`2026-12-23T${sunset}`);
    const phase = resolveAtmospherePhase({
      isDay,
      localMinutes: localMin,
      sunriseMinutes: sunriseMin,
      sunsetMinutes: sunsetMin,
    });
    return {
      phase,
      label: formatSkyPhaseLabel(phase, isDay, localMin, sunriseMin, sunsetMin),
      scene: resolveSolarSkyScene({
        localIso: `2026-12-23T${local}`,
        sunriseIso: `2026-12-23T${sunrise}`,
        sunsetIso: `2026-12-23T${sunset}`,
        isDay,
      }),
    };
  };

  // Morning 8 AM: Los Angeles sunrise 6:55, sunset 16:48
  assert.deepEqual(audit('08:06', '06:55', '16:48', true), {
    phase: 'golden-hour',
    label: 'Morning',
    scene: 'morning',
  });
  // Morning before solar noon even when the sky theme is already afternoon-blue
  assert.equal(audit('09:58', '07:08', '18:03', true).label, 'Morning'); // Texas

  // Afternoon noon-4 PM: label and theme agree
  assert.deepEqual(audit('13:00', '06:30', '18:30', true), {
    phase: 'day',
    label: 'Afternoon',
    scene: 'afternoon',
  });
  assert.equal(audit('16:00', '06:30', '18:30', true).label, 'Afternoon');
  // 4:59 PM is still Afternoon; 5:00 PM flips to Evening (late sunset, plain day phase)
  assert.equal(audit('16:59', '05:30', '20:30', true).label, 'Afternoon');
  assert.deepEqual(audit('17:00', '05:30', '20:30', true), {
    phase: 'day',
    label: 'Evening',
    scene: 'afternoon', // theme stays solar-driven until sunset - 1.5h
  });
  assert.equal(audit('18:30', '05:30', '20:30', true).label, 'Evening');

  // Evening 5-7 PM before sunset: Johannesburg 18:11, sunset 19:00
  assert.deepEqual(audit('18:11', '05:13', '19:00', true), {
    phase: 'golden-hour',
    label: 'Evening',
    scene: 'evening',
  });
  // Dusk just before an early sunset is Evening, theme evening
  assert.deepEqual(audit('15:15', '08:15', '15:55', true), {
    phase: 'dusk',
    label: 'Evening',
    scene: 'evening',
  });

  // Night after sunset: Berlin 17:15, sunset 15:55 (80 min past sunset)
  assert.deepEqual(audit('17:15', '08:15', '15:55', false), {
    phase: 'night',
    label: 'Nighttime',
    scene: 'night',
  });
  // Even a stale day phase/isDay cannot label Berlin 17:15 Afternoon/Evening
  assert.equal(formatSkyPhaseLabel('day', true, 17 * 60 + 15, 8 * 60 + 15, 15 * 60 + 55), 'Nighttime');

  // Missing solar times: clock boundaries still hold
  assert.equal(formatSkyPhaseLabel('day', true, 8 * 60), 'Morning');
  assert.equal(formatSkyPhaseLabel('day', true, 13 * 60), 'Afternoon');
  assert.equal(formatSkyPhaseLabel('day', true, 17 * 60 + 30), 'Evening');
});

test('resolveAtmosphereBackdrop creates restrained starry moonlight at clear night and suppresses stars under rain or day', () => {
  const clearNight = resolveAtmosphereBackdrop({
    atmosphere: 'clear-night',
    isDay: false,
    localIso: '2026-11-22T23:00',
    sunriseIso: '2026-11-22T07:10',
    sunsetIso: '2026-11-22T17:12',
    cloudCoverPct: 8,
    windSpeedKmh: 10,
    theme: 'dark',
  });
  assert.equal(clearNight.phase, 'night');
  assert.equal(clearNight.celestial.type, 'moon');
  assert.ok(clearNight.starOpacity > 0.3 && clearNight.starOpacity <= 0.6);
  assert.ok(clearNight.starCount >= 40);
  assert.equal(clearNight.precipitation.kind, 'none');
  assert.equal(clearNight.lightning.enabled, false);

  const rainyDay = resolveAtmosphereBackdrop({
    atmosphere: 'rainy',
    isDay: true,
    localIso: '2026-11-22T13:00',
    sunriseIso: '2026-11-22T07:10',
    sunsetIso: '2026-11-22T17:12',
    cloudCoverPct: 92,
    windSpeedKmh: 28,
    theme: 'dark',
  });
  assert.equal(rainyDay.phase, 'day');
  assert.equal(rainyDay.starOpacity, 0);
  assert.equal(rainyDay.precipitation.kind, 'rain');
  assert.ok(rainyDay.precipitation.count > 0 && rainyDay.precipitation.count <= 42);
  assert.equal(rainyDay.lightning.enabled, false);

  const storm = resolveAtmosphereBackdrop({
    atmosphere: 'thunderstorm',
    isDay: false,
    localIso: '2026-11-22T22:00',
    sunriseIso: '2026-11-22T07:10',
    sunsetIso: '2026-11-22T17:12',
    cloudCoverPct: 100,
    windSpeedKmh: 45,
    theme: 'dark',
  });
  assert.equal(storm.lightning.enabled, true);
  assert.ok(storm.lightning.maxOpacity <= 0.15, 'Lightning glow must remain restrained for readability');
  assert.equal(storm.precipitation.kind, 'rain');

  const sunset = resolveAtmosphereBackdrop({
    atmosphere: 'sunny',
    isDay: true,
    localIso: '2026-11-22T17:05',
    sunriseIso: '2026-11-22T07:10',
    sunsetIso: '2026-11-22T17:12',
    cloudCoverPct: 22,
    windSpeedKmh: 12,
    theme: 'light',
  });
  assert.equal(sunset.phase, 'dusk');
  assert.equal(sunset.celestial.type, 'horizon-glow');
  assert.ok(sunset.celestial.horizonBloomColor !== null);
});

test('resolveSkySceneFromLocalIso maps 5-11 morning, 11-17 afternoon, 17-20 evening, and 20-5 night', () => {
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T04:59', false), 'night');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T05:00', true), 'morning');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T10:59', true), 'morning');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T11:00', true), 'afternoon');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T16:59', true), 'afternoon');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T17:00', true), 'evening');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T19:59', false), 'evening');
  assert.equal(resolveSkySceneFromLocalIso('2026-12-23T20:00', false), 'night');
  assert.equal(resolveSkySceneFromLocalIso(null, true), 'afternoon');
  assert.equal(resolveSkySceneFromLocalIso(null, false), 'night');
});

test('resolveSolarSkyScene follows exact sunrise/sunset windows with polar and missing fallbacks', () => {
  const sr = '2026-12-23T06:30';
  const ss = '2026-12-23T18:00';

  // Morning: sunrise - 30m (06:00) to sunrise + 2.5h (09:00)
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T05:59', sunriseIso: sr, sunsetIso: ss, isDay: false }), 'night');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T06:00', sunriseIso: sr, sunsetIso: ss, isDay: false }), 'morning');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T08:59', sunriseIso: sr, sunsetIso: ss, isDay: true }), 'morning');

  // Afternoon: sunrise + 2.5h (09:00) to sunset - 1.5h (16:30)
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T09:00', sunriseIso: sr, sunsetIso: ss, isDay: true }), 'afternoon');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T16:29', sunriseIso: sr, sunsetIso: ss, isDay: true }), 'afternoon');

  // Evening: sunset - 1.5h (16:30) to sunset + 30m (18:30)
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T16:30', sunriseIso: sr, sunsetIso: ss, isDay: true }), 'evening');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T18:30', sunriseIso: sr, sunsetIso: ss, isDay: false }), 'evening');

  // Night after sunset + 30m
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T18:31', sunriseIso: sr, sunsetIso: ss, isDay: false }), 'night');

  // Polar day / missing sunrise-sunset falls back to isDay
  assert.equal(resolveSolarSkyScene({ localIso: '2026-06-21T23:30', sunriseIso: null, sunsetIso: null, isDay: true }), 'afternoon');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-21T12:00', sunriseIso: null, sunsetIso: null, isDay: false }), 'night');

  // Missing isDay falls back to local clock hours
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T07:15', sunriseIso: null, sunsetIso: null, isDay: null }), 'morning');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-23T21:15', sunriseIso: null, sunsetIso: null, isDay: undefined }), 'night');

  // Ultra-short winter day doesn't invert morning/evening
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-21T11:30', sunriseIso: '2026-12-21T10:30', sunsetIso: '2026-12-21T13:30', isDay: true }), 'morning');
  assert.equal(resolveSolarSkyScene({ localIso: '2026-12-21T12:30', sunriseIso: '2026-12-21T10:30', sunsetIso: '2026-12-21T13:30', isDay: true }), 'evening');
});

test('resolveWmoWeatherCondition maps all WMO codes, intensities, and cloud-cover fallback', () => {
  assert.deepEqual(resolveWmoWeatherCondition(0), { condition: 'clear', intensity: 'light' });
  assert.deepEqual(resolveWmoWeatherCondition(1), { condition: 'partly-cloudy', intensity: 'light' });
  assert.deepEqual(resolveWmoWeatherCondition(2), { condition: 'partly-cloudy', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(3), { condition: 'overcast', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(45), { condition: 'fog', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(48), { condition: 'fog', intensity: 'heavy' });
  assert.deepEqual(resolveWmoWeatherCondition(51), { condition: 'drizzle', intensity: 'light' });
  assert.deepEqual(resolveWmoWeatherCondition(55), { condition: 'drizzle', intensity: 'heavy' });
  assert.deepEqual(resolveWmoWeatherCondition(61), { condition: 'rain', intensity: 'light' });
  assert.deepEqual(resolveWmoWeatherCondition(63), { condition: 'rain', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(65), { condition: 'rain', intensity: 'heavy' });
  assert.deepEqual(resolveWmoWeatherCondition(82), { condition: 'rain', intensity: 'heavy' });
  assert.deepEqual(resolveWmoWeatherCondition(71), { condition: 'snow', intensity: 'light' });
  assert.deepEqual(resolveWmoWeatherCondition(75), { condition: 'snow', intensity: 'heavy' });
  assert.deepEqual(resolveWmoWeatherCondition(95), { condition: 'storm', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(99), { condition: 'storm', intensity: 'heavy' });

  // Cloud cover fallbacks when WMO code is unknown/null
  assert.deepEqual(resolveWmoWeatherCondition(null, 92), { condition: 'overcast', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(undefined, 45), { condition: 'partly-cloudy', intensity: 'moderate' });
  assert.deepEqual(resolveWmoWeatherCondition(999, 10), { condition: 'clear', intensity: 'light' });
});

test('resolveContrastMode enforces dark-text ONLY for morning clear/partly-cloudy and light-text for all worst-case states', () => {
  assert.equal(resolveContrastMode('morning', 'clear'), 'dark-text');
  assert.equal(resolveContrastMode('morning', 'partly-cloudy'), 'dark-text');

  // Worst-case morning weather MUST force light-text
  for (const cond of ['overcast', 'fog', 'drizzle', 'rain', 'snow', 'storm'] as const) {
    assert.equal(resolveContrastMode('morning', cond), 'light-text');
  }

  // All afternoon, evening, night states force light-text
  for (const scene of ['afternoon', 'evening', 'night'] as const) {
    for (const cond of ['clear', 'partly-cloudy', 'overcast', 'fog', 'drizzle', 'rain', 'snow', 'storm'] as const) {
      assert.equal(resolveContrastMode(scene, cond), 'light-text');
    }
  }

  assert.equal(getWeatherMoodStyle('storm').filter, 'saturate(0.35) brightness(0.42)');
  assert.equal(getWeatherMoodStyle('fog').filter, 'saturate(0.4) brightness(0.88) blur(4px)');
});

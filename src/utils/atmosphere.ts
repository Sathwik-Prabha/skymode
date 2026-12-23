import type {
  ContrastMode,
  SkyScene,
  ThemeMode,
  WeatherAtmosphere,
  WeatherConditionKey,
  WeatherIntensity,
} from '../types/weather';

export type AtmospherePhase = 'night' | 'dawn' | 'day' | 'golden-hour' | 'dusk';

const assetBase = ((import.meta as any).env?.BASE_URL ?? '/').replace(/\/?$/, '/');
export const SKY_SCENE_IMAGES: Record<SkyScene, string> = {
  morning: `${assetBase}assets/morning-sky.webp`,
  afternoon: `${assetBase}assets/afternoon-sky.webp`,
  evening: `${assetBase}assets/evening-sky.webp`,
  night: `${assetBase}assets/night-sky.webp`,
};

export const SKY_SCENE_FALLBACK_GRADIENTS: Record<SkyScene, string> = {
  morning: 'linear-gradient(180deg, #6da7e0 0%, #b5d2ea 48%, #f2d4b8 78%, #f7bc84 100%)',
  afternoon: 'linear-gradient(180deg, #1a5fb4 0%, #2d76cc 42%, #448edc 74%, #5ba4e5 100%)',
  evening: 'linear-gradient(180deg, #191d42 0%, #3d2c58 45%, #84485c 78%, #d47958 100%)',
  night: 'linear-gradient(180deg, #03091b 0%, #091839 45%, #112650 78%, #1a3568 100%)',
};

export const HERO_CELESTIAL_IMAGES = {
  sun: `${assetBase}assets/sun-3d.webp`,
  moon: `${assetBase}assets/moon-3d.webp`,
} as const;

export interface ResolvedWmoWeather {
  condition: WeatherConditionKey;
  intensity: WeatherIntensity;
}

export interface WeatherMoodStyle {
  filter: string;
  veil: string;
}

/**
 * Fallback clock-hour sky scene resolver used only when solar timestamps and isDay are unavailable.
 */
export function resolveSkySceneFromLocalIso(
  localIso: string | null | undefined,
  isDay?: boolean | null
): SkyScene {
  const minutes = parseLocalIsoMinutes(localIso);
  if (minutes === null) {
    return isDay === false ? 'night' : 'afternoon';
  }
  const hour = Math.floor(minutes / 60);
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 20) return 'evening';
  return 'night';
}

/**
 * Resolves the 4-state sky scene using real local solar windows:
 * - Morning:   sunrise - 30m to sunrise + 2.5h
 * - Afternoon: sunrise + 2.5h to sunset - 1.5h
 * - Evening:   sunset - 1.5h to sunset + 30m
 * - Night:     all other times
 *
 * Worst-case fallback (polar day/night or missing sunrise/sunset):
 * uses `isDay` (`true -> 'afternoon'`, `false -> 'night'`), falling back to
 * local clock hours only when `isDay` is also missing.
 */
export function resolveSolarSkyScene(params: {
  localIso?: string | null;
  sunriseIso?: string | null;
  sunsetIso?: string | null;
  isDay?: boolean | null;
}): SkyScene {
  const { localIso, sunriseIso, sunsetIso, isDay } = params;
  const localMin = parseLocalIsoMinutes(localIso);
  const sunriseMin = parseLocalIsoMinutes(sunriseIso);
  const sunsetMin = parseLocalIsoMinutes(sunsetIso);

  if (
    localMin !== null &&
    sunriseMin !== null &&
    sunsetMin !== null &&
    sunsetMin > sunriseMin
  ) {
    const morningStart = sunriseMin - 30;
    const morningEnd = sunriseMin + 150;
    const eveningStart = sunsetMin - 90;
    const eveningEnd = sunsetMin + 30;

    if (morningEnd <= eveningStart) {
      if (localMin >= morningStart && localMin < morningEnd) return 'morning';
      if (localMin >= morningEnd && localMin < eveningStart) return 'afternoon';
      if (localMin >= eveningStart && localMin <= eveningEnd) return 'evening';
      return 'night';
    }

    // Ultra-short high-latitude day where sunrise + 2.5h meets or passes sunset - 1.5h
    const solarMid = (sunriseMin + sunsetMin) / 2;
    if (localMin >= morningStart && localMin < solarMid) return 'morning';
    if (localMin >= solarMid && localMin <= eveningEnd) return 'evening';
    return 'night';
  }

  if (typeof isDay === 'boolean') {
    return isDay ? 'afternoon' : 'night';
  }
  return resolveSkySceneFromLocalIso(localIso, isDay);
}

/**
 * Maps all Open-Meteo WMO weather codes into a normalized condition + intensity.
 * Safely falls back to cloud cover if weatherCode is null/undefined/unknown.
 */
export function resolveWmoWeatherCondition(
  weatherCode: number | null | undefined,
  cloudCoverPct?: number | null
): ResolvedWmoWeather {
  if (typeof weatherCode === 'number' && Number.isFinite(weatherCode)) {
    switch (weatherCode) {
      case 0:
        return { condition: 'clear', intensity: 'light' };
      case 1:
        return { condition: 'partly-cloudy', intensity: 'light' };
      case 2:
        return { condition: 'partly-cloudy', intensity: 'moderate' };
      case 3:
        return { condition: 'overcast', intensity: 'moderate' };
      case 45:
        return { condition: 'fog', intensity: 'moderate' };
      case 48:
        return { condition: 'fog', intensity: 'heavy' };
      case 51:
        return { condition: 'drizzle', intensity: 'light' };
      case 53:
      case 56:
        return { condition: 'drizzle', intensity: 'moderate' };
      case 55:
      case 57:
        return { condition: 'drizzle', intensity: 'heavy' };
      case 61:
      case 66:
      case 80:
        return { condition: 'rain', intensity: 'light' };
      case 63:
      case 81:
        return { condition: 'rain', intensity: 'moderate' };
      case 65:
      case 67:
      case 82:
        return { condition: 'rain', intensity: 'heavy' };
      case 71:
      case 77:
      case 85:
        return { condition: 'snow', intensity: 'light' };
      case 73:
        return { condition: 'snow', intensity: 'moderate' };
      case 75:
      case 86:
        return { condition: 'snow', intensity: 'heavy' };
      case 95:
        return { condition: 'storm', intensity: 'moderate' };
      case 96:
      case 99:
        return { condition: 'storm', intensity: 'heavy' };
      default:
        break;
    }
  }

  if (typeof cloudCoverPct === 'number' && Number.isFinite(cloudCoverPct)) {
    if (cloudCoverPct >= 80) return { condition: 'overcast', intensity: 'moderate' };
    if (cloudCoverPct >= 25) return { condition: 'partly-cloudy', intensity: 'moderate' };
    return { condition: 'clear', intensity: 'light' };
  }

  return { condition: 'clear', intensity: 'light' };
}

/**
 * Computes global text contrast mode across the entire app.
 * CRITICAL: Dark navy ink is used ONLY on bright Morning + Clear / Partly Cloudy skies.
 * Morning + Overcast/Fog/Drizzle/Rain/Snow/Storm and ALL Afternoon/Evening/Night states
 * force crisp white ink with darker frosted glass so text never washes out.
 */
export function resolveContrastMode(
  scene: SkyScene,
  condition: WeatherConditionKey
): ContrastMode {
  if (scene === 'morning' && (condition === 'clear' || condition === 'partly-cloudy')) {
    return 'dark-text';
  }
  return 'light-text';
}

/**
 * Atmospheric CSS filter & veil applied over the base sky photo based on live weather condition.
 */
export function getWeatherMoodStyle(condition: WeatherConditionKey): WeatherMoodStyle {
  switch (condition) {
    case 'overcast':
      return {
        filter: 'saturate(0.55) brightness(0.78)',
        veil: 'linear-gradient(180deg, rgba(46, 62, 86, 0.34) 0%, rgba(30, 44, 66, 0.42) 100%)',
      };
    case 'fog':
      return {
        filter: 'saturate(0.4) brightness(0.88) blur(4px)',
        veil: 'linear-gradient(180deg, rgba(168, 182, 200, 0.36) 0%, rgba(96, 114, 138, 0.42) 100%)',
      };
    case 'drizzle':
    case 'rain':
      return {
        filter: 'saturate(0.45) brightness(0.62)',
        veil: 'linear-gradient(180deg, rgba(16, 36, 70, 0.42) 0%, rgba(10, 24, 52, 0.54) 100%)',
      };
    case 'snow':
      return {
        filter: 'saturate(0.5) brightness(0.82)',
        veil: 'linear-gradient(180deg, rgba(110, 136, 170, 0.28) 0%, rgba(56, 78, 112, 0.40) 100%)',
      };
    case 'storm':
      return {
        filter: 'saturate(0.35) brightness(0.42)',
        veil: 'linear-gradient(180deg, rgba(14, 16, 36, 0.56) 0%, rgba(8, 10, 28, 0.68) 100%)',
      };
    case 'clear':
    case 'partly-cloudy':
    default:
      return {
        filter: 'none',
        veil: 'transparent',
      };
  }
}

export interface AtmosphereSkyStops {
  top: string;
  upperMid: string;
  lowerMid: string;
  horizon: string;
}

export interface CelestialGlowSpec {
  type: 'moon' | 'sun' | 'horizon-glow' | 'none';
  /** Normalized horizontal position [0..1] */
  x: number;
  /** Normalized vertical position [0..1] */
  y: number;
  /** Radius as fraction of min(width, height) */
  radius: number;
  coreColor: string;
  haloColor: string;
  /** Secondary ambient horizon bloom */
  horizonBloomColor: string | null;
  intensity: number;
}

export interface CloudLayerSpec {
  count: number;
  /** Horizontal drift speed in normalized viewport widths per minute */
  driftSpeed: number;
  baseColor: string;
  rimColor: string;
  opacity: number;
}

export interface PrecipitationSpec {
  kind: 'none' | 'rain' | 'snow';
  count: number;
  speed: number;
  opacity: number;
  windDrift: number;
}

export interface DistantLightningSpec {
  enabled: boolean;
  maxOpacity: number;
  intervalSec: number;
}

export interface AtmosphereBackdropSpec {
  phase: AtmospherePhase;
  atmosphere: WeatherAtmosphere;
  theme: ThemeMode;
  skyStops: AtmosphereSkyStops;
  celestial: CelestialGlowSpec;
  starOpacity: number;
  starCount: number;
  clouds: CloudLayerSpec;
  precipitation: PrecipitationSpec;
  lightning: DistantLightningSpec;
}

export interface AtmosphereBackdropInput {
  atmosphere: WeatherAtmosphere;
  isDay: boolean;
  localIso?: string | null;
  sunriseIso?: string | null;
  sunsetIso?: string | null;
  cloudCoverPct?: number | null;
  windSpeedKmh?: number | null;
  theme: ThemeMode;
}

/**
 * Extracts minutes since midnight [0..1439] from an Open-Meteo local ISO timestamp ("YYYY-MM-DDTHH:MM").
 */
export function parseLocalIsoMinutes(iso: string | null | undefined): number | null {
  if (!iso || !iso.includes('T')) return null;
  const timePart = iso.split('T')[1];
  if (!timePart) return null;
  const [hhStr, mmStr] = timePart.split(':');
  const hh = Number(hhStr);
  const mm = Number(mmStr ?? '0');
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Resolves the real local solar phase using actual sunrise, sunset, and city local time.
 * Never fabricates random twilight states unrelated to location time.
 */
export function resolveAtmospherePhase(params: {
  isDay: boolean;
  localMinutes: number | null;
  sunriseMinutes: number | null;
  sunsetMinutes: number | null;
}): AtmospherePhase {
  const { isDay, localMinutes, sunriseMinutes, sunsetMinutes } = params;

  if (
    localMinutes !== null &&
    sunriseMinutes !== null &&
    sunsetMinutes !== null &&
    sunsetMinutes > sunriseMinutes
  ) {
    const sinceSunrise = localMinutes - sunriseMinutes;
    const untilSunset = sunsetMinutes - localMinutes;

    // Sunrise transition: 40 min before sunrise through 45 min after
    if (sinceSunrise >= -40 && sinceSunrise <= 45) {
      return 'dawn';
    }
    // Sunset transition: 45 min before sunset through 40 min after
    if (untilSunset >= -40 && untilSunset <= 45) {
      return 'dusk';
    }
    // Soft golden hour just after dawn or just before sunset
    if ((sinceSunrise > 45 && sinceSunrise <= 95) || (untilSunset > 45 && untilSunset <= 95)) {
      return 'golden-hour';
    }
    if (localMinutes > sunriseMinutes && localMinutes < sunsetMinutes) {
      return 'day';
    }
    return 'night';
  }

  return isDay ? 'day' : 'night';
}

/** Clock time from which a still-daylit sky is labelled Evening, never Afternoon. */
export const EVENING_LABEL_START_MINUTES = 17 * 60;

/**
 * Returns a natural time-of-day label grounded in the resolved solar phase.
 *
 * Boundaries (audited against real cities):
 * - Morning: dawn / morning golden hour, and any daytime before solar noon
 *   (Los Angeles 8:06 AM, Texas 9:58 AM).
 * - Afternoon: daytime after solar noon and before 5 PM (noon-4 PM window).
 * - Evening: dusk / evening golden hour, and any still-daylit time from
 *   5 PM until sunset (Johannesburg 6:11 PM, sunset 7:00 PM; also late
 *   sunsets where 5-7 PM is still plain 'day' phase). Never Afternoon 5 PM+.
 * - Nighttime: night phase, or more than 40 min past sunset even if a stale
 *   phase/isDay says otherwise (Berlin 5:15 PM, sunset 3:55 PM).
 *
 * The sky-scene theme (resolveSolarSkyScene) stays solar-driven, so the
 * background can read afternoon-blue at 9:58 AM or before a late sunset
 * while the label follows the clock/solar-noon truth above.
 */
export function formatSkyPhaseLabel(
  phase: AtmospherePhase,
  isDay: boolean,
  localMinutes?: number | null,
  sunriseMinutes?: number | null,
  sunsetMinutes?: number | null,
): string {
  // Solar noon (midpoint of sunrise/sunset) splits Morning/Afternoon;
  // fall back to clock noon when solar times are missing.
  const solarNoon =
    sunriseMinutes != null && sunsetMinutes != null && sunsetMinutes > sunriseMinutes
      ? (sunriseMinutes + sunsetMinutes) / 2
      : 12 * 60;
  const beforeNoon = localMinutes != null ? localMinutes < solarNoon : null;

  // Well past sunset is night, whatever a stale phase/isDay claims.
  // (Dusk twilight, sunset to sunset + 40m, still labels Evening below.)
  if (
    localMinutes != null &&
    sunsetMinutes != null &&
    sunsetMinutes > (sunriseMinutes ?? -1) &&
    localMinutes > sunsetMinutes + 40
  ) {
    return 'Nighttime';
  }

  switch (phase) {
    case 'dawn':
      return 'Morning';
    case 'golden-hour':
      // Morning golden hour (after dawn) vs evening golden hour (before sunset)
      if (beforeNoon === true) return 'Morning';
      if (beforeNoon === false) return 'Evening';
      return isDay ? 'Afternoon' : 'Evening';
    case 'dusk':
      return 'Evening';
    case 'night':
      return 'Nighttime';
    case 'day':
    default:
      if (!isDay) return 'Nighttime';
      if (beforeNoon === true) return 'Morning';
      // 5 PM+ before sunset is Evening, even when the sun is still high
      // enough that the solar phase is plain 'day' (late-sunset cities).
      if (localMinutes != null && localMinutes >= EVENING_LABEL_START_MINUTES) {
        return 'Evening';
      }
      return 'Afternoon';
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getEffectiveCloudFraction(atmosphere: WeatherAtmosphere, cloudCoverPct: number | null | undefined): number {
  if (typeof cloudCoverPct === 'number' && Number.isFinite(cloudCoverPct)) {
    return clamp(cloudCoverPct / 100, 0, 1);
  }
  switch (atmosphere) {
    case 'thunderstorm':
      return 0.92;
    case 'rainy':
      return 0.85;
    case 'snow':
      return 0.8;
    case 'cloudy':
      return 0.68;
    case 'sunny':
    case 'clear-night':
    default:
      return 0.14;
  }
}

/**
 * Computes a complete, physically inspired cinematic atmosphere palette & motion profile
 * directly grounded in actual weather conditions, local solar phase, cloud cover, and wind speed.
 */
export function resolveAtmosphereBackdrop(input: AtmosphereBackdropInput): AtmosphereBackdropSpec {
  const { atmosphere, isDay, localIso, sunriseIso, sunsetIso, cloudCoverPct, windSpeedKmh, theme } = input;

  const localMinutes = parseLocalIsoMinutes(localIso);
  const sunriseMinutes = parseLocalIsoMinutes(sunriseIso);
  const sunsetMinutes = parseLocalIsoMinutes(sunsetIso);

  const phase = resolveAtmospherePhase({
    isDay,
    localMinutes,
    sunriseMinutes,
    sunsetMinutes,
  });

  const cloudFrac = getEffectiveCloudFraction(atmosphere, cloudCoverPct);
  const windKmh = typeof windSpeedKmh === 'number' && Number.isFinite(windSpeedKmh) ? clamp(windSpeedKmh, 0, 90) : 12;
  const driftSpeed = 0.018 + (windKmh / 90) * 0.055; // Slow, meditative atmospheric drift

  const isStorm = atmosphere === 'thunderstorm';
  const isRain = atmosphere === 'rainy';
  const isSnow = atmosphere === 'snow';
  const isOvercast = atmosphere === 'cloudy' || cloudFrac >= 0.72;
  const isLight = theme === 'light';

  // --- 1. Sky Gradient Stops ---
  let skyStops: AtmosphereSkyStops;

  if (isLight) {
    if (isStorm) {
      skyStops = {
        top: '#8498BC',
        upperMid: '#9EB1CF',
        lowerMid: '#BECBE0',
        horizon: '#D8E0ED',
      };
    } else if (isRain) {
      skyStops = {
        top: '#7CA8D6',
        upperMid: '#9FC1E5',
        lowerMid: '#C3D9F0',
        horizon: '#E2EDF8',
      };
    } else if (isSnow) {
      skyStops = {
        top: '#A5C9EE',
        upperMid: '#C2DDF5',
        lowerMid: '#DCECFA',
        horizon: '#F2F7FD',
      };
    } else if (phase === 'dawn') {
      // Target Morning: crisp sky-blue zenith melting into luminous golden-apricot horizon
      skyStops = {
        top: '#75A9DE',
        upperMid: '#ACC8E4',
        lowerMid: '#EDD1BB',
        horizon: '#F7BD84',
      };
    } else if (phase === 'dusk') {
      // Light-mode Evening: lavender-violet zenith melting into warm coral-amber sunset
      skyStops = {
        top: '#7082C8',
        upperMid: '#A996D6',
        lowerMid: '#E39FA8',
        horizon: '#F5BA8C',
      };
    } else if (phase === 'night') {
      // Light-mode Night: rich periwinkle slate (keeps dark ink crisp without washed-out gray)
      skyStops = {
        top: '#8AA0D4',
        upperMid: '#A8B9DE',
        lowerMid: '#C7D3EB',
        horizon: '#DCE4F4',
      };
    } else if (phase === 'golden-hour') {
      skyStops = {
        top: '#4A96E4',
        upperMid: '#86BBE8',
        lowerMid: '#E8D2B8',
        horizon: '#F6C98C',
      };
    } else if (isOvercast) {
      skyStops = {
        top: '#8EAAC9',
        upperMid: '#AEC3DC',
        lowerMid: '#CBD9EA',
        horizon: '#E2EAF4',
      };
    } else {
      // Ultra-clean Apple Liquid Glass daytime azure sky (#1a5fb4 -> #5ba4e5)
      skyStops = {
        top: '#1a5fb4',
        upperMid: '#2d76cc',
        lowerMid: '#448edc',
        horizon: '#5ba4e5',
      };
    }
  } else {
    // Dark Mode — rich luminous skies matching Evening & Night targets
    if (isStorm) {
      skyStops = {
        top: '#030616',
        upperMid: '#0A122E',
        lowerMid: '#152048',
        horizon: '#223262',
      };
    } else if (isRain) {
      skyStops = {
        top: '#040D22',
        upperMid: '#091E40',
        lowerMid: '#13315C',
        horizon: '#1D4774',
      };
    } else if (isSnow) {
      skyStops = {
        top: '#051228',
        upperMid: '#0C2446',
        lowerMid: '#163662',
        horizon: '#244E7C',
      };
    } else if (phase === 'dawn') {
      skyStops = {
        top: '#0A1436',
        upperMid: '#20225A',
        lowerMid: '#5C3460',
        horizon: '#B66650',
      };
    } else if (phase === 'dusk') {
      // Target Evening: velvety deep indigo-violet -> glowing coral-amber sunset horizon
      skyStops = {
        top: '#141838',
        upperMid: '#2E234C',
        lowerMid: '#743D52',
        horizon: '#C86C4E',
      };
    } else if (phase === 'night') {
      // Target Night: deep cosmic midnight navy -> soft glowing indigo
      skyStops = {
        top: '#020718',
        upperMid: '#071432',
        lowerMid: '#0F224A',
        horizon: '#173161',
      };
    } else if (phase === 'golden-hour') {
      skyStops = {
        top: '#0C224C',
        upperMid: '#1C396B',
        lowerMid: '#544668',
        horizon: '#A4644B',
      };
    } else if (isOvercast) {
      skyStops = {
        top: '#071226',
        upperMid: '#10213E',
        lowerMid: '#1A3054',
        horizon: '#26416C',
      };
    } else {
      // Dark-mode Afternoon: vivid azure sky so frosted glass always has rich light to refract
      skyStops = {
        top: '#1a5fb4',
        upperMid: '#2c74ca',
        lowerMid: '#438cda',
        horizon: '#5ba4e5',
      };
    }
  }

  // --- 2. Celestial Illumination (Moonlight / Diffused Sunlight / Horizon Glow) ---
  let celestial: CelestialGlowSpec;

  if (isStorm) {
    celestial = {
      type: 'none',
      x: 0.72,
      y: 0.22,
      radius: 0.45,
      coreColor: isLight ? 'rgba(180, 198, 224, 0.18)' : 'rgba(125, 160, 215, 0.08)',
      haloColor: isLight ? 'rgba(148, 172, 206, 0.10)' : 'rgba(90, 120, 180, 0.05)',
      horizonBloomColor: null,
      intensity: 0.3,
    };
  } else if (phase === 'dawn' || phase === 'dusk') {
    const isDawn = phase === 'dawn';
    celestial = {
      type: 'horizon-glow',
      x: isDawn ? 0.76 : 0.24,
      y: 0.78,
      radius: 0.78,
      coreColor: isLight ? 'rgba(255, 198, 138, 0.50)' : 'rgba(255, 174, 118, 0.34)',
      haloColor: isLight ? 'rgba(225, 168, 226, 0.26)' : 'rgba(186, 124, 212, 0.18)',
      horizonBloomColor: isLight ? 'rgba(255, 206, 152, 0.34)' : 'rgba(246, 154, 108, 0.22)',
      intensity: clamp(1 - cloudFrac * 0.45, 0.35, 1),
    };
  } else if (phase === 'night') {
    celestial = {
      type: 'moon',
      x: 0.78,
      y: 0.18,
      radius: 0.46,
      coreColor: isLight ? 'rgba(224, 236, 255, 0.42)' : 'rgba(218, 232, 255, 0.28)',
      haloColor: isLight ? 'rgba(165, 186, 232, 0.18)' : 'rgba(128, 164, 240, 0.13)',
      horizonBloomColor: isLight ? null : 'rgba(62, 92, 170, 0.10)',
      intensity: clamp(1 - cloudFrac * 0.65, 0.2, 0.9),
    };
  } else if (isRain || isSnow) {
    celestial = {
      type: 'none',
      x: 0.5,
      y: 0.18,
      radius: 0.55,
      coreColor: isLight ? 'rgba(235, 244, 255, 0.30)' : 'rgba(155, 190, 228, 0.11)',
      haloColor: isLight ? 'rgba(186, 210, 238, 0.14)' : 'rgba(105, 145, 195, 0.06)',
      horizonBloomColor: null,
      intensity: 0.4,
    };
  } else {
    // Sunny, golden-hour, or daytime partly cloudy
    const isGolden = phase === 'golden-hour';
    celestial = {
      type: 'sun',
      x: isGolden ? 0.76 : 0.74,
      y: isGolden ? 0.46 : 0.2,
      radius: isGolden ? 0.66 : 0.58,
      coreColor: isGolden
        ? isLight
          ? 'rgba(255, 206, 128, 0.54)'
          : 'rgba(255, 194, 114, 0.34)'
        : isLight
          ? 'rgba(255, 232, 176, 0.56)'
          : 'rgba(255, 222, 162, 0.28)',
      haloColor: isGolden
        ? isLight
          ? 'rgba(255, 182, 120, 0.22)'
          : 'rgba(244, 152, 102, 0.14)'
        : isLight
          ? 'rgba(120, 196, 255, 0.22)'
          : 'rgba(92, 178, 255, 0.16)',
      horizonBloomColor: isGolden
        ? isLight
          ? 'rgba(255, 212, 154, 0.26)'
          : 'rgba(236, 156, 98, 0.16)'
        : isLight
          ? 'rgba(255, 240, 210, 0.24)'
          : 'rgba(110, 178, 242, 0.12)',
      intensity: clamp(1 - cloudFrac * 0.6, 0.25, 1),
    };
  }

  // --- 3. Delicate Stars (Night & Late Dusk only, restrained brightness, attenuated by clouds) ---
  const isStarryPhase = phase === 'night' || (phase === 'dusk' && !isDay);
  const clearSkyFactor = clamp(1 - cloudFrac * 1.15, 0, 1);
  const starOpacity =
    isStarryPhase && !isRain && !isStorm && !isSnow
      ? Number((clearSkyFactor * (isLight ? 0.14 : 0.52)).toFixed(2))
      : 0;
  const starCount = starOpacity > 0.05 ? Math.round(28 + clearSkyFactor * 44) : 0;

  // --- 4. Layered Atmospheric Clouds ---
  const cloudCount = Math.max(5, Math.round(5 + cloudFrac * 6));
  const cloudOpacity = isLight
    ? Number(clamp(0.32 + cloudFrac * 0.30, 0.30, 0.62).toFixed(2))
    : Number(clamp(0.24 + cloudFrac * 0.28, 0.22, 0.56).toFixed(2));

  let cloudBaseColor: string;
  let cloudRimColor: string;
  if (isLight) {
    if (isStorm || isRain) {
      cloudBaseColor = 'rgba(130, 152, 182, 0.48)';
      cloudRimColor = 'rgba(232, 240, 250, 0.54)';
    } else if (phase === 'dawn' || phase === 'dusk') {
      cloudBaseColor = 'rgba(226, 196, 214, 0.48)';
      cloudRimColor = 'rgba(255, 236, 212, 0.68)';
    } else {
      cloudBaseColor = 'rgba(255, 255, 255, 0.72)';
      cloudRimColor = 'rgba(255, 254, 248, 0.92)';
    }
  } else {
    if (isStorm) {
      cloudBaseColor = 'rgba(28, 42, 68, 0.68)';
      cloudRimColor = 'rgba(128, 158, 206, 0.28)';
    } else if (isRain) {
      cloudBaseColor = 'rgba(38, 56, 84, 0.58)';
      cloudRimColor = 'rgba(148, 186, 224, 0.28)';
    } else if (phase === 'dawn' || phase === 'dusk') {
      cloudBaseColor = 'rgba(68, 52, 94, 0.50)';
      cloudRimColor = 'rgba(252, 192, 156, 0.34)';
    } else if (phase === 'night') {
      cloudBaseColor = 'rgba(32, 52, 96, 0.48)';
      cloudRimColor = 'rgba(176, 206, 255, 0.22)';
    } else {
      cloudBaseColor = 'rgba(255, 255, 255, 0.56)';
      cloudRimColor = 'rgba(255, 252, 242, 0.78)';
    }
  }

  // --- 5. Subtle Precipitation (Restrained count <= 42 for smooth mobile performance) ---
  let precipitation: PrecipitationSpec = {
    kind: 'none',
    count: 0,
    speed: 0,
    opacity: 0,
    windDrift: 0,
  };

  if (isRain || isStorm) {
    precipitation = {
      kind: 'rain',
      count: isStorm ? 40 : 30,
      speed: isStorm ? 460 : 360,
      opacity: isLight ? 0.22 : 0.24,
      windDrift: -45 - (windKmh / 90) * 65,
    };
  } else if (isSnow) {
    precipitation = {
      kind: 'snow',
      count: 34,
      speed: 36,
      opacity: isLight ? 0.42 : 0.36,
      windDrift: 12 + (windKmh / 90) * 24,
    };
  }

  // --- 6. Restrained Distant Horizon Lightning (Thunderstorm only, never disrupts text readability) ---
  const lightning: DistantLightningSpec = {
    enabled: isStorm,
    maxOpacity: isLight ? 0.10 : 0.13,
    intervalSec: 9.5,
  };

  return {
    phase,
    atmosphere,
    theme,
    skyStops,
    celestial,
    starOpacity,
    starCount,
    clouds: {
      count: cloudCount,
      driftSpeed,
      baseColor: cloudBaseColor,
      rimColor: cloudRimColor,
      opacity: cloudOpacity,
    },
    precipitation,
    lightning,
  };
}

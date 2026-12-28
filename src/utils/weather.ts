import type {
  AirQualityData,
  AqiCategory,
  AqiScale,
  BestOutdoorWindow,
  ClockFormat,
  CurrentWeatherData,
  DailyPoint,
  DistanceUnit,
  GeoLocation,
  HourlyPoint,
  MoonPhaseInfo,
  NextSixHourTimelineItem,
  NextSixHourTimelineSummary,
  OutfitRecommendation,
  PressureUnit,
  TemperatureUnit,
  VibeResult,
  WeatherBundle,
  WeatherConditionInfo,
  WindUnit,
} from '../types/weather';
import { reconcileCurrentLightDrizzle } from './currentCondition';

// --- Unit Conversions ---

export function celsiusToFahrenheit(c: number): number {
  return (c * 9) / 5 + 32;
}

export function formatTemp(c: number | null | undefined, unit: TemperatureUnit): string {
  if (typeof c !== 'number' || !Number.isFinite(c)) return '—';
  const val = unit === 'F' ? celsiusToFahrenheit(c) : c;
  return `${Math.round(val)}°`;
}

export function formatTempPrecise(c: number | null | undefined, unit: TemperatureUnit): string {
  if (typeof c !== 'number' || !Number.isFinite(c)) return '—';
  const val = unit === 'F' ? celsiusToFahrenheit(c) : c;
  const rounded = Math.round(val * 10) / 10;
  return `${(Object.is(rounded, -0) ? 0 : rounded).toFixed(1)}°`;
}

export function convertTempNumber(c: number, unit: TemperatureUnit): number {
  return Math.round(unit === 'F' ? celsiusToFahrenheit(c) : c);
}

export function formatWind(kmh: number | null | undefined, unit: WindUnit): string {
  if (typeof kmh !== 'number' || !Number.isFinite(kmh)) return 'Unavailable';
  if (unit === 'mph') {
    return `${Math.round(kmh * 0.621371)} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}

export function formatPressure(hpa: number | null | undefined, unit: PressureUnit): string {
  if (typeof hpa !== 'number' || !Number.isFinite(hpa)) return 'Unavailable';
  if (unit === 'inHg') {
    return `${(hpa * 0.02952998).toFixed(2)} inHg`;
  }
  return `${Math.round(hpa)} hPa`;
}

export function formatVisibility(meters: number | null | undefined, unit: DistanceUnit): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return 'Unavailable';
  const km = meters / 1000;
  if (unit === 'mi') {
    const mi = Math.round(km * 0.621371 * 10) / 10;
    return mi >= 10 ? `${Math.round(mi)} mi` : `${mi.toFixed(1)} mi`;
  }
  const roundedKm = Math.round(km * 10) / 10;
  return roundedKm >= 10 ? `${Math.round(roundedKm)} km` : `${roundedKm.toFixed(1)} km`;
}

export function degreesToCompass(deg: number | null | undefined): string {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 22.5) % 16];
}

export interface WindDirectionInfo {
  available: boolean;
  degrees: number | null;
  compass: string;
  cardinalName: string;
  /** Direction the wind blows FROM (meteorological bearing, 0° = North). */
  fromRotationDeg: number;
  /** Direction the wind travels TOWARD (airflow vector, fromRotationDeg + 180°). */
  flowRotationDeg: number;
}

const COMPASS_FULL_NAMES: Record<string, string> = {
  N: 'North',
  NNE: 'North-Northeast',
  NE: 'Northeast',
  ENE: 'East-Northeast',
  E: 'East',
  ESE: 'East-Southeast',
  SE: 'Southeast',
  SSE: 'South-Southeast',
  S: 'South',
  SSW: 'South-Southwest',
  SW: 'Southwest',
  WSW: 'West-Southwest',
  W: 'West',
  WNW: 'West-Northwest',
  NW: 'Northwest',
  NNW: 'North-Northwest',
};

/**
 * Normalizes a meteorological wind bearing ("wind from" degrees) into compass labels
 * and SVG rotation angles for visual wind direction indicators.
 */
export function getWindDirectionInfo(deg: number | null | undefined): WindDirectionInfo {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) {
    return {
      available: false,
      degrees: null,
      compass: '—',
      cardinalName: 'Unavailable',
      fromRotationDeg: 0,
      flowRotationDeg: 0,
    };
  }
  const normalized = ((deg % 360) + 360) % 360;
  const roundedDeg = Math.round(normalized) % 360;
  const compass = degreesToCompass(normalized);
  return {
    available: true,
    degrees: roundedDeg,
    compass,
    cardinalName: COMPASS_FULL_NAMES[compass] ?? compass,
    fromRotationDeg: normalized,
    flowRotationDeg: (normalized + 180) % 360,
  };
}

export function calculateDewPointC(tempC: number, humidityPct: number | null): number | null {
  if (humidityPct === null || !Number.isFinite(humidityPct) || humidityPct <= 0) return null;
  const a = 17.27;
  const b = 237.7;
  const alpha = (a * tempC) / (b + tempC) + Math.log(humidityPct / 100);
  const dew = (b * alpha) / (a - alpha);
  return Number.isFinite(dew) ? dew : null;
}

// --- WMO Weather Code Registry ---

export function getWeatherCondition(code: number, isDay: boolean): WeatherConditionInfo {
  const day = Boolean(isDay);
  switch (code) {
    case 0:
      return {
        code,
        label: day ? 'Clear sky' : 'Clear night',
        shortLabel: 'Clear',
        atmosphere: day ? 'sunny' : 'clear-night',
        iconType: day ? 'clear-day' : 'clear-night',
      };
    case 1:
      return {
        code,
        label: 'Mainly clear',
        shortLabel: 'Mainly clear',
        atmosphere: day ? 'sunny' : 'clear-night',
        iconType: day ? 'clear-day' : 'clear-night',
      };
    case 2:
      return {
        code,
        label: 'Partly cloudy',
        shortLabel: 'Partly cloudy',
        atmosphere: day ? 'cloudy' : 'clear-night',
        iconType: day ? 'partly-cloudy-day' : 'partly-cloudy-night',
      };
    case 3:
      return {
        code,
        label: 'Overcast',
        shortLabel: 'Overcast',
        atmosphere: 'cloudy',
        iconType: 'cloudy',
      };
    case 45:
    case 48:
      return {
        code,
        label: code === 48 ? 'Depositing rime fog' : 'Foggy',
        shortLabel: 'Fog',
        atmosphere: 'cloudy',
        iconType: 'fog',
      };
    case 51:
    case 53:
    case 55:
      return {
        code,
        label: code === 55 ? 'Dense drizzle' : code === 53 ? 'Moderate drizzle' : 'Light drizzle',
        shortLabel: 'Drizzle',
        atmosphere: 'rainy',
        iconType: 'drizzle',
      };
    case 56:
    case 57:
      return {
        code,
        label: 'Freezing drizzle',
        shortLabel: 'Freezing drizzle',
        atmosphere: 'snow',
        iconType: 'drizzle',
      };
    case 61:
    case 63:
    case 65:
      return {
        code,
        label: code === 65 ? 'Heavy rain' : code === 63 ? 'Moderate rain' : 'Light rain',
        shortLabel: 'Rain',
        atmosphere: 'rainy',
        iconType: 'rain',
      };
    case 66:
    case 67:
      return {
        code,
        label: 'Freezing rain',
        shortLabel: 'Freezing rain',
        atmosphere: 'snow',
        iconType: 'rain',
      };
    case 71:
    case 73:
    case 75:
    case 77:
      return {
        code,
        label:
          code === 75
            ? 'Heavy snowfall'
            : code === 73
              ? 'Moderate snowfall'
              : code === 77
                ? 'Snow grains'
                : 'Light snowfall',
        shortLabel: 'Snow',
        atmosphere: 'snow',
        iconType: 'snow',
      };
    case 80:
    case 81:
    case 82:
      return {
        code,
        label: code === 82 ? 'Violent rain showers' : code === 81 ? 'Moderate rain showers' : 'Light rain showers',
        shortLabel: 'Showers',
        atmosphere: 'rainy',
        iconType: 'rain',
      };
    case 85:
    case 86:
      return {
        code,
        label: code === 86 ? 'Heavy snow showers' : 'Snow showers',
        shortLabel: 'Snow showers',
        atmosphere: 'snow',
        iconType: 'snow',
      };
    case 95:
      return {
        code,
        label: 'Thunderstorm',
        shortLabel: 'Storm',
        atmosphere: 'thunderstorm',
        iconType: 'thunderstorm',
      };
    case 96:
    case 99:
      return {
        code,
        label: 'Thunderstorm with hail',
        shortLabel: 'Storm & hail',
        atmosphere: 'thunderstorm',
        iconType: 'thunderstorm',
      };
    default:
      return {
        code,
        label: 'Variable conditions',
        shortLabel: 'Variable',
        atmosphere: day ? 'cloudy' : 'clear-night',
        iconType: 'cloudy',
      };
  }
}

// --- Timezone & Local Time Formatting ---

export function formatCityClock(
  date: Date,
  timezone: string,
  clockFormat: '12h' | '24h' = '12h'
): { time: string; dateLabel: string; tzAbbr: string } {
  const hour12 = clockFormat === '12h';
  try {
    const time = new Intl.DateTimeFormat(hour12 ? 'en-US' : 'en-GB', {
      timeZone: timezone,
      hour: hour12 ? 'numeric' : '2-digit',
      minute: '2-digit',
      hour12,
    }).format(date);
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }).format(date);
    const tzParts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'short',
    }).formatToParts(date);
    const tzAbbr = tzParts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    return { time, dateLabel, tzAbbr };
  } catch {
    return {
      time: date.toLocaleTimeString(hour12 ? 'en-US' : 'en-GB', {
        hour: hour12 ? 'numeric' : '2-digit',
        minute: '2-digit',
        hour12,
      }),
      dateLabel: date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
      tzAbbr: '',
    };
  }
}

export interface CityClockParts {
  dateLabel: string;
  /** Hour in the selected 12h/24h convention (12h: 1-12, 24h: 0-23). */
  hour: number;
  minute: number;
  second: number;
  /** 'AM' | 'PM' in 12h mode, '' in 24h mode. */
  period: string;
  tzAbbr: string;
}

/**
 * Numeric city-local clock parts for the hero live clock, so each digit can
 * roll upward in place (odometer) every second without layout shift.
 * Synced to the selected city's timezone, respecting the 12h/24h preference.
 */
export function formatCityClockParts(
  date: Date,
  timezone: string,
  clockFormat: '12h' | '24h' = '12h'
): CityClockParts {
  const hour12 = clockFormat === '12h';
  try {
    const parts = new Intl.DateTimeFormat(hour12 ? 'en-US' : 'en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12,
      timeZoneName: 'short',
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    let hour = Number(get('hour'));
    if (!hour12 && hour === 24) hour = 0;
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }).format(date);
    return {
      dateLabel,
      hour,
      minute: Number(get('minute')),
      second: Number(get('second')),
      period: hour12 ? get('dayPeriod').toUpperCase() : '',
      tzAbbr: get('timeZoneName'),
    };
  } catch {
    const h24 = date.getHours();
    return {
      dateLabel: date.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      }),
      hour: hour12 ? h24 % 12 || 12 : h24,
      minute: date.getMinutes(),
      second: date.getSeconds(),
      period: hour12 ? (h24 >= 12 ? 'PM' : 'AM') : '',
      tzAbbr: '',
    };
  }
}

/**
 * Formats a JS Date into a location-local ISO timestamp ("YYYY-MM-DDTHH:MM") using Intl timeZone.
 * Enables sunrise/sunset phase and daylight progress to advance independently of forecast fetches.
 */
export function formatLiveLocalIso(date: Date, timezone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const y = get('year');
    const m = get('month');
    const d = get('day');
    let hh = get('hour');
    const mm = get('minute');
    if (hh === '24') hh = '00';
    if (!y || !m || !d || !hh || !mm) return null;
    return `${y}-${m}-${d}T${hh}:${mm}`;
  } catch {
    return null;
  }
}

/**
 * Formats an Open-Meteo local ISO timestamp string ("YYYY-MM-DDTHH:MM") without browser timezone drift.
 */
export function formatLocalIsoHour(
  isoLocal: string | null | undefined,
  includeMinutes = false,
  clockFormat: '12h' | '24h' = '12h'
): string {
  if (!isoLocal || !isoLocal.includes('T')) return '—';
  const timePart = isoLocal.split('T')[1];
  const [hhStr, mmStr] = timePart.split(':');
  const hh = Number(hhStr);
  const mm = Number(mmStr ?? '0');
  if (!Number.isFinite(hh)) return '—';
  if (clockFormat === '24h') {
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  if (includeMinutes) {
    return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
  }
  return `${h12} ${period}`;
}

export function formatLocalDateShort(dateStr: string, index: number): { dayName: string; dateShort: string } {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return { dayName: dateStr, dateShort: '' };
  }
  const [y, m, d] = parts;
  // Construct UTC noon so day-of-week never shifts across timezones
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(dt);
  const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(dt);
  return {
    dayName: index === 0 ? 'Today' : weekday,
    dateShort: monthDay,
  };
}

export function computeDaylightInfo(
  sunriseIso: string | null,
  sunsetIso: string | null,
  currentIso: string,
  reportedIsDay: boolean,
  observedIso = currentIso
): { progress: number; durationLabel: string; isDaylight: boolean } {
  const toMinutes = (iso: string | null): number | null => {
    if (!iso || !iso.includes('T')) return null;
    const [h, m] = iso.split('T')[1].split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
  };
  const rise = toMinutes(sunriseIso);
  const set = toMinutes(sunsetIso);
  const now = toMinutes(currentIso);
  if (rise === null || set === null || set <= rise) {
    return { progress: 0.5, durationLabel: 'Unavailable', isDaylight: reportedIsDay };
  }
  const totalMins = set - rise;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const durationLabel = `${hrs}h ${mins}m`;
  if (now === null) {
    return { progress: 0.5, durationLabel, isDaylight: reportedIsDay };
  }
  // Trust the provider in its own 15-minute interval. A stale observation
  // must not pin the dashboard to yesterday's daylight after the clock advances.
  const observed = toMinutes(observedIso);
  const sameInterval = observed !== null && observedIso.slice(0, 10) === currentIso.slice(0, 10) &&
    Math.floor(observed / 15) === Math.floor(now / 15);
  const raw = (now - rise) / totalMins;
  return {
    progress: Math.max(0, Math.min(1, raw)),
    durationLabel,
    isDaylight: sameInterval ? reportedIsDay : now >= rise && now < set,
  };
}

const SYNODIC_MONTH_DAYS = 29.530588853;
// Reference New Moon: 2000-01-06 18:14 UTC
const REF_NEW_MOON_UTC_MS = Date.UTC(2000, 0, 6, 18, 14, 0);

/**
 * Computes the astronomical moon phase, illumination percentage, and human description
 * from a Date or Open-Meteo local ISO timestamp (adjusted by utcOffsetSeconds).
 */
export function getMoonPhaseInfo(
  dateOrIso: Date | string,
  utcOffsetSeconds = 0
): MoonPhaseInfo {
  let utcMs: number;
  if (dateOrIso instanceof Date) {
    utcMs = dateOrIso.getTime();
  } else if (typeof dateOrIso === 'string' && dateOrIso.trim().length > 0) {
    const trimmed = dateOrIso.trim();
    if (/Z$|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
      utcMs = Date.parse(trimmed);
    } else if (trimmed.includes('T')) {
      const [datePart, timePart] = trimmed.split('T');
      const [y, m, d] = datePart.split('-').map(Number);
      const [hh, mm] = timePart.split(':').map(Number);
      utcMs = Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0) - utcOffsetSeconds * 1000;
    } else {
      const [y, m, d] = trimmed.split('-').map(Number);
      utcMs = Date.UTC(y, (m || 1) - 1, d || 1, 12, 0) - utcOffsetSeconds * 1000;
    }
  } else {
    utcMs = Date.now();
  }

  if (!Number.isFinite(utcMs)) {
    utcMs = Date.now();
  }

  const daysSinceRef = (utcMs - REF_NEW_MOON_UTC_MS) / 86_400_000;
  const cycles = daysSinceRef / SYNODIC_MONTH_DAYS;
  const phase = ((cycles % 1) + 1) % 1;
  const ageDays = Math.round(phase * SYNODIC_MONTH_DAYS * 10) / 10;
  const illuminationPct = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);

  if (phase < 0.03 || phase >= 0.97) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'new-moon',
      name: 'New Moon',
      description: 'Dark lunar disc beginning a fresh cycle.',
    };
  }
  if (phase < 0.22) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'waxing-crescent',
      name: 'Waxing Crescent',
      description: 'Thin glowing sliver visible after sunset.',
    };
  }
  if (phase < 0.28) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'first-quarter',
      name: 'First Quarter',
      description: 'Half-lit moon climbing high in the evening sky.',
    };
  }
  if (phase < 0.47) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'waxing-gibbous',
      name: 'Waxing Gibbous',
      description: 'Brightening night by night toward full moon.',
    };
  }
  if (phase < 0.53) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'full-moon',
      name: 'Full Moon',
      description: 'Fully illuminated lunar disc from dusk to dawn.',
    };
  }
  if (phase < 0.72) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'waning-gibbous',
      name: 'Waning Gibbous',
      description: 'Bright moon rising later after dusk.',
    };
  }
  if (phase < 0.78) {
    return {
      phase,
      ageDays,
      illuminationPct,
      phaseKey: 'last-quarter',
      name: 'Last Quarter',
      description: 'Half-lit moon illuminating late night and dawn.',
    };
  }
  return {
    phase,
    ageDays,
    illuminationPct,
    phaseKey: 'waning-crescent',
    name: 'Waning Crescent',
    description: 'Fading crescent glowing before sunrise.',
  };
}

export function normalizeAirQuality(rawAqi: Record<string, unknown> | null): AirQualityData {
  const aqiCurrent = (rawAqi?.current as Record<string, unknown> | undefined) ?? undefined;
  const usAqi = nonnegative(aqiCurrent?.us_aqi);
  const europeanAqi = nonnegative(aqiCurrent?.european_aqi);
  const pm25 = nonnegative(aqiCurrent?.pm2_5);
  const pm10 = nonnegative(aqiCurrent?.pm10);
  const ozone = nonnegative(aqiCurrent?.ozone);
  const nitrogenDioxide = nonnegative(aqiCurrent?.nitrogen_dioxide);

  return {
    time: typeof aqiCurrent?.time === 'string' ? aqiCurrent.time : null,
    usAqi,
    europeanAqi,
    pm25,
    pm10,
    ozone,
    nitrogenDioxide,
    available: [usAqi, europeanAqi, pm25, pm10, ozone, nitrogenDioxide].some(value => value !== null),
  };

}

// --- Open-Meteo Validation & Normalization ---

function asFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// Keep the reported code unless all three observations support a dry scene.
function nonnegative(v: unknown, max = Infinity): number | null {
  const value = asFiniteNumber(v);
  return value !== null && value >= 0 && value <= max ? value : null;
}

function reconcileWeatherCode(point: CurrentWeatherData | HourlyPoint): number {
  const { weatherCode, precipitationProbability, precipitationMm, cloudCoverPct } = point;
  if (weatherCode !== 51 && weatherCode !== 53 && weatherCode !== 55) return weatherCode;
  if (precipitationProbability == null || precipitationProbability < 0 || precipitationProbability >= 15 ||
      precipitationMm == null || precipitationMm < 0 || precipitationMm >= 0.2 ||
      cloudCoverPct == null || cloudCoverPct < 0 || cloudCoverPct > 100) return weatherCode;
  return cloudCoverPct < 25 ? 1 : cloudCoverPct < 65 ? 2 : 3;
}

export function normalizeOpenMeteoWeather(
  rawForecast: Record<string, unknown>,
  rawAqi: Record<string, unknown> | null,
  location: GeoLocation,
  fetchedAt = Date.now()
): WeatherBundle {
  if (!rawForecast || typeof rawForecast !== 'object') {
    throw new Error('Invalid forecast response from Open-Meteo.');
  }
  const currentRaw = rawForecast.current as Record<string, unknown> | undefined;
  const hourlyRaw = rawForecast.hourly as Record<string, unknown> | undefined;
  const dailyRaw = rawForecast.daily as Record<string, unknown> | undefined;

  if (!currentRaw || typeof currentRaw.temperature_2m !== 'number' || !Number.isFinite(currentRaw.temperature_2m) || typeof currentRaw.time !== 'string') {
    throw new Error('Forecast response is missing current temperature observations.');
  }

  const timezone =
    typeof rawForecast.timezone === 'string' && rawForecast.timezone.length > 0
      ? rawForecast.timezone
      : location.timezone || 'UTC';
  const utcOffsetSeconds = typeof rawForecast.utc_offset_seconds === 'number' ? rawForecast.utc_offset_seconds : 0;

  // Normalize Hourly
  const hourlyTimes = Array.isArray(hourlyRaw?.time) ? (hourlyRaw.time as string[]) : [];
  const hTemp = Array.isArray(hourlyRaw?.temperature_2m) ? hourlyRaw.temperature_2m : [];
  const hApp = Array.isArray(hourlyRaw?.apparent_temperature) ? hourlyRaw.apparent_temperature : [];
  const hHum = Array.isArray(hourlyRaw?.relative_humidity_2m) ? hourlyRaw.relative_humidity_2m : [];
  const hPrecipProb = Array.isArray(hourlyRaw?.precipitation_probability) ? hourlyRaw.precipitation_probability : [];
  const hPrecip = Array.isArray(hourlyRaw?.precipitation) ? hourlyRaw.precipitation : [];
  const hCode = Array.isArray(hourlyRaw?.weather_code) ? hourlyRaw.weather_code : [];
  const hWind = Array.isArray(hourlyRaw?.wind_speed_10m) ? hourlyRaw.wind_speed_10m : [];
  const hWindDir = Array.isArray(hourlyRaw?.wind_direction_10m) ? hourlyRaw.wind_direction_10m : [];
  const hUv = Array.isArray(hourlyRaw?.uv_index) ? hourlyRaw.uv_index : [];
  const hVis = Array.isArray(hourlyRaw?.visibility) ? hourlyRaw.visibility : [];
  const hPress = Array.isArray(hourlyRaw?.pressure_msl) ? hourlyRaw.pressure_msl : [];
  const hCloud = Array.isArray(hourlyRaw?.cloud_cover) ? hourlyRaw.cloud_cover : [];
  const hDay = Array.isArray(hourlyRaw?.is_day) ? hourlyRaw.is_day : [];

  const allHourly: HourlyPoint[] = [];
  for (let i = 0; i < hourlyTimes.length; i++) {
    const t = hourlyTimes[i];
    const temp = asFiniteNumber(hTemp[i]);
    if (typeof t !== 'string' || temp === null) continue;
    const point: HourlyPoint = {
      time: t,
      temperatureC: temp,
      apparentTemperatureC: asFiniteNumber(hApp[i]),
      relativeHumidity: asFiniteNumber(hHum[i]),
      precipitationProbability: nonnegative(hPrecipProb[i], 100),
      precipitationMm: nonnegative(hPrecip[i]),
      weatherCode: asFiniteNumber(hCode[i]) ?? -1,
      windSpeedKmh: nonnegative(hWind[i]),
      windDirectionDeg: asFiniteNumber(hWindDir[i]),
      uvIndex: nonnegative(hUv[i]),
      visibilityMeters: nonnegative(hVis[i]),
      pressureMslHpa: asFiniteNumber(hPress[i]),
      cloudCoverPct: nonnegative(hCloud[i], 100),
      isDay: hDay[i] === 1 || hDay[i] === true,
    };
    point.weatherCode = reconcileWeatherCode(point);
    allHourly.push(point);
  }

  // Match the current local hour slot in the hourly series (same location timezone ISO strings).
  // Exact prefix match ("YYYY-MM-DDTHH") first; otherwise fall back to the latest hourly slot <= current.time.
  const currentHourPrefix = currentRaw.time.slice(0, 13);
  let currentHourIdx = allHourly.findIndex((h) => h.time.startsWith(currentHourPrefix));
  let matchedCurrentHourExactly = currentHourIdx >= 0;
  if (currentHourIdx < 0 && allHourly.length > 0) {
    let latestPastIdx = -1;
    for (let i = 0; i < allHourly.length; i++) {
      if (allHourly[i].time <= currentRaw.time) {
        latestPastIdx = i;
      } else {
        break;
      }
    }
    currentHourIdx = latestPastIdx >= 0 ? latestPastIdx : 0;
    matchedCurrentHourExactly = allHourly[currentHourIdx].time.startsWith(currentHourPrefix);
  }
  if (currentHourIdx < 0) currentHourIdx = 0;

  const matchedHour = allHourly[currentHourIdx] ?? null;

  const current: CurrentWeatherData = {
    time: currentRaw.time,
    temperatureC: currentRaw.temperature_2m,
    apparentTemperatureC: asFiniteNumber(currentRaw.apparent_temperature) ?? currentRaw.temperature_2m,
    relativeHumidity: asFiniteNumber(currentRaw.relative_humidity_2m),
    weatherCode: asFiniteNumber(currentRaw.weather_code) ?? -1,
    isDay: currentRaw.is_day === 1 || currentRaw.is_day === true,
    windSpeedKmh: nonnegative(currentRaw.wind_speed_10m),
    windDirectionDeg: asFiniteNumber(currentRaw.wind_direction_10m),
    windGustsKmh: nonnegative(currentRaw.wind_gusts_10m),
    pressureMslHpa: asFiniteNumber(currentRaw.pressure_msl) ?? asFiniteNumber(currentRaw.surface_pressure),
    precipitationMm: nonnegative(currentRaw.precipitation),
    cloudCoverPct: nonnegative(currentRaw.cloud_cover, 100),
    visibilityMeters: matchedHour?.visibilityMeters ?? null,
    uvIndex: matchedHour?.uvIndex ?? null,
    precipitationProbability: (matchedCurrentHourExactly ? matchedHour?.precipitationProbability : null) ??
      nonnegative(currentRaw.precipitation_probability, 100),
  };
  current.weatherCode = current.weatherCode === 51
    ? reconcileCurrentLightDrizzle(
        current.weatherCode,
        current.precipitationMm,
        matchedCurrentHourExactly ? matchedHour?.precipitationProbability : null,
        current.cloudCoverPct,
      )
    : reconcileWeatherCode(current);

  // Anchor the "Now" (index 0) slot to Open-Meteo's live 15-minute `current` reading while preserving
  // hourly-only metrics (precip probability, UV, visibility) and keeping future hourly forecast points untouched.
  const rawNext24Hourly = allHourly.slice(currentHourIdx, currentHourIdx + 24);
  const next24Hourly: HourlyPoint[] =
    rawNext24Hourly.length > 0 && matchedCurrentHourExactly
      ? [
          {
            ...rawNext24Hourly[0],
            temperatureC: current.temperatureC,
            apparentTemperatureC: current.apparentTemperatureC,
            relativeHumidity: current.relativeHumidity ?? rawNext24Hourly[0].relativeHumidity,
            precipitationMm: current.precipitationMm ?? rawNext24Hourly[0].precipitationMm,
            precipitationProbability: current.precipitationProbability,
            weatherCode: current.weatherCode,
            windSpeedKmh: current.windSpeedKmh ?? rawNext24Hourly[0].windSpeedKmh,
            windDirectionDeg: current.windDirectionDeg ?? rawNext24Hourly[0].windDirectionDeg,
            pressureMslHpa: current.pressureMslHpa ?? rawNext24Hourly[0].pressureMslHpa,
            cloudCoverPct: current.cloudCoverPct ?? rawNext24Hourly[0].cloudCoverPct ?? null,
            isDay: current.isDay,
          },
          ...rawNext24Hourly.slice(1),
        ]
      : rawNext24Hourly;

  // Normalize Daily
  const dailyDates = Array.isArray(dailyRaw?.time) ? (dailyRaw.time as string[]) : [];
  const dCode = Array.isArray(dailyRaw?.weather_code) ? dailyRaw.weather_code : [];
  const dMax = Array.isArray(dailyRaw?.temperature_2m_max) ? dailyRaw.temperature_2m_max : [];
  const dMin = Array.isArray(dailyRaw?.temperature_2m_min) ? dailyRaw.temperature_2m_min : [];
  const dAppMax = Array.isArray(dailyRaw?.apparent_temperature_max) ? dailyRaw.apparent_temperature_max : [];
  const dAppMin = Array.isArray(dailyRaw?.apparent_temperature_min) ? dailyRaw.apparent_temperature_min : [];
  const dSunrise = Array.isArray(dailyRaw?.sunrise) ? dailyRaw.sunrise : [];
  const dSunset = Array.isArray(dailyRaw?.sunset) ? dailyRaw.sunset : [];
  const dUv = Array.isArray(dailyRaw?.uv_index_max) ? dailyRaw.uv_index_max : [];
  const dPrecipProb = Array.isArray(dailyRaw?.precipitation_probability_max)
    ? dailyRaw.precipitation_probability_max
    : [];
  const dPrecipSum = Array.isArray(dailyRaw?.precipitation_sum) ? dailyRaw.precipitation_sum : [];
  const dWindMax = Array.isArray(dailyRaw?.wind_speed_10m_max) ? dailyRaw.wind_speed_10m_max : [];

  const daily: DailyPoint[] = [];
  for (let i = 0; i < dailyDates.length; i++) {
    const date = dailyDates[i];
    const maxC = asFiniteNumber(dMax[i]);
    const minC = asFiniteNumber(dMin[i]);
    if (typeof date !== 'string' || maxC === null || minC === null) continue;
    // Open-Meteo can encode a polar day or night as two identical midnight events.
    const hasSolarEvents = dSunrise[i] !== dSunset[i];
    daily.push({
      date,
      weatherCode: asFiniteNumber(dCode[i]) ?? -1,
      tempMaxC: maxC,
      tempMinC: minC,
      apparentMaxC: asFiniteNumber(dAppMax[i]),
      apparentMinC: asFiniteNumber(dAppMin[i]),
      sunrise: hasSolarEvents && typeof dSunrise[i] === 'string' ? (dSunrise[i] as string) : null,
      sunset: hasSolarEvents && typeof dSunset[i] === 'string' ? (dSunset[i] as string) : null,
      uvIndexMax: nonnegative(dUv[i]),
      precipitationProbabilityMax: nonnegative(dPrecipProb[i], 100),
      precipitationSumMm: nonnegative(dPrecipSum[i]),
      windSpeedMaxKmh: nonnegative(dWindMax[i]),
    });
  }


  return {
    location: { ...location, timezone },
    timezone,
    utcOffsetSeconds,
    current,
    hourly: next24Hourly,
    daily,
    airQuality: normalizeAirQuality(rawAqi),
    fetchedAt,
  };
}

// --- Natural Language Summary (Strictly Fact-Grounded) ---

export function buildNaturalSummary(
  bundle: WeatherBundle,
  tempUnit: TemperatureUnit,
  windUnit: WindUnit,
  liveIsDay?: boolean
): string {
  const effectiveIsDay = liveIsDay ?? bundle.current.isDay;
  const cond = getWeatherCondition(bundle.current.weatherCode, effectiveIsDay);
  const today = bundle.daily[0];
  const highStr = today ? formatTemp(today.tempMaxC, tempUnit) : null;
  const lowStr = today ? formatTemp(today.tempMinC, tempUnit) : null;
  const windStr =
    bundle.current.windSpeedKmh !== null ? formatWind(bundle.current.windSpeedKmh, windUnit) : null;
  const dirStr =
    bundle.current.windDirectionDeg !== null ? degreesToCompass(bundle.current.windDirectionDeg) : '';
  const maxRain = today?.precipitationProbabilityMax ?? bundle.current.precipitationProbability;

  const parts: string[] = [];
  parts.push(`${cond.label} at ${formatTemp(bundle.current.temperatureC, tempUnit)}`);
  if (highStr && lowStr) {
    parts.push(`with today's temperatures ranging between ${lowStr} and ${highStr}`);
  }
  const tail: string[] = [];
  if (windStr) {
    tail.push(`winds around ${windStr}${dirStr && dirStr !== '—' ? ` from the ${dirStr}` : ''}`);
  }
  if (maxRain !== null && maxRain >= 20) {
    tail.push(`up to a ${Math.round(maxRain)}% chance of precipitation today`);
  } else if (maxRain !== null) {
    tail.push(`low precipitation risk today (${Math.round(maxRain)}% peak)`);
  }

  return `${parts.join(' ')}${tail.length > 0 ? `, ${tail.join(' and ')}` : ''}.`;
}

// --- Current conditions summary ---
export function getTodaysVibe(
  bundle: WeatherBundle,
  liveLocalIso?: string | null,
  liveIsDay?: boolean,
  windUnit: WindUnit = 'kmh',
  distanceUnit: DistanceUnit = 'km'
): VibeResult {
  const { weatherCode, windSpeedKmh, cloudCoverPct, visibilityMeters } = bundle.current;
  const day = liveIsDay ?? bundle.current.isDay;
  const condition = getWeatherCondition(weatherCode, day);
  const rain = bundle.daily[0]?.precipitationProbabilityMax ?? bundle.current.precipitationProbability;
  const sunset = bundle.daily[0]?.sunset;
  const localTime = liveLocalIso ?? bundle.current.time;
  const details = [
    cloudCoverPct !== null ? `${Math.round(cloudCoverPct)}% cloud cover` : '',
    windSpeedKmh !== null ? `wind ${formatWind(windSpeedKmh, windUnit)}` : '',
    visibilityMeters !== null && visibilityMeters < 6000 ? `visibility ${formatVisibility(visibilityMeters, distanceUnit)}` : '',
    rain !== null ? `today’s peak precipitation probability ${Math.round(rain)}%` : '',
  ].filter(Boolean);
  if (day && sunset && sunset.slice(0, 10) === localTime.slice(0, 10)) {
    details.push(`sunset ${formatLocalIsoHour(sunset, true)}`);
  }
  return {
    headline: condition.label,
    subline: details.length ? `Model estimates: ${details.join(' · ')}.` : 'Additional forecast readings are unavailable.',
    toneLabel: day ? 'Daytime outlook' : 'Night outlook',
  };
}

function highestReported(values: (number | null | undefined)[]): number | null {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value));
  return known.length ? Math.max(...known) : null;
}

export function getOutfitRecommendations(
  bundle: WeatherBundle,
  tempUnit: TemperatureUnit = 'C',
  windUnit: WindUnit = 'kmh'
): OutfitRecommendation {
  const feelsC = bundle.current.apparentTemperatureC;
  const feelsStr = `${formatTemp(feelsC, tempUnit)}${tempUnit}`;
  const windKmh = bundle.current.windSpeedKmh;
  const uv = highestReported([bundle.current.uvIndex, bundle.daily[0]?.uvIndexMax]);
  const rainProb = highestReported([bundle.current.precipitationProbability, bundle.daily[0]?.precipitationProbabilityMax]);
  const cond = getWeatherCondition(bundle.current.weatherCode, bundle.current.isDay);

  const items: OutfitRecommendation['items'] = [];
  let headline = 'Balanced everyday layers';

  if (feelsC >= 28) {
    headline = 'Ultra-light & breathable';
    items.push({
      category: 'Base layer',
      suggestion: 'Breathable cotton or linen tee with light shorts or relaxed trousers',
      reason: `Feels warm around ${feelsStr}`,
    });
  } else if (feelsC >= 20) {
    headline = 'Easy warm-weather fit';
    items.push({
      category: 'Base layer',
      suggestion: 'Short-sleeve top or light shirt with breathable bottoms',
      reason: `Mild apparent temperature (${feelsStr})`,
    });
  } else if (feelsC >= 12) {
    headline = 'Light layering weather';
    items.push({
      category: 'Outer layer',
      suggestion: 'Light jacket, overshirt, or crewneck sweater over a tee',
      reason: `Cool air feels like ${feelsStr}`,
    });
  } else if (feelsC >= 4) {
    headline = 'Warm jacket required';
    items.push({
      category: 'Outer layer',
      suggestion: 'Insulated jacket or wool coat with a long-sleeve layer underneath',
      reason: `Chilly feel at ${feelsStr}`,
    });
  } else {
    headline = 'Full cold-weather armor';
    items.push({
      category: 'Outer layer',
      suggestion: 'Heavy winter puffer or thermal coat, plus beanie and gloves',
      reason: `Near or below freezing feel (${feelsStr})`,
    });
  }

  if ((rainProb !== null && rainProb >= 40) || cond.atmosphere === 'rainy' || cond.atmosphere === 'thunderstorm') {
    items.push({
      category: 'Rain gear',
      suggestion: 'Compact umbrella and water-resistant shell or footwear',
      reason: rainProb === null ? 'Precipitation signal. Probability unavailable.' : `Peak precipitation probability ${Math.round(rainProb)}%`,
    });
  } else if (cond.atmosphere === 'snow') {
    items.push({
      category: 'Footwear',
      suggestion: 'Waterproof boots with solid grip and warm socks',
      reason: 'Snowy or icy ground conditions expected',
    });
  } else if ((windKmh !== null && windKmh >= 24)) {
    items.push({
      category: 'Wind protection',
      suggestion: 'Wind-resistant shell or zip-up outer layer',
      reason: `Breezy winds near ${formatWind(windKmh, windUnit)}`,
    });
  } else {
    items.push({
      category: 'Footwear',
      suggestion: 'Everyday sneakers or comfortable walking shoes',
      reason: rainProb === null || windKmh === null ? 'Precipitation or wind forecast unavailable' : 'No rain or wind gear indicated by the available forecast',
    });
  }

  if (bundle.current.isDay && (uv !== null && uv >= 6)) {
    items.push({
      category: 'Sun protection',
      suggestion: 'Sunglasses, cap, and broad-spectrum SPF',
      reason: `Peak UV index reaches ${uv.toFixed(1)}`,
    });
  } else if (bundle.current.isDay && (uv !== null && uv >= 3)) {
    items.push({
      category: 'Sun protection',
      suggestion: 'Sunglasses and optional light SPF for longer outdoor time',
      reason: `Moderate UV index (${uv.toFixed(1)})`,
    });
  } else {
    const day = bundle.daily[0];
    const tempSwingC = day ? day.tempMaxC - day.tempMinC : null;
    const tempSwingDisplay = tempSwingC === null ? null : Math.round(tempUnit === 'F' ? tempSwingC * 9 / 5 : tempSwingC);
    items.push({
      category: 'Evening tip',
      suggestion:
        tempSwingC !== null && tempSwingC >= 9
          ? 'Bring an extra layer if staying out past sunset'
          : tempSwingC === null ? 'Check the evening forecast when available' : 'Temperatures stay relatively steady across the day',
      reason:
        tempSwingC !== null && tempSwingC >= 9
          ? `Day-to-night temperature swing is ${tempSwingDisplay}°${tempUnit}`
          : tempSwingC === null ? 'Daily temperature range unavailable' : 'Minimal day-to-night temperature shift',
    });
  }

  return {
    headline,
    items,
    disclaimer: 'General clothing guidance based on forecast data — not personalized health or medical advice.',
  };
}

// --- Gen Z Signature Feature 3: Best Time to Go Outside ---

export function computeBestOutdoorWindow(
  hourly: HourlyPoint[],
  tempUnit: TemperatureUnit,
  windUnit: WindUnit = 'kmh',
  safetyReasons: readonly string[] = []
): BestOutdoorWindow {
  const tempRangeText = tempUnit === 'F' ? '59°F–77°F' : '15°C–25°C';
  const windLimitText = windUnit === 'mph' ? '≤ 12 mph' : '≤ 20 km/h';
  const criteria = [
    'Low precipitation probability (< 25% preferred) & no storm/rain codes',
    `Comfortable temperature sweet spot (${tempRangeText})`,
    `Manageable wind speeds (${windLimitText} without penalty)`,
    'Moderate or lower UV index (≤ 6) with slight daylight preference',
  ];
  const disclaimer =
    'Based on hourly model forecasts; local conditions can shift quickly and no outdoor window is guaranteed safe.';

  const candidates = hourly.slice(0, 18);
  const scoreHour = (h: HourlyPoint): number => {
    const rain = h.precipitationProbability;
    const wind = h.windSpeedKmh;
    if (rain === null || wind === null || h.weatherCode < 0) return -Infinity;
    let score = 100;
    const uv = h.uvIndex;
    const temp = h.temperatureC;

    // Penalize severe weather codes heavily
    if (h.weatherCode >= 95) score -= 75;
    else if (h.weatherCode >= 61 && h.weatherCode <= 86) score -= 45;
    else if (h.weatherCode >= 51 && h.weatherCode <= 57) score -= 25;

    // Rain probability penalty
    score -= rain * 0.65;

    // Temperature comfort (sweet spot 15C - 25C)
    if (temp < 15) score -= (15 - temp) * 2.2;
    else if (temp > 25) score -= (temp - 25) * 3.0;

    // Wind penalty
    if (wind > 20) score -= (wind - 20) * 1.4;

    // UV penalty
    if (uv !== null && uv > 6) score -= (uv - 6) * 5.5;

    // Slight preference for daylight hours for outdoor errands/walks
    if (!h.isDay) score -= 12;

    return score;
  };

  // Evaluate sliding windows matching the exact reported slice (3 hourly points = 2-hour span, or 2 points if only 2 exist)
  const windowSize = candidates.length >= 3 ? 3 : 2;
  const hourScores = candidates.map(scoreHour);
  let bestIdx = 0;
  let bestScore = -Infinity;

  for (let i = 0; i <= candidates.length - windowSize; i++) {
    let sum = 0;
    for (let j = 0; j < windowSize; j++) {
      sum += hourScores[i + j];
    }
    const windowScore = sum / windowSize;
    if (windowScore > bestScore) {
      bestScore = windowScore;
      bestIdx = i;
    }
  }

  if (safetyReasons.length || bestScore === -Infinity) {
    return {
      available: false,
      startTime: null,
      endTime: null,
      summary: safetyReasons.length ? 'Outdoor timing guidance is paused while the warning or air-quality concern applies.' : 'Insufficient upcoming weather readings to evaluate a complete outdoor window.',
      avgTempC: null,
      maxRainProb: null,
      avgWindKmh: null,
      maxUv: null,
      criteria,
      disclaimer,
    };
  }

  const slice = candidates.slice(bestIdx, bestIdx + windowSize);
  const avgTempC = slice.reduce((acc, h) => acc + h.temperatureC, 0) / slice.length;
  const rainProbs = slice
    .map((h) => h.precipitationProbability)
    .filter((v): v is number => v !== null);
  const maxRainProb = rainProbs.length > 0 ? Math.max(...rainProbs) : null;
  const winds = slice.map((h) => h.windSpeedKmh).filter((v): v is number => v !== null);
  const avgWindKmh = winds.length > 0 ? winds.reduce((a, b) => a + b, 0) / winds.length : null;
  const uvs = slice.map((h) => h.uvIndex).filter((v): v is number => v !== null);
  const maxUv = uvs.length > 0 ? Math.max(...uvs) : null;

  const start = slice[0].time;
  const end = slice[slice.length - 1].time;
  const crossMidnight = start.slice(0, 10) !== end.slice(0, 10);
  const startStr = formatLocalIsoHour(start);
  const endStr = formatLocalIsoHour(end) + (crossMidnight ? ' next day' : '');
  const rainText = maxRainProb !== null ? ` with ${Math.round(maxRainProb)}% peak rain chance` : '';

  const summary =
    bestScore < 35
      ? `Conditions stay challenging over the next 18 hours, though ${startStr}–${endStr} looks comparatively calmer around ${formatTemp(avgTempC, tempUnit)}.`
      : `${startStr}–${endStr} offers the best balance around ${formatTemp(avgTempC, tempUnit)}${rainText}.`;

  return {
    available: true,
    startTime: slice[0].time,
    endTime: slice[slice.length - 1].time,
    summary,
    avgTempC,
    maxRainProb,
    avgWindKmh,
    maxUv,
    criteria,
    disclaimer,
  };
}

// --- AQI Scale Classifiers (Explicitly Labeled) ---

export function classifyAqi(value: number | null, scale: AqiScale): AqiCategory {
  const scaleName = scale === 'us' ? 'US EPA AQI' : 'European AQI (EAQI)';
  const scaleRange = scale === 'us' ? '0–500 scale' : '0–100+ scale';

  if (value === null || !Number.isFinite(value) || value < 0) {
    return {
      label: 'Unavailable',
      guidance: 'Air quality telemetry is currently unavailable for this location.',
      level: 'unknown',
      scaleName,
      scaleRange,
    };
  }

  if (scale === 'us') {
    if (value <= 50) {
      return {
        label: 'Good',
        guidance: 'Air quality is satisfactory with minimal pollution risk.',
        level: 'good',
        scaleName,
        scaleRange,
      };
    }
    if (value <= 100) {
      return {
        label: 'Moderate',
        guidance: 'Acceptable air quality; unusually sensitive individuals may notice mild effects.',
        level: 'moderate',
        scaleName,
        scaleRange,
      };
    }
    if (value <= 150) {
      return {
        label: 'Sensitive groups',
        guidance: 'Members of sensitive groups may experience respiratory irritation.',
        level: 'sensitive',
        scaleName,
        scaleRange,
      };
    }
    if (value <= 200) {
      return {
        label: 'Unhealthy',
        guidance: 'Consider limiting prolonged heavy outdoor exertion.',
        level: 'unhealthy',
        scaleName,
        scaleRange,
      };
    }
    if (value <= 300) {
      return {
        label: 'Very unhealthy',
        guidance: 'Reduced air quality — minimize outdoor activity where possible.',
        level: 'very-unhealthy',
        scaleName,
        scaleRange,
      };
    }
    return {
      label: 'Hazardous',
      guidance: 'Severe air pollution levels on the US EPA scale.',
      level: 'hazardous',
      scaleName,
      scaleRange,
    };
  }

  // European AQI (EAQI) thresholds: 0-20 Good, 20-40 Fair, 40-60 Moderate, 60-80 Poor, 80-100 Very Poor, >100 Extremely Poor
  if (value <= 20) {
    return {
      label: 'Good',
      guidance: 'Clean air on the European Environment Agency scale.',
      level: 'good',
      scaleName,
      scaleRange,
    };
  }
  if (value <= 40) {
    return {
      label: 'Fair',
      guidance: 'Generally favorable air quality for outdoor plans.',
      level: 'moderate',
      scaleName,
      scaleRange,
    };
  }
  if (value <= 60) {
    return {
      label: 'Moderate',
      guidance: 'Moderate particulate or ozone levels; sensitive groups take note.',
      level: 'sensitive',
      scaleName,
      scaleRange,
    };
  }
  if (value <= 80) {
    return {
      label: 'Poor',
      guidance: 'Elevated pollutants — consider lighter outdoor activity.',
      level: 'unhealthy',
      scaleName,
      scaleRange,
    };
  }
  if (value <= 100) {
    return {
      label: 'Very poor',
      guidance: 'Poor outdoor air quality on the European EAQI scale.',
      level: 'very-unhealthy',
      scaleName,
      scaleRange,
    };
  }
  return {
    label: 'Extremely poor',
    guidance: 'Very high pollution levels on the European EAQI scale.',
    level: 'hazardous',
    scaleName,
    scaleRange,
  };
}

export function classifyUv(uv: number | null): { label: string; tip: string } {
  if (uv === null || !Number.isFinite(uv)) return { label: 'Unavailable', tip: 'UV telemetry not reported.' };
  if (uv < 3) return { label: 'Low', tip: 'Minimal sun protection needed for short outings.' };
  if (uv < 6) return { label: 'Moderate', tip: 'Sunglasses and SPF recommended near midday.' };
  if (uv < 8) return { label: 'High', tip: 'Seek shade during peak hours and apply SPF.' };
  if (uv < 11) return { label: 'Very high', tip: 'Extra sun protection advised; limit midday exposure.' };
  return { label: 'Extreme', tip: 'Avoid direct midday sun and wear full UV protection.' };
}

export function computePressureTrend(hourly: HourlyPoint[]): 'Rising' | 'Falling' | 'Steady' | 'Unavailable' {
  if (hourly.length < 4) return 'Unavailable';
  const nowP = hourly[0]?.pressureMslHpa;
  const laterP = hourly[3]?.pressureMslHpa;
  if (nowP === null || laterP === null || nowP === undefined || laterP === undefined) return 'Unavailable';
  const delta = laterP - nowP;
  if (delta >= 1.2) return 'Rising';
  if (delta <= -1.2) return 'Falling';
  return 'Steady';
}

export function formatLocationSubtitle(loc: GeoLocation): string {
  const parts = [loc.admin2, loc.admin1, loc.country].filter((p): p is string => Boolean(p && p.trim() && p !== loc.name));
  return [...new Set(parts)].join(', ');
}

export function cachedForecastMessage(
  bundle: Pick<WeatherBundle, 'fromCache' | 'fetchedAt' | 'timezone'>,
  clockFormat: ClockFormat = '12h'
): string | null {
  if (!bundle.fromCache) return null;
  const observed = new Date(bundle.fetchedAt);
  const prefix = 'Stale / Cached forecast — last updated';
  if (!Number.isFinite(observed.getTime())) return `${prefix} time unavailable`;
  try {
    const local = new Intl.DateTimeFormat(undefined, {
      timeZone: bundle.timezone, dateStyle: 'medium', timeStyle: 'short',
      hour12: clockFormat === '12h',
    }).format(observed);
    return `${prefix} ${local} (${bundle.timezone})`;
  } catch {
    return `${prefix} ${observed.toISOString()} (UTC)`;
  }
}

export function formatRelativeUpdated(fetchedAt: number, nowMs = Date.now()): { text: string; isStale: boolean } {
  const diffSec = Math.max(0, Math.floor((nowMs - fetchedAt) / 1000));
  const isStale = diffSec >= 20 * 60; // > 20 minutes old
  if (diffSec < 45) return { text: 'Updated just now', isStale: false };
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return { text: `Updated ${mins} min ago`, isStale };
  const hrs = Math.floor(mins / 60);
  return { text: `Updated ${hrs}h ago`, isStale: true };
}

// --- Next 6 Hours Vertical Timeline Summary ---

function describeConditionTransition(
  prev: WeatherConditionInfo,
  next: WeatherConditionInfo,
  prevIsDay: boolean,
  nextIsDay: boolean,
  prevCloud: number | null | undefined,
  nextCloud: number | null | undefined
): { isChange: boolean; note: string | null; isWeatherShift: boolean } {
  const sameShort = prev.shortLabel === next.shortLabel;
  const sameIcon = prev.iconType === next.iconType;

  if (sameShort && sameIcon) {
    return { isChange: false, note: null, isWeatherShift: false };
  }

  // Pure daylight/nightfall transition with unchanged meteorological sky state
  if (sameShort && prevIsDay !== nextIsDay) {
    return {
      isChange: true,
      note: nextIsDay ? 'Daybreak' : 'After dusk',
      isWeatherShift: false,
    };
  }

  const prevWet = prev.atmosphere === 'rainy' || prev.atmosphere === 'thunderstorm';
  const prevPrecip = prevWet || prev.atmosphere === 'snow';

  if (next.atmosphere === 'thunderstorm') {
    return { isChange: true, note: 'Storms arrive', isWeatherShift: true };
  }
  if (next.atmosphere === 'snow') {
    return {
      isChange: true,
      note: prev.atmosphere === 'snow' ? `Shifts to ${next.shortLabel.toLowerCase()}` : 'Snow starts',
      isWeatherShift: true,
    };
  }
  if (next.atmosphere === 'rainy') {
    if (!prevWet) {
      if (next.shortLabel === 'Drizzle') {
        return { isChange: true, note: 'Drizzle starts', isWeatherShift: true };
      }
      if (next.shortLabel === 'Showers') {
        return { isChange: true, note: 'Showers arrive', isWeatherShift: true };
      }
      return { isChange: true, note: 'Rain starts', isWeatherShift: true };
    }
    return { isChange: true, note: `Shifts to ${next.shortLabel.toLowerCase()}`, isWeatherShift: true };
  }
  if (next.iconType === 'fog') {
    return { isChange: true, note: 'Fog develops', isWeatherShift: true };
  }
  if (next.iconType === 'clear-day' || next.iconType === 'clear-night') {
    const wasCloudier = prev.code === 2 || prev.code === 3 || prev.iconType === 'fog';
    const cloudsIncreasing = prevCloud != null && nextCloud != null && nextCloud > prevCloud;
    if ((!prevPrecip && !wasCloudier) || cloudsIncreasing) {
      return { isChange: true, note: prevPrecip ? 'Precipitation ends' : null, isWeatherShift: prevPrecip };
    }
    return {
      isChange: true,
      note: prevPrecip ? 'Dries & clears' : 'Clears up',
      isWeatherShift: true,
    };
  }
  if (next.iconType === 'partly-cloudy-day' || next.iconType === 'partly-cloudy-night') {
    if (prevPrecip) {
      return {
        isChange: true,
        note: prev.atmosphere === 'snow' ? 'Snow eases' : 'Rain eases',
        isWeatherShift: true,
      };
    }
    if (prev.iconType === 'cloudy' || prev.iconType === 'fog') {
      return { isChange: true, note: 'Skies break', isWeatherShift: true };
    }
    return { isChange: true, note: 'Clouds build', isWeatherShift: true };
  }
  if (next.iconType === 'cloudy') {
    if (prevPrecip) {
      return {
        isChange: true,
        note: prev.atmosphere === 'snow' ? 'Snow tapers' : 'Rain tapers',
        isWeatherShift: true,
      };
    }
    return { isChange: true, note: 'Turns overcast', isWeatherShift: true };
  }

  return { isChange: true, note: `Shifts to ${next.shortLabel.toLowerCase()}`, isWeatherShift: true };
}

/**
 * Builds a concise 6-hour vertical timeline starting from the current hour,
 * annotating condition shifts and hour-over-hour temperature movement.
 */
export function buildNextSixHoursTimeline(
  hourly: HourlyPoint[],
  tempUnit: TemperatureUnit,
  limit = 6,
  current?: CurrentWeatherData
): NextSixHourTimelineSummary {
  const baseSlice = hourly.slice(0, Math.max(0, limit));
  const slice =
    baseSlice.length > 0 && current && baseSlice[0].time.slice(0, 13) === current.time.slice(0, 13)
      ? [
          {
            ...baseSlice[0],
            temperatureC: current.temperatureC,
            apparentTemperatureC: current.apparentTemperatureC,
            weatherCode: current.weatherCode,
            cloudCoverPct: current.cloudCoverPct ?? baseSlice[0].cloudCoverPct,
            isDay: current.isDay,
          },
          ...baseSlice.slice(1),
        ]
      : baseSlice;
  if (slice.length === 0) {
    return {
      items: [],
      tempRangeLabel: null,
      headlineNote: 'Hourly timeline unavailable',
      changeCount: 0,
      minTempC: null,
      maxTempC: null,
    };
  }

  const toRoundedDisplay = (tempC: number): number =>
    Math.round(tempUnit === 'F' ? celsiusToFahrenheit(tempC) : tempC);

  const items: NextSixHourTimelineItem[] = [];
  let prevCond: WeatherConditionInfo | null = null;
  let prevRounded: number | null = null;
  let prevIsDay = slice[0].isDay;
  let firstWeatherShift: { note: string; timeLabel: string } | null = null;
  let firstAnyShift: { note: string; timeLabel: string } | null = null;
  let changeCount = 0;

  let minTempC = Infinity;
  let maxTempC = -Infinity;

  for (let i = 0; i < slice.length; i++) {
    const pt = slice[i];
    const cond = getWeatherCondition(pt.weatherCode, pt.isDay);
    const isCurrent = i === 0;
    const timeLabel = isCurrent ? 'Now' : formatLocalIsoHour(pt.time, false);
    const rounded = toRoundedDisplay(pt.temperatureC);

    if (pt.temperatureC < minTempC) minTempC = pt.temperatureC;
    if (pt.temperatureC > maxTempC) maxTempC = pt.temperatureC;

    let tempDeltaDisplay: string | null = null;
    if (prevRounded !== null) {
      const diff = rounded - prevRounded;
      if (diff > 0) tempDeltaDisplay = `+${diff}°`;
      else if (diff < 0) tempDeltaDisplay = `${diff}°`;
    }

    let isConditionChange = false;
    let changeNote: string | null = null;
    if (prevCond !== null) {
      const transition = describeConditionTransition(
        prevCond, cond, prevIsDay, pt.isDay, slice[i - 1].cloudCoverPct, pt.cloudCoverPct
      );
      isConditionChange = transition.isChange;
      changeNote = transition.note;
      if (isConditionChange) {
        changeCount++;
        if (transition.isWeatherShift && !firstWeatherShift && changeNote) {
          firstWeatherShift = { note: changeNote, timeLabel };
        }
        if (!firstAnyShift && changeNote) {
          firstAnyShift = { note: changeNote, timeLabel };
        }
      }
    }

    items.push({
      time: pt.time,
      timeLabel,
      isCurrent,
      temperatureC: pt.temperatureC,
      tempDisplay: formatTemp(pt.temperatureC, tempUnit),
      tempDeltaDisplay,
      conditionLabel: cond.shortLabel,
      fullConditionLabel: cond.label,
      iconType: cond.iconType,
      atmosphere: cond.atmosphere,
      precipitationProbability: pt.precipitationProbability,
      isConditionChange,
      changeNote,
      isDay: pt.isDay,
    });

    prevCond = cond;
    prevRounded = rounded;
    prevIsDay = pt.isDay;
  }

  const firstItem = items[0];
  const lastItem = items[items.length - 1];
  const tempRangeLabel =
    items.length >= 2 ? `${firstItem.tempDisplay} → ${lastItem.tempDisplay}` : firstItem.tempDisplay;

  let headlineNote: string;
  if (firstWeatherShift) {
    headlineNote = `${firstWeatherShift.note} at ${firstWeatherShift.timeLabel}`;
  } else if (firstAnyShift) {
    headlineNote = `${firstAnyShift.note} at ${firstAnyShift.timeLabel}`;
  } else {
    const tempTrendC = lastItem.temperatureC - firstItem.temperatureC;
    if (tempTrendC >= 3) {
      headlineNote = `Warming · steady ${firstItem.conditionLabel.toLowerCase()}`;
    } else if (tempTrendC <= -3) {
      headlineNote = `Cooling · steady ${firstItem.conditionLabel.toLowerCase()}`;
    } else {
      headlineNote = `Steady ${firstItem.conditionLabel.toLowerCase()}`;
    }
  }

  return {
    items,
    tempRangeLabel,
    headlineNote,
    changeCount,
    minTempC: Number.isFinite(minTempC) ? minTempC : null,
    maxTempC: Number.isFinite(maxTempC) ? maxTempC : null,
  };
}


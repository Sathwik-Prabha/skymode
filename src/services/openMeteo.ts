import type { AirQualityData, GeoLocation, WeatherBundle } from '../types/weather';
import { normalizeAirQuality, normalizeOpenMeteoWeather } from '../utils/weather';
import { clearClimateNormalsCache } from './climateNormals';
export { searchLocations } from './locationSearch';

const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';
const AIR_QUALITY_BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';

const CACHE_PREFIX = 'skymode_weather_cache_v1_';
const FRESH_TTL_MS = 5 * 60 * 1000; // 5 minutes fresh cache (was 10: stale 'Cached' on reselect)
const MAX_STALE_MS = 6 * 60 * 60 * 1000; // allow stale fallback up to 6 hours if offline

const memoryCache = new Map<string, WeatherBundle>();

export { DEFAULT_CITIES } from '../utils/cities';

function cacheKeyFor(location: GeoLocation): string {
  if (!location.isCurrentLocation && location.id.startsWith('coordinates_')) {
    return CACHE_PREFIX + location.id;
  }
  // Round to 2 decimals (~1km) for cache key so precise coordinates are not stored verbatim
  const lat = location.latitude.toFixed(2);
  const lon = location.longitude.toFixed(2);
  return `${CACHE_PREFIX}${lat}_${lon}`;
}

export function readCachedWeather(location: GeoLocation): WeatherBundle | null {
  const key = cacheKeyFor(location);
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.fetchedAt < MAX_STALE_MS) {
    return { ...mem, location, fromCache: true };
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherBundle;
    if (!parsed || typeof parsed.fetchedAt !== 'number' || !parsed.current) return null;
    if (Date.now() - parsed.fetchedAt > MAX_STALE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    memoryCache.set(key, parsed);
    return { ...parsed, location, fromCache: true };
  } catch {
    return null;
  }
}

function writeCachedWeather(location: GeoLocation, bundle: WeatherBundle): void {
  const key = cacheKeyFor(location);
  memoryCache.set(key, bundle);
  // Do not persist precise geolocation coordinates to localStorage
  if (location.isCurrentLocation) return;
  try {
    localStorage.setItem(key, JSON.stringify(bundle));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearWeatherCache(): void {
  memoryCache.clear();
  clearClimateNormalsCache();
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

async function fetchAirQuality(params: URLSearchParams, parent?: AbortSignal): Promise<AirQualityData> {
  try {
    const timeout = AbortSignal.timeout(4000);
    const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
    const response = await fetch(`${AIR_QUALITY_BASE}?${params}`, { signal });
    if (response.ok) return normalizeAirQuality(await response.json());
  } catch {
    // Optional source. Missing AQI must remain unavailable.
  }
  return normalizeAirQuality(null);
}

export async function fetchWeatherAndAqi(
  location: GeoLocation,
  options?: { forceRefresh?: boolean; signal?: AbortSignal; onAirQuality?: (data: AirQualityData) => void }
): Promise<WeatherBundle> {
  options?.signal?.throwIfAborted();
  const cached = readCachedWeather(location);
  if (!options?.forceRefresh && cached && Date.now() - cached.fetchedAt < FRESH_TTL_MS) {
    // Routine reuse within the freshness window is not an outage fallback.
    return { ...cached, fromCache: globalThis.navigator?.onLine === false };
  }

  const forecastParams = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    timezone: 'auto',
    forecast_days: '7',
    models: 'best_match',
    current: [
      'temperature_2m',
      'relative_humidity_2m',
      'apparent_temperature',
      'is_day',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'pressure_msl',
      'surface_pressure',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
    ].join(','),
    hourly: [
      'temperature_2m',
      'relative_humidity_2m',
      'apparent_temperature',
      'precipitation_probability',
      'precipitation',
      'weather_code',
      'pressure_msl',
      'visibility',
      'wind_speed_10m',
      'wind_direction_10m',
      'uv_index',
      'cloud_cover',
      'is_day',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'apparent_temperature_max',
      'apparent_temperature_min',
      'sunrise',
      'sunset',
      'uv_index_max',
      'precipitation_probability_max',
      'precipitation_sum',
      'wind_speed_10m_max',
    ].join(','),
  });

  const aqiParams = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    timezone: 'auto',
    forecast_days: '1',
    current: 'us_aqi,european_aqi,pm10,pm2_5,ozone,nitrogen_dioxide',
  });

  const signal = options?.signal;
  const aqi = fetchAirQuality(aqiParams, signal);
  try {
    const forecastSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
      : AbortSignal.timeout(12000);
    const forecastRes = await fetch(`${FORECAST_BASE}?${forecastParams}`, { signal: forecastSignal });
    if (!forecastRes.ok) throw new Error(`Open-Meteo forecast error (HTTP ${forecastRes.status}).`);
    const forecastJson = await forecastRes.json() as Record<string, unknown>;
    signal?.throwIfAborted();
    const bundle = normalizeOpenMeteoWeather(forecastJson, null, location, Date.now());
    const key = cacheKeyFor(location);

    if (!options?.onAirQuality) {
      bundle.airQuality = await aqi;
      signal?.throwIfAborted();
      writeCachedWeather(location, bundle);
      return bundle;
    }

    writeCachedWeather(location, bundle);
    const onAirQuality = options.onAirQuality;
    void aqi.then(data => {
      if (signal?.aborted || memoryCache.get(key) !== bundle) return;
      writeCachedWeather(location, { ...bundle, airQuality: data });
      onAirQuality(data);
    });
    return bundle;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    // Only return stale cache for THIS EXACT location (never substitute another city)
    if (cached) {
      return { ...cached, fromCache: true };
    }
    throw err instanceof Error ? err : new Error('Unable to load weather data from Open-Meteo.');
  }
}

/**
 * Resolves a human-readable city name for browser geolocation coordinates.
 * Falls back gracefully to a friendly label if reverse geocoding is unreachable.
 */
export async function resolveGeolocationLabel(
  latitude: number,
  longitude: number,
  accuracyMeters?: number
): Promise<GeoLocation> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}&localityLanguage=en`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        city?: string;
        locality?: string;
        principalSubdivision?: string;
        countryName?: string;
        countryCode?: string;
      };
      const name = data.locality || data.city || data.principalSubdivision || 'Current Location';
      return {
        id: `geo_${latitude.toFixed(2)}_${longitude.toFixed(2)}`,
        name,
        admin1: data.principalSubdivision,
        country: data.countryName || '',
        countryCode: data.countryCode,
        latitude,
        longitude,
        isCurrentLocation: true,
        locationAccuracyMeters: accuracyMeters,
      };
    }
  } catch {
    // Graceful fallback below
  }

  return {
    id: `geo_${latitude.toFixed(2)}_${longitude.toFixed(2)}`,
    name: 'Current Location',
    country: `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`,
    latitude,
    longitude,
    isCurrentLocation: true,
    locationAccuracyMeters: accuracyMeters,
  };
}

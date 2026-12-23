import type { GeoLocation, WeatherBundle } from '../types/weather';
import { normalizeOpenMeteoWeather } from '../utils/weather';
import { clearClimateNormalsCache } from './climateNormals';
import { rankAndDedupeLocations } from '../utils/geocoding';

const GEOCODING_BASE = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';
const AIR_QUALITY_BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';

const CACHE_PREFIX = 'skymode_weather_cache_v1_';
const FRESH_TTL_MS = 5 * 60 * 1000; // 5 minutes fresh cache (was 10: stale 'Cached' on reselect)
const MAX_STALE_MS = 6 * 60 * 60 * 1000; // allow stale fallback up to 6 hours if offline

const memoryCache = new Map<string, WeatherBundle>();

export const DEFAULT_CITIES: GeoLocation[] = [
  {
    id: '5128581',
    name: 'New York',
    admin1: 'New York',
    country: 'United States',
    countryCode: 'US',
    latitude: 40.71427,
    longitude: -74.00597,
    timezone: 'America/New_York',
  },
  {
    id: '1850147',
    name: 'Tokyo',
    admin1: 'Tokyo',
    country: 'Japan',
    countryCode: 'JP',
    latitude: 35.6895,
    longitude: 139.69171,
    timezone: 'Asia/Tokyo',
  },
  {
    id: '2643743',
    name: 'London',
    admin1: 'England',
    country: 'United Kingdom',
    countryCode: 'GB',
    latitude: 51.50853,
    longitude: -0.12574,
    timezone: 'Europe/London',
  },
];

function cacheKeyFor(location: GeoLocation): string {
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

export async function searchLocations(query: string, signal?: AbortSignal): Promise<GeoLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const params = new URLSearchParams({
    name: trimmed,
    count: '20',
    language: 'en',
    format: 'json',
  });

  const res = await fetch(`${GEOCODING_BASE}?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Location search failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    results?: Array<{
      id: number;
      name: string;
      admin1?: string;
      admin2?: string;
      population?: number;
      country?: string;
      country_code?: string;
      feature_code?: string;
      latitude: number;
      longitude: number;
      timezone?: string;
    }>;
  };

  if (!Array.isArray(data.results) || data.results.length === 0) {
    return [];
  }

  const mapped = data.results
    .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number' && typeof r.name === 'string')
    .map((r) => ({
      id: String(r.id),
      name: r.name,
      admin1: r.admin1,
      admin2: r.admin2,
      population: r.population,
      country: r.country || r.country_code || 'Unknown region',
      countryCode: r.country_code,
      featureCode: r.feature_code,
      latitude: r.latitude,
      longitude: r.longitude,
      timezone: r.timezone,
    }));
  return rankAndDedupeLocations(mapped, trimmed, 6);
}

export async function fetchWeatherAndAqi(
  location: GeoLocation,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<WeatherBundle> {
  const cached = readCachedWeather(location);
  if (!options?.forceRefresh && cached && Date.now() - cached.fetchedAt < FRESH_TTL_MS) {
    return cached;
  }

  const forecastParams = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    timezone: 'auto',
    forecast_days: '7',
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

  try {
    const [forecastRes, aqiRes] = await Promise.all([
      fetch(`${FORECAST_BASE}?${forecastParams.toString()}`, { signal: options?.signal }),
      fetch(`${AIR_QUALITY_BASE}?${aqiParams.toString()}`, { signal: options?.signal }).catch(() => null),
    ]);

    if (!forecastRes.ok) {
      throw new Error(`Open-Meteo forecast error (HTTP ${forecastRes.status}).`);
    }

    const forecastJson = (await forecastRes.json()) as Record<string, unknown>;
    let aqiJson: Record<string, unknown> | null = null;
    if (aqiRes && aqiRes.ok) {
      try {
        aqiJson = (await aqiRes.json()) as Record<string, unknown>;
      } catch {
        aqiJson = null;
      }
    }

    const bundle = normalizeOpenMeteoWeather(forecastJson, aqiJson, location, Date.now());
    writeCachedWeather(location, bundle);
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

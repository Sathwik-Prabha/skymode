import type { AlertFeedStatus, GeoLocation, WeatherAlert, WeatherBundle } from '../types/weather';
import { deriveOpenMeteoAdvisories, mergeAndSortAlerts, normalizeNwsAlerts } from '../utils/alerts';

const NWS_ALERTS_BASE = 'https://api.weather.gov/alerts/active';
const NWS_SUPPORTED_COUNTRIES = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP']);
const ALERT_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes for real-time alert freshness

interface CachedNwsEntry {
  fetchedAt: number;
  alerts: WeatherAlert[];
}

const nwsMemoryCache = new Map<string, CachedNwsEntry>();

export function isWithinNwsCoverage(location: GeoLocation): boolean {
  if (location.countryCode) {
    return NWS_SUPPORTED_COUNTRIES.has(location.countryCode.toUpperCase());
  }
  // Rough fallback for unlabeled browser geolocation within continental US / AK / HI
  const { latitude: lat, longitude: lon } = location;
  const inConus = lat >= 24.3 && lat <= 49.4 && lon >= -125.0 && lon <= -66.8;
  const inAlaska = lat >= 51.0 && lat <= 71.5 && lon >= -170.0 && lon <= -129.9;
  const inHawaii = lat >= 18.8 && lat <= 22.4 && lon >= -160.5 && lon <= -154.7;
  return inConus || inAlaska || inHawaii;
}

export function clearAlertCache(): void {
  nwsMemoryCache.clear();
}

export async function fetchWeatherAlerts(
  location: GeoLocation,
  bundle: WeatherBundle,
  options?: { signal?: AbortSignal; forceRefresh?: boolean }
): Promise<AlertFeedStatus> {
  const derived = deriveOpenMeteoAdvisories(bundle);
  const now = Date.now();

  if (!isWithinNwsCoverage(location)) {
    return {
      officialFeedStatus: 'unsupported-region',
      officialProvider: null,
      note:
        'Open-Meteo does not provide a native government CAP alerts endpoint. For locations outside US NOAA/NWS coverage, SKYMODE monitors live Open-Meteo forecast & air quality data for severe conditions.',
      checkedAt: now,
      alerts: mergeAndSortAlerts([], derived),
    };
  }

  const cacheKey = `${location.latitude.toFixed(2)}_${location.longitude.toFixed(2)}`;
  const cached = nwsMemoryCache.get(cacheKey);
  if (!options?.forceRefresh && cached && now - cached.fetchedAt < ALERT_CACHE_TTL_MS) {
    return {
      officialFeedStatus: 'live',
      officialProvider: 'NOAA / National Weather Service',
      note: 'Connected to live NOAA/NWS official warnings plus Open-Meteo severe-weather monitoring.',
      checkedAt: cached.fetchedAt,
      alerts: mergeAndSortAlerts(cached.alerts, derived),
    };
  }

  try {
    const point = `${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`;
    const res = await fetch(`${NWS_ALERTS_BASE}?point=${encodeURIComponent(point)}`, {
      headers: {
        Accept: 'application/geo+json',
      },
      signal: options?.signal,
    });

    if (!res.ok) {
      throw new Error(`NWS alert endpoint returned HTTP ${res.status}`);
    }

    const json = (await res.json()) as unknown;
    if (!json || typeof json !== 'object' || !('features' in json) || !Array.isArray(json.features)) {
      throw new Error('NWS alert endpoint did not return an alerts collection.');
    }
    const officialAlerts = normalizeNwsAlerts(json, now);
    nwsMemoryCache.set(cacheKey, { fetchedAt: now, alerts: officialAlerts });

    return {
      officialFeedStatus: 'live',
      officialProvider: 'NOAA / National Weather Service',
      note: 'Connected to live NOAA/NWS official warnings plus Open-Meteo severe-weather monitoring.',
      checkedAt: now,
      alerts: mergeAndSortAlerts(officialAlerts, derived),
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    return {
      officialFeedStatus: 'error',
      officialProvider: 'NOAA / National Weather Service',
      note: 'Official NOAA/NWS alert feed could not be reached right now. Live Open-Meteo forecast hazard monitoring remains active.',
      checkedAt: now,
      alerts: mergeAndSortAlerts([], derived),
    };
  }
}

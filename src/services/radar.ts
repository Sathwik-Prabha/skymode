import type { GeoLocation, RadarTimeline } from '../types/weather';
import {
  buildRadarGridSpec,
  normalizeOpenMeteoRadarGrid,
  type OpenMeteoPointHourlyPayload,
} from '../utils/radar';

const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';
const RADAR_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const radarCache = new Map<string, RadarTimeline>();

function radarCacheKey(lat: number, lon: number, timezone: string): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}:${timezone}`;
}

export function clearRadarCache(): void {
  radarCache.clear();
}

/**
 * Fetches a real 3x3 (9-point) regional precipitation forecast grid around the selected city
 * using Open-Meteo's native multi-coordinate batch query (single HTTP request).
 */
export async function fetchRadarTimeline(
  location: GeoLocation,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<RadarTimeline> {
  const timezone = location.timezone || 'UTC';
  const key = radarCacheKey(location.latitude, location.longitude, timezone);
  const cached = radarCache.get(key);
  if (!options?.forceRefresh && cached && Date.now() - cached.fetchedAt < RADAR_CACHE_TTL_MS) {
    return cached;
  }

  const gridSpec = buildRadarGridSpec(location.latitude, location.longitude, 0.65);
  const latList = gridSpec.coords.map((c) => c.latitude).join(',');
  const lonList = gridSpec.coords.map((c) => c.longitude).join(',');

  const params = new URLSearchParams({
    latitude: latList,
    longitude: lonList,
    hourly: 'precipitation,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m',
    forecast_hours: '8',
    timezone,
  });

  const res = await fetch(`${FORECAST_BASE}?${params.toString()}`, {
    signal: options?.signal,
  });

  if (!res.ok) {
    throw new Error(`Open-Meteo precipitation forecast grid returned ${res.status}`);
  }

  const raw = (await res.json()) as OpenMeteoPointHourlyPayload | OpenMeteoPointHourlyPayload[];
  const timeline = normalizeOpenMeteoRadarGrid(raw, gridSpec, 7, Date.now());
  radarCache.set(key, timeline);
  return timeline;
}

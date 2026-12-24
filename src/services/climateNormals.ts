import type { ClimateNormalBaseline, GeoLocation } from '../types/weather';
import { computeClimateNormalsFromArchive, extractMonthDay } from '../utils/climate';

const ARCHIVE_BASE = 'https://archive-api.open-meteo.com/v1/archive';
const NORMAL_START_DATE = '1991-01-01';
const NORMAL_END_DATE = '2020-12-31';

const CACHE_PREFIX = 'skymode_climate_normals_v3_';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours — historical climate normals are stable for the calendar day

const memoryCache = new Map<string, ClimateNormalBaseline>();

function cacheKeyFor(location: GeoLocation, monthDayKey: string): string {
  const lat = location.latitude.toFixed(2);
  const lon = location.longitude.toFixed(2);
  return `${CACHE_PREFIX}${lat}_${lon}_${monthDayKey}`;
}

export function readCachedClimateNormals(
  location: GeoLocation,
  targetIsoDate: string
): ClimateNormalBaseline | null {
  const { key: mmdd } = extractMonthDay(targetIsoDate);
  const key = cacheKeyFor(location, mmdd);
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.fetchedAt < CACHE_TTL_MS) {
    return mem;
  }

  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClimateNormalBaseline;
    if (
      !parsed ||
      typeof parsed.fetchedAt !== 'number' ||
      typeof parsed.normalMeanC !== 'number' ||
      (parsed.normalDailyPrecipMm !== null && !Number.isFinite(parsed.normalDailyPrecipMm))
    ) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt > CACHE_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedClimateNormals(
  location: GeoLocation,
  baseline: ClimateNormalBaseline
): void {
  const key = cacheKeyFor(location, baseline.centerMonthDay);
  memoryCache.set(key, baseline);
  // Respect privacy invariant: do not persist browser geolocation coordinates to localStorage
  if (location.isCurrentLocation) return;
  try {
    localStorage.setItem(key, JSON.stringify(baseline));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearClimateNormalsCache(): void {
  memoryCache.clear();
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

/**
 * Fetches 30-year (1991–2020) ERA5 historical daily observations from Open-Meteo Archive
 * and derives compact seasonal climate normals (±7-day calendar window) for the selected region.
 */
export async function fetchClimateNormals(
  location: GeoLocation,
  targetIsoDate: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<ClimateNormalBaseline> {
  if (!options?.forceRefresh) {
    const cached = readCachedClimateNormals(location, targetIsoDate);
    if (cached) return cached;
  }

  const params = new URLSearchParams({
    latitude: location.latitude.toFixed(4),
    longitude: location.longitude.toFixed(4),
    start_date: NORMAL_START_DATE,
    end_date: NORMAL_END_DATE,
    models: 'era5',
    daily: 'temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: 'auto',
  });

  const res = await fetch(`${ARCHIVE_BASE}?${params.toString()}`, {
    signal: options?.signal,
  });

  if (res.status === 429) {
    throw new Error('Climate normals temporarily unavailable. The archive is rate limited. Try again later.');
  }
  if (!res.ok) {
    throw new Error(`Historical climate archive error (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as Record<string, unknown>;
  const baseline = computeClimateNormalsFromArchive(json, targetIsoDate, 7, Date.now());
  writeCachedClimateNormals(location, baseline);
  return baseline;
}

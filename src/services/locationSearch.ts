import type { GeoLocation } from '../types/weather';
import { mumbai, popularCities } from '../utils/cities';
import { distinct, normalizePlaceName, normalizeQuery, photonLocations, providerLocations, rankAndDedupeLocations, searchable } from '../utils/geocoding';

const primary = 'https://geocoding-api.open-meteo.com/v1/search';
const fallback = 'https://nominatim.openstreetmap.org/search';
const ttl = 10 * 60 * 1000;
export const searchError = 'Search is temporarily unavailable — please try again';

type Entry = { results: GeoLocation[]; complete: boolean; expires: number };
const cache = new Map<string, Entry>();
let nextFallback = 0;

function cached(query: string): Entry | undefined {
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit;
  cache.delete(key);
}

function remember(query: string, results: GeoLocation[], complete: boolean) {
  const key = query.toLowerCase();
  cache.delete(key);
  if (cache.size >= 50) cache.delete(cache.keys().next().value!);
  cache.set(key, { results, complete, expires: Date.now() + ttl });
}

async function request(url: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  // Settle even if an intermediary ignores cancellation while reading the body.
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
  });
  const timer = setTimeout(cancel, 5000);
  try {
    const response = await Promise.race([fetch(url, { signal: controller.signal }), aborted]);
    if (!response.ok) throw new Error(searchError);
    return await Promise.race([response.json(), aborted]);
  } catch {
    signal?.throwIfAborted();
    throw new Error(searchError);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

function decode(data: unknown, query: string, osm: boolean): GeoLocation[] {
  let rows = data;
  if (!osm) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || ('error' in data && data.error)) {
      throw new Error(searchError);
    }
    // Open-Meteo omits results on a successful empty search.
    rows = 'results' in data ? data.results : [];
  }
  if (!Array.isArray(rows)) throw new Error(searchError);
  const places = providerLocations(rows, query, osm);
  if (!places) throw new Error(searchError);
  return places;
}

async function openMeteo(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ name: query, language: 'en', format: 'json', count: '10' });
  return decode(await request(primary + '?' + params, signal), query, false);
}

function needsPhoton(query: string, results: GeoLocation[]) {
  const name = normalizePlaceName(query.split(',')[0]);
  return Array.from(query).length >= 3 && !results.some(loc =>
    (loc.population ?? 0) >= 10_000 || loc.featureCode === 'PPLC' || loc.featureCode === 'PPLA' ||
    normalizePlaceName(loc.name) === name
  );
}

async function automaticSearch(query: string, signal?: AbortSignal) {
  let failed = false;
  function unavailable(): GeoLocation[] {
    signal?.throwIfAborted();
    failed = true;
    return [];
  }

  const key = query.toLowerCase();
  const primaryResults = await openMeteo(query, signal).catch(unavailable);
  signal?.throwIfAborted();
  // Some historic names only match unrelated small places. Keep those
  // alternatives, but offer the familiar city first.
  const familiar = key === 'bombay' ? [mumbai] : [];
  if (!primaryResults.length && key === '서울') {
    return openMeteo('Seoul', signal);
  }
  if (!needsPhoton(query, primaryResults)) {
    if (failed) throw new Error(searchError);
    return familiar.length ? distinct([...familiar, ...primaryResults]).slice(0, 6) : primaryResults;
  }

  const url = 'https://photon.komoot.io/api/?q=' + encodeURIComponent(query) + '&limit=8&lang=en';
  const photon = request(url, signal).then(data => {
    const places = photonLocations(data, query);
    if (!places) throw new Error(searchError);
    return places;
  }).catch(unavailable);

  // Photon indexes the mandal but not its town center under this spelling.
  const alternate = /^(naidupeta|nayudupeta)(, andhra pradesh)?(, india)?$/.test(key)
    ? openMeteo('Nayudupet', signal).then(rows => rows
        .filter(loc => loc.countryCode === 'IN' && loc.admin1 === 'Andhra Pradesh' &&
          normalizePlaceName(loc.name) === 'nayudupet')
        .map(loc => ({ ...loc, name: 'Naidupeta' }))).catch(unavailable)
    : [];
  const [osm, aliases] = await Promise.all([photon, alternate]);
  const results = distinct([...familiar, ...aliases, ...osm, ...primaryResults]).slice(0, 6);
  if (failed && !results.length) throw new Error(searchError);
  return results;
}

// Public Nominatim permits user-submitted searches only, never autocomplete.
export async function searchLocations(raw: string, signal?: AbortSignal, submitted = false): Promise<GeoLocation[]> {
  const query = normalizeQuery(raw);
  if (!searchable(query)) return [];
  signal?.throwIfAborted();
  const hit = cached(query);
  if (hit && (hit.complete || !submitted)) return hit.results;
  if (!hit) {
    try {
      const results = await automaticSearch(query, signal);
      signal?.throwIfAborted();
      remember(query, results, results.length > 0);
      if (results.length || !submitted) return results;
    } catch (error) {
      signal?.throwIfAborted();
      if (!submitted) throw error;
    }
  }

  if (Date.now() < nextFallback) throw new Error(searchError);
  nextFallback = Date.now() + 1000;
  const url = fallback + '?format=json&addressdetails=1&accept-language=en&limit=8&q=' + encodeURIComponent(query);
  const data = await request(url, signal);
  signal?.throwIfAborted();
  const results = decode(data, query, true);
  remember(query, results, true);
  return results;
}

export function idleSuggestions(query: string, recent: GeoLocation[], dashboard: boolean) {
  const popular = dashboard && !normalizeQuery(query) ? popularCities : [];
  const items = distinct([...popular, ...rankAndDedupeLocations(recent, '')]);
  return { items, popularCount: popular.length };
}

export type SearchState = {
  status: 'idle' | 'loading' | 'submit' | 'ready' | 'error';
  results: GeoLocation[];
};

// Each input owns a sequence. Cancellation also invalidates providers that ignore AbortSignal.
export function createSearchController(update: (state: SearchState) => void, lookup = searchLocations) {
  let requestId = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  let submitting = '';

  function cancel() {
    requestId++;
    clearTimeout(timer);
    active?.abort();
    active = undefined;
    submitting = '';
  }

  function start(raw: string, submitted = false) {
    const query = normalizeQuery(raw);
    if (submitted && query && submitting === query) return;
    cancel();
    const id = requestId;
    if (!searchable(query)) return update({ status: 'idle', results: [] });
    const hit = cached(query);
    if (hit && (hit.complete || !submitted)) {
      return update({ status: hit.complete ? 'ready' : 'submit', results: hit.results });
    }
    update({ status: 'loading', results: [] });
    async function run() {
      const controller = new AbortController();
      active = controller;
      if (submitted) submitting = query;
      try {
        const results = await lookup(query, controller.signal, submitted);
        if (id === requestId) update({ status: results.length || submitted ? 'ready' : 'submit', results });
      } catch {
        if (id === requestId) update({ status: 'error', results: [] });
      } finally {
        if (id === requestId) submitting = '';
      }
    }
    if (submitted) void run();
    else timer = setTimeout(run, 350);
  }
  return { start, cancel };
}

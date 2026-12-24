import type { GeoLocation } from '../types/weather';
import { normalizeQuery, parseLocation, rankAndDedupeLocations, searchable } from '../utils/geocoding';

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
  const places = rows.map(row => parseLocation(row, osm)).filter(loc => loc !== null);
  if (rows.length && !places.length) throw new Error(searchError);
  const settlements = osm ? places.filter(p => p.featureCode === 'PPL') : [];
  return rankAndDedupeLocations(settlements.length ? settlements : places, query);
}

// Public Nominatim permits user-submitted searches only, never autocomplete.
export async function searchLocations(raw: string, signal?: AbortSignal, submitted = true): Promise<GeoLocation[]> {
  const query = normalizeQuery(raw);
  if (!searchable(query)) return [];
  signal?.throwIfAborted();
  const hit = cached(query);
  if (hit && (hit.complete || !submitted)) return hit.results;
  if (!hit) {
    const params = new URLSearchParams({ name: query, language: 'en', format: 'json', count: '8' });
    const data = await request(primary + '?' + params, signal);
    signal?.throwIfAborted();
    const results = decode(data, query, false);
    remember(query, results, results.length > 0);
    if (results.length || !submitted) return results;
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

import type { GeoLocation } from '../types/weather';
import { popularCities } from '../utils/cities';
import { distinct, normalizeQuery, parseCoordinates, searchable, searchPlaceProviders } from '../utils/geocoding';

const ttl = 5 * 60 * 1000;
export const searchError = 'Search is temporarily unavailable — please try again';

type Entry = { results: GeoLocation[]; expires: number };
const cache = new Map<string, Entry>();

function cached(query: string): Entry | undefined {
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit;
  cache.delete(key);
}

function remember(query: string, results: GeoLocation[]) {
  const key = query.toLowerCase();
  cache.delete(key);
  if (cache.size >= 50) cache.delete(cache.keys().next().value!);
  cache.set(key, { results, expires: Date.now() + ttl });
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

export async function searchLocations(raw: string, signal?: AbortSignal): Promise<GeoLocation[]> {
  const point = parseCoordinates(raw);
  if (point) return [point];
  const query = normalizeQuery(raw);
  if (!searchable(query)) return [];
  signal?.throwIfAborted();
  const hit = cached(query);
  if (hit) return hit.results;
  const results = await searchPlaceProviders(query, url => request(url, signal));
  signal?.throwIfAborted();
  remember(query, results);
  return results;
}

export function idleSuggestions(query: string, recent: GeoLocation[], dashboard: boolean) {
  const popular = dashboard && !normalizeQuery(query) ? popularCities : [];
  const items = [...popular, ...distinct(recent).filter(loc => !popular.some(city => distinct([city, loc]).length === 1)).slice(0, 6)];
  return { items, popularCount: popular.length };
}

export type SearchState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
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
    const point = parseCoordinates(raw);
    const query = normalizeQuery(raw);
    if (submitted && query && submitting === query) return;
    cancel();
    const id = requestId;
    if (point) return update({ status: 'ready', results: [point] });
    if (!searchable(query)) return update({ status: 'idle', results: [] });
    const hit = cached(query);
    if (hit) return update({ status: 'ready', results: hit.results });
    update({ status: 'loading', results: [] });
    async function run() {
      const controller = new AbortController();
      active = controller;
      if (submitted) submitting = query;
      try {
        const results = await lookup(query, controller.signal);
        if (id === requestId) update({ status: 'ready', results });
      } catch {
        if (id === requestId) update({ status: 'error', results: [] });
      } finally {
        if (id === requestId) submitting = '';
      }
    }
    if (submitted) void run();
    else timer = setTimeout(run, 275);
  }
  return { start, cancel };
}

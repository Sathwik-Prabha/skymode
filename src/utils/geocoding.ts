import type { GeoLocation } from '../types/weather';

/** Strip diacritics/case so "Nayudupet" matches "Nāyudupet". */
export function normalizePlaceName(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function distKm(a: GeoLocation, b: GeoLocation): number {
  const dLat = (a.latitude - b.latitude) * 111;
  const dLon = (a.longitude - b.longitude) * 111 * Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

const FEATURE_BOOST: Record<string, number> = {
  PPLC: 60, PPLA: 45, PPLA2: 30, PPLA3: 18, PPLA4: 10, PPL: 8, PPLX: -15, PPLL: -5,
};

export function scoreLocation(loc: GeoLocation, query: string): number {
  const q = normalizePlaceName(query);
  const name = normalizePlaceName(loc.name);
  let score = 0;
  if (name === q) score += 100;
  else if (name.startsWith(q)) score += 55;
  else if (name.includes(q)) score += 20;
  // Population: log scale so a real city beats same-named villages
  const pop = loc.population ?? 0;
  if (pop > 0) score += Math.min(70, Math.log10(pop) * 12);
  score += FEATURE_BOOST[loc.featureCode ?? ''] ?? 0;
  return score;
}

/**
 * Rank by exact-match + population + feature importance, then dedupe:
 * same normalized name+country within 30km (or same name+admin1+country
 * within 60km) collapses to the highest-scored entry. Limit results.
 */
export function rankAndDedupeLocations(
  results: GeoLocation[],
  query: string,
  limit = 6,
): GeoLocation[] {
  const ranked = [...results].sort((a, b) => scoreLocation(b, query) - scoreLocation(a, query));
  const kept: GeoLocation[] = [];
  for (const loc of ranked) {
    const dup = kept.some((k) => {
      if (normalizePlaceName(k.name) !== normalizePlaceName(loc.name)) return false;
      if ((k.countryCode ?? k.country) !== (loc.countryCode ?? loc.country)) return false;
      const d = distKm(k, loc);
      if (d <= 30) return true;
      if (k.admin1 && loc.admin1 && normalizePlaceName(k.admin1) === normalizePlaceName(loc.admin1) && d <= 60) return true;
      return false;
    });
    if (!dup) kept.push(loc);
    if (kept.length >= limit) break;
  }
  return kept;
}

import type { GeoLocation } from '../types/weather';

function cleanText(text: string): string {
  return text.normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/ +/g, ' ').trim();
}

export function normalizeQuery(text: string): string {
  const query = cleanText(text).split(/[,，،]/u).map(part => part.trim()).filter(Boolean).join(', ');
  return Array.from(query).slice(0, 100).join('').replace(/[, ]+$/, '');
}

export function searchable(query: string): boolean {
  return /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(query);
}

export function normalizePlaceName(text: string): string {
  return cleanText(text).toLowerCase().normalize('NFD')
    .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, '$1').normalize('NFC');
}

// Reject broken encodings rather than guessing a spelling or stripping native scripts.
function label(value: unknown): string {
  if (typeof value !== 'string' || value.length > 256) return '';
  const text = cleanText(value);
  if (/[ÃÂ][\u0080-\u00BF]|(?:[àá][\u0080-\u00BF\u2000-\u206F]){2}/u.test(value)) return '';
  if (!/\p{L}/u.test(text) || /[\uFFFD<>]|[ÃÂ][\u0080-\u00BF]|â€|ðŸ|ï»¿/u.test(text)) return '';
  const parts: string[] = [];
  for (const part of text.split(/\s*,\s*/)) {
    if (!/\p{L}/u.test(part) || /^ward\s*(?:no\.?\s*)?\d+$/i.test(part)) continue;
    if (!parts.some(p => normalizePlaceName(p) === normalizePlaceName(part))) parts.push(part);
  }
  return parts.join(', ');
}

export function locationSubtitle(loc: GeoLocation): string {
  const seen = new Set(loc.name.split(',').map(normalizePlaceName));
  return [loc.admin1, loc.country].flatMap(value => label(value).split(',')).filter(part => {
    const key = normalizePlaceName(part);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(part => part.trim()).join(', ');
}

export function locationKey(loc: Pick<GeoLocation, 'latitude' | 'longitude' | 'name'>): string {
  return [loc.latitude.toFixed(3), loc.longitude.toFixed(3), normalizePlaceName(loc.name)].join('_');
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function coordinate(value: unknown, max: number, allowString: boolean): number | null {
  const n = allowString && typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)
    ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max ? n : null;
}

export function parseLocation(value: unknown, osm = false): GeoLocation | null {
  if (!record(value)) return null;
  const address = osm && record(value.address) ? value.address : {};
  const latitude = coordinate(osm ? value.lat : value.latitude, 90, osm);
  const longitude = coordinate(osm ? value.lon : value.longitude, 180, osm);
  const settlement = [address.city, address.town, address.village, address.municipality, address.suburb]
    .map(label).find(Boolean);
  const preferred = value.class === 'place' || value.class === 'boundary';
  const name = osm ? settlement || (preferred ? label(value.name) : '') : label(value.name);
  if (!name || latitude === null || longitude === null) return null;

  const admin1 = osm ? [address.state, address.region, address.province, address.county]
    .map(label).find(Boolean) : label(value.admin1);
  const code = label(osm ? address.country_code : value.country_code);
  const countryCode = /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : undefined;
  const country = label(osm ? address.country : value.country) || countryCode || '';
  const id = osm ? value.osm_id : value.id;
  const fallback = locationKey({ latitude, longitude, name });
  const osmType = typeof value.osm_type === 'string' && ['node', 'way', 'relation'].includes(value.osm_type)
    ? value.osm_type : 'place';
  const numericId = typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : undefined;
  const population = typeof value.population === 'number' && Number.isFinite(value.population)
    && value.population >= 0 ? value.population : undefined;
  return {
    id: osm ? ['osm', osmType, numericId || fallback].join('_') : numericId || 'geo_' + fallback,
    name, latitude, longitude, admin1: admin1 || undefined, country, countryCode, population,
    timezone: typeof value.timezone === 'string' ? value.timezone : undefined,
    featureCode: osm ? (preferred ? 'PPL' : undefined) : label(value.feature_code) || undefined,
  };
}

const FEATURE_BOOST = new Map(Object.entries({
  PPLC: 60, PPLA: 45, PPLA2: 30, PPLA3: 18, PPLA4: 10, PPL: 8, PPLX: -15, PPLL: -5,
}));

export function scoreLocation(loc: GeoLocation, query: string): number {
  const q = normalizePlaceName(query.split(',')[0]);
  const name = normalizePlaceName(loc.name);
  let score = name === q ? 100 : name.startsWith(q) ? 55 : name.includes(q) ? 20 : 0;
  score += Math.min(70, Math.log10(Math.max(1, loc.population ?? 0)) * 12);
  return score + (FEATURE_BOOST.get(loc.featureCode ?? '') ?? 0);
}

function samePlace(a: GeoLocation, b: GeoLocation): boolean {
  const delta = Math.abs(a.longitude - b.longitude);
  if (Math.abs(a.latitude - b.latitude) <= 0.15 && Math.min(delta, 360 - delta) <= 0.15) return true;
  return (['name', 'admin1', 'country'] as const).every(key =>
    normalizePlaceName(a[key] || '') === normalizePlaceName(b[key] || ''));
}

export function rankAndDedupeLocations(results: GeoLocation[], query: string, limit = 6): GeoLocation[] {
  const clean = results.flatMap(loc => {
    const name = label(loc.name);
    if (!name || coordinate(loc.latitude, 90, false) === null || coordinate(loc.longitude, 180, false) === null) return [];
    return [{ ...loc, name, admin1: label(loc.admin1) || undefined, country: label(loc.country) }];
  });
  const byQuality = [...clean].sort((a, b) =>
    (b.population || 0) - (a.population || 0) ||
    Number(!!locationSubtitle(b)) - Number(!!locationSubtitle(a)) ||
    scoreLocation(b, query) - scoreLocation(a, query));
  const kept: GeoLocation[] = [];
  for (const loc of byQuality) {
    if (!kept.some(other => samePlace(other, loc))) kept.push(loc);
  }
  // Recents keep their original order after duplicate removal.
  const ordered = clean.filter(loc => kept.includes(loc));
  if (query) ordered.sort((a, b) => scoreLocation(b, query) - scoreLocation(a, query));
  return ordered.slice(0, Math.min(6, limit));
}

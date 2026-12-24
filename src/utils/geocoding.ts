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

const settlements = new Set([
  'PPL', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4', 'PPLC', 'PPLG', 'PPLL', 'PPLR', 'PPLS', 'PPLX',
]);
const administrative = new Set(['PCLI', 'ADM1', 'ADM2']);
const placeTypes = new Set(['city', 'town', 'village', 'hamlet', 'municipality', 'suburb', 'quarter', 'island']);
const adminSuffix = /\s+(?:mandal|tehsil|taluk|subdistrict|municipality|district)$/iu;

function featureKind(row: Record<string, unknown>, osm: boolean) {
  if (osm) {
    if (typeof row.class !== 'string' || typeof row.type !== 'string') return 'invalid';
    if (row.class === 'place' && placeTypes.has(row.type)) return 'settlement';
    if (row.class === 'boundary' && row.type === 'administrative') return 'admin';
  } else {
    if (typeof row.feature_code !== 'string') return 'invalid';
    if (settlements.has(row.feature_code)) return 'settlement';
    if (administrative.has(row.feature_code)) return 'admin';
  }
  return 'excluded';
}

export function parseLocation(value: unknown, osm = false): GeoLocation | null {
  if (!record(value)) return null;
  const kind = featureKind(value, osm);
  if (kind === 'excluded' || kind === 'invalid') return null;
  return parseCandidate(value, osm, kind);
}

function parseCandidate(
  value: Record<string, unknown>, osm: boolean, kind: 'settlement' | 'admin',
): GeoLocation | null {
  const address = osm && record(value.address) ? value.address : {};
  const latitude = coordinate(osm ? value.lat : value.latitude, 90, osm);
  const longitude = coordinate(osm ? value.lon : value.longitude, 180, osm);
  const settlement = [address.city, address.town, address.village, address.municipality, address.suburb]
    .map(label).find(Boolean);
  const rawName = label(value.name);
  // Prefer the named boundary over a parent municipality when cleaning a district.
  const name = osm && kind === 'admin'
    ? (adminSuffix.test(rawName) ? rawName : settlement || rawName).replace(adminSuffix, '')
    : settlement || rawName;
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
    featureCode: osm ? (kind === 'settlement' ? 'PPL' : undefined) : label(value.feature_code),
  };
}

// An English name can be a better match than a literal prefix in another
// language. Keep provider order for ties and compare spelling only within a
// population band. Missing population alone provides no spelling evidence.
export function scoreLocation(loc: GeoLocation, query: string): number {
  const feature = loc.featureCode;
  const boost = feature === 'PPLC' ? 6 : feature === 'PPLA' ? 4 : feature === 'PPL' ? 1 : 0;
  if (!loc.population) return boost;
  const band = Math.floor(Math.log2(loc.population + 1));
  const q = normalizePlaceName(query.split(',')[0]);
  const name = normalizePlaceName(loc.name);
  const tie = name === q ? 2 : name.startsWith(q) ? 1 : 0;
  return band * 3 + boost + tie;
}

function samePlace(a: GeoLocation, b: GeoLocation): boolean {
  const delta = Math.abs(a.longitude - b.longitude);
  if (Math.abs(a.latitude - b.latitude) <= 0.15 && Math.min(delta, 360 - delta) <= 0.15) return true;
  return (['name', 'admin1', 'country'] as const).every(key =>
    normalizePlaceName(a[key] || '') === normalizePlaceName(b[key] || ''));
}

export function distinct(ordered: GeoLocation[]): GeoLocation[] {
  const kept: GeoLocation[] = [];
  for (const loc of ordered) {
    if (!kept.some(other => samePlace(other, loc))) kept.push(loc);
  }
  return kept;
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
  const kept = distinct(byQuality);
  // Recents keep their original order after duplicate removal.
  const ordered = clean.filter(loc => kept.includes(loc));
  if (query) ordered.sort((a, b) => scoreLocation(b, query) - scoreLocation(a, query));
  return ordered.slice(0, Math.min(6, limit));
}

// A valid response containing only POIs is an empty search. A malformed
// response is a provider failure, so callers can offer a retry instead.
export function providerLocations(rows: unknown[], query: string, osm: boolean): GeoLocation[] | null {
  const candidates = [];
  let malformed = false;
  for (const row of rows) {
    if (!record(row)) {
      malformed = true;
      continue;
    }
    const kind = featureKind(row, osm);
    if (kind === 'excluded') continue;
    const location = kind === 'invalid' ? null : parseCandidate(row, osm, kind);
    if (!location) {
      malformed = true;
      continue;
    }
    const importance = typeof row.importance === 'number' && Number.isFinite(row.importance)
      ? row.importance : 0;
    candidates.push({ location, importance, settlement: kind === 'settlement' });
  }
  if (!candidates.length && malformed) return null;
  if (osm) {
    // Deduplicate after ordering so a boundary never displaces a nearby town.
    candidates.sort((a, b) => Number(b.settlement) - Number(a.settlement) || b.importance - a.importance);
    return distinct(candidates.map(c => c.location)).slice(0, 6);
  }
  const populated = candidates.filter(c => c.settlement);
  const selected = populated.length ? populated : candidates;
  return rankAndDedupeLocations(selected.map(c => c.location), query);
}

// Adapt only settlement metadata. Photon GeoJSON uses longitude first and
// its parent city is not necessarily the name of the matched feature.
export function photonLocations(data: unknown, query: string): GeoLocation[] | null {
  if (!record(data) || !Array.isArray(data.features)) return null;
  const rows = data.features.map((feature: unknown) => {
    if (!record(feature) || !record(feature.properties) || !record(feature.geometry)) return null;
    const { type, coordinates } = feature.geometry;
    if (type !== 'Point' || !Array.isArray(coordinates) ||
        typeof coordinates[0] !== 'number' || typeof coordinates[1] !== 'number') return null;
    const p = feature.properties;
    const osmType = p.osm_type === 'N' ? 'node' : p.osm_type === 'W' ? 'way' : p.osm_type === 'R' ? 'relation' : p.osm_type;
    return {
      class: p.osm_key, type: p.osm_value, name: p.name, osm_type: osmType, osm_id: p.osm_id,
      lon: coordinates[0], lat: coordinates[1], importance: p.importance,
      address: { state: p.state, region: p.region, county: p.county, country: p.country, country_code: p.countrycode },
    };
  });
  return providerLocations(rows, query, true);
}

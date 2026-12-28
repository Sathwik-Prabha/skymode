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
    .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, '$1').normalize('NFC')
    .replace(/[øłđðæœß]/g, ch => ({ ø: 'o', ł: 'l', đ: 'd', ð: 'd', æ: 'ae', œ: 'oe', ß: 'ss' })[ch]!)
    .replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();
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
  const district = normalizePlaceName(loc.admin2 ?? '');
  const name = normalizePlaceName(loc.name);
  const ownDistrict = district.startsWith(name + ' ') && adminSuffix.test(loc.admin2 ?? '');
  return [ownDistrict ? undefined : loc.admin2, loc.admin1, loc.country].flatMap(value => label(value).split(',')).filter(part => {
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
const administrative = new Set(['PCLI', 'ADM1', 'ADM2', 'ADM3', 'ADM4']);
const landmarks = new Set(['ISL', 'ISLET', 'MT', 'MTS', 'PK', 'HLL', 'HLLS', 'PRK', 'MNMT', 'HST', 'CSTL', 'ATOL']);
const adminSuffix = /\s+(?:mandal|tehsil|taluk|subdistrict|municipality|district)$/iu;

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
    admin2: (osm ? [address.county, address.parent_city].map(label).find(x =>
      !!x && !normalizePlaceName(x).startsWith(normalizePlaceName(name) + ' ')) : label(value.admin2)) || undefined,
    elevation: typeof value.elevation === 'number' && Number.isFinite(value.elevation) ? value.elevation : undefined,
    osmAttribution: osm || undefined,
    placeRank: typeof value.placeRank === 'number' ? value.placeRank : placeHierarchy(label(value.feature_code)),
    timezone: typeof value.timezone === 'string' ? value.timezone : undefined,
    featureCode: osm ? (kind === 'settlement' ? 'PPL' : undefined) : label(value.feature_code),
  };
}


const osmHierarchy: Record<string, number> = {
  city: 5, town: 4, municipality: 3, village: 3, hamlet: 2, suburb: 2, quarter: 2,
  locality: 1, neighbourhood: 1, island: 1,
};

function placeHierarchy(code: string): number {
  if (/^PPL[ACG]$/.test(code)) return 5;
  if (/^PPLA[2-4]$/.test(code)) return 4;
  return settlements.has(code) ? 3 : 0;
}

type Point = Pick<GeoLocation, 'latitude' | 'longitude'>;

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const value = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) *
    Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, value)));
}

function mergePlace(a: GeoLocation, b: GeoLocation): GeoLocation {
  const aOsm = a.id.startsWith('osm_');
  const bOsm = b.id.startsWith('osm_');
  const aPop = a.population ?? 0;
  const bPop = b.population ?? 0;
  const preferB = bPop > aPop ||
    (bPop === aPop && ((b.placeRank ?? 0) > (a.placeRank ?? 0) ||
      ((b.placeRank ?? 0) === (a.placeRank ?? 0) && aOsm && !bOsm)));
  const [base, other] = preferB ? [b, a] : [a, b];
  const osm = aOsm !== bOsm ? (aOsm ? a : b) : null;
  return {
    ...base,
    admin1: osm?.admin1 || base.admin1 || other.admin1,
    admin2: osm?.admin2 || base.admin2 || other.admin2,
    country: base.country || other.country,
    countryCode: base.countryCode || other.countryCode,
    population: base.population ?? other.population,
    elevation: base.elevation ?? other.elevation,
    timezone: base.timezone ?? other.timezone,
    osmAttribution: base.osmAttribution || other.osmAttribution,
  };
}

export function distinct(ordered: GeoLocation[]): GeoLocation[] {
  const kept: GeoLocation[] = [];
  for (const loc of ordered) {
    const key = normalizePlaceName(loc.name);
    const id = kept.findIndex(other => key === normalizePlaceName(other.name) && distanceKm(other, loc) <= 12);
    if (id < 0) kept.push(loc);
    else kept[id] = mergePlace(kept[id], loc);
  }
  return kept;
}

function queryParts(query: string) {
  return query.split(',').map(normalizePlaceName).filter(Boolean);
}

export function matchTier(loc: GeoLocation, query: string): number {
  const [name] = queryParts(query);
  const actual = normalizePlaceName(loc.name);
  if (actual === name) return 0;
  if (name && actual.startsWith(name)) return 1;
  return 2;
}

export function matchesQualifier(loc: GeoLocation, query: string): boolean {
  const [, ...qualifiers] = queryParts(query);
  const region = [loc.admin2, loc.admin1, loc.country, loc.countryCode].filter(Boolean).join(' ');
  const context = ' ' + normalizePlaceName(region) + ' ';
  return qualifiers.every(qualifier => context.includes(' ' + qualifier + ' '));
}

export function rankAndDedupeLocations(results: GeoLocation[], query: string, limit = 12): GeoLocation[] {
  const [name, ...qualifiers] = queryParts(query);
  const clean = results.flatMap(loc => {
    const cleaned = label(loc.name);
    if (!cleaned || coordinate(loc.latitude, 90, false) === null || coordinate(loc.longitude, 180, false) === null) return [];
    return [{ ...loc, name: cleaned }];
  });
  const merged = distinct(clean);
  if (!name) return merged.slice(0, limit);
  merged.sort((a, b) =>
    (qualifiers.length ? Number(matchesQualifier(b, query)) - Number(matchesQualifier(a, query)) : 0) ||
    matchTier(a, query) - matchTier(b, query) ||
    (b.population ?? 0) - (a.population ?? 0) ||
    (b.placeRank ?? placeHierarchy(b.featureCode ?? '')) - (a.placeRank ?? placeHierarchy(a.featureCode ?? '')));
  const top = merged.slice(0, limit);
  // Keep one high-quality alternate when exact/prefix hits fill the dropdown.
  if (top.length === limit && !top.some(loc => matchTier(loc, query) === 2)) {
    const alternate = merged.find(loc => matchTier(loc, query) === 2 && (loc.population ?? 0) >= 10_000 &&
      (!qualifiers.length || matchesQualifier(loc, query)));
    if (alternate) top[top.length - 1] = alternate;
  }
  return top;
}

export function parseCoordinates(raw: string): GeoLocation | null {
  const pair = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:,\s*|\s+)[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  const input = raw.trim();
  if (!pair.test(input)) return null;
  const [latitude, longitude] = input.split(/[,\s]+/).map(Number);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { id: 'coordinates_' + latitude + '_' + longitude, name: latitude + ', ' + longitude, latitude, longitude, country: '' };
}

export function openMeteoLocations(data: unknown): GeoLocation[] {
  if (!record(data) || data.error || (data.results !== undefined && !Array.isArray(data.results))) {
    throw new Error('Invalid Open-Meteo geocoding response');
  }
  return ((data.results ?? []) as unknown[]).flatMap(row => {
    if (!record(row) || typeof row.feature_code !== 'string') return [];
    const code = row.feature_code;
    if (![settlements, administrative, landmarks].some(set => set.has(code))) return [];
    return parseCandidate(row, false, settlements.has(code) ? 'settlement' : 'admin') ?? [];
  });
}

export function photonLocations(data: unknown): GeoLocation[] {
  if (!record(data) || !Array.isArray(data.features)) throw new Error('Invalid Photon response');
  return data.features.flatMap((feature: unknown) => {
    if (!record(feature) || !record(feature.properties) || !record(feature.geometry)) return [];
    const { type, coordinates } = feature.geometry;
    if (type !== 'Point' || !Array.isArray(coordinates) ||
        typeof coordinates[0] !== 'number' || typeof coordinates[1] !== 'number') return [];
    const p = feature.properties;
    if (p.type === 'house' || p.type === 'street' || p.osm_key === 'highway' ||
        p.osm_key === 'building' || p.osm_key === 'aeroway' ||
        (p.osm_key === 'railway' && p.osm_value === 'station')) return [];
    const osmType = p.osm_type === 'N' ? 'node' : p.osm_type === 'W' ? 'way' : p.osm_type === 'R' ? 'relation' : p.osm_type;
    const rank = p.osm_key === 'place' && typeof p.osm_value === 'string' ? osmHierarchy[p.osm_value] ?? 0 : 0;
    return parseCandidate({
      name: p.name, osm_type: osmType, osm_id: p.osm_id, placeRank: rank,
      lon: coordinates[0], lat: coordinates[1],
      address: { state: p.state, region: p.region, county: p.county, parent_city: p.city, country: p.country, country_code: p.countrycode },
    }, true, p.osm_key === 'boundary' ? 'admin' : 'settlement') ?? [];
  });
}

export function geocodingUrls(query: string) {
  const openMeteo = new URL('https://geocoding-api.open-meteo.com/v1/search');
  openMeteo.search = new URLSearchParams({ name: query, count: '10', language: 'en' }).toString();
  const photon = new URL('https://photon.komoot.io/api');
  photon.search = new URLSearchParams({ q: query, limit: '12', lang: 'en' }).toString();
  for (const layer of ['locality', 'district', 'city', 'county', 'state', 'country', 'other']) {
    photon.searchParams.append('layer', layer);
  }
  return { openMeteo: openMeteo.href, photon: photon.href };
}

export function transliterationVariants(query: string): string[] {
  const [place, ...qualifiers] = normalizeQuery(query).split(', ');
  const name = normalizePlaceName(place);
  if (!/^[a-z][a-z '-]{2,}$/i.test(name)) return [];

  const equivalent: Record<string, string> = { ai: 'ay', ay: 'ai', th: 't', t: 'th', ph: 'f', f: 'ph', ee: 'i', i: 'ee', oo: 'u', u: 'oo' };
  const cluster = /ai|ay|th|ph|ee|oo|[tfiu]/g;
  const alternates = Array.from(name.matchAll(cluster)).map(hit =>
    name.slice(0, hit.index) + equivalent[hit[0]] + name.slice(hit.index + hit[0].length)
  );
  const ending = name.endsWith('a') ? name.slice(0, -1) : /[b-df-hj-np-tv-z]$/.test(name) ? name + 'a' : '';
  // Some Romanizations insert a short vowel after a medial “ay”.
  const vowel = name.replace(/ai(?=[b-df-hj-np-tv-z])/, 'ayu');
  return [...new Set([alternates[0], vowel, ending, ...alternates.slice(1)])]
    .filter(value => value && value !== name)
    .slice(0, 2)
    .map(value => normalizeQuery([value, ...qualifiers].join(', ')));
}

export async function searchPlaceFallback(
  query: string,
  fetchJson: (url: string) => Promise<unknown>,
): Promise<GeoLocation[]> {
  const photon = (spelling: string) => {
    const url = new URL('https://photon.komoot.io/api/');
    url.search = new URLSearchParams({ q: spelling, limit: '8', lang: 'en' }).toString();
    return fetchJson(url.href).then(photonLocations);
  };
  const direct = await photon(query).catch(() => null);
  if (direct?.length) return rankAndDedupeLocations(direct, query);

  const variants = transliterationVariants(query);
  const results = await Promise.allSettled(variants.flatMap(spelling => [
    fetchJson(geocodingUrls(spelling).openMeteo).then(openMeteoLocations),
    ...(direct ? [photon(spelling)] : []),
  ]));
  const ranked = rankAndDedupeLocations(results.flatMap(result => result.status === 'fulfilled' ? result.value : []), query);
  if (!ranked.length && (!direct || results.some(result => result.status === 'rejected'))) {
    throw new Error('Place lookup fallback unavailable');
  }
  return ranked;
}

export async function searchPlaceProviders(
  query: string,
  fetchJson: (url: string) => Promise<unknown>,
): Promise<GeoLocation[]> {
  const urls = geocodingUrls(query);
  const requests = [
    fetchJson(urls.openMeteo).then(openMeteoLocations),
    fetchJson(urls.photon).then(photonLocations),
  ];
  // Include provider records indexed under a singular landform name.
  const singular = query.replace(/\b(hills|peaks|mountains|lakes)(?=\s*(?:,|$))/i, word => word.slice(0, -1));
  if (singular !== query) {
    requests.push(fetchJson(geocodingUrls(singular).photon).then(photonLocations));
  }
  const responses = await Promise.allSettled(requests);
  const results = responses.flatMap(response => response.status === 'fulfilled' ? response.value : []);
  const ranked = rankAndDedupeLocations(results, query);
  if (!ranked.length && responses.some(response => response.status === 'rejected')) {
    throw new Error('Place lookup service unavailable');
  }
  return ranked;
}

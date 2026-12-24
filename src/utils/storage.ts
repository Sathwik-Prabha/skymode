import type { AlertNotificationSettings, DeliveredAlertRecord, GeoLocation, UserPreferences } from '../types/weather';

export type Validator<T> = (value: unknown) => value is T;

export function parseStoredValue<T>(raw: string | null, fallback: T, validate?: Validator<T>): T {
  if (raw === null) return fallback;
  try {
    const value = JSON.parse(raw);
    return !validate || validate(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isLocation(value: unknown): value is GeoLocation {
  return isRecord(value) &&
    typeof value.id === 'string' && !!value.id.trim() &&
    typeof value.name === 'string' && !!value.name.trim() &&
    typeof value.country === 'string' &&
    typeof value.latitude === 'number' && Math.abs(value.latitude) <= 90 &&
    typeof value.longitude === 'number' && Math.abs(value.longitude) <= 180 &&
    ['admin1', 'admin2', 'countryCode', 'timezone', 'featureCode'].every(
      key => value[key] === undefined || typeof value[key] === 'string'
    ) &&
    ['population', 'locationAccuracyMeters', 'elevation', 'placeRank'].every(
      key => value[key] === undefined || Number.isFinite(value[key])
    ) &&
    (value.osmAttribution === undefined || typeof value.osmAttribution === 'boolean') &&
    (value.isCurrentLocation === undefined || typeof value.isCurrentLocation === 'boolean');
}

export function isLocationList(value: unknown): value is GeoLocation[] {
  return Array.isArray(value) && value.every(isLocation);
}

const preferenceOptions = {
  tempUnit: ['C', 'F'], windUnit: ['kmh', 'mph'], pressureUnit: ['hPa', 'inHg'],
  distanceUnit: ['km', 'mi'], aqiScale: ['us', 'eu'], theme: ['dark', 'light'],
  motion: ['system', 'reduced'], defaultView: ['forecast', 'sky3d', 'compare', 'saved'],
  clockFormat: ['12h', '24h'], skyQuality: ['auto', 'low', 'high'],
};

export function isPreferences(value: unknown): value is Partial<UserPreferences> {
  return isRecord(value) && Object.entries(preferenceOptions).every(([key, choices]) =>
    value[key] === undefined || (typeof value[key] === 'string' && choices.includes(value[key]))
  );
}

const severities = ['minor', 'moderate', 'severe', 'extreme'];

export function isAlertSettings(value: unknown): value is AlertNotificationSettings {
  return isRecord(value) && typeof value.enabled === 'boolean' &&
    typeof value.minSeverity === 'string' && severities.includes(value.minSeverity) &&
    Array.isArray(value.disabledCityIds) && value.disabledCityIds.every(id => typeof id === 'string');
}

export function isRegistry(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.values(value).every(Number.isFinite);
}

export function isAlertHistory(value: unknown): value is DeliveredAlertRecord[] {
  return Array.isArray(value) && value.every(entry =>
    isRecord(entry) && ['id', 'alertId', 'cityId', 'cityName', 'title', 'body'].every(
      key => typeof entry[key] === 'string'
    ) && Number.isFinite(entry.deliveredAt) &&
    typeof entry.severity === 'string' && severities.includes(entry.severity) &&
    (entry.channel === 'web-push' || entry.channel === 'service-worker')
  );
}

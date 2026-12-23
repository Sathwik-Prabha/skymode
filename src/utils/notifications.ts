import type {
  AlertNotificationPayload,
  AlertNotificationSettings,
  AlertSeverity,
  GeoLocation,
  WeatherAlert,
} from '../types/weather';

// Server-generated pushes are rebased to the installed scope by the service worker.
const appBase = import.meta.env?.BASE_URL ?? '/';
const notificationIcon = appBase + 'pwa-192x192.png';

export const SEVERITY_LEVEL_RANK: Record<AlertSeverity, number> = {
  minor: 1,
  moderate: 2,
  severe: 3,
  extreme: 4,
};

export const ALERT_DEDUPE_WINDOW_MS = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Trusted browser Web Push service host suffixes (prevents SSRF via arbitrary subscription endpoints).
 */
const ALLOWED_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'jmt17.google.com',
  'push.services.mozilla.com',
  'updates.push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
  'push.samsungosp.com',
];

const PRIVATE_OR_LOOPBACK_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[?::1\]?|\[?fe80:|\[?f[cd][0-9a-f]{2}:|172\.(1[6-9]|2\d|3[0-1])\.)/i;

/**
 * Validates that a PushSubscription endpoint is strictly HTTPS and points to a known public
 * browser push service rather than an internal, loopback, or arbitrary host.
 */
export function validatePushEndpointUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_OR_LOOPBACK_HOST_RE.test(host)) return null;
  if (host.endsWith('.local') || host.endsWith('.internal')) return null;

  const isAllowlisted = ALLOWED_PUSH_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!isAllowlisted) return null;

  return parsed.toString();
}

/**
 * Converts a URL-safe base64 VAPID public key into a Uint8Array for PushManager.subscribe().
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');

  let rawData: string;
  if (typeof atob === 'function') {
    rawData = atob(base64);
  } else {
    rawData = Buffer.from(base64, 'base64').toString('binary');
  }

  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Returns true when an alert meets or exceeds the user's configured minimum severity threshold.
 */
export function meetsSeverityThreshold(
  severity: AlertSeverity,
  minSeverity: AlertSeverity
): boolean {
  return SEVERITY_LEVEL_RANK[severity] >= SEVERITY_LEVEL_RANK[minSeverity];
}

/**
 * Builds a deterministic deduplication key for a specific alert at a specific saved location.
 */
export function buildAlertDedupeKey(cityId: string, alertId: string): string {
  return `${cityId}::${alertId}`;
}

/**
 * Determines whether a weather alert should trigger a new notification for the user.
 */
export function shouldNotifyForAlert(
  alert: WeatherAlert,
  cityId: string,
  settings: AlertNotificationSettings,
  deliveredRegistry: Record<string, number>,
  nowMs = Date.now()
): boolean {
  if (!settings.enabled) return false;
  if (settings.disabledCityIds.includes(cityId)) return false;
  if (!meetsSeverityThreshold(alert.severity, settings.minSeverity)) return false;

  const key = buildAlertDedupeKey(cityId, alert.id);
  const lastDelivered = deliveredRegistry[key];
  if (typeof lastDelivered === 'number' && nowMs - lastDelivered < ALERT_DEDUPE_WINDOW_MS) {
    return false;
  }
  return true;
}

/**
 * Removes stale alert delivery records older than the deduplication window so storage stays bounded.
 */
export function pruneDeliveredRegistry(
  registry: Record<string, number>,
  nowMs = Date.now(),
  maxEntries = 120
): Record<string, number> {
  const entries = Object.entries(registry)
    .filter(([, ts]) => typeof ts === 'number' && Number.isFinite(ts) && nowMs - ts < ALERT_DEDUPE_WINDOW_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxEntries);

  return Object.fromEntries(entries);
}

/**
 * Formats a real WeatherAlert and GeoLocation into a clean Service Worker notification payload.
 */
export function formatAlertNotificationPayload(
  alert: WeatherAlert,
  location: Pick<GeoLocation, 'id' | 'name'>,
  nowMs = Date.now()
): AlertNotificationPayload {
  const severityTag =
    alert.severity === 'extreme'
      ? 'EXTREME'
      : alert.severity === 'severe'
        ? 'SEVERE'
        : alert.severity === 'moderate'
          ? 'MODERATE'
          : 'ADVISORY';

  const title = `${severityTag} · ${location.name}: ${alert.event}`;
  const rawBody = alert.headline || alert.description || `${alert.event} reported for ${location.name}.`;
  const body = rawBody.length > 200 ? `${rawBody.slice(0, 197).trimEnd()}...` : rawBody;

  return {
    alertId: alert.id,
    cityId: location.id,
    cityName: location.name,
    severity: alert.severity,
    title,
    body,
    tag: `skymode-alert-${location.id}-${alert.hazardKey ?? alert.id}`.slice(0, 96),
    icon: notificationIcon,
    badge: notificationIcon,
    url: `${appBase}?city=${encodeURIComponent(location.id)}`,
    requireInteraction: alert.severity === 'extreme' || alert.severity === 'severe',
    timestamp: nowMs,
    source: alert.source,
  };
}

/**
 * Creates a clearly labeled test notification payload for verifying Service Worker delivery.
 */
export function buildTestNotificationPayload(
  location: Pick<GeoLocation, 'id' | 'name'>,
  nowMs = Date.now()
): AlertNotificationPayload {
  return {
    alertId: `test-${nowMs}`,
    cityId: location.id,
    cityName: location.name,
    severity: 'moderate',
    title: `SKYMODE Alerts Active · ${location.name}`,
    body: `Weather alert notifications are enabled for ${location.name}. Click to open the live forecast.`,
    tag: `skymode-test-${location.id}`,
    icon: notificationIcon,
    badge: notificationIcon,
    url: `${appBase}?city=${encodeURIComponent(location.id)}`,
    requireInteraction: false,
    timestamp: nowMs,
    source: 'test',
  };
}

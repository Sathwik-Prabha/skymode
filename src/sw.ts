/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import type { AlertNotificationPayload } from './types/weather';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
};

// Activate updated service workers immediately and take control of open clients
self.skipWaiting();
clientsClaim();

// Precache app shell assets injected by vite-plugin-pwa
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST ?? []);

// The observatory is optional on first load. Its fingerprinted modules are
// safe to cache after a visit, so returning users can reopen it offline.
registerRoute(
  ({ url }) => url.href.startsWith(self.registration.scope) &&
    /\/(?:Sky3DObservatory|three-core|three-renderer)-[\w-]+\.js$/.test(url.pathname),
  new CacheFirst({
    cacheName: 'skymode-observatory',
    plugins: [
      new ExpirationPlugin({ maxEntries: 8, maxAgeSeconds: 30 * 24 * 60 * 60 }),
      new CacheableResponsePlugin({ statuses: [200] }),
    ],
  })
);

// Runtime caching for Google Fonts
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

// Cache Storage persists full request URLs. Keep precise coordinate queries out
// of Workbox, including its expiration index. Saved forecasts also have a local fallback.
registerRoute(
  ({ url }) => url.protocol === 'https:' &&
    /^(api|air-quality-api|geocoding-api)\.open-meteo\.com$/i.test(url.hostname) &&
    ['latitude', 'longitude'].every(key => {
      const coordinate = url.searchParams.get(key);
      return coordinate === null || /^-?\d+(?:\.\d{1,2})?$/.test(coordinate);
    }),
  new NetworkFirst({
    cacheName: 'open-meteo-api-cache',
    networkTimeoutSeconds: 6,
    plugins: [
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 12 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

interface ExtendedNotificationOptions extends NotificationOptions {
  vibrate?: number[];
  renotify?: boolean;
  timestamp?: number;
  actions?: Array<{ action: string; title: string }>;
}

const notificationIcon = new URL('pwa-192x192.png', self.registration.scope).href;

function notificationTarget(cityId?: string | null): string {
  const url = new URL(self.registration.scope);
  if (cityId) url.searchParams.set('city', cityId);
  return url.href;
}

function buildNotificationOptions(payload: Partial<AlertNotificationPayload>): {
  title: string;
  options: ExtendedNotificationOptions;
} {
  const title =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : 'SKYMODE Weather Alert';
  const body =
    typeof payload.body === 'string' && payload.body.trim()
      ? payload.body.trim()
      : 'A weather alert is active for one of your saved locations.';
  const severity = payload.severity ?? 'moderate';
  const isUrgent = severity === 'extreme' || severity === 'severe';

  const options: ExtendedNotificationOptions = {
    body,
    icon: notificationIcon,
    badge: notificationIcon,
    tag: payload.tag || `skymode-alert-${payload.cityId ?? 'general'}`,
    renotify: true,
    requireInteraction: Boolean(payload.requireInteraction ?? isUrgent),
    vibrate: isUrgent ? [200, 100, 200, 100, 280] : [140, 80, 140],
    timestamp: payload.timestamp || Date.now(),
    data: {
      cityId: payload.cityId ?? null,
      cityName: payload.cityName ?? null,
      alertId: payload.alertId ?? null,
      url: notificationTarget(payload.cityId),
      severity,
    },
    actions: [
      { action: 'open', title: 'View Forecast' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  };

  return { title, options };
}

async function notifyOpenClients(message: unknown): Promise<void> {
  const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clientList) {
    if (client.url.startsWith(self.registration.scope)) client.postMessage(message);
  }
}

// Handle incoming RFC 8291 Web Push events from the SKYMODE push server
self.addEventListener('push', (event: PushEvent) => {
  let parsed: Partial<AlertNotificationPayload> = {};
  if (event.data) {
    try {
      parsed = event.data.json() as Partial<AlertNotificationPayload>;
    } catch {
      const text = event.data.text();
      parsed = { title: 'SKYMODE Weather Alert', body: text };
    }
  }

  const { title, options } = buildNotificationOptions(parsed);

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      notifyOpenClients({
        type: 'SKYMODE_PUSH_DELIVERED',
        payload: {
          alertId: parsed.alertId ?? `push-${Date.now()}`,
          cityId: parsed.cityId ?? 'unknown',
          cityName: parsed.cityName ?? 'Saved city',
          severity: parsed.severity ?? 'moderate',
          title,
          body: options.body ?? '',
          timestamp: options.timestamp ?? Date.now(),
        },
      }),
    ])
  );
});

// Handle notification clicks: focus an existing SKYMODE window or open a new one at the city
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  const data = (event.notification.data ?? {}) as {
    cityId?: string | null;
  };
  const targetUrl = notificationTarget(data.cityId);

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          await client.focus();
          if (data.cityId) {
            client.postMessage({
              type: 'SKYMODE_SELECT_CITY',
              cityId: data.cityId,
            });
          }
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});

// Handle client-to-SW messages (SKIP_WAITING and Service Worker notification dispatch)
self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const data = event.data as { type?: string; payload?: Partial<AlertNotificationPayload> } | null;
  if (!data || typeof data.type !== 'string') return;

  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }

  if (data.type === 'SKYMODE_SHOW_NOTIFICATION' && data.payload) {
    const { title, options } = buildNotificationOptions(data.payload);
    event.waitUntil(self.registration.showNotification(title, options));
  }
});

// Support Periodic Background Sync when available in installed Chromium PWAs
self.addEventListener('periodicsync', (event: Event) => {
  const periodicEvent = event as ExtendableEvent & { tag?: string };
  if (periodicEvent.tag === 'skymode-weather-alerts-sync') {
    periodicEvent.waitUntil(
      notifyOpenClients({ type: 'SKYMODE_PERIODIC_ALERT_CHECK' })
    );
  }
});

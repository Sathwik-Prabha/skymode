import { registerSW } from 'virtual:pwa-register';
import type {
  AlertNotificationPayload,
  AlertNotificationSettings,
  GeoLocation,
} from '../types/weather';
import { fetchPushConfiguration } from './pushConfiguration';
import { urlBase64ToUint8Array } from '../utils/notifications';

export type BrowserNotificationPermission = 'default' | 'granted' | 'denied' | 'unsupported';

interface ServerSubscriptionSession {
  subscriptionId: string;
  subscriptionToken: string;
}

// Keep bearer subscription token strictly in JS memory (never localStorage)
let activeServerSession: ServerSubscriptionSession | null = null;
let swInitialized = false;

export function isNotificationApiSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isServiceWorkerSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

export function isPushManagerSupported(): boolean {
  return typeof window !== 'undefined' && 'PushManager' in window && isServiceWorkerSupported();
}

export function getNotificationPermission(): BrowserNotificationPermission {
  if (!isNotificationApiSupported()) return 'unsupported';
  return Notification.permission;
}

export function initServiceWorkerRegistration(): void {
  if (swInitialized || !isServiceWorkerSupported()) return;
  swInitialized = true;
  try {
    registerSW({
      immediate: true,
      onRegisterError() {
        // Silent in unsupported/incognito sandboxes; UI checks navigator.serviceWorker.ready gracefully
      },
    });
  } catch {
    // Ignore registration errors in restricted contexts
  }
}

export async function getActiveServiceWorkerRegistration(
  timeoutMs = 3500
): Promise<ServiceWorkerRegistration | null> {
  if (!isServiceWorkerSupported()) return null;
  initServiceWorkerRegistration();

  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing?.active) return existing;

    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return ready;
  } catch {
    return null;
  }
}

export async function requestNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!isNotificationApiSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

/**
 * Displays a notification via the registered Service Worker (preferred for action buttons & click routing),
 * falling back to the window Notification constructor if the SW is still activating.
 */
export async function showLocalServiceWorkerNotification(
  payload: AlertNotificationPayload
): Promise<{ delivered: boolean; via: 'service-worker' | 'window' | 'none' }> {
  if (!isNotificationApiSupported() || Notification.permission !== 'granted') {
    return { delivered: false, via: 'none' };
  }

  const registration = await getActiveServiceWorkerRegistration(2500);
  if (registration) {
    try {
      const options: NotificationOptions & {
        renotify?: boolean;
        vibrate?: number[];
        actions?: Array<{ action: string; title: string }>;
      } = {
        body: payload.body,
        icon: payload.icon,
        badge: payload.badge,
        tag: payload.tag,
        renotify: true,
        requireInteraction: payload.requireInteraction,
        vibrate:
          payload.severity === 'extreme' || payload.severity === 'severe'
            ? [200, 100, 200]
            : [140, 80, 140],
        data: {
          cityId: payload.cityId,
          cityName: payload.cityName,
          alertId: payload.alertId,
          url: payload.url,
          severity: payload.severity,
        },
        actions: [
          { action: 'open', title: 'View Forecast' },
          { action: 'dismiss', title: 'Dismiss' },
        ],
      };

      await registration.showNotification(payload.title, options);
      return { delivered: true, via: 'service-worker' };
    } catch {
      // Fall through to window Notification if SW showNotification is restricted
    }
  }

  try {
    const notif = new Notification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      tag: payload.tag,
      requireInteraction: payload.requireInteraction,
    });
    notif.onclick = () => {
      window.focus();
      window.dispatchEvent(
        new CustomEvent('skymode-select-city', { detail: { cityId: payload.cityId } })
      );
      notif.close();
    };
    return { delivered: true, via: 'window' };
  } catch {
    return { delivered: false, via: 'none' };
  }
}

/**
 * Attempts to register a real RFC 8291 VAPID Web Push subscription with the backend server.
 * Returns { subscribed: true } when full background Web Push is active, or falls back cleanly
 * when the browser/iframe environment does not expose a push service endpoint.
 */
export async function subscribeToWebPushServer(
  locations: GeoLocation[],
  settings: AlertNotificationSettings
): Promise<{ subscribed: boolean; reason?: string }> {
  const pushEnabled = import.meta.env.VITE_ENABLE_WEB_PUSH === 'true';
  if (!pushEnabled) return { subscribed: false, reason: 'Background push is not configured. Alerts can appear while SKYMODE is open.' };
  if (!isPushManagerSupported()) {
    return { subscribed: false, reason: 'PushManager not supported in this browser.' };
  }

  const registration = await getActiveServiceWorkerRegistration(4000);
  if (!registration || !registration.pushManager) {
    return { subscribed: false, reason: 'Service Worker push manager unavailable.' };
  }

  try {
    const publicKey = await fetchPushConfiguration(pushEnabled);
    if (!publicKey) return { subscribed: false, reason: 'Push server endpoint unavailable.' };

    let pushSub = await registration.pushManager.getSubscription();
    if (!pushSub) {
      pushSub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const subJson = pushSub.toJSON();
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: {
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        },
        locations,
        minSeverity: settings.minSeverity,
        disabledCityIds: settings.disabledCityIds,
      }),
    });

    if (!res.ok) {
      return { subscribed: false, reason: 'Push subscription registration failed.' };
    }

    const data = (await res.json()) as {
      subscriptionId?: string;
      subscriptionToken?: string;
    };
    if (!data.subscriptionId || !data.subscriptionToken) return { subscribed: false, reason: 'Push server did not establish a session.' };
    {
      activeServerSession = {
        subscriptionId: data.subscriptionId,
        subscriptionToken: data.subscriptionToken,
      };
    }

    // Best-effort register Periodic Background Sync on supported installed PWAs
    try {
      const regWithSync = registration as ServiceWorkerRegistration & {
        periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
      };
      if (regWithSync.periodicSync) {
        await regWithSync.periodicSync.register('skymode-weather-alerts-sync', {
          minInterval: 60 * 60 * 1000,
        });
      }
    } catch {
      // Optional capability
    }

    return { subscribed: true };
  } catch (err) {
    return {
      subscribed: false,
      reason:
        err instanceof Error
          ? err.message
          : 'Browser push service unavailable in this context.',
    };
  }
}

export async function syncPushServerPreferences(
  locations: GeoLocation[],
  settings: AlertNotificationSettings
): Promise<boolean> {
  if (!activeServerSession) return false;
  try {
    const res = await fetch('/api/push/preferences', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeServerSession.subscriptionToken}`,
      },
      body: JSON.stringify({
        subscriptionId: activeServerSession.subscriptionId,
        locations,
        minSeverity: settings.minSeverity,
        disabledCityIds: settings.disabledCityIds,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendServerTestPush(cityId?: string): Promise<boolean> {
  if (!activeServerSession) return false;
  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeServerSession.subscriptionToken}`,
      },
      body: JSON.stringify({
        subscriptionId: activeServerSession.subscriptionId,
        cityId,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function triggerServerAlertCheck(): Promise<{
  ok: boolean;
  checkedLocations?: number;
  alertsFound?: number;
  notificationsSent?: number;
}> {
  if (!activeServerSession) return { ok: false };
  try {
    const res = await fetch('/api/push/check-now', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeServerSession.subscriptionToken}`,
      },
      body: JSON.stringify({
        subscriptionId: activeServerSession.subscriptionId,
      }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      checkedLocations?: number;
      alertsFound?: number;
      notificationsSent?: number;
    };
  } catch {
    return { ok: false };
  }
}

export async function unsubscribeFromWebPush(): Promise<void> {
  const session = activeServerSession;
  activeServerSession = null;

  if (session) {
    try {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.subscriptionToken}`,
        },
        body: JSON.stringify({ subscriptionId: session.subscriptionId }),
      });
    } catch {
      // Ignore network errors during unsubscribe
    }
  }

  try {
    const registration = await getActiveServiceWorkerRegistration(2000);
    const pushSub = await registration?.pushManager?.getSubscription();
    if (pushSub) {
      await pushSub.unsubscribe();
    }
  } catch {
    // Ignore unsubscribe errors
  }
}

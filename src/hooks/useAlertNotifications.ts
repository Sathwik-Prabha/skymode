import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AlertFeedStatus,
  AlertNotificationSettings,
  AlertSeverity,
  DeliveredAlertRecord,
  GeoLocation,
  PushDeliveryMode,
} from '../types/weather';
import { isAlertHistory, isAlertSettings, isRegistry } from '../utils/storage';
import { useLocalStorage } from './useLocalStorage';
import { fetchWeatherAndAqi } from '../services/openMeteo';
import { fetchWeatherAlerts } from '../services/alerts';
import {
  type BrowserNotificationPermission,
  getActiveServiceWorkerRegistration,
  getNotificationPermission,
  initServiceWorkerRegistration,
  isNotificationApiSupported,
  requestNotificationPermission,
  sendServerTestPush,
  showLocalServiceWorkerNotification,
  subscribeToWebPushServer,
  syncPushServerPreferences,
  unsubscribeFromWebPush,
} from '../services/notifications';
import {
  buildAlertDedupeKey,
  buildTestNotificationPayload,
  formatAlertNotificationPayload,
  pruneDeliveredRegistry,
  shouldNotifyForAlert,
} from '../utils/notifications';

const DEFAULT_NOTIFICATION_SETTINGS: AlertNotificationSettings = {
  enabled: false,
  minSeverity: 'moderate',
  disabledCityIds: [],
};

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_HISTORY_ITEMS = 25;

export interface UseAlertNotificationsResult {
  supported: boolean;
  permission: BrowserNotificationPermission;
  swReady: boolean;
  deliveryMode: PushDeliveryMode;
  settings: AlertNotificationSettings;
  history: DeliveredAlertRecord[];
  checking: boolean;
  busy: boolean;
  lastCheckedAt: number | null;
  statusMessage: string | null;
  monitoredCount: number;
  enableAlerts: () => Promise<void>;
  disableAlerts: () => Promise<void>;
  setMinSeverity: (severity: AlertSeverity) => void;
  toggleCityMonitored: (cityId: string) => void;
  checkSavedCitiesNow: (forceRefresh?: boolean) => Promise<void>;
  sendTestAlert: () => Promise<void>;
  clearHistory: () => void;
  clearStatusMessage: () => void;
}

export function useAlertNotifications(
  favorites: GeoLocation[],
  activeLocation: GeoLocation,
  activeAlertStatus: (AlertFeedStatus & { locationId: string }) | null,
  onSelectCityById: (cityId: string) => void
): UseAlertNotificationsResult {
  const [rawSettings, setRawSettings] = useLocalStorage<AlertNotificationSettings>(
    'skymode_alert_notifications',
    DEFAULT_NOTIFICATION_SETTINGS, isAlertSettings
  );
  const [deliveredRegistry, setDeliveredRegistry] = useLocalStorage<Record<string, number>>(
    'skymode_delivered_alerts',
    {}, isRegistry
  );
  const [history, setHistory] = useLocalStorage<DeliveredAlertRecord[]>(
    'skymode_alert_history',
    [], isAlertHistory
  );

  const settings = useMemo<AlertNotificationSettings>(
    () => ({
      ...DEFAULT_NOTIFICATION_SETTINGS,
      ...rawSettings,
      disabledCityIds: Array.isArray(rawSettings?.disabledCityIds)
        ? rawSettings.disabledCityIds
        : [],
    }),
    [rawSettings]
  );

  const [supported] = useState<boolean>(() => isNotificationApiSupported());
  const [permission, setPermission] = useState<BrowserNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [swReady, setSwReady] = useState<boolean>(false);
  const [deliveryMode, setDeliveryMode] = useState<PushDeliveryMode>('off');
  const [checking, setChecking] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const deliveredRef = useRef<Record<string, number>>(deliveredRegistry);
  deliveredRef.current = deliveredRegistry;
  const settingsRef = useRef<AlertNotificationSettings>(settings);
  settingsRef.current = settings;
  const favoritesRef = useRef<GeoLocation[]>(favorites);
  favoritesRef.current = favorites;
  const onSelectCityRef = useRef(onSelectCityById);
  onSelectCityRef.current = onSelectCityById;
  const didInitPushRef = useRef<boolean>(false);

  const monitoredFavorites = useMemo(
    () => favorites.filter((loc) => !settings.disabledCityIds.includes(loc.id)),
    [favorites, settings.disabledCityIds]
  );

  const appendHistoryRecord = useCallback(
    (record: DeliveredAlertRecord) => {
      setHistory((prev) => [record, ...prev.filter((r) => r.id !== record.id)].slice(0, MAX_HISTORY_ITEMS));
    },
    [setHistory]
  );

  // Initialize Service Worker & wire notificationclick / push-delivered listeners
  useEffect(() => {
    initServiceWorkerRegistration();
    let mounted = true;
    void getActiveServiceWorkerRegistration(4000).then((reg) => {
      if (mounted && reg) setSwReady(true);
    });

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        cityId?: string;
        payload?: {
          alertId?: string;
          cityId?: string;
          cityName?: string;
          severity?: AlertSeverity;
          title?: string;
          body?: string;
          timestamp?: number;
        };
      } | null;

      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'SKYMODE_SELECT_CITY' && typeof data.cityId === 'string') {
        onSelectCityRef.current(data.cityId);
      } else if (data.type === 'SKYMODE_PUSH_DELIVERED' && data.payload) {
        const p = data.payload;
        appendHistoryRecord({
          id: `push-${p.alertId ?? Date.now()}`,
          alertId: p.alertId ?? `push-${Date.now()}`,
          cityId: p.cityId ?? 'unknown',
          cityName: p.cityName ?? 'Saved city',
          severity: p.severity ?? 'moderate',
          title: p.title ?? 'SKYMODE Weather Alert',
          body: p.body ?? '',
          deliveredAt: p.timestamp ?? Date.now(),
          channel: 'web-push',
        });
      }
    };

    const onCustomSelectCity = (event: Event) => {
      const detail = (event as CustomEvent<{ cityId?: string }>).detail;
      if (detail?.cityId) onSelectCityRef.current(detail.cityId);
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    window.addEventListener('skymode-select-city', onCustomSelectCity);

    return () => {
      mounted = false;
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      window.removeEventListener('skymode-select-city', onCustomSelectCity);
    };
  }, [appendHistoryRecord]);

  // Restore push session on reload if alerts were already enabled & permission is granted
  useEffect(() => {
    if (!settings.enabled || permission !== 'granted') {
      didInitPushRef.current = false;
      setDeliveryMode('off');
      return;
    }
    if (didInitPushRef.current) return;
    didInitPushRef.current = true;

    let cancelled = false;
    void (async () => {
      const res = await subscribeToWebPushServer(favoritesRef.current, settingsRef.current);
      if (cancelled) return;
      setDeliveryMode(res.subscribed ? 'web-push' : 'service-worker');
    })();

    return () => {
      cancelled = true;
    };
  }, [settings.enabled, permission]);

  // Keep server preferences synced when favorites, severity, or per-city toggles change
  useEffect(() => {
    if (deliveryMode === 'web-push' && settings.enabled) {
      void syncPushServerPreferences(favorites, settings);
    }
  }, [deliveryMode, favorites, settings]);

  // Scan ALL monitored saved cities via real Open-Meteo + NOAA/NWS alert feeds
  const checkSavedCitiesNow = useCallback(
    async (forceRefresh = true) => {
      const currentSettings = settingsRef.current;
      if (!currentSettings.enabled || getNotificationPermission() !== 'granted') {
        setStatusMessage('Enable weather alert notifications first to scan saved cities.');
        return;
      }

      const targets = favoritesRef.current.filter(
        (loc) => !currentSettings.disabledCityIds.includes(loc.id)
      );
      if (targets.length === 0) {
        setStatusMessage('No saved cities are currently selected for alert monitoring.');
        return;
      }

      setChecking(true);
      const now = Date.now();
      let registry = pruneDeliveredRegistry(deliveredRef.current, now);
      let totalAlertsFound = 0;
      let sentCount = 0;

      try {
        for (const loc of targets) {
          try {
            const bundle = await fetchWeatherAndAqi(loc, { forceRefresh });
            const status = await fetchWeatherAlerts(loc, bundle, { forceRefresh });
            totalAlertsFound += status.alerts.length;

            for (const alert of status.alerts) {
              if (!shouldNotifyForAlert(alert, loc.id, currentSettings, registry, now)) {
                continue;
              }
              const payload = formatAlertNotificationPayload(alert, loc, now);
              const result = await showLocalServiceWorkerNotification(payload);
              if (result.delivered) {
                registry = {
                  ...registry,
                  [buildAlertDedupeKey(loc.id, alert.id)]: now,
                };
                sentCount += 1;
                appendHistoryRecord({
                  id: `${loc.id}-${alert.id}-${now}`,
                  alertId: alert.id,
                  cityId: loc.id,
                  cityName: loc.name,
                  severity: alert.severity,
                  title: payload.title,
                  body: payload.body,
                  deliveredAt: now,
                  channel: 'service-worker',
                });
              }
            }
          } catch {
            // Continue scanning remaining saved locations if one city request fails
          }
        }

        setDeliveredRegistry(registry);
        setLastCheckedAt(now);

        if (sentCount > 0) {
          setStatusMessage(
            `Sent ${sentCount} weather alert notification${sentCount === 1 ? '' : 's'} across ${targets.length} saved ${targets.length === 1 ? 'city' : 'cities'}.`
          );
        } else if (totalAlertsFound > 0) {
          setStatusMessage(
            `Checked ${targets.length} saved ${targets.length === 1 ? 'city' : 'cities'} — ${totalAlertsFound} active alert${totalAlertsFound === 1 ? '' : 's'} already delivered or below your severity filter.`
          );
        } else {
          setStatusMessage(
            `Checked ${targets.length} saved ${targets.length === 1 ? 'city' : 'cities'} — no severe weather alerts active right now.`
          );
        }
      } finally {
        setChecking(false);
      }
    },
    [appendHistoryRecord, setDeliveredRegistry]
  );

  // Immediately dispatch notifications when the active saved city receives new alerts
  useEffect(() => {
    if (!settings.enabled || permission !== 'granted' || activeAlertStatus?.locationId !== activeLocation.id) return;
    const isSavedCity = favorites.some((f) => f.id === activeLocation.id);
    if (!isSavedCity) return;

    const now = Date.now();
    let registry = pruneDeliveredRegistry(deliveredRef.current, now);
    const toSend = activeAlertStatus.alerts.filter((alert) =>
      shouldNotifyForAlert(alert, activeLocation.id, settings, registry, now)
    );
    if (toSend.length === 0) return;

    void (async () => {
      let updated = false;
      for (const alert of toSend) {
        const payload = formatAlertNotificationPayload(alert, activeLocation, now);
        const res = await showLocalServiceWorkerNotification(payload);
        if (res.delivered) {
          registry = {
            ...registry,
            [buildAlertDedupeKey(activeLocation.id, alert.id)]: now,
          };
          updated = true;
          appendHistoryRecord({
            id: `${activeLocation.id}-${alert.id}-${now}`,
            alertId: alert.id,
            cityId: activeLocation.id,
            cityName: activeLocation.name,
            severity: alert.severity,
            title: payload.title,
            body: payload.body,
            deliveredAt: now,
            channel: 'service-worker',
          });
        }
      }
      if (updated) setDeliveredRegistry(registry);
    })();
  }, [activeAlertStatus, activeLocation, favorites, permission, settings, appendHistoryRecord, setDeliveredRegistry]);

  // Periodic saved-locations scan while app is open and alerts are enabled
  useEffect(() => {
    if (!settings.enabled || permission !== 'granted') return;
    const timer = window.setInterval(() => {
      if (navigator.onLine) {
        void checkSavedCitiesNow(true);
      }
    }, CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [settings.enabled, permission, checkSavedCitiesNow]);

  const enableAlerts = useCallback(async () => {
    if (!supported) {
      setStatusMessage('This browser does not support the Web Notifications API.');
      return;
    }

    setBusy(true);
    setStatusMessage(null);
    try {
      const nextPerm = await requestNotificationPermission();
      setPermission(nextPerm);

      if (nextPerm !== 'granted') {
        setRawSettings((prev) => ({ ...prev, enabled: false }));
        setDeliveryMode('off');
        setStatusMessage(
          nextPerm === 'denied'
            ? 'Notification permission was blocked. Enable notifications for SKYMODE in your browser site settings.'
            : 'Notification permission prompt was dismissed.'
        );
        return;
      }

      const nextSettings: AlertNotificationSettings = {
        ...settingsRef.current,
        enabled: true,
      };
      didInitPushRef.current = true;
      setRawSettings(nextSettings);

      const reg = await getActiveServiceWorkerRegistration(3000);
      if (reg) setSwReady(true);

      const pushRes = await subscribeToWebPushServer(favoritesRef.current, nextSettings);
      if (pushRes.subscribed) {
        setDeliveryMode('web-push');
        setStatusMessage(
          `Web Push alerts enabled for ${favoritesRef.current.length} saved ${favoritesRef.current.length === 1 ? 'city' : 'cities'}.`
        );
      } else {
        setDeliveryMode('service-worker');
        setStatusMessage(
          `Service Worker notifications enabled for ${favoritesRef.current.length} saved ${favoritesRef.current.length === 1 ? 'city' : 'cities'} (live browser monitoring active).`
        );
      }

      // Immediately scan saved locations for any live active warnings
      void checkSavedCitiesNow(false);
    } finally {
      setBusy(false);
    }
  }, [supported, setRawSettings, checkSavedCitiesNow]);

  const disableAlerts = useCallback(async () => {
    setBusy(true);
    try {
      await unsubscribeFromWebPush();
      setRawSettings((prev) => ({ ...prev, enabled: false }));
      setDeliveryMode('off');
      setStatusMessage('Weather alert notifications paused.');
    } finally {
      setBusy(false);
    }
  }, [setRawSettings]);

  const setMinSeverity = useCallback(
    (minSeverity: AlertSeverity) => {
      setRawSettings((prev) => ({ ...prev, minSeverity }));
    },
    [setRawSettings]
  );

  const toggleCityMonitored = useCallback(
    (cityId: string) => {
      setRawSettings((prev) => {
        const current = Array.isArray(prev.disabledCityIds) ? prev.disabledCityIds : [];
        const exists = current.includes(cityId);
        return {
          ...prev,
          disabledCityIds: exists
            ? current.filter((id) => id !== cityId)
            : [...current, cityId],
        };
      });
    },
    [setRawSettings]
  );

  const sendTestAlert = useCallback(async () => {
    if (getNotificationPermission() !== 'granted') {
      setStatusMessage('Grant notification permission first to test alert delivery.');
      return;
    }

    setBusy(true);
    try {
      const target = monitoredFavorites[0] ?? favorites[0] ?? activeLocation;
      const now = Date.now();
      const payload = buildTestNotificationPayload(target, now);

      // Prefer real Web Push delivery through our VAPID server when subscribed
      if (deliveryMode === 'web-push') {
        const pushed = await sendServerTestPush(target.id);
        if (pushed) {
          setStatusMessage(`Web Push test notification sent for ${target.name}.`);
          return;
        }
      }

      const localRes = await showLocalServiceWorkerNotification(payload);
      if (localRes.delivered) {
        appendHistoryRecord({
          id: `test-${now}`,
          alertId: payload.alertId,
          cityId: target.id,
          cityName: target.name,
          severity: 'moderate',
          title: payload.title,
          body: payload.body,
          deliveredAt: now,
          channel: 'service-worker',
        });
        setStatusMessage(
          `Test notification delivered via ${localRes.via === 'service-worker' ? 'Service Worker' : 'Notification API'} for ${target.name}.`
        );
      } else {
        setStatusMessage('Unable to display notification. Check OS Do Not Disturb or browser notification settings.');
      }
    } finally {
      setBusy(false);
    }
  }, [monitoredFavorites, favorites, activeLocation, deliveryMode, appendHistoryRecord]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setDeliveredRegistry({});
    setStatusMessage('Cleared notification history and deduplication cache.');
  }, [setHistory, setDeliveredRegistry]);

  const clearStatusMessage = useCallback(() => setStatusMessage(null), []);

  return {
    supported,
    permission,
    swReady,
    deliveryMode,
    settings,
    history,
    checking,
    busy,
    lastCheckedAt,
    statusMessage,
    monitoredCount: monitoredFavorites.length,
    enableAlerts,
    disableAlerts,
    setMinSeverity,
    toggleCityMonitored,
    checkSavedCitiesNow,
    sendTestAlert,
    clearHistory,
    clearStatusMessage,
  };
}

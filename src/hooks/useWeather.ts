import { useCallback, useEffect, useRef, useState } from 'react';
import type { AirQualityData, AlertFeedStatus, GeoLocation, WeatherBundle } from '../types/weather';
import { fetchWeatherAndAqi, readCachedWeather } from '../services/openMeteo';
import { fetchWeatherAlerts } from '../services/alerts';

const AUTO_REFRESH_MS = 10 * 60 * 1000; // 10 minutes
const ALERT_POLL_MS = 5 * 60 * 1000; // 5 minutes

type LocatedAlerts = AlertFeedStatus & { locationId: string };

export interface UseWeatherResult {
  bundle: WeatherBundle | null;
  alertStatus: LocatedAlerts | null;
  alertsLoading: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  refreshWeather: (forceRefresh?: boolean) => Promise<void>;
  refreshAlerts: (forceRefresh?: boolean) => Promise<void>;
}

export function useWeather(location: GeoLocation): UseWeatherResult {
  const [bundle, setBundle] = useState<WeatherBundle | null>(null);
  const [alertStatus, setAlertStatus] = useState<LocatedAlerts | null>(null);
  const [alertsLoading, setAlertsLoading] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchControllerRef = useRef<AbortController | null>(null);
  const alertsControllerRef = useRef<AbortController | null>(null);
  const bundleRef = useRef<WeatherBundle | null>(null);
  const activeBundle = bundle?.location.id === location.id ? bundle : null;
  bundleRef.current = activeBundle;

  const loadAlerts = useCallback(
    async (loc: GeoLocation, currentBundle: WeatherBundle, forceRefresh = false) => {
      alertsControllerRef.current?.abort();
      const controller = new AbortController();
      alertsControllerRef.current = controller;
      setAlertsLoading(true);
      try {
        const status = await fetchWeatherAlerts(loc, currentBundle, {
          forceRefresh,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setAlertStatus({ ...status, locationId: loc.id });
          setAlertsLoading(false);
        }
      } catch (err) {
        if (!controller.signal.aborted && (err as Error)?.name !== 'AbortError') {
          setAlertsLoading(false);
        }
      }
    },
    []
  );

  const loadWeather = useCallback(
    async (loc: GeoLocation, forceRefresh = false) => {
      fetchControllerRef.current?.abort();
      alertsControllerRef.current?.abort();
      const controller = new AbortController();
      fetchControllerRef.current = controller;

      setAlertsLoading(false);
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setAlertStatus(null);
      }
      setError(null);

      let airQuality: AirQualityData | undefined;
      let accepted = false;
      try {
        const result = await fetchWeatherAndAqi(loc, {
          forceRefresh,
          signal: controller.signal,
          onAirQuality: data => {
            airQuality = data;
            if (!accepted || controller.signal.aborted) return;
            setBundle(current => current?.location.id === loc.id ? { ...current, airQuality: data } : current);
          },
        });
        if (!controller.signal.aborted) {
          accepted = true;
          setBundle(airQuality ? { ...result, airQuality } : result);
          setLoading(false);
          setRefreshing(false);
          void loadAlerts(loc, result, forceRefresh);
        }
      } catch (err) {
        if (controller.signal.aborted || (err as Error)?.name === 'AbortError') return;
        // Graceful offline fallback: serve cached forecast if present instead of wiping the dashboard
        const cached = readCachedWeather(loc);
        if (cached) {
          setBundle({ ...cached, fromCache: true });
          setError(null);
          setLoading(false);
          setRefreshing(false);
          return;
        }
        setBundle(null);
        setAlertStatus(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not reach Open-Meteo weather servers. Please try again.'
        );
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadAlerts]
  );

  useEffect(() => {
    void loadWeather(location, false);
    return () => {
      fetchControllerRef.current?.abort();
      alertsControllerRef.current?.abort();
    };
  }, [location, loadWeather]);

  // Auto-refresh full forecast every 10 minutes while visible
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadWeather(location, true);
      }
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [location, loadWeather]);

  // Poll alerts every 5 minutes while visible
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && bundleRef.current && navigator.onLine) {
        void loadAlerts(location, bundleRef.current, true);
      }
    }, ALERT_POLL_MS);
    return () => window.clearInterval(id);
  }, [location, loadAlerts]);

  const refreshWeather = useCallback(
    async (forceRefresh = true) => {
      await loadWeather(location, forceRefresh);
    },
    [location, loadWeather]
  );

  const refreshAlerts = useCallback(
    async (forceRefresh = true) => {
      if (bundleRef.current) {
        await loadAlerts(location, bundleRef.current, forceRefresh);
      }
    },
    [location, loadAlerts]
  );

  return {
    bundle: activeBundle,
    alertStatus: alertStatus?.locationId === location.id ? alertStatus : null,
    alertsLoading,
    loading,
    refreshing,
    error,
    refreshWeather,
    refreshAlerts,
  };
}

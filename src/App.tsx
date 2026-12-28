import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { AlertCircle, Loader2, RefreshCw, X } from 'lucide-react';
import type {
  ActiveView,
  GeoLocation,
  UserPreferences,
} from './types/weather';
import {
  clearWeatherCache,
  DEFAULT_CITIES,
  resolveGeolocationLabel,
} from './services/openMeteo';
import { clearAlertCache } from './services/alerts';
import { clearRadarCache } from './services/radar';
import { isLocation, isLocationList, isPreferences } from './utils/storage';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useWeather } from './hooks/useWeather';
import { useAlertNotifications } from './hooks/useAlertNotifications';
import { Header } from './components/Header';
import { AlertNotificationsModal } from './components/AlertNotificationsModal';
import { WeatherChatLauncher } from './components/WeatherChatLauncher';
import { OfflineIndicator } from './components/OfflineIndicator';
import { WeatherAlertsBanner } from './components/WeatherAlertsBanner';
import { WeatherHero } from './components/WeatherHero';
import { LifestyleCards } from './components/LifestyleCards';
import { HourlyForecast } from './components/HourlyForecast';
import { DailyForecast } from './components/DailyForecast';
import { WeatherInsights } from './components/WeatherInsights';
import { PrivacyDisclaimerModal } from './components/PrivacyDisclaimerModal';
import { SettingsModal } from './components/SettingsModal';
import { WeatherErrorCard, WeatherSkeleton } from './components/WeatherSkeleton';
import { LiquidGlassOptics } from './components/LiquidGlassOptics';
import { LiquidBackdropCanvas } from './components/LiquidBackdropCanvas';
import { getWeatherSafety } from './utils/weatherSafety';
import { cachedForecastMessage, formatLiveLocalIso, getWeatherCondition } from './utils/weather';
import {
  parseLocalIsoMinutes,
  resolveAtmospherePhase,
  resolveContrastMode,
  resolveSolarSkyScene,
  resolveWmoWeatherCondition,
} from './utils/atmosphere';

const Sky3DObservatory = lazy(() => import('./components/Sky3DObservatory'));

const PrecipitationRadar = lazy(() => import('./components/PrecipitationRadar').then((module) => ({
  default: module.PrecipitationRadar,
})));
const CityCompare = lazy(() => import('./components/CityCompare').then((module) => ({
  default: module.CityCompare,
})));
const SavedCities = lazy(() => import('./components/SavedCities').then((module) => ({
  default: module.SavedCities,
})));
const WeatherChatDrawer = lazy(() => import('./components/WeatherChatDrawer').then((module) => ({
  default: module.WeatherChatDrawer,
})));

function SectionLoading({ label }: { label: string }) {
  return (
    <div role="status" className="flex min-h-24 items-center justify-center gap-2 text-sm">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

interface Sky3DErrorBoundaryProps {
  onBackToForecast: () => void;
  children: React.ReactNode;
}

interface Sky3DErrorBoundaryState {
  hasError: boolean;
}

class Sky3DErrorBoundary extends React.Component<
  Sky3DErrorBoundaryProps,
  Sky3DErrorBoundaryState
> {
  state: Sky3DErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): Sky3DErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-[100dvh] flex flex-col items-center justify-center gap-4 px-6 text-center bg-gradient-to-b from-[#060A14] via-[#0B142B] to-[#080B13] text-slate-200">
          <AlertCircle className="w-7 h-7 text-[#C8F560]" aria-hidden="true" />
          <div className="space-y-1 max-w-sm">
            <h2 className="font-display text-lg font-semibold text-white">
              3D Sky Observatory couldn&apos;t load
            </h2>
            <p className="text-xs text-slate-400">
              Reload the page to refresh the 3D scene module or return to the Forecast view.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#C8F560] text-slate-950 text-xs font-semibold hover:brightness-105 transition"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onBackToForecast();
              }}
              className="px-4 py-2 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-slate-200 hover:bg-white/10 transition"
            >
              Back to Forecast
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function getSystemTheme(): 'dark' | 'light' {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: light)').matches
  ) {
    return 'light';
  }
  return 'dark';
}

function getDefaultPrefs(): UserPreferences {
  return {
    tempUnit: 'C',
    windUnit: 'kmh',
    pressureUnit: 'hPa',
    distanceUnit: 'km',
    aqiScale: 'us',
    theme: getSystemTheme(),
    motion: 'system',
    defaultView: 'forecast',
    clockFormat: '12h',
    skyQuality: 'auto',
    skySceneOverride: null,
    weatherConditionOverride: null,
  };
}

// Persist last selected city across refresh, incl. geolocation town.
// Coordinates rounded to ~1km so precise GPS is never stored.
function persistableLocation(loc: GeoLocation): GeoLocation {
  if (!loc.isCurrentLocation && loc.id.startsWith('coordinates_')) return loc;
  return {
    ...loc,
    latitude: Math.round(loc.latitude * 100) / 100,
    longitude: Math.round(loc.longitude * 100) / 100,
    isCurrentLocation: false,
  };
}

export default function App() {
  const [rawPrefs, setRawPrefs] = useLocalStorage<Partial<UserPreferences>>(
    'skymode_preferences',
    getDefaultPrefs(), isPreferences
  );

  // Safely merge with defaults so returning users upgrading from older localStorage schemas never see undefined fields
  const prefs: UserPreferences = useMemo(
    () => ({
      ...getDefaultPrefs(),
      ...rawPrefs,
      // Appearance is 100% automatic from live solar window + WMO condition.
      skySceneOverride: null,
      weatherConditionOverride: null,
    }),
    [rawPrefs]
  );

  // Purge any persisted manual appearance overrides from older versions.
  useEffect(() => {
    if (rawPrefs.skySceneOverride || rawPrefs.weatherConditionOverride) {
      setRawPrefs((prev) => ({
        ...prev,
        skySceneOverride: null,
        weatherConditionOverride: null,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [favorites, setFavorites] = useLocalStorage<GeoLocation[]>(
    'skymode_favorites',
    DEFAULT_CITIES, isLocationList
  );
  const [recentLocations, setRecentLocations] = useLocalStorage<GeoLocation[]>(
    'skymode_recent',
    [], isLocationList
  );
  const [selectedLocation, setSelectedLocation] = useLocalStorage<GeoLocation>(
    'skymode_active_city',
    DEFAULT_CITIES[0], isLocation
  );

  // Refresh restores last selected city (sanitized), not New York default.
  const [activeLocation, setActiveLocation] = useState<GeoLocation>(() =>
    selectedLocation?.name ? persistableLocation(selectedLocation) : DEFAULT_CITIES[0]
  );

  const [activeView, setActiveView] = useState<ActiveView>(
    () => prefs.defaultView || 'forecast'
  );
  React.useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeView]);

  const locationSelectionEpochRef = useRef(0);
  const [geolocating, setGeolocating] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [alertsModalOpen, setAlertsModalOpen] = useState<boolean>(false);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatVisited, setChatVisited] = useState(false);

  useEffect(() => {
    if (chatOpen) setChatVisited(true);
  }, [chatOpen]);
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<string | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState<boolean>(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);

  // Mobile pull-to-refresh state
  const [pullDistance, setPullDistance] = useState<number>(0);
  const pullStartYRef = useRef<number | null>(null);

  const {
    bundle,
    alertStatus,
    alertsLoading,
    loading,
    refreshing,
    error,
    refreshWeather,
    refreshAlerts,
  } = useWeather(activeLocation);

  const handleSelectCityById = useCallback(
    (cityId: string) => {
      const target =
        favorites.find((f) => f.id === cityId) ??
        recentLocations.find((r) => r.id === cityId) ??
        DEFAULT_CITIES.find((c) => c.id === cityId);
      if (target) {
        locationSelectionEpochRef.current++;
        setGeolocating(false);
        setActiveLocation(target);
        setSelectedLocation(persistableLocation(target));
        setActiveView('forecast');
      }
    },
    [favorites, recentLocations, setSelectedLocation]
  );

  // If opened from a Service Worker notification click (`/?city=<id>`), jump directly to that city
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cityParam = params.get('city');
    if (cityParam) {
      handleSelectCityById(cityParam);
      params.delete('city');
      const nextUrl = params.toString()
        ? `${window.location.pathname}?${params.toString()}`
        : window.location.pathname;
      window.history.replaceState({}, '', nextUrl);
    }
    // Run only on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const alertNotifications = useAlertNotifications(
    favorites,
    activeLocation,
    alertStatus,
    handleSelectCityById
  );
  const alertsArmed =
    alertNotifications.settings.enabled && alertNotifications.permission === 'granted';

  // Tier 2 top-level Google Maps Platform quota banner state listener
  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () =>
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle(
      'reduce-motion',
      prefs.motion === 'reduced'
    );
  }, [prefs.motion]);

  const updatePrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      setRawPrefs((prev) => ({ ...getDefaultPrefs(), ...prev, ...patch }));
    },
    [setRawPrefs]
  );

  const handleResetDefaults = useCallback(() => {
    const fresh = getDefaultPrefs();
    setRawPrefs(fresh);
    setNotice('Settings restored to defaults.');
  }, [setRawPrefs]);

  const handleSelectLocation = useCallback(
    (loc: GeoLocation) => {
      locationSelectionEpochRef.current++;
      setGeolocating(false);
      setNotice(null);
      setActiveLocation(loc);
      setSelectedLocation(persistableLocation(loc));
      if (!loc.isCurrentLocation) {
        setRecentLocations((prev) => {
          const filtered = prev.filter((item) => item.id !== loc.id);
          return [loc, ...filtered].slice(0, 6);
        });
      }
    },
    [setSelectedLocation, setRecentLocations]
  );

  const handleUseCurrentLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setNotice(
        'Geolocation is not supported by your browser. Search for any city manually above.'
      );
      return;
    }
    const epoch = ++locationSelectionEpochRef.current;
    setGeolocating(true);
    setNotice(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (epoch !== locationSelectionEpochRef.current) return;
        try {
          const loc = await resolveGeolocationLabel(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy
          );
          if (epoch !== locationSelectionEpochRef.current) return;
          setActiveLocation(loc);
          setSelectedLocation(persistableLocation(loc));
          if (pos.coords.accuracy > 5000) {
            const km = Math.max(1, Math.round(pos.coords.accuracy / 1000));
            setNotice(
              `Your device reported only an approximate location (±${km} km), so “${loc.name}” may not be where you are. Search your town above for exact weather, or use a phone with GPS on.`
            );
          }
          setActiveView('forecast');
        } finally {
          if (epoch === locationSelectionEpochRef.current) setGeolocating(false);
        }
      },
      (geoErr) => {
        if (epoch !== locationSelectionEpochRef.current) return;
        setGeolocating(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setNotice(
            'Location permission was declined. You can continue using SKYMODE by searching for any city above.'
          );
        } else if (geoErr.code === geoErr.TIMEOUT) {
          setNotice(
            'Location lookup timed out. Please try again or search manually.'
          );
        } else {
          setNotice(
            'Could not determine your current location. Search for a city manually above.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, []);

  const isFavorite = favorites.some((f) => f.id === activeLocation.id);

  const handleToggleFavorite = useCallback(() => {
    const target = bundle?.location ?? activeLocation;
    setFavorites((prev) => {
      if (prev.some((f) => f.id === target.id)) {
        return prev.filter((f) => f.id !== target.id);
      }
      const cleanLoc = persistableLocation(target);
      return [cleanLoc, ...prev];
    });
  }, [activeLocation, bundle, setFavorites]);

  const handleAddFavorite = useCallback(
    (loc: GeoLocation) => {
      setFavorites((prev) => {
        if (prev.some((f) => f.id === loc.id)) return prev;
        return [persistableLocation(loc), ...prev];
      });
    },
    [setFavorites]
  );

  const handleRemoveFavorite = useCallback(
    (id: string) => {
      setFavorites((prev) => prev.filter((f) => f.id !== id));
    },
    [setFavorites]
  );

  const handleReorderFavorites = useCallback(
    (next: GeoLocation[]) => {
      setFavorites(next.map(persistableLocation));
    },
    [setFavorites]
  );

  const handleClearCacheAndRecents = useCallback(() => {
    clearWeatherCache();
    clearAlertCache();
    clearRadarCache();
    setRecentLocations([]);
    setNotice(
      'Cleared cached forecasts, precipitation forecast grids, alerts, and recent searches.'
    );
    setSettingsOpen(false);
  }, [setRecentLocations]);

  // Pull-to-refresh touch handlers for mobile Forecast view
  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (activeView !== 'forecast' || window.scrollY > 4 || refreshing) return;
      const touch = e.touches[0];
      if (touch) {
        pullStartYRef.current = touch.clientY;
      }
    },
    [activeView, refreshing]
  );

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLElement>) => {
    const startY = pullStartYRef.current;
    if (startY === null || window.scrollY > 4) {
      pullStartYRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    const dy = touch.clientY - startY;
    if (dy > 14) {
      setPullDistance(Math.min(76, (dy - 14) * 0.55));
    } else {
      setPullDistance(0);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (pullDistance >= 52 && !refreshing) {
      void refreshWeather(true);
    }
    pullStartYRef.current = null;
    setPullDistance(0);
  }, [pullDistance, refreshing, refreshWeather]);

  const safety = bundle ? getWeatherSafety(bundle, alertStatus) : undefined;
  const currentAtmosphere = bundle
    ? getWeatherCondition(bundle.current.weatherCode, bundle.current.isDay)
        .atmosphere
    : 'cloudy';
  const liveLocalIso = bundle
    ? formatLiveLocalIso(new Date(), bundle.timezone) ?? bundle.current.time
    : null;
  const todaySolar = bundle?.daily[0] ?? null;
  const currentSkyPhase = useMemo(
    () =>
      resolveAtmospherePhase({
        isDay: bundle?.current.isDay ?? true,
        localMinutes: parseLocalIsoMinutes(liveLocalIso),
        sunriseMinutes: parseLocalIsoMinutes(todaySolar?.sunrise ?? null),
        sunsetMinutes: parseLocalIsoMinutes(todaySolar?.sunset ?? null),
      }),
    [bundle?.current.isDay, liveLocalIso, todaySolar?.sunrise, todaySolar?.sunset]
  );

  const autoSkyScene = useMemo(
    () =>
      resolveSolarSkyScene({
        localIso: liveLocalIso,
        sunriseIso: todaySolar?.sunrise ?? null,
        sunsetIso: todaySolar?.sunset ?? null,
        isDay: bundle ? bundle.current.isDay : null,
      }),
    [liveLocalIso, todaySolar?.sunrise, todaySolar?.sunset, bundle]
  );
  const activeSkyScene = autoSkyScene;

  const autoWeather = useMemo(
    () =>
      resolveWmoWeatherCondition(
        bundle?.current.weatherCode ?? null,
        bundle?.current.cloudCoverPct ?? null
      ),
    [bundle?.current.weatherCode, bundle?.current.cloudCoverPct]
  );
  const activeWeatherCondition = autoWeather.condition;
  const activeWeatherIntensity = autoWeather.intensity;
  const activeContrastMode = resolveContrastMode(
    activeSkyScene,
    activeWeatherCondition
  );

  const autoTheme = activeContrastMode === 'dark-text' ? 'light' : 'dark';
  const isDark = autoTheme === 'dark';

  // Sync city solar scene, WMO weather condition, & global contrast mode on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.dataset.skyPhase = currentSkyPhase;
    document.documentElement.dataset.skyScene = activeSkyScene;
    document.documentElement.dataset.weatherCondition = activeWeatherCondition;
    document.documentElement.dataset.contrastMode = activeContrastMode;
  }, [
    currentSkyPhase,
    activeSkyScene,
    activeWeatherCondition,
    activeContrastMode,
    isDark,
  ]);

  return (
    <MotionConfig reducedMotion={prefs.motion === 'reduced' ? 'always' : 'user'}>
      <LiquidGlassOptics reducedMotion={prefs.motion === 'reduced'} />
      {activeView !== 'sky3d' && (
        <LiquidBackdropCanvas
          atmosphere={currentAtmosphere}
          isDay={bundle?.current.isDay ?? true}
          localIso={liveLocalIso}
          sunriseIso={todaySolar?.sunrise ?? null}
          sunsetIso={todaySolar?.sunset ?? null}
          cloudCoverPct={bundle?.current.cloudCoverPct ?? null}
          windSpeedKmh={bundle?.current.windSpeedKmh ?? null}
          theme={autoTheme}
          motionPref={prefs.motion}
          skyScene={activeSkyScene}
          weatherCondition={activeWeatherCondition}
          weatherIntensity={activeWeatherIntensity}
        />
      )}
      <div
        className={`relative z-10 min-h-screen overflow-x-clip flex flex-col text-slate-900 dark:text-[#F5F3EF] ${
          activeView === 'sky3d' ? 'sky3d-fullbleed' : ''
        }`}
      >
        {mapsQuotaExceeded && (
          <div
            role="alert"
            className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
          >
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        <OfflineIndicator />

        <div className={activeView === 'sky3d' ? 'fixed top-0 left-0 right-0 z-40' : undefined}>
        <Header
          activeView={activeView}
          onChangeView={setActiveView}
          onSelectLocation={handleSelectLocation}
          onUseCurrentLocation={handleUseCurrentLocation}
          geolocating={geolocating}
          recentLocations={recentLocations}
          favoritesCount={favorites.length}
          tempUnit={prefs.tempUnit}
          onToggleTempUnit={() =>
            updatePrefs({ tempUnit: prefs.tempUnit === 'C' ? 'F' : 'C' })
          }
          onOpenSettings={() => setSettingsOpen(true)}
          alertsEnabled={alertsArmed}
          onOpenAlerts={() => setAlertsModalOpen(true)}
          chatOpen={chatOpen}
          onOpenChat={() => setChatOpen((prev) => !prev)}
          mobileSearchOpen={mobileSearchOpen}
          onSetMobileSearchOpen={setMobileSearchOpen}
        />
        </div>

        {activeView === 'sky3d' ? (
          <main className="flex-1 w-full">
            {bundle ? (
              <Sky3DErrorBoundary onBackToForecast={() => setActiveView('forecast')}>
                <Suspense
                  fallback={
                    <div className="w-full h-[100dvh] flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-[#060A14] via-[#0B142B] to-[#080B13] text-slate-200">
                      <Loader2 className="w-6 h-6 animate-spin text-[#C8F560]" aria-hidden="true" />
                      <span className="font-mono-num text-xs uppercase tracking-widest text-slate-300">
                        Loading 3D Sky Observatory...
                      </span>
                    </div>
                  }
                >
                  <Sky3DObservatory
                    bundle={bundle}
                    liveLocalIso={liveLocalIso}
                    clockFormat={prefs.clockFormat}
                    tempUnit={prefs.tempUnit}
                    windUnit={prefs.windUnit}
                    motionPref={prefs.motion}
                    skyQuality={prefs.skyQuality}
                    onBackToForecast={() => setActiveView('forecast')}
                  />
                </Suspense>
              </Sky3DErrorBoundary>
            ) : (
              <div className="max-w-[1600px] mx-auto px-3.5 sm:px-6 pt-5 sm:pt-7">
                {loading && <WeatherSkeleton />}
                {!loading && error && (
                  <WeatherErrorCard
                    location={activeLocation}
                    message={error}
                    onRetry={() => void refreshWeather(true)}
                  />
                )}
              </div>
            )}
          </main>
        ) : (
          <main
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="sky-main-scroll flex-1 w-full mx-auto px-3 sm:px-6 lg:pl-[4.2%] lg:pr-[max(4.2%,9.5rem)] pt-4 sm:pt-6 pb-24"
          >
            {/* Mobile pull-to-refresh indicator */}
            {pullDistance > 8 && (
              <div
                aria-live="polite"
                style={{ height: `${Math.round(pullDistance)}px` }}
                className="md:hidden flex items-center justify-center gap-2 text-xs font-mono-num text-[#6D4AFF] dark:text-[#C8F560] overflow-hidden transition-[height] duration-75"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${pullDistance >= 52 ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {pullDistance >= 52 ? 'Release to refresh forecast' : 'Pull down to refresh'}
                </span>
              </div>
            )}

            {/* Offline cached forecast banner */}
            {bundle?.fromCache && (
              <div
                role="status"
                className="mb-4 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
              >
                <span>
                  {cachedForecastMessage(bundle, prefs.clockFormat)}
                </span>
                <button
                  type="button"
                  onClick={() => void refreshWeather(true)}
                  className="font-semibold underline hover:opacity-80 shrink-0"
                >
                  Retry now
                </button>
              </div>
            )}

            {/* Non-intrusive inline notice banner (geolocation permission denied / cache cleared / settings reset) */}
            {notice && (
              <div
                role="status"
                className="sky-notice-strip mb-3 rounded-full px-4 py-1.5 flex items-center justify-between gap-3 text-xs sm:text-[13px]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertCircle
                    className="w-4 h-4 shrink-0 text-[#6D4AFF] dark:text-[#B8A1FF]"
                    aria-hidden="true"
                  />
                  <span>{notice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="Dismiss notice"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

              {activeView === 'forecast' && (
                <motion.div
                  key="view-forecast"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.1 }}
                  className="space-y-6"
                >
                  {loading && !bundle && <WeatherSkeleton />}

                  {!loading && error && (
                    <WeatherErrorCard
                      location={activeLocation}
                      message={error}
                      onRetry={() => void refreshWeather(true)}
                    />
                  )}

                  {bundle && (
                    <>
                      <WeatherAlertsBanner
                        key={bundle.location.id}
                        cityName={bundle.location.name}
                        timezone={bundle.timezone}
                        status={alertStatus}
                        loading={alertsLoading}
                        onRefresh={() => void refreshAlerts(true)}
                        onAskAboutAlert={(alert) => {
                          setQueuedChatPrompt(
                            `Explain the ${alert.event} alert for ${bundle.location.name} (${alert.headline}) and what precautions I should take.`
                          );
                          setChatOpen(true);
                        }}
                      />

                      <WeatherHero
                        safety={safety}
                        bundle={bundle}
                        tempUnit={prefs.tempUnit}
                        windUnit={prefs.windUnit}
                        clockFormat={prefs.clockFormat}
                        isFavorite={isFavorite}
                        onToggleFavorite={handleToggleFavorite}
                        onRefresh={() => void refreshWeather(true)}
                        refreshing={refreshing}
                        onOpenSky3D={() => setActiveView('sky3d')}
                        skyScene={activeSkyScene}
                        skySceneOverride={null}
                        weatherCondition={activeWeatherCondition}
                        weatherConditionOverride={null}
                      />

                      <LifestyleCards
                        clockFormat={prefs.clockFormat}
                        safety={safety}
                        bundle={bundle}
                        tempUnit={prefs.tempUnit}
                        windUnit={prefs.windUnit}
                        distanceUnit={prefs.distanceUnit}
                      />

                      <div className="lg-lazy-section">
                        <HourlyForecast
                          hourly={bundle.hourly}
                          daily={bundle.daily}
                          tempUnit={prefs.tempUnit}
                          windUnit={prefs.windUnit}
                          clockFormat={prefs.clockFormat}
                        />
                      </div>

                      <div className="lg-lazy-section">
                        <Suspense fallback={<SectionLoading label="Loading radar…" />}>
                          <PrecipitationRadar
                            location={bundle.location}
                            theme={autoTheme}
                            windUnit={prefs.windUnit}
                            distanceUnit={prefs.distanceUnit}
                            motionPref={prefs.motion}
                          />
                        </Suspense>
                      </div>

                      {/* Balanced 12-Column Row: 7-Day Forecast (5) paired flush with Air Quality & Climate Anomalies (7) */}
                      <div className="lg-lazy-section grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                        <div className="lg:col-span-5">
                          <DailyForecast
                            daily={bundle.daily}
                            tempUnit={prefs.tempUnit}
                            windUnit={prefs.windUnit}
                            distanceUnit={prefs.distanceUnit}
                            clockFormat={prefs.clockFormat}
                          />
                        </div>
                        <div className="lg:col-span-7">
                          <WeatherInsights
                            bundle={bundle}
                            tempUnit={prefs.tempUnit}
                            windUnit={prefs.windUnit}
                            pressureUnit={prefs.pressureUnit}
                            distanceUnit={prefs.distanceUnit}
                            aqiScale={prefs.aqiScale}
                            clockFormat={prefs.clockFormat}
                            onChangeAqiScale={(aqiScale) =>
                              updatePrefs({ aqiScale })
                            }
                            section="highlights"
                          />
                        </div>
                      </div>

                      {/* Full-Width 4-Column Telemetry Bento: Wind, UV, Humidity, Feels Like + Pressure, Visibility, Solar Arc */}
                      <div className="lg-lazy-section">
                        <WeatherInsights
                          bundle={bundle}
                          tempUnit={prefs.tempUnit}
                          windUnit={prefs.windUnit}
                          pressureUnit={prefs.pressureUnit}
                          distanceUnit={prefs.distanceUnit}
                          aqiScale={prefs.aqiScale}
                          clockFormat={prefs.clockFormat}
                          onChangeAqiScale={(aqiScale) =>
                            updatePrefs({ aqiScale })
                          }
                          section="metrics"
                        />
                      </div>
                    </>
                  )}
                </motion.div>
              )}

              {activeView === 'compare' && (
                <motion.div
                  key="view-compare"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.1 }}
                >
                  <Suspense fallback={<SectionLoading label="Loading city comparison…" />}>
                    <CityCompare
                      primaryLocation={activeLocation}
                      primaryBundle={bundle}
                      favorites={favorites}
                      recentLocations={recentLocations}
                      prefs={prefs}
                      onOpenCityInDashboard={(loc) => {
                        handleSelectLocation(loc);
                        setActiveView('forecast');
                      }}
                    />
                  </Suspense>
                </motion.div>
              )}

              {activeView === 'saved' && (
                <motion.div
                  key="view-saved"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.1 }}
                >
                  <Suspense fallback={<SectionLoading label="Loading saved cities…" />}>
                    <SavedCities
                      favorites={favorites}
                      recentLocations={recentLocations}
                      activeLocationId={activeLocation.id}
                      tempUnit={prefs.tempUnit}
                      clockFormat={prefs.clockFormat}
                      onSelectCity={(loc) => {
                        handleSelectLocation(loc);
                        setActiveView('forecast');
                      }}
                      onAddFavorite={handleAddFavorite}
                      onRemoveFavorite={handleRemoveFavorite}
                      onReorderFavorites={handleReorderFavorites}
                      alertsEnabled={alertsArmed}
                      monitoredCount={alertNotifications.monitoredCount}
                      onOpenAlerts={() => setAlertsModalOpen(true)}
                    />
                  </Suspense>
                </motion.div>
              )}
          </main>
        )}

        {/* Quiet Editorial Footer (hidden in full-bleed 3D Sky mode) */}
        {activeView !== 'sky3d' && (
          <footer className="sky-footer-glass py-6 pb-24 md:pb-8">
            <div className="relative w-full max-w-[1400px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs sky-hero-muted">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setPrivacyOpen(true);
                }}
                className="absolute -top-5 right-4 sm:right-6 leading-4 underline decoration-current/40 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current rounded-sm"
              >
                Privacy &amp; Disclaimer
              </button>
              <div className="flex items-center gap-2">
                <span className="font-display font-bold sky-hero-ink">
                  SKYMODE
                </span>
                <span aria-hidden="true">·</span>
                <span>Live atmospheric forecasts &amp; air quality</span>
              </div>
              <div className="flex items-center flex-wrap gap-x-3 gap-y-1">
                <span>
                  Weather &amp; air quality data by{' '}
                  <a
                    href="https://open-meteo.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-current/40 hover:opacity-100"
                  >
                    Open-Meteo
                  </a>{' '}
                  (CC BY 4.0)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Radar basemap subject to{' '}
                  <a
                    href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-current/40 hover:opacity-100"
                  >
                    Google Maps Terms
                  </a>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Model estimates — not guaranteed street-level precision
                </span>
              </div>
            </div>
          </footer>
        )}

        {privacyOpen && <PrivacyDisclaimerModal onClose={() => setPrivacyOpen(false)} />}

        <SettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          prefs={prefs}
          onUpdatePrefs={updatePrefs}
          onResetDefaults={handleResetDefaults}
          onClearCacheAndRecents={handleClearCacheAndRecents}
          alertsEnabled={alertsArmed}
          onOpenAlerts={() => setAlertsModalOpen(true)}
        />

        <AlertNotificationsModal
          open={alertsModalOpen}
          onClose={() => setAlertsModalOpen(false)}
          favorites={favorites}
          notifications={alertNotifications}
          onOpenCity={handleSelectCityById}
        />

        {activeView !== 'sky3d' && !chatOpen && (
          <WeatherChatLauncher
            onOpen={() => setChatOpen(true)}
            alertCount={alertStatus?.alerts.length ?? 0}
          />
        )}

        {(chatOpen || chatVisited) && (
          <Suspense fallback={chatOpen ? (
            <div className="lg-ask-ai-pill fixed z-[60] bottom-[96px] right-4 rounded-2xl px-4 md:bottom-6 md:right-6">
              <SectionLoading label="Loading Weather Assistant…" />
            </div>
          ) : null}>
            <WeatherChatDrawer
              open={chatOpen}
              onClose={() => setChatOpen(false)}
              bundle={bundle}
              alertStatus={alertStatus}
              favorites={favorites}
              prefs={prefs}
              queuedPrompt={queuedChatPrompt}
              onConsumeQueuedPrompt={() => setQueuedChatPrompt(null)}
            />
          </Suspense>
        )}
      </div>
    </MotionConfig>
  );
}

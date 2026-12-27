import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  GeoLocation,
  TemperatureUnit,
  UserPreferences,
  WeatherBundle,
} from '../types/weather';
import { fetchWeatherAndAqi } from '../services/openMeteo';
import {
  classifyAqi,
  convertTempNumber,
  formatCityClock,
  formatLocalIsoHour,
  formatLocationSubtitle,
  formatPressure,
  formatTemp,
  formatVisibility,
  formatWind,
  getTodaysVibe,
  getWeatherCondition,
} from '../utils/weather';
import { LocationSearch } from './LocationSearch';
import { WeatherVisual } from './WeatherVisual';
import { AnimatedTemp } from './AnimatedNumber';

interface CityCompareProps {
  primaryLocation: GeoLocation;
  primaryBundle: WeatherBundle | null;
  favorites: GeoLocation[];
  recentLocations: GeoLocation[];
  prefs: UserPreferences;
  onOpenCityInDashboard: (loc: GeoLocation) => void;
}

const FALLBACK_CITIES: GeoLocation[] = [
  {
    id: '1850147',
    name: 'Tokyo',
    admin1: 'Tokyo',
    country: 'Japan',
    countryCode: 'JP',
    latitude: 35.6895,
    longitude: 139.69171,
    timezone: 'Asia/Tokyo',
  },
  {
    id: '2643743',
    name: 'London',
    admin1: 'England',
    country: 'United Kingdom',
    countryCode: 'GB',
    latitude: 51.50853,
    longitude: -0.12574,
    timezone: 'Europe/London',
  },
  {
    id: '2988507',
    name: 'Paris',
    admin1: 'Île-de-France',
    country: 'France',
    countryCode: 'FR',
    latitude: 48.85341,
    longitude: 2.3488,
    timezone: 'Europe/Paris',
  },
];

const SERIES_COLORS = [
  { stroke: '#6D4AFF', darkStroke: '#C8F560', bg: 'bg-[#6D4AFF] dark:bg-[#C8F560]', label: 'City A' },
  { stroke: '#0EA5E9', darkStroke: '#B8A1FF', bg: 'bg-sky-500 dark:bg-[#B8A1FF]', label: 'City B' },
  { stroke: '#EC4899', darkStroke: '#38BDF8', bg: 'bg-pink-500 dark:bg-sky-400', label: 'City C' },
];

interface CompareChartProps {
  bundles: WeatherBundle[];
  tempUnit: TemperatureUnit;
  clockFormat: '12h' | '24h';
  isDark: boolean;
}

const CompareMiniCharts: React.FC<CompareChartProps> = memo(
  ({ bundles, tempUnit, clockFormat, isDark }) => {
    const tempSeries = useMemo(() => {
      const len = Math.min(24, ...bundles.map((b) => b.hourly.length));
      if (len < 2) return null;

      let minVal = Infinity;
      let maxVal = -Infinity;
      const pointsByCity = bundles.map((b) => {
        const vals = b.hourly.slice(0, len).map((h) => {
          const v =
            tempUnit === 'F' ? (h.temperatureC * 9) / 5 + 32 : h.temperatureC;
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
          return v;
        });
        return { name: b.location.name, vals };
      });

      const padRange = Math.max(2, maxVal - minVal);
      const lo = minVal - padRange * 0.12;
      const hi = maxVal + padRange * 0.12;
      const W = 520;
      const H = 152;
      const padL = 34;
      const padR = 14;
      const padT = 14;
      const padB = 26;
      const innerW = W - padL - padR;
      const innerH = H - padT - padB;

      const paths = pointsByCity.map((city) => {
        const coords = city.vals.map((v, idx) => {
          const x = padL + (idx / (len - 1)) * innerW;
          const y = padT + innerH - ((v - lo) / (hi - lo)) * innerH;
          return { x, y, v };
        });
        const d = coords
          .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
          .join(' ');
        return { name: city.name, d, coords };
      });

      const xLabels = [0, 6, 12, 18, len - 1]
        .filter((i, idx, arr) => i < len && arr.indexOf(i) === idx)
        .map((i) => ({
          x: padL + (i / (len - 1)) * innerW,
          label:
            i === 0
              ? 'Now'
              : formatLocalIsoHour(bundles[0].hourly[i]?.time ?? null, false, clockFormat),
        }));

      const yTicks = [maxVal, (maxVal + minVal) / 2, minVal].map((val) => ({
        y: padT + innerH - ((val - lo) / (hi - lo)) * innerH,
        label: `${Math.round(val)}°`,
      }));

      return { W, H, padL, padR, paths, xLabels, yTicks };
    }, [bundles, tempUnit, clockFormat]);

    const rainBuckets = useMemo(() => {
      const len = Math.min(24, ...bundles.map((b) => b.hourly.length));
      if (len < 3) return [];
      const indices = [0, 3, 6, 9, 12, 15, 18, 21].filter((i) => i < len);
      return indices.map((idx) => ({
        label:
          idx === 0
            ? 'Now'
            : formatLocalIsoHour(bundles[0].hourly[idx]?.time ?? null, false, clockFormat),
        values: bundles.map((b) => {
          const slice = b.hourly.slice(idx, Math.min(len, idx + 3));
          const probs = slice
            .map((h) => h.precipitationProbability)
            .filter((p): p is number => p !== null);
          return probs.length > 0 ? Math.max(...probs) : 0;
        }),
      }));
    }, [bundles, clockFormat]);

    if (!tempSeries) return null;

    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-w-[1160px]">
        {/* 24h Temperature Comparison */}
        <div className="rounded-3xl liquid-glass p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-[#F5F3EF]">
                24-Hour Temperature Curve
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Aligned from current local hour (+0h to +23h)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {bundles.map((b, idx) => (
                <span key={b.location.id} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
                  <span className={`w-2.5 h-2.5 rounded-full ${SERIES_COLORS[idx]?.bg}`} aria-hidden="true" />
                  <span className="truncate max-w-[90px]">{b.location.name}</span>
                </span>
              ))}
            </div>
          </div>

          <svg
            viewBox={`0 0 ${tempSeries.W} ${tempSeries.H}`}
            className="w-full h-40 overflow-visible"
            role="img"
            aria-label={`24-hour temperature comparison for ${bundles.map((b) => b.location.name).join(', ')}`}
          >
            {tempSeries.yTicks.map((t, i) => (
              <g key={i}>
                <line
                  x1={tempSeries.padL}
                  x2={tempSeries.W - tempSeries.padR}
                  y1={t.y}
                  y2={t.y}
                  stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'}
                  strokeDasharray="3 3"
                />
                <text
                  x={tempSeries.padL - 6}
                  y={t.y + 3}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono-num"
                >
                  {t.label}
                </text>
              </g>
            ))}

            {tempSeries.paths.map((p, idx) => {
              const color = isDark
                ? SERIES_COLORS[idx].darkStroke
                : SERIES_COLORS[idx].stroke;
              const last = p.coords[p.coords.length - 1];
              return (
                <g key={p.name}>
                  <path
                    d={p.d}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {last && (
                    <circle cx={last.x} cy={last.y} r={3.5} fill={color} />
                  )}
                </g>
              );
            })}

            {tempSeries.xLabels.map((xl, i) => (
              <text
                key={i}
                x={xl.x}
                y={tempSeries.H - 6}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono-num"
              >
                {xl.label}
              </text>
            ))}
          </svg>
        </div>

        {/* 24h Rain Probability Comparison */}
        <div className="rounded-3xl liquid-glass p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-[#F5F3EF]">
                24-Hour Rain Chance
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Peak precipitation probability per 3-hour window
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {bundles.map((b, idx) => (
                <span key={b.location.id} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
                  <span className={`w-2.5 h-2.5 rounded-sm ${SERIES_COLORS[idx]?.bg}`} aria-hidden="true" />
                  <span className="truncate max-w-[90px]">{b.location.name}</span>
                </span>
              ))}
            </div>
          </div>

          <div
            className="h-40 flex items-end justify-between gap-1.5 sm:gap-2 pt-4 pb-1"
            role="img"
            aria-label={`24-hour rain probability comparison for ${bundles.map((b) => b.location.name).join(', ')}`}
          >
            {rainBuckets.map((bucket, bIdx) => (
              <div key={bIdx} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="w-full flex-1 flex items-end justify-center gap-0.5 sm:gap-1 border-b border-slate-200/70 dark:border-white/[0.08] pb-1">
                  {bucket.values.map((pct, cIdx) => (
                    <div
                      key={cIdx}
                      title={`${bundles[cIdx].location.name}: ${Math.round(pct)}%`}
                      style={{ height: `${Math.max(4, Math.min(100, pct))}%` }}
                      className={`w-2 sm:w-2.5 rounded-t-sm transition-all ${SERIES_COLORS[cIdx]?.bg} ${
                        pct < 5 ? 'opacity-25' : 'opacity-90'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono-num text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {bucket.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
);

CompareMiniCharts.displayName = 'CompareMiniCharts';

function findBestIndices(
  values: Array<number | null>,
  prefer: 'min' | 'max'
): Set<number> {
  const valid = values
    .map((v, idx) => ({ v, idx }))
    .filter((item): item is { v: number; idx: number } => item.v !== null && Number.isFinite(item.v));
  if (valid.length < 2) return new Set();
  const target =
    prefer === 'min'
      ? Math.min(...valid.map((x) => x.v))
      : Math.max(...valid.map((x) => x.v));
  const winners = valid.filter((x) => Math.abs(x.v - target) < 0.01);
  // Don't highlight if all cities are tied
  if (winners.length === valid.length) return new Set();
  return new Set(winners.map((x) => x.idx));
}

export const CityCompare: React.FC<CityCompareProps> = ({
  primaryLocation,
  primaryBundle,
  favorites,
  recentLocations,
  prefs,
  onOpenCityInDashboard,
}) => {
  const pickNextFallback = useCallback(
    (excludeIds: string[]): GeoLocation => {
      const fromFav = favorites.find((f) => !excludeIds.includes(f.id));
      if (fromFav) return fromFav;
      const fromFallback = FALLBACK_CITIES.find((c) => !excludeIds.includes(c.id));
      return fromFallback ?? FALLBACK_CITIES[0];
    },
    [favorites]
  );

  const [cities, setCities] = useState<GeoLocation[]>(() => {
    const second =
      favorites.find((f) => f.id !== primaryLocation.id) ??
      FALLBACK_CITIES.find((c) => c.id !== primaryLocation.id) ??
      FALLBACK_CITIES[0];
    return [primaryLocation, second];
  });

  const [bundlesById, setBundlesById] = useState<Record<string, WeatherBundle>>(() =>
    primaryBundle ? { [primaryBundle.location.id]: primaryBundle } : {}
  );
  const [loadingById, setLoadingById] = useState<Record<string, boolean>>({});
  const [errorById, setErrorById] = useState<Record<string, string | null>>({});
  const [retryNonce, setRetryNonce] = useState(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  // Keep primaryBundle synced when it matches any slot
  useEffect(() => {
    if (primaryBundle) {
      setBundlesById((prev) => ({
        ...prev,
        [primaryBundle.location.id]: primaryBundle,
      }));
    }
  }, [primaryBundle]);

  // Fetch any compared city that doesn't have a fresh bundle yet
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const toFetch = cities.filter((c) => {
      if (primaryBundle && c.id === primaryLocation.id) return false;
      return !bundlesById[c.id] || retryNonce > 0;
    });

    if (toFetch.length === 0) return () => controller.abort();

    setLoadingById((prev) => {
      const next = { ...prev };
      toFetch.forEach((c) => {
        next[c.id] = true;
      });
      return next;
    });
    setErrorById((prev) => {
      const next = { ...prev };
      toFetch.forEach((c) => {
        next[c.id] = null;
      });
      return next;
    });

    Promise.allSettled(
      toFetch.map(async (loc) => {
        const res = await fetchWeatherAndAqi(loc, {
          forceRefresh: retryNonce > 0,
          signal: controller.signal,
        });
        return { id: loc.id, res };
      })
    ).then((results) => {
      if (!active) return;
      results.forEach((r, idx) => {
        const loc = toFetch[idx];
        if (r.status === 'fulfilled') {
          setBundlesById((prev) => ({ ...prev, [loc.id]: r.value.res }));
          setErrorById((prev) => ({ ...prev, [loc.id]: null }));
        } else if ((r.reason as Error)?.name !== 'AbortError') {
          setErrorById((prev) => ({
            ...prev,
            [loc.id]:
              r.reason instanceof Error
                ? r.reason.message
                : 'Unable to load city weather.',
          }));
        }
        setLoadingById((prev) => ({ ...prev, [loc.id]: false }));
      });
    });

    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cities, primaryLocation.id, retryNonce]);

  const handleSwap = () => {
    setCities((prev) => {
      if (prev.length < 2) return prev;
      const copy = [...prev];
      [copy[0], copy[1]] = [copy[1], copy[0]];
      return copy;
    });
  };

  const handleAddThirdCity = () => {
    if (cities.length >= 3) return;
    const nextCity = pickNextFallback(cities.map((c) => c.id));
    setCities((prev) => [...prev, nextCity]);
  };

  const handleRemoveCity = (index: number) => {
    if (cities.length <= 2) return;
    setCities((prev) => prev.filter((_, i) => i !== index));
  };

  const handlePickCity = (index: number, nextLoc: GeoLocation) => {
    setCities((prev) => prev.map((c, i) => (i === index ? nextLoc : c)));
  };

  const recentPool = useMemo(
    () =>
      [...favorites, ...recentLocations]
        .filter((v, i, arr) => arr.findIndex((x) => x.id === v.id) === i)
        .slice(0, 6),
    [favorites, recentLocations]
  );

  const resolvedBundles = useMemo(
    () =>
      cities
        .map((c) =>
          primaryBundle && c.id === primaryLocation.id
            ? primaryBundle
            : bundlesById[c.id] ?? null
        )
        .filter((b): b is WeatherBundle => b !== null),
    [cities, bundlesById, primaryBundle, primaryLocation.id]
  );

  const aqiScaleName = prefs.aqiScale === 'us' ? 'US EPA AQI' : 'European EAQI';
  const aqiMax = prefs.aqiScale === 'us' ? 200 : 100;

  const summaryHeadline = useMemo(() => {
    if (resolvedBundles.length < 2) return null;
    const a = resolvedBundles[0];
    const b = resolvedBundles[1];
    if (resolvedBundles.length === 2) {
      const diff =
        convertTempNumber(a.current.temperatureC, prefs.tempUnit) -
        convertTempNumber(b.current.temperatureC, prefs.tempUnit);
      if (diff === 0) {
        return `${a.location.name} and ${b.location.name} are the same temperature`;
      }
      return `${a.location.name} is ${Math.abs(diff)}°${prefs.tempUnit} ${
        diff > 0 ? 'warmer' : 'cooler'
      } than ${b.location.name}`;
    }
    const sorted = [...resolvedBundles].sort(
      (x, y) => y.current.temperatureC - x.current.temperatureC
    );
    const spread =
      convertTempNumber(sorted[0].current.temperatureC, prefs.tempUnit) -
      convertTempNumber(
        sorted[sorted.length - 1].current.temperatureC,
        prefs.tempUnit
      );
    return `${sorted[0].location.name} is warmest (${formatTemp(
      sorted[0].current.temperatureC,
      prefs.tempUnit
    )}), ${spread}°${prefs.tempUnit} warmer than ${sorted[sorted.length - 1].location.name}`;
  }, [resolvedBundles, prefs.tempUnit]);

  // Winner highlights for side-by-side matrix
  const winners = useMemo(() => {
    const winds = resolvedBundles.map((b) => b.current.windSpeedKmh);
    const vis = resolvedBundles.map((b) => b.current.visibilityMeters);
    const uvs = resolvedBundles.map((b) => b.current.uvIndex);
    const aqis = resolvedBundles.map((b) =>
      prefs.aqiScale === 'us' ? b.airQuality.usAqi : b.airQuality.europeanAqi
    );
    const rainNext24 = resolvedBundles.map((b) => {
      const probs = b.hourly
        .slice(0, 24)
        .map((h) => h.precipitationProbability)
        .filter((p): p is number => p !== null);
      return probs.length > 0 ? Math.max(...probs) : null;
    });
    return {
      calmestWind: findBestIndices(winds, 'min'),
      bestVisibility: findBestIndices(vis, 'max'),
      lowestUv: findBestIndices(uvs, 'min'),
      cleanestAir: findBestIndices(aqis, 'min'),
      driest: findBestIndices(rainNext24, 'min'),
      rainNext24,
      aqis,
    };
  }, [resolvedBundles, prefs.aqiScale]);

  const winnerCellClass =
    'bg-[#6D4AFF]/[0.08] dark:bg-[#C8F560]/[0.10] text-[#4C2BD9] dark:text-[#C8F560] font-semibold';

  return (
    <section aria-label="Compare cities" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]">
            Compare Cities
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live side-by-side weather, 24-hour curves, and air quality for up to 3 cities
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSwap}
            className="min-h-[44px] px-4 rounded-xl border liquid-glass-bar text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 hover:border-[#6D4AFF]/50 dark:hover:border-[#B8A1FF]/50 transition-colors whitespace-nowrap sky-pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Swap A / B</span>
          </button>

          {cities.length < 3 && (
            <button
              type="button"
              onClick={handleAddThirdCity}
              className="min-h-[44px] px-4 rounded-xl bg-[#6D4AFF] dark:bg-[#C8F560] text-white dark:text-[#080B13] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap sky-pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add 3rd city</span>
            </button>
          )}
        </div>
      </div>

      {/* City Cards */}
      <div
        className={`relative z-10 grid grid-cols-1 gap-5 ${
          cities.length === 3 ? 'md:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2'
        }`}
      >
        {cities.map((loc, idx) => {
          const bundle =
            primaryBundle && loc.id === primaryLocation.id
              ? primaryBundle
              : bundlesById[loc.id] ?? null;
          const loading = Boolean(loadingById[loc.id]) && !bundle;
          const error = errorById[loc.id] ?? null;
          const cond = bundle
            ? getWeatherCondition(bundle.current.weatherCode, bundle.current.isDay)
            : null;
          const clock = bundle
            ? formatCityClock(now, bundle.timezone, prefs.clockFormat)
            : null;
          const vibe = bundle ? getTodaysVibe(bundle) : null;
          const slotLabel = SERIES_COLORS[idx]?.label ?? `City ${idx + 1}`;

          return (
            <div
              key={`${idx}-${loc.id}`}
              className="relative rounded-3xl liquid-glass sky-card-interactive p-5 sm:p-6 flex flex-col gap-5 focus-within:z-30"
            >
              <div className="relative z-40">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span
                      className={`w-2 h-2 rounded-full ${SERIES_COLORS[idx]?.bg}`}
                      aria-hidden="true"
                    />
                    <span>{slotLabel}</span>
                  </div>
                  {cities.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCity(idx)}
                      aria-label={`Remove ${loc.name} from comparison`}
                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <LocationSearch
                  onSelect={(next) => handlePickCity(idx, next)}
                  recentLocations={recentPool}
                  placeholder={`Change ${slotLabel.toLowerCase()}...`}
                  label={`Search ${slotLabel}`}
                  compact
                />
              </div>

              {loading && (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-[#6D4AFF] dark:text-[#B8A1FF]" />
                  <span>Fetching live weather for {loc.name}...</span>
                </div>
              )}

              {!loading && error && !bundle && (
                <div className="py-8 text-center space-y-3">
                  <AlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
                  <p className="text-sm text-slate-700 dark:text-slate-300">{error}</p>
                  <button
                    type="button"
                    onClick={() => setRetryNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                </div>
              )}

              {!loading && bundle && cond && clock && vibe && (
                <div className="relative z-0 flex flex-col justify-between gap-5 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-[#F5F3EF] truncate">
                        {bundle.location.name}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {formatLocationSubtitle(bundle.location) || bundle.location.country} ·{' '}
                        <span className="font-mono-num">{clock.time}</span>
                      </p>
                    </div>
                    <WeatherVisual iconType={cond.iconType} size="md" />
                  </div>

                  <div className="flex items-baseline gap-4">
                    <span className="font-display text-5xl font-extrabold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
                      <AnimatedTemp celsius={bundle.current.temperatureC} unit={prefs.tempUnit} />
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-[#F5F3EF]">
                        {cond.label}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        Feels <AnimatedTemp celsius={bundle.current.apparentTemperatureC} unit={prefs.tempUnit} />
                        {bundle.daily[0] && (
                          <>
                            {' · H '}
                            <AnimatedTemp celsius={bundle.daily[0].tempMaxC} unit={prefs.tempUnit} /> / L{' '}
                            <AnimatedTemp celsius={bundle.daily[0].tempMinC} unit={prefs.tempUnit} />
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-[#6D4AFF] dark:text-[#C8F560]">Vibe: </span>
                    {vibe.headline}
                  </p>

                  <button
                    type="button"
                    onClick={() => onOpenCityInDashboard(bundle.location)}
                    className="mt-auto inline-flex items-center justify-center gap-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#B8A1FF]/50 transition-colors sky-pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                  >
                    <span>Open full forecast</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Head-to-Head Metric Matrix with Winner Highlighting */}
      {resolvedBundles.length >= 2 && (
        <>
          <div className="rounded-3xl liquid-glass p-5 sm:p-6 overflow-x-auto">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-[#F5F3EF]">
                  Side-by-Side Breakdown
                </h2>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  <Award className="w-3.5 h-3.5 text-[#6D4AFF] dark:text-[#C8F560]" aria-hidden="true" />
                  Best value highlighted
                </span>
              </div>
              {summaryHeadline && (
                <span className="text-xs font-medium text-[#6D4AFF] dark:text-[#C8F560] tabular-nums">
                  {summaryHeadline}
                </span>
              )}
            </div>

            <table className="w-full text-sm border-collapse min-w-[460px]">
              <thead>
                <tr className="border-b border-slate-100 dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 text-left font-medium">Metric</th>
                  {resolvedBundles.map((b, idx) => (
                    <th
                      key={b.location.id}
                      className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-[#F5F3EF]"
                    >
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${SERIES_COLORS[idx]?.bg}`}
                          aria-hidden="true"
                        />
                        <span>{b.location.name}</span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] tabular-nums">
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">Temperature</td>
                  {resolvedBundles.map((b) => (
                    <td
                      key={b.location.id}
                      className="py-3 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]"
                    >
                      <AnimatedTemp celsius={b.current.temperatureC} unit={prefs.tempUnit} />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">Feels like</td>
                  {resolvedBundles.map((b) => (
                    <td
                      key={b.location.id}
                      className="py-3 px-3 text-right font-mono-num text-slate-900 dark:text-[#F5F3EF]"
                    >
                      <AnimatedTemp celsius={b.current.apparentTemperatureC} unit={prefs.tempUnit} />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">24h Peak Rain</td>
                  {resolvedBundles.map((b, idx) => (
                    <td
                      key={b.location.id}
                      className={`py-3 px-3 text-right font-mono-num rounded-lg ${
                        winners.driest.has(idx)
                          ? winnerCellClass
                          : 'text-slate-900 dark:text-[#F5F3EF]'
                      }`}
                    >
                      {winners.rainNext24[idx] !== null
                        ? `${Math.round(winners.rainNext24[idx]!)}%`
                        : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">Humidity</td>
                  {resolvedBundles.map((b) => (
                    <td
                      key={b.location.id}
                      className="py-3 px-3 text-right font-mono-num text-slate-900 dark:text-[#F5F3EF]"
                    >
                      {b.current.relativeHumidity !== null
                        ? `${Math.round(b.current.relativeHumidity)}%`
                        : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">Wind speed</td>
                  {resolvedBundles.map((b, idx) => (
                    <td
                      key={b.location.id}
                      className={`py-3 px-3 text-right font-mono-num rounded-lg ${
                        winners.calmestWind.has(idx)
                          ? winnerCellClass
                          : 'text-slate-900 dark:text-[#F5F3EF]'
                      }`}
                    >
                      {formatWind(b.current.windSpeedKmh, prefs.windUnit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">UV index</td>
                  {resolvedBundles.map((b, idx) => (
                    <td
                      key={b.location.id}
                      className={`py-3 px-3 text-right font-mono-num rounded-lg ${
                        winners.lowestUv.has(idx)
                          ? winnerCellClass
                          : 'text-slate-900 dark:text-[#F5F3EF]'
                      }`}
                    >
                      {b.current.uvIndex !== null ? b.current.uvIndex.toFixed(1) : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">Visibility</td>
                  {resolvedBundles.map((b, idx) => (
                    <td
                      key={b.location.id}
                      className={`py-3 px-3 text-right font-mono-num rounded-lg ${
                        winners.bestVisibility.has(idx)
                          ? winnerCellClass
                          : 'text-slate-900 dark:text-[#F5F3EF]'
                      }`}
                    >
                      {formatVisibility(b.current.visibilityMeters, prefs.distanceUnit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">Pressure</td>
                  {resolvedBundles.map((b) => (
                    <td
                      key={b.location.id}
                      className="py-3 px-3 text-right font-mono-num text-slate-900 dark:text-[#F5F3EF]"
                    >
                      {formatPressure(b.current.pressureMslHpa, prefs.pressureUnit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">{aqiScaleName}</td>
                  {resolvedBundles.map((b, idx) => {
                    const val = winners.aqis[idx];
                    return (
                      <td
                        key={b.location.id}
                        className={`py-3 px-3 text-right font-mono-num rounded-lg ${
                          winners.cleanestAir.has(idx)
                            ? winnerCellClass
                            : 'text-slate-900 dark:text-[#F5F3EF]'
                        }`}
                      >
                        {val !== null
                          ? `${Math.round(val)} (${classifyAqi(val, prefs.aqiScale).label})`
                          : 'Unavailable'}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          {/* Mini 24h Temp & Rain Comparison Charts */}
          <CompareMiniCharts
            bundles={resolvedBundles}
            tempUnit={prefs.tempUnit}
            clockFormat={prefs.clockFormat}
            isDark={prefs.theme === 'dark'}
          />

          {/* Visual AQI Comparison Bars */}
          <div className="rounded-3xl liquid-glass p-5 sm:p-6 max-w-[1160px]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-[#F5F3EF]">
                Air Quality Comparison ({aqiScaleName})
              </h3>
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                Lower score = cleaner air
              </span>
            </div>
            <div className="space-y-3">
              {resolvedBundles.map((b, idx) => {
                const val = winners.aqis[idx];
                const info = classifyAqi(val, prefs.aqiScale);
                const pct = val !== null ? Math.min(100, Math.max(4, (val / aqiMax) * 100)) : 0;
                const isBest = winners.cleanestAir.has(idx);
                return (
                  <div key={b.location.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${SERIES_COLORS[idx]?.bg}`}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-slate-900 dark:text-[#F5F3EF] truncate">
                          {b.location.name}
                        </span>
                        {isBest && (
                          <span className="text-[10px] font-mono-num uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#6D4AFF]/10 dark:bg-[#C8F560]/15 text-[#6D4AFF] dark:text-[#C8F560]">
                            Cleanest
                          </span>
                        )}
                      </div>
                      <span className="font-mono-num text-slate-700 dark:text-slate-300 shrink-0">
                        {val !== null ? `${Math.round(val)} · ${info.label}` : 'Unavailable'}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200/70 dark:bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            info.level === 'good'
                              ? '#22C55E'
                              : info.level === 'moderate'
                                ? '#EAB308'
                                : info.level === 'sensitive'
                                  ? '#F97316'
                                  : info.level === 'unhealthy' || info.level === 'hazardous'
                                    ? '#EF4444'
                                    : '#64748B',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
};

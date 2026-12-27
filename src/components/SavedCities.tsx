import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  Clock,
  GripVertical,
  MapPin,
  Trash2,
} from 'lucide-react';
import type {
  ClockFormat,
  GeoLocation,
  HourlyPoint,
  TemperatureUnit,
  WeatherBundle,
} from '../types/weather';
import { fetchWeatherAndAqi, readCachedWeather } from '../services/openMeteo';
import {
  formatCityClock,
  formatLocationSubtitle,
  formatTemp,
  getWeatherCondition,
} from '../utils/weather';
import { LocationSearch } from './LocationSearch';
import { WeatherVisual } from './WeatherVisual';
import { AnimatedTemp } from './AnimatedNumber';

interface SavedCitiesProps {
  favorites: GeoLocation[];
  recentLocations: GeoLocation[];
  activeLocationId: string;
  tempUnit: TemperatureUnit;
  clockFormat?: ClockFormat;
  onSelectCity: (loc: GeoLocation) => void;
  onAddFavorite: (loc: GeoLocation) => void;
  onRemoveFavorite: (id: string) => void;
  onReorderFavorites: (next: GeoLocation[]) => void;
  alertsEnabled?: boolean;
  monitoredCount?: number;
  onOpenAlerts?: () => void;
}

const MiniTempSparkline: React.FC<{
  hourly: HourlyPoint[];
  cityId: string;
}> = React.memo(({ hourly, cityId }) => {
  const pathData = useMemo(() => {
    const slice = hourly.slice(0, 24);
    if (slice.length < 3) return null;
    const vals = slice.map((h) => h.temperatureC);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(1.5, max - min);
    const W = 132;
    const H = 32;
    const pad = 3;
    const pts = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (W - pad * 2);
      const y = pad + (H - pad * 2) - ((v - min) / span) * (H - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const lineD = `M${pts.join(' L')}`;
    const areaD = `${lineD} L${(W - pad).toFixed(1)},${H} L${pad},${H} Z`;
    return { W, H, lineD, areaD };
  }, [hourly]);

  if (!pathData) return null;
  const gradId = `spark-${cityId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      viewBox={`0 0 ${pathData.W} ${pathData.H}`}
      preserveAspectRatio="none"
      className="w-full h-9 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={pathData.areaD} fill={`url(#${gradId})`} className="text-[#6D4AFF] dark:text-[#C8F560]" />
      <path
        d={pathData.lineD}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-[#6D4AFF] dark:text-[#C8F560]"
      />
    </svg>
  );
});

MiniTempSparkline.displayName = 'MiniTempSparkline';

const EmptyCitiesIllustration: React.FC = () => (
  <svg
    viewBox="0 0 180 96"
    className="w-40 h-24 mx-auto text-[#6D4AFF] dark:text-[#B8A1FF]"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="132" cy="28" r="14" className="fill-[#6D4AFF]/20 dark:fill-[#C8F560]/25" />
    <circle cx="132" cy="28" r="8" className="fill-[#6D4AFF] dark:fill-[#C8F560]" />
    <path
      d="M28 66H152"
      stroke="currentColor"
      strokeOpacity="0.25"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <rect x="42" y="42" width="22" height="24" rx="4" className="fill-slate-200 dark:fill-white/10" />
    <rect x="69" y="28" width="26" height="38" rx="4" className="fill-slate-300/80 dark:fill-white/15" />
    <rect x="100" y="38" width="20" height="28" rx="4" className="fill-slate-200 dark:fill-white/10" />
    <path
      d="M48 36C48 29 54 24 61 24C67 24 72 28 73 33C79 33 83 37 83 42C83 47 79 50 74 50H48C43 50 39 46 39 42C39 38 43 36 48 36Z"
      className="fill-white/90 dark:fill-[#1A2238] stroke-[#6D4AFF]/40 dark:stroke-[#B8A1FF]/45"
      strokeWidth="1.5"
    />
  </svg>
);

export const SavedCities: React.FC<SavedCitiesProps> = ({
  favorites,
  recentLocations,
  activeLocationId,
  tempUnit,
  clockFormat = '12h',
  onSelectCity,
  onAddFavorite,
  onRemoveFavorite,
  onReorderFavorites,
  alertsEnabled = false,
  monitoredCount = 0,
  onOpenAlerts,
}) => {
  const [previews, setPreviews] = useState<Record<string, WeatherBundle>>({});
  const [now, setNow] = useState(() => new Date());
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [swipeOffsets, setSwipeOffsets] = useState<Record<string, number>>({});
  const touchStartRef = useRef<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const initial: Record<string, WeatherBundle> = {};
    const toFetch: GeoLocation[] = [];

    for (const fav of favorites) {
      const cached = readCachedWeather(fav);
      if (cached) {
        initial[fav.id] = cached;
      } else {
        toFetch.push(fav);
      }
    }
    setPreviews((prev) => ({ ...prev, ...initial }));

    if (toFetch.length > 0) {
      Promise.allSettled(
        toFetch.map((loc) => fetchWeatherAndAqi(loc, { signal: controller.signal }))
      ).then((results) => {
        if (!active) return;
        const next: Record<string, WeatherBundle> = {};
        results.forEach((res) => {
          if (res.status === 'fulfilled') {
            next[res.value.location.id] = res.value;
          }
        });
        if (Object.keys(next).length > 0) {
          setPreviews((prev) => ({ ...prev, ...next }));
        }
      });
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [favorites]);

  const moveFavorite = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= favorites.length || fromIdx === toIdx) return;
    const next = [...favorites];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onReorderFavorites(next);
  };

  const handleDropOn = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const fromIdx = favorites.findIndex((c) => c.id === draggedId);
    const toIdx = favorites.findIndex((c) => c.id === targetId);
    if (fromIdx !== -1 && toIdx !== -1) {
      moveFavorite(fromIdx, toIdx);
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleTouchStart = (id: string, e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { id, x: touch.clientX, y: touch.clientY };
  };

  const handleTouchMove = (id: string, e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch || start.id !== id) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) {
      touchStartRef.current = null;
      return;
    }
    if (dx < -8) {
      setSwipeOffsets((prev) => ({ ...prev, [id]: Math.max(-116, dx) }));
    } else if (dx > 8 && (swipeOffsets[id] ?? 0) < 0) {
      setSwipeOffsets((prev) => ({ ...prev, [id]: 0 }));
    }
  };

  const handleTouchEnd = (id: string) => {
    const offset = swipeOffsets[id] ?? 0;
    touchStartRef.current = null;
    if (offset <= -92) {
      setSwipeOffsets((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      onRemoveFavorite(id);
    } else {
      setSwipeOffsets((prev) => ({ ...prev, [id]: 0 }));
    }
  };

  return (
    <section aria-label="Saved favorite cities" className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]">
            Saved Cities
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Drag cards to reorder, swipe left on mobile to remove, or tap any city to open its live forecast.
          </p>
        </div>

        <div className="w-full sm:w-72">
          <LocationSearch
            onSelect={(loc) => onAddFavorite(loc)}
            recentLocations={recentLocations}
            placeholder="Add a city to favorites..."
            label="Add a city to favorites"
            compact
            wideDropdown
          />
        </div>
      </div>

      {onOpenAlerts && (
        <div className="rounded-2xl liquid-glass px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                alertsEnabled
                  ? 'bg-[#6D4AFF]/15 dark:bg-[#C8F560]/15 text-[#6D4AFF] dark:text-[#C8F560]'
                  : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300'
              }`}
            >
              {alertsEnabled ? (
                <BellRing className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Bell className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-[#F5F3EF]">
                {alertsEnabled
                  ? `Weather alert notifications active (${monitoredCount}/${favorites.length} cities)`
                  : 'Push alerts for saved locations'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {alertsEnabled
                  ? 'Monitoring NOAA/NWS official warnings and severe Open-Meteo conditions via Service Worker.'
                  : 'Get native browser push alerts whenever severe weather develops in your saved cities.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenAlerts}
            className={`sky-pressable min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
              alertsEnabled
                ? 'border border-slate-200 dark:border-white/12 text-slate-800 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#C8F560]/50'
                : 'bg-[#6D4AFF] dark:bg-[#C8F560] text-white dark:text-[#080B13] hover:opacity-95'
            }`}
          >
            {alertsEnabled ? 'Manage alerts' : 'Enable alerts'}
          </button>
        </div>
      )}

      {favorites.length === 0 ? (
        <div className="rounded-3xl liquid-glass p-10 text-center">
          <EmptyCitiesIllustration />
          <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-[#F5F3EF]">
            No saved cities yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Search above to pin your favorite cities here with live 24-hour temperature sparklines, or click &ldquo;Save city&rdquo; on any forecast.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {favorites.map((city, idx) => {
            const preview = previews[city.id];
            const cond = preview
              ? getWeatherCondition(preview.current.weatherCode, preview.current.isDay)
              : null;
            const tz = preview?.timezone || city.timezone || 'UTC';
            const clock = formatCityClock(now, tz, clockFormat);
            const isCurrent = city.id === activeLocationId;
            const isDragging = draggedId === city.id;
            const isDragOver = dragOverId === city.id && draggedId !== city.id;
            const swipeX = swipeOffsets[city.id] ?? 0;

            return (
              <div
                key={city.id}
                className="relative rounded-3xl overflow-hidden"
              >
                {/* Swipe-to-delete red reveal layer on touch devices */}
                {swipeX < -10 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 rounded-3xl bg-rose-500/90 flex items-center justify-end pr-6 text-white text-xs font-semibold gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{swipeX <= -92 ? 'Release to delete' : 'Swipe to delete'}</span>
                  </div>
                )}

                <div
                  draggable
                  onDragStart={(e) => {
                    setDraggedId(city.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', city.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverId !== city.id) setDragOverId(city.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverId === city.id) setDragOverId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOn(city.id);
                  }}
                  onDragEnd={() => {
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                  onTouchStart={(e) => handleTouchStart(city.id, e)}
                  onTouchMove={(e) => handleTouchMove(city.id, e)}
                  onTouchEnd={() => handleTouchEnd(city.id)}
                  style={
                    swipeX !== 0
                      ? { transform: `translateX(${swipeX}px)` }
                      : undefined
                  }
                  className={`relative rounded-3xl liquid-glass sky-card-interactive p-5 flex flex-col justify-between gap-4 transition-transform ${
                    isCurrent
                      ? 'ring-1 ring-[#6D4AFF]/55 dark:ring-[#B8A1FF]/55'
                      : ''
                  } ${isDragging ? 'opacity-50 scale-[0.98]' : ''} ${
                    isDragOver
                      ? 'ring-2 ring-[#6D4AFF] dark:ring-[#C8F560]'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        title="Drag to reorder"
                        aria-hidden="true"
                        className="mt-1 text-slate-400/70 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0 hidden sm:inline-flex"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectCity(city)}
                        className="text-left min-w-0 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] rounded-lg"
                      >
                        <div className="flex items-center gap-2">
                          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-[#F5F3EF] truncate">
                            {city.name}
                          </h2>
                          {isCurrent && (
                            <span className="text-[11px] font-medium text-[#6D4AFF] dark:text-[#C8F560] shrink-0">
                              · Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {formatLocationSubtitle(city) || city.country}
                        </p>
                        <p className="font-mono-num text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {clock.time} · {clock.dateLabel}
                        </p>
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {favorites.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveFavorite(idx, idx - 1)}
                            disabled={idx === 0}
                            aria-label={`Move ${city.name} earlier`}
                            className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white disabled:opacity-30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveFavorite(idx, idx + 1)}
                            disabled={idx === favorites.length - 1}
                            aria-label={`Move ${city.name} later`}
                            className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white disabled:opacity-30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveFavorite(city.id)}
                        aria-label={`Remove ${city.name} from favorites`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* 24h mini temperature sparkline */}
                  {preview && preview.hourly.length >= 3 && (
                    <div className="pt-1">
                      <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                        <span>24h Trend</span>
                        {preview.daily[0] && (
                          <span>
                            L <AnimatedTemp celsius={preview.daily[0].tempMinC} unit={tempUnit} /> — H{' '}
                            <AnimatedTemp celsius={preview.daily[0].tempMaxC} unit={tempUnit} />
                          </span>
                        )}
                      </div>
                      <MiniTempSparkline hourly={preview.hourly} cityId={city.id} />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectCity(city)}
                    className="flex items-end justify-between gap-3 pt-3 border-t border-slate-100 dark:border-white/[0.06] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] rounded-lg"
                  >
                    {preview && cond ? (
                      <>
                        <div className="flex items-center gap-3">
                          <WeatherVisual iconType={cond.iconType} size="md" />
                          <div>
                            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                              {cond.shortLabel}
                            </div>
                            <div className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                              Feels <AnimatedTemp celsius={preview.current.apparentTemperatureC} unit={tempUnit} />
                            </div>
                          </div>
                        </div>
                        <span className="font-display text-3xl font-extrabold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
                          <AnimatedTemp celsius={preview.current.temperatureC} unit={tempUnit} />
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Open to view live forecast
                      </span>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Locations */}
      {recentLocations.length > 0 && (
        <div className="pt-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Recent locations</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {recentLocations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => onSelectCity(loc)}
                className="flex items-center justify-between gap-2 px-4 py-3 min-h-[48px] rounded-2xl liquid-glass-sub hover:border-[#6D4AFF]/50 dark:hover:border-[#B8A1FF]/50 text-left transition-colors sky-pressable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin
                    className="w-3.5 h-3.5 shrink-0 text-[#6D4AFF] dark:text-[#B8A1FF]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-[#F5F3EF] truncate">
                      {loc.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {formatLocationSubtitle(loc) || loc.country}
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

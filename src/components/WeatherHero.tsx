import { WeatherSafetyNotice } from './WeatherSafetyNotice';
import type { WeatherSafety } from '../utils/weatherSafety';
import React, { useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck, Box, RefreshCw, AlertTriangle } from 'lucide-react';
import type {
  ClockFormat,
  SkyScene,
  TemperatureUnit,
  WeatherBundle,
  WeatherConditionInfo,
  WeatherConditionKey,
  WindUnit,
} from '../types/weather';
import {
  buildNaturalSummary,
  computeDaylightInfo,
  convertTempNumber,
  formatCityClockParts,
  formatLiveLocalIso,
  formatLocalIsoHour,
  formatLocationSubtitle,
  formatRelativeUpdated,
  formatTemp,
  formatWind,
  getMoonPhaseInfo,
  getTodaysVibe,
  getWeatherCondition,
  getWindDirectionInfo,
} from '../utils/weather';
import {
  HERO_CELESTIAL_IMAGES,
  formatSkyPhaseLabel,
  parseLocalIsoMinutes,
  resolveAtmospherePhase,
} from '../utils/atmosphere';
import { WeatherVisual } from './WeatherVisual';
import { WindDirectionIndicator } from './WindDirectionIndicator';
import { HeroHourlyTimeline } from './HeroHourlyTimeline';
import { AnimatedNumber, AnimatedTemp } from './AnimatedNumber';

/**
 * Miniature solar horizon dome arc SVG matching the Daylight window target card.
 */
const DaylightArcMini: React.FC<{ progress: number; isDaylight: boolean }> = ({
  progress,
  isDaylight,
}) => {
  const clamped = Math.max(0, Math.min(1, progress));
  // Semi-ellipse arc from (6,36) over (40,8) to (74,36)
  const angle = Math.PI * (1 - clamped);
  const cx = 40;
  const cy = 36;
  const rx = 31;
  const ry = 24;
  const sunX = cx + rx * Math.cos(angle);
  const sunY = cy - ry * Math.sin(angle);

  return (
    <svg viewBox="0 0 80 42" className="w-[74px] h-[38px] shrink-0 overflow-visible" aria-hidden="true">
      <line x1="2" y1="36" x2="78" y2="36" stroke="currentColor" strokeOpacity="0.34" strokeWidth="1.2" />
      <path
        d="M 9 36 A 31 24 0 0 1 71 36"
        stroke="currentColor"
        strokeOpacity="0.32"
        strokeWidth="1.4"
        fill="none"
      />
      <path
        d="M 3 34 Q 40 22 77 34"
        stroke="currentColor"
        strokeOpacity="0.18"
        strokeWidth="1"
        fill="none"
      />
      <circle
        cx={sunX}
        cy={sunY}
        r={isDaylight ? '6.5' : '4.5'}
        fill={isDaylight ? '#FDE68A' : 'currentColor'}
        fillOpacity={isDaylight ? '0.45' : '0.28'}
      />
      <circle
        cx={sunX}
        cy={sunY}
        r={isDaylight ? '3.4' : '2.8'}
        fill={isDaylight ? '#FBBF24' : 'currentColor'}
      />
    </svg>
  );
};

/**
 * Precision astronomical lunar disc SVG rendering the exact illuminated terminator
 * for any synodic phase (0 = New, 0.25 = First Quarter, 0.5 = Full, 0.75 = Last Quarter).
 */
const MoonPhaseIcon: React.FC<{ phase: number; southernHemisphere?: boolean }> = ({
  phase,
  southernHemisphere = false,
}) => {
  const uid = React.useId().replace(/:/g, '');
  const r = 13;
  const cx = 16;
  const cy = 16;
  const p = ((phase % 1) + 1) % 1;
  const isNew = p < 0.02 || p > 0.98;
  const isFull = Math.abs(p - 0.5) < 0.02;
  const rx = Math.max(0.01, Math.abs(Math.cos(p * 2 * Math.PI)) * r);

  let litPath = '';
  if (!isNew && !isFull) {
    if (p < 0.5) {
      const sweep = p < 0.25 ? 0 : 1;
      litPath = `M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${sweep} ${cx} ${cy - r} Z`;
    } else {
      const sweep = p < 0.75 ? 0 : 1;
      litPath = `M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${sweep} ${cx} ${cy - r} Z`;
    }
  }

  return (
    <svg viewBox="0 0 32 32" className="w-10 h-10 shrink-0" aria-hidden="true">
      <defs>
        <clipPath id={`hero-moon-clip-${uid}`}>
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
      </defs>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        className="fill-slate-700/75 dark:fill-[#1A2640] stroke-white/35"
        strokeWidth="1"
      />
      <g
        clipPath={`url(#hero-moon-clip-${uid})`}
        transform={southernHemisphere ? `translate(${cx * 2}, 0) scale(-1, 1)` : undefined}
      >
        {isFull ? (
          <circle cx={cx} cy={cy} r={r} fill="#F4F6FB" />
        ) : litPath ? (
          <path d={litPath} fill="#F4F6FB" />
        ) : null}
        {!isNew && (
          <g fill="rgba(100,116,139,0.22)">
            <circle cx="12.5" cy="12" r="2.4" />
            <circle cx="19.4" cy="15.6" r="3" />
            <circle cx="15" cy="21" r="1.9" />
          </g>
        )}
      </g>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        className="stroke-white/45"
        strokeWidth="0.9"
      />
    </svg>
  );
};

/** Two fixed-width digits that roll upward in place when the value changes. */
const RollingPair: React.FC<{ value: number }> = ({ value }) => (
  <span className="inline-flex tabular-nums" aria-hidden="true">
    <AnimatedNumber value={Math.floor(value / 10) % 10} durationMs={450} />
    <AnimatedNumber value={value % 10} durationMs={450} />
  </span>
);

/**
 * Live city clock in the hero date line: hours, minutes and (smaller) seconds
 * roll upward every second, synced to the selected city's timezone and the
 * 12h/24h preference. Isolated state so only this line re-renders per tick;
 * fixed-width tabular digits mean nothing around it shifts.
 */
const LiveCityClock: React.FC<{ timezone: string; clockFormat: ClockFormat }> = ({
  timezone,
  clockFormat,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      // Align to the next whole second so the roll lands on the tick.
      id = setTimeout(tick, 1000 - (Date.now() % 1000) + 20);
    };
    id = setTimeout(tick, 1000 - (Date.now() % 1000) + 20);
    return () => clearTimeout(id);
  }, []);

  const parts = formatCityClockParts(now, timezone, clockFormat);
  const pad = (n: number) => String(n).padStart(2, '0');
  const label = `${parts.dateLabel}, ${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}${
    parts.period ? ` ${parts.period}` : ''
  }${parts.tzAbbr ? ` ${parts.tzAbbr}` : ''}`;

  return (
    <>
      <span>{parts.dateLabel}</span>
      <span aria-hidden="true" className="opacity-55">·</span>
      <span
        role="timer"
        aria-label={label}
        className="font-mono-num font-medium sky-hero-ink whitespace-nowrap inline-flex items-baseline tabular-nums"
      >
        <RollingPair value={parts.hour} />
        <span aria-hidden="true" className="opacity-60">:</span>
        <RollingPair value={parts.minute} />
        <span aria-hidden="true" className="text-[0.8em] opacity-70 inline-flex items-baseline">
          <span className="opacity-60">:</span>
          <RollingPair value={parts.second} />
        </span>
        {parts.period && <span aria-hidden="true">&nbsp;{parts.period}</span>}
        {parts.tzAbbr && <span aria-hidden="true">&nbsp;{parts.tzAbbr}</span>}
      </span>
    </>
  );
};

interface WeatherHeroProps {
  safety?: WeatherSafety;
  bundle: WeatherBundle;
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  clockFormat?: ClockFormat;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onOpenSky3D?: () => void;
  skyScene?: SkyScene;
  skySceneOverride?: SkyScene | null;
  weatherCondition?: WeatherConditionKey;
  weatherConditionOverride?: WeatherConditionKey | null;
}

function formatCoordsCompact(lat: number, lon: number): string {
  const latHem = lat >= 0 ? 'N' : 'S';
  const lonHem = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${latHem}, ${Math.abs(lon).toFixed(2)}°${lonHem}`;
}

export const WeatherHero: React.FC<WeatherHeroProps> = ({
  safety,
  bundle,
  tempUnit,
  windUnit,
  clockFormat = '12h',
  isFavorite,
  onToggleFavorite,
  onRefresh,
  refreshing,
  onOpenSky3D,
  skyScene,
  skySceneOverride = null,
  weatherCondition,
  weatherConditionOverride = null,
}) => {
  const [now, setNow] = useState(() => new Date());

  // Local city clock ticks independently of forecast fetches
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  const liveLocalIso = formatLiveLocalIso(now, bundle.timezone) ?? bundle.current.time;
  const today = bundle.daily[0];
  const hasDaylightWindow = Boolean(today?.sunrise && today?.sunset && today.sunrise !== today.sunset);
  const sunriseLabel = formatLocalIsoHour(today?.sunrise, true, clockFormat);
  const sunsetLabel = formatLocalIsoHour(today?.sunset, true, clockFormat);
  const daylight = hasDaylightWindow
    ? computeDaylightInfo(today?.sunrise ?? null, today?.sunset ?? null, liveLocalIso, bundle.current.isDay, bundle.current.time)
    : null;
  const liveIsDay = daylight ? daylight.isDaylight : bundle.current.isDay;
  const skyPhase = resolveAtmospherePhase({
    isDay: liveIsDay,
    localMinutes: parseLocalIsoMinutes(liveLocalIso),
    sunriseMinutes: parseLocalIsoMinutes(today?.sunrise ?? null),
    sunsetMinutes: parseLocalIsoMinutes(today?.sunset ?? null),
  });
  const phaseLabel = formatSkyPhaseLabel(
    skyPhase,
    liveIsDay,
    parseLocalIsoMinutes(liveLocalIso),
    parseLocalIsoMinutes(today?.sunrise ?? null),
    parseLocalIsoMinutes(today?.sunset ?? null),
  );
  const cond = getWeatherCondition(bundle.current.weatherCode, liveIsDay);
  const summary = buildNaturalSummary(bundle, tempUnit, windUnit, liveIsDay);
  const vibe = getTodaysVibe(bundle, liveLocalIso, liveIsDay, windUnit);
  const updated = formatRelativeUpdated(bundle.fetchedAt, now.getTime());
  const subtitle = formatLocationSubtitle(bundle.location);
  const isCountryLevel =
    bundle.location.featureCode === 'PCLI' ||
    (!subtitle && bundle.location.name.toLowerCase() === bundle.location.country.toLowerCase());
  const coordsLabel = formatCoordsCompact(bundle.location.latitude, bundle.location.longitude);

  const numericTemp = convertTempNumber(bundle.current.temperatureC, tempUnit);
  const moonPhase = getMoonPhaseInfo(now, bundle.utcOffsetSeconds);
  const isSouthernHemisphere = bundle.location.latitude < 0;
  const windDir = getWindDirectionInfo(bundle.current.windDirectionDeg);

  const hourlyRainProb = bundle.current.precipitationProbability;
  const dailyRainPeak = today?.precipitationProbabilityMax ?? null;
  const showDailyPeakNote =
    hourlyRainProb !== null &&
    dailyRainPeak !== null &&
    Math.round(dailyRainPeak) !== Math.round(hourlyRainProb);

  const heroShowMoon = skySceneOverride
    ? skySceneOverride === 'night'
    : skyScene
      ? skyScene === 'night'
      : !liveIsDay;

  const effectiveCondition: WeatherConditionKey =
    weatherConditionOverride ??
    weatherCondition ??
    (cond.iconType === 'clear-day' || cond.iconType === 'clear-night'
      ? 'clear'
      : cond.iconType === 'partly-cloudy-day' || cond.iconType === 'partly-cloudy-night'
        ? 'partly-cloudy'
        : cond.iconType === 'cloudy'
          ? 'overcast'
          : cond.iconType === 'thunderstorm'
            ? 'storm'
            : cond.iconType);

  const useHero3DImage =
    effectiveCondition === 'clear' || effectiveCondition === 'partly-cloudy';

  const heroWeatherVisualType: WeatherConditionInfo['iconType'] =
    effectiveCondition === 'overcast'
      ? 'cloudy'
      : effectiveCondition === 'storm'
        ? 'thunderstorm'
        : effectiveCondition === 'fog' ||
            effectiveCondition === 'drizzle' ||
            effectiveCondition === 'rain' ||
            effectiveCondition === 'snow'
          ? effectiveCondition
          : heroShowMoon
            ? 'clear-night'
            : 'clear-day';

  return (
    <div className="space-y-5">
      <section
        aria-label="Current weather overview"
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,60fr)_minmax(0,29.5fr)] gap-5 lg:gap-[2.5%] items-stretch"
      >
        {/* Left: Asymmetric Main Liquid-Glass Hero Panel */}
        <div className="relative overflow-hidden rounded-[28px] liquid-glass-hero p-5 sm:p-7 lg:p-9 flex flex-col justify-between gap-6 transition-colors duration-500">
          {/* Oversized ambient radial glow behind sun/moon orb for true glass depth & refraction */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 top-1/2 -translate-y-1/2 w-[380px] h-[380px] sm:w-[460px] sm:h-[460px] rounded-full opacity-55 blur-3xl z-0"
            style={{
              background: liveIsDay
                ? 'radial-gradient(circle, rgba(255, 224, 130, 0.52) 0%, rgba(255, 180, 96, 0.20) 46%, rgba(255, 180, 96, 0) 74%)'
                : 'radial-gradient(circle, rgba(142, 206, 255, 0.44) 0%, rgba(124, 138, 255, 0.20) 46%, rgba(92, 118, 255, 0) 74%)',
            }}
          />
          {/* Location Header + Inline Save Chip */}
        <div className="relative z-10 min-w-0">
          <div className="flex items-center flex-wrap gap-2.5 sm:gap-3">
            <h1 className="min-w-0 max-w-full [overflow-wrap:anywhere] font-display max-[380px]:text-[clamp(1.125rem,6vw,1.5rem)] text-2xl sm:text-4xl lg:text-[clamp(2.2rem,3vw,3.3rem)] font-bold tracking-tight sky-hero-ink break-words leading-tight">
              {bundle.location.name}
            </h1>

            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={
                isFavorite
                  ? `Remove ${bundle.location.name} from favorites`
                  : `Save ${bundle.location.name} to favorites`
              }
              aria-pressed={isFavorite}
              className="h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors lg-hero-save-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              {isFavorite ? (
                <BookmarkCheck className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{isFavorite ? 'Saved' : 'Save city'}</span>
            </button>

            {bundle.location.isCurrentLocation && (
              <span className="text-xs font-medium sky-hero-muted whitespace-nowrap">
                {(bundle.location.locationAccuracyMeters ?? 0) > 5000 ? '· Approximate location' : '· Current location'}
              </span>
            )}
          </div>

          <p className="mt-1.5 text-xs sm:text-sm sky-hero-muted flex items-center flex-wrap gap-x-2 gap-y-0.5">
            {subtitle ? (
              <>
                <span className="min-w-0 max-w-full [overflow-wrap:anywhere] font-medium sky-hero-ink">{subtitle}</span>
                <span aria-hidden="true" className="opacity-55">·</span>
              </>
            ) : isCountryLevel ? (
              <>
                <span className="font-mono-num text-xs sky-hero-ink">{coordsLabel}</span>
                <span aria-hidden="true" className="opacity-55">·</span>
              </>
            ) : null}
            <LiveCityClock timezone={bundle.timezone} clockFormat={clockFormat} />
          </p>
        </div>

        {/* Middle Split: Large Gradient Temperature + Summary on Left, Glossy Weather Visual on Right */}
        <div
          className="relative z-10 flex flex-col-reverse sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-6"
          aria-live="polite"
        >
          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <div className="inline-flex items-start leading-none select-none">
                <span className="font-display font-light [font-weight:300] text-[clamp(4.4rem,8vw,9rem)] leading-[0.86] tracking-[-0.04em] sky-temp-grad tabular-nums">
                  <AnimatedNumber value={numericTemp} />
                </span>
                <span className="font-display text-[clamp(1.7rem,2.6vw,2.75rem)] font-light tracking-tight sky-hero-ink ml-1.5 mt-2 tabular-nums">
                  °{tempUnit}
                </span>
              </div>

              <div className="mt-2.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs sm:text-sm sky-hero-muted tabular-nums">
                <span>
                  Feels like{' '}
                  <strong className="font-semibold sky-hero-ink">
                    <AnimatedTemp celsius={bundle.current.apparentTemperatureC} unit={tempUnit} />
                  </strong>
                </span>
                {today && (
                  <span>
                    Today{' '}
                    <strong className="font-semibold sky-hero-ink">
                      H <AnimatedTemp celsius={today.tempMaxC} unit={tempUnit} />
                    </strong>
                    {' / '}
                    <strong className="font-semibold sky-hero-ink">
                      L <AnimatedTemp celsius={today.tempMinC} unit={tempUnit} />
                    </strong>
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 max-w-xl">
              <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                <span className="text-lg sm:text-[1.4rem] lg:text-[1.6rem] font-display font-semibold tracking-tight sky-hero-ink">
                  {cond.label}
                </span>
                <span className="text-xs sm:text-sm lg:text-base font-medium sky-hero-muted whitespace-nowrap">
                  · {phaseLabel}
                </span>
              </div>
              <p className="text-[13px] sm:text-sm lg:text-[15.5px] leading-relaxed sky-hero-ink opacity-95">
                {summary}
              </p>
              <WeatherSafetyNotice safety={safety} />
            </div>
          </div>

          {/* Glossy 3D Glass Sun / Moon Icon — Floating Right Half */}
          <div className="shrink-0 self-center lg:pr-[1.5vw]">
            {useHero3DImage ? (
              <img
                src={heroShowMoon ? HERO_CELESTIAL_IMAGES.moon : HERO_CELESTIAL_IMAGES.sun}
                alt={heroShowMoon ? '3D Moon weather icon' : '3D Sun weather icon'}
                decoding="async"
                className={`w-[140px] h-[140px] sm:w-[196px] sm:h-[196px] lg:w-[clamp(220px,20vw,330px)] lg:h-[clamp(220px,20vw,330px)] object-contain select-none ${heroShowMoon ? 'sky-moon-float' : 'sky-sun-rotate'} ${
                  heroShowMoon
                    ? '[filter:drop-shadow(0_0_28px_rgba(130,200,255,0.45))]'
                    : '[filter:drop-shadow(0_0_28px_rgba(255,220,140,0.45))]'
                }`}
              />
            ) : (
              <WeatherVisual
                iconType={heroWeatherVisualType}
                size="hero"
                className="w-[140px] h-[140px] sm:w-[196px] sm:h-[196px] lg:w-[clamp(220px,20vw,330px)] lg:h-[clamp(220px,20vw,330px)] sky-float-6s"
              />
            )}
          </div>
        </div>

        {/* Bottom Double-Layered Sub-Cards: Daylight Window & Moon Phase */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          {hasDaylightWindow && daylight && (
            <div className="relative">
              <div aria-hidden="true" className="lg-sub-sheet rounded-2xl" />
              <div
                aria-label={`Daylight window: sunrise at ${sunriseLabel}, sunset at ${sunsetLabel}, ${daylight.durationLabel} of daylight`}
                className="relative z-10 rounded-2xl liquid-glass-sub px-4 py-3.5 flex items-center justify-between gap-3 h-full"
              >
                <div className="min-w-0">
                  <div className="text-[11.5px] font-medium sky-hero-muted">
                    Daylight window
                  </div>
                  <div className="mt-0.5 text-sm sm:text-[15px] font-semibold sky-hero-ink truncate">
                    {daylight.durationLabel !== 'Unavailable'
                      ? `${daylight.durationLabel} of light`
                      : 'Local solar cycle'}
                  </div>
                  <div className="mt-0.5 font-mono-num text-[10.5px] sky-hero-subtle whitespace-nowrap">
                    {sunriseLabel} – {sunsetLabel}
                  </div>
                </div>
                <div className="sky-hero-ink shrink-0">
                  <DaylightArcMini
                    progress={daylight.progress}
                    isDaylight={daylight.isDaylight}
                  />
                </div>
              </div>
            </div>
          )}

          <div className={`relative ${hasDaylightWindow && daylight ? '' : 'sm:col-span-2'}`}>
            <div aria-hidden="true" className="lg-sub-sheet rounded-2xl" />
            <div
              aria-label={`Moon phase: ${moonPhase.name}, ${moonPhase.illuminationPct}% illuminated. ${moonPhase.description}`}
              className="relative z-10 rounded-2xl liquid-glass-sub px-4 py-3.5 flex items-center justify-between gap-3 h-full"
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium sky-hero-muted">
                  Moon phase
                </div>
                <div className="mt-0.5 text-sm sm:text-[15px] font-semibold sky-hero-ink truncate">
                  {moonPhase.name} · {moonPhase.illuminationPct}% lit
                </div>
                <div className="mt-0.5 text-[10.5px] sky-hero-subtle truncate">
                  {moonPhase.description}
                </div>
              </div>
              <MoonPhaseIcon
                phase={moonPhase.phase}
                southernHemisphere={isSouthernHemisphere}
              />
            </div>
          </div>
        </div>

        {/* Quiet Attribution & Refresh Strip */}
        <div className="relative z-10 flex items-center justify-between flex-wrap gap-3 pt-3 border-t sky-hero-rule text-[11.5px] sky-hero-muted">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
            {(updated.isStale || bundle.fromCache) && (
              <span className="inline-flex items-center gap-1 font-medium sky-hero-ink">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                {updated.isStale ? 'Cached snapshot · ' : 'Cached · '}
              </span>
            )}
            <span>{updated.text}</span>
            <span aria-hidden="true">·</span>
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-current/40 underline-offset-2 hover:opacity-100 transition-opacity"
            >
              Data by Open-Meteo
            </a>
          </div>

          <div className="flex items-center gap-3">
            {onOpenSky3D && (
              <button
                type="button"
                onClick={onOpenSky3D}
                className="inline-flex items-center gap-1.5 text-xs font-medium sky-hero-ink hover:opacity-80 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded px-1.5 py-1"
              >
                <Box className="w-3.5 h-3.5" aria-hidden="true" />
                <span>3D Sky</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 text-xs font-medium sky-hero-ink hover:opacity-80 transition-opacity disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded px-1.5 py-1"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right: Liquid-Glass Readout + Next 6 Hours Panel */}
      <div className="relative flex flex-col">
        <div aria-hidden="true" className="hidden sm:block lg-tilt-sheet rounded-[28px]" />
        <div className="relative z-10 flex-1 rounded-[28px] lg-panel-glass p-5 sm:p-6 lg:p-7 flex flex-col gap-5">
          {/* Top 3 Horizontal Metrics — Clearly Readable Labels & Bold Values */}
          <dl className="shrink-0 flex flex-col divide-y sky-hero-rule">
            <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
              <dt className="text-[13px] lg:text-[14px] font-medium sky-hero-muted">Wind (now)</dt>
              <dd className="flex items-center gap-2 font-mono-num text-[14px] lg:text-[15px] font-bold sky-hero-ink">
                <span className="whitespace-nowrap">
                  {formatWind(bundle.current.windSpeedKmh, windUnit)}
                </span>
                {windDir.available && (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold sky-hero-muted">
                    <WindDirectionIndicator
                      degrees={bundle.current.windDirectionDeg}
                      variant="compact"
                    />
                    <span>{windDir.compass}</span>
                  </span>
                )}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[13px] lg:text-[14px] font-medium sky-hero-muted">Humidity (now)</dt>
              <dd className="font-mono-num text-[14px] lg:text-[15px] font-bold sky-hero-ink">
                {bundle.current.relativeHumidity !== null
                  ? `${Math.round(bundle.current.relativeHumidity)}%`
                  : '—'}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
              <dt className="text-[13px] lg:text-[14px] font-medium sky-hero-muted">
                {hourlyRainProb !== null ? 'Rain (this hour)' : 'Rain (today peak)'}
              </dt>
              <dd className="font-mono-num text-[14px] lg:text-[15px] font-bold sky-hero-ink whitespace-nowrap">
                {hourlyRainProb !== null
                  ? `${Math.round(hourlyRainProb)}%`
                  : dailyRainPeak !== null
                    ? `${Math.round(dailyRainPeak)}%`
                    : '—'}
                {showDailyPeakNote && (
                  <span className="font-medium sky-hero-muted">
                    {' '}· Peak {Math.round(dailyRainPeak!)}%
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {/* Next 6 Hours Glass Timeline */}
          <HeroHourlyTimeline
            hourly={bundle.hourly}
            current={bundle.current}
            tempUnit={tempUnit}
          />
        </div>
      </div>
      </section>

      {/* Today's Vibe — Clean Standalone Liquid-Glass Card Outside & Below Hero Grid */}
      <section
        aria-label="Today's weather outlook"
        className="relative overflow-hidden rounded-[28px] lg-panel-glass px-5 py-4 sm:px-7 sm:py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs sky-hero-muted">
            <span className="font-semibold sky-hero-ink">Today&apos;s Vibe</span>
            <span aria-hidden="true" className="opacity-55">·</span>
            <span>{vibe.toneLabel}</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight sky-hero-ink leading-snug">
            {vibe.headline}
          </h2>
          <p className="text-xs sm:text-sm leading-relaxed sky-hero-muted max-w-3xl">
            {vibe.subline}
          </p>
          <WeatherSafetyNotice safety={safety} />
        </div>
      </section>
    </div>
  );
};

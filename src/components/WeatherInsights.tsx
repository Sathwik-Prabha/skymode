import { formatAlertTimestamp } from '../utils/alerts';
import React from 'react';
import {
  Activity,
  Droplets,
  Eye,
  Gauge,
  Minus,
  Sun,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Wind,
} from 'lucide-react';
import type {
  AqiScale,
  ClockFormat,
  DistanceUnit,
  PressureUnit,
  TemperatureUnit,
  WeatherBundle,
  WindUnit,
} from '../types/weather';
import {
  calculateDewPointC,
  classifyUv,
  computePressureTrend,
  formatPressure,
  formatTemp,
  formatVisibility,
  formatWind,
  getWindDirectionInfo,
} from '../utils/weather';
import { useAirQuality } from '../hooks/useAirQuality';
import { WindDirectionIndicator } from './WindDirectionIndicator';
import { ClimateAnomaliesCard } from './ClimateAnomaliesCard';
import { SolarTransit } from './SolarTransit';

interface WeatherInsightsProps {
  bundle: WeatherBundle;
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  pressureUnit: PressureUnit;
  distanceUnit: DistanceUnit;
  aqiScale: AqiScale;
  clockFormat?: ClockFormat;
  onChangeAqiScale: (scale: AqiScale) => void;
  section?: 'all' | 'highlights' | 'metrics';
}

const AQI_LEVEL_COLORS: Record<string, string> = {
  good: 'text-emerald-600 dark:text-[#C8F560]',
  moderate: 'text-amber-600 dark:text-amber-300',
  sensitive: 'text-orange-600 dark:text-orange-400',
  unhealthy: 'text-rose-600 dark:text-rose-400',
  'very-unhealthy': 'text-purple-600 dark:text-purple-400',
  hazardous: 'text-red-700 dark:text-red-400',
  unknown: 'text-slate-500 dark:text-slate-400',
};

export const WeatherInsights: React.FC<WeatherInsightsProps> = ({
  bundle,
  tempUnit,
  windUnit,
  pressureUnit,
  distanceUnit,
  aqiScale,
  clockFormat = '12h',
  onChangeAqiScale,
  section = 'all',
}) => {
  const { current, airQuality, daily, hourly } = bundle;
  const today = daily[0];

  // AQI calculations via dedicated useAirQuality hook
  const derivedAqi = useAirQuality(airQuality, aqiScale);
  const aqiVal = derivedAqi.value;
  const aqiInfo = derivedAqi.category;
  const aqiPct = derivedAqi.meterPct;

  // UV calculations
  const uvVal = current.uvIndex;
  const uvInfo = classifyUv(uvVal);
  const uvPct = uvVal !== null ? Math.min(100, (uvVal / 11) * 100) : 0;
  const uvArcLength = 100.53; // semicircle r=32
  const uvArcOffset = uvArcLength * (1 - uvPct / 100);

  // Wind calculations
  const windDir = getWindDirectionInfo(current.windDirectionDeg);

  // Humidity & Dew Point
  const humidity = current.relativeHumidity;
  const dewPointC = calculateDewPointC(current.temperatureC, humidity);
  const humidityLabel =
    humidity === null
      ? 'Unavailable'
      : humidity < 30
        ? 'Dry air'
        : humidity <= 60
          ? 'Comfortable'
          : humidity <= 75
            ? 'Slightly humid'
            : 'Humid';

  // Pressure
  const pressure = current.pressureMslHpa;
  const pressureTrend = computePressureTrend(hourly);
  const pressurePct =
    pressure !== null ? Math.max(5, Math.min(95, ((pressure - 980) / (1045 - 980)) * 100)) : 50;

  // Visibility
  const visMeters = current.visibilityMeters;
  const visKm = visMeters !== null ? visMeters / 1000 : null;
  const visTier =
    visKm === null ? 0 : visKm >= 16 ? 5 : visKm >= 10 ? 4 : visKm >= 6 ? 3 : visKm >= 2 ? 2 : 1;
  const visLabel =
    visKm === null
      ? 'Unavailable'
      : visKm >= 16
        ? 'Crystal clear view'
        : visKm >= 10
          ? 'Clear visibility'
          : visKm >= 5
            ? 'Light haze'
            : 'Reduced visibility';

  // Feels like delta
  const deltaC = current.apparentTemperatureC - current.temperatureC;
  const feelsNote =
    Math.abs(deltaC) < 1.2
      ? 'Close to actual air temperature.'
      : deltaC > 0
        ? 'Humidity or sunlight makes it feel warmer.'
        : 'Wind makes it feel cooler than air temperature.';

  const cardCls =
    'rounded-3xl liquid-glass sky-card-interactive p-5 flex flex-col justify-between gap-4';

  const showHighlights = section === 'all' || section === 'highlights';
  const showMetrics = section === 'all' || section === 'metrics';

  const containerCls =
    section === 'highlights'
      ? 'flex flex-col gap-4 h-full'
      : section === 'metrics'
        ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
        : 'grid grid-cols-1 sm:grid-cols-2 gap-4';

  const sectionLabel =
    section === 'highlights'
      ? 'Air quality and climate anomalies'
      : section === 'metrics'
        ? 'Atmospheric conditions and solar cycle'
        : 'Detailed weather insights';

  return (
    <section aria-label={sectionLabel} className={containerCls}>
      {showHighlights && (
        <>
          {/* 1. Air Quality Index */}
          <article className={`${cardCls} ${section === 'all' ? 'sm:col-span-2' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Activity className="w-4 h-4 text-[#6D4AFF] dark:text-[#B8A1FF]" aria-hidden="true" />
            <span>Air quality health category</span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-700 dark:text-slate-300">{aqiInfo.scaleName}</span>
          </div>

          <div
            role="group"
            aria-label="Select air quality index scale"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => onChangeAqiScale('us')}
              aria-pressed={aqiScale === 'us'}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                aqiScale === 'us'
                  ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#F5F3EF]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              US EPA
            </button>
            <button
              type="button"
              onClick={() => onChangeAqiScale('eu')}
              aria-pressed={aqiScale === 'eu'}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                aqiScale === 'eu'
                  ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#F5F3EF]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              EU EAQI
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Open-Meteo / CAMS model estimate for {bundle.location.name}.
            Valid at {bundle.airQuality.time ? formatAlertTimestamp(bundle.airQuality.time, bundle.timezone) : 'an unreported time'}.
            Model issuance and expiry are not supplied.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-7">
            <div className="flex items-baseline gap-3">
              <span className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
                {aqiVal !== null ? Math.round(aqiVal) : '—'}
              </span>
              <span className={`text-sm font-semibold ${AQI_LEVEL_COLORS[aqiInfo.level]}`}>
                {aqiInfo.label}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">({aqiInfo.scaleRange})</span>
            </div>

            {/* Segmented Gradient AQI Meter */}
            <div className="mt-3 relative h-2 rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 via-orange-500 to-rose-600 overflow-visible">
              {aqiVal !== null && (
                <div
                  aria-hidden="true"
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white dark:bg-[#0B0F1A] border-[2.5px] border-slate-900 dark:border-white shadow"
                  style={{ left: `${aqiPct}%` }}
                />
              )}
            </div>

            <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {aqiInfo.guidance}
            </p>
          </div>

          <dl className="md:col-span-5 grid grid-cols-2 gap-2.5 text-xs border-t md:border-t-0 md:border-l border-slate-100 dark:border-white/[0.06] pt-3 md:pt-0 md:pl-4">
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">PM2.5</dt>
              <dd className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                {airQuality.pm25 !== null ? `${airQuality.pm25.toFixed(1)} µg/m³` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">PM10</dt>
              <dd className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                {airQuality.pm10 !== null ? `${airQuality.pm10.toFixed(1)} µg/m³` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">Ozone (O₃)</dt>
              <dd className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                {airQuality.ozone !== null ? `${Math.round(airQuality.ozone)} µg/m³` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">NO₂</dt>
              <dd className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                {airQuality.nitrogenDioxide !== null ? `${airQuality.nitrogenDioxide.toFixed(1)} µg/m³` : '—'}
              </dd>
            </div>
          </dl>
        </div>
      </article>

          {/* 2. Climate Anomalies vs 1991–2020 Historical Normals */}
          <ClimateAnomaliesCard
            bundle={bundle}
            tempUnit={tempUnit}
            distanceUnit={distanceUnit}
            className={section === 'all' ? 'sm:col-span-2' : 'flex-1'}
          />
        </>
      )}

      {showMetrics && (
        <>
          {/* 3. Wind Speed & Compass Rose */}
          <article className={cardCls}>
            <div className="flex items-center justify-between flex-wrap gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5 shrink-0">
                <Wind className="w-4 h-4 text-sky-500 dark:text-[#5CE1E6]" aria-hidden="true" />
                Wind (now)
              </span>
              <span className="font-mono-num truncate">
                {windDir.available ? `From ${windDir.compass} · ${windDir.degrees}°` : 'Direction unavailable'}
              </span>
            </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
              {formatWind(current.windSpeedKmh, windUnit)}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Gusts {formatWind(current.windGustsKmh, windUnit)}
            </div>
            {windDir.available && (
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {windDir.cardinalName} wind
              </div>
            )}
          </div>

          <WindDirectionIndicator degrees={current.windDirectionDeg} variant="dial" />
        </div>
      </article>

      {/* 3. UV Index with radial arc gauge */}
      <article className={cardCls}>
        <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Sun className="w-4 h-4 text-amber-500 dark:text-amber-300" aria-hidden="true" />
            UV Index (now)
          </span>
          <span className="font-mono-num">
            Peak {today?.uvIndexMax !== null && today?.uvIndexMax !== undefined ? today.uvIndexMax.toFixed(1) : '—'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
                {uvVal !== null ? uvVal.toFixed(1) : '—'}
              </span>
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{uvInfo.label}</span>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{uvInfo.tip}</p>
          </div>

          <svg viewBox="0 0 84 52" className="w-20 h-12 shrink-0 overflow-visible" aria-hidden="true">
            <defs>
              <linearGradient id="uvGaugeGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#34D399" />
                <stop offset="45%" stopColor="#FBBF24" />
                <stop offset="75%" stopColor="#F97316" />
                <stop offset="100%" stopColor="#D946EF" />
              </linearGradient>
            </defs>
            <path
              d="M 10 44 A 32 32 0 0 1 74 44"
              fill="none"
              className="stroke-slate-200 dark:stroke-white/12"
              strokeWidth="7"
              strokeLinecap="round"
            />
            {uvVal !== null && (
              <path
                d="M 10 44 A 32 32 0 0 1 74 44"
                fill="none"
                stroke="url(#uvGaugeGrad)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={uvArcLength}
                strokeDashoffset={uvArcOffset}
              />
            )}
            <text
              x="42"
              y="42"
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
            >
              0–11+
            </text>
          </svg>
        </div>
      </article>

      {/* 4. Humidity */}
      <article className={cardCls}>
        <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Droplets className="w-4 h-4 text-sky-500 dark:text-[#5CE1E6]" aria-hidden="true" />
            Humidity (now)
          </span>
          <span>{humidityLabel}</span>
        </div>

        <div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
            {humidity !== null ? `${Math.round(humidity)}%` : 'Unavailable'}
          </div>
          <div className="mt-3 grid grid-cols-10 gap-1" aria-hidden="true">
            {Array.from({ length: 10 }, (_, idx) => {
              const filled = humidity !== null && (idx + 1) * 10 <= humidity + 5;
              return (
                <div
                  key={idx}
                  className={`h-2 rounded-xs transition-colors ${
                    filled ? 'bg-sky-500 dark:bg-[#5CE1E6]' : 'bg-slate-100 dark:bg-white/[0.08]'
                  }`}
                />
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Dew point {dewPointC !== null ? formatTemp(dewPointC, tempUnit) : '—'}
          </p>
        </div>
      </article>

      {/* 5. Feels Like */}
      <article className={cardCls}>
        <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Thermometer className="w-4 h-4 text-orange-500 dark:text-[#FF9E6D]" aria-hidden="true" />
            Feels Like
          </span>
          <span className="font-mono-num">
            Actual {formatTemp(current.temperatureC, tempUnit)}
          </span>
        </div>

        <div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
            {formatTemp(current.apparentTemperatureC, tempUnit)}
          </div>
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{feelsNote}</p>
        </div>
      </article>

      {/* 6. Atmospheric Pressure with directional trend arrow */}
      <article className={cardCls}>
        <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Gauge className="w-4 h-4 text-[#6D4AFF] dark:text-[#B8A1FF]" aria-hidden="true" />
            Pressure
          </span>
          <span className="inline-flex items-center gap-1 font-mono-num text-slate-700 dark:text-slate-200">
            {pressureTrend === 'Rising' ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500 dark:text-[#C8F560]" aria-hidden="true" />
            ) : pressureTrend === 'Falling' ? (
              <TrendingDown className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300" aria-hidden="true" />
            ) : (
              <Minus className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{pressureTrend}</span>
          </span>
        </div>

        <div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
            {formatPressure(pressure, pressureUnit)}
          </div>
          <div className="mt-3 relative h-2 rounded-full bg-slate-100 dark:bg-white/[0.08]">
            <div
              className="absolute top-0 bottom-0 left-0 rounded-full bg-gradient-to-r from-[#5CE1E6] to-[#B8A1FF]"
              style={{ width: `${pressurePct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Low</span>
            <span>Mean sea level</span>
            <span>High</span>
          </div>
        </div>
      </article>

      {/* 7. Visibility */}
      <article className={cardCls}>
        <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Eye className="w-4 h-4 text-slate-500 dark:text-slate-300" aria-hidden="true" />
            Visibility (now)
          </span>
          <span>{visTier > 0 ? `${visTier}/5` : '—'}</span>
        </div>

        <div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
            {formatVisibility(visMeters, distanceUnit)}
          </div>
          <div className="mt-3 flex items-end gap-1.5 h-5" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((tier) => (
              <div
                key={tier}
                style={{ height: `${tier * 20}%` }}
                className={`flex-1 rounded-xs ${
                  tier <= visTier
                    ? 'bg-[#6D4AFF] dark:bg-[#B8A1FF]'
                    : 'bg-slate-100 dark:bg-white/[0.08]'
                }`}
              />
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{visLabel}</p>
        </div>
      </article>

      {/* 8. Solar Transit Visual Arc (Wide anchor) */}
      <SolarTransit bundle={bundle} clockFormat={clockFormat} className="sm:col-span-2" />
        </>
      )}
    </section>
  );
};

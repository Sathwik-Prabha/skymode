import React, { useMemo, useState } from 'react';
import { Droplets, Sunrise, Sunset, Wind } from 'lucide-react';
import type {
  ClockFormat,
  DailyPoint,
  HourlyPoint,
  TemperatureUnit,
  WindUnit,
} from '../types/weather';
import {
  convertTempNumber,
  formatLocalIsoHour,
  formatTemp,
  formatWind,
  getWeatherCondition,
} from '../utils/weather';
import { WeatherVisual } from './WeatherVisual';

interface HourlyForecastProps {
  hourly: HourlyPoint[];
  daily?: DailyPoint[];
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  clockFormat?: ClockFormat;
}

interface SolarMarker {
  type: 'sunrise' | 'sunset';
  iso: string;
  label: string;
  hourIndex: number;
}

function getHourKey(iso: string | null | undefined): string | null {
  if (!iso || !iso.includes('T')) return null;
  return iso.slice(0, 13); // "YYYY-MM-DDTHH"
}

export const HourlyForecast: React.FC<HourlyForecastProps> = React.memo(
  ({ hourly, daily = [], tempUnit, windUnit, clockFormat = '12h' }) => {
    const [mode, setMode] = useState<'timeline' | 'chart'>('timeline');
    const [selectedIdx, setSelectedIdx] = useState(0);

    const safeIdx = Math.min(selectedIdx, Math.max(0, hourly.length - 1));
    const selected = hourly[safeIdx] ?? null;

    // Map sunrise/sunset events from today & tomorrow onto matching hourly slots
    const solarMarkers = useMemo<SolarMarker[]>(() => {
      if (hourly.length === 0 || daily.length === 0) return [];
      const hourIndexByKey = new Map<string, number>();
      hourly.forEach((h, idx) => {
        const key = getHourKey(h.time);
        if (key) hourIndexByKey.set(key, idx);
      });

      const markers: SolarMarker[] = [];
      for (const day of daily.slice(0, 2)) {
        if (day.sunrise) {
          const key = getHourKey(day.sunrise);
          if (key && hourIndexByKey.has(key)) {
            markers.push({
              type: 'sunrise',
              iso: day.sunrise,
              label: formatLocalIsoHour(day.sunrise, true, clockFormat),
              hourIndex: hourIndexByKey.get(key)!,
            });
          }
        }
        if (day.sunset) {
          const key = getHourKey(day.sunset);
          if (key && hourIndexByKey.has(key)) {
            markers.push({
              type: 'sunset',
              iso: day.sunset,
              label: formatLocalIsoHour(day.sunset, true, clockFormat),
              hourIndex: hourIndexByKey.get(key)!,
            });
          }
        }
      }
      return markers;
    }, [hourly, daily, clockFormat]);

    const solarByIndex = useMemo(() => {
      const map = new Map<number, SolarMarker>();
      for (const m of solarMarkers) {
        map.set(m.hourIndex, m);
      }
      return map;
    }, [solarMarkers]);

    const chartGeometry = useMemo(() => {
      if (hourly.length < 2) return null;
      const width = 920;
      const height = 228;
      const padLeft = 46;
      const padRight = 22;
      const padTop = 30;
      const padBottom = 38;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      const temps = hourly.map((h) => convertTempNumber(h.temperatureC, tempUnit));
      const minT = Math.min(...temps);
      const maxT = Math.max(...temps);
      const span = Math.max(4, maxT - minT);
      const yMin = Math.floor(minT - span * 0.18);
      const yMax = Math.ceil(maxT + span * 0.18);
      const ySpan = Math.max(1, yMax - yMin);

      const points = hourly.map((h, i) => {
        const tVal = temps[i];
        const x = padLeft + (i / (hourly.length - 1)) * plotW;
        const y = padTop + ((yMax - tVal) / ySpan) * plotH;
        const rainPct = h.precipitationProbability;
        const rainBarH = rainPct === null ? 0 : (rainPct / 100) * (plotH * 0.42);
        return { x, y, tVal, rainPct, rainBarH, hour: h, index: i };
      });

      let linePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i];
        const p1 = points[i + 1];
        const cx = ((p0.x + p1.x) / 2).toFixed(1);
        linePath += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }

      const baseLineY = padTop + plotH;
      const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${baseLineY.toFixed(1)} L ${points[0].x.toFixed(1)} ${baseLineY.toFixed(1)} Z`;

      const yTicks = [yMax, Math.round((yMax + yMin) / 2), yMin].map((val) => ({
        val,
        y: padTop + ((yMax - val) / ySpan) * plotH,
      }));

      return {
        width,
        height,
        padLeft,
        padRight,
        padTop,
        padBottom,
        baseLineY,
        points,
        linePath,
        areaPath,
        yTicks,
      };
    }, [hourly, tempUnit]);

    if (hourly.length === 0) {
      return (
        <section aria-label="24-hour forecast" className="rounded-3xl liquid-glass p-6">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-[#F5F3EF]">
            24-Hour Forecast
          </h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Hourly forecast telemetry is temporarily unavailable for this location.
          </p>
        </section>
      );
    }

    return (
      <section aria-label="24-hour forecast" className="rounded-3xl liquid-glass-focal p-4 sm:p-6">
        {/* Header & Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]">
              24-Hour Forecast
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Hourly model readings · select any hour for feels-like, wind, and rain chance
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Hourly forecast display mode"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'timeline'}
              onClick={() => setMode('timeline')}
              className={`sky-pressable min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
                mode === 'timeline'
                  ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#C8F560] shadow-xs font-semibold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Hourly strip
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'chart'}
              onClick={() => setMode('chart')}
              className={`sky-pressable min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
                mode === 'chart'
                  ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#C8F560] shadow-xs font-semibold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Temp &amp; rain chart
            </button>
          </div>
        </div>

        {/* Mode 1: Horizontal Snap Scrollable Cards with Sunrise/Sunset Markers */}
        {mode === 'timeline' && (
          <div
            className="sky-scroll flex items-stretch gap-2.5 overflow-x-auto snap-x snap-mandatory pb-2 -mx-1 px-1"
            role="list"
            aria-label="Hourly weather timeline"
          >
            {hourly.map((hour, idx) => {
              const cond = getWeatherCondition(hour.weatherCode, hour.isDay);
              const isSelected = idx === safeIdx;
              const timeLabel = idx === 0 ? 'Now' : formatLocalIsoHour(hour.time, false, clockFormat);
              const precip = hour.precipitationProbability;
              const solar = solarByIndex.get(idx);

              return (
                <React.Fragment key={hour.time}>
                  <button
                    type="button"
                    role="listitem"
                    onClick={() => setSelectedIdx(idx)}
                    aria-pressed={isSelected}
                    aria-label={`${timeLabel}: ${formatTemp(hour.temperatureC, tempUnit)}, ${cond.label}, ${precip !== null ? `${Math.round(precip)}% precipitation probability` : 'precipitation probability unavailable'}`}
                    className={`sky-pressable snap-start shrink-0 w-[78px] sm:w-[86px] rounded-2xl py-3.5 px-2 flex flex-col items-center justify-between gap-2.5 border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
                      isSelected
                        ? 'border-[#6D4AFF]/55 dark:border-[#C8F560]/60 bg-[#6D4AFF]/[0.07] dark:bg-[#C8F560]/[0.10]'
                        : 'border-slate-200/75 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.025] hover:border-slate-300 dark:hover:border-white/15'
                    }`}
                  >
                    <span
                      className={`font-mono-num text-[11px] font-medium whitespace-nowrap ${
                        idx === 0
                          ? 'text-[#6D4AFF] dark:text-[#C8F560] font-semibold'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {timeLabel}
                    </span>

                    <WeatherVisual iconType={cond.iconType} size="sm" />

                    <span className="font-display text-base font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums">
                      {formatTemp(hour.temperatureC, tempUnit)}
                    </span>

                    <span className="font-mono-num text-[11px] text-sky-600 dark:text-[#5CE1E6] flex items-center gap-0.5 min-h-[16px]">
                      {precip === null ? (
                        <span className="text-slate-400 dark:text-slate-600">—</span>
                      ) : precip > 0 ? (
                        <>
                          <Droplets className="w-2.5 h-2.5" aria-hidden="true" />
                          <span>{Math.round(precip)}%</span>
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-600">0%</span>
                      )}
                    </span>
                  </button>

                  {solar && (
                    <div
                      role="listitem"
                      aria-label={`${solar.type === 'sunrise' ? 'Sunrise' : 'Sunset'} at ${solar.label}`}
                      className="snap-start shrink-0 w-[76px] sm:w-[84px] rounded-2xl py-3.5 px-2 flex flex-col items-center justify-between gap-2 border border-amber-400/35 dark:border-amber-300/25 bg-amber-50/75 dark:bg-amber-400/[0.08]"
                    >
                      <span className="font-mono-num text-[10px] font-semibold text-amber-700 dark:text-amber-200 whitespace-nowrap">
                        {solar.label}
                      </span>
                      {solar.type === 'sunrise' ? (
                        <Sunrise className="w-6 h-6 text-amber-500 dark:text-amber-300" aria-hidden="true" />
                      ) : (
                        <Sunset className="w-6 h-6 text-orange-500 dark:text-orange-300" aria-hidden="true" />
                      )}
                      <span className="text-xs font-semibold text-slate-900 dark:text-[#F5F3EF]">
                        {solar.type === 'sunrise' ? 'Sunrise' : 'Sunset'}
                      </span>
                      <span className="text-[10px] text-amber-700/80 dark:text-amber-200/75">
                        Solar
                      </span>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {/* Mode 2: Interactive Accessible SVG Temperature & Precipitation Chart (capped width on wide screens) */}
        {mode === 'chart' && chartGeometry && (
          <div className="sky-scroll overflow-x-auto pb-1">
            <div className="min-w-[600px] max-w-[1160px] mx-auto">
              <svg
                viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                role="img"
                aria-label={`24-hour temperature curve in degrees ${tempUnit} and precipitation probability bars`}
                className="w-full h-auto overflow-visible"
              >
                <defs>
                  <linearGradient id="skymodeTempArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#B8A1FF" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="#B8A1FF" stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id="skymodeTempStroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#5CE1E6" />
                    <stop offset="50%" stopColor="#B8A1FF" />
                    <stop offset="100%" stopColor="#C8F560" />
                  </linearGradient>
                </defs>

                {/* Horizontal Gridlines & Y-Axis Labels */}
                {chartGeometry.yTicks.map((tick) => (
                  <g key={tick.val}>
                    <line
                      x1={chartGeometry.padLeft}
                      x2={chartGeometry.width - chartGeometry.padRight}
                      y1={tick.y}
                      y2={tick.y}
                      className="stroke-slate-200 dark:stroke-white/[0.08]"
                      strokeDasharray="3 4"
                      strokeWidth="1"
                    />
                    <text
                      x={chartGeometry.padLeft - 10}
                      y={tick.y + 4}
                      textAnchor="end"
                      className="fill-slate-500 dark:fill-slate-400 font-mono text-[11px]"
                    >
                      {tick.val}°{tempUnit}
                    </text>
                  </g>
                ))}

                {/* Sunrise / Sunset vertical markers on chart */}
                {solarMarkers.map((marker) => {
                  const pt = chartGeometry.points[marker.hourIndex];
                  if (!pt) return null;
                  return (
                    <g key={`solar-${marker.type}-${marker.iso}`}>
                      <line
                        x1={pt.x}
                        x2={pt.x}
                        y1={chartGeometry.padTop - 8}
                        y2={chartGeometry.baseLineY}
                        className="stroke-amber-500/50 dark:stroke-amber-300/45"
                        strokeDasharray="2 3"
                        strokeWidth="1.25"
                      />
                      <text
                        x={pt.x}
                        y={chartGeometry.padTop - 13}
                        textAnchor="middle"
                        className="fill-amber-600 dark:fill-amber-300 font-mono text-[10px] font-medium"
                      >
                        {marker.type === 'sunrise' ? '↑ Sun' : '↓ Sun'} {marker.label}
                      </text>
                    </g>
                  );
                })}

                {/* Precipitation probability bars */}
                {chartGeometry.points.map((pt) =>
                  pt.rainBarH > 1 ? (
                    <rect
                      key={`rain-${pt.index}`}
                      x={pt.x - 5}
                      y={chartGeometry.baseLineY - pt.rainBarH}
                      width={10}
                      height={pt.rainBarH}
                      rx={3}
                      className="fill-sky-400/30 dark:fill-[#5CE1E6]/25"
                    />
                  ) : null
                )}

                {/* Area & Curve */}
                <path d={chartGeometry.areaPath} fill="url(#skymodeTempArea)" />
                <path
                  d={chartGeometry.linePath}
                  fill="none"
                  stroke="url(#skymodeTempStroke)"
                  strokeWidth="3"
                  strokeLinecap="round"
                />

                {/* Interactive Focusable Points & X-Axis Labels */}
                {chartGeometry.points.map((pt) => {
                  const isSelected = pt.index === safeIdx;
                  const showTick = pt.index % 3 === 0 || pt.index === chartGeometry.points.length - 1;
                  const timeLbl =
                    pt.index === 0 ? 'Now' : formatLocalIsoHour(pt.hour.time, false, clockFormat);

                  return (
                    <g key={`pt-${pt.index}`}>
                      {isSelected && (
                        <line
                          x1={pt.x}
                          x2={pt.x}
                          y1={chartGeometry.padTop}
                          y2={chartGeometry.baseLineY}
                          className="stroke-[#6D4AFF]/45 dark:stroke-[#C8F560]/50"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                        />
                      )}

                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected ? 6 : 3.5}
                        tabIndex={0}
                        role="button"
                        aria-label={`${timeLbl}: ${pt.tVal}°${tempUnit}, ${pt.rainPct === null ? 'precipitation probability unavailable' : Math.round(pt.rainPct) + '% precipitation probability'}`}
                        onClick={() => setSelectedIdx(pt.index)}
                        onMouseEnter={() => setSelectedIdx(pt.index)}
                        onFocus={() => setSelectedIdx(pt.index)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowRight') {
                            setSelectedIdx(Math.min(hourly.length - 1, pt.index + 1));
                          } else if (e.key === 'ArrowLeft') {
                            setSelectedIdx(Math.max(0, pt.index - 1));
                          }
                        }}
                        className={`cursor-pointer transition-all focus:outline-none ${
                          isSelected
                            ? 'fill-[#6D4AFF] dark:fill-[#C8F560] stroke-white dark:stroke-[#0A0E19]'
                            : 'fill-white dark:fill-[#151B2E] stroke-[#6D4AFF] dark:stroke-[#B8A1FF]'
                        }`}
                        strokeWidth={isSelected ? 2.5 : 2}
                      />

                      {isSelected && (
                        <text
                          x={pt.x}
                          y={Math.max(16, pt.y - 12)}
                          textAnchor="middle"
                          className="fill-slate-900 dark:fill-[#F5F3EF] font-mono text-[11px] font-semibold"
                        >
                          {pt.tVal}°{tempUnit}
                        </text>
                      )}

                      {showTick && (
                        <text
                          x={pt.x}
                          y={chartGeometry.height - 10}
                          textAnchor="middle"
                          className="fill-slate-500 dark:fill-slate-400 font-mono text-[11px]"
                        >
                          {timeLbl}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              <div className="flex items-center justify-end flex-wrap gap-4 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#B8A1FF] inline-block rounded-full" aria-hidden="true" />
                  Temperature (°{tempUnit})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 bg-sky-400/40 dark:bg-[#5CE1E6]/35 inline-block rounded-xs" aria-hidden="true" />
                  Precipitation probability (%)
                </span>
                {solarMarkers.length > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-amber-400 inline-block rounded-full" aria-hidden="true" />
                    Sunrise / Sunset
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Selected Hour Telemetry Detail Strip */}
        {selected && (
          <div
            aria-live="polite"
            className="mt-4 pt-4 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-600 dark:text-slate-300"
          >
            <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-[#F5F3EF]">
              <span className="font-mono-num text-[#6D4AFF] dark:text-[#C8F560]">
                {safeIdx === 0 ? 'Current hour' : formatLocalIsoHour(selected.time, false, clockFormat)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{getWeatherCondition(selected.weatherCode, selected.isDay).label}</span>
            </div>
            <div className="flex items-center flex-wrap gap-x-5 gap-y-1 tabular-nums">
              <span>
                Temp{' '}
                <strong className="text-slate-900 dark:text-[#F5F3EF]">
                  {formatTemp(selected.temperatureC, tempUnit)}
                </strong>
              </span>
              <span>
                Feels{' '}
                <strong className="text-slate-900 dark:text-[#F5F3EF]">
                  {formatTemp(selected.apparentTemperatureC, tempUnit)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Droplets className="w-3.5 h-3.5 text-sky-500 dark:text-[#5CE1E6]" aria-hidden="true" />
                <strong className="text-slate-900 dark:text-[#F5F3EF]">
                  {selected.precipitationProbability !== null
                    ? `${Math.round(selected.precipitationProbability)}%`
                    : '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Wind className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <strong className="text-slate-900 dark:text-[#F5F3EF]">
                  {formatWind(selected.windSpeedKmh, windUnit)}
                </strong>
              </span>
              <span>
                UV{' '}
                <strong className="text-slate-900 dark:text-[#F5F3EF]">
                  {selected.uvIndex !== null ? selected.uvIndex.toFixed(1) : '—'}
                </strong>
              </span>
            </div>
          </div>
        )}
      </section>
    );
  }
);

HourlyForecast.displayName = 'HourlyForecast';

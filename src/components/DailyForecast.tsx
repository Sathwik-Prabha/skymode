import React, { useState } from 'react';
import { ChevronDown, Droplets } from 'lucide-react';
import type { ClockFormat, DailyPoint, DistanceUnit, TemperatureUnit, WindUnit } from '../types/weather';
import {
  formatLocalDateShort,
  formatLocalIsoHour,
  formatTemp,
  formatWind,
  getWeatherCondition,
} from '../utils/weather';
import { formatPrecipAmount } from '../utils/climate';
import { WeatherVisual } from './WeatherVisual';

interface DailyForecastProps {
  daily: DailyPoint[];
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  distanceUnit?: DistanceUnit;
  clockFormat?: ClockFormat;
}

export const DailyForecast: React.FC<DailyForecastProps> = ({
  daily,
  tempUnit,
  windUnit,
  distanceUnit = 'km',
  clockFormat = '12h',
}) => {
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  if (daily.length === 0) {
    return (
      <section
        aria-label="Seven-day forecast"
        className="rounded-3xl liquid-glass p-6"
      >
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-[#F5F3EF]">7-Day Forecast</h2>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Daily outlook is currently unavailable for this location.
        </p>
      </section>
    );
  }

  const weekMin = Math.min(...daily.map((d) => d.tempMinC));
  const weekMax = Math.max(...daily.map((d) => d.tempMaxC));
  const weekSpan = Math.max(1, weekMax - weekMin);

  return (
    <section
      aria-label="Seven-day forecast"
      className="rounded-3xl liquid-glass p-5 sm:p-6 h-full flex flex-col"
    >
      <div className="flex items-baseline justify-between gap-2 mb-4">
        <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]">
          7-Day Forecast
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">Daily highs/lows · tap a day</span>
      </div>

      <div className="divide-y divide-slate-100 dark:divide-white/[0.06] flex-1">
        {daily.map((day, idx) => {
          const cond = getWeatherCondition(day.weatherCode, true);
          const { dayName, dateShort } = formatLocalDateShort(day.date, idx);
          const isOpen = expandedDate === day.date;
          const leftPct = ((day.tempMinC - weekMin) / weekSpan) * 100;
          const widthPct = Math.max(10, ((day.tempMaxC - day.tempMinC) / weekSpan) * 100);

          return (
            <div key={day.date} className="py-2 first:pt-0 last:pb-0">
              <button
                type="button"
                onClick={() => setExpandedDate(isOpen ? null : day.date)}
                aria-expanded={isOpen}
                className="w-full min-h-[44px] py-2 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors flex items-center gap-2.5 sm:gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                {/* Day & Date */}
                <div className="w-16 sm:w-20 shrink-0">
                  <div className={`text-sm font-semibold ${idx === 0 ? 'text-[#6D4AFF] dark:text-[#C8F560]' : 'text-slate-900 dark:text-[#F5F3EF]'}`}>
                    {dayName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{dateShort}</div>
                </div>

                {/* Icon & Condition */}
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <WeatherVisual iconType={cond.iconType} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 truncate">
                      {cond.shortLabel}
                    </div>
                    {day.precipitationProbabilityMax !== null && day.precipitationProbabilityMax > 0 && (
                      <div
                        title="Daily peak precipitation chance"
                        className="font-mono-num text-[11px] text-sky-600 dark:text-[#5CE1E6] flex items-center gap-0.5"
                      >
                        <Droplets className="w-2.5 h-2.5" aria-hidden="true" />
                        <span>{Math.round(day.precipitationProbabilityMax)}%</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Min - Range Bar - Max */}
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-num text-xs sm:text-sm text-slate-500 dark:text-slate-400 w-8 text-right">
                    {formatTemp(day.tempMinC, tempUnit)}
                  </span>
                  <div className="hidden sm:block w-14 md:w-20 h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.08] relative overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-[#5CE1E6] via-[#B8A1FF] to-[#FF9E6D]"
                      style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-xs sm:text-sm font-semibold text-slate-900 dark:text-[#F5F3EF] w-8 text-right">
                    {formatTemp(day.tempMaxC, tempUnit)}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </div>
              </button>

              {isOpen && (
                <div className="mt-1.5 mb-2 px-3 py-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Peak UV</div>
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                      {day.uvIndexMax !== null ? day.uvIndexMax.toFixed(1) : 'Unavailable'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Max wind</div>
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                      {formatWind(day.windSpeedMaxKmh, windUnit)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Precip total</div>
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                      {day.precipitationSumMm !== null
                        ? formatPrecipAmount(day.precipitationSumMm, distanceUnit)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Sun cycle</div>
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                      {formatLocalIsoHour(day.sunrise, true, clockFormat)} / {formatLocalIsoHour(day.sunset, true, clockFormat)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

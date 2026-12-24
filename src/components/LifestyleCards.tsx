import { WeatherSafetyNotice } from './WeatherSafetyNotice';
import type { WeatherSafety } from '../utils/weatherSafety';
import React, { useState } from 'react';
import { ChevronDown, ChevronUp, SunMedium } from 'lucide-react';
import type { ClockFormat, DistanceUnit, TemperatureUnit, WeatherBundle, WindUnit } from '../types/weather';
import {
  computeBestOutdoorWindow,
  formatLocalIsoHour,
  formatTemp,
  formatWind,
} from '../utils/weather';
import { OutfitPlannerCard } from './OutfitPlannerCard';
import { GardenPlannerCard } from './GardenPlannerCard';

interface LifestyleCardsProps {
  safety?: WeatherSafety;
  clockFormat?: ClockFormat;
  bundle: WeatherBundle;
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  distanceUnit?: DistanceUnit;
}

export const LifestyleCards: React.FC<LifestyleCardsProps> = ({
  safety,
  clockFormat = '12h',
  bundle,
  tempUnit,
  windUnit,
  distanceUnit = 'km',
}) => {
  const [showCriteria, setShowCriteria] = useState(false);

  const outdoor = computeBestOutdoorWindow(bundle.hourly, tempUnit, windUnit, safety?.reasons);

  return (
    <section aria-label="Daily clothing and outdoor timing guidance" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* 12-Hour Outfit Planner */}
      <OutfitPlannerCard
        safety={safety}
        bundle={bundle}
        tempUnit={tempUnit}
        windUnit={windUnit}
        distanceUnit={distanceUnit}
      />
      {/* Best Time to Go Outside */}
      <div className="lg:col-span-6 rounded-3xl liquid-glass p-5 sm:p-6 flex flex-col justify-between gap-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <SunMedium className="w-4 h-4 text-[#4D7C0F] dark:text-[#C8F560]" aria-hidden="true" />
              <span>Outdoor timing forecast</span>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">Next 18 hours</span>
          </div>

          {outdoor.available && outdoor.startTime && outdoor.endTime ? (
            <>
              <div className="mt-2 flex items-baseline justify-between flex-wrap gap-2">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF] tabular-nums">
                  {formatLocalIsoHour(outdoor.startTime, false, clockFormat)} – {formatLocalIsoHour(outdoor.endTime, false, clockFormat)}
                  {outdoor.startTime.slice(0, 10) !== outdoor.endTime.slice(0, 10) ? ' next day' : ''}
                </h2>
                <span className="font-mono-num text-xs font-medium text-[#4D7C0F] dark:text-[#C8F560]">
                  Local city time
                </span>
              </div>

              <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-[#B4BED0]">{outdoor.summary}</p>

              <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100 dark:border-white/[0.06]">
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Avg temp</dt>
                  <dd className="font-mono-num text-sm font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                    {formatTemp(outdoor.avgTempC, tempUnit)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Rain risk</dt>
                  <dd className="font-mono-num text-sm font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                    {outdoor.maxRainProb !== null ? `${Math.round(outdoor.maxRainProb)}%` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Wind</dt>
                  <dd className="font-mono-num text-sm font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                    {formatWind(outdoor.avgWindKmh, windUnit)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Peak UV</dt>
                  <dd className="font-mono-num text-sm font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
                    {outdoor.maxUv !== null ? outdoor.maxUv.toFixed(1) : '—'}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{outdoor.summary}</p>
          )}

          <WeatherSafetyNotice safety={safety} />
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowCriteria((v) => !v)}
              aria-expanded={showCriteria}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#6D4AFF] dark:hover:text-[#B8A1FF] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] rounded py-1"
            >
              <span>How this window is selected</span>
              {showCriteria ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showCriteria && (
              <ul className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400 list-disc pl-4">
                {outdoor.criteria.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
          {outdoor.disclaimer}
        </p>
      </div>

      {/* 7-Day Garden Planner */}
      {safety?.reasons.length ? (
        <div className="lg:col-span-12 liquid-glass rounded-3xl p-5">
          <h2 className="font-semibold">Garden planner · outdoor guidance paused</h2>
          <WeatherSafetyNotice safety={safety} />
        </div>
      ) : <GardenPlannerCard
        daily={bundle.daily}
        tempUnit={tempUnit}
        distanceUnit={distanceUnit}
        locationKey={bundle.location.id}
      />}
    </section>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Droplets, Snowflake, Sprout } from 'lucide-react';
import type {
  DailyPoint,
  DistanceUnit,
  GardenPlantingRating,
  GardenWateringStatus,
  TemperatureUnit,
} from '../types/weather';
import { buildSevenDayGardenPlan } from '../utils/gardenPlanner';
import { formatPrecipAmount } from '../utils/climate';
import { formatTemp } from '../utils/weather';

interface GardenPlannerCardProps {
  daily: DailyPoint[];
  tempUnit: TemperatureUnit;
  distanceUnit: DistanceUnit;
  locationKey: string;
}

const PLANTING_TONE: Record<GardenPlantingRating, string> = {
  ideal: 'text-emerald-700 dark:text-[#C8F560]',
  good: 'text-teal-700 dark:text-[#5CE1E6]',
  fair: 'text-amber-700 dark:text-amber-300',
  hold: 'text-slate-500 dark:text-slate-400',
};

const WATERING_TONE: Record<GardenWateringStatus, string> = {
  unavailable: 'text-slate-500 dark:text-slate-400',
  skip: 'text-sky-700 dark:text-[#5CE1E6]',
  light: 'text-emerald-700 dark:text-[#C8F560]',
  moderate: 'text-amber-700 dark:text-amber-300',
  heavy: 'text-orange-600 dark:text-[#FF9E6D]',
};

export const GardenPlannerCard: React.FC<GardenPlannerCardProps> = ({
  daily,
  tempUnit,
  distanceUnit,
  locationKey,
}) => {
  const plan = useMemo(
    () => buildSevenDayGardenPlan(daily, tempUnit, distanceUnit),
    [daily, tempUnit, distanceUnit]
  );

  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(plan.optimalDayIndex);

  // Sync default focus to optimal planting day when city changes
  useEffect(() => {
    setSelectedDayIdx(plan.optimalDayIndex);
  }, [locationKey, plan.optimalDayIndex]);

  const activeDay = plan.days[selectedDayIdx] ?? plan.days[0] ?? null;
  const maxDayPrecip = Math.max(
    10,
    ...plan.days.flatMap(d => d.precipMm === null ? [] : [d.precipMm])
  );

  if (!plan.available) {
    return (
      <article
        data-testid="garden-planner-card"
        aria-label="7-Day Garden Planner"
        className="lg:col-span-12 rounded-3xl liquid-glass p-5 sm:p-6"
      >
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <Sprout className="w-4 h-4 text-emerald-600 dark:text-[#C8F560]" aria-hidden="true" />
            Garden Planner
          </span>
          <span>7-day forecast unavailable</span>
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid="garden-planner-card"
      aria-label="7-Day Garden Planner for planting windows and watering requirements"
      className="lg:col-span-12 rounded-3xl liquid-glass p-5 sm:p-6 flex flex-col gap-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center flex-wrap gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Sprout className="w-4 h-4 text-emerald-600 dark:text-[#C8F560]" aria-hidden="true" />
          <span className="font-semibold text-slate-700 dark:text-slate-200">Garden Planner</span>
          <span aria-hidden="true">·</span>
          <span>7-day planting &amp; watering</span>
        </div>

        <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs font-mono-num text-slate-500 dark:text-slate-400">
          {plan.frostNightsCount > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-sky-700 dark:text-sky-300">
              <Snowflake className="w-3.5 h-3.5" aria-hidden="true" />
              {plan.frostNightsCount} frost {plan.frostNightsCount === 1 ? 'night' : 'nights'}
            </span>
          )}
          <span>
            7-day range {formatTemp(plan.minWeekLowC, tempUnit)}–{formatTemp(plan.maxWeekHighC, tempUnit)}
          </span>
        </div>
      </div>

      {/* Top Summary Split: Optimal Planting Window + 7-Day Watering Requirement */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Left: Optimal Planting Window */}
        <div className="md:col-span-6">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-500 dark:text-slate-400">
              Optimal planting window
            </span>
            <span className="font-medium text-emerald-700 dark:text-[#C8F560]">
              {plan.cropTier === 'warm-season'
                ? 'Warm-season soil'
                : plan.cropTier === 'cool-season'
                  ? 'Cool-season window'
                  : plan.cropTier === 'hardy-bulbs'
                    ? 'Hardy bulbs & shrubs'
                    : 'Indoor starts only'}
            </span>
          </div>

          <h2
            data-testid="garden-planting-headline"
            className="mt-1.5 font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]"
          >
            {plan.optimalWindowLabel}
          </h2>

          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-[#B4BED0]">
            {plan.cropGuidance}
          </p>
        </div>

        {/* Right: Watering Requirements */}
        <div className="md:col-span-6 border-t md:border-t-0 md:border-l border-slate-100 dark:border-white/[0.06] pt-4 md:pt-0 md:pl-5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
              <Droplets className="w-3.5 h-3.5 text-sky-500 dark:text-[#5CE1E6]" aria-hidden="true" />
              Watering requirement
            </span>
            <span className={`font-semibold font-mono-num ${WATERING_TONE[plan.wateringStatus]}`}>
              {plan.supplementalWaterMm === null ? 'Unavailable' : plan.supplementalWaterMm > 0
                ? `+${formatPrecipAmount(plan.supplementalWaterMm, distanceUnit)} needed`
                : 'Covered by rain'}
            </span>
          </div>

          <div className="mt-1.5 flex items-baseline justify-between flex-wrap gap-2">
            <h3
              data-testid="garden-watering-headline"
              className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]"
            >
              {plan.wateringHeadline}
            </h3>
            <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
              {plan.weeklyRainMm === null ? 'Unavailable' : formatPrecipAmount(plan.weeklyRainMm, distanceUnit)} /{' '}
              {formatPrecipAmount(plan.weeklyTargetMm, distanceUnit)} target
            </span>
          </div>

          {/* 7-Day Rainfall Coverage Meter */}
          <div className="mt-2.5">
            <div
              aria-hidden="true"
              className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 dark:from-[#5CE1E6] dark:to-[#C8F560] transition-all"
                style={{ width: `${plan.moistureCoveragePct ?? 0}%` }}
              />
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A4AEBF]">
              {plan.wateringSummary}
            </p>
          </div>
        </div>
      </div>

      {/* Interactive 7-Day Planting & Watering Schedule */}
      <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06]">
        <div className="flex items-center justify-between gap-2 mb-2.5 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            Daily schedule
          </span>
          <span>Select a day for bed &amp; watering notes</span>
        </div>

        <div
          role="group"
          aria-label="Select a day in the 7-day garden schedule"
          className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"
        >
          {plan.days.map((day, idx) => {
            const isSelected = idx === selectedDayIdx;
            const rainBarPct =
              day.precipMm !== null && day.precipMm > 0 ? Math.max(12, Math.min(100, Math.round((day.precipMm / maxDayPrecip) * 100))) : 0;

            return (
              <button
                key={day.date}
                type="button"
                onClick={() => setSelectedDayIdx(idx)}
                aria-pressed={isSelected}
                className={`text-left rounded-2xl border px-3 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] dark:focus-visible:ring-[#C8F560] ${
                  isSelected
                    ? 'border-[#6D4AFF]/55 dark:border-[#C8F560]/55 bg-[#6D4AFF]/[0.05] dark:bg-[#C8F560]/[0.06]'
                    : 'border-slate-200/80 dark:border-white/[0.07] bg-slate-50/60 dark:bg-white/[0.02] hover:border-slate-300 dark:hover:border-white/15'
                }`}
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-900 dark:text-[#F5F3EF]">
                    {day.dayName}
                  </span>
                  {day.isOptimalDay ? (
                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-[#C8F560]">
                      Best
                    </span>
                  ) : (
                    <span className="font-mono-num text-[10px] text-slate-500 dark:text-slate-400">
                      {day.dateShort}
                    </span>
                  )}
                </div>

                {/* High / Low */}
                <div className="mt-1.5 font-mono-num text-xs font-semibold text-slate-900 dark:text-[#F5F3EF]">
                  {formatTemp(day.tempMaxC, tempUnit)}
                  <span className="font-normal text-slate-400 dark:text-slate-500"> / </span>
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    {formatTemp(day.tempMinC, tempUnit)}
                  </span>
                </div>

                {/* Rainfall Micro-Bar */}
                <div className="mt-2 flex items-center gap-1.5">
                  <div
                    aria-hidden="true"
                    className="h-1 flex-1 rounded-full bg-slate-200/80 dark:bg-white/[0.08] overflow-hidden"
                  >
                    {rainBarPct > 0 && (
                      <div
                        className="h-full rounded-full bg-sky-500 dark:bg-[#5CE1E6]"
                        style={{ width: `${rainBarPct}%` }}
                      />
                    )}
                  </div>
                  <span className="font-mono-num text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                    {day.precipMm === null ? 'Unavailable' : day.precipMm > 0
                      ? formatPrecipAmount(day.precipMm, distanceUnit)
                      : 'Dry'}
                  </span>
                </div>

                {/* Planting Rating & Watering Cue */}
                <div className="mt-2 pt-1.5 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-1 text-[11px] leading-tight">
                  <span className={`font-semibold ${PLANTING_TONE[day.plantingRating]}`}>
                    {day.plantingLabel}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 truncate">
                    {day.wateringLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Day Guidance Strip */}
        {activeDay && (
          <div
            data-testid="garden-selected-day-note"
            className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
          >
            <p className="leading-relaxed">
              <span className="font-semibold text-slate-900 dark:text-[#F5F3EF]">
                {activeDay.dayName} ({activeDay.dateShort}):{' '}
              </span>
              {activeDay.dayGuidance}
            </p>
            <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              {activeDay.precipProb === null ? 'Precipitation probability unavailable' : `${Math.round(activeDay.precipProb)}% precipitation probability`} · {activeDay.wateringLabel}
            </span>
          </div>
        )}
      </div>

      {/* Footer Disclaimer */}
      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
        {plan.disclaimer}
      </p>
    </article>
  );
};

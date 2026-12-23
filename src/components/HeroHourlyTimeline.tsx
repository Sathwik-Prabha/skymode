import React from 'react';
import { CurrentWeatherData, HourlyPoint, TemperatureUnit } from '../types/weather';
import { buildNextSixHoursTimeline } from '../utils/weather';
import { WeatherVisual } from './WeatherVisual';
import { AnimatedTemp } from './AnimatedNumber';

interface HeroHourlyTimelineProps {
  hourly: HourlyPoint[];
  current?: CurrentWeatherData;
  tempUnit: TemperatureUnit;
}

export const HeroHourlyTimeline: React.FC<HeroHourlyTimelineProps> = ({
  hourly,
  current,
  tempUnit,
}) => {
  const timeline = React.useMemo(
    () => buildNextSixHoursTimeline(hourly, tempUnit, 6, current),
    [hourly, current, tempUnit]
  );

  if (timeline.items.length === 0) {
    return (
      <div className="border-t sky-hero-rule pt-4">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold sky-hero-ink">Next 6 hours</span>
          <span className="sky-hero-muted">Hourly timeline unavailable</span>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="hero-six-hour-timeline"
      className="flex flex-col border-t sky-hero-rule pt-4"
    >
      {/* Header Row matching target mockups */}
      <div>
        <h2 className="text-[15px] lg:text-[17px] font-semibold sky-hero-ink tracking-tight">
          Next 6 hours
        </h2>
        <div className="mt-0.5 text-[12px] lg:text-[13px] sky-hero-muted leading-snug">
          <span>{timeline.headlineNote}</span>
          {timeline.tempRangeLabel && (
            <>
              <span aria-hidden="true" className="mx-1.5 opacity-60">
                ·
              </span>
              <span className="font-mono-num font-semibold sky-hero-ink whitespace-nowrap">
                {timeline.tempRangeLabel}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Horizontal Glass Rows — Clean Vertical Flex Column with Generous Breathing Room */}
      <ol
        aria-label="Next 6 hours weather timeline"
        className="mt-3.5 flex flex-col gap-2 pb-1"
      >
        {timeline.items.map((item, idx) => {
          const isLast = idx === timeline.items.length - 1;
          const showPrecip =
            item.precipitationProbability !== null &&
            item.precipitationProbability >= 20;

          const rowSurfaceClass = item.isCurrent
            ? 'lg-row-current rounded-2xl'
            : `${!isLast ? 'border-b border-white/[0.12]' : ''} rounded-none hover:bg-white/[0.08]`;

          return (
            <li
              key={item.time}
              data-condition-change={item.isConditionChange ? 'true' : 'false'}
              data-current-hour={item.isCurrent ? 'true' : 'false'}
              className={`flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] transition-colors ${rowSurfaceClass}`}
            >
              {/* Time Label */}
              <span
                className={`w-12 shrink-0 font-mono-num text-[12.5px] lg:text-[13.5px] leading-none whitespace-nowrap ${
                  item.isCurrent || item.isConditionChange
                    ? 'font-semibold sky-hero-ink'
                    : 'font-medium sky-hero-muted'
                }`}
              >
                {item.timeLabel}
              </span>

              {/* Condition Icon */}
              <div className="flex w-7 shrink-0 items-center justify-center">
                <WeatherVisual iconType={item.iconType} size="sm" />
              </div>

              {/* Condition Label & Compact Semantic Badge — Zero Truncation */}
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
                <span
                  className={`text-[13px] lg:text-[14px] sky-hero-ink whitespace-normal break-words ${
                    item.isCurrent || item.isConditionChange
                      ? 'font-semibold'
                      : 'font-medium'
                  }`}
                >
                  {item.conditionLabel}
                </span>

                {item.isConditionChange && item.changeNote ? (
                  <span className="inline-flex shrink-0 items-center rounded-md px-2 py-[3px] text-[11px] font-medium leading-none whitespace-nowrap lg-change-pill">
                    {item.changeNote}
                  </span>
                ) : showPrecip ? (
                  <span className="shrink-0 font-mono-num text-[11.5px] font-medium sky-hero-muted whitespace-nowrap">
                    {Math.round(item.precipitationProbability!)}%
                  </span>
                ) : null}
              </div>

              {/* Bold White/Ink Temperature Value */}
              <span className="shrink-0 w-10 text-right font-mono-num text-[14px] lg:text-[15.5px] font-bold sky-hero-ink whitespace-nowrap">
                <AnimatedTemp celsius={item.temperatureC} unit={tempUnit} />
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

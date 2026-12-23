import React, { useEffect, useId, useMemo, useState } from 'react';
import { Moon, Sun, Sunrise, Sunset } from 'lucide-react';
import type { ClockFormat, WeatherBundle } from '../types/weather';
import { computeSolarTransit } from '../utils/solarTransit';

interface SolarTransitProps {
  bundle: WeatherBundle;
  clockFormat?: ClockFormat;
  className?: string;
}

export const SolarTransit: React.FC<SolarTransitProps> = ({
  bundle,
  clockFormat = '12h',
  className = '',
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const transit = useMemo(
    () => computeSolarTransit(bundle, clockFormat, now),
    [bundle, clockFormat, now]
  );

  const { arc } = transit;
  const strokeGradId = `solar-arc-stroke-${uid}`;
  const fillGradId = `solar-arc-fill-${uid}`;
  const sunGlowId = `solar-orb-glow-${uid}`;
  const nightGlowId = `solar-night-glow-${uid}`;

  const ariaSummary = transit.available
    ? `Solar transit for ${bundle.location.name}: ${transit.phaseLabel}. Sunrise at ${transit.sunriseLabel}, solar noon at ${transit.solarNoonLabel}, sunset at ${transit.sunsetLabel}. ${transit.daylightLabel} of daylight. ${transit.statusCountdownLabel}.`
    : `Solar transit times are currently unavailable for ${bundle.location.name}.`;

  return (
    <article
      aria-label="Solar transit"
      className={`rounded-3xl liquid-glass sky-card-interactive p-5 flex flex-col justify-between gap-4 ${className}`}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1 text-xs">
        <div className="flex items-center gap-2 font-medium text-slate-600 dark:text-slate-300 min-w-0">
          {transit.isAboveHorizon ? (
            <Sun
              className="w-4 h-4 shrink-0 text-amber-500 dark:text-[#FFB057]"
              aria-hidden="true"
            />
          ) : (
            <Moon
              className="w-4 h-4 shrink-0 text-[#6D4AFF] dark:text-[#B8A1FF]"
              aria-hidden="true"
            />
          )}
          <h3 className="font-medium text-slate-800 dark:text-[#F5F3EF] whitespace-nowrap">
            Solar Transit
          </h3>
          <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
            ·
          </span>
          <span className="text-slate-500 dark:text-slate-400 truncate">
            {transit.phaseLabel}
          </span>
        </div>

        <div className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {transit.statusCountdownLabel}
        </div>
      </div>

      {/* Visual Solar Arc */}
      {transit.available ? (
        <div className="relative">
          <svg
            viewBox={`0 0 ${arc.viewBoxWidth} ${arc.viewBoxHeight}`}
            role="img"
            aria-label={ariaSummary}
            className="w-full h-32 sm:h-36 overflow-visible select-none"
          >
            <defs>
              <linearGradient id={strokeGradId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#FF9E6D" />
                <stop offset="50%" stopColor="#FFB057" />
                <stop offset="100%" stopColor="#C8F560" />
              </linearGradient>

              <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFB057" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#FFB057" stopOpacity="0.01" />
              </linearGradient>

              <radialGradient id={sunGlowId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFD27D" stopOpacity="0.95" />
                <stop offset="45%" stopColor="#FFB057" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#FFB057" stopOpacity="0" />
              </radialGradient>

              <radialGradient id={nightGlowId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#B8A1FF" stopOpacity="0.85" />
                <stop offset="55%" stopColor="#6D4AFF" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#6D4AFF" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Solar noon apex guide */}
            <line
              x1={arc.centerX}
              y1={arc.horizonY - arc.radiusY - 5}
              x2={arc.centerX}
              y2={arc.horizonY}
              className="stroke-slate-300/60 dark:stroke-white/[0.08]"
              strokeWidth="1"
              strokeDasharray="2 4"
            />

            {/* Traversed daylight shaded dome */}
            {arc.traversedFillD && (
              <path d={arc.traversedFillD} fill={`url(#${fillGradId})`} />
            )}

            {/* Sub-horizon twilight / nocturnal path segments */}
            <path
              d={arc.preDawnPathD}
              fill="none"
              className="stroke-slate-300/75 dark:stroke-white/15"
              strokeWidth="1.5"
              strokeDasharray="3 4"
              strokeLinecap="round"
            />
            <path
              d={arc.postSunsetPathD}
              fill="none"
              className="stroke-slate-300/75 dark:stroke-white/15"
              strokeWidth="1.5"
              strokeDasharray="3 4"
              strokeLinecap="round"
            />

            {/* Full above-horizon path (remaining arc) */}
            <path
              d={arc.aboveHorizonPathD}
              fill="none"
              className="stroke-slate-300/85 dark:stroke-white/18"
              strokeWidth="2"
              strokeDasharray="4 4"
              strokeLinecap="round"
            />

            {/* Illuminated elapsed daylight path */}
            {arc.traversedPathD && (
              <path
                d={arc.traversedPathD}
                fill="none"
                stroke={`url(#${strokeGradId})`}
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}

            {/* Horizon baseline */}
            <line
              x1="12"
              y1={arc.horizonY}
              x2={arc.viewBoxWidth - 12}
              y2={arc.horizonY}
              className="stroke-slate-300/90 dark:stroke-white/16"
              strokeWidth="1.25"
            />

            {/* Sunrise & sunset horizon anchor ticks */}
            <circle
              cx={arc.sunriseX}
              cy={arc.horizonY}
              r="3.2"
              className="fill-amber-400 dark:fill-[#FF9E6D]"
            />
            <circle
              cx={arc.sunsetX}
              cy={arc.horizonY}
              r="3.2"
              className="fill-orange-500 dark:fill-[#FFB057]"
            />

            {/* Zenith apex dot & label */}
            <circle
              cx={arc.centerX}
              cy={arc.horizonY - arc.radiusY}
              r="2.2"
              className="fill-slate-400 dark:fill-slate-500"
            />
            <text
              x={arc.centerX}
              y={arc.horizonY - arc.radiusY - 10}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
            >
              Noon · {transit.solarNoonLabel}
            </text>

            {/* Vertical altitude drop line when sun is above horizon */}
            {transit.isAboveHorizon && arc.sunY < arc.horizonY - 6 && (
              <line
                x1={arc.sunX}
                y1={arc.sunY + 7}
                x2={arc.sunX}
                y2={arc.horizonY}
                className="stroke-amber-400/55 dark:stroke-[#FFB057]/45"
                strokeWidth="1.25"
                strokeDasharray="2 3"
              />
            )}

            {/* Live Sun Position Marker */}
            {transit.isAboveHorizon ? (
              <g data-testid="solar-sun-marker">
                <circle cx={arc.sunX} cy={arc.sunY} r="17" fill={`url(#${sunGlowId})`} />
                <circle
                  cx={arc.sunX}
                  cy={arc.sunY}
                  r="6.5"
                  className="fill-amber-400 dark:fill-[#FFD27D] stroke-white dark:stroke-[#0C1222]"
                  strokeWidth="2"
                />
              </g>
            ) : (
              <g data-testid="solar-sun-marker">
                <circle cx={arc.sunX} cy={arc.sunY} r="14" fill={`url(#${nightGlowId})`} />
                <circle
                  cx={arc.sunX}
                  cy={arc.sunY}
                  r="5"
                  className="fill-[#6D4AFF] dark:fill-[#B8A1FF] stroke-white dark:stroke-[#0C1222]"
                  strokeWidth="1.75"
                />
              </g>
            )}

            {/* Horizon micro labels */}
            <text
              x={arc.sunriseX}
              y={arc.horizonY + 18}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
            >
              Rise
            </text>
            <text
              x={arc.centerX}
              y={arc.horizonY + 18}
              textAnchor="middle"
              className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
            >
              {transit.isAboveHorizon
                ? `${transit.progressPct}% daylight`
                : 'Below horizon'}
            </text>
            <text
              x={arc.sunsetX}
              y={arc.horizonY + 18}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
            >
              Set
            </text>
          </svg>
        </div>
      ) : (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Sunrise and sunset times are unavailable for this location.
        </div>
      )}

      {/* Structured 3-Column Ephemeris Footer */}
      <dl className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200/70 dark:border-white/[0.07] text-xs tabular-nums">
        <div>
          <dt className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <Sunrise className="w-3.5 h-3.5 text-amber-500 dark:text-[#FF9E6D]" aria-hidden="true" />
            <span>Sunrise</span>
          </dt>
          <dd className="font-mono-num text-sm sm:text-base font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
            {transit.sunriseLabel}
          </dd>
        </div>

        <div className="text-center">
          <dt className="text-[11px] text-slate-500 dark:text-slate-400">Daylight</dt>
          <dd className="font-mono-num text-sm sm:text-base font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
            {transit.daylightLabel}
          </dd>
        </div>

        <div className="text-right">
          <dt className="inline-flex items-center justify-end gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Sunset</span>
            <Sunset className="w-3.5 h-3.5 text-orange-500 dark:text-[#FFB057]" aria-hidden="true" />
          </dt>
          <dd className="font-mono-num text-sm sm:text-base font-semibold text-slate-900 dark:text-[#F5F3EF] mt-0.5">
            {transit.sunsetLabel}
          </dd>
        </div>
      </dl>
    </article>
  );
};

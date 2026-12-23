import React from 'react';
import { getWindDirectionInfo } from '../utils/weather';

interface WindDirectionIndicatorProps {
  /** Meteorological wind direction in degrees (direction wind blows FROM: 0° = North, 90° = East). */
  degrees: number | null | undefined;
  /** Compact inline compass arrow for WeatherHero, or full instrument dial for WeatherInsights. */
  variant?: 'compact' | 'dial';
  className?: string;
}

const DIAL_TICKS = Array.from({ length: 24 }, (_, idx) => {
  const angleDeg = idx * 15;
  const isCardinal = angleDeg % 90 === 0;
  const isIntercardinal = angleDeg % 45 === 0 && !isCardinal;
  return { angleDeg, isCardinal, isIntercardinal };
});

/**
 * Precision visual wind direction indicator.
 * Renders a smoothly rotating meteorological airflow arrow (tail at wind origin bearing,
 * arrowhead pointing along the direction the wind travels toward) inside a calibrated compass ring.
 */
export const WindDirectionIndicator: React.FC<WindDirectionIndicatorProps> = ({
  degrees,
  variant = 'compact',
  className = '',
}) => {
  const info = getWindDirectionInfo(degrees);
  const ariaLabel = info.available
    ? `Wind blowing from the ${info.cardinalName} (${info.compass}, ${info.degrees}°)`
    : 'Wind direction unavailable';

  if (variant === 'compact') {
    return (
      <span
        role="img"
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`inline-flex items-center justify-center shrink-0 ${className}`}
      >
        <svg viewBox="0 0 28 28" className="w-6 h-6 overflow-visible" aria-hidden="true">
          {/* Outer compass ring */}
          <circle
            cx="14"
            cy="14"
            r="12"
            fill="none"
            className="stroke-slate-300/90 dark:stroke-white/18"
            strokeWidth="1.25"
          />
          {/* Subtle North index mark */}
          <line
            x1="14"
            y1="1.2"
            x2="14"
            y2="3.8"
            className="stroke-slate-500 dark:stroke-[#C8F560]"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {info.available ? (
            <g
              style={{
                transform: `rotate(${info.flowRotationDeg}deg)`,
                transformOrigin: '14px 14px',
              }}
              className="transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
            >
              {/* Origin tail dot (wind FROM side) */}
              <circle
                cx="14"
                cy="20.5"
                r="1.45"
                className="fill-slate-400 dark:fill-slate-400"
              />
              {/* Airflow shaft */}
              <line
                x1="14"
                y1="19.5"
                x2="14"
                y2="9.2"
                className="stroke-[#6D4AFF] dark:stroke-[#5CE1E6]"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              {/* Directional arrowhead (wind blowing TOWARD) */}
              <polygon
                points="14,5.4 10.7,11.2 14,9.8 17.3,11.2"
                className="fill-[#6D4AFF] dark:fill-[#5CE1E6]"
              />
            </g>
          ) : (
            <circle cx="14" cy="14" r="2" className="fill-slate-400 dark:fill-slate-500" />
          )}
        </svg>
      </span>
    );
  }

  // Full calibrated meteorological compass dial for WeatherInsights
  return (
    <div
      role="img"
      aria-label={ariaLabel}
      title={ariaLabel}
      className={`shrink-0 flex items-center justify-center ${className}`}
    >
      <svg viewBox="0 0 88 88" className="w-[82px] h-[82px] overflow-visible" aria-hidden="true">
        {/* Outer calibrated bezel */}
        <circle
          cx="44"
          cy="44"
          r="39"
          fill="none"
          className="stroke-slate-200 dark:stroke-white/12"
          strokeWidth="1.25"
        />
        {/* Inner reference ring */}
        <circle
          cx="44"
          cy="44"
          r="25"
          fill="none"
          className="stroke-slate-200/75 dark:stroke-white/[0.07]"
          strokeWidth="1"
          strokeDasharray="2.5 3.5"
        />

        {/* 24 precision azimuth degree ticks (every 15°) */}
        {DIAL_TICKS.map(({ angleDeg, isCardinal, isIntercardinal }) => {
          const rOuter = 39;
          const rInner = isCardinal ? 33.5 : isIntercardinal ? 35 : 36.6;
          return (
            <line
              key={angleDeg}
              x1="44"
              y1={44 - rOuter}
              x2="44"
              y2={44 - rInner}
              transform={`rotate(${angleDeg} 44 44)`}
              className={
                angleDeg === 0
                  ? 'stroke-[#6D4AFF] dark:stroke-[#C8F560]'
                  : isCardinal
                    ? 'stroke-slate-400 dark:stroke-slate-400'
                    : 'stroke-slate-300 dark:stroke-white/15'
              }
              strokeWidth={angleDeg === 0 ? 2 : isCardinal ? 1.4 : 1}
              strokeLinecap="round"
            />
          );
        })}

        {/* Cardinal directions */}
        <text
          x="44"
          y="18.5"
          textAnchor="middle"
          className="fill-[#6D4AFF] dark:fill-[#C8F560] font-mono text-[8.5px] font-bold"
        >
          N
        </text>
        <text
          x="72"
          y="46.8"
          textAnchor="middle"
          className="fill-slate-400 dark:fill-slate-400 font-mono text-[8px] font-medium"
        >
          E
        </text>
        <text
          x="44"
          y="75.5"
          textAnchor="middle"
          className="fill-slate-400 dark:fill-slate-400 font-mono text-[8px] font-medium"
        >
          S
        </text>
        <text
          x="16"
          y="46.8"
          textAnchor="middle"
          className="fill-slate-400 dark:fill-slate-400 font-mono text-[8px] font-medium"
        >
          W
        </text>

        {info.available ? (
          <g
            style={{
              transform: `rotate(${info.flowRotationDeg}deg)`,
              transformOrigin: '44px 44px',
            }}
            className="transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
          >
            {/* Subtle bearing tick on perimeter showing wind ORIGIN ("From") */}
            <circle
              cx="44"
              cy="69.5"
              r="2.4"
              className="fill-white dark:fill-[#101522] stroke-[#6D4AFF] dark:stroke-[#5CE1E6]"
              strokeWidth="1.75"
            />
            {/* Airflow vector shaft */}
            <line
              x1="44"
              y1="66.8"
              x2="44"
              y2="25.5"
              className="stroke-[#6D4AFF] dark:stroke-[#5CE1E6]"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            {/* Aerodynamic directional arrowhead (pointing along wind travel path) */}
            <polygon
              points="44,18 38.6,29.5 44,26.6 49.4,29.5"
              className="fill-[#6D4AFF] dark:fill-[#5CE1E6]"
            />
          </g>
        ) : null}

        {/* Central instrument pivot */}
        <circle
          cx="44"
          cy="44"
          r="3.2"
          className="fill-slate-900 dark:fill-[#F5F3EF] stroke-white dark:stroke-[#101522]"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
};

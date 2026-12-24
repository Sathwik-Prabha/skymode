import { WeatherSafetyNotice } from './WeatherSafetyNotice';
import type { WeatherSafety } from '../utils/weatherSafety';
import React, { useMemo, useState } from 'react';
import { CloudRain, Layers, Shirt } from 'lucide-react';
import type {
  DistanceUnit,
  OutfitHourlyPoint,
  OutfitLayerTiming,
  OutfitTimeBlock,
  TemperatureUnit,
  WeatherBundle,
  WindUnit,
} from '../types/weather';
import { buildTwelveHourOutfitPlan } from '../utils/outfitPlanner';
import { formatTemp } from '../utils/weather';

interface OutfitPlannerCardProps {
  safety?: WeatherSafety;
  bundle: WeatherBundle;
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  distanceUnit?: DistanceUnit;
}

const TIMING_TONE: Record<OutfitLayerTiming, string> = {
  'wear-now': 'text-emerald-700 dark:text-[#C8F560]',
  'pack-later': 'text-[#6D4AFF] dark:text-[#B8A1FF]',
  optional: 'text-slate-500 dark:text-slate-400',
};

interface TrendStripProps {
  hours: OutfitHourlyPoint[];
  tempUnit: TemperatureUnit;
  activeBlock: OutfitTimeBlock | null;
}

const TwelveHourTrendStrip: React.FC<TrendStripProps> = ({
  hours,
  tempUnit,
  activeBlock,
}) => {
  if (hours.length < 2) return null;

  const width = 420;
  const height = 74;
  const padX = 16;
  const padTop = 16;
  const padBottom = 20;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const feels = hours.map((h) => h.feelsLikeC);
  const minC = Math.min(...feels);
  const maxC = Math.max(...feels);
  const spanC = Math.max(2, maxC - minC);

  const xAt = (idx: number) =>
    padX + (hours.length > 1 ? (idx / (hours.length - 1)) * plotW : plotW / 2);
  const yAt = (c: number) => padTop + (1 - (c - minC) / spanC) * plotH;

  const linePoints = hours.map((h, i) => `${xAt(i).toFixed(1)},${yAt(h.feelsLikeC).toFixed(1)}`).join(' ');
  const areaPath = [
    `M ${xAt(0).toFixed(1)} ${(padTop + plotH).toFixed(1)}`,
    ...hours.map((h, i) => `L ${xAt(i).toFixed(1)} ${yAt(h.feelsLikeC).toFixed(1)}`),
    `L ${xAt(hours.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)}`,
    'Z',
  ].join(' ');

  const stepW = plotW / Math.max(1, hours.length - 1);
  const highlightX = activeBlock ? Math.max(0, xAt(activeBlock.startIndex) - stepW * 0.35) : 0;
  const highlightRight = activeBlock
    ? Math.min(width, xAt(activeBlock.endIndex) + stepW * 0.35)
    : 0;

  // Show tick labels at start, ~1/3, ~2/3, and end
  const labelIndices = Array.from(
    new Set([
      0,
      Math.floor((hours.length - 1) / 3),
      Math.floor(((hours.length - 1) * 2) / 3),
      hours.length - 1,
    ])
  );

  const gradId = React.useId();

  return (
    <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
      <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-slate-500 dark:text-slate-400">
        <span>Feels-like trend (apparent temp)</span>
        <span>Rain bars shown ≥ 15%</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[74px] overflow-visible"
        role="img"
        aria-label="12-hour feels-like temperature and rain probability trend"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6D4AFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#6D4AFF" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Active 4-hour block highlight band */}
        {activeBlock && (
          <rect
            x={highlightX}
            y={4}
            width={Math.max(12, highlightRight - highlightX)}
            height={height - 20}
            rx={6}
            className="fill-[#6D4AFF]/[0.08] dark:fill-[#B8A1FF]/[0.11]"
          />
        )}

        {/* Precipitation Probability Micro-Bars */}
        {hours.map((h, i) => {
          if (h.precipProb === null || h.precipProb < 15) return null;
          const barH = Math.max(3, (h.precipProb / 100) * (plotH * 0.85));
          const barW = Math.min(10, stepW * 0.36);
          return (
            <rect
              key={`rain-${h.time}`}
              x={xAt(i) - barW / 2}
              y={padTop + plotH - barH}
              width={barW}
              height={barH}
              rx={2}
              className="fill-sky-400/45 dark:fill-[#5CE1E6]/35"
            />
          );
        })}

        {/* Temperature Area & Curve */}
        <path d={areaPath} fill={`url(#${gradId})`} />
        <polyline
          fill="none"
          points={linePoints}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-[#6D4AFF] dark:stroke-[#B8A1FF]"
        />

        {/* Key Anchor Nodes & Temperature Callouts */}
        {labelIndices.map((idx) => {
          const h = hours[idx];
          const cx = xAt(idx);
          const cy = yAt(h.feelsLikeC);
          const inActive =
            !activeBlock || (idx >= activeBlock.startIndex && idx <= activeBlock.endIndex);
          return (
            <g key={h.time}>
              <circle
                cx={cx}
                cy={cy}
                r={idx === 0 ? 3.5 : 2.5}
                className={
                  inActive
                    ? 'fill-[#6D4AFF] dark:fill-[#C8F560]'
                    : 'fill-slate-400 dark:fill-slate-500'
                }
              />
              <text
                x={cx}
                y={Math.max(10, cy - 6)}
                textAnchor={idx === 0 ? 'start' : idx === hours.length - 1 ? 'end' : 'middle'}
                className="fill-slate-800 dark:fill-[#F5F3EF] text-[10px] font-mono font-semibold"
              >
                {formatTemp(h.feelsLikeC, tempUnit)}
              </text>
              <text
                x={cx}
                y={height - 3}
                textAnchor={idx === 0 ? 'start' : idx === hours.length - 1 ? 'end' : 'middle'}
                className="fill-slate-500 dark:fill-slate-400 text-[9.5px] font-mono"
              >
                {h.hourLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const OutfitPlannerCard: React.FC<OutfitPlannerCardProps> = ({
  safety,
  bundle,
  tempUnit,
  windUnit,
  distanceUnit = 'km',
}) => {
  const [selectedBlockId, setSelectedBlockId] = useState<string>('all');

  const plan = useMemo(
    () => buildTwelveHourOutfitPlan(bundle, tempUnit, windUnit, distanceUnit),
    [bundle, tempUnit, windUnit, distanceUnit]
  );

  // Reset block selection gracefully if location changes and block id is unavailable
  const activeBlock =
    selectedBlockId === 'all'
      ? null
      : plan.blocks.find((b) => b.id === selectedBlockId) ?? null;

  const activeHeadline = activeBlock ? activeBlock.headline : plan.headline;
  const activeLayers = activeBlock ? activeBlock.layers : plan.fullDayLayers;

  return (
    <div
      data-testid="outfit-planner-card"
      className="lg:col-span-6 rounded-3xl liquid-glass p-5 sm:p-6 flex flex-col justify-between gap-4"
    >
      <div>
        <WeatherSafetyNotice safety={safety} />
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Shirt className="w-4 h-4 text-[#6D4AFF] dark:text-[#B8A1FF]" aria-hidden="true" />
            <span className="font-semibold text-slate-700 dark:text-slate-200">Outfit Planner</span>
            <span aria-hidden="true">·</span>
            <span>Next 12 hours</span>
          </div>

          <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
            {plan.trendSummary}
          </span>
        </div>

        {/* Headline & Precip Trend Summary */}
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2
            data-testid="outfit-planner-headline"
            className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F5F3EF]"
          >
            {activeHeadline}
          </h2>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-[#5CE1E6]">
            <CloudRain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{activeBlock ? activeBlock.summary : plan.precipSummary}</span>
          </span>
        </div>

        {/* Interactive 12-Hour / 4-Hour Window Selector */}
        {plan.blocks.length > 0 && (
          <div
            role="group"
            aria-label="Filter outfit layers by time window"
            className="mt-3.5 inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => setSelectedBlockId('all')}
              aria-pressed={activeBlock === null}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                activeBlock === null
                  ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#F5F3EF]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Full 12h
            </button>
            {plan.blocks.map((block) => {
              const isSelected = activeBlock?.id === block.id;
              return (
                <button
                  key={block.id}
                  type="button"
                  onClick={() => setSelectedBlockId(block.id)}
                  aria-pressed={isSelected}
                  className={`px-2.5 py-1 text-[11px] font-medium font-mono-num rounded-md transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#F5F3EF]'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {block.shortLabel}
                </button>
              );
            })}
          </div>
        )}

        {/* 12-Hour Feels-Like Temperature & Rain Micro-Chart */}
        {plan.available && (
          <TwelveHourTrendStrip
            hours={plan.hours}
            tempUnit={tempUnit}
            activeBlock={activeBlock}
          />
        )}

        {/* Structured Layering Stack */}
        <ul
          aria-label="Recommended clothing layers"
          className="mt-3 divide-y divide-slate-100 dark:divide-white/[0.06]"
        >
          {activeLayers.map((layer) => (
            <li
              key={layer.slot}
              className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs">
                  <Layers
                    className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {layer.slotLabel}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <span className={`font-medium ${TIMING_TONE[layer.timing]}`}>
                    {layer.timingLabel}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-800 dark:text-[#EAECEF] mt-0.5 leading-snug">
                  {layer.suggestion}
                </p>
              </div>
              <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400 sm:text-right shrink-0">
                {layer.reason}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
        {plan.disclaimer}
      </p>
    </div>
  );
};

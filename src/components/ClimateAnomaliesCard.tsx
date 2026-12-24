import React from 'react';
import { BarChart3, CloudRain, RefreshCw, Thermometer } from 'lucide-react';
import type {
  ClimateNormalBaseline,
  DistanceUnit,
  PrecipAnomalyTier,
  TemperatureAnomalyTier,
  TemperatureUnit,
  WeatherBundle,
} from '../types/weather';
import {
  buildClimateAnomalyReport,
  formatPrecipAmount,
  formatSignedPrecipDelta,
  formatSignedTempDelta,
} from '../utils/climate';
import { formatTemp, formatTempPrecise } from '../utils/weather';
import { fetchClimateNormals, readCachedClimateNormals } from '../services/climateNormals';

interface ClimateAnomaliesCardProps {
  bundle: WeatherBundle;
  tempUnit: TemperatureUnit;
  distanceUnit: DistanceUnit;
  className?: string;
}

const TEMP_TIER_TONE: Record<TemperatureAnomalyTier, string> = {
  'much-warmer': 'text-orange-600 dark:text-[#FF9E6D]',
  warmer: 'text-amber-600 dark:text-amber-300',
  'near-normal': 'text-emerald-600 dark:text-[#C8F560]',
  colder: 'text-sky-600 dark:text-[#5CE1E6]',
  'much-colder': 'text-blue-600 dark:text-sky-300',
};

const PRECIP_TIER_TONE: Record<PrecipAnomalyTier, string> = {
  'much-wetter': 'text-sky-600 dark:text-[#5CE1E6]',
  wetter: 'text-cyan-600 dark:text-sky-300',
  'near-normal': 'text-emerald-600 dark:text-[#C8F560]',
  drier: 'text-amber-600 dark:text-amber-300',
  'much-drier': 'text-orange-600 dark:text-[#FF9E6D]',
};

interface DivergingAnomalyBarProps {
  pct: number;
  positiveFillClass: string;
  negativeFillClass: string;
  leftLabel: string;
  centerLabel: string;
  rightLabel: string;
}

const DivergingAnomalyBar: React.FC<DivergingAnomalyBarProps> = ({
  pct,
  positiveFillClass,
  negativeFillClass,
  leftLabel,
  centerLabel,
  rightLabel,
}) => {
  const clamped = Math.max(4, Math.min(96, pct));
  const isPositive = clamped >= 50;
  const fillLeft = isPositive ? 50 : clamped;
  const fillWidth = Math.max(1.5, Math.abs(clamped - 50));

  return (
    <div className="mt-3">
      <div
        aria-hidden="true"
        className="relative h-2 rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-visible"
      >
        {/* Zero / Historical Normal Center Reference Tick */}
        <span className="absolute left-1/2 -top-0.5 -bottom-0.5 w-px -translate-x-1/2 bg-slate-400/70 dark:bg-white/30" />

        {/* Diverging Anomaly Fill */}
        <span
          className={`absolute top-0 bottom-0 rounded-full ${
            isPositive ? positiveFillClass : negativeFillClass
          }`}
          style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
        />

        {/* Marker Dot */}
        <span
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white dark:bg-[#0B0F1A] border-[2.5px] border-slate-900 dark:border-white shadow-xs"
          style={{ left: `${clamped}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
        <span>{leftLabel}</span>
        <span className="text-slate-600 dark:text-slate-300">{centerLabel}</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
};

export const ClimateAnomaliesCard: React.FC<ClimateAnomaliesCardProps> = (props) => {
  // Remount before paint so a failed request cannot leave a different city's normals visible.
  const { location, daily, current } = props.bundle;
  const key = [location.id, location.latitude, location.longitude, daily[0]?.date ?? current.time.slice(0, 10)].join(':');
  return <ClimateAnomaliesContent key={key} {...props} />;
};

const ClimateAnomaliesContent: React.FC<ClimateAnomaliesCardProps> = ({
  bundle,
  tempUnit,
  distanceUnit,
  className = 'sm:col-span-2',
}) => {
  const targetIsoDate = bundle.daily[0]?.date ?? bundle.current.time;
  const [precipWindow, setPrecipWindow] = React.useState<'today' | '7day'>('7day');
  const [retryToken, setRetryToken] = React.useState(0);

  const [baseline, setBaseline] = React.useState<ClimateNormalBaseline | null>(() =>
    readCachedClimateNormals(bundle.location, targetIsoDate)
  );
  const [loading, setLoading] = React.useState<boolean>(() => baseline === null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const cached = retryToken === 0 ? readCachedClimateNormals(bundle.location, targetIsoDate) : null;
    if (cached) {
      setBaseline(cached);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchClimateNormals(bundle.location, targetIsoDate, {
      forceRefresh: retryToken > 0,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setBaseline(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err as Error)?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Climate normals temporarily unavailable.'
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    bundle.location.id,
    bundle.location.latitude,
    bundle.location.longitude,
    targetIsoDate,
    retryToken,
  ]);

  const report = React.useMemo(
    () => (baseline ? buildClimateAnomalyReport(bundle, baseline) : null),
    [bundle, baseline]
  );

  const cardCls =
    `${className} rounded-3xl liquid-glass p-5 flex flex-col justify-between gap-4`.trim();

  const tempScaleSpan = tempUnit === 'F' ? '18°' : '10°';

  const precipObserved =
    report && (precipWindow === 'today' ? report.todayPrecipMm : report.sevenDayPrecipMm);
  const precipNormal = report && report.baseline.normalDailyPrecipMm !== null
    ? report.baseline.normalDailyPrecipMm * (precipWindow === 'today' ? 1 : report.precipDays)
    : null;
  const precipDelta =
    report &&
    (precipWindow === 'today' ? report.todayPrecipDeltaMm : report.sevenDayPrecipDeltaMm);
  const precipPctDiff =
    report &&
    (precipWindow === 'today' ? report.todayPrecipPctDiff : report.sevenDayPrecipPctDiff);
  const precipTier =
    report && (precipWindow === 'today' ? report.todayPrecipTier : report.sevenDayPrecipTier);
  const precipTierLabel =
    report &&
    (precipWindow === 'today' ? report.todayPrecipTierLabel : report.sevenDayPrecipTierLabel);
  const precipGaugePct =
    report &&
    (precipWindow === 'today' ? report.todayPrecipGaugePct : report.sevenDayPrecipGaugePct);

  return (
    <article
      data-testid="climate-anomalies-card"
      aria-label="Climate Anomalies compared to historical normals"
      className={cardCls}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center flex-wrap gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <BarChart3 className="w-4 h-4 text-[#6D4AFF] dark:text-[#B8A1FF]" aria-hidden="true" />
          <span className="text-slate-700 dark:text-slate-200 font-semibold">
            Climate Anomalies
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">
            {baseline ? `Compared with ${baseline.baselinePeriod} · ${baseline.sampleCount} temperature samples` : 'ERA5 historical comparison'}
          </span>
        </div>

        <div
          role="group"
          aria-label="Select precipitation anomaly comparison window"
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08]"
        >
          <button
            type="button"
            onClick={() => setPrecipWindow('today')}
            aria-pressed={precipWindow === 'today'}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
              precipWindow === 'today'
                ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#F5F3EF]'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setPrecipWindow('7day')}
            aria-pressed={precipWindow === '7day'}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
              precipWindow === '7day'
                ? 'bg-white dark:bg-[#1B2236] text-slate-900 dark:text-[#F5F3EF]'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            7-Day Rain
          </button>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && !report && (
        <div
          aria-label="Loading historical climate normals"
          className="grid grid-cols-1 md:grid-cols-12 gap-5 animate-pulse"
        >
          <div className="md:col-span-6 space-y-3">
            <div className="h-3.5 w-32 rounded bg-slate-200/80 dark:bg-white/[0.07]" />
            <div className="h-8 w-28 rounded bg-slate-200/80 dark:bg-white/[0.07]" />
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-white/[0.07]" />
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="h-8 rounded bg-slate-100 dark:bg-white/[0.04]" />
              <div className="h-8 rounded bg-slate-100 dark:bg-white/[0.04]" />
              <div className="h-8 rounded bg-slate-100 dark:bg-white/[0.04]" />
            </div>
          </div>
          <div className="md:col-span-6 space-y-3 border-t md:border-t-0 md:border-l border-slate-100 dark:border-white/[0.06] pt-4 md:pt-0 md:pl-5">
            <div className="h-3.5 w-36 rounded bg-slate-200/80 dark:bg-white/[0.07]" />
            <div className="h-8 w-28 rounded bg-slate-200/80 dark:bg-white/[0.07]" />
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-white/[0.07]" />
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="h-8 rounded bg-slate-100 dark:bg-white/[0.04]" />
              <div className="h-8 rounded bg-slate-100 dark:bg-white/[0.04]" />
              <div className="h-8 rounded bg-slate-100 dark:bg-white/[0.04]" />
            </div>
          </div>
        </div>
      )}

      {/* Error State */}
      {!loading && error && !report && (
        <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs text-slate-600 dark:text-slate-400">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setRetryToken((t) => t + 1)}
            className="inline-flex items-center gap-1.5 font-medium text-[#6D4AFF] dark:text-[#B8A1FF] hover:opacity-80 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] rounded px-2 py-1"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {/* Populated Comparison Grid */}
      {report && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Left: Temperature Anomaly */}
            <div className="md:col-span-6">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
                  <Thermometer
                    className="w-3.5 h-3.5 text-orange-500 dark:text-[#FF9E6D]"
                    aria-hidden="true"
                  />
                  Temperature
                </span>
                <span className={`font-semibold ${TEMP_TIER_TONE[report.tempTier]}`}>
                  {report.tempTierLabel}
                </span>
              </div>

              <div className="mt-2 flex items-baseline gap-2.5 flex-wrap">
                <span
                  data-testid="climate-temp-anomaly"
                  className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums"
                >
                  {formatSignedTempDelta(report.tempAnomalyC, tempUnit)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                  Mean {formatTempPrecise(report.todayMeanC, tempUnit)} vs{' '}
                  {formatTempPrecise(report.baseline.normalMeanC, tempUnit)} norm
                </span>
              </div>

              <DivergingAnomalyBar
                pct={report.tempGaugePct}
                positiveFillClass="bg-gradient-to-r from-amber-400 to-orange-500"
                negativeFillClass="bg-gradient-to-r from-blue-500 to-sky-400"
                leftLabel={`-${tempScaleSpan}`}
                centerLabel={`Norm ${formatTempPrecise(report.baseline.normalMeanC, tempUnit)}`}
                rightLabel={`+${tempScaleSpan}`}
              />

              <dl className="mt-3.5 grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.06] text-xs">
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Current</dt>
                  <dd className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]">
                    {formatTemp(report.observedTempC, tempUnit)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">High / Norm</dt>
                  <dd className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]">
                    {formatTemp(report.todayHighC, tempUnit)}
                    <span className="text-slate-400 dark:text-slate-500 font-normal"> / </span>
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      {formatTemp(report.baseline.normalHighC, tempUnit)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Low / Norm</dt>
                  <dd className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]">
                    {formatTemp(report.todayLowC, tempUnit)}
                    <span className="text-slate-400 dark:text-slate-500 font-normal"> / </span>
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      {formatTemp(report.baseline.normalLowC, tempUnit)}
                    </span>
                  </dd>
                </div>
              </dl>
            </div>

            {/* Right: Precipitation Anomaly */}
            <div className="md:col-span-6 border-t md:border-t-0 md:border-l border-slate-100 dark:border-white/[0.06] pt-4 md:pt-0 md:pl-5">
              {precipObserved !== null && precipNormal !== null && precipDelta !== null && precipTier && precipTierLabel && precipGaugePct !== null ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
                      <CloudRain
                        className="w-3.5 h-3.5 text-sky-500 dark:text-[#5CE1E6]"
                        aria-hidden="true"
                      />
                      Precipitation ({precipWindow === 'today' ? 'Today' : report.precipDays + ' of 7 days'})
                    </span>
                    <span className={`font-semibold ${PRECIP_TIER_TONE[precipTier]}`}>
                      {precipTierLabel}
                    </span>
                  </div>

                  <div className="mt-2 flex items-baseline gap-2.5 flex-wrap">
                    <span
                      data-testid="climate-precip-anomaly"
                      className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F5F3EF] tabular-nums"
                    >
                      {formatSignedPrecipDelta(precipDelta, distanceUnit)}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                      {precipPctDiff !== null
                        ? `${precipPctDiff > 0 ? '+' : ''}${precipPctDiff}% vs normal`
                        : `${formatPrecipAmount(precipObserved, distanceUnit)} expected`}
                    </span>
                  </div>

                  <DivergingAnomalyBar
                    pct={precipGaugePct}
                    positiveFillClass="bg-gradient-to-r from-cyan-400 to-sky-500"
                    negativeFillClass="bg-gradient-to-r from-orange-400 to-amber-400"
                    leftLabel="Drier"
                    centerLabel={`Norm ${formatPrecipAmount(precipNormal, distanceUnit)}`}
                    rightLabel="Wetter"
                  />

                  <dl className="mt-3.5 grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.06] text-xs">
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                        {precipWindow === 'today' ? 'Today' : report.precipDays + '-day total'}
                      </dt>
                      <dd className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]">
                        {formatPrecipAmount(precipObserved, distanceUnit)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-slate-400">30-yr norm</dt>
                      <dd className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]">
                        {formatPrecipAmount(precipNormal, distanceUnit)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-slate-400">Wet-day odds</dt>
                      <dd className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-[#F5F3EF]">
                        {report.baseline.wetDayFrequencyPct}%
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <p className="text-sm">Insufficient precipitation data for this comparison.</p>
              )}
            </div>
          </div>

          {/* Grounded Climate Summary & ERA5 Attribution */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.06] text-xs text-slate-600 dark:text-slate-400">
            <p className="leading-relaxed">{report.summary}</p>
            <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              ERA5 {report.baseline.baselinePeriod} · ±7d window ({report.baseline.sampleCount} temperature samples across {report.baseline.yearsCovered} years)
            </span>
          </div>
        </>
      )}
    </article>
  );
};

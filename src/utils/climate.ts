import type {
  ClimateAnomalyReport,
  ClimateNormalBaseline,
  DistanceUnit,
  PrecipAnomalyTier,
  TemperatureAnomalyTier,
  TemperatureUnit,
  WeatherBundle,
} from '../types/weather';

const MONTH_START_DOY = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function asFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Parses month and day (1-indexed) from an ISO date or timestamp string without timezone drift.
 */
export function extractMonthDay(isoDateOrTimestamp: string): {
  month: number;
  day: number;
  key: string;
} {
  const datePart = isoDateOrTimestamp.split('T')[0] ?? '';
  const parts = datePart.split('-').map(Number);
  if (parts.length >= 3 && Number.isFinite(parts[1]) && Number.isFinite(parts[2])) {
    const month = Math.max(1, Math.min(12, Math.floor(parts[1])));
    const day = Math.max(1, Math.min(31, Math.floor(parts[2])));
    return {
      month,
      day,
      key: `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  return {
    month,
    day,
    key: `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

function toDayOfYear(month: number, day: number): number {
  const mIdx = Math.max(0, Math.min(11, month - 1));
  const clampedDay = Math.max(1, Math.min(31, day));
  return Math.min(365, MONTH_START_DOY[mIdx] + clampedDay);
}

/**
 * Shortest calendar distance in days across the 365-day annual cycle (handles Dec/Jan wrap-around).
 */
export function circularDayDistance(
  monthA: number,
  dayA: number,
  monthB: number,
  dayB: number
): number {
  const doyA = toDayOfYear(monthA, dayA);
  const doyB = toDayOfYear(monthB, dayB);
  const raw = Math.abs(doyA - doyB);
  return Math.min(raw, 365 - raw);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

/**
 * Computes 30-year (1991–2020) historical climate normals from an Open-Meteo Archive daily response
 * using a centered ±windowHalfDays seasonal window around targetIsoDate.
 */
export function computeClimateNormalsFromArchive(
  rawArchive: Record<string, unknown>,
  targetIsoDate: string,
  windowHalfDays = 7,
  fetchedAt = Date.now()
): ClimateNormalBaseline {
  const daily = rawArchive?.daily as Record<string, unknown> | undefined;
  const times = Array.isArray(daily?.time) ? (daily.time as string[]) : [];
  const tMeans = Array.isArray(daily?.temperature_2m_mean) ? daily.temperature_2m_mean : [];
  const tMaxs = Array.isArray(daily?.temperature_2m_max) ? daily.temperature_2m_max : [];
  const tMins = Array.isArray(daily?.temperature_2m_min) ? daily.temperature_2m_min : [];
  const precips = Array.isArray(daily?.precipitation_sum) ? daily.precipitation_sum : [];

  if (times.length === 0) {
    throw new Error('Historical archive response did not include daily observations.');
  }

  const target = extractMonthDay(targetIsoDate);
  const meanTemps: number[] = [];
  const maxTemps: number[] = [];
  const minTemps: number[] = [];
  const dailyPrecips: number[] = [];
  const years = new Set<string>();
  let wetDays = 0;

  for (let i = 0; i < times.length; i++) {
    const tStr = times[i];
    if (typeof tStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(tStr)) continue;
    const parts = tStr.split('-');
    const yearStr = parts[0];
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    if (!Number.isFinite(m) || !Number.isFinite(d)) continue;

    if (circularDayDistance(target.month, target.day, m, d) > windowHalfDays) {
      continue;
    }

    const tMax = asFiniteNumber(tMaxs[i]);
    const tMin = asFiniteNumber(tMins[i]);
    const tMean =
      asFiniteNumber(tMeans[i]) ??
      (tMax !== null && tMin !== null ? (tMax + tMin) / 2 : null);
    const pSum = asFiniteNumber(precips[i]);

    if (tMean !== null) {
      meanTemps.push(tMean);
      years.add(yearStr);
    }
    if (tMax !== null) maxTemps.push(tMax);
    if (tMin !== null) minTemps.push(tMin);
    if (pSum !== null && pSum >= 0) {
      dailyPrecips.push(pSum);
      if (pSum >= 1.0) wetDays++;
    }
  }

  if (meanTemps.length < 5) {
    throw new Error('Insufficient historical climate records for the selected calendar window.');
  }

  const sortedMeans = [...meanTemps].sort((a, b) => a - b);
  const normalMeanC = mean(meanTemps);
  const normalHighC = maxTemps.length > 0 ? mean(maxTemps) : null;
  const normalLowC = minTemps.length > 0 ? mean(minTemps) : null;
  const normalDailyPrecipMm = dailyPrecips.length > 0 ? mean(dailyPrecips) : null;
  const normal7DayPrecipMm = normalDailyPrecipMm === null ? null : normalDailyPrecipMm * 7;
  const wetDayFrequencyPct =
    dailyPrecips.length > 0 ? Math.round((wetDays / dailyPrecips.length) * 100) : null;

  const sortedYears = Array.from(years).sort();
  const baselinePeriod =
    sortedYears.length >= 2
      ? `${sortedYears[0]}–${sortedYears[sortedYears.length - 1]}`
      : sortedYears[0];

  return {
    baselinePeriod,
    centerMonthDay: target.key,
    windowDays: windowHalfDays * 2 + 1,
    sampleCount: meanTemps.length,
    yearsCovered: years.size,
    normalMeanC,
    normalHighC,
    normalLowC,
    tempP10C: percentile(sortedMeans, 0.1),
    tempP90C: percentile(sortedMeans, 0.9),
    normalDailyPrecipMm,
    normal7DayPrecipMm,
    wetDayFrequencyPct,
    fetchedAt,
  };
}

function classifyTemperatureAnomaly(
  anomalyC: number,
  todayMeanC: number,
  baseline: ClimateNormalBaseline
): { tier: TemperatureAnomalyTier; label: string } {
  if (anomalyC >= 4.0 || (anomalyC >= 2.5 && todayMeanC >= baseline.tempP90C)) {
    return { tier: 'much-warmer', label: 'Much warmer than normal' };
  }
  if (anomalyC >= 1.2) {
    return { tier: 'warmer', label: 'Warmer than normal' };
  }
  if (anomalyC <= -4.0 || (anomalyC <= -2.5 && todayMeanC <= baseline.tempP10C)) {
    return { tier: 'much-colder', label: 'Much cooler than normal' };
  }
  if (anomalyC <= -1.2) {
    return { tier: 'colder', label: 'Cooler than normal' };
  }
  return { tier: 'near-normal', label: 'Near seasonal normal' };
}

function classifyPrecipAnomaly(
  observedMm: number,
  normalMm: number
): {
  deltaMm: number;
  pctDiff: number | null;
  tier: PrecipAnomalyTier;
  label: string;
  gaugePct: number;
} {
  const deltaMm = observedMm - normalMm;
  const hasMeaningfulNormal = normalMm >= 0.4;
  const pctDiff = hasMeaningfulNormal ? Math.round((deltaMm / normalMm) * 100) : null;

  // Map percentage difference (-100% -> +150%) or raw mm difference when arid onto 4%..96% gauge centered at 50%
  let normalizedOffset: number;
  if (hasMeaningfulNormal) {
    const ratio = deltaMm / normalMm; // -1.0 = completely dry, +1.0 = 2x normal
    normalizedOffset = ratio >= 0 ? Math.min(1, ratio / 1.5) : Math.max(-1, ratio);
  } else {
    normalizedOffset = Math.max(-1, Math.min(1, deltaMm / 10));
  }
  const gaugePct = Math.max(4, Math.min(96, 50 + normalizedOffset * 46));

  if (!hasMeaningfulNormal) {
    if (observedMm >= 5) {
      return { deltaMm, pctDiff, tier: 'much-wetter', label: 'Unusually wet', gaugePct };
    }
    if (observedMm >= 1.5) {
      return { deltaMm, pctDiff, tier: 'wetter', label: 'Wetter than normal', gaugePct };
    }
    return { deltaMm, pctDiff, tier: 'near-normal', label: 'Seasonally dry', gaugePct };
  }

  const ratio = deltaMm / normalMm;
  if (ratio >= 0.75 && deltaMm >= 2) {
    return { deltaMm, pctDiff, tier: 'much-wetter', label: 'Much wetter than normal', gaugePct };
  }
  if (ratio >= 0.2 && deltaMm >= 0.6) {
    return { deltaMm, pctDiff, tier: 'wetter', label: 'Wetter than normal', gaugePct };
  }
  if (ratio <= -0.7 && Math.abs(deltaMm) >= 1.0) {
    return { deltaMm, pctDiff, tier: 'much-drier', label: 'Much drier than normal', gaugePct };
  }
  if (ratio <= -0.2 && Math.abs(deltaMm) >= 0.5) {
    return { deltaMm, pctDiff, tier: 'drier', label: 'Drier than normal', gaugePct };
  }
  return { deltaMm, pctDiff, tier: 'near-normal', label: 'Near normal rainfall', gaugePct };
}

/**
 * Compares live weather bundle observations & 7-day forecast totals against the 1991–2020 baseline.
 */
export function buildClimateAnomalyReport(
  bundle: WeatherBundle,
  baseline: ClimateNormalBaseline
): ClimateAnomalyReport {
  const today = bundle.daily[0];
  const observedTempC = bundle.current.temperatureC;
  const todayHighC = today ? today.tempMaxC : null;
  const todayLowC = today ? today.tempMinC : null;
  const todayMeanC =
    todayHighC !== null && todayLowC !== null ? (todayHighC + todayLowC) / 2 : observedTempC;

  const tempAnomalyC = todayMeanC - baseline.normalMeanC;
  const currentVsNormalMeanC = observedTempC - baseline.normalMeanC;
  const tempClass = classifyTemperatureAnomaly(tempAnomalyC, todayMeanC, baseline);

  // Center at 50%; ±10°C maps to full bar span (4%..96%)
  const tempGaugePct = Math.max(4, Math.min(96, 50 + (tempAnomalyC / 10) * 46));

  const validRain = (mm: number | null | undefined): mm is number =>
    typeof mm === 'number' && Number.isFinite(mm) && mm >= 0;
  const todayPrecipMm = validRain(today?.precipitationSumMm) ? today.precipitationSumMm : null;
  const totals = bundle.daily.slice(0, 7).map(day => day.precipitationSumMm).filter(validRain);
  const precipDays = totals.length;
  const sevenDayPrecipMm = precipDays ? totals.reduce((sum, mm) => sum + mm, 0) : null;
  const normal = baseline.normalDailyPrecipMm;
  const todayPrecip = todayPrecipMm !== null && normal !== null
    ? classifyPrecipAnomaly(todayPrecipMm, normal) : null;
  const sevenDayPrecip = sevenDayPrecipMm !== null && normal !== null
    ? classifyPrecipAnomaly(sevenDayPrecipMm, normal * precipDays) : null;

  const summaryParts: string[] = [];
  if (tempClass.tier === 'near-normal') {
    summaryParts.push(`Temperatures are tracking close to the ${baseline.baselinePeriod} seasonal average`);
  } else {
    summaryParts.push(
      `Today runs ${tempClass.label.toLowerCase()} for this time of year`
    );
  }

  if (!sevenDayPrecip || precipDays < 7) {
    summaryParts.push('with insufficient data for a full 7-day precipitation comparison');
  } else if (sevenDayPrecip.tier === 'much-wetter' || sevenDayPrecip.tier === 'wetter') {
    summaryParts.push('with a wetter-than-normal 7-day precipitation outlook');
  } else if (sevenDayPrecip.tier === 'much-drier' || sevenDayPrecip.tier === 'drier') {
    summaryParts.push('with a drier-than-normal 7-day precipitation trend');
  } else {
    summaryParts.push('with near-typical precipitation expected over the next 7 days');
  }

  return {
    baseline,
    observedTempC,
    todayMeanC,
    todayHighC,
    todayLowC,
    tempAnomalyC,
    currentVsNormalMeanC,
    tempTier: tempClass.tier,
    tempTierLabel: tempClass.label,
    tempGaugePct,
    todayPrecipMm,
    todayPrecipDeltaMm: todayPrecip?.deltaMm ?? null,
    todayPrecipPctDiff: todayPrecip?.pctDiff ?? null,
    todayPrecipTier: todayPrecip?.tier ?? null,
    todayPrecipTierLabel: todayPrecip?.label ?? null,
    todayPrecipGaugePct: todayPrecip?.gaugePct ?? null,
    precipDays,
    sevenDayPrecipMm,
    sevenDayPrecipDeltaMm: sevenDayPrecip?.deltaMm ?? null,
    sevenDayPrecipPctDiff: sevenDayPrecip?.pctDiff ?? null,
    sevenDayPrecipTier: sevenDayPrecip?.tier ?? null,
    sevenDayPrecipTierLabel: sevenDayPrecip?.label ?? null,
    sevenDayPrecipGaugePct: sevenDayPrecip?.gaugePct ?? null,
    summary: `${summaryParts.join(', ')}.`,
  };
}

export function formatSignedTempDelta(deltaC: number, unit: TemperatureUnit): string {
  const scaled = unit === 'F' ? (deltaC * 9) / 5 : deltaC;
  const rounded = Math.round(scaled * 10) / 10;
  if (Object.is(rounded, -0) || Math.abs(rounded) < 0.05) {
    return `0.0°${unit}`;
  }
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}°${unit}`;
}

export function formatPrecipAmount(mm: number, distanceUnit: DistanceUnit): string {
  const clamped = Math.max(0, mm);
  if (distanceUnit === 'mi') {
    const inches = clamped / 25.4;
    return `${inches.toFixed(2)} in`;
  }
  return `${clamped.toFixed(1)} mm`;
}

export function formatSignedPrecipDelta(deltaMm: number, distanceUnit: DistanceUnit): string {
  if (distanceUnit === 'mi') {
    const inches = deltaMm / 25.4;
    const rounded = Math.round(inches * 100) / 100;
    if (Object.is(rounded, -0) || Math.abs(rounded) < 0.005) return '0.00 in';
    return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)} in`;
  }
  const rounded = Math.round(deltaMm * 10) / 10;
  if (Object.is(rounded, -0) || Math.abs(rounded) < 0.05) return '0.0 mm';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} mm`;
}

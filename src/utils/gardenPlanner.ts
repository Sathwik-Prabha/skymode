import type {
  DailyPoint,
  DistanceUnit,
  GardenCropTier,
  GardenDayPlan,
  GardenPlantingRating,
  GardenWateringAction,
  GardenWateringStatus,
  SevenDayGardenPlan,
  TemperatureUnit,
} from '../types/weather';
import { formatLocalDateShort, formatTemp } from './weather';
import { formatPrecipAmount } from './climate';

const DISCLAIMER =
  'Guidance uses model estimates for a typical garden bed. Soil moisture, drainage, local climate and plant requirements are unknown. Check your soil and local forecast before watering or planting.';

function reported(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function hasPlantingData(day: DailyPoint) {
  return [day.precipitationSumMm, day.precipitationProbabilityMax, day.windSpeedMaxKmh]
    .every(value => reported(value) !== null);
}

function scorePlantingDay(day: DailyPoint, nextDay: DailyPoint | null): number {
  let score = 88;
  const precipMm = reported(day.precipitationSumMm);
  const precipProb = reported(day.precipitationProbabilityMax);
  const wind = reported(day.windSpeedMaxKmh);
  if (precipMm === null || precipProb === null || wind === null) return 0;

  // Severe weather codes (snow / thunderstorms)
  if (day.weatherCode >= 95) score -= 55;
  else if (day.weatherCode >= 71 && day.weatherCode <= 86 && day.weatherCode !== 80 && day.weatherCode !== 81 && day.weatherCode !== 82) {
    score -= 55; // snow codes
  }

  // Overnight low / frost risk
  if (day.tempMinC <= -2) score -= 55;
  else if (day.tempMinC <= 0) score -= 40;
  else if (day.tempMinC < 4) score -= 16;

  // Daytime working & root-establishment warmth
  if (day.tempMaxC < 6) score -= 35;
  else if (day.tempMaxC < 10) score -= 14;
  else if (day.tempMaxC > 32) score -= 36;
  else if (day.tempMaxC > 28) score -= 18;

  // Heavy rain makes soil muddy / waterlogged
  if (precipMm >= 15) score -= 45;
  else if (precipMm >= 7) score -= 28;
  else if (precipMm >= 3) score -= 12;
  else if (precipProb >= 75) score -= 18;
  else if (precipProb >= 55) score -= 8;

  // High wind dries tender seedlings
  if (wind >= 40) score -= 22;
  else if (wind >= 28) score -= 10;

  // Bonus: dry planting day followed by gentle soaking rain next day helps settle roots
  if (precipMm < 2.5 && nextDay) {
    const nextRain = reported(nextDay.precipitationSumMm);
    if (nextRain !== null && nextRain >= 2 && nextRain <= 18) {
      score += 8;
    }
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

function ratingFromScore(score: number): { rating: GardenPlantingRating; label: string } {
  if (score >= 78) return { rating: 'ideal', label: 'Ideal' };
  if (score >= 60) return { rating: 'good', label: 'Good' };
  if (score >= 42) return { rating: 'fair', label: 'Fair' };
  return { rating: 'hold', label: 'Hold' };
}

function determineDayWatering(
  day: DailyPoint,
  nextDay: DailyPoint | null,
  prevRainMm: number | null,
  weeklySurplus: boolean
): { action: GardenWateringAction; label: string } {
  const precipMm = reported(day.precipitationSumMm);
  const precipProb = reported(day.precipitationProbabilityMax);
  const nextRainMm = reported(nextDay?.precipitationSumMm);
  const nextRainProb = reported(nextDay?.precipitationProbabilityMax);

  if (day.tempMinC <= 0 && day.tempMaxC <= 4) {
    return { action: 'frost-hold', label: 'Hold (frost)' };
  }
  if (precipMm !== null && (precipMm >= 3.5 || (precipProb !== null && precipProb >= 65 && precipMm >= 1.5))) {
    return { action: 'skip-rain', label: 'Skip (rain)' };
  }
  if (nextRainMm !== null && (nextRainMm >= 6 || (nextRainProb !== null && nextRainProb >= 70 && nextRainMm >= 3))) {
    return { action: 'wait-rain', label: 'Wait (rain next)' };
  }
  if (precipMm === null || precipProb === null || (nextDay && nextRainMm === null) ||
      (prevRainMm !== null && prevRainMm >= 8) || weeklySurplus) {
    return { action: 'check-soil', label: 'Check soil' };
  }
  if (day.tempMaxC >= 27 && precipMm < 1.5) {
    return { action: 'deep-water', label: 'Deep AM water' };
  }
  if (day.tempMaxC >= 16 && precipMm < 1.5) {
    return { action: 'water-am', label: 'Water AM' };
  }
  return { action: 'check-soil', label: 'Check soil' };
}

function buildDayGuidance(
  day: DailyPoint,
  nextDay: DailyPoint | null,
  rating: GardenPlantingRating,
  watering: GardenWateringAction,
  tempUnit: TemperatureUnit,
  distanceUnit: DistanceUnit
): string {
  const precipMm = reported(day.precipitationSumMm);
  const nextRainMm = reported(nextDay?.precipitationSumMm);
  const rangeStr = `${formatTemp(day.tempMinC, tempUnit)}–${formatTemp(day.tempMaxC, tempUnit)}`;

  if (watering === 'frost-hold') {
    return `Freezing temperatures (${rangeStr}) — hold outdoor watering and protect tender roots with mulch.`;
  }
  if (!hasPlantingData(day)) return 'Rainfall, precipitation probability or wind is unavailable. Check local conditions and soil moisture before planting or watering.';
  if (rating === 'hold' && precipMm !== null && precipMm >= 7) {
    return `Heavy rainfall (${formatPrecipAmount(precipMm, distanceUnit)}) — skip irrigation and avoid working wet soil.`;
  }
  if (watering === 'skip-rain' && precipMm !== null) {
    return `Forecast rain (${formatPrecipAmount(precipMm, distanceUnit)}) handles moisture needs; save transplanting for a drier window.`;
  }
  if (rating === 'ideal' && watering === 'wait-rain' && nextRainMm !== null) {
    return `Prime planting window (${rangeStr}) — low forecast rainfall today, with ${formatPrecipAmount(nextRainMm, distanceUnit)} of rain arriving tomorrow to settle roots.`;
  }
  if (rating === 'ideal') {
    const soilDepth = distanceUnit === 'mi' ? 'top 2 in of soil' : 'top 5 cm of soil';
    return watering === 'check-soil'
      ? `Strong planting conditions (${rangeStr}) with manageable wind — check ${soilDepth} before watering newly set roots.`
      : `Strong planting conditions (${rangeStr}) with manageable wind — water newly set roots gently in the morning.`;
  }
  if (watering === 'deep-water') {
    return `Warm dry stretch (${rangeStr}) — water deeply at dawn to limit evaporation and shade fresh transplants.`;
  }
  if (rating === 'good') {
    const soilDepth = distanceUnit === 'mi' ? 'top 2 in of soil' : 'top 5 cm of soil';
    return `Favorable outdoor garden day (${rangeStr}) — ${watering === 'water-am' ? 'give beds a light morning soak.' : `check ${soilDepth} before watering.`}`;
  }
  if (day.tempMinC <= 1) {
    return `Chilly overnight low (${formatTemp(day.tempMinC, tempUnit)}) — stick to hardy bulbs or cold-tolerant greens and cover tender starts.`;
  }
  return `Mixed conditions (${rangeStr}) — light maintenance works best while checking soil moisture first.`;
}

function classifyCropTier(minWeekLowC: number, avgWeekHighC: number): {
  tier: GardenCropTier;
  guidance: string;
} {
  if (minWeekLowC >= 11 && avgWeekHighC >= 19) {
    return {
      tier: 'warm-season',
      guidance: 'Warm-season crops & annuals (tomatoes, peppers, basil, squash).',
    };
  }
  if (minWeekLowC >= 2 && avgWeekHighC >= 10) {
    return {
      tier: 'cool-season',
      guidance: 'Cool-season greens, peas, herbs, pansies & hardy perennials.',
    };
  }
  if (minWeekLowC > -3 && avgWeekHighC >= 5) {
    return {
      tier: 'hardy-bulbs',
      guidance: 'Dormant perennials, spring bulbs (tulips, garlic) & cold-hardy shrubs.',
    };
  }
  return {
    tier: 'indoor-only',
    guidance: 'Frozen or cold soil — focus on indoor seed starts, herbs, or cold frames.',
  };
}

/**
 * Derives a 7-day Garden Planner evaluating optimal planting windows, crop suitability,
 * frost exposure, and weekly/daily watering requirements from the 7-day forecast.
 */
export function buildSevenDayGardenPlan(
  daily: DailyPoint[],
  tempUnit: TemperatureUnit = 'C',
  distanceUnit: DistanceUnit = 'km'
): SevenDayGardenPlan {
  const slice = daily.slice(0, 7);

  if (slice.length === 0) {
    return {
      available: false,
      optimalWindowLabel: 'Unavailable',
      optimalDayIndex: 0,
      plantingHeadline: '7-day forecast unavailable',
      cropTier: 'indoor-only',
      cropGuidance: 'Garden planting guidance requires upcoming daily temperature and rainfall data.',
      frostNightsCount: 0,
      minWeekLowC: null,
      maxWeekHighC: null,
      weeklyRainMm: null,
      weeklyTargetMm: 25,
      supplementalWaterMm: null,
      moistureCoveragePct: null,
      wateringStatus: 'unavailable',
      wateringHeadline: 'Watering plan unavailable',
      wateringSummary: 'Unable to calculate 7-day rainfall coverage without daily forecast data.',
      days: [],
      disclaimer: DISCLAIMER,
    };
  }

  const minWeekLowC = Math.min(...slice.map((d) => d.tempMinC));
  const maxWeekHighC = Math.max(...slice.map((d) => d.tempMaxC));
  const avgWeekHighC = slice.reduce((acc, d) => acc + d.tempMaxC, 0) / slice.length;
  const frostNightsCount = slice.filter((d) => d.tempMinC <= 0.5).length;

  // Weekly moisture demand scales with daytime heat
  const baseWeeklyTargetMm =
    avgWeekHighC >= 30 ? 38 : avgWeekHighC >= 24 ? 30 : avgWeekHighC >= 13 ? 25 : 16;
  const weeklyTargetMm = Math.round((baseWeeklyTargetMm * (slice.length / 7)) * 10) / 10;

  const rainTotals = slice.map(day => reported(day.precipitationSumMm));
  const weeklyRainMm = rainTotals.every((value): value is number => value !== null)
    ? Math.round(rainTotals.reduce((sum, value) => sum + value, 0) * 10) / 10 : null;
  const supplementalWaterMm = weeklyRainMm === null ? null
    : Math.max(0, Math.round((weeklyTargetMm - weeklyRainMm) * 10) / 10);
  const moistureCoveragePct = weeklyRainMm === null ? null
    : Math.max(0, Math.min(100, Math.round((weeklyRainMm / weeklyTargetMm) * 100)));
  const weeklySurplus = weeklyRainMm !== null && weeklyRainMm >= weeklyTargetMm * 1.1;

  // Score each day
  const rawScores = slice.map((d, i) => scorePlantingDay(d, slice[i + 1] ?? null));
  let bestIdx = 0;
  for (let i = 1; i < rawScores.length; i++) {
    if (rawScores[i] > rawScores[bestIdx]) {
      bestIdx = i;
    }
  }
  const bestScore = rawScores[bestIdx];
  const hasViablePlantingDay = bestScore >= 48;

  const days: GardenDayPlan[] = slice.map((d, i) => {
    const { dayName, dateShort } = formatLocalDateShort(d.date, i);
    const score = rawScores[i];
    const { rating, label: plantingLabel } = ratingFromScore(score);
    const prevRain = reported(slice[i - 1]?.precipitationSumMm);
    const watering = determineDayWatering(d, slice[i + 1] ?? null, prevRain, weeklySurplus);
    const dayGuidance = buildDayGuidance(
      d,
      slice[i + 1] ?? null,
      rating,
      watering.action,
      tempUnit,
      distanceUnit
    );

    return {
      date: d.date,
      dayName,
      dateShort,
      tempMaxC: d.tempMaxC,
      tempMinC: d.tempMinC,
      precipMm: reported(d.precipitationSumMm),
      precipProb: reported(d.precipitationProbabilityMax),
      windMaxKmh: reported(d.windSpeedMaxKmh),
      plantingScore: score,
      plantingRating: rating,
      plantingLabel: hasPlantingData(d) ? plantingLabel : 'Incomplete forecast',
      isOptimalDay: hasViablePlantingDay && i === bestIdx,
      wateringAction: watering.action,
      wateringLabel: watering.label,
      dayGuidance,
    };
  });

  // Determine optimal window headline (include adjacent ideal/good day if consecutive)
  let optimalWindowLabel: string;
  let plantingHeadline: string;
  if (!slice.some(hasPlantingData)) {
    optimalWindowLabel = 'Unavailable';
    plantingHeadline = 'Planting window unavailable with incomplete forecasts';
  } else if (!hasViablePlantingDay) {
    optimalWindowLabel = 'Hold outdoor planting';
    plantingHeadline =
      frostNightsCount >= 3
        ? 'Freeze risk across the week'
        : 'Wait for calmer, drier soil';
  } else {
    const bestDay = days[bestIdx];
    const nextDay = days[bestIdx + 1];
    if (nextDay && nextDay.plantingScore >= bestScore - 8 && nextDay.plantingScore >= 65) {
      optimalWindowLabel = `${bestDay.dayName}–${nextDay.dayName}`;
    } else {
      optimalWindowLabel =
        bestIdx === 0 ? `Today · ${bestDay.dateShort}` : `${bestDay.dayName} · ${bestDay.dateShort}`;
    }
    plantingHeadline =
      bestDay.plantingRating === 'ideal'
        ? `Best window: ${optimalWindowLabel}`
        : `Fair window: ${optimalWindowLabel}`;
  }

  // Classify 7-day watering requirement
  let wateringStatus: GardenWateringStatus;
  let wateringHeadline: string;
  let wateringSummary: string;

  if (weeklyRainMm === null || supplementalWaterMm === null) {
    wateringStatus = 'unavailable';
    wateringHeadline = 'Watering estimate unavailable';
    wateringSummary = 'Rainfall is missing for part of the forecast. Check soil moisture before watering.';
  } else if (frostNightsCount >= 5 && maxWeekHighC <= 5) {
    wateringStatus = 'skip';
    wateringHeadline = 'Pause outdoor watering';
    wateringSummary = `Cold stretch (${formatTemp(minWeekLowC, tempUnit)} lows) — dormant beds need minimal moisture.`;
  } else if (weeklyRainMm >= weeklyTargetMm * 0.9) {
    wateringStatus = 'skip';
    wateringHeadline = 'Skip manual watering';
    const coverageVerb = weeklyRainMm >= weeklyTargetMm ? 'exceeds' : 'nearly meets';
    wateringSummary = `${formatPrecipAmount(weeklyRainMm, distanceUnit)} of forecast rain ${coverageVerb} the ${formatPrecipAmount(weeklyTargetMm, distanceUnit)} weekly bed target.`;
  } else if (supplementalWaterMm <= 10) {
    wateringStatus = 'light';
    wateringHeadline = 'Light top-up watering';
    wateringSummary = `Add ~${formatPrecipAmount(supplementalWaterMm, distanceUnit)} across dry mornings to complement ${formatPrecipAmount(weeklyRainMm, distanceUnit)} of rain.`;
  } else if (supplementalWaterMm <= 22) {
    wateringStatus = 'moderate';
    wateringHeadline = 'Water 2–3× this week';
    wateringSummary = `Plan ~${formatPrecipAmount(supplementalWaterMm, distanceUnit)} of supplemental watering (${formatPrecipAmount(weeklyRainMm, distanceUnit)} rain forecast).`;
  } else {
    wateringStatus = 'heavy';
    wateringHeadline = 'Deep watering needed';
    wateringSummary = `Dry warm week — supply ~${formatPrecipAmount(supplementalWaterMm, distanceUnit)} in deep early-morning sessions.`;
  }

  const cropInfo = classifyCropTier(minWeekLowC, avgWeekHighC);

  return {
    available: true,
    optimalWindowLabel,
    optimalDayIndex: bestIdx,
    plantingHeadline,
    cropTier: cropInfo.tier,
    cropGuidance: cropInfo.guidance,
    frostNightsCount,
    minWeekLowC,
    maxWeekHighC,
    weeklyRainMm,
    weeklyTargetMm,
    supplementalWaterMm,
    moistureCoveragePct,
    wateringStatus,
    wateringHeadline,
    wateringSummary,
    days,
    disclaimer: DISCLAIMER,
  };
}

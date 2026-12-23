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
  'General 7-day garden guidance from forecast air temperatures and rainfall — always check local soil moisture and microclimate frost pockets.';

function scorePlantingDay(day: DailyPoint, nextDay: DailyPoint | null): number {
  let score = 88;
  const precipMm = Math.max(0, day.precipitationSumMm ?? 0);
  const precipProb = Math.max(0, day.precipitationProbabilityMax ?? 0);
  const wind = Math.max(0, day.windSpeedMaxKmh ?? 0);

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
    const nextRain = Math.max(0, nextDay.precipitationSumMm ?? 0);
    if (nextRain >= 2 && nextRain <= 18) {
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
  prevRainMm: number,
  weeklySurplus: boolean
): { action: GardenWateringAction; label: string } {
  const precipMm = Math.max(0, day.precipitationSumMm ?? 0);
  const precipProb = Math.max(0, day.precipitationProbabilityMax ?? 0);
  const nextRainMm = nextDay ? Math.max(0, nextDay.precipitationSumMm ?? 0) : 0;
  const nextRainProb = nextDay ? Math.max(0, nextDay.precipitationProbabilityMax ?? 0) : 0;

  if (day.tempMinC <= 0 && day.tempMaxC <= 4) {
    return { action: 'frost-hold', label: 'Hold (frost)' };
  }
  if (precipMm >= 3.5 || (precipProb >= 65 && precipMm >= 1.5)) {
    return { action: 'skip-rain', label: 'Skip (rain)' };
  }
  if (nextRainMm >= 6 || (nextRainProb >= 70 && nextRainMm >= 3)) {
    return { action: 'wait-rain', label: 'Wait (rain next)' };
  }
  if (prevRainMm >= 8 || weeklySurplus) {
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
  const precipMm = Math.max(0, day.precipitationSumMm ?? 0);
  const nextRainMm = nextDay ? Math.max(0, nextDay.precipitationSumMm ?? 0) : 0;
  const rangeStr = `${formatTemp(day.tempMinC, tempUnit)}–${formatTemp(day.tempMaxC, tempUnit)}`;

  if (watering === 'frost-hold') {
    return `Freezing temperatures (${rangeStr}) — hold outdoor watering and protect tender roots with mulch.`;
  }
  if (rating === 'hold' && precipMm >= 7) {
    return `Heavy rainfall (${formatPrecipAmount(precipMm, distanceUnit)}) — skip irrigation and avoid working wet soil.`;
  }
  if (watering === 'skip-rain') {
    return `Forecast rain (${formatPrecipAmount(precipMm, distanceUnit)}) handles moisture needs; save transplanting for a drier window.`;
  }
  if (rating === 'ideal' && watering === 'wait-rain') {
    return `Prime planting window (${rangeStr}) — dry soil today with ${formatPrecipAmount(nextRainMm, distanceUnit)} of rain arriving tomorrow to settle roots.`;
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
      weeklyRainMm: 0,
      weeklyTargetMm: 25,
      supplementalWaterMm: 0,
      moistureCoveragePct: 0,
      wateringStatus: 'light',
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

  const weeklyRainMm =
    Math.round(slice.reduce((acc, d) => acc + Math.max(0, d.precipitationSumMm ?? 0), 0) * 10) / 10;
  const supplementalWaterMm = Math.max(0, Math.round((weeklyTargetMm - weeklyRainMm) * 10) / 10);
  const moistureCoveragePct =
    weeklyTargetMm > 0 ? Math.max(0, Math.min(100, Math.round((weeklyRainMm / weeklyTargetMm) * 100))) : 100;

  const weeklySurplus = weeklyRainMm >= weeklyTargetMm * 1.1;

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
    const prevRain = i > 0 ? Math.max(0, slice[i - 1].precipitationSumMm ?? 0) : 0;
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
      precipMm: Math.max(0, d.precipitationSumMm ?? 0),
      precipProb: Math.max(0, Math.round(d.precipitationProbabilityMax ?? 0)),
      windMaxKmh: Math.max(0, d.windSpeedMaxKmh ?? 0),
      plantingScore: score,
      plantingRating: rating,
      plantingLabel,
      isOptimalDay: hasViablePlantingDay && i === bestIdx,
      wateringAction: watering.action,
      wateringLabel: watering.label,
      dayGuidance,
    };
  });

  // Determine optimal window headline (include adjacent ideal/good day if consecutive)
  let optimalWindowLabel: string;
  let plantingHeadline: string;
  if (!hasViablePlantingDay) {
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

  if (frostNightsCount >= 5 && maxWeekHighC <= 5) {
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

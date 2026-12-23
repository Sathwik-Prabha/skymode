import type {
  DistanceUnit,
  HourlyPoint,
  OutfitHourlyPoint,
  OutfitLayerItem,
  OutfitTimeBlock,
  TemperatureUnit,
  TwelveHourOutfitPlan,
  WeatherBundle,
  WindUnit,
} from '../types/weather';
import {
  formatLocalIsoHour,
  formatTemp,
  formatWind,
  getWeatherCondition,
} from './weather';
import { formatPrecipAmount } from './climate';

const DISCLAIMER =
  'Layering guidance derived from the next 12 hours of model forecasts — adjust for personal comfort and activity level.';

function toOutfitHourlyPoint(pt: HourlyPoint, index: number): OutfitHourlyPoint {
  return {
    time: pt.time,
    hourLabel: index === 0 ? 'Now' : formatLocalIsoHour(pt.time, false),
    temperatureC: pt.temperatureC,
    feelsLikeC: pt.apparentTemperatureC ?? pt.temperatureC,
    precipProb: Math.max(0, Math.min(100, pt.precipitationProbability ?? 0)),
    precipMm: Math.max(0, pt.precipitationMm ?? 0),
    windSpeedKmh: Math.max(0, pt.windSpeedKmh ?? 0),
    weatherCode: pt.weatherCode,
    isDay: pt.isDay,
  };
}

function isWetHour(pt: OutfitHourlyPoint): boolean {
  const cond = getWeatherCondition(pt.weatherCode, pt.isDay);
  return (
    pt.precipProb >= 40 ||
    pt.precipMm >= 0.35 ||
    cond.atmosphere === 'rainy' ||
    cond.atmosphere === 'thunderstorm'
  );
}

function isSnowHour(pt: OutfitHourlyPoint): boolean {
  const cond = getWeatherCondition(pt.weatherCode, pt.isDay);
  return cond.atmosphere === 'snow';
}

function formatTempDeltaSpan(swingC: number, tempUnit: TemperatureUnit): string {
  const scaled = tempUnit === 'F' ? Math.round((swingC * 9) / 5) : Math.round(swingC);
  return `${scaled}°${tempUnit}`;
}

function buildLayersForMetrics(params: {
  minFeelsC: number;
  maxFeelsC: number;
  startFeelsC: number;
  maxPrecipProb: number;
  totalPrecipMm: number;
  maxWindKmh: number;
  hasRain: boolean;
  hasSnow: boolean;
  hasStorm: boolean;
  wetStartLabel: string | null;
  coolestHourLabel: string | null;
  isWetNow: boolean;
  maxUv: number;
  hasDaylight: boolean;
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  distanceUnit: DistanceUnit;
}): OutfitLayerItem[] {
  const {
    minFeelsC,
    maxFeelsC,
    startFeelsC,
    maxPrecipProb,
    totalPrecipMm,
    maxWindKmh,
    hasRain,
    hasSnow,
    hasStorm,
    wetStartLabel,
    coolestHourLabel,
    isWetNow,
    maxUv,
    hasDaylight,
    tempUnit,
    windUnit,
    distanceUnit,
  } = params;

  const layers: OutfitLayerItem[] = [];
  const tempSwingC = maxFeelsC - minFeelsC;
  const coolsSignificantlyLater = startFeelsC - minFeelsC >= 4;

  // 1. Base Layer — anchored to peak warmth so you don't overheat indoors or at peak afternoon
  if (maxFeelsC >= 27) {
    layers.push({
      slot: 'base',
      slotLabel: 'Base',
      suggestion: 'Ultra-light cotton or linen tee with breathable bottoms',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `Peaks near ${formatTemp(maxFeelsC, tempUnit)}`,
    });
  } else if (maxFeelsC >= 18) {
    layers.push({
      slot: 'base',
      slotLabel: 'Base',
      suggestion: 'Breathable short-sleeve tee or light shirt',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `Warmest around ${formatTemp(maxFeelsC, tempUnit)}`,
    });
  } else if (maxFeelsC >= 10) {
    layers.push({
      slot: 'base',
      slotLabel: 'Base',
      suggestion: 'Long-sleeve tee or fine-knit base with full trousers',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `Cool range ${formatTemp(minFeelsC, tempUnit)}–${formatTemp(maxFeelsC, tempUnit)}`,
    });
  } else {
    layers.push({
      slot: 'base',
      slotLabel: 'Base',
      suggestion: 'Thermal or merino long-sleeve base layer with warm trousers',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `Cold feels-like down to ${formatTemp(minFeelsC, tempUnit)}`,
    });
  }

  // 2. Mid Layer — handles temperature swings and crisp-to-cold air
  if (minFeelsC < 4) {
    layers.push({
      slot: 'mid',
      slotLabel: 'Mid',
      suggestion: 'Heavy fleece, wool sweater, or quilted insulated mid-layer',
      timing: startFeelsC < 8 ? 'wear-now' : 'pack-later',
      timingLabel: startFeelsC < 8 ? 'Wear now' : coolestHourLabel ? `Add by ${coolestHourLabel}` : 'Pack along',
      reason: `Drops to ${formatTemp(minFeelsC, tempUnit)}`,
    });
  } else if (minFeelsC < 14) {
    const packLater = startFeelsC >= 16 && coolsSignificantlyLater;
    layers.push({
      slot: 'mid',
      slotLabel: 'Mid',
      suggestion: 'Crewneck sweater, overshirt, or light packable fleece',
      timing: packLater ? 'pack-later' : 'wear-now',
      timingLabel: packLater
        ? coolestHourLabel
          ? `Add by ${coolestHourLabel}`
          : 'Pack along'
        : 'Wear now',
      reason: packLater
        ? `Cools ${formatTempDeltaSpan(startFeelsC - minFeelsC, tempUnit)} to ${formatTemp(minFeelsC, tempUnit)}`
        : `Feels-like dips to ${formatTemp(minFeelsC, tempUnit)}`,
    });
  } else if (minFeelsC < 19 && tempSwingC >= 5) {
    layers.push({
      slot: 'mid',
      slotLabel: 'Mid',
      suggestion: 'Light cardigan or zip hoodie you can slip on later',
      timing: startFeelsC >= 20 ? 'pack-later' : 'optional',
      timingLabel: startFeelsC >= 20 && coolestHourLabel ? `Pack for ${coolestHourLabel}` : 'Optional',
      reason: `${formatTempDeltaSpan(tempSwingC, tempUnit)} temperature swing`,
    });
  }

  // 3. Outer Shell — driven by rain, snow, wind, or sub-10°C cold
  if (hasSnow) {
    layers.push({
      slot: 'outer',
      slotLabel: 'Outer',
      suggestion: 'Insulated waterproof parka or weatherproof winter coat',
      timing: isWetNow || startFeelsC <= 5 ? 'wear-now' : 'pack-later',
      timingLabel:
        isWetNow || startFeelsC <= 5
          ? 'Wear now'
          : wetStartLabel
            ? `Ready by ${wetStartLabel}`
            : 'Pack along',
      reason: `Snow risk (${Math.round(maxPrecipProb)}%) near ${formatTemp(minFeelsC, tempUnit)}`,
    });
  } else if (hasRain || hasStorm) {
    const heavyRain = totalPrecipMm >= 4 || maxPrecipProb >= 70 || hasStorm;
    layers.push({
      slot: 'outer',
      slotLabel: 'Outer',
      suggestion:
        minFeelsC < 10
          ? 'Warm waterproof hooded jacket or lined trench'
          : heavyRain
            ? 'Seam-sealed waterproof rain shell with hood'
            : 'Lightweight water-resistant windbreaker or shell',
      timing: isWetNow ? 'wear-now' : 'pack-later',
      timingLabel: isWetNow
        ? 'Wear now'
        : wetStartLabel
          ? `Needed by ${wetStartLabel}`
          : 'Pack along',
      reason:
        maxPrecipProb >= 35
          ? `Up to ${Math.round(maxPrecipProb)}% rain chance`
          : `${formatPrecipAmount(totalPrecipMm, distanceUnit)} rainfall expected`,
    });
  } else if (minFeelsC < 6) {
    layers.push({
      slot: 'outer',
      slotLabel: 'Outer',
      suggestion: 'Insulated puffer or structured wool overcoat',
      timing: startFeelsC < 10 ? 'wear-now' : 'pack-later',
      timingLabel:
        startFeelsC < 10 ? 'Wear now' : coolestHourLabel ? `Add by ${coolestHourLabel}` : 'Pack along',
      reason: `Chilly air down to ${formatTemp(minFeelsC, tempUnit)}`,
    });
  } else if (maxWindKmh >= 24) {
    layers.push({
      slot: 'outer',
      slotLabel: 'Outer',
      suggestion: 'Wind-blocking shell or light utility jacket',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `Breezes up to ${formatWind(maxWindKmh, windUnit)}`,
    });
  } else if (minFeelsC < 15) {
    const packLater = startFeelsC >= 18;
    layers.push({
      slot: 'outer',
      slotLabel: 'Outer',
      suggestion: 'Light denim jacket, chore coat, or packable windbreaker',
      timing: packLater ? 'pack-later' : 'wear-now',
      timingLabel: packLater
        ? coolestHourLabel
          ? `Pack for ${coolestHourLabel}`
          : 'Pack along'
        : 'Wear now',
      reason: `Cooler stretch near ${formatTemp(minFeelsC, tempUnit)}`,
    });
  }

  // 4. Rain Gear / Footwear / Accessories
  if (hasSnow) {
    layers.push({
      slot: 'accessories',
      slotLabel: 'Gear',
      suggestion: 'Waterproof grip boots, knit beanie, and insulated gloves',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: 'Slick winter footing & cold windchill',
    });
  } else if (hasRain || hasStorm) {
    layers.push({
      slot: 'accessories',
      slotLabel: 'Gear',
      suggestion: 'Compact umbrella and water-resistant sneakers or boots',
      timing: isWetNow ? 'wear-now' : 'pack-later',
      timingLabel: isWetNow
        ? 'Carry now'
        : wetStartLabel
          ? `Pack for ${wetStartLabel}`
          : 'Pack along',
      reason: wetStartLabel ? `Wet weather from ${wetStartLabel}` : `Peak ${Math.round(maxPrecipProb)}% rain risk`,
    });
  } else if (minFeelsC <= 3) {
    layers.push({
      slot: 'accessories',
      slotLabel: 'Gear',
      suggestion: 'Warm scarf, beanie, and light gloves for exposed air',
      timing: startFeelsC <= 5 ? 'wear-now' : 'pack-later',
      timingLabel: startFeelsC <= 5 ? 'Wear now' : 'Pack along',
      reason: `Near-freezing feel (${formatTemp(minFeelsC, tempUnit)})`,
    });
  } else if (hasDaylight && maxUv >= 5) {
    layers.push({
      slot: 'accessories',
      slotLabel: 'Gear',
      suggestion: 'Sunglasses, cap, and SPF for midday sun',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `UV index reaches ${maxUv.toFixed(1)}`,
    });
  } else {
    layers.push({
      slot: 'accessories',
      slotLabel: 'Gear',
      suggestion: 'Everyday comfortable sneakers or walking shoes',
      timing: 'wear-now',
      timingLabel: 'Wear now',
      reason: `Dry outlook (${Math.round(maxPrecipProb)}% max rain chance)`,
    });
  }

  return layers;
}

function buildHeadline(params: {
  minFeelsC: number;
  maxFeelsC: number;
  hasRain: boolean;
  hasSnow: boolean;
  tempSwingC: number;
}): string {
  const { minFeelsC, maxFeelsC, hasRain, hasSnow, tempSwingC } = params;
  if (hasSnow) return 'Insulated winter layers';
  if (hasRain && minFeelsC < 12) return 'Warm layers + rain shell';
  if (hasRain) return 'Breathable layers + rain gear';
  if (tempSwingC >= 6) return 'Adaptable multi-layer fit';
  if (maxFeelsC >= 27) return 'Light & breathable all window';
  if (minFeelsC < 6) return 'Cold-weather thermal stack';
  if (minFeelsC < 14) return 'Crisp everyday layering';
  return 'Easy mild-weather layers';
}

/**
 * Builds a 12-hour Outfit Planner analyzing hourly temperature and precipitation trends,
 * splitting the horizon into three 4-hour blocks plus a unified 12-hour layering stack.
 */
export function buildTwelveHourOutfitPlan(
  bundle: WeatherBundle,
  tempUnit: TemperatureUnit = 'C',
  windUnit: WindUnit = 'kmh',
  distanceUnit: DistanceUnit = 'km'
): TwelveHourOutfitPlan {
  const rawSlice = bundle.hourly.slice(0, 12);

  if (rawSlice.length < 2) {
    const fallbackPt: OutfitHourlyPoint = {
      time: bundle.current.time,
      hourLabel: 'Now',
      temperatureC: bundle.current.temperatureC,
      feelsLikeC: bundle.current.apparentTemperatureC,
      precipProb: bundle.current.precipitationProbability ?? 0,
      precipMm: bundle.current.precipitationMm ?? 0,
      windSpeedKmh: bundle.current.windSpeedKmh ?? 0,
      weatherCode: bundle.current.weatherCode,
      isDay: bundle.current.isDay,
    };
    const hasSnow = isSnowHour(fallbackPt);
    const hasRain = !hasSnow && isWetHour(fallbackPt);
    const layers = buildLayersForMetrics({
      minFeelsC: fallbackPt.feelsLikeC,
      maxFeelsC: fallbackPt.feelsLikeC,
      startFeelsC: fallbackPt.feelsLikeC,
      maxPrecipProb: fallbackPt.precipProb,
      totalPrecipMm: fallbackPt.precipMm,
      maxWindKmh: fallbackPt.windSpeedKmh,
      hasRain,
      hasSnow,
      hasStorm: getWeatherCondition(fallbackPt.weatherCode, fallbackPt.isDay).atmosphere === 'thunderstorm',
      wetStartLabel: hasRain || hasSnow ? 'Now' : null,
      coolestHourLabel: null,
      isWetNow: hasRain || hasSnow,
      maxUv: bundle.current.uvIndex ?? 0,
      hasDaylight: bundle.current.isDay,
      tempUnit,
      windUnit,
      distanceUnit,
    });

    return {
      available: false,
      headline: buildHeadline({
        minFeelsC: fallbackPt.feelsLikeC,
        maxFeelsC: fallbackPt.feelsLikeC,
        hasRain,
        hasSnow,
        tempSwingC: 0,
      }),
      trendSummary: `Current feels-like ${formatTemp(fallbackPt.feelsLikeC, tempUnit)} (12h trend unavailable)`,
      precipSummary: hasRain || hasSnow ? 'Active precipitation' : 'Dry conditions right now',
      hours: [fallbackPt],
      minFeelsC: fallbackPt.feelsLikeC,
      maxFeelsC: fallbackPt.feelsLikeC,
      tempSwingC: 0,
      maxPrecipProb: fallbackPt.precipProb,
      wetStartLabel: hasRain || hasSnow ? 'Now' : null,
      blocks: [],
      fullDayLayers: layers,
      disclaimer: DISCLAIMER,
    };
  }

  const hours = rawSlice.map((pt, idx) => toOutfitHourlyPoint(pt, idx));
  const feelsArr = hours.map((h) => h.feelsLikeC);
  const minFeelsC = Math.min(...feelsArr);
  const maxFeelsC = Math.max(...feelsArr);
  const startFeelsC = hours[0].feelsLikeC;
  const endFeelsC = hours[hours.length - 1].feelsLikeC;
  const tempSwingC = maxFeelsC - minFeelsC;

  const coolestIdx = feelsArr.indexOf(minFeelsC);
  const coolestHourLabel = coolestIdx > 0 ? hours[coolestIdx].hourLabel : null;

  const maxPrecipProb = Math.max(...hours.map((h) => h.precipProb));
  const totalPrecipMm = hours.reduce((acc, h) => acc + h.precipMm, 0);
  const maxWindKmh = Math.max(...hours.map((h) => h.windSpeedKmh));
  const maxUv = Math.max(...rawSlice.map((h) => h.uvIndex ?? 0));
  const hasDaylight = hours.some((h) => h.isDay);

  const firstWetIdx = hours.findIndex((h) => isWetHour(h) || isSnowHour(h));
  const wetStartLabel = firstWetIdx >= 0 ? hours[firstWetIdx].hourLabel : null;
  const hasSnow = hours.some(isSnowHour);
  const hasStorm = hours.some(
    (h) => getWeatherCondition(h.weatherCode, h.isDay).atmosphere === 'thunderstorm'
  );
  const hasRain = !hasSnow && (firstWetIdx >= 0 || maxPrecipProb >= 40 || totalPrecipMm >= 0.8);
  const isWetNow = isWetHour(hours[0]) || isSnowHour(hours[0]);

  const netShiftC = endFeelsC - startFeelsC;
  let trendSummary: string;
  if (netShiftC <= -3) {
    trendSummary = `Feels cooling ${formatTemp(startFeelsC, tempUnit)} → ${formatTemp(endFeelsC, tempUnit)}`;
  } else if (netShiftC >= 3) {
    trendSummary = `Feels warming ${formatTemp(startFeelsC, tempUnit)} → ${formatTemp(endFeelsC, tempUnit)}`;
  } else if (tempSwingC >= 5) {
    trendSummary = `Feels ${formatTemp(minFeelsC, tempUnit)}–${formatTemp(maxFeelsC, tempUnit)}`;
  } else {
    trendSummary = `Feels steady ${formatTemp(minFeelsC, tempUnit)}–${formatTemp(maxFeelsC, tempUnit)}`;
  }

  let precipSummary: string;
  if (hasSnow) {
    precipSummary =
      wetStartLabel && wetStartLabel !== 'Now'
        ? `Snow likely by ${wetStartLabel} (${Math.round(maxPrecipProb)}%)`
        : `Snow expected (${Math.round(maxPrecipProb)}%)`;
  } else if (hasRain) {
    precipSummary =
      wetStartLabel && wetStartLabel !== 'Now'
        ? `Rain risk from ${wetStartLabel} (${Math.round(maxPrecipProb)}%)`
        : `Wet stretch (${Math.round(maxPrecipProb)}% peak)`;
  } else if (maxPrecipProb >= 20) {
    precipSummary = `Low rain risk (up to ${Math.round(maxPrecipProb)}%)`;
  } else {
    precipSummary = 'Dry next 12 hours';
  }

  const fullDayLayers = buildLayersForMetrics({
    minFeelsC,
    maxFeelsC,
    startFeelsC,
    maxPrecipProb,
    totalPrecipMm,
    maxWindKmh,
    hasRain,
    hasSnow,
    hasStorm,
    wetStartLabel,
    coolestHourLabel,
    isWetNow,
    maxUv,
    hasDaylight,
    tempUnit,
    windUnit,
    distanceUnit,
  });

  // Partition into up to 3 balanced 4-hour segments for interactive planning
  const blockSize = Math.max(2, Math.ceil(hours.length / 3));
  const blocks: OutfitTimeBlock[] = [];
  for (let start = 0; start < hours.length; start += blockSize) {
    const end = Math.min(hours.length - 1, start + blockSize - 1);
    const seg = hours.slice(start, end + 1);
    const rawSeg = rawSlice.slice(start, end + 1);
    if (seg.length === 0) continue;

    const segFeels = seg.map((h) => h.feelsLikeC);
    const segMin = Math.min(...segFeels);
    const segMax = Math.max(...segFeels);
    const segAvg = segFeels.reduce((a, b) => a + b, 0) / segFeels.length;
    const segPrecipProb = Math.max(...seg.map((h) => h.precipProb));
    const segPrecipMm = seg.reduce((a, h) => a + h.precipMm, 0);
    const segWind = Math.max(...seg.map((h) => h.windSpeedKmh));
    const segUv = Math.max(...rawSeg.map((h) => h.uvIndex ?? 0));
    const segSnow = seg.some(isSnowHour);
    const segStorm = seg.some(
      (h) => getWeatherCondition(h.weatherCode, h.isDay).atmosphere === 'thunderstorm'
    );
    const segWetIdx = seg.findIndex((h) => isWetHour(h) || isSnowHour(h));
    const segRain = !segSnow && (segWetIdx >= 0 || segPrecipProb >= 40 || segPrecipMm >= 0.4);
    const segWetLabel = segWetIdx >= 0 ? seg[segWetIdx].hourLabel : null;

    const startLbl = seg[0].hourLabel;
    const endLbl = seg[seg.length - 1].hourLabel;
    const rangeLabel = start === end ? startLbl : `${startLbl}–${endLbl}`;
    const shortLabel = start === 0 ? 'Next 4h' : `${startLbl}–${endLbl}`;

    const segLayers = buildLayersForMetrics({
      minFeelsC: segMin,
      maxFeelsC: segMax,
      startFeelsC: seg[0].feelsLikeC,
      maxPrecipProb: segPrecipProb,
      totalPrecipMm: segPrecipMm,
      maxWindKmh: segWind,
      hasRain: segRain,
      hasSnow: segSnow,
      hasStorm: segStorm,
      wetStartLabel: segWetLabel,
      coolestHourLabel: null,
      isWetNow: segWetIdx === 0,
      maxUv: segUv,
      hasDaylight: seg.some((h) => h.isDay),
      tempUnit,
      windUnit,
      distanceUnit,
    });

    const segHeadline = buildHeadline({
      minFeelsC: segMin,
      maxFeelsC: segMax,
      hasRain: segRain,
      hasSnow: segSnow,
      tempSwingC: segMax - segMin,
    });

    const segSummary = `Feels like ${formatTemp(segMin, tempUnit)}${
      Math.round(segMax) !== Math.round(segMin) ? `–${formatTemp(segMax, tempUnit)}` : ''
    } · ${
      segSnow
        ? `snow chance ${Math.round(segPrecipProb)}%`
        : segRain
          ? `rain chance ${Math.round(segPrecipProb)}%`
          : `dry (${Math.round(segPrecipProb)}% rain)`
    }`;

    blocks.push({
      id: `block-${blocks.length}`,
      label: rangeLabel,
      shortLabel,
      startIndex: start,
      endIndex: end,
      minFeelsC: segMin,
      maxFeelsC: segMax,
      avgFeelsC: segAvg,
      maxPrecipProb: segPrecipProb,
      totalPrecipMm: segPrecipMm,
      maxWindKmh: segWind,
      hasRain: segRain,
      hasSnow: segSnow,
      headline: segHeadline,
      summary: segSummary,
      layers: segLayers,
    });
  }

  return {
    available: true,
    headline: buildHeadline({ minFeelsC, maxFeelsC, hasRain, hasSnow, tempSwingC }),
    trendSummary,
    precipSummary,
    hours,
    minFeelsC,
    maxFeelsC,
    tempSwingC,
    maxPrecipProb,
    wetStartLabel,
    blocks,
    fullDayLayers,
    disclaimer: DISCLAIMER,
  };
}

import type {
  RadarCellSample,
  RadarFrame,
  RadarGridCoord,
  RadarGridSpec,
  RadarTimeline,
} from '../types/weather';

export interface OpenMeteoPointHourlyPayload {
  latitude?: number;
  longitude?: number;
  timezone?: string;
  hourly?: {
    time?: string[];
    precipitation?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    weather_code?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    wind_direction_10m?: Array<number | null>;
  };
}

const CARDINAL_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function roundCoord(val: number): number {
  return Math.round(val * 10000) / 10000;
}

/**
 * Generates a 3x3 geographic grid centered on the active city (~145 km x 145 km footprint).
 * Row 0 = North, Row 1 = Center, Row 2 = South; Col 0 = West, Col 1 = Center, Col 2 = East.
 */
export function buildRadarGridSpec(
  centerLat: number,
  centerLon: number,
  spanLatDeg = 0.65
): RadarGridSpec {
  const safeLat = clamp(centerLat, -82, 82);
  const cosLat = Math.max(0.25, Math.cos((safeLat * Math.PI) / 180));
  const spanLonDeg = Math.min(2.6, spanLatDeg / cosLat);

  const rowOffsets = [spanLatDeg, 0, -spanLatDeg]; // North -> South
  const colOffsets = [-spanLonDeg, 0, spanLonDeg]; // West -> East

  const coords: RadarGridCoord[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const latitude = roundCoord(clamp(safeLat + rowOffsets[row], -85, 85));
      let rawLon = centerLon + colOffsets[col];
      if (rawLon > 180) rawLon -= 360;
      if (rawLon < -180) rawLon += 360;
      const longitude = roundCoord(clamp(rawLon, -179.9, 179.9));
      coords.push({ row, col, latitude, longitude });
    }
  }

  // Bounds extend half a grid step past the outer sample centers so the overlay covers the full region cleanly
  const halfStepLat = spanLatDeg * 0.5;
  const halfStepLon = spanLonDeg * 0.5;
  const north = roundCoord(clamp(safeLat + spanLatDeg + halfStepLat, -85, 85));
  const south = roundCoord(clamp(safeLat - spanLatDeg - halfStepLat, -85, 85));
  const east = roundCoord(clamp(centerLon + spanLonDeg + halfStepLon, -179.9, 179.9));
  const west = roundCoord(clamp(centerLon - spanLonDeg - halfStepLon, -179.9, 179.9));

  // 1 deg latitude ≈ 111.32 km
  const radiusKm = Math.round((spanLatDeg + halfStepLat) * 111.32);

  return {
    centerLat: roundCoord(safeLat),
    centerLon: roundCoord(centerLon),
    rows: 3,
    cols: 3,
    spanLatDeg: roundCoord(spanLatDeg),
    spanLonDeg: roundCoord(spanLonDeg),
    radiusKm,
    bounds: { north, south, east, west },
    coords,
  };
}

/**
 * Meteorological wind_direction_10m is the bearing wind blows FROM (0° = from North).
 * Precipitation bands drift TOWARD the opposite bearing (+180°).
 */
export function windFromToDriftHeading(windFromDeg: number): number {
  const normalized = ((windFromDeg % 360) + 360) % 360;
  return (normalized + 180) % 360;
}

export function headingToCardinal8(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  return CARDINAL_8[Math.round(normalized / 45) % 8];
}

export function formatDriftLabel(movementHeadingDeg: number | null, windSpeedKmh: number | null): string {
  if (movementHeadingDeg === null || windSpeedKmh === null) return 'Wind direction unavailable';
  if (!Number.isFinite(windSpeedKmh) || windSpeedKmh < 4) {
    return 'Nearly stationary';
  }
  return `Moving ${headingToCardinal8(movementHeadingDeg)}`;
}

export function classifyRadarIntensity(
  maxPrecipMm: number | null,
  maxPrecipProb: number | null
): RadarFrame['intensityLabel'] {
  if (maxPrecipMm === null || maxPrecipProb === null) return 'Unavailable';
  if (maxPrecipMm >= 4.0) return 'Heavy rain';
  if (maxPrecipMm >= 1.2) return 'Moderate rain';
  if (maxPrecipMm >= 0.1) return 'Light rain';
  if (maxPrecipProb >= 20) return 'Chance';
  return 'Dry';
}

function computeCircularMeanWind(cells: RadarCellSample[]): {
  meanSpeedKmh: number | null;
  meanDirDeg: number | null;
} {
  let sumX = 0;
  let sumY = 0;
  let speedSum = 0;
  let count = 0;

  for (const cell of cells) {
    if (cell.windSpeedKmh === null || cell.windDirDeg === null) continue;
    const speed = cell.windSpeedKmh;
    const rad = (cell.windDirDeg * Math.PI) / 180;
    const weight = Math.max(1, speed);
    sumX += Math.sin(rad) * weight;
    sumY += Math.cos(rad) * weight;
    speedSum += speed;
    count++;
  }

  if (count === 0) {
    return { meanSpeedKmh: null, meanDirDeg: null };
  }

  const meanSpeedKmh = Math.round((speedSum / count) * 10) / 10;
  const angleRad = Math.atan2(sumX, sumY);
  const meanDirDeg = Math.round(((angleRad * 180) / Math.PI + 360) % 360);
  return { meanSpeedKmh, meanDirDeg };
}

/**
 * Normalizes Open-Meteo's multi-coordinate forecast response (array of 9 hourly payloads)
 * into a chronological sequence of RadarFrames (Now -> +6h).
 */
export function normalizeOpenMeteoRadarGrid(
  rawResponse: OpenMeteoPointHourlyPayload | OpenMeteoPointHourlyPayload[],
  gridSpec: RadarGridSpec,
  maxFrames = 7,
  fetchedAt = Date.now()
): RadarTimeline {
  const pointList: OpenMeteoPointHourlyPayload[] = Array.isArray(rawResponse)
    ? rawResponse
    : [rawResponse];

  const centerPoint = pointList[4] ?? pointList[0];
  const baseTimes = centerPoint?.hourly?.time ?? [];
  const frameCount = Math.min(maxFrames, baseTimes.length);
  const timezone = centerPoint?.timezone ?? 'UTC';

  const frames: RadarFrame[] = [];
  let hasAnyPrecipitation = false;
  let nextWetFrameIndex: number | null = null;
  let peakPrecipMm: number | null = null;
  let peakPrecipProb: number | null = null;
  const reported = (value?: number | null) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const knownMax = (values: (number | null)[]) => {
    const known = values.filter((value): value is number => value !== null);
    return known.length ? Math.max(...known) : null;
  };
  const positions = pointList.map(point => new Map(point.hourly?.time?.map((time, idx) => [time, idx])));


  for (let i = 0; i < frameCount; i++) {
    const cells: RadarCellSample[] = [];
    for (let idx = 0; idx < gridSpec.coords.length; idx++) {
      const h = pointList[idx]?.hourly;
      const slot = positions[idx]?.get(baseTimes[i]) ?? -1;
      const precipMm = reported(h?.precipitation?.[slot]);
      const rawProbability = reported(h?.precipitation_probability?.[slot]);
      const precipProb = rawProbability === null ? null : clamp(Math.round(rawProbability), 0, 100);
      const weatherCode = reported(h?.weather_code?.[slot]);
      const windSpeedKmh = reported(h?.wind_speed_10m?.[slot]);
      const rawDirection = reported(h?.wind_direction_10m?.[slot]);
      const windDirDeg = rawDirection === null ? null : rawDirection % 360;

      cells.push({
        precipMm,
        precipProb,
        weatherCode,
        windSpeedKmh,
        windDirDeg,
      });
    }

    const centerCell = cells[4];
    const maxPrecipMm = knownMax(cells.map(c => c.precipMm));
    const maxPrecipProb = knownMax(cells.map(c => c.precipProb));

    const { meanSpeedKmh, meanDirDeg } = computeCircularMeanWind(cells);
    const movementHeadingDeg = meanDirDeg === null ? null : windFromToDriftHeading(meanDirDeg);
    const movementLabel = formatDriftLabel(movementHeadingDeg, meanSpeedKmh);
    const intensityLabel = cells.some(cell => cell.precipMm === null || cell.precipProb === null)
      ? 'Unavailable' : classifyRadarIntensity(maxPrecipMm, maxPrecipProb);

    const isWet = (maxPrecipMm !== null && maxPrecipMm >= 0.05) || (maxPrecipProb !== null && maxPrecipProb >= 20);
    if (isWet) {
      hasAnyPrecipitation = true;
      if (nextWetFrameIndex === null) {
        nextWetFrameIndex = i;
      }
    }

    peakPrecipMm = knownMax([peakPrecipMm, maxPrecipMm]);
    peakPrecipProb = knownMax([peakPrecipProb, maxPrecipProb]);

    frames.push({
      time: baseTimes[i],
      offsetHours: i,
      cells,
      centerPrecipMm: centerCell?.precipMm ?? null,
      centerPrecipProb: centerCell?.precipProb ?? null,
      maxPrecipMm,
      maxPrecipProb,
      meanWindSpeedKmh: meanSpeedKmh,
      meanWindDirDeg: meanDirDeg,
      movementHeadingDeg,
      movementLabel,
      intensityLabel,
    });
  }

  return {
    gridSpec,
    timezone,
    frames,
    hasAnyPrecipitation,
    nextWetFrameIndex,
    peakPrecipMm,
    peakPrecipProb,
    fetchedAt,
  };
}

/**
 * Smoothly blends two consecutive hourly RadarFrames for animated playback (frac in [0, 1]).
 */
export function interpolateRadarFrameCells(
  frameA: RadarFrame,
  frameB: RadarFrame,
  frac: number
): RadarCellSample[] {
  const t = clamp(frac, 0, 1);
  const blend = (a: number | null, b: number | null) => t === 0 ? a : t === 1 ? b
    : a === null || b === null ? null : a + (b - a) * t;
  return frameA.cells.map((cellA, idx) => {
    const cellB = frameB.cells[idx] ?? cellA;
    return {
      precipMm: blend(cellA.precipMm, cellB.precipMm),
      precipProb: blend(cellA.precipProb, cellB.precipProb),
      weatherCode: t < 0.5 ? cellA.weatherCode : cellB.weatherCode,
      windSpeedKmh: blend(cellA.windSpeedKmh, cellB.windSpeedKmh),
      windDirDeg: t < 0.5 ? cellA.windDirDeg : cellB.windDirDeg,
    };
  });
}

/**
 * Bilinearly samples the 3x3 Open-Meteo precipitation grid at normalized coordinates u (west->east) and v (north->south),
 * with soft radial edge feathering so radar plumes blend naturally onto the map.
 */
export function sampleBilinearField(
  cells: RadarCellSample[],
  u: number,
  v: number
): { precipMm: number | null; precipProb: number | null; edgeFade: number } {
  if (cells.length < 9) {
    return { precipMm: null, precipProb: null, edgeFade: 0 };
  }

  // Map normalized canvas [0, 1] onto the 3x3 sample centers [0, 2]
  const gx = clamp(u * 2, 0, 2);
  const gy = clamp(v * 2, 0, 2);

  const x0 = Math.min(1, Math.floor(gx));
  const y0 = Math.min(1, Math.floor(gy));
  const x1 = x0 + 1;
  const y1 = y0 + 1;

  // Smoothstep weights reduce blocky grid corners while preserving exact cell peaks
  const txRaw = gx - x0;
  const tyRaw = gy - y0;
  const tx = txRaw * txRaw * (3 - 2 * txRaw);
  const ty = tyRaw * tyRaw * (3 - 2 * tyRaw);

  const c00 = cells[y0 * 3 + x0];
  const c10 = cells[y0 * 3 + x1];
  const c01 = cells[y1 * 3 + x0];
  const c11 = cells[y1 * 3 + x1];

  const blend = (a: number | null, b: number | null, t: number) => t === 0 ? a : t === 1 ? b
    : a === null || b === null ? null : a + (b - a) * t;
  const precipMm = blend(blend(c00.precipMm, c10.precipMm, tx), blend(c01.precipMm, c11.precipMm, tx), ty);
  const precipProb = blend(blend(c00.precipProb, c10.precipProb, tx), blend(c01.precipProb, c11.precipProb, tx), ty);

  // Radial vignette fade from r=0.72 to r=0.98 so there is never a hard rectangular box
  const dx = (u - 0.5) * 2;
  const dy = (v - 0.5) * 2;
  const dist = Math.hypot(dx, dy);
  const edgeFade = dist >= 0.98 ? 0 : dist <= 0.7 ? 1 : 1 - (dist - 0.7) / 0.28;

  return { precipMm, precipProb, edgeFade };
}

/**
 * Converts precipitation rate (mm/h) and probability (%) to an RGBA meteorological radar color.
 * Returns alpha = 0 when skies are dry (never invents precipitation).
 */
export function precipToRgba(
  precipMm: number | null,
  precipProb: number | null,
  edgeFade = 1
): [number, number, number, number] {
  if (edgeFade <= 0 || precipMm === null || precipProb === null) return [0, 0, 0, 0];

  // Strictly dry -> transparent
  if (precipMm < 0.05 && precipProb < 20) {
    return [0, 0, 0, 0];
  }

  let r = 56;
  let g = 189;
  let b = 248;
  let alpha = 0;

  if (precipMm < 0.15) {
    // Low-rate / probability-driven light shower potential (soft sky cyan)
    const probNorm = clamp((precipProb - 18) / 82, 0, 1);
    const rateBoost = clamp(precipMm / 0.15, 0, 1);
    const strength = Math.max(probNorm * 0.65, rateBoost * 0.85);
    r = 56;
    g = 196;
    b = 248;
    alpha = 0.14 + strength * 0.28;
  } else if (precipMm < 1.2) {
    // Light rain: cyan -> crisp azure
    const t = clamp((precipMm - 0.15) / 1.05, 0, 1);
    r = Math.round(56 + (14 - 56) * t);
    g = Math.round(189 + (165 - 189) * t);
    b = Math.round(248 + (233 - 248) * t);
    alpha = 0.42 + t * 0.18;
  } else if (precipMm < 4.0) {
    // Moderate rain: azure -> electric indigo
    const t = clamp((precipMm - 1.2) / 2.8, 0, 1);
    r = Math.round(37 + (99 - 37) * t);
    g = Math.round(130 + (102 - 130) * t);
    b = Math.round(246 + (241 - 246) * t);
    alpha = 0.6 + t * 0.14;
  } else if (precipMm < 9.0) {
    // Heavy rain: electric violet -> vivid lavender-magenta
    const t = clamp((precipMm - 4.0) / 5.0, 0, 1);
    r = Math.round(139 + (192 - 139) * t);
    g = Math.round(92 + (38 - 92) * t);
    b = Math.round(246 + (211 - 246) * t);
    alpha = 0.74 + t * 0.1;
  } else {
    // Intense storm core: magenta -> bright rose-amber
    const t = clamp((precipMm - 9.0) / 8.0, 0, 1);
    r = Math.round(219 + (245 - 219) * t);
    g = Math.round(39 + (158 - 39) * t);
    b = Math.round(119 + (11 - 119) * t);
    alpha = 0.86;
  }

  return [r, g, b, Math.round(clamp(alpha * edgeFade, 0, 1) * 255)];
}

/**
 * Formats an Open-Meteo local ISO timestamp ("YYYY-MM-DDTHH:MM") into a short hour label ("3 PM", "Now").
 */
export function formatRadarHourLabel(isoTime: string, offsetHours: number): string {
  if (offsetHours === 0) return 'Now';
  const timePart = isoTime.split('T')[1];
  if (!timePart) return `+${offsetHours}h`;
  const hour24 = parseInt(timePart.slice(0, 2), 10);
  if (Number.isNaN(hour24)) return `+${offsetHours}h`;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12} ${suffix}`;
}

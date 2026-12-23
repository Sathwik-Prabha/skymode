import type { ClockFormat, WeatherBundle } from '../types/weather.ts';
import { formatLiveLocalIso, formatLocalIsoHour } from './weather.ts';

export type SolarTransitPhase =
  | 'night'
  | 'pre-dawn'
  | 'golden-morning'
  | 'morning'
  | 'solar-noon'
  | 'afternoon'
  | 'evening'
  | 'golden-evening'
  | 'twilight';

export interface SolarTransitArcGeometry {
  viewBoxWidth: number;
  viewBoxHeight: number;
  horizonY: number;
  centerX: number;
  radiusX: number;
  radiusY: number;
  sunriseX: number;
  sunsetX: number;
  sunX: number;
  sunY: number;
  aboveHorizonPathD: string;
  preDawnPathD: string;
  postSunsetPathD: string;
  traversedPathD: string | null;
  traversedFillD: string | null;
}

export interface SolarTransitData {
  available: boolean;
  isAboveHorizon: boolean;
  phase: SolarTransitPhase;
  phaseLabel: string;
  progress: number; // 0..1 across daylight window
  progressPct: number; // 0..100
  relativeAltitudePct: number; // 0..100 peak at solar noon
  localTimeIso: string | null;
  localTimeLabel: string;
  sunriseIso: string | null;
  sunsetIso: string | null;
  solarNoonIso: string | null;
  sunriseLabel: string;
  sunsetLabel: string;
  solarNoonLabel: string;
  daylightMinutes: number;
  daylightLabel: string;
  elapsedMinutes: number;
  remainingMinutes: number;
  statusCountdownLabel: string;
  arc: SolarTransitArcGeometry;
}

const VIEWBOX_W = 360;
const VIEWBOX_H = 152;
const HORIZON_Y = 104;
const CENTER_X = 180;
const RADIUS_X = 122;
const RADIUS_Y = 76;
const SUNRISE_X = CENTER_X - RADIUS_X; // 58
const SUNSET_X = CENTER_X + RADIUS_X; // 302
const SUB_LEFT_X = 20;
const SUB_RIGHT_X = 340;
const SUB_BOTTOM_Y = 128;

const ABOVE_HORIZON_PATH_D = `M ${SUNRISE_X} ${HORIZON_Y} A ${RADIUS_X} ${RADIUS_Y} 0 0 1 ${SUNSET_X} ${HORIZON_Y}`;
const PRE_DAWN_PATH_D = `M ${SUB_LEFT_X} ${SUB_BOTTOM_Y} Q 40 124 ${SUNRISE_X} ${HORIZON_Y}`;
const POST_SUNSET_PATH_D = `M ${SUNSET_X} ${HORIZON_Y} Q 320 124 ${SUB_RIGHT_X} ${SUB_BOTTOM_Y}`;

function parseLocalMinutes(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = /T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function buildIsoWithMinutes(referenceIso: string, totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  const datePrefix = referenceIso.split('T')[0] || '2026-01-01';
  return `${datePrefix}T${hh}:${mm}`;
}

function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function evalQuadBezier(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number
): { x: number; y: number } {
  const inv = 1 - t;
  return {
    x: inv * inv * x0 + 2 * inv * t * cx + t * t * x1,
    y: inv * inv * y0 + 2 * inv * t * cy + t * t * y1,
  };
}

function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes live sun transit metrics, phase classification, and SVG arc geometry
 * from a WeatherBundle's sunrise/sunset ephemeris and city timezone.
 */
export function computeSolarTransit(
  bundle: WeatherBundle,
  clockFormat: ClockFormat = '12h',
  now: Date = new Date(),
  overrideLocalIso?: string | null
): SolarTransitData {
  const today = bundle.daily[0];
  const sunriseIso = today?.sunrise ?? null;
  const sunsetIso = today?.sunset ?? null;
  const localTimeIso =
    overrideLocalIso ?? formatLiveLocalIso(now, bundle.timezone) ?? bundle.current.time ?? null;

  const riseMin = parseLocalMinutes(sunriseIso);
  const setMin = parseLocalMinutes(sunsetIso);
  const nowMin = parseLocalMinutes(localTimeIso);

  if (riseMin === null || setMin === null || nowMin === null || setMin <= riseMin) {
    return {
      available: false,
      isAboveHorizon: bundle.current.isDay,
      phase: bundle.current.isDay ? 'morning' : 'night',
      phaseLabel: bundle.current.isDay ? 'Daylight' : 'Night',
      progress: bundle.current.isDay ? 0.5 : 0,
      progressPct: bundle.current.isDay ? 50 : 0,
      relativeAltitudePct: bundle.current.isDay ? 50 : 0,
      localTimeIso,
      localTimeLabel: formatLocalIsoHour(localTimeIso, true, clockFormat),
      sunriseIso,
      sunsetIso,
      solarNoonIso: null,
      sunriseLabel: formatLocalIsoHour(sunriseIso, true, clockFormat),
      sunsetLabel: formatLocalIsoHour(sunsetIso, true, clockFormat),
      solarNoonLabel: '—',
      daylightMinutes: 0,
      daylightLabel: 'Unavailable',
      elapsedMinutes: 0,
      remainingMinutes: 0,
      statusCountdownLabel: 'Ephemeris unavailable',
      arc: {
        viewBoxWidth: VIEWBOX_W,
        viewBoxHeight: VIEWBOX_H,
        horizonY: HORIZON_Y,
        centerX: CENTER_X,
        radiusX: RADIUS_X,
        radiusY: RADIUS_Y,
        sunriseX: SUNRISE_X,
        sunsetX: SUNSET_X,
        sunX: CENTER_X,
        sunY: HORIZON_Y,
        aboveHorizonPathD: ABOVE_HORIZON_PATH_D,
        preDawnPathD: PRE_DAWN_PATH_D,
        postSunsetPathD: POST_SUNSET_PATH_D,
        traversedPathD: null,
        traversedFillD: null,
      },
    };
  }

  const daylightMinutes = setMin - riseMin;
  const solarNoonMin = riseMin + daylightMinutes / 2;
  const solarNoonIso = buildIsoWithMinutes(sunriseIso!, solarNoonMin);

  const isAboveHorizon = nowMin >= riseMin && nowMin <= setMin;
  const rawProgress = (nowMin - riseMin) / daylightMinutes;
  const progress = Math.max(0, Math.min(1, rawProgress));
  const progressPct = Math.round(progress * 100);
  const elapsedMinutes = isAboveHorizon ? nowMin - riseMin : nowMin > setMin ? daylightMinutes : 0;
  const remainingMinutes = isAboveHorizon ? setMin - nowMin : 0;

  // Determine solar phase & concise human status
  let phase: SolarTransitPhase;
  let phaseLabel: string;
  let statusCountdownLabel: string;

  if (isAboveHorizon) {
    const minsSinceRise = nowMin - riseMin;
    const minsToSet = setMin - nowMin;
    const minsFromNoon = Math.abs(nowMin - solarNoonMin);

    if (minsSinceRise <= 45) {
      phase = 'golden-morning';
      phaseLabel = 'Golden hour';
    } else if (minsToSet <= 45) {
      phase = 'golden-evening';
      phaseLabel = 'Golden hour';
    } else if (minsFromNoon <= 35) {
      phase = 'solar-noon';
      phaseLabel = 'Solar zenith';
    } else if (nowMin < solarNoonMin) {
      phase = 'morning';
      phaseLabel = 'Morning ascent';
    } else if (nowMin >= 17 * 60) {
      // 5 PM+ before sunset is evening, never afternoon
      // (e.g. Johannesburg 6:11 PM, sunset 7:00 PM).
      phase = 'evening';
      phaseLabel = 'Evening descent';
    } else {
      phase = 'afternoon';
      phaseLabel = 'Afternoon descent';
    }

    statusCountdownLabel =
      minsToSet <= 1 ? 'Setting now' : `${formatDurationMinutes(minsToSet)} to sunset`;
  } else if (nowMin < riseMin) {
    const minsToRise = riseMin - nowMin;
    if (minsToRise <= 45) {
      phase = 'pre-dawn';
      phaseLabel = 'Dawn twilight';
    } else {
      phase = 'night';
      phaseLabel = 'Before sunrise';
    }
    statusCountdownLabel = `${formatDurationMinutes(minsToRise)} to sunrise`;
  } else {
    const minsSinceSet = nowMin - setMin;
    const tomorrowRiseMin = parseLocalMinutes(bundle.daily[1]?.sunrise ?? null) ?? riseMin;
    const minsToNextRise = 1440 - nowMin + tomorrowRiseMin;

    if (minsSinceSet <= 45) {
      phase = 'twilight';
      phaseLabel = 'Dusk twilight';
    } else {
      phase = 'night';
      phaseLabel = 'After sunset';
    }
    statusCountdownLabel = `${formatDurationMinutes(minsToNextRise)} to sunrise`;
  }

  // Compute exact sun orb coordinates on the elliptical arc (or sub-horizon extensions)
  let sunX: number;
  let sunY: number;
  let relativeAltitudePct = 0;
  let traversedPathD: string | null = null;
  let traversedFillD: string | null = null;

  if (isAboveHorizon) {
    const theta = Math.PI * (1 - progress);
    sunX = roundCoord(CENTER_X + RADIUS_X * Math.cos(theta));
    sunY = roundCoord(HORIZON_Y - RADIUS_Y * Math.sin(theta));
    relativeAltitudePct = Math.round(Math.sin(Math.PI * progress) * 100);

    if (progress > 0.004) {
      traversedPathD = `M ${SUNRISE_X} ${HORIZON_Y} A ${RADIUS_X} ${RADIUS_Y} 0 0 1 ${sunX} ${sunY}`;
      traversedFillD = `${traversedPathD} L ${sunX} ${HORIZON_Y} Z`;
    }
  } else if (nowMin < riseMin) {
    const t = Math.max(0, Math.min(1, nowMin / Math.max(1, riseMin)));
    const pt = evalQuadBezier(t, SUB_LEFT_X, SUB_BOTTOM_Y, 40, 124, SUNRISE_X, HORIZON_Y);
    sunX = roundCoord(pt.x);
    sunY = roundCoord(pt.y);
  } else {
    const nightAfter = Math.max(1, 1440 - setMin);
    const t = Math.max(0, Math.min(1, (nowMin - setMin) / nightAfter));
    const pt = evalQuadBezier(t, SUNSET_X, HORIZON_Y, 320, 124, SUB_RIGHT_X, SUB_BOTTOM_Y);
    sunX = roundCoord(pt.x);
    sunY = roundCoord(pt.y);
  }

  return {
    available: true,
    isAboveHorizon,
    phase,
    phaseLabel,
    progress,
    progressPct,
    relativeAltitudePct,
    localTimeIso,
    localTimeLabel: formatLocalIsoHour(localTimeIso, true, clockFormat),
    sunriseIso,
    sunsetIso,
    solarNoonIso,
    sunriseLabel: formatLocalIsoHour(sunriseIso, true, clockFormat),
    sunsetLabel: formatLocalIsoHour(sunsetIso, true, clockFormat),
    solarNoonLabel: formatLocalIsoHour(solarNoonIso, true, clockFormat),
    daylightMinutes,
    daylightLabel: formatDurationMinutes(daylightMinutes),
    elapsedMinutes,
    remainingMinutes,
    statusCountdownLabel,
    arc: {
      viewBoxWidth: VIEWBOX_W,
      viewBoxHeight: VIEWBOX_H,
      horizonY: HORIZON_Y,
      centerX: CENTER_X,
      radiusX: RADIUS_X,
      radiusY: RADIUS_Y,
      sunriseX: SUNRISE_X,
      sunsetX: SUNSET_X,
      sunX,
      sunY,
      aboveHorizonPathD: ABOVE_HORIZON_PATH_D,
      preDawnPathD: PRE_DAWN_PATH_D,
      postSunsetPathD: POST_SUNSET_PATH_D,
      traversedPathD,
      traversedFillD,
    },
  };
}

import type { WeatherAtmosphere, WeatherBundle } from '../types/weather';
import { computeDaylightInfo, getMoonPhaseInfo, getWeatherCondition } from './weather';

export type Sky3DMode =
  | 'live'
  | 'sunny'
  | 'rainy'
  | 'thunderstorm'
  | 'snow'
  | 'clear-night'
  | 'cosmos';
export type Sky3DCameraPreset = 'overview' | 'tower' | 'sky';

export interface DynamicScatteringParams {
  turbidity: number; // 1.0 (alpine clear) .. 6.0 (heavy mist/snow/storm)
  mieG: number; // Henyey-Greenstein forward scattering anisotropy (0.55..0.86)
  sunVisibility: number; // 0..1 solar disc & scatter strength
  storminess: number; // 0..1 storm density & dark base
  rainVirga: number; // 0..1 falling rain-shaft curtains under clouds
  snowHalo: number; // 0..1 22-deg ice crystal halo & parhelia sun dogs
  snowAccumulation: number; // 0..1 snow cover on basalt stacks & mountains
  lighthouseBeam: number; // 0..1 sweeping volumetric coastal lighthouse beam
  iceFloeVisibility: number; // 0..1 drifting Arctic sea-ice plates on water
  seabirdActivity: number; // 0..1 gliding coastal seabirds on sunlit thermals
}

export interface VolumetricSnowParams {
  snowIntensity: number; // 0..1 active volumetric snowfall density
  windDriftX: number; // m/s lateral wind advection along world X
  windDriftZ: number; // m/s lateral wind advection along world Z
  windSpeedNorm: number; // 0..1 normalized wind gust factor
  turbulenceAmp: number; // swirling 3D eddy flutter amplitude (m)
  fallSpeed: number; // slow buoyant terminal settling speed (m/s, distinct from rain)
  focusDistance: number; // thin-lens focal plane distance from camera (m)
  dofAperture: number; // Circle-of-Confusion blur aperture strength (0..1)
  accumulationDepth: number; // 0..1 depth-mapped optical & boundary-layer accumulation
}

export interface AuroraRibbonParams {
  active: boolean; // true during nighttime conditions with low cloud cover
  intensity: number; // 0..1 effective 3D aurora curtain luminosity
  waveSpeed: number; // sin-wave flow speed along magnetic curtain (rad/s)
  waveAmplitude: number; // sin-wave vertex displacement scale (0..1.4)
  shimmerFreq: number; // magnetic field-line striation frequency
  cloudAttenuation: number; // 0..1 clear-sky transmittance factor
}

export interface LightningSegment {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  intensity: number;
}

export interface Sky3DTelemetry {
  mode: Sky3DMode;
  isPreviewMode: boolean;
  atmosphere: WeatherAtmosphere;
  label: string;
  timeLabel: string;
  temperatureC: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  windSpeedReported: boolean;
  windDirectionReported: boolean;
  precipProbability: number;
  precipMm: number;
  cloudCoverage: number; // 0..1 (for 3D scene rendering)
  cloudCoverageReported: boolean;
  mistOpacity: number;
  celestialVisibility: number;
  showStarField: boolean;
  isNight: boolean;
  sunElevationRad: number; // radians above horizon (negative when below)
  sunAzimuthRad: number;
  moonPhase: number; // 0..1
  moonPhaseName: string;
  moonIlluminationPct: number;
  auroraIntensity: number; // 0..1
  cosmosDepth: number; // 0..1
  meteorRate: number; // 0..1
  rainbowIntensity: number; // 0..1
  precipType: 'none' | 'rain' | 'snow' | 'storm';
  precipIntensity: number; // 0..1
  lightningActive: boolean;
  anemometerRadPerSec: number;
  palette: {
    skyTop: string;
    skyMid: string;
    skyHorizon: string;
    fogColor: string;
    fogDensity: number;
    sunColor: string;
    waterBase: string;
    waterScatter: string;
    mountainNear: string;
    mountainFar: string;
    keyLightColor: string;
    keyLightIntensity: number;
    hemiSkyColor: string;
    hemiGroundColor: string;
    hemiIntensity: number;
    rimLightColor: string;
    rimLightIntensity: number;
    cloudColor: string;
    cloudShadowColor: string;
    beaconColor: string;
    pavilionGlowColor: string;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function parseLocalHourFraction(iso: string | null | undefined): number {
  if (!iso || !iso.includes('T')) return 12;
  const timePart = iso.split('T')[1];
  const [hh, mm] = timePart.split(':').map(Number);
  if (!Number.isFinite(hh)) return 12;
  return clamp(hh + (Number.isFinite(mm) ? mm / 60 : 0), 0, 23.99);
}

function formatShortHour(
  iso: string | null | undefined,
  index: number,
  clockFormat: '12h' | '24h' = '12h'
): string {
  if (index === 0) return 'Live';
  if (!iso || !iso.includes('T')) return `+${index}h`;
  const [hhStr] = iso.split('T')[1].split(':');
  const hh = Number(hhStr);
  if (!Number.isFinite(hh)) return `+${index}h`;
  if (clockFormat === '24h') return `${String(hh).padStart(2, '0')}:00`;
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12} ${period}`;
}

/**
 * Computes solar elevation & azimuth angles (in radians) from local hour and today's sunrise/sunset.
 */
export function computeSolarAngles(
  localHour: number,
  sunriseIso: string | null | undefined,
  sunsetIso: string | null | undefined,
  reportedIsDay?: boolean
): { elevationRad: number; azimuthRad: number; isNight: boolean } {
  const riseHour = sunriseIso ? parseLocalHourFraction(sunriseIso) : NaN;
  const setHour = sunsetIso ? parseLocalHourFraction(sunsetIso) : NaN;
  if (!(setHour > riseHour)) {
    // No sunrise/sunset crossing. Keep the sun on the reported side of the horizon.
    const orbit = localHour / 24 * Math.PI * 2;
    return {
      elevationRad: (reportedIsDay ? 0.3 : -0.3) - 0.22 * Math.cos(orbit),
      azimuthRad: orbit - Math.PI,
      isNight: !reportedIsDay,
    };
  }
  const dayLen = Math.max(4, setHour - riseHour);

  if (reportedIsDay ?? (localHour >= riseHour && localHour < setHour)) {
    const progress = clamp((localHour - riseHour) / dayLen, 0, 1);
    const elevationRad = Math.sin(progress * Math.PI) * (Math.PI * 0.34) + 0.06;
    const azimuthRad = -Math.PI * 0.45 + progress * Math.PI * 0.9;
    return { elevationRad, azimuthRad, isNight: false };
  }

  return {
    elevationRad: -0.25,
    azimuthRad: Math.PI * 0.25,
    isNight: true,
  };
}

/**
 * Converts real wind speed (km/h) into smooth anemometer angular velocity (rad/s).
 */
export function windSpeedToAnemometerRadPerSec(windSpeedKmh: number): number {
  const safe = Number.isFinite(windSpeedKmh) ? Math.max(0, windSpeedKmh) : 0;
  if (safe < 0.8) return 0.2;
  return clamp(0.38 + safe * 0.14, 0.38, 12.0);
}

/**
 * Computes Aurora Borealis/Australis intensity (0..1) from night visibility, low cloud cover,
 * observer latitude, and selected sky mode.
 */
export function computeAuroraIntensity(
  isNight: boolean,
  cloudCoverage: number,
  latitudeDeg: number,
  mode: Sky3DMode
): number {
  if (mode === 'cosmos') return 0.96;
  if (
    !isNight ||
    mode === 'thunderstorm' ||
    mode === 'rainy' ||
    mode === 'sunny' ||
    mode === 'snow'
  ) {
    return 0;
  }
  // Trigger cleanly during nighttime conditions with low cloud cover (< 0.62)
  const clearFactor = clamp((0.62 - cloudCoverage) / 0.52, 0, 1);
  if (clearFactor <= 0) return 0;

  if (mode === 'clear-night') {
    return clamp(0.72 + Math.min(0.24, Math.abs(latitudeDeg) / 240), 0.72, 0.96) * clearFactor;
  }
  const latFactor = clamp((Math.abs(latitudeDeg) - 20) / 48, 0, 1);
  return clamp((0.36 + latFactor * 0.54) * clearFactor, 0, 0.90);
}

/**
 * Derives procedural 3D Aurora Borealis vertex-ribbon distortion and shading parameters
 * strictly during nighttime weather conditions with low cloud cover.
 */
export function computeAuroraRibbonParams(tel: Sky3DTelemetry): AuroraRibbonParams {
  const lowCloudSky = tel.cloudCoverage < 0.62;
  const precipClear = tel.precipType !== 'rain' && tel.precipType !== 'storm';
  const cloudAttenuation =
    tel.mode === 'cosmos' ? 1.0 : clamp((0.62 - tel.cloudCoverage) / 0.52, 0, 1);
  const active = tel.isNight && lowCloudSky && precipClear && tel.auroraIntensity > 0.05;

  if (!active) {
    return {
      active: false,
      intensity: 0,
      waveSpeed: 0,
      waveAmplitude: 0,
      shimmerFreq: 0,
      cloudAttenuation: 0,
    };
  }

  const intensity = clamp(tel.auroraIntensity, 0, 1);
  const windNorm = clamp(tel.windSpeedKmh / 40, 0, 1);
  return {
    active: true,
    intensity,
    waveSpeed: 0.44 + windNorm * 0.26 + (tel.mode === 'cosmos' ? 0.14 : 0),
    waveAmplitude: 0.84 + intensity * 0.42,
    shimmerFreq: 11.5 + intensity * 4.5,
    cloudAttenuation,
  };
}

/**
 * Computes deep-space cosmic visibility (Milky Way, nebulae, planetary vista) from sky conditions.
 */
export function computeCosmosDepth(
  isNight: boolean,
  cloudCoverage: number,
  mode: Sky3DMode
): number {
  if (mode === 'cosmos') return 1.0;
  if (!isNight) return 0;
  if (mode === 'clear-night') return 0.62;
  if (mode === 'thunderstorm') return 0.08;
  return clamp((1 - cloudCoverage * 0.92) * 0.56, 0, 0.65);
}

/**
 * Computes atmospheric rainbow arc strength when sunlit rain or clearing showers occur.
 */
export function computeRainbowIntensity(
  isNight: boolean,
  precipType: Sky3DTelemetry['precipType'],
  sunElevationRad: number,
  cloudCoverage: number
): number {
  if (isNight || precipType !== 'rain') return 0;
  if (sunElevationRad < 0.04 || sunElevationRad > 0.72) return 0;
  const elevSweetSpot = 1 - Math.abs(sunElevationRad - 0.28) / 0.45;
  return clamp(elevSweetSpot * (1 - Math.max(0, cloudCoverage - 0.75) * 1.8) * 0.68, 0, 0.72);
}

/**
 * Selects the offscreen volumetric atmosphere render-target resolution scale:
 * - Mobile GPUs render volumetric scattering + clouds at 0.55x (~30% fragment load -> ~3.3x faster)
 * - Software WebGL uses 0.65x for fast verified captures
 * - Desktop GPUs use 0.75x with hardware bilinear upscaling while foreground 3D stays native 1.0x
 */
export function computeAtmosphereBufferScale(isMobile: boolean, isSoftwareGl: boolean): number {
  if (isMobile) return 0.55;
  if (isSoftwareGl) return 0.65;
  return 0.75;
}

/**
 * Derives physically coherent light-scattering coefficients and weather-reactive coastal artifacts
 * from the active Sky3DTelemetry state.
 */
export function computeDynamicScatteringParams(tel: Sky3DTelemetry): DynamicScatteringParams {
  const isSnow = tel.atmosphere === 'snow';
  const isRain = tel.atmosphere === 'rainy';
  const isStorm = tel.atmosphere === 'thunderstorm';
  const isCloudy = tel.atmosphere === 'cloudy';
  const isSunny = tel.atmosphere === 'sunny';
  const lowSun = !tel.isNight && tel.sunElevationRad < 0.34;

  const turbidity = isStorm
    ? 5.6
    : isRain
      ? 4.6
      : isSnow
        ? 4.2
        : isCloudy
          ? 3.4
          : tel.isNight
            ? 1.35
            : lowSun
              ? 2.55
              : 1.9;

  const mieG = isSnow ? 0.74 : isRain || isStorm ? 0.64 : lowSun ? 0.82 : 0.76;

  // Keep snow solar glare restrained so crisp ice crystals, snow-capped stacks & 22-deg parhelia read clearly
  const sunVisibility = isStorm
    ? 0.06
    : isRain
      ? 0.36
      : isSnow
        ? 0.44
        : isCloudy
          ? 0.48
          : 1.0;

  const storminess = isStorm ? 1.0 : isRain ? 0.48 : isSnow ? 0.24 : 0.0;
  const rainVirga = isStorm ? 0.92 : isRain ? 0.78 : 0.0;
  const snowHalo = isSnow ? 1.0 : 0.0;
  const snowAccumulation = isSnow ? 0.98 : tel.temperatureC <= 1 ? 0.52 : tel.isNight ? 0.28 : 0.20;

  // Coastal lighthouse volumetric searchlight activates in low visibility, snowfall, storms & night
  const lighthouseBeam = isStorm
    ? 1.0
    : isSnow
      ? 0.90
      : isRain
        ? 0.82
        : tel.isNight
          ? 0.78
          : isCloudy
            ? 0.38
            : 0.06;

  const iceFloeVisibility = isSnow ? 1.0 : tel.temperatureC <= -2 ? 0.65 : 0.0;
  const seabirdActivity =
    !tel.isNight && (isSunny || (isCloudy && tel.precipType === 'none')) && tel.windSpeedKmh < 38
      ? isSunny
        ? 1.0
        : 0.55
      : 0.0;

  return {
    turbidity,
    mieG,
    sunVisibility,
    storminess,
    rainVirga,
    snowHalo,
    snowAccumulation,
    lighthouseBeam,
    iceFloeVisibility,
    seabirdActivity,
  };
}

/**
 * Computes physically motivated thin-lens Circle-of-Confusion (CoC) blur radius in [0, 1]
 * based on particle distance from the camera, active focal plane, and lens aperture strength.
 * Matches the GLSL volumetric snowfall depth-of-field model so foreground flakes bloom into
 * soft bokeh orbs, focal-plane flakes stay razor-crisp dendritic crystals, and far flakes soften.
 */
export function computeSnowCircleOfConfusion(
  particleDist: number,
  focusDist: number,
  aperture: number
): number {
  const safeDist = Math.max(0.5, particleDist);
  const safeFocus = Math.max(2.0, focusDist);
  const safeAperture = clamp(aperture, 0, 1.5);
  const signedCoC = (safeDist - safeFocus) / safeDist;
  const asymmetricScale = signedCoC < 0 ? 1.45 : 1.05;
  return clamp(Math.abs(signedCoC) * safeAperture * asymmetricScale, 0, 1);
}

/**
 * Derives GPU volumetric snowfall uniforms (wind-drift velocity, 3D curl turbulence,
 * slow buoyant fall speed distinct from rain, camera-adapted focal plane, DoF aperture,
 * and depth-mapped optical accumulation) from live/preview weather telemetry.
 */
export function computeVolumetricSnowParams(
  tel: Sky3DTelemetry,
  cameraPreset: Sky3DCameraPreset = 'overview'
): VolumetricSnowParams {
  const isSnow = tel.precipType === 'snow';
  const snowIntensity = isSnow ? clamp(tel.precipIntensity, 0.35, 1.0) : 0;
  const windRad = ((tel.windDirectionDeg + 180) * Math.PI) / 180;
  const windSpeedNorm = clamp(tel.windSpeedKmh / 48, 0, 1);

  // Horizontal wind-drift advection (m/s) — responsive to real wind bearing & speed
  const driftSpeed = 0.75 + windSpeedNorm * 3.1;
  const windDriftX = Math.sin(windRad) * driftSpeed;
  const windDriftZ = -Math.cos(windRad) * driftSpeed;

  // Buoyant slow terminal velocity (1.35..2.35 m/s) & 3D curl flutter — starkly distinct from rain (~20.5 m/s)
  const fallSpeed = 1.35 + snowIntensity * 0.65 + windSpeedNorm * 0.35;
  const turbulenceAmp = 0.55 + windSpeedNorm * 0.65 + (1 - snowIntensity) * 0.15;

  // Focus plane tracks coastal landmarks so near foreground flakes produce lush bokeh
  const focusDistance =
    cameraPreset === 'tower' ? 11.2 : cameraPreset === 'sky' ? 16.5 : 13.8;
  const dofAperture = isSnow ? 0.88 : 0.75;
  const accumulationDepth = isSnow ? clamp(0.45 + snowIntensity * 0.55, 0, 1) : 0;

  return {
    snowIntensity,
    windDriftX,
    windDriftZ,
    windSpeedNorm,
    turbulenceAmp,
    fallSpeed,
    focusDistance,
    dofAperture,
    accumulationDepth,
  };
}

/**
 * Deterministically builds a branching 3D jagged lightning bolt between sky cloud base and ocean horizon.
 */
export function generateLightningPath(
  origin: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  seedInput: number,
  steps = 12
): LightningSegment[] {
  let s = (Math.floor(seedInput * 10000) ^ 0x9e3779b9) >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const count = Math.max(4, Math.min(24, Math.round(steps)));
  const segments: LightningSegment[] = [];
  const trunkPoints: Array<{ x: number; y: number; z: number }> = [];

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const taper = Math.sin(t * Math.PI);
    const jitterScale = taper * 4.8;
    const x = origin.x + (target.x - origin.x) * t + (nextRand() - 0.5) * jitterScale;
    const y = origin.y + (target.y - origin.y) * t + (nextRand() - 0.5) * (taper * 1.2);
    const z = origin.z + (target.z - origin.z) * t + (nextRand() - 0.5) * jitterScale;
    trunkPoints.push({ x, y, z });
  }

  for (let i = 0; i < trunkPoints.length - 1; i++) {
    const a = trunkPoints[i];
    const b = trunkPoints[i + 1];
    segments.push({
      x1: a.x,
      y1: a.y,
      z1: a.z,
      x2: b.x,
      y2: b.y,
      z2: b.z,
      intensity: 1.0,
    });
  }

  // Fork 3 secondary branches from upper-mid trunk nodes
  const branchNodes = [
    Math.floor(count * 0.25),
    Math.floor(count * 0.45),
    Math.floor(count * 0.65),
  ];
  for (let bIdx = 0; bIdx < branchNodes.length; bIdx++) {
    const startPt = trunkPoints[clamp(branchNodes[bIdx], 1, trunkPoints.length - 2)];
    const dirSign = bIdx % 2 === 0 ? 1 : -1;
    let cx = startPt.x;
    let cy = startPt.y;
    let cz = startPt.z;
    const branchSteps = 4;
    for (let j = 0; j < branchSteps; j++) {
      const nx = cx + dirSign * (1.8 + nextRand() * 2.8);
      const ny = cy - (2.4 + nextRand() * 2.2);
      const nz = cz + (nextRand() - 0.5) * 3.0;
      segments.push({
        x1: cx,
        y1: cy,
        z1: cz,
        x2: nx,
        y2: ny,
        z2: nz,
        intensity: 0.62 - j * 0.11,
      });
      cx = nx;
      cy = ny;
      cz = nz;
    }
  }

  return segments;
}

/**
 * Pure deterministic horizon elevation field (flat central ocean basin r <= 4.8,
 * rising smoothly into surrounding coastal fjord topography).
 */
export function groundHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= 4.8) return 0;

  const blend = clamp((r - 4.8) / 8.5, 0, 1);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  const ridge =
    Math.sin(x * 0.11 + 0.4) * Math.cos(z * 0.1 - 0.3) * 1.45 +
    Math.sin(x * 0.23 - z * 0.17) * 0.62 +
    Math.cos(r * 0.09) * 0.65;

  const rimLift = Math.max(0, (r - 18) * 0.14);
  const frontDip = z > 4 ? -clamp((z - 4) * 0.07, 0, 1.2) : 0;

  return (ridge + rimLift + frontDip) * smoothBlend;
}

/**
 * Maps a live Open-Meteo WeatherBundle + scrubbed hour index + optional atmosphere mode
 * into photographic volumetric cloud, cosmos, aurora, ocean, mountain, and observatory telemetry.
 */
export function buildSky3DTelemetry(
  bundle: WeatherBundle,
  hourIndex = 0,
  mode: Sky3DMode = 'live',
  opts: { liveLocalIso?: string | null; clockFormat?: '12h' | '24h' } = {}
): Sky3DTelemetry {
  const clampedIdx = clamp(Math.round(hourIndex), 0, Math.max(0, bundle.hourly.length - 1));
  const useHourly = clampedIdx > 0 && bundle.hourly[clampedIdx];
  const hourPoint = useHourly ? bundle.hourly[clampedIdx] : null;
  // Live (index 0) uses current city-local time, same as Forecast theme,
  // not stale bundle fetch time. Scrubbed hours use their forecast slot.
  const baseIso = hourPoint ? hourPoint.time : opts.liveLocalIso ?? bundle.current.time;
  const today =
    bundle.daily.find((d) => d.date === baseIso.slice(0, 10)) ?? bundle.daily[0];
  const baseTempC = hourPoint ? hourPoint.temperatureC : bundle.current.temperatureC;
  const rawWindKmh = hourPoint
    ? (hourPoint.windSpeedKmh ?? bundle.current.windSpeedKmh)
    : bundle.current.windSpeedKmh;
  const rawWindDir = hourPoint
    ? (hourPoint.windDirectionDeg ?? bundle.current.windDirectionDeg)
    : bundle.current.windDirectionDeg;
  const windSpeedReported = rawWindKmh !== null;
  const windDirectionReported = rawWindDir !== null;
  const baseWindKmh = rawWindKmh ?? 12;
  const baseWindDir = rawWindDir ?? 215;
  const basePrecipMm = hourPoint
    ? (hourPoint.precipitationMm ?? 0)
    : (bundle.current.precipitationMm ?? 0);
  const basePrecipProb = hourPoint
    ? (hourPoint.precipitationProbability ?? 0)
    : (bundle.current.precipitationProbability ?? 0);
  const baseWeatherCode = hourPoint ? hourPoint.weatherCode : bundle.current.weatherCode;
  const rawCloudPct = hourPoint
    ? (hourPoint.cloudCoverPct ?? null)
    : bundle.current.cloudCoverPct;
  const cloudCoverageReported = rawCloudPct !== null && Number.isFinite(rawCloudPct);
  const baseCloudCover = cloudCoverageReported
    ? clamp(rawCloudPct / 100, 0, 1)
    : baseWeatherCode === 0
      ? 0.05
      : baseWeatherCode === 1
        ? 0.2
        : baseWeatherCode === 2
          ? 0.5
          : 0.88;

  const localHour = parseLocalHourFraction(baseIso);
  const isDay = hourPoint?.isDay ?? computeDaylightInfo(
    today?.sunrise ?? null, today?.sunset ?? null, baseIso, bundle.current.isDay, bundle.current.time
  ).isDaylight;
  const solar = computeSolarAngles(localHour, today?.sunrise, today?.sunset, isDay);
  const solarIsDay = !solar.isNight;
  const liveCond = getWeatherCondition(baseWeatherCode, solarIsDay);
  const moon = getMoonPhaseInfo(baseIso, bundle.utcOffsetSeconds);

  let atmosphere: WeatherAtmosphere = liveCond.atmosphere;
  let label = liveCond.label;
  let isNight = solar.isNight;
  let sunElevationRad = solar.elevationRad;
  let sunAzimuthRad = solar.azimuthRad;
  let cloudCoverage = baseCloudCover;
  let windSpeedKmh = baseWindKmh;
  let precipMm = basePrecipMm;
  let precipProbability = basePrecipProb;
  let precipType: Sky3DTelemetry['precipType'] = 'none';
  let precipIntensity = 0;
  let lightningActive = false;

  if (mode !== 'live') {
    if (mode === 'cosmos') {
      atmosphere = 'clear-night';
      label = 'Deep Cosmos & Aurora';
      isNight = true;
      sunElevationRad = -0.45;
      cloudCoverage = 0.14;
      precipType = 'none';
      precipIntensity = 0;
      windSpeedKmh = Math.max(9, baseWindKmh);
    } else {
      atmosphere = mode;
      if (mode === 'sunny') {
        label = 'Golden hour';
        isNight = false;
        sunElevationRad = 0.21;
        sunAzimuthRad = -0.18;
        cloudCoverage = 0.42;
        precipType = 'none';
        precipIntensity = 0;
        windSpeedKmh = Math.max(14, baseWindKmh);
      } else if (mode === 'rainy') {
        label = 'Coastal rain';
        isNight = false;
        sunElevationRad = 0.26;
        sunAzimuthRad = -0.14;
        cloudCoverage = 0.72;
        precipType = 'rain';
        precipIntensity = 0.86;
        precipMm = Math.max(4.6, basePrecipMm);
        precipProbability = 92;
        windSpeedKmh = Math.max(28, baseWindKmh);
      } else if (mode === 'thunderstorm') {
        label = 'Supercell storm';
        isNight = true;
        sunElevationRad = -0.18;
        cloudCoverage = 0.93;
        precipType = 'storm';
        precipIntensity = 0.96;
        precipMm = Math.max(11.2, basePrecipMm);
        precipProbability = 98;
        windSpeedKmh = Math.max(46, baseWindKmh);
        lightningActive = true;
      } else if (mode === 'snow') {
        label = 'Nordic snowfall';
        isNight = false;
        sunElevationRad = 0.19;
        sunAzimuthRad = -0.18;
        cloudCoverage = 0.68;
        precipType = 'snow';
        precipIntensity = 0.92;
        precipMm = Math.max(3.4, basePrecipMm);
        precipProbability = 90;
        windSpeedKmh = Math.max(18, baseWindKmh);
      } else if (mode === 'clear-night') {
        label = 'Starlit observatory';
        isNight = true;
        sunElevationRad = -0.35;
        cloudCoverage = 0.22;
        precipType = 'none';
        precipIntensity = 0;
        windSpeedKmh = Math.max(10, baseWindKmh);
      }
    }
  } else {
    if (atmosphere === 'thunderstorm') {
      precipType = 'storm';
      precipIntensity = clamp(0.68 + precipMm * 0.08, 0.68, 1);
      lightningActive = true;
    } else if (atmosphere === 'snow') {
      precipType = 'snow';
      precipIntensity = clamp(0.48 + precipMm * 0.15, 0.48, 1);
    } else if (atmosphere === 'rainy' || precipMm >= 0.15) {
      precipType = 'rain';
      precipIntensity = clamp(0.42 + precipMm * 0.14, 0.42, 1);
    }
  }

  // Ground-level fog attenuates celestial light independently of reported cloud cover.
  const visibility = (hourPoint ?? bundle.current).visibilityMeters;
  const lowVisibility = visibility != null && visibility >= 0 && visibility <= 1000
    ? 0.55 + 0.4 * (1 - visibility / 1000) : 0;
  const fogFloor = baseWeatherCode === 48 ? 0.8 : baseWeatherCode === 45 ? 0.65 : 0;
  const mistOpacity = mode === 'live' ? Math.max(fogFloor, lowVisibility) : 0;
  const celestialVisibility = (1 - mistOpacity) ** 2;
  const showStarField = isNight && cloudCoverage < 0.72 && mistOpacity === 0;
  const auroraIntensity =
    mistOpacity > 0 || precipType === 'rain' || precipType === 'storm'
      ? 0
      : computeAuroraIntensity(isNight, cloudCoverage, bundle.location.latitude, mode);
  const cosmosDepth = computeCosmosDepth(isNight, cloudCoverage, mode) * celestialVisibility;
  const meteorRate =
    mode === 'cosmos'
      ? 1.0
      : showStarField && cloudCoverage < 0.5
        ? clamp((1 - cloudCoverage) * 0.55, 0.15, 0.55)
        : 0;
  const rainbowIntensity = computeRainbowIntensity(
    isNight,
    precipType,
    sunElevationRad,
    cloudCoverage
  );

  // Calibrated atmospheric & cosmic palettes for ACESFilmicToneMapping
  const palettes: Record<WeatherAtmosphere, Sky3DTelemetry['palette']> = {
    sunny: {
      skyTop: '#0A357A',
      skyMid: '#3C7CC4',
      skyHorizon: '#F6BA82',
      fogColor: '#E5B288',
      fogDensity: 0.0036,
      sunColor: '#FFF3D4',
      waterBase: '#051A30',
      waterScatter: '#165D78',
      mountainNear: '#1E2D45',
      mountainFar: '#627394',
      keyLightColor: '#FFD7A4',
      keyLightIntensity: 2.95,
      hemiSkyColor: '#88B8EC',
      hemiGroundColor: '#2E2320',
      hemiIntensity: 0.92,
      rimLightColor: '#FFA966',
      rimLightIntensity: 1.45,
      cloudColor: '#FFF7EC',
      cloudShadowColor: '#4A5E82',
      beaconColor: '#FFE199',
      pavilionGlowColor: '#FFAC54',
    },
    'clear-night': {
      skyTop: mode === 'cosmos' ? '#01040C' : '#020612',
      skyMid: mode === 'cosmos' ? '#050F24' : '#07142C',
      skyHorizon: mode === 'cosmos' ? '#0D223D' : '#122647',
      fogColor: mode === 'cosmos' ? '#09182E' : '#0E1F3A',
      fogDensity: 0.0040,
      sunColor: '#DCEAFF',
      waterBase: '#020916',
      waterScatter: mode === 'cosmos' ? '#082C3C' : '#0A2242',
      mountainNear: '#050B18',
      mountainFar: mode === 'cosmos' ? '#0F233A' : '#12223E',
      keyLightColor: mode === 'cosmos' ? '#A4E8DE' : '#BED6FF',
      keyLightIntensity: 1.65,
      hemiSkyColor: mode === 'cosmos' ? '#245B6B' : '#2D4B86',
      hemiGroundColor: '#0A0E1B',
      hemiIntensity: 0.72,
      rimLightColor: mode === 'cosmos' ? '#58F0C4' : '#8EB4FF',
      rimLightIntensity: 1.55,
      cloudColor: '#486299',
      cloudShadowColor: '#0B132A',
      beaconColor: mode === 'cosmos' ? '#58F0C4' : '#C8F560',
      pavilionGlowColor: '#FFAF5E',
    },
    cloudy: {
      skyTop: isNight ? '#091021' : '#2A4161',
      skyMid: isNight ? '#152038' : '#637C9B',
      skyHorizon: isNight ? '#21304E' : '#BAC8D6',
      fogColor: isNight ? '#1A2740' : '#A6B6C6',
      fogDensity: 0.006,
      sunColor: isNight ? '#C4D6F0' : '#F8F3EC',
      waterBase: isNight ? '#070F1C' : '#0E2034',
      waterScatter: isNight ? '#15273E' : '#275166',
      mountainNear: isNight ? '#0B1222' : '#202D3E',
      mountainFar: isNight ? '#1B2840' : '#6F8196',
      keyLightColor: isNight ? '#B2C8E8' : '#EEF3F8',
      keyLightIntensity: isNight ? 1.3 : 2.1,
      hemiSkyColor: isNight ? '#354B70' : '#A6BBD1',
      hemiGroundColor: isNight ? '#121824' : '#2B3542',
      hemiIntensity: isNight ? 0.72 : 0.95,
      rimLightColor: '#ABC4E0',
      rimLightIntensity: 1.2,
      cloudColor: isNight ? '#46587C' : '#EBF1F7',
      cloudShadowColor: isNight ? '#141D2E' : '#56677A',
      beaconColor: '#C8F560',
      pavilionGlowColor: '#FFB366',
    },
    rainy: {
      skyTop: '#0B1B2E',
      skyMid: '#203B54',
      skyHorizon: '#52738C',
      fogColor: '#426078',
      fogDensity: 0.0074,
      sunColor: '#C4E2F5',
      waterBase: '#05121F',
      waterScatter: '#123D4E',
      mountainNear: '#0D1926',
      mountainFar: '#2E475C',
      keyLightColor: '#B8DAEE',
      keyLightIntensity: 1.55,
      hemiSkyColor: '#567E9C',
      hemiGroundColor: '#121C26',
      hemiIntensity: 0.82,
      rimLightColor: '#72D8E8',
      rimLightIntensity: 1.6,
      cloudColor: '#8FAAC2',
      cloudShadowColor: '#1D2D3E',
      beaconColor: '#5CE1E6',
      pavilionGlowColor: '#FFA954',
    },
    thunderstorm: {
      skyTop: '#050512',
      skyMid: '#151434',
      skyHorizon: '#302A5C',
      fogColor: '#241F46',
      fogDensity: 0.0078,
      sunColor: '#D4CCFF',
      waterBase: '#040614',
      waterScatter: '#1D1B4A',
      mountainNear: '#080816',
      mountainFar: '#201B40',
      keyLightColor: '#BEB2FF',
      keyLightIntensity: 1.4,
      hemiSkyColor: '#4D4288',
      hemiGroundColor: '#0C0B1B',
      hemiIntensity: 0.68,
      rimLightColor: '#B8A1FF',
      rimLightIntensity: 1.85,
      cloudColor: '#6D659C',
      cloudShadowColor: '#120F26',
      beaconColor: '#B8A1FF',
      pavilionGlowColor: '#FFA44D',
    },
    snow: {
      // Moody Nordic blue-hour twilight contrast so crystalline snowfall, ice floes & amber lighthouse pop vividly
      skyTop: '#0D1E38',
      skyMid: '#244264',
      skyHorizon: '#7A9CB8',
      fogColor: '#5B7C99',
      fogDensity: 0.0064,
      sunColor: '#E5F2FF',
      waterBase: '#051220',
      waterScatter: '#163E56',
      mountainNear: '#121E30',
      mountainFar: '#466280',
      keyLightColor: '#DCEBFA',
      keyLightIntensity: 1.75,
      hemiSkyColor: '#8FB2D1',
      hemiGroundColor: '#1E2C3E',
      hemiIntensity: 0.88,
      rimLightColor: '#98D4FA',
      rimLightIntensity: 1.35,
      cloudColor: '#CFDFF0',
      cloudShadowColor: '#253A54',
      beaconColor: '#FFBE6B',
      pavilionGlowColor: '#FFAF52',
    },
  };

  return {
    mode,
    isPreviewMode: mode !== 'live',
    atmosphere,
    label,
    timeLabel:
      mode === 'live'
        ? formatShortHour(baseIso, clampedIdx, opts.clockFormat)
        : mode === 'cosmos'
          ? 'Universe'
          : 'Preview',
    temperatureC: baseTempC,
    windSpeedKmh,
    windDirectionDeg: ((baseWindDir % 360) + 360) % 360,
    windSpeedReported: mode === 'live' ? windSpeedReported : false,
    windDirectionReported: mode === 'live' ? windDirectionReported : false,
    precipProbability,
    precipMm,
    cloudCoverage,
    mistOpacity,
    celestialVisibility,
    showStarField,
    cloudCoverageReported: mode === 'live' ? cloudCoverageReported : false,
    isNight,
    sunElevationRad,
    sunAzimuthRad,
    moonPhase: moon.phase,
    moonPhaseName: moon.name,
    moonIlluminationPct: moon.illuminationPct,
    auroraIntensity,
    cosmosDepth,
    meteorRate,
    rainbowIntensity,
    precipType,
    precipIntensity,
    lightningActive,
    anemometerRadPerSec: windSpeedToAnemometerRadPerSec(windSpeedKmh),
    palette: palettes[atmosphere],
  };
}

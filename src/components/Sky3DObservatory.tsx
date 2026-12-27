import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Compass,
  Crosshair,
  Globe,
  Moon,
  Orbit,
  Pause,
  Play,
  Radio,
  Smartphone,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  ClockFormat,
  MotionPref,
  SkyQuality,
  TemperatureUnit,
  WeatherBundle,
  WindUnit,
} from '../types/weather';
import { useSkyScene } from '../hooks/useSkyScene';
import {
  buildSky3DTelemetry,
  computeAtmosphereBufferScale,
  computeAuroraRibbonParams,
  computeDynamicScatteringParams,
  computeVolumetricSnowParams,
  type Sky3DCameraPreset,
  type Sky3DMode,
  type Sky3DTelemetry,
} from '../utils/sky3d';
import {
  CONSTELLATION_SHELL_RADIUS,
  computeViewAlignmentScore,
  computeVisibleConstellations,
  type ProjectedConstellation,
} from '../utils/constellations';
import { degreesToCompass, formatTemp, formatWind } from '../utils/weather';
import { createProceduralTexturePack } from '../scene/textures';
import { createVolumetricAtmospherePass } from '../scene/volumetricAtmosphere';
import { createAuroraRibbons } from '../scene/auroraRibbons';
import { createCoastalArtifacts } from '../scene/coastalArtifacts';
import { createCelestialSystem } from '../scene/celestialSystem';
import {
  createAlpineFjordMountains,
  createSeascapeOcean,
} from '../scene/observatoryWorld';
import { createWeatherEffects } from '../scene/weatherEffects';
import {
  createConstellationLayer,
  type ConstellationLayerHandles,
} from '../scene/constellations';
import { WindDirectionIndicator } from './WindDirectionIndicator';

interface Sky3DObservatoryProps {
  bundle: WeatherBundle;
  liveLocalIso?: string | null;
  clockFormat?: ClockFormat;
  tempUnit: TemperatureUnit;
  windUnit: WindUnit;
  motionPref: MotionPref;
  skyQuality?: SkyQuality;
  onBackToForecast: () => void;
}

interface ScreenConstellationLabel {
  id: string;
  name: string;
  abbr: string;
  xPct: number;
  yPct: number;
  alignment: number;
}

// Pre-allocated scratch helpers (zero GC inside animation loop)
const _dummy = new THREE.Object3D();
const _targetColor = new THREE.Color();
const _camGoalPos = new THREE.Vector3();
const _camGoalLook = new THREE.Vector3();
const _sunVec = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
_raycaster.layers.set(1);

const CAMERA_PRESETS: Record<
  Sky3DCameraPreset,
  { pos: [number, number, number]; look: [number, number, number]; label: string }
> = {
  overview: { pos: [0.0, 2.2, 11.5], look: [0.0, 5.2, -16.0], label: 'Horizon' },
  sky: { pos: [0.0, 2.0, 10.5], look: [0.0, 14.8, -16.0], label: 'Zenith' },
  tower: { pos: [-1.8, 0.95, 11.8], look: [-1.2, 2.8, -18.0], label: 'Coast' },
};

function getPresetPose(
  preset: Sky3DCameraPreset,
  aspect: number
): { pos: [number, number, number]; look: [number, number, number] } {
  if (preset === 'overview' && aspect < 0.8) {
    return { pos: [-1.5, 2.5, 13.6], look: [-4.2, 4.8, -18.0] };
  }
  return CAMERA_PRESETS[preset];
}

function computeResponsiveFov(width: number, height: number): number {
  const aspect = width / Math.max(1, height);
  if (aspect < 0.78) return 58;
  if (aspect < 1.05) return 50;
  return 45;
}

const ATMOSPHERE_MODES: Array<{ id: Sky3DMode; label: string; icon: React.ReactNode }> = [
  { id: 'live', label: 'Live', icon: <Radio className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'sunny', label: 'Sun', icon: <Sun className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'rainy', label: 'Rain', icon: <CloudRain className="w-3.5 h-3.5" aria-hidden="true" /> },
  {
    id: 'thunderstorm',
    label: 'Storm',
    icon: <CloudLightning className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  { id: 'snow', label: 'Snow', icon: <CloudSnow className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'clear-night', label: 'Night', icon: <Moon className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'cosmos', label: 'Cosmos', icon: <Orbit className="w-3.5 h-3.5" aria-hidden="true" /> },
];

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectMobileTier(width: number): boolean {
  if (width < 768) return true;
  if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) {
    return true;
  }
  return false;
}

export const Sky3DObservatory: React.FC<Sky3DObservatoryProps> = ({
  bundle,
  liveLocalIso = null,
  clockFormat = '12h',
  tempUnit,
  windUnit,
  motionPref,
  skyQuality = 'auto',
  onBackToForecast,
}) => {
  const {
    isDocumentVisibleRef,
    effectiveQuality,
    effectiveQualityRef,
    gyroSupported,
    gyroEnabled,
    gyroNotice,
    gyroOffsetRef,
    toggleGyro,
    reportFrameTimeMs,
  } = useSkyScene(skyQuality);
  const reportFrameTimeRef = useRef(reportFrameTimeMs);
  reportFrameTimeRef.current = reportFrameTimeMs;
  const applyQualityRef = useRef<(() => void) | null>(null);

  const [hourIndex, setHourIndex] = useState<number>(0);
  const [mode, setMode] = useState<Sky3DMode>('live');
  const [cameraPreset, setCameraPreset] = useState<Sky3DCameraPreset>('overview');
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);
  const [showConstellations, setShowConstellations] = useState<boolean>(true);
  const [showSkyGrid, setShowSkyGrid] = useState<boolean>(false);
  const [isTimelapsePlaying, setIsTimelapsePlaying] = useState<boolean>(false);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(false);
  const [selectedConstellationId, setSelectedConstellationId] = useState<string | null>(null);
  const [hoveredConstellationId, setHoveredConstellationId] = useState<string | null>(null);
  const [visibleLabels, setVisibleLabels] = useState<ScreenConstellationLabel[]>([]);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const maxHourIndex = Math.max(0, Math.min(23, bundle.hourly.length - 1));

  useEffect(() => {
    applyQualityRef.current?.();
  }, [effectiveQuality]);

  useEffect(() => {
    setHourIndex(0);
    setMode('live');
    setIsTimelapsePlaying(false);
    setSelectedConstellationId(null);
  }, [bundle.location.id]);

  // 24-Hour Live Sky Timelapse timer
  useEffect(() => {
    if (!isTimelapsePlaying || maxHourIndex <= 0) return;
    setMode('live');
    const id = window.setInterval(() => {
      setHourIndex((prev) => (prev >= maxHourIndex ? 0 : prev + 1));
    }, 950);
    return () => window.clearInterval(id);
  }, [isTimelapsePlaying, maxHourIndex]);

  const telemetry: Sky3DTelemetry = useMemo(
    () => buildSky3DTelemetry(bundle, hourIndex, mode, { liveLocalIso, clockFormat }),
    [bundle, hourIndex, mode, liveLocalIso, clockFormat]
  );

  const activeLocalIso =
    hourIndex > 0 && bundle.hourly[hourIndex]
      ? bundle.hourly[hourIndex].time
      : liveLocalIso ?? bundle.current.time;

  const projectedConstellations: ProjectedConstellation[] = useMemo(
    () =>
      computeVisibleConstellations({
        latitude: bundle.location.latitude,
        longitude: bundle.location.longitude,
        localIso: activeLocalIso,
        utcOffsetSeconds: bundle.utcOffsetSeconds,
        forceNightSkyWindow: telemetry.isNight,
      }),
    [
      bundle.location.latitude,
      bundle.location.longitude,
      activeLocalIso,
      bundle.utcOffsetSeconds,
      telemetry.isNight,
    ]
  );

  const selectedConstellation = useMemo(
    () =>
      selectedConstellationId
        ? projectedConstellations.find((c) => c.def.id === selectedConstellationId) ?? null
        : null,
    [projectedConstellations, selectedConstellationId]
  );

  const telemetryRef = useRef<Sky3DTelemetry>(telemetry);
  telemetryRef.current = telemetry;

  const cameraPresetRef = useRef<Sky3DCameraPreset>(cameraPreset);
  cameraPresetRef.current = cameraPreset;

  const motionRef = useRef<MotionPref>(motionPref);
  motionRef.current = motionPref;

  const showConstellationsRef = useRef<boolean>(showConstellations);
  showConstellationsRef.current = showConstellations;

  const showSkyGridRef = useRef<boolean>(showSkyGrid);
  showSkyGridRef.current = showSkyGrid;

  const autoOrbitRef = useRef<boolean>(autoOrbit);
  autoOrbitRef.current = autoOrbit;

  const selectedConstellationIdRef = useRef<string | null>(selectedConstellationId);
  selectedConstellationIdRef.current = selectedConstellationId;

  const hoveredConstellationIdRef = useRef<string | null>(hoveredConstellationId);
  hoveredConstellationIdRef.current = hoveredConstellationId;

  const projectedConstellationsRef = useRef<ProjectedConstellation[]>(projectedConstellations);
  projectedConstellationsRef.current = projectedConstellations;

  const constellationLayerRef = useRef<ConstellationLayerHandles | null>(null);
  const immediateSyncRef = useRef<(() => void) | null>(null);

  const activePresetTransitionRef = useRef<{
    active: boolean;
    preset: Sky3DCameraPreset;
    customGoal: { pos: [number, number, number]; look: [number, number, number] } | null;
  }>({ active: false, preset: 'overview', customGoal: null });

  const triggerCameraPreset = (preset: Sky3DCameraPreset) => {
    setCameraPreset(preset);
    setAutoOrbit(false);
    activePresetTransitionRef.current = { active: true, preset, customGoal: null };
    immediateSyncRef.current?.();
  };

  const focusConstellation = (item: ProjectedConstellation) => {
    setAutoOrbit(false);
    const camPos: [number, number, number] = [0.0, 2.2, 10.8];
    const lookTarget: [number, number, number] = [
      camPos[0] + item.centroidDir.x * 26,
      Math.max(3.6, camPos[1] + item.centroidDir.y * 26),
      camPos[2] + item.centroidDir.z * 26,
    ];
    activePresetTransitionRef.current = {
      active: true,
      preset: 'sky',
      customGoal: { pos: camPos, look: lookTarget },
    };
    immediateSyncRef.current?.();
  };

  useEffect(() => {
    constellationLayerRef.current?.rebuild(projectedConstellations);
    if (
      selectedConstellationId &&
      !projectedConstellations.some((c) => c.def.id === selectedConstellationId)
    ) {
      setSelectedConstellationId(null);
    }
    immediateSyncRef.current?.();
  }, [projectedConstellations, selectedConstellationId]);

  useEffect(() => {
    if (!showConstellations) {
      setSelectedConstellationId(null);
      setHoveredConstellationId(null);
      setVisibleLabels([]);
    }
    immediateSyncRef.current?.();
  }, [showConstellations, showSkyGrid]);

  useEffect(() => {
    immediateSyncRef.current?.();
  }, [telemetry, cameraPreset]);

  // Keyboard shortcuts: H = Zen collapse, C = Constellations, G = Sky Grid, Space = 24h Timelapse, 1-3 = Cameras, Esc = clear
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'c' || e.key === 'C') {
        setShowConstellations((prev) => !prev);
      } else if (e.key === 'g' || e.key === 'G') {
        setShowSkyGrid((prev) => !prev);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsTimelapsePlaying((prev) => !prev);
      } else if (e.key === '1') {
        triggerCameraPreset('overview');
      } else if (e.key === '2') {
        triggerCameraPreset('sky');
      } else if (e.key === '3') {
        triggerCameraPreset('tower');
      } else if (e.key === 'Escape') {
        setSelectedConstellationId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initialize lean single-pass WebGLRenderer & custom GLSL volumetric shaders ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const initialW = container.clientWidth || window.innerWidth;
    const initialH = container.clientHeight || window.innerHeight;
    let isMobile = detectMobileTier(initialW);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && !isMobile,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const computePixelRatio = (mobile: boolean) => {
      if (isSoftwareGl) return 1;
      const tier = effectiveQualityRef.current;
      const cap = tier === 'low' ? 1 : tier === 'medium' ? 1.5 : mobile ? 1.5 : 2;
      return Math.min(window.devicePixelRatio || 1, cap);
    };

    const computeEffectiveBufferScale = (mobile: boolean) => {
      const base = computeAtmosphereBufferScale(mobile, isSoftwareGl);
      const tier = effectiveQualityRef.current;
      if (tier === 'low') return Math.max(0.45, Number((base * 0.75).toFixed(2)));
      if (tier === 'medium') return Math.max(0.55, Number((base * 0.88).toFixed(2)));
      return base;
    };

    renderer.setSize(initialW, initialH);
    renderer.setPixelRatio(computePixelRatio(isMobile));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initTel = telemetryRef.current;
    scene.background = new THREE.Color(initTel.palette.fogColor);

    const camera = new THREE.PerspectiveCamera(
      computeResponsiveFov(initialW, initialH),
      initialW / Math.max(1, initialH),
      0.2,
      480
    );
    const startPreset = getPresetPose('overview', initialW / Math.max(1, initialH));
    camera.position.set(...startPreset.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...startPreset.look);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.055;
    controls.enablePan = false;
    controls.minDistance = 4.0;
    controls.maxDistance = 32;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.update();

    const onControlStart = () => {
      activePresetTransitionRef.current.active = false;
      activePresetTransitionRef.current.customGoal = null;
      setAutoOrbit(false);
    };
    controls.addEventListener('start', onControlStart);

    // --- Lean Procedural Texture Pack (<1.5MB) & Reduced-Resolution Volumetric Atmosphere Pipeline ---
    const textures = createProceduralTexturePack(renderer.capabilities.getMaxAnisotropy());

    let bufferScale = computeEffectiveBufferScale(isMobile);
    container.dataset.atmosphereScale = String(bufferScale);
    container.dataset.qualityTier = effectiveQualityRef.current;

    const atmosphere = createVolumetricAtmospherePass(
      textures.cloudAtlasTex256,
      initialW,
      initialH,
      bufferScale
    );
    atmosphere.uniforms.uQualityTier.value = isMobile ? 0.0 : 1.0;
    scene.add(atmosphere.compositeMesh);

    const celestial = createCelestialSystem(textures);
    scene.add(celestial.root);

    const auroraRibbons = createAuroraRibbons(isMobile);
    scene.add(auroraRibbons.root);

    const constellations = createConstellationLayer();
    constellations.rebuild(projectedConstellationsRef.current);
    scene.add(constellations.root);
    constellationLayerRef.current = constellations;

    const mountains = createAlpineFjordMountains();
    scene.add(mountains.group);

    const artifacts = createCoastalArtifacts();
    scene.add(artifacts.root);

    const ocean = createSeascapeOcean(textures.cloudAtlasTex256);
    ocean.material.uniforms.uQualityTier.value = isMobile ? 0.0 : 1.0;
    ocean.material.uniforms.uLighthousePos.value.copy(artifacts.lighthouseWorldPos);
    scene.add(ocean.mesh);

    const weatherFx = createWeatherEffects(isMobile);
    scene.add(weatherFx.root);

    const renderFrame = () => {
      // Pass 1: Reduced-resolution offscreen volumetric scattering & cloud raymarching
      atmosphere.render(renderer, camera);
      // Pass 2: Full-resolution 3D scene composite (stars, ocean, coastal artifacts, snow/rain/lightning)
      renderer.render(scene, camera);
    };

    const computeCelestialDir = (tel: Sky3DTelemetry, out: THREE.Vector3) => {
      if (tel.isNight) {
        return out.set(-0.24, 0.28, -0.929).normalize();
      }
      const elev = THREE.MathUtils.clamp(tel.sunElevationRad, 0.14, 0.56);
      const az = THREE.MathUtils.clamp(tel.sunAzimuthRad, -0.42, 0.22);
      return out
        .set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev))
        .normalize();
    };

    const scatterState = {
      snowAccumulation: 0.25,
      lighthouseBeam: 0.2,
      iceFloeVisibility: 0.0,
      seabirdActivity: 0.0,
    };

    const syncInstantUniforms = (tel: Sky3DTelemetry, currentTime = 0) => {
      computeCelestialDir(tel, _sunVec);
      const scatter = computeDynamicScatteringParams(tel);
      const snowParams = computeVolumetricSnowParams(tel, cameraPresetRef.current);
      const windRadSync = THREE.MathUtils.degToRad(tel.windDirectionDeg + 180);
      const wxSync = Math.sin(windRadSync);
      const wzSync = -Math.cos(windRadSync);

      atmosphere.uniforms.uZenithColor.value.set(tel.palette.skyTop);
      atmosphere.uniforms.uMidColor.value.set(tel.palette.skyMid);
      atmosphere.uniforms.uHorizonColor.value.set(tel.palette.skyHorizon);
      atmosphere.uniforms.uSunColor.value.set(tel.palette.sunColor);
      atmosphere.uniforms.uCloudColor.value.set(tel.palette.cloudColor);
      atmosphere.uniforms.uCloudShadowColor.value.set(tel.palette.cloudShadowColor);
      atmosphere.uniforms.uSunDir.value.copy(_sunVec);
      atmosphere.uniforms.uCloudCover.value = tel.cloudCoverage;
      atmosphere.uniforms.uIsNight.value = tel.isNight ? 1.0 : 0.0;
      atmosphere.uniforms.uAuroraIntensity.value = tel.auroraIntensity;
      atmosphere.uniforms.uCosmosDepth.value = tel.cosmosDepth;
      atmosphere.uniforms.uRainbowIntensity.value = tel.rainbowIntensity;
      atmosphere.uniforms.uSunVisibility.value = scatter.sunVisibility;
      atmosphere.uniforms.uTurbidity.value = scatter.turbidity;
      atmosphere.uniforms.uMieG.value = scatter.mieG;
      atmosphere.uniforms.uStorminess.value = scatter.storminess;
      atmosphere.uniforms.uRainVirga.value = scatter.rainVirga;
      atmosphere.uniforms.uSnowHalo.value = scatter.snowHalo;
      atmosphere.uniforms.uSnowIntensity.value = snowParams.snowIntensity;
      (atmosphere.uniforms.uWindDir.value as THREE.Vector2).set(wxSync, wzSync);

      ocean.material.uniforms.uZenithColor.value.set(tel.palette.skyTop);
      ocean.material.uniforms.uMidColor.value.set(tel.palette.skyMid);
      ocean.material.uniforms.uHorizonColor.value.set(tel.palette.skyHorizon);
      ocean.material.uniforms.uSunColor.value.set(tel.palette.sunColor);
      ocean.material.uniforms.uWaterBase.value.set(tel.palette.waterBase);
      ocean.material.uniforms.uWaterScatter.value.set(tel.palette.waterScatter);
      ocean.material.uniforms.uSunDir.value.copy(_sunVec);
      ocean.material.uniforms.uIsNight.value = tel.isNight ? 1.0 : 0.0;
      ocean.material.uniforms.uAuroraIntensity.value = tel.auroraIntensity;
      ocean.material.uniforms.uSunVisibility.value = scatter.sunVisibility;
      ocean.material.uniforms.uTurbidity.value = scatter.turbidity;
      ocean.material.uniforms.uMieG.value = scatter.mieG;
      ocean.material.uniforms.uBeamIntensity.value = scatter.lighthouseBeam;
      ocean.material.uniforms.uCloudCover.value = tel.cloudCoverage;
      ocean.material.uniforms.uRainIntensity.value =
        tel.precipType === 'rain' || tel.precipType === 'storm' ? tel.precipIntensity : 0.0;

      scatterState.snowAccumulation = scatter.snowAccumulation;
      scatterState.lighthouseBeam = scatter.lighthouseBeam;
      scatterState.iceFloeVisibility = scatter.iceFloeVisibility;
      scatterState.seabirdActivity = scatter.seabirdActivity;

      for (const mMat of mountains.materials) {
        mMat.uniforms.uNearColor.value.set(tel.palette.mountainNear);
        mMat.uniforms.uFarColor.value.set(tel.palette.mountainFar);
        mMat.uniforms.uHorizonColor.value.set(tel.palette.skyHorizon);
        mMat.uniforms.uSunColor.value.set(tel.palette.sunColor);
        mMat.uniforms.uSunDir.value.copy(_sunVec);
        mMat.uniforms.uIsNight.value = tel.isNight ? 1.0 : 0.0;
        mMat.uniforms.uAuroraIntensity.value = tel.auroraIntensity;
        mMat.uniforms.uSnowAmount.value = scatter.snowAccumulation;
      }

      artifacts.update({
        time: 0,
        dt: 0.016,
        sunDir: _sunVec,
        sunColor: atmosphere.uniforms.uSunColor.value,
        horizonColor: atmosphere.uniforms.uHorizonColor.value,
        isNight: tel.isNight ? 1.0 : 0.0,
        snowAmount: scatter.snowAccumulation,
        auroraIntensity: tel.auroraIntensity,
        beamIntensity: scatter.lighthouseBeam,
        iceFloeVisibility: scatter.iceFloeVisibility,
        seabirdActivity: scatter.seabirdActivity,
        windSpeedKmh: tel.windSpeedKmh,
        flash: 0,
      });

      weatherFx.updateSnow({
        time: currentTime,
        visible: tel.precipType === 'snow',
        anchorPos: camera.position,
        windDriftX: snowParams.windDriftX,
        windDriftZ: snowParams.windDriftZ,
        windSpeedNorm: snowParams.windSpeedNorm,
        turbulenceAmp: snowParams.turbulenceAmp,
        fallSpeed: snowParams.fallSpeed,
        focusDistance: snowParams.focusDistance,
        dofAperture: snowParams.dofAperture,
        snowIntensity: snowParams.snowIntensity,
        accumulationDepth: snowParams.accumulationDepth,
        sunColor: atmosphere.uniforms.uSunColor.value,
        horizonColor: atmosphere.uniforms.uHorizonColor.value,
        isNight: tel.isNight ? 1.0 : 0.0,
        lighthousePos: artifacts.lighthouseWorldPos,
        beamIntensity: scatter.lighthouseBeam,
        pixelRatio: renderer.getPixelRatio(),
      });
      container.dataset.snowDof = tel.precipType === 'snow' ? 'active' : 'off';
      container.dataset.snowFocus = String(snowParams.focusDistance);

      const auroraParams = computeAuroraRibbonParams(tel);
      auroraRibbons.root.position.copy(camera.position);
      auroraRibbons.update({
        time: currentTime,
        intensity: auroraParams.intensity,
        waveSpeed: auroraParams.waveSpeed,
        waveAmplitude: auroraParams.waveAmplitude,
        shimmerFreq: auroraParams.shimmerFreq,
        cloudAttenuation: auroraParams.cloudAttenuation,
        isNight: tel.isNight ? 1.0 : 0.0,
      });
      container.dataset.auroraActive = auroraParams.active ? 'true' : 'false';
      container.dataset.auroraIntensity = auroraParams.intensity.toFixed(2);

      if (scene.background instanceof THREE.Color) {
        scene.background.set(tel.palette.fogColor);
      }

      celestial.update({
        time: 0,
        dt: 0.016,
        celestialDir: _sunVec,
        isNight: tel.isNight,
        nightFactor: tel.isNight ? tel.celestialVisibility : 0,
        moonPhase: tel.moonPhase,
        cloudCover: tel.cloudCoverage,
        cosmosDepth: tel.cosmosDepth,
        meteorRate: tel.meteorRate,
        showSkyGrid: showSkyGridRef.current,
      });
    };
    syncInstantUniforms(initTel);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const nextAspect = w / Math.max(1, h);
      isMobile = detectMobileTier(w);
      bufferScale = computeEffectiveBufferScale(isMobile);
      const qualityTierVal =
        effectiveQualityRef.current === 'low' || isMobile ? 0.0 : 1.0;
      container.dataset.atmosphereScale = String(bufferScale);
      container.dataset.qualityTier = effectiveQualityRef.current;

      atmosphere.uniforms.uQualityTier.value = qualityTierVal;
      ocean.material.uniforms.uQualityTier.value = qualityTierVal;
      renderer.setPixelRatio(computePixelRatio(isMobile));
      camera.fov = computeResponsiveFov(w, h);
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      atmosphere.resize(w, h, bufferScale);

      if (
        activePresetTransitionRef.current.preset === 'overview' &&
        !activePresetTransitionRef.current.customGoal
      ) {
        const spec = getPresetPose('overview', nextAspect);
        camera.position.set(...spec.pos);
        controls.target.set(...spec.look);
        controls.update();
        celestial.root.position.copy(camera.position);
        auroraRibbons.root.position.copy(camera.position);
        constellations.root.position.copy(camera.position);
      }
      renderFrame();
    };
    applyQualityRef.current = handleResize;
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // --- Throttled Layer-1 Raycasting for Constellation Hover & Selection ---
    let pointerDownPos = { x: 0, y: 0 };
    let isPointerDragging = false;
    let lastHoverRaycastMs = 0;

    const pickConstellationAtEvent = (e: PointerEvent): string | null => {
      const tel = telemetryRef.current;
      if (
        !showConstellationsRef.current ||
        !tel.showStarField ||
        constellations.hitMeshes.length === 0
      ) {
        return null;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(constellations.hitMeshes, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData?.constellationId;
        return typeof id === 'string' ? id : null;
      }
      return null;
    };

    const onCanvasPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      isPointerDragging = false;
    };

    const onCanvasPointerMove = (e: PointerEvent) => {
      if (e.buttons > 0) {
        const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
        if (moveDist > 5) isPointerDragging = true;
        return;
      }
      if (!showConstellationsRef.current) {
        if (renderer.domElement.style.cursor !== '') renderer.domElement.style.cursor = '';
        return;
      }
      const now = performance.now();
      if (now - lastHoverRaycastMs < 75) return;
      lastHoverRaycastMs = now;
      const hitId = pickConstellationAtEvent(e);
      if (hitId !== hoveredConstellationIdRef.current) {
        setHoveredConstellationId(hitId);
      }
      renderer.domElement.style.cursor = hitId ? 'pointer' : '';
    };

    const onCanvasPointerUp = (e: PointerEvent) => {
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (isPointerDragging || moveDist > 6 || !showConstellationsRef.current) return;
      const hitId = pickConstellationAtEvent(e);
      if (hitId) {
        setSelectedConstellationId((prev) => (prev === hitId ? null : hitId));
      } else if (selectedConstellationIdRef.current) {
        setSelectedConstellationId(null);
      }
    };

    const onCanvasPointerLeave = () => {
      if (hoveredConstellationIdRef.current) setHoveredConstellationId(null);
      renderer.domElement.style.cursor = '';
    };

    renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
    renderer.domElement.addEventListener('pointermove', onCanvasPointerMove);
    renderer.domElement.addEventListener('pointerup', onCanvasPointerUp);
    renderer.domElement.addEventListener('pointerleave', onCanvasPointerLeave);

    // --- Animation Loop & Software-WebGL Paced FenceSync ---
    let disposed = false;
    let frameId = 0;
    let syncTimerId = 0;
    let lastTimeMs = performance.now();
    let elapsed = 0;
    let lightningFlash = 0;
    let nextLightningAt = 1.8;
    let prevMode: Sky3DMode = initTel.mode;
    let prevTimeLabel: string = initTel.timeLabel;
    let constellationAlpha = showConstellationsRef.current ? 1.0 : 0.0;
    let lastLabelProjectMs = 0;
    let lastLabelSignature = '';
    const cloudDriftOffset = new THREE.Vector2(0, 0);

    const executeImmediateSync = () => {
      syncTimerId = 0;
      if (disposed) return;
      const tel = telemetryRef.current;

      if (isSoftwareGl) {
        if (tel.mode !== prevMode || tel.timeLabel !== prevTimeLabel) {
          prevMode = tel.mode;
          prevTimeLabel = tel.timeLabel;
          if (tel.lightningActive) {
            lightningFlash = 0.92;
            weatherFx.triggerLightningBolt(elapsed + 1.3);
            nextLightningAt = elapsed + 2.8;
          } else {
            lightningFlash = 0;
          }
        }

        syncInstantUniforms(tel, elapsed);
        const activeFlash = tel.lightningActive ? lightningFlash : 0;
        weatherFx.updateLightningVisual(activeFlash);
        atmosphere.uniforms.uFlash.value = activeFlash;
        ocean.material.uniforms.uFlash.value = activeFlash;
        for (const mMat of mountains.materials) {
          mMat.uniforms.uFlash.value = activeFlash;
        }
        weatherFx.rainMesh.visible = tel.precipType === 'rain' || tel.precipType === 'storm';
        weatherFx.snowPoints.visible = tel.precipType === 'snow';

        if (activePresetTransitionRef.current.active) {
          const spec =
            activePresetTransitionRef.current.customGoal ??
            getPresetPose(activePresetTransitionRef.current.preset, camera.aspect);
          camera.position.set(...spec.pos);
          controls.target.set(...spec.look);
          controls.update();
          activePresetTransitionRef.current.active = false;
        }
        celestial.root.position.copy(camera.position);
        auroraRibbons.root.position.copy(camera.position);
        constellations.root.position.copy(camera.position);
      }

      const skyAllowsStars = tel.showStarField;
      constellationAlpha = showConstellationsRef.current && skyAllowsStars ? 1.0 : 0.0;
      camera.getWorldDirection(_camForward);
      constellations.updateVisuals({
        time: elapsed,
        visibilityAlpha: constellationAlpha,
        nightFactor: atmosphere.uniforms.uIsNight.value,
        cloudCover: atmosphere.uniforms.uCloudCover.value,
        hoveredId: hoveredConstellationIdRef.current,
        selectedId: selectedConstellationIdRef.current,
        cameraForward: _camForward,
      });
      celestial.update({
        time: elapsed,
        dt: 0.05,
        celestialDir: atmosphere.uniforms.uSunDir.value,
        isNight: tel.isNight,
        nightFactor: atmosphere.uniforms.uIsNight.value * tel.celestialVisibility,
        moonPhase: tel.moonPhase,
        cloudCover: atmosphere.uniforms.uCloudCover.value,
        cosmosDepth: atmosphere.uniforms.uCosmosDepth.value,
        meteorRate: tel.meteorRate,
        showSkyGrid: showSkyGridRef.current,
      });
      if (isSoftwareGl) {
        renderFrame();
      }
    };

    immediateSyncRef.current = () => {
      if (disposed) return;
      if (!isSoftwareGl) {
        executeImmediateSync();
        return;
      }
      if (syncTimerId) return;
      syncTimerId = window.setTimeout(executeImmediateSync, 0);
    };

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepScene(visualDt: number, physDt: number) {
      const tel = telemetryRef.current;
      const reducedMotion =
        motionRef.current === 'reduced' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const kineticScale = reducedMotion ? 0.16 : 1.0;

      if (tel.mode !== prevMode || tel.timeLabel !== prevTimeLabel) {
        prevMode = tel.mode;
        prevTimeLabel = tel.timeLabel;
        if (tel.lightningActive) {
          lightningFlash = 0.92;
          weatherFx.triggerLightningBolt(elapsed + 1.3);
          nextLightningAt = elapsed + 2.8;
        } else {
          lightningFlash = 0;
          weatherFx.updateLightningVisual(0);
        }
        if (isSoftwareGl) {
          syncInstantUniforms(tel, elapsed);
        }
      }

      elapsed += physDt * kineticScale;
      const smooth = 1 - Math.exp(-10.5 * visualDt);

      // 1. Camera Preset Transition OR Gentle Cinematic Auto-Orbit
      controls.autoRotate = autoOrbitRef.current && !isSoftwareGl && !reducedMotion;
      controls.autoRotateSpeed = 0.38;

      if (activePresetTransitionRef.current.active) {
        const spec =
          activePresetTransitionRef.current.customGoal ??
          getPresetPose(activePresetTransitionRef.current.preset, camera.aspect);
        _camGoalPos.set(...spec.pos);
        _camGoalLook.set(...spec.look);
        const camAlpha = isSoftwareGl ? 1.0 : 1 - Math.exp(-8.5 * visualDt);
        camera.position.lerp(_camGoalPos, camAlpha);
        controls.target.lerp(_camGoalLook, camAlpha);
        if (
          camera.position.distanceToSquared(_camGoalPos) < 0.004 &&
          controls.target.distanceToSquared(_camGoalLook) < 0.004
        ) {
          camera.position.copy(_camGoalPos);
          controls.target.copy(_camGoalLook);
          activePresetTransitionRef.current.active = false;
        }
      }
      controls.update();
      if (camera.position.y < 0.72) {
        camera.position.y = 0.72;
      }

      // Anchor infinite celestial shells to camera
      celestial.root.position.copy(camera.position);
      auroraRibbons.root.position.copy(camera.position);
      constellations.root.position.copy(camera.position);

      // 2. Smoothly damp dynamic atmospheric scattering & coastal artifact parameters
      const scatter = computeDynamicScatteringParams(tel);

      _targetColor.set(tel.palette.skyTop);
      atmosphere.uniforms.uZenithColor.value.lerp(_targetColor, smooth);
      ocean.material.uniforms.uZenithColor.value.lerp(_targetColor, smooth);

      _targetColor.set(tel.palette.skyMid);
      atmosphere.uniforms.uMidColor.value.lerp(_targetColor, smooth);
      ocean.material.uniforms.uMidColor.value.lerp(_targetColor, smooth);

      _targetColor.set(tel.palette.skyHorizon);
      atmosphere.uniforms.uHorizonColor.value.lerp(_targetColor, smooth);
      ocean.material.uniforms.uHorizonColor.value.lerp(_targetColor, smooth);
      for (const mMat of mountains.materials) {
        mMat.uniforms.uHorizonColor.value.lerp(_targetColor, smooth);
      }

      _targetColor.set(tel.palette.sunColor);
      atmosphere.uniforms.uSunColor.value.lerp(_targetColor, smooth);
      ocean.material.uniforms.uSunColor.value.lerp(_targetColor, smooth);
      for (const mMat of mountains.materials) {
        mMat.uniforms.uSunColor.value.lerp(_targetColor, smooth);
      }

      _targetColor.set(tel.palette.cloudColor);
      atmosphere.uniforms.uCloudColor.value.lerp(_targetColor, smooth);
      _targetColor.set(tel.palette.cloudShadowColor);
      atmosphere.uniforms.uCloudShadowColor.value.lerp(_targetColor, smooth);

      _targetColor.set(tel.palette.waterBase);
      ocean.material.uniforms.uWaterBase.value.lerp(_targetColor, smooth);
      _targetColor.set(tel.palette.waterScatter);
      ocean.material.uniforms.uWaterScatter.value.lerp(_targetColor, smooth);

      _targetColor.set(tel.palette.mountainNear);
      for (const mMat of mountains.materials) {
        mMat.uniforms.uNearColor.value.lerp(_targetColor, smooth);
      }
      _targetColor.set(tel.palette.mountainFar);
      for (const mMat of mountains.materials) {
        mMat.uniforms.uFarColor.value.lerp(_targetColor, smooth);
      }

      _targetColor.set(tel.palette.fogColor);
      if (scene.background instanceof THREE.Color) {
        scene.background.lerp(_targetColor, smooth);
      }

      atmosphere.uniforms.uTime.value = elapsed;
      atmosphere.uniforms.uCloudCover.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uCloudCover.value,
        tel.cloudCoverage,
        8.5,
        visualDt
      );
      atmosphere.uniforms.uIsNight.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uIsNight.value,
        tel.isNight ? 1.0 : 0.0,
        9.5,
        visualDt
      );
      atmosphere.uniforms.uAuroraIntensity.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uAuroraIntensity.value,
        tel.auroraIntensity,
        8.0,
        visualDt
      );
      atmosphere.uniforms.uCosmosDepth.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uCosmosDepth.value,
        tel.cosmosDepth,
        8.0,
        visualDt
      );
      atmosphere.uniforms.uRainbowIntensity.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uRainbowIntensity.value,
        tel.rainbowIntensity,
        8.0,
        visualDt
      );
      atmosphere.uniforms.uSunVisibility.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uSunVisibility.value,
        scatter.sunVisibility,
        8.5,
        visualDt
      );
      atmosphere.uniforms.uTurbidity.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uTurbidity.value,
        scatter.turbidity,
        7.5,
        visualDt
      );
      atmosphere.uniforms.uMieG.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uMieG.value,
        scatter.mieG,
        7.5,
        visualDt
      );
      atmosphere.uniforms.uStorminess.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uStorminess.value,
        scatter.storminess,
        7.5,
        visualDt
      );
      atmosphere.uniforms.uRainVirga.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uRainVirga.value,
        scatter.rainVirga,
        7.5,
        visualDt
      );
      atmosphere.uniforms.uSnowHalo.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uSnowHalo.value,
        scatter.snowHalo,
        7.5,
        visualDt
      );
      const snowParams = computeVolumetricSnowParams(tel, cameraPresetRef.current);
      atmosphere.uniforms.uSnowIntensity.value = THREE.MathUtils.damp(
        atmosphere.uniforms.uSnowIntensity.value,
        snowParams.snowIntensity,
        7.5,
        visualDt
      );

      scatterState.snowAccumulation = THREE.MathUtils.damp(
        scatterState.snowAccumulation,
        scatter.snowAccumulation,
        6.5,
        visualDt
      );
      scatterState.lighthouseBeam = THREE.MathUtils.damp(
        scatterState.lighthouseBeam,
        scatter.lighthouseBeam,
        7.0,
        visualDt
      );
      scatterState.iceFloeVisibility = THREE.MathUtils.damp(
        scatterState.iceFloeVisibility,
        scatter.iceFloeVisibility,
        6.5,
        visualDt
      );
      scatterState.seabirdActivity = THREE.MathUtils.damp(
        scatterState.seabirdActivity,
        scatter.seabirdActivity,
        6.5,
        visualDt
      );

      ocean.material.uniforms.uIsNight.value = atmosphere.uniforms.uIsNight.value;
      ocean.material.uniforms.uAuroraIntensity.value = atmosphere.uniforms.uAuroraIntensity.value;
      ocean.material.uniforms.uSunVisibility.value = atmosphere.uniforms.uSunVisibility.value;
      ocean.material.uniforms.uTurbidity.value = atmosphere.uniforms.uTurbidity.value;
      ocean.material.uniforms.uMieG.value = atmosphere.uniforms.uMieG.value;
      ocean.material.uniforms.uBeamIntensity.value = scatterState.lighthouseBeam;
      ocean.material.uniforms.uCloudCover.value = atmosphere.uniforms.uCloudCover.value;

      for (const mMat of mountains.materials) {
        mMat.uniforms.uIsNight.value = atmosphere.uniforms.uIsNight.value;
        mMat.uniforms.uAuroraIntensity.value = atmosphere.uniforms.uAuroraIntensity.value;
        mMat.uniforms.uSnowAmount.value = scatterState.snowAccumulation;
      }

      // 3. Volumetric Storm Lightning Ribbons & Cloud Flash Illumination
      if (tel.lightningActive && !reducedMotion) {
        if (elapsed >= nextLightningAt) {
          lightningFlash = 1.0;
          weatherFx.triggerLightningBolt(elapsed * 3.7 + 0.5);
          nextLightningAt = elapsed + 2.6 + (Math.sin(elapsed * 11.7) + 1) * 1.8;
        }
      }
      lightningFlash = Math.max(0, lightningFlash - physDt * 3.8);
      weatherFx.updateLightningVisual(tel.lightningActive ? lightningFlash : 0);
      atmosphere.uniforms.uFlash.value = lightningFlash;
      ocean.material.uniforms.uFlash.value = lightningFlash;
      for (const mMat of mountains.materials) {
        mMat.uniforms.uFlash.value = lightningFlash;
      }

      // 4. Unified Celestial Direction, Coastal Artifacts, Phased Moon, Meteors & Night Constellations
      computeCelestialDir(tel, _sunVec);
      atmosphere.uniforms.uSunDir.value.lerp(_sunVec, smooth).normalize();
      ocean.material.uniforms.uSunDir.value.copy(atmosphere.uniforms.uSunDir.value);
      for (const mMat of mountains.materials) {
        mMat.uniforms.uSunDir.value.copy(atmosphere.uniforms.uSunDir.value);
      }

      artifacts.update({
        time: elapsed,
        dt: physDt * kineticScale,
        sunDir: atmosphere.uniforms.uSunDir.value,
        sunColor: atmosphere.uniforms.uSunColor.value,
        horizonColor: atmosphere.uniforms.uHorizonColor.value,
        isNight: atmosphere.uniforms.uIsNight.value,
        snowAmount: scatterState.snowAccumulation,
        auroraIntensity: atmosphere.uniforms.uAuroraIntensity.value,
        beamIntensity: scatterState.lighthouseBeam,
        iceFloeVisibility: scatterState.iceFloeVisibility,
        seabirdActivity: scatterState.seabirdActivity,
        windSpeedKmh: tel.windSpeedKmh,
        flash: lightningFlash,
      });

      celestial.update({
        time: elapsed,
        dt: physDt * kineticScale,
        celestialDir: atmosphere.uniforms.uSunDir.value,
        isNight: tel.isNight,
        nightFactor: atmosphere.uniforms.uIsNight.value * tel.celestialVisibility,
        moonPhase: tel.moonPhase,
        cloudCover: atmosphere.uniforms.uCloudCover.value,
        cosmosDepth: atmosphere.uniforms.uCosmosDepth.value,
        meteorRate: tel.meteorRate,
        showSkyGrid: showSkyGridRef.current,
      });

      const auroraParams = computeAuroraRibbonParams(tel);
      const dampedCloudAtten =
        tel.mode === 'cosmos'
          ? 1.0
          : THREE.MathUtils.clamp((0.62 - atmosphere.uniforms.uCloudCover.value) / 0.52, 0, 1);
      auroraRibbons.update({
        time: elapsed,
        intensity: atmosphere.uniforms.uAuroraIntensity.value,
        waveSpeed: auroraParams.active ? auroraParams.waveSpeed : 0.45,
        waveAmplitude: auroraParams.active ? auroraParams.waveAmplitude : 0.85,
        shimmerFreq: auroraParams.active ? auroraParams.shimmerFreq : 12.0,
        cloudAttenuation: dampedCloudAtten,
        isNight: atmosphere.uniforms.uIsNight.value,
      });
      if (container) {
        container.dataset.auroraActive = auroraParams.active ? 'true' : 'false';
        container.dataset.auroraIntensity = atmosphere.uniforms.uAuroraIntensity.value.toFixed(2);
      }

      const skyAllowsStars = tel.showStarField;
      const targetConstAlpha = showConstellationsRef.current && skyAllowsStars ? 1.0 : 0.0;
      constellationAlpha = isSoftwareGl
        ? targetConstAlpha
        : THREE.MathUtils.damp(constellationAlpha, targetConstAlpha, 8.0, visualDt);

      camera.getWorldDirection(_camForward);
      constellations.updateVisuals({
        time: elapsed,
        visibilityAlpha: constellationAlpha,
        nightFactor: atmosphere.uniforms.uIsNight.value,
        cloudCover: atmosphere.uniforms.uCloudCover.value,
        hoveredId: hoveredConstellationIdRef.current,
        selectedId: selectedConstellationIdRef.current,
        cameraForward: _camForward,
      });

      const nowProjectMs = performance.now();
      if (showConstellationsRef.current && skyAllowsStars && nowProjectMs - lastLabelProjectMs >= 160) {
        lastLabelProjectMs = nowProjectMs;
        camera.updateMatrixWorld();
        const candidates: ScreenConstellationLabel[] = [];
        const selId = selectedConstellationIdRef.current;
        const hovId = hoveredConstellationIdRef.current;

        for (const item of projectedConstellationsRef.current) {
          if (item.horizonVisibility < 0.14) continue;
          const alignment = computeViewAlignmentScore(item.centroidDir, _camForward, 0.42);
          if (alignment <= 0.01 && item.def.id !== selId && item.def.id !== hovId) continue;

          _projVec
            .set(
              camera.position.x + item.centroidDir.x * CONSTELLATION_SHELL_RADIUS,
              camera.position.y + item.centroidDir.y * CONSTELLATION_SHELL_RADIUS,
              camera.position.z + item.centroidDir.z * CONSTELLATION_SHELL_RADIUS
            )
            .project(camera);

          if (_projVec.z >= 1 || _projVec.z < -1) continue;
          const xPct = (_projVec.x * 0.5 + 0.5) * 100;
          const yPct = (-_projVec.y * 0.5 + 0.5) * 100;
          if (xPct < 9 || xPct > 91 || yPct < 13 || yPct > 60) continue;

          candidates.push({
            id: item.def.id,
            name: item.def.name,
            abbr: item.def.abbr,
            xPct,
            yPct,
            alignment: item.def.id === selId || item.def.id === hovId ? 1.2 : alignment,
          });
        }

        candidates.sort((a, b) => b.alignment - a.alignment);
        const topVisible = candidates.slice(0, 5);
        const signature = topVisible
          .map((c) => `${c.id}:${Math.round(c.xPct * 2)}:${Math.round(c.yPct * 2)}`)
          .join('|');
        if (signature !== lastLabelSignature) {
          lastLabelSignature = signature;
          setVisibleLabels(topVisible);
        }
      } else if ((!showConstellationsRef.current || !skyAllowsStars) && lastLabelSignature !== '') {
        lastLabelSignature = '';
        setVisibleLabels([]);
      }

      // 5. Live Wind Kinetics -> Volumetric Clouds & Ocean Swells
      const windRad = THREE.MathUtils.degToRad(tel.windDirectionDeg + 180);
      const wx = Math.sin(windRad);
      const wz = -Math.cos(windRad);

      const cloudSpeed = (0.045 + tel.windSpeedKmh * 0.004) * kineticScale;
      cloudDriftOffset.x += wx * cloudSpeed * physDt;
      cloudDriftOffset.y += wz * cloudSpeed * physDt;
      atmosphere.uniforms.uWindOffset.value.copy(cloudDriftOffset);
      (atmosphere.uniforms.uWindDir.value as THREE.Vector2).set(wx, wz);

      ocean.material.uniforms.uTime.value = elapsed;
      ocean.material.uniforms.uWindDir.value.set(wx, wz);
      ocean.material.uniforms.uWindSpeed.value = THREE.MathUtils.damp(
        ocean.material.uniforms.uWindSpeed.value,
        tel.windSpeedKmh,
        7.5,
        visualDt
      );
      const rainSurfaceAmt =
        tel.precipType === 'rain' || tel.precipType === 'storm' ? tel.precipIntensity : 0.0;
      ocean.material.uniforms.uRainIntensity.value = THREE.MathUtils.damp(
        ocean.material.uniforms.uRainIntensity.value,
        rainSurfaceAmt,
        8.0,
        visualDt
      );

      // 6. Dynamic Rain Streaks & GPU Volumetric Depth-of-Field Snowfall
      const showRain = tel.precipType === 'rain' || tel.precipType === 'storm';
      const showSnow = tel.precipType === 'snow';
      weatherFx.rainMesh.visible = showRain;

      if (showRain) {
        const activeCount = Math.floor(
          weatherFx.rainCount * THREE.MathUtils.clamp(tel.precipIntensity, 0.35, 1.0)
        );
        weatherFx.rainMesh.count = activeCount;
        weatherFx.rainMat.uniforms.uOpacity.value = tel.precipType === 'storm' ? 0.34 : 0.26;
        const slant = THREE.MathUtils.clamp(tel.windSpeedKmh * 0.0055, 0.03, 0.24);
        const camYaw = Math.atan2(camera.position.x, camera.position.z);
        const rState = weatherFx.rainState;

        for (let i = 0; i < activeCount; i++) {
          const b = i * 4;
          let px = rState[b + 0];
          let py = rState[b + 1];
          let pz = rState[b + 2];
          const spd = rState[b + 3];

          py -= 20.5 * spd * physDt * kineticScale;
          px += wx * 2.5 * physDt * kineticScale;
          pz += wz * 2.5 * physDt * kineticScale;

          if (py < 0.2) py = 18.0 + (i % 5) * 0.35;
          if (px > 18) px -= 36;
          if (px < -18) px += 36;
          if (pz > 18) pz -= 32;
          if (pz < -14) pz += 32;

          rState[b + 0] = px;
          rState[b + 1] = py;
          rState[b + 2] = pz;

          _dummy.position.set(px, py, pz);
          _dummy.rotation.set(slant * wz, camYaw, -slant * wx);
          _dummy.scale.set(1, 0.85 + spd * 0.45, 1);
          _dummy.updateMatrix();
          weatherFx.rainMesh.setMatrixAt(i, _dummy.matrix);
        }
        weatherFx.rainMesh.instanceMatrix.needsUpdate = true;
      }

      const dampedFocusDist = THREE.MathUtils.damp(
        weatherFx.snowMat.uniforms.uFocusDist.value,
        snowParams.focusDistance,
        6.5,
        visualDt
      );
      weatherFx.updateSnow({
        time: elapsed,
        visible: showSnow,
        anchorPos: camera.position,
        windDriftX: snowParams.windDriftX,
        windDriftZ: snowParams.windDriftZ,
        windSpeedNorm: snowParams.windSpeedNorm,
        turbulenceAmp: snowParams.turbulenceAmp,
        fallSpeed: snowParams.fallSpeed,
        focusDistance: dampedFocusDist,
        dofAperture: snowParams.dofAperture,
        snowIntensity: atmosphere.uniforms.uSnowIntensity.value,
        accumulationDepth: snowParams.accumulationDepth,
        sunColor: atmosphere.uniforms.uSunColor.value,
        horizonColor: atmosphere.uniforms.uHorizonColor.value,
        isNight: atmosphere.uniforms.uIsNight.value,
        lighthousePos: artifacts.lighthouseWorldPos,
        beamIntensity: scatterState.lighthouseBeam,
        pixelRatio: renderer.getPixelRatio(),
      });
      if (container) {
        container.dataset.snowDof = showSnow ? 'active' : 'off';
        container.dataset.snowFocus = snowParams.focusDistance.toFixed(1);
      }
    }

    let loopPaused = false;

    function tick() {
      if (disposed) return;
      if (!isDocumentVisibleRef.current) {
        loopPaused = true;
        return;
      }
      loopPaused = false;
      const nowMs = performance.now();
      const rawDt = Math.max(0.001, (nowMs - lastTimeMs) / 1000);
      const visualDt = Math.min(0.45, rawDt);
      const physDt = Math.min(0.06, rawDt);
      lastTimeMs = nowMs;

      if (!isSoftwareGl && rawDt < 0.25) {
        reportFrameTimeRef.current(rawDt * 1000);
      }

      // Apply subtle gyroscope look-around offset when enabled on mobile devices
      const gOff = gyroOffsetRef.current;
      if (Math.abs(gOff.yaw) > 0.001 || Math.abs(gOff.pitch) > 0.001) {
        const baseSpec = getPresetPose(cameraPresetRef.current, camera.aspect);
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          baseSpec.look[0] + Math.sin(gOff.yaw) * 10,
          5.0,
          visualDt
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          Math.max(1.2, baseSpec.look[1] + Math.sin(gOff.pitch) * 8),
          5.0,
          visualDt
        );
      }

      stepScene(visualDt, physDt);
      renderFrame();

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    const onVisibilityResume = () => {
      if (document.visibilityState === 'visible' && loopPaused && !disposed) {
        lastTimeMs = performance.now();
        loopPaused = false;
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityResume);

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearTimeout(syncTimerId);
      document.removeEventListener('visibilitychange', onVisibilityResume);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
      renderer.domElement.removeEventListener('pointermove', onCanvasPointerMove);
      renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onCanvasPointerLeave);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      applyQualityRef.current = null;
      constellationLayerRef.current = null;
      immediateSyncRef.current = null;
      constellations.dispose();
      auroraRibbons.dispose();
      celestial.dispose();
      atmosphere.dispose();
      artifacts.dispose();
      ocean.dispose();
      mountains.dispose();
      weatherFx.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <section
      aria-label="3D Atmospheric Sky Observatory"
      className="relative w-full h-[100dvh] overflow-hidden bg-gradient-to-b from-[#16264e] via-[#1d3a6e] to-[#0e2148] select-none"
    >
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full"
        style={telemetry.mistOpacity > 0 ? { filter: `blur(${telemetry.mistOpacity * 4}px)` } : undefined}
      />
      {/* Composite mist over both WebGL passes, leaving telemetry and controls sharp. */}
      {telemetry.mistOpacity > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            opacity: telemetry.mistOpacity,
            background: telemetry.isNight
              ? 'linear-gradient(#26364b, #687888 63%, #26364bb3)'
              : 'linear-gradient(#b1c2ce, #e5ebee 63%, #a2b3bdb3)',
          }}
        />
      )}

      {/* Graceful fallback if WebGL is unavailable */}
      {webglUnavailable && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#1d3a6e]/80 to-[#122a56]/80 backdrop-blur-xl text-slate-100 z-20">
          <p className="font-display text-lg font-semibold">3D Sky Unavailable</p>
          <p className="text-sm text-slate-400 mt-1 max-w-md">
            WebGL rendering is disabled in this browser. Return to the main SKYMODE weather
            dashboard at any time.
          </p>
          <button
            type="button"
            onClick={onBackToForecast}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#B8A1FF] text-[#0A0E19] text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Forecast
          </button>
        </div>
      )}

      {/* Ultra-Slim Single-Row Telemetry Strip (NO backdrop-filter over WebGL) */}
      <div
        className={`sky3d-glass sky3d-readout pointer-events-auto absolute top-[98px] sm:top-[114px] lg:top-[126px] left-3 sm:left-6 lg:left-[4.2%] z-10 max-w-[calc(100vw-1.5rem)] inline-flex items-center gap-2 sm:gap-2.5 rounded-full px-3.5 py-2 sm:px-4 text-white transition-all duration-300 ${
          dockCollapsed ? 'opacity-0 -translate-y-2 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={onBackToForecast}
          aria-label="Back to Forecast"
          title="Back to Forecast"
          className="inline-flex items-center gap-1 text-xs font-medium sky3d-muted hover:text-white transition-colors shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#B8A1FF]" aria-hidden="true" />
          <span className="hidden sm:inline">Forecast</span>
        </button>

        <span className="h-3 w-px bg-white/15 shrink-0" aria-hidden="true" />

        <h1 className="font-display text-xs sm:text-sm font-semibold tracking-tight text-white truncate max-w-[115px] sm:max-w-[160px]">
          {bundle.location.name}
        </h1>

        {telemetry.isPreviewMode ? (
          <>
            <span className="rounded-md bg-[#B8A1FF]/20 border border-[#B8A1FF]/40 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#D6C7FF] shrink-0">
              {telemetry.timeLabel}
            </span>
            <span className="text-[11px] sky3d-muted truncate max-w-[130px] sm:max-w-[180px]">
              {telemetry.label}
            </span>
            <span className="hidden md:inline-block h-3 w-px bg-white/15 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline text-[11px] sky3d-muted shrink-0">
              Simulated scene · live city {formatTemp(bundle.current.temperatureC, tempUnit)}
            </span>
          </>
        ) : (
          <>
            <span className="font-display text-xs sm:text-sm font-bold tabular-nums text-white shrink-0">
              {formatTemp(telemetry.temperatureC, tempUnit)}
            </span>

            <span className="text-[11px] sky3d-muted truncate max-w-[100px] sm:max-w-[150px]">
              {telemetry.label}
            </span>

            {telemetry.windSpeedReported && (
              <>
                <span className="hidden md:inline-block h-3 w-px bg-white/15 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] sky3d-muted font-mono-num shrink-0">
                  {telemetry.windDirectionReported && (
                    <WindDirectionIndicator degrees={telemetry.windDirectionDeg} variant="compact" />
                  )}
                  <span>
                    {formatWind(telemetry.windSpeedKmh, windUnit)}
                    {telemetry.windDirectionReported
                      ? ` ${degreesToCompass(telemetry.windDirectionDeg)}`
                      : ''}
                  </span>
                </span>
              </>
            )}

            {telemetry.cloudCoverageReported && (
              <>
                <span className="hidden xl:inline-block h-3 w-px bg-white/15 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline text-[11px] sky3d-muted font-mono-num shrink-0">
                  {Math.round(telemetry.cloudCoverage * 100)}% cloud
                </span>
              </>
            )}
          </>
        )}

        {telemetry.isNight && (
          <>
            <span className="hidden sm:inline-block h-3 w-px bg-white/15 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#B8E6FF] font-mono-num shrink-0">
              <Moon className="w-3 h-3 text-[#C8F560]" aria-hidden="true" />
              <span>
                {telemetry.moonPhaseName} {telemetry.moonIlluminationPct}%
              </span>
            </span>
          </>
        )}
      </div>

      {gyroNotice && (
        <div
          role="status"
          className="sky3d-glass pointer-events-auto absolute top-[150px] sm:top-[166px] lg:top-[178px] left-3 sm:left-6 lg:left-[4.2%] z-10 rounded-full px-3.5 py-1.5 text-[11px] text-amber-100"
        >
          {gyroNotice}
        </div>
      )}

      {/* View-Aligned Interactive Constellation Labels (shown only under clear night/cosmos skies) */}
      {showConstellations &&
        telemetry.showStarField &&
        !dockCollapsed &&
        visibleLabels.length > 0 && (
          <div
            aria-label="Visible constellations in current sky view"
            className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
          >
            {visibleLabels.map((item) => {
              const isSelected = selectedConstellationId === item.id;
              const isHovered = hoveredConstellationId === item.id;
              const emphasized = isSelected || isHovered;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setSelectedConstellationId((prev) => (prev === item.id ? null : item.id))
                  }
                  onMouseEnter={() => setHoveredConstellationId(item.id)}
                  onMouseLeave={() =>
                    setHoveredConstellationId((prev) => (prev === item.id ? null : prev))
                  }
                  aria-pressed={isSelected}
                  aria-label={`Inspect ${item.name} constellation`}
                  style={{
                    left: `${item.xPct}%`,
                    top: `${item.yPct}%`,
                  }}
                  className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.15em] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8F560] ${
                    emphasized
                      ? 'sky3d-glass border-[#C8F560]/70 text-[#C8F560]'
                      : 'sky3d-glass text-slate-100 hover:text-white'
                  }`}
                >
                  <span>{item.name}</span>
                  <span className="text-[9px] font-mono-num opacity-65">{item.abbr}</span>
                </button>
              );
            })}
          </div>
        )}

      {/* Unified Collapsible Bottom Control Dock (Zero Side Panels, Zero backdrop-filter) */}
      <div
        className={`pointer-events-auto fixed md:absolute left-1/2 -translate-x-1/2 z-10 w-[min(980px,96vw)] transition-all duration-300 ${
          dockCollapsed ? 'bottom-16 md:bottom-2' : 'bottom-16 md:bottom-2.5'
        }`}
      >
        {/* Selected Constellation Inspector Chip */}
        {showConstellations && telemetry.showStarField && !dockCollapsed && selectedConstellation && (
          <div
            role="region"
            aria-label={`${selectedConstellation.def.name} astronomical details`}
            className="sky3d-glass mb-2 mx-auto max-w-xl rounded-2xl px-3.5 py-2.5 flex items-start justify-between gap-3"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#C8F560] shrink-0" aria-hidden="true" />
                <span className="font-display text-xs sm:text-sm font-semibold text-white">
                  {selectedConstellation.def.name}
                </span>
                <span className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
                  {selectedConstellation.def.abbr} · {selectedConstellation.def.season}
                </span>
                <span className="text-[11px] font-mono-num text-[#B8A1FF]">
                  {selectedConstellation.def.brightestStar} · Alt {selectedConstellation.altitudeDeg}°{' '}
                  {degreesToCompass(selectedConstellation.azimuthDeg)}
                </span>
              </div>
              <p className="text-[11px] leading-snug text-slate-300">
                {selectedConstellation.def.description}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => focusConstellation(selectedConstellation)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/[0.12] hover:text-white transition-colors"
                title="Center view on constellation"
              >
                <Crosshair className="w-3 h-3 text-[#C8F560]" aria-hidden="true" />
                <span>Focus</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedConstellationId(null)}
                aria-label="Close constellation details"
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            aria-expanded={!dockCollapsed}
            className={`sky3d-glass inline-flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-medium text-slate-100 hover:text-white transition-colors ${
              dockCollapsed ? 'rounded-xl shadow-lg' : 'rounded-t-xl border-b-0'
            }`}
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hide Controls</span>
              </>
            )}
          </button>
        </div>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ${
            dockCollapsed
              ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
              : 'grid-rows-[1fr] opacity-100'
          }`}
        >
          <div className="overflow-hidden">
            <div className="sky3d-glass sky3d-readout rounded-2xl px-2.5 sm:px-3 py-1.5 space-y-1.5">
              {/* Row 1: 24-Hour Live Forecast Timeline Scrubber + Timelapse Play/Pause */}
              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setIsTimelapsePlaying((p) => !p)}
                  aria-pressed={isTimelapsePlaying}
                  aria-label={isTimelapsePlaying ? 'Pause 24-hour sky timelapse' : 'Play 24-hour sky timelapse'}
                  title="Play / Pause 24h Sky Timelapse (Space)"
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-md border transition-colors shrink-0 ${
                    isTimelapsePlaying
                      ? 'bg-[#C8F560] border-[#C8F560] text-[#060A14]'
                      : 'bg-white/[0.06] border-white/[0.14] text-slate-200 hover:bg-white/[0.12]'
                  }`}
                >
                  {isTimelapsePlaying ? (
                    <Pause className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Play className="w-3 h-3 ml-0.5" aria-hidden="true" />
                  )}
                </button>
                <label
                  htmlFor="sky3d-hour-scrubber"
                  className="text-[11px] font-medium sky3d-muted whitespace-nowrap shrink-0"
                >
                  24h Sky
                </label>
                <input
                  id="sky3d-hour-scrubber"
                  type="range"
                  min={0}
                  max={maxHourIndex}
                  step={1}
                  value={hourIndex}
                  onChange={(e) => {
                    setIsTimelapsePlaying(false);
                    setMode('live');
                    setHourIndex(Number(e.target.value));
                  }}
                  aria-label="Scrub 3D sky forecast hour"
                  className="flex-1 h-1 accent-[#B8A1FF] cursor-pointer rounded-lg bg-white/15"
                />
                <span className="text-xs font-mono-num text-[#C8F560] whitespace-nowrap w-16 text-right shrink-0">
                  {telemetry.timeLabel}
                </span>
              </div>

              {/* Row 2: Atmosphere & Sky Modes + Camera Vistas + Celestial Overlays */}
              <div className="flex flex-nowrap items-center justify-between gap-1.5 pt-1.5 overflow-x-auto sky-modal-scroll border-t border-white/[0.09]">
                <div
                  className="flex items-center gap-1 flex-nowrap shrink-0"
                  role="group"
                  aria-label="Atmosphere and sky mode"
                >
                  {ATMOSPHERE_MODES.map((item) => {
                    const active = mode === item.id;
                    const isCosmos = item.id === 'cosmos';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIsTimelapsePlaying(false);
                          setMode(item.id);
                        }}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] whitespace-nowrap font-medium transition-colors ${
                          active
                            ? isCosmos
                              ? 'bg-[#58F0C4] text-[#051018]'
                              : 'bg-white text-[#060A14]'
                            : isCosmos
                              ? 'bg-[#58F0C4]/10 border border-[#58F0C4]/30 text-[#9CF8DC] hover:bg-[#58F0C4]/20 hover:text-white'
                              : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.11] hover:text-white'
                        }`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div
                  className="flex items-center gap-1 flex-nowrap shrink-0"
                  role="group"
                  aria-label="Camera angle and celestial overlays"
                >
                  {(['overview', 'sky', 'tower'] as Sky3DCameraPreset[]).map((preset) => {
                    const active = cameraPreset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => triggerCameraPreset(preset)}
                        aria-pressed={active}
                        className={`px-2 py-1 rounded-md text-[11px] whitespace-nowrap font-medium transition-colors ${
                          active
                            ? 'bg-[#C8F560] text-[#060A14]'
                            : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.11] hover:text-white'
                        }`}
                      >
                        {CAMERA_PRESETS[preset].label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setAutoOrbit((prev) => !prev)}
                    aria-pressed={autoOrbit}
                    aria-label="Toggle slow orbital camera"
                    title="Toggle slow orbital camera"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] whitespace-nowrap font-medium transition-colors ${
                      autoOrbit
                        ? 'bg-[#58F0C4]/20 border border-[#58F0C4]/45 text-[#B6FCE6]'
                        : 'bg-white/[0.05] border border-transparent text-slate-300 hover:bg-white/[0.11] hover:text-white'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Orbit</span>
                  </button>

                  <span
                    className="h-4 w-px bg-white/12 mx-0.5 hidden sm:inline-block"
                    aria-hidden="true"
                  />

                  <button
                    type="button"
                    onClick={() => setShowConstellations((prev) => !prev)}
                    aria-pressed={showConstellations}
                    aria-label="Toggle constellations"
                    title="Toggle constellations (C)"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] whitespace-nowrap font-medium transition-colors ${
                      showConstellations
                        ? 'bg-[#B8A1FF]/20 border border-[#B8A1FF]/45 text-[#E4DBFF]'
                        : 'bg-white/[0.05] border border-transparent text-slate-300 hover:bg-white/[0.11] hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Stars</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSkyGrid((prev) => !prev)}
                    aria-pressed={showSkyGrid}
                    aria-label="Toggle celestial coordinate grid"
                    title="Toggle celestial grid (G)"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] whitespace-nowrap font-medium transition-colors ${
                      showSkyGrid
                        ? 'bg-[#F0C975]/20 border border-[#F0C975]/45 text-[#FDE6B0]'
                        : 'bg-white/[0.05] border border-transparent text-slate-300 hover:bg-white/[0.11] hover:text-white'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Grid</span>
                  </button>

                  {gyroSupported && (
                    <button
                      type="button"
                      onClick={() => void toggleGyro()}
                      aria-pressed={gyroEnabled}
                      aria-label="Toggle gyroscope look-around"
                      title="Toggle gyroscope look-around"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] whitespace-nowrap font-medium transition-colors ${
                        gyroEnabled
                          ? 'bg-[#C8F560]/20 border border-[#C8F560]/45 text-[#C8F560]'
                          : 'bg-white/[0.05] border border-transparent text-slate-300 hover:bg-white/[0.11] hover:text-white'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Gyro</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default Sky3DObservatory;

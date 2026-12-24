import { formatPrecipAmount } from '../utils/climate';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CloudRain,
  Compass,
  Crosshair,
  Pause,
  Play,
  Radar,
  RefreshCw,
} from 'lucide-react';
import type {
  DistanceUnit,
  GeoLocation,
  MotionPref,
  RadarBounds,
  RadarCellSample,
  RadarTimeline,
  ThemeMode,
  WindUnit,
} from '../types/weather';
import { fetchRadarTimeline } from '../services/radar';
import {
  formatRadarHourLabel,
  interpolateRadarFrameCells,
  precipToRgba,
  sampleBilinearField,
} from '../utils/radar';
import { formatWind } from '../utils/weather';

interface PrecipitationRadarProps {
  location: GeoLocation;
  theme: ThemeMode;
  windUnit: WindUnit;
  distanceUnit?: DistanceUnit;
  motionPref: MotionPref;
}

function formatGridSpan(diameterKm: number, distanceUnit: DistanceUnit): string {
  if (distanceUnit === 'mi') {
    return `${Math.round(diameterKm * 0.621371)} mi grid`;
  }
  return `${Math.round(diameterKm)} km grid`;
}

function formatPrecipRate(mmPerH: number | null, distanceUnit: DistanceUnit): string {
  if (mmPerH === null) return 'Unavailable';
  const safe = Math.max(0, mmPerH);
  if (distanceUnit === 'mi') {
    return `${(safe / 25.4).toFixed(2)} in/h`;
  }
  return `${safe.toFixed(1)} mm/h`;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
const GRID_SAMPLE_SIZE = 72;
const CANVAS_DISPLAY_SIZE = 256;

/**
 * Renders the interpolated Open-Meteo 3x3 regional precipitation field onto a 2D canvas.
 * Pure 2D Canvas (no WebGL required), so it renders reliably across mobile, desktop, and headless browsers.
 */
function renderRadarFieldToCanvas(
  targetCanvas: HTMLCanvasElement,
  offscreenCanvas: HTMLCanvasElement,
  cells: RadarCellSample[],
  movementHeadingDeg: number | null,
  meanWindSpeedKmh: number | null,
  subHourFrac: number,
  theme: ThemeMode
): void {
  const offCtx = offscreenCanvas.getContext('2d');
  const ctx = targetCanvas.getContext('2d');
  if (!offCtx || !ctx) return;

  if (offscreenCanvas.width !== GRID_SAMPLE_SIZE || offscreenCanvas.height !== GRID_SAMPLE_SIZE) {
    offscreenCanvas.width = GRID_SAMPLE_SIZE;
    offscreenCanvas.height = GRID_SAMPLE_SIZE;
  }
  if (targetCanvas.width !== CANVAS_DISPLAY_SIZE || targetCanvas.height !== CANVAS_DISPLAY_SIZE) {
    targetCanvas.width = CANVAS_DISPLAY_SIZE;
    targetCanvas.height = CANVAS_DISPLAY_SIZE;
  }

  // Subtle advection shift along wind drift vector during inter-hour playback
  // Zero at integer hours (subHourFrac === 0) so frames match exact Open-Meteo hourly grid points
  const hasWind = movementHeadingDeg !== null && meanWindSpeedKmh !== null;
  const driftRad = hasWind ? (movementHeadingDeg * Math.PI) / 180 : 0;
  const speedScale = hasWind ? Math.min(1, meanWindSpeedKmh / 45) : 0;
  const pulse = Math.sin(subHourFrac * Math.PI);
  const advectAmount = 0.04 * speedScale * pulse;
  const advU = Math.sin(driftRad) * advectAmount;
  const advV = -Math.cos(driftRad) * advectAmount;

  const img = offCtx.createImageData(GRID_SAMPLE_SIZE, GRID_SAMPLE_SIZE);
  const data = img.data;
  let hasVisiblePrecip = false;

  for (let py = 0; py < GRID_SAMPLE_SIZE; py++) {
    const v = py / (GRID_SAMPLE_SIZE - 1);
    for (let px = 0; px < GRID_SAMPLE_SIZE; px++) {
      const u = px / (GRID_SAMPLE_SIZE - 1);
      const sample = sampleBilinearField(cells, u - advU, v - advV);
      const [r, g, b, a] = precipToRgba(sample.precipMm, sample.precipProb, sample.edgeFade);
      const offset = (py * GRID_SAMPLE_SIZE + px) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
      if (a > 16) hasVisiblePrecip = true;
    }
  }
  offCtx.putImageData(img, 0, 0);

  ctx.clearRect(0, 0, CANVAS_DISPLAY_SIZE, CANVAS_DISPLAY_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(offscreenCanvas, 0, 0, CANVAS_DISPLAY_SIZE, CANVAS_DISPLAY_SIZE);

  // Subtle meteorological range rings (~50 km and ~100 km)
  const cx = CANVAS_DISPLAY_SIZE / 2;
  const cy = CANVAS_DISPLAY_SIZE / 2;
  ctx.save();
  ctx.strokeStyle =
    theme === 'dark' ? 'rgba(226, 232, 240, 0.16)' : 'rgba(15, 23, 42, 0.15)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 5]);
  for (const radiusRatio of [0.22, 0.42]) {
    ctx.beginPath();
    ctx.arc(cx, cy, CANVAS_DISPLAY_SIZE * radiusRatio, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Directional drift chevrons when precipitation & wind are active
  if (hasVisiblePrecip && hasWind && meanWindSpeedKmh >= 4) {
    const arrowPositions = [
      [0.34, 0.34],
      [0.66, 0.34],
      [0.34, 0.66],
      [0.66, 0.66],
    ];
    ctx.strokeStyle =
      theme === 'dark' ? 'rgba(255, 255, 255, 0.58)' : 'rgba(15, 23, 42, 0.52)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const [ax, ay] of arrowPositions) {
      const sample = sampleBilinearField(cells, ax, ay);
      if (sample.precipMm === null || sample.precipProb === null || (sample.precipMm < 0.05 && sample.precipProb < 20)) continue;

      ctx.save();
      ctx.translate(ax * CANVAS_DISPLAY_SIZE, ay * CANVAS_DISPLAY_SIZE);
      ctx.rotate(driftRad);
      // Small minimalist directional arrow pointing "up" (North = 0°) before rotation
      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.lineTo(0, -7);
      ctx.moveTo(-4, -3);
      ctx.lineTo(0, -7);
      ctx.lineTo(4, -3);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

interface RadarOverlayProps {
  bounds: RadarBounds;
  cells: RadarCellSample[];
  movementHeadingDeg: number | null;
  meanWindSpeedKmh: number | null;
  subHourFrac: number;
  theme: ThemeMode;
}

/**
 * Custom Google Maps OverlayView mounting a single flicker-free 2D Canvas over the regional bounds.
 */
const RadarCanvasMapOverlay: React.FC<RadarOverlayProps> = ({
  bounds,
  cells,
  movementHeadingDeg,
  meanWindSpeedKmh,
  subHourFrac,
  theme,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  // Keep latest render payload in a ref so overlay onAdd can paint immediately
  const renderStateRef = useRef({
    cells,
    movementHeadingDeg,
    meanWindSpeedKmh,
    subHourFrac,
    theme,
  });
  renderStateRef.current = {
    cells,
    movementHeadingDeg,
    meanWindSpeedKmh,
    subHourFrac,
    theme,
  };

  useEffect(() => {
    if (!map || !mapsLib || !coreLib) return;

    const sw = new coreLib.LatLng(bounds.south, bounds.west);
    const ne = new coreLib.LatLng(bounds.north, bounds.east);
    const latLngBounds = new coreLib.LatLngBounds(sw, ne);

    interface MapsOverlayViewLike {
      onAdd: () => void;
      draw: () => void;
      onRemove: () => void;
      getPanes: () => { overlayLayer: HTMLElement } | null;
      getProjection: () => {
        fromLatLngToDivPixel: (latLng: unknown) => { x: number; y: number } | null;
      } | null;
      setMap: (targetMap: unknown) => void;
    }

    const OverlayViewCtor = mapsLib.OverlayView as unknown as new () => MapsOverlayViewLike;
    const overlay = new OverlayViewCtor();
    let mountedCanvas: HTMLCanvasElement | null = null;

    overlay.onAdd = () => {
      const canvas = document.createElement('canvas');
      canvas.width = CANVAS_DISPLAY_SIZE;
      canvas.height = CANVAS_DISPLAY_SIZE;
      canvas.style.position = 'absolute';
      canvas.style.pointerEvents = 'none';
      canvas.style.opacity = '0.92';
      mountedCanvas = canvas;
      canvasRef.current = canvas;

      if (!offscreenRef.current) {
        offscreenRef.current = document.createElement('canvas');
      }
      const cur = renderStateRef.current;
      renderRadarFieldToCanvas(
        canvas,
        offscreenRef.current,
        cur.cells,
        cur.movementHeadingDeg,
        cur.meanWindSpeedKmh,
        cur.subHourFrac,
        cur.theme
      );

      const panes = overlay.getPanes();
      panes?.overlayLayer.appendChild(canvas);
    };

    overlay.draw = () => {
      if (!mountedCanvas) return;
      const projection = overlay.getProjection();
      if (!projection) return;

      const swPx = projection.fromLatLngToDivPixel(latLngBounds.getSouthWest());
      const nePx = projection.fromLatLngToDivPixel(latLngBounds.getNorthEast());
      if (!swPx || !nePx) return;

      const left = Math.min(swPx.x, nePx.x);
      const top = Math.min(nePx.y, swPx.y);
      const width = Math.max(1, Math.abs(nePx.x - swPx.x));
      const height = Math.max(1, Math.abs(swPx.y - nePx.y));

      mountedCanvas.style.left = `${left}px`;
      mountedCanvas.style.top = `${top}px`;
      mountedCanvas.style.width = `${width}px`;
      mountedCanvas.style.height = `${height}px`;
    };

    overlay.onRemove = () => {
      if (mountedCanvas && mountedCanvas.parentNode) {
        mountedCanvas.parentNode.removeChild(mountedCanvas);
      }
      if (canvasRef.current === mountedCanvas) {
        canvasRef.current = null;
      }
      mountedCanvas = null;
    };

    overlay.setMap(map);

    return () => {
      overlay.setMap(null);
    };
  }, [map, mapsLib, coreLib, bounds.north, bounds.south, bounds.east, bounds.west]);

  // Repaint the mounted canvas cleanly whenever the animation frame or theme updates
  useEffect(() => {
    if (!canvasRef.current) return;
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }
    renderRadarFieldToCanvas(
      canvasRef.current,
      offscreenRef.current,
      cells,
      movementHeadingDeg,
      meanWindSpeedKmh,
      subHourFrac,
      theme
    );
  }, [cells, movementHeadingDeg, meanWindSpeedKmh, subHourFrac, theme]);

  return null;
};

interface MapCameraSyncProps {
  center: { lat: number; lng: number };
  recenterNonce: number;
}

const MapCameraSync: React.FC<MapCameraSyncProps> = ({ center, recenterNonce }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo(center);
    map.setZoom(8);
  }, [map, center.lat, center.lng, recenterNonce]);

  return null;
};

/**
 * Fallback 2D regional radar view used only if no Google Maps API key is configured.
 */
const StandaloneRadarCanvas: React.FC<{
  cells: RadarCellSample[];
  movementHeadingDeg: number | null;
  meanWindSpeedKmh: number | null;
  subHourFrac: number;
  theme: ThemeMode;
  cityName: string;
}> = ({ cells, movementHeadingDeg, meanWindSpeedKmh, subHourFrac, theme, cityName }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }
    renderRadarFieldToCanvas(
      canvasRef.current,
      offscreenRef.current,
      cells,
      movementHeadingDeg,
      meanWindSpeedKmh,
      subHourFrac,
      theme
    );
  }, [cells, movementHeadingDeg, meanWindSpeedKmh, subHourFrac, theme]);

  return (
    <div className="relative w-full h-full flex items-center justify-center bg-slate-100 dark:bg-[#0C1220]">
      <canvas
        ref={canvasRef}
        className="w-[300px] h-[300px] sm:w-[360px] sm:h-[360px]"
        aria-label={`Regional precipitation forecast grid around ${cityName}`}
      />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="flex flex-col items-center">
          <div className="w-3.5 h-3.5 rounded-full bg-[#6D4AFF] dark:bg-[#B8A1FF] ring-4 ring-white/90 dark:ring-[#0C1220]/90 shadow-md" />
          <span className="mt-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-white/90 dark:bg-[#0D1322]/90 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-white/10">
            {cityName}
          </span>
        </div>
      </div>
    </div>
  );
};

export const PrecipitationRadar: React.FC<PrecipitationRadarProps> = ({
  location,
  theme,
  windUnit,
  distanceUnit = 'km',
  motionPref,
}) => {
  const [timeline, setTimeline] = useState<RadarTimeline | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState<number>(0); // Continuous hour index [0 .. frames.length - 1]
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [recenterNonce, setRecenterNonce] = useState<number>(0);
  const [mapsAuthError, setMapsAuthError] = useState<boolean>(false);
  const [mapInView, setMapInView] = useState<boolean>(false);

  const sectionRef = useRef<HTMLElement | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setMapInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMapInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px', threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const loadRadar = useCallback(
    async (forceRefresh = false) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true);
      setError(null);

      try {
        const data = await fetchRadarTimeline(location, {
          forceRefresh,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setTimeline(data);
          setPlayhead(0);
          setIsPlaying(false);
          setLoading(false);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load regional precipitation grid.');
        setLoading(false);
      }
    },
    [location]
  );

  useEffect(() => {
    loadRadar(false);
    return () => {
      controllerRef.current?.abort();
    };
  }, [loadRadar]);

  // Listen for quota failure event so if Maps tiles cannot load, radar can gracefully keep working
  useEffect(() => {
    const onQuota = () => setMapsAuthError(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Playback loop
  const maxIndex = timeline ? Math.max(0, timeline.frames.length - 1) : 0;
  useEffect(() => {
    if (!isPlaying || maxIndex <= 0) return;

    const prefersReduced =
      motionPref === 'reduced' ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const stepSize = prefersReduced ? 1 : 0.125;
    const intervalMs = prefersReduced ? 950 : 140;

    const timer = window.setInterval(() => {
      setPlayhead((prev) => {
        const next = prev + stepSize;
        if (next > maxIndex + 0.001) return 0;
        return Math.min(maxIndex, next);
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, maxIndex, motionPref]);

  const activeVisual = useMemo(() => {
    if (!timeline || timeline.frames.length === 0) return null;
    const clampedPos = Math.max(0, Math.min(timeline.frames.length - 1, playhead));
    const idxA = Math.floor(clampedPos);
    const idxB = Math.min(timeline.frames.length - 1, idxA + 1);
    const frac = clampedPos - idxA;
    const frameA = timeline.frames[idxA];
    const frameB = timeline.frames[idxB];
    const displayFrame = frac >= 0.5 ? frameB : frameA;
    const cells =
      frac === 0 || idxA === idxB
        ? frameA.cells
        : interpolateRadarFrameCells(frameA, frameB, frac);

    return {
      frame: displayFrame,
      cells,
      subHourFrac: frac,
      nearestIndex: Math.round(clampedPos),
    };
  }, [timeline, playhead]);

  const center = useMemo(
    () => ({ lat: location.latitude, lng: location.longitude }),
    [location.latitude, location.longitude]
  );

  const canRenderGoogleMap = Boolean(MAPS_API_KEY) && !mapsAuthError;

  return (
    <section
      ref={sectionRef}
      aria-label="Precipitation forecast map"
      className="rounded-3xl liquid-glass p-4 sm:p-6"
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Radar className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              Precipitation Forecast
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {timeline ? (
              timeline.hasAnyPrecipitation ? (
                <>
                  Next 6 hours over {location.name} ({formatGridSpan(timeline.gridSpec.radiusKm * 2, distanceUnit)}) ·{' '}
                  <span className="text-[#0284C7] dark:text-[#38BDF8] font-medium">
                    Model precipitation signal ({formatPrecipRate(timeline.peakPrecipMm, distanceUnit)} peak)
                  </span>
                </>
              ) : (
                <>
                  Next 6 hours over {location.name} ({formatGridSpan(timeline.gridSpec.radiusKm * 2, distanceUnit)}) ·{' '}
                  <span className="text-slate-700 dark:text-slate-200 font-medium">
                    No precipitation signal in available model data
                  </span>
                </>
              )
            ) : (
              `Loading 6-hour Open-Meteo regional precipitation grid for ${location.name}…`
            )}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Open-Meteo model estimates · 3×3 sampled grid{timeline ? ` · ~${formatGridSpan(timeline.gridSpec.radiusKm, distanceUnit)} between samples` : ''}.
            Shading interpolates between samples. Timing and amounts can vary locally. Transparent areas may have missing data.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canRenderGoogleMap && (
            <button
              type="button"
              onClick={() => setRecenterNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.09] transition-colors"
              aria-label="Recenter precipitation forecast map"
            >
              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Recenter</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => loadRadar(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.09] disabled:opacity-50 transition-colors"
            aria-label="Refresh precipitation forecast"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Map Viewport — explicit CSS height prevents CF2 height collapse */}
      <div className="relative w-full h-[320px] sm:h-[380px] rounded-2xl overflow-hidden border border-slate-200/90 dark:border-white/10 bg-slate-100 dark:bg-[#0B101C]">
        {error && !timeline ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-center px-6 gap-3">
            <CloudRain className="w-8 h-8 text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Could not load regional precipitation forecast
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => loadRadar(true)}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 transition-opacity"
            >
              Retry precipitation forecast
            </button>
          </div>
        ) : canRenderGoogleMap ? (
          mapInView ? (
          <APIProvider apiKey={MAPS_API_KEY} language="en" region="US">
            <GoogleMap
              style={{ width: '100%', height: '100%' }}
              defaultCenter={center}
              defaultZoom={8}
              mapId="DEMO_MAP_ID"
              colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              gestureHandling="cooperative"
              disableDefaultUI={true}
              zoomControl={true}
              clickableIcons={false}
            >
              <MapCameraSync center={center} recenterNonce={recenterNonce} />
              <AdvancedMarker position={center} title={location.name}>
                <div className="flex flex-col items-center pointer-events-none select-none">
                  <div className="w-3.5 h-3.5 rounded-full bg-[#6D4AFF] dark:bg-[#B8A1FF] ring-4 ring-white/95 dark:ring-[#0C1220]/95 shadow-md" />
                </div>
              </AdvancedMarker>

              {timeline && activeVisual && (
                <RadarCanvasMapOverlay
                  bounds={timeline.gridSpec.bounds}
                  cells={activeVisual.cells}
                  movementHeadingDeg={activeVisual.frame.movementHeadingDeg}
                  meanWindSpeedKmh={activeVisual.frame.meanWindSpeedKmh}
                  subHourFrac={activeVisual.subHourFrac}
                  theme={theme}
                />
              )}
            </GoogleMap>
          </APIProvider>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Loading interactive precipitation forecast map…
            </div>
          )
        ) : timeline && activeVisual ? (
          <StandaloneRadarCanvas
            cells={activeVisual.cells}
            movementHeadingDeg={activeVisual.frame.movementHeadingDeg}
            meanWindSpeedKmh={activeVisual.frame.meanWindSpeedKmh}
            subHourFrac={activeVisual.subHourFrac}
            theme={theme}
            cityName={location.name}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            Loading precipitation grid…
          </div>
        )}

        {/* Top-left floating frame readout (strictly clear of bottom Google logo & attribution) */}
        {activeVisual && (
          <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-xl border liquid-glass-bar px-3 py-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatRadarHourLabel(activeVisual.frame.time, activeVisual.frame.offsetHours)}
              </span>
              <span className="text-slate-300 dark:text-white/20" aria-hidden="true">
                |
              </span>
              <span
                className={
                  activeVisual.frame.intensityLabel === 'Dry' || activeVisual.frame.intensityLabel === 'Unavailable'
                    ? 'font-medium text-slate-600 dark:text-slate-300'
                    : 'font-semibold text-[#0284C7] dark:text-[#38BDF8]'
                }
              >
                {activeVisual.frame.intensityLabel}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <p>Valid {activeVisual.frame.time.replace('T', ' ')} ({timeline?.timezone})</p>
              <p>Grid peak hourly intensity: {formatPrecipRate(activeVisual.frame.maxPrecipMm, distanceUnit)}</p>
              <p>Peak precipitation probability: {activeVisual.frame.maxPrecipProb === null ? 'Unavailable' : `${activeVisual.frame.maxPrecipProb}%`}</p>
            </div>
          </div>
        )}
      </div>

      {/* Playback & Timeline Scrubber Dock (outside map viewport) */}
      {timeline && activeVisual && (
        <div className="mt-4 space-y-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Pause precipitation forecast animation' : 'Play precipitation forecast animation'}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-slate-900 text-white dark:bg-[#B8A1FF] dark:text-[#0B0F1A] hover:opacity-90 transition-opacity shadow-sm"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <div className="flex-1 min-w-0">
              <input
                type="range"
                min={0}
                max={maxIndex}
                step={0.1}
                value={playhead}
                onChange={(e) => {
                  setIsPlaying(false);
                  setPlayhead(parseFloat(e.target.value));
                }}
                aria-label="Scrub precipitation forecast hour"
                className="w-full accent-[#0284C7] dark:accent-[#38BDF8] cursor-pointer h-1.5 rounded-lg bg-slate-200 dark:bg-white/10"
              />
              <div className="grid grid-cols-7 gap-1 mt-1.5">
                {timeline.frames.map((frame, idx) => {
                  const isActive = activeVisual.nearestIndex === idx;
                  const isWet = (frame.maxPrecipMm !== null && frame.maxPrecipMm >= 0.05) || (frame.maxPrecipProb !== null && frame.maxPrecipProb >= 20);
                  return (
                    <button
                      key={frame.time}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setPlayhead(idx);
                      }}
                      className={`flex flex-col items-center py-1 px-0.5 rounded-lg text-center transition-colors ${
                        isActive
                          ? 'bg-slate-900/8 dark:bg-white/10 text-slate-900 dark:text-white'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <span className="text-[11px] font-medium whitespace-nowrap">
                        {formatRadarHourLabel(frame.time, frame.offsetHours)}
                      </span>
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          isWet
                            ? 'text-[#0284C7] dark:text-[#38BDF8] font-medium'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {frame.maxPrecipProb === null ? '—' : `${frame.maxPrecipProb}%`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Drift vector + Meteorological Color Scale Legend */}
          <div className="pt-3 border-t border-slate-200/70 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Compass
                  className="w-3.5 h-3.5 text-[#6D4AFF] dark:text-[#B8A1FF]"
                  aria-hidden="true"
                />
                <span>
                  Model wind · {activeVisual.frame.movementLabel} ·{' '}
                  {formatWind(activeVisual.frame.meanWindSpeedKmh, windUnit)}
                </span>
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                City center · preceding 1-hour accumulation:{' '}
                {activeVisual.frame.centerPrecipMm === null ? 'Unavailable' : formatPrecipAmount(activeVisual.frame.centerPrecipMm, distanceUnit)}.
                {' '}Precipitation probability: {activeVisual.frame.centerPrecipProb === null ? 'Unavailable' : `${activeVisual.frame.centerPrecipProb}%`}.
              </span>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Chance</span>
                <div
                  className="w-24 sm:w-28 h-2 rounded-full bg-[linear-gradient(90deg,rgba(56,189,248,0.28)_0%,rgba(14,165,233,0.65)_34%,rgba(99,102,241,0.78)_66%,rgba(192,38,211,0.88)_100%)]"
                  aria-hidden="true"
                />
                <span>Heavy</span>
              </div>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Open-Meteo regional grid
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

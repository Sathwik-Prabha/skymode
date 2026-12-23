import React, { useEffect, useRef, useState } from 'react';
import type {
  MotionPref,
  SkyScene,
  ThemeMode,
  WeatherAtmosphere,
  WeatherConditionKey,
  WeatherIntensity,
} from '../types/weather';
import {
  SKY_SCENE_FALLBACK_GRADIENTS,
  SKY_SCENE_IMAGES,
  getWeatherMoodStyle,
  resolveAtmosphereBackdrop,
  resolveSolarSkyScene,
} from '../utils/atmosphere';

interface LiquidBackdropCanvasProps {
  atmosphere: WeatherAtmosphere;
  isDay?: boolean;
  localIso?: string | null;
  sunriseIso?: string | null;
  sunsetIso?: string | null;
  cloudCoverPct?: number | null;
  windSpeedKmh?: number | null;
  theme: ThemeMode;
  motionPref: MotionPref;
  skyScene?: SkyScene;
  weatherCondition?: WeatherConditionKey;
  weatherIntensity?: WeatherIntensity;
}

const SKY_SCENES: SkyScene[] = ['morning', 'afternoon', 'evening', 'night'];

interface RainStreak {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  width: number;
}

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  driftPhase: number;
  driftAmp: number;
  alpha: number;
}

interface MistWisp {
  x: number;
  y: number;
  rx: number;
  ry: number;
  speed: number;
  alpha: number;
}

/** Deterministic PRNG for stable, flicker-free particle layout */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Two-Layer Living Weather Backdrop sitting strictly behind all UI (z-index 0, content z-10).
 * Layer 1: Full-screen GitHub sky photo (scale 1.14 top-left) with CSS gradient onError fallback,
 *          smooth weather mood filters, and translucent atmospheric veil.
 * Layer 2: Lightweight transparent canvas rendering live rain/drizzle streaks, drifting snow,
 *          slow fog/overcast mist wisps, and subtle infrequent storm flashes.
 */
export const LiquidBackdropCanvas: React.FC<LiquidBackdropCanvasProps> = ({
  atmosphere,
  isDay = true,
  localIso = null,
  sunriseIso = null,
  sunsetIso = null,
  cloudCoverPct = null,
  windSpeedKmh = null,
  theme,
  motionPref,
  skyScene,
  weatherCondition = 'clear',
  weatherIntensity = 'light',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [failedScenes, setFailedScenes] = useState<Partial<Record<SkyScene, boolean>>>({});

  const spec = resolveAtmosphereBackdrop({
    atmosphere,
    isDay,
    localIso,
    sunriseIso,
    sunsetIso,
    cloudCoverPct,
    windSpeedKmh,
    theme,
  });

  const activeScene: SkyScene =
    skyScene ??
    resolveSolarSkyScene({
      localIso,
      sunriseIso,
      sunsetIso,
      isDay,
    });

  const mood = getWeatherMoodStyle(weatherCondition);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mediaReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const reduced = motionPref === 'reduced' || mediaReduced;

    const needsEffect =
      weatherCondition === 'overcast' ||
      weatherCondition === 'fog' ||
      weatherCondition === 'drizzle' ||
      weatherCondition === 'rain' ||
      weatherCondition === 'snow' ||
      weatherCondition === 'storm';

    let width = 0;
    let height = 0;
    let isMobile = false;
    let rafId = 0;
    let active = true;
    let lastTs = 0;
    let elapsed = 0;

    const rng = mulberry32(20261223);
    const intensityScale =
      weatherIntensity === 'heavy' ? 1.45 : weatherIntensity === 'moderate' ? 1.0 : 0.65;

    let rain: RainStreak[] = [];
    let snow: SnowFlake[] = [];
    let wisps: MistWisp[] = [];

    const seedParticles = () => {
      isMobile = width < 768;
      const mobileScale = isMobile ? 0.48 : 1;

      if (weatherCondition === 'drizzle' || weatherCondition === 'rain' || weatherCondition === 'storm') {
        const baseCount =
          weatherCondition === 'storm' ? 110 : weatherCondition === 'rain' ? 78 : 42;
        const count = Math.round(baseCount * intensityScale * mobileScale);
        const speedBase =
          weatherCondition === 'storm' ? 760 : weatherCondition === 'rain' ? 580 : 340;
        rain = Array.from({ length: count }, () => ({
          x: rng() * (width + 180) - 90,
          y: rng() * height,
          len:
            weatherCondition === 'drizzle'
              ? 10 + rng() * 10
              : (16 + rng() * 20) * (weatherIntensity === 'heavy' ? 1.2 : 1),
          speed: speedBase * (0.78 + rng() * 0.45),
          alpha:
            weatherCondition === 'drizzle'
              ? 0.16 + rng() * 0.14
              : 0.20 + rng() * 0.26,
          width: weatherCondition === 'storm' ? 1.15 + rng() * 0.6 : 0.9 + rng() * 0.45,
        }));
      } else {
        rain = [];
      }

      if (weatherCondition === 'snow') {
        const count = Math.round(68 * intensityScale * mobileScale);
        snow = Array.from({ length: count }, () => ({
          x: rng() * width,
          y: rng() * height,
          r: 1.2 + rng() * (weatherIntensity === 'heavy' ? 3.2 : 2.4),
          speedY: (28 + rng() * 38) * (0.85 + intensityScale * 0.22),
          driftPhase: rng() * Math.PI * 2,
          driftAmp: 12 + rng() * 22,
          alpha: 0.35 + rng() * 0.48,
        }));
      } else {
        snow = [];
      }

      if (
        weatherCondition === 'fog' ||
        weatherCondition === 'overcast' ||
        weatherCondition === 'storm'
      ) {
        const count = isMobile ? 5 : weatherCondition === 'fog' ? 11 : 7;
        wisps = Array.from({ length: count }, (_, idx) => ({
          x: (idx / Math.max(1, count)) * (width * 1.4) - width * 0.2,
          y: height * (0.14 + rng() * 0.78),
          rx: width * (0.28 + rng() * 0.26),
          ry: height * (0.12 + rng() * 0.16),
          speed: (weatherCondition === 'fog' ? 10 : 16) + rng() * 14,
          alpha:
            weatherCondition === 'fog'
              ? 0.14 + rng() * 0.14
              : weatherCondition === 'storm'
                ? 0.08 + rng() * 0.08
                : 0.06 + rng() * 0.07,
        }));
      } else {
        wisps = [];
      }
    };

    const resize = () => {
      const container = containerRef.current;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      width = Math.max(320, container?.clientWidth || window.innerWidth);
      height = Math.max(320, container?.clientHeight || window.innerHeight);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedParticles();
    };

    const renderFrame = (dt: number) => {
      ctx.clearRect(0, 0, width, height);
      if (!needsEffect) return;

      // 1. Slow fog / overcast / storm mist wisps
      if (wisps.length > 0) {
        const wispColor =
          weatherCondition === 'fog'
            ? '226, 234, 244'
            : weatherCondition === 'storm'
              ? '96, 114, 152'
              : '198, 212, 230';
        for (const w of wisps) {
          if (!reduced) {
            w.x += w.speed * dt;
            if (w.x - w.rx > width) w.x = -w.rx;
          }
          ctx.save();
          ctx.translate(w.x, w.y);
          ctx.scale(1, w.ry / Math.max(1, w.rx));
          const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, w.rx);
          grad.addColorStop(0, `rgba(${wispColor}, ${w.alpha.toFixed(3)})`);
          grad.addColorStop(1, `rgba(${wispColor}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, w.rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 2. Live drizzle / rain / storm streaks
      if (rain.length > 0) {
        const windX = weatherCondition === 'storm' ? -180 : weatherCondition === 'rain' ? -95 : -42;
        ctx.lineCap = 'round';
        for (const r of rain) {
          if (!reduced) {
            r.y += r.speed * dt;
            r.x += windX * dt;
            if (r.y > height + 30) {
              r.y = -r.len - rng() * 60;
              r.x = rng() * (width + 220) - 40;
            }
            if (r.x < -120) r.x = width + 80;
          }
          const dx = (windX / Math.max(120, r.speed)) * r.len;
          ctx.strokeStyle = `rgba(214, 232, 255, ${r.alpha.toFixed(3)})`;
          ctx.lineWidth = r.width;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x + dx, r.y + r.len);
          ctx.stroke();
        }
      }

      // 3. Drifting snow flakes
      if (snow.length > 0) {
        for (const s of snow) {
          if (!reduced) {
            s.y += s.speedY * dt;
            s.x += Math.sin(elapsed * 0.9 + s.driftPhase) * s.driftAmp * dt;
            if (s.y > height + 10) {
              s.y = -10;
              s.x = rng() * width;
            }
            if (s.x > width + 10) s.x = -10;
            if (s.x < -10) s.x = width + 10;
          }
          ctx.fillStyle = `rgba(244, 250, 255, ${s.alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Subtle infrequent ambient storm flashes (strictly disabled under reduced motion)
      if (weatherCondition === 'storm' && !reduced) {
        const cycle = elapsed % 11.5;
        let flash = 0;
        if (cycle > 2.4 && cycle < 2.62) {
          flash = Math.sin(((cycle - 2.4) / 0.22) * Math.PI) * 0.16;
        } else if (cycle > 2.74 && cycle < 2.94) {
          flash = Math.sin(((cycle - 2.74) / 0.20) * Math.PI) * 0.10;
        }
        if (flash > 0.005) {
          const lx = width * 0.62;
          const ly = height * 0.16;
          const lr = Math.max(width, height) * 0.72;
          const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
          grad.addColorStop(0, `rgba(204, 224, 255, ${flash.toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(130, 160, 224, ${(flash * 0.45).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, width, height);
        }
      }
    };

    const tick = (now: number) => {
      if (!active) return;
      if (document.hidden) {
        rafId = 0;
        lastTs = 0;
        return;
      }
      const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0.016;
      lastTs = now;
      elapsed += dt;
      renderFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!active || reduced || !needsEffect || document.hidden || rafId) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const onResize = () => {
      resize();
      renderFrame(0);
    };

    const ro =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => {
            onResize();
          })
        : null;
    if (ro && containerRef.current) {
      ro.observe(containerRef.current);
    }

    resize();
    renderFrame(0);
    if (!reduced && needsEffect) {
      startLoop();
      document.addEventListener('visibilitychange', onVisibility);
    }
    window.addEventListener('resize', onResize);

    return () => {
      active = false;
      stopLoop();
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
    };
  }, [weatherCondition, weatherIntensity, motionPref]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="liquid-backdrop-layer"
      data-atmosphere={spec.atmosphere}
      data-phase={spec.phase}
      data-scene={activeScene}
      data-weather-condition={weatherCondition}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
        background: SKY_SCENE_FALLBACK_GRADIENTS[activeScene],
      }}
    >
      {/* Layer 1: Base Sky Photo with smooth atmospheric mood filter & gradient onError fallback */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          filter: mood.filter,
          transition: 'filter 0.7s ease',
        }}
      >
        {SKY_SCENES.map((scene) => {
          const isActive = scene === activeScene;
          if (failedScenes[scene]) {
            return (
              <div
                key={scene}
                data-sky-scene-fallback={scene}
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: SKY_SCENE_FALLBACK_GRADIENTS[scene],
                  transition: 'opacity 0.6s ease',
                  opacity: isActive ? 1 : 0,
                }}
              />
            );
          }
          return (
            <img
              key={scene}
              src={SKY_SCENE_IMAGES[scene]}
              alt=""
              decoding="async"
              loading={isActive ? 'eager' : 'lazy'}
              data-sky-scene-img={scene}
              onError={() =>
                setFailedScenes((prev) =>
                  prev[scene] ? prev : { ...prev, [scene]: true }
                )
              }
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: 'scale(1.02)',
                transformOrigin: 'center',
                transition: 'opacity 0.6s ease',
                opacity: isActive ? 1 : 0,
              }}
            />
          );
        })}
      </div>

      {/* Atmospheric mood veil over sky photo */}
      <div
        data-testid="liquid-backdrop-veil"
        style={{
          position: 'absolute',
          inset: 0,
          background: mood.veil,
          transition: 'background 0.7s ease',
        }}
      />

      {/* Layer 2: Transparent Live Weather Effects Canvas (rain/snow/mist/ambient storm flashes) */}
      <canvas
        ref={canvasRef}
        data-testid="liquid-weather-effects-canvas"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
};

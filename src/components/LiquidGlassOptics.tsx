import React, { useEffect, useMemo } from 'react';
import {
  generateDisplacementField,
  generateFresnelRimField,
  supportsSvgBackdropRefraction,
  type LiquidGlassField,
} from '../utils/liquidGlass';

interface FilterMaps {
  heroDispUrl: string;
  heroSpecUrl: string;
  focalDispUrl: string;
  focalSpecUrl: string;
}

function fieldToDataUrl(field: LiquidGlassField): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = field.width;
  canvas.height = field.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = new ImageData(
    new Uint8ClampedArray(field.data),
    field.width,
    field.height
  );
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

interface LiquidGlassOpticsProps {
  reducedMotion?: boolean;
}

/**
 * Mounts SVG optical refraction filters (#skymode-liquid-glass-hero and #skymode-liquid-glass-focal)
 * driven by Snell's Law curved-bezel displacement maps, gentle optical diffusion blur, and
 * Cauchy chromatic Schlick Fresnel rim reflections.
 *
 * Applied selectively to focal surfaces (Hero container & selected primary glass surfaces)
 * so Chromium genuinely bends the living atmospheric sky behind the glass at high frame rates
 * while Safari/Firefox gracefully use multi-layered frosted optical glass.
 */
export const LiquidGlassOptics: React.FC<LiquidGlassOpticsProps> = ({
  reducedMotion = false,
}) => {
  const maps = useMemo<FilterMaps | null>(() => {
    if (typeof document === 'undefined') return null;

    const heroSpec = {
      width: 84,
      height: 60,
      cornerRadius: 11,
      bezelWidth: 11,
      ior: 1.52,
      thickness: 1.0,
    };
    const focalSpec = {
      width: 72,
      height: 48,
      cornerRadius: 9,
      bezelWidth: 9,
      ior: 1.5,
      thickness: 0.9,
    };

    return {
      heroDispUrl: fieldToDataUrl(generateDisplacementField(heroSpec)),
      heroSpecUrl: fieldToDataUrl(generateFresnelRimField(heroSpec, 0.58)),
      focalDispUrl: fieldToDataUrl(generateDisplacementField(focalSpec)),
      focalSpecUrl: fieldToDataUrl(generateFresnelRimField(focalSpec, 0.48)),
    };
  }, []);

  // Enable live SVG Snell's Law backdrop refraction only on engines that execute SVG url() backdrop filters
  useEffect(() => {
    const root = document.documentElement;
    const supported = supportsSvgBackdropRefraction();
    if (supported) {
      root.classList.add('lg-svg-refract');
      root.dataset.refractionMode = 'svg';
    } else {
      root.classList.remove('lg-svg-refract');
      root.dataset.refractionMode = 'frosted-fallback';
    }
    return () => {
      root.classList.remove('lg-svg-refract');
      delete root.dataset.refractionMode;
    };
  }, []);

  // Viewport-aware optical activation so off-screen panels skip backdrop rasterization
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const selector = '.liquid-glass, .liquid-glass-hero, .liquid-glass-focal';
    const observed = new WeakSet<Element>();

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('lg-in-view');
          } else {
            entry.target.classList.remove('lg-in-view');
          }
        }
      },
      { rootMargin: '80px 0px', threshold: 0.01 }
    );

    const observeAll = () => {
      document.querySelectorAll(selector).forEach((el) => {
        if (!observed.has(el)) {
          observed.add(el);
          io.observe(el);
        }
      });
    };

    observeAll();

    const mo = new MutationObserver(() => {
      observeAll();
    });
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      mo.disconnect();
      io.disconnect();
    };
  }, []);

  // Zero-re-render pointer-responsive specular reflection tracker (disabled under reduced motion)
  useEffect(() => {
    const mediaReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (reducedMotion || mediaReduced) return;

    let rafId = 0;
    let lastTarget: HTMLElement | null = null;
    let pendingX = 0;
    let pendingY = 0;

    const flush = () => {
      rafId = 0;
      if (!lastTarget) return;
      const rect = lastTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const mx = Math.max(0, Math.min(100, ((pendingX - rect.left) / rect.width) * 100));
      const my = Math.max(0, Math.min(100, ((pendingY - rect.top) / rect.height) * 100));
      lastTarget.style.setProperty('--lg-mx', `${mx.toFixed(1)}%`);
      lastTarget.style.setProperty('--lg-my', `${my.toFixed(1)}%`);
    };

    const onPointerMove = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(
        '.liquid-glass, .liquid-glass-hero, .liquid-glass-focal, .liquid-glass-bar'
      ) as HTMLElement | null;
      if (!el) return;
      lastTarget = el;
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (!rafId) {
        rafId = window.requestAnimationFrame(flush);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion]);

  if (!maps) return null;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-testid="liquid-glass-optics-svg"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: 0,
        height: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <defs>
        {/* 1. Hero Focal Optical Liquid Glass Lens — Snell's Law curved bezel refraction + Fresnel specular rim */}
        <filter
          id="skymode-liquid-glass-hero"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.heroDispUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dispMap"
            scale="24"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feImage
            href={maps.heroSpecUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="specMap"
          />
          <feBlend in="refracted" in2="specMap" mode="screen" />
        </filter>

        {/* 2. Selected Focal Forecast Card Lens — Gentle Snell's Law bezel refraction + Fresnel rim */}
        <filter
          id="skymode-liquid-glass-focal"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.focalDispUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dispMap"
            scale="16"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feImage
            href={maps.focalSpecUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="specMap"
          />
          <feBlend in="refracted" in2="specMap" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
};

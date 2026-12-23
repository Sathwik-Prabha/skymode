/**
 * Real optical physics helpers for Liquid Glass refraction:
 * - Convex squircle meniscus surface profile h(d) = (1 - (1 - d)^4)^(1/4)
 * - Snell's Law ray bending (n1 * sin(theta1) = n2 * sin(theta2))
 * - Rounded-rectangle SDF bezel displacement maps for SVG <feDisplacementMap>
 * - Schlick Fresnel rim specular & internal caustic reflection maps
 */

export interface LiquidGlassMapSpec {
  width: number;
  height: number;
  cornerRadius: number;
  bezelWidth: number;
  /** Index of refraction (e.g. 1.52 for optical borosilicate/liquid glass) */
  ior: number;
  /** Glass thickness multiplier scaling lateral ray shift */
  thickness: number;
}

export interface LiquidGlassField {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  maxDisplacement: number;
}

/**
 * Convex squircle glass surface height for normalized inward bezel distance d in [0, 1].
 * At d = 0 (outer rim), height = 0 (steep meniscus); at d >= 1 (interior), height = 1 (optically flat).
 */
export function convexGlassHeight(d: number): number {
  if (d <= 0) return 0;
  if (d >= 1) return 1;
  const inv = 1 - d;
  return Math.pow(1 - inv * inv * inv * inv, 0.25);
}

/**
 * Analytical surface slope dh/dd of the convex squircle meniscus.
 */
export function convexGlassSlope(d: number): number {
  if (d <= 0.002) {
    // Clamp near outer grazing edge to avoid numerical infinity while retaining crisp meniscus curvature
    const clamped = 0.002;
    const inv = 1 - clamped;
    return (inv * inv * inv) / Math.pow(1 - inv * inv * inv * inv, 0.75);
  }
  if (d >= 1) return 0;
  const inv = 1 - d;
  const inner = Math.max(1e-6, 1 - inv * inv * inv * inv);
  return (inv * inv * inv) / Math.pow(inner, 0.75);
}

/**
 * Computes lateral ray displacement via Snell's Law for a surface with given slope.
 * Returns 0 when slope === 0 or ior <= n1.
 */
export function computeSnellDisplacement(
  slope: number,
  ior = 1.52,
  n1 = 1.0,
  thickness = 1.0
): number {
  if (slope <= 0 || ior <= n1 || thickness <= 0) return 0;
  const theta1 = Math.atan(slope);
  const sinTheta2 = Math.min(0.9999, (n1 / ior) * Math.sin(theta1));
  const theta2 = Math.asin(sinTheta2);
  const deflection = theta1 - theta2;
  return thickness * Math.tan(deflection);
}

/**
 * Signed distance to a centered rounded rectangle (negative inside, positive outside)
 * plus outward unit normal vector (nx, ny).
 */
export function roundedRectSdf(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  radius: number
): { dist: number; nx: number; ny: number } {
  const r = Math.min(radius, halfW, halfH);
  const qx = Math.abs(px) - (halfW - r);
  const qy = Math.abs(py) - (halfH - r);

  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;

  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy);
    const inv = len > 1e-6 ? 1 / len : 0;
    return {
      dist: len - r,
      nx: sx * qx * inv,
      ny: sy * qy * inv,
    };
  }

  if (qx > qy) {
    return {
      dist: qx - r,
      nx: sx,
      ny: 0,
    };
  }

  return {
    dist: qy - r,
    nx: 0,
    ny: sy,
  };
}

/**
 * Generates an RGBA displacement map for SVG <feDisplacementMap xChannelSelector="R" yChannelSelector="G">.
 * Neutral (zero shift) is encoded as 128; maximum inward/outward bezel refraction fills [0, 255].
 */
export function generateDisplacementField(spec: LiquidGlassMapSpec): LiquidGlassField {
  const { width, height, cornerRadius, bezelWidth, ior, thickness } = spec;
  const data = new Uint8ClampedArray(width * height * 4);
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const safeBezel = Math.max(1, bezelWidth);

  const rawDx = new Float32Array(width * height);
  const rawDy = new Float32Array(width * height);
  let maxMag = 0;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const idx = y * width + x;

      const { dist, nx, ny } = roundedRectSdf(px, py, halfW, halfH, cornerRadius);
      const inward = -dist; // > 0 inside rounded rect

      if (inward <= 0 || inward >= safeBezel) {
        rawDx[idx] = 0;
        rawDy[idx] = 0;
        continue;
      }

      const dNorm = inward / safeBezel;
      const slope = convexGlassSlope(dNorm);
      // Cap extreme slope at grazing rim so displacement transitions smoothly across the bevel
      const smoothSlope = Math.min(4.2, slope);
      const disp = computeSnellDisplacement(smoothSlope, ior, 1.0, thickness);

      // Inward normal (-nx, -ny) bends background rays toward the glass interior (magnification lens effect)
      const dx = -nx * disp;
      const dy = -ny * disp;
      rawDx[idx] = dx;
      rawDy[idx] = dy;

      const mag = Math.max(Math.abs(dx), Math.abs(dy));
      if (mag > maxMag) maxMag = mag;
    }
  }

  const invNorm = maxMag > 1e-6 ? 1 / maxMag : 0;

  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const nx = rawDx[i] * invNorm;
    const ny = rawDy[i] * invNorm;
    data[o] = Math.max(0, Math.min(255, Math.round(128 + nx * 127)));
    data[o + 1] = Math.max(0, Math.min(255, Math.round(128 + ny * 127)));
    data[o + 2] = 128;
    data[o + 3] = 255;
  }

  return { width, height, data, maxDisplacement: maxMag };
}

/**
 * Generates a physical Schlick Fresnel rim specular & internal bounce highlight field.
 * Bright along grazing top-left incident edge and softly catching bottom-right internal refraction.
 */
export function generateFresnelRimField(
  spec: LiquidGlassMapSpec,
  intensity = 0.55
): LiquidGlassField {
  const { width, height, cornerRadius, bezelWidth, ior } = spec;
  const data = new Uint8ClampedArray(width * height * 4);
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const safeBezel = Math.max(1, bezelWidth);

  const f0 = Math.pow((1 - ior) / (1 + ior), 2);
  // Primary light direction (top-left grazing sky light)
  const lx = -0.68;
  const ly = -0.73;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const o = (y * width + x) * 4;

      const { dist, nx, ny } = roundedRectSdf(px, py, halfW, halfH, cornerRadius);
      const inward = -dist;

      if (inward <= 0 || inward >= safeBezel) {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
        continue;
      }

      const dNorm = inward / safeBezel;
      const slope = Math.min(6.0, convexGlassSlope(dNorm));
      const cosTheta = 1 / Math.sqrt(1 + slope * slope);
      // Schlick Fresnel grazing term + curved meniscus direct catchlight lobe
      const fresnel = f0 + (1 - f0) * Math.pow(1 - cosTheta, 2.4);
      const meniscusLobe = Math.pow(1 - dNorm, 2.0);

      // Directional alignment with top-left sky catchlight + opposite internal caustic bounce
      const alignPrimary = Math.max(0, nx * lx + ny * ly);
      const alignCaustic = Math.max(0, -(nx * lx + ny * ly)) * 0.56;
      const directional = 0.28 + alignPrimary * 1.3 + alignCaustic;

      const lum = Math.min(
        1,
        (fresnel * 0.85 + meniscusLobe * 0.58) * directional * meniscusLobe * intensity
      );

      // Physical Cauchy chromatic dispersion across the curved bezel:
      // Short-wavelength blue/cyan bends steeper at the outer rim (dNorm ~ 0.08),
      // long-wavelength warm rose/amber peaks slightly further inward (dNorm ~ 0.28).
      const dispBlue = Math.exp(-Math.pow((dNorm - 0.10) / 0.14, 2));
      const dispGreen = Math.exp(-Math.pow((dNorm - 0.18) / 0.15, 2));
      const dispRed = Math.exp(-Math.pow((dNorm - 0.27) / 0.16, 2));

      const r = Math.min(255, Math.round(255 * lum * (0.82 + dispRed * 0.42 + alignCaustic * 0.16)));
      const g = Math.min(255, Math.round(255 * lum * (0.88 + dispGreen * 0.26)));
      const b = Math.min(255, Math.round(255 * lum * (0.90 + dispBlue * 0.45 + alignPrimary * 0.10)));
      const a = Math.min(255, Math.round(255 * lum));

      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = a;
    }
  }

  return { width, height, data, maxDisplacement: 1 };
}

export interface OpticalBrowserEnv {
  userAgent?: string;
  hasChromeGlobal?: boolean;
  cssSupportsBackdropUrl?: boolean;
}

/**
 * Determines whether the active browser engine reliably executes SVG `url(#...)`
 * filters inside CSS `backdrop-filter` (Blink/Chromium). Safari (WebKit) and
 * Firefox (Gecko) ignore SVG filter URLs in `backdrop-filter`, so they receive
 * a graceful frosted optical fallback instead of dropping backdrop filtering.
 */
export function supportsSvgBackdropRefraction(env?: OpticalBrowserEnv): boolean {
  if (env) {
    if (!env.cssSupportsBackdropUrl) return false;
    const ua = env.userAgent ?? '';
    const isGecko = /Firefox\//i.test(ua);
    const isChromium = Boolean(env.hasChromeGlobal) || /Chrom(e|ium)|Edg\//i.test(ua);
    return isChromium && !isGecko;
  }

  if (typeof window === 'undefined' || typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
    return false;
  }

  const cssSupportsBackdropUrl =
    CSS.supports('backdrop-filter', 'url(#skymode-lg-probe)') ||
    CSS.supports('-webkit-backdrop-filter', 'url(#skymode-lg-probe)');
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const hasChromeGlobal = 'chrome' in window;

  return supportsSvgBackdropRefraction({
    userAgent: ua,
    hasChromeGlobal,
    cssSupportsBackdropUrl,
  });
}


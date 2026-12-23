import * as THREE from 'three';

export interface ProceduralTexturePack {
  cloudAtlasTex256: THREE.DataTexture;
  moonAlbedo: THREE.CanvasTexture;
  moonBump: THREE.CanvasTexture;
  softGlowTex: THREE.CanvasTexture;
  dispose: () => void;
}

function createRng(seedInit: number): () => number {
  let seed = seedInit >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fade(fx - ix);
  const ty = fade(fy - iy);

  const v00 = hash2Periodic(ix, iy, period, seed);
  const v10 = hash2Periodic(ix + 1, iy, period, seed);
  const v01 = hash2Periodic(ix, iy + 1, period, seed);
  const v11 = hash2Periodic(ix + 1, iy + 1, period, seed);

  return lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), ty);
}

/**
 * Tileable inverted Worley cellular billow noise (gives crisp photographic cumulus cauliflower puffs
 * in a SINGLE texture lookup on mobile GPUs without costly runtime cellular loops!).
 */
function periodicWorleyBillow(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const lx = fx - ix;
  const ly = fy - iy;

  let minDistSq = 9.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const ox = hash2Periodic(cx, cy, period, seed);
      const oy = hash2Periodic(cx, cy, period, seed + 97);
      const px = dx + ox - lx;
      const py = dy + oy - ly;
      const d2 = px * px + py * py;
      if (d2 < minDistSq) minDistSq = d2;
    }
  }
  const dist = Math.sqrt(minDistSq);
  return Math.max(0, Math.min(1, 1.0 - dist * 1.05));
}

/**
 * Pre-baked 256x256 seamless RGBA Volumetric Cloud & Atmosphere Atlas:
 * - R: Seamless multi-octave Perlin-Worley billowing cumulus field (slice Z)
 * - G: Depth-shifted (+37, +17) Perlin-Worley slice (slice Z+1) for fast 1-tap 3D volumetric lookup
 * - B: High-frequency Worley billow detail for crisp backlit cloud erosion
 * - A: Smooth FBM wisp/ripple turbulence for cirrus veils and ocean swells
 */
function buildCloudNoiseAtlas256(): THREE.DataTexture {
  const size = 256;
  const shapeSlice = new Uint8Array(size * size);
  const detailSlice = new Uint8Array(size * size);
  const curlSlice = new Uint8Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Perlin-Worley hybrid shape: soft low-frequency macro silhouette + crisp cellular puffs
      const perlin =
        periodicValueNoise(u, v, 4, 11) * 0.52 +
        periodicValueNoise(u, v, 8, 23) * 0.30 +
        periodicValueNoise(u, v, 16, 37) * 0.18;
      const worleyMacro =
        periodicWorleyBillow(u, v, 6, 53) * 0.62 +
        periodicWorleyBillow(u, v, 12, 71) * 0.38;
      const perlinWorley = Math.max(0, Math.min(1, perlin * 0.56 + worleyMacro * 0.44 + (worleyMacro - 0.5) * 0.22));
      shapeSlice[idx] = Math.round(perlinWorley * 255);

      // High-frequency Worley detail erosion
      const worleyFine =
        periodicWorleyBillow(u, v, 14, 109) * 0.65 +
        periodicWorleyBillow(u, v, 28, 131) * 0.35;
      detailSlice[idx] = Math.round(worleyFine * 255);

      // Smooth FBM wisp / wave turbulence
      const wisp =
        periodicValueNoise(u, v, 6, 173) * 0.50 +
        periodicValueNoise(u, v, 12, 197) * 0.32 +
        periodicValueNoise(u, v, 24, 223) * 0.18;
      curlSlice[idx] = Math.round(wisp * 255);
    }
  }

  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const gx = (x + 37) & 255;
      const gy = (y + 17) & 255;
      const o = idx * 4;
      data[o + 0] = shapeSlice[idx];
      data[o + 1] = shapeSlice[gy * size + gx];
      data[o + 2] = detailSlice[idx];
      data[o + 3] = curlSlice[idx];
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Photographic soft-contrast lunar albedo + subtle micro-crater bump map.
 */
function buildLunarTextures(maxAnisotropy: number): {
  moonAlbedo: THREE.CanvasTexture;
  moonBump: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  if (!aCtx || !bCtx) {
    return {
      moonAlbedo: new THREE.CanvasTexture(albedoCanvas),
      moonBump: new THREE.CanvasTexture(bumpCanvas),
    };
  }

  aCtx.fillStyle = '#dce1ea';
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  const rng = createRng(19690720);

  // Overlapping organic lunar Maria basalt seas
  const maria = [
    { x: 0.35, y: 0.38, rx: 0.16, ry: 0.18, a: 0.34 },
    { x: 0.51, y: 0.42, rx: 0.14, ry: 0.16, a: 0.30 },
    { x: 0.62, y: 0.53, rx: 0.13, ry: 0.13, a: 0.28 },
    { x: 0.27, y: 0.55, rx: 0.14, ry: 0.13, a: 0.28 },
    { x: 0.44, y: 0.29, rx: 0.11, ry: 0.11, a: 0.26 },
    { x: 0.72, y: 0.45, rx: 0.11, ry: 0.13, a: 0.24 },
  ];
  for (const m of maria) {
    const grad = aCtx.createRadialGradient(
      m.x * w,
      m.y * h,
      m.rx * w * 0.08,
      m.x * w,
      m.y * h,
      m.rx * w
    );
    grad.addColorStop(0, `rgba(104, 112, 128, ${m.a})`);
    grad.addColorStop(0.55, `rgba(142, 148, 162, ${m.a * 0.62})`);
    grad.addColorStop(1, 'rgba(210, 215, 224, 0)');
    aCtx.fillStyle = grad;
    aCtx.beginPath();
    aCtx.ellipse(m.x * w, m.y * h, m.rx * w, m.ry * h, 0.25, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Fine regolith grain
  for (let i = 0; i < 4800; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = 0.8 + rng() * 1.8;
    const shade = 182 + Math.floor(rng() * 56);
    aCtx.fillStyle = `rgba(${shade}, ${shade + 2}, ${shade + 4}, 0.14)`;
    aCtx.fillRect(x, y, r, r);
  }

  // Delicate photographic crater relief
  for (let i = 0; i < 80; i++) {
    const cx = rng() * w;
    const cy = 22 + rng() * (h - 44);
    const r = i < 8 ? 5 + rng() * 9 : 1.4 + rng() * 4.0;

    const rimGrad = aCtx.createRadialGradient(cx, cy, r * 0.45, cx, cy, r * 1.25);
    rimGrad.addColorStop(0, 'rgba(150, 158, 170, 0.16)');
    rimGrad.addColorStop(0.68, 'rgba(234, 238, 246, 0.16)');
    rimGrad.addColorStop(1, 'rgba(220, 226, 234, 0)');
    aCtx.fillStyle = rimGrad;
    aCtx.beginPath();
    aCtx.arc(cx, cy, r * 1.25, 0, Math.PI * 2);
    aCtx.fill();

    const bGrad = bCtx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.15);
    bGrad.addColorStop(0, 'rgba(94, 94, 94, 0.40)');
    bGrad.addColorStop(0.74, 'rgba(114, 114, 114, 0.22)');
    bGrad.addColorStop(0.88, 'rgba(166, 166, 166, 0.32)');
    bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bCtx.fillStyle = bGrad;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
    bCtx.fill();
  }

  const moonAlbedo = new THREE.CanvasTexture(albedoCanvas);
  moonAlbedo.colorSpace = THREE.SRGBColorSpace;
  moonAlbedo.wrapS = THREE.RepeatWrapping;
  moonAlbedo.wrapT = THREE.ClampToEdgeWrapping;
  moonAlbedo.anisotropy = Math.max(1, maxAnisotropy);
  moonAlbedo.needsUpdate = true;

  const moonBump = new THREE.CanvasTexture(bumpCanvas);
  moonBump.colorSpace = THREE.NoColorSpace;
  moonBump.wrapS = THREE.RepeatWrapping;
  moonBump.wrapT = THREE.ClampToEdgeWrapping;
  moonBump.anisotropy = Math.max(1, maxAnisotropy);
  moonBump.needsUpdate = true;

  return { moonAlbedo, moonBump };
}

function buildRadialTexture(
  innerRgba: string,
  midRgba: string,
  outerRgba: string
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.32, midRgba);
    grad.addColorStop(1, outerRgba);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTexturePack(maxAnisotropy: number): ProceduralTexturePack {
  const cloudAtlasTex256 = buildCloudNoiseAtlas256();
  const { moonAlbedo, moonBump } = buildLunarTextures(maxAnisotropy);
  const softGlowTex = buildRadialTexture(
    'rgba(255, 255, 255, 1.0)',
    'rgba(216, 234, 255, 0.24)',
    'rgba(190, 218, 255, 0.0)'
  );

  return {
    cloudAtlasTex256,
    moonAlbedo,
    moonBump,
    softGlowTex,
    dispose: () => {
      cloudAtlasTex256.dispose();
      moonAlbedo.dispose();
      moonBump.dispose();
      softGlowTex.dispose();
    },
  };
}

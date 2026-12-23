import * as THREE from 'three';
import { generateLightningPath } from '../utils/sky3d';

export interface SnowUpdateParams {
  time: number;
  visible: boolean;
  anchorPos: THREE.Vector3;
  windDriftX: number;
  windDriftZ: number;
  windSpeedNorm: number;
  turbulenceAmp: number;
  fallSpeed: number;
  focusDistance: number;
  dofAperture: number;
  snowIntensity: number;
  accumulationDepth: number;
  sunColor: THREE.Color;
  horizonColor: THREE.Color;
  isNight: number;
  lighthousePos: THREE.Vector3;
  beamIntensity: number;
  pixelRatio: number;
}

export interface WeatherEffectsHandles {
  root: THREE.Group;
  rainMesh: THREE.InstancedMesh;
  rainMat: THREE.ShaderMaterial;
  rainState: Float32Array;
  rainCount: number;
  snowPoints: THREE.Points;
  snowMat: THREE.ShaderMaterial;
  snowCount: number;
  updateSnow: (params: SnowUpdateParams) => void;
  triggerLightningBolt: (seed: number) => void;
  updateLightningVisual: (flashStrength: number) => void;
  dispose: () => void;
}

const _segDir = new THREE.Vector3();
const _segRight = new THREE.Vector3();
const _camViewFwd = new THREE.Vector3(0, 0, 1);

/**
 * Builds performant volumetric 3D weather effects:
 * - Tapered custom-GLSL volumetric plasma lightning ribbons (soft violet-blue corona + incandescent white core,
 *   replacing harsh 1px lines!)
 * - Soft Gaussian-tapered wind-slanted rain streaks (InstancedMesh, mobile-tuned count)
 * - Soft bokeh snowflakes drifting with organic curl turbulence
 */
export function createWeatherEffects(isMobileDevice: boolean): WeatherEffectsHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  let seed = 8291;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // --- 1. Tapered Volumetric Plasma Ribbon Lightning Mesh (6 vertices per segment) ---
  const maxSegments = 36;
  const ribbonPositions = new Float32Array(maxSegments * 6 * 3);
  const ribbonUvs = new Float32Array(maxSegments * 6 * 2);
  const ribbonIntensities = new Float32Array(maxSegments * 6);

  const boltGeo = new THREE.BufferGeometry();
  const boltPosAttr = new THREE.BufferAttribute(ribbonPositions, 3);
  const boltUvAttr = new THREE.BufferAttribute(ribbonUvs, 2);
  const boltIntAttr = new THREE.BufferAttribute(ribbonIntensities, 1);
  boltGeo.setAttribute('position', boltPosAttr);
  boltGeo.setAttribute('uv', boltUvAttr);
  boltGeo.setAttribute('aIntensity', boltIntAttr);
  boltGeo.setDrawRange(0, 0);
  disposables.push(boltGeo);

  const boltRibbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 0 },
    },
    vertexShader: `
      attribute float aIntensity;
      varying vec2 vUv;
      varying float vIntensity;
      void main() {
        vUv = uv;
        vIntensity = aIntensity;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vIntensity;
      void main() {
        float edge = abs(vUv.x - 0.5) * 2.0;
        // Incandescent white ionized core + lush photographic blue-violet plasma sheath
        float core = exp(-edge * edge * 20.0);
        float sheath = exp(-edge * 2.4) * 0.68;
        vec3 col = mix(vec3(0.54, 0.68, 1.0), vec3(1.0, 0.99, 1.0), core);
        float alpha = (core * 1.25 + sheath) * vIntensity * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.35 + core * 1.5), clamp(alpha, 0.0, 1.0));
      }
    `,
  });
  disposables.push(boltRibbonMat);

  const boltMesh = new THREE.Mesh(boltGeo, boltRibbonMat);
  boltMesh.frustumCulled = false;
  boltMesh.visible = false;
  boltMesh.renderOrder = 4;
  root.add(boltMesh);

  // Soft volumetric atmospheric scatter shaft around the strike corridor
  const strikeGlowGeo = new THREE.PlaneGeometry(28, 56);
  disposables.push(strikeGlowGeo);
  const strikeGlowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float core = exp(-xDist * xDist * 10.0);
        float halo = exp(-xDist * 2.8) * 0.42;
        float vert = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float a = (core * 0.46 + halo) * vert * uOpacity;
        if (a < 0.008) discard;
        gl_FragColor = vec4(vec3(0.64, 0.76, 1.0), clamp(a, 0.0, 1.0));
      }
    `,
  });
  disposables.push(strikeGlowMat);
  const strikeGlowMesh = new THREE.Mesh(strikeGlowGeo, strikeGlowMat);
  strikeGlowMesh.visible = false;
  strikeGlowMesh.renderOrder = 3;
  root.add(strikeGlowMesh);

  const triggerLightningBolt = (boltSeed: number) => {
    const bx = -18 + (Math.sin(boltSeed * 19.3) * 0.5 + 0.5) * 28;
    const bz = -72 - (Math.cos(boltSeed * 13.7) * 0.5 + 0.5) * 24;
    const segments = generateLightningPath(
      { x: bx + Math.sin(boltSeed) * 3.5, y: 44, z: bz },
      { x: bx, y: -0.2, z: bz + 3 },
      boltSeed,
      14
    );

    const posArr = boltPosAttr.array as Float32Array;
    const uvArr = boltUvAttr.array as Float32Array;
    const intArr = boltIntAttr.array as Float32Array;
    const count = Math.min(maxSegments, segments.length);

    for (let i = 0; i < count; i++) {
      const seg = segments[i];
      _segDir.set(seg.x2 - seg.x1, seg.y2 - seg.y1, seg.z2 - seg.z1).normalize();
      _segRight.crossVectors(_segDir, _camViewFwd);
      if (_segRight.lengthSq() < 0.001) _segRight.set(1, 0, 0);
      _segRight.normalize();

      const halfW = seg.intensity > 0.85 ? 1.38 : 0.78 * seg.intensity;
      const rx = _segRight.x * halfW;
      const ry = _segRight.y * halfW;
      const rz = _segRight.z * halfW;

      const vBase = i * 6;
      const pBase = vBase * 3;
      const uBase = vBase * 2;

      // Quad made of 2 triangles
      const x1L = seg.x1 - rx;
      const y1L = seg.y1 - ry;
      const z1L = seg.z1 - rz;
      const x1R = seg.x1 + rx;
      const y1R = seg.y1 + ry;
      const z1R = seg.z1 + rz;
      const x2L = seg.x2 - rx;
      const y2L = seg.y2 - ry;
      const z2L = seg.z2 - rz;
      const x2R = seg.x2 + rx;
      const y2R = seg.y2 + ry;
      const z2R = seg.z2 + rz;

      // Tri 1: 1L, 1R, 2R
      posArr[pBase + 0] = x1L; posArr[pBase + 1] = y1L; posArr[pBase + 2] = z1L;
      posArr[pBase + 3] = x1R; posArr[pBase + 4] = y1R; posArr[pBase + 5] = z1R;
      posArr[pBase + 6] = x2R; posArr[pBase + 7] = y2R; posArr[pBase + 8] = z2R;
      // Tri 2: 1L, 2R, 2L
      posArr[pBase + 9] = x1L; posArr[pBase + 10] = y1L; posArr[pBase + 11] = z1L;
      posArr[pBase + 12] = x2R; posArr[pBase + 13] = y2R; posArr[pBase + 14] = z2R;
      posArr[pBase + 15] = x2L; posArr[pBase + 16] = y2L; posArr[pBase + 17] = z2L;

      uvArr[uBase + 0] = 0; uvArr[uBase + 1] = 0;
      uvArr[uBase + 2] = 1; uvArr[uBase + 3] = 0;
      uvArr[uBase + 4] = 1; uvArr[uBase + 5] = 1;
      uvArr[uBase + 6] = 0; uvArr[uBase + 7] = 0;
      uvArr[uBase + 8] = 1; uvArr[uBase + 9] = 1;
      uvArr[uBase + 10] = 0; uvArr[uBase + 11] = 1;

      for (let k = 0; k < 6; k++) {
        intArr[vBase + k] = seg.intensity;
      }
    }

    boltPosAttr.needsUpdate = true;
    boltUvAttr.needsUpdate = true;
    boltIntAttr.needsUpdate = true;
    boltGeo.setDrawRange(0, count * 6);
    strikeGlowMesh.position.set(bx, 22, bz);
  };

  const updateLightningVisual = (flashStrength: number) => {
    const visible = flashStrength > 0.04;
    boltMesh.visible = visible;
    strikeGlowMesh.visible = visible;
    if (visible) {
      boltRibbonMat.uniforms.uOpacity.value = Math.min(1.0, flashStrength * 1.15);
      strikeGlowMat.uniforms.uOpacity.value = Math.min(0.72, flashStrength * 0.65);
    }
  };

  // --- 2. Soft Gaussian-Tapered Translucent Rain Streaks ---
  const rainCount = isMobileDevice ? 420 : 680;
  const rainGeo = new THREE.PlaneGeometry(0.028, 1.05);
  disposables.push(rainGeo);

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color('#d6ebff') },
      uOpacity: { value: 0.38 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float horiz = exp(-pow((vUv.x - 0.5) * 3.4, 2.0));
        float vert = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.16, vUv.y);
        float alpha = horiz * vert * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  disposables.push(rainMat);

  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
  rainMesh.frustumCulled = false;
  root.add(rainMesh);

  const rainState = new Float32Array(rainCount * 4);
  for (let i = 0; i < rainCount; i++) {
    rainState[i * 4 + 0] = (rand() - 0.5) * 36;
    rainState[i * 4 + 1] = rand() * 19;
    rainState[i * 4 + 2] = -14 + rand() * 32;
    rainState[i * 4 + 3] = 0.78 + rand() * 0.52;
  }

  // --- 3. GPU Volumetric Snowfall with Depth-Mapped Accumulation, 3D Wind-Drift & Thin-Lens DoF Blur ---
  // Stratified across 3 optical depth bands so foreground flakes bloom into soft bokeh orbs,
  // mid-field flakes resolve into crisp tumbling 6-fold dendritic crystals, and deep-field flakes
  // build realistic depth-mapped volumetric snowfall curtains & low-altitude spindrift accumulation.
  const snowCount = isMobileDevice ? 1150 : 2100;
  const snowPositions = new Float32Array(snowCount * 3); // normalized [0..1] volumetric box seed coords
  const snowSeeds = new Float32Array(snowCount * 4); // (fallSpeedMul, phase, crystalVariant, spinRate)
  const snowLayers = new Float32Array(snowCount); // 0.0 = foreground bokeh, 0.5 = focal crystal, 1.0 = deep veil

  for (let i = 0; i < snowCount; i++) {
    const mod10 = i % 10;
    // ~16% near-camera bokeh layer, ~48% crisp focal-plane crystal layer, ~36% deep volumetric veil
    const layer = mod10 < 2 ? 0.0 : mod10 < 7 ? 0.5 : 1.0;
    snowLayers[i] = layer;

    snowPositions[i * 3 + 0] = rand();
    snowPositions[i * 3 + 1] = rand();
    snowPositions[i * 3 + 2] = rand();

    // Slower buoyant fall on delicate large flakes, varied tumble rates & dendritic morphology
    const fallMul = layer < 0.25 ? 0.78 + rand() * 0.36 : 0.68 + rand() * 0.58;
    const phase = rand() * Math.PI * 2.0;
    const variant = rand(); // blends stellate dendrite / hex plate / clustered soft flake
    const spinRate = (rand() > 0.5 ? 1.0 : -1.0) * (0.45 + rand() * 1.35);

    snowSeeds[i * 4 + 0] = fallMul;
    snowSeeds[i * 4 + 1] = phase;
    snowSeeds[i * 4 + 2] = variant;
    snowSeeds[i * 4 + 3] = spinRate;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeeds, 4));
  snowGeo.setAttribute('aLayer', new THREE.BufferAttribute(snowLayers, 1));
  disposables.push(snowGeo);

  const snowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    uniforms: {
      uTime: { value: 0 },
      uAnchorPos: { value: new THREE.Vector3(0, 2.2, 11.5) },
      uWindDrift: { value: new THREE.Vector2(1.4, -0.8) },
      uWindSpeedNorm: { value: 0.4 },
      uTurbulenceAmp: { value: 0.8 },
      uFallSpeed: { value: 1.85 },
      uFocusDist: { value: 13.8 },
      uAperture: { value: 0.88 },
      uSnowIntensity: { value: 0.92 },
      uAccumulationDepth: { value: 0.9 },
      uSunColor: { value: new THREE.Color('#E5F2FF') },
      uHorizonColor: { value: new THREE.Color('#7A9CB8') },
      uIsNight: { value: 0.0 },
      uLighthousePos: { value: new THREE.Vector3(-12.2, 8.85, -31.5) },
      uBeamIntensity: { value: 0.9 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec4 aSeed;
      attribute float aLayer;

      uniform float uTime;
      uniform vec3 uAnchorPos;
      uniform vec2 uWindDrift;
      uniform float uWindSpeedNorm;
      uniform float uTurbulenceAmp;
      uniform float uFallSpeed;
      uniform float uFocusDist;
      uniform float uAperture;
      uniform float uSnowIntensity;
      uniform float uAccumulationDepth;
      uniform vec3 uSunColor;
      uniform vec3 uHorizonColor;
      uniform float uIsNight;
      uniform vec3 uLighthousePos;
      uniform float uBeamIntensity;
      uniform float uPixelRatio;

      varying float vCoC;
      varying float vSignedCoC;
      varying float vSpin;
      varying float vVariant;
      varying float vAlpha;
      varying float vAccumWeight;
      varying vec3 vColor;

      void main() {
        float fallMul = aSeed.x;
        float phase = aSeed.y;
        float variant = aSeed.z;
        float spinRate = aSeed.w;

        // Depth-stratified volumetric frustum bounds centered around camera look corridor
        // Band 0 (near bokeh): tight corridor right in front of lens; Band 1: focal mid-field; Band 2: deep fjord veil
        vec3 boxSpan = mix(
          vec3(18.0, 14.5, 13.5),
          mix(vec3(36.0, 20.0, 28.0), vec3(62.0, 26.0, 48.0), step(0.75, aLayer)),
          step(0.25, aLayer)
        );
        float zShift = mix(-5.5, mix(-16.5, -34.0, step(0.75, aLayer)), step(0.25, aLayer));
        float yBase = -0.35;

        // Continuous volumetric wind-drift + buoyant gravitational descent wrapped seamlessly in 3D
        float layerWindScale = mix(0.85, 1.28, aLayer);
        vec3 seedWorld = position * boxSpan;

        // Time-advected coordinates before 3D curl eddies
        float fallOffset = uTime * uFallSpeed * fallMul;
        vec2 driftOffset = uWindDrift * uTime * layerWindScale;

        // Wrap around camera anchor so orbiting never leaves the snow volume
        vec3 rel = seedWorld;
        rel.x = mod(seedWorld.x + driftOffset.x - uAnchorPos.x, boxSpan.x) - boxSpan.x * 0.5;
        rel.z = mod(seedWorld.z + driftOffset.y - uAnchorPos.z, boxSpan.z) - boxSpan.z * 0.5;
        rel.y = mod(seedWorld.y - fallOffset, boxSpan.y);

        vec3 worldPos = vec3(uAnchorPos.x + rel.x, yBase + rel.y, uAnchorPos.z + zShift + rel.z);

        // Depth-mapped coastal boundary-layer settling & spindrift shear:
        // Near cold sea-ice & basalt stacks (low y), vertical settling slows slightly while lateral gust swirl rises
        float lowLayer = 1.0 - smoothstep(0.0, 4.2, rel.y);
        float gustWave = sin(uTime * 0.72 + worldPos.z * 0.14 + phase) * 0.5 + 0.5;
        float swirlFreq = 1.05 + fallMul * 0.45;
        vec3 curlDrift = vec3(
          sin(uTime * swirlFreq + phase + worldPos.y * 0.42) * 0.65 + cos(uTime * 0.65 + worldPos.z * 0.25 + phase) * 0.35,
          sin(uTime * 0.92 + phase * 1.7 + worldPos.x * 0.35) * 0.22 * (1.0 - lowLayer * 0.45),
          cos(uTime * (swirlFreq * 0.88) + phase * 1.3 + worldPos.y * 0.38) * 0.55
        ) * uTurbulenceAmp * (1.0 + lowLayer * (0.45 + 0.45 * uWindSpeedNorm) + gustWave * 0.28);

        worldPos += curlDrift;

        // Depth-mapped particle accumulation around skerry/stacks & ocean boundary:
        // Slight vertical lift where gusts loft spindrift over sea-ice & coastal rocks
        float nearSkerry = exp(-length(worldPos.xz - vec2(-12.2, -31.5)) * 0.08);
        float nearStacks = exp(-length(worldPos.xz - vec2(17.8, -36.5)) * 0.07);
        float terrainAccum = clamp(nearSkerry + nearStacks, 0.0, 1.0);
        worldPos.y += terrainAccum * lowLayer * 1.15;

        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        float dist = max(0.85, -mvPos.z);

        // Thin-lens optical Circle-of-Confusion (CoC) Depth-of-Field calculation
        // Matches computeSnowCircleOfConfusion() in src/utils/sky3d.ts
        float signedCoC = (dist - uFocusDist) / dist;
        float asymScale = signedCoC < 0.0 ? 1.45 : 1.05;
        float coc = clamp(abs(signedCoC) * uAperture * asymScale, 0.0, 1.0);
        float nearBlur = signedCoC < 0.0 ? coc : 0.0;
        float farBlur = signedCoC > 0.0 ? coc : 0.0;

        // Physical projected snowflake size + realistic thin-lens bokeh disc expansion when out of focus
        float physicalSize = mix(135.0, mix(88.0, 62.0, step(0.75, aLayer)), step(0.25, aLayer));
        physicalSize *= (0.78 + variant * 0.48);
        float basePx = physicalSize / dist;
        float bokehExpand = (nearBlur * nearBlur * 28.0 + farBlur * 5.5) * mix(1.18, 0.72, aLayer);
        gl_PointSize = clamp((basePx + bokehExpand) * uPixelRatio, 2.2, 48.0 * uPixelRatio);

        // Depth-mapped optical accumulation weighting:
        // Deep-field & boundary-layer flakes accumulate soft volumetric snow-veil density
        float depthNorm = clamp((dist - 2.0) / 48.0, 0.0, 1.0);
        float accumWeight = clamp(
          (depthNorm * 0.72 + lowLayer * 0.38 + terrainAccum * 0.35) * uAccumulationDepth,
          0.0,
          1.0
        );

        // Energy-conserving DoF opacity: large near-lens bokeh discs spread light smoothly (creamy, not solid dots!)
        float nearClipFade = smoothstep(1.05, 2.6, dist);
        float farHorizonFade = smoothstep(56.0, 14.0, dist);
        float topFade = smoothstep(boxSpan.y, boxSpan.y - 2.4, rel.y);
        float bottomSettleFade = smoothstep(-0.35, 0.35, worldPos.y);
        float energyConserve = mix(1.0, 0.44, pow(nearBlur, 0.85)) * mix(1.0, 0.68, farBlur * 0.75);
        float accumBoost = 1.0 + accumWeight * 0.24;

        vAlpha = clamp(
          nearClipFade * farHorizonFade * topFade * bottomSettleFade * energyConserve * accumBoost * uSnowIntensity,
          0.0,
          1.0
        );

        // Physically coupled volumetric illumination:
        // Cool Nordic sky ice crystal tint + warm amber scattering when drifting near the lighthouse lantern!
        vec3 baseIce = mix(vec3(0.84, 0.93, 1.0), vec3(0.98, 0.99, 1.0), 0.55 + 0.35 * variant);
        vec3 skyLit = baseIce * mix(0.95, 0.56, uIsNight) + uSunColor * (0.14 * (1.0 - uIsNight));

        float lampDist = length(worldPos - uLighthousePos);
        float lampScatter = (1.0 / (1.0 + lampDist * lampDist * 0.0085)) * uBeamIntensity;
        skyLit += vec3(1.0, 0.76, 0.40) * lampScatter * 1.15;

        // Aerial-perspective depth blending for far accumulated snow curtains
        vec3 horizonTint = mix(uHorizonColor, vec3(0.72, 0.84, 0.95), 0.42) * mix(1.0, 0.48, uIsNight);
        vColor = mix(skyLit, horizonTint, clamp(depthNorm * 0.42 + farBlur * 0.18, 0.0, 0.56));

        vCoC = coc;
        vSignedCoC = signedCoC;
        vSpin = phase + uTime * spinRate * (0.65 + 0.6 * uWindSpeedNorm);
        vVariant = variant;
        vAccumWeight = accumWeight;

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying float vCoC;
      varying float vSignedCoC;
      varying float vSpin;
      varying float vVariant;
      varying float vAlpha;
      varying float vAccumWeight;
      varying vec3 vColor;

      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float r = length(p);
        if (r > 0.5) discard;

        // Rotate point UV smoothly as snowflake tumbles in 3D wind eddies
        float cs = cos(vSpin);
        float sn = sin(vSpin);
        vec2 rp = mat2(cs, -sn, sn, cs) * p;

        // 1. Crisp 6-fold dendritic ice-crystal geometry (for in-focus mid-field flakes: vCoC ~ 0)
        float ang = atan(rp.y, rp.x);
        float sector = abs(mod(ang + 0.5235988, 1.0471976) - 0.5235988); // 60-deg 6-fold symmetry
        vec2 sym = vec2(cos(sector), sin(sector)) * r;

        // Primary crystalline arm + feathered side-branch barbs + hexagonal core plate
        float armWidth = mix(0.044, 0.026, smoothstep(0.06, 0.42, sym.x));
        float mainArm = smoothstep(armWidth + 0.022, armWidth * 0.35, sym.y) * smoothstep(0.47, 0.24, sym.x);
        // Side dendrite barbs at 60-deg angle along each arm
        float barbProj = abs((sym.x - 0.17) * 0.5 - sym.y * 0.8660254);
        float barbProj2 = abs((sym.x - 0.29) * 0.5 - sym.y * 0.8660254);
        float barbs = (
          smoothstep(0.042, 0.012, barbProj) * smoothstep(0.32, 0.14, r) +
          smoothstep(0.036, 0.010, barbProj2) * smoothstep(0.41, 0.22, r)
        ) * smoothstep(0.09, 0.16, sym.x);
        // Inner hexagonal crystal plate
        float hexDist = max(sym.x, sym.x * 0.5 + sym.y * 0.8660254);
        float hexCore = smoothstep(0.18 + vVariant * 0.06, 0.07, hexDist);

        // Blend stellate dendrite with softer natural clumped snow aggregate per particle variant
        float dendrite = clamp(max(max(mainArm, barbs * 0.9), hexCore), 0.0, 1.0);
        float snowClump = smoothstep(0.42, 0.08, r + 0.06 * sin(ang * 6.0) + 0.04 * cos(ang * 3.0));
        float crispFlake = mix(dendrite, snowClump, vVariant * 0.42);
        float crystalSparkle = exp(-r * r * 42.0) * (1.0 - vCoC * 0.85) * 0.55;

        // 2. Optical thin-lens Depth-of-Field bokeh kernel (for near & far out-of-focus flakes)
        // Near-lens bokeh exhibits a creamy Gaussian disc with subtle optical aperture rim (never a harsh dot!)
        float isNear = step(vSignedCoC, 0.0);
        float bokehDisc = smoothstep(0.50, 0.18, r);
        float apertureRim = exp(-pow((r - 0.34) * 7.5, 2.0)) * 0.24 * isNear;
        float farMistKernel = exp(-r * r * 9.5) * 0.92;
        float dofKernel = mix(farMistKernel, clamp(bokehDisc * 0.78 + apertureRim, 0.0, 1.0), isNear);

        // Continuous optical blend driven by camera-distance Circle of Confusion (vCoC)
        float blurMix = smoothstep(0.06, 0.78, vCoC);
        float shape = mix(crispFlake, dofKernel, blurMix);

        // Subtle luminous edge sheen on depth-accumulated mist flakes
        float alpha = clamp((shape + crystalSparkle * 0.45) * vAlpha, 0.0, 1.0);
        if (alpha < 0.012) discard;

        vec3 col = vColor + vec3(0.12, 0.15, 0.18) * crystalSparkle;
        // Soft creamy translucency on near out-of-focus bokeh orbs
        col = mix(col, col * 1.06, isNear * blurMix * 0.35 + vAccumWeight * 0.12);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  disposables.push(snowMat);

  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.renderOrder = 6;
  root.add(snowPoints);

  const updateSnow = (params: SnowUpdateParams) => {
    snowPoints.visible = params.visible && params.snowIntensity > 0.01;
    if (!snowPoints.visible) return;
    snowMat.uniforms.uTime.value = params.time;
    (snowMat.uniforms.uAnchorPos.value as THREE.Vector3).copy(params.anchorPos);
    (snowMat.uniforms.uWindDrift.value as THREE.Vector2).set(params.windDriftX, params.windDriftZ);
    snowMat.uniforms.uWindSpeedNorm.value = params.windSpeedNorm;
    snowMat.uniforms.uTurbulenceAmp.value = params.turbulenceAmp;
    snowMat.uniforms.uFallSpeed.value = params.fallSpeed;
    snowMat.uniforms.uFocusDist.value = params.focusDistance;
    snowMat.uniforms.uAperture.value = params.dofAperture;
    snowMat.uniforms.uSnowIntensity.value = params.snowIntensity;
    snowMat.uniforms.uAccumulationDepth.value = params.accumulationDepth;
    (snowMat.uniforms.uSunColor.value as THREE.Color).copy(params.sunColor);
    (snowMat.uniforms.uHorizonColor.value as THREE.Color).copy(params.horizonColor);
    snowMat.uniforms.uIsNight.value = params.isNight;
    (snowMat.uniforms.uLighthousePos.value as THREE.Vector3).copy(params.lighthousePos);
    snowMat.uniforms.uBeamIntensity.value = params.beamIntensity;
    snowMat.uniforms.uPixelRatio.value = params.pixelRatio;
  };

  return {
    root,
    rainMesh,
    rainMat,
    rainState,
    rainCount,
    snowPoints,
    snowMat,
    snowCount,
    updateSnow,
    triggerLightningBolt,
    updateLightningVisual,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

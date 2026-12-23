import * as THREE from 'three';

export interface VolumetricAtmosphereHandles {
  uniforms: Record<string, THREE.IUniform>;
  compositeMesh: THREE.Mesh;
  bufferScale: number;
  render: (renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) => void;
  resize: (width: number, height: number, scale: number) => void;
  dispose: () => void;
}

/**
 * Shared physical analytical Rayleigh + Ozone Chappuis + Henyey-Greenstein Mie Scattering
 * and photographic Aurora Borealis evaluator used coherently by the Reduced-Res Volumetric
 * Atmosphere Buffer AND the Reflecting Coastal Ocean Shader.
 */
export const GLSL_ATMOSPHERIC_SCATTERING_CHUNK = `
vec3 evalAtmosphericSky(
  vec3 dir,
  vec3 sunDir,
  vec3 zenithCol,
  vec3 midCol,
  vec3 horizonCol,
  vec3 sunCol,
  float isNight,
  float sunVis,
  float turbidity,
  float mieG
) {
  float h = clamp(dir.y, 0.0, 1.0);
  // Kasten-Young optical airmass approximation along view ray
  float invAir = h + 0.115 * sqrt(h + 0.036) + 0.032;
  float opticalDepth = min(1.0 / invAir, 10.5);

  // Wavelength-dependent Rayleigh + Ozone Chappuis transmittance (eliminates muddy orange-blue mid-band)
  vec3 betaR = vec3(0.15, 0.37, 0.94);
  vec3 betaO = vec3(0.06, 0.09, 0.01);
  vec3 rayleighTrans = exp(-(betaR + betaO * 0.35) * opticalDepth * (0.18 + 0.03 * turbidity));

  // Smooth chromatic vertical arch calibrated to weather palette + live solar elevation
  float sunEl = clamp(sunDir.y, -0.3, 1.0);
  float lowSunWarmth = smoothstep(0.42, 0.02, sunEl) * (1.0 - isNight);
  float tMid = smoothstep(0.0, 0.26, h);
  float tZen = smoothstep(0.11, 0.78, h);
  vec3 archCol = mix(horizonCol, midCol, pow(tMid, 0.86));
  vec3 sky = mix(archCol, zenithCol, tZen);

  // Physical Rayleigh directional brilliance modulated by turbidity and daytime sun
  float cosTheta = dot(dir, sunDir);
  float rayleighPhase = 0.75 * (1.0 + cosTheta * cosTheta);
  float dayAmt = (1.0 - isNight) * (0.28 + 0.72 * sunVis);
  float clearAir = clamp(1.25 - turbidity * 0.14, 0.30, 1.0);
  vec3 rayleighScatter = (1.0 - rayleighTrans) * vec3(0.22, 0.54, 1.05) * rayleighPhase * clearAir;
  sky = mix(sky, sky * 0.84 + rayleighScatter * 0.44, 0.38 * dayAmt * smoothstep(0.02, 0.54, h));

  // Directional solar extinction limb near horizon (high-chroma warm scatter only near solar azimuth)
  vec2 hDir = normalize(vec2(dir.x, dir.z) + vec2(0.0001));
  vec2 sDir = normalize(vec2(sunDir.x, sunDir.z) + vec2(0.0001));
  float sunAz = max(dot(hDir, sDir), 0.0);
  float antiAz = max(dot(hDir, -sDir), 0.0);

  float horizonExp = exp(-h * mix(8.2, 5.4, clamp((turbidity - 1.5) * 0.22, 0.0, 1.0)));
  float warmSpread = horizonExp * (0.08 + (0.34 + 0.16 * lowSunWarmth) * pow(sunAz, 2.2) * (1.0 - isNight * 0.80));
  sky += mix(horizonCol, sunCol, 0.46) * warmSpread * (0.25 + 0.75 * sunVis);

  // Subtle natural Belt of Venus twilight rose band opposite a low sun
  float venusBand = exp(-pow((h - 0.075) * 10.5, 2.0)) * pow(antiAz, 2.2) * lowSunWarmth * 0.09;
  sky += vec3(0.76, 0.46, 0.64) * venusBand * sunVis;

  // Dynamic Henyey-Greenstein Mie aerosol aureole driven by uTurbidity and uMieG
  float g = clamp(mieG, 0.45, 0.88);
  float denom = max(0.008, 1.0 + g * g - 2.0 * g * cosTheta);
  float miePhase = (1.0 - g * g) / (denom * sqrt(denom)) * 0.020;
  float mieStrength = (0.45 + turbidity * 0.14) * mix(0.72, 0.18, isNight);
  float sunDot = max(cosTheta, 0.0);
  float mieTight = pow(sunDot, 72.0) * mix(0.24, 0.09, isNight);
  sky += sunCol * (miePhase * mieStrength + mieTight) * sunVis;

  // Faint natural oxygen night airglow near horizon
  float airglow = exp(-pow((h - 0.06) * 15.0, 2.0)) * isNight * 0.045;
  sky += vec3(0.12, 0.32, 0.42) * airglow;

  return sky;
}

// Photographic Icelandic Aurora Borealis ionization curtains
vec3 evalAuroraCurtains(vec3 dir, float time, float auroraStrength) {
  if (auroraStrength < 0.01 || dir.y < 0.03) return vec3(0.0);

  vec2 p = dir.xz / (dir.y + 0.24);
  float northMask = smoothstep(-0.28, 0.52, -dir.z + 0.32);
  float altMask = smoothstep(0.04, 0.18, dir.y) * smoothstep(0.82, 0.24, dir.y);

  vec3 accum = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float speed = 0.16 + fi * 0.07;
    float wave =
      sin(p.x * (0.95 + fi * 0.42) + time * speed + fi * 2.3) * 0.50 +
      sin(p.x * (2.35 + fi * 0.65) - time * (speed * 1.3) + p.y * 0.68) * 0.22;

    float center = -1.35 - fi * 0.62 + wave;
    float dist = abs(p.y - center);
    float band = exp(-dist * (3.1 + fi * 0.85));

    float rayPhase = p.x * (11.5 + fi * 4.5) + wave * 6.0 + time * (0.45 - fi * 0.10);
    float rays = 0.38 + 0.62 * pow(0.5 + 0.5 * sin(rayPhase) * cos(rayPhase * 0.61 - time * 0.32), 1.6);

    float hGrad = clamp((dir.y - 0.07 - fi * 0.03) * 2.8, 0.0, 1.0);
    vec3 colOxygenLow = vec3(0.12, 0.86, 0.54);
    vec3 colTealMid = vec3(0.14, 0.66, 0.84);
    vec3 colNitrogenHigh = vec3(0.52, 0.28, 0.78);
    vec3 curtainCol = mix(colOxygenLow, colTealMid, smoothstep(0.14, 0.55, hGrad));
    curtainCol = mix(curtainCol, colNitrogenHigh, smoothstep(0.48, 0.94, hGrad));

    accum += curtainCol * (1.0 - fi * 0.24) * band * rays;
  }

  return accum * northMask * altMask * auroraStrength * 0.68;
}
`;

/**
 * Custom GLSL Reduced-Resolution Volumetric Atmospheric Scattering Engine:
 * - Pass 1 (Offscreen WebGLRenderTarget at 0.55x mobile / 0.75x desktop):
 *   Ray-marches dynamic Rayleigh/Ozone/Mie scattering, 22-deg winter ice-crystal parhelia (sun dogs),
 *   42-deg primary+secondary rainbows, Perlin-Worley volumetric clouds, crepuscular god-rays,
 *   rain-shaft virga curtains, Milky Way dust lanes, and Aurora Borealis into a lightweight HDR-packed
 *   RGBA8 buffer (~70% lower volumetric fragment cost on mobile GPUs!).
 * - Pass 2 (Native-Resolution Background Composite Quad):
 *   Hardware-bilinearly upsamples and unpacks the reduced-res atmospheric buffer behind the 3D world,
 *   then overlays razor-sharp native-resolution 3D spherical pinpoint stars so stars never blur on mobile.
 */
export function createVolumetricAtmospherePass(
  cloudAtlasTex256: THREE.DataTexture,
  initialWidth: number,
  initialHeight: number,
  initialScale: number
): VolumetricAtmosphereHandles {
  const disposables: Array<{ dispose: () => void }> = [];

  let bufferScale = initialScale;
  const rtW = Math.max(160, Math.round(initialWidth * bufferScale));
  const rtH = Math.max(120, Math.round(initialHeight * bufferScale));

  const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });
  renderTarget.texture.colorSpace = THREE.NoColorSpace;
  renderTarget.texture.generateMipmaps = false;
  disposables.push(renderTarget);

  const offscreenScene = new THREE.Scene();
  const offscreenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  disposables.push(quadGeo);

  const sharedUniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uCloudAtlas: { value: cloudAtlasTex256 },
    uQualityTier: { value: 1.0 }, // 0.0 mobile (10 steps), 1.0 desktop (16 steps)
    uCamRight: { value: new THREE.Vector3(1, 0, 0) },
    uCamUp: { value: new THREE.Vector3(0, 1, 0) },
    uCamForward: { value: new THREE.Vector3(0, 0, -1) },
    uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(45) * 0.5) },
    uAspect: { value: initialWidth / Math.max(1, initialHeight) },
    uZenithColor: { value: new THREE.Color('#0A357A') },
    uMidColor: { value: new THREE.Color('#3C7CC4') },
    uHorizonColor: { value: new THREE.Color('#F6BA82') },
    uSunColor: { value: new THREE.Color('#FFF3D4') },
    uCloudColor: { value: new THREE.Color('#FFF7EC') },
    uCloudShadowColor: { value: new THREE.Color('#4A5E82') },
    uSunDir: { value: new THREE.Vector3(-0.18, 0.22, -0.96).normalize() },
    uWindOffset: { value: new THREE.Vector2(0, 0) },
    uCloudCover: { value: 0.42 },
    uIsNight: { value: 0.0 },
    uAuroraIntensity: { value: 0.0 },
    uCosmosDepth: { value: 0.0 },
    uRainbowIntensity: { value: 0.0 },
    uStorminess: { value: 0.0 },
    uRainVirga: { value: 0.0 },
    uSnowHalo: { value: 0.0 },
    uSnowIntensity: { value: 0.0 },
    uWindDir: { value: new THREE.Vector2(0.7, -0.7) },
    uSunVisibility: { value: 1.0 },
    uTurbidity: { value: 2.4 },
    uMieG: { value: 0.78 },
    uFlash: { value: 0.0 },
  };

  // --- Pass 1: Reduced-Resolution Volumetric Atmospheric Scattering & Cloud Shader ---
  const atmosphereMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: sharedUniforms,
    vertexShader: `
      varying vec2 vNdc;
      void main() {
        vNdc = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uCloudAtlas;
      uniform float uQualityTier;
      uniform vec3 uCamRight;
      uniform vec3 uCamUp;
      uniform vec3 uCamForward;
      uniform float uTanHalfFov;
      uniform float uAspect;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uCloudColor;
      uniform vec3 uCloudShadowColor;
      uniform vec3 uSunDir;
      uniform vec2 uWindOffset;
      uniform float uCloudCover;
      uniform float uIsNight;
      uniform float uAuroraIntensity;
      uniform float uCosmosDepth;
      uniform float uRainbowIntensity;
      uniform float uStorminess;
      uniform float uRainVirga;
      uniform float uSnowHalo;
      uniform float uSnowIntensity;
      uniform vec2 uWindDir;
      uniform float uSunVisibility;
      uniform float uTurbidity;
      uniform float uMieG;
      uniform float uFlash;

      varying vec2 vNdc;

      ${GLSL_ATMOSPHERIC_SCATTERING_CHUNK}

      float ign(vec2 px) {
        return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
      }

      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        float d = max(0.004, 1.0 + g2 - 2.0 * g * cosTheta);
        return (1.0 - g2) / (12.56637 * d * sqrt(d));
      }

      // Smooth 2-tap Perlin-Worley cumulus density field from the full seamless 256x256 atlas
      float sampleCloudDensity(vec3 pos, float cover, float storminess, bool withDetail) {
        float r2 = dot(pos.xz, pos.xz);
        float baseAlt = mix(2.2, 1.55, storminess);
        float topThick = mix(3.4, 4.9, storminess);
        float h = (pos.y - r2 * 0.00055 - baseAlt) / topThick;
        if (h <= 0.0 || h >= 1.0) return 0.0;

        float anvilSpread = mix(0.24, 0.14, storminess);
        float heightProfile = smoothstep(0.0, 0.15, h) * smoothstep(1.0, anvilSpread, h);

        vec2 windDrift = uWindOffset * 0.032;
        vec2 macroUv = pos.xz * 0.023 + windDrift + vec2(h * 0.055, -h * 0.038);
        vec4 macroTex = texture2D(uCloudAtlas, macroUv);

        float hBlend = smoothstep(0.05, 0.95, h);
        float baseShape = mix(macroTex.r, macroTex.g, hBlend * 0.65);

        float macroGroup = texture2D(uCloudAtlas, pos.xz * 0.0095 + windDrift * 0.45 + vec2(0.27, 0.61)).a;
        float n = baseShape * (0.58 + 0.62 * macroGroup);

        if (withDetail && n > 0.20) {
          vec2 detailUv = pos.xz * 0.068 + windDrift * 1.45 + vec2(h * 0.19, -uTime * 0.003);
          float detail = texture2D(uCloudAtlas, detailUv).b;
          float erodeAmt = mix(0.32, 0.16, storminess) * (1.0 - heightProfile * 0.45);
          n -= (1.0 - detail) * erodeAmt;
        }

        float c = clamp(cover, 0.04, 1.0);
        float threshold = mix(0.68, 0.22, pow(c, 0.85));
        return smoothstep(threshold, threshold + 0.20, n * heightProfile * 1.38);
      }

      vec3 rainbowSpectrum(float t) {
        vec3 c = clamp(abs(mod(t * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
        return c * c * (3.0 - 2.0 * c);
      }

      void main() {
        // Reconstruct world-space view ray from screen-space NDC + active camera basis
        vec3 dir = normalize(
          uCamForward +
          uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
          uCamUp * (vNdc.y * uTanHalfFov)
        );
        vec3 lightDir = normalize(uSunDir);

        // 1. Dynamic Rayleigh + Ozone + Weather-Coupled Mie Scattering
        vec3 sky = evalAtmosphericSky(
          dir,
          lightDir,
          uZenithColor,
          uMidColor,
          uHorizonColor,
          uSunColor,
          uIsNight,
          uSunVisibility,
          uTurbidity,
          uMieG
        );

        float sunDot = max(dot(dir, lightDir), 0.0);

        // 2. Solar Disc, 22-deg Winter Ice-Crystal Halo & Parhelia (Sun Dogs), and 42-deg Double Rainbow
        if (uIsNight < 0.85) {
          float dayWeight = 1.0 - smoothstep(0.22, 0.85, uIsNight);
          float sunCore = smoothstep(0.99935, 0.99982, sunDot) * mix(2.1, 1.25, uSnowHalo);
          float sunCorona = pow(sunDot, 140.0) * 0.42 + pow(sunDot, 28.0) * 0.14;
          sky += uSunColor * (sunCore + sunCorona) * uSunVisibility * dayWeight;

          // 22-deg Ice-Crystal Halo + Parhelia (Sun Dogs) + Upper Tangent Arc in Nordic Snowfall!
          if (uSnowHalo > 0.05 && dir.y > 0.01) {
            float haloRing = exp(-pow((sunDot - 0.927) * 52.0, 2.0));
            // Subtle prismatic inner-red -> outer-cyan ice refraction on the 22-deg ring
            vec3 icePrism = mix(vec3(1.0, 0.86, 0.72), vec3(0.74, 0.92, 1.0), smoothstep(0.915, 0.942, sunDot));
            // Parhelia (bright sun dogs flanking left & right of sun at same elevation!)
            float parhelicElev = exp(-pow((dir.y - lightDir.y) * 14.0, 2.0));
            float sunDogs = exp(-pow((sunDot - 0.922) * 34.0, 2.0)) * parhelicElev * 1.45;
            // Subtle vertical solar pillar caused by flat drifting hexagonal ice plates
            float azDiff = abs(dot(normalize(vec2(dir.x, dir.z) + vec2(0.0001)), normalize(vec2(-lightDir.z, lightDir.x) + vec2(0.0001))));
            float sunPillar = exp(-azDiff * 42.0) * exp(-abs(dir.y - lightDir.y) * 5.2) * 0.34;
            sky += icePrism * (haloRing * 0.34 + sunDogs * 0.48 + sunPillar) * uSnowHalo * dayWeight;
          }

          // Physical 42-deg primary + 51-deg secondary rainbow during sunlit coastal rain
          if (uRainbowIntensity > 0.01 && dir.y > 0.01) {
            float antiDot = dot(dir, -lightDir);
            float bowBand = (antiDot - 0.728) / 0.036;
            if (bowBand > 0.0 && bowBand < 1.0) {
              float bowMask = sin(bowBand * 3.14159265) * smoothstep(0.01, 0.12, dir.y);
              sky += rainbowSpectrum(1.0 - bowBand) * bowMask * uRainbowIntensity * 0.46 * dayWeight;
            }
            float secBand = (antiDot - 0.618) / 0.032;
            if (secBand > 0.0 && secBand < 1.0) {
              float secMask = sin(secBand * 3.14159265) * smoothstep(0.02, 0.15, dir.y);
              sky += rainbowSpectrum(secBand) * secMask * uRainbowIntensity * 0.16 * dayWeight;
            }
          }
        }

        // 3. Natural Milky Way Dust Plane & Aurora Borealis (stars stay native-res in Pass 2!)
        if (uIsNight > 0.04 && dir.y > -0.02) {
          float nightMask = smoothstep(0.04, 0.70, uIsNight);
          float skyClear = (1.0 - uCloudCover * 0.88) * smoothstep(-0.01, 0.12, dir.y) * nightMask;

          vec3 galAxis = normalize(vec3(0.18, 0.38, -0.91));
          vec3 galRight = normalize(cross(vec3(0.26, 0.96, 0.0), galAxis));
          vec3 galUp = cross(galAxis, galRight);
          float gLat = dot(dir, galUp);
          float gLon = atan(dot(dir, galRight), dot(dir, galAxis));
          float bandEnvelope = exp(-abs(gLat) * 4.4);

          if (bandEnvelope > 0.02 && skyClear > 0.01) {
            vec2 mwUv = vec2(gLon * 0.34, gLat * 0.75);
            vec4 mwA = texture2D(uCloudAtlas, mwUv * 1.15 + vec2(0.18, 0.31));
            vec4 mwB = texture2D(uCloudAtlas, mwUv * 2.45 - vec2(mwA.a * 0.14, mwA.r * 0.10));
            float dustRift = smoothstep(0.38, 0.72, mwB.a) * exp(-abs(gLat) * 11.5);
            float coreGlow = exp(-pow(gLon - 0.06, 2.0) * 1.6) * exp(-abs(gLat) * 5.4);
            float cosmosScale = 0.55 + uCosmosDepth * 0.85;

            vec3 mwCol = mix(vec3(0.26, 0.34, 0.52), vec3(0.76, 0.66, 0.54), coreGlow * 0.72);
            float mwDens = bandEnvelope * smoothstep(0.26, 0.82, mwA.a * 0.62 + mwB.r * 0.38) * (1.0 - dustRift * 0.76);
            sky += mwCol * mwDens * (0.40 + coreGlow * 0.48) * skyClear * cosmosScale;

            float nebMask = bandEnvelope * smoothstep(0.64, 0.90, mwB.b) * uCosmosDepth;
            sky += vec3(0.62, 0.28, 0.42) * nebMask * 0.18 * skyClear;
          }

          if (uAuroraIntensity > 0.01) {
            // Subtle diffuse upper-atmosphere auroral skyglow behind the hero 3D vertex-distorted ribbons
            sky += evalAuroraCurtains(dir, uTime, uAuroraIntensity * (1.0 - uCloudCover * 0.72)) * nightMask * 0.28;
          }
        }

        // 4. High Cirrus + Volumetric Perlin-Worley Clouds + Crepuscular Shafts + Rain Virga Curtains
        float cloudAlphaOut = 0.0;
        if (dir.y > 0.005) {
          float smoothDy = sqrt(dir.y * dir.y + 0.0196);
          vec2 cirrusUv = dir.xz / (smoothDy + 0.14) * 0.068 + uWindOffset * 0.025;
          float cCurl = texture2D(uCloudAtlas, cirrusUv * 1.2).a;
          float cirrusN = texture2D(uCloudAtlas, cirrusUv * vec2(2.4, 1.05) + vec2(cCurl * 0.16, -cCurl * 0.11)).a;
          float cirrusMask = smoothstep(0.58, 0.88, cirrusN) * smoothstep(0.02, 0.24, dir.y) * (0.12 + 0.22 * uCloudCover) * (1.0 - uIsNight * 0.65);
          vec3 cirrusCol = mix(uCloudColor, uSunColor, 0.40 * (1.0 - uIsNight * 0.65));
          sky = mix(sky, cirrusCol, cirrusMask * 0.28);

          if (uCloudCover > 0.08) {
            float yMin = mix(2.2, 1.55, uStorminess);
            float yMax = yMin + mix(3.4, 4.9, uStorminess);
            float tStart = yMin / smoothDy;
            float tEnd = min(yMax / smoothDy, tStart + 20.0);

            // Reduced-resolution buffer + adaptive step budget (10 mobile / 16 desktop)
            int maxSteps = uQualityTier > 0.5 ? 16 : 10;
            float dt = (tEnd - tStart) / float(maxSteps);
            float jitter = (ign(gl_FragCoord.xy) - 0.5) * 0.34;
            float t = tStart + dt * (0.5 + jitter);

            float cosTheta = dot(dir, lightDir);
            float phase = mix(hgPhase(cosTheta, 0.66), hgPhase(cosTheta, -0.25), 0.38) * 3.0;
            float silverBoost = clamp(phase, 0.48, 1.50);

            float stormCellPocket = exp(-length(dir.xz - vec2(-0.18, -0.94)) * 2.5) * smoothstep(0.02, 0.45, dir.y);

            vec4 accum = vec4(0.0);
            vec3 horizonMist = evalAtmosphericSky(
              normalize(vec3(dir.x, 0.025, dir.z)),
              lightDir,
              uZenithColor,
              uMidColor,
              uHorizonColor,
              uSunColor,
              uIsNight,
              uSunVisibility,
              uTurbidity,
              uMieG
            );

            for (int i = 0; i < 16; i++) {
              if (i >= maxSteps || accum.a > 0.94) break;
              vec3 p = dir * t;
              float dens = sampleCloudDensity(p, uCloudCover, uStorminess, true);

              if (dens > 0.01) {
                float sunDens = sampleCloudDensity(p + lightDir * 1.45, uCloudCover, uStorminess, false) * 2.1;
                float beer = exp(-sunDens * 2.35);
                float powder = mix(0.50, 1.0, 1.0 - exp(-dens * 4.2));
                float directLit = clamp(beer * powder * silverBoost, 0.0, 1.15);

                float hFrac = clamp((p.y - dot(p.xz, p.xz) * 0.00055 - yMin) / (yMax - yMin), 0.0, 1.0);
                vec3 darkBase = mix(uCloudShadowColor, uCloudShadowColor * 0.44, uStorminess);
                vec3 ambientCloud = mix(darkBase, uCloudColor, 0.12 + 0.88 * smoothstep(0.08, 0.88, hFrac));
                ambientCloud += uHorizonColor * (1.0 - hFrac) * 0.20 * (1.0 - uIsNight) * (1.0 - uStorminess * 0.85) * (1.0 - uSnowHalo * 0.45);

                vec3 sunLit = mix(uCloudColor, uSunColor, 0.52) * (0.42 + 0.76 * directLit) * (1.0 - uIsNight * 0.56) * (1.0 - uStorminess * 0.58);
                vec3 cCol = mix(ambientCloud, sunLit, clamp(directLit * 0.80, 0.0, 1.0));

                if (uAuroraIntensity > 0.1) {
                  cCol += vec3(0.12, 0.56, 0.46) * uAuroraIntensity * 0.16 * (1.0 - hFrac);
                }

                if (uFlash > 0.01) {
                  float coreVein = smoothstep(0.12, 0.55, dens);
                  float cellGlow = 0.08 + stormCellPocket * (0.76 + coreVein * 1.18);
                  cCol += vec3(0.68, 0.80, 1.0) * uFlash * cellGlow;
                }

                float distFade = 1.0 - exp(-t * 0.018);
                cCol = mix(cCol, horizonMist, clamp(distFade * 0.72, 0.0, 0.86));

                float stepAlpha = clamp(dens * (uQualityTier > 0.5 ? 0.46 : 0.62), 0.0, 1.0);
                accum.rgb += (1.0 - accum.a) * cCol * stepAlpha;
                accum.a += (1.0 - accum.a) * stepAlpha;
              }
              t += dt;
            }

            float horizonSoft = smoothstep(0.012, 0.16, dir.y);
            cloudAlphaOut = accum.a * horizonSoft;
            sky = sky * (1.0 - cloudAlphaOut) + accum.rgb * horizonSoft;

            // Volumetric crepuscular light shafts piercing through cloud gaps near the sun
            if (uIsNight < 0.5 && sunDot > 0.50 && uSunVisibility > 0.15) {
              float gapTransmittance = 1.0 - cloudAlphaOut * 0.74;
              vec3 rayMidDir = normalize(mix(dir, lightDir, 0.48));
              float rayDy = sqrt(rayMidDir.y * rayMidDir.y + 0.0196);
              float rayCloud = sampleCloudDensity(rayMidDir * (yMin / rayDy + 2.2), uCloudCover, uStorminess, false);
              float shaftMask = (1.0 - rayCloud * 0.90) * gapTransmittance;
              float shaft = pow(sunDot, 9.0) * shaftMask * (0.12 + 0.24 * uCloudCover) * smoothstep(0.01, 0.18, dir.y);
              sky += uSunColor * shaft * uSunVisibility * (1.0 - uIsNight * 2.0);
            }
          }

          // Distant vertical rain-shaft / snow-squall virga curtains hanging below clouds toward sea
          if (uRainVirga > 0.05 || uSnowHalo > 0.05) {
            float virgaStrength = max(uRainVirga * 0.68, uSnowHalo * 0.42);
            float az = atan(dir.x, -dir.z);
            float vNoise1 = texture2D(uCloudAtlas, vec2(az * 1.15 + uWindOffset.x * 0.06, dir.y * 0.35 + uTime * 0.02)).a;
            float vNoise2 = texture2D(uCloudAtlas, vec2(az * 2.85 + uWindOffset.x * 0.10, dir.y * 0.18 + uTime * 0.035)).r;
            float curtain = smoothstep(0.42, 0.84, vNoise1 * 0.55 + vNoise2 * 0.45);
            float altEnv = smoothstep(0.0, 0.06, dir.y) * smoothstep(0.32, 0.08, dir.y);
            vec3 virgaCol = mix(uCloudShadowColor * 0.85, uHorizonColor * 0.92, uSnowHalo * 0.65);
            sky = mix(sky, virgaCol, curtain * altEnv * virgaStrength * 0.58);
          }

          // Multi-depth volumetric snowfall accumulation & wind-drifted spindrift sheets in the atmosphere buffer
          // Integrates 3 depth strata so distant snowfall builds soft volumetric depth haze behind 3D DoF snow particles
          if (uSnowIntensity > 0.02) {
            float az = atan(dir.x, -dir.z);
            float windAz = uWindDir.x * 0.34 - uWindDir.y * 0.12;
            float snowVeilAccum = 0.0;
            for (int s = 0; s < 3; s++) {
              float fs = float(s);
              float depthFreq = 1.65 + fs * 1.35;
              float fallRate = 0.055 + fs * 0.022;
              float sway = sin(uTime * (0.42 + fs * 0.18) + dir.y * 6.5 + fs * 2.1) * 0.045;
              vec2 sUv = vec2(
                az * depthFreq - uTime * windAz * (0.18 + fs * 0.08) + sway,
                dir.y * (1.85 + fs * 0.95) + uTime * fallRate
              );
              vec4 sTex = texture2D(uCloudAtlas, sUv);
              // Soft billowy snow-squall drift wisps (distinct from sharp vertical rain virga)
              float sheet = smoothstep(0.46, 0.88, sTex.a * 0.62 + sTex.b * 0.38);
              float layerWeight = (0.48 - fs * 0.10);
              snowVeilAccum += sheet * layerWeight;
            }
            // Depth-mapped vertical accumulation envelope: denser cold spindrift near marine horizon
            float lowerAccum = smoothstep(0.46, 0.02, dir.y) * smoothstep(-0.02, 0.04, dir.y);
            float veilOpacity = clamp(snowVeilAccum * (0.34 + 0.58 * lowerAccum) * uSnowIntensity, 0.0, 0.42);
            vec3 snowMistCol = mix(uHorizonColor * 0.95, vec3(0.76, 0.87, 0.97), 0.42) * mix(1.0, 0.45, uIsNight);
            sky = mix(sky, snowMistCol, veilOpacity);
          }
        }

        // Localized horizon lightning scatter
        float horizonBoltGlow = exp(-length(dir.xz - vec2(-0.18, -0.94)) * 2.2) * exp(-max(dir.y, 0.0) * 4.0);
        sky += vec3(0.48, 0.60, 0.96) * uFlash * (0.05 + horizonBoltGlow * 0.34);

        // Soft Reinhard HDR packing into RGBA8 (universally supported on every mobile WebGL GPU!)
        // Alpha channel carries cloud occlusion so Pass 2 cleanly masks native-res stars behind clouds.
        vec3 packed = sky / (vec3(1.0) + max(sky, vec3(0.0)));
        gl_FragColor = vec4(packed, clamp(cloudAlphaOut, 0.0, 1.0));
      }
    `,
  });
  disposables.push(atmosphereMat);

  const offscreenQuad = new THREE.Mesh(quadGeo, atmosphereMat);
  offscreenQuad.frustumCulled = false;
  offscreenScene.add(offscreenQuad);

  // --- Pass 2: Full-Resolution Background Composite + Crisp Native-Res 3D Pinpoint Starfield ---
  const compositeMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uSkyBuffer: { value: renderTarget.texture },
      uTime: sharedUniforms.uTime,
      uCamRight: sharedUniforms.uCamRight,
      uCamUp: sharedUniforms.uCamUp,
      uCamForward: sharedUniforms.uCamForward,
      uTanHalfFov: sharedUniforms.uTanHalfFov,
      uAspect: sharedUniforms.uAspect,
      uIsNight: sharedUniforms.uIsNight,
      uCloudCover: sharedUniforms.uCloudCover,
      uCosmosDepth: sharedUniforms.uCosmosDepth,
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vNdc;
      void main() {
        vUv = uv;
        vNdc = position.xy;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uSkyBuffer;
      uniform float uTime;
      uniform vec3 uCamRight;
      uniform vec3 uCamUp;
      uniform vec3 uCamForward;
      uniform float uTanHalfFov;
      uniform float uAspect;
      uniform float uIsNight;
      uniform float uCloudCover;
      uniform float uCosmosDepth;

      varying vec2 vUv;
      varying vec2 vNdc;

      vec3 hash33(vec3 p) {
        p = fract(p * vec3(443.8975, 397.2973, 491.1871));
        p += dot(p, p.yxz + 19.19);
        return fract((p.xxy + p.yxx) * p.zyx);
      }

      vec3 blackbodyTint(float temp) {
        vec3 coolStar = vec3(1.0, 0.78, 0.56);
        vec3 solarStar = vec3(1.0, 0.97, 0.92);
        vec3 hotStar = vec3(0.74, 0.87, 1.0);
        return temp < 0.5
          ? mix(coolStar, solarStar, temp * 2.0)
          : mix(solarStar, hotStar, (temp - 0.5) * 2.0);
      }

      vec3 evalSphericalStarLayer(vec3 dir, float scale, float cutoff, float time, float airmassTwinkle) {
        vec3 p = dir * scale;
        vec3 cell = floor(p);
        vec3 f = fract(p) - 0.5;
        vec3 rnd = hash33(cell);
        if (rnd.x < cutoff) return vec3(0.0);

        vec3 offset = (rnd - 0.5) * 0.64;
        float d = length(f - offset);
        float core = exp(-d * d * 155.0);
        float halo = exp(-d * 16.0) * 0.16;
        float mag = smoothstep(cutoff, 1.0, rnd.x);
        float twinkleAmp = mix(0.10, 0.36, airmassTwinkle);
        float twinkle = (1.0 - twinkleAmp) + twinkleAmp * sin(time * (1.8 + rnd.y * 5.2) + rnd.z * 85.0);
        return blackbodyTint(rnd.y) * (core * 1.55 + halo) * (0.38 + 1.45 * mag) * twinkle;
      }

      void main() {
        vec4 buf = texture2D(uSkyBuffer, vUv);
        // Unpack HDR radiance cleanly from RGBA8 buffer
        vec3 packed = clamp(buf.rgb, vec3(0.0), vec3(0.985));
        vec3 sky = packed / (vec3(1.0) - packed);
        float cloudOcc = buf.a;

        // Render razor-sharp 3D spherical pinpoint stars at NATIVE resolution on top of upscaled atmosphere!
        if (uIsNight > 0.04) {
          vec3 dir = normalize(
            uCamForward +
            uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
            uCamUp * (vNdc.y * uTanHalfFov)
          );
          if (dir.y > -0.01) {
            float nightMask = smoothstep(0.04, 0.70, uIsNight);
            float skyClear = (1.0 - cloudOcc * 0.94) * (1.0 - uCloudCover * 0.45) * smoothstep(-0.01, 0.12, dir.y) * nightMask;
            if (skyClear > 0.01) {
              float airmassTwinkle = 1.0 - smoothstep(0.02, 0.42, dir.y);
              vec3 galAxis = normalize(vec3(0.18, 0.38, -0.91));
              vec3 galRight = normalize(cross(vec3(0.26, 0.96, 0.0), galAxis));
              vec3 galUp = cross(galAxis, galRight);
              float bandEnvelope = exp(-abs(dot(dir, galUp)) * 4.4);
              float galacticStarBoost = 1.0 + bandEnvelope * 1.15;

              vec3 stars =
                evalSphericalStarLayer(dir, 56.0, 0.946, uTime, airmassTwinkle) * 1.55 +
                evalSphericalStarLayer(dir + vec3(0.17, 0.29, -0.11), 116.0, 0.938, uTime, airmassTwinkle) * 1.05 +
                evalSphericalStarLayer(dir + vec3(-0.23, 0.11, 0.31), 196.0, 0.928, uTime, airmassTwinkle) * 0.68;
              sky += stars * galacticStarBoost * skyClear * (0.90 + uCosmosDepth * 0.35);
            }
          }
        }

        // Preserve deep photographic cobalt & molten-gold chroma under ACESFilmic + sRGB output
        sky = pow(max(sky, vec3(0.0)), vec3(1.18)) * 0.88;

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  disposables.push(compositeMat);

  const compositeMesh = new THREE.Mesh(quadGeo, compositeMat);
  compositeMesh.frustumCulled = false;
  compositeMesh.renderOrder = -100;

  // Scratch vectors for camera basis sync (zero GC per frame)
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _fwd = new THREE.Vector3();

  const render = (renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) => {
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(_right, _up, _fwd);
    _fwd.negate(); // Three.js camera looks down -Z

    (sharedUniforms.uCamRight.value as THREE.Vector3).copy(_right);
    (sharedUniforms.uCamUp.value as THREE.Vector3).copy(_up);
    (sharedUniforms.uCamForward.value as THREE.Vector3).copy(_fwd);
    sharedUniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    sharedUniforms.uAspect.value = camera.aspect;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(renderTarget);
    renderer.render(offscreenScene, offscreenCamera);
    renderer.setRenderTarget(prevTarget);
  };

  const resize = (width: number, height: number, scale: number) => {
    bufferScale = scale;
    const nextW = Math.max(160, Math.round(width * bufferScale));
    const nextH = Math.max(120, Math.round(height * bufferScale));
    renderTarget.setSize(nextW, nextH);
    sharedUniforms.uAspect.value = width / Math.max(1, height);
  };

  return {
    uniforms: sharedUniforms,
    compositeMesh,
    get bufferScale() {
      return bufferScale;
    },
    render,
    resize,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

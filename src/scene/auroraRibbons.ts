import * as THREE from 'three';

export interface AuroraRibbonsHandles {
  root: THREE.Group;
  update: (params: {
    time: number;
    intensity: number;
    waveSpeed: number;
    waveAmplitude: number;
    shimmerFreq: number;
    cloudAttenuation: number;
    isNight: number;
  }) => void;
  dispose: () => void;
}

interface RibbonLayerConfig {
  radius: number;
  azStart: number;
  azEnd: number;
  baseY: number;
  height: number;
  archLift: number;
  phase: number;
  waveFreq: [number, number, number];
  speedScale: number;
  opacity: number;
  colorShift: number;
}

/**
 * Procedural 3D Aurora Borealis curtain ribbon system.
 *
 * Uses multi-harmonic sin-wave coordinate distortion directly inside the GLSL vertex shader
 * to bend curved high-altitude sky ribbons into undulating, folding curtains of ionized light.
 * Analytical wave-slope folding (`vFold`) brightens optically dense curtain creases in the
 * fragment shader, rendering emerald oxygen (557.7nm), cyan-teal transition, and violet-magenta
 * upper altitude tips with zero geometry seams.
 */
export function createAuroraRibbons(isMobileDevice: boolean): AuroraRibbonsHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  root.name = 'AuroraBorealisRibbons';
  root.renderOrder = 2;

  const segX = isMobileDevice ? 64 : 112;
  const segY = isMobileDevice ? 10 : 16;

  // Shared base unit plane; all spatial curving and sin-wave flow happen in the vertex shader
  const sharedGeo = new THREE.PlaneGeometry(1, 1, segX, segY);
  disposables.push(sharedGeo);

  // Positioned at radius 228..276m (strictly behind distant mountains at 108..185m, inside camera.far = 480)
  const layers: RibbonLayerConfig[] = [
    {
      // Hero sweeping emerald-violet primary curtain right across the northern sky
      radius: 232,
      azStart: -1.08,
      azEnd: 1.04,
      baseY: 24.0,
      height: 70.0,
      archLift: 15.0,
      phase: 0.35,
      waveFreq: [5.4, 10.8, 21.0],
      speedScale: 1.0,
      opacity: 0.74,
      colorShift: 0.0,
    },
    {
      // Secondary counter-weaving undulating curtain slightly higher and further back
      radius: 256,
      azStart: -0.84,
      azEnd: 1.18,
      baseY: 38.0,
      height: 76.0,
      archLift: 19.0,
      phase: 2.35,
      waveFreq: [4.6, 9.6, 18.5],
      speedScale: -0.82,
      opacity: 0.60,
      colorShift: 0.28,
    },
    {
      // High-altitude zenith crown ribbon (prominent in Sky Gaze and portrait mobile framing)
      radius: 244,
      azStart: -1.18,
      azEnd: 0.78,
      baseY: 56.0,
      height: 84.0,
      archLift: 20.0,
      phase: 4.15,
      waveFreq: [6.2, 12.4, 24.0],
      speedScale: 0.68,
      opacity: 0.52,
      colorShift: 0.52,
    },
    {
      // Lower northern-horizon emerald veil framing the ocean channel & lighthouse
      radius: 274,
      azStart: -0.94,
      azEnd: 0.96,
      baseY: 16.0,
      height: 50.0,
      archLift: 9.0,
      phase: 5.55,
      waveFreq: [7.0, 14.0, 26.0],
      speedScale: -0.58,
      opacity: 0.44,
      colorShift: -0.18,
    },
  ];

  const materials: THREE.ShaderMaterial[] = [];

  const vertexShader = `
    uniform float uTime;
    uniform float uWaveSpeed;
    uniform float uWaveAmp;
    uniform float uRadius;
    uniform float uAzStart;
    uniform float uAzEnd;
    uniform float uBaseY;
    uniform float uHeight;
    uniform float uArchLift;
    uniform float uPhase;
    uniform vec3 uWaveFreq;
    uniform float uSpeedScale;

    varying vec2 vUv;
    varying float vFold;
    varying float vWaveSignal;
    varying vec3 vSkyDir;

    void main() {
      vUv = uv;
      float s = uv.x;
      float h = uv.y;
      float t = uTime * uWaveSpeed * uSpeedScale;

      // Multi-harmonic sin-wave coordinate distortion along the curved ribbon curtain
      float arg1 = s * uWaveFreq.x + t + uPhase;
      float arg2 = s * uWaveFreq.y - t * 0.74 + h * 1.9 + uPhase * 1.67;
      float w1 = sin(arg1);
      float w2 = sin(arg2);
      float arg3 = s * uWaveFreq.z + t * 1.32 + w1 * 1.85 + uPhase * 2.38;
      float w3 = sin(arg3);

      // Analytical slope along ribbon arc -> bright optical folding where curtain bends along view ray
      float dW1 = cos(arg1) * uWaveFreq.x;
      float dW2 = cos(arg2) * uWaveFreq.y;
      float dW3 = cos(arg3) * (uWaveFreq.z + dW1 * 1.85);
      float slopeMag = abs(dW1 * 0.14 + dW2 * 0.08 + dW3 * 0.032) * uWaveAmp;
      vFold = clamp(slopeMag * 0.38, 0.0, 1.0);
      vWaveSignal = 0.5 + 0.5 * (w1 * 0.55 + w2 * 0.30 + w3 * 0.15);

      // Vertical boundary ripple so the luminous curtain floor dances like solar-wind silk
      float lowerRipple = sin(s * 6.8 + t * 0.64 + uPhase * 0.92) * 0.64
                        + sin(s * 13.4 - t * 0.92 + uPhase * 1.84) * 0.36;

      // Distort azimuth, radial depth, and vertical elevation directly on vertex coordinates
      float heightBillow = 0.42 + 0.58 * h;
      float az = mix(uAzStart, uAzEnd, s)
               + (w1 * 0.072 + w2 * 0.036 + w3 * 0.013) * uWaveAmp * heightBillow;
      float radius = uRadius
                   + (w1 * 29.0 + w2 * 15.0 + w3 * 7.2) * uWaveAmp * heightBillow;

      float arch = sin(s * 3.14159265) * uArchLift;
      float yPos = uBaseY + arch + lowerRipple * 7.6 * uWaveAmp + h * uHeight;

      // Geomagnetic field-line inward zenith lean at higher altitudes
      float zenithLean = mix(1.0, 0.85, h * h);
      vec3 displacedPos = vec3(
        sin(az) * radius * zenithLean,
        yPos,
        -cos(az) * radius * zenithLean
      );

      vSkyDir = normalize(displacedPos);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(displacedPos, 1.0);
    }
  `;

  const fragmentShader = `
    uniform float uTime;
    uniform float uIntensity;
    uniform float uShimmerFreq;
    uniform float uCloudAttenuation;
    uniform float uIsNight;
    uniform float uLayerOpacity;
    uniform float uPhase;
    uniform float uColorShift;
    uniform float uSpeedScale;

    varying vec2 vUv;
    varying float vFold;
    varying float vWaveSignal;
    varying vec3 vSkyDir;

    void main() {
      float masterVis = uIntensity * uCloudAttenuation * smoothstep(0.15, 0.78, uIsNight);
      if (masterVis < 0.005) discard;

      // Seamless horizontal & vertical edge feathering (zero visible quad boundaries)
      float edgeX = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
      // Softly glowing ionization floor tapering into gossamer high-altitude curtains
      float lowerEdge = smoothstep(0.0, 0.16, vUv.y);
      float upperTail = pow(clamp(1.0 - smoothstep(0.10, 1.0, vUv.y), 0.0, 1.0), 1.38);
      float verticalProfile = lowerEdge * upperTail;

      // Vertical geomagnetic ray striations dancing along the distorted curtain
      float t = uTime * 0.58 * uSpeedScale;
      float rayU = vUv.x * uShimmerFreq + vWaveSignal * 0.76;
      float rayA = 0.5 + 0.5 * sin(rayU * 6.28318 + t * 1.45 + uPhase);
      float rayB = 0.5 + 0.5 * sin(rayU * 13.4 - t * 2.05 + uPhase * 2.1 + vUv.y * 1.2);
      float rayC = 0.5 + 0.5 * sin(rayU * 27.0 + t * 2.75 - vUv.y * 2.4);
      float striations = pow(rayA, 1.65) * 0.50 + pow(rayB, 2.1) * 0.34 + pow(rayC, 2.5) * 0.18;
      float rayShimmer = 0.36 + 0.82 * striations;

      // Brighten along folded sinusoidal bends + luminous lower curtain rim
      float lowerCoreBoost = exp(-pow((vUv.y - 0.14) * 7.4, 2.0)) * 0.48;
      float foldBoost = 0.58 + 0.72 * vFold;

      // Authentic atmospheric emission spectrum:
      // Lower ionization edge: 557.7nm oxygen emerald-green (+ subtle nitrogen magenta fringe on bright folds)
      // Mid band: cyan-teal
      // Upper altitude: 630.0nm atomic oxygen violet-magenta veil
      vec3 emerald = vec3(0.08, 0.94, 0.54);
      vec3 tealCyan = vec3(0.08, 0.74, 0.90);
      vec3 violetTop = vec3(0.66, 0.24, 0.96);
      vec3 crimsonFringe = vec3(0.90, 0.22, 0.58);

      float altT = clamp(vUv.y + uColorShift * 0.12, 0.0, 1.0);
      vec3 auroraCol = mix(emerald, tealCyan, smoothstep(0.14, 0.42, altT));
      auroraCol = mix(auroraCol, violetTop, smoothstep(0.32, 0.76, altT));

      float fringeMask = smoothstep(0.16, 0.04, vUv.y) * smoothstep(0.0, 0.06, vUv.y) * vFold * uIntensity;
      auroraCol = mix(auroraCol, crimsonFringe, fringeMask * 0.52);

      // Gentle horizon extinction so aurora dissolves naturally above distant haze
      float horizonFade = smoothstep(0.025, 0.14, vSkyDir.y);

      float alpha = edgeX
                  * verticalProfile
                  * rayShimmer
                  * foldBoost
                  * horizonFade
                  * masterVis
                  * uLayerOpacity
                  * (0.58 + lowerCoreBoost);

      // Soft-knee luminance compression preserves rich emerald/violet saturation without clipping to white
      vec3 rawGlow = auroraCol * alpha * 0.96;
      vec3 finalGlow = rawGlow / (vec3(1.0) + rawGlow * 0.48);
      gl_FragColor = vec4(finalGlow, clamp(alpha, 0.0, 1.0));
    }
  `;

  for (const cfg of layers) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uWaveSpeed: { value: 0.48 },
        uWaveAmp: { value: 1.0 },
        uShimmerFreq: { value: 13.0 },
        uCloudAttenuation: { value: 1.0 },
        uIsNight: { value: 0.0 },
        uRadius: { value: cfg.radius },
        uAzStart: { value: cfg.azStart },
        uAzEnd: { value: cfg.azEnd },
        uBaseY: { value: cfg.baseY },
        uHeight: { value: cfg.height },
        uArchLift: { value: cfg.archLift },
        uPhase: { value: cfg.phase },
        uWaveFreq: { value: new THREE.Vector3(...cfg.waveFreq) },
        uSpeedScale: { value: cfg.speedScale },
        uLayerOpacity: { value: cfg.opacity },
        uColorShift: { value: cfg.colorShift },
      },
      vertexShader,
      fragmentShader,
    });
    disposables.push(mat);
    materials.push(mat);

    const mesh = new THREE.Mesh(sharedGeo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    root.add(mesh);
  }

  root.visible = false;

  return {
    root,
    update: ({
      time,
      intensity,
      waveSpeed,
      waveAmplitude,
      shimmerFreq,
      cloudAttenuation,
      isNight,
    }) => {
      const visible = intensity * cloudAttenuation * isNight > 0.008;
      root.visible = visible;
      if (!visible) return;

      for (let i = 0; i < materials.length; i++) {
        const u = materials[i].uniforms;
        u.uTime.value = time;
        u.uIntensity.value = intensity;
        u.uWaveSpeed.value = waveSpeed;
        u.uWaveAmp.value = waveAmplitude;
        u.uShimmerFreq.value = shimmerFreq;
        u.uCloudAttenuation.value = cloudAttenuation;
        u.uIsNight.value = isNight;
      }
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

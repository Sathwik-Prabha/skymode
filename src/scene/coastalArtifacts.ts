import * as THREE from 'three';

export interface CoastalArtifactsHandles {
  root: THREE.Group;
  lighthouseWorldPos: THREE.Vector3;
  update: (params: {
    time: number;
    dt: number;
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    horizonColor: THREE.Color;
    isNight: number;
    snowAmount: number;
    auroraIntensity: number;
    beamIntensity: number;
    iceFloeVisibility: number;
    seabirdActivity: number;
    windSpeedKmh: number;
    flash: number;
  }) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();

function track<T extends { dispose: () => void }>(
  list: Array<{ dispose: () => void }>,
  item: T
): T {
  list.push(item);
  return item;
}

/**
 * Builds mature, photographic Nordic/Icelandic coastal artifacts that react dynamically to live weather:
 * 1. Volcanic Basalt Sea Stacks & Rocky Skerry (dark stratified basalt columns with dynamic snow-cap
 *    accumulation, wet sea-spray tide line, and animated coastal surf foam collar).
 * 2. Architectural Nordic Lighthouse & Weather Mast perched on the left skerry (9-part composite
 *    structure with matte concrete tower, charcoal storm band, dark-iron catwalk, glowing warm-amber
 *    Fresnel lantern, spinning anemometer, and a rotating volumetric GLSL searchlight beam slicing
 *    through snow, rain, storm mist, and starry night air!).
 * 3. Drifting Arctic Sea-Ice Floes (faceted polygonal drift-ice slabs bobbing on frigid waters in Snow).
 * 4. Soaring Coastal Seabirds (sleek gliding gull silhouettes banking on golden-hour thermals in Sun).
 */
export function createCoastalArtifacts(): CoastalArtifactsHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  // Left basalt skerry (hosts Nordic Lighthouse) & Right dramatic Icelandic sea stacks
  const SKERRY_POS = new THREE.Vector3(-12.2, -0.35, -31.5);
  const RIGHT_STACK_POS = new THREE.Vector3(17.8, -0.35, -36.5);
  const LIGHTHOUSE_BASE_Y = 2.65;
  const LIGHTHOUSE_LANTERN_Y = LIGHTHOUSE_BASE_Y + 6.55;
  const lighthouseWorldPos = new THREE.Vector3(
    SKERRY_POS.x,
    SKERRY_POS.y + LIGHTHOUSE_LANTERN_Y,
    SKERRY_POS.z
  );

  // Shared custom GLSL volcanic basalt rock shader (striated basalt, wet tide-line, dynamic snow caps, atmospheric haze)
  const basaltMat = track(
    disposables,
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: new THREE.Vector3(-0.18, 0.22, -0.96).normalize() },
        uSunColor: { value: new THREE.Color('#FFF3D4') },
        uHorizonColor: { value: new THREE.Color('#F6BA82') },
        uIsNight: { value: 0.0 },
        uSnowAmount: { value: 0.25 },
        uAuroraIntensity: { value: 0.0 },
        uBeamGlow: { value: 0.2 },
        uFlash: { value: 0.0 },
        uLighthousePos: { value: lighthouseWorldPos.clone() },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uHorizonColor;
        uniform float uIsNight;
        uniform float uSnowAmount;
        uniform float uAuroraIntensity;
        uniform float uBeamGlow;
        uniform float uFlash;
        uniform vec3 uLighthousePos;

        varying vec3 vNormalW;
        varying vec3 vWorldPos;

        float hash2(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 N = normalize(vNormalW);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos);

          // Volcanic dark basalt column striations + micro rock grain
          float stria = sin(vWorldPos.x * 3.8 + vWorldPos.z * 3.1) * 0.5 + 0.5;
          float strata = sin(vWorldPos.y * 5.2 + stria * 2.0) * 0.5 + 0.5;
          vec3 rockCol = mix(vec3(0.055, 0.068, 0.088), vec3(0.115, 0.130, 0.155), strata * 0.65 + stria * 0.35);

          // Wet glossy darkened tide-line near sea surface (y < 0.7)
          float wetMask = 1.0 - smoothstep(-0.2, 0.85, vWorldPos.y);
          rockCol *= mix(1.0, 0.48, wetMask);

          // Dynamic snow-cap accumulation on upward-facing basalt ledges & crests
          float slopeUp = smoothstep(0.24, 0.72, N.y);
          float aboveSurf = smoothstep(0.45, 1.45, vWorldPos.y);
          float ledgeDust = smoothstep(0.55, 0.92, strata) * 0.45;
          float snowMask = clamp((slopeUp + ledgeDust * 0.55) * aboveSurf * smoothstep(0.22, 0.85, uSnowAmount), 0.0, 1.0);
          vec3 snowAlbedo = mix(vec3(0.84, 0.91, 0.98), uSunColor, 0.16) * mix(1.02, 0.36, uIsNight);

          vec3 albedo = mix(rockCol, snowAlbedo, snowMask * 0.95);

          float ndl = max(dot(N, L), 0.0);
          float hemi = 0.5 + 0.5 * N.y;
          vec3 skyFill = mix(vec3(0.08, 0.12, 0.20), uHorizonColor * 0.42, hemi) * mix(1.0, 0.42, uIsNight);
          vec3 direct = uSunColor * ndl * mix(0.85, 0.22, uIsNight);

          vec3 col = albedo * (skyFill + direct);

          // Wet basalt grazing specular reflection
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), mix(18.0, 64.0, wetMask)) * mix(0.08, 0.42, wetMask);
          col += uSunColor * spec * mix(0.9, 0.25, uIsNight);

          // Warm amber splash light from nearby Nordic Lighthouse lantern onto skerry rocks
          vec3 toLamp = uLighthousePos - vWorldPos;
          float lampDist = length(toLamp);
          float lampAtten = 1.0 / (1.0 + lampDist * lampDist * 0.032);
          float lampDiff = max(dot(N, normalize(toLamp)), 0.0);
          col += vec3(1.0, 0.70, 0.34) * (0.25 + 0.75 * lampDiff) * lampAtten * uBeamGlow * 1.15;

          // Subtle Aurora & Lightning rim reflection on snow-capped stacks
          col += vec3(0.14, 0.78, 0.58) * snowMask * uAuroraIntensity * 0.24 * uIsNight;
          col += vec3(0.55, 0.68, 1.0) * uFlash * (0.14 + 0.26 * hemi);

          // Distance aerial-perspective haze matching horizon sky
          float camDist = length(cameraPosition - vWorldPos);
          float haze = smoothstep(24.0, 118.0, camDist) * 0.62;
          col = mix(col, uHorizonColor * mix(0.88, 0.46, uIsNight), clamp(haze, 0.0, 0.72));

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );

  // Helper to sculpt natural craggy volcanic basalt spires & skerry formations (no blunt flat cylinders!)
  const addBasaltColumn = (
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    rTop: number,
    rBot: number,
    height: number,
    sides: number,
    tiltX = 0,
    tiltZ = 0,
    rotY = 0,
    spirePeak = false
  ) => {
    const geo = track(disposables, new THREE.CylinderGeometry(rTop, rBot, height, sides, 7));
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ang = Math.atan2(vz, vx);
      const hFrac = (vy + height * 0.5) / height;
      // Stepped volcanic basalt terraces + organic horizontal erosion flutes
      const terrace = 1.0 + 0.16 * Math.sin(ang * 3.0 + hFrac * 5.2 + x) + 0.10 * Math.cos(ang * 5.0 - z + hFrac * 3.0);
      const pinch = spirePeak ? Math.pow(1.0 - hFrac * 0.72, 0.68) : 1.0 - hFrac * 0.12;
      const ridgeCrestY = spirePeak && hFrac > 0.82 ? Math.sin(ang * 2.0 + x) * 0.45 * (hFrac - 0.82) * 5.0 : 0;
      pos.setXYZ(i, vx * terrace * pinch, vy + ridgeCrestY, vz * terrace * pinch);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, basaltMat);
    mesh.position.set(x, y + height * 0.5, z);
    mesh.rotation.set(tiltX, rotY, tiltZ);
    parent.add(mesh);
  };

  // --- 1A. Left Rocky Skerry (natural foundation for the Nordic Lighthouse) ---
  const leftSkerry = new THREE.Group();
  leftSkerry.position.copy(SKERRY_POS);
  addBasaltColumn(leftSkerry, 0.0, -0.4, 0.0, 2.7, 5.4, 3.1, 10, 0.02, -0.02, 0.3, false);
  addBasaltColumn(leftSkerry, -3.5, -0.5, 1.3, 0.55, 3.4, 2.7, 9, 0.06, 0.11, 1.1, true);
  addBasaltColumn(leftSkerry, 3.2, -0.5, 1.1, 0.45, 3.1, 2.2, 9, -0.05, -0.10, 2.0, true);
  addBasaltColumn(leftSkerry, -2.1, -0.5, -2.5, 0.65, 3.5, 3.2, 9, -0.04, 0.05, 0.8, true);
  addBasaltColumn(leftSkerry, 2.5, -0.5, -2.1, 0.45, 2.9, 2.4, 8, 0.04, -0.06, 1.6, true);
  addBasaltColumn(leftSkerry, -5.3, -0.4, 2.4, 0.25, 1.9, 1.55, 8, 0.08, 0.14, 0.4, true);
  root.add(leftSkerry);

  // --- 1B. Right Dramatic Icelandic Basalt Sea Stacks (Reynisdrangar-inspired jagged spires!) ---
  const rightStacks = new THREE.Group();
  rightStacks.position.copy(RIGHT_STACK_POS);
  addBasaltColumn(rightStacks, 0.0, -0.5, 0.0, 0.24, 4.1, 10.8, 10, 0.04, -0.09, 0.5, true);
  addBasaltColumn(rightStacks, -3.5, -0.5, 2.0, 0.22, 3.1, 6.8, 9, -0.03, 0.11, 1.4, true);
  addBasaltColumn(rightStacks, 3.2, -0.5, -1.5, 0.20, 2.8, 5.7, 9, 0.05, -0.06, 2.3, true);
  addBasaltColumn(rightStacks, 5.4, -0.5, 1.8, 0.18, 2.1, 3.4, 8, -0.06, -0.12, 0.9, true);
  addBasaltColumn(rightStacks, -6.1, -0.5, 3.5, 0.16, 1.7, 2.3, 8, 0.05, 0.13, 1.9, true);
  root.add(rightStacks);

  // --- 1C. Animated White Sea-Foam Surf Collars encircling both basalt rock bases ---
  const surfMat = track(
    disposables,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uHorizonColor: { value: new THREE.Color('#F6BA82') },
        uIsNight: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uHorizonColor;
        uniform float uIsNight;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float ang = atan(p.y, p.x);
          float pulse = 0.06 * sin(ang * 7.0 + uTime * 1.4) + 0.04 * cos(ang * 13.0 - uTime * 1.9);
          float ring = exp(-pow((r - (0.64 + pulse)) * 7.5, 2.0));
          float outer = exp(-pow((r - (0.82 - pulse * 0.7)) * 9.0, 2.0)) * 0.45;
          float alpha = (ring + outer) * smoothstep(1.0, 0.72, r) * 0.46;
          if (alpha < 0.01) discard;
          vec3 foamCol = mix(vec3(0.84, 0.90, 0.96), uHorizonColor, 0.24) * mix(0.92, 0.36, uIsNight);
          gl_FragColor = vec4(foamCol, alpha);
        }
      `,
    })
  );

  const surfGeo = track(disposables, new THREE.PlaneGeometry(16, 16));
  surfGeo.rotateX(-Math.PI / 2);
  const leftSurf = new THREE.Mesh(surfGeo, surfMat);
  leftSurf.position.set(SKERRY_POS.x, -0.30, SKERRY_POS.z);
  root.add(leftSurf);

  const rightSurf = new THREE.Mesh(surfGeo, surfMat);
  rightSurf.position.set(RIGHT_STACK_POS.x, -0.30, RIGHT_STACK_POS.z);
  rightSurf.scale.set(1.18, 1, 1.18);
  root.add(rightSurf);

  // --- 2. Architectural Nordic Coastal Lighthouse (Composite 9-part THREE.Group, matte weathered masonry + dark iron) ---
  const lighthouseMat = track(
    disposables,
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: basaltMat.uniforms.uSunDir,
        uSunColor: basaltMat.uniforms.uSunColor,
        uHorizonColor: basaltMat.uniforms.uHorizonColor,
        uIsNight: basaltMat.uniforms.uIsNight,
        uSnowAmount: basaltMat.uniforms.uSnowAmount,
        uBeamGlow: basaltMat.uniforms.uBeamGlow,
        uFlash: basaltMat.uniforms.uFlash,
      },
      vertexShader: `
        attribute vec3 aColor;
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vColor = aColor;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uHorizonColor;
        uniform float uIsNight;
        uniform float uSnowAmount;
        uniform float uBeamGlow;
        uniform float uFlash;

        varying vec3 vColor;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vNormalW);
          vec3 L = normalize(uSunDir);
          float ndl = max(dot(N, L), 0.0);
          float hemi = 0.5 + 0.5 * N.y;

          // Subtle snow dusting on upward-facing lighthouse gallery & cupola roof
          float snowDust = smoothstep(0.55, 0.88, N.y) * smoothstep(0.45, 0.95, uSnowAmount);
          vec3 baseCol = mix(vColor, vec3(0.84, 0.90, 0.96), snowDust * 0.78);

          vec3 skyFill = mix(vec3(0.11, 0.16, 0.24), uHorizonColor * 0.48, hemi) * mix(1.0, 0.36, uIsNight);
          vec3 direct = uSunColor * ndl * mix(0.82, 0.18, uIsNight);
          vec3 col = baseCol * (skyFill + direct);

          // Subtle warm glow spilling downward from lantern onto upper gallery
          float upperWarm = smoothstep(6.2, 8.9, vWorldPos.y) * uBeamGlow;
          col += vec3(1.0, 0.72, 0.36) * upperWarm * 0.28;
          col += vec3(0.55, 0.68, 1.0) * uFlash * 0.18;

          float camDist = length(cameraPosition - vWorldPos);
          float haze = smoothstep(26.0, 120.0, camDist) * 0.55;
          col = mix(col, uHorizonColor * mix(0.88, 0.46, uIsNight), clamp(haze, 0.0, 0.68));

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );

  const addPaintedPart = (
    parent: THREE.Group,
    geo: THREE.BufferGeometry,
    hexColor: string,
    x: number,
    y: number,
    z: number
  ) => {
    track(disposables, geo);
    const col = new THREE.Color(hexColor);
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3 + 0] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, lighthouseMat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const lighthouseGroup = new THREE.Group();
  lighthouseGroup.position.set(SKERRY_POS.x, SKERRY_POS.y + LIGHTHOUSE_BASE_Y, SKERRY_POS.z);

  // Part 1: Tapered dark stone masonry plinth seated flush on basalt skerry
  addPaintedPart(lighthouseGroup, new THREE.CylinderGeometry(1.42, 1.72, 1.15, 16), '#343D4A', 0, 0.55, 0);
  // Part 2: Lower matte weathered slate-white concrete shaft
  addPaintedPart(lighthouseGroup, new THREE.CylinderGeometry(1.06, 1.32, 3.0, 20), '#C8D0D8', 0, 2.6, 0);
  // Part 3: Signature dark Nordic charcoal-crimson navigation band (architectural coastal marker)
  addPaintedPart(lighthouseGroup, new THREE.CylinderGeometry(0.96, 1.07, 1.35, 20), '#5B2A2E', 0, 4.72, 0);
  // Part 4: Upper concrete neck
  addPaintedPart(lighthouseGroup, new THREE.CylinderGeometry(0.92, 0.96, 0.72, 20), '#C8D0D8', 0, 5.72, 0);
  // Part 5: Cantilevered dark-iron octagonal observation gallery deck
  addPaintedPart(lighthouseGroup, new THREE.CylinderGeometry(1.36, 1.02, 0.28, 12), '#1F2630', 0, 6.12, 0);
  // Part 6: Low-profile iron safety rail ring
  const railGeo = new THREE.TorusGeometry(1.26, 0.045, 6, 20);
  railGeo.rotateX(Math.PI / 2);
  addPaintedPart(lighthouseGroup, railGeo, '#2B3440', 0, 6.62, 0);
  // Part 7: Steep weathered dark-copper conical cupola roof
  addPaintedPart(lighthouseGroup, new THREE.ConeGeometry(1.04, 1.15, 16), '#202B33', 0, 7.62, 0);
  // Part 8: Weather mast / lightning rod finial
  addPaintedPart(lighthouseGroup, new THREE.CylinderGeometry(0.03, 0.05, 1.1, 8), '#3A4654', 0, 8.55, 0);

  // Part 9: Glowing warm-amber Fresnel lantern room core
  const lanternCoreGeo = track(disposables, new THREE.CylinderGeometry(0.72, 0.74, 0.95, 16));
  const lanternCoreMat = track(
    disposables,
    new THREE.ShaderMaterial({
      uniforms: {
        uBeamGlow: { value: 0.7 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uBeamGlow;
        varying vec2 vUv;
        varying vec3 vNormal;
        void main() {
          // Subtle vertical iron glazing mullions around the glowing Fresnel core
          float mullion = step(0.90, abs(sin(vUv.x * 3.14159265 * 8.0)));
          float centerGlow = exp(-pow((vUv.y - 0.5) * 2.8, 2.0));
          vec3 lamp = mix(vec3(0.95, 0.56, 0.20), vec3(1.0, 0.94, 0.78), centerGlow) * (0.45 + 1.85 * uBeamGlow);
          vec3 col = mix(lamp, vec3(0.10, 0.13, 0.17), mullion * 0.85);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  const lanternCore = new THREE.Mesh(lanternCoreGeo, lanternCoreMat);
  lanternCore.position.set(0, 6.68, 0);
  lighthouseGroup.add(lanternCore);

  // Small spinning meteorological anemometer crossbar atop the finial
  const anemometerGroup = new THREE.Group();
  anemometerGroup.position.set(0, 8.95, 0);
  addPaintedPart(anemometerGroup, new THREE.BoxGeometry(0.75, 0.04, 0.04), '#8B9BB0', 0, 0, 0);
  addPaintedPart(anemometerGroup, new THREE.BoxGeometry(0.04, 0.04, 0.75), '#8B9BB0', 0, 0, 0);
  lighthouseGroup.add(anemometerGroup);

  // --- 2B. Rotating Custom-GLSL Volumetric Searchlight Beam (cuts through snow, rain, storm & night air!) ---
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 6.68, 0);

  const beamLen = 58;
  const beamGeo = track(disposables, new THREE.ConeGeometry(8.2, beamLen, 28, 1, true));
  // Orient cone apex at lantern (0,0,0) shooting forward along +X axis
  beamGeo.translate(0, -beamLen * 0.5, 0);
  beamGeo.rotateZ(Math.PI * 0.5);

  const beamMat = track(
    disposables,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uBeamIntensity: { value: 0.75 },
        uColor: { value: new THREE.Color('#FFD28A') },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uBeamIntensity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          float distFromLamp = 1.0 - vUv.y;
          float axialFade = smoothstep(0.0, 0.05, distFromLamp) * pow(1.0 - distFromLamp, 2.25);
          // Delicate volumetric Mie scattering falloff (atmospheric mist beam, never a solid white cone)
          float edgeSoft = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 2.45);
          float alpha = axialFade * edgeSoft * uBeamIntensity * 0.24;
          if (alpha < 0.004) discard;
          vec3 col = mix(uColor, vec3(1.0, 0.94, 0.80), pow(1.0 - distFromLamp, 3.0) * 0.55);
          gl_FragColor = vec4(col * 1.15, alpha);
        }
      `,
    })
  );

  // Dual opposing searchlight beams (authentic rotating Fresnel lens pair!)
  const beamA = new THREE.Mesh(beamGeo, beamMat);
  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.y = Math.PI;
  beamPivot.add(beamA, beamB);
  lighthouseGroup.add(beamPivot);

  // Soft warm volumetric lantern halo sprite right around the Fresnel lens
  const haloGeo = track(disposables, new THREE.PlaneGeometry(5.8, 5.8));
  const haloMat = track(
    disposables,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uIntensity: { value: 0.7 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          // Billboard toward camera cleanly in view space
          vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mvCenter.xy += position.xy;
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float glow = exp(-d * d * 7.5) * 0.85 + exp(-d * 3.0) * 0.25;
          float alpha = glow * smoothstep(1.0, 0.25, d) * uIntensity * 0.75;
          if (alpha < 0.005) discard;
          vec3 col = mix(vec3(1.0, 0.70, 0.32), vec3(1.0, 0.96, 0.84), exp(-d * d * 18.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const lanternHalo = new THREE.Mesh(haloGeo, haloMat);
  lanternHalo.position.set(0, 6.68, 0);
  lighthouseGroup.add(lanternHalo);

  root.add(lighthouseGroup);

  // --- 3. Drifting Arctic Sea-Ice Floes (InstancedMesh, visible in Snow / freezing seas!) ---
  const floeCount = 26;
  const floeGeo = track(disposables, new THREE.CylinderGeometry(1.0, 1.14, 0.24, 7, 1));
  // Slightly irregular natural ice-plate facet shape
  const fPos = floeGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const vx = fPos.getX(i);
    const vy = fPos.getY(i);
    const vz = fPos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const warp = 0.85 + 0.22 * Math.sin(ang * 2.0 + 0.6) + 0.12 * Math.cos(ang * 3.0 - 0.8);
    fPos.setXYZ(i, vx * warp, vy, vz * warp);
  }
  floeGeo.computeVertexNormals();

  const floeMat = track(
    disposables,
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: basaltMat.uniforms.uSunDir,
        uSunColor: basaltMat.uniforms.uSunColor,
        uHorizonColor: basaltMat.uniforms.uHorizonColor,
        uIsNight: basaltMat.uniforms.uIsNight,
        uBeamGlow: basaltMat.uniforms.uBeamGlow,
        uLighthousePos: basaltMat.uniforms.uLighthousePos,
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uHorizonColor;
        uniform float uIsNight;
        uniform float uBeamGlow;
        uniform vec3 uLighthousePos;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vNormalW);
          vec3 L = normalize(uSunDir);
          float topFace = smoothstep(0.4, 0.85, N.y);
          // Crisp snow-white slab top + translucent glacial cyan-teal submerged side edge
          vec3 iceTop = mix(vec3(0.78, 0.88, 0.96), uSunColor, 0.18);
          vec3 iceEdge = vec3(0.26, 0.62, 0.76);
          vec3 albedo = mix(iceEdge, iceTop, topFace);

          float ndl = max(dot(N, L), 0.0);
          vec3 col = albedo * (0.48 + 0.56 * ndl) * mix(1.0, 0.36, uIsNight);

          // Subtle warm lighthouse shimmer on nearby ice floes
          float lDist = length(uLighthousePos - vWorldPos);
          col += vec3(1.0, 0.72, 0.36) * (1.0 / (1.0 + lDist * lDist * 0.02)) * uBeamGlow * 0.65;

          float camDist = length(cameraPosition - vWorldPos);
          float haze = smoothstep(20.0, 95.0, camDist) * 0.62;
          col = mix(col, uHorizonColor * mix(0.88, 0.45, uIsNight), clamp(haze, 0.0, 0.75));

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );

  const floeMesh = new THREE.InstancedMesh(floeGeo, floeMat, floeCount);
  floeMesh.frustumCulled = false;
  floeMesh.visible = false;
  root.add(floeMesh);

  // Deterministic drift-ice layout across mid-foreground sea (clear of basalt rocks)
  const floeData: Array<{ x: number; z: number; sx: number; sz: number; rot: number; phase: number }> = [];
  let fSeed = 4091;
  const fRand = () => {
    fSeed = (fSeed * 16807) % 2147483647;
    return (fSeed - 1) / 2147483646;
  };
  for (let i = 0; i < floeCount; i++) {
    const x = -22 + fRand() * 44;
    const z = -6 - fRand() * 34;
    const scale = 0.75 + fRand() * 2.15;
    floeData.push({
      x,
      z,
      sx: scale,
      sz: scale * (0.65 + fRand() * 0.55),
      rot: fRand() * Math.PI * 2,
      phase: fRand() * Math.PI * 2,
    });
  }

  // --- 4. Soaring Coastal Seabirds (sleek gliding gull silhouettes in sunlit golden hour!) ---
  const birdCount = 12;
  const birdGeo = track(disposables, new THREE.BufferGeometry());
  // Sleek 4-triangle swept gull-wing silhouette (wings flap smoothly in vertex shader via position.x)
  const birdVerts = new Float32Array([
    // Left inner wing
    0.0, 0.0, -0.18,   -0.42, 0.06, 0.04,   0.0, 0.0, 0.14,
    // Left outer wingtip
    -0.42, 0.06, 0.04,  -0.86, -0.02, 0.22,  -0.28, 0.02, 0.16,
    // Right inner wing
    0.0, 0.0, -0.18,   0.0, 0.0, 0.14,      0.42, 0.06, 0.04,
    // Right outer wingtip
    0.42, 0.06, 0.04,  0.28, 0.02, 0.16,    0.86, -0.02, 0.22,
  ]);
  birdGeo.setAttribute('position', new THREE.BufferAttribute(birdVerts, 3));

  const birdPhases = new Float32Array(birdCount);
  for (let i = 0; i < birdCount; i++) {
    birdPhases[i] = i * 1.37;
  }
  birdGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(birdPhases, 1));

  const birdMat = track(
    disposables,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uHorizonColor: { value: new THREE.Color('#F6BA82') },
      },
      vertexShader: `
        attribute float aPhase;
        uniform float uTime;
        varying float vWing;
        void main() {
          vec3 p = position;
          float span = abs(p.x);
          // Graceful slow coastal gull wingbeat
          float flap = sin(uTime * 4.4 + aPhase) * 0.28 * span * span;
          p.y += flap;
          vWing = span;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uHorizonColor;
        varying float vWing;
        void main() {
          // Warm backlit dark coastal silhouette
          vec3 col = mix(vec3(0.09, 0.11, 0.16), uHorizonColor * 0.55, 0.28 + 0.18 * vWing);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );

  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birdMesh.frustumCulled = false;
  birdMesh.visible = false;
  root.add(birdMesh);

  const update: CoastalArtifactsHandles['update'] = ({
    time,
    dt,
    sunDir,
    sunColor,
    horizonColor,
    isNight,
    snowAmount,
    auroraIntensity,
    beamIntensity,
    iceFloeVisibility,
    seabirdActivity,
    windSpeedKmh,
    flash,
  }) => {
    basaltMat.uniforms.uSunDir.value.copy(sunDir);
    basaltMat.uniforms.uSunColor.value.copy(sunColor);
    basaltMat.uniforms.uHorizonColor.value.copy(horizonColor);
    basaltMat.uniforms.uIsNight.value = isNight;
    basaltMat.uniforms.uSnowAmount.value = snowAmount;
    basaltMat.uniforms.uAuroraIntensity.value = auroraIntensity;
    basaltMat.uniforms.uBeamGlow.value = beamIntensity;
    basaltMat.uniforms.uFlash.value = flash;

    surfMat.uniforms.uTime.value = time;
    surfMat.uniforms.uHorizonColor.value.copy(horizonColor);
    surfMat.uniforms.uIsNight.value = isNight;

    lanternCoreMat.uniforms.uBeamGlow.value = beamIntensity;
    beamMat.uniforms.uBeamIntensity.value = beamIntensity;
    beamPivot.visible = beamIntensity > 0.04;
    // Steady slow coastal lighthouse rotation angled nicely across the mid-sky
    beamPivot.rotation.y = 0.52 + time * 0.44;

    haloMat.uniforms.uIntensity.value = beamIntensity;
    lanternHalo.visible = beamIntensity > 0.04;

    // Spin weather anemometer on the lighthouse mast with real wind speed
    anemometerGroup.rotation.y += (0.8 + windSpeedKmh * 0.16) * dt;

    // Update drifting Arctic sea-ice floes in snowy/freezing weather
    const showFloes = iceFloeVisibility > 0.08;
    floeMesh.visible = showFloes;
    if (showFloes) {
      const sFactor = THREE.MathUtils.clamp(iceFloeVisibility, 0, 1);
      for (let i = 0; i < floeCount; i++) {
        const f = floeData[i];
        const bobY = -0.32 + Math.sin(time * 1.15 + f.phase) * 0.045;
        const driftX = f.x + Math.sin(time * 0.09 + f.phase) * 0.65;
        _dummy.position.set(driftX, bobY, f.z);
        _dummy.rotation.set(
          Math.sin(time * 0.9 + f.phase) * 0.04,
          f.rot + time * 0.025,
          Math.cos(time * 0.8 + f.phase) * 0.04
        );
        _dummy.scale.set(f.sx * sFactor, sFactor, f.sz * sFactor);
        _dummy.updateMatrix();
        floeMesh.setMatrixAt(i, _dummy.matrix);
      }
      floeMesh.instanceMatrix.needsUpdate = true;
    }

    // Update soaring sunlit seabirds
    const showBirds = seabirdActivity > 0.08;
    birdMesh.visible = showBirds;
    if (showBirds) {
      birdMat.uniforms.uTime.value = time;
      birdMat.uniforms.uHorizonColor.value.copy(horizonColor);
      for (let i = 0; i < birdCount; i++) {
        const orbitR = 11.5 + (i % 4) * 4.8;
        const speed = 0.17 + (i % 3) * 0.045;
        const ang = time * speed + i * 0.62;
        const cx = 4.0 + Math.sin(i * 1.7) * 8.0;
        const cz = -24.0 - (i % 3) * 5.5;
        const bx = cx + Math.cos(ang) * orbitR;
        const bz = cz + Math.sin(ang) * orbitR * 0.55;
        const by = 4.6 + (i % 5) * 1.45 + Math.sin(time * 0.7 + i) * 0.55;
        const heading = Math.atan2(Math.cos(ang) * 0.55, -Math.sin(ang));
        const bScale = (0.48 + (i % 3) * 0.14) * seabirdActivity;

        _dummy.position.set(bx, by, bz);
        _dummy.rotation.set(0.06, -heading + Math.PI * 0.5, Math.sin(ang) * 0.24);
        _dummy.scale.set(bScale, bScale, bScale);
        _dummy.updateMatrix();
        birdMesh.setMatrixAt(i, _dummy.matrix);
      }
      birdMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    root,
    lighthouseWorldPos,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

import * as THREE from 'three';
import {
  CONSTELLATION_SHELL_RADIUS,
  type ProjectedConstellation,
} from '../utils/constellations';

export interface ConstellationLayerHandles {
  root: THREE.Group;
  /** Lightweight invisible proxy spheres on Layer 1 for fast throttled raycasting */
  hitMeshes: THREE.Mesh[];
  /** Updates 3D stars, filament edges, and hit proxies when city/time changes */
  rebuild: (constellations: ProjectedConstellation[]) => void;
  /** Updates smooth fade, twinkle time, and active hover/selection highlights every tick */
  updateVisuals: (params: {
    time: number;
    visibilityAlpha: number;
    nightFactor: number;
    cloudCover: number;
    hoveredId: string | null;
    selectedId: string | null;
    cameraForward: THREE.Vector3;
  }) => void;
  dispose: () => void;
}

const _tmpColor = new THREE.Color();

/**
 * Builds the subtle, interactive 3D constellation starfield & hairline filament layer
 * mounted on a celestial shell inside the sky dome (zero parallax drift when centered on camera).
 */
export function createConstellationLayer(): ConstellationLayerHandles {
  const root = new THREE.Group();
  root.renderOrder = 1;

  const hitMeshes: THREE.Mesh[] = [];
  const dynamicDisposables: Array<{ dispose: () => void }> = [];

  // Shared proxy sphere geometry & invisible hit material (layer 1 only)
  const hitSphereGeo = new THREE.SphereGeometry(1, 10, 8);
  const hitMat = new THREE.MeshBasicMaterial({
    visible: false,
    depthWrite: false,
  });

  // Per-constellation runtime handles for smooth hover/selection/view-alignment highlight modulation
  interface ConstellationRuntimeEntry {
    id: string;
    centroidDir: THREE.Vector3;
    horizonVisibility: number;
    lineMat: THREE.ShaderMaterial;
    starMat: THREE.ShaderMaterial;
    lineObj: THREE.LineSegments;
    starObj: THREE.Points;
    hitMesh: THREE.Mesh;
  }

  let entries: ConstellationRuntimeEntry[] = [];

  const clearDynamic = () => {
    for (const entry of entries) {
      root.remove(entry.lineObj);
      root.remove(entry.starObj);
      root.remove(entry.hitMesh);
    }
    entries = [];
    hitMeshes.length = 0;
    for (const d of dynamicDisposables) {
      d.dispose();
    }
    dynamicDisposables.length = 0;
  };

  const rebuild = (constellations: ProjectedConstellation[]) => {
    clearDynamic();

    for (const item of constellations) {
      // 1. Constellation Filaments (subtle hairline edges fading gracefully at endpoints)
      const edgeVerts: number[] = [];
      const edgeT: number[] = [];
      const edgeHorizon: number[] = [];

      for (const [idxA, idxB] of item.edges) {
        const a = item.stars[idxA];
        const b = item.stars[idxB];
        if (!a || !b) continue;

        edgeVerts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        edgeT.push(0.0, 1.0);
        edgeHorizon.push(
          THREE.MathUtils.smoothstep(a.altitudeDeg, 2.0, 14.0),
          THREE.MathUtils.smoothstep(b.altitudeDeg, 2.0, 14.0)
        );
      }

      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgeVerts, 3));
      lineGeo.setAttribute('aEdgeT', new THREE.Float32BufferAttribute(edgeT, 1));
      lineGeo.setAttribute('aHorizon', new THREE.Float32BufferAttribute(edgeHorizon, 1));
      dynamicDisposables.push(lineGeo);

      const lineMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color('#a6c5ff') },
          uHighlightColor: { value: new THREE.Color('#c8f560') },
          uOpacity: { value: 0.0 },
          uHighlight: { value: 0.0 },
        },
        vertexShader: `
          attribute float aEdgeT;
          attribute float aHorizon;
          varying float vEdgeT;
          varying float vHorizon;
          void main() {
            vEdgeT = aEdgeT;
            vHorizon = aHorizon;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform vec3 uHighlightColor;
          uniform float uOpacity;
          uniform float uHighlight;
          varying float vEdgeT;
          varying float vHorizon;
          void main() {
            // Taper gently near star nodes so lines never clash with crisp star points
            float nodeFade = smoothstep(0.0, 0.14, vEdgeT) * smoothstep(1.0, 0.86, vEdgeT);
            float alpha = uOpacity * nodeFade * vHorizon;
            if (alpha < 0.004) discard;
            vec3 col = mix(uColor, uHighlightColor, uHighlight * 0.92);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      dynamicDisposables.push(lineMat);

      const lineObj = new THREE.LineSegments(lineGeo, lineMat);
      lineObj.frustumCulled = false;
      lineObj.renderOrder = 1;
      root.add(lineObj);

      // 2. Constellation Stars (spectral color, magnitude-scaled soft diffraction core + twinkle)
      const starPositions: number[] = [];
      const starColors: number[] = [];
      const starSizes: number[] = [];
      const starPhases: number[] = [];
      const starHorizons: number[] = [];

      for (let i = 0; i < item.stars.length; i++) {
        const s = item.stars[i];
        starPositions.push(s.x, s.y, s.z);
        _tmpColor.set(s.color);
        starColors.push(_tmpColor.r, _tmpColor.g, _tmpColor.b);
        // Apparent magnitude mapping: Sirius (-1.46) largest, mag 4 smallest
        const sizePx = THREE.MathUtils.clamp(13.0 - s.mag * 1.9, 5.2, 15.5);
        starSizes.push(sizePx);
        starPhases.push(i * 1.9 + item.def.name.length * 0.7);
        starHorizons.push(THREE.MathUtils.smoothstep(s.altitudeDeg, 2.0, 14.0));
      }

      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
      starGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(starColors, 3));
      starGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(starSizes, 1));
      starGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(starPhases, 1));
      starGeo.setAttribute('aHorizon', new THREE.Float32BufferAttribute(starHorizons, 1));
      dynamicDisposables.push(starGeo);

      const starMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uHighlight: { value: 0 },
        },
        vertexShader: `
          attribute vec3 aColor;
          attribute float aSize;
          attribute float aPhase;
          attribute float aHorizon;
          uniform float uTime;
          uniform float uHighlight;
          varying vec3 vColor;
          varying float vTwinkle;
          varying float vHorizon;
          void main() {
            vColor = aColor;
            vHorizon = aHorizon;
            vTwinkle = 0.84 + 0.16 * sin(uTime * 2.1 + aPhase);
            gl_PointSize = aSize * (1.0 + uHighlight * 0.45);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          uniform float uHighlight;
          varying vec3 vColor;
          varying float vTwinkle;
          varying float vHorizon;
          void main() {
            vec2 p = gl_PointCoord - vec2(0.5);
            float d = length(p);
            if (d > 0.5) discard;
            float core = exp(-d * d * 36.0);
            float halo = exp(-d * 6.0) * 0.52;
            // Subtle astronomical 4-point optical diffraction glint on brightest / highlighted stars
            float crossH = exp(-abs(p.y) * 24.0) * exp(-abs(p.x) * 6.0);
            float crossV = exp(-abs(p.x) * 24.0) * exp(-abs(p.y) * 6.0);
            float flare = (crossH + crossV) * (0.20 + 0.34 * uHighlight);
            float intensity = (core + halo + flare) * vTwinkle * vHorizon * uOpacity;
            if (intensity < 0.008) discard;
            vec3 finalCol = mix(vColor, vec3(0.92, 1.0, 0.72), uHighlight * 0.48);
            gl_FragColor = vec4(finalCol * (1.08 + uHighlight * 0.45), clamp(intensity, 0.0, 1.0));
          }
        `,
      });
      dynamicDisposables.push(starMat);

      const starObj = new THREE.Points(starGeo, starMat);
      starObj.frustumCulled = false;
      starObj.renderOrder = 2;
      root.add(starObj);

      // 3. Lightweight Invisible Raycast Proxy Sphere (Layer 1 only for zero-overhead hover/click)
      const hitMesh = new THREE.Mesh(hitSphereGeo, hitMat);
      hitMesh.position.set(
        item.centroidDir.x * CONSTELLATION_SHELL_RADIUS,
        item.centroidDir.y * CONSTELLATION_SHELL_RADIUS,
        item.centroidDir.z * CONSTELLATION_SHELL_RADIUS
      );
      const hitRadius = THREE.MathUtils.clamp(
        Math.sin(item.angularRadiusRad) * CONSTELLATION_SHELL_RADIUS * 0.95,
        14,
        34
      );
      hitMesh.scale.setScalar(hitRadius);
      hitMesh.layers.set(1);
      hitMesh.userData = { constellationId: item.def.id };
      root.add(hitMesh);
      hitMeshes.push(hitMesh);

      entries.push({
        id: item.def.id,
        centroidDir: new THREE.Vector3(item.centroidDir.x, item.centroidDir.y, item.centroidDir.z),
        horizonVisibility: item.horizonVisibility,
        lineMat,
        starMat,
        lineObj,
        starObj,
        hitMesh,
      });
    }
  };

  const updateVisuals: ConstellationLayerHandles['updateVisuals'] = ({
    time,
    visibilityAlpha,
    nightFactor,
    cloudCover,
    hoveredId,
    selectedId,
    cameraForward,
  }) => {
    const active = visibilityAlpha > 0.005;
    root.visible = active;
    if (!active) return;

    // Luminous & delicate at night; subtle ethereal observatory chart lines when enabled in daylight
    const skyContrast = THREE.MathUtils.lerp(0.42, 1.0, nightFactor);
    const cloudAttenuation = THREE.MathUtils.lerp(1.0, 0.56, THREE.MathUtils.clamp(cloudCover, 0, 1));

    for (const entry of entries) {
      const isFocused = entry.id === selectedId || entry.id === hoveredId;
      const viewDot = entry.centroidDir.dot(cameraForward);
      // Constellations aligned near the user's current view subtly come into crisp focus
      const gazeBoost = THREE.MathUtils.smoothstep(viewDot, 0.45, 0.94);

      const targetHighlight = entry.id === selectedId ? 1.0 : entry.id === hoveredId ? 0.85 : 0.0;
      const prevHighlight = entry.lineMat.uniforms.uHighlight.value as number;
      const nextHighlight = THREE.MathUtils.lerp(prevHighlight, targetHighlight, 0.55);

      const baseLineOpacity =
        (0.20 + gazeBoost * 0.24 + nextHighlight * 0.52) *
        skyContrast *
        cloudAttenuation *
        entry.horizonVisibility *
        visibilityAlpha;

      const baseStarOpacity =
        (0.54 + gazeBoost * 0.36 + nextHighlight * 0.38) *
        THREE.MathUtils.lerp(0.55, 1.0, nightFactor) *
        cloudAttenuation *
        entry.horizonVisibility *
        visibilityAlpha;

      entry.lineMat.uniforms.uOpacity.value = Math.min(0.92, baseLineOpacity);
      entry.lineMat.uniforms.uHighlight.value = nextHighlight;

      entry.starMat.uniforms.uTime.value = time;
      entry.starMat.uniforms.uOpacity.value = Math.min(1.0, baseStarOpacity);
      entry.starMat.uniforms.uHighlight.value = nextHighlight;

      // Boost hit priority softly when focused
      entry.starObj.renderOrder = isFocused ? 3 : 2;
    }
  };

  return {
    root,
    hitMeshes,
    rebuild,
    updateVisuals,
    dispose: () => {
      clearDynamic();
      hitSphereGeo.dispose();
      hitMat.dispose();
    },
  };
}

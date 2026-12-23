import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';

export interface CelestialSystemHandles {
  root: THREE.Group;
  update: (params: {
    time: number;
    dt: number;
    celestialDir: THREE.Vector3;
    isNight: boolean;
    nightFactor: number;
    moonPhase: number;
    cloudCover: number;
    cosmosDepth: number;
    meteorRate: number;
    showSkyGrid: boolean;
  }) => void;
  dispose: () => void;
}

interface MeteorItem {
  active: boolean;
  age: number;
  duration: number;
  startPos: THREE.Vector3;
  velocity: THREE.Vector3;
  length: number;
  cooldown: number;
  mesh: THREE.Line;
  posAttr: THREE.BufferAttribute;
  mat: THREE.LineBasicMaterial;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _phaseLightDir = new THREE.Vector3();

/**
 * Builds authentic, astronomically-proportioned Earth-sky Celestial Objects:
 * - Photographic 3D Phased Moon (true terminator shadow, subtle Earthshine, realistic angular scale & lunar corona)
 * - Pinpoint bright ecliptic planets (Venus & Mars as natural naked-eye stellar points — zero cartoonish oversized planets)
 * - Dynamic 3D Shooting Star / Meteor Shower Pool
 * - Toggleable Celestial Meridian, Altitude & Ecliptic Coordinate Dome Grid
 */
export function createCelestialSystem(textures: ProceduralTexturePack): CelestialSystemHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  root.renderOrder = 1;

  // --- 1. Photographic 3D Phased Moon (natural astronomical angular diameter) ---
  const moonGroup = new THREE.Group();
  const moonGeo = new THREE.SphereGeometry(2.85, 32, 22);
  disposables.push(moonGeo);

  const moonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uAlbedo: { value: textures.moonAlbedo },
      uBump: { value: textures.moonBump },
      uPhaseLight: { value: new THREE.Vector3(0.7, 0.15, 0.7).normalize() },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocalNorm;
      void main() {
        vUv = uv;
        vLocalNorm = normalize(normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uAlbedo;
      uniform sampler2D uBump;
      uniform vec3 uPhaseLight;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vLocalNorm;

      void main() {
        if (uOpacity < 0.01) discard;
        vec3 albedo = texture2D(uAlbedo, vUv).rgb;
        float bump = texture2D(uBump, vUv).r;
        float bumpX = texture2D(uBump, vUv + vec2(0.004, 0.0)).r;
        float bumpY = texture2D(uBump, vUv + vec2(0.0, 0.008)).r;
        vec3 n = normalize(vLocalNorm + vec3((bump - bumpX) * 1.25, (bump - bumpY) * 1.25, 0.0));

        float ndl = dot(n, normalize(uPhaseLight));
        float lit = smoothstep(-0.06, 0.24, ndl);
        // Subtle limb darkening & photographic warm-silver regolith contrast
        float limb = clamp(vLocalNorm.z, 0.0, 1.0);
        vec3 litCol = albedo * vec3(1.02, 1.01, 0.98) * (0.48 + 0.68 * max(0.0, ndl)) * (0.76 + 0.24 * limb);
        vec3 earthshine = albedo * vec3(0.12, 0.18, 0.30) * 0.14;
        vec3 finalCol = mix(earthshine, litCol, lit);

        float alpha = (0.10 + 0.90 * lit) * uOpacity;
        gl_FragColor = vec4(finalCol * 1.06, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
  disposables.push(moonMat);

  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.renderOrder = 2;
  moonGroup.add(moonMesh);

  const moonHaloMat = new THREE.SpriteMaterial({
    map: textures.softGlowTex,
    color: new THREE.Color('#c8dcf8'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(moonHaloMat);
  const moonHalo = new THREE.Sprite(moonHaloMat);
  moonHalo.scale.set(17, 17, 1);
  moonHalo.renderOrder = 1;
  moonGroup.add(moonHalo);
  root.add(moonGroup);

  // --- 2. Natural Naked-Eye Ecliptic Planets (Venus & Mars as crisp bright star-points) ---
  const venusMat = new THREE.SpriteMaterial({
    map: textures.softGlowTex,
    color: new THREE.Color('#fff5df'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(venusMat);
  const venusSprite = new THREE.Sprite(venusMat);
  venusSprite.position.set(-72, 42, -168);
  venusSprite.scale.set(2.4, 2.4, 1);
  root.add(venusSprite);

  const marsMat = new THREE.SpriteMaterial({
    map: textures.softGlowTex,
    color: new THREE.Color('#ffad84'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(marsMat);
  const marsSprite = new THREE.Sprite(marsMat);
  marsSprite.position.set(84, 38, -152);
  marsSprite.scale.set(1.9, 1.9, 1);
  root.add(marsSprite);

  // --- 3. Dynamic 3D Shooting Stars / Meteor Shower Pool ---
  const meteors: MeteorItem[] = [];
  let meteorSeed = 4099;
  const mRand = () => {
    meteorSeed = (meteorSeed * 1664525 + 1013904223) >>> 0;
    return meteorSeed / 4294967296;
  };

  for (let i = 0; i < 6; i++) {
    const arr = new Float32Array(6);
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(arr, 3);
    geo.setAttribute('position', posAttr);
    disposables.push(geo);

    const mat = new THREE.LineBasicMaterial({
      color: i % 2 === 0 ? 0xdcf4ff : 0xfff0d4,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(mat);

    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.visible = false;
    line.renderOrder = 3;
    root.add(line);

    meteors.push({
      active: false,
      age: 0,
      duration: 0.72,
      startPos: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      length: 14,
      cooldown: 0.6 + i * 1.1,
      mesh: line,
      posAttr,
      mat,
    });
  }

  const spawnMeteor = (m: MeteorItem) => {
    const az = -Math.PI * 0.42 + mRand() * Math.PI * 0.84;
    const alt = 0.24 + mRand() * 0.52;
    const r = 176;
    m.startPos.set(
      Math.sin(az) * Math.cos(alt) * r,
      Math.sin(alt) * r,
      -Math.cos(az) * Math.cos(alt) * r
    );
    const dirSign = mRand() > 0.45 ? 1 : -1;
    m.velocity.set(
      dirSign * (42 + mRand() * 32),
      -(26 + mRand() * 22),
      (mRand() - 0.5) * 26
    );
    m.duration = 0.52 + mRand() * 0.42;
    m.length = 11 + mRand() * 12;
    m.age = 0;
    m.active = true;
    m.mesh.visible = true;
  };

  // --- 4. Toggleable Celestial Coordinate Dome Grid ---
  const gridGroup = new THREE.Group();
  const gridRadius = 192;
  const gridLineMat = new THREE.LineBasicMaterial({
    color: 0x7aa4e8,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(gridLineMat);

  const eclipticMat = new THREE.LineBasicMaterial({
    color: 0xe6c47a,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(eclipticMat);

  for (const altDeg of [15, 35, 55, 75]) {
    const altRad = THREE.MathUtils.degToRad(altDeg);
    const y = Math.sin(altRad) * gridRadius;
    const ringR = Math.cos(altRad) * gridRadius;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 72; s++) {
      const a = (s / 72) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * ringR, y, Math.sin(a) * ringR));
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    disposables.push(g);
    gridGroup.add(new THREE.Line(g, gridLineMat));
  }

  for (let m = 0; m < 6; m++) {
    const az = (m / 6) * Math.PI;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 48; s++) {
      const alt = 0.04 + (s / 48) * (Math.PI - 0.08);
      const y = Math.sin(alt) * gridRadius;
      const horiz = Math.cos(alt) * gridRadius;
      pts.push(new THREE.Vector3(Math.sin(az) * horiz, y, -Math.cos(az) * horiz));
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    disposables.push(g);
    gridGroup.add(new THREE.Line(g, gridLineMat));
  }

  const eclipticPts: THREE.Vector3[] = [];
  const tilt = THREE.MathUtils.degToRad(23.5);
  for (let s = 0; s <= 96; s++) {
    const a = (s / 96) * Math.PI * 2;
    const x = Math.cos(a) * gridRadius;
    const y0 = Math.sin(a) * gridRadius;
    const y = y0 * Math.sin(tilt) + gridRadius * 0.22;
    const z = y0 * Math.cos(tilt);
    if (y > 4) {
      eclipticPts.push(new THREE.Vector3(x, y, z));
    }
  }
  if (eclipticPts.length > 2) {
    const eGeo = new THREE.BufferGeometry().setFromPoints(eclipticPts);
    disposables.push(eGeo);
    gridGroup.add(new THREE.Line(eGeo, eclipticMat));
  }
  gridGroup.visible = false;
  root.add(gridGroup);

  let gridAlpha = 0;

  const update: CelestialSystemHandles['update'] = ({
    time,
    dt,
    celestialDir,
    nightFactor,
    moonPhase,
    cloudCover,
    meteorRate,
    showSkyGrid,
  }) => {
    const clearSky = 1.0 - THREE.MathUtils.smoothstep(cloudCover, 0.54, 0.92);

    const moonAlpha = nightFactor * clearSky;
    moonGroup.visible = moonAlpha > 0.015;
    if (moonGroup.visible) {
      moonGroup.position.copy(celestialDir).multiplyScalar(178);
      moonGroup.lookAt(0, 0, 0);
      const phaseAngle = (moonPhase - 0.5) * Math.PI * 2;
      _phaseLightDir.set(Math.sin(phaseAngle), 0.14, Math.cos(phaseAngle)).normalize();
      moonMat.uniforms.uPhaseLight.value.copy(_phaseLightDir);
      moonMat.uniforms.uOpacity.value = moonAlpha;
      moonHaloMat.opacity = moonAlpha * 0.30;
    }

    const planetDotVis = nightFactor * clearSky;
    venusSprite.visible = planetDotVis > 0.03;
    marsSprite.visible = planetDotVis > 0.03;
    if (venusSprite.visible) {
      const glint = 0.88 + 0.12 * Math.sin(time * 2.4);
      venusMat.opacity = planetDotVis * 0.78 * glint;
      marsMat.opacity = planetDotVis * 0.65 * (0.88 + 0.12 * Math.cos(time * 1.9 + 1.3));
    }

    const activeMeteorRate = meteorRate * nightFactor * clearSky;
    for (let i = 0; i < meteors.length; i++) {
      const m = meteors[i];
      if (!m.active) {
        if (activeMeteorRate > 0.08) {
          m.cooldown -= dt * (0.35 + activeMeteorRate * 1.4);
          if (m.cooldown <= 0) {
            spawnMeteor(m);
          }
        }
        continue;
      }

      m.age += dt;
      const t = m.age / m.duration;
      if (t >= 1) {
        m.active = false;
        m.mesh.visible = false;
        m.mat.opacity = 0;
        m.cooldown = 1.8 + mRand() * 4.5;
        continue;
      }

      _tmpVecA.copy(m.startPos).addScaledVector(m.velocity, m.age);
      _tmpVecB.copy(m.velocity).normalize();
      const tailLen = m.length * Math.sin(t * Math.PI);
      const arr = m.posAttr.array as Float32Array;
      arr[0] = _tmpVecA.x;
      arr[1] = _tmpVecA.y;
      arr[2] = _tmpVecA.z;
      arr[3] = _tmpVecA.x - _tmpVecB.x * tailLen;
      arr[4] = _tmpVecA.y - _tmpVecB.y * tailLen;
      arr[5] = _tmpVecA.z - _tmpVecB.z * tailLen;
      m.posAttr.needsUpdate = true;
      m.mat.opacity = Math.sin(t * Math.PI) * 0.88 * activeMeteorRate;
    }

    const targetGrid = showSkyGrid ? 1.0 : 0.0;
    gridAlpha = THREE.MathUtils.damp(gridAlpha, targetGrid, 8.0, Math.min(0.2, dt));
    gridGroup.visible = gridAlpha > 0.01;
    if (gridGroup.visible) {
      gridLineMat.opacity = gridAlpha * (0.12 + nightFactor * 0.10);
      eclipticMat.opacity = gridAlpha * (0.24 + nightFactor * 0.20);
    }
  };

  return {
    root,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

import * as THREE from 'three';

/**
 * Shared procedural 3D studio kit — zero external textures or assets.
 *
 * Supplies reusable soft radial particle sprites (eliminating square GL points),
 * architectural radial-fade stage floors, soft Fresnel-faded light beams, and
 * procedural material helpers shared across the world shell and chapter scenes.
 */

let cachedDiscTexture: THREE.CanvasTexture | null = null;
let cachedGlowTexture: THREE.CanvasTexture | null = null;
let cachedRingTexture: THREE.CanvasTexture | null = null;

/** Crisp soft-edged circle sprite — replaces ugly square WebGL Points everywhere. */
export function getSoftDiscTexture(): THREE.CanvasTexture {
  if (cachedDiscTexture) return cachedDiscTexture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.34)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedDiscTexture = tex;
  return tex;
}

/** Wide Gaussian bloom-like glow sprite for stars, beacons, and signal pulses. */
export function getGlowOrbTexture(): THREE.CanvasTexture {
  if (cachedGlowTexture) return cachedGlowTexture;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.88)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.06)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedGlowTexture = tex;
  return tex;
}

/** Crisp soft ring sprite for ground halos / radar pings. */
export function getSoftRingTexture(): THREE.CanvasTexture {
  if (cachedRingTexture) return cachedRingTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.28, size / 2, size / 2, size * 0.5);
  g.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.05)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.2)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedRingTexture = tex;
  return tex;
}

/**
 * Volumetric-feeling soft light cone/pillar shader material.
 * Fades smoothly to zero along grazing edges (pow(abs(N·V), edgePow)) AND
 * vertically along UV.y so light beams never look like solid plastic cylinders.
 */
export function createVolumetricBeamMaterial(options: {
  color: string;
  opacity?: number;
  edgePower?: number;
  topFade?: number;
  bottomFade?: number;
  additive?: boolean;
}): THREE.ShaderMaterial {
  const {
    color,
    opacity = 0.45,
    edgePower = 1.9,
    topFade = 1.6,
    bottomFade = 0.14,
    additive = true,
  } = options;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uEdgePower: { value: edgePower },
      uTopFade: { value: topFade },
      uBottomFade: { value: bottomFade },
      uPulse: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uEdgePower;
      uniform float uTopFade;
      uniform float uBottomFade;
      uniform float uPulse;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float facing = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edge = pow(clamp(facing, 0.0, 1.0), uEdgePower);
        float bottom = smoothstep(0.0, max(uBottomFade, 0.001), vUv.y);
        float top = pow(clamp(1.0 - vUv.y, 0.0, 1.0), uTopFade);
        float alpha = edge * bottom * top * uOpacity * uPulse;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor * (1.0 + edge * 0.45), alpha);
      }
    `,
  });
}

export interface StageFloorHandle {
  mesh: THREE.Mesh;
  applyTheme: (theme: 'light' | 'dark') => void;
}

/**
 * Architectural studio floor with smooth radial fade, dual-scale hairline grid,
 * and subtle center stage glow — replaces harsh GridHelper wireframes.
 */
export function createStageFloor(radius = 24, y = -0.35): StageFloorHandle {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMinor: { value: new THREE.Color('#273240') },
      uMajor: { value: new THREE.Color('#47586c') },
      uAccent: { value: new THREE.Color('#e8a33d') },
      uBase: { value: new THREE.Color('#0f141b') },
      uRadius: { value: radius },
      uOpacity: { value: 0.9 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMinor;
      uniform vec3 uMajor;
      uniform vec3 uAccent;
      uniform vec3 uBase;
      uniform float uRadius;
      uniform float uOpacity;
      varying vec3 vWorldPos;

      float gridLine(vec2 p, float stepSize, float width) {
        vec2 coord = p / stepSize;
        vec2 g = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), 0.0001);
        float line = min(g.x, g.y);
        return 1.0 - smoothstep(0.0, width, line);
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        float dist = length(xz);
        float radial = 1.0 - smoothstep(uRadius * 0.28, uRadius * 0.96, dist);
        if (radial <= 0.002) discard;

        float minor = gridLine(xz, 1.0, 1.25);
        float major = gridLine(xz, 4.0, 1.65);

        // Subtle radial stage ring framing the hero diorama
        float ring = exp(-pow((dist - uRadius * 0.42) * 1.1, 2.0)) * 0.25;
        float centerPool = exp(-pow(dist / (uRadius * 0.34), 2.0)) * 0.35;

        vec3 col = uBase;
        col = mix(col, uMinor, minor * 0.55);
        col = mix(col, uMajor, major * 0.8);
        col += uAccent * (ring * 0.35 + centerPool * 0.05);

        float alpha = radial * (0.28 + minor * 0.24 + major * 0.38 + ring * 0.25) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const geometry = new THREE.CircleGeometry(radius, 72);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = y;
  mesh.name = 'studio-stage-floor';

  const applyTheme = (theme: 'light' | 'dark') => {
    const light = theme === 'light';
    material.uniforms.uBase.value.set(light ? '#dde2e7' : '#0f141c');
    material.uniforms.uMinor.value.set(light ? '#b3bcc7' : '#24303e');
    material.uniforms.uMajor.value.set(light ? '#8895a5' : '#43556b');
    material.uniforms.uAccent.value.set(light ? '#b46a12' : '#e8a33d');
    material.uniforms.uOpacity.value = light ? 0.65 : 0.9;
  };

  return { mesh, applyTheme };
}

/** Deterministic fast PRNG for procedural props. */
export function makeSeededRandom(seedInit: number): () => number {
  let seed = Math.abs(Math.floor(seedInit)) % 2147483647 || 1337;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** Safely dispose all geometries, materials, and non-shared textures inside a subtree. */
export function disposeSubtree(root: THREE.Object3D): void {
  const sharedTextures = new Set<THREE.Texture | null>([
    cachedDiscTexture,
    cachedGlowTexture,
    cachedRingTexture,
  ]);
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (!obj.geometry.userData?.shared) obj.geometry.dispose();
      const mat = obj.material as THREE.Material | THREE.Material[];
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        if (m.userData?.shared) continue;
        const anyMat = m as THREE.MeshLambertMaterial;
        for (const tex of [anyMat.map, anyMat.normalMap, anyMat.emissiveMap, anyMat.bumpMap]) {
          if (tex && !tex.userData?.shared && !sharedTextures.has(tex)) tex.dispose();
        }
        m.dispose();
      }
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
    } else if (obj instanceof THREE.Sprite) {
      if (obj.material.map && !obj.material.map.userData?.shared && !sharedTextures.has(obj.material.map)) {
        obj.material.map.dispose();
      }
      obj.material.dispose();
    }
  });
}

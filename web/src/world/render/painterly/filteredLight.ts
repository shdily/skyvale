import * as THREE from 'three';
import { extractGlow, kawase, screenVertex, solarDisc, sunScatter } from './lightKernels';
import { scatterNoise } from './scatterNoise';
import { worldUniforms } from './worldUniforms';
import { compilePages } from './warmupMeshes';

type Inputs = Record<string, THREE.IUniform> & {
  uSize: THREE.IUniform<THREE.Vector2>;
  uGlow: THREE.IUniform<boolean>;
  uSunUv: THREE.IUniform<THREE.Vector3>;
  uBloom: THREE.IUniform<THREE.Vector2>;
};

// A small world-space volume wraps around the eye. Its far boundary fades
// before wrapping. Draw into the last half-size HDR pass, preserving the
// depth guide in alpha and avoiding another scene submission or depth copy.
function backlitPollen(inputs: Inputs, rays: THREE.Texture) {
  const air = worldUniforms();
  const travel = new THREE.Vector2(), eye = new THREE.Vector3(), vp = new THREE.Matrix4();
  let last = air.uNow.value;
  const positions = new Float32Array(512 * 3);
  let seed = 8195;
  for (let i = 0; i < positions.length; i++) {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    positions[i] = seed / 4294967296;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const material = new THREE.ShaderMaterial({
    name: 'Backlit pollen', glslVersion: THREE.GLSL3, toneMapped: false,
    transparent: true, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
    depthTest: false, depthWrite: false,
    uniforms: {
      ...inputs, tRays: { value: rays }, uNow: air.uNow, uTravel: { value: travel },
      uEye: { value: eye }, uWorldToClip: { value: vp },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uWorldToClip;
      uniform vec3 uEye, uSunUv;
      uniform vec2 uSize, uTravel;
      uniform float uNow;
      uniform sampler2D tRays;
      out float vLight;
      void main() {
        float phase = position.z*62.83 + uNow*(.47 + position.y*.28);
        vec3 p = position*32.;
        p.xz += uTravel + .24*vec2(cos(phase),sin(phase*.81));
        p.y += .39*sin(phase*.63);
        vec3 rel = mod(p-uEye+16.,32.)-16.;
        vec4 clip = uWorldToClip * vec4(uEye+rel,1.);
        gl_Position = clip;
        gl_PointSize = clamp((.009+.011*position.x)*uSize.y/max(clip.w,1.),1.4,4.5);
        vec2 uv = .5 + .5*clip.xy/max(clip.w,.001);
        float light = textureLod(tRays,uv,0.).r * uSunUv.z;
        float fade = smoothstep(.8,3.,clip.w) * (1.-smoothstep(11.,16.,length(rel)));
        vLight = light * fade * (1.6+.6*sin(phase));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform vec3 uSunCol;
      in float vLight;
      out vec4 outC;
      void main() {
        vec2 dims = ceil(vec2(textureSize(tDepth,0))*.5);
        if (gl_FragCoord.z > textureLod(tDepth,gl_FragCoord.xy/dims,0.).r) discard;
        vec2 p = 2.*gl_PointCoord-1.;
        float core = max(0.,1.-dot(p,p));
        outC = vec4(uSunCol * vec3(1.,.9,.58) * (vLight*core*core),0.);
      }
    `,
  });
  const points = new THREE.Points(geometry,material);
  points.frustumCulled = false;
  return {
    points,
    update(camera: THREE.Camera) {
      const now = air.uNow.value, wind = air.uWind.value;
      const dt = THREE.MathUtils.clamp(now-last,0,.1) * wind.z * .45;
      last = now;
      travel.set((travel.x+wind.x*dt)%32,(travel.y+wind.y*dt)%32);
      eye.setFromMatrixPosition(camera.matrixWorld);
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

export function createFilteredLight(
  renderer: THREE.WebGLRenderer, flat: THREE.Camera, geometry: THREE.PlaneGeometry, inputs: Inputs,
) {
  const air = worldUniforms();
  const size = inputs.uSize.value;
  const noise = scatterNoise();
  const surfaces: { target: THREE.WebGLRenderTarget; divisor: number }[] = [];
  const extent = (n: number, d: number) => d ? Math.max(1,Math.ceil(n/d)) : 1;
  function surface(name: string, divisor: number, format: THREE.PixelFormat = THREE.RGBAFormat) {
    const target = new THREE.WebGLRenderTarget(extent(size.x,divisor),extent(size.y,divisor),{
      format, type: divisor ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    target.texture.name = name;
    surfaces.push({target,divisor});
    return target;
  }
  const disc = surface('Solar transmission',0,THREE.RedFormat);
  // Some mobile half-float implementations only render to RGBA16F. The
  // fallback retains the same two data channels at the same precision.
  const dual = renderer.extensions.has('EXT_color_buffer_float');
  const rays = surface('Sun scatter',4,dual ? THREE.RGFormat : THREE.RGBAFormat);
  const near = surface('Bloom 1/2',2), mid = surface('Bloom 1/4',4), far = surface('Bloom 1/8',8);
  const pollen = backlitPollen(inputs,rays.texture);
  const materials: THREE.ShaderMaterial[] = [];
  function pass(target: THREE.WebGLRenderTarget, fragmentShader: string,
                source?: THREE.WebGLRenderTarget, up = false) {
    const uniforms: Record<string,THREE.IUniform> = { ...inputs };
    if (source) uniforms.tLayer = {value: source.texture};
    if (target === rays) {
      uniforms.tNoise = {value: noise};
      uniforms.tSolar = {value: disc.texture};
    }
    const material = new THREE.ShaderMaterial({
      name: target.texture.name + (up ? ' up' : ''),
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: screenVertex, fragmentShader, defines: up ? { KAWASE_UP: 1 } : {},
      uniforms,
    });
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geometry,material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    materials.push(material);
    return {scene,target};
  }
  const mask = pass(disc,solarDisc), scatter = pass(rays,sunScatter);
  const bright = pass(near,extractGlow), down1 = pass(mid,kawase,near), down2 = pass(far,kawase,mid);
  const up1 = pass(mid,kawase,far,true), up2 = pass(near,kawase,mid,true);
  up2.scene.add(pollen.points);
  // The Kawase materials share programs, but their targets and sampler
  // bindings are distinct. Allocate the last level before the first frame.
  const programs = [mask,scatter,bright,down1,down2,up1,up2];
  function draw(step: typeof mask) {
    renderer.setRenderTarget(step.target);
    renderer.render(step.scene,flat);
  }
  const tRays: THREE.IUniform<THREE.Texture | null> = {value:null};
  const tGlow: THREE.IUniform<THREE.Texture | null> = {value:null};
  function release() { for (const {target} of surfaces) target.dispose(); }
  return {
    tRays, tGlow,
    *prepareProgramSteps() {
      for (const {scene,target} of programs) yield* compilePages(renderer,flat,scene,target);
    },
    *preparePixels() {
      // Compile alone does not exercise a driver's half-float attachments.
      // Use the existing filter targets; never allocate another phone-sized
      // chain. The first real frame overwrites every texel of each pass.
      for (const step of programs) {
        const {target} = step;
        const prior = renderer.getRenderTarget();
        const scissor = target.scissor.clone(), clipped = target.scissorTest;
        try {
          target.scissor.set(0,0,Math.min(2,target.width),Math.min(2,target.height));
          target.scissorTest = true;
          draw(step);
        } finally {
          target.scissor.copy(scissor);
          target.scissorTest = clipped;
          renderer.setRenderTarget(prior);
        }
        yield;
      }
    },
    preparePrograms() {
      const previous = renderer.getRenderTarget();
      try {
        for (const {scene,target} of programs) {
          renderer.setRenderTarget(target);
          renderer.compile(scene,flat);
        }
      } finally { renderer.setRenderTarget(previous); }
    },
    setSize() {
      for (const {target,divisor} of surfaces) {
        target.setSize(extent(size.x,divisor),extent(size.y,divisor));
      }
    },
    render(camera: THREE.Camera) {
      const shafts = inputs.uSunUv.value.z > 0;
      const bloom = inputs.uGlow.value;
      tRays.value = shafts ? rays.texture : null;
      tGlow.value = bloom ? near.texture : null;
      if (shafts) { draw(mask); draw(scatter); }
      if (bloom) {
        const dusk = air.uDusk.value, night = air.uNight.value;
        const wet = air.uWetnessAmount.value * air.uHighland.value;
        // A softer knee picks up the amber and cyan inlays at twilight and
        // the specular streaks of wet paving without blooming diffuse stone.
        inputs.uBloom.value.set(Math.max(.93,1.32-.19*dusk-.26*night-.17*wet),
                                .225+.076*dusk+.047*night+.10*wet);
        pollen.points.visible = shafts;
        if (shafts) pollen.update(camera);
        draw(bright); draw(down1); draw(down2); draw(up1); draw(up2);
      }
    },
    release,
    dispose() {
      release();
      noise.dispose();
      pollen.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

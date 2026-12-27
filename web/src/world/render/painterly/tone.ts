// Small Magic v2.2.1, src/page.js, MIT, Copyright (c) 2026 Patch.
// The normal world view: shafts, highlight bleed and the final display transform.
import * as THREE from 'three';
import { edgeResolve, handheldSurface } from './handheld';
import { WarmupMeshes } from './warmupMeshes';

const fragmentShader = /* glsl */ `
  precision highp float;
  uniform sampler2D tDrawn, tDepth;
  uniform vec3 uSunUv, uSunCol;
  uniform vec2 uSize;
  uniform vec2 uSolarClip;
  uniform bool uGlow;
  in vec2 vUv;
  out vec4 outC;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  #ifdef RESOLVE_CONTOURS
    ${edgeResolve}
  #endif
  void main() {
    vec2 centreUv=clamp(vUv,vec2(.002),vec2(.998));
    vec3 c = textureLod(tDrawn, centreUv, 0.0).rgb;
    #ifdef RESOLVE_CONTOURS
      c=resolveContour(centreUv,c);
    #endif
    if (uSunUv.z > 0.0) {
      vec2 asp = vec2(uSize.x / uSize.y, 1.0), to = uSunUv.xy - vUv;
      float acc = 0.0, j = hash(gl_FragCoord.xy);
      // The depth taps are equally spaced. Start nearest the sun and
      // multiply by the same falloff per step, including offscreen taps.
      // This avoids 24 lengths and exponentials per pixel and never needs
      // a growing exponential when the projected sun is far offscreen.
      float interval = length(to * asp) * (3.2 / 24.0);
      float weight = exp(-interval * (1.0 - j));
      float decay = exp(-interval);
      for (int i = 23; i >= 0; --i) {
        vec2 uv = vUv + to * ((float(i) + j) / 24.0);
        if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
          acc += step(0.9999999, textureLod(tDepth, uv, 0.0).r) * weight;
        }
        weight *= decay;
      }
      float beam = 1.;
      if (uSolarClip.x > 0.) {
        // A roof, a tree crown and a thick cloud all occult the light
        // source. A narrow limb stays visible while the disc leaves frame.
        vec2 edge = min(uSunUv.xy,1.-uSunUv.xy)*asp;
        float disc = smoothstep(-.046,.046,min(edge.x,edge.y));
        vec2 centre = clamp(uSunUv.xy,vec2(0.),vec2(1.));
        float occlusion = textureLod(tDrawn,centre,max(1.,log2(.026*uSize.y))).a;
        // Stop scattering at the first opaque surface on the viewing ray.
        float z = textureLod(tDepth,vUv,0.).r;
        float range = uSolarClip.x / max(1.-z*(1.-uSolarClip.x/uSolarClip.y),1.e-6);
        beam = disc * clamp(1.-occlusion,0.,1.) * (1.-exp(-range*.027));
      }
      c += uSunCol * (acc / 24.0) * uSunUv.z * 0.5 * beam;
    }
    if (uGlow) {
      vec3 glow = vec3(0.0);
      for (int i = 2; i <= 6; i++) glow += max(textureLod(tDrawn, vUv, float(i)).rgb - 0.95, 0.0) * (i < 4 ? 0.14 : 0.22);
      c += glow * 0.66;
    }
    c *= 1.08;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Give the brightest pigments a shoulder. Preserve the lighter strokes
    // on a lit cloud or a flame instead of clipping each channel to white.
    c = mix(vec3(l), c, 1.095) * (1.0 + .042*l) / (1.0 + .64*l);
    float peak = max(c.r,max(c.g,c.b));
    float excess = max(0.,peak-.77);
    c *= 1.-(excess*excess)/((excess+.24)*max(peak,.77));
    // A self-luminous core still reads hotter than a reflective surface.
    c = mix(c,vec3(1.),.9*smoothstep(1.18,4.7,l));
    c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
    // a little more depth in the darks, and the corners eased
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.38);
    c += vec3(.007,.022,.046) * (1.-smoothstep(.0,.26,l));
    vec2 centre = vUv - .5;
    float r2 = dot(centre,centre);
    c *= 1.0 - .67*r2*r2;
    outC = vec4(c, 1.0);
  }
`;

export function createPainterlyOutput(
  renderer: THREE.WebGLRenderer,
  world: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialSun: THREE.Vector3,
  outdoorSky?: THREE.Object3D,
) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  // Rendering the reflection re-enters WebGLRenderer.render. Synchronize
  // the world once here so the mirror can reuse the same animated pose.
  // Preserve the normal scene policy for other passes and external tools.
  let drawOutdoor: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void =
    (r, scene, view) => r.render(scene, view);
  function drawWorld() {
    if (!world.matrixWorldAutoUpdate) { renderer.render(world,camera); return; }
    const changed = world.matrixWorldNeedsUpdate;
    world.updateWorldMatrix(false,false);
    world.matrixWorldNeedsUpdate=false;
    for(const root of world.children){
      if(!root.visible){
        if(changed) root.matrixWorldNeedsUpdate=true;
        continue;
      }
      if(!changed && root.userData.fixedLandscape && !root.matrixWorldNeedsUpdate) continue;
      root.updateMatrixWorld(changed);
    }
    world.matrixWorldAutoUpdate=false;
    try { drawOutdoor(renderer,world,camera); }
    finally { world.matrixWorldAutoUpdate=true; }
  }
  // Keep the existing multisample allocation limit for oversize photo captures.
  // Mobile drivers can expose 4x MSAA on the canvas but fewer samples on
  // RGBA16F. Require a common count for both renderbuffer attachments.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const counts = (format: number) =>
    (gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? []) as Int32Array;
  const colour = counts(gl.RGBA16F), depth = counts(gl.DEPTH_COMPONENT24);
  const supported = Math.max(0, ...colour.filter(n => n <= 4 && depth.includes(n)));
  // Do not allocate a second, 4x multisampled copy of a 3.6 MP HDR frame
  // on a phone. Its colour + depth buffers alone consume another 165 MiB.
  const nativeContours = handheldSurface();
  const samples = () => !nativeContours && size.x * size.y <= 16500000 ? supported : 0;
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    samples: samples(),
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType),
  });
  const sun = initialSun.clone().normalize();
  let sunVisibility = 1;
  const dayRay = new THREE.Color('#fff0d2');
  const duskRay = new THREE.Color('#ffc380');
  const projected = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const uniforms = {
    tDrawn: { value: target.texture },
    tDepth: { value: target.depthTexture },
    uSunUv: { value: new THREE.Vector3() },
    uSunCol: { value: dayRay.clone() },
    uSize: { value: size },
    uSolarClip: { value: new THREE.Vector2() },
    uGlow: { value: true },
  };
  const material = new THREE.ShaderMaterial({
    defines: nativeContours ? { RESOLVE_CONTOURS: 1 } : {},
    uniforms, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    toneMapped: false,
    vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  // Three r170 uploads the attributes of a visible mesh before checking
  // material visibility. A non-rendering proxy on the display pass stages
  // one geometry per frame without a new shader, framebuffer or draw.
  // Its geometry is borrowed and still owned by the settlement.
  const pending: THREE.BufferGeometry[] = [];
  const stagingPaint = new THREE.MeshBasicMaterial({ visible: false });
  const staging = new THREE.Mesh<THREE.BufferGeometry>(quad.geometry, stagingPaint);
  staging.frustumCulled = false;

  const flat = new THREE.Camera();
  let plainDepth: THREE.MeshDepthMaterial | undefined;
  let lesson: {scene:THREE.Scene; camera:THREE.PerspectiveCamera} | undefined;
  return {
    stageVertices(geometry: THREE.BufferGeometry) { pending.push(geometry); },
    setOutdoorPass(draw: typeof drawOutdoor) { drawOutdoor = draw; },
    setLesson(view?: typeof lesson) { lesson = view; },
    set glowEnabled(enabled: boolean) { uniforms.uGlow.value = enabled; },
    setSun(direction: THREE.Vector3, layers: THREE.Vector4, moonlight=0) {
      sun.copy(direction).normalize();
      // Extra optical path through the low coastal air. Only the in-scattered
      // shafts change; the HDR scene and its display transform stay intact.
      const path = 1 / Math.max(.08, sun.y) - 1;
      sunVisibility = THREE.MathUtils.clamp(1 - layers.y - layers.z - layers.w, 0, 1)
        * Math.exp(-.52 * path * layers.x) * (1-moonlight);
      uniforms.uSunCol.value.copy(dayRay).lerp(duskRay, layers.x);
    },
    // Three r170 compiles the PCF depth pass without scene fog. Include
    // normal, instanced, and instance-colour casters in the same light set.
    prepareShadows(lights: THREE.Light[], foliage: THREE.Material) {
      if (plainDepth) return;
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.BackSide });
      plainDepth = depth;
      const geometry = new THREE.BufferGeometry();
      const probes: THREE.Mesh[] = [new THREE.Mesh(geometry, depth)];
      for (const caster of [depth, foliage]) {
        const tinted = new THREE.InstancedMesh(geometry, caster, 1);
        tinted.setColorAt(0, new THREE.Color(0xffffff));
        probes.push(tinted, new THREE.InstancedMesh(geometry, caster, 1));
      }
      try {
        this.prepareRoots([...lights, ...probes], null);
      } finally {
        for (const mesh of probes) if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
        geometry.dispose();
      }
    },
    // Compile with the pending roots' lights and the actual HDR output format.
    // These are borrowed roots. Do not reparent them or touch world visibility.
    prepareRoots(roots: THREE.Object3D[], fog: THREE.Scene["fog"] = world.fog) {
      const room = new THREE.Scene();
      room.fog = fog;
      room.children.push(...roots);
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.compile(new WarmupMeshes(room), camera, room);
      } finally {
        renderer.setRenderTarget(previous);
        room.children.length = 0;
      }
    },
    preparePrograms() {
      renderer.setRenderTarget(target);
      renderer.compile(new WarmupMeshes(world), camera, world);
      renderer.setRenderTarget(null);
      renderer.compile(stage, flat);
    },
    setSize() {
      renderer.getDrawingBufferSize(size);
      target.samples = samples();
      target.setSize(size.x, size.y);
    },
    // The next setRenderTarget uploads fresh attachments. Retain the same
    // texture objects so the shader uniforms continue pointing at them.
    releaseTargets() { target.dispose(); },
    render() {
      camera.updateWorldMatrix(true, false);
      camera.getWorldDirection(forward);
      const facing = forward.dot(sun);
      projected.copy(camera.position).addScaledVector(sun, 1000).project(camera);
      // Read the active dome at presentation time. A prepared portal, an
      // indoor weather update or a duel must not re-enable outdoor sun.
      const direct = !outdoorSky || (outdoorSky.visible && outdoorSky.parent !== null &&
        // The shaft mask is zero beyond a .046 UV radius, including
        // the horizontal aspect correction. Keep a small rounding guard.
        camera.layers.test(outdoorSky.layers) && Math.abs(projected.x) < 1.10 &&
        (Math.abs(projected.x) - 1) * size.x < .093 * size.y && Math.abs(projected.y) < 1.093);
      if (outdoorSky) uniforms.uSolarClip.value.set(camera.near,camera.far);
      uniforms.uSunUv.value.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5,
        !lesson && direct && facing > 0 ? Math.min(1, facing * 1.6) * sunVisibility : 0);
      // Only the light shafts sample scene depth. Skip the 4x depth
      // resolve when there is no beam, without changing MSAA or colour.
      target.resolveDepthBuffer = uniforms.uSunUv.value.z > 0;
      renderer.setRenderTarget(target);
      if (lesson) renderer.render(lesson.scene, lesson.camera);
      else drawWorld();
      renderer.setRenderTarget(null);
      if (!pending.length) {
        renderer.render(stage, flat);
        return;
      }
      staging.geometry = pending.shift()!;
      stage.add(staging);
      try { renderer.render(stage, flat); }
      finally {
        stage.remove(staging);
        staging.geometry = quad.geometry;
      }
    },
    dispose() {
      pending.length = 0;
      stagingPaint.dispose();
      plainDepth?.dispose();
      quad.geometry.dispose();
      material.dispose();
      target.dispose();
    },
  };
}

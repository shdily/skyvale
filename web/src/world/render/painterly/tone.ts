// Small Magic v2.2.1, src/page.js, MIT, Copyright (c) 2026 Patch.
// The normal world view: shafts, highlight bleed and the final display transform.
import * as THREE from 'three';
import { handheldSurface } from './handheld';
import { compilePages, WarmupMeshes } from './warmupMeshes';
import { outdoorUploads, VertexWarmup } from './vertexWarmup';
import { SceneTextures } from './textureWarmup';
import { PipelineWarmup } from './pipelineWarmup';
import { createFilteredLight } from './filteredLight';
import { filmOutput, screenVertex } from './lightKernels';
import { worldUniforms } from './worldUniforms';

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
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType),
  });
  const sun = initialSun.clone().normalize();
  let sunVisibility = 1;
  const dayRay = new THREE.Color('#fff0d2');
  const duskRay = new THREE.Color('#ffc380');
  const projected = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const air = worldUniforms();
  const inputs = {
    tDrawn: { value: target.texture },
    tDepth: { value: target.depthTexture },
    uSunUv: { value: new THREE.Vector3() },
    uSunCol: { value: dayRay.clone() },
    uSize: { value: size },
    uSolarClip: { value: new THREE.Vector2() },
    uHasSky: { value: Boolean(outdoorSky) },
    uBloom: { value: new THREE.Vector2() },
    uGlow: { value: true },
  };
  const flat = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2,2);
  const filters = createFilteredLight(renderer,flat,geometry,inputs);
  const uniforms = { ...inputs, tRays: filters.tRays, tGlow: filters.tGlow };
  const material = new THREE.ShaderMaterial({
    defines: nativeContours ? { RESOLVE_CONTOURS: 1 } : {},
    uniforms, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    toneMapped: false,
    vertexShader: screenVertex, fragmentShader: filmOutput,
  });
  const quad = new THREE.Mesh(geometry,material);
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  const uploads = new VertexWarmup(renderer);
  const pipelines = new PipelineWarmup(renderer, world, camera, target, nativeContours);
  const shadowVariants: THREE.MeshDepthMaterial[] = [];
  let shadowMapProbe: THREE.Texture | undefined;
  let lesson: {scene:THREE.Scene; camera:THREE.PerspectiveCamera} | undefined;
  return {
    stageVertices(geometry: THREE.BufferGeometry) { return uploads.stage(geometry); },
    setOutdoorPass(draw: typeof drawOutdoor) { drawOutdoor = draw; },
    setLesson(view?: typeof lesson) { lesson = view; },
    set glowEnabled(enabled: boolean) { uniforms.uGlow.value = enabled; },
    setSun(direction: THREE.Vector3, layers: THREE.Vector4, moonlight=0) {
      sun.copy(direction).normalize();
      // Extra optical path through the low coastal air. Only the in-scattered
      // shafts change; the HDR scene and its display transform stay intact.
      const path = 1 / Math.max(.08, sun.y) - 1;
      sunVisibility = THREE.MathUtils.clamp(1 - layers.y - layers.z - layers.w, 0, 1)
        * Math.exp(-.16 * path * layers.x) * (.54+.80*layers.x) * (1-moonlight);
      uniforms.uSunCol.value.copy(dayRay).lerp(duskRay, layers.x);
    },
    // Three r170 compiles the PCF depth pass without scene fog. Include
    // normal, instanced, and instance-colour casters in the same light set.
    prepareShadows(lights: THREE.Light[], foliage: THREE.Material) {
      if (shadowVariants.length) return;
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.BackSide });
      const both = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      // ShadowMap copies the visible material's map, even with no alpha test.
      // Retain program owners until teardown. The placeholder is never drawn.
      shadowMapProbe = new THREE.Texture();
      const mapped = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking,
        side:THREE.BackSide, map:shadowMapProbe });
      // Double-sided glTF surfaces keep DoubleSide in r170 PCF, unlike
      // single-sided surfaces whose winding the shadow map reverses.
      const mappedBoth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking,
        side:THREE.DoubleSide, map:shadowMapProbe });
      const earlyFront = new THREE.MeshDepthMaterial({side:THREE.FrontSide});
      const earlyBoth = new THREE.MeshDepthMaterial({side:THREE.DoubleSide});
      shadowVariants.push(depth,both,mapped,mappedBoth,earlyFront,earlyBoth);
      const geometry = new THREE.BufferGeometry();
      const probes: THREE.Mesh[] = [
        new THREE.Mesh(geometry,depth), new THREE.Mesh(geometry,both),
        new THREE.BatchedMesh(1,3,3,depth), new THREE.BatchedMesh(1,3,3,both),
        new THREE.SkinnedMesh(geometry,depth), new THREE.SkinnedMesh(geometry,mapped),
        new THREE.SkinnedMesh(geometry,mappedBoth),
      ];
      for (const caster of [depth, foliage]) {
        const tinted = new THREE.InstancedMesh(geometry, caster, 1);
        tinted.setColorAt(0, new THREE.Color(0xffffff));
        probes.push(tinted, new THREE.InstancedMesh(geometry, caster, 1));
      }
      try {
        this.prepareRoots([...lights, ...probes], null);
        // The opaque depth prepass uses the actual HDR target and scene fog.
        this.prepareRoots([...lights,new THREE.Mesh(geometry,earlyFront),new THREE.Mesh(geometry,earlyBoth)]);
      } finally {
        for (const mesh of probes) {
          if (mesh instanceof THREE.InstancedMesh || mesh instanceof THREE.BatchedMesh) mesh.dispose();
        }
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
    *prepareDistrict(root: THREE.Group) {
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        yield* compilePages(renderer, camera, world, target, root);
      }
    },
    *prepareProgramSteps() {
      const textures = new SceneTextures();
      const queueVertices = outdoorUploads(uploads,nativeContours);
      yield* compilePages(renderer, camera, world, target, world, node => {
        queueVertices(node);
        textures.collect(node);
      });
      yield* filters.prepareProgramSteps();
      yield* compilePages(renderer, flat, stage, null);
      yield* textures.prepare(renderer);
      pipelines.start(shadowVariants);
    },
    preparePrograms() {
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.compile(new WarmupMeshes(world), camera, world);
        filters.preparePrograms();
        renderer.setRenderTarget(null);
        renderer.compile(stage, flat);
      } finally { renderer.setRenderTarget(previous); }
    },
    setSize() {
      renderer.getDrawingBufferSize(size);
      target.samples = samples();
      target.setSize(size.x, size.y);
      filters.setSize();
    },
    // The next setRenderTarget uploads fresh attachments. Retain the same
    // texture objects so the shader uniforms continue pointing at them.
    releaseTargets() { target.dispose(); filters.release(); },
    render() {
      // Camera.getWorldDirection already updates its world matrix in r170.
      camera.getWorldDirection(forward);
      const facing = forward.dot(sun);
      if (facing > 0) projected.setFromMatrixPosition(camera.matrixWorld).addScaledVector(sun,1000).project(camera);
      else projected.set(0,0,0);
      // Read the active dome at presentation time. A prepared portal, an
      // indoor weather update or a duel must not re-enable outdoor sun.
      const direct = !outdoorSky || (outdoorSky.visible && outdoorSky.parent !== null &&
        // The shaft mask is zero beyond a .046 UV radius, including
        // the horizontal aspect correction. Keep a small rounding guard.
        camera.layers.test(outdoorSky.layers) && Math.abs(projected.x) < 1.10 &&
        (Math.abs(projected.x) - 1) * size.x < .093 * size.y && Math.abs(projected.y) < 1.093);
      const view = lesson?.camera ?? camera;
      uniforms.uSolarClip.value.set(view.near,view.far);
      uniforms.uSunUv.value.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5,
        !lesson && direct && facing > 0 ? Math.min(1,facing*1.6)*sunVisibility*air.uHighland.value : 0);
      // Both filters need this frame's depth, even in a room or at night.
      // Leave the main MSAA target bound throughout early Z and scene colour.
      target.resolveDepthBuffer = uniforms.uSunUv.value.z > 0 || uniforms.uGlow.value;
      renderer.setRenderTarget(target);
      try {
        if (lesson) renderer.render(lesson.scene, lesson.camera);
        else drawWorld();
        filters.render(view);
      } finally { renderer.setRenderTarget(null); }
      renderer.render(stage, flat);
    },
    dispose() {
      pipelines.dispose();
      uploads.dispose();
      for (const paint of shadowVariants) paint.dispose();
      shadowMapProbe?.dispose();
      quad.geometry.dispose();
      material.dispose();
      filters.dispose();
      target.dispose();
    },
  };
}

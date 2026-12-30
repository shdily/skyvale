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
import { updateOutdoorMatrices } from './outdoorMatrices';
import { roamingCoat } from '../roamingCoat';

export function createPainterlyOutput(
  renderer: THREE.WebGLRenderer,
  world: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialSun: THREE.Vector3,
  outdoorSky?: THREE.Object3D,
) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  type MirrorTarget = { prepareTarget(renderer: THREE.WebGLRenderer): void; releaseTarget(): void };
  let mirror: MirrorTarget | undefined;
  // Rendering the reflection re-enters WebGLRenderer.render. Synchronize
  // the world once here so the mirror can reuse the same animated pose.
  // Preserve the normal scene policy for other passes and external tools.
  let drawOutdoor: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void =
    (r, scene, view) => r.render(scene, view);
  const previousWorld = new THREE.Matrix4();
  function drawWorld() {
    if (!world.matrixWorldAutoUpdate) { renderer.render(world,camera); return; }
    updateOutdoorMatrices(world,previousWorld);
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
    uVibrance: { value: 1 },
    uCourtDay: { value: 0 },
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
  // Three releases a program with its last material. Roaming animals
  // unload between habitats, so hold one empty, never-drawn skin for the
  // shared coat shader. It retains no creature geometry or skeleton.
  const coatOwner = new THREE.SkinnedMesh(new THREE.BufferGeometry(),roamingCoat());
  const shadowVariants: THREE.MeshDepthMaterial[] = [];
  const districtOwners = new Map<THREE.Material, THREE.Material>();
  let flightPaint: THREE.MeshBasicMaterial | undefined;
  let shadowMapProbe: THREE.Texture | undefined;
  let lesson: {scene:THREE.Scene; camera:THREE.PerspectiveCamera} | undefined;
  return {
    stageVertices(geometry: THREE.BufferGeometry) { return uploads.stage(geometry); },
    setOutdoorPass(draw: typeof drawOutdoor, reflection?: MirrorTarget) {
      drawOutdoor = draw;
      mirror = reflection;
    },
    setLesson(view?: typeof lesson) { lesson = view; },
    set glowEnabled(enabled: boolean) { uniforms.uGlow.value = enabled; },
    setCourtDay(amount:number) { uniforms.uCourtDay.value = THREE.MathUtils.clamp(amount,0,1); },
    setVibrance(amount:number) { uniforms.uVibrance.value = THREE.MathUtils.clamp(amount,0,1.5); },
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
      // Match EarlyDepth's state exactly. NoBlending suppresses r170's
      // OPAQUE define even though the material is not transparent.
      const prepass = {
        colorWrite:false, depthWrite:true, depthTest:true, blending:THREE.NoBlending,
        polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1,
      } as const;
      const earlyFront = new THREE.MeshDepthMaterial({...prepass,side:THREE.FrontSide});
      const earlyBoth = new THREE.MeshDepthMaterial({...prepass,side:THREE.DoubleSide});
      shadowVariants.push(depth,both,mapped,mappedBoth,earlyFront,earlyBoth);
      const geometry = new THREE.BufferGeometry();
      const probes: THREE.Mesh[] = [
        new THREE.Mesh(geometry,depth), new THREE.Mesh(geometry,both),
        new THREE.BatchedMesh(1,3,3,depth), new THREE.BatchedMesh(1,3,3,both),
        new THREE.SkinnedMesh(geometry,depth), new THREE.SkinnedMesh(geometry,mapped),
        new THREE.SkinnedMesh(geometry,mappedBoth), new THREE.SkinnedMesh(geometry,both),
      ];
      for (const caster of [depth, foliage]) {
        const tinted = new THREE.InstancedMesh(geometry, caster, 1);
        tinted.setColorAt(0, new THREE.Color(0xffffff));
        probes.push(tinted, new THREE.InstancedMesh(geometry, caster, 1));
      }
      // Camp chimes are double-sided instanced casters with per-instance
      // colour. The untextured citizens above use the same PCF winding.
      const chimes = new THREE.InstancedMesh(geometry, both, 1);
      chimes.setColorAt(0,new THREE.Color());
      probes.push(chimes);
      // The trail is constructed only when flight starts. Keep a program
      // owner for its four-component colour layout without creating a trail.
      flightPaint = new THREE.MeshBasicMaterial({
        transparent:true, vertexColors:true, depthWrite:false, side:THREE.DoubleSide,
      });
      flightPaint.forceSinglePass = true;
      const wake = new THREE.BufferGeometry();
      wake.setAttribute('color',new THREE.BufferAttribute(new Float32Array(4),4));
      try {
        this.prepareRoots([...lights, ...probes], null);
        // The opaque depth prepass uses the actual HDR target and scene fog.
        this.prepareRoots([...lights,new THREE.Mesh(geometry,earlyFront),new THREE.Mesh(geometry,earlyBoth),
          new THREE.Mesh(wake,flightPaint)]);
      } finally {
        wake.dispose();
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
      const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
      // District scenery and actors are still detached during the first
      // world scan. Register the final batches while their pages are read.
      // Morph geometry can be evicted on departure. Hold a material-only
      // reference to its program until this output is destroyed.
      const borrowed = new THREE.Group(), owners = new THREE.Group();
      borrowed.children.push(root,owners);
      yield* compilePages(renderer, camera, world, target, borrowed, node => {
        if (!(node instanceof THREE.Mesh) || node.parent === owners) return;
        if (parallel) pipelines.includeDistrict(node);
        const paint = node.material;
        if (!node.geometry.morphAttributes.position || !(paint instanceof THREE.MeshLambertMaterial) ||
            districtOwners.has(paint)) return;
        const owner = paint.clone();
        owner.customProgramCacheKey = paint.customProgramCacheKey;
        owner.onBeforeCompile = paint.onBeforeCompile;
        districtOwners.set(paint,owner);
        owners.add(new THREE.Mesh(node.geometry,owner));
      });
    },
    *prepareProgramSteps() {
      const textures = new SceneTextures();
      const queueVertices = outdoorUploads(uploads,nativeContours,camera);
      let handedOff = false;
      try {
        yield* compilePages(renderer, camera, world, target, world, (node,visible) => {
          queueVertices(node,visible);
          textures.collect(node);
        },coatOwner);
        yield* queueVertices.finish();
        yield* filters.prepareProgramSteps();
        yield* compilePages(renderer, flat, stage, null);
        yield* textures.prepare(renderer);
        // Allocate the mirror at the real frame size before the first visible reflection.
        mirror?.prepareTarget(renderer);
        pipelines.start(shadowVariants,queueVertices.bindings);
        handedOff = true;
      } finally {
        queueVertices.cancel();
        if (!handedOff) queueVertices.bindings.clear();
      }
    },
    *preparePresentation(): Generator<'more' | 'wait', void> {
      if (!nativeContours || lesson || renderer.xr.isPresenting || !gl.fenceSync ||
          !gl.clientWaitSync || !gl.deleteSync || gl.isContextLost()) return;
      const deadline = performance.now()+450;
      uniforms.uSolarClip.value.set(camera.near,camera.far);
      // On ANGLE and mobile drivers the last film pass has a different
      // output format from the HDR passes. Exercise its real surface once
      // under the loading view, restoring every renderer setting immediately.
      for (const _ of filters.preparePixels()) {
        if (gl.isContextLost() || performance.now() >= deadline) return;
        yield 'more';
      }
      if (gl.isContextLost() || performance.now() >= deadline) return;
      const prior=renderer.getRenderTarget(), clip=renderer.getScissor(new THREE.Vector4());
      const clipped=renderer.getScissorTest();
      try {
        renderer.setRenderTarget(null);
        renderer.setScissor(0,0,1,1);
        renderer.setScissorTest(true);
        renderer.render(stage,flat);
      } finally {
        renderer.setScissor(clip);
        renderer.setScissorTest(clipped);
        renderer.setRenderTarget(prior);
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if (!sync) return;
      try {
        gl.flush();
        while (!gl.isContextLost() && performance.now() < deadline) {
          if (gl.clientWaitSync(sync,0,0) !== gl.TIMEOUT_EXPIRED) break;
          yield 'wait';
        }
      } finally { if (!gl.isContextLost()) gl.deleteSync(sync); }
    },
    preparePrograms() {
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.compile(new WarmupMeshes(world), camera, world);
        renderer.compile(coatOwner,camera,world);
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
    releaseTargets() { target.dispose(); filters.release(); mirror?.releaseTarget(); },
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
      flightPaint?.dispose();
      coatOwner.material.dispose();
      coatOwner.geometry.dispose();
      for (const owner of districtOwners.values()) owner.dispose();
      districtOwners.clear();
      quad.geometry.dispose();
      material.dispose();
      filters.dispose();
      target.dispose();
    },
  };
}

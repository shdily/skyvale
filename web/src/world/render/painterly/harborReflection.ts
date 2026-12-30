import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { isReviewSession } from '../waterVariant';
import { BRIDGE_X, BRIDGE_Z, HALF_SPAN } from '../rainBridge';
import { ReflectionWindow, waterFootprint } from '../reflectionWindow';
import { Shoreline } from '../shoreline';
import { MAX_SWELL } from '../stormSea';
import { resetPassWindow, setPassWindow } from '../passClip';
import { GroveDraws } from '../groveTiles';
import { MasonryDraws } from './masonry';
import { restoreRimDraw } from '../clipStaticRanges';
import { EarlyDepth } from '../earlyDepth';
import { SunCascades } from '../sunCascades';
import { ShadowCasters } from '../shadowCasters';

/** The creek, alpine lake and harbor share a water plane and one mirror pass. */
export function attachHarborReflection(water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>, level: number, compact: boolean) {
  const width = compact ? 384 : isReviewSession() ? 1280 : 896;
  const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
    textureWidth: width,
    textureHeight: Math.round(width * 9 / 16),
    multisample: 0,
    clipBias: 0.0006,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = level;
  mirror.updateMatrixWorld();
  const target = mirror.getRenderTarget();
  const uniforms = water.material.uniforms;
  uniforms.uHarborReflection = { value: target.texture };
  uniforms.uHarborProjection = (mirror.material as THREE.ShaderMaterial).uniforms.textureMatrix;
  uniforms.uHarborVisibility = { value: 0 };
  uniforms.uCreekVisibility = { value: 0 };
  uniforms.uLakeVisibility = { value: 0 };
  const basin = new THREE.Box3(
    new THREE.Vector3(158, level - .4, -125),
    new THREE.Vector3(290, level + .4, -35),
  );
  const reach = new THREE.Box3(
    new THREE.Vector3(BRIDGE_X - HALF_SPAN - 6, level - 0.4, BRIDGE_Z - 27),
    new THREE.Vector3(BRIDGE_X + HALF_SPAN + 6, level + 0.4, BRIDGE_Z + 27),
  );
  const frameSize = new THREE.Vector2();
  const eye = new THREE.Vector3();
  const crop = new ReflectionWindow();
  // Only the bay has a fixed, weather-bounded footprint. Cache its
  // projected UV envelope, never the colour, depth or trimmed scissor.
  const bayPose = new THREE.Matrix4(), bayView = new THREE.Matrix4(), bayProjection = new THREE.Matrix4();
  let bayCached = false, bayVisible = false, baySwell: number | undefined;
  // The basin's silhouette reaches 56*1.18m either side of its centre.
  const lakeCells = waterFootprint(water,basin.clone().expandByScalar(.1),level,8);
  const creekCells = waterFootprint(water,reach,level,3,true);
  // Only x < -62 and z < 120 can sample harborInk in the bay.
  const bayCells = waterFootprint(water,new THREE.Box3(
    new THREE.Vector3(water.position.x - water.geometry.parameters.width / 2 - .4, level - .4, -water.geometry.parameters.height / 2 - .4),
    new THREE.Vector3(-61.6, level + .4, 120.4),
  ),level,40);
  const shoreline = new Shoreline(bayCells,level);
  const creekBank = new Shoreline(creekCells,level,true);
  const depth = new EarlyDepth();
  const mainGroves = new GroveDraws(), mirrorGroves = new GroveDraws();
  const masonry = new MasonryDraws();
  const casters = new ShadowCasters();
  let cascades: SunCascades | undefined;
  let prepared: THREE.Camera | undefined;
  let primary: THREE.Camera;
  let alternateLayerCaster = false;
  let completedMirror: THREE.WebGLRenderer | undefined;
  let disposed = false;

  function targetHeight(renderer: THREE.WebGLRenderer) {
    renderer.getDrawingBufferSize(frameSize);
    return Math.max(1,Math.round(width * frameSize.y / Math.max(frameSize.x,1)));
  }

  // Keep the Reflector's own RGBA16F texture and depth renderbuffer. In r170
  // initRenderTarget and setRenderTarget share the renderer's framebuffer
  // cache, including after a resize or context restore. No draw or clear.
  function prepareTarget(renderer: THREE.WebGLRenderer) {
    if (disposed || typeof renderer.initRenderTarget !== 'function' ||
        renderer.xr?.isPresenting || renderer.getContext?.()?.isContextLost?.()) return;
    const height = targetHeight(renderer);
    const limit = renderer.capabilities?.maxTextureSize ?? Infinity;
    if (!(frameSize.x > 0 && frameSize.y > 0) || !Number.isFinite(height) ||
        width > limit || height > limit) return;
    const outer = renderer.getRenderTarget();
    if (outer === target) return;
    const face = renderer.getActiveCubeFace?.(), mip = renderer.getActiveMipmapLevel?.();
    if (height !== target.height) target.setSize(width,height);
    try {
      renderer.initRenderTarget(target);
    } catch {
      // Drop partial attachments so the regular first bind can retry.
      releaseTarget();
    } finally {
      // Three's setupDepthRenderbuffer leaves the default framebuffer bound.
      renderer.setRenderTarget(outer,face,mip);
    }
  }

  function releaseTarget() {
    completedMirror = undefined;
    target.dispose();
  }

  function collect(node: THREE.Object3D) {
    if (!(node instanceof THREE.Mesh)) return;
    if (node.castShadow && primary.layers.test(node.layers) && !mirror.camera.layers.test(node.layers)) {
      alternateLayerCaster = true;
    }
    cascades?.collect(node,primary);
    depth.collect(node);
    if (node instanceof THREE.InstancedMesh) {
      masonry.collect(node);
      mainGroves.collect(node);
      mirrorGroves.collect(node);
    }
  }

  let previous: THREE.Scene['onBeforeRender'];
  const prepareMirror: THREE.Scene['onBeforeRender'] = function(this: THREE.Scene,renderer,scene,camera,g,m,group) {
    previous.call(this,renderer,scene,camera,g,m,group);
    // Reflector computes the oblique virtual projection only after entering
    // its callback. This is the last point before Three builds the draw list.
    if (camera === mirror.camera) {
      // r170 builds the colour list before updating shadows. Keep the
      // original casters for the first pass and every pending shadow pass.
      const colourOnly = completedMirror === renderer && renderer.shadowMap.autoUpdate === false &&
        renderer.shadowMap.needsUpdate === false;
      mirrorGroves.pack(scene,camera,primary,colourOnly,renderer.shadowMap.type,renderer);
      masonry.show(renderer,scene,camera);
    }
  };
  const reflect: typeof water.onBeforeRender = (renderer,scene,camera,geometry,material,group) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    uniforms.uHarborVisibility.value = uniforms.uCreekVisibility.value = uniforms.uLakeVisibility.value = 0;
    if (eye.y <= level) return;
    const shore = THREE.MathUtils.smoothstep(-eye.x,48,76) *
      (1 - THREE.MathUtils.smoothstep(Math.abs(eye.z-5),72,112));
    const creek = 1-THREE.MathUtils.smoothstep(reach.distanceToPoint(eye),12,28);
    const lake = 1-THREE.MathUtils.smoothstep(basin.distanceToPoint(eye),16,42);
    if (shore === 0 && creek === 0 && lake === 0) return;
    // Only the mainland water material supplies all the fields bounding
    // harborInk. A generic plane may have a larger, distance-independent
    // displacement on either axis, so preserve its full UV guard.
    const mainland = uniforms.uWaterLevel?.value === level && uniforms.uDataTex?.value?.isDataTexture &&
      uniforms.uCreekDepth?.value?.isDataTexture && Number.isFinite(uniforms.uWetnessAmount?.value) &&
      uniforms.uFoot?.value?.isVector4 && uniforms.uStrokes?.value?.length === 6;
    const swell = (uniforms.uSquall?.value ?? 0) > .001 ? MAX_SWELL : undefined;
    const pureBay = compact && mainland && shore > 0 && creek === 0 && lake === 0;
    if (pureBay && bayCached && baySwell === swell && bayPose.equals(camera.matrixWorld) &&
        bayView.equals(camera.matrixWorldInverse) && bayProjection.equals(camera.projectionMatrix)) {
      if (bayVisible) uniforms.uHarborVisibility.value = shore;
    } else {
      bayCached = false;
      crop.begin(camera,level);
      if (shore > 0 && (mainland ? crop.includeBay(bayCells,swell) : crop.include(bayCells,.017,swell))) {
        uniforms.uHarborVisibility.value = shore;
      }
      if (pureBay) {
        bayPose.copy(camera.matrixWorld);
        bayView.copy(camera.matrixWorldInverse);
        bayProjection.copy(camera.projectionMatrix);
        baySwell = swell;
        bayVisible = uniforms.uHarborVisibility.value > 0;
        bayCached = true;
      }
    }
    if (creek > 0 && (mainland ? crop.includeCreek(creekCells,uniforms.uWetnessAmount.value)
                              : crop.include(creekCells,.058))) uniforms.uCreekVisibility.value = creek;
    // Unknown wake state: .074 * (.64*.175 + 6*.19*1.25) < .114.
    if (lake > 0 && (mainland ? crop.includeLake(lakeCells,uniforms.uFoot.value,uniforms.uStrokes.value)
                             : crop.include(lakeCells,.114))) uniforms.uLakeVisibility.value = lake;
    if (!(uniforms.uHarborVisibility.value || uniforms.uCreekVisibility.value || uniforms.uLakeVisibility.value)) return;

    const height = targetHeight(renderer);
    if (height !== target.height) target.setSize(width,height);
    crop.write(target);
    const bank = uniforms.uCreekVisibility.value > 0
      ? (!uniforms.uHarborVisibility.value && Math.abs(uniforms.uWetnessAmount?.value)<=1 ? creekBank : undefined)
      : uniforms.uHarborVisibility.value > 0 ? shoreline : undefined;
    if (mainland && bank && !uniforms.uLakeVisibility.value && uniforms.uSquall?.value === 0 &&
        !renderer.clippingPlanes?.length && !renderer.xr?.isPresenting &&
        !renderer.capabilities?.logarithmicDepthBuffer && !renderer.capabilities?.reverseDepthBuffer) {
      const primaryTarget = renderer.getRenderTarget();
      if (primaryTarget?.depthBuffer !== false) bank.trim(scene,camera,water,target,
        Math.min(frameSize.x, primaryTarget?.viewport?.z ?? frameSize.x),
        Math.min(frameSize.y, primaryTarget?.viewport?.w ?? frameSize.y));
    }
    setPassWindow(mirror.camera,target.scissor,width,height);
    const wasVisible = water.visible;
    const wasDepth = depth.group.visible;
    const wasMirror = mirror.visible;
    const outerTarget = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace?.(), mip = renderer.getActiveMipmapLevel?.();
    const xr = renderer.xr.enabled, autoShadow = renderer.shadowMap.autoUpdate;
    const pendingShadow = renderer.shadowMap.needsUpdate;
    previous = scene.onBeforeRender;
    scene.onBeforeRender = prepareMirror;
    water.visible = depth.group.visible = false;
    mainGroves.setVisible(false);
    try {
      mirror.onBeforeRender(renderer,scene,camera,geometry,material,group);
      completedMirror = renderer;
    } catch (error) {
      // Reflector restores these only after a successful nested render.
      // Never advertise an incomplete texture or consume a pending shadow.
      completedMirror = undefined;
      uniforms.uHarborVisibility.value = uniforms.uCreekVisibility.value = uniforms.uLakeVisibility.value = 0;
      resetPassWindow(mirror.camera);
      mirror.visible = wasMirror;
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = autoShadow;
      if (pendingShadow) renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(outerTarget,face,mip);
      if (camera.viewport) renderer.state.viewport(camera.viewport);
      throw error;
    } finally {
      restoreRimDraw(renderer);
      masonry.restore();
      mirrorGroves.restore(scene);
      mainGroves.setVisible(true);
      water.visible = wasVisible;
      depth.group.visible = wasDepth;
      scene.onBeforeRender = previous;
    }
  };
  water.onBeforeRender = (renderer,scene,camera,geometry,material,group) => {
    if (camera !== prepared) reflect(renderer,scene,camera,geometry,material,group);
  };
  return {
    prepareTarget,
    releaseTarget,
    installSun(sun: THREE.DirectionalLight, group: THREE.Group) {
      cascades?.dispose();
      cascades = new SunCascades(sun,group,compact);
    },
    renderWorld(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, _reuse = false) {
      primary = camera;
      alternateLayerCaster = false;
      depth.prepare(camera);
      mainGroves.begin();
      mirrorGroves.begin();
      cascades?.begin(renderer,camera);
      try {
        scene.traverseVisible(collect);
        cascades?.finish(renderer);
        if (cascades) casters.install(renderer,scene);
        const root = water.parent;
        if (scene.onBeforeRender !== THREE.Scene.prototype.onBeforeRender) masonry.clear();
        // r170 Reflector suppresses autoUpdate, but honours a pending explicit
        // shadow refresh. The mirror can consume that refresh before HDR starts
        // whenever the cameras agree on every shadow caster's layers.
        if (root instanceof THREE.Group && root.parent === scene && root.visible && water.visible &&
            water.material.visible && camera.layers.test(water.layers) && !renderer.shadowMap.autoUpdate &&
            (!renderer.shadowMap.needsUpdate || !alternateLayerCaster)) {
          reflect(renderer,scene,camera,water.geometry,water.material,root);
          prepared = camera;
          // A nested (unprepared) mirror must start from the original scene.
          masonry.show(renderer,scene,camera);
        }
        // The prepared mirror may already have consumed the shadow refresh.
        // A custom scene hook can still schedule one inside renderer.render.
        const shadows = renderer.shadowMap;
        const standard = scene.onBeforeRender === THREE.Scene.prototype.onBeforeRender;
        const colourOnly = standard && shadows.autoUpdate === false && shadows.needsUpdate === false;
        mainGroves.pack(scene,camera,undefined,colourOnly,standard ? shadows.type : undefined,renderer);
        depth.render(renderer,scene,camera);
      } finally {
        casters.restore();
        restoreRimDraw(renderer);
        masonry.restore();
        masonry.clear();
        mainGroves.restore(scene);
        prepared = undefined;
      }
    },
    dispose() {
      disposed = true;
      cascades?.dispose();
      depth.dispose();
      mainGroves.dispose();
      mirrorGroves.dispose();
      mirror.geometry.dispose();
      mirror.dispose();
    },
  };
}

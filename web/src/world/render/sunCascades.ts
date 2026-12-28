import * as THREE from 'three';
import { prepareHandheldShadow } from './painterly/handheld';
import { passClip, resetPassWindow, setPassWindow } from './passClip';

// The regular sun remains first in Three's stable shadow-light order. The
// second, zero-radiance directional light only contributes a tighter map.
// Sample one PCF kernel in either interior and both only in the overlap.
export const CASCADE_REACH = /* glsl */ `
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  if (!receiveShadow) return 1.0;
  #if NUM_DIR_LIGHT_SHADOWS > 1
    vec3 nc = vDirectionalShadowCoord[1].xyz / vDirectionalShadowCoord[1].w;
    vec2 edge = abs(nc.xy-.5);
    float fade = smoothstep(.32,.48,max(max(edge.x,edge.y),abs(nc.z-.5)));
    float closeReach = 1.;
    if (fade < 1.) {
      DirectionalLightShadow n = directionalLightShadows[1];
      closeReach = getShadow(directionalShadowMap[1], n.shadowMapSize, n.shadowIntensity,
        n.shadowBias, n.shadowRadius, vDirectionalShadowCoord[1]);
      if (fade <= 0.) return closeReach;
    }
  #endif
  DirectionalLightShadow s = directionalLightShadows[0];
  float wideReach = getShadow(directionalShadowMap[0], s.shadowMapSize, s.shadowIntensity,
    s.shadowBias, s.shadowRadius, vDirectionalShadowCoord[0]);
  #if NUM_DIR_LIGHT_SHADOWS > 1
    return mix(closeReach,wideReach,fade);
  #else
    return wideReach;
  #endif
#else
  return 1.0;
#endif
`;

const span = 48;
const basis = new THREE.Matrix4(), zero = new THREE.Vector3();
const xAxis = new THREE.Vector3(), yAxis = new THREE.Vector3(), zAxis = new THREE.Vector3();

// Use the current light direction, independent of camera rotation and the
// previous shadow camera. Quantising a point in its own translated frame
// always yields zero and does not anchor the texels to the world.
export function snapSunFocus(out: THREE.Vector3, focus: THREE.Vector3, direction: THREE.Vector3,
                             up: THREE.Vector3, stepX: number, stepY: number, stepZ = 0) {
  basis.lookAt(direction,zero,up).extractBasis(xAxis,yAxis,zAxis);
  const x = xAxis.dot(focus), y = yAxis.dot(focus), z = zAxis.dot(focus);
  return out.copy(focus).addScaledVector(xAxis,Math.round(x/stepX)*stepX-x)
    .addScaledVector(yAxis,Math.round(y/stepY)*stepY-y)
    .addScaledVector(zAxis,stepZ ? Math.round(z/stepZ)*stepZ-z : 0);
}

interface Stamp {
  pose: THREE.Matrix4;
  geometry: THREE.BufferGeometry;
  version: number;
  indexVersion: number;
  materialId: number;
  materialVersion: number;
  instances: number;
  start: number;
  count: number;
  generation: number;
  rect: THREE.Vector4;
}

/** Cache fixed casters in-place. Repaint both the old and new footprints
 * of a moving or disappearing caster, including every static surface that
 * could become exposed. Keep the original PCF filter, bias and far map. */
export class SunCascades {
  readonly near = new THREE.DirectionalLight(0xffffff,0);
  private readonly direction = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly vp = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly stamps = new WeakMap<THREE.Mesh,Stamp>();
  private previous: Stamp[] = [];
  private current: Stamp[] = [];
  private generation = 0;
  private left = 0;
  private bottom = 0;
  private right = 0;
  private top = 0;
  private full = true;
  private active = false;
  private extensions?: THREE.WebGLRenderer['extensions'];
  private readonly sunAuto: boolean;
  private readonly nearSize: number;

  constructor(private readonly sun: THREE.DirectionalLight, group: THREE.Group, compact: boolean) {
    const light = this.near, shadow = light.shadow;
    this.sunAuto = sun.shadow.autoUpdate;
    light.name = 'near-sun';
    light.castShadow = sun.castShadow;
    const size = this.nearSize = Math.min(compact ? 768 : 1536, sun.shadow.mapSize.x);
    shadow.mapSize.set(size,size);
    shadow.autoUpdate = false;
    Object.assign(shadow.camera,{
      left:-span/2, right:span/2, top:span/2, bottom:-span/2,
      near:sun.shadow.camera.near, far:sun.shadow.camera.far,
    });
    shadow.camera.updateProjectionMatrix();
    if (compact) prepareHandheldShadow(light);
    else shadow.map = new THREE.WebGLRenderTarget(size,size,{
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false,
    });
    shadow.map!.texture.name = 'near-sun.shadowMap';
    const update = shadow.updateMatrices.bind(shadow);
    shadow.updateMatrices = source => {
      update(source);
      if (shadow.map?.scissorTest) {
        shadow.getFrustum().setFromProjectionMatrix(passClip(this.vp,shadow.camera));
      }
    };
    group.add(light,light.target);
  }

  begin(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const {sun, near} = this, far = sun.shadow, close = near.shadow;
    this.active = renderer.shadowMap.enabled && sun.castShadow && sun.visible &&
      !!sun.parent?.visible && sun.parent.parent !== null && camera.layers.test(sun.layers);
    near.visible = sun.visible;
    near.castShadow = sun.castShadow;
    if (!this.active) {
      far.autoUpdate = this.sunAuto;
      this.extensions = undefined;
      return;
    }
    const refresh = !far.map || this.extensions !== renderer.extensions ||
      renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate || far.needsUpdate;
    this.extensions = renderer.extensions;
    far.autoUpdate = false;
    far.needsUpdate = refresh;
    this.direction.subVectors(sun.position,sun.target.position);
    if (refresh) {
      const c = far.camera;
      snapSunFocus(this.focus,sun.target.position,this.direction,c.up,
        (c.right-c.left)/far.mapSize.x,(c.top-c.bottom)/far.mapSize.y);
      sun.target.position.copy(this.focus);
      sun.position.copy(this.focus).add(this.direction);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();
    }

    // Anchor to 64-texel (32 on handheld) cells. A turn in place reuses the
    // same map. Moving between cells keeps the PCF lattice aligned.
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const step = (this.nearSize >= 1536 ? 64 : 32)*span/this.nearSize;
    snapSunFocus(this.focus,this.eye,this.direction,close.camera.up,step,step,8);
    this.full = refresh || near.target.position.distanceToSquared(this.focus) > 1e-9;
    if (this.full) {
      near.target.position.copy(this.focus);
      near.position.copy(this.focus).add(this.direction);
      near.target.updateMatrixWorld();
      near.updateMatrixWorld();
      close.bias = far.bias;
      close.normalBias = far.normalBias;
      close.radius = far.radius;
      close.intensity = far.intensity;
    }
    close.map!.scissorTest = false;
    resetPassWindow(close.camera);
    close.updateMatrices(near);
    this.generation++;
    this.left = this.bottom = 1;
    this.right = this.top = 0;
  }

  private dirty(rect: THREE.Vector4) {
    this.left = Math.min(this.left,rect.x);
    this.bottom = Math.min(this.bottom,rect.y);
    this.right = Math.max(this.right,rect.z);
    this.top = Math.max(this.top,rect.w);
  }

  collect(mesh: THREE.Mesh, camera: THREE.Camera) {
    if (!this.active || !mesh.castShadow || !mesh.layers.test(camera.layers)) return;
    const g = mesh.geometry, shadow = this.near.shadow, mat = mesh.material;
    const grouped = Array.isArray(mat);
    if (!grouped && !mat.visible) return;
    const bounds = mesh instanceof THREE.InstancedMesh || mesh instanceof THREE.BatchedMesh ||
      mesh instanceof THREE.SkinnedMesh ? mesh : g;
    if (!bounds.boundingSphere) bounds.computeBoundingSphere();
    if (!bounds.boundingSphere) { this.full = true; return; }
    const sphere = this.sphere.copy(bounds.boundingSphere).applyMatrix4(mesh.matrixWorld);
    if (mesh.frustumCulled && !shadow.getFrustum().intersectsSphere(sphere)) return;
    let stamp = this.stamps.get(mesh);
    const version = mesh instanceof THREE.InstancedMesh ? mesh.instanceMatrix.version :
      (g.attributes.position as THREE.BufferAttribute)?.version ?? 0;
    const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    const indexVersion = g.index?.version ?? 0;
    const {start,count} = g.drawRange;
    const materialId = grouped ? -1 : mat.id, materialVersion = grouped ? 0 : mat.version;
    if (!stamp) {
      stamp = {pose:new THREE.Matrix4(),geometry:g,version,instances,indexVersion,start,count,materialId,
        materialVersion,generation:-1,rect:new THREE.Vector4()};
      this.stamps.set(mesh,stamp);
    }
    // Multi-material groups may independently change visibility, sidedness
    // and alpha maps. Re-evaluate those and shader-driven casters every frame.
    const moving = grouped || mesh.customDepthMaterial || mesh instanceof THREE.SkinnedMesh ||
      mesh.morphTargetInfluences || !mesh.frustumCulled;
    if (this.full || moving || stamp.generation !== this.generation-1 ||
        stamp.geometry !== g || stamp.version !== version || stamp.instances !== instances ||
        stamp.indexVersion !== indexVersion || stamp.start !== start || stamp.count !== count ||
        stamp.materialId !== materialId || stamp.materialVersion !== materialVersion ||
        !stamp.pose.equals(mesh.matrixWorld)) {
      if (!this.full && stamp.generation === this.generation-1) this.dirty(stamp.rect);
      const {x,y} = sphere.center.applyMatrix4(shadow.matrix);
      const r = mesh.frustumCulled ? sphere.radius/span + 3/this.nearSize : Infinity;
      stamp.rect.set(x-r,y-r,x+r,y+r);
      this.dirty(stamp.rect);
      stamp.pose.copy(mesh.matrixWorld);
      stamp.geometry = g;
      stamp.version = version;
      stamp.instances = instances;
      stamp.indexVersion = indexVersion;
      stamp.start = start;
      stamp.count = count;
      stamp.materialId = materialId;
      stamp.materialVersion = materialVersion;
    }
    stamp.generation = this.generation;
    this.current.push(stamp);
  }

  finish(renderer: THREE.WebGLRenderer) {
    if (!this.active) return;
    for (let i = 0; i < this.previous.length; i++) {
      const stamp = this.previous[i];
      if (stamp.generation !== this.generation) this.dirty(stamp.rect);
    }
    const old = this.previous;
    this.previous = this.current;
    this.current = old;
    this.current.length = 0;
    const size = this.nearSize, close = this.near.shadow, target = close.map!;
    const x = this.full ? 0 : Math.max(0,Math.floor(this.left*size));
    const y = this.full ? 0 : Math.max(0,Math.floor(this.bottom*size));
    const w = (this.full ? size : Math.min(size,Math.ceil(this.right*size))) - x;
    const h = (this.full ? size : Math.min(size,Math.ceil(this.top*size))) - y;
    close.needsUpdate = w > 0 && h > 0;
    if (close.needsUpdate && (w < size || h < size)) {
      target.scissor.set(x,y,w,h);
      target.scissorTest = true;
      setPassWindow(close.camera,target.scissor,size,size);
    }
    if (close.needsUpdate || this.sun.shadow.needsUpdate) renderer.shadowMap.needsUpdate = true;
  }

  dispose() {
    this.sun.shadow.autoUpdate = this.sunAuto;
    this.near.removeFromParent();
    this.near.target.removeFromParent();
    this.near.dispose();
    this.current.length = this.previous.length = 0;
  }
}

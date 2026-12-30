import * as THREE from 'three';
import { useSettings } from '@/app/settings';
import { streamFor } from '@/scene3d/manager/FrameStream';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HdGroundSampler } from './hdActors';
import type { HdModel } from './hdContract';
import { HdAssets, HdContext, hdStep, type HdAsset, type HdPair, type HdView } from './hdAssets';
import { HdGaze } from './hdEyes';
import { HdMotion, HdPose, hasFooting } from './hdMotion';
import { createHdContact, hdPainterlyBridge } from './hdPainterlyBridge';
export type { HdView } from './hdAssets';

const inverse = new THREE.Matrix4(), offset = new THREE.Matrix4(), box = new THREE.Box3();
const center = new THREE.Vector3(), eye = new THREE.Vector3(), normal = new THREE.Vector3();
const localZ = new THREE.Vector3(0, 0, 1);

/** Enclose all possible weighted positions in the union of transformed rest boxes.
 * This grows with bone count instead of rescanning every vertex for each spawn. */
function poseBounds(mesh: THREE.SkinnedMesh, height: number) {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bounds = mesh.boundingBox = new THREE.Box3();
  mesh.skeleton.update();
  const { bones, boneInverses } = mesh.skeleton;
  for (let i = 0; i < bones.length; ++i) {
    offset.multiplyMatrices(bones[i].matrixWorld, boneInverses[i])
      .multiply(mesh.bindMatrix).premultiply(mesh.bindMatrixInverse);
    bounds.union(box.copy(geo.boundingBox!).applyMatrix4(offset));
  }
  bounds.expandByScalar(height * .19);
  mesh.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  if (bounds.isEmpty() || !Number.isFinite(mesh.boundingSphere.radius)) throw new Error('Invalid HD bind pose');
}

/**
 * Some portrait rigs carry a good blink curve on bones weighted to the
 * lower face or scarf. Sample those scale tracks on non-skinned markers
 * instead. The mixer still owns crossfades, pauses, and LOD synchronisation.
 * The shared asset and its original clips stay unchanged.
 */
class PortraitLids {
  readonly amount=new THREE.Vector2();
  private readonly left=new THREE.Object3D();
  private readonly right=new THREE.Object3D();

  bind(root:THREE.Group, clips:THREE.AnimationClip[]) {
    this.left.visible=this.right.visible=false;
    root.add(this.left,this.right);
    return clips.map(clip=>{
      if(!clip.tracks.some(t=>t.name==='eyelid_l.scale'||t.name==='eyelid_r.scale'))return clip;
      const tracks=clip.tracks.map(t=>{
        const marker=t.name==='eyelid_l.scale'?this.left:t.name==='eyelid_r.scale'?this.right:null;
        if(!marker)return t;
        const track=t.clone();
        track.name=marker.uuid+'.scale';
        return track;
      });
      return new THREE.AnimationClip(clip.name,clip.duration,tracks,clip.blendMode);
    });
  }

  sample(still:boolean) {
    if(still)this.amount.set(0,0);
    else this.amount.set(1-this.left.scale.y,1-this.right.scale.y).multiplyScalar(1/.91).clampScalar(0,1);
  }
}

class Level {
  readonly lids?:PortraitLids;
  readonly scene: THREE.Group;
  readonly pose: HdPose;
  readonly coverage = new THREE.Vector2(0, 1);
  readonly meshes: THREE.Mesh[] = [];
  readonly skeletons = new Set<THREE.Skeleton>();
  private readonly paints = new Map<THREE.Material, THREE.ShaderMaterial>();

  constructor(asset: HdAsset, model: HdModel, parent: THREE.Group, floor: THREE.Vector3, motion: HdMotion, gaze?: HdGaze) {
    this.scene = cloneRig(asset.scene) as THREE.Group;
    let portrait=false;
    if (model.kind === 'traveller') this.scene.traverse(node => {
      if (node instanceof THREE.Mesh && node.geometry.hasAttribute('_sv_face')) portrait=true;
    });
    if (portrait) this.lids = new PortraitLids();
    this.pose = new HdPose(this.scene, this.lids?.bind(this.scene, asset.animations) ?? asset.animations);
    const paint = (source: THREE.MeshStandardMaterial) => {
      let found = this.paints.get(source);
      if (!found) {
        found = hdPainterlyBridge(source, this.coverage, floor, gaze?.state, this.lids?.amount);
        this.paints.set(source, found);
      }
      return found;
    };
    parent.add(this.scene);
    this.scene.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      this.meshes.push(node);
      node.userData.hdEntity = model.entityId;
      if (model.kind === 'npc') node.userData.npcId = model.entityId;
      if (model.kind === 'enemy' || model.kind === 'boss' || model.kind === 'guardian') node.userData.enemyId = model.entityId;
      node.material = Array.isArray(node.material) ? node.material.map(paint) : paint(node.material);
      node.receiveShadow = node.castShadow = true;
    });
    parent.updateWorldMatrix(true, false);
    this.pose.sample(motion, 0);
    for (const mesh of this.meshes) {
      if (!(mesh instanceof THREE.SkinnedMesh)) continue;
      poseBounds(mesh, model.heightM);
      this.skeletons.add(mesh.skeleton);
    }
    for (const skeleton of this.skeletons) skeleton.computeBoneTexture();
  }

  show(left: number, right: number, dominant: boolean) {
    this.scene.visible = right > left;
    this.coverage.set(left, right);
    for (const mesh of this.meshes) mesh.castShadow = dominant;
  }

  dispose() {
    this.scene.removeFromParent();
    this.pose.dispose();
    for (const skeleton of this.skeletons) skeleton.dispose();
    for (const paint of this.paints.values()) paint.dispose();
  }
}

interface Anchor { node: THREE.Group; near: THREE.Object3D; far: THREE.Object3D }

/** The field can be paused, so a settings change cannot depend on another simulation tick.
 * Observe once per pool. Only incomplete fades need a synchronous notification. */
class MotionPreference {
  private readonly media = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-reduced-motion: reduce)');
  readonly opening = new Set<HdInstance>();
  reduced = this.read();
  private read() { return useSettings.getState().motion === 'reduced' || !!this.media?.matches; }
  private readonly change = () => {
    this.reduced = this.read();
    if (this.reduced) for (const actor of this.opening) actor.finishEntry();
  };
  private readonly unsubscribe = useSettings.subscribe((next, previous) => {
    if (next.motion !== previous.motion) this.change();
  });
  constructor() { this.media?.addEventListener?.('change', this.change); }
  dispose() {
    this.unsubscribe();
    this.media?.removeEventListener?.('change', this.change);
    this.opening.clear();
  }
}

/** Prepare the real HDR variant without waiting for a scene draw. The independent
 * frame stream keeps processing shader links while the simulation is paused. */
async function prepareActor(view: HdView, root: THREE.Group, closed: () => boolean) {
  const { renderer, camera, scene } = view;
  type Program = { usedTimes?: number; isReady(): boolean; getUniforms(): unknown; diagnostics?: { runnable: boolean } };
  let deadline = 0;
  while (!closed()) {
    const programs = new Set<Program>();
    const meshes = new Map<THREE.Mesh, THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const extensions = await hdStep(view, () => {
      if (closed()) return;
      if (view.output) {
        const roots: THREE.Object3D[] = [root];
        scene.traverseVisible(node => {
          if (node instanceof THREE.Light && node.layers.test(camera.layers)) roots.push(node);
        });
        view.output().prepareRoots(roots);
      } else {
        // Three's compileAsync owns a timer that can outlive a portrait canvas.
        // Poll on the same cancellable stream as the field instead.
        renderer.compile(root, camera, scene);
      }
      root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        meshes.set(node,node.geometry);
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          materials.add(material);
          const props = renderer.properties.get(material) as { currentProgram?: Program };
          if (props.currentProgram) programs.add(props.currentProgram);
        }
      });
      return renderer.extensions;
    });
    if (!programs.size || closed()) return;
    deadline ||= performance.now() + 12000;
    let changed = false;
    await new Promise<void>((resolve, reject) => {
      streamFor(renderer).enqueue(() => {
        // The stream resumes after Three replaces extensions and all GL handles.
        // Discard old links before polling and give a new context its own deadline.
        if (closed() || renderer.extensions !== extensions) { resolve(); return 'done'; }
        const live = renderer.info?.programs as unknown as Program[] | undefined;
        for (const program of programs) {
          // A socket can lose its last material while its host is still
          // loading. r170's isReady closure retains the deleted GL handle.
          if (program.usedTimes === 0 || live && !live.includes(program)) {
            changed = true;
            resolve();
            return 'done';
          }
          try {
            if (!program.isReady()) {
              if (performance.now() < deadline) return 'wait';
              reject(new Error('HD shader link timed out'));
              return 'done';
            }
            program.getUniforms();
          } catch (error) {
            reject(error);
            return 'done';
          }
          if (program.diagnostics?.runnable === false) {
            reject(new Error('HD shader link failed'));
            return 'done';
          }
          programs.delete(program);
          if (programs.size) return 'more';
        }
        resolve();
        return 'done';
      }, false, () => reject(new Error('HD shader staging cancelled')));
    });
    if (closed()) return;
    if (renderer.extensions !== extensions) { deadline = 0; continue; }
    // A replacement can share the old program with another actor. Check
    // the current attachment set even when no program was destroyed.
    if (!changed) root.traverse(node => {
      if (!(node instanceof THREE.Mesh) || changed) return;
      if (meshes.get(node) !== node.geometry) changed = true;
      else if (Array.isArray(node.material)) changed = node.material.some(m => !materials.has(m));
      else changed = !materials.has(node.material);
    });
    if (!changed) return;
    if (performance.now() >= deadline) throw new Error('HD shader link timed out');
  }
}

export class HdInstance {
  readonly ready: Promise<void>;
  private readonly pair: HdPair;
  private readonly slots = new Map<string, Anchor>();
  private readonly levels: Level[] = [];
  private readonly floor = new THREE.Vector3();
  private readonly contact: ReturnType<typeof createHdContact>;
  private motion?: HdMotion;
  private gaze?: HdGaze;
  private open = 0;
  private blend = 0;
  private far = false;
  private first = true;
  private closed = false;
  private active = false;

  constructor(private readonly context: HdContext, private readonly model: HdModel, private readonly root: THREE.Group,
    private readonly preference: MotionPreference) {
    this.pair = context.retain(model);
    this.contact = createHdContact(model.heightM, model.rig === 'humanoid' || model.rig === 'biped');
    this.contact.visible = false;
    this.ready = this.warm();
  }

  private async warm() {
    const { view } = this.context;
    await this.pair.ready;
    if (this.closed) return;
    const [near, far] = this.pair.levels;
    const common = near.animations.filter(a => far.animations.some(b => b.name === a.name));
    const motion = this.motion = new HdMotion(this.model, common, near.scene);
    let painted = 0;
    for (const asset of this.pair.levels) {
      let mapped = false;
      asset.scene.traverse(node => {
        if (node instanceof THREE.Mesh && node.geometry.hasAttribute('_sv_eye')) mapped = true;
      });
      if (mapped) painted++;
    }
    if (painted === 2) this.gaze = new HdGaze(this.root.id);
    this.root.add(this.contact);
    for (const asset of this.pair.levels) {
      await hdStep(view, () => {
        if (!this.closed) this.levels.push(new Level(asset, this.model, this.root, this.floor, motion, this.gaze));
      });
      if (this.closed) return;
    }
    for (const name of this.model.sockets) {
      const nearNode = this.levels[0].scene.getObjectByName(name);
      const farNode = this.levels[1].scene.getObjectByName(name);
      if (!nearNode || !farNode) throw new Error('Missing decoded socket: ' + name);
      const node = new THREE.Group();
      node.name = 'hd-attachment-' + name;
      node.matrixAutoUpdate = false;
      this.root.add(node);
      this.slots.set(name, { node, near: nearNode, far: farNode });
    }
    for (const level of this.levels) {
      for (const skeleton of level.skeletons) {
        await hdStep(view, () => { if (!this.closed) view.renderer.initTexture(skeleton.boneTexture!); });
      }
    }
    if (this.closed) return;
    await prepareActor(view, this.root, () => this.closed);
    if (this.closed) return;
    this.active = true;
    this.open = view.camera instanceof THREE.OrthographicCamera || this.preference.reduced ? 1 : .04;
    if (this.open < 1) this.preference.opening.add(this);
  }

  /** Preserve any gameplay dissolve applied on top of the two coverage intervals.
   * Never unhide the root here. The caller still owes its first fully posed frame. */
  finishEntry() {
    this.preference.opening.delete(this);
    if (!this.active || this.open >= 1) return;
    if (this.first) { this.open = 1; return; }
    const gain = 1 / this.open;
    for (const level of this.levels) level.coverage.multiplyScalar(gain);
    this.contact.material.uniforms.strength.value *= gain;
    this.open = 1;
  }

  socket(name: string) { return this.active ? this.slots.get(name)?.node : undefined; }

  update(delta: number, clip: string, distance?: number, speed?: number, sample?: HdGroundSampler, phase?: number) {
    const motion = this.motion;
    if (!this.active || !motion) return;
    const dt = Number.isFinite(delta) ? THREE.MathUtils.clamp(delta, 0, .12) : 0;
    const { camera } = this.context.view;
    const root = this.root;
    root.updateWorldMatrix(true, false);
    center.setFromMatrixPosition(root.matrixWorld);
    const h = Math.max(.001, this.model.heightM * normal.setFromMatrixColumn(root.matrixWorld, 1).length());
    const d = distance ?? camera.getWorldPosition(eye).distanceTo(center);
    const threshold = Math.max(13, h * 15);
    this.far = !(camera instanceof THREE.OrthographicCamera) && d > threshold * (this.far ? .87 : 1.08);
    this.blend = this.first || this.preference.reduced ? Number(this.far) : this.far ?
      Math.min(1, this.blend + dt * 5.5) : Math.max(0, this.blend - dt * 5.5);
    this.first = false;
    if (this.open < 1) {
      this.open = this.preference.reduced ? 1 : Math.min(1, this.open + dt * 6);
      if (this.open === 1) this.preference.opening.delete(this);
    }
    const dominant = this.blend > .5;
    const split = this.open * (1 - this.blend);
    if (split > 0 && !this.levels[0].scene.visible) this.levels[0].pose.sync(this.levels[1].pose);
    if (split < this.open && !this.levels[1].scene.visible) this.levels[1].pose.sync(this.levels[0].pose);
    this.levels[0].show(0, split, !dominant);
    this.levels[1].show(split, this.open, dominant);
    motion.advance(dt, clip, h, speed, phase);
    this.gaze?.advance(dt, motion.name, motion.phase,
      this.preference.reduced || camera instanceof THREE.OrthographicCamera);

    const ground = hasFooting(this.model, motion.name);
    const y = ground && sample ? sample(center.x, center.z) : center.y;
    const contact = ground && Number.isFinite(y) ? 1 - THREE.MathUtils.smoothstep(Math.abs(y-center.y)/h, .02, .20) : 0;
    this.floor.set(Number.isFinite(y) ? y : center.y, 1/h, contact);
    this.contact.visible = contact > 0 && !(camera instanceof THREE.OrthographicCamera);
    if (this.contact.visible) {
      this.contact.material.uniforms.strength.value = contact * this.open;
      this.contact.position.set(center.x, y+.003, center.z);
      root.worldToLocal(this.contact.position);
      normal.set(0, 1, 0);
      if (sample) {
        const radius = h * .12;
        const dx = sample(center.x - radius, center.z) - sample(center.x + radius, center.z);
        const dz = sample(center.x, center.z - radius) - sample(center.x, center.z + radius);
        if (Number.isFinite(dx + dz)) normal.set(dx, 2*radius, dz).normalize();
      }
      normal.transformDirection(inverse.copy(root.matrixWorld).invert());
      this.contact.quaternion.setFromUnitVectors(localZ, normal);
    }
    // Keep the soft contact shadow near the surface, but release the
    // ankles as soon as the mount leaves the ground.
    const footing = contact > .5 && root.userData.hdAirTime === undefined ? sample : undefined;
    for (const level of this.levels) {
      if (!level.scene.visible) continue;
      level.pose.sample(motion, dt, footing, h, y, this.contact.visible ? normal : undefined);
      level.lids?.sample(this.preference.reduced || camera instanceof THREE.OrthographicCamera);
    }
    inverse.copy(root.matrixWorld).invert();
    for (const slot of this.slots.values()) {
      const source = dominant ? slot.far : slot.near;
      slot.node.matrix.multiplyMatrices(inverse, source.matrixWorld);
      slot.node.matrix.decompose(slot.node.position, slot.node.quaternion, slot.node.scale);
      slot.node.updateMatrixWorld(true);
    }
  }

  release() {
    if (this.closed) return;
    this.closed = true;
    this.preference.opening.delete(this);
    this.active = false;
    this.root.removeFromParent();
    this.root.visible = false;
    for (const slot of this.slots.values()) slot.node.removeFromParent();
    this.slots.clear();
    const finish = () => {
      for (const level of this.levels) level.dispose();
      this.levels.length = 0;
      this.contact.removeFromParent();
      this.contact.geometry.dispose();
      this.contact.material.dispose();
      this.context.release(this.pair);
    };
    // While waiting for the source pair we have borrowed nothing. Releasing
    // now lets the context skip work for abandoned portraits. Once posing
    // starts, a queued upload or compile can still hold the borrowed assets.
    if (!this.motion) finish();
    else void this.ready.then(finish, finish);
  }
}

export class HdPool {
  private readonly assets = new HdAssets();
  private readonly preference = new MotionPreference();
  private readonly contexts = new Map<HdView, HdContext>();

  async prepare(model: HdModel, signal?: AbortSignal): Promise<void> { await this.assets.read(model, signal); }

  acquire(model: HdModel, root: THREE.Group, view: HdView): HdInstance {
    let context = this.contexts.get(view);
    if (!context) this.contexts.set(view, context = new HdContext(this.assets, view));
    return new HdInstance(context, model, root, this.preference);
  }

  drop(view: HdView) {
    this.contexts.get(view)?.dispose();
    this.contexts.delete(view);
  }

  dispose() {
    this.preference.dispose();
    for (const context of this.contexts.values()) context.dispose();
    this.contexts.clear();
    this.assets.dispose();
  }
}

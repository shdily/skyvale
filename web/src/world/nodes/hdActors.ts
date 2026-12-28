import { Group, Vector3, type Camera, type Object3D, type Scene, type WebGLRenderer } from 'three';
import { ASSET_TIER, getHdModel } from './assetRegistry';
import type { HdInstance, HdPool, HdView } from './hdPool';

export type HdGroundSampler = (x: number, z: number) => number;

export interface HdHandle {
  readonly root: Group;
  readonly ready: Promise<void>;
  /** An optional 0..1 clip phase follows an external timeline, e.g. a duel beat. */
  update(dt: number, clip: string, distance?: number, speed?: number, phase?: number): void;
  /** Stable attachment node across both levels, available after ready. */
  socket(name: string): Object3D | undefined;
  setGroundSampler(sample?: HdGroundSampler): void;
  release(): void;
}

type Failure = (error: Error, id: string) => void;
let failure: { error: Error; id: string } | undefined;
let handler: Failure | undefined;
let loading: Promise<HdPool> | undefined;
let pool: HdPool | undefined;
let epoch = 0;
const actors = new Set<HdHandle>();
const views = new Set<HdView>();
const pending = new Set<Promise<void>>();

function runtime(): Promise<HdPool> {
  const generation = epoch;
  return loading ??= import('./hdPool').then(({ HdPool }) => {
    if (epoch !== generation) throw new Error('HD session closed');
    return pool = new HdPool();
  });
}

function reportFailure(id: string, reason: unknown) {
  if (failure) return;
  const error = reason instanceof Error ? reason : new Error(String(reason));
  failure = { error, id };
  handler?.(error, id);
}

/** Keep a rejected barrier visible to awaiters even if the caller uses only the callback. */
function track(id: string, task: Promise<void>): Promise<void> {
  const generation = epoch;
  pending.add(task);
  task.then(() => pending.delete(task), reason => {
    pending.delete(task);
    if (generation === epoch) reportFailure(id, reason);
  });
  return task;
}

export function setHdFailureHandler(onFailure?: Failure): () => void {
  handler = onFailure;
  if (failure) handler?.(failure.error, failure.id);
  return () => { if (handler === onFailure) handler = undefined; };
}

/** Register the world and each independent portrait context before creating actors. */
export function configureHdRenderer(renderer: WebGLRenderer, scene: Scene, camera: Camera,
  output?: HdView['output']): () => void {
  if (ASSET_TIER === 'oss') return () => {};
  const view: HdView = { renderer, scene, camera, output };
  views.add(view);
  return () => {
    if (views.delete(view)) pool?.drop(view);
  };
}

function findView(root: Object3D): HdView {
  for (let node: Object3D | null = root; node; node = node.parent) {
    for (const view of views) if (node === view.scene) return view;
  }
  // A preloaded interior or a duel can still be detached from the main scene.
  const main: HdView | undefined = views.values().next().value;
  if (!main) throw new Error('Register the HD renderer before acquiring an actor');
  return main;
}

/** Preflight before a world renderer exists. All bytes pass C1 before parsing. */
export function prepareHd(id: string): Promise<void> {
  if (ASSET_TIER === 'oss') return Promise.resolve();
  const model = getHdModel(id);
  return model ? track(id, runtime().then(p => p.prepare(model))) : Promise.resolve();
}

export function acquireHd(id: string, parent: Object3D): HdHandle | undefined {
  if (ASSET_TIER === 'oss') return;
  const model = getHdModel(id);
  if (!model) return;
  const root = new Group();
  root.name = 'hd-' + id;
  root.visible = false;
  root.userData.hdEntity = id;
  parent.add(root);
  let instance: HdInstance | undefined;
  let closed = false;
  let sample: HdGroundSampler | undefined;
  let action = 'idle', range: number | undefined, pace: number | undefined, cursor: number | undefined;

  const ready = runtime().then(async p => {
    if (closed) return;
    instance = p.acquire(model, root, findView(root));
    await instance.ready;
    if (closed) return;
    instance.update(0, action, range, pace, sample, cursor);
    root.visible = true;
  }).catch(error => {
    if (closed) return;
    root.visible = false;
    instance?.release();
    instance = undefined;
    throw error;
  });

  const handle: HdHandle = {
    root,
    ready: track(id, ready),
    update(dt, clip, distance, speed, phase) {
      action = clip;
      range = distance;
      pace = speed;
      cursor = phase;
      if (!instance) return;
      try { instance.update(dt, action, range, pace, sample, cursor); }
      catch (error) {
        // The first pose is guarded by ready. Later failures also go to the world barrier,
        // before a partially updated skeleton can reach another draw.
        root.visible = false;
        instance.release();
        instance = undefined;
        reportFailure(id, error);
      }
    },
    socket: name => instance?.socket(name),
    setGroundSampler(fn) { sample = fn; },
    release() {
      if (closed) return;
      closed = true;
      actors.delete(handle);
      pending.delete(ready);
      root.visible = false;
      root.removeFromParent();
      instance?.release();
      instance = undefined;
    },
  };
  actors.add(handle);
  return handle;
}

export async function waitForHdActors(): Promise<void> {
  while (pending.size) await Promise.all(pending);
  if (failure) throw failure.error;
}

const seat = new Vector3(), saddle = new Vector3();
/** Preserve the controller's heading and solve the translation in the rider's parent space. */
export function alignHdSockets(rider: HdHandle, mount: HdHandle): boolean {
  const a = rider.socket('socket_seat'), b = mount.socket('socket_saddle');
  const root = rider.root, parent = root.parent;
  if (!a || !b || !parent) return false;
  parent.worldToLocal(a.getWorldPosition(seat));
  parent.worldToLocal(b.getWorldPosition(saddle));
  root.position.add(saddle.sub(seat));
  root.updateMatrixWorld(true);
  return true;
}

export function disposeHdPool(): void {
  ++epoch;
  for (const handle of actors) handle.release();
  pending.clear();
  views.clear();
  pool?.dispose();
  pool = loading = failure = handler = undefined;
}

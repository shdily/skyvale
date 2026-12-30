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
const pending = new Map<Promise<void>, () => void>();

function runtime(): Promise<HdPool> {
  const generation = epoch;
  if (loading) return loading;
  const request = import('./hdPool').then(({ HdPool }) => {
    if (epoch !== generation) throw new Error('HD session closed');
    return pool = new HdPool();
  });
  loading = request;
  request.catch(() => { if (loading === request) loading = undefined; });
  return request;
}

function reportFailure(id: string, reason: unknown) {
  if (failure) return;
  const error = reason instanceof Error ? reason : new Error(String(reason));
  failure = { error, id };
  handler?.(error, id);
}

/** Each consumer owns its wait, even when GLB transfer and decode are shared.
 * Removing a reference alone cannot wake an already waiting Promise.all(). */
function track(id: string, task: Promise<void>): Promise<void> {
  const generation = epoch;
  let cancel!: () => void;
  const gate = new Promise<void>((resolve, reject) => {
    cancel = resolve;
    // Keep observing the original task after cancellation, including late errors.
    task.then(resolve, reject);
  });
  pending.set(gate, cancel);
  gate.then(() => pending.delete(gate), reason => {
    pending.delete(gate);
    if (generation === epoch) reportFailure(id, reason);
  });
  return gate;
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
export function prepareHd(id: string, scope: 'world' | 'preview' = 'world', signal?: AbortSignal): Promise<void> {
  if (ASSET_TIER === 'oss') return Promise.resolve();
  const model = getHdModel(id);
  if (!model) return Promise.resolve();
  // The picker owns its retry and cancellation UI. Its speculative choice
  // shares bytes with live actors but cannot block or fail a running game.
  if (scope === 'preview') {
    return runtime().then(p => signal?.aborted ? undefined : p.prepare(model, signal))
      .catch(error => { if (!signal?.aborted) throw error; });
  }
  return track(id, runtime().then(p => p.prepare(model)));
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
      pending.get(handle.ready)?.();
      pending.delete(handle.ready);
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
  const generation = epoch;
  while (generation === epoch && pending.size) await Promise.all(pending.keys());
  if (generation === epoch && failure) throw failure.error;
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
  for (const cancel of pending.values()) cancel();
  pending.clear();
  views.clear();
  pool?.dispose();
  pool = loading = failure = handler = undefined;
}

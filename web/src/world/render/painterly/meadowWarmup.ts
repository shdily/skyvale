import type { Camera, WebGLRenderer } from 'three';
import { streamFor, type StreamStep } from '../../../scene3d/manager/FrameStream';

export interface MeadowView {
  camera: Camera;
  renderer: WebGLRenderer;
}

// A layer returns the next block index, or -1 once the tile has been visited.
// These jobs only populate height and growth bounds. They never select a
// visible list, set an instance count, upload data, or issue a render call.
export type MeadowTarget = { x: number; z: number; forwardX: number; forwardZ: number };
type Visit = (target: MeadowTarget, block: number) => number;
type Layer = { visit: Visit; block: number };

export class MeadowWarmup {
  private readonly layers: Layer[] = [];
  private cancel?: VoidFunction;
  private next = 0;
  private ready = false;
  private moved = false;
  private x = 0;
  private z = 0;
  private sampledAt = 0;
  private readonly target: MeadowTarget = { x:0, z:0, forwardX:0, forwardZ:0 };
  private view?: MeadowView;

  constructor({camera, renderer}: MeadowView) {
    this.view = {camera, renderer};
  }

  add(visit: Visit) {
    if (!this.view) return () => {};
    const layer = { visit, block: 0 };
    this.layers.push(layer);
    return () => {
      const index = this.layers.indexOf(layer);
      if (index >= 0) this.layers.splice(index, 1);
      if (!this.layers.length) this.cancel?.();
    };
  }

  // Called after the route and saved camera have been restored. A horizontal
  // water reflection keeps the same XZ origin. No predicted camera matrices
  // or camera-specific occlusion decisions enter the cache.
  bake() {
    if (!this.view) return;
    this.cancel?.();
    this.ready = true;
    this.track(this.view.camera, true);
  }

  track(camera: Camera, reset = false) {
    if (!this.view || !this.ready || camera !== this.view.camera || !this.layers.length) return;
    const x = camera.parent ? camera.matrixWorld.elements[12] : camera.position.x;
    const z = camera.parent ? camera.matrixWorld.elements[14] : camera.position.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const dx = x - this.x, dz = z - this.z;
    const distance2 = dx*dx + dz*dz;
    // The camera's world matrix can still be pending at load time. Read its
    // own -Z direction without updating the live camera or the scene.
    const q = camera.quaternion;
    const fx = camera.parent ? -camera.matrixWorld.elements[8] : -2*(q.x*q.z+q.w*q.y);
    const fz = camera.parent ? -camera.matrixWorld.elements[10] : 2*(q.x*q.x+q.y*q.y)-1;
    const turn2 = (fx-this.target.forwardX)**2 + (fz-this.target.forwardZ)**2;
    // Refill the incoming sector after a turn or two metres of travel.
    if (!reset && distance2 < 4 && turn2 < .16) return;
    const jump = reset || distance2 > 144 || turn2 > 1;
    const now = performance.now();
    const elapsed = now - this.sampledAt;
    this.sampledAt = now;
    // Let the background work follow real displacement, including mounted
    // strafing. Cap the horizon at 320 ms or 6 m, and drop stale velocity
    // after a warp, a sharp turn or a pause. This never moves a draw frustum.
    const lead = jump || distance2 < 4 || elapsed <= 0 || elapsed > 750 ? 0
      : Math.min(6 / Math.sqrt(distance2), 320 / elapsed);
    this.x = x;
    this.z = z;
    this.target.x = x + dx*lead;
    this.target.z = z + dz*lead;
    this.target.forwardX = fx;
    this.target.forwardZ = fz;
    if (this.cancel && !jump) {
      this.moved = true;
      return;
    }
    const stream = streamFor(this.view.renderer);
    if (stream.closed) return;
    this.restart();
    // Non-blocking work shares the renderer's 1.2 ms allowance. The same
    // stream suspends across context loss and cancels jobs on disposal.
    if (!this.cancel) this.cancel = stream.enqueue(this.advance, false, () => { this.cancel = undefined; });
  }

  private restart() {
    for (const layer of this.layers) layer.block = 0;
    this.next = 0;
    this.moved = false;
  }

  private readonly advance: StreamStep = () => {
    for (let i = 0; i < this.layers.length; i++) {
      if (this.next >= this.layers.length) this.next = 0;
      const layer = this.layers[this.next++];
      if (layer.block < 0) continue;
      layer.block = layer.visit(this.target, layer.block);
      return 'more';
    }
    // Finish the scan before revisiting earlier blocks. A continuous sprint
    // cannot starve the last layer by repeatedly resetting the cursor.
    if (this.moved) {
      this.restart();
      return 'more';
    }
    this.cancel = undefined;
    return 'done';
  };

  dispose() {
    this.view = undefined;
    this.cancel?.();
    this.layers.length = 0;
  }
}

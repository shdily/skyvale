import * as THREE from 'three';
import type { Shot } from '@/shared/types';

/**
 * Camera Director — flies between storyboard shots (doc §6.11).
 * Any user camera input yields immediately; resuming flies back smoothly.
 * Reduced-motion mode cuts instead of flying.
 */
export class CameraDirector {
  private shots: Shot[] = [];
  private camera: THREE.PerspectiveCamera;
  private controls: { target: THREE.Vector3 };
  private yieldedFlag = false;
  private desiredPos = new THREE.Vector3();
  private desiredTarget = new THREE.Vector3();
  private desiredFov = 38;
  private currentShotId = '';
  private initialized = false;
  private reduceMotion: boolean;

  constructor(
    camera: THREE.PerspectiveCamera,
    controls: { target: THREE.Vector3 },
    reduceMotion: boolean,
    private readonly storyboardAspect = 1.52,
  ) {
    this.camera = camera;
    this.controls = controls;
    this.reduceMotion = reduceMotion;
  }

  setShots(shots: Shot[]): void {
    this.shots = shots;
    this.currentShotId = '';
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  get yielded(): boolean {
    return this.yieldedFlag;
  }

  yield(): void {
    this.yieldedFlag = true;
  }

  resume(): void {
    this.yieldedFlag = false;
    this.currentShotId = '';
  }

  shotAt(time: number): Shot | null {
    if (this.shots.length === 0) return null;
    let active = this.shots[0];
    for (const shot of this.shots) {
      if (shot.t <= time + 0.0001) active = shot;
      else break;
    }
    return active;
  }

  // Preserve the horizontal composition of the authored shot on narrow
  // panels without moving the camera through geometry or changing orbit limits.
  private fittedFov(vertical:number):number {
    const ratio = Math.max(1,this.storyboardAspect / Math.max(.35,this.camera.aspect));
    return Math.min(98,THREE.MathUtils.radToDeg(2*Math.atan(ratio*Math.tan(THREE.MathUtils.degToRad(vertical)*.5))));
  }

  update(time: number, dt: number): void {
    if (this.yieldedFlag) return;
    const shot = this.shotAt(time);
    if (!shot) return;

    this.desiredTarget.set(shot.target[0], shot.target[1], shot.target[2]);
    this.desiredPos
      .set(shot.offset[0], shot.offset[1], shot.offset[2])
      .add(this.desiredTarget);
    this.desiredFov = this.fittedFov(shot.fov);

    const first = !this.initialized;
    this.initialized = true;
    const changed = shot.id !== this.currentShotId;
    this.currentShotId = shot.id;

    if (first || this.reduceMotion || (changed && dt <= 0)) {
      this.camera.position.copy(this.desiredPos);
      this.controls.target.copy(this.desiredTarget);
      this.camera.fov = this.desiredFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    const k = 1 - Math.exp(-dt * 3.1);
    this.camera.position.lerp(this.desiredPos, k);
    this.controls.target.lerp(this.desiredTarget, k);
    this.camera.fov += (this.desiredFov - this.camera.fov) * k;
    this.camera.updateProjectionMatrix();
  }

  snapTo(time: number): void {
    const shot = this.shotAt(time);
    if (!shot) return;
    this.desiredTarget.set(shot.target[0], shot.target[1], shot.target[2]);
    this.desiredPos
      .set(shot.offset[0], shot.offset[1], shot.offset[2])
      .add(this.desiredTarget);
    this.camera.position.copy(this.desiredPos);
    this.controls.target.copy(this.desiredTarget);
    this.initialized = true;
    this.camera.fov = this.fittedFov(shot.fov);
    this.camera.updateProjectionMatrix();
  }
}

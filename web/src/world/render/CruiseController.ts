import * as THREE from 'three';
import { CRUISE } from '@/world/graph/worldContent';
import { sampleContinentHeight, WATER_LEVEL } from '@/world/render/macroTerrain';
import type { ShipTelemetry } from '@/world/nodes/PlayerShip';

/**
 * Sci-Fi Explorer Flight Controller (NEURAL COSMOS).
 *
 * Kinematic flight with damping, Shift Hyper-Boost, speed cap, fixed FOV for
 * motion comfort, pointer-drag free look, scroll glide, and interruptible
 * auto-pilot warp (`flyTo`). Exposes zero-GC live telemetry for the 3D
 * PlayerShip ("VANGUARD-θ") and the Tactical Radar HUD.
 */

export interface CruiseOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  reduceMotion: boolean;
}

const LOOK_SENSITIVITY = 0.0040;
const MAX_PITCH = 0.62;
const DAMPING = 9.0;

export class CruiseController {
  private camera: THREE.PerspectiveCamera;
  private dom: HTMLElement;
  private reduceMotion: boolean;

  private yaw = Math.PI;
  private prevYaw = Math.PI;
  private pitch = -0.16;
  private velocity = new THREE.Vector3();
  private keys = new Set<string>();
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private wheelImpulse = 0;

  private flight: {
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromLook: THREE.Vector3;
    toLook: THREE.Vector3;
    t: number;
    duration: number;
  } | null = null;
  private enabled = true;
  private inputLocked = false;
  private speedMult = 1;
  private exclusions: { x: number; z: number; radius: number }[] = [];
  private history: { position: THREE.Vector3; lookAt: THREE.Vector3 }[] = [];

  readonly telemetry: ShipTelemetry = {
    speed: 0,
    boosting: false,
    flying: false,
    strafe: 0,
    climb: 0,
    yawRate: 0,
  };

  // Scratch vectors
  private tmpDir = new THREE.Vector3();
  private tmpForward = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpWish = new THREE.Vector3();
  private tmpTarget = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();

  setExclusions(list: { x: number; z: number; radius: number }[]): void {
    this.exclusions = list;
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (!this.enabled || this.inputLocked) return;
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    const key = event.key.toLowerCase();
    if (key === 'shift') {
      this.keys.add('shift');
      return;
    }
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(key)) {
      if (target && target.tagName === 'BUTTON') target.blur();
      this.keys.add(key);
      this.cancelFlight();
      event.preventDefault();
    }
  };

  private onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.key.toLowerCase());
  };

  private onWindowBlur = () => {
    this.keys.clear();
    this.dragging = false;
  };

  private onPointerDown = (event: PointerEvent) => {
    if (!this.enabled || this.inputLocked || event.button !== 0) return;
    this.dragging = true;
    this.lastPointer = { x: event.clientX, y: event.clientY };
    this.dom.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent) => {
    if (!this.dragging || !this.enabled) return;
    const dx = event.clientX - this.lastPointer.x;
    const dy = event.clientY - this.lastPointer.y;
    this.lastPointer = { x: event.clientX, y: event.clientY };
    if (Math.abs(dx) + Math.abs(dy) > 1) this.cancelFlight();
    this.yaw -= dx * LOOK_SENSITIVITY;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * LOOK_SENSITIVITY, -MAX_PITCH, MAX_PITCH);
  };

  private onPointerUp = (event: PointerEvent) => {
    this.dragging = false;
    if (this.dom.hasPointerCapture(event.pointerId)) this.dom.releasePointerCapture(event.pointerId);
  };

  private onWheel = (event: WheelEvent) => {
    if (!this.enabled || this.inputLocked) return;
    event.preventDefault();
    this.cancelFlight();
    this.wheelImpulse += THREE.MathUtils.clamp(-event.deltaY * 0.012, -4, 4);
  };

  lockInput(): void {
    this.inputLocked = true;
    this.keys.clear();
    this.dragging = false;
  }

  unlockInput(): void {
    this.inputLocked = false;
  }

  constructor(options: CruiseOptions) {
    this.camera = options.camera;
    this.dom = options.domElement;
    this.reduceMotion = options.reduceMotion;

    const [sx, sy, sz] = CRUISE.spawn;
    this.camera.position.set(sx, sy, sz);
    this.yaw = Math.atan2(-(0 - sx), -(0 - sz));
    this.prevYaw = this.yaw;
    this.pitch = -0.14;
    this.applyOrientation();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    this.dom.addEventListener('pointerdown', this.onPointerDown);
    this.dom.addEventListener('pointermove', this.onPointerMove);
    this.dom.addEventListener('pointerup', this.onPointerUp);
    this.dom.addEventListener('pointercancel', this.onPointerUp);
    this.dom.addEventListener('wheel', this.onWheel, { passive: false });
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value) {
      this.keys.clear();
      this.dragging = false;
      this.velocity.set(0, 0, 0);
      this.flight = null;
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  setSpeedMultiplier(mult: number): void {
    this.speedMult = Math.max(0.5, mult);
  }

  flyTo(position: THREE.Vector3, lookAt: THREE.Vector3, duration = 1.4, recordHistory = true): void {
    this.velocity.set(0, 0, 0);
    this.wheelImpulse = 0;
    const startLook = this.currentLookAt();
    if (recordHistory) {
      this.history.push({
        position: this.camera.position.clone(),
        lookAt: startLook.clone(),
      });
      if (this.history.length > 12) this.history.shift();
    }
    if (this.reduceMotion || duration <= 0) {
      this.camera.position.copy(position);
      this.lookAtPoint(lookAt);
      this.flight = null;
      return;
    }
    const distance = this.camera.position.distanceTo(position);
    const stretched = distance > 120 ? Math.min(3.2, duration + distance / 160) : duration;
    this.flight = {
      from: this.camera.position.clone(),
      to: position.clone(),
      fromLook: startLook,
      toLook: lookAt.clone(),
      t: 0,
      duration: Math.max(0.2, stretched),
    };
  }

  private currentLookAt(): THREE.Vector3 {
    this.camera.getWorldDirection(this.tmpDir);
    return this.camera.position.clone().addScaledVector(this.tmpDir, 42);
  }

  get canGoBack(): boolean {
    return this.history.length > 0;
  }

  get headingYaw(): number {
    return this.yaw;
  }

  goBack(): boolean {
    const prev = this.history.pop();
    if (!prev) return false;
    this.inputLocked = false;
    this.keys.clear();
    this.flight = null;
    this.flyTo(prev.position, prev.lookAt, 1.15, false);
    return true;
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  private cancelFlight(): void {
    if (!this.flight) return;
    this.flight = null;
    this.camera.getWorldDirection(this.tmpDir);
    this.yaw = Math.atan2(-this.tmpDir.x, -this.tmpDir.z);
    this.prevYaw = this.yaw;
    this.pitch = Math.asin(THREE.MathUtils.clamp(this.tmpDir.y, -1, 1));
  }

  private lookAtPoint(point: THREE.Vector3): void {
    const dir = this.tmpDir.copy(point).sub(this.camera.position).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    this.applyOrientation();
  }

  private applyOrientation(): void {
    const dir = this.tmpDir.set(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    this.camera.lookAt(this.tmpTarget.copy(this.camera.position).add(dir));
  }

  update(dt: number): void {
    if (!this.enabled) return;
    const step = Math.min(dt, 0.05);

    if (this.flight) {
      this.flight.t += step;
      const k = THREE.MathUtils.clamp(this.flight.t / this.flight.duration, 0, 1);
      const eased = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const prevX = this.camera.position.x;
      const prevY = this.camera.position.y;
      const prevZ = this.camera.position.z;
      this.camera.position.lerpVectors(this.flight.from, this.flight.to, eased);
      this.tmpLook.lerpVectors(this.flight.fromLook, this.flight.toLook, eased);
      this.lookAtPoint(this.tmpLook);

      const moved = Math.hypot(
        this.camera.position.x - prevX,
        this.camera.position.y - prevY,
        this.camera.position.z - prevZ,
      );
      this.telemetry.speed = moved / Math.max(step, 0.001);
      this.telemetry.boosting = true;
      this.telemetry.flying = true;
      this.telemetry.strafe = 0;
      this.telemetry.climb = 0;
      this.telemetry.yawRate = (this.yaw - this.prevYaw) / Math.max(step, 0.001);
      this.prevYaw = this.yaw;

      if (k >= 1) {
        this.flight = null;
        this.velocity.set(0, 0, 0);
        this.telemetry.speed = 0;
        this.telemetry.boosting = false;
        this.telemetry.flying = false;
      }
      return;
    }

    const forward = this.tmpForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = this.tmpRight.set(-forward.z, 0, forward.x);
    const wish = this.tmpWish.set(0, 0, 0);
    let strafe = 0;
    let climb = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) wish.add(forward);
    if (this.keys.has('s') || this.keys.has('arrowdown')) wish.sub(forward);
    if (this.keys.has('d') || this.keys.has('arrowright')) {
      wish.add(right);
      strafe += 1;
    }
    if (this.keys.has('a') || this.keys.has('arrowleft')) {
      wish.sub(right);
      strafe -= 1;
    }
    if (this.keys.has('e')) {
      wish.y += 1;
      climb += 1;
    }
    if (this.keys.has('q')) {
      wish.y -= 1;
      climb -= 1;
    }

    const boosting = this.keys.has('shift') && wish.lengthSq() > 0;
    const speedCap = CRUISE.speed * this.speedMult * (boosting ? CRUISE.boostMultiplier : 1);
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speedCap);

    if (Math.abs(this.wheelImpulse) > 0.01) {
      this.camera.getWorldDirection(this.tmpDir);
      wish.addScaledVector(this.tmpDir, this.wheelImpulse * 7.5);
      this.wheelImpulse *= Math.exp(-step * 5);
    }

    const blend = 1 - Math.exp(-step * DAMPING);
    this.velocity.lerp(wish, blend);
    this.camera.position.addScaledVector(this.velocity, step);

    const p = this.camera.position;
    const minGroundClear = Math.max(CRUISE.minAltitude, Math.max(WATER_LEVEL, sampleContinentHeight(p.x, p.z)) + 6.5);
    p.y = THREE.MathUtils.clamp(p.y, minGroundClear, CRUISE.maxAltitude);
    p.x = THREE.MathUtils.clamp(p.x, CRUISE.bounds.minX, CRUISE.bounds.maxX);
    p.z = THREE.MathUtils.clamp(p.z, CRUISE.bounds.minZ, CRUISE.bounds.maxZ);
    for (const center of this.exclusions) {
      const dx = p.x - center.x;
      const dz = p.z - center.z;
      const dist = Math.hypot(dx, dz);
      const minDist = center.radius;
      if (dist < minDist && p.y < 12) {
        const push = (minDist - dist) / Math.max(dist, 0.001);
        p.x += dx * push;
        p.z += dz * push;
      }
    }

    this.applyOrientation();

    // Update zero-GC flight telemetry
    let dYaw = this.yaw - this.prevYaw;
    if (dYaw > Math.PI) dYaw -= Math.PI * 2;
    if (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.prevYaw = this.yaw;

    this.telemetry.speed = this.velocity.length();
    this.telemetry.boosting = boosting;
    this.telemetry.flying = false;
    this.telemetry.strafe = strafe;
    this.telemetry.climb = climb;
    this.telemetry.yawRate = dYaw / Math.max(step, 0.001);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
    this.dom.removeEventListener('pointercancel', this.onPointerUp);
    this.dom.removeEventListener('wheel', this.onWheel);
  }
}

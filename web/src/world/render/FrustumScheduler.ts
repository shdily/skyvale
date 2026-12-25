import * as THREE from 'three';

/**
 * Mainstream Open-World View-Frustum Active Animation Scheduler.
 *
 * Ensures ONLY objects currently inside the live camera view frustum AND within
 * active range run dynamic animations:
 * - Beyond fog visibility radius -> hidden & dormant (`visible: false, animateDt: 0`)
 * - Outside camera frustum (behind or off-screen) -> dormant (`visible: true, animateDt: 0`)
 * - Inside frustum, near hero zone (< nearRadius) -> full 60 Hz animation
 * - Inside frustum, mid-ground zone -> smooth 20 Hz accumulated-dt animation (1/3 CPU cost)
 *
 * Zero-GC hot path using pre-allocated Matrix4, Frustum, and Sphere scratch objects.
 */

export interface ActivityQueryResult {
  visible: boolean;
  inFrustum: boolean;
  /** Elapsed delta-time to pass to entity.update(animateDt); 0 means dormant/skip this frame! */
  animateDt: number;
}

export class FrustumScheduler {
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly camPos = new THREE.Vector3();
  private readonly midAccum = new Map<string, number>();

  /** Live telemetry counters (updated each frame for debugging / HUD verification). */
  visibleActiveCount = 0;
  dormantCulledCount = 0;

  beginFrame(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    this.camPos.setFromMatrixPosition(camera.matrixWorld);
    this.visibleActiveCount = 0;
    this.dormantCulledCount = 0;
  }

  /** Fast pure frustum + distance test for world props (dragon, roads, islands, gates). */
  isSphereVisible(x: number, y: number, z: number, radius: number, maxDist: number): boolean {
    const dx = x - this.camPos.x;
    const dy = y - this.camPos.y;
    const dz = z - this.camPos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq > maxDist * maxDist) return false;
    this.sphere.center.set(x, y, z);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  }

  /**
   * Evaluate visibility and stepped animation dt for a named dynamic entity.
   * Mid-ground visible entities accumulate dt and update at ~20 Hz to preserve motion speed
   * while slashing CPU matrix/shader overhead.
   */
  evaluate(
    id: string,
    x: number,
    y: number,
    z: number,
    radius: number,
    dt: number,
    options: {
      maxVisibleDist: number;
      maxActiveDist: number;
      nearFullRateDist?: number;
      forceVisible?: boolean;
    },
  ): ActivityQueryResult {
    const dx = x - this.camPos.x;
    const dy = y - this.camPos.y;
    const dz = z - this.camPos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    const maxVisSq = options.maxVisibleDist * options.maxVisibleDist;

    if (!options.forceVisible && dSq > maxVisSq) {
      this.dormantCulledCount += 1;
      return { visible: false, inFrustum: false, animateDt: 0 };
    }

    this.sphere.center.set(x, y, z);
    // Add generous 18m shadow-margin before full subtree visibility culling so edge shadows never pop!
    this.sphere.radius = radius + 18;
    const inRenderFrustum = this.frustum.intersectsSphere(this.sphere);
    if (!inRenderFrustum) {
      this.dormantCulledCount += 1;
      return { visible: Boolean(options.forceVisible), inFrustum: false, animateDt: 0 };
    }

    this.sphere.radius = radius;
    const inFrustum = this.frustum.intersectsSphere(this.sphere);
    if (!inFrustum) {
      this.dormantCulledCount += 1;
      return { visible: true, inFrustum: false, animateDt: 0 };
    }

    const maxActSq = options.maxActiveDist * options.maxActiveDist;
    if (!options.forceVisible && dSq > maxActSq) {
      this.dormantCulledCount += 1;
      return { visible: true, inFrustum: true, animateDt: 0 };
    }

    const nearDist = options.nearFullRateDist ?? 125;
    if (dSq <= nearDist * nearDist) {
      this.visibleActiveCount += 1;
      this.midAccum.delete(id);
      return { visible: true, inFrustum: true, animateDt: dt };
    }

    // Mid-ground visible entity: step smoothly at 20 Hz using accumulated dt
    const nextAccum = (this.midAccum.get(id) ?? 0) + dt;
    if (nextAccum < 0.05) {
      return { visible: true, inFrustum: true, animateDt: 0 };
    }
    this.midAccum.set(id, 0);
    this.visibleActiveCount += 1;
    return { visible: true, inFrustum: true, animateDt: Math.min(nextAccum, 0.12) };
  }
}

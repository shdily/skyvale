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
  private readonly entities = new Map<string,ActivityQueryResult & { pending: number }>();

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
   * Evaluate a named entity. The result belongs to that id and is valid
   * until its next evaluation. Do not retain it as a history sample.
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
    let q = this.entities.get(id);
    if (!q) {
      q = {visible:false,inFrustum:false,animateDt:0,pending:0};
      this.entities.set(id,q);
    }
    q.animateDt = 0;
    q.inFrustum = false;
    q.visible = !!options.forceVisible || dSq <= options.maxVisibleDist * options.maxVisibleDist;
    if (q.visible) {
      // One plane walk covers both the animated sphere and its extra 18m
      // shadow margin, including a possible failure at a different plane.
      q.inFrustum = true;
      const planes = this.frustum.planes;
      for (let i = 0; i < 6; i++) {
        const p = planes[i], n = p.normal;
        const edge = x*n.x + y*n.y + z*n.z + p.constant + radius;
        if (edge >= 0) continue;
        q.inFrustum = false;
        if (edge < -18) {
          q.visible = !!options.forceVisible;
          break;
        }
      }
    }
    if (!q.inFrustum || (!options.forceVisible && dSq > options.maxActiveDist * options.maxActiveDist)) {
      q.pending = 0;
      this.dormantCulledCount++;
      return q;
    }
    q.pending += dt;
    const near = options.nearFullRateDist ?? 125;
    // Preserve the elapsed time on every sub-step. At 60 Hz an accumulator
    // written only at the threshold would leave all midrange actors frozen.
    if (dSq <= near*near || q.pending >= .05) {
      q.animateDt = Math.min(q.pending,.12);
      q.pending = 0;
      this.visibleActiveCount++;
    }
    return q;
  }
}

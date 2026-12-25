import * as THREE from 'three';

// World-space footsteps persist across camera changes, including reflections.
// Only live contacts travel with the player. Water rings stay where they began.
export class FieldMotion {
  readonly foot = new THREE.Vector4(0, -1000, 0, 0);
  readonly trail = new THREE.Vector4(0, -1000, 0, 0);
  readonly rings = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 2, 0));
  private ringIndex = 0;
  private untilStroke = 0;
  private wet = false;

  clear() {
    if (!this.foot.w) return;
    this.foot.w = this.trail.w = 0;
    this.untilStroke = 0;
    this.wet = false;
    for (const ring of this.rings) ring.w = 0;
  }

  step(p: THREE.Vector3, speed: number, depth: number, dt: number, reduced: boolean) {
    const { foot, trail } = this;
    const dx = foot.x - p.x, dz = foot.z - p.z;
    if (dx * dx + dz * dz > 9 || Math.abs(foot.y - p.y) > 2) this.clear();
    if (!foot.w) trail.set(p.x, p.y, p.z, 0);
    foot.set(p.x, p.y, p.z, reduced ? .55 : 1);
    const follow = 1 - Math.exp(-dt * (reduced ? 9 : 3.8));
    trail.x += (p.x - trail.x) * follow;
    trail.y += (p.y - trail.y) * follow;
    trail.z += (p.z - trail.z) * follow;
    trail.w += (Math.min(1, speed * .35) * foot.w - trail.w) * follow;

    for (const ring of this.rings) {
      if (ring.w && (ring.z += dt) >= 1.65) ring.w = 0;
    }
    if (depth <= .035) {
      this.wet = false;
      return;
    }
    this.untilStroke -= dt;
    if (!this.wet || this.untilStroke <= 0) {
      const effort = Math.min(1, speed * .34);
      const weight = this.wet ? .27 + .73 * effort : 1.25;
      this.rings[this.ringIndex].set(p.x, p.z, 0, weight * foot.w);
      this.ringIndex = (this.ringIndex + 1) % this.rings.length;
      this.untilStroke = .87 - .60 * effort;
      this.wet = true;
    }
  }
}

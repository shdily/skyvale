import * as THREE from 'three';
import { disposeSubtree } from '@/scene3d/shared/studioKit';

export class TrainingAstrolabe {
  readonly group = new THREE.Group();
  private readonly dial: THREE.Mesh;
  private readonly signal: THREE.MeshLambertMaterial;

  constructor(compact: boolean) {
    const bowl = new THREE.MeshLambertMaterial({ color: '#684e2f' });
    this.signal = new THREE.MeshLambertMaterial({ color: '#82ccc9', emissive: '#82ccc9', emissiveIntensity: 0.5 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.70, 0.78, compact ? 12 : 32), bowl);
    base.position.y = 0.40;
    const table = new THREE.Mesh(new THREE.CylinderGeometry(0.77, 0.56, 0.13, compact ? 16 : 40), bowl);
    table.position.y = 0.85;
    this.dial = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.030, 7, compact ? 24 : 60), this.signal);
    this.dial.position.y = 1.25;
    const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, compact ? 0 : 1), this.signal);
    crystal.position.y = 1.28;
    this.group.add(base, table, this.dial, crystal);
    this.group.visible = false;
  }

  preview(color: string, strength: number): void {
    this.signal.color.set(color);
    this.signal.emissive.set(color);
    this.signal.emissiveIntensity = 0.4 + strength * 0.65;
  }

  update(dt: number, reducedMotion: boolean): void {
    if (!this.group.visible || reducedMotion) return;
    this.dial.rotation.y += dt * 1.1;
    this.dial.rotation.z += dt * 0.42;
  }

  dispose(): void {
    disposeSubtree(this.group);
    this.group.removeFromParent();
  }
}

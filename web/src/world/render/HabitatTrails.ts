import * as THREE from 'three';
import { WILD_HABITATS } from '../rpg/wildHabitats';
import { ADVENTURE_CAMPS } from './adventureLocations';
import { sampleContinentHeight } from './macroTerrain';

/** Small ground markers on the walkable approach from each camp. */
export class HabitatTrails {
  readonly group = new THREE.Group();
  private readonly routes: { petId: string; x: number; z: number; mesh: THREE.InstancedMesh }[] = [];
  private readonly geometry: THREE.ShapeGeometry;
  private readonly material = new THREE.MeshBasicMaterial({ color: '#e0b276', side: THREE.DoubleSide });

  constructor() {
    this.group.name = 'habitat-trails';
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.36);
    shape.lineTo(0.32, -0.30);
    shape.lineTo(0, -0.14);
    shape.lineTo(-0.32, -0.30);
    shape.closePath();
    this.geometry = new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2);

    const marker = new THREE.Object3D();
    for (const site of WILD_HABITATS) {
      const camp = ADVENTURE_CAMPS[site.sectorId];
      const startX = camp.x + 1.65;
      const startZ = camp.z + camp.arrivalOffsetZ;
      const dx = site.x - startX;
      const dz = site.z - startZ;
      marker.rotation.y = Math.atan2(dx, dz);
      const fractions = [0.18, 0.35, 0.52, 0.69, 0.83];
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, fractions.length);
      fractions.forEach((fraction, index) => {
        const x = startX + dx * fraction;
        const z = startZ + dz * fraction;
        marker.position.set(x, sampleContinentHeight(x, z) + 0.11, z);
        marker.updateMatrix();
        mesh.setMatrixAt(index, marker.matrix);
      });
      mesh.computeBoundingSphere();
      mesh.visible = false;
      this.routes.push({ petId: site.petId, x: site.x, z: site.z, mesh });
      this.group.add(mesh);
    }
  }

  update(x: number, z: number, owned: Readonly<Record<string, number>>): void {
    for (const route of this.routes) {
      route.mesh.visible = !owned[route.petId] && (x - route.x) ** 2 + (z - route.z) ** 2 <= 34 ** 2;
    }
  }

  dispose(): void {
    for (const route of this.routes) route.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}

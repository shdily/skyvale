import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoulder } from './painterly/boulder';
import { painterlyAir } from './painterly/air';
import { createPainterlySolid, paintSolid } from './painterly/paint';
import { createCutStone, pointedArch } from './painterly/cutStone';
import { MasonryBatch, createPieceMaterial } from './painterly/masonry';
import type { HeightAt } from './renderedGround';

interface VistaPlace { x: number; z: number }
interface VistaObstacle extends VistaPlace { radius: number; top:number }
type Palette = readonly [string, string, string];

// Body, coping and foundation stone for each region.
const palettes: readonly Palette[] = [
  ['#efd2a6', '#fff2d2', '#8b7961'],
  ['#cbc9b8', '#e6e2cd', '#8f937e'],
  ['#c9c7c2', '#e4dfd3', '#8f8c8a'],
];

interface StoneBatch {
  pieces: MasonryBatch;
  rocks: THREE.BufferGeometry[];
  group: THREE.Group;
  carved: THREE.Material;
  origin: VistaPlace;
  obstacles: VistaObstacle[];
  heightAt: HeightAt;
  palette: Palette;
}

function outcrop(batch: StoneBatch, dx: number, dz: number, radius: number, peak: number, phase: number) {
  const x = batch.origin.x + dx, z = batch.origin.z + dz;
  const stone = createBoulder(radius, Math.round(x * 31 + z * 71));
  stone.computeBoundingBox();
  const box = stone.boundingBox!;
  const sy = peak / box.max.y;
  stone.scale(radius / box.max.x, sy, radius * 0.76 / box.max.z);
  stone.rotateY(phase);
  stone.translate(x, batch.heightAt(x, z) - 0.12, z);
  paintSolid(stone, stone.userData.boulderTint, { scale: 0.9 / radius + 0.5, moss: 0.4, seed: phase });
  batch.rocks.push(stone);
  if (peak > 1.65) batch.obstacles.push({ x, z, radius: radius * 0.79, top:batch.heightAt(x,z)-.12+peak });
}

function pillar(batch: StoneBatch, dx: number, dz: number, width: number, height: number, yaw: number, lean = 0) {
  const x = batch.origin.x + dx, z = batch.origin.z + dz;
  const base = batch.heightAt(x, z) - 0.22;
  const [body, light, damp] = batch.palette;
  const pieces = batch.pieces;
  pieces.box(x, base + 0.18, z, width + 0.50, 0.78, width + 0.42, yaw, damp);
  pieces.box(x, base + 0.69, z, width + 0.26, 0.24, width + 0.20, yaw, light);
  const courses = Math.ceil(height / 0.63);
  const rise = height / courses;
  for (let row = 0; row < courses; row++) {
    const t = (row + 0.5) / courses;
    const w = width * (1 - 0.10 * t), depth = w * 0.90;
    const turn = row % 2 === 0 ? yaw : yaw + Math.PI / 2;
    const length = row % 2 === 0 ? w : depth;
    const transverse = row % 2 === 0 ? depth : w;
    const split = length * (0.5 + 0.09 * Math.sin(row + dx));
    for (const [start, end] of [[0, split], [split, length]]) {
      const offset = (start + end - length) / 2;
      pieces.box(x + lean * t + Math.cos(turn) * offset, base + 0.81 + rise * (row + 0.5),
        z - Math.sin(turn) * offset, end - start, rise, transverse, turn, body);
    }
  }
  const neck = base + 0.81 + height;
  pieces.box(x + lean, neck + .06, z, width * 1.03, .12, width * .96, yaw, damp);
  pieces.box(x + lean, neck + .225, z, width * 1.08, .21, width * 1.02, yaw, body);
  pieces.box(x + lean, neck + .37, z, width * 1.12, .08, width * 1.07, yaw, '#b78b51');
  pieces.box(x + lean, neck + .535, z, width * 1.20, .25, width * 1.14, yaw, light);
  batch.obstacles.push({ x, z, radius: width * 0.71 + 0.16, top:neck+.66 });
  return neck + 0.66;
}

// Inlaid compass stones mark the two approaches to a lookout. Built into
// the same instance batch as the piers, with no additional material pass.
function compass(batch: StoneBatch, x: number, y: number, z: number, yaw: number, depth: number, size: number) {
  for (const side of [-1, 1]) {
    const diamond = (offset: number, width: number, color: string) => {
      const r = side * (depth + offset);
      batch.pieces.box(x + Math.sin(yaw)*r, y, z + Math.cos(yaw)*r,
        width*size, width*size, .075, yaw, color, false, 0, Math.PI/4);
    };
    diamond(.018, .61, '#b7803e');
    diamond(.051, .48, '#216974');
    diamond(.084, .24, '#ffdb81');
  }
}

function waystone(batch: StoneBatch, dx: number, dz: number, yaw: number) {
  const x = batch.origin.x + dx, z = batch.origin.z + dz;
  const y = batch.heightAt(x, z) - 0.12;
  const [body, light, damp] = batch.palette;
  batch.pieces.box(x,y + 0.02,z,1.48,0.46,1.24,yaw,damp);
  batch.pieces.box(x,y + .355,z,1.23,.21,.94,yaw,light);
  batch.pieces.box(x,y + 1.18,z,1.02,1.44,.64,yaw,body);
  batch.pieces.box(x,y + 1.18,z,.51,1.44,.70,yaw,'#287b80');
  compass(batch,x,y + 1.28,z,yaw,.35,1);
  batch.pieces.box(x,y + 1.97,z,1.1,.14,.76,yaw,damp);
  batch.pieces.box(x,y + 2.15,z,1.24,.22,.87,yaw,light);
  batch.pieces.box(x,y + 2.33,z,.84,.14,.65,yaw,body);
  batch.pieces.box(x,y + 2.50,z,.42,.20,.42,yaw,'#d3a24b');
  batch.obstacles.push({ x, z, radius: 0.70, top:y+2.6 });
}

function buildVista(batch: StoneBatch, index: number) {
  if (index % 3 === 0) {
    outcrop(batch, -12.9, 4.0, 3.1, 2.45, 0.64);
    outcrop(batch, -6.4, 2.1, 1.55, 1.02, 1.5);
    outcrop(batch, 11.4, 1.1, 2.1, 1.65, 0.95);
    const westGround = batch.heightAt(batch.origin.x - 12.7, batch.origin.z - 4.0);
    const eastGround = batch.heightAt(batch.origin.x - 7.2, batch.origin.z - 4.4);
    const spring = Math.max(westGround, eastGround) + 3.58;
    // Both abaci share the same spring line even when the piers stand on different ledges.
    const yaw = Math.atan2(0.4, 5.5);
    const top = pillar(batch, -12.7, -4.0, 2.05, spring - westGround, yaw);
    pillar(batch, -7.2, -4.4, 1.84, spring - eastGround, yaw);
    const span = Math.hypot(5.5, 0.4) / 2;
    const arch = pointedArch(span, 0.83, 1.29, batch.carved, 'vista');
    arch.position.set(batch.origin.x - 9.95, top, batch.origin.z - 4.2);
    arch.rotation.y = yaw;
    batch.group.add(arch);
    const crown = Math.sqrt(span * (span + 2 * span * .35));
    compass(batch, arch.position.x, top + crown + .11, arch.position.z, yaw, .745, 1.14);
    waystone(batch, 5.8, -3.2, -0.15);
  } else if (index % 3 === 1) {
    outcrop(batch, 13.4, 5.2, 3.6, 3.12, 1.0);
    outcrop(batch, 7.7, 4.8, 1.62, 1.22, 0.28);
    outcrop(batch, -11.9, 0.7, 2.8, 1.61, 1.95);
    pillar(batch, -11.2, -5.2, 1.58, 6.05, 0.21, 0.26);
    pillar(batch, 11.1, -4.8, 2.12, 7.65, 0.24, 0.18);
    pillar(batch, 13.3, -7.9, 1.78, 5.25, -0.29, -0.30);
    waystone(batch, -4.9, -2.0, 0.22);
  } else {
    outcrop(batch, -11.8, 4.2, 3.3, 3.15, 0.34);
    outcrop(batch, 11.3, 5.0, 2.9, 2.49, 1.3);
    outcrop(batch, -6.2, 0.9, 1.63, 0.96, 0.98);
    pillar(batch, -9.4, -4.1, 2.5, 7.3, -0.10, -0.30);
    pillar(batch, -13.1, -6.6, 1.74, 4.25, 0.27, -0.34);
    pillar(batch, 10.5, -4.8, 2.18, 5.18, 0.10, 0.46);
    waystone(batch, 5.25, -1.8, -0.25);
  }
}

export class ExpeditionVistas {
  readonly group = new THREE.Group();
  readonly obstacles: VistaObstacle[] = [];
  private readonly dressed = createPieceMaterial();
  private readonly carved = createCutStone('#e8ca9f', 'arch');
  private readonly stone = createPainterlySolid(painterlyAir());

  constructor(places: readonly VistaPlace[], heightAt: HeightAt) {
    this.group.name = 'expedition-vistas';
    places.forEach((origin, index) => {
      const group = new THREE.Group();
      group.name = `expedition-vista-${index + 1}`;
      const batch: StoneBatch = {
        pieces: new MasonryBatch(), rocks: [], group, carved: this.carved, origin, heightAt,
        obstacles: this.obstacles, palette: palettes[index % palettes.length],
      };
      buildVista(batch, index);
      batch.pieces.build(group, this.dressed, true);
      const rocks = new THREE.Mesh(mergeGeometries(batch.rocks)!, this.stone);
      batch.rocks.forEach(rock => rock.dispose());
      rocks.castShadow = rocks.receiveShadow = true;
      group.add(rocks);
      this.group.add(group);
    });
  }

  dispose() {
    this.group.traverse(child => {
      if (child instanceof THREE.InstancedMesh) child.dispose();
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    this.dressed.dispose();
    this.carved.dispose();
    this.stone.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}

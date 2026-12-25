import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createCutStone, pointedArch } from './cutStone';

export const LUNAR_LEVEL = -0.065;
const bedTop = -0.20;
const treadWidth = 4.83;

// Each bay follows the existing walkable half-width, including the narrow
// return between the observatory and the far court. Both LODs share the bed.
const bays = [
  [-55, -30, 14.5], [-30, -28, 8.8], [-28, -8, 13.5],
  [-8, 34, 8.8], [34, 51, 14.5],
] as const;

// The pool is opaque. Reconstruct the submerged slab edges in the water
// shader from the same footprint that supplies the physical foundation.
export const LUNAR_BED = /* glsl */ `
  float lunarShore(vec2 p) {
    float edge = 1000.0;
    ${bays.map(([start, end, half]) => `
    edge = min(edge,max(abs(p.x)-${half.toFixed(1)},abs(p.y-(${((start+end)/2).toFixed(1)}))-${((end-start)/2).toFixed(1)}));`).join('\n')}
    return edge;
  }
  vec3 lunarBed(vec2 p, float depth) {
    vec2 cell = p / vec2(1.43,0.98);
    vec2 pixel = max(fwidth(cell),vec2(0.0001));
    cell.x += 0.5 * mod(floor(cell.y),2.0);
    vec2 seam = abs(fract(cell+0.5)-0.5);
    vec2 joint = 1.0-smoothstep(vec2(0.0),vec2(0.028)+pixel,seam);
    float cut = max(joint.x,joint.y) * (1.0-smoothstep(0.04,0.19,max(pixel.x,pixel.y)));
    float tint = 0.90+0.16*pondHash(floor(cell));
    return mix(uShallow*tint*(1.0-0.46*cut),uDeep,smoothstep(0.10,0.78,depth));
  }
`;

export const LUNAR_DEPTH = LUNAR_LEVEL - bedTop;

/** Processional slabs, submerged side courts, pier foundations and vault ribs. */
export function mirrorCauseway(lowSpec: boolean, arches: readonly number[], stone: THREE.Material, skirt: THREE.Material) {
  const group = new THREE.Group();
  group.name = 'mirror-causeway';
  const dark: THREE.Matrix4[] = [], light: THREE.Matrix4[] = [];
  const slab = (batch: THREE.Matrix4[], x: number, top: number, z: number, w: number, h: number, d: number) =>
    batch.push(new THREE.Matrix4().makeScale(w,h,d).setPosition(x,top-h/2,z));
  const addBatch = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, transforms: THREE.Matrix4[]) => {
    const mesh = new THREE.InstancedMesh(geometry,material,transforms.length);
    mesh.name = name;
    transforms.forEach((matrix,i) => mesh.setMatrixAt(i,matrix));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  for (const [i, [start, end, half]] of bays.entries()) {
    slab(dark,0,bedTop,(start+end)/2,2*half,0.92,end-start);
    for (const side of [-1,1]) {
      // Thin copings at the actual edge of the shallow ledge. No rail runs
      // through the flanking rune pads or across a guard curtain.
      slab(dark,side*half,0.035,(start+end)/2,0.26,0.46,end-start);
      slab(light,side*half,0.052,(start+end)/2,0.115,0.04,end-start);
      if (i > 0) {
        const previous = bays[i-1][2];
        const span = Math.abs(previous-half);
        const x = side*(previous+half)/2;
        slab(dark,x,0.035,start,span-0.26,0.46,0.26);
        slab(light,x,0.052,start,span-0.115,0.04,0.115);
      }
    }
  }
  // The bedding course remains above water in the 24 mm joints. The crowns
  // coincide with travelConfig.heightAt, from the exit all the way to spawn.
  slab(dark,0,-0.038,-2,treadWidth,0.36,106);
  const treads: THREE.Matrix4[] = [];
  for (let z = -54; z <= 50; z += 2) {
    treads.push(new THREE.Matrix4().makeTranslation(0,-0.12,z));
    for (const side of [-1,1]) {
      slab(light,side*2.23,0.009,z,0.074,0.036,1.90);
      if (z === -18 || Math.abs(z) === 50)
        slab(dark,side*5.05,0,z,5.25,0.28,3.78);
    }
  }
  const step = lowSpec ? new THREE.BoxGeometry(treadWidth,0.24,1.976)
    : new RoundedBoxGeometry(treadWidth,0.24,1.976,2,0.033);
  addBatch('mirror-stone-treads',step,stone,treads);

  // Pair the principal voussoirs with a projecting inner order. The cross
  // ribs and the side arcade spring from the same projecting abacus.
  const ribs = createCutStone('#a1aabc','arch');
  const spring = 6.78;
  for (const [i,z] of arches.entries()) {
    const order = pointedArch(9.16,0.34,1.58,ribs);
    order.position.set(0,spring,z);
    group.add(order);
    for (const side of [-1,1]) {
      const x = side * 9.6;
      slab(dark,x,-0.11,z,2.84,1.88,2.84);
      slab(light,x,0,z,2.42,0.20,2.42);
      slab(dark,side*7.85,0,z+0.75,0.86,0.55,0.86);
      slab(light,x,0.47,z,1.97,0.11,1.97);
      slab(light,x,6.27,z,1.48,0.18,1.48);
      slab(light,x,spring,z,1.97,0.15,1.98);
      if (i > 0 && !lowSpec) {
        const span = (arches[i-1] - z)/2;
        const longitudinal = pointedArch(span,0.68,0.96,ribs);
        longitudinal.rotation.y = Math.PI/2;
        longitudinal.position.set(x,spring,z+span);
        group.add(longitudinal);
      }
    }
  }
  addBatch('mirror-court-foundations',new THREE.BoxGeometry(),skirt,dark);
  addBatch('mirror-coping-and-imposts',new THREE.BoxGeometry(),createCutStone('#b0bfd0','flags'),light);
  return group;
}

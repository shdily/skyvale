import * as THREE from 'three';
import type { Craft, Point } from '../marketCraft';
import { CITY_CITRUS } from './cityLeafPaint';

// Interleave the two shoulders with the cheek. Seen from a street, the long
// edges between latitude circles no longer line up in flat vertical stripes.
// All mandarins share the same 26 vertices and continuous radial normals.
function rind() {
  const p = [0, 1, 0], index: number[] = [];
  for (let j = 0; j < 3; j++) {
    // At this latitude the cap and the widest cheek triangles have
    // matching inradii, keeping the broadside as round as the poles.
    const h = (1-j)*.652, radius = Math.sqrt(1-h*h);
    for (let i = 0; i < 8; i++) {
      const angle = Math.PI*.25*(i+(j===1 ? .5 : 0));
      p.push(radius*Math.cos(angle),h,radius*Math.sin(angle));
    }
  }
  p.push(0,-1,0);
  for (let i = 0; i < 8; i++) {
    const a = 1+i, b = 1+(i+1)%8;
    index.push(0,b,a, a,b,a+8, b,b+8,a+8,
      a+8,b+16,a+16, a+8,b+8,b+16, a+16,b+16,25);
  }
  const g = new THREE.BufferGeometry(), radial = new THREE.Float32BufferAttribute(p,3);
  g.setAttribute('position',radial);
  g.setAttribute('normal',radial);
  g.setIndex(index);
  return g;
}
const mandarin = rind();

export function springCitrus(c: Craft, edge: Point, k: number, small: boolean, seed: number) {
  const [x,y,z] = edge;
  const radius = (small ? .224 : .307)*k;
  // Retain the original projected area after rounding the old inscribed
  // icosahedra. The stem pole of each fruit stays inside the opaque spray.
  c.plant(mandarin,small ? '#ffce57' : '#ff8d27',CITY_CITRUS,
    x,y-(small ? .12 : .17)*k,z,radius,radius*.965,radius,2.39996*seed);
}

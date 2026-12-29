import * as THREE from 'three';
import { makeFlutedColumnGeometry } from './cutStone';

type Course = 'foot' | 'capital' | 'slab' | 'tread';
const SIN60 = Math.sqrt(.75);
const SIN45 = Math.SQRT1_2;
// Two polished facets, sloping 30 and 60 degrees between the level
// landing and a vertical face. The normals still meet both tangents.
const ARRIS = 1 / (1 + Math.sqrt(3));

// Build in metres: a 42 m coping and a 74 mm inlay must not stretch the
// same unit bevel. The seated silver inlays never expose their undersides.
export class MoonStone {
  private readonly pos: number[] = [];
  private readonly normals: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  private cap(first: number, count: number, reverse: boolean) {
    for (let i = 1; i + 1 < count; i++) {
      const k = first + i;
      this.index.push(first, reverse ? k + 1 : k, reverse ? k : k + 1);
    }
  }

  // Clipped corners in plan. The marble crowns have rounded shoulders
  // with a level centre. The deeper obsidian courses have a swept hollow
  // between the two rolls, inverted under the projecting capitals.
  course(x: number, top: number, z: number, w: number, h: number, d: number, kind: Course = 'slab', compact = false) {
    const support = kind === 'foot' || kind === 'capital';
    const round = kind === 'tread';
    const radius = round ? .033 : Math.min(support ? .106 : .047, .225 * h, .1 * w, .1 * d);
    const count = round && !compact ? 16 : 8;
    let previous = -1;
    const ring = (y: number, inset: number, side: number, up: number) => {
      const first = this.pos.length / 3;
      const dx = w / 2 - inset, dz = d / 2 - inset;
      const clip = round ? radius - inset : Math.min(support ? .125 : .048, w * .09, d * .09);
      for (let corner = 0; corner < 4; corner++) {
        const sx = corner === 0 || corner === 3 ? -1 : 1;
        const sz = corner < 2 ? -1 : 1;
        const point = (nx: number, nz: number) => {
          const px = sx * (dx - clip * (1 - nx)), pz = sz * (dz - clip * (1 - nz));
          this.pos.push(x + px, top - h + y, z + pz);
          this.normals.push(sx * nx * side, up, sz * nz * side);
          this.uv.push(.5 + px / w, .5 + pz / d);
        };
        if (!clip) {
          point(0,0);
        } else if (corner % 2) {
          point(0,1);
          if (count === 16) { point(.5,SIN60); point(SIN60,.5); }
          point(1,0);
        } else {
          point(1,0);
          if (count === 16) { point(SIN60,.5); point(.5,SIN60); }
          point(0,1);
        }
      }
      if (previous < 0) this.cap(first,count,false);
      else for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const a = first + (clip ? i : Math.floor(i * 4 / count));
        const b = first + (clip ? j : Math.floor(j * 4 / count));
        if (a !== b) this.index.push(previous + i,a,b);
        this.index.push(previous + i,b,previous + j);
      }
      previous = first;
    };
    const r = radius, bevel = kind === 'slab' || (round && compact);
    if (support || (kind === 'slab' && top > h)) {
      ring(0,r,0,-1);
      if (bevel) ring(r*ARRIS,r*ARRIS,SIN45,-SIN45);
      else {
        ring(r*(1-SIN60),r*.5,.5,-SIN60);
        ring(r*.5,r*(1-SIN60),SIN60,-.5);
      }
      ring(r,0,1,0);
      if (support) ring(h*(kind === 'foot' ? .61 : .39),Math.min(.018,h*.044),1,0);
    } else {
      // The buried foot of each paver seats fully on its bedding.
      ring(0,0,1,0);
    }
    ring(h-r,0,1,0);
    if (bevel) ring(h-r*ARRIS,r*ARRIS,SIN45,SIN45);
    else {
      ring(h-r*.5,r*(1-SIN60),SIN60,.5);
      ring(h-r*(1-SIN60),r*.5,.5,SIN60);
    }
    ring(h,r,0,1);
    this.cap(previous,round ? 4 : count,true);
  }

  // Broad flat crown and sloped arrises along the long axis. The two ends
  // are cut square so the silver edge trim can meet at a right-angle joint.
  rail(x: number, top: number, z: number, w: number, h: number, d: number, inlay = false) {
    const alongX = w > d;
    const a = Math.min(w,d)/2, b = Math.max(w,d)/2;
    const r = Math.min(.045, a*.38, h*.45);
    const roll = h <= .04;
    const count = inlay ? 3 : roll ? 12 : 8;
    const first = this.pos.length / 3;
    for (const v of [-b,b]) {
      const point = (u: number, y: number, nx: number, ny: number) => {
        this.pos.push(x + (alongX ? v : u),top + y,z + (alongX ? -u : v));
        this.normals.push(alongX ? 0 : nx,ny,alongX ? -nx : 0);
        this.uv.push(.5 + u/(2*a), .5 + v/(2*b));
      };
      if (inlay) {
        // Both ends finish 38 mm in from the joint. The open edge beds
        // 2 mm into solid marble over the full length of the inlay.
        point(-a,-h,-.5,SIN60);
        point(a,-h,.5,SIN60);
        point(0,0,0,1);
        continue;
      }
      if (roll) {
        point(a-r,-h,0,-1);
        point(a-r*ARRIS,-h+r*ARRIS,SIN45,-SIN45);
        point(a,-h+r,1,0);
      } else {
        point(-a,-h,-1,0);
        point(a,-h,1,0);
      }
      point(a,-r,1,0);
      point(a-r*ARRIS,-r*ARRIS,SIN45,SIN45);
      point(a-r,0,0,1);
      point(-a+r,0,0,1);
      point(-a+r*ARRIS,-r*ARRIS,-SIN45,SIN45);
      point(-a,-r,-1,0);
      if (roll) {
        point(-a,-h+r,-1,0);
        point(-a+r*ARRIS,-h+r*ARRIS,-SIN45,-SIN45);
        point(-a+r,-h,0,-1);
      }
    }
    // Sawn ends need their own normals, independent of the curved flanks.
    for (const side of [0,1]) {
      const start = this.pos.length / 3;
      const sign = side ? 1 : -1;
      for (let i=0; i<count; i++) {
        const k = (first + count*side + i) * 3;
        this.pos.push(this.pos[k],this.pos[k+1],this.pos[k+2]);
        this.normals.push(alongX ? sign : 0, 0, alongX ? 0 : sign);
        this.uv.push(.5 + (alongX ? this.pos[k+2]-z : this.pos[k]-x)/(2*a),1 + (this.pos[k+1]-top)/h);
      }
      this.cap(start,count,!side);
    }
    for (let i = inlay ? 1 : 0; i < count; i++) {
      const a = first+i, b = first+(i+1)%count;
      this.index.push(a,b,b+count, a,b+count,a+count);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.name = 'lunar-ashlar';
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normals,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.index);
    return g;
  }
}

export function moonFoot(width: number, height: number) {
  const stone = new MoonStone();
  stone.course(0,height/2,0,width,height,width,'foot');
  return stone.geometry();
}

// Stone capitals and solid seats enclose the flat end discs. Leave the
// original shaft triangulation, surface normals and UV interpolation intact.
// Only the four armillary columns have daylight under their bottom disks.
export function moonShaft(top: number, base: number, height: number, flutes: number, keepBottom = false) {
  const g = makeFlutedColumnGeometry(top,base,height,flutes);
  const [side,cap,foot] = g.groups;
  if (!g.index || !side || !cap || !foot || side.start !== 0 || cap.start !== side.count) return g;
  const index = g.index.array;
  const trimmed = index.slice(0,side.count + (keepBottom ? foot.count : 0));
  if (keepBottom) trimmed.set(index.subarray(foot.start,foot.start+foot.count),side.count);
  g.setIndex(new THREE.BufferAttribute(trimmed,1));
  g.clearGroups();
  g.name = 'lunar-shaft';
  return g;
}

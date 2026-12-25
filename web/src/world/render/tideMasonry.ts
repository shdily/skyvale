import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCutStone, makeFlutedColumnGeometry } from './painterly/cutStone';
import { markJoinery } from './painterly/joinery';

export const TIDE_BRAZIER_X = 7.6;
export const TIDE_COLUMN_X = 9.5;
const EDGE = -21.6; // same end as the takeoff ledge in travelConfig
const START = 55;

export function tideShaft(broken: boolean) {
  const h = broken ? 8.2 : 14.5;
  const geo = makeFlutedColumnGeometry(broken ? 0.88 : 0.84, 1.06, h, 20);
  const p = geo.getAttribute('position');
  const tint = new Float32Array(p.count*3);
  for (let i=0; i<p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Change both copies of the top rim, including the cap triangles. Taper
    // the break into the next course so there are no inverted flute faces.
    const cut = broken ? THREE.MathUtils.smoothstep(y,1.8,h/2) : 0;
    if (cut > 0 && Math.hypot(x,z) > 0.001) {
      const a = Math.atan2(z,x);
      const tooth = 0.18*Math.sin(7*a) + 0.11*Math.cos(13*a);
      const wear = 1 - cut*(0.08 + 0.06*Math.sin(5*a) + 0.11*Math.abs(tooth));
      p.setXYZ(i,x*wear,y + cut*(0.72*x - 0.62*z + tooth),z*wear);
    }
    // Both colonnades face their nearest brazier in local -X. A short warm
    // bounce at the foot fades into cooler, weathered upper drums.
    const dy = y + h/2 + 1.15 - 2.65;
    const facing = Math.max(0,-x);
    const fire = facing*(1-THREE.MathUtils.smoothstep(Math.abs(dy),0.45,3.8));
    const salt = 0.15*cut + 0.08*THREE.MathUtils.smoothstep(dy,1,10);
    tint.set([0.85+fire*0.56-salt,0.94+fire*0.16-salt*0.35,1.04-fire*0.15],3*i);
  }
  geo.setAttribute('color',new THREE.BufferAttribute(tint,3));
  if (broken) geo.computeVertexNormals();
  return geo;
}

/** A single reusable draw per hearth. Every leg runs from the centre of its
 * foot to the underside of the rolled collar on the bronze pan. */
export function tideBrazier() {
  const parts: THREE.BufferGeometry[] = [];
  const profile = [[0,1.80],[0.36,1.80],[0.44,1.91],[0.54,1.94],[0.54,2.01],
    [0.49,2.02],[0.65,2.22],[0.72,2.25],[0.72,2.33],[0.62,2.33],[0.55,2.20],[0,2.13]];
  parts.push(new THREE.LatheGeometry(profile.map(([r,y]) => new THREE.Vector2(r,y)),28));
  parts.push(new THREE.CylinderGeometry(0.14,0.22,1.84,16).translate(0,0.91,0));
  for (let leg=0; leg<3; leg++) {
    const a = leg*2*Math.PI/3 + 0.4;
    const radial = (r: number, y: number) => new THREE.Vector3(Math.cos(a)*r,y,Math.sin(a)*r);
    const foot = radial(0.61,0.06), socket = radial(0.41,1.97);
    const mid = foot.clone().lerp(socket,0.5);
    const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),
      socket.clone().sub(foot).normalize());
    parts.push(new THREE.CylinderGeometry(0.055,0.085,socket.distanceTo(foot),10)
      .applyQuaternion(tilt).translate(mid.x,mid.y,mid.z));
    parts.push(new THREE.BoxGeometry(0.24,0.14,0.24).rotateY(-a).translate(foot.x,foot.y,foot.z));
  }
  parts.forEach((g,i) => markJoinery(g,i+1));
  const geo = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  return geo;
}

type Point = [number, number, number];
type Rim = [Point,Point,Point,Point];
const rect = (l: number, r: number, near: number, far: number, h: number): Rim =>
  [[l,h,near],[l,h,far],[r,h,far],[r,h,near]];

function ashlar() {
  const xyz: number[] = [], uv: number[] = [], sizes: number[] = [], colors: number[] = [], idx: number[] = [];
  const color = new THREE.Color();
  let seed = 0;
  function tint(hex: string) {
    color.set(hex);
    seed = (seed+0.61803398875)%1;
  }
  const distance = (a: Point,b: Point) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  function face(a: Point,b: Point,c: Point,d: Point) {
    const w = (distance(a,b)+distance(c,d))/2, h = (distance(a,d)+distance(b,c))/2;
    const offset = xyz.length/3;
    for (const p of [a,b,c,d]) {
      xyz.push(...p);
      colors.push(color.r,color.g,color.b);
      sizes.push(w,h,seed);
    }
    uv.push(0,0, 1,0, 1,1, 0,1);
    idx.push(offset,offset+1,offset+2,offset,offset+2,offset+3);
  }
  function rim(base: Rim, cap: Rim) {
    for (let i=0; i<4; i++) {
      const j = (i+1)%4;
      face(base[i],base[j],cap[j],cap[i]);
    }
  }
  function solid(base: Rim,cap: Rim,hex: string) {
    tint(hex);
    rim(base,cap);
    face(...cap);
    face(base[3],base[2],base[1],base[0]);
  }

  function finish(name: string, lowSpec: boolean) {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(idx);
    geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.setAttribute('cutSize',new THREE.Float32BufferAttribute(sizes,3));
    geo.computeVertexNormals();
    const material = createCutStone('#ffffff','arch');
    material.vertexColors = true;
    const pavement = new THREE.Mesh(geo,material);
    pavement.name = name;
    pavement.receiveShadow = !lowSpec;
    return pavement;
  }
  return { xyz, colors, tint, face, rim, solid, finish };
}

/** Mortar, flagstones, sockets, inserts, spalls and plinth corbels. One
 * indexed batch receives the same directional shadow as the old pavement. */
export function* tidePavement(rows: number[], lowSpec: boolean) {
  const { xyz, colors, tint, face, rim, solid, finish } = ashlar();
  const stone = ['#bca992','#c7b498','#b3a596','#bfad95','#bba598'];
  const pitch = (START-EDGE)/64;
  for (let row=0; row<64; row++) {
    if (row % 4 === 0) yield;
    const z = EDGE+pitch*row, z0 = z+0.006, z1 = z+pitch-0.006;
    const across = (l: number,r: number,hex: string) => {
      tint(hex);
      const bevel = 0.017;
      const lower = rect(l,r,z0,z1,-0.14);
      const edge = rect(l,r,z0,z1,-bevel);
      const top = rect(l+bevel,r-bevel,z0+bevel,z1-bevel,0);
      rim(lower,edge);
      rim(edge,top);
      face(...top);
    };
    // Running bond stops against the two continuous stone borders.
    for (const [l,r] of [[-10.2,-4.3],[-3.1,3.1],[4.3,10.2]]) {
      const width = (r-l)/4;
      let left = l;
      for (let i=0; left<r-0.001; i++) {
        const right = Math.min(r,l+(i+1-0.5*(row%2))*width);
        const a = left+0.006, b = right-0.006;
        const hex = stone[(row*3+i)%stone.length];
        if (a >= 4.3 && z > 16 && z < 24 && (i+row)%3 === 0) {
          // Keep both halves on the bed. A slanting fissure splits the flag.
          const mid = (a+b)/2;
          const half = (y: number, rightSide: boolean): Rim => {
            const p = rect(a,b,z0,z1,y);
            const k = rightSide ? 0 : 3;
            p[k][0] = mid-0.25+(rightSide ? 0.02 : 0);
            p[rightSide ? 1 : 2][0] = mid+0.16+(rightSide ? 0.02 : 0);
            return p;
          };
          solid(half(-0.14,false),half(-0.002,false),hex);
          solid(half(-0.14,true),half(-0.016,true),'#a99b8d');
        } else across(a,b,hex);
        left = right;
      }
    }
    for (const side of [-1,1]) {
      const x = 3.7*side, mid = (z0+z1)/2;
      const diamond = (r: number,y: number): Rim =>
        [[x-r,y,mid],[x,y,mid+r],[x+r,y,mid],[x,y,mid-r]];
      const border = rect(x-0.59,x+0.59,z0,z1,0);
      tint('#566171');
      rim(rect(x-0.59,x+0.59,z0,z1,-0.14),border);
      // Split each concave surround along its short diagonal so that it
      // never crosses the aperture of the inset.
      const socket = diamond(0.41,0);
      for (let i=0; i<4; i++) {
        const j = (i+1)%4;
        face(border[j],socket[j],socket[i],border[i]);
      }
      tint('#443941');
      rim(diamond(0.41,0),diamond(0.41,-0.12));
      // A dark bed shows in the 13mm joint around each sunk medallion.
      solid(diamond(0.397,-0.13),diamond(0.376,0.005),row%4 === 0 ? '#d6b375' : '#9da9a6');
    }
  }

  for (const z of rows) {
    for (const side of [-1,1]) {
      const x = side*TIDE_COLUMN_X;
      solid(rect(x-1.2,x+1.2,z-1.18,z+1.18,-1.76),rect(x-1.44,x+1.44,z-1.44,z+1.44,-0.24),'#655d65');
      solid(rect(x-1.48,x+1.48,z-1.48,z+1.48,-0.27),rect(x-1.48,x+1.48,z-1.48,z+1.48,-0.006),'#8f817a');
    }
  }

  // Debris lies against the broken base, clear of the centre and both gates.
  for (let i=0; i<18; i++) {
    const x = 6.2 + 3.3*(0.5+0.5*Math.cos(i*2.39));
    const z = rows[3] + (i%2 ? -1 : 1)*(1.91 + 1.5*(i%5)/5);
    const r = 0.083 + (i%6)*0.042;
    const foot = rect(x-r,x+r,z-r*0.73,z+r*0.73,-0.022);
    const cap = rect(x-r*0.6,x+r*0.45,z-r*0.65,z+r*0.36,r*0.74);
    cap[0][1] *= 0.24;
    cap[2][1] *= 1.34;
    foot[0][2] += r*0.5;
    solid(foot,cap,stone[i%stone.length]);
  }

  // A restrained baked bounce follows all eighteen bowls, including the
  // low-spec rig. Direct illumination and column shadows still run per pixel.
  for (let i=0; i<xyz.length; i+=3) {
    if (i % 12288 === 0) yield;
    const dx = Math.abs(xyz[i])-TIDE_BRAZIER_X;
    if (Math.abs(dx)>2.9) continue;
    let dz = Infinity;
    for (const z of rows) dz = Math.min(dz,Math.abs(z-xyz[i+2]));
    const fire = 1-THREE.MathUtils.smoothstep(Math.hypot(dx,dz),0.38,2.9);
    colors[i] *= 1+0.47*fire;
    colors[i+1] *= 1+0.09*fire;
    colors[i+2] *= 1-0.16*fire;
  }
  yield;
  return finish('tide-inlaid-causeway', lowSpec);
}

/** Rectangular bed covers the entire landing, including the corners at ±17.5.
 * The compass is set into a 14 m socket. Each ray shares its edges with the
 * adjacent infill, so the pads and exit never compete with a coplanar decal. */
export function* tideCrownFloor(lowSpec: boolean) {
  const { xyz, colors, tint, face, rim, finish } = ashlar();
  const flag = ['#cbb699','#bcab99','#b8a997','#d1bba0','#c6ae94'];
  const dark = '#536273', gold = '#dea75b', ivory = '#e4d1ae';
  const top = 1.1;
  const set = (corners: Rim, shade: string) => {
    const x = corners.reduce((a,b)=>a+b[0],0)*.25;
    const z = corners.reduce((a,b)=>a+b[2],0)*.25;
    const inset = (n: number, y: number) => corners.map(([u,,v]):Point=>[
      u+(x-u)*n,y,v+(z-v)*n,
    ]) as Rim;
    tint(shade);
    const bevel = inset(.026,top);
    rim(inset(.007,top-.032),bevel);
    face(...bevel);
  };
  // Continue the two dark ribbons from the takeoff ledge, leaving an ivory
  // path leading from the central switch to the return portal.
  const lines = [-19,-16.8,-15.9,-7,-4.3,-3.1,3.1,4.3,7,15.9,16.8,19];
  for(let row=0;row<21;row++) {
    if (row % 3 === 0) yield;
    const z = -62+row*1.4;
    const far = Math.min(z+1.4,-33.9);
    for(let j=0;j<lines.length-1;j++) {
      const l=lines[j], r=lines[j+1];
      if(l>=-7 && r<=7 && row>=5 && row<15)continue;
      const band = r-l<1.3;
      const pitch=(r-l)/Math.max(1,Math.round((r-l)/1.66));
      for (let i=0,left=l;left<r-.001;i++) {
        const right=Math.min(r,l+pitch*(i+1-(band?0:.5*(row%2))));
        set(rect(left,right,z,far,top),band ? (row%5===2?gold:dark) : flag[(i*3+j+row)%5]);
        left=right;
      }
    }
  }
  const point=(angle:number,r:number):Point=>[Math.sin(angle)*r,top,-48+Math.cos(angle)*r];
  const edge=(a:number)=>7/Math.max(Math.abs(Math.sin(a)),Math.abs(Math.cos(a)));
  const tip=(i:number)=>i%4===0 ? 5.42 : i%2===0 ? 4.28 : 2.15;
  for(let i=0;i<32;i++){
    if (i % 8 === 0) yield;
    const a=i*Math.PI/16,b=(i+1)*Math.PI/16;
    const strip=(lo:number,hi:number,shade:string,loB=lo,hiB=hi)=>
      set([point(a,lo),point(a,hi),point(b,hiB),point(b,loB)],shade);
    strip(0,1.05,'#657784');
    strip(1.05,1.34,gold);
    strip(1.34,tip(i),i%2 ? '#8d6a50' : ivory,1.34,tip(i+1));
    strip(tip(i),5.64,i%4<2 ? '#425668' : '#516273',tip(i+1));
    strip(5.64,5.84,gold);
    strip(5.84,6.5,i%4===0 ? '#cea370' : '#6c8588');
    strip(6.5,6.66,ivory);
    strip(6.66,edge(a),flag[i%5],6.66,edge(b));
  }
  // Cool contact shadow under the arcade, with reflected hearth light near its feet.
  for(let i=0;i<xyz.length;i+=3) {
    if (i % 12288 === 0) yield;
    const x=Math.abs(xyz[i]), z=xyz[i+2];
    const shade=1-.32*THREE.MathUtils.smoothstep(Math.max(x-14,-z-57),.5,5);
    const glow=1-THREE.MathUtils.smoothstep(Math.hypot(x-13,z+62),.2,4.7);
    colors[i]*=shade+.64*glow;
    colors[i+1]*=shade+.19*glow;
    colors[i+2]*=.84+.16*shade;
  }
  yield;
  return finish('tide-crown-paving',lowSpec);
}

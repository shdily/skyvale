import * as THREE from 'three';
import { LEAF, STONE, TAU, type Point, type RuinCraft } from './ruinCraft';
import type { SanctuaryPalette } from './LandmarkNodes';

function carving(vertices:number[],indices:number[]) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

const fract=(n:number)=>n-Math.floor(n);

// Fallen courses of the retaining wall. A buried foundation, a chipped
// shoulder and a receding rim replace the facets of the regular polyhedron.
// Keep the collar at the same positions on both sides of the lichen seam.
function coping(id:number) {
  const n=6+id%2;
  const points:number[]=[], sides:number[]=[], crown:number[]=[], patch:number[]=[];
  for (let ring=0;ring<3;ring++) {
    for (let i=0;i<n;i++) {
      const a=(i+.23*Math.sin(id+i*4.27))*TAU/n;
      const notch=i===id%n?.24:0;
      const edge=.84+.14*Math.sin(a*3+id*.97);
      const trim=.61+.25*fract(i*.73+id*.51)-notch;
      const r=ring===0?edge*.93:ring===1?edge:edge*trim;
      const y=ring===0?-.74:ring===1?.22+.25*fract(id*.35+i*.61):.82+.12*Math.cos(a+id)-notch*.52;
      points.push(r*Math.sin(a),y,r*Math.cos(a));
      if (!ring) continue;
      const start=(ring-1)*n, j=start+i, k=start+(i+1)%n;
      sides.push(j,k,k+n, j,k+n,j+n);
    }
  }
  for (let i=1;i<n-1;i++) sides.push(0,i+1,i);
  // Only part of the upper face has grown over. Replace those triangles
  // outright instead of laying a translucent decal on top of the rock.
  const tip=3*n;
  points.push(.06*Math.sin(id),.95,.083*Math.cos(id));
  for (let i=0;i<n;i++) {
    if (i<2+id%3) continue;
    sides.push(tip,2*n+i,2*n+(i+1)%n);
  }
  crown.push(...points.slice(3*tip),...points.slice(6*n,6*n+3*(3+id%3)));
  for (let i=1;i<3+id%3;i++) patch.push(0,i,i+1);
  const body=carving(points,sides);
  const top=carving(crown,patch);
  // Blend the surface normals across the colour boundary. Dot products
  // across the shoulder still follow the change in slope.
  const a=body.getAttribute('normal'), b=top.getAttribute('normal');
  const normal=new THREE.Vector3(), other=new THREE.Vector3();
  for (let i=0;i<b.count;i++) {
    const j=i===0?tip:2*n+i-1;
    normal.fromBufferAttribute(a,j).add(other.fromBufferAttribute(b,i)).normalize();
    a.setXYZ(j,normal.x,normal.y,normal.z);
    b.setXYZ(i,normal.x,normal.y,normal.z);
  }
  return {body,top,n};
}

// Six asymmetric edge samples around two offset midribs form a closed blade.
// The crown and underside have their own smooth normals, so the same opaque
// material works when the blade leans toward or away from the camera.
function blade(id:number) {
  const curl=id%3, skew=Math.sin(id*3.7)*.27;
  const rim=[
    0,-.17,0,
    .64+.09*curl,.24,.123,
    1,.61+.03*curl,.38+.027*curl,
    skew,.98-.19*curl,1,
    -.88,.66-.04*curl,.47+.03*curl,
    -.54-.12*curl,.32,.147,
  ];
  const vertices=[...rim,skew*.25,.44,.367,...rim,skew*.25,.53,.206];
  const faces:number[]=[];
  for (let i=0;i<6;i++) {
    const next=(i+1)%6;
    faces.push(6,i,next,13,7+next,7+i);
  }
  return carving(vertices,faces);
}

// The lower ring sits at -.74 and the crown at .95. Extend toward the
// downslope edge by moving the centre down while keeping that crown fixed.
function foundation(stone:ReturnType<typeof coping>,u:number,v:number,w:number,depth:number,h:number,
  yaw:number,floor:(x:number,z:number)=>number) {
  const vx=Math.cos(yaw), vz=Math.sin(yaw);
  const points=stone.body.attributes.position;
  const level=floor(u,v)+.08;
  let lowest=level;
  for (let i=0;i<stone.n;i++) {
    const x=w*points.getX(i), z=depth*points.getZ(i);
    lowest=Math.min(lowest,floor(u+vx*x+vz*z,v-vz*x+vx*z));
  }
  const extend=Math.max(0,(level-.74*h-lowest+.045)/1.69);
  return {anchor:[u,level-.95*extend,v] as Point,size:[w,h+extend,depth] as Point};
}

const copingTypes=Array.from({length:12},(_,i)=>coping(i));
const leaves=Array.from({length:6},(_,i)=>blade(i));
const shades=[
  {shade:'#477538',tip:'#c2d269',lichen:'#919f50'},
  {shade:'#286753',tip:'#9cd67c',lichen:'#539065'},
  {shade:'#486976',tip:'#b2d6b4',lichen:'#739e89'},
];

/** The approach stair occupies the open arc around +Z. Preserve all 28 old
 * anchor positions and their seed sequence, including the 18 planted banks. */
export function terraceVerge(c:RuinCraft,colors:SanctuaryPalette,wide:boolean,phase:number,
  floor:(x:number,z:number)=>number) {
  const r=wide?14.55:10.85, radius=wide?19.2:15.55;
  const climate=Math.floor(phase/20)-1;
  const greens=shades[climate];
  let seed=phase;
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
  for (let j=0;j<28;j++) {
    const a=.29+(TAU-.58)*(j+random()*.65)/28, x=Math.sin(a), z=Math.cos(a);
    const d=r*1.19+random()*(radius-1.44-r*1.19);
    const h=.32+random()*.62, w=.53+random()*.55, depth=.64+random()*.44;
    const turn=a+random()*.39-.19;
    const stone=copingTypes[(phase+j*5)%copingTypes.length];
    const {anchor,size}=foundation(stone,x*d,z*d,w,depth,h,turn,floor);
    const planted=j%3!==0;
    const tint=j%4===0?colors.wall:colors.base;
    c.add(stone.body,tint,STONE,anchor,size,0,turn);
    c.add(stone.top,planted?greens.lichen:tint,planted?LEAF:STONE,anchor,size,0,turn);
    if (!planted) continue;

    // Tuck the root behind the front lip, with each rosette sampled against
    // the actual bank. Tilt the secondary leaves sideways, away from the wall.
    const lift=random(), fan=random(), curl=random();
    const reach=d+depth*.87+.064;
    const root:Point=[x*reach,floor(x*reach,z*reach),z*reach];
    const count=4+Number(fan>.55);
    for (let k=0;k<count;k++) {
      const t=k/(count-1);
      const side=(t-.5)*2;
      const arch=Math.abs(side);
      const yaw=a+side*(1.12+.32*fan);
      const leaf=leaves[(phase+j+k*5)%leaves.length];
      const height=(.59+.41*lift)*(1-.32*arch)*(climate===2?.86:1);
      const width=(.081+.038*curl)*(climate===1?1.35:climate===2?1.18:1);
      const length=(.22+.23*arch+.065*fan)*(climate===2?.92:1);
      const shade=arch>.86?greens.shade:k===1?greens.tip:colors.leaf;
      c.add(leaf,shade,LEAF,root,[width,height,length],side*.16,yaw);
    }
  }
}

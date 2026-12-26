import * as THREE from 'three';
import type { LodgeSite } from './lodgeSites';
import type { HeightAt } from './renderedGround';

const honey = '#ffc35d', ivory = '#fff3ce', timber = '#834538', deep = '#4b3043';
const palette = {
  'sector-start': ['#ee5543', '#1bb7aa', '#ffaf39'],
  'sector-arch': ['#129fb4', '#ffd163', '#e94560'],
  'sector-deep': ['#9f63d9', '#36c1d7', '#ffa54b'],
} as const;

/** Build the ornaments with baked vertices in the existing garden batch.
 * Mesh templates are local to the bake and have no per-frame transforms. */
export function townDetails(id: string, homes: LodgeSite[], ground: HeightAt, x: number, z: number) {
  const [primary, secondary, third] = palette[id as keyof typeof palette];
  const colors = [primary, honey, secondary, ivory, third];
  const xyz: number[] = [], rgb: number[] = [], normals: number[] = [];
  const tint = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
  const rot = new THREE.Euler(), transform = new THREE.Matrix4(), normal = new THREE.Matrix3();
  const cube = new THREE.BoxGeometry(1,1,1);
  const ball = new THREE.SphereGeometry(1,9,6);
  const disc = new THREE.CylinderGeometry(1,1,1,20);
  const jewel = new THREE.OctahedronGeometry(1);
  const leaf = new THREE.IcosahedronGeometry(1);
  function part(shape: THREE.BufferGeometry, pigment: string, px: number, py: number, pz: number,
    w: number, h: number, d: number, yaw = 0, roll = 0, pitch = 0) {
    transform.makeRotationFromEuler(rot.set(pitch,yaw,roll,'YXZ')).scale(p.set(w,h,d)).setPosition(px,py,pz);
    normal.getNormalMatrix(transform);
    const {position, normal: source} = shape.attributes;
    const count = shape.index?.count ?? position.count;
    tint.set(pigment);
    for (let i=0;i<count;i++) {
      const a = shape.index?.getX(i) ?? i;
      p.fromBufferAttribute(position,a).applyMatrix4(transform);
      n.fromBufferAttribute(source,a).applyNormalMatrix(normal);
      xyz.push(p.x,p.y,p.z);
      normals.push(n.x,n.y,n.z);
      const ao = .91 + .09 * n.y;
      rgb.push(ao*tint.r,ao*tint.g,ao*tint.b);
    }
  }
  function star(px: number, py: number, pz: number, r: number, dye = honey) {
    part(jewel,dye,px,py,pz,r*.37,r,.09);
    part(jewel,dye,px,py,pz,r*.82,r*.33,.091);
    part(jewel,ivory,px,py,pz+.077,r*.23,r*.31,.048);
  }
  // Cups facing both ways, to read as flowers when rounding a corner.
  function boxGarden(cx: number, cy: number, cz: number, side: number) {
    const yaw = side*Math.PI*.5;
    part(cube,timber,cx,cy,cz,1.53,.235,.316,yaw);
    part(cube,honey,cx,cy+.101,cz,1.59,.063,.348,yaw);
    for (let j=-3; j<=3; j++) {
      const t = j*.193;
      const a = cx+side*.12+Math.cos(yaw)*t, b = cz+(side? t : .15);
      const h = cy+.23+.045*Math.cos(j*2);
      part(leaf,'#1a9c74',a,h-.06,b,.141,.104,.137,0,j);
      part(leaf,'#83ca46',a+.056,h,b+.052,.103,.126,.094,0,-j);
      part(leaf,colors[(j+3)%5],a+side*.08,h+.081,b+(side?0:.11),.097,.096,.093);
      part(leaf,honey,a+side*.145,h+.093,b+(side?0:.189),.046,.05,.044);
    }
  }
  for (const home of homes) {
    const {x:cx,z:cz,half,top,d, use} = home;
    const front = cz+d, floor = home.floor;
    const trim = use==='companions' ? primary : use==='forge' ? third : secondary;
    // A painted cupola and a four-pointed rose window sit on the ridge.
    part(disc,deep,cx,top+1.95,cz+1.61,.475,.18,.475);
    part(disc,ivory,cx,top+2.216,cz+1.61,.352,.455,.352);
    part(disc,honey,cx,top+2.47,cz+1.61,.53,.109,.53);
    const spire = new THREE.ConeGeometry(.576,.9,12);
    part(spire,trim,cx,top+2.96,cz+1.61,1,1,1);
    spire.dispose();
    part(ball,honey,cx,top+3.426,cz+1.61,.116,.14,.116);
    part(disc,honey,cx,top+.822,front+.17,.54,.123,.54,0,0,Math.PI*.5);
    part(disc,deep,cx,top+.822,front+.242,.465,.058,.465,0,0,Math.PI*.5);
    part(disc,trim,cx,top+.822,front+.29,.394,.068,.394,0,0,Math.PI*.5);
    star(cx,top+.822,front+.34,.363);
    for (const side of [-1,1]) {
      const eave = cx + side*(half*.5+.21);
      part(cube,trim,eave,top+.796,front+.553,(half+.57)/Math.cos(.5),.192,.088,0,-side*.5);
      part(cube,honey,eave,top+.875,front+.608,(half+.57)/Math.cos(.5),.041,.052,0,-side*.5);
      boxGarden(cx+side*1.87,floor+1.39,front+.275,0);
      // Side windows are against existing solid plaster, outside the doors.
      const wx = cx + side*(half+.14);
      for (const offset of [-1.77,1.77]) {
        const wz = cz+offset, wy = floor+1.989;
        const face = Math.PI*.5*side;
        part(cube,deep,wx,wy,wz,1.42,1.312,.16,face);
        part(cube,'#ffb560',wx+side*.093,wy,wz,1.173,1.1,.044,face);
        part(cube,timber,wx+side*.141,wy,wz,.088,1.19,.059,face);
        part(cube,timber,wx+side*.139,wy+.151,wz,1.34,.089,.063,face);
        for (const hinge of [-1,1]) {
          part(cube,trim,wx,wy,wz+hinge*.856,.278,1.27,.13,face);
          for (const y of [-.47,.47]) part(cube,honey,wx+side*.09,wy+y,wz+hinge*.856,.269,.05,.052,face);
        }
        part(cube,ivory,wx+side*.039,wy+.738,wz,2.12,.151,.395,face);
        boxGarden(wx+side*.119,wy-.731,wz,side);
      }
    }
    for (let i=-4; i<=4; i++) {
      part(ball,i%2 ? ivory : trim,cx+i*.401,floor+2.464,front+1.276,.221,.203,.091);
    }
  }
  // A ribbon of pennants follows the sides of the plaza. Keep the centre
  // clear of overhead signs so the camera can orbit in either direction.
  for (const s of [-1,1]) {
    const a=x+s*6.05, b=x+s*6.9;
    const y0=ground(a,z+2)+4.89, y1=ground(b,z-15)+3.36;
    const at=(t:number) => new THREE.Vector3(a+(b-a)*t, y0+(y1-y0)*t-.973*Math.sin(Math.PI*t),z+2-17*t);
    const strand = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0,.25,.5,.75,1].map(at)),28,.021,5,false);
    part(strand,timber,0,0,0,1,1,1);
    strand.dispose();
    for (let i=0; i<17; i++) {
      const point=at((i+.5)/17);
      if(i%4===0) {
        part(ball,ivory,point.x,point.y-.229,point.z,.163,.203,.163);
        part(jewel,primary,point.x,point.y-.468,point.z,.071,.118,.07);
        continue;
      }
      const flag = new THREE.ConeGeometry(.402,.685,3);
      part(flag,colors[(i+3)%5],point.x,point.y-.332,point.z,.191,1,1,0,Math.PI-.16*s);
      flag.dispose();
    }
    // Brass finials on the existing welcome posts.
    const post = ground(a,z+2);
    for(const y of [.88,2.94,4.75]) part(disc,honey,a,post+y,z+2,.326,.082,.326);
    part(disc,primary,a,post+1.962,z+2,.296,1.996,.296);
    star(a,post+2.361,z+2.29,.256);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  return geo;
}

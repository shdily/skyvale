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
  const steps = assembleTownDetails(id, homes, ground, x, z);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function* assembleTownDetails(id: string, homes: LodgeSite[], ground: HeightAt, x: number, z: number): Generator<void, THREE.BufferGeometry> {
  const [primary, secondary, third] = palette[id as keyof typeof palette];
  const colors = [primary, honey, secondary, ivory, third];
  // Reserve the shared plaza and one window/roof allowance per house.
  // Grow only if a future facade needs more vertices than the usual three.
  const capacity = 3 * 12288 * (homes.length + 1);
  let xyz = new Float32Array(capacity), rgb = new Float32Array(capacity);
  let normals = new Float32Array(capacity), cursor = 0;
  function grow(src: Float32Array, required: number) {
    const dst = new Float32Array(Math.max(required, src.length * 2));
    dst.set(src);
    return dst;
  }
  const tint = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
  const rot = new THREE.Euler(), transform = new THREE.Matrix4(), normal = new THREE.Matrix3();
  const cube = new THREE.BoxGeometry(1,1,1);
  const ball = new THREE.SphereGeometry(1,9,6);
  const disc = new THREE.CylinderGeometry(1,1,1,20);
  const jewel = new THREE.OctahedronGeometry(1);
  const leaf = new THREE.IcosahedronGeometry(1);
  const flag = new THREE.ConeGeometry(.402,.685,3);
  function part(shape: THREE.BufferGeometry, pigment: string, px: number, py: number, pz: number,
    w: number, h: number, d: number, yaw = 0, roll = 0, pitch = 0) {
    transform.makeRotationFromEuler(rot.set(pitch,yaw,roll,'YXZ')).scale(p.set(w,h,d)).setPosition(px,py,pz);
    normal.getNormalMatrix(transform);
    const {position, normal: source} = shape.attributes;
    const count = shape.index?.count ?? position.count;
    const required = cursor + count * 3;
    if (required > xyz.length) {
      xyz = grow(xyz, required);
      normals = grow(normals, required);
      rgb = grow(rgb, required);
    }
    tint.set(pigment);
    for (let i=0;i<count;i++) {
      const a = shape.index?.getX(i) ?? i;
      p.fromBufferAttribute(position,a).applyMatrix4(transform);
      n.fromBufferAttribute(source,a).applyNormalMatrix(normal);
      xyz[cursor] = p.x; xyz[cursor+1] = p.y; xyz[cursor+2] = p.z;
      normals[cursor] = n.x; normals[cursor+1] = n.y; normals[cursor+2] = n.z;
      const ao = .91 + .09 * n.y;
      rgb[cursor] = ao*tint.r; rgb[cursor+1] = ao*tint.g; rgb[cursor+2] = ao*tint.b;
      cursor += 3;
    }
  }
  function star(px: number, py: number, pz: number, r: number, dye = honey) {
    part(jewel,dye,px,py,pz,r*.37,r,.09);
    part(jewel,dye,px,py,pz,r*.82,r*.33,.091);
    part(jewel,ivory,px,py,pz+.077,r*.23,r*.31,.048);
  }
  // Cups facing both ways, to read as flowers when rounding a corner.
  function* boxGarden(cx: number, cy: number, cz: number, side: number) {
    const yaw = side*Math.PI*.5;
    part(cube,timber,cx,cy,cz,1.53,.235,.316,yaw);
    part(cube,honey,cx,cy+.101,cz,1.59,.063,.348,yaw);
    for (let j=-3; j<=3; j++) {
      yield;
      const t = j*.193;
      const a = cx+side*.12+Math.cos(yaw)*t, b = cz+(side? t : .15);
      const h = cy+.23+.045*Math.cos(j*2);
      part(leaf,'#1a9c74',a,h-.06,b,.141,.104,.137,0,j);
      part(leaf,'#83ca46',a+.056,h,b+.052,.103,.126,.094,0,-j);
      part(leaf,colors[(j+3)%5],a+side*.08,h+.081,b+(side?0:.11),.097,.096,.093);
      part(leaf,honey,a+side*.145,h+.093,b+(side?0:.189),.046,.05,.044);
    }
  }
  try {
    for (const home of homes) {
      const {x:cx,z:cz,half,top,d, use} = home;
      const front = cz+d, floor = home.floor;
      const trim = use==='companions' ? primary : use==='forge' ? third : secondary;
      const crown=top+home.ridge;
      const mirror=id==='sector-arch' ? -1 : 1;
      if(use==='forge') {
        // Two staggered flues with a contrasting course and a recessed opening.
        for(const i of [0,1]) {
          yield;
          const x=cx+mirror*(i ? -1.48 : 2.16), z=cz+(i ? -2.62 : -.47);
          const y=crown+(i ? .98 : 2.04);
          part(cube,'#934c3b',x,(y+top)/2,z,1.02,y-top,1.13);
          for(let j=0;j<6;j++)part(cube,j%2 ? '#b66040' : '#774036',x,y-.27*j,z,1.09,.112,1.18);
          part(cube,deep,x,y+.04,z,1.36,.21,1.43);
          part(cube,'#d17b52',x,y+.18,z,1.22,.13,1.28);
          part(cube,'#402837',x,y+.25,z,.88,.025,.93);
        }
        for(const s of [-1,1]) {
          yield;
          part(cube,timber,cx+.177*s,top+.77,front+.21,.122,1.31,.18,0,-s*.66);
          part(cube,honey,cx+.48*s,top+1.18,front+.26,.7,.32,.17,0,-s*.66);
        }
      } else if(use==='routes') {
        // The four clock faces can also be seen when returning from the hills.
        yield;
        const z=cz+d*.65, radius=.97;
        part(cube,deep,cx,crown+.67,z,radius*2,2.94,radius*2);
        for(const height of [.28,1.98,2.21])part(cube,honey,cx,crown+height,z,2.18,.11,2.18);
        for(let j=0;j<4;j++) {
          yield;
          const a=Math.PI*.5*j, dx=Math.sin(a),dz=Math.cos(a);
          const hand=(size:number,turn:number,t:number)=>{
            part(cube,deep,cx+dx*t-dz*Math.sin(turn)*size/2,crown+1.15+Math.cos(turn)*size/2,
              z+dz*t+dx*Math.sin(turn)*size/2,.075,size,.04,a,turn);
          };
          part(disc,honey,cx+dx,crown+1.15,z+dz,.727,.148,.727,a,0,Math.PI/2);
          part(disc,ivory,cx+dx*1.08,crown+1.15,z+dz*1.08,.61,.047,.61,a,0,Math.PI/2);
          hand(.38,.95,1.13);
          hand(.5,-1.19,1.14);
        }
        yield;
        const spire=new THREE.ConeGeometry(1.92,1.87,4);
        part(spire,trim,cx,crown+3.06,z,1,1,1,Math.PI/4);
        spire.dispose();
        yield;
        part(jewel,honey,cx,crown+4.05,z,.19,.34,.19);
        part(disc,deep,cx,top+.91,front+.15,.64,.18,.64,0,0,Math.PI/2);
        star(cx,top+.91,front+.33,.55);
      } else {
        // Round petal window, timber braces and a climbing vine along both verges.
        const y=top+.94;
        for(let i=0;i<8;i++) {
          yield;
          const a=i*Math.PI/4;
          part(ball,i%2===0 ? ivory : honey,cx+Math.sin(a)*.54,y+Math.cos(a)*.54,front+.22,.193,.32,.117,0,-a);
        }
        part(disc,deep,cx,y,front+.23,.426,.18,.426,0,0,Math.PI/2);
        star(cx,y,front+.35,.366);
        for(const s of [-1,1]) {
          for(let j=0;j<14;j++) {
            yield;
            const x=cx+s*(1.82+j*.192), h=crown-(1.82+j*.192)*Math.tan(home.pitch)-.24;
            part(leaf,j%2 ? '#298862' : '#87ad44',x,h,front+.62,.23,.18,.16,0,j);
            if(j%3===0)part(ball,j%2 ? '#ffcfa4' : trim,x,h-.09,front+.73,.143,.14,.1);
          }
          part(cube,timber,cx+s*(half*.55),top-.66,front+.18,.16,1.64,.18,0,s*.83);
        }
        for(const t of [-1,1])part(jewel,honey,cx,crown+.52,cz+t*d,.172,.51,.172);
      }
      for (const side of [-1,1]) {
        yield;
        const eave = cx + side*(half*.5+.21);
        part(cube,trim,eave,top+home.roofY,front+.553,(half+.57)/Math.cos(home.pitch),.192,.088,0,-side*home.pitch);
        part(cube,honey,eave,top+home.roofY+.079,front+.608,(half+.57)/Math.cos(home.pitch),.041,.052,0,-side*home.pitch);
        const windowX=cx+side*home.windowX;
        if(use==='forge') {
          // Dark iron straps, flared corbels and copper rivets frame the kiln.
          const iron='#413448', copper='#cf7450';
          const beam=cx+side*(half-.37);
          part(cube,iron,beam,floor+2.68,front+.172,.39,4.14,.19);
          yield;
          for(const height of [.95,2.85,4.32]) {
            part(cube,copper,beam,floor+height,front+.29,.49,.285,.115);
            for(const dx of [-.156,.156])part(jewel,honey,beam+dx,floor+height,front+.358,.053,.061,.037);
          }
          yield;
          part(cube,iron,windowX,top-.49,front+.17,half-1.6,.31,.23);
          part(cube,iron,windowX+side*.485,top-1.06,front+.218,.227,1.411,.142,0,-side*.79);
          part(cube,iron,windowX,floor+2.64,front+.325,1.57,.20,.374);
          for(const dx of [-.26,.26])part(cube,iron,windowX+dx,floor+2,front+.292,.068,1.11,.056);
          part(cube,copper,windowX,floor+1.44,front+.33,1.42,.16,.32);
          for(let j=-1;j<=1;j++)part(cube,j===0 ? honey : copper,windowX+j*.331,floor+1.611,front+.35,.31,.17,.185);
        } else if(use==='routes') {
          // The upper transoms and gilded shutters echo the clock tower.
          part(cube,trim,windowX,top-1.11,front+.19,1.65,1.44,.14);
          part(cube,deep,windowX,top-1.12,front+.274,1.36,1.17,.08);
          yield;
          for(let j=-1;j<=1;j++) {
            part(cube,ivory,windowX+j*.394,top-1.1,front+.322,.31,.93,.04);
            part(cube,honey,windowX+j*.394,top-1.1,front+.36,.32,.062,.04);
          }
          part(cube,timber,windowX,top-1.92,front+.28,1.82,.141,.49);
          part(cube,trim,windowX,floor+1.4,front+.283,1.63,.225,.265);
          for(const x of [-.586,.586])part(jewel,honey,windowX+x,floor+1.4,front+.442,.088,.13,.059);
        } else {
          yield* boxGarden(windowX,floor+1.39,front+.275,0);
          for(let j=0;j<3;j++) {
            yield;
            const u=cx+side*(half-.23), y=floor+1.3+j*.87;
            part(cube,timber,u,y+.31,front+.21,.093,.88,.085,0,side*(j%2?.27:-.27));
            part(leaf,'#669839',u-.16*side,y+.18,front+.31,.24,.102,.112,0,-side*.48);
            part(leaf,'#238566',u+.11*side,y+.43,front+.31,.19,.113,.131,0,side*.51);
            part(ball,j%2 ? trim : honey,u,y+.67,front+.374,.147,.143,.132);
          }
        }
        // Side windows are against existing solid plaster, outside the doors.
        const wx = cx + side*(half+.14);
        for (const offset of [-1.77,1.77]) {
          yield;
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
          if(use==='companions') yield* boxGarden(wx+side*.119,wy-.731,wz,side);
          else part(cube,trim,wx+side*.07,wy-.72,wz,1.69,.154,.31,face);
        }
      }
      for (let i=-4; i<=4; i++) {
        yield;
        part(ball,i%2 ? ivory : trim,cx+i*.401,floor+home.lintel-.166,front+1.276,.221,.203,.091);
      }
    }
    // A ribbon of pennants follows the sides of the plaza. Keep the centre
    // clear of overhead signs so the camera can orbit in either direction.
    for (const s of [-1,1]) {
      yield;
      const a=x+s*6.05, b=x+s*(id==='sector-deep' && s===1 ? 3.72 : 6.9);
      const y0=ground(a,z+2)+4.89, y1=ground(b,z-15)+3.36;
      const at=(t:number) => new THREE.Vector3(a+(b-a)*t, y0+(y1-y0)*t-.973*Math.sin(Math.PI*t),z+2-17*t);
      yield;
      const strand = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0,.25,.5,.75,1].map(at)),28,.021,5,false);
      part(strand,timber,0,0,0,1,1,1);
      strand.dispose();
      for (let i=0; i<17; i++) {
        yield;
        const point=at((i+.5)/17);
        if(i%4===0) {
          part(ball,ivory,point.x,point.y-.229,point.z,.163,.203,.163);
          part(jewel,primary,point.x,point.y-.468,point.z,.071,.118,.07);
          continue;
        }
        part(flag,colors[(i+3)%5],point.x,point.y-.332,point.z,.191,1,1,0,Math.PI-.16*s);
      }
      // Brass finials on the existing welcome posts.
      yield;
      const post = ground(a,z+2);
      for(const y of [.88,2.94,4.75]) part(disc,honey,a,post+y,z+2,.326,.082,.326);
      part(disc,primary,a,post+1.962,z+2,.296,1.996,.296);
      star(a,post+2.361,z+2.29,.256);
    }
  } finally {
    cube.dispose();
    ball.dispose();
    disc.dispose();
    jewel.dispose();
    leaf.dispose();
    flag.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(xyz.subarray(0, cursor), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals.subarray(0, cursor), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(rgb.subarray(0, cursor), 3));
  return geo;
}

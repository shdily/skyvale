import { createPainterlySolid, paintSolid } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cutStoneArch, makeFlutedColumnGeometry } from './painterly/cutStone';
import { markJoinery } from './painterly/joinery';
import { tideCrownFloor } from './tideMasonry';
import { buildAlpineSpruceGeometry, createBarkMaterial } from './BotanicalFoliage';
import { createCrownMaterial } from './painterly/crowns';

type Paint = THREE.Material;
interface Finishes { pale: Paint; dark: Paint; arch: Paint; bronze: Paint; amber: Paint }

/** No pier projects into the original walkable rectangle, |x| <= 17.5,
 * -61 <= z <= -34.4. The central opening frames the exit from all three pads. */
export function* buildTideCrown(parent: THREE.Group, low: boolean, finishes: Finishes) {
  const {pale,dark,arch,bronze,amber}=finishes;
  const pieces = new Map<Paint, THREE.BufferGeometry[]>();
  function add(g:THREE.BufferGeometry, mat:Paint, x:number, y:number, z:number, yaw=0) {
    let list=pieces.get(mat);
    if (!list) pieces.set(mat,list=[]);
    if (mat===bronze) markJoinery(g,list.length+.5);
    if (yaw) g.rotateY(yaw);
    list.push(g.translate(x,y,z));
  }
  function block(mat:Paint,x:number,y:number,z:number,w:number,h:number,d:number,yaw=0) {
    add(new THREE.BoxGeometry(w,h,d),mat,x,y,z,yaw);
  }
  function archway(x:number,y:number,z:number,r:number,thick:number,d:number,yaw=0) {
    add(cutStoneArch(r,thick,d,arch,'round').geometry,arch,x,y,z,yaw);
  }

  const bed = new THREE.Mesh(new THREE.BoxGeometry(38.2,2.275,28.2),dark);
  bed.name='tide-crown-bed';
  bed.position.set(0,-.0625,-47.95);
  bed.receiveShadow=!low;
  parent.add(bed);
  parent.add(yield* tideCrownFloor(low));
  yield;
  // Corbels beneath the projecting landing course.
  block(dark,0,-3.4,-49,36,5.3,27);
  block(pale,0,-.56,-34.12,38.6,.44,1.24);
  block(dark,0,.11,-34.06,38.3,.92,1.04);
  block(pale,0,.78,-34.1,38.44,.42,1.05);
  for(let i=-4;i<=4;i++) {
    const x=i*4.32;
    block(dark,x,-4.24,-35,1.48,7.8,1.95);
    block(pale,x,-1.56,-34.64,1.88,.84,2.02);
    block(dark,x,-.94,-34.64,2.13,.42,2.28);
    block(bronze,x,.02,-33.485,.39,.39,.13);
  }
  block(dark,0,-2.34,-64.1,43,6.84,4.3);
  for(let i=-10;i<=10;i++) block(pale,i*2,1.18,-63.6,1.975,.24,3.27);

  function pier(x:number,z:number,spring:number,broken=false) {
    block(dark,x,1.59,z,2.9,.98,2.9);
    block(pale,x,2.18,z,2.52,.29,2.52);
    add(new THREE.CylinderGeometry(1.03,1.24,.36,16),pale,x,2.48,z);
    const height=spring-3.3;
    const shaft=makeFlutedColumnGeometry(.755,.935,height,12);
    if (broken) {
      const p=shaft.attributes.position;
      for(let i=0;i<p.count;i++){
        const u=p.getX(i), v=p.getZ(i), y=p.getY(i);
        const cut=THREE.MathUtils.smoothstep(y,0,height/2);
        p.setY(i,y+cut*(.53*u-.38*v+.19*Math.sin(8*u-7*v)));
      }
      shaft.computeVertexNormals();
    }
    add(shaft,pale,x,2.62+height/2,z);
    add(new THREE.CylinderGeometry(.96,.98,.12,18),bronze,x,2.87,z);
    if (broken) return;
    add(new THREE.CylinderGeometry(1.14,.76,.54,16),pale,x,spring-.5,z);
    block(dark,x,spring-.1,z,2.52,.36,2.52);
    block(pale,x,spring+.12,z,2.28,.14,2.28);
  }
  try {
    for (const side of [-1,1]){
      const x=side*20;
      block(dark,x,-3.21,-48.4,3.5,8.6,31.65);
      for(let i=0;i<4;i++) {
        const z=-63.6+i*9.6;
        const broken=i===3 && side===1;
        pier(x,z,broken ? 6.15 : 8.65,broken);
        yield;
        if(i===0 || broken)continue;
        archway(x,8.65,z-4.8,4.8,1.03,1.54,Math.PI/2);
        for(let k=0;k<4;k++)block(pale,x,1.37,z-8.4+2.4*k,2.6,.57,2.38);
        block(dark,x,1.81,z-4.8,1.25,.34,8.1);
      }
      if(side>0)for(let i=0;i<6;i++){
        const s=.44+.16*(i%3);
        block(i%2?pale:dark,18.65+.59*(i%3),1.08+.23*s,-40.4+.74*i,s,.46*s,1.14*s,.72*i);
      }
      yield;
      const jamb=8.51*side;
      block(dark,jamb,1.79,-63.6,2.9,1.39,2.88);
      block(pale,jamb,2.58,-63.6,2.52,.31,2.59);
      block(pale,jamb,5.57,-63.6,1.52,5.94,2.03);
      block(dark,jamb,8.57,-63.6,2.4,.47,2.45);
      archway(side*14.255,8.65,-63.6,5.745,1.03,1.6);
      for(let i=0;i<6;i++) {
        const u=side*(9.75+i*1.84);
        block(dark,u,1.81,-63.6,1.82,1.26,1.72);
        block(pale,u,2.52,-63.6,1.84,.24,1.99);
      }
      for(let row=0;row<4;row++) {
        block(pale,jamb,10.32+row*3.69,-63.7,1.82,.32,2.14);
        block(bronze,jamb,10.09+row*3.69,-63.7,1.56,.15,2.02);
      }
      yield;
      // Votive lanterns hang from the inside of the intact capitals.
      for(const at of [-63.6,-54,-44.4]) {
        const xx=side*18.88;
        block(bronze,xx,7.85,at,.96,.16,.23);
        block(bronze,xx,7.35,at,.065,1.03,.065);
        block(amber,xx,6.17,at,.39,1.38,.39);
        for(const h of [5.44,6.91])block(bronze,xx,h,at,.63,.17,.63);
        for(const dx of [-.23,.23])for(const dz of [-.23,.23])
          block(bronze,xx+dx,6.17,at+dz,.055,1.37,.055);
      }
      // Lower aqueducts recede into the cloud sea. Omit the span on the
      // broken side so the horizon is still visible beyond the rose.
      for(let i=0;i<5;i++){
        yield;
        const u=side*(14+i*13), z=-94-9*side;
        const spring=side<0 ? 1.2 : -2.3;
        const rise= i===4 && side===1 ? spring-1.6 : spring;
        block(dark,u,(rise-16)/2,z,3.35,rise+16,3.52);
        block(pale,u,rise,z,4.26,.95,4.24);
        if(i===0 || i===(side>0?3:4)) {
          block(dark,u,rise+4,z,2.4,8.02,3.8);
          block(pale,u,rise+8.24,z,2.78,.55,4.15);
        }
        if(i===0 || rise<spring)continue;
        archway(u-side*6.5,spring,z,6.5,1.9,3.36);
        // The spandrels follow the extrados up to the continuous coping.
        for(let j=0;j<14;j++) {
          const offset=13*(j-6.5)/14;
          const base=Math.sqrt(7.45**2-offset**2)-.36;
          block(dark,u-side*6.5+offset,spring+(base+7.54)*.5,z,.939,7.54-base,3.05);
        }
        block(pale,u-side*6.5,spring+7.62,z,13.02,.55,4.17);
        for(let k=0;k<4;k++)block(dark,u-side*(k*3.25+1.625),spring+8.35,z,3.21,1,3.2);
      }
    }
    for(const [mat,list] of pieces) {
      yield;
      const mesh=new THREE.Mesh(mergeGeometries(list),mat);
      mesh.name=mat===arch?'tide-arcade-voussoirs':'tide-arcade';
      mesh.castShadow=mesh.receiveShadow=!low && mat!==amber;
      parent.add(mesh);
      for(const g of list)g.dispose();
      list.length=0;
    }
  } finally {
    // Unmerged pieces have no parent to dispose them on a cancelled journey.
    for(const list of pieces.values())for(const g of list)g.dispose();
  }
}

/** These cliff pines share one compact trunk. On the steepest authored
 * shoulder the five tip rings need up to 4.05 local units below the old
 * foot and the central stem needs 1.31. Keep the extra reach in the buried
 * part of the other pines. tide-root-seat measures both across all islets. */
function seatCypressRoots(g:THREE.BufferGeometry) {
  const p=g.getAttribute('position') as THREE.BufferAttribute;
  const grain=g.getAttribute('wood') as THREE.BufferAttribute;
  const spans=g.userData.rootSpans as {first:number;end:number;sides:number}[];
  const point=new THREE.Vector3(),oldAxis=new THREE.Vector3(),axis=new THREE.Vector3();
  const turn=new THREE.Quaternion();
  for(const {first,end,sides} of spans){
    const last=(end-first)/sides-1;
    const current:THREE.Vector3[]=[],bent:THREE.Vector3[]=[];
    for(let row=0;row<=last;row++){
      const center=new THREE.Vector3();
      for(let i=0;i<sides;i++)center.add(point.fromBufferAttribute(p,first+row*sides+i));
      current.push(center.divideScalar(sides));
      const seat=center.clone();
      seat.y-=4.23*(row/last)**2;
      bent.push(seat);
    }
    // Turn each section down with its tangent. A vertical stretch alone
    // folds the small end caps through the bark. Keep the grain in metres.
    let extra=0;
    for(let row=1;row<=last;row++){
      const next=Math.min(row+1,last);
      oldAxis.subVectors(current[next],current[row-1]).normalize();
      axis.subVectors(bent[next],bent[row-1]).normalize();
      turn.setFromUnitVectors(oldAxis,axis);
      extra+=bent[row-1].distanceTo(bent[row])-current[row-1].distanceTo(current[row]);
      for(let i=0;i<sides;i++){
        const j=first+row*sides+i;
        point.fromBufferAttribute(p,j).sub(current[row]).applyQuaternion(turn).add(bent[row]);
        p.setXYZ(j,point.x,point.y,point.z);
        grain.setZ(j,grain.getZ(j)+extra);
      }
    }
  }
  // The longitudinal coordinate is constant across the base ring. Only
  // extend that ring; the collar and the trunk's upper grain stay pinned.
  const base=grain.getZ(0);
  for(let i=0;i<spans[0].first&&grain.getZ(i)===base;i++){
    p.setY(i,p.getY(i)-1.44);
    grain.setZ(i,base-1.44);
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

/** Staggered ledges run down past the cloud layer, including below tower
 * buttresses and the roots of the flanking spruces. */
export function* tideIslets(parent:THREE.Group, spires:number[][], rows:number[]) {
  const ledges: THREE.BufferGeometry[]=[];
  const slate=['#665872','#71657f','#70687b','#5f6875','#6b6373'];
  // Reuse the mountain forest's silhouette and spherical lighting at the coast.
  const trees: THREE.Matrix4[]=[];
  function cypress(x:number,y:number,z:number,h:number,seed:number) {
    trees.push(new THREE.Matrix4().makeRotationY(seed)
      .scale(new THREE.Vector3(.036*h,.065*h,.036*h)).setPosition(x,y,z));
  }
  function crag(x:number,z:number,r:number,top:number,seed:number) {
    const n=11;
    const ridge=seed>=70, outcrop=ridge || (seed>=30 && seed<40);
    const shoulder=ridge ? 5.1+4.1*Math.sin(seed*2.2) : outcrop?2.4:1.1;
    const levels=[[1.35,-55],[1.1,top-13],[.88,top-8],[.96,top-7.1],
      [outcrop?.64:.91,top-shoulder*.42-1.1],[outcrop?.39:.73,top]];
    const summit=top+shoulder;
    const cx=x+.16*r*Math.sin(seed+2.1);
    const cz=z+.09*r*Math.sin(seed);
    const p:number[]=[],idx:number[]=[];
    for(let j=0;j<levels.length;j++){
      const [radius,y]=levels[j];
      for(let i=0;i<n;i++) {
        const angle=2*Math.PI*i/n+seed;
        const width=radius*r*(1+.137*Math.sin(4*angle+seed)+.061*Math.cos(7*angle+j*.56));
        const slope=Math.sin(2*angle+seed)*.65+Math.sin(5*angle)*.35;
        const cut=outcrop ? (j>3?shoulder*.53:1.92) : .64;
        p.push(x+width*Math.sin(angle)+.17*r*Math.sin(j*.38+seed),
          y+slope*cut,z+width*Math.cos(angle)+.12*r*Math.cos(seed+j*.32));
        const a=j*n+i,b=j*n+(i+1)%n;
        if(j)idx.push(a-n,b-n,a,b-n,b,a);
        if(j===levels.length-1)idx.push(a,b,levels.length*n);
      }
    }
    p.push(cx,summit,cz);
    if((outcrop || seed<8) && r>=6 && Math.abs(x)>21) {
      for(let j=0;j<4;j++) {
        const a=j*2.38+seed;
        cypress(cx+Math.sin(a)*r*.21,summit-shoulder*.88-1.3,
          cz+Math.cos(a)*r*.21,4.4+2.6*Math.sin(seed*.41+j*2.3)+.35*shoulder,seed+j);
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    geo.setIndex(idx);
    const flat=geo.toNonIndexed();
    geo.dispose();
    flat.computeVertexNormals();
    paintSolid(flat,slate[seed%slate.length],{scale:.41,moss:.29,seed});
    ledges.push(flat);
  }
  try {
    for(const [i,[x,z,,r]] of spires.entries()) {
      crag(x,z,r*2.52,-5.6,i);
      yield;
      for(let j=0;j<4;j++){
        if (j===2) yield;
        const angle=j*1.57+i;
        crag(x+Math.cos(angle)*r*1.97,z+Math.sin(angle)*r*1.84,r*1.22,-5+Math.sin(i+j*2.2)*4,i*4+j);
      }
    }
    for(const side of [-1,1]){
      for(const i of [1,4,7]) {
        yield;
        crag(25.8*side,rows[i]-(side===1?2:0),7,-2.8,9+i);
      }
      for(let i=0;i<9;i++) {
        yield;
        const a=i*.34-1.09;
        crag(side*(39+17*Math.sin(i*2.67)), -55+43*Math.sin(a),6+i%3, -4+5*Math.cos(i*1.61),30+i);
      }
      // Distant silhouettes frame an open, low notch on the axis of the exit.
      for(let i=0;i<13;i++) {
        yield;
        crag(side*(11+i*6),-151+18*Math.sin(i*3.8),12+i%4,
          -5+1.55*i+7*Math.sin(i*1.36+side),70+i);
      }
      crag(side*10,-50,15,-4.5,51);
      crag(side*8,-30,9,-12,53);
    }
    yield;
    const mesh=new THREE.Mesh(mergeGeometries(ledges),createPainterlySolid(painterlyAir()));
    mesh.name='tide-islets';
    parent.add(mesh);
    if (trees.length) {
      const spruce=buildAlpineSpruceGeometry(true);
      seatCypressRoots(spruce.trunk);
      const bark=new THREE.InstancedMesh(spruce.trunk,createBarkMaterial(),trees.length);
      const crown=new THREE.InstancedMesh(spruce.foliage,createCrownMaterial(0xffffff,true),trees.length);
      trees.forEach((m,i)=>{ bark.setMatrixAt(i,m); crown.setMatrixAt(i,m); });
      bark.name='tide-cypress-trunks';
      crown.name='tide-cypress-crowns';
      crown.renderOrder=1;
      crown.computeBoundingSphere();
      crown.boundingSphere!.radius+=1;
      parent.add(bark,crown);
    }
  } finally {
    for(const g of ledges)g.dispose();
  }
}

/** Keep local coordinates for flutes, glass and moving ornaments. Only bake
 * static, world-mapped opaque architecture of identical shadow state. */
export function* batchTideStone(parent: THREE.Group, paints: Paint[]) {
  const groups=new Map<string,THREE.Mesh<THREE.BufferGeometry,Paint>[]>();
  for(const o of parent.children){
    if(!(o instanceof THREE.Mesh)||o instanceof THREE.InstancedMesh||o.name||!paints.includes(o.material))continue;
    const key=[o.material.uuid,o.castShadow,o.receiveShadow].join('/');
    const list=groups.get(key)??[];
    list.push(o);
    groups.set(key,list);
  }
  for(const meshes of groups.values()) {
    if(meshes.length<3)continue;
    const parts: THREE.BufferGeometry[]=[];
    try {
      for(const o of meshes) {
        if(parts.length%16===0) yield;
        o.updateMatrix();
        parts.push(o.geometry.clone().applyMatrix4(o.matrix));
      }
      yield;
      const first=meshes[0];
      const baked=new THREE.Mesh(mergeGeometries(parts),first.material);
      baked.name='tide-dressed-stone';
      baked.castShadow=first.castShadow;
      baked.receiveShadow=first.receiveShadow;
      parent.remove(...meshes);
      parent.add(baked);
    } finally {
      for(const p of parts)p.dispose();
    }
  }
}

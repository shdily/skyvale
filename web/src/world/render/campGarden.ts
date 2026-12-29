import * as THREE from 'three';
import type { HeightAt } from './renderedGround';

// Cluster the thirty lilac centres into small beds, outside the paving,
// stairs and working areas. Keep the flowers in the existing garden draw.
export function campGarden(x:number, z:number, ground:HeightAt, accent:string) {
  const steps = assembleCampGarden(x, z, ground, accent);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function* assembleCampGarden(x:number, z:number, ground:HeightAt, accent:string): Generator<void, THREE.BufferGeometry> {
  const positions:number[] = [], normals:number[] = [], colours:number[] = [];
  const box = new THREE.BoxGeometry(.033,1,.033);
  const stem = box.toNonIndexed();
  box.dispose();
  const flower = new THREE.IcosahedronGeometry(.089,0).scale(1,.71,1);
  const green = new THREE.Color('#4a775c'), lilac = new THREE.Color('#bdc9df');
  const vertex = new THREE.Vector3(), normal = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  function plant(shape:THREE.BufferGeometry, tint:THREE.Color, px:number, py:number, pz:number, height=1, roll=0) {
    const {position,normal:direction} = shape.attributes;
    rotation.makeRotationZ(roll);
    for (let i=0;i<position.count;i++) {
      vertex.fromBufferAttribute(position,i);
      vertex.y *= height;
      vertex.applyMatrix4(rotation);
      normal.fromBufferAttribute(direction,i).applyMatrix4(rotation);
      positions.push(px+vertex.x,py+vertex.y,pz+vertex.z);
      normals.push(normal.x,normal.y,normal.z);
      colours.push(tint.r,tint.g,tint.b);
    }
  }
  const blades = [green,new THREE.Color('#82af46'),new THREE.Color('#5f993e')];
  const petals = [new THREE.Color('#fff6d6'),new THREE.Color(accent),new THREE.Color('#ffba56')];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  function fold(base:THREE.Vector3, tip:THREE.Vector3, inner:THREE.Vector3, tint:THREE.Color) {
    normal.subVectors(tip,base).cross(vertex.subVectors(inner,base)).normalize();
    if (normal.y<0) normal.negate();
    for(const q of [base,tip,inner]){
      positions.push(q.x,q.y,q.z);
      normals.push(normal.x,normal.y,normal.z);
      colours.push(tint.r,tint.g,tint.b);
    }
  }
  const beds = [[-8.35,-20.3],[-3.69,-11.6],[3.62,-11.3],[-3.49,-.72],[3.53,.42],[6.98,17.97]];
  try {
    for(const [i,[u,v]] of beds.entries())for(let j=0;j<5;j++){
      yield;
      const angle=2.4*j+1.07*i, r=.37*Math.sqrt(j);
      const tx=x+u+r*.76*Math.cos(angle),tz=z+v+r*1.36*Math.sin(angle);
      const ty=ground(tx,tz);
      const height=.42+.14*Math.cos(angle*3.2)+(j===0?.29:.05);
      const roll=.27*Math.sin(angle),lean=-Math.sin(roll)*height;
      plant(stem,green,tx+lean*.5,ty+Math.cos(roll)*height*.5-.017,tz,height+.062,roll);
      const fx=tx+lean,fy=ty+Math.cos(roll)*height;
      plant(flower,lilac,fx,fy+.02,tz);
      for(let k=0;k<10;k++){
        const ang=2.4*k+i*7+j*.57,dx=Math.cos(ang),dz=Math.sin(ang);
        const r=.115+.348*Math.sqrt(k*.1);
        const u=tx+dx*r,v=tz+dz*r;
        const y=ground(u,v),w=.063+.027*Math.cos(4.61*k);
        a.set(u-w*dz,y-.033,v+w*dx);
        b.set(u+w*dz,y-.033,v-w*dx);
        c.set(u+dx*.16,y+.156+.068*Math.cos(ang*1.7),v+dz*.16);
        fold(a,b,c,blades[k%3]);
        if(k%3===1){
          const h=y+.036;
          a.set(u-.049,h,v-.025);
          b.set(u+.032,h+.016,v-.049);
          c.set(u+.043,h,v+.038);
          d.set(u-.049,h-.012,v+.027);
          fold(a,b,c,petals[(i+j)%3]);
          fold(a,c,d,petals[(i+j)%3]);
        }
      }
      yield;
      for(let k=0;k<7;k++){
        const t=angle+k*Math.PI*2/7,w=Math.cos(t),s=Math.sin(t);
        const tone=petals[(i+j)%3];
        const h=fy+.026+.069*s;
        a.set(fx,fy,tz);
        b.set(fx+w*.16-s*.076,h,tz+s*.16+w*.076);
        c.set(fx+w*.195,h+.042,tz+s*.195);
        d.set(fx+w*.16+s*.076,h,tz+s*.16-w*.076);
        fold(a,b,c,tone);
        fold(a,c,d,tone);

        // Fan blades out from the base to hide bare stems on the dry square.
        const rise=.27+.122*Math.cos(2.3*t);
        a.set(tx,ty-.049,tz);
        b.set(tx+w*.168-s*.069,ty+rise*.87,tz+s*.168+w*.069);
        c.set(tx+w*.353,ty+rise,tz+s*.353);
        d.set(tx+w*.154+s*.086,ty+rise*.83,tz+s*.154-w*.086);
        fold(a,b,c,blades[k%3]);
        fold(a,c,d,blades[(k+1)%3]);
      }
    }
  } finally {
    stem.dispose();
    flower.dispose();
  }
  yield;
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  patch.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  patch.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  return patch;
}

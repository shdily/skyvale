import * as THREE from 'three';
import type { HeightAt } from './renderedGround';

// The original thirty scattered lilac flowers. Bake both colours into the
// settlement's existing detail batch so stems and petals add no draw calls.
export function campGarden(x:number, z:number, ground:HeightAt) {
  const positions:number[] = [], normals:number[] = [], colours:number[] = [];
  const box = new THREE.BoxGeometry(.055,1,.055);
  const stem = box.toNonIndexed();
  box.dispose();
  const flower = new THREE.IcosahedronGeometry(.125,0).scale(1,.64,1);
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
  for (let i=0;i<30;i++) {
    const side = i%2 ? 1 : -1;
    const tx = x + side*(4+(i*17%13)*.82);
    const tz = z - 20 + (i*23%47)*.83;
    const ty = ground(tx,tz);
    const height = .28+(i%4)*.095;
    plant(stem,green,tx,ty+height*.5,tz,height,side*.12);
    plant(flower,lilac,tx,ty+height+.04,tz);
  }
  stem.dispose();
  flower.dispose();
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  patch.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  patch.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  return patch;
}

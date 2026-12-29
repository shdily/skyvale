// From web/: node --single-threaded --v8-pool-size=1 scripts/qa/grove-range-proof.mjs atlas.bin prior-web sprintK13d.json
// This oracle never calls the renderer cullers or reads their candidate edges.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

function after(axis,x) {
  let a=0,b=axis.length;
  while(a<b) {
    const i=(a+b)>>1;
    if(axis[i]<=x)a=i+1;
    else b=i;
  }
  return a;
}

// Examine a continuous cross section of the real terrain grid. For each axis,
// project all eight corners independently. An acceptable row must clear the
// entire projected top at both clipped endpoints and every knot in between.
function ridge(camera,box,axes,groundAt) {
  const eye=camera.position;
  for(const alongX of [true,false]) {
    const u=alongX?'x':'z',v=alongX?'z':'x';
    const along=axes[alongX?0:1],across=axes[alongX?1:0];
    const sign=box.min[u]>eye[u]?1:-1;
    let front=Infinity,left=Infinity,right=-Infinity,top=-Infinity,longest=0;
    for(let k=0;k<8;k++){
      const depth=((k&1?box.min:box.max)[u]-eye[u])*sign;
      const side=((k&2?box.min:box.max)[v]-eye[v])/depth;
      const rise=((k&4?box.min:box.max).y-eye.y)/depth;
      front=Math.min(front,depth);
      left=Math.min(left,side); right=Math.max(right,side);
      top=Math.max(top,rise);
      longest=Math.max(longest,Math.hypot(1,side,rise));
    }
    if(!(front>4))continue;
    const scale=-camera.projectionMatrix.elements[14]*65535/(2*longest);
    const initial=after(along,eye[u])-(sign<0?1:0);
    for(let j=initial;j>=0&&j<along.length;j+=sign) {
      const d=sign*(along[j]-eye[u]);
      if(d<4)continue;
      if(d>=front || scale*(1/d-1/front)<3.99)break;
      const a=eye[v]+d*left-.10,b=eye[v]+d*right+.10;
      if(a<across[0]||b>across.at(-1))continue;
      const required=eye.y+top*d+.10;
      const height=p=>alongX?groundAt(along[j],p):groundAt(p,along[j]);
      if(!(height(a)>required && height(b)>required))continue;
      let k=after(across,a);
      while(across[k]<b && height(across[k])>required)k++;
      if(across[k]>=b)return true;
    }
  }
  return false;
}

const bytes=(attribute,i)=>{
  if(!attribute)return '-';
  const a=attribute.array,n=attribute.itemSize*a.BYTES_PER_ELEMENT;
  return Buffer.from(a.buffer,a.byteOffset+i*n,n).toString('base64');
};
export class GroveRangeProof {
  constructor(axes,groundAt) {
    this.axes=axes;
    this.groundAt=groundAt;
    this.originals=new Map();
    this.sweeps=new Map();
    this.counts={cutByPlane:0,cutByGround:0,whole:0,indexVisits:0};
  }
  register(g) { this.originals.set(g.index,g); }
  source(g) {
    const base=this.originals.get(g.index);
    assert.ok(base,'unknown index buffer');
    if(base!==g) {
      assert.ok(g.attributes===base.attributes && g.index===base.index,'geometry or shader input changed');
      assert.ok(g.drawRange.start>0&&g.drawRange.start%6===0,'cut across a card');
      assert.equal(g.drawRange.start+g.drawRange.count,base.index.count);
    }
    return base;
  }
  key(mesh,i) {
    return [this.source(mesh.geometry).id,mesh.material.id,mesh.layers.mask,mesh.receiveShadow,
      mesh.renderOrder,bytes(mesh.instanceMatrix,i),bytes(mesh.instanceColor,i)].join(':');
  }
  // Use the actual submitted index order and the complete worst-case card
  // diagonal. Build bounds independently of the runtime's local profiles.
  bounds(mesh,i,stop,key) {
    const id=stop+':'+key;
    if(this.sweeps.has(id))return this.sweeps.get(id);
    const box=new THREE.Box3(),m=new THREE.Matrix4(),p=new THREE.Vector3();
    mesh.getMatrixAt(i,m);
    const scale=new THREE.Vector3().setFromMatrixScale(m);
    const g=this.source(mesh.geometry),{position,dabSize,brush,blossom}=g.attributes;
    for(let k=0;k<stop;k++){
      const j=g.index.getX(k);
      p.fromBufferAttribute(position,j).applyMatrix4(m);
      const r=dabSize?Math.hypot(scale.x*dabSize.getX(j),scale.y*dabSize.getY(j)):0;
      const sway=brush?Math.abs(brush.getW(j)):0;
      const dx=r+.66*sway+(blossom?.088*Math.max(scale.x,scale.z):0);
      const dy=r+.06*sway;
      box.min.x=Math.min(box.min.x,p.x-dx); box.max.x=Math.max(box.max.x,p.x+dx);
      box.min.y=Math.min(box.min.y,p.y-dy); box.max.y=Math.max(box.max.y,p.y+dy);
      box.min.z=Math.min(box.min.z,p.z-dx); box.max.z=Math.max(box.max.z,p.z+dx);
    }
    this.counts.indexVisits+=stop;
    this.sweeps.set(id,box);
    return box;
  }
  assertInvisible(mesh,i,stop,key,camera,frustum,reflection) {
    const box=this.bounds(mesh,i,stop,key);
    if(!frustum.intersectsBox(box.clone().expandByScalar(.002))) {
      this.counts.cutByPlane++;
      return;
    }
    assert.ok(!reflection,'mirror rejected geometry inside the water crop');
    assert.ok(ridge(camera,box,this.axes,this.groundAt),'no full terrain crossing for removed geometry');
    this.counts.cutByGround++;
  }
  compare(before,after,camera,frustum,reflection) {
    const instances=new Map();
    let old=0,now=0,n=0,draws=0,oldDraws=0;
    for(const {mesh} of before)if(mesh.count) {
      oldDraws++;
      for(let i=0;i<mesh.count;i++){
        const key=this.key(mesh,i);
        assert.ok(!instances.has(key),'duplicate in reference');
        instances.set(key,{mesh,i});
        old+=Math.min(mesh.geometry.index.count,mesh.geometry.drawRange.count)/3;
      }
    }
    for(const {mesh} of after)if(mesh.count) {
      draws++;
      const {start,count}=mesh.geometry.drawRange;
      for(let i=0;i<mesh.count;i++){
        const key=this.key(mesh,i);
        assert.ok(instances.delete(key),'duplicate, changed bytes, material, order or LOD');
        if(start)this.assertInvisible(mesh,i,start,key,camera,frustum,reflection);
        now+=Math.min(mesh.geometry.index.count,count)/3;
        n++;
      }
    }
    for(const [key,{mesh,i}] of instances) {
      assert.ok(!reflection,'a whole tree disappeared from the mirror');
      this.assertInvisible(mesh,i,mesh.geometry.index.count,key,camera,frustum,false);
      this.counts.whole++;
    }
    assert.ok(old>=now,'more triangles than reference');
    return {n,old,now,oldDraws,draws};
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  assert.ok(process.argv[4],'supply the atlas, prior web directory and route log');
  // Load the common scene fixture after exporting the independent oracle.
  import('./grove-culling-cpu.mjs').catch(e=>{console.error(e);process.exitCode=1;});
}

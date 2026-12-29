// node --no-warnings --single-threaded --v8-pool-size=1 scripts/qa/portal-stone.mjs
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as T from 'three';
const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next){
    if(!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {SanctuaryPortals}=await import('@/world/render/SanctuaryPortals');

globalThis.window=new EventTarget();
const gradient=()=>({addColorStop(){}});
globalThis.document={createElement:()=>({getContext:()=>({
  createRadialGradient:gradient,createLinearGradient:gradient,fillRect(){}})})};

// Baseline is the preceding unchanged entrance deck, animation pivots,
// collisions, stone registrations and 4,100 world-space foot heights.
// It deliberately excludes mesh tessellation, pigment and batch counts.
const layoutHash='4565739fe5fbac792dba47aa804cad1bb5021869235f51a64cee1eb1379ad702';
const profiles={
  'dawn-cavern':[3.1,2.75,0],
  'waterfall-grotto':[3,2.65,1.06],
  'mirror-illusion':[3.2,2.9,0],
  'tide-echo-ruins':[3.5,3.2,.59],
};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5, String(a)+' != '+String(b));
function stats(root){
  let batches=0,triangles=0,boxes=0;
  root.traverse(o=>{
    if(!o.isMesh)return;
    batches++;
    const g=o.geometry;
    triangles+=(g.index?.count??g.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
    if(g.type==='BoxGeometry')boxes++;
  });
  return {batches,triangles,boxes};
}
function verifyCuts(mesh){
  const g=mesh.geometry,{position:p,normal:n,cutPaint:ink}=g.attributes;
  assert.equal(g.groups.length,0);
  assert.equal(ink.count,p.count);
  assert.equal(ink.itemSize,4);
  assert.ok(!Array.isArray(mesh.material));
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  for(let i=0;i<p.count;i++)close(a.fromBufferAttribute(n,i).length(),1);
  for(let i=0;i<g.index.count;i+=3){
    a.fromBufferAttribute(p,g.index.getX(i));
    b.fromBufferAttribute(p,g.index.getX(i+1));
    c.fromBufferAttribute(p,g.index.getX(i+2));
    assert.ok(b.sub(a).cross(c.sub(a)).length()>1e-9,'zero-area triangle');
  }
}
for(const compact of [false,true]){
  const portals=new SanctuaryPortals(false,compact);
  portals.group.updateMatrixWorld(true);
  const digest=createHash('sha256');
  digest.update(JSON.stringify([portals.paving,portals.obstacles,portals.floor]));
  const sills=[],paints=new Set(),tones=new Set(),archFaces=[];
  let heights=0,walkRays=0,treadRays=0;
  for(const [id,node] of portals.nodes){
    const {group:g,spinParts,bobParts}=node;
    digest.update(JSON.stringify([id,node.labelAnchor,g.position,g.rotation,
      spinParts.map(p=>[p.axis,p.speed,p.obj.position]),
      bobParts.map(p=>[p.baseY,p.amp,p.phase,p.obj.position])]));
    for(let ix=-12;ix<=12;ix++)for(let iz=-5;iz<=35;iz++){
      const p=g.localToWorld(new T.Vector3(ix*.21,0,iz*.33));
      const h=portals.floor.standingHeight(p.x,p.z,g.position.y-1);
      digest.update(h.toFixed(10));
      heights++;
    }
    const [span,leg,deck]=profiles[id],spring=leg+1.29;
    const arch=g.getObjectByName('round-voussoir-arch');
    const sill=g.getObjectByName('portal-floor-sill');
    if(sill){
      assert.equal(sill.castShadow,false);
      verifyCuts(sill);
      sills.push(sill);
      paints.add(sill.material);
    }
    assert.ok(arch.castShadow && arch.receiveShadow);
    verifyCuts(arch);
    paints.add(arch.material);
    const {cutPaint:ink}=arch.geometry.attributes;
    const pigments=new Set(),materials=new Set();
    for(let i=0;i<ink.count;i++){
      pigments.add([ink.getX(i),ink.getY(i),ink.getZ(i)].join());
      materials.add(Math.sign(ink.getW(i))<0?ink.getW(i):1);
    }
    assert.ok(pigments.size>35);
    assert.deepEqual(materials,new Set([1,-1,-2]));
    tones.add(Array.from(ink.array.slice(0,3)).join());
    const faces=arch.geometry.index.count/3;
    assert.ok(faces>4000&&faces<=5050);
    archFaces.push(faces);
    arch.geometry.computeBoundingBox();
    const box=arch.geometry.boundingBox;
    close(box.min.x,-span-.86);
    close(box.max.x,span+.86);
    close(box.max.z,.86);
    close(box.min.z,-.86);
    close(box.min.y+spring,-.06);
    close(box.max.y,(span+.98*.68)*Math.cos(Math.PI/26));
    function hits(x,y,z,dx,dy,dz){
      const from=g.localToWorld(new T.Vector3(x,deck+y,z));
      const dir=new T.Vector3(dx,dy,dz).transformDirection(g.matrixWorld);
      return new T.Raycaster(from,dir,0,10).intersectObject(arch,false);
    }
    close(hits(0,1,0,0,1,0)[0].distance+1,spring+(span-.49)*Math.cos(Math.PI/26));
    for(const side of [-1,1]){
      close(hits(0,.12,0,side,0,0)[0].distance,span-.86);
      for(let i=-5;i<=5;i++)for(const y of [.03,.3,.6,1,1.65,2.25,3.2,spring]){
        assert.equal(hits(i/5*(span-.865),y,side*2,0,0,-side).length,0,id+' blocked');
        walkRays++;
      }
    }
  }
  assert.equal(digest.digest('hex'),layoutHash);
  assert.equal(paints.size,1);
  assert.equal(tones.size,4);
  assert.equal(sills.length,2);
  const shader={...T.ShaderLib.lambert,uniforms:{}};
  [...paints][0].onBeforeCompile(shader);
  assert.match(shader.vertexShader,/attribute vec4 cutPaint/);
  assert.match(shader.fragmentShader,/float moss=/);
  assert.match(shader.fragmentShader,/sunReach\(\)/);
  assert.equal(portals.floor.slabs.length,14);
  for(const slab of portals.floor.slabs){
    for(const i of [-.999,-.5,0,.5,.999])for(const j of [-.999,-.5,0,.5,.999]){
      const u=i*slab.halfW,v=j*slab.halfD;
      const x=slab.x+u*slab.cos+v*slab.sin,z=slab.z-u*slab.sin+v*slab.cos;
      const probe=new T.Raycaster(new T.Vector3(x,slab.y+1,z),new T.Vector3(0,-1,0),0,2);
      const hit=probe.intersectObjects(sills,false)[0];
      assert.ok(hit&&hit.face.normal.y>.999);
      close(hit.point.y,slab.y);
      close(portals.floor.standingHeight(x,z,-100),slab.y);
      treadRays++;
    }
  }
  const build=fn=>Object.fromEntries(Array.from(portals.nodes.keys(),id=>[id,fn()]));
  for(const [open,cleared,glow,opacity] of [[false,false,.45,.05],[true,false,2.3,.20],[true,true,2.8,.28]]){
    portals.syncState(build(()=>open),build(()=>({cleared})));
    for(const node of portals.nodes.values()){
      assert.equal(node.sealMesh.visible,!open);
      close(node.coreMat.emissiveIntensity,glow);
      close(node.veilMat.uniforms.uOpacity.value,opacity);
    }
  }
  const {batches,triangles,boxes}=stats(portals.group);
  assert.ok(batches<=157&&boxes<=3);
  assert.ok(triangles<=(compact?102980:112964));
  console.log({compact,batches,triangles,boxes,archFaces,heights,walkRays,treadRays});
  portals.dispose();
}

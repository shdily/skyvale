// node --single-threaded scripts/qa/sky-grove.mjs [web with the current island graph]
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const local=new URL('../../src/world/render/',import.meta.url);
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../../src/',import.meta.url);
const render=new URL('world/render/',src);
const staged=url=>url.startsWith(render.href)&&/\/skyCapital(Gardens|Flowers)\.ts$/.test(url);
const hooks=registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(/^(\.{1,2}\/|file:)/.test(id)){
      const url=new URL(id,ctx.parentURL);
      for(const ext of ['.ts','/index.ts']){
        const full=url.href+ext;
        if(staged(full)||existsSync(new URL(full)))return {url:full,shortCircuit:true};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.endsWith('.ts'))return next(url,ctx);
    const raw=readFileSync(staged(url)?new URL(url.slice(render.href.length),local):new URL(url),'utf8');
    return {format:'module',source:stripTypeScriptTypes(raw,{mode:'transform'}),shortCircuit:true};
  },
});
const {SKY_ISLANDS,SKY_TREES,SKY_BRIDGES,SKY_PLOTS,blockedInSkyCapital}=await import('@/world/graph/skyCapital');
const {assembleSkyCapitalGardens,buildSkyCapitalGardens}=await import('@/world/render/skyCapitalGardens');
const {painterlyAir}=await import('@/world/render/painterly/air');
hooks.deregister();

const segment=(x,z,a,b)=>{
  const dx=b.x-a.x,dz=b.z-a.z;
  const t=THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
  return Math.hypot(x-a.x-dx*t,z-a.z-dz*t);
};
function roadMargin(x,z,site){
  let room=Math.hypot(x-site.x,z-site.z)-Math.min(6.6,site.r*.25);
  for(const b of SKY_BRIDGES){
    if(b.from===site.id||b.to===site.id)room=Math.min(room,segment(x,z,b.a,b.b)-b.half-1.2);
  }
  for(const p of SKY_PLOTS)if(p.island===site.id){
    room=Math.min(room,segment(x,z,site,p)-1.8,Math.hypot(x-p.x,z-p.z)-p.radius);
  }
  return room;
}

function shader(m,depth=false){
  const s={...THREE.ShaderLib[depth?'depth':'lambert'],uniforms:{}};
  m.onBeforeCompile(s,null);
  assert.equal(s.uniforms.uWind,painterlyAir().uniforms.uWind);
  assert.equal(s.uniforms.uCloudDrift,painterlyAir().uniforms.uCloudDrift);
  if(!depth){
    assert(s.fragmentShader.includes('stormLight('));
    assert(!s.fragmentShader.includes('alpineSnow('));
  }
  return s;
}

const output=[];
for(const compact of [false,true]){
  const start=performance.now();
  let count=0,owner;
  if(compact)owner=buildSkyCapitalGardens(true);
  else{
    const steps=assembleSkyCapitalGardens(false);
    let step;
    do {step=steps.next();count++;}while(!step.done);
    assert(count>200);
    owner=step.value;
  }
  const buildMs=Math.round(performance.now()-start);
  const nodes=owner.group.children.slice(),mats=new Set(nodes.map(m=>m.material));
  assert.equal(mats.size,3);
  assert.equal(nodes.length,21);
  let faces=0,bytes=0,blooms=0,fruits=0,bells=0,cards=0,drops=0,margin=Infinity;
  const trees=new Set(),colours=new Set(),depths=new Set();
  for(const site of SKY_ISLANDS){
    const localTrees=SKY_TREES.filter(t=>t.island===site.id);
    const mesh=part=>owner.group.getObjectByName('sky-'+site.id+'-'+part);
    const bark=mesh('bark'),crown=mesh('crowns'),flowers=mesh('flowers');
    depths.add(crown.customDepthMaterial);
    let dyed=0,overhang=0,hang=0;
    for(const m of [bark,crown,flowers]){
      const g=m.geometry,p=g.attributes.position;
      assert(m.frustumCulled&&m.receiveShadow&&g.boundingSphere);
      faces+=g.index.count/3;
      bytes+=g.index.array.byteLength;
      for(const a of Object.values(g.attributes)){
        assert.equal(a.count,p.count);
        bytes+=a.array.byteLength;
      }
      assert(g.index.array.every(i=>i<p.count));
      const centre=new THREE.Vector3();
      for(let i=0;i<p.count;i+=(m===crown?4:1)){
        centre.fromBufferAttribute(p,i);
        const {x,y,z}=centre;
        assert(Number.isFinite(x+y+z));
        const dist=centre.distanceTo(g.boundingSphere.center);
        if(m===bark){
          assert(dist<=g.boundingSphere.radius+.001);
          if(y>=site.y)assert(blockedInSkyCapital(x,z,0,y),'exposed timber '+[site.id,x,y,z]);
        }else if(m===crown){
          const {dabSize,brush,dabColour}=g.attributes;
          const pad=Math.hypot(dabSize.getX(i),dabSize.getY(i)),wind=brush.getW(i);
          const tree=localTrees.find(t=>Math.hypot(x-t.x,z-t.z)+pad+.66*wind<=t.crown&&
            y-pad-.06*wind>=t.canopyY&&y+pad+.06*wind<=t.y+t.height);
          assert(tree,site.id+' moving canopy outside its published bounds');
          trees.add(tree.id);
          assert(dist+pad+.664*wind<=g.boundingSphere.radius+.002);
          dyed+=dabColour.getX(i)-dabColour.getZ(i);
          cards++;
        }else{
          const a=g.attributes.gardenShape,k=a.getX(i),pad=1.67*a.getW(i),sway=.62*a.getY(i);
          assert(dist+pad+sway<=g.boundingSphere.radius+.001);
          if(i%4===0){
            if(k===1)blooms++;
            if(k===2)bells++;
            if(k===3)fruits++;
            if(k===2&&y<site.y-.4){overhang++;drops++;}
            if(k===2&&y>site.y+2)hang++;
          }
          if(y>site.y+1.1){
            assert(localTrees.some(t=>Math.hypot(x-t.x,z-t.z)+pad+sway<=t.crown&&
              y-pad>=t.canopyY&&y+pad<=t.y+t.height),'floating canopy ornament '+[site.id,x,y,z]);
          }else{
            margin=Math.min(margin,roadMargin(x,z,site)-pad-sway);
          }
        }
      }
    }
    assert(overhang>0,site.id+' no falling flowers');
    if(site.id==='tree'||site.id==='garden')assert(hang>40,site.id+' missing racemes');
    colours.add(Math.round(dyed/10));
  }
  assert.equal(trees.size,17);
  assert(colours.size>=5&&fruits===90&&margin>0);
  assert(faces<=(compact?40000:66000));
  assert(bytes<=(compact?3400000:5900000));
  assert.equal(depths.size,1);
  const [depth]=depths;
  const [wood,leaf,petal]=[...mats].map(m=>shader(m));
  assert(wood.vertexShader.includes('vBark'));
  assert(leaf.vertexShader.includes('windField(')&&shader(depth,true).vertexShader.includes('windField('));
  assert(petal.fragmentShader.includes('uNight')&&petal.vertexShader.includes('windField('));
  for(const reduced of [true,false]){
    owner.update(1/60,new THREE.Vector3(72,809,-185),reduced);
    assert.equal(petal.uniforms.uGardenMotion.value,reduced?0:1);
  }
  const resources=[...mats,depth,...nodes.map(m=>m.geometry)];
  let disposed=0;
  for(const r of resources)r.addEventListener('dispose',()=>disposed++);
  owner.dispose();owner.dispose();
  assert.equal(disposed,resources.length);
  assert.equal(owner.group.children.length,0);
  output.push({compact,trees:trees.size,draws:nodes.length,faces,bytes,cards,blooms,bells,fruits,drops,
    extraClearance:+margin.toFixed(3),buildMs});
}

// Interrupt after the first island has resources and before the second is complete.
const steps=assembleSkyCapitalGardens(false);
const proto=THREE.BufferGeometry.prototype,dispose=proto.dispose;
let released=0;
try {
  proto.dispose=function(){released++;return dispose.call(this);};
  for(let i=0;i<43;i++)assert(!steps.next().done);
  steps.return();
  assert(released>=3);
} finally { proto.dispose=dispose; }
console.log(JSON.stringify(output));

// CPU only. node --single-threaded --v8-pool-size=1 scripts/qa/roaming-coat.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { ShaderLib, Vector3 } from 'three';

const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
    if(!id.startsWith(src.href))return next(id,ctx);
    if(!/\.(?:json|ts)$/.test(id))id+='.ts';
    return {url:id,format:'module',shortCircuit:true,importAttributes:{}};
  },
  load(url,ctx,next) {
    if(!url.startsWith(src.href))return next(url,ctx);
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('/nodes/assetRegistry.ts')?'export const getHdModel=()=>undefined;':
      url.endsWith('/nodes/hdActors.ts')?'export const acquireHd=()=>{throw Error("unexpected asset tier")};':
      url.endsWith('.json')?'export default '+text:
      stripTypeScriptTypes(text,{mode:'transform'}).replaceAll('import.meta.env','({DEV:false})');
    return {format:'module',source,shortCircuit:true};
  }
});

const {createRoamingModel}=await import(new URL('world/render/roamingModel.ts',src));
const {EXPANDED_SPECIES}=await import(new URL('world/rpg/petStats.ts',src));
const {figureOutdoors}=await import(new URL('world/render/painterly/figure.ts',src));
const profiles={'cloud-fox':1,'frost-fox':1,'gale-falcon':2,'frost-owl':2,
  'bubble-toad':3,'dew-snail':3,'ice-wisp':4};
const keys=new Set(),families=[0,0,0,0,0];
let maxGaze=0,minTurn=Infinity,minAim=Infinity,vertices=0,models=0;
const triangles=[0,0];
try {
  for(const species of EXPANDED_SPECIES)for(const compact of [false,true]) {
    const model=createRoamingModel(species.id,compact);
    const other=createRoamingModel(species.id,compact,undefined,true);
    try {
      const {mesh}=model,{geometry:g,material:m}=mesh;
      assert(mesh.isSkinnedMesh && !Array.isArray(m) && g.groups.length===0);
      assert(Math.abs(mesh.scale.y*(g.boundingBox.max.y-g.boundingBox.min.y)-model.heightM)<1e-8,
        'rest height changed');
      const {coatFlow,position,uv,skinIndex}=g.attributes;
      assert(coatFlow.normalized && coatFlow.array instanceof Int8Array && coatFlow.itemSize===2);
      assert.equal(coatFlow.count,position.count);
      assert.equal(other.mesh.geometry.attributes.coatFlow.array,coatFlow.array);
      assert.notEqual(other.mesh.geometry.attributes.color.array,g.attributes.color.array);
      assert.equal(other.mesh.geometry.index.array,g.index.array);
      triangles[+compact]+=g.index.count/3;
      let flow=0,iris=0;
      for(let i=0;i<position.count;i++) {
        const radial=Math.hypot(coatFlow.getX(i),coatFlow.getY(i));
        assert(radial<=1.006 && uv.getY(i)>=0 && uv.getY(i)<=1);
        if(radial>.2)flow++;
        if(uv.getX(i)===-7) {
          const eye=mesh.skeleton.bones[skinIndex.getX(i)];
          assert(eye.userData.fieldGaze>0 && eye.parent.userData.fieldRole==='eye');
          iris++;
        }
      }
      assert(iris>=16 && flow>position.count*.15);
      vertices+=position.count;
      keys.add(m.customProgramCacheKey());
      const {vertexShader,fragmentShader}=ShaderLib.lambert;
      const shader={uniforms:{},vertexShader,fragmentShader};
      m.onBeforeCompile(shader,{});
      assert(shader.vertexShader.includes('vCoat=vec4(uv,coatFlow)'));
      assert(shader.fragmentShader.includes('gl_FragColor=vec4(air(col,vCoatWorld)'));
      assert(!shader.fragmentShader.includes('#include <opaque_fragment>'));
      assert.equal(shader.uniforms.figureExterior,figureOutdoors);
      assert(shader.uniforms.uNight && shader.uniforms.uFrost);
      const family=shader.uniforms.uCoat.value;
      if(Object.hasOwn(profiles,species.id))assert.equal(family,profiles[species.id]);
      families[family]++;
      const eyes=mesh.skeleton.bones.filter(b=>b.userData.fieldRole==='eye');
      assert.equal(eyes.length,2);
      const pupils=eyes.map(b=>b.children.find(c=>c.userData.fieldGaze>0));
      const sample=(time,attention,action,reduced=false)=>{
        model.pose(time,attention,0,2,0,false,action?{action,phase:.45,reduced}:undefined);
        mesh.updateMatrixWorld(true);
        return pupils.map(b=>{
          const r=b.userData.fieldGaze;
          const p=b.position.clone().multiplyScalar(1/r);
          maxGaze=Math.max(maxGaze,p.length());
          assert(p.length()<.205,'iris escaped its socket');
          return p;
        });
      };
      const left=sample(2.9,0),right=sample(.75,0);
      const before=sample(1.8,1);
      const centers=eyes.map(b=>b.getWorldPosition(new Vector3()));
      const feed=sample(1.8,1,'feed',compact);
      const pet=sample(1.8,1,'pet',compact);
      const after=sample(1.8,1);
      for(let i=0;i<2;i++) {
        minTurn=Math.min(minTurn,right[i].x-left[i].x);
        minAim=Math.min(minAim,pet[i].y-feed[i].y);
        assert(eyes[i].getWorldPosition(new Vector3()).distanceTo(centers[i])<1e-7);
        assert(before[i].distanceTo(after[i])<1e-7);
      }
      sample(2.3+8*4.31-32,1);
      for(const b of eyes)assert(b.scale.y<.06,'gaze must still blink');
      models++;
    } finally {other.dispose();model.dispose();}
  }
  assert.equal(keys.size,1);
  assert(families.every(n=>n>0) && families.reduce((a,b)=>a+b,0)===models);
  assert(minTurn>.02 && minAim>.07);
  console.log('PASS roaming coat',{models,vertices,triangles,families,programs:keys.size,
    maxGaze,minTurn,minAim});
} finally {hooks.deregister();}

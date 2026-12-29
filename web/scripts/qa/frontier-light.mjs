// node --single-threaded --experimental-transform-types scripts/qa/frontier-light.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const url=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(url.pathname))return {url:url.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));
const {FrontierLandmarks}=await load('FrontierLandmarks');
const {Craft,STONE,WOOD,TILE,LAMP,CANOPY,LEAF}=await load('marketCraft');
const {RIDGE_SITES}=await load('../graph/outerRanges');
const {computeLook}=await load('look');
const {painterlyAir}=await load('painterly/air');
const {CASCADE_REACH}=await load('sunCascades');

// Measure only the indirect pigment term at full occlusion, before weather
// haze, surface noise or display conversion. These aren't screen luminances.
painterlyAir().applyLook(computeLook('light','start','sunset'));
// The six crystals tint RGB together according to a single light path.
// Orchard and cedar foliage use a shared exposure for all three channels.
// Validate the independent bounds on that exposure before measuring the roof
// pass so that an art change can never relax an architectural assertion.
function transmission(vertex) {
  // Six spires, twelve bevel/face pairs, eighteen samples per edge.
  const spire=Math.floor(vertex/216), side=Math.floor(vertex/18)%12, slot=vertex%18;
  const radius=[2.1,1.54,1.28,.94,1.1,.92][spire];
  if (slot<3) return Math.exp(-3);
  if (slot>=15) return Math.exp(-[.16,.09,.03][slot-15]);
  const face=(Math.floor(side/2)+2*spire)%6;
  const d=radius*(side%2 ? .71+.28*Math.cos(face*3.7+spire) : .17);
  const band=Math.floor((slot-3)/4);
  const near=[2.1,1.31,.59][band], far=[1.24,.57,.12][band];
  return Math.exp(-d*[near,near*.87,far,far*.68][(slot-3)%4]);
}
function validateTint(site,kind,before,after,p) {
  const ice=site==='glass-hill';
  const cedar=site==='cedar-saddle';
  if (!ice && !((cedar || site==='orchard') && (kind===CANOPY || kind===LEAF))) return false;
  const base=ice?[.49,.61,.76]:[cedar?.72:.79,.67,cedar?.84:.75];
  const gain=ice?[.51,.39,.24]:[cedar?.65:.33,.59,cedar?.27:.42];
  const edge=ice?[.074,.103,.085]:[0,0,0];
  const leaf=!ice && kind===LEAF ? .17 : 0;
  let lo=ice?transmission(p/4):-.059+leaf, hi=ice?lo:.999+leaf;
  for (let c=0;c<3;c++) {
    const b=before[p+c], v=after[p+c];
    const scale=b*gain[c]+255*edge[c];
    if (!scale) { assert.equal(v,0); continue; }
    lo=Math.max(lo,(v-.500001-b*base[c])/scale);
    if (v<255) hi=Math.min(hi,(v+.500001-b*base[c])/scale);
  }
  assert(lo<=hi,site+' has inconsistent channel exposure at '+(p/4));
  return true;
}
const targets=['west-light','cloud-dial','glacier-beacon','sun-hill','mist-summit'];
for(const compact of [false,true]){
  const raw=new WeakMap(),finish=Craft.prototype.finishSteps;
  let stage;
  try {
    Craft.prototype.finishSteps=function*(){
      const g=yield* finish.call(this);
      raw.set(g,g.attributes.pigment.array.slice());
      return g;
    };
    stage=new FrontierLandmarks(()=>0,compact);
  } finally { Craft.prototype.finishSteps=finish; }
  const shader={...T.ShaderLib.lambert,uniforms:{}};
  stage.paint.onBeforeCompile(shader,{});
  assert.equal(stage.paint.customProgramCacheKey(),'market-pigments');
  assert(shader.fragmentShader.includes(CASCADE_REACH));
  assert.match(shader.fragmentShader,/dot\(n,uSun\)\)\*sunReach\(\)/);
  const u=shader.uniforms;
  assert.equal(u.uDusk.value,1);
  assert.equal(u.uSquall.value,0);
  const sky=u.uSkyCol.value.clone().multiply(new T.Color(1.29,1.30,.63));
  const bounce=1-u.uNight.value;
  const luma=(a,p,y)=>{
    const s=.42+.58*(.67+.30*y);
    return (.2126*a[p]*(sky.r*s+.242*bounce)+.7152*a[p+1]*(sky.g*s+.176*bounce)
      +.0722*a[p+2]*(sky.b*s+.104*bounce))/255;
  };
  let receivers=0,lamps=0;
  const sites={},tinted=new Map();
  for(const frame of stage.districts){
    const {id}=RIDGE_SITES.find(site=>site.name===frame.name);
    assert.equal(frame.children.length,id==='sun-hill'?2:1);
    for(const mesh of frame.children){
      assert.equal(mesh.material,stage.paint);
      assert.equal(mesh.receiveShadow,true);
      assert.equal(mesh.castShadow,!compact);
      receivers++;
      const {normal,pigment}=mesh.geometry.attributes;
      const after=pigment.array,before=raw.get(mesh.geometry);
      assert(before&&before.length===after.length);
      let count=0,old=0,now=0;
      for(let i=0;i<pigment.count;i++){
        const p=i*4,kind=before[p+3];
        const red=after[p]-before[p],green=after[p+1]-before[p+1];
        assert.equal(after[p+3],kind);
        if(kind===LAMP)lamps++;
        if(validateTint(id,kind,before,after,p)){
          if(red||green||after[p+2]!==before[p+2])tinted.set(id,(tinted.get(id)??0)+1);
          continue;
        }
        assert.equal(after[p+2],before[p+2]);
        if(!red&&!green)continue;
        assert(targets.includes(id)&&mesh!==stage.rotor);
        assert(kind===WOOD||kind===TILE||kind===STONE);
        assert(red>=0&&red<=4&&green>=0&&green<=3);
        assert(Math.max(before[p],before[p+1],before[p+2])<120);
        const y=normal.getY(i);
        assert(y<0);
        count++;
        old+=luma(before,p,y);
        now+=luma(after,p,y);
      }
      if(count){
        const gain=100*(now/old-1);
        assert(gain>1&&gain<65,id+' underside response');
        sites[id]={count,indirectGainPct:+gain.toFixed(2)};
      }
    }
  }
  assert.deepEqual(Object.keys(sites).sort(),targets.slice().sort());
  for(const id of ['glass-hill','cedar-saddle','orchard'])assert(tinted.get(id)>500,id+' lacks its pigment pass');
  assert.equal(receivers,24);
  assert(lamps>0);
  console.log({compact,receivers,lamps,sites});
  stage.dispose();
}

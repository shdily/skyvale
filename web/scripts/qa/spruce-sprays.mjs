// CPU only. From web/ run node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/spruce-sprays.mjs [previous-web-directory]
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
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
    const file=url.endsWith('?before')?pathToFileURL(resolve(process.argv[2],'src/world/render/painterly/crowns.ts')):new URL(url);
    const code=readFileSync(file,'utf8');
    const source=url.endsWith('.json')?'export default '+code:stripTypeScriptTypes(code,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const source=new URL('world/render/painterly/crowns.ts',src).href;
const current=await import(source);
const before=process.argv[2]?await import(source+'?before'):null;
function shader(factory,name) {
  const shader={...T.ShaderLib[name],uniforms:{}};
  const material=name==='depth'?factory.createCrownDepthMaterial():factory.createCrownMaterial(0xffffff,true);
  if(name==='lambert')assert(material.alphaToCoverage);
  material.onBeforeCompile(shader,{});
  material.dispose();
  return shader;
}
const view=shader(current,'lambert'),shadow=shader(current,'depth');
const shape=f=>f.slice(f.indexOf('vec2 dP = vC;'),f.indexOf('dTone = .37 * dP.y'));
assert.ok(shape(view.fragmentShader).length>1000);
assert.equal(shape(view.fragmentShader),shape(shadow.fragmentShader));
const projection=v=>v.slice(v.indexOf('vec3 transformed = position;'),v.indexOf('gl_Position = projectionMatrix * mvPosition;'));
assert.ok(projection(view.vertexShader).includes('1.-smoothstep(.88,1.07,along)'));
assert.equal(projection(view.vertexShader),projection(shadow.vertexShader));
assert(view.fragmentShader.includes('fwidth(dR)')&&shadow.fragmentShader.includes('if (dR > 1.0) discard;'));

// Execute the actual scalar GLSL expressions at sub-card sample positions.
// Count contour crossings, hard crop-edge contacts and surviving needle tips.
function contours(shader,needle) {
  const body=shape(shader.fragmentShader);
  const start=body.indexOf(needle?'float side = sign(dP.x);':'float x = dP.x;');
  const stop=body.indexOf('dTone =',start);
  assert(start>0&&stop>start);
  const glsl=body.slice(start,stop).replaceAll('float ','const ').replace(/length\(vec2\((.+)\)\)/g,'hypot($1)');
  const mask=Function('smoothstep','fract',`
    const {min,max,sign,floor,abs,hypot,sin}=Math;
    return (dP,dSeed)=>{let dR,crest;${glsl} return dR;};
  `)((a,b,x)=>T.MathUtils.smoothstep(x,a,b),x=>x-Math.floor(x));
  const n=128,rows=16,last=new Uint8Array(n),p={x:0,y:0};
  let crossings=0,cropped=0,area=0,tips=0;
  for(let k=0;k<rows;k++){
    let outside=1;
    for(let j=0;j<n;j++){
      p.y=(j+.5)*2/n-1;
      let prev=0;
      for(let i=0;i<n;i++){
        p.x=(i+.5)*2/n-1;
        const v=mask(p,(k+.5)/rows);
        assert.ok(Number.isFinite(v));
        const hit=+(v<=1);
        area+=hit;
        if(hit&&(!i||!j||i===n-1||j===n-1))cropped++;
        if(i&&hit!==prev)crossings++;
        if(j&&hit!==last[i])crossings++;
        if(i===n*3/4){
          if(hit&&outside)tips++;
          outside=!hit;
        }
        last[i]=prev=hit;
      }
    }
  }
  return {area:area/(n*n*rows),perimeter:2*crossings/(n*rows),cropped,tips:tips/rows};
}
const round=v=>Math.round(v*10000)/10000;
for(const needle of [true,false]){
  const next=contours(view,needle);
  const old=before&&contours(shader(before,'lambert'),needle);
  console.log(needle?'spray':'skirt',{old,next});
  assert.equal(next.cropped,0);
  assert(next.area>=(needle?.34:.45));
  assert(next.perimeter<(needle?24:10.5));
  if(needle)assert(next.tips>=6.5);
  if(old)assert(next.area>=old.area&&next.perimeter<old.perimeter);
}
function profile(g){
  const {position:p,normal:n,brush:b,dabColour:c,dabSize:w}=g.attributes;
  const a=new T.Vector3(),z=new T.Vector3();
  let contrast=0,chroma=0,angle=0,twist=0,pairs=0,steps=0,prior=-1,tips=0,slack=Infinity;
  const light=i=>.2126*c.getX(i)+.7152*c.getY(i)+.0722*c.getZ(i);
  for(let i=0;i<p.count;i+=4){
    const reach=Math.hypot(w.getX(i),w.getY(i))+Math.hypot(.66,.06)*b.getW(i);
    const d=a.fromBufferAttribute(p,i).distanceTo(g.boundingSphere.center);
    slack=Math.min(slack,g.boundingSphere.radius-reach-d);
    assert(Math.abs(a.fromBufferAttribute(n,i).length()-1)<1e-5);
    if(b.getZ(i)===3){
      pairs++;
      assert.equal(b.getZ(i+4),1);
      contrast+=Math.abs(light(i)-light(i+4));
      angle+=a.angleTo(z.fromBufferAttribute(n,i+4));
      chroma+=a.fromBufferAttribute(c,i).angleTo(z.fromBufferAttribute(c,i+4));
    }else{
      if(prior>=0){steps++;twist+=Math.abs(b.getX(i)-b.getX(prior));}
      prior=b.getW(i)>.79999?-1:i;
      if(prior<0)tips++;
    }
  }
  assert.equal(tips,112);
  assert(slack>0);
  g.computeBoundingBox();
  return {triangles:g.index.count/3,pairs,contrast:round(contrast/pairs),chromaAngle:round(chroma/pairs*180/Math.PI),
    extent:g.boundingBox.getSize(a).toArray().map(round),normalAngle:round(angle/pairs*180/Math.PI),
    rollStep:round(twist/steps*180/Math.PI),slack:round(slack)};
}
for(const compact of [false,true]){
  const g=current.spruceCrown(compact,false),next=profile(g);
  const ref=before?.spruceCrown(compact,false),old=ref&&profile(ref);
  console.log(compact?'compact':'full',{old,next});
  assert.equal(next.triangles,compact?1684:3502);
  assert(next.normalAngle<35&&next.contrast<.099&&next.rollStep<13);
  if(ref){
    assert.deepEqual(ref.index.array,g.index.array);
    assert.deepEqual(ref.attributes.dabSize.array,g.attributes.dabSize.array);
    const oldBrush=ref.attributes.brush.array;
    g.attributes.brush.array.forEach((n,i)=>{if(i%4)assert.equal(n,oldBrush[i]);});
    assert(next.contrast<old.contrast&&next.normalAngle<old.normalAngle&&next.rollStep<old.rollStep);
    assert(next.chromaAngle<old.chromaAngle);
    ref.dispose();
  }
  if(compact){
    const distant=current.spruceCrown(false,true);
    for(const id in g.attributes)assert.deepEqual(g.attributes[id].array,distant.attributes[id].array);
    distant.dispose();
  }
  g.dispose();
}

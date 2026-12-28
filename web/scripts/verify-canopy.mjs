// CPU-only regression: node --single-threaded --v8-pool-size=1 scripts/verify-canopy.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const T = require('three');
const src = fileURLToPath(new URL('../src/',import.meta.url));
const cache = new Map();
// In-memory CommonJS compilation keeps aliases local and avoids running a dev
// server, a worker or a WebGL context. Only the unused firefly texture is stubbed.
function load(request,dir=resolve(src,'world/render')) {
  if(!request.startsWith('.') && !request.startsWith('@/')) return require(request);
  const target = request.startsWith('@/') ? resolve(src,request.slice(2)) : resolve(dir,request);
  if(target.endsWith('.json'))return require(target);
  const path=target+'.ts';
  if (cache.has(path)) return cache.get(path);
  const exports={};
  cache.set(path,exports);
  let source=readFileSync(path,'utf8').replaceAll('import.meta.env', '({MODE:"production",DEV:false})').replaceAll('import.meta.url',"'url'");
  if(path.endsWith('groveTiles.ts')) source+='\nexport { plantings };';
  if(path.endsWith('macroTerrain.ts')) source = source.replaceAll('getGlowOrbTexture()', 'new THREE.Texture()');
  const {outputText} = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,
  }});
  const local=id=>load(id,dirname(path));
  new Function('exports','require',outputText)(exports,local);
  return exports;
}
const botanics=load('./BotanicalFoliage');
const crowns=load('./painterly/crowns');
const {buildLunarCherry}=load('./painterly/cherry');
const {createBoulder,createMossStoneMaterial}=load('./painterly/boulder');
const {GroveDraws,plantings}=load('./groveTiles');
const {setPassWindow,resetPassWindow,passClip}=load('./passClip');
const {PineAndCrystalGroves}=load('./macroTerrain');
const {Craft,marketPaint}=load('./marketCraft');
const V=T.Vector3;
const round=n=>Number(n.toFixed(4));
function finite(g) {
  const {position,normal}=g.attributes;
  const p=new V();
  assert.equal(normal.count,position.count);
  for (let i=0;i<position.count;i++) {
    assert.ok(Number.isFinite(p.fromBufferAttribute(position,i).lengthSq()));
    assert.ok(Math.abs(p.fromBufferAttribute(normal,i).length()-1)<1e-5);
  }
  assert.equal(g.index.count%3,0);
  for(const i of g.index.array) assert.ok(i<position.count);
}
function measure(name,{trunk,foliage:g},minimum) {
  finite(trunk);
  finite(g);
  const {position,normal,dabColour,brush,dabSize,dabCorner,dabVariation}=g.attributes;
  assert.ok(trunk.hasAttribute('wood'));
  assert.equal(position.count/4,g.index.count/6);
  assert.ok(position.count/4>=minimum);
  g.computeBoundingBox();
  const low=g.boundingBox.min.y,h=g.boundingBox.max.y-low;
  const vertical=new Set(), bands=[0,0,0].map(()=>new T.Color(0,0,0)), counts=[0,0,0];
  let minGap=Infinity, tilted=0,down=0,underlay=0,needles=0;
  const point=new V(),n=new V(),tangent=new V();
  for(let i=0;i<position.count;i+=4) {
    point.fromBufferAttribute(position,i);
    n.fromBufferAttribute(normal,i);
    const shape=brush.getZ(i);
    if(shape===2) underlay++;
    if(shape===1) needles++;
    if(n.y<0)down++;
    vertical.add(round(n.y));
    const row=Math.min(2,Math.floor(3*(point.y-low)/h));
    bands[row].add(new T.Color(dabColour.getX(i),dabColour.getY(i),dabColour.getZ(i)));
    counts[row]++;
    const r=Math.hypot(dabSize.getX(i),dabSize.getY(i));
    const sway=Math.hypot(.66,.06)*brush.getW(i);
    minGap=Math.min(minGap,g.boundingSphere.radius-point.distanceTo(g.boundingSphere.center)-r-sway);
    const curve=dabVariation.getW(i)>.5 ? .206 : Math.max(.113,dabVariation.getZ(i));
    for(let j=i;j<i+4;j++){
      assert.equal(position.getX(j),point.x);
      assert.equal(position.getY(j),point.y);
      assert.equal(position.getZ(j),point.z);
      tangent.set(dabCorner.getX(j),dabCorner.getY(j),0);
      tangent.addScaledVector(n,-.52*n.dot(tangent)).multiplyScalar(curve).add(n).normalize();
      if(tangent.distanceTo(n)>.001)tilted++;
    }
  }
  const palette=bands.map((c,i)=>c.multiplyScalar(1/counts[i]).getHexString());
  assert.ok(minGap>0 && tilted>position.count*.99 && down>0 && vertical.size>100);
  if(name.startsWith('oak')) {
    assert.ok(underlay>=30 && bands[0].b>bands[0].r && bands[2].r>bands[1].r && bands[1].g>bands[0].g);
  }
  if(name==='pine')assert.ok(needles>=1109);
  console.log(name,{cards:position.count/4,trunkFaces:trunk.index.count/3,down,
    vertical:vertical.size,normalTransfer:tilted,palette,sphereSlack:round(minGap),
    bytes:Object.values(g.attributes).reduce((n,a)=>n+a.array.byteLength,g.index.array.byteLength)});
}

// Analytic central-ray coverage. Match the alpha clip's five leaf strokes
// and seven-lobed underpainting in card space. No image is created.
function alpha(x,y,kind,seed) {
  if(Math.max(Math.abs(x),Math.abs(y))>1)return false;
  if(kind===2) {
    const a=Math.atan2(y,x);
    return Math.hypot(x,y)*(1.08+.048*Math.sin(3*a+40*seed)+.026*Math.sin(7*a+91*seed))<=1;
  }
  function stroke(x,y,w,h,bend) {
    const t=y/h, shoulder=1-t*t;
    return shoulder>=0 && Math.abs(x+bend*shoulder)<=w*shoulder*(1+.17*t)+.008;
  }
  const s=seed-.5;
  x+=s*.12;
  if(stroke(x,y-.42,.255,.52,s*.16))return true;
  let a=x+.33,b=y-.145-s*.14;
  if(stroke(.56*a+.828*b,-.828*a+.56*b,.235,.562,.09))return true;
  a=x-.331;b=y-.207+s*.16;
  if(stroke(.66*a-.751*b,.751*a+.66*b,.222,.563,-.076))return true;
  a=Math.abs(x)-.285;b=y+.325+.105*s;
  return stroke(.716*a+.698*b,-.698*a+.716*b,.229,.552,-.082);
}
function coverage(g,yaw,pitch) {
  const {position,brush,dabSize}=g.attributes;
  const up=new V(-Math.sin(yaw)*Math.sin(pitch),Math.cos(pitch),-Math.cos(yaw)*Math.sin(pitch));
  const right=new V(Math.cos(yaw),0,-Math.sin(yaw));
  const origin=new V(0,6.98,0),p=new V(),bins=new Map();
  for(let i=0;i<position.count;i+=4){
    p.fromBufferAttribute(position,i).sub(origin);
    const x=p.dot(right),y=p.dot(up),w=dabSize.getX(i),h=dabSize.getY(i),r=Math.hypot(w,h);
    const a=brush.getX(i);
    const card={x,y,w,h,cos:Math.cos(a),sin:Math.sin(a),kind:brush.getZ(i),seed:brush.getY(i)};
    for(let u=Math.floor(x-r);u<=Math.floor(x+r);u++)for(let v=Math.floor(y-r);v<=Math.floor(y+r);v++){
      const key=u*32+v;
      if(!bins.has(key))bins.set(key,[]);
      bins.get(key).push(card);
    }
  }
  function covered(x,y){
    const cell=bins.get(Math.floor(x)*32+Math.floor(y)) ?? [];
    for(const card of cell){
      const dx=x-card.x,dy=y-card.y;
      if(alpha((dx*card.cos+dy*card.sin)/card.w,(-dx*card.sin+dy*card.cos)/card.h,card.kind,card.seed))return true;
    }
    return false;
  }
  let hits=0;
  for(let i=0;i<2048;i++){
    const angle=i*2.39996323,r=Math.sqrt((i+.5)/2048);
    const x=3.23*r*Math.cos(angle),y=(1.48+1.48*Math.abs(Math.sin(pitch)))*r*Math.sin(angle);
    if(covered(x,y))hits++;
  }
  let edgeHits=0,isolated=0;
  for(let angle=0;angle<128;angle++){
    const a=angle*Math.PI/64;
    let gap=0;
    for(let k=0;k<=96;k++){
      const r=k/16;
      if(covered(r*Math.cos(a),r*Math.sin(a))){
        edgeHits++;
        if(gap>6)isolated++;
        gap=0;
      } else gap++;
    }
  }
  return {core:round(hits/2048),detached:round(isolated/edgeHits)};
}

for(const compact of [false,true]){
  const oak=botanics.buildBroadleafTreeGeometry(compact);
  const pine=botanics.buildAlpineSpruceGeometry(compact);
  const blossom=buildLunarCherry(compact);
  let result;
  do result=blossom.next();while(!result.done);
  measure(compact?'oak-small':'oak',oak,compact?1472:6466);
  measure(compact?'pine-small':'pine',pine,compact?554:1694);
  measure(compact?'cherry-small':'cherry',result.value,compact?2657:6881);
  const cover=[-.77,-.18,.036,.54,1.12].map((pitch,i)=>coverage(oak.foliage,i*.723,pitch));
  console.log('central ray coverage',cover);
  assert.ok(cover.every(s=>s.core>.92 && s.detached<.015));
  const bush=botanics.buildUnderstoryBushGeometry(compact);
  finite(bush);
  const petals=bush.attributes.blossom.array.reduce((n,k)=>n+k,0);
  assert.ok(petals>=260);
  console.log('bush',{faces:bush.index.count/3,blossoms:petals/26});
}
for(let i=0;i<115;i++)finite(createBoulder(2.4,i*397+67));

// Unequal latitude rings must meet exactly twice along each edge and all
// painted volume faces must point outwards, including both polar fans.
const {foliageForm}=load('./painterly/foliageForms');
for(const compact of [false,true])for(const size of [0,1,2]) {
  const sides=(compact?9:11)+2*size;
  const g=foliageForm(sides,5+size,sides*1.17);
  finite(g);
  const a=new V(),b=new V(),c=new V(),edges=new Map();
  for(let i=0;i<g.index.count;i+=3) {
    const u=g.index.getX(i),v=g.index.getX(i+1),w=g.index.getX(i+2);
    for(const [s,t] of [[u,v],[v,w],[w,u]]) {
      const id=Math.min(s,t)*g.attributes.position.count+Math.max(s,t);
      edges.set(id,1+(edges.get(id)??0));
    }
    a.fromBufferAttribute(g.attributes.position,u);
    b.fromBufferAttribute(g.attributes.position,v).sub(a);
    c.fromBufferAttribute(g.attributes.position,w).sub(a);
    assert.ok(b.cross(c).dot(a)>0);
  }
  assert.ok([...edges.values()].every(n=>n===2));
}

function inject(material,shaderName='lambert') {
  const {vertexShader,fragmentShader}=T.ShaderLib[shaderName];
  const s={vertexShader,fragmentShader,uniforms:{}};
  material.onBeforeCompile(s,{});
  assert.ok(!s.fragmentShader.includes('#include <paint_coverage>'));
  assert.ok(s.vertexShader.includes('uWind'));
  for(const stage of [s.vertexShader,s.fragmentShader]){
    const clean=stage.replace(/\/\/.*$/gm,'');
    assert.equal(clean.split('{').length,clean.split('}').length);
    assert.equal(clean.match(/void main\(\)/g)?.length,1);
  }
  return s;
}
const mainShader=inject(crowns.createCrownMaterial(0xffffff,true));
const depthShader=inject(crowns.createCrownDepthMaterial(),'depth');
for(const marker of ['float leafStroke','float tail = leafStroke','vec3 offset = vCentre','mvPosition.xy += turn*o']){
  for(const program of [mainShader,depthShader])assert.ok((program.vertexShader+program.fragmentShader).includes(marker));
}
assert.ok(mainShader.vertexShader.includes('vCrown +=') && mainShader.fragmentShader.includes('normalize(vCrown)'));
inject(crowns.createBlossomMaterial());
inject(botanics.createBarkMaterial());
inject(botanics.createBotanicalFoliageMaterial({kind:'fern',weatherReactive:true}));
inject(createMossStoneMaterial());
inject(marketPaint());

const {cityPlanting}=load('./royalStreets'),{greenery}=load('./townStreets'),{springQuarter}=load('./townSpring');
const urban = [0,0];
for(let i=0;i<4;i++){
  const base=new Craft(false),near=new Craft(false);
  cityPlanting({body:base,detail:near,compact:false},i%2?1:-1,i<2);
  springQuarter({base,near},i);
  if(i<2)greenery({base,near},i===0);
  for(const craft of [base,near]){
    const g=craft.finish(),{pigment,normal}=g.attributes;
    const n=new V();
    for(let j=0;j<pigment.count;j++){
      const tag=Math.round(pigment.getW(j)*255);
      if(tag===9 || tag===10){
        urban[tag-9]++;
        assert.ok(Math.abs(1-n.fromBufferAttribute(normal,j).length())<.012);
      }
    }
  }
}
assert.ok(urban[0] && urban[1]);
console.log('city canopy and blade vertices',urban);

const scene=new T.Scene(),stand=new PineAndCrystalGroves(false),tiles=[];
scene.add(stand.group);
scene.updateMatrixWorld(true);
stand.group.traverse(o=>{if(o.isInstancedMesh&&plantings.has(o))tiles.push(o);});
assert.ok(tiles.length);
const m=new T.Matrix4(),v=new V(),s=new V();
let slack=Infinity,checked=0;
for(const tile of tiles) {
  const boxes=plantings.get(tile).boxes;
  const variants=stand.coniferCards.includes(tile.geometry)?stand.coniferCards:[tile.geometry];
  for(const g of variants){
    const {position,brush,dabSize}=g.attributes;
    if(!dabSize)continue;
    for(let i=0;i<tile.count;i++){
      const {min,max}=boxes[i];
      tile.getMatrixAt(i,m);
      s.setFromMatrixScale(m);
      for(let j=0;j<position.count;j+=4) {
        v.fromBufferAttribute(position,j).applyMatrix4(m);
        const r=Math.hypot(s.x*dabSize.getX(j),s.y*dabSize.getY(j));
        const lateral=Math.min(v.x-min.x,max.x-v.x,v.z-min.z,max.z-v.z)-.66*brush.getW(j);
        const vertical=Math.min(v.y-min.y,max.y-v.y)-.06*brush.getW(j);
        slack=Math.min(slack,Math.min(lateral,vertical)-r);
        checked++;
      }
    }
  }
}
console.log({tiles:tiles.length,checked,slack:round(slack)});
assert.ok(checked>0 && slack>0);

const main=new GroveDraws(),mirror=new GroveDraws();
for(const pass of [main,mirror]){pass.begin();for(const t of tiles)pass.collect(t);}
function camera(y,aim) {
  const c=new T.PerspectiveCamera(58,16/9,.24,2000);
  c.position.set(-91,y,19);c.lookAt(25,aim,-32);c.updateMatrixWorld(true);
  return c;
}
const eye=camera(24,10),reflection=camera(-25,-10);
const plane=new T.Plane(new V(0,1,0),1).applyMatrix4(reflection.matrixWorldInverse);
const clip=new T.Vector4(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant);
const pr=reflection.projectionMatrix.elements;
const q=new T.Vector4((Math.sign(clip.x)+pr[8])/pr[0],(Math.sign(clip.y)+pr[9])/pr[5],-1,(1+pr[10])/pr[14]);
clip.multiplyScalar(2/clip.dot(q));
pr[2]=clip.x;pr[6]=clip.y;pr[10]=clip.z+1-.0006;pr[14]=clip.w;
function key(t,i) {
  return [t.geometry.id,...t.instanceMatrix.array.subarray(i*16,i*16+16),
    ...(t.instanceColor?.array.subarray(i*3,i*3+3) || [])].join(',');
}
function checkPack(pass,c,label,restore=true) {
  const frustum=new T.Frustum().setFromProjectionMatrix(passClip(new T.Matrix4(),c));
  const expected=[],actual=[];
  let pages=0;
  for(const t of tiles){
    const boxes=plantings.get(t).boxes;
    for(let i=0;i<t.count;i++)if(frustum.intersectsBox(boxes[i]))expected.push(key(t,i));
  }
  pass.pack(scene,c);
  scene.traverseVisible(o=>{
    if(o.name!=='visible-grove')return;
    pages++;
    for(let i=0;i<o.count;i++)actual.push(key(o,i));
  });
  assert.deepEqual(actual.sort(),expected.sort());
  if(restore)pass.restore(scene);
  console.log(label,{pages,count:actual.length});
  return actual.length;
}
const world=new T.OrthographicCamera(-1700,1700,1700,-1700,1,5000);
world.position.set(215,900,0);world.lookAt(215,0,0);world.updateMatrixWorld(true);
checkPack(main,world,'all');
checkPack(main,eye,'main',false);
main.setVisible(false);
const allReflected=checkPack(mirror,reflection,'oblique');
setPassWindow(reflection,new T.Vector4(435,204,980,492),1920,1080);
const cropped=checkPack(mirror,reflection,'cropped');
assert.ok(cropped>0 && cropped<allReflected);
resetPassWindow(reflection);
assert.equal(checkPack(mirror,reflection,'restored'),allReflected);
main.setVisible(true);
for(const tile of tiles) {
  const count=tile.count;
  tile.onBeforeRender(null,scene,eye);assert.equal(tile.count,0);
  tile.onAfterRender(null,scene,eye);assert.equal(tile.count,count);
}
main.restore(scene);
main.dispose();mirror.dispose();
console.log('PASS canopy geometry, analytical coverage, shader injection, weather bounds and packed reflections');

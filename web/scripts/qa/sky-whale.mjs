// CPU only, Node 24+. Run in web/ with node --single-threaded scripts/qa/sky-whale.mjs.
// --manifest path/to/pack-manifest.json also samples both packed skeletons,
// without loading material textures, constructing a renderer or writing files.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes, createRequire } from 'node:module';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options:{web:{type:'string'},manifest:{type:'string'}} });
const web = resolve(values.web ?? fileURLToPath(new URL('../../', import.meta.url)));
const src = pathToFileURL(resolve(web,'src')+'/').href;
const read = url => readFileSync(url,'utf8');
const require = createRequire(resolve(web,'package.json'));
const three = pathToFileURL(resolve(dirname(require.resolve('three')),'three.module.js')).href;
const T = await import(three);
const fixture = globalThis.whaleTest = { wind:0 };
const stubs = {
  'world/nodes/assetRegistry.ts':'export const getHdModel=()=>globalThis.whaleTest.model;',
  'world/nodes/hdActors.ts':'export const acquireHd=(id,parent)=>globalThis.whaleTest.acquire(id,parent);',
  'world/render/painterly/worldUniforms.ts':'export function sampleWorldWind(out){return out.set(globalThis.whaleTest.wind,0,0)}',
  'world/render/painterly/globalAir.ts':'export function patchPainterlyAir(){}',
  'world/render/painterly/paint.ts':'import {ShaderMaterial} from "three"; export function shadowed(){return new ShaderMaterial()}',
  'world/render/painterly/air.ts':'export function painterlyAir(){}',
  'world/render/painterly/meadowPlacement.ts':"export const WIND_FIELD=''",
};
const overlay = ['skyWhale','whalePassage','coarseSkyWhale'].map(name=>'world/render/'+name+'.ts');
registerHooks({
  resolve(id,ctx,next) {
    if (id==='three') return {url:three,shortCircuit:true};
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src)) id=new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src)) return next(id,ctx);
    if (!id.endsWith('.ts') && !id.endsWith('.json')) id+='.ts';
    return {url:id,shortCircuit:true,format:'module',importAttributes:{}};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src)) return next(url,ctx);
    const key=url.slice(src.length);
    const local=new URL('../../src/'+key,import.meta.url);
    const raw=stubs[key]?'':read(overlay.includes(key)&&existsSync(local)?local:new URL(url));
    const source=stubs[key]??(key.endsWith('.json')?'export default '+raw:stripTypeScriptTypes(raw,{mode:'transform'}));
    return {source,format:'module',shortCircuit:true};
  },
});

const { ScenicPlan, ScenicBatch }=await import(src+'world/render/farScenery.ts');
const { whaleFjord }=await import(src+'world/render/polarReach.ts');
const { FAR_SITES }=await import(src+'world/graph/outerRanges.ts');
const { skyWhale }=await import(src+'world/render/skyWhale.ts');
const site=FAR_SITES.find(s=>s.id==='whale-fjord');
const v=()=>new T.Vector3();
const report={tiers:[],heading:1,packed:0,checks:0};
function checkWaves(group) {
  const waves=group.getObjectByName('云鲸 · 鸣波');
  assert(waves?.isMesh && waves.material.transparent && !waves.material.depthWrite);
  const p=waves.geometry.attributes.position;
  const stride=p.count/3;
  const end=stride/2-1;
  const point=(j,i)=>v().fromBufferAttribute(p,j*stride+2*i).lerp(v().fromBufferAttribute(p,j*stride+2*i+1),.5);
  const center=j=>point(j,0).lerp(point(j,end/2),.5);
  return {waves,p,point,center,radius:j=>point(j,0).distanceTo(center(j))};
}

for (const compact of [false,true]) {
  const plan = new ScenicPlan(site,()=>site.y);
  whaleFjord(plan);
  const mat = new T.MeshBasicMaterial();
  const scene = new ScenicBatch(plan,compact,mat);
  const group = scene.group;
  const whale = group.getObjectByName('云鲸');
  const veil = checkWaves(group);
  const wake=group.getObjectByName('云鲸 · 尾雾');
  const mesh=whale.geometry;
  const {position:p,normal:n,pigment:pigment}=mesh.attributes;
  const first=p.array.slice(), norm=n.array.slice();
  const parts=group.children.filter(o=>o.isMesh);
  const triangles=parts.reduce((sum,o)=>sum+o.geometry.index.count/3,0);
  let freed=0;
  for (const o of [...parts,wake]) o.geometry.addEventListener('dispose',()=>freed++);
  assert(parts.length<=5);
  assert(triangles<(compact?26000:32000),'site triangle budget '+triangles);
  assert(!veil.waves.visible && wake.geometry.attributes.life.getX(0)===1);
  const rows=compact?26:35, sides=compact?40:48;
  const fins=(rows+1)*sides, foils=compact?10:16, segments=compact?12:18;
  const fork=fins+(compact?8:13)*10;
  const tip=fork+segments*foils;
  const tail=tip+foils+segments*foils;
  const gut=Math.round(rows*5/13)*sides+sides/2;
  const back=Math.round(rows*5/13)*sides;
  // Winding and smooth normals at the crown, pleats and tip of the first foil.
  assert(n.getY(back)>.85 && n.getY(gut)<-.85);
  const base=fork+Math.round(segments*.35)*foils;
  let thick=0;
  for(let k=0;k<foils;k++)for(let l=0;l<foils;l++)
    thick=Math.max(thick,Math.abs(p.getY(base+k)-p.getY(base+l)));
  assert(thick>.68);
  assert(pigment.array.filter((value,i)=>i%4===3&&value===4).length>360);
  const envelope=[tip,tail,gut].map(i=>({i,min:Infinity,max:-Infinity}));
  let moved=0, firstNote;
  const samples=[];
  for(let frame=1;frame<=152;frame++) {
    const start=performance.now();
    scene.update(.05,site.y);
    samples.push(performance.now()-start);
    assert(p.version===n.version && n.version>0);
    for (const cover of envelope) {
      const y=p.getY(cover.i);
      cover.min=Math.min(y,cover.min);
      cover.max=Math.max(y,cover.max);
    }
    if (frame===17) {
      const lip=v().set(0,.17,16).applyQuaternion(whale.quaternion).add(whale.position);
      firstNote=veil.center(0);
      assert(veil.waves.visible && firstNote.distanceTo(lip)<.05);
      assert(veil.radius(0)>.5 && veil.radius(0)<.65);
    }
    if (frame===54) {
      assert(veil.radius(0)>4.9 && veil.radius(1)>3 && veil.radius(2)>1);
      assert(veil.center(0).distanceTo(firstNote)>3);
      const x=veil.point(0,0).sub(veil.center(0));
      const y=veil.point(0,veil.p.count/24-.25).sub(veil.center(0));
      const eye=veil.center(0).sub(new T.Vector3(0,2,site.zoom)).normalize();
      assert(Math.abs(x.cross(y).normalize().dot(eye))>.3,'wave edge-on from the arrival path');
      for(let j=0;j<3;j++) assert(veil.point(j,0).distanceTo(veil.point(j,veil.p.count/6-1))<1e-4);
      const versions=[p,n,veil.p,wake.geometry.attributes.position].map(attr=>attr.version);
      scene.update(0,site.y);
      assert.deepEqual(versions,[p,n,veil.p,wake.geometry.attributes.position].map(attr=>attr.version));
    }
    if (frame===91) {
      for (let i=0;i<p.count;i++) {
        const length=v().fromBufferAttribute(n,i).length();
        assert(length>.98 && length<1.02,'invalid animated normal');
        assert(mesh.boundingSphere.containsPoint(v().fromBufferAttribute(p,i)));
        if (Math.abs(norm[3*i+1]-n.getY(i))>.045) moved++;
      }
    }
    if(frame===104)assert(veil.radius(0)>10);
    report.checks++;
  }
  assert(!veil.waves.visible && wake.visible);
  assert(moved>p.count*.05 && first.some((x,i)=>x!==p.array[i]));
  const [sweep,fluke,breath]=envelope.map(c=>c.max-c.min);
  assert(sweep>3.5 && fluke>6 && breath>.135);
  scene.dispose();
  mat.dispose();
  assert.equal(freed,parts.length+1);
  assert.equal(group.children.length,0);
  samples.sort((a,b)=>a-b);
  const round=x=>Number(x.toFixed(3));
  report.tiers.push({compact,draws:parts.length+1,triangles,whaleTriangles:mesh.index.count/3,
    thick:round(thick),sweep:round(sweep),fluke:round(fluke),breath:round(breath),
    normalChanges:moved,p95:round(samples[Math.floor(samples.length*.95)])});
}

function rigTest(model, asset) {
  const group = new T.Group();
  group.rotation.y = .74;
  group.position.set(150,28,-82);
  const clean=[];
  let tick, carrier, dropped=false, time=0, progress=0;
  const root = new T.Group();
  const marker = new T.Object3D();
  let mixer;
  if (asset) {
    root.add(asset.scene);
    mixer = new T.AnimationMixer(asset.scene);
    const swim = asset.animations.find(clip=>clip.name==='swim');
    assert(swim);
    mixer.clipAction(swim).play();
  } else {
    root.add(marker);
    marker.position.set(0,3,-6);
  }
  const tail = asset ? asset.scene.getObjectByName('socket_wake') : marker;
  assert(tail);
  fixture.model = model;
  fixture.wind = 0;
  fixture.acquire = (id,parent) => {
    assert.equal(id,model.entityId);
    carrier=parent;
    parent.add(root);
    return {
      root,
      socket:name=>name==='socket_wake' ? tail : root.getObjectByName(name),
      update(dt,clip) {
        assert.equal(clip,'swim');
        assert(dt>=0);
        progress+=dt;
        mixer?.update(dt);
        group.updateMatrixWorld(true);
      },
      release() {dropped=true;root.removeFromParent();},
    };
  };
  skyWhale({group,animate:fn=>{tick=fn;},onDispose:fn=>clean.push(fn),compact:false});
  const veil = checkWaves(group), wake = group.getObjectByName('云鲸 · 尾雾');
  root.visible = false;
  tick(0,2);
  assert(!veil.waves.visible && !wake.visible);
  root.visible = true;
  const last=v(), previous=v(), delta=v(), forward=v();
  const interval = (Math.PI*2/.135)/2880;
  const points=wake.geometry.attributes.position;
  const samples=asset ? 445 : 2880;
  let attached=false;
  for (let i=0; i<=samples; i++) {
    time=i*interval;
    tick(time,2);
    const p=carrier.position;
    assert(Math.abs(p.x+7)<=10.001 && Math.abs(p.z+50)<=6.001);
    forward.set(0,0,1).applyQuaternion(carrier.quaternion);
    if (i) {
      report.heading=Math.min(report.heading,delta.subVectors(p,last).normalize().dot(forward));
      assert(previous.dot(forward)>.999);
    }
    previous.copy(forward);
    last.copy(p);
    if (i===3) {
      const origin=group.worldToLocal(tail.getWorldPosition(v()));
      const particle=v().fromBufferAttribute(points,0);
      const travel=forward.clone().setY(0).normalize();
      assert(Math.abs(particle.clone().sub(origin).dot(travel)+2.3*interval)<.00001);
      fixture.wind=1.2;
      tick(time,2);
      assert(wake.visible && particle.equals(delta.fromBufferAttribute(points,0)));
      tick(time+.5*interval,2);
      const drift=delta.fromBufferAttribute(points,0).sub(particle).multiplyScalar(2/interval);
      drift.setY(0).addScaledVector(travel,2.3).applyQuaternion(group.quaternion);
      assert(drift.distanceTo(new T.Vector3(1.2,0,0))<.001);
    }
    if (veil.waves.visible && !attached) {
      attached=true;
      assert(veil.radius(0)>.5 && veil.radius(0)<.61);
      if (asset) {
        const mouth=group.localToWorld(veil.center(0));
        const q=v();
        let nearest=Infinity;
        root.traverseVisible(part=>{
          if (!part.isSkinnedMesh) return;
          const pos=part.geometry.attributes.position;
          for(let i=0;i<pos.count;i++) {
            part.getVertexPosition(i,q).applyMatrix4(part.matrixWorld);
            nearest=Math.min(nearest,q.distanceTo(mouth));
          }
        });
        assert(nearest<.043,'note detached from lip');
      }
    }
    report.checks++;
  }
  assert(Math.abs(progress-time)<1e-6 && attached && report.heading>.999);
  for(const fn of clean)fn();
  assert(!wake.parent && !veil.waves.parent && dropped);
  mixer?.stopAllAction();
  if(asset)report.packed++;
}

rigTest({entityId:'sky-whale',heightM:11.58});
if (values.manifest) {
  const model = JSON.parse(read(resolve(values.manifest))).models.find(item=>item.entityId==='sky-whale');
  assert(model);
  const { GLTFLoader }=await import(pathToFileURL(require.resolve('three/examples/jsm/loaders/GLTFLoader.js')));
  const { MeshoptDecoder }=await import(pathToFileURL(require.resolve('three/examples/jsm/libs/meshopt_decoder.module.js')));
  const decoder=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  decoder.register(parser=>({name:'geometry-only',beforeRoot() {
    for(const mesh of parser.json.meshes)for(const p of mesh.primitives)delete p.material;
  }}));
  const base=dirname(resolve(values.manifest));
  for(const level of ['lod0','lod1']) {
    const file = resolve(base,model[level].url);
    const link=relative(base,file);
    assert(!isAbsolute(link)&&!link.startsWith('..'));
    const bytes=readFileSync(file);
    const asset=await decoder.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
    rigTest(model,asset);
  }
}
console.log('PASS sky-whale',JSON.stringify(report));

// Numeric WebGL test. From web/ run node scripts/qa/hd-cornea.mjs PACK REPORT [--require-eyes].
// Use the real packed meshes, including KTX2, meshopt, the original skeleton,
// a moving clip and the field shader. No preview, texture or frame is exported.
import assert from 'node:assert/strict';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const [, , folder, out, strict] = process.argv;
assert(folder && out);
const root = realpathSync(folder);
function payload(path) {
  const file = realpathSync(resolve(root, path));
  const rel = relative(root, file);
  assert(!isAbsolute(rel) && !rel.startsWith('..'));
  return readFileSync(file);
}
const { models } = JSON.parse(payload('pack-manifest.json'));
const files = [];
for (const model of models) {
  const levels = [model.lod0,model.lod1].filter(level => {
    const bytes = payload(level.url);
    const doc = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    return doc.meshes.some(m => m.primitives.some(p => p.attributes._SV_EYE !== undefined));
  });
  if (!levels.length) continue;
  assert.equal(levels.length,2,'Unpaired cornea');
  files.push(...levels.map(l => l.url));
}
if (strict === '--require-eyes') assert(files.length, 'No projected irises in this pack');
const { outputFiles } = await build({
  stdin:{contents:`
    export * as T from 'three';
    export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
    export { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
    export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
    export { hdPainterlyBridge } from './src/world/nodes/hdPainterlyBridge';
    export { HdGaze } from './src/world/nodes/hdEyes';
  `,resolveDir:process.cwd()},
  alias:{'@':resolve('src')},format:'iife',globalName:'eyeCheck',bundle:true,write:false,
});
const browser = await chromium.launch({channel:'chrome'});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message.slice(0,400)));
  page.on('console',e=>{if(e.type()==='error') errors.push(e.text().slice(0,600));});
  // Intercept only enumerated pack files and the installed local transcoder.
  // No file server or access to the private directory is needed.
  await page.route('**/*',route => {
    const {origin, pathname} = new URL(route.request().url());
    if(origin!=='http://127.0.0.1') return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<html></html>'});
    const match = /^\/tier\/(\d+)$/.exec(pathname);
    if(match && files[+match[1]])return route.fulfill({body:payload(files[+match[1]]),contentType:'model/gltf-binary'});
    if(/^\/basis_transcoder\.(js|wasm)$/.test(pathname))return route.fulfill({
      body:readFileSync('node_modules/three/examples/jsm/libs/basis'+pathname),
      contentType:pathname.endsWith('wasm')?'application/wasm':'text/javascript',
    });
    return route.abort();
  });
  await page.goto('http://127.0.0.1/');
  await page.addScriptTag({content:outputFiles[0].text});
  const result = await page.evaluate(async levels => {
    const {T,GLTFLoader,KTX2Loader,MeshoptDecoder,hdPainterlyBridge,HdGaze} = eyeCheck;
    const require = (ok,msg) => {if(!ok)throw Error(msg);};
    const renderer = new T.WebGLRenderer({alpha:false,antialias:false});
    const basis = new KTX2Loader().setTranscoderPath('/').setWorkerLimit(1).detectSupport(renderer);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(basis);
    const gl = renderer.getContext(), n=128;
    const target = new T.WebGLRenderTarget(n,n,{depthBuffer:true});
    const camera = new T.OrthographicCamera(-1,1,1,-1,.001,100);
    const src = new T.Scene();
    const frames = [];
    let blinks=0;
    for (const hz of [24,30,60,120]) {
      const g=new HdGaze(1), q=g.state;
      let count=0,shut=false;
      for (let i=0; i<hz*9; i++) {
        g.advance(1/hz,'idle',.4,false);
        require(Math.abs(q.x)<.131 && Math.abs(q.y)<.056 && q.z>=0 && q.z<=1,'Gaze range');
        if(!shut && q.z>.92)count++;
        shut = q.z>.92;
      }
      require(count===2,'Blink cadence '+count+' at '+hz);
      blinks+=count;
      g.advance(.016,'hit',.18,false);
      require(q.z===1,'Reaction to hit');
      g.advance(.016,'hit',.18,true);
      require(!q.x && !q.y && !q.z && q.w===1,'Reduced motion');
    }
    for(let level=0; level<levels; level++) {
      const {scene,animations}=await loader.loadAsync('/tier/'+level);
      src.add(scene);
      const mesh=scene.getObjectByProperty('isSkinnedMesh',true);
      const geo=mesh.geometry, field=geo.attributes._sv_eye;
      require(field?.normalized && field.count===geo.attributes.position.count,'Eye chart decode');
      const gaze=new HdGaze(0);
      const base=mesh.material;
      mesh.material=hdPainterlyBridge(base,new T.Vector2(0,1),new T.Vector3(),gaze.state);
      mesh.frustumCulled=false;
      const mixer=new T.AnimationMixer(scene);
      const move=animations.find(c=>['run','swim','fly'].includes(c.name)) ?? animations[0];
      const action=mixer.clipAction(move);
      const uv=i=>new T.Vector2(field.getX(i),field.getY(i)).multiplyScalar(8);
      // Find the barycentric optical centre on each real shell, rejecting its
      // back side. Follow the three original skin weights through motion.
      const centers=[];
      for(const s of [-1,1]) {
        let center;
        for (let i=0;i<geo.index.count;i+=3) {
          const tri=[0,1,2].map(k=>geo.index.getX(i+k));
          if(field.getW(tri[0])!==s) continue;
          require(tri.every(v=>field.getW(v)===s),'Chart crosses a lid or fur');
          const [a,b,c]=tri.map(uv), u=b.clone().sub(a), v=c.clone().sub(a);
          const d=u.cross(v);
          if(Math.abs(d)<1e-8)continue;
          const x=v.cross(a)/d, y=a.cross(u)/d;
          if(Math.min(x,y,1-x-y)<-1e-5)continue;
          const weight=[1-x-y,x,y];
          if(tri.reduce((z,id,k)=>z+field.getZ(id)*weight[k],0)<.24)continue;
          center={tri,weight,d};
        }
        require(center,'Missing optical centre');
        centers.push(center);
      }
      for(const motion of [false,true]) {
        if(motion) {action.play();mixer.update(move.duration*.37);}
        src.updateMatrixWorld(true);
        mesh.skeleton.update();
        const joint=mesh.skeleton.getBoneByName('head');
        const rotation=joint.getWorldQuaternion(new T.Quaternion());
        const bind=mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(joint)];
        rotation.multiply(new T.Quaternion().setFromRotationMatrix(bind));
        for(const [index,{tri,weight,d}] of centers.entries()){
          const point=new T.Vector3();
          const vertices=tri.map((id,k)=>{
            const a=mesh.getVertexPosition(id,new T.Vector3()).applyMatrix4(mesh.matrixWorld);
            point.addScaledVector(a,weight[k]);
            return a;
          });
          const [a,b,c]=vertices;
          const width=Math.sqrt(b.clone().sub(a).cross(c.clone().sub(a)).length()/Math.abs(d));
          require(width>0 && Number.isFinite(width),'Optical scale');
          for(const angle of [0,35,56]) {
            const dir=new T.Vector3(0,0,1).applyAxisAngle(new T.Vector3(0,1),(index?1:-1)*angle*Math.PI/180).applyQuaternion(rotation);
            camera.position.copy(point).addScaledVector(dir,Math.max(5,width*80));
            camera.up.set(0,1,0).applyQuaternion(rotation);
            camera.zoom=1/(width*2.45);
            camera.lookAt(point);
            camera.updateProjectionMatrix();
            renderer.setRenderTarget(target);
            let calls;
            function draw(enable,blink,x=0) {
              gaze.state.set(x,0,blink,enable);
              renderer.render(src,camera);
              const pixels=new Uint8Array(n*n*4);
              renderer.readRenderTargetPixels(target,0,0,n,n,pixels);
              require(gl.getError()===gl.NO_ERROR,'WebGL error');
              calls ??=renderer.info.render.calls;
              require(calls===1 && renderer.info.render.calls===calls,'Draw count');
              return pixels;
            }
            const original=draw(0,0), open=draw(1,0), closed=draw(1,1), left=draw(1,0,-.128), right=draw(1,0,.128);
            let before=0,after=0,core=0,changed=0,highlights=0,blink=0,travel=0;
            for(let k=0;k<n*n;k++){
              const x=k%n-n/2+.5,y=Math.floor(k/n)-n/2+.5;
              const lum=v=>(v[4*k]*.21+v[4*k+1]*.72+v[4*k+2]*.07);
              if(x*x+y*y<16){before+=lum(original);after+=lum(open);core++;}
              if(Math.abs(lum(original)-lum(open))>6)changed++;
              if(lum(open)>181 && lum(open)>lum(original)+35)highlights++;
              if(Math.abs(lum(closed)-lum(open))>13)blink++;
              if(Math.abs(lum(left)-lum(right))>8)travel++;
            }
            frames.push({level,motion,index,angle,before:+(before/core).toFixed(2),after:+(after/core).toFixed(2),
              changed,highlights,blink,travel,calls});
          }
        }
      }
      src.remove(scene);
      mesh.material.dispose();
      base.dispose();
      geo.dispose();
      mesh.skeleton.dispose();
    }
    renderer.setRenderTarget(null);
    target.dispose();
    basis.dispose();
    renderer.dispose();
    return {blinks,frames};
  },files.length);
  const failures=result.frames.filter(f=>f.after>=f.before*.54 || f.changed<240 || f.blink<120 || f.travel<55 || f.highlights<4);
  const report={levels:files.length,...result,errors,failures};
  writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log({levels:files.length,frames:result.frames.length,blinks:result.blinks,failures:failures.length,errors:errors.length});
  assert.deepEqual(errors,[]);
  assert.equal(failures.length,0,JSON.stringify(failures.slice(0,2)));
} finally {
  await browser.close();
}

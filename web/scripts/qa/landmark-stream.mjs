// Measure construction independently of upload/driver compile. Compare the
// entire triangle stream, including joinery coordinates and painted attributes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';

const [out,previous,cycles='3']=process.argv.slice(2);
assert(out,'landmark-stream.mjs OUT_DIR [BASELINE_DIR|--record] [REPEATS]');
const record=previous==='--record';
const reference=previous&&!record?JSON.parse(await readFile(join(previous,'streams.json'),'utf8')):null;
await mkdir(out,{recursive:true});
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const report={cases:[],errors:[]};
try {
  const {GrandWorldLandmarks,GeometryBatcher}=await vite.ssrLoadModule('/src/world/render/GrandWorldLandmarks.ts');
  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
  })};
  let stats;
  const add=GeometryBatcher.prototype.add;
  GeometryBatcher.prototype.add=function(slot,g,...args){
    if(!stats)return add.call(this,slot,g,...args);
    const s=stats[slot]??={calls:0,vertices:0,drawn:0,ms:0};
    s.calls++;
    s.vertices+=g.attributes.position.count;
    s.drawn+=g.index?.count??g.attributes.position.count;
    const start=performance.now();
    add.call(this,slot,g,...args);
    s.ms+=performance.now()-start;
  };
  for(const compact of [false,true]){
    const runs=[],streams=[];
    const result={compact,runs,streams,vertices:0,triangles:0,bytes:0};
    report.cases.push(result);
    for(let pass=0;pass<Number(cycles);pass++){
      stats=pass===0?{}:null;
      const start=performance.now();
      const stage=new GrandWorldLandmarks(false,compact);
      runs.push(+(performance.now()-start).toFixed(1));
      if(pass===0){
        result.stats=stats;
        const meshes=[];
        stage.group.traverse(o=>{if(o.isMesh&&o.name.startsWith('landmark-'))meshes.push(o)});
        assert(meshes.length);
        for(const [i,mesh] of meshes.entries()){
          const g=mesh.geometry,n=g.index?.count??g.attributes.position.count;
          const sizes=Object.keys(g.attributes).sort();
          const values={},row={name:mesh.name,count:n,sizes,values,casts:mesh.castShadow,receives:mesh.receiveShadow};
          streams.push(row);
          const prior=reference?.cases.find(c=>c.compact===compact).streams[i];
          if(prior)for(const key of ['name','sizes','count','casts','receives'])assert.deepEqual(row[key],prior[key]);
          result.triangles+=n/3;
          result.vertices+=g.attributes.position.count;
          result.bytes+=g.index?.array.byteLength??0;
          for(const name of sizes){
            const a=g.attributes[name],w=a.itemSize;
            assert(Number.isInteger(a.count)&&a.count===g.attributes.position.count,mesh.name+' / '+name);
            assert(!a.array.some(v=>!Number.isFinite(v)),mesh.name+' nonfinite '+name);
            result.bytes+=a.array.byteLength;
            const dst=new Float32Array(n*w);
            for(let j=0;j<n;j++){
              const k=g.index?g.index.array[j]:j;
              for(let l=0;l<w;l++)dst[j*w+l]=a.array[k*w+l];
            }
            const bytes=Buffer.from(dst.buffer);
            const key=Number(compact)+'-'+i+'-'+name+'.f32';
            const digest=createHash('sha256').update(bytes).digest('hex');
            values[name]={w,digest};
            if(record)await writeFile(join(out,key),bytes,{flag:'wx'});
            if(prior&&digest!==prior.values[name].digest){
              const old=await readFile(join(previous,key));
              const array=new Float32Array(old.buffer,old.byteOffset,old.length/4);
              assert.equal(array.length,dst.length);
              let delta=0,nonfinite=0,diff=0;
              for(let k=0;k<array.length;k++){
                if(dst[k]!==array[k])diff++;
                if(!Number.isFinite(dst[k]))nonfinite++;
                else delta=Math.max(delta,Math.abs(array[k]-dst[k]));
              }
              Object.assign(values[name],{diff,delta,nonfinite});
              if(nonfinite||delta>(name==='position'?6.2e-5:1.1e-6)){
                report.errors.push({key,slot:row.name,delta,diff,nonfinite});
              }
            }
          }
        }
        if(reference){
          const original=reference.cases.find(c=>c.compact===compact);
          assert.equal(streams.length,original.streams.length);
          assert.equal(result.triangles,original.triangles);
        }
      }
      stage.dispose();
    }
    console.log(compact,runs,'vertices',result.vertices,'triangles',result.triangles,'bytes',result.bytes);
  }
  console.log('errors',report.errors.length,report.errors.slice(0,2));
  assert.equal(report.errors.length,0);
  report.checked=!!reference;
}finally{
  await writeFile(join(out,'streams.json'),JSON.stringify(report,null,2));
  await vite.close();
}

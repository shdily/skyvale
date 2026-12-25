// Profile the production canvas up to its first full HDR submission. No camera commands.
import { chromium } from 'playwright';
import { writeFile,mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [base,out,runs='2']=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
await mkdir(out,{recursive:true});
for(let run=1;run<=+runs;run++){
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[];
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080}});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
    const inspect=process.argv.includes('--inspect');
    const hold=Number(process.argv.find(s=>s.startsWith('--atlas-hold='))?.split('=')[1] ?? 0);
    await page.addInitScript(({inspect,hold})=>{
      const now=()=>Math.round(performance.now()*10)/10;
      const data=window.coldWorld={programs:[],blocking:[],batches:[],draws:[],start:null,frames:[]};
      if(inspect){
        data.contexts=[];
        data.atlases=[];
        const context=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(kind,...args){
          if(kind!=='webgl2')return context.call(this,kind,...args);
          const begin=now(), result=context.call(this,kind,...args);
          data.contexts.push([begin,now(),this.width,this.height]);
          return result;
        };
        const buffer=Response.prototype.arrayBuffer;
        Response.prototype.arrayBuffer=async function(){
          const begin=now(), bytes=await buffer.call(this);
          if(this.url.includes('continent-height')){
            const body=now();
            // Simulate a late body without replacing its bytes. A negative
            // hold keeps the promise pending to exercise procedural fallback.
            data.atlasBody={begin,body,hold};
            if(hold<0)await new Promise(()=>{});
            if(hold>0)await new Promise(resolve=>setTimeout(resolve,hold));
            data.atlases.push([begin,now(),bytes.byteLength]);
          }
          return bytes;
        };
      }
      requestAnimationFrame(function tick(){
        if(data.start)return;
        data.frames.push(now());
        requestAnimationFrame(tick);
      });
      const gl=WebGL2RenderingContext.prototype;
      const index=new WeakMap(),source=new WeakMap();
      const mark=(name,original=gl[name])=>{
        gl[name]=function(...args) {
          if(data.start && (!inspect || data.draws.length>150))return original.apply(this,args);
          const t=performance.now(),p=args[0];
          const result=original.apply(this,args);
          const ms=performance.now()-t;
          if(name==='createProgram'){
            const row={n:data.programs.length,sources:[]};
            index.set(result,row);data.programs.push(row);
          }
          if(name==='shaderSource'){
            const s=args[1],label=s.match(/#define SHADER_NAME (.*)/)?.[1];
            source.set(p,{label,len:s.length});
          }
          const row=index.get(p);
          if(row){
            if(name==='attachShader')row.sources.push(source.get(args[1]));
            if(name==='linkProgram')row.link=now();
            if(name==='getProgramParameter'&&args[1]===0x91b1){
              row.polls=(row.polls||0)+1;
              if(result)row.ready??=now();
            }
            if(name==='getProgramInfoLog'){row.log=now();row.cost=+ms.toFixed(2)}
            if(name==='useProgram')row.use??=now();
          }
          if(ms>=3)data.blocking.push([name,+t.toFixed(1),+ms.toFixed(1),row?.n ?? source.get(p)?.len]);
          return result;
        };
      };
      for(const k of ['createProgram','shaderSource','attachShader','linkProgram','getProgramParameter',
        'getProgramInfoLog','getShaderInfoLog','getUniformLocation','getActiveUniform','useProgram',
        'getParameter','getExtension','getInternalformatParameter','texImage2D','bufferData'])mark(k);
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render,compile=r.compile;
        let hdr;
        r.compile=function(...args){
          const start=now(),first=data.programs.length;
          const v=compile.apply(this,args);
          data.batches.push({start,end:now(),first,total:data.programs.length});
          if(inspect) for(const mat of v){
            const program=r.properties.get(mat).currentProgram;
            const row=program && index.get(program.program);
            if(!row || row.material)continue;
            const key=mat.customProgramCacheKey();
            row.material=[mat.type,mat.name,key.length<120?key:''];
          }
          return v;
        };
        r.render=function(scene,camera){
          if(data.start && (!inspect || data.draws.length>150))return render.apply(this,arguments);
          const rt=this.getRenderTarget(),canvas=this.domElement;
          const t=now();
          const v=render.apply(this,arguments);
          data.draws.push([t,now(),this.info.render.calls,this.info.render.triangles]);
          if(rt&&camera.isPerspectiveCamera&&rt.depthTexture&&rt.texture.type===1016&&rt.width===canvas.width&&rt.height===canvas.height)hdr=rt;
          else if(!rt&&hdr&&hdr.texture===scene.children[0]?.material?.uniforms?.tDrawn?.value&&canvas.matches('.world__canvas canvas'))data.start??=now();
          return v;
        };
      });
    },{inspect,hold});
    await page.goto(base+'#/world',{waitUntil:'commit'});
    await page.waitForFunction(()=>window.coldWorld?.start,null,{timeout:70000});
    if(inspect){
      await page.waitForTimeout(160);
      await page.mouse.move(970,530);
      await page.mouse.down();
      await page.mouse.move(310,526,{steps:28});
      await page.mouse.up();
      await page.waitForTimeout(350);
    }
    const r=await page.evaluate(()=>window.coldWorld);
    assert.deepEqual(errors,[]);
    await writeFile(join(out,'trace-'+run+'.json'),JSON.stringify(r,null,2));
    console.log(r.start,r.programs.length,r.programs.filter(p=>p.use).length,r.blocking.sort((a,b)=>b[2]-a[2]).slice(0,5));
  }finally{await browser.close()}
}

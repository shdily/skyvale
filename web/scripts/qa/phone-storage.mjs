// Tracks requested storage, not driver resident memory. Local tests only.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [origin,out,profile='touch']=process.argv.slice(2);
const url=new URL(origin);assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');url.hash='/world';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const mobile=profile!=='desktop';
const viewport=mobile?{width:932,height:430}:{width:1920,height:1080};
const issues=[],steps=[];
try{
  const page=await browser.newPage({viewport,screen:viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?3:1});
  page.on('pageerror',e=>issues.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))issues.push(m.text().slice(0,350))});
  await page.addInitScript(()=>{
    const stores=new Map(), bindings=new Map(), blocks=new Map();
    const proto=WebGL2RenderingContext.prototype;
    const wrap=(k,func)=>{const f=proto[k];proto[k]=function(...args){func.call(this,...args);return f.apply(this,args)}};
    let peak=0,allocated=0,adds=0,firstTurn=0;
    const sent=new WeakMap();
    const pulses=[];
    let pulse={bytes:0,buffers:0,issued:0,objects:0,faces:0};
    window.markTurn=()=>{firstTurn=adds;pulses.length=0};
    const record=(key,label,amount)=>{
      allocated-=stores.get(key)?.amount||0;
      if(!amount){stores.delete(key);return}
      stores.set(key,{label,amount});allocated+=amount;adds++;
      peak=Math.max(peak,allocated);
    };
    for(const type of ['Renderbuffer','Texture','Buffer']){
      wrap('bind'+type,(target,value)=>bindings.set(target,value));
      wrap('delete'+type,value=>record(value,'',0));
    }
    const bytes=(format)=>({34842:8,34836:16,33327:4,33328:8,33325:2,33326:4,33189:2,33190:4,32856:4,33321:1,33323:2})[format]??4;
    wrap('bufferData',(target,data)=>{
      const size=data?.byteLength??data;
      pulse.bytes+=size; pulse.buffers++;
      record(bindings.get(target),'buffer',size);
      if(data?.buffer)sent.set(data.buffer,adds);
    });
    function rb(t,n,f,w,h){record(bindings.get(t),'rb '+[w,h,f,n].join('/'),bytes(f)*w*h*Math.max(1,n))}
    wrap('renderbufferStorageMultisample',rb);
    wrap('renderbufferStorage',(t,f,w,h)=>rb(t,1,f,w,h));
    wrap('texStorage2D',(t,n,f,w,h)=>record(bindings.get(t),'tex '+[w,h,f,n].join('/'),bytes(f)*w*h*(n>1?4/3:1)));
    wrap('texImage2D',(t,i,f,w,h)=>{if(!i&&Number.isFinite(w))record(bindings.get(t),'tex2D '+[w,h,f].join('/'),w*h*bytes(f))});
    window.__THREE_DEVTOOLS__=new EventTarget();
    let root,renderer;
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const render=r.render;
      r.render=function(scene,camera){
        if(!r.domElement.matches('.world__canvas canvas'))return render.apply(this,arguments);
        const t=r.getRenderTarget();
        if(t?.depthTexture&&t.texture.type===1016&&camera.isPerspectiveCamera&&t.width===r.domElement.width){
          if(t.height!==r.domElement.height)throw Error('World HDR height mismatch');
          root=scene;renderer=r;
        }
        const v=render.apply(this,arguments);
        if(!t&&scene.children[0]?.material?.uniforms?.tDrawn){
          pulse.issued=Math.round(performance.now());
          pulses.push(pulse);
          pulse={bytes:0,buffers:0,issued:0,objects:0,faces:0};
        }else if(scene===root&&t?.depthTexture){
          pulse.faces=r.info.render.triangles;
          pulse.objects=r.info.render.calls;
        }
        return v;
      };
    });
    const previousArrays = new WeakSet();
    let sampled=false;
    window.bytesAt=()=>{
      const entries={},geometry=[],seen=new Set(),arrays=new Set(),uploaded={};
      let cpu=0;
      const increased={};
      for(const {amount,label} of stores.values())entries[label]=(entries[label]||0)+amount;
      root.traverse(o=>{
        const g=o.geometry;if(!g||seen.has(g))return;seen.add(g);
        const names=[];
        for(let p=o;p;p=p.parent)if(p.name)names.push(p.name);
        const row={key:names.slice(0,3).join('/'),size:0,visible:o.visible,attributes:{}};
        for(const [k,v] of Object.entries({...g.attributes,index:g.index})){
          const a=v?.array?.buffer;
          if(!a||arrays.has(a))continue;
          arrays.add(a);
          if (sampled&&!previousArrays.has(a)) {
            const key=names.at(-1)+'-'+k;
            const increase=increased[key]??=[0,0];
            increase[0]++; increase[1]+=a.byteLength;
          }
          previousArrays.add(a);
          if(sent.get(a)>firstTurn){
            const category=names.at(-1)||'(static)';
            const group=uploaded[category]??=[0,0];
            group[0]++;
            group[1]+=a.byteLength;
          }
          row.size+=a.byteLength;cpu+=a.byteLength;
          row.attributes[k]=a.byteLength;
        }
        geometry.push(row);
      });
      sampled=true;
      return {peak,allocated,adds,entries,cpu,increased,uploaded,pulses:pulses.slice(-512),geometry:geometry.sort((a,b)=>b.size-a.size).slice(0,30),
        js:performance.memory?.usedJSHeapSize,programs:renderer.info.programs.length,blocks:stores.size,
        time:performance.now(),shadow:renderer.shadowMap.type};
    };
  });
  await page.goto(url.href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:110000});
  const sample=async(name)=>{
    const s=await page.evaluate(()=>window.bytesAt());
    steps.push({name,...s});
    console.log(name,...[s.allocated,s.peak,s.cpu,s.js].map(v=>Math.round(v/1048576)),s.programs,s.blocks);
  };
  await sample('spawn');await page.waitForTimeout(1600);await sample('rest');
  const cdp=await page.context().newCDPSession(page);
  if(mobile){
    await page.evaluate(()=>window.markTurn());
    const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y:174,id:1}]});
    for(let i=0;i<3;i++){
      await touch('touchStart',708);
      for(let j=1;j<=40;j++)await touch('touchMove',708-j*11);
      await touch('touchEnd');
    }
    await sample('orbit');
  }
  await page.evaluate(()=>window.__worldPlacePlayer(-62,-65,0,.14,8));
  await page.waitForTimeout(4500);await sample('door');
  await page.keyboard.down('w');await page.waitForTimeout(1850);await page.keyboard.up('w');
  await sample('walk');
  assert(!issues.length);
}finally{
  await writeFile(join(out,'storage.json'),JSON.stringify({steps,issues},null,2));
  await browser.close();
}

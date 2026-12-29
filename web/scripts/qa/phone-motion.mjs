// Repeated active-camera path through the real world. WebKit here runs on
// the test machine. It does not emulate the SoC or memory limits of a phone.
import { chromium,webkit } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
const [host,out,engine='webkit',rounds='1']=process.argv.slice(2);
const url=new URL(host);
assert(['chrome','webkit'].includes(engine));
assert(Number.isInteger(+rounds)&&+rounds>0);
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');url.hash='/world';
const b=await (engine==='webkit'?webkit.launch({executablePath:process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH}):chromium.launch({channel:'chrome'}));
const viewport={width:932,height:430};
const page=await b.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:3});
const res={viewport,engine,starts:0,errors:[],runs:[]};
page.on('request',r=>{if(r.resourceType()==='document')res.starts++});
page.on('pageerror',e=>res.errors.push(e.message.slice(0,440)));
page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|Shader Error|context lost/i.test(m.text()))res.errors.push(m.text().slice(0,450))});
await mkdir(out,{recursive:true});
try{
  await page.addInitScript(()=>{
    const p=window.measure={name:'',frames:[]};
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const render=r.render;
      let start,yaw,calls,tri,target;
      r.render=function(scene,camera){
        if(!r.domElement.matches('.world__canvas canvas'))return render.apply(this,arguments);
        const t=r.getRenderTarget();
        const hdr=t?.depthTexture&&t.texture.type===1016&&camera.isPerspectiveCamera
          &&t.width===r.domElement.width&&t.height===r.domElement.height;
        if(hdr){
          target=t;
          start=performance.now();const e=camera.matrixWorld.elements;yaw=Math.atan2(e[8],e[10]);
        }
        const result=render.apply(this,arguments);
        if(hdr){calls=r.info.render.calls;tri=r.info.render.triangles}
        const drawn=scene.children[0]?.material?.uniforms?.tDrawn;
        if(!t&&drawn){
          if(p.name){
            if(!target||target.texture!==drawn.value)throw new Error('World frame missing its full-size HDR pass');
            const now=performance.now();
            p.frames.push([p.name,now,now-start,yaw,calls,tri]);
          }
          target=undefined;
        }
        return result;
      };
    });
  });
  await page.goto(url.href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&
    document.querySelector('.world[data-playtest="true"][data-game-mode="adventure"]')&&!document.querySelector('.world__loading'),null,{timeout:105000});
  await page.waitForTimeout(900);
  const mark=name=>page.evaluate(name=>{window.measure.name=name},name);
  async function run(name,move){
    await mark(name);await move();await mark('');
    const rows=await page.evaluate(()=>window.measure.frames.splice(0));
    await writeFile(join(out,name+'.json'),JSON.stringify(rows));
    const stats=v=>{v.sort((a,b)=>a-b);return [.5,.95,1].map(q=>+v[Math.ceil(v.length*q)-1].toFixed(2))};
    assert(rows.length>5);
    const gaps=rows.slice(1).map((v,i)=>v[1]-rows[i][1]);
    const delta=rows.reduce((sum,row,i)=>i?sum+Math.abs(Math.atan2(Math.sin(row[3]-rows[i-1][3]),Math.cos(row[3]-rows[i-1][3]))):0,0);
    const log={name,frames:rows.length,fps:+(gaps.length*1000/(rows.at(-1)[1]-rows[0][1])).toFixed(2),
      ms:stats(gaps),submit:stats(rows.map(x=>x[2])),calls:stats(rows.map(x=>x[4])),tri:stats(rows.map(x=>x[5])),delta};
    res.runs.push(log);
    console.log(name,log.fps,log.ms,log.submit,log.calls[0],log.tri[0],delta.toFixed(2));
    if(name.startsWith('pan'))assert(delta>1.5);
    await page.waitForTimeout(280);
  }
  for(let i=0;i<+rounds;i++){
    await run('pan'+i,async()=>{
      await page.mouse.move(690,166);
      await page.mouse.down();
      for(let j=1;j<=90;j++){
        await page.mouse.move(690-(45-Math.abs(45-j))*9,166);
        await page.waitForTimeout(20);
      }
      await page.mouse.up();
    });
    await run('walk'+i,async()=>{
      const key=i%2?'s':'w';await page.keyboard.down(key);
      await page.waitForTimeout(2250);await page.keyboard.up(key);
    });
  }
  await page.screenshot({path:join(out,'walk.png'),scale:'css'});
  assert.equal(res.starts,1);
  assert.equal(res.errors.length,0);
}finally{
  await writeFile(join(out,'motion.json'),JSON.stringify(res,null,2));
  await b.close();
}

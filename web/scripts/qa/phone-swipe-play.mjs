// Real Chromium touch dispatch at the target logical viewport and pixel ratio.
// These exercise the running game. Neither UA identifies the actual iOS GPU.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';

const [base,out,which='wechat,qq']=process.argv.slice(2);
const url=new URL(base);
url.searchParams.set('playtest','1');
const excluded = /tensorflow|tfjs|\/tf-(?:core|cpu|webgl|learning)\b|\/(?:features|train|world\/theater|courses|lessons?)\/|\/(?:study(?:Routes|Actions|Progress)?|(?:Home|Start|Chapter|TrainLab|Atlas|Pipeline|FirstRun|Code)Page|stationModels|chapterSimSpecs|atlasData|learning)(?:[./-]|$)/i;
const browser=await chromium.launch({channel:'chrome'});
await mkdir(out,{recursive:true});
const results=[];
const save=()=>writeFile(join(out,'touch.json'),JSON.stringify(results,null,2));
try{
  for(const host of which.split(',')){
    const viewport={width:932,height:430};
    const ua='Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 '+
      (host==='wechat'?'MicroMessenger/8.0.52':'QQ/9.1.1');
    const page=await browser.newPage({viewport,screen:viewport,deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:ua});
    const row={host,documents:0,errors:[],drag:[],shots:[]};
    results.push(row);
    page.on('request',r=>{
      if(r.resourceType()==='document' && r.frame()===page.mainFrame())row.documents++;
      const path=decodeURIComponent(new URL(r.url()).pathname);
      if(excluded.test(path))row.errors.push('Unexpected module '+path);
    });
    page.on('pageerror',e=>row.errors.push(e.message.replace(/https?:\S+/g,'<asset>').slice(0,180)));
    page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))row.errors.push(m.text().slice(0,140))});
    await page.addInitScript(deny=>{
      if(deny)for(const flag of ['fullscreenEnabled','webkitFullscreenEnabled'])
        Object.defineProperty(document,flag,{get:()=>false});
      const stats=window.touchStats={full:0,loss:0,moves:0,cancelled:0,requests:0};
      const req=Element.prototype.requestFullscreen;
      if(req)Element.prototype.requestFullscreen=function(...args){stats.requests++;return req.apply(this,args)};
      document.addEventListener('fullscreenchange',()=>{if(document.fullscreenElement)stats.full++});
      window.addEventListener('webglcontextlost',()=>stats.loss++,true);
      window.addEventListener('touchmove',e=>{stats.moves++;if(e.defaultPrevented)stats.cancelled++},{passive:true});
    },host==='qq');
    const cdp=await page.context().newCDPSession(page);
    const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    const point=(x,y)=>({x,y,id:2});
    const wait=fn=>page.waitForFunction(fn,null,{timeout:30000});
    const one=s=>page.locator(s).first();
    const state=()=>page.evaluate(()=>{
      const {x,y,z,gliding,landing,immersion,jumping}=window.__worldPerf;
      return {x,y,z,gliding,landing,immersion,jumping};
    });
    const shot=async name=>{
      const file=host+'-'+name+'.png';
      row.shots.push({file,...await state()});
      await page.screenshot({path:join(out,file),scale:'css'});
      await save();
    };
    const drag=async(label,count)=>{
      await page.evaluate(()=>{
        const canvas=document.querySelector('.world__canvas canvas');
        const s=window.sweep={canvas,heading:window.__worldPerf.heading,turn:0,frames:[],loads:0,moves:window.touchStats.moves,blocked:window.touchStats.cancelled};
        let last=performance.now();
        const track=()=>{
          const now=performance.now();
          s.frames.push(now-last);last=now;
          const a=window.__worldPerf.heading-s.heading;
          s.turn=Math.max(s.turn,Math.abs(Math.atan2(Math.sin(a),Math.cos(a))));
          s.frame=requestAnimationFrame(track);
        };
        s.frame=requestAnimationFrame(track);
        s.observer=new MutationObserver(records=>{
          for(const r of records)for(const n of r.addedNodes){
            const sel='.world__loading,.sea-passage';
            if(n.nodeType===1 && (n.matches(sel)||n.querySelector(sel)))s.loads++;
          }
        });
        s.observer.observe(document.body,{childList:true,subtree:true});
      });
      await send('touchStart',point(690,120));
      for(let i=1;i<=count;i++){
        const x=690-400*Math.sin(i*Math.PI/64)**2;
        await send('touchMove',point(x,120+178*Math.sin(i*Math.PI/68)**2));
      }
      await send('touchEnd');
      await page.waitForTimeout(280);
      const res=await page.evaluate(()=>{
        const s=window.sweep;
        cancelAnimationFrame(s.frame);
        s.observer.disconnect();
        const times=s.frames.slice(1).sort((a,b)=>a-b);
        return {...window.touchStats,moves:window.touchStats.moves-s.moves,blocked:window.touchStats.cancelled-s.blocked,
          turn:s.turn,frames:times.length,p50:times[Math.floor(times.length*.5)],p95:times[Math.floor(times.length*.95)],
          max:times.at(-1),loads:s.loads,attached:s.canvas.isConnected&&s.canvas===document.querySelector('.world__canvas canvas'),
          size:[s.canvas.width,s.canvas.height],scroll:[scrollX,scrollY]};
      });
      row.drag.push({label,...res});
      console.log(host,label,JSON.stringify(res));
      await shot(label);
      assert.equal(res.loads+res.loss,0);
      assert.ok(res.turn>.5,'camera must turn during the drag');
      assert.equal(row.documents,1);
      assert.ok(res.attached && res.moves>20 && res.moves===res.blocked && res.frames>20);
      assert.deepEqual(res.scroll,[0,0]);
      assert.equal(res.full,host==='qq'?0:1);
      assert.equal(res.requests,host==='qq'?0:1);
    };
    try{
      url.hash=host==='qq'?'':'/world';
      await page.goto(url.href,{waitUntil:'commit'});
      await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
        !document.querySelector('.world__loading'),null,{timeout:120000});
      await page.waitForTimeout(700);
      row.viewport=await page.evaluate(()=>{
        const canvas=document.querySelector('.world__canvas canvas');
        const box=canvas.getBoundingClientRect();
        return {meta:document.querySelector('meta[name=viewport]').content,
          viewport:[innerWidth,innerHeight],rect:[box.x,box.y,box.width,box.height]};
      });
      assert.ok(row.viewport.meta.includes('viewport-fit=cover'));
      assert.deepEqual(row.viewport.rect,[0,0,...row.viewport.viewport]);
      await drag('ground',128);
      await one('.adventure-controls__jump').tap({timeout:6000});
      await wait(()=>window.__worldPerf.jumping);
      await shot('jump');
      await wait(()=>!window.__worldPerf.jumping);
      const starter=one('.field-pet[data-member=foundation]');
      if(!await starter.isVisible())await one('.field-party__fold[aria-expanded=false]').tap();
      if(await starter.getAttribute('aria-pressed')!=='true'){
        await starter.tap();
        await page.waitForTimeout(650);
      }
      assert.equal(await starter.getAttribute('aria-pressed'),'true');
      await one('.field-bearing').tap();
      await one('.travel-chart canvas[data-painted=true]').waitFor();
      const pin=one('[data-site="vista-golden-rim"]');
      if(!await pin.isVisible())await one('.travel-chart__tools').getByText('远行',{exact:true}).tap();
      await pin.scrollIntoViewIfNeeded();
      await pin.tap();
      await one('.travel-chart__warp').tap();
      await one('.travel-chart').waitFor({state:'hidden'});
      await page.waitForTimeout(1850);
      const action=one('.world__companion-actions .world__companion-ability');
      await action.tap();
      await wait(()=>window.__worldPerf.gliding);
      await page.waitForTimeout(900);
      await drag('aloft',104);
      await action.tap();
      await wait(()=>window.__worldPerf.landing);
      row.from=await state();
      await wait(()=>!window.__worldPerf.gliding);
      row.to=await state();
      await page.waitForTimeout(680);
      await shot('land');
      assert.equal(row.from.x,row.to.x);
      assert.equal(row.from.z,row.to.z);
      assert.ok(row.from.y>row.to.y);
      assert.equal(row.documents,1);
      const tap=name=>page.getByRole('button',{name,exact:true}).tap();
      await tap('展开菜单');
      await tap('游戏设置');
      const preferences=page.locator('.world__preferences[open]');
      await preferences.getByRole('group',{name:'设置分类'}).waitFor();
      assert.ok(await preferences.evaluate(el=>el.querySelector('summary')===document.activeElement));
      await preferences.getByRole('button',{name:'音画',exact:true}).tap();
      assert.equal(await preferences.getAttribute('data-page'),'sound');
      await tap('关闭旅图');
      await preferences.waitFor({state:'hidden'});
      await page.evaluate(()=>{location.hash='#/start'});
      await page.waitForURL(u=>u.hash==='#/start');
      await wait(()=>window.sweep.canvas.isConnected && window.sweep.canvas===document.querySelector('.world__canvas canvas')
        && document.querySelector('meta[name=viewport]').content.includes('viewport-fit=cover'));
      if(host==='wechat'){
        await tap('展开菜单');
        await tap('退出全屏');
        await wait(()=>!document.fullscreenElement);
      }
      await tap('跳跃');
      await wait(()=>window.__worldPerf.jumping);
      await wait(()=>!window.__worldPerf.jumping);
      row.resumed=await page.evaluate(()=>({...window.touchStats,fullscreen:!!document.fullscreenElement,
        attached:window.sweep.canvas===document.querySelector('.world__canvas canvas')}));
      assert.ok(row.resumed.attached && !row.resumed.fullscreen);
      assert.equal(row.resumed.loss,0);
      assert.equal(row.resumed.requests,host==='qq'?0:1);
      assert.equal(row.documents,1);
      assert.deepEqual(row.errors,[]);
      row.passed=true;
      console.log(host,'landed',row.to.x,row.to.y,row.to.z);
    }finally{
      await save();
      await page.close();
    }
  }
}finally{await browser.close()}

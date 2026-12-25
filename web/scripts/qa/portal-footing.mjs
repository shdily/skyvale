// Compare the actual drawn boots to the triangles of each exterior threshold.
// --baseline records existing intersections. Walk checks still run on that build.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import portals from '../../src/world/rpg/sanctuaryContent.json' with { type:'json' };

const [url,out,flag]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const report={errors:[],runs:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for(const touch of [false,true]){
    const viewport=touch?{width:844,height:390}:{width:1920,height:1080};
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    await page.addInitScript(touch=>{
      if(touch){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      if(!localStorage.getItem('mtlab.game.v1'))localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500,cores:0,talkedNpcs:{'npc-turing':true},
        knowledge:{data:true,training:true,evaluation:true,regularization:true,finetuning:true,alignment:true,architecture:true},
        quizSolved:{'2.1':true,'2.2':true},defeatedEnemies:{'boss-entropy-overlord':true},
        companions:{seedbell:1,shale:1,swift:1},activeCompanion:'swift',
      }));
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        r.render=function(scene,camera){
          if(!window.world && camera.isPerspectiveCamera && scene.getObjectByName('player-adventurer'))window.world=scene;
          return render.apply(this,arguments);
        };
      });
      window.measureEntrance=id=>{
        const root=window.world.getObjectByName('sanctuary-portal-'+id);
        const player=window.world.getObjectByName('player-adventurer');
        const pos=player.getWorldPosition(player.position.clone());
        const local=root.worldToLocal(pos.clone());
        const vertices=obj=>{
          const points=obj.geometry.attributes.position;
          return Array.from({length:points.count},(_,i)=>pos.clone().fromBufferAttribute(points,i).applyMatrix4(obj.matrixWorld));
        };
        const soles=['ankle_l','ankle_r'].map(joint=>{
          const boots=player.getObjectByName(joint).children.filter(o=>o.isMesh);
          return Math.min(...boots.flatMap(o=>vertices(o).map(p=>p.y)));
        });
        let top=-Infinity;
        root.traverseVisible(obj=>{
          if(!obj.isMesh)return;
          const {type,parameters:p,index}=obj.geometry;
          const slab=type==='BoxGeometry' && p.width>1 && p.height<0.3;
          const platform=type==='CylinderGeometry' && p.radiusTop>=4;
          if(!slab && !platform && !obj.name.startsWith('portal-floor-'))return;
          const points=vertices(obj);
          const vertex=i=>points[index?index.getX(i):i];
          for(let i=0;i<(index?.count??points.length);i+=3){
            const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
            const area=(a,b,p)=>(b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x);
            const d=area(a,b,c);
            if(Math.abs(d)<1e-8)continue;
            const u=area(b,c,pos)/d,v=area(c,a,pos)/d,w=1-u-v;
            if(Math.min(u,v,w)>=-1e-6)top=Math.max(top,u*a.y+v*b.y+w*c.y);
          }
        });
        return {x:pos.x,z:pos.z,along:local.z,standing:local.y,sole:Math.min(...soles)-root.position.y,
          surface:Number.isFinite(top)?top-root.position.y:null,
          gap:Number.isFinite(top)?Math.min(...soles)-top:null};
      };
    },touch);
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.world && window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    for(const {id,entryX:x,entryZ:z,entryYaw:yaw} of portals){
      const tag=(touch?'touch-':'desktop-')+id;
      const run={tag,spots:[],walk:[]};
      report.runs.push(run);
      const place=async(distance,offset=0)=>{
        await page.evaluate(([x,z,yaw])=>window.__worldPlacePlayer(x,z,yaw),[
          x+Math.sin(yaw)*distance+Math.cos(yaw)*offset,z+Math.cos(yaw)*distance-Math.sin(yaw)*offset,yaw]);
        await page.waitForTimeout(450);
      };
      const sample=()=>page.evaluate(id=>window.measureEntrance(id),id);
      for(const [key,d] of [['approach',6.7],['prompt',2],['sill',.32]]){
        await place(d);
        const result=await sample();
        const button=await page.evaluate(()=>{
          const prompt=document.querySelector('.world__interact-prompt[data-portal]');
          if(!prompt)return null;
          const {x,y,width,height}=prompt.getBoundingClientRect();
          const hits=[.08,.5,.92].every(t=>prompt.contains(document.elementFromPoint(x+t*width,y+height/2)));
          const overlap=[...document.querySelectorAll('.adventure-controls__stick,.world__island-card,.world__companion-actions,.world__radar-dock')]
            .some(el=>{
              const box=el.getBoundingClientRect();
              return box.width>0 && box.height>0 && box.left<x+width && box.right>x && box.top<y+height && box.bottom>y;
            });
          return {x,y,width,height,hits,overlap};
        });
        run.spots.push({key,...result,button});
        await page.screenshot({path:join(out,tag+'-'+key+'.png')});
      }
      await place(6.7);
      for(const [key,direction,end] of [['w',-1,.6],['s',1,6.35]]){
        await page.evaluate(([id,direction,end])=>{
          const samples=[];
          window.trackStep=new Promise(resolve=>{
            const until=performance.now()+4500;
            function step(){
              const data=window.measureEntrance(id);
              samples.push(data);
              if(data.along*direction>=end*direction || performance.now()>until)resolve(samples);
              else requestAnimationFrame(step);
            }
            step();
          });
        },[id,direction,end]);
        await page.keyboard.down(key);
        const frames=await page.evaluate(()=>window.trackStep);
        await page.keyboard.up(key);
        run.walk.push({key,reached:frames.at(-1).along*direction>=end*direction,frames});
        await page.waitForTimeout(250);
      }
      console.log(tag,run.spots.map(p=>[p.along,p.standing,p.surface,p.gap].map(v=>v?.toFixed(3))),
        run.walk.map(w=>w.frames.at(-1).along.toFixed(2)));
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  if(flag!=='--baseline'){
    for(const {tag,spots,walk} of report.runs){
      assert.ok(walk.every(w=>w.reached),tag+' walking both ways');
      assert.ok(spots[2].surface!==null,tag+' sill missing');
      assert.ok(spots[2].gap < .035,tag+' hovering');
      for(const spot of spots){
        if(spot.key!=='approach'){
          assert.ok(spot.button?.hits && !spot.button.overlap,tag+' blocked entrance '+spot.key);
        }
        if(spot.surface!==null)assert.ok(spot.gap>=-.035,tag+' embedded foot '+spot.key);
      }
    }
  }
}finally{
  await writeFile(join(out,'footing.json'),JSON.stringify(report,null,2));
  await browser.close();
}

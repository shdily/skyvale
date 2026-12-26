// Inspect the active pet on the timber deck, then mount, dismount and use
// the actual flight button. The camera remains in follow mode throughout.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,out]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],runs:[]};
try {
  for(const compact of [false,true]) {
    const tag=compact?'compact':'full';
    const page=await browser.newPage({viewport:compact?{width:844,height:390}:{width:1920,height:1080},
      isMobile:compact,hasTouch:compact});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|context lost/i.test(m.text()))report.errors.push(m.text());});
    await page.addInitScript(low=>{
      if(low){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        let pet,wing,shadow,hooves,hips,left,right,saddle;
        const draw=r.render;
        window.samples=[];
        r.render=function(scene,camera){
          const hdr=camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture;
          const result=draw.apply(this,arguments);
          if(hdr && window.phase) {
            if(!pet){
              pet=scene.getObjectByName('foundation-companion');
              wing=pet.getObjectByName('starter-left-wing');
              shadow=pet.getObjectByName('starter-contact');
              hips=pet.parent.getObjectByName('hips');
              left=hips.getObjectByName('upper_leg_l');
              right=hips.getObjectByName('upper_leg_r');
              saddle=pet.getObjectByName('starter-saddle');
              hooves=[];
              pet.traverse(o=>{if(o.name==='starter-hoof')hooves.push(o);});
            }
            const armor=hips.getObjectByName('fusion-armor');
            if(!pet.visible) {
              const wing=hips.getObjectByName('fusion-wing');
              window.samples.push({phase:window.phase,x:pet.parent.position.x,height:pet.parent.position.y,
                splay:Math.max(Math.abs(left.rotation.z),Math.abs(right.rotation.z)),
                armor:!!armor?.visible,wing:!!wing?.visible,spread:wing?.scale.x,tilt:wing?.rotation.z,
                fused:window.__worldPerf.fusionAbility,petVisible:false});
              return result;
            }
            const y=hooves.map(o=>{
              const m=o.matrixWorld.elements;
              return m[13]-Math.hypot(m[1],m[5],m[9]);
            });
            const m=pet.parent.matrixWorld.clone().invert().multiply(wing.matrixWorld).elements;
            const positions=wing.children[0].geometry.attributes.position;
            let nearest=Infinity;
            for(let i=0;i<positions.count;i++){
              // A roaming pet can circle behind the player. Measure horizontal
              // clearance from the body axis, even after the wing turns.
              const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
              nearest=Math.min(nearest,Math.hypot(m[0]*x+m[4]*y+m[8]*z+m[12],m[2]*x+m[6]*y+m[10]*z+m[14]));
            }
            window.samples.push({phase:window.phase,x:pet.parent.position.x,y,nearest,contact:shadow.visible,petVisible:true,armor:!!armor?.visible,
              seat:hips.matrixWorld.elements[13]-saddle.matrixWorld.elements[13]-saddle.matrixWorld.elements[5],
              splay:Math.max(Math.abs(left.rotation.z),Math.abs(right.rotation.z)),
              lateral:Math.abs(pet.position.x),scale:pet.scale.x,tilt:wing.rotation.z,fold:wing.rotation.y,height:pet.parent.position.y});
          }
          return result;
        };
      });
    },compact);
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    await page.evaluate(()=>{
      window.__worldSetWeather('sunset',true);
      window.__worldPlacePlayer(-87,10,Math.PI/2,.11,6);
    });
    const phase=name=>page.evaluate(name=>{window.phase=name;},name);
    const shot=name=>process.env.SKYVALE_SCREENSHOTS==='1' && page.screenshot({path:join(out,tag+'-'+name+'.png')});
    const press=btn=>compact?btn.tap():btn.click();
    const ride=async label=>{
      const button=page.getByRole('button',{name:label});
      if(!await button.isVisible()) await press(page.locator('.world__travel-toggle'));
      await press(button);
    };
    await page.waitForTimeout(1000);
    await phase('rest');
    await page.waitForTimeout(1800);
    await shot('rest');
    await phase('walk');
    await page.keyboard.down('w');
    try{await page.waitForFunction(()=>window.__worldPerf.x<=-92,null,{timeout:8000});}
    finally{await page.keyboard.up('w');}
    await phase('mount');
    await ride(/基座骑行/);
    await page.waitForFunction(()=>window.samples.at(-1)?.scale>.97,null,{timeout:6000});
    await page.waitForTimeout(600);
    await shot('mounted');
    await page.keyboard.down('w');
    try{await page.waitForFunction(()=>window.__worldPerf.x<=-96,null,{timeout:8000});}
    finally{await page.keyboard.up('w');}
    await phase('dismount');
    await ride(/下坐骑/);
    await page.waitForTimeout(700);
    await shot('dismounted');
    await phase('flight');
    await press(page.locator('.world__companion-ability').filter({hasText:'乘风飞行'}));
    await page.waitForFunction(()=>window.samples.at(-1)?.height>2,null,{timeout:6000});
    await page.waitForTimeout(490);
    await shot('flying');
    // A full stamina bar now lasts longer than the old script's timeout.
    // Use the normal flight toggle to land beyond the end of the timber pier.
    await page.waitForFunction(()=>window.samples.at(-1)?.x < -111,null,{timeout:6000});
    await press(page.locator('.world__companion-ability:visible').first());
    await page.waitForFunction(()=>window.samples.at(-1)?.contact && window.samples.at(-1)?.x < -110,null,{timeout:12000});
    await page.waitForTimeout(750);
    await phase('land');
    await page.waitForTimeout(250);
    await shot('land');
    const frames=await page.evaluate(()=>window.samples);
    await page.close();
    const still=frames.filter(f=>f.phase==='rest'),walk=frames.filter(f=>f.phase==='walk');
    const air=frames.filter(f=>f.height>2);
    const info={tag,frames:frames.length,walking:walk.length,airFrames:air.length,x:frames.at(-1).x,
      clearance:Math.min(...still.concat(walk).map(f=>f.nearest)),
      // Idle roaming can start during the rest sample. The trotting
      // diagonals alternate, so at least one pair must still bear weight.
      error:Math.max(...still.map(f=>Math.abs(Math.min(...f.y)-.33))),
      supports:Math.min(...still.map(f=>f.y.filter(y=>Math.abs(y-.33)<.01).length)),
      stroke:Math.max(...air.map(f=>f.tilt))-Math.min(...air.map(f=>f.tilt))};
    for(const key of ['mount','dismount','flight','land']){
      const f=frames.findLast(f=>f.phase===key && (key!=='flight'||(f.height>2 && f.wing)));
      info[key]={seat:f.seat,splay:f.splay};
    }
    const seated=frames.filter(f=>f.phase==='mount' && f.splay>.1 && f.lateral<.01);
    info.maxSeatError=Math.max(...seated.map(f=>Math.abs(f.seat-.105)));
    console.log(info);
    report.runs.push({...info,samples:frames});
    assert.ok(seated.some(f=>f.phase==='mount') && info.maxSeatError<.001);
    assert.ok(info.land.splay<.001 && info.dismount.splay<.001);
    assert.ok(still.length>10 && walk.length>4 && air.length>8);
    assert.ok(still.every(f=>f.y.length===4 && f.contact) && info.error<.01 && info.supports>=2);
    assert.ok(still.some(f=>f.y.every(y=>Math.abs(y-.33)<.01)));
    assert.ok(air.every(f=>f.armor && f.wing && !f.petVisible && f.fused==='flight'));
    assert.ok(air.some(f=>f.spread>.99 && f.splay<.01) && info.stroke>.05);
    assert.ok(frames.filter(f=>f.phase==='land').every(f=>f.petVisible && !f.armor));
    assert.ok(frames.some(f=>f.phase==='mount' && f.scale>.97));
    assert.ok(info.clearance>.26 && info.x < -110);
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,'travel.json'),JSON.stringify(report));
}

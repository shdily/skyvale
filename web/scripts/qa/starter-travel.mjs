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
        let actor,pet,wing,shadow,hooves,hips,left,right,saddle,seat,hd,rideButton;
        const visible=o=>{
          if(!o)return false;
          for(let p=o;p;p=p.parent)if(!p.visible)return false;
          return true;
        };
        const hasSkin=root=>{
          let drawn=false;
          root.traverseVisible(node=>{if(node.isSkinnedMesh)drawn=true;});
          return drawn;
        };
        const draw=r.render;
        window.samples=[];
        r.render=function(scene,camera){
          const hdr=camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture;
          const result=draw.apply(this,arguments);
          if(hdr && window.phase) {
            if(!pet){
              actor=scene.getObjectByName('player-adventurer');
              if(!actor)return result;
              pet=actor.getObjectByName('foundation-companion');
              if(!pet || pet.parent!==actor)throw Error('Missing independent starter');
              seat=actor.getObjectByName('hd-attachment-socket_seat');
              hd=!!seat;
              shadow=pet.getObjectByName(hd?'hd-contact':'starter-contact');
              saddle=pet.getObjectByName(hd?'hd-attachment-socket_saddle':'starter-saddle');
              if(hd) {
                // These are the runtime sockets of the dominant LOD, after IK.
                hooves=['fl','fr','bl','br'].map(side=>pet.getObjectByName('hd-attachment-socket_paw_'+side));
              } else {
                wing=pet.getObjectByName('starter-left-wing');
                hips=actor.getObjectByName('hips');
                left=hips.getObjectByName('upper_leg_l');
                right=hips.getObjectByName('upper_leg_r');
                hooves=[];
                pet.traverse(o=>{if(o.name==='starter-hoof')hooves.push(o);});
              }
            }
            const perf=window.__worldPerf;
            const a=(seat??hips).matrixWorld.elements, b=saddle.matrixWorld.elements;
            const gap=Math.hypot(a[12]-b[12],a[13]-b[13],a[14]-b[14]);
            const petVisible=visible(saddle) && (!hd || hasSkin(saddle.parent));
            const travellerVisible=visible(seat??hips) && (!hd || hasSkin(seat.parent));
            const origin=actor.matrixWorld.elements;
            let nearest=Infinity;
            const y=hooves.map(o=>{
              const m=o.matrixWorld.elements;
              if(hd) {
                nearest=Math.min(nearest,Math.hypot(m[12]-origin[12],m[14]-origin[14]));
                return m[13];
              }
              return m[13]-Math.hypot(m[1],m[5],m[9]);
            });
            if(!hd){
              const m=actor.matrixWorld.clone().invert().multiply(wing.matrixWorld).elements;
              const positions=wing.children[0].geometry.attributes.position;
              for(let i=0;i<positions.count;i++){
                const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
                nearest=Math.min(nearest,Math.hypot(m[0]*x+m[4]*y+m[8]*z+m[12],m[2]*x+m[6]*y+m[10]*z+m[14]));
              }
            }
            if (!rideButton?.isConnected) rideButton=Array.from(
              document.querySelectorAll('#world-travel-actions button[aria-pressed]'))
              .find(button=>/伙伴骑行|下坐骑/.test(button.textContent));
            const riding=rideButton?.getAttribute('aria-pressed');
            const basis=actor.matrixWorld.clone().invert().multiply(pet.matrixWorld).elements;
            const axes=[0,4,8].map(i=>Math.hypot(basis[i],basis[i+1],basis[i+2]));
            window.samples.push({phase:window.phase,hd,x:actor.position.x,y,nearest,riding,axes,contact:visible(shadow),gap,
              petVisible,travellerVisible,reported:perf.companionVisible===true && perf.travellerVisible===true,
              armor:visible(actor.getObjectByName('fusion-armor')) || visible(actor.getObjectByName('fusion-wing')),
              partner:perf.partnerId,ability:perf.partnerAbility,
              seat:hd?gap:a[13]-b[13]-b[5],splay:hd?null:Math.max(Math.abs(left.rotation.z),Math.abs(right.rotation.z)),
              lateral:Math.abs(pet.position.x),scale:pet.scale.x,tilt:hd?pet.position.y:wing.rotation.z,height:actor.position.y});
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
    await ride(/伙伴骑行/);
    await page.waitForFunction(()=>{
      const f=window.samples.at(-1);
      return f?.phase==='mount' && f.riding==='true' && f.lateral<.01 &&
        (f.hd || f.splay>.1) && Math.abs(f.seat-(f.hd?0:.105))<.001;
    },null,{timeout:6000});
    await page.waitForTimeout(600);
    await shot('mounted');
    await page.keyboard.down('w');
    try{await page.waitForFunction(()=>window.__worldPerf.x<=-96,null,{timeout:8000});}
    finally{await page.keyboard.up('w');}
    await phase('dismount');
    await ride(/下坐骑/);
    await page.waitForFunction(()=>{
      const f=window.samples.at(-1);
      return f?.phase==='dismount' && f.riding==='false' && (f.hd?f.gap>.65:f.splay<.001);
    },null,{timeout:6000});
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
    const air=frames.filter(f=>f.phase==='flight' && f.height>2);
    const hd=frames[0].hd;
    const info={tag,frames:frames.length,walking:walk.length,airFrames:air.length,x:frames.at(-1).x,
      clearance:Math.min(...still.concat(walk).map(f=>f.nearest)),
      // Idle roaming can start during the rest sample. The trotting
      // diagonals alternate, so at least one pair must still bear weight.
      error:Math.max(...still.map(f=>Math.abs(Math.min(...f.y)-.33))),
      supports:Math.min(...still.map(f=>f.y.filter(y=>Math.abs(y-.33)<.01).length)),
      stroke:Math.max(...air.map(f=>f.tilt))-Math.min(...air.map(f=>f.tilt))};
    for(const key of ['mount','dismount','flight','land']){
      const f=frames.findLast(f=>f.phase===key && (key!=='flight'||f.height>2));
      info[key]={riding:f.riding,seat:f.seat,splay:f.splay,gap:f.gap,lateral:f.lateral};
    }
    const seated=frames.filter(f=>f.phase==='mount' && f.riding==='true' && f.lateral<.01 && (hd || f.splay>.1));
    info.maxSeatError=Math.max(...seated.map(f=>Math.abs(f.seat-(hd?0:.105))));
    info.minSeparation=Math.min(...air.map(f=>f.gap));
    // This fresh save is the unevolved mount. Compare all three root axes
    // throughout the journey, including frames while changing seats.
    info.maxScaleError=Math.max(...frames.map(f=>Math.max(
      Math.abs(f.scale-1),...f.axes.map(axis=>Math.abs(axis-1)))));
    console.log(info);
    report.runs.push({...info,samples:frames});
    assert.ok(seated.some(f=>f.phase==='mount') && info.maxSeatError<.001);
    if(hd)assert.ok(info.land.gap>.65 && info.dismount.gap>.65);
    else assert.ok(info.land.splay<.001 && info.dismount.splay<.001);
    assert.ok(still.length>10 && walk.length>4 && air.length>8);
    assert.ok(still.every(f=>f.y.length===4 && f.contact) && info.error<.01 && info.supports>=2);
    assert.ok(still.some(f=>f.y.every(y=>Math.abs(y-.33)<.01)));
    assert.ok(frames.every(f=>f.petVisible && f.travellerVisible && f.reported && !f.armor));
    assert.ok(air.every(f=>f.partner==='foundation' && f.ability==='flight'));
    assert.ok(info.minSeparation>.8 && air.some(f=>f.lateral>1.5 && (hd || f.splay<.01)) && info.stroke>.05);
    assert.ok(frames.some(f=>f.phase==='land' && f.partner===null && f.ability===null));
    assert.ok(info.maxScaleError<1e-6,'starter resized during travel');
    assert.ok(still.every(f=>f.riding==='false') && info.mount.riding==='true' &&
      info.dismount.riding==='false' && air.every(f=>f.riding==='false') &&
      info.land.riding==='false','missing mount, dismount or unmounted flight');
    assert.ok(info.clearance>.26 && info.x < -110);
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,'travel.json'),JSON.stringify(report));
}

// Inspect the live HDR scene after a direct entry and after approaching the outdoor portal.
// Touch traversal is checked separately by sanctuary-traversal.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [url,dir,save,realm='waterfall-grotto']=process.argv.slice(2);
assert.ok(['waterfall-grotto','dawn-cavern'].includes(realm));
const dawn=realm==='dawn-cavern';
assert.ok(url && dir && save,'grotto-review.mjs URL OUT STORAGE_STATE [dawn-cavern]');
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
const room=JSON.parse(await readFile('src/world/rpg/sanctuaryContent.json','utf8')).find(r=>r.id===realm);
const report={errors:[],samples:[]};
await mkdir(dir,{recursive:true});
const {outputFiles}=await build({stdin:{contents:"export { Raycaster, Vector3 } from 'three';",resolveDir:process.cwd()},
  bundle:true,write:false,format:'iife',globalName:'courtMath'});
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const mode of ['direct','approach','compact']){
    const compact=mode==='compact';
    const viewport=compact?{width:844,height:390}:{width:1920,height:1080};
    const page=await browser.newPage({storageState,viewport,screen:viewport,hasTouch:compact,
      isMobile:compact,deviceScaleFactor:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
    await page.addInitScript({content:outputFiles[0].text+'\nwindow.courtMath=courtMath;'});
    await page.addInitScript(low=>{
      if(low){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        window.courtEvents=[];
        for(const name of ['compile','render']){
          const method=r[name];
          r[name]=function(scene,camera){
            const rt=this.getRenderTarget();
            const start=performance.now();
            const result=method.apply(this,arguments);
            if(name==='compile'||(rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera)){
              const dt=performance.now()-start;
              if(name==='render') window.courtFrame={scene,camera,renderer:this,rt};
              if(window.courtMeasure)window.courtEvents.push({name,dt,start,programs:this.info.programs.length,calls:this.info.render.calls});
            }
            return result;
          };
        }
      });
    },compact);
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.courtFrame && window.__worldPerf?.active>0,null,{timeout:100000});
    await page.evaluate(()=>{window.courtMeasure=true});
    if(mode==='approach'){
      await page.evaluate(s=>window.__worldPlacePlayer(s.entryX,s.entryZ+6,s.entryYaw),room);
      await page.waitForTimeout(2800);
    }
    const timing=await page.evaluate(id=>{
      const start=performance.now();
      window.__worldEnterSanctuary(id,false);
      return {start,entryMs:performance.now()-start};
    },room.id);
    await page.waitForFunction(id=>window.__worldPerf?.sanctuaryId===id,room.id);
    await page.waitForTimeout(600);
    const data=await page.evaluate(({start,dawn})=>{
      window.courtMeasure=false;
      const {scene}=window.courtFrame;
      const rose=scene.getObjectByName(dawn?'dawn-vaults-and-flagstones':'grotto-lagoon');
      const court=rose.parent;
      const floor=[],materials=new Set();
      let meshes=0,triangles=0,pbr=0;
      court.traverseVisible(o=>{
        if(!o.isMesh)return;
        meshes++;
        triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
        for(const m of [o.material].flat()){
          if(m.isMeshStandardMaterial||m.isMeshPhysicalMaterial)pbr++;
          materials.add(m.uuid);
        }
        if(dawn){
          const g=o.geometry.parameters;
          if(o===rose || o.name.startsWith('dawn-floor-') || (o.geometry.type==='BoxGeometry' && g.width===10.5 && g.depth===32) ||
            (o.geometry.type==='CylinderGeometry' && [23.5,10.5].includes(g.radiusTop)))floor.push(o);
        }else if(o.name==='grotto-paving' || (o.geometry.type==='CylinderGeometry' && o.geometry.parameters.radiusTop>12 && o.geometry.parameters.height===1.25))floor.push(o);
      });
      const {Raycaster,Vector3}=window.courtMath;
      const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,1.35);
      // Broad phase for the large indexed masonry batches. A triangle is
      // submitted to every four-metre strip it touches, including seams.
      const strips=new Map();
      const fixed=floor.filter(mesh=>{
        if(!dawn || !mesh.name.startsWith('dawn-') || !mesh.geometry.index) return true;
        const src=mesh.geometry, pos=src.attributes.position, ids=src.index.array;
        const groups=new Map();
        const band=i=>Math.floor(new Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld).z/4);
        for(let i=0;i<ids.length;i+=3){
          const a=band(ids[i]),b=band(ids[i+1]),c=band(ids[i+2]);
          for(let j=Math.min(a,b,c);j<=Math.max(a,b,c);j++){
            if(!groups.has(j))groups.set(j,[]);
            groups.get(j).push(ids[i],ids[i+1],ids[i+2]);
          }
        }
        for(const [j,indices] of groups){
          const sub=mesh.clone(false);
          sub.geometry=new src.constructor();
          sub.geometry.setAttribute('position',pos);
          sub.geometry.setIndex(indices);
          sub.matrixWorld.copy(mesh.matrixWorld);
          if(!strips.has(j))strips.set(j,[]);
          strips.get(j).push(sub);
        }
        return false;
      });
      const decks=[];
      // Include the exact walkable corners and both changes in ramp grade.
      const zones=dawn?[[23.01,53,4.1],[-2,23,5],[-3.49,-2.01,5],[-34,-3.5,18.2],[-38,-34,18.2],[-55,-38,18.2]]:
        [[24.4,51,16.5,0],[-10.6,12.6,16.5,.32],[-55,-24.4,16.5,.85]];
      for(const [from,to,half,level] of zones){
        let misses=0,maxError=0,points=0,offGrade=0;
        const edge=Math.ceil(half*2);
        for(let i=-edge;i<=edge;i++) for(let k=0;k<=Math.ceil((to-from)*2);k++){
          const z=Math.min(to,from+.5*k);
          const height=level??(z>=-2&&z<=22?1.15*Math.sin(Math.PI*(22-z)/24):Math.min(.75,Math.max(0,(-34-z)*.1875)));
          ray.ray.origin.set(Math.max(-half,Math.min(half,i*.5)),height+1,z);
          const hit=ray.intersectObjects(fixed.concat(strips.get(Math.floor(z/4))??[]),false)[0];
          points++;
          if(!hit)misses++;
          else {
            const error=Math.abs(height-hit.point.y);
            maxError=Math.max(maxError,error);
            if(error>.04)offGrade++;
          }
        }
        decks.push({misses,maxError,points,offGrade});
      }
      const misses=decks.reduce((n,v)=>n+v.misses,0);
      const maxError=Math.max(...decks.map(v=>v.maxError));
      const points=decks.reduce((n,v)=>n+v.points,0);
      // Verify the compiled GPU programs against the actual instanced flame origins.
      const bridge = [];
      if (dawn) {
        const metal = court.getObjectByName('dawn-brazier-bands');
        const {position, aCup} = metal.geometry.attributes;
        const cups = new Map();
        const key = (x,z) => [Math.round(x*100),Math.round(z*100)].join('/');
        for (let i=0; i<position.count; i++) {
          const x = aCup.getX(i), y = aCup.getY(i), z = aCup.getZ(i);
          const ox = position.getX(i)-x, oz = position.getZ(i)-z;
          const id = key(ox,oz);
          const cup = cups.get(id) ?? {x:ox, y:position.getY(i)-y, z:oz, clearance:1,
            left:0, right:0, widest:0, tongues:0, heat:0, maxLift:0};
          if (Math.abs(x)>.48 && y<.22 && y>0) {
            cup.clearance = Math.min(cup.clearance,y);
            if (x<0) cup.left++; else cup.right++;
          }
          if (y<0) cup.widest = Math.max(cup.widest,Math.abs(x));
          cups.set(id,cup);
        }
        court.getObjectByName('brazier-fire').traverse(o => {
          const {iP, iS} = o.geometry?.attributes ?? {};
          if (!iP || !iS) return;
          for (let i=0; i<iP.count; i++) {
            const cup = [...cups.values()].find(c=>Math.hypot(c.x-iP.getX(i),c.z-iP.getZ(i))<.4);
            if (!cup) continue;
            if (iS.getW(i)<0) cup.heat++;
            if (iS.getW(i)>0) cup.tongues++;
            cup.maxLift = Math.max(cup.maxLift,Math.abs(iP.getY(i)-cup.y-.266));
          }
        });
        bridge.push(...cups.values());
      }
      const sockets=[];
      if(dawn){
        const {renderer}=window.courtFrame;
        const gl=renderer.getContext(),flames=[];
        court.traverseVisible(o=>{
          const attr=o.geometry?.attributes.iP;
          if(attr?.count===1 && attr.getZ(0)>23)flames.push([attr.getX(0),attr.getY(0),attr.getZ(0)]);
        });
        const lamps=[];
        for(const p of renderer.info.programs){
          const first=gl.getUniformLocation(p.program,'dawnLamp[0]');
          if(!first)continue;
          const positions=[];
          for(let i=0;i<6;i++){
            const loc=gl.getUniformLocation(p.program,'dawnLamp['+i+']');
            if(loc)positions.push([...gl.getUniform(p.program,loc)]);
          }
          lamps.push(positions);
        }
        for(const f of flames){
          const gaps=lamps.map(arr=>Math.min(...arr.map(a=>Math.hypot(...a.map((n,k)=>n-f[k])))));
          sockets.push({flame:f,gaps});
        }
      }
      const events=window.courtEvents;
      const first=events.find(t=>t.name==='render' && t.start>=start);
      return {low:window.__worldPerf.sanctuaryLowSpec,meshes,triangles,pbr,materials:materials.size,
        touch:matchMedia('(pointer: coarse)').matches,ram:navigator.deviceMemory,cores:navigator.hardwareConcurrency,
        bridge,sockets,decks,points,misses,maxError,firstRenderMs:first.start+first.dt-start,
        events:events.filter(t=>t.name==='compile'||t.dt>8||t===first)};
    },{...timing,dawn});
    report.samples.push({mode,...timing,...data});
    console.log(mode,Math.round(timing.entryMs),Math.round(data.firstRenderMs),data.meshes,data.triangles,data.misses,data.maxError);
    const stops=report.samples.at(-1).stops=[];
    const views=dawn?[[0,48,'entry'],[3.9,36,'wall'],[-4.8,10,'left'],[0,13,'back'],[0,3,'arch'],
      [17.9,-5.2,'east'],[0,-16,'track'],[-17.9,-36,'slope'],[17.9,-54,'corner'],[0,-51,'return']]:[[0,45,'curtain'],[16,25,'launch-east'],[-16,12,'landing-west'],
      [0,9,'switches'],[16,-10,'middle-east'],[-16,-25,'final-west'],[0,-48,'return']];
    for(const [x,z,label] of views){
      const yaw=label==='curtain'||label==='back'?Math.PI:0;
      await page.evaluate(({x,z,yaw})=>window.__worldPlacePlayer(x,z,yaw,.12,6),{x,z,yaw});
      await page.waitForTimeout(390);
      const at=await page.evaluate(()=>{const {x,y,z}=window.__worldPerf;return {x,y,z,eye:window.courtFrame.camera.position.toArray()}});
      stops.push({label,...at});
      const expected=dawn?(z>=-2&&z<=22?1.15*Math.sin(Math.PI*(22-z)/24):Math.min(.75,Math.max(0,(-34-z)*.1875))):(z>13?0:z<-24?.85:.32);
      assert.ok(Math.hypot(at.x-x,at.z-z)<.35 && Math.abs(at.y-expected)<.06,JSON.stringify(at));
      await page.screenshot({path:join(dir,mode+'-'+label+'.png')});
    }
    if (dawn && process.env.ECHO_SCONCE_SWEEP === '1') {
      // Record both sides at the exact follow-camera pose, then use normal
      // movement input to walk past two consecutive bays. No free camera.
      const sweep = report.samples.at(-1).sweep = [];
      const measure = () => page.evaluate(()=>{
        const {camera,scene}=window.courtFrame;
        const {Raycaster} = window.courtMath;
        const room=scene.getObjectByName('dawn-vaults-and-flagstones').parent;
        const fixtures=[];
        room.traverseVisible(o=>{
          if (!o.isMesh) return;
          const g=o.geometry.parameters;
          if(o.name==='dawn-sconce' || (o.geometry.type==='BoxGeometry' && g.height===.19 && g.depth===.17)
              || (o.geometry.type==='CylinderGeometry' && g.height===.73)) fixtures.push(o);
        });
        const r=new Raycaster();
        r.far=4;
        let hits=0,closest=4;
        const target={x:0,y:0};
        for (let v=0;v<9;v++) for(let u=0;u<13;u++) {
          target.x=(u-6)*.075;
          target.y=.17+v*.079;
          r.setFromCamera(target,camera);
          const h=r.intersectObjects(fixtures,false)[0];
          if (h) {
            hits++;
            closest=Math.min(closest,h.distance);
          }
        }
        const {x,y,z}=window.__worldPerf;
        return {x,y,z,hits,closest,fixtures:fixtures.length,eye:camera.position.toArray()};
      });
      for(const side of [-1,1]){
        const edge=side<0?'west':'east';
        const walk={edge,probes:[],path:[]};
        sweep.push(walk);
        for(const z of [36,46.4,38.79,50]){
          await page.evaluate(({x,z})=>window.__worldPlacePlayer(x,z,0,.12,6),{x:side*3.9,z});
          await page.waitForTimeout(350);
          const p=await measure();
          assert.ok(p.fixtures>0 && Math.abs(p.x-side*3.9)<.35 && Math.abs(p.z-z)<.35);
          walk.probes.push(p);
          await page.screenshot({path:join(dir,mode+'-'+edge+'-'+z+'.png')});
        }
        await page.keyboard.down('w');
        try {
          const start=Date.now();
          while (Date.now()-start<8000) {
            const p=await measure();
            walk.path.push(p);
            if(p.z<=35.5)break;
            await page.waitForTimeout(55);
          }
        } finally { await page.keyboard.up('w'); }
        const end=await measure();
        assert.ok(walk.path.length>4 && end.z<36 && Math.abs(end.x-side*3.9)<.35,JSON.stringify(end));
      }
    }
    await page.evaluate(isCave=>isCave?window.__worldPlacePlayer(0,14,0,.14,8):window.__worldPlacePlayer(0,38,Math.PI,.06,6),dawn);
    await page.waitForTimeout(500);
    const motion=await page.evaluate(async(dawn)=>{
      const frame=window.courtFrame;
      const fall=frame.scene.getObjectByName(dawn?'dawn-vaults-and-flagstones':'grotto-lagoon').parent;
      const sheet=fall.children.find(o=>o.material?.fragmentShader?.includes(dawn?'float baseSpray':'float flutes'));
      const pool=frame.scene.getObjectByName('grotto-lagoon');
      const rills=fall.getObjectByName('garden-rills');
      const {rt,renderer}=frame;
      const width=Math.min(384,rt.width);
      const pixels=new Uint16Array(width*6*4);
      const samples=[];
      let previous,changes=0,invalid=0;
      for(let i=0;i<10;i++){
        await new Promise(requestAnimationFrame);
        // The colour buffer is RGBA16F. Probe the scene above the player's head.
        renderer.readRenderTargetPixels(rt,Math.floor((rt.width-width)/2),Math.floor(rt.height*.63),width,6,pixels);
        for(const value of pixels) if((value&0x7c00)===0x7c00)invalid++;
        if(previous && pixels.some((v,i)=>v!==previous[i]))changes++;
        previous=pixels.slice();
        const clocks=[sheet.material.uniforms.uTime.value];
        if(pool)clocks.push(pool.material.uniforms.uTime.value);
        if(rills)clocks.push(rills.material.uniforms.uTime.value);
        samples.push(clocks);
      }
      return {samples,changes,invalid,components:pixels.length*samples.length};
    },dawn);
    report.samples.at(-1).motion=motion;
    assert.ok(motion.samples.at(-1).every((v,i)=>v>motion.samples[0][i]));
    assert.equal(motion.invalid,0);
    assert.ok(motion.changes>0);
    await page.evaluate(()=>window.__worldExitSanctuary());
    await page.waitForFunction(()=>!window.__worldPerf.sanctuaryId);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  for(const s of report.samples) {
    // Memory may change the upload budget. The room keeps its authored detail.
    assert.equal(s.touch,s.mode==='compact',s.mode+' input');
    assert.equal(s.low,false,s.mode+' unexpectedly reduced room detail');
    if(s.mode==='compact') assert.deepEqual([s.ram,s.cores],[2,4]);
    for(const key of ['meshes','triangles','materials','points']) {
      assert.ok(s[key]>0,s.mode+' missing '+key);
      assert.equal(s[key],report.samples[0][key],s.mode+' '+key+' differs from direct entry');
    }
    assert.equal(s.pbr,0);
    assert.equal(s.misses,0);
    assert.ok(s.maxError<.04);
    if(dawn){
      assert.equal(s.bridge.length,6);
      for (const cup of s.bridge) {
        assert.ok(cup.left && cup.right && cup.clearance > .02 && cup.clearance < .05, JSON.stringify(cup));
        assert.ok(cup.widest > .435 && cup.widest < .49, JSON.stringify(cup));
        assert.ok(cup.heat === 1 && cup.tongues === 8 && cup.maxLift < .025, JSON.stringify(cup));
      }
      assert.equal(s.sockets.length,6);
      for(const {gaps} of s.sockets)assert.ok(gaps.filter(v=>v<.001).length>=3,JSON.stringify(gaps));
    }
  }
} finally {
  await writeFile(join(dir,'court.json'),JSON.stringify(report,null,2));
  await browser.close();
}

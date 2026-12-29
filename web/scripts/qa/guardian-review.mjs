// Directed camera and command audit. Full portal playthroughs use sanctuary-traversal.mjs.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { waitAction, fleeAction } from './action-campaign.mjs';

const [url,out,save] = process.argv.slice(2);
const turns=process.argv.includes('--legacy-turns');
assert.ok(url && out && save,'guardian-review.mjs URL OUT STORAGE_STATE');
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
const rooms=JSON.parse(await readFile('src/world/rpg/sanctuaryContent.json','utf8'));
const report={views:[],errors:[],exits:[],combat:turns?'turns':'action'};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({storageState,viewport:{width:1920,height:1080},deviceScaleFactor:1});
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text())});
page.setDefaultTimeout(15000);
try {
  await page.addInitScript(()=>{
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer) return;
      const render=r.render;
      r.render=function(scene,camera) {
        const rt=this.getRenderTarget();
        const result=render.apply(this,arguments);
        if(rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera)
          window.roomFrame={scene,camera};
        return result;
      };
    });
  });
  await page.goto(new URL('#/world',url).href);
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.roomFrame && window.__worldPerf?.active>0,null,{timeout:100000});
  for (const {id,eliteEnemy:e} of rooms) {
    await page.setViewportSize({width:1920,height:1080});
    await page.evaluate(id=>window.__worldEnterSanctuary(id,false),id);
    await page.waitForFunction(id=>window.__worldPerf.sanctuaryId===id,id);
    const at=async z=>page.evaluate(z=>window.__worldPlacePlayer(0,z,0,.11,6),z);
    await at(e.patrolCenter[2]+9);
    await page.waitForTimeout(450);
    assert.equal(await page.evaluate(()=>window.__worldPerf.sanctuaryId),id);
    await at(e.patrolCenter[2]+4);
    const target=page.locator('.world__target-bar').filter({hasText:e.name});
    await target.waitFor();
    await page.waitForTimeout(350);
    await target.getByRole('button',{name:'迎战'}).click();
    const duel=page.getByRole('dialog',{name:'精灵对战'});
    if(turns)await duel.waitFor();
    else await waitAction(page,{enemyId:e.id});
    for(const [width,height] of [[1920,1080],[844,390],[667,375],[390,844],[320,640],[568,320]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(540);
      const data=await page.evaluate(({enemyId,turns})=>{
        if(document.querySelector('.world__perf-note'))throw Error('Performance hint obscures battle');
        const {scene,camera}=window.roomFrame;
        // The same scene contains an inactive field unit with the same ID.
        const arena=scene.getObjectByName('action-fighters')?.getObjectByName('arena-foe');
        const unit=(turns?scene:arena)?.getObjectByName(enemyId);
        if(!unit)throw Error('Missing guardian '+enemyId);
        for(let p=unit;p;p=p.parent)if(!p.visible)throw Error('Hidden guardian '+enemyId);
        if(!turns) {
          const s=window.__worldPerf?.actionState;
          const dialog=document.querySelector('dialog.action-hud:modal');
          if(!s || s.foe.team[s.foe.active].id!==enemyId || arena.userData.active!==s.foe.active ||
            dialog?.dataset.status!=='live' || dialog.dataset.targetId!==enemyId)throw Error('Inactive arena');
        }
        const gem=unit.getObjectByName('guardian-heart');
        const v=unit.position.clone();
        const border=document.querySelector(turns?'.duel__rival':'.ah-vitals[data-side=foe]').getBoundingClientRect();
        const commands=document.querySelector(turns?'.duel__commands':'.ah-skills').getBoundingClientRect();
        const controls=turns?[]:[...document.querySelectorAll('.ah-vitals,.ah-arena [data-action]')]
          .filter(n=>n.checkVisibility({visibilityProperty:true})).map(n=>n.getBoundingClientRect());
        if(!turns && controls.length<8)throw Error('Missing arena controls');
        let top=Infinity,bottom=-Infinity,left=Infinity,right=-Infinity,meshes=0,triangles=0,collisions=0;
        const pose=[];
        unit.traverseVisible(m=>{
          if(!m.isMesh || m.name==='guardian-contact')return;
          meshes++;
          pose.push(m.rotation.x,m.rotation.y,m.rotation.z);
          const pos=m.geometry.attributes.position;
          triangles+=(m.geometry.index?.count??pos.count)/3;
          for(let i=0;i<pos.count;i++) {
            v.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).project(camera);
            const x=(v.x+1)*innerWidth/2, y=(1-v.y)*innerHeight/2;
            if(!Number.isFinite(x+y))throw Error('Non-finite vertex');
            const hit=turns ? y>=commands.top || (x>=border.left && x<=border.right && y<=border.bottom) :
              controls.some(r=>x>=r.left && x<=r.right && y>=r.top && y<=r.bottom);
            if(hit || x<0 || x>innerWidth || y<0 || y>innerHeight || v.z < -1 || v.z > 1)collisions++;
            top=Math.min(y,top);bottom=Math.max(y,bottom);left=Math.min(x,left);right=Math.max(x,right);
          }
        });
        return {heart:!!gem,meshes,triangles,pose,collisions,controls:controls.length,
          margins:[top-border.bottom,commands.top-bottom,left,innerWidth-right].map(Math.round)};
      },{enemyId:e.id,turns});
      report.views.push({id,width,height,...data});
      console.log(id,width,data.meshes,data.triangles,data.margins,data.collisions);
    }
    if(turns){
      await duel.getByRole('button',{name:'撤离',exact:true}).click();
      await duel.getByRole('button',{name:'撤离战斗'}).click();
      await duel.waitFor({state:'hidden'});
    }else await fleeAction(page);
    await page.getByRole('button',{name:'返回群岛',exact:true}).first().click();
    await page.waitForFunction(()=>!window.__worldPerf.sanctuaryId);
    report.exits.push(id);
  }
  for (const {id} of rooms) {
    const poses=report.views.filter(v=>v.id===id).map(v=>JSON.stringify(v.pose));
    assert.ok(new Set(poses).size>1,id+' joints did not move');
  }
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.exits,rooms.map(r=>r.id));
  assert.equal(report.views.length,rooms.length*6);
  assert.ok(report.views.every(v=>v.heart && v.meshes>1 && !v.collisions));
} catch(e) {
  report.failure=String(e);
  console.log(report.failure.slice(0,380));
  process.exitCode=1;
} finally {
  await writeFile(join(out,'guardians.json'),JSON.stringify(report,null,2));
  await browser.close();
}

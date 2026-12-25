// Exercise real skill geometry without a GPU before composition / camera review.
import {createServer} from 'vite';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
try {
  const {SkillTrails}=await vite.ssrLoadModule('/src/world/combat/SkillTrails.ts');
  const trail=new SkillTrails();
  const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
  camera.position.set(432,34,-66);
  camera.lookAt(441,32,-68);
  camera.updateMatrixWorld();
  const p=new THREE.Vector3(428,31,-60), f=new THREE.Vector3(440,33,-70);
  let max=0,frames=0;
  const hashes=new Set();
  const geometry=trail.mesh.geometry, ink=geometry.attributes.ink;
  for(const element of ['风','潮','岩'])for(const skill of ['pulse','signature','resonance','shelter','swap','counter','guarded']){
    const source=skill==='swap'?'swap':['counter','guarded'].includes(skill)?'foe':'pet';
    const beat={source,skill,guarded:skill==='guarded',state:{active:0,team:[{element}],foe:{element}}};
    for(const reduced of [true,false]){
      let last;
      for(let i=0;i<=40;i++){
        trail.draw(beat,p,f,camera,5.8,i/40,reduced);
        frames++;
        if(i===40) { assert.equal(trail.mesh.visible,false);continue; }
        const n=geometry.drawRange.count;
        assert.ok(n>0 && n%3===0 && n<=ink.count);
        max=Math.max(max,n);
        const a=ink.data.array.subarray(0,n*8);
        assert.ok(a.every(Number.isFinite));
        if(reduced && i<26) {
          if(last) assert.ok(a.every((v,index)=>v===last[index]));
          last=a.slice();
        }
        if(!reduced && i===12 && skill==='signature') hashes.add(a.join(','));
      }
    }
  }
  assert.equal(hashes.size,3);
  let disposed=0;
  trail.mesh.material.addEventListener('dispose',()=>disposed++);
  geometry.addEventListener('dispose',()=>disposed++);
  trail.dispose();
  assert.equal(disposed,2);
  const report={frames,max,capacity:ink.count,distinct:hashes.size,disposed};
  console.log(report);
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(report,null,2));
} finally {await vite.close();}

// Compare both actual grove buffers against fixed doors in the travel catalogue.
// Use the final triangulated terrain, including the alternate grid on touch devices.
import { createServer } from 'vite';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const doors = JSON.parse(await readFile('src/world/rpg/sanctuaryContent.json','utf8'));
assert.ok(doors.length >= 4);
const out = process.argv[2];
assert.ok(out, 'portal-groves.mjs OUTPUT.json');
const vite = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false, appType:'custom', optimizeDeps:{noDiscovery:true,include:[]}});
const load = name => vite.ssrLoadModule('/src/world/render/'+name+'.ts');
const results = [];
try {
  const {MacroContinentTerrain,PineAndCrystalGroves} = await load('macroTerrain');
  const {computeLook} = await load('look');
  const {renderedGround} = await load('renderedGround');
  globalThis.window = new EventTarget();
  globalThis.document = {createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
  })})};
  for (const compact of [false,true]) {
    const terrain = new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const ground = renderedGround(terrain.group);
    const before = new PineAndCrystalGroves(compact,[],ground);
    const after = new PineAndCrystalGroves(compact,[],ground,doors);
    const moved = [];
    assert.ok(before.crowns.length>0);
    assert.equal(before.crowns.length,after.crowns.length);
    for (const [i,p] of after.crowns.entries()) {
      const old = before.crowns[i];
      assert.equal(old.s,p.s);
      assert.equal(old.yaw,p.yaw);
      if (p.x!==old.x || p.z!==old.z) {
        const gap = p.y-ground(p.x,p.z);
        moved.push({i,from:[old.x,old.z],to:[p.x,p.z],gap});
      }
    }
    // Sweep a camera from the threshold through the normal return position.
    // Sample the segment independently of the projection used by placement.
    const lanes = doors.map(({id,entryX,entryZ,entryYaw})=>{
      const gap = t=>{
        let d = Infinity;
        for(let i=0;i<=60;i++){
          const x=entryX+Math.sin(entryYaw)*i/4, z=entryZ+Math.cos(entryYaw)*i/4;
          d=Math.min(d,Math.hypot(t.x-x,t.z-z)-t.s*5.3);
        }
        return d;
      };
      const nearest = forest=> Math.min(...forest.crowns.map(gap));
      return {id,before:nearest(before),after:nearest(after)};
    });
    results.push({compact,count:after.crowns.length,lanes,moved});
    before.dispose();
    after.dispose();
    terrain.dispose();
  }
  await writeFile(out,JSON.stringify(results,null,2)+'\n');
  for(const {count,moved,lanes,compact} of results){
    console.log({compact,count,moved:moved.length,lanes});
    assert.ok(lanes.every(l=>l.after>=1.6),'canopy screens a door');
    assert.ok(moved.every(t=>t.gap <= .001 && t.gap >= -.851),'relocated trunk off terrain');
    assert.ok(!lanes.some(l=>l.before<1.6) || moved.length>0);
  }
} finally {
  await vite.close();
}

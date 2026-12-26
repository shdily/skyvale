// Independent of WebGL. Verify player clearance and cast rays against both
// geometry settings so that scenery edits cannot silently move the stairs.
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
try {
  const { HighCastle }=await vite.ssrLoadModule('/world/render/HighCastle.ts');
  const { CASTLE, SIDES, WALLS, BAYS, TOWERS, GATES, LAMPS, GARDEN, TREES, FLOWER_BEDS,
    STAIR, DAIS, PAVING, NAVE, THRONE, highCastleFloor, hitsHighCastle, highCastleRoof }=
    await vite.ssrLoadModule('/world/render/highCastleLayout.ts');
  const {x:X,y:Y,z:Z}=CASTLE;
  const { ARCHES, BASTIONS, HOUSES, CITY_WALLS, HALLS, hallPortal,
    NORTH, SOUTH, RAMPART, SKY, CONSERVATORY, TILT_YARD }=
    await vite.ssrLoadModule('/world/render/royalParcels.ts');
  const {courtiers,citizenAt}=await vite.ssrLoadModule('/world/render/citizens.ts');
  const hit=(x,z,y,margin=.4)=>hitsHighCastle(X+x,Z+z,margin,y===undefined?undefined:y+Y);
  const roof=(x,z)=>highCastleRoof(X+x,Z+z,.4)-Y;
  const floor=(x,z)=>highCastleFloor(X+x,Z+z);
  assert.equal(highCastleFloor(0,0),undefined);
  assert.equal(highCastleRoof(0,0,1),-Infinity);
  assert.equal(hitsHighCastle(0,0,.4),false);
  assert.equal(roof(0,22),-Infinity);
  for(const t of TOWERS) {
    assert.ok(hit(t.x,t.z));
    assert.ok(roof(t.x,t.z)>=t.top);
    assert.ok(!hit(t.x,t.z,roof(t.x,t.z)+1));
  }
  for(const {x,z,h,w,d} of WALLS) {
    // The rear and side walls meet towers at their centres. Probe the
    // curtain between towers as well as the taller shared footprint.
    assert.ok(hit(x,z));
    assert.ok(!hit(x,z,roof(x,z)+1));
    let clear=0;
    for(let t=-.41;t<=.41;t+=.04){
      const a=x+(w>d?w*t:0), b=z+(d>w?d*t:0);
      if(TOWERS.some(q=>Math.hypot(q.x-a,q.z-b)<=q.r+1.41))continue;
      assert.ok(hit(a,b) && !hit(a,b,h+4),'wall probe '+[a,b]);
      clear++;
    }
    assert.ok(clear>1);
  }
  for(const gate of GATES) {
    assert.ok(!hit(0,gate.z,6));
    assert.ok(hit(0,gate.z,gate.spring+gate.rise+.2));
    assert.ok(hit(gate.radius-.2,gate.z));
    assert.ok(roof(0,gate.z)>=gate.top);
  }
  for(const sign of SIDES) {
    for(const z of BAYS) assert.ok(hit(12.5*sign,z));
    for(const z of LAMPS) assert.ok(hit(7.8*sign,z));
    for(const [x,z] of TREES) assert.ok(hit(sign*x,z));
    assert.ok(hit(sign*GARDEN.x,GARDEN.z));
    for(const bed of FLOWER_BEDS) {
      const x=sign*bed.x,z=bed.z;
      assert.ok(hit(x,z)&&hit(x,z,1.1)&&roof(x,z)>=bed.top-.001);
      assert.ok(!hit(5.6*sign,z),'entry lane narrowed by flowers');
      for(const t of TOWERS) {
        const dx=Math.max(0,Math.abs(x-t.x)-bed.width/2);
        const dz=Math.max(0,Math.abs(z-t.z)-bed.depth/2);
        assert.ok(Math.hypot(dx,dz)>t.r+1,'planter intersects tower footing');
      }
    }
    for(let x=5;x<=15;x+=.25) assert.ok(!hit(x*sign,27),'blocked fountain path');
    for(const [x,z] of [[4,58],[4,25],[5,-23]]) assert.ok(!hit(sign*x,z));
  }
  assert.ok(hit(0,-42));
  assert.ok(!hit(0,-15.5,6));
  assert.ok(hit(0,-15.5,16));
  assert.equal(floor(0,58),Y+PAVING);
  assert.equal(floor(0,-10),Y+NAVE);
  assert.ok(Math.abs(floor(0,-37)-(Y+THRONE))<1e-6);
  for(const x of [-4,0,4]) {
    let last=floor(x,65);
    for(let z=65;z>=-37;z-=.125) {
      const height=floor(x,z);
      assert.ok(Number.isFinite(height)&&height>=last&&height-last<=.21,'step at '+[x,z]);
      assert.ok(!hit(x,z)&&!hit(x,z,height-Y+1.72),'blocked at '+[x,z]);
      last=height;
    }
  }
  // Flood the walled city from the south gate. Never leave the wall bounds
  // to reach a different street through the back of another gate.
  const width=4*RAMPART+1;
  const key=(x,z)=>2*(z-NORTH)*width+2*(x+RAMPART);
  const seen=new Set([key(0,SOUTH)]),todo=[[0,SOUTH]],talk=new Set();
  const blocked=(x,z)=>hit(x,z,undefined,.45)||
    courtiers.some(p=>(p.x-X-x)**2+(p.z-Z-z)**2<.89**2);
  assert.ok(!blocked(0,SOUTH));
  for(const [x,z] of todo){
    const npc=citizenAt(x+X,z+Z);
    if(npc)talk.add(npc.id);
    for(const [u,v] of [[x-.5,z],[x+.5,z],[x,z-.5],[x,z+.5]]){
      if(Math.abs(u)>RAMPART||v<NORTH||v>SOUTH||seen.has(key(u,v))||blocked(u,v))continue;
      seen.add(key(u,v));
      todo.push([u,v]);
    }
  }
  assert.equal(courtiers.length,24);
  for(const p of courtiers){
    assert.ok(!hitsHighCastle(p.x,p.z,.44),p.name+' overlaps scenery');
    assert.ok(talk.has(p.id),'cannot approach '+p.name);
  }
  const gates=[...ARCHES,...HALLS.map(hallPortal)];
  for(const g of gates){
    assert.ok(seen.has(key(g.x,g.z)),'unreachable gate '+[g.x,g.z]);
    assert.ok(hit(g.x,g.z,g.spring+g.rise+.2)&&roof(g.x,g.z)>=g.height);
    for(let t=-g.depth/2;t<=g.depth/2;t+=.25){
      const u=g.x+(g.side?t:0),v=g.z+(g.side?0:t);
      assert.ok(!blocked(u,v)&&!hit(u,v,1.8),'gate blocked '+[u,v]);
    }
  }
  for(const {x,z} of [...HALLS,SKY,CONSERVATORY,TILT_YARD])
    assert.ok(seen.has(key(x,z)),'unreachable centre '+[x,z]);
  for(const {x,z,h} of [...BASTIONS,...HOUSES,...CITY_WALLS])
    assert.ok(hit(x,z)&&roof(x,z)>=h,'missing structure '+[x,z]);
  console.log({cells:seen.size,residents:talk.size,gates:gates.length});
  for(const compact of [true,false]) {
    const castle=new HighCastle(compact);
    castle.group.updateMatrixWorld();
    let draws=0,triangles=0,disposed=0,keepDraws=0,keepTriangles=0;
    castle.group.traverse(o=>{
      if(!o.isMesh) return;
      draws++;
      const g=o.geometry;
      const count=g.index.count*(o.count??1)/3;
      triangles+=count;
      if(!o.name.startsWith('王都·')){
        keepDraws++;
        keepTriangles+=count;
      }
      g.addEventListener('dispose',()=>disposed++);
      for(const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
      if(o.isInstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite));
      const normal=g.attributes.normal;
      for(let i=0;i<normal.count;i++)
        assert.ok(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))>.99,o.name+' zero normal');
    });
    const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,2);
    const compare=(x,z)=>{
      const y=floor(x,z);
      ray.ray.origin.set(x+X,y+1,Z+z);
      const point=ray.intersectObject(castle.group,true)[0]?.point;
      assert.ok(point && Math.abs(point.y-y)<.06,'floor mismatch '+[x,z,y,point?.y]);
    };
    for(const z of [64,46,33,27,15,2,-3,-12,-29,-36]) compare(0,z);
    for(const bed of FLOWER_BEDS) for(const sign of SIDES) {
      ray.ray.origin.set(X+bed.x*sign,Y+2,Z+bed.z);
      const top=ray.intersectObject(castle.group,true)[0]?.point.y;
      assert.ok(top>=Y+.68 && top<=Y+bed.top,'flower bed missing or exceeds clearance');
    }
    for(const stair of [STAIR,DAIS]) for(let i=0;i<stair.count;i++) {
      compare(0,stair.start-stair.tread*(i+.5));
      compare(stair.half-stair.tread*(i+.5),stair.start-stair.count*stair.tread-1);
    }
    // Preserve the keep's original envelope. The outer city adds thirteen
    // pairs of silhouettes and detail, paving and a moving orrery.
    console.log({compact,draws,triangles,keepDraws,keepTriangles});
    assert.ok(keepDraws<=8 && keepTriangles<=(compact?47000:65000));
    assert.ok(draws-keepDraws<=28 && triangles-keepTriangles<=(compact?145000:185000));
    // The outer squares have brass inlays above the walking plane. Check
    // both the actual paving and the raised centre of each medallion.
    for(const {x,z} of [...HALLS,SKY,CONSERVATORY,TILT_YARD]){
      compare(x+3,z);
      const y=floor(x,z);
      ray.ray.origin.set(X+x,y+1,Z+z);
      const top=ray.intersectObject(castle.group,true)[0]?.point.y;
      assert.ok(top>y+.05 && top<y+.07,'medallion missing or too high '+[x,z]);
    }
    const stars=castle.group.getObjectByName('王都·流转星轨');
    const hall=castle.group.getObjectByName('王都·星辉圣堂·细部');
    const initial=stars.rotation.y;
    castle.update(0,new Vector3(X,Y,Z+SOUTH));
    assert.equal(stars.rotation.y,initial);
    assert.equal(hall.visible,false);
    castle.update(.5,new Vector3(X,Y,Z+NORTH));
    assert.notEqual(stars.rotation.y,initial);
    assert.equal(hall.visible,true);
    castle.dispose();
    assert.equal(disposed,draws);
    assert.equal(castle.group.children.length,0);
  }
} finally {
  await vite.close();
}

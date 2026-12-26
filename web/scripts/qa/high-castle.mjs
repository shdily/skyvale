// Independent of WebGL. Verify player clearance and cast rays against both
// geometry settings so that scenery edits cannot silently move the stairs.
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
try {
  const { HighCastle }=await vite.ssrLoadModule('/world/render/HighCastle.ts');
  const { CASTLE, SIDES, WALLS, BAYS, TOWERS, GATES, LAMPS, GARDEN, TREES,
    STAIR, DAIS, PAVING, NAVE, THRONE, highCastleFloor, hitsHighCastle, highCastleRoof }=
    await vite.ssrLoadModule('/world/render/highCastleLayout.ts');
  const {x:X,y:Y,z:Z}=CASTLE;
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
    const a=x+(w>d?w*.25:0), b=z+(d>w?d*.25:0);
    assert.ok(hit(a,b) && !hit(a,b,h+4));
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
  for(const compact of [true,false]) {
    const castle=new HighCastle(compact);
    castle.group.updateMatrixWorld();
    let draws=0,triangles=0,disposed=0;
    castle.group.traverse(o=>{
      if(!o.isMesh) return;
      draws++;
      const g=o.geometry;
      triangles+=g.index.count*(o.count??1)/3;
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
    for(const z of [64,46,33,15,2,-3,-12,-29,-36]) compare(0,z);
    for(const stair of [STAIR,DAIS]) for(let i=0;i<stair.count;i++) {
      compare(0,stair.start-stair.tread*(i+.5));
      compare(stair.half-stair.tread*(i+.5),stair.start-stair.count*stair.tread-1);
    }
    assert.ok(draws<=8 && triangles<=(compact?47000:65000));
    console.log({compact,draws,triangles});
    castle.dispose();
    assert.equal(disposed,draws);
    assert.equal(castle.group.children.length,0);
  }
} finally {
  await vite.close();
}

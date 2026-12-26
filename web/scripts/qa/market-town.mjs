// Check the public street and both shop interiors independently of WebGL.
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
try {
  const { MarketTown }=await vite.ssrLoadModule('/world/render/MarketTown.ts');
  const { MARKET, SHOPS, STALLS, TEA_POSTS, LINDENS, FESTOONS, marketFloor, marketRoof, hitsMarket }=
    await vite.ssrLoadModule('/world/render/marketLayout.ts');
  const { merchants, citizenAt, citizenObstacles }=await vite.ssrLoadModule('/world/render/citizens.ts');
  const { x:X, y:Y, z:Z, halfX, halfZ }=MARKET;
  const hit=(x,z,y)=>hitsMarket(x+X,z+Z,.45,y===undefined?undefined:y+Y);
  const roof=(x,z)=>marketRoof(x+X,z+Z,.45)-Y;
  const blocked=(x,z)=>hit(x,z)||citizenObstacles.some(p=>
    (p.x-X-x)**2+(p.z-Z-z)**2 < (p.radius+.45)**2);
  assert.equal(marketFloor(0,0),undefined);
  assert.equal(marketRoof(0,0,.45),-Infinity);
  assert.equal(hitsMarket(0,0,.45),false);
  for(const x of [-halfX,halfX])for(const z of [-halfZ,halfZ])
    assert.equal(marketFloor(X+x,Z+z),Y);
  for(const z of [-2.5,0,2.5])for(let x=-halfX;x<=halfX;x+=.125)
    assert.ok(!blocked(x,z)&&!hit(x,z,1.8),'street blocked at '+[x,z]);
  for(const [x,z] of [...LINDENS,...TEA_POSTS,[43,6.1],[43,-6.1],[0,-24],[0,9.7],[-32,32]])
    assert.ok(hit(x,z),'missing solid at '+[x,z]);
  for(const x of FESTOONS) {
    assert.ok(hit(x,6.3)&&hit(x,-6.3)&&hit(x,0,6));
    assert.ok(!hit(x,0,2)&&roof(x,0)>=7.95);
  }
  assert.ok(roof(43,0)>13&&hit(43,0,8)&&!hit(43,0,4));
  assert.ok(roof(0,-24)>=32);
  assert.ok(!hit(3,22)&&hit(3,22,6)&&roof(3,22)>11);
  assert.ok(!hit(-37,28.68)&&hit(-37,28.68,8));

  // Flood from the east gate with the same radius and resident exclusions as
  // the player. A free cell behind a counter alone does not prove access.
  const stride=4*halfX+1;
  const key=(x,z)=>(z+halfZ)*2*stride+(x+halfX)*2;
  const seen=new Set([key(halfX,0)]), queue=[[halfX,0]], talk=new Set();
  for(const [x,z] of queue) {
    const resident=citizenAt(X+x,Z+z);
    if(resident)talk.add(resident.id);
    for(const [u,v] of [[x-.5,z],[x+.5,z],[x,z-.5],[x,z+.5]]) {
      if(Math.abs(u)>halfX||Math.abs(v)>halfZ||seen.has(key(u,v))||blocked(u,v))continue;
      seen.add(key(u,v));
      queue.push([u,v]);
    }
  }
  assert.equal(merchants.length,18);
  for(const p of merchants) {
    assert.ok(!hitsMarket(p.x,p.z,.44),p.name+' overlaps scenery');
    assert.ok(talk.has(p.id),'unreachable '+p.name);
  }
  for(const {x,z,style,h,w,d} of SHOPS) {
    const inside=style==='arcade';
    assert.equal(hit(x,z),!inside,style);
    if(inside)assert.ok(seen.has(key(x,z)),'gallery entrance '+[x,z]);
    assert.ok(hit(x,z+Math.sign(z)*d/2)&&hit(x+w/2,z)&&hit(x-w/2,z));
    assert.ok(hit(x,z,h)&&roof(x,z)>h&&!hit(x,z,roof(x,z)+1));
  }
  for(const {x,z} of STALLS) {
    const f=-Math.sign(z);
    assert.ok(!hit(x,z)&&hit(x,z,4)&&roof(x,z)>4.62);
    assert.ok(hit(x,z+1.16*f)&&hit(x-2.87,z-1.87)&&hit(x+2.87,z+1.87));
    const p=merchants.find(person=>person.x===x+X&&Math.abs(person.z-z-Z)<1);
    if(p) {
      assert.ok(seen.has(key(x,z+f*2.5)));
      assert.equal(citizenAt(X+x,Z+z+f*2.5),p,p.name+' across counter');
    }
  }
  for(const compact of [true,false]) {
    const town=new MarketTown(compact);
    const rotor=town.group.getObjectByName('风帆'), angle=rotor.rotation.z;
    town.update(0);
    assert.equal(rotor.rotation.z,angle);
    town.update(.5);
    assert.notEqual(rotor.rotation.z,angle);
    town.group.updateMatrixWorld(true);
    const point=new Vector3(), materials=new Set();
    let disposed=0,released=0,triangles=0,draws=0;
    for(const part of town.group.children) {
      const g=part.geometry;
      draws++;
      triangles+=g.index.count/3;
      g.addEventListener('dispose',()=>disposed++);
      materials.add(part.material);
      const {position,normal,pigment}=g.attributes;
      assert.ok(pigment.count===position.count&&normal.count===position.count);
      assert.ok(g.index.array.every(index=>index<position.count));
      for(let i=0;i<position.count;i++) {
        point.fromBufferAttribute(position,i).applyMatrix4(part.matrixWorld);
        const {x,y,z}=point;
        assert.ok(Number.isFinite(x+y+z));
        assert.ok(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))>.99);
        if(y<=Y+.07)continue; // paving and rugs
        // Check overhangs and hanging objects against the lens and flight
        // envelopes, including the spire, awning poles and dormer eaves.
        assert.ok(marketRoof(x,z,.1)>=y,part.name+' above flight clearance at '+point.toArray());
        assert.ok(hitsMarket(x,z,.1,y),part.name+' lens clips at '+point.toArray());
        if(y<Y+2.2)assert.ok(hitsMarket(x,z,.1),part.name+' walk-through at '+point.toArray());
      }
    }
    for(const material of materials)material.addEventListener('dispose',()=>released++);
    const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,2);
    for(const [x,z] of [[-47,0],[43,0],[0,0],[0,-14],[3,22],...SHOPS.filter(b=>b.style==='arcade').map(b=>[b.x,b.z])]) {
      ray.ray.origin.set(x+X,Y+1,z+Z);
      const y=ray.intersectObject(town.group,true)[0]?.point.y;
      assert.ok(Math.abs(y-marketFloor(X+x,Z+z))<.05,'pavement height at '+[x,z]);
    }
    assert.ok(draws<=18&&triangles<=(compact?48000:64000));
    town.dispose();
    assert.equal(disposed,draws);
    assert.equal(released,materials.size);
    assert.equal(town.group.children.length,0);
    console.log({compact,draws,triangles,reachableCells:seen.size,conversations:talk.size});
  }
} finally {
  await vite.close();
}

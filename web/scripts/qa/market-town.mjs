// Check the public street and each open building independently of WebGL.
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
try {
  const { MarketTown }=await vite.ssrLoadModule('/world/render/MarketTown.ts');
  const { MARKET, TOWN_BOUNDS, MARKET_PEOPLE, TOWN_NEIGHBORS, SHOPS, STALLS, TEA_POSTS, LINDENS, FESTOONS, stallSign, marketFloor, marketRoof, hitsMarket }=
    await vite.ssrLoadModule('/world/render/marketLayout.ts');
  const { merchants, citizenAt, citizenObstacles }=await vite.ssrLoadModule('/world/render/citizens.ts');
  const { SPRING_FRAMES, TOWN_HOUSES, BRIDGES, bridgeMin, bridgeMax, bridgeRise }=
    await vite.ssrLoadModule('/world/render/townPlan.ts');
  const { minX,maxX,minZ,maxZ }=TOWN_BOUNDS;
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
  for(const z of [-2.5,0,2.5])for(let x=minX;x<=maxX;x+=.125)
    assert.ok(!blocked(x,z)&&!hit(x,z,1.8),'street blocked at '+[x,z]);
  for(const [x,z] of [...LINDENS,...TEA_POSTS,[43,6.1],[43,-6.1],[0,-24],[0,9.7],[-32,32]])
    assert.ok(hit(x,z),'missing solid at '+[x,z]);
  for(const x of FESTOONS) {
    assert.ok(hit(x,6.3)&&hit(x,-6.3)&&hit(x,0,6));
    assert.ok(!hit(x,0,2)&&roof(x,0)>=7.95);
  }
  for(const x of SPRING_FRAMES) {
    assert.ok(hit(x,5.75)&&hit(x,-5.75)&&hit(x,0,7));
    assert.ok(!blocked(x,0)&&!hit(x,0,2)&&roof(x,0)>=8.4);
  }
  assert.ok(roof(43,0)>13&&hit(43,0,8)&&!hit(43,0,4));
  assert.ok(roof(0,-24)>=32);
  assert.ok(!hit(3,22)&&hit(3,22,6)&&roof(3,22)>11);
  assert.ok(!hit(-37,28.68)&&hit(-37,28.68,8));

  // Flood from the east gate with the same radius and resident exclusions as
  // the player. A free cell behind a counter alone does not prove access.
  const stride=2*(maxX-minX)+1;
  const key=(x,z)=>(z-minZ)*2*stride+(x-minX)*2;
  const seen=new Set([key(maxX,0)]), queue=[[maxX,0]], talk=new Set();
  for(const [x,z] of queue) {
    const resident=citizenAt(X+x,Z+z);
    if(resident)talk.add(resident.id);
    for(const [u,v] of [[x-.5,z],[x+.5,z],[x,z-.5],[x,z+.5]]) {
      if(u<minX||u>maxX||v<minZ||v>maxZ||seen.has(key(u,v))||blocked(u,v))continue;
      seen.add(key(u,v));
      queue.push([u,v]);
    }
  }
  assert.equal(MARKET_PEOPLE.length,18);
  assert.equal(TOWN_NEIGHBORS.length,20);
  assert.equal(merchants.length,MARKET_PEOPLE.length+TOWN_NEIGHBORS.length);
  assert.equal(TOWN_HOUSES.length,20);
  for(const {x,z,w,d,h} of TOWN_HOUSES) {
    assert.ok(hit(x,z)&&hit(x+w*.49,z)&&hit(x,z+d*.49),'missing house '+[x,z]);
    assert.ok(hit(x,z,h)&&roof(x,z)>h,'missing roof '+[x,z]);
  }
  for(const [x,z] of [[-135,-40],[-82,-27],[61,-20],[-135,29],[-82,40],[-56,75],[0,61],[-132,-16.5],
    [-79,-20.5],[-135,14],[-79,18],[61,-9.5],[12,-44]])
    assert.ok(seen.has(key(x,z)),'blocked activity or entrance '+[x,z]);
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
  for(const cart of STALLS) {
    const {x,z}=cart,sign=stallSign(cart);
    const f=-Math.sign(z);
    assert.ok(!hit(sign.x,sign.z)&&!hit(sign.x,sign.z,1.78),'sign obstructs a shopper');
    assert.ok(hit(sign.x,sign.z,sign.y)&&roof(sign.x,sign.z)>=sign.y+.6,'unprotected sign');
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
    const wheel=town.group.getObjectByName('染溪水车'), wheelAngle=wheel.rotation.z;
    const clock=town.group.getObjectByName('钟楼指针');
    const hands=clock.geometry.attributes.position, initial=hands.array.slice();
    town.update(0);
    assert.equal(rotor.rotation.z,angle);
    assert.equal(wheel.rotation.z,wheelAngle);
    assert.deepEqual(hands.array,initial,'clock should stop when motion is reduced');
    town.update(.5);
    assert.notEqual(rotor.rotation.z,angle);
    assert.notEqual(wheel.rotation.z,wheelAngle);
    assert.notDeepEqual(hands.array,initial);
    const sweep=hands.array.slice(-48);
    town.update(59.5);
    assert.deepEqual(hands.array.slice(-48),initial.slice(-48),'one full sweep per minute');
    assert.notDeepEqual(hands.array.slice(0,48),initial.slice(0,48),'hour hand should advance');
    assert.notDeepEqual(sweep,initial.slice(-48));
    town.group.updateMatrixWorld(true);
    const point=new Vector3(), materials=new Set();
    let disposed=0,released=0,triangles=0,draws=0;
    let oldDraws=0,oldTriangles=0;
    for(const part of town.group.children) {
      const g=part.geometry;
      draws++;
      triangles+=g.index.count/3;
      if(!part.userData.quarter) {
        oldDraws++;
        oldTriangles+=g.index.count/3;
      }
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
        // The walking surface rises above the canal and its water lilies.
        // Only decking, inlays and objects below the traveller's feet are exempt.
        const floor=marketFloor(x,z)??Y;
        if(y<=floor+.07)continue;
        // Check overhangs and hanging objects against the lens and flight
        // envelopes, including the spire, awning poles and dormer eaves.
        assert.ok(marketRoof(x,z,.1)>=y,part.name+' above flight clearance at '+point.toArray());
        assert.ok(hitsMarket(x,z,.1,y),part.name+' lens clips at '+point.toArray());
        if(y<floor+2.2)assert.ok(hitsMarket(x,z,.1),part.name+' walk-through at '+point.toArray());
      }
    }
    for(const material of materials)material.addEventListener('dispose',()=>released++);
    const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,2);
    // Check each spring frame against its actual rendered crossbar and
    // posts too. An empty reserved collision box must not pass the test.
    for(const x of SPRING_FRAMES)for(const z of [-5.75,0,5.75]) {
      ray.ray.origin.set(X+x,Y+9,Z+z);
      const meshY=ray.intersectObject(town.group,true)[0]?.point.y;
      assert.ok(meshY>=Y+(z?8:7)&&meshY<=roof(x,z)+Y,'spring frame '+[x,z,meshY]);
    }
    for(const [x,z] of [[-47,0],[43,0],[0,0],[0,-14],[3,22],...SHOPS.filter(b=>b.style==='arcade').map(b=>[b.x,b.z])]) {
      ray.ray.origin.set(x+X,Y+1,z+Z);
      const y=ray.intersectObject(town.group,true)[0]?.point.y;
      assert.ok(Math.abs(y-marketFloor(X+x,Z+z))<.05,'pavement height at '+[x,z]);
    }
    for(const {x,w} of BRIDGES)for(let z=bridgeMin;z<=bridgeMax;z+=.5) {
      const floor=Y+bridgeRise(z);
      assert.equal(marketFloor(X+x,Z+z),floor);
      assert.ok(seen.has(key(x,z))&&!blocked(x,z),'blocked bridge deck '+[x,z]);
      assert.ok(hit(x-w/2,z)&&hit(x+w/2,z),'missing bridge railing '+[x,z]);
      ray.ray.origin.set(X+x,floor+1,Z+z);
      const meshY=ray.intersectObject(town.group,true)[0]?.point.y;
      assert.ok(Math.abs(meshY-floor)<.025,'bridge height '+[x,z,meshY,floor]);
    }
    // Keep the original bell-tower market budget intact. The new sections
    // include a separate inlay batch per district, culled outside town.
    assert.ok(oldDraws<=18&&oldTriangles<=(compact?48000:64000));
    assert.ok(draws-oldDraws<=42&&triangles-oldTriangles<=(compact?175000:195000));
    town.update(0,new Vector3(X+310,Y,Z));
    const culled=town.group.children.filter(p=>!p.visible);
    assert.ok(culled.length>=18&&culled.every(p=>p.userData.quarter));
    town.update(0,new Vector3(X-82,Y,Z-31));
    assert.ok(town.group.getObjectByName('远帆商会 · 细部').visible);
    town.dispose();
    assert.equal(disposed,draws);
    assert.equal(released,materials.size);
    assert.equal(town.group.children.length,0);
    console.log({compact,draws,triangles,oldDraws,oldTriangles,culled:culled.length,reachableCells:seen.size,conversations:talk.size});
  }
} finally {
  await vite.close();
}

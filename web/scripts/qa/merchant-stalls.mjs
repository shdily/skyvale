// Node 24+, no renderer, browser, worker, save files or running world required.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import {Mesh,PerspectiveCamera,Raycaster,Vector3} from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id,src));

globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const {MERCHANT_STALLS,MerchantStalls}=await load('render/MerchantStalls');
const {Craft,STONE}=await load('render/marketCraft');
const {stall}=await load('render/marketStalls');
const {StreetCrowd}=await load('render/streetCrowd');
const {merchants,courtiers,citizenAt,citizenObstacles}=await load('render/citizens');
const {CITY_VISITS,serviceFor}=await load('graph/cityGuide');
const {MARKET,STALLS,hitsMarket,marketRoof}=await load('render/marketLayout');
const {CASTLE,hitsHighCastle}=await load('render/highCastleLayout');
const {BAZAAR}=await load('render/royalParcels');
const {springObstacles}=await load('render/springTrail');
const {GroundTravelController}=await load('render/GroundTravelController');
const {sampleContinentHeight}=await load('render/macroTerrain');
const {TREASURE_SITES}=await load('rpg/treasureSites');
const {WILD_HABITATS}=await load('rpg/wildHabitats');
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
// An optional catalogue argument also allows testing an incoming set of goods.
const catalog=JSON.parse(readFileSync(process.argv[2]??new URL('world/state/shopContent.json',src),'utf8'));
assert.equal(new Set(MERCHANT_STALLS.map(s=>s.id)).size,MERCHANT_STALLS.length);
assert.deepEqual(new Set(MERCHANT_STALLS.map(s=>s.shopId)),new Set(['shop-camp','shop-herbs','shop-relic']));
for(const s of MERCHANT_STALLS) {
  const menu=catalog.shops.find(shop=>shop.id===s.shopId);
  assert.ok(menu?.entries.length>0&&s.name===menu.title,s.shopId+' needs a live catalogue entry');
}

const counters=[
  ...BAZAAR.map(b=>({x:CASTLE.x+b.x,z:CASTLE.z+b.z,w:1.96,d:.84,royal:true})),
  ...STALLS.map(cart=>({cart,x:MARKET.x+cart.x,z:MARKET.z+cart.z-Math.sign(cart.z)*1.16,
    front:-Math.sign(cart.z),w:2.645,d:.625,royal:false})),
];
function inBox(p,c) {
  const x=Math.abs(p.x-c.x),z=p.z-c.z;
  if(x<=c.w+.001&&Math.abs(z)<=c.d+.001)return true;
  if(c.royal)return false;
  const depth=Math.abs(z*c.front+1.16);
  const post=Math.abs(x-2.87)<=.151&&Math.abs(depth-1.87)<=.151;
  const awning=x<=3.471&&depth<=2.701&&p.y>=MARKET.y+3.04;
  return post||awning;
}
function edge(p,c) {
  const x=Math.abs(p.x-c.x),z=p.z-c.z;
  const counter=Math.hypot(Math.max(0,x-c.w),Math.max(0,Math.abs(z)-c.d));
  if(c.royal)return counter;
  return Math.min(counter,Math.hypot(Math.max(0,Math.abs(x-2.87)-.15),
    Math.max(0,Math.abs(Math.abs(z*c.front+1.16)-1.87)-.15)));
}

function makeActor(compact) {
  const actor=new GroundTravelController({camera:new PerspectiveCamera(49,16/9,.1,1500),domElement:new EventTarget(),
    reduceMotion:true,visibleGround:sampleContinentHeight});
  if(compact)actor.usePhoneCamera();
  actor.setExclusions([...citizenObstacles,...springObstacles]);
  return actor;
}
function walk(compact) {
  const actor=makeActor(compact);
  const ground=(x,z)=>actor.sampleVisualGround(x,z);
  const foot=(x,z)=>({x,y:ground(x,z),z});

  const shops=new MerchantStalls(ground,compact);
  const stats={compact,vertices:0,triangles:0,lit:0,draws:0,visits:0,frames:0};
  try {
    shops.group.updateMatrixWorld(true);
    checkModels(shops,stats);
    checkAisle(shops,stats);
    for(const s of MERCHANT_STALLS) {
      sightlines(s,compact,shops,ground);
      const {x,z,front,counterX,counterZ}=s;
      const center=foot(x,z),city=s.shopId==='shop-relic';
      assert.equal(shops.nearby(center),s);
      assert.equal(shops.nearby(foot(x,counterZ-front*1.55)),undefined,'behind stall');
      assert.equal(shops.nearby({...center,y:center.y+2.1}),undefined,'over shop');
      assert.equal(shops.nearby({...center,y:center.y-1.5}),undefined,'under shop');
      assert.equal(shops.nearby(foot(x+3.9,z)),undefined,'outside shop');
      assert.ok(!CITY_VISITS.some(o=>dist(s,o)<3.65));
      assert.ok(!TREASURE_SITES.some(o=>dist(s,o)<4.1));
      assert.ok(!WILD_HABITATS.some(o=>dist(s,o)<29));
      assert.equal(actor.restoreGroundPosition(x,counterZ,0),false,s.id+' hollow counter');
      assert.ok(actor.restoreGroundPosition(x,z,0),s.id+' blocked approach');
      assert.equal(shops.nearby(actor.getPlayerPosition()),s);
      shops.group.visible=false;
      assert.equal(shops.nearby(center),undefined,'hidden town');
      shops.group.visible=true;
      if(!city) {
        const vendor=citizenAt(counterX,z);
        assert.equal(vendor?.slot,s.shopId==='shop-herbs'?8:0);
        assert.equal(serviceFor(vendor),'shop');
        for(const side of [-.93,-.58,0,.58]) {
          const u=counterX+side*front;
          assert.ok(actor.restoreGroundPosition(u,z,0));
          assert.equal(shops.nearby(actor.getPlayerPosition()),undefined);
          assert.equal(citizenAt(u,z),vendor,'resident lost their greeting');
        }
        // The sales badge and the resident must remain two distinct targets,
        // even when the player walks all the way up to the counter.
        for(const depth of [1.09,1.1,1.34,1.77,1.86]){
          const v=counterZ+front*depth;
          assert.ok(actor.restoreGroundPosition(counterX,v,0));
          assert.equal(shops.nearby(actor.getPlayerPosition()),undefined);
          assert.equal(citizenAt(counterX,v),vendor);
          assert.ok(actor.restoreGroundPosition(x,v,0));
          assert.equal(shops.nearby(actor.getPlayerPosition()),s);
        }
        if(s.shopId==='shop-camp') {
          assert.ok(actor.restoreGroundPosition(-256,117.25,0));
          assert.equal(citizenAt(-256,117.25),vendor);
          assert.equal(shops.nearby(actor.getPlayerPosition()),undefined,'sales stole greeting');
        }
      }
      // A real approach, a stop against the furniture, and a retreat. Each
      // visit must resolve to the same object across frames and re-entry.
      for(const fps of [30,60]) {
        assert.ok(actor.restoreGroundPosition(x,z+front*3,front<0?Math.PI:0));
        assert.equal(shops.nearby(actor.getPlayerPosition()),undefined);
        actor.setMoveInput(0,1);
        let seen=false;
        for(let i=0;i<fps*1.5;i++) {
          actor.update(1/fps);
          const v=actor.getPlayerPosition(),pick=shops.nearby(v);
          if(pick||seen) {
            assert.equal(pick,s,s.id+' unstable direct sale');
            seen=true;
            stats.frames++;
          }
          assert.ok((v.z-counterZ)*front>=(city?1.275:1.06),s.id+' entered the cabinet');
        }
        assert.ok(seen,s.id+' failed to open');
        stats.visits++;
        actor.setMoveInput(0,-1);
        for(let i=0;i<fps*.66;i++)actor.update(1/fps);
        actor.setMoveInput(0,0);
        assert.equal(shops.nearby(actor.getPlayerPosition()),undefined,s.id+' failed to release');
      }
    }
  } finally {shops.dispose();actor.dispose();}
  assert.equal(shops.group.children.length,0);
  assert.equal(shops.nearby({x:-315,y:MARKET.y,z:130.5}),undefined);
  console.log(stats);
}

// Probe the same baked cart and shop mesh that sit between an eye and the
// merchant. The crest should be readable from a distance and the counter must
// leave a clear view at eye level, even when talking beside the sales spot.
function sightlines(s,compact,shops,ground) {
  const meshes=[];
  shops.group.traverse(node=>{if(node.isMesh)meshes.push(node);});
  const height=ground(s.x,s.z),royal=s.shopId==='shop-relic';
  let cart;
  if(!royal) {
    const c=new Craft(compact);
    stall(c,STALLS.find(p=>p.x+MARKET.x===s.counterX&&Math.abs(p.z+MARKET.z-s.counterZ)<1.17));
    cart=new Mesh(c.finish(),meshes[0].material);
    cart.position.set(MARKET.x,MARKET.y,MARKET.z);
    cart.updateMatrixWorld(true);
    meshes.push(cart);
  }
  const project=(from,to)=>{
    const direction=to.clone().sub(from);
    const ray=new Raycaster(from,direction.normalize(),0,to.distanceTo(from)+.15);
    return ray.intersectObjects(meshes,false)[0]?.point.distanceTo(to);
  };
  try {
    const crest=new Vector3(s.x,height+(royal?2.364:2.675),s.counterZ+(royal?-.383:s.front*.49));
    const eye=new Vector3(s.x,height+1.61,s.counterZ+s.front*5.4);
    assert.ok(project(eye,crest)<.21,s.id+' hidden insignia');
    if(royal)return;
    const vendor=citizenAt(s.counterX,s.z),face=new Vector3(vendor.x,vendor.y+1.73,vendor.z);
    for(const offset of [-.93,0,.93]) {
      eye.set(s.counterX+offset,height+1.61,s.z);
      assert.equal(project(eye,face),undefined,s.id+' obscured vendor');
    }
  } finally {cart?.geometry.dispose();}
}

// Both sides of each booth must still have a clear view through the low
// display, with readable enamel and woodwork from the middle of the lane.
function checkAisle(shops,stats) {
  const decorations=[];
  shops.group.traverse(m=>{if(m.isMesh)decorations.push(m);});
  let views=0,details=0,sideViews=0,vialViews=0,tallest=0;
  for(const site of counters) {
    if(site.royal)continue;
    const {cart,x,z,front}=site;
    const craft=new Craft(stats.compact);
    stall(craft,cart);
    const base=new Mesh(craft.finish(),decorations[0].material);
    base.position.set(MARKET.x,MARKET.y,MARKET.z);
    base.updateMatrixWorld(true);
    const pt=(u,v,w)=>new Vector3(x+front*u,MARKET.y+v,z+front*w);
    const cast=(eye,to)=>{
      const ray=new Raycaster(eye,to.clone().sub(eye).normalize(),0,eye.distanceTo(to)+.12);
      return ray.intersectObjects([...decorations,base],false)[0];
    };
    try {
      const vendor=merchants.find(p=>Math.abs(p.x-x)<.01&&Math.abs(p.z-z+front*1.76)<.01);
      if(vendor)for(const offset of [-.93,0,.93]) {
        const result=cast(pt(offset,1.61,1.34),pt(0,1.73,-1.76));
        assert.ok(!result,vendor.name+' obstructed by new shelf');
        views++;
      }
      if(cart.stock!=='pots')continue;
      const {position,normal,pigment}=base.geometry.attributes;
      let glow=0;
      for(let i=0;i<position.count;i++) {
        const dx=Math.abs(position.getX(i)-cart.x),y=position.getY(i);
        if(dx<=.66||dx>=2.54||y<1.118||y>2.2)continue;
        const depth=(position.getZ(i)-cart.z)*front-1.16;
        if(Math.abs(depth)>.61)continue;
        assert.ok(dx>1.04&&dx<2.08,'crowded side display');
        assert.ok(hitsMarket(position.getX(i)+MARKET.x,z+depth*front,.001,y+MARKET.y));
        assert.ok(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))>.99);
        tallest=Math.max(tallest,y-1.1175);
        if(pigment.array[i*4+3]===4)glow++;
      }
      assert.ok(tallest<.55&&glow>20,'oversized jar or missing warm glass');
      // The first booth is seen obliquely from (-329,124). Probe both
      // walking and chase-camera heights across the original blue awning.
      for(const eye of [pt(-5*front,1.61,7.84),pt(-5*front,2.44,7.84),pt(0,1.61,2.14)]) {
        for(let i=-3;i<=3;i++) {
          const to=pt(i*.217,1.245,.566),hit=cast(eye,to);
          assert.ok(hit&&hit.object!==base&&hit.point.distanceTo(to)<.1,'obscured sample bottle');
          vialViews++;
        }
        for(const [u,h,d] of [[-1.815,1.34,.09],[-1.385,1.24,.24],[-1.161,1.237,.15],
          [1.815,1.335,.08],[1.356,1.248,.245]]) {
          const to=pt(u*front,h,d),hit=cast(eye,to);
          assert.ok(hit?.object===base&&hit.point.distanceTo(to)<.05,'overlapping wares');
          sideViews++;
        }
      }
      // Check the nameplate, the two raised displays and a bottle on
      // the low front ledge at both blue-striped stalls.
      for(const [u,v,w] of [[.28,2.74,.55],[-1.406,2.408,.405],[1.406,2.43,.469],[0,1.258,.566]]) {
        const to=pt(u,v,w),hit=cast(pt(0,1.61,4.95),to);
        assert.ok(hit&&hit.object!==base&&hit.point.distanceTo(to)<.126,'hidden stock at '+[x,u,v,w]);
        details++;
      }
    } finally {base.geometry.dispose();}
  }
  assert.deepEqual([views,details],[39,8]);
  stats.views=views;stats.details=details;stats.sideViews=sideViews;stats.vialViews=vialViews;
  stats.tallestJar=+tallest.toFixed(3);
}

function checkModels(shops,stats) {
  const materials=new Set(),v=new Vector3();
  const plots=counters.map(c=>({...c,count:0,low:Infinity,high:-Infinity,
    floorDye:new Set(),copper:0,swag:0,glass:0,awning:0}));
  shops.group.traverse(m=>{
    if(!m.isMesh)return;
    materials.add(m.material);
    const g=m.geometry,p=g.attributes.position,colors=g.attributes.pigment;
    stats.draws++;
    stats.vertices+=p.count;
    stats.triangles+=g.index.count/3;
    assert.ok(g.boundingSphere.radius>0&&g.index.array.every(i=>i<p.count));
    assert.equal(colors.count,p.count);
    for(let i=0;i<p.count;i++) {
      v.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld);
      const site=plots.find(c=>inBox(v,c));
      assert.ok(site,m.name+' projects into the street');
      site.count++;
      site.low=Math.min(site.low,v.y);
      site.high=Math.max(site.high,v.y);
      if(colors.array[i*4+3]===4)stats.lit++;
      if(site.royal) {
        assert.ok(hitsHighCastle(v.x,v.z,.001,v.y),m.name+' outside royal clearance');
      } else {
        // A hanging sign is in the open air above the old counter and
        // underneath the awning. The player and roof probes must both hit.
        assert.ok(hitsMarket(v.x,v.z,.001)||hitsMarket(v.x,v.z,.001,v.y));
        assert.ok(marketRoof(v.x,v.z,.001)>=v.y);
        if(v.y<MARKET.y+2.2)assert.ok(hitsMarket(v.x,v.z,.001,v.y));
        const x=Math.abs(site.x-v.x),y=v.y-MARKET.y,z=(v.z-site.z)*site.front;
        if(y<.01&&colors.array[i*4+3]===STONE)site.floorDye.add(colors.array[i*4]);
        if(Math.abs(x-2.87)<.16&&y>.14&&y<2.97)site.copper++;
        if(y>.12&&y<1&&x>1&&x<2.25&&z>.57)site.swag++;
        if(y>=3.31&&z>=1.515)site.awning++;
        if(site.cart.stock==='pots'&&y>1.18&&y<1.5&&x<.84&&z>.38)site.glass++;
      }
    }
  });
  for(const site of plots) {
    assert.ok(site.count>100&&site.high-site.low>1.5,'missing cabinet');
    if(site.royal)assert.ok(Math.abs(site.low-CASTLE.y-.105)<.01,'floating stand');
    else {
      assert.ok(site.floorDye.size>1&&site.low<MARKET.y+.01,'missing contact fade');
      assert.ok(site.copper>=24&&site.swag>40&&site.awning>40,'missing cloth or post trim');
      if(site.cart.stock==='pots')assert.ok(site.glass>900,'missing stoppered bottles');
    }
  }
  assert.equal(materials.size,1);
  assert.ok(stats.lit>100&&stats.draws<=6);
}

function checkCrowds() {
  const away={x:0,y:0,z:0};
  let minGap=Infinity,steps=0;
  for(const people of [merchants,courtiers]) {
    const c=new StreetCrowd(people);
    const plots=counters.filter(b=>b.royal===(people===courtiers));
    try {
      for(let i=0;i<3600;i++) {
        c.update(away,.05,false);
        for(const p of c.people) {
          for(const box of plots) {
            if(Math.abs(p.x-box.x)>5||Math.abs(p.z-box.z)>5)continue;
            minGap=Math.min(minGap,edge(p,box));
            if(p.familiar)assert.ok(edge(p.familiar,box)>.18,p.person.id+' bird entered a shop');
          }
          steps++;
        }
        for(const s of MERCHANT_STALLS) {
          if((s.shopId==='shop-relic')!==(people===courtiers))continue;
          const owner=citizenAt(s.counterX,s.z);
          assert.equal(owner?.slot,s.shopId==='shop-herbs'?8:s.shopId==='shop-camp'?0:undefined,
            s.name+' blocked by another resident');
        }
      }
    } finally {c.dispose();}
  }
  assert.ok(minGap>=.44,'resident entered cabinet');
  console.log({counters:counters.length,steps,minGap:+minGap.toFixed(3)});
}

// Use the real eye height and frozen street pose for every resident. A
// centre-counter approach must lead to speech, even if a sale is nearby.
// Check the baked city, shop meshes, live exclusion grid and return path.
async function checkResidents(compact) {
  const {MarketTown}=await load('render/MarketTown');
  const {HighCastle}=await load('render/HighCastle');
  const {TREASURE_REACH}=await load('render/TreasureWorld');
  const {FORAGE_SITES,FORAGE_REACH}=await load('graph/forageSites');
  const {SECRET_SITES}=await load('graph/secretSites');
  const {FRIEND_CLEARINGS}=await load('nodes/WanderingFriends');
  const {ROAMING_SPOTS}=await load('render/roamingCatalog');
  const {skyPort}=await load('graph/skyTrail');
  // Include all time slots and a movement allowance around animal spawns.
  const targets=[[SECRET_SITES,3.1],[FORAGE_SITES,FORAGE_REACH],[TREASURE_SITES,TREASURE_REACH],
    [ROAMING_SPOTS,7],[FRIEND_CLEARINGS,6.5]];
  const actor=makeActor(compact);
  const shops=new MerchantStalls((x,z)=>actor.sampleVisualGround(x,z),compact);
  const decorations=[];
  shops.group.updateMatrixWorld(true);
  shops.group.traverse(o=>{if(o.isMesh)decorations.push(o);});
  let residents=0;
  try {
    for(const [City,people] of [[MarketTown,merchants],[HighCastle,courtiers]]){
      const town=new City(compact),crowd=new StreetCrowd(people),meshes=[...decorations];
      town.group.updateMatrixWorld(true);
      town.group.traverse(o=>{if(o.isMesh)meshes.push(o);});
      crowd.update({x:0,z:0},1/60,true);
      try {
        for(const {person:p,eyeHeight} of crowd.people){
          const vendor=people===merchants&&STALLS.some(cart=>cart.x+MARKET.x===p.x&&Math.abs(cart.z+MARKET.z-p.z)<.7);
          const radius=vendor?2.85:1.61;
          const face=new Vector3(p.x,p.y+eyeHeight,p.z);
          const clear=(q,speaker)=>{
            if(citizenAt(q.x,q.z,speaker)!==p || shops.nearby(q) || skyPort(q,false))return false;
            if(targets.some(([list,range])=>list.some(t=>dist(q,t)<=range)))return false;
            const eye=new Vector3(q.x,q.y+1.61,q.z),v=face.clone().sub(eye);
            const ray=new Raycaster(eye,v.normalize(),0,eye.distanceTo(face)-.028);
            return !ray.intersectObjects(meshes,false).length;
          };
          // A passer-by may need a slight angle to clear a nearby post.
          const reached=(vendor?[0]:[0,-1,1,-2,2,-3,3]).some(step=>{
            const yaw=p.yaw+step*Math.PI/12;
            const start=radius+.72;
            if(!actor.restoreGroundPosition(p.x+Math.sin(yaw)*start,p.z+Math.cos(yaw)*start,yaw))return false;
            actor.setMoveInput(0,1);
            for(let i=0;i<8;i++)actor.update(1/60);
            actor.setMoveInput(0,0);
            const q=actor.getPlayerPosition();
            if(Math.abs(dist(q,p)-radius)>.08||!clear(q,null))return false;
            crowd.update(q,1/60,true,p);
            return clear(q,p)&&clear(q,null);
          });
          assert.ok(reached,p.name+' has no clear speaking position');
          residents++;
        }
      } finally {crowd.dispose();town.dispose();}
    }
  } finally {shops.dispose();actor.dispose();}
  assert.equal(residents,62);
  console.log({compact,residents});
}
walk(false);
walk(true);
checkCrowds();
await checkResidents(false);
await checkResidents(true);

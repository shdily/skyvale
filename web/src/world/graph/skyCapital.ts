// Metres in the outdoor world. This layer has its own admission and contact
// tests. Never add its heights to the ground sampler or the windward pass.
type Point = { x:number; y:number; z:number };

export const SKY_LAUNCH = { x:251.35, y:84, z:-243, r:.85 } as const;
export const SKY_ARRIVAL = { x:276, y:720, z:-243, r:2.4 } as const;
export const SKY_ASCENT_SECONDS = 19;

export const SKY_ISLANDS = [
  { id:'relay',   name:'乘云渡',   x:276, y:720, z:-243, r:17 },
  { id:'jade',    name:'翡翠屿',   x:322, y:739, z:-330, r:21 },
  { id:'garden',  name:'悬泉花园', x:223, y:761, z:-359, r:25 },
  { id:'capital', name:'天空之城', x:198, y:780, z:-243, r:46 },
  { id:'bells',   name:'回声钟台', x:101, y:795, z:-285, r:19 },
  { id:'tree',    name:'巨树云庭', x:72,  y:809, z:-185, r:28 },
  { id:'orchard', name:'晨露果园', x:187, y:794, z:-126, r:23 },
] as const;
export type SkyIsland = (typeof SKY_ISLANDS)[number];
export type SkyIslandId = SkyIsland['id'];
export const skyIsland = (id:SkyIslandId) => SKY_ISLANDS.find(p=>p.id===id)!;

function bridge(from:SkyIslandId,to:SkyIslandId,half:number,arch:number) {
  const a=skyIsland(from), b=skyIsland(to);
  const length=Math.hypot(b.x-a.x,b.z-a.z);
  const ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
  return {from,to,a,b,ux,uz,length,start:a.r,end:length-b.r,half,arch};
}

// The southern walk and the bell terrace give the crown two independent
// approaches. Each bridge has flat aprons across the chords of the discs.
export const SKY_BRIDGES = [
  bridge('relay','jade',3.6,1.7),
  bridge('jade','garden',3.5,1.45),
  bridge('garden','capital',4.3,1.25),
  bridge('garden','bells',2.65,2.1),
  bridge('capital','bells',3.25,1.2),
  bridge('bells','tree',3,1.8),
  bridge('tree','orchard',2.85,2.2),
  bridge('orchard','capital',3.6,1.6),
] as const;
export type SkyBridge = (typeof SKY_BRIDGES)[number];
const unit=(v:number)=>Math.min(1,Math.max(0,v));

export function skyBridgeHeight(span:SkyBridge,d:number) {
  const t=unit((d-span.start)/(span.end-span.start));
  return span.a.y+(span.b.y-span.a.y)*t+4*span.arch*t*(1-t);
}

/** Floor for a traveller already in the upper layer, including bridge ends. */
export function skyDeck(x:number,z:number,clearance=0):number|undefined {
  for(const p of SKY_ISLANDS){
    const dx=x-p.x,dz=z-p.z,r=p.r-clearance;
    if(r>=0 && dx*dx+dz*dz<=r*r)return p.y;
  }
  for(const s of SKY_BRIDGES){
    const dx=x-s.a.x,dz=z-s.a.z,d=dx*s.ux+dz*s.uz;
    if(d>=0 && d<=s.length && Math.abs(dx*s.uz-dz*s.ux)<=s.half-clearance)
      return skyBridgeHeight(s,d);
  }
}

function plot(id:string,island:SkyIslandId,x:number,z:number,radius:number,height:number) {
  return {id,island,x,y:skyIsland(island).y,z,radius,height};
}

export const SKY_PLOTS = [
  plot('palace','capital',222,-243,11.5,34),
  plot('northHall','capital',221,-266,5.3,14),
  plot('southHall','capital',221,-220,5.3,14),
  plot('relayGate','relay',266,-245,3.6,8),
  plot('jadeHall','jade',333,-330,5.4,15),
  plot('gardenCourt','garden',223,-372,4.5,10),
  plot('belfry','bells',92,-291,5.4,23),
  plot('orchardHouse','orchard',197,-115,4,9),
] as const;
export type SkyPlot = (typeof SKY_PLOTS)[number];

function tree(id:string,island:SkyIslandId,x:number,z:number,radius=.6,height=7,crown=3,clear=2.9) {
  const base=plot(id,island,x,z,radius,height);
  return {...base,crown,canopyY:base.y+clear};
}

export const SKY_TREES = [
  tree('greatTree','tree',62,-184,3,23,12,8),
  tree('garden1','garden',209,-370,.72,8,3.8,3.3),
  tree('garden2','garden',237,-370,.72,8,3.8,3.3),
  tree('garden3','garden',233,-346,.72,8,3.8,3.3),
  tree('garden4','garden',211,-345,.72,8,3.8,3.3),
  tree('orchard1','orchard',171,-124,.58,6,3),
  tree('orchard2','orchard',176,-113,.58,6,3),
  tree('orchard3','orchard',184,-110,.58,6,3),
  tree('orchard4','orchard',202,-132,.58,6,3),
  tree('orchard5','orchard',197,-139,.58,6,3),
  tree('capital1','capital',174,-231),
  tree('capital2','capital',172,-244),
  tree('capital3','capital',181,-269),
  tree('relay1','relay',274,-232),
  tree('jade1','jade',320,-343),
  tree('jade2','jade',330,-320),
  tree('bells1','bells',114,-286),
] as const;
export type SkyTree = (typeof SKY_TREES)[number];

const solids:readonly (SkyPlot|SkyTree)[]=[...SKY_PLOTS,...SKY_TREES];

export function blockedInSkyCapital(x:number,z:number,clearance=0,eyeY?:number) {
  for(const p of solids) {
    if(eyeY!==undefined && (eyeY<p.y-.2 || eyeY>p.y+p.height+clearance))continue;
    const crown='crown' in p && eyeY!==undefined && eyeY>=p.canopyY-clearance;
    const r=clearance+(crown?p.crown:p.radius), dx=x-p.x,dz=z-p.z;
    if(dx*dx+dz*dz<=r*r)return true;
  }
  return false;
}

/** Roof or canopy only. An empty column must not supply a floor below. */
export function skyRoof(x:number,z:number,clearance=0) {
  let h=-Infinity;
  for(const p of solids){
    const r=clearance+('crown' in p?p.crown:p.radius),dx=x-p.x,dz=z-p.z;
    if(dx*dx+dz*dz<=r*r)h=Math.max(h,p.y+p.height);
  }
  return h;
}

/** Used only for recovery. Prefer the nearest free edge of a road, island
 * or solid before considering the always-clear central plazas. */
export function nearestSkyLanding(x:number,z:number,clearance=.5):Point {
  let nearest:Point=SKY_ARRIVAL,best=Infinity;
  function test(u:number,v:number){
    const d=(u-x)**2+(v-z)**2;
    if(d>=best)return;
    const h=skyDeck(u,v,clearance);
    if(h===undefined||blockedInSkyCapital(u,v,clearance,h+1.58))return;
    best=d;
    nearest={x:u,y:h,z:v};
  }
  test(x,z);
  if(best===0)return nearest;
  for(const p of SKY_ISLANDS){
    test(p.x,p.z);
    const d=Math.hypot(x-p.x,z-p.z),r=p.r-clearance-.001;
    if(d>r)test(p.x+(x-p.x)*r/d,p.z+(z-p.z)*r/d);
  }
  for(const s of SKY_BRIDGES){
    const dx=x-s.a.x,dz=z-s.a.z;
    const d=Math.max(0,Math.min(s.length,dx*s.ux+dz*s.uz));
    const half=s.half-clearance-.001;
    if(half<0)continue;
    const c=Math.max(-half,Math.min(half,dx*s.uz-dz*s.ux));
    test(s.a.x+d*s.ux+c*s.uz,s.a.z+d*s.uz-c*s.ux);
  }
  for(const p of solids){
    const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz),r=p.radius+clearance+.01;
    if(d<=r)test(p.x+(d?dx/d:1)*r,p.z+(d?dz/d:0)*r);
  }
  return nearest;
}

// The traveller first rises clear of the existing roof and parapet. The
// spiral stays east of the island chain until it can cross above the quay.
const climbStart=.09, climbEnd=.88;
const turns=3*Math.PI, rise=625, radius=28;
const enter=climbStart/(3*(climbEnd-climbStart));
const exit=(1-climbEnd)/(3*(climbEnd-climbStart));

function curve(t:number,a:number,b:number,c:number,d:number) {
  const u=1-t;
  return u*u*u*a+3*u*t*(u*b+t*c)+t*t*t*d;
}

/** Unit time along the ascent. Reverse t for the trip to the old station. */
export function skyAscend(time:number):Point {
  const t=unit(time);
  if(t<climbStart){
    const s=t/climbStart;
    return {
      x:curve(s,SKY_LAUNCH.x,SKY_LAUNCH.x,276,276),
      y:curve(s,SKY_LAUNCH.y,92,110-rise*enter,110),
      z:curve(s,-243,-243,-243-radius*turns*enter,-243),
    };
  }
  if(t<=climbEnd){
    const s=(t-climbStart)/(climbEnd-climbStart);
    return {x:304-radius*Math.cos(turns*s),y:110+rise*s,z:-243+radius*Math.sin(turns*s)};
  }
  const s=(t-climbEnd)/(1-climbEnd);
  return {
    x:curve(s,332,332,SKY_ARRIVAL.x,SKY_ARRIVAL.x),
    y:curve(s,735,735+rise*exit,SKY_ARRIVAL.y,SKY_ARRIVAL.y),
    z:curve(s,-243,-243-radius*turns*exit,SKY_ARRIVAL.z,SKY_ARRIVAL.z),
  };
}

export const SKY_RINGS = Array.from({length:15},(_,i)=>{
  const t=climbStart+(climbEnd-climbStart)*i/14;
  const p=skyAscend(t),a=skyAscend(t-.00001),b=skyAscend(t+.00001);
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
  const length=Math.hypot(dx,dy,dz);
  return {...p,t,r:6,dx:dx/length,dy:dy/length,dz:dz/length};
});
export type SkyRing = (typeof SKY_RINGS)[number];

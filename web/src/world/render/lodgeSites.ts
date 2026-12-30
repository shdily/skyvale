import { guideCitizenCompanion } from './citizens';
import { ADVENTURE_CAMPS } from './adventureLocations';
import { sampleContinentHeight as ground, WATER_LEVEL } from './macroTerrain';

export type LodgeUse = 'companions' | 'forge' | 'routes';
export const LODGE_DOOR = 1.32;
export const PORCH_EDGE = 1.37;
export const LANDING = .56;

// One local frame for the masonry, feet, lens, staff counter and weather.
// The two uphill cottages sit across a contour. Raise only their foundations,
// rather than flattening a whole neighbourhood or hiding a slope in the room.
function site(id:string, sector:string, name:string, use:LodgeUse,
              x:number, z:number, half:number, yaw=0) {
  const lake = yaw !== 0;
  const depth = lake ? 6.4 : use==='forge' ? 9.2 : use==='companions' ? 8.7 : 8.35;
  const door = lake ? 1.06 : LODGE_DOOR;
  const lintel = lake ? 2.63 : 3.28;
  const porch = lake ? PORCH_EDGE : 1.7;
  const windowX = lake ? 2.86 : (half+door)*.5;
  const pitch = (use==='routes' ? .61 : use==='forge' ? .405 : .51)
    + (sector==='sector-deep' ? .05 : sector==='sector-arch' ? -.025 : 0);
  const ridge = half*Math.tan(pitch)+.09;
  const roofY = ridge-(half*.5+.21)*Math.tan(pitch);
  const d = depth/2, c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (u:number,v:number): [number,number] => [x+c*u+s*v,z+c*v-s*u];
  const elevation = (u:number,v:number)=>ground(...at(u,v));
  let low = ground(x,z);
  let floor = lake ? Math.max(WATER_LEVEL+1.2,low-.4)+1.75 : low+.67;
  for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++) {
    const h=elevation(i*half/2,j*d/2);
    floor=Math.max(floor,h+.23);
    low=Math.min(low,h);
  }
  const stairRun=lake?3.58:1.56;
  const foot=d+LANDING+stairRun;
  const apron=elevation(0,foot);
  const steps=Math.max(3,Math.ceil((floor-apron)/.225));
  const rise=(floor-apron)/steps;
  // The outer corners of a cross-slope stair can differ by several risers.
  // Continue its pitch into the soil until the downhill edge is buried.
  const crossfall=Math.abs(elevation(-porch,foot)-elevation(porch,foot));
  const runout=!lake&&crossfall>rise ? 1.25 : 0;
  const top=floor+(lake?3.45:use==='routes'?5.18:use==='forge'?4.98:4.62);
  const roofTop=top+(lake?3.8:ridge+(use==='routes'?4.45:use==='forge'?2.34:1.12));
  const counter=-d+1.56;
  return { id,sector,name,use,lake,x,z,half,depth,d,c,s,yaw,at,top,floor,low,
    stairRun,foot,steps,rise,apron,runout,counter,door,lintel,porch,windowX,pitch,ridge,roofY,roofTop };
}

export const CAMP_HOMES = Object.entries(ADVENTURE_CAMPS).flatMap(([sector,{x,z}])=>{
  const prefix=sector==='sector-start'?'听风':sector==='sector-arch'?'白汀':'暮岩';
  return [
    site(sector+'-nest',sector,prefix+'育灵屋','companions',x-14.8,z-8,4.1),
    // The eastern station at (440,20) reserves a 16 m plinth. Keep a full
    // walking lane between it and the raised threshold of the workshop.
    site(sector+'-forge',sector,prefix+'工坊','forge',x+(sector==='sector-deep'?9.2:16),z-12.7,4.38),
    site(sector+'-chart',sector,prefix+'驿站','routes',x-(sector==='sector-start'?23.35:25),z-(sector==='sector-start'?20.8:22),3.68),
  ];
});
export const LAKE_HOME=site('mirror-lodge','sector-arch','镜湖观测所','routes',156,-124,4.4,.42);
export const LODGES = [...CAMP_HOMES,LAKE_HOME];
export type LodgeSite = (typeof LODGES)[number];

export function nearLodge(x:number,z:number,span=8) {
  // Reject the open sea, dungeons and mountains before any local transforms.
  if(z>29+span || z<-124-span || x<-47.35-span || x>427+span ||
      (z<1-span && Math.abs(z+124)>span))return;
  let found:LodgeSite|undefined, best=Infinity;
  for(const a of LODGES){
    const dx=x-a.x, dz=z-a.z;
    if(Math.abs(dx)>=span || Math.abs(dz)>=span)continue;
    const distance=dx*dx+dz*dz;
    if(distance<best){found=a;best=distance;}
  }
  return found;
}
function lateral(a:LodgeSite,x:number,z:number){return (x-a.x)*a.c-(z-a.z)*a.s;}
function inwardZ(a:LodgeSite,x:number,z:number){return (z-a.z)*a.c+(x-a.x)*a.s;}

/** An approach may start closer to the next roof than to its own door.
 * Choose by the front stair axis so the lens eases in before that boundary. */
export function lodgeApproach(x:number,z:number) {
  for (const a of LODGES) {
    if (Math.abs(x-a.x)>12 || Math.abs(z-a.z)>12) continue;
    const v=inwardZ(a,x,z);
    if (v>=-a.d-1 && v<=a.d+6.25 && Math.abs(lateral(a,x,z))<1.7) return a;
  }
}

// Reserve both the eaves and the open stair. Test in the house's own
// frame so a pine beside a rotated porch can stay beside it.
export function crowdsLodge(x:number,z:number,scale:number) {
  const reach=5.6*scale+.34;
  for(const a of LODGES) {
    if(Math.abs(x-a.x)>reach+8 || Math.abs(z-a.z)>reach+8)continue;
    const u=Math.abs(lateral(a,x,z)),v=inwardZ(a,x,z);
    const side=Math.max(0,u-a.half-.6),end=Math.max(0,Math.abs(v)-a.d-.62);
    if(side*side+end*end<reach*reach)return true;
    if(v>a.d && Math.max(0,u-a.porch)**2+Math.max(0,v-a.foot)**2<reach*reach)return true;
  }
  return false;
}

export function underLodge(x:number,z:number) {
  const a=nearLodge(x,z);
  return !!a && Math.abs(lateral(a,x,z))<a.half+.58 && Math.abs(inwardZ(a,x,z))<a.d+.55;
}

export function deskAt(x:number,z:number) {
  const a=nearLodge(x,z);
  if(!a)return;
  const v=inwardZ(a,x,z)-a.counter;
  if(v>.34 && v<2.39 && Math.abs(lateral(a,x,z))<1.68)return a;
}

export function stairLevel(a:LodgeSite,v:number) {
  return a.floor-Math.max(0,v-a.d-LANDING)/a.stairRun*(a.floor-a.apron);
}

export function lodgeFloor(x:number,z:number) {
  const a=nearLodge(x,z);
  if(!a)return;
  const u=Math.abs(lateral(a,x,z)), v=inwardZ(a,x,z);
  if(u<=a.half && Math.abs(v)<=a.d)return a.floor;
  if(u>a.porch || v<a.d || v>a.foot+a.runout)return;
  const level=stairLevel(a,v);
  if(!a.runout)return level;
  // Let earth cover the high corner. Outside the last tread, return to
  // the normal terrain sampler as soon as the stone is under the slope.
  const bed=ground(x,z);
  return level>=bed?level:v<=a.foot?bed:undefined;
}

export function hitsLodge(x:number,z:number,r:number,y?:number) {
  const a=nearLodge(x,z);
  if(!a)return false;
  const u=Math.abs(lateral(a,x,z)), v=inwardZ(a,x,z);
  const h=y===undefined?0:y-a.floor;
  const hw=a.half, d=a.d;
  if(a.lake && v>d+.04-r && v<a.foot+.09+r && Math.abs(u-PORCH_EDGE)<.166+r){
    const t=Math.min(1,Math.max(0,(v-d-LANDING)/a.stairRun));
    if(y===undefined || h<=1.11+(a.apron-a.floor)*t+r)return true;
  }
  if(u>hw+r+.82 || v< -d-r-.72 || v>d+r+1.38)return false;
  if(y!==undefined){
    if(y>a.roofTop+r)return false;
    if(y>a.top-r-.24 && u<hw+.64+r && Math.abs(v)<d+.48+r)return true;
    if(h>a.lintel-.2-r && u<1.9+r && v>d-.46-r)return true;
    if(y<a.floor-r && u<hw+r+.26 && Math.abs(v)<d+.38+r)return true;
  }
  // Separate the side walls, gable ends and jambs. A single exclusion
  // circle would either close the door or admit the player at a corner.
  if(Math.abs(v)<d+.22+r && u>hw-.25-r && u<hw+.27+r)return true;
  if(u<hw+.23+r && v< -d+.24+r && v> -d-.27-r)return true;
  if(v>d-.26-r && v<d+.28+r && u>a.door-r && u<hw+.24+r)return true;
  if(u>a.door-r && u<a.door+.21+r && v>d-1.14-r && v<d+.12+r)return true;
  if(u<1.49+r && Math.abs(v-a.counter)<.46+r && h<1.31+r)return true;
  if(u<hw && u>hw-.62-r && Math.abs(v+.46)<1.62+r && h<1.97+r)return true;
  if(v< -d+.62+r && v> -d && u<1.81+r && h<2.35+r)return true;
  return false;
}

// The two kinds of companion start in the player's local frame. Fold
// them into single file at a narrow entrance before the hooves are planted.
// This is a pose adjustment only. It must never steer the player or mutate a save.
export function guideLodgeCompanion(owner:{position:{x:number;z:number};rotation:{y:number}},
                                    offset:{x:number;z:number}) {
  const {x,z}=owner.position;
  const a=nearLodge(x,z,10);
  if(!a)return guideCitizenCompanion(owner,offset);
  const u=lateral(a,x,z),v=inwardZ(a,x,z);
  if(Math.abs(u)>a.half+.6||v< -a.d||v>a.foot+2.65)return;
  const angle=owner.rotation.y-a.yaw,c=Math.cos(angle),s=Math.sin(angle);
  let du=c*offset.x+s*offset.z,dv=c*offset.z-s*offset.x;
  const ease=(t:number)=>{
    const k=Math.max(0,Math.min(1,t));
    return k*k*(3-2*k);
  };
  // Above the lake the narrow stairs extend the constraint out to both
  // handrails. Ease back into formation once both have cleared the lintel.
  const gate=ease((v-a.d+3.67)/1.22)*ease((a.d+2.34-v)/1.32);
  const stair=a.lake?ease((a.foot+2.64-v)/1.51)*ease((v-a.d+.38)/.79):0;
  const trail=Math.max(gate,.79*stair)*ease((1.72-Math.abs(u))/.84);
  if(trail>0){
    const place=Math.max(-.46,Math.min(.46,u*.14+du*.58));
    const gap=a.lake?.91-.52*ease((v-a.d+.5)/1.22):.91;
    du+=(place-u-du)*trail;
    dv+=(gap-dv)*trail;
  }
  if(Math.abs(u)<a.half-.26&&v<a.d-.44){
    const bound=a.half-.83-.36*ease((2.22-Math.abs(v+dv+.46))/.62);
    du=Math.max(-bound-u,Math.min(bound-u,du));
    if(Math.abs(u+du)<1.89 && v>a.counter+.4){
      dv=Math.max(a.counter+.91-v,dv);
    }
  }
  offset.x=c*du-s*dv;
  offset.z=s*du+c*dv;
}

/** World-space shelter for rain and snow. Reject distant camps as a group so
 * the particle shader only tests detailed roofs in the current neighbourhood. */
export function lodgeShelterShader() {
  const f=(n:number)=>n.toFixed(4);
  const within=(a:LodgeSite)=>{
    const relative='(p.xz-vec2('+f(a.x)+','+f(a.z)+'))';
    const local=a.lake?'mat2('+[a.c,a.s,-a.s,a.c].map(f).join(',')+')*'+relative:relative;
    return '(p.y<'+f(a.top+.08)+'&&all(lessThan(abs('+local+'),vec2('+f(a.half+.3)+','+f(a.d+.28)+'))))';
  };
  const rows=Object.entries(ADVENTURE_CAMPS).map(([id,camp])=>
    'if(!sheltered && abs(p.x-('+f(camp.x)+'))<31.) sheltered='+
      (CAMP_HOMES.filter(a=>a.sector===id).map(within).join(' || ') || 'false')+';');
  return `
    bool underLodge(vec3 p) {
      bool sheltered = false;
      if (p.z < -110.) {
        sheltered = ${within(LAKE_HOME)};
      } else if (p.z > -5. && p.z < 35.) {
        ${rows.join('\n')}
      }
      return sheltered;
    }`;
}

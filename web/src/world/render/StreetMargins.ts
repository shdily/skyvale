import * as THREE from 'three';
import { clipStaticRanges, type IndexBlock } from './clipStaticRanges';
import { Craft, marketPaint, type Point } from './marketCraft';
import { LINDENS, MARKET, SHOPS, STALLS } from './marketLayout';
import { FLOWERING_TREES, TOWN_BOUNDS } from './townPlan';
import { CASTLE, PAVING } from './highCastleLayout';
import { CITY_TREES, HOUSES, ROYAL_PAVING, TREE_SHAPE, facing } from './royalParcels';

// Small stonework lives entirely in the pavement's 7 cm tread tolerance.
// The old street, outer avenues and keep all have different finished levels.
type Frame=(along:number,out:number,lift:number)=>Point;
type Origin={x:number;y:number;z:number};
type Range=readonly [number,number];
const sides=[-1,1] as const;
const tau=Math.PI*2;
const bronze='#986042', brass='#d6944d', light='#ffda83';
const sandstone=['#d3ae89','#dabf9e','#e6c9a0','#cda989','#cfb495','#f0d3a7'];
const limestone=['#eddbbc','#e8cda5','#d2c4ac','#e0cab1','#e9d7bf','#e5c9a3'];
const debris=['#9b643a','#a55334','#d78a3d','#cf9b51','#86733d','#afb152'];
const gravel=['#ac8361','#797069','#bd926b','#c8a983','#9e806c'];

// Stable in both profiles, including the masonry repairs and drain positions.
function noise(seed:number) {
  let n=Math.imul(seed,0x45d9f3b);
  n=Math.imul(n^(n>>>16),0x45d9f3b);
  return ((n^(n>>>16))>>>0)/4294967296;
}
function course(o:Origin,x:number,z:number,side=1,vertical=false,base=0):Frame {
  const a=x+o.x,b=z+o.z,h=base+o.y;
  return vertical?(u,v,y)=>[a+v*side,h+y,b+u]:(u,v,y)=>[a+u,h+y,b+v*side];
}
function rotated(at:Frame,x:number,z:number,angle:number):Frame {
  const c=Math.cos(angle),s=Math.sin(angle);
  return (u,v,h)=>at(x+u*c-v*s,z+u*s+v*c,h);
}

// Keep ranges small enough to drop adjoining streets in the oblique mirror
// and main views. Only a single geometry per town and one opaque material.
class Pavers {
  private readonly c:Craft;
  readonly blocks:IndexBlock[]=[];
  private readonly tint:{offset:number;color:string}[]=[];
  private start=0;
  private cursor=0;
  private vertices=0;
  constructor(readonly compact:boolean,readonly royal:boolean) { this.c=new Craft(compact); }

  face(color:string,a:Point,b:Point,c:Point,d?:Point) {
    this.c.panel(color,0,a,b,c,d);
    this.cursor+=d?6:3;
    this.vertices+=d?4:3;
  }
  // Soft contact and bevels are vertex colours on the same opaque stone.
  // No transparent shadow quad, light, extra depth pass or texture.
  fade(from:string,to:string,a:Point,b:Point,c:Point,d:Point){
    this.tint.push({offset:this.vertices+2,color:to});
    this.face(from,a,b,c,d);
  }
  strip(at:Frame,color:string,l:number,r:number,a:number,b:number,y:number) {
    this.face(color,at(l,a,y),at(r,a,y),at(r,b,y),at(l,b,y));
  }
  close(){
    if(this.cursor<=this.start)return;
    this.blocks.push({start:this.start,end:this.cursor,box:new THREE.Box3()});
    this.start=this.cursor;
  }
  *finish(){
    this.close();
    const g=yield* this.c.finishSteps();
    let owned=true;
    try {
      const {pigment,position}=g.attributes;
      const index=g.index!.array;
      const color=new THREE.Color(),point=new THREE.Vector3(),all=new THREE.Box3();
      for(let i=0;i<this.tint.length;i++){
        if(i%192===0)yield;
        const {offset,color:hue}=this.tint[i];
        color.set(hue);
        for(let j=offset;j<=offset+1;j++)pigment.setXYZ(j,color.r,color.g,color.b);
      }
      for(const {box,start,end} of this.blocks){
        for(let i=start;i<end;i++)box.expandByPoint(point.fromBufferAttribute(position,index[i]));
        box.expandByScalar(.002);
        all.union(box);
        yield;
      }
      // Reorder indices, never positions or pigments. Neighbouring blocks
      // now share long contiguous runs even without WEBGL_multi_draw.
      const source=index.slice();
      const order=(b:THREE.Box3)=>{
        const x=Math.floor((b.min.x+b.max.x)/56);
        const z=Math.floor((b.min.z+b.max.z)/42);
        return x*256+(x%2===0?z:-z);
      };
      this.blocks.sort((a,b)=>order(a.box)-order(b.box));
      let offset=0;
      for(let i=0;i<this.blocks.length;i++){
        if(i%32===0)yield;
        const item=this.blocks[i],size=item.end-item.start;
        index.set(source.subarray(item.start,item.end),offset);
        item.start=offset;
        offset+=size;
        item.end=offset;
      }
      g.boundingBox=all;
      owned=false;
      return g;
    }finally{
      if(owned)g.dispose();
    }
  }
}

// Recessed iron bars are skewed away from the walking direction. The
// outer bronze straps and raised heads catch the sun at grazing angles.
function grate(p:Pavers,at:Frame,u:number,length:number) {
  const left=u-length*.5,right=u+length*.5;
  p.strip(at,'#533e32',left-.033,right+.033,-.027,.271,.039);
  p.strip(at,bronze,left,right,-.009,.253,.044);
  p.strip(at,'#253944',left+.068,right-.068,.012,.229,.047);
  const count=p.compact?5:7;
  const pitch=(length-.172)/(count-1);
  for(let i=0;i<count;i++) {
    const x=left+.086+pitch*i;
    p.fade('#526669','#77918c',at(x-.031,.009,.049),at(x+.013,.009,.049),
      at(x+.044,.231,.055),at(x,.231,.055));
    if(!p.compact)p.face('#bcad81',at(x-.031,.009,.054),at(x-.019,.009,.054),
      at(x+.012,.231,.059),at(x,.231,.059));
  }
  for(const s of sides){
    const x=u+s*(length*.5-.036);
    for(const v of [.036,.208]){
      p.face(brass,at(x-.027,v,.049),at(x,v-.024,.05),at(x+.027,v,.049),at(x,v+.024,.05));
      if(!p.compact)p.face(light,at(x-.018,v,.056),at(x,v-.017,.056),at(x+.013,v,.061));
    }
  }
}

function kerb(p:Pavers,at:Frame,a:number,b:number,seed:number,quiet:boolean) {
  const hues=p.royal?limestone:sandstone;
  const hue=hues[Math.floor(noise(seed+23)*hues.length)];
  const l=a+.009,r=b-.009,du=(noise(seed-7)-.5)*.049;
  const height=.055+.008*noise(seed+33);
  const end=.543+du;
  const l1=at(l,.265,.032),r1=at(r,.265,.032);
  const l2=at(l+.017,.302,height),r2=at(r-.017,.302,height);
  const l3=at(l+.022,end,height-.004),r3=at(r-.009,end,height-.004);
  p.fade(p.royal?'#b29b7c':'#936a54',hue,l1,r1,r2,l2);
  p.face(hue,l2,r2,r3,l3);
  p.fade(hue,p.royal?'#ac9582':'#936c58',l3,r3,at(r,end+.026,.022),at(l,end+.026,.022));
  if(!quiet&&!p.compact){
    p.face('#937360',l1,l2,l3,at(l,end+.026,.022));
    p.face('#7c5948',r1,r2,r3,at(r,end+.026,.022));
    if(noise(seed+71)<.357){
      p.face('#ae8364',at(r-.105,.313,height+.001),at(r-.024,.313,height+.001),
        at(r-.028,.381,height+.001));
    }
  }
}

// Interlocking fired-clay keys in the market and lapis borders on the
// royal routes. Stop at an intersection; never tile the whole plaza.
function keyway(p:Pavers,at:Frame,a:number,b:number,seed:number) {
  const n=Math.max(1,Math.round((b-a)/.735)),w=(b-a)/n;
  p.strip(at,p.royal?'#625a5e':'#8b6952',a,b,.641,1.094,.019);
  for(let i=0;i<n;i++){
    const l=a+w*i+.011,r=l+w-.022,s=(i+seed)%2===0;
    const v=s?.677:1.061,t=s?1.061:.677;
    const pigment=p.royal?i%3===1?'#386779':'#415775':i%3===1?'#a75b42':'#417872';
    const accent=p.royal?'#eed4a2':'#e9c592';
    const turn=l+w*.27;
    p.face(pigment,at(l,v,.026),at(turn,v,.026),at(r,t,.026),at(l+w*.677,t,.026));
    p.face(accent,at(turn+.018,v,.027),at(r,v,.027),at(r,t+.045*(s?-1:1),.027));
    p.face(accent,at(l,v+.045*(s?1:-1),.027),at(l+w*.65,t,.027),at(l,t,.027));
  }
}

// Gravel accumulates in a few low pockets. Blades have a higher ridge on
// one side and lie in overlapping pairs near the upwind edge of a planter.
function grit(p:Pavers,at:Frame,x:number,z:number,seed:number,y=.013) {
  const f=rotated(at,x,z,noise(seed+8)*tau);
  const r=.031+noise(seed-62)*.035;
  const A=f(-r,-r*.37,y),B=f(.293*r,-.764*r,y),C=f(.938*r,r*.244,y),D=f(-.138*r,r*.63,y);
  const E=f(-.181*r,.01*r,y+r*.448);
  const tint=gravel[Math.floor(noise(seed+35)*gravel.length)];
  p.face('#8a6f5c',A,B,E);
  p.face(tint,B,C,E);
  p.face('#c6a785',C,D,E);
  p.face('#907666',D,A,E);
}
function leaf(p:Pavers,at:Frame,x:number,z:number,seed:number,y:number) {
  const f=rotated(at,x,z,noise(seed+119)*3.3+.31);
  const r=.069+.093*noise(seed+71);
  const hue=debris[Math.floor(noise(seed+6)*debris.length)];
  const base=f(-r*.73,0,y+.003),tip=f(r,-r*.13,y+.013);
  const vein=f(-r*.012,0,y+.029);
  const left=f(-r*.085,-r*.427,y+.009),right=f(.102*r,r*.375,y+.009);
  p.face('#94734e',f(-r*.854,0,y),f(-r*.118,-r*.477,y),
    f(r*1.04,-r*.152,y),f(r*.21,r*.436,y));
  p.face(hue,base,left,vein);
  p.face(hue,vein,left,tip);
  p.face('#a9753c',base,vein,right);
  p.face(hue,vein,tip,right);
  if(!p.compact){
    p.face('#875333',f(-1.135*r,.055*r,y+.005),base,f(-.667*r,-.078*r,y+.006));
    p.face('#ebb35a',f(-.711*r,.05*r,y+.007),f(-.044*r,-.026*r,y+.034),f(.938*r,-.11*r,y+.021));
  }
}
function pocket(p:Pavers,at:Frame,x:number,z:number,seed:number,leaves:boolean) {
  const n=p.compact?3:6;
  for(let i=0;i<n;i++) {
    const j=seed+i*171;
    const u=x+(i-2)*.19+.083*noise(j);
    const v=z+(noise(j+5)-.5)*.327;
    if(p.royal){
      const [a,,b]=at(u,v,0);
      if(HOUSES.some(h=>Math.abs(a-CASTLE.x-h.x)<h.w*.5+.22&&Math.abs(b-CASTLE.z-h.z)<h.d*.5+.22))continue;
    }
    if(leaves&&i%3!==1)leaf(p,at,u,v,j,.018);
    else grit(p,at,u,v,j);
  }
}

type Finish='walk'|'minor'|'service';
function run(p:Pavers,at:Frame,l:number,r:number,seed:number,finish:Finish,drift?:number) {
  // The old channel and the worn shadow beneath the outer lip are shared
  // continuous strips. Individual blocks above it vary in length and rake.
  const walk=finish==='walk',service=finish==='service';
  const base=p.royal?'#8f7969':'#876754';
  p.fade(base,'#634f46',at(l,0,.011),at(r,0,.011),at(r,.052,.007),at(l,.052,.007));
  p.fade('#665552','#8f7768',at(l,.052,.007),at(r,.052,.007),at(r,.258,.028),at(l,.258,.028));
  p.fade('#6c5047','#bd987a',at(l,.254,.016),at(r,.254,.016),at(r,.629,.013),at(l,.629,.013));
  const count=Math.max(1,Math.round((r-l)/(walk?.905:service?1.283:1.145)));
  const step=(r-l)/count;
  let start=l;
  for(let j=0;j<count;j++){
    const k=seed+j*73;
    const end=j===count-1?r:l+step*(j+1+(noise(k+19)-.5)*.339);
    kerb(p,at,start,end,k,!walk);
    start=end;
  }
  if(walk)keyway(p,at,l+.071,r-.071,seed);
  if(r-l>3.6){
    const where=l+(r-l)*(.253+.42*noise(seed+711));
    grate(p,at,where,.626+.139*noise(seed+57));
    if(!service||noise(seed+831)>.45){
      const u=l+(r-l)*(.12+.75*noise(seed+31));
      pocket(p,at,u,drift??(walk?1.371:.918),seed+675,walk||noise(seed-13)>.574);
    }
  }
}

// An unbroken central lane, and generous dropped sections for cross streets
// and gate thresholds. Nothing here participates in actor or camera solids.
function* boulevard(p:Pavers,origin:Origin,cross:number,width:number,bays:readonly Range[],
                    seed:number,finish:Finish,vertical=false,base=0) {
  for(const s of sides) {
    const at=vertical?course(origin,cross+s*width,0,s,true,base):course(origin,0,cross+s*width,s,false,base);
    for(const [start,end] of bays) {
      const sections=Math.ceil((end-start)/(finish==='walk'?11:18));
      for(let j=0;j<sections;j++) {
        const left=start+(end-start)*j/sections,right=start+(end-start)*(j+1)/sections;
        // The strip narrows under both gate arches. Keep the sweepings
        // inside the kerb rather than above the lower outer promenade.
        const drift=base===PAVING&&left>46?-1.09:vertical&&base===ROYAL_PAVING&&left>95?-.217:undefined;
        run(p,at,left,right,seed+Math.round(start*189)+s*407+j*181,finish,drift);
        p.close();
        yield;
      }
    }
  }
}

function rootRing(p:Pavers,at:Frame,r:number,seed:number,carved:boolean) {
  const phase=tau*noise(seed);
  const count=carved?14:10;
  const point=(i:number,d:number,y:number):Point=>{
    const a=tau*i/count+phase;
    return at(Math.cos(a)*(r+d),Math.sin(a)*(r+d),y);
  };
  const rim=carved?.437:.215;
  for(let i=0;i<count;i++){
    // The dark inner reveal fades into the paving, not into a transparent
    // overlay. Vary the outer cut to avoid a mechanically perfect circle.
    p.fade('#635146','#b99977',point(i,-.174,.015),point(i+1,-.174,.015),
      point(i+1,rim,.014),point(i,rim,.014));
    if(!carved)continue;
    const hue=sandstone[Math.floor(noise(seed+i)*sandstone.length)];
    const d=rim-noise(seed+131*i)*.069;
    const a=point(i+.026,.094,.046),b=point(i+.968,.094,.046);
    const outerA=point(i+.066,d,.035),outerB=point(i+.925,d,.035);
    p.face(hue,a,b,outerB,outerA);
    p.face('#aa8663',outerA,outerB,point(i+.933,d+.036,.013),point(i+.055,d+.036,.013));
    if(!p.compact)p.face('#795d49',a,b,point(i+.973,.048,.015),point(i+.021,.048,.015));
  }
  const pocketRadius=r+rim+.325;
  pocket(p,at,Math.cos(phase)*pocketRadius,Math.sin(phase)*pocketRadius,seed+527,true);
  if(carved){
    // A little eddy catches leaves on one side, with a clear gap opposite.
    for(let j=0;j<(p.compact?3:8);j++){
      const a=phase+1.087+j*.182,d=r+rim+.12+.345*noise(seed+69*j);
      leaf(p,at,Math.cos(a)*d,Math.sin(a)*d,seed+j*177,.023);
    }
  }
}

function contact(p:Pavers,at:Frame,l:number,r:number,front:number,depth:number,base=.011) {
  p.fade('#71574c',p.royal?'#cbb094':'#c49f7a',at(l,front,base),at(r,front,base),
    at(r+depth*.74,front+depth,base-.002),at(l-depth*.74,front+depth,base-.002));
}

function doorstep(p:Pavers,at:Frame,w:number,accent:string,open:boolean,seed:number) {
  const half=open?Math.min(w*.316,2.415):1.486;
  const reach=open?1.732:1.332;
  const inner=open?.031:.273;
  const border=p.royal?'#8b6547':'#7a5643';
  p.strip(at,border,-half,half,inner,reach,.017);
  const count=open?7:5,step=(2*half-.145)/count;
  for(let i=0;i<count;i++){
    const l=-half+.072+step*i+.011;
    const shade=(p.royal?limestone:sandstone)[Math.floor(noise(seed+i*17)*6)];
    p.strip(at,shade,l,l+step-.023,inner+.036,reach-.246,.031);
  }
  p.strip(at,accent,-half+.057,half-.057,reach-.231,reach-.054,.036);
  for(const s of sides){
    const x=(half-.231)*s;
    p.face(brass,at(x-.122,reach-.139,.043),at(x,reach-.212,.043),
      at(x+.122,reach-.139,.043),at(x,reach-.067,.043));
    p.strip(at,light,x-.041,x+.041,reach-.164,reach-.115,.051);
  }
  if(!p.compact)p.strip(at,'#e6be81',-half+.074,half-.074,reach-.265,reach-.221,.04);
}

function* market(p:Pavers){
  const {minX,maxX}=TOWN_BOUNDS;
  yield* boulevard(p,MARKET,0,4.966,[
    [minX+.68,-140.54],[-129.65,-111.8],[-100.45,-88.2],[-75.12,-59.73],
    [-49.84,-44],[-44,-34.6],[-34.6,-24.1],[-24.1,-19.16],[-16.4,-8.23],
    [6.7,15.9],[18.9,28.62],[28.62,40.98],[45.39,48.11],[66.82,maxX-.8],
  ],448,'walk');
  for(const sign of sides) {
    const z=sign*42;
    for(const s of sides) {
      const line=course(MARKET,0,z+3.667*s,s);
      for(const [l,r] of [[-46.2,-31.3],[-30,-17.8],[-17.8,-5.9],[5.9,19.6],[19.6,31.2],[31.2,42.1]]){
        run(p,line,l,r,Math.round(l*73)+sign*29+s*115,'minor');
        p.close(); yield;
      }
    }
  }
  for(const [i,b] of SHOPS.entries()){
    const f=b.z<0?1:-1,front=b.z+f*b.d*.5,back=b.z-f*b.d*.5;
    const at=course(MARKET,b.x,front,f),rear=course(MARKET,b.x,back,-f);
    const half=b.w*.5,open=b.style==='arcade';
    if(!open)contact(p,at,-half,half,.117,.334);
    contact(p,rear,-half,half,.091,.374);
    doorstep(p,at,b.w,b.trim,open,1607+i*173);
    const apron=course(MARKET,b.x,front+f*1.672,f);
    for(const s of sides) {
      const w=open?2.694:1.764;
      run(p,apron,s<0?-half+.087:w,s<0?-w:half-.087,3631+s*109+i*527,'service');
      const x=b.x+s*half;
      contact(p,course(MARKET,x,b.z,s,true),-b.d*.5+.16,b.d*.5-.16,.069,.236);
      pocket(p,rear,s*(half-1.247),.51,1963+s*643+i*107,false);
    }
    p.close();yield;
    run(p,course(MARKET,b.x,back-f*.836,-f),-half+.173,half-.173,i*387+164,'service');
    p.close();yield;
  }
  for(const [i,stand] of STALLS.entries()) {
    const s=Math.sign(stand.z);
    const at=course(MARKET,stand.x,stand.z,-s);
    contact(p,at,-2.617,2.617,1.733,.286);
    for(const sign of sides){
      contact(p,at,sign*2.87-.129,sign*2.87+.129,1.978,.173);
      contact(p,at,sign*2.87-.129,sign*2.87+.129,-1.77,.157);
    }
    if(!p.compact)pocket(p,at,-2.28,-2.27,i*113+614,i%3===2);
    p.close();yield;
  }
  for(const [i,[x,z]] of LINDENS.entries()){
    rootRing(p,course(MARKET,x,z),.924,1961+i*163,true);
    p.close();yield;
  }
  for(const [i,[x,z,k]] of FLOWERING_TREES.entries()){
    const at=course(MARKET,x,z);
    if(Math.abs(x)<48&&Math.abs(z)<37)continue;
    rootRing(p,at,.779*k,i*229+881,false);
    p.close();yield;
  }
}

// The inner guilds sit closer to the south promenade than the outer
// workshops. Step the kerb in here, stopping before each actual doorstep.
function* promenade(p:Pavers,sign:number){
  for(const side of sides)for(const inner of [true,false]) {
    const width=side<0?(inner?2.612:5.34):(inner?4.681:3.374);
    const at=course(CASTLE,0,69+side*width,side,false,ROYAL_PAVING);
    const left=inner?10.37:72.46,right=inner?55.54:120.31;
    const cuts:Range[]=[];
    if(!inner)cuts.push([90.8,101.54]);
    for(const m of HOUSES){
      const x=m.x*sign;
      if(x<left||x>right||Math.abs(m.z-69)>18||(m.z-69)*side<0)continue;
      cuts.push([x-1.952,x+1.952]);
    }
    cuts.sort((a,b)=>a[0]-b[0]);
    let start=left;
    for(const [l,r] of [...cuts,[right,right]]){
      const count=Math.ceil((l-start)/11);
      for(let i=0;i<count&&l-start>1.38;i++){
        const a=start+(l-start)*i/count,b=start+(l-start)*(i+1)/count;
        const finish=inner&&side<0?'minor':'walk';
        run(p,at,sign>0?a:-b,sign>0?b:-a,Math.round(a*309)+side*53+sign*365,finish);
        p.close();yield;
      }
      start=Math.max(start,r);
    }
  }
}

function* royal(p:Pavers){
  const o=CASTLE,base=ROYAL_PAVING;
  for(const s of sides){
    yield* boulevard(p,o,s*64,4.947,[
      [-121,-101],[-101,-76.7],[-61.34,-46.61],[-34.96,-14.92],
      [-14.92,9.42],[24.84,46.26],[46.26,61.2],[76.3,87.14],
    ],781+s*137,'minor',true,base);
    yield* boulevard(p,o,s*96,5.092,[[-35.32,-18.53],[-18.53,8.42]],231+s*143,'service',true,base);
    yield* boulevard(p,o,s*96,4.099,[[24.41,43.965],[44.39,47.16],[59.61,62.08]],893+s*49,'service',true,base);
    const span=(l:number,r:number):Range=>s<0?[-r,-l]:[l,r];
    yield* boulevard(p,o,17,6.161,[span(57.31,58.82),span(70.09,88.77),span(103.1,126.95)],
      894+s*477,'minor',false,base);
    yield* boulevard(p,o,-41,4.123,[span(71.61,87.68),span(103.07,119.83)],254+s*117,'service',false,base);
    yield* boulevard(p,o,-69,5.629,[span(9.76,26.1),span(37.04,57.13)],711+s*631,'minor',false,base);
    yield* promenade(p,s);
  }
  yield* boulevard(p,o,0,5.675,[[14.26,23.71],[29.91,39.04],[40.67,45.48],[48.64,56.73],[56.73,65.74]],
    592,'minor',true,PAVING);
  yield* boulevard(p,o,0,6.951,[[78.93,90.42],[96.033,103.62]],387,'minor',true,base);
  for(const [i,m] of HOUSES.entries()){
    const sign=facing(m);
    const front=course(o,m.x,m.z+sign*m.d*.5,sign,false,base);
    const back=course(o,m.x,m.z-sign*m.d*.5,-sign,false,base);
    contact(p,front,-m.w*.5,m.w*.5,.126,.343);
    contact(p,back,-m.w*.5,m.w*.5,.127,.31);
    doorstep(p,front,m.w,m.accent,false,i*87+661);
    if(!p.compact)pocket(p,back,m.w*.36,.73,i*311+705,false);
    p.close();yield;
  }
  for(const [i,[x,z,tree]] of CITY_TREES.entries()){
    if(Math.abs(x)>131||z>=95||z<=-121||tree==='pine')continue;
    const court=Math.abs(x)<45&&z>-52&&z<44;
    const at=course(o,x,z,1,false,court?PAVING:base);
    rootRing(p,at,TREE_SHAPE[tree].radius,i*73+119,Math.abs(z-69)<11);
    p.close();yield;
  }
}

export class StreetMargins {
  readonly group=new THREE.Group();
  private readonly paint=marketPaint();
  private released=false;

  constructor(compact:boolean,staged=false) {
    this.group.name='檐下 · 路肩与水篦';
    if(!staged)for(const step of this.build(compact))void step;
  }

  static *assemble(compact:boolean):Generator<void,StreetMargins>{
    const roads=new StreetMargins(compact,true);
    let done=false;
    try{
      yield* roads.build(compact);
      done=true;
      return roads;
    }finally{
      if(!done)roads.dispose();
    }
  }

  private *build(compact:boolean){
    for(const ward of [false,true]){
      const p=new Pavers(compact,ward);
      yield* (ward?royal(p):market(p));
      const g=yield* p.finish();
      const mesh=new THREE.Mesh(g,this.paint);
      mesh.name=ward?'王都 · 御道边石':'归帆集 · 砖带与水沟';
      mesh.userData.district=ward?'castle':'market';
      mesh.receiveShadow=true;
      mesh.castShadow=false;
      this.group.add(mesh);
      clipStaticRanges(mesh,p.blocks);
      yield;
    }
  }

  dispose(){
    if(this.released)return;
    this.released=true;
    for(const mesh of this.group.children)(mesh as THREE.Mesh).geometry.dispose();
    this.group.clear();
    this.paint.dispose();
  }
}

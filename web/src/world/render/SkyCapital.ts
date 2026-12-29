import * as THREE from 'three';
import {
  SKY_ISLANDS, SKY_BRIDGES, SKY_LAUNCH, SKY_PLOTS, SKY_RINGS, skyAscend, skyBridgeHeight,
  type SkyBridge, type SkyIsland, type SkyRing,
} from '../graph/skyCapital';
import { CourtBuilder, windStone } from './painterly/windStone';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import { assembleSkyCapitalHalls } from './skyCapitalHalls';
import { assembleSkyCapitalGardens } from './skyCapitalGardens';
import { grassIsland, IslandSoil, SkyCapitalMeadow } from './skyCapitalMeadow';

type Point=readonly [number,number,number];
// Share one typed staging buffer between successive spans and islands.
// The shape helpers are still CourtBuilder's. Only the destination changes,
// avoiding six growing JavaScript arrays and their peak copies per mesh.
class SkyStone extends CourtBuilder {
  private cursor=0;
  private points=new Float32Array(12288);
  private directions=new Float32Array(12288);
  private pigments=new Float32Array(12288);
  private coords=new Float32Array(8192);
  private brushes=new Float32Array(4096);
  private readonly tones=new Map<string,THREE.Color>();

  override quad(a:Point,b:Point,c:Point,d:Point,color:string,finish:number,u=0,v=0,w=1,h=1){
    const begin=this.cursor;
    if(begin===this.brushes.length){
      const grow=(data:Float32Array)=>{
        const next=new Float32Array(data.length*2);
        next.set(data);
        return next;
      };
      this.points=grow(this.points);
      this.directions=grow(this.directions);
      this.pigments=grow(this.pigments);
      this.coords=grow(this.coords);
      this.brushes=grow(this.brushes);
    }
    let tint=this.tones.get(color);
    if(!tint){tint=new THREE.Color(color);this.tones.set(color,tint);}
    const e=b[0]-a[0],f=b[1]-a[1],g=b[2]-a[2],i=d[0]-a[0],j=d[1]-a[1],k=d[2]-a[2];
    const x=f*k-g*j,y=g*i-e*k,z=e*j-f*i,scale=1/(Math.sqrt(x*x+y*y+z*z)||1);
    for(let t=0;t<4;t++){
      const p=t===0?a:t===1?b:t===2?c:d;
      const id=begin+t,q=id*3;
      this.points[q]=p[0];this.points[q+1]=p[1];this.points[q+2]=p[2];
      this.directions[q]=x*scale;this.directions[q+1]=y*scale;this.directions[q+2]=z*scale;
      this.pigments[q]=tint.r;this.pigments[q+1]=tint.g;this.pigments[q+2]=tint.b;
      this.coords[2*id]=t===0||t===3?u:u+w;
      this.coords[2*id+1]=t<2?v:v+h;
      this.brushes[id]=finish;
    }
    this.cursor+=4;
  }

  override mesh(material:THREE.Material,name:string){
    const g=new THREE.BufferGeometry(),n=this.cursor;
    const idx=n<65536?new Uint16Array(n*1.5):new Uint32Array(n*1.5);
    for(let i=0,j=0;i<n;i+=4,j+=6){
      idx[j]=idx[j+3]=i;idx[j+1]=i+1;idx[j+2]=idx[j+4]=i+2;idx[j+5]=i+3;
    }
    g.setIndex(new THREE.BufferAttribute(idx,1));
    const attribute=(key:string,data:Float32Array,size:number)=>
      g.setAttribute(key,new THREE.BufferAttribute(data.slice(0,n*size),size));
    attribute('position',this.points,3);
    attribute('normal',this.directions,3);
    attribute('tint',this.pigments,3);
    attribute('uv',this.coords,2);
    attribute('aBrush',this.brushes,1);
    g.computeBoundingSphere();
    this.cursor=0;
    const mesh=new THREE.Mesh(g,material);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  }

  *lawn(site:SkyIsland,edge:number,n:number){
    const soil=new IslandSoil(site);
    const rows=Math.ceil((edge-.031)/1.55);
    let radius=edge;
    for(let j=1;j<=rows;j++){
      const inner=edge-(edge-.031)*j/rows,first=this.cursor;
      this.lathe(site.x,site.y,site.z,[[radius,0],[inner,0]],'#ffffff',4,n);
      // All coincident vertices sample the same ground pigment, including
      // the azimuth seam. Keep the top exactly on the travel surface.
      for(let i=first*3;i<this.cursor*3;i+=3) {
        const dye=soil.sample(this.points[i],this.points[i+2]).pigment;
        this.pigments[i]=dye.r;
        this.pigments[i+1]=dye.g;
        this.pigments[i+2]=dye.b;
      }
      radius=inner;
      if(j%4===0)yield;
    }
  }
}

type District={
  group:THREE.Group;
  update?(dt:number,feet:THREE.Vector3,reduced:boolean):void;
  dispose():void;
};
const tau=2*Math.PI, sin=Math.sin,cos=Math.cos;
const ivory='#f4e6cd', limestone='#d7c6b5', shade='#908293', blue='#284f78';
const jade='#258a8b', brass='#e6ab58', gilt='#ffe292', glass='#6edef2', bronze='#a86945';
const rock=['#63728b','#6e7a96','#76829b','#8a8393','#a79897','#b7a9a1'];
const paving=[ivory,'#e8d7bd','#efe2c4','#f4ecd4','#e1d6c7'];
const clamp=(u:number)=>Math.max(0,Math.min(1,u));
const point=(p:THREE.Vector3):Point=>[p.x,p.y,p.z];

// A box swept between two transverse sections. Every course uses the same
// endpoints for its cap and sides, including the curved ribs below a span.
type Section=(d:number,u:number,y:number)=>Point;
function course(a:CourtBuilder,p:Section,lo:number,hi:number,x:number,w:number,
  h0:number,h1:number,depth:number,tint:string,kind:number,ends=false) {
  const l=x-w*.5,r=x+w*.5;
  const A=p(lo,l,h0),B=p(hi,l,h1),C=p(hi,r,h1),D=p(lo,r,h0);
  const E=p(lo,l,h0-depth),F=p(hi,l,h1-depth),G=p(hi,r,h1-depth),H=p(lo,r,h0-depth);
  a.quad(A,B,C,D,tint,kind,lo,0,hi-lo,w);
  a.quad(E,H,G,F,tint,kind,0,lo,w,hi-lo);
  a.quad(E,F,B,A,tint,kind,lo,0,hi-lo,depth);
  a.quad(H,D,C,G,tint,kind,0,lo,depth,hi-lo);
  if(ends) {
    a.quad(E,A,D,H,tint,kind);
    a.quad(F,G,C,B,tint,kind);
  }
}

/** The cliff is a continuous envelope, with an eccentric keel and sloping
 * shelves. Subsidiary columns and quartz veins enter the same mass. */
function* bedrock(a:CourtBuilder,p:SkyIsland,index:number,n:number){
  const {x,y,z,r}=p, phase=1.91*index;
  const keel=r*(.934+.104*cos(index*2.19));
  const layers=[
    [.014,1.01],[.082,.93],[.13,.84],[.174,.79],[.18,.70],[.286,.678],
    [.364,.57],[.384,.492],[.55,.449],[.642,.406],[.73,.29],[.769,.248],
    [.869,.227],[.936,.159],[.959,.113],[.985,1.29/keel],
  ];
  const ring=(k:number,j:number):Point=>{
    const [size,depth]=layers[k],t=j*tau/n;
    const wave=.48*sin(5*t+phase)+.23*sin(11*t+.9)+.19*cos(17*t-phase)+.1*sin(23*t+2.5*depth);
    const ledge=.054*sin(3*t+.9*phase)+.021*cos(8*t+phase);
    const rad=r*size*(1+Math.min(.178,(1-size)*.733)*wave);
    const drop=depth+ledge*depth*(1-depth)*3.25+depth*(1-depth)*.036*wave;
    return [x+r*.152*depth*cos(phase)+rad*sin(t),y-keel*drop,z+r*.144*depth*sin(phase)+rad*cos(t)];
  };
  for(let k=1;k<layers.length;k++){
    const tint=rock[Math.floor((k-1)*rock.length/layers.length)];
    for(let i=0;i<n;i++){
      a.quad(ring(k-1,i),ring(k-1,i+1),ring(k,i+1),ring(k,i),
        k===8||k===12?'#627684':tint,4);
    }
    if(k%5===0)yield;
  }
  const count=9+Math.ceil(r*.23);
  for(let i=0;i<count;i++){
    const angle=tau*i/count+.13*cos(i*3+phase);
    const size=r*(.114+.048*cos(2.17*i)), b=r*.763;
    const h=r*(.271+.26*(.5+.5*sin(1.73*i+phase)));
    const dx=x+b*sin(angle),dz=z+b*cos(angle);
    a.lathe(dx,y,dz,[[.044,-h],[size*.63,-h*.78],[size*.69,-h*.52],
      [size,-h*.39],[size*1.11,-h*.23],[size*.8,-1.46]],
      rock[(i+index)%4+1],4,9,angle,.088);
    if((i+index)%3===0){
      const q=size*.28;
      a.lathe(dx,y,dz,[[.014,-h-q*2.1],[q,-h+q],[q*.9,-h*.69]],glass,6,6,angle);
      a.band(dx,y-h+q*.55,dz,q*1.14,q*.31,.12,brass,8);
    }
    if(i%6===5)yield;
  }
  const cx=x+r*.152*cos(phase),cz=z+r*.144*sin(phase);
  a.lathe(cx,y,cz,[[.019,-keel-r*.135],[r*.047,-keel],[r*.063,-keel*.958],
    [r*.049,-keel*.878]],'#4fced5',6,7,phase);
  a.band(cx,y-keel*.971,cz,r*.065,r*.02,.16,brass,12);
  // Three receding courses carry the platform above the fractured upper rim.
  a.lathe(x,y,z,[[r*.905,-2.01],[r*.993,-1.69],[r*.993,-1.39],
    [r-.123,-1.26],[r-.123,-.49],[r+.024,-.346],[r+.024,-.047]],limestone,0,n);
  a.lathe(x,y,z,[[r-.26,-1.388],[r-.056,-1.304],[r-.049,-1.107],
    [r-.184,-1.049]],blue,3,n);
  a.lathe(x,y,z,[[r-.165,-.62],[r-.059,-.591],[r-.06,-.486],[r-.167,-.463]],brass,2,n);
  return layers.length-1;
}

// Blend adjacent cliff normals around each ledge. Retain the real break
// between beds and the crisp arrises on the architectural facing above.
function roundCliff(mesh:THREE.Mesh,n:number,beds:number){
  const attr=mesh.geometry.getAttribute('normal');
  const row=Array.from({length:n},()=>new THREE.Vector3()),normal=new THREE.Vector3();
  for(let j=0;j<beds;j++){
    const start=4*n*j;
    for(let i=0;i<n;i++)row[i].fromBufferAttribute(attr,start+4*i);
    for(let i=0;i<n;i++){
      const prev=(i+n-1)%n;
      normal.addVectors(row[i],row[prev]).normalize();
      for(const k of [i*4,i*4+3,prev*4+1,prev*4+2])attr.setXYZ(start+k,normal.x,normal.y,normal.z);
    }
  }
}

type Lane={angle:number;length:number;half:number;bridge:boolean};
function lanesOf(p:SkyIsland){
  const lanes:Lane[]=[];
  for(const b of SKY_BRIDGES){
    if(b.from!==p.id&&b.to!==p.id)continue;
    const k=b.from===p.id?1:-1;
    lanes.push({angle:Math.atan2(b.ux*k,b.uz*k),length:p.r,half:b.half,bridge:true});
  }
  for(const q of SKY_PLOTS){
    if(q.island!==p.id)continue;
    const x=q.x-p.x,z=q.z-p.z;
    lanes.push({angle:Math.atan2(x,z),length:Math.hypot(x,z)-q.radius+.05,half:1.5,bridge:false});
  }
  return lanes.sort((a,b)=>a.angle-b.angle);
}

function mosaic(a:CourtBuilder,x:number,y:number,z:number,r:number,phase:number,n:number){
  const at=(t:number,d:number,lift:number):Point=>[x+d*sin(t+phase),y+lift,z+d*cos(t+phase)];
  a.lathe(x,y,z,[[r,-.011],[r,.014],[.026,.014]],'#b4d9ce',1,n);
  a.quad([x-.063,y+.022,z+.063],[x+.063,y+.022,z+.063],[x+.063,y+.022,z-.063],
    [x-.063,y+.022,z-.063],gilt,2);
  for(const [d,w,tone] of [[.983,.135,blue],[.831,.023,brass],[.672,.031,jade],
    [.319,.086,blue],[.204,.198,brass]] as const){
    for(let i=0;i<n;i++){
      const s=tau*i/n,e=tau*(i+1)/n;
      a.quad(at(s,r*d,.019),at(e,r*d,.019),at(e,r*(d-w),.019),at(s,r*(d-w),.019),tone,2);
    }
  }
  for(let i=0;i<16;i++){
    const t=i*tau/16;
    a.quad(at(t,r*.213,.024),at(t-.168,r*.414,.024),at(t,r*(i%2 ? .581 : .794),.024),
      at(t+.168,r*.414,.024),i%2?jade:brass,2);
    a.quad(at(t,r*.865,.024),at(t-.069,r*.913,.024),at(t,r*.965,.024),
      at(t+.069,r*.913,.024),gilt,2);
  }
}

function* terrace(a:SkyStone,p:SkyIsland,n:number){
  const {x,y,z,r}=p;
  const edge=r/cos(Math.PI/n),hub=Math.min(6.6,r*.25);
  // A flat landable surface up to the inscribed circle. The middle of
  // the small pole ring is capped separately to avoid zero area faces.
  if(grassIsland(p)){
    a.lathe(x,y,z,[[edge,-.185],[edge,0]],limestone,0,n);
    yield* a.lawn(p,edge,n);
  }else a.lathe(x,y,z,[[edge,-.185],[edge,0],[.031,0]],'#e5d3b8',1,n);
  a.quad([x-.04,y-.003,z+.04],[x+.04,y-.003,z+.04],[x+.04,y-.003,z-.04],[x-.04,y-.003,z-.04],ivory,1);
  const lanes=lanesOf(p);
  const radial=(t:number,d:number,h:number):Point=>[x+sin(t)*d,y+h,z+cos(t)*d];
  for(let i=0;i<n;i++){
    const b=tau*i/n,e=tau*(i+1)/n,t=(b+e)/2;
    if(lanes.some(l=>l.bridge&&cos(t-l.angle)>0&&Math.abs(sin(t-l.angle))*r<l.half+1.2+r*Math.PI/n))continue;
    a.quad(radial(b,r+.047,-.082),radial(e,r+.047,-.082),
      radial(e,r+.047,.088),radial(b,r+.047,.088),brass,2);
    a.quad(radial(b,r+.047,.088),radial(e,r+.047,.088),
      radial(e,r-.442,.088),radial(b,r-.442,.088),i%5?ivory:jade,1);
    a.quad(radial(e,r-.442,-.04),radial(b,r-.442,-.04),
      radial(b,r-.442,.088),radial(e,r-.442,.088),limestone,0);
    a.quad(radial(b,r-.584,.007),radial(e,r-.584,.007),
      radial(e,r-.689,.007),radial(b,r-.689,.007),blue,2);
    if(i%3===0){
      // A short return beds the bronze lozenge into the limestone band.
      const cleat:Section=(d,u,h)=>radial(t+u/r,r+d,h);
      course(a,cleat,-.29,.05,0,.493,-.221,-.367,1.072,blue,3,true);
      const f=(u:number,h:number)=>radial(t+u/r,r+.056,h);
      a.quad(f(-.382,-.872),f(0,-1.42),f(.382,-.872),f(0,-.315),brass,2);
      const q=(u:number,h:number)=>radial(t+u/r,r+.064,h);
      a.quad(q(-.232,-.872),q(0,-1.234),q(.232,-.872),q(0,-.511),jade,2);
    }
  }
  yield;
  for(let i=0;i<lanes.length;i++){
    const l=lanes[i],t=l.angle;
    const left=(t-lanes[(i+lanes.length-1)%lanes.length].angle+tau)%tau;
    const right=(lanes[(i+1)%lanes.length].angle-t+tau)%tau;
    const clip=(angle:number)=>angle<Math.PI?Math.tan(angle/2):Infinity;
    const section=(d:number,u:number,h:number):Point=>[x+sin(t)*d+cos(t)*u,y+h,z+cos(t)*d-sin(t)*u];
    const path=(d:number,side:number,part:number,level:number)=>{
      const width=THREE.MathUtils.lerp(Math.min(2.45,l.half),l.half,d/l.length);
      const lim=lanes.length===1?width:Math.min(width,d*clip(side<0?left:right));
      return section(d,side*lim*part,level);
    };
    // The angular bisectors clip neighbouring tapered walks. No two
    // paving fields compete for the same pixels at a narrow fork.
    const near=Math.min(.56*hub,l.length*.63),rows=Math.ceil((l.length-near)/1.23);
    for(let j=0;j<rows;j++){
      const d0=near+(l.length-near)*j/rows,d1=near+(l.length-near)*(j+1)/rows;
      for(const k of [-1,1]){
        const strip=(lo:number,hi:number,tone:string,finish:number)=>{
          const b=k>0?lo:hi,e=k>0?hi:lo;
          a.quad(path(d0,k,b,.009),path(d1,k,b,.009),path(d1,k,e,.009),path(d0,k,e,.009),
            tone,finish,d0,0,d1-d0,(hi-lo)*l.half);
        };
        strip(0,.841,paving[(i*2+j+(k+1))%paving.length],0);
        strip(.841,.908,j%4?jade:blue,2);
        strip(.908,.948,brass,2);
        strip(.948,1,limestone,0);
      }
    }
    yield;
  }
  mosaic(a,x,y,z,hub,lanes[0].angle,n);
}

// Lane coordinates use a transverse +X and forward +Z. Only the narrow
// outer reveals are stepped. The walking surface follows the shared curve.
function* span(a:CourtBuilder,s:SkyBridge,compact:boolean){
  const {start,end,half,ux,uz}=s;
  const deck=(d:number)=>skyBridgeHeight(s,d);
  const p:Section=(d,u,y)=>[s.a.x+d*ux+u*uz,y,s.a.z+d*uz-u*ux];
  const extent=end-start;
  const chord=(r:number)=>Math.sqrt(r*r-(half+.58)**2)-.17;
  const first=chord(s.a.r),last=s.length-chord(s.b.r);
  const slabs=Math.ceil(extent/1.58);
  for(let i=-1;i<=slabs;i++){
    const d=i<0?first:start+extent*i/slabs;
    const e=i===slabs?last:start+extent*(i+1)/slabs;
    const y=deck(d),z=deck(e);
    course(a,p,d,e,0,2*half+.698,y-.019,z-.019,.624,limestone,0,i<0||i===slabs);
    const skin=(l:number,r:number,tone:string,kind:number)=>{
      a.quad(p(d,l,y+.004),p(e,l,z+.004),p(e,r,z+.004),p(d,r,y+.004),tone,kind,d,0,e-d,r-l);
    };
    skin(-half+.426,half-.426,paving[(i+6)%5],0);
    if(i>=0&&i<slabs&&i%5===1){
      const emblem=(u:number,v:number,h:number)=>{
        const d0=(d+e)*.5+v;
        return p(d0,u,deck(d0)+h);
      };
      for(const [size,tint,lift] of [[.608,blue,.012],[.488,brass,.017],[.299,jade,.022]] as const){
        a.quad(emblem(-size*.63,0,lift),emblem(0,size,lift),emblem(size*.63,0,lift),
          emblem(0,-size,lift),tint,2);
      }
    }
    for(const k of [-1,1]){
      const side=(u:number,v:number,tone:string,kind:number)=>skin(k>0?u:-v,k>0?v:-u,tone,kind);
      side(half-.426,half-.161,i%3?jade:blue,2);
      side(half-.161,half-.086,brass,2);
      side(half-.086,half+.021,ivory,0);
      const edge=k*(half+.216);
      course(a,p,d,e,edge,.267,y-.508,z-.508,.234,blue,3);
      course(a,p,d,e,edge,.316,y-.463,z-.463,.072,brass,2);
      if(i<0||i===slabs)continue;
      // The curb is a stair of individual cut blocks. Set each on the
      // battered outer lip so none projects into the traveller's capsule.
      const steps=Math.max(1,Math.ceil(Math.abs(y-z)/.182));
      for(let j=0;j<steps;j++){
        const lo=d+(e-d)*j/steps,hi=d+(e-d)*(j+1)/steps;
        const tread=.093+Math.max(deck(lo),deck(hi));
        course(a,p,lo,hi,edge,.366,tread,tread,.35,ivory,0,true);
      }
      for(const [above,height,width,tone,finish] of [
        [.589,.119,.133,jade,2],[1.102,.158,.184,blue,3],[1.174,.073,.232,brass,2],
      ] as const)course(a,p,d,e,edge,width,y+above,z+above,height,tone,finish);
    }
    if(i%10===0)yield;
  }
  const posts=Math.ceil(extent/3.33);
  const archDrop=Math.min(12,.194*extent);
  const underside=(d:number)=>{
    const t=clamp((d-start)/extent);
    return deck(d)-.603-archDrop*(1-Math.sqrt(4*t*(1-t)));
  };
  for(const k of [-1,1]){
    const rail=k*(half+.217),rib=k*(half-.063);
    const cuts=2*Math.ceil(extent/(compact?4.74:3.71));
    // Follow an elliptical intrados. Cosine spacing preserves the tight
    // turn at both springers while the shallow crown keeps a solid key.
    const at=(i:number)=>start+extent*(.5-.5*cos(Math.PI*i/cuts));
    for(let i=0;i<cuts;i++){
      const d=at(i),e=at(i+1),y=underside(d),z=underside(e);
      course(a,p,d,e,rib,.744,y,z,.885,i%2?ivory:limestone,0);
      course(a,p,d,e,rib,.803,y-.749,z-.749,.195,blue,3);
      course(a,p,d,e,rib,.819,y-.816,z-.816,.061,gilt,2);
    }
    yield;
    for(let i=0;i<=posts;i++){
      const d=start+extent*i/posts,y=deck(d);
      const terminal=i===0||i===posts;
      const weight=terminal ? .198 : .164;
      const centre=p(d,rail,y),dx=centre[0],dz=centre[2];
      a.lathe(dx,y,dz,[[weight,-.225],[weight,.273],[weight*.622,.419],
        [weight*.631,.988],[weight,1.061],[weight,1.19],[.019,1.235]],ivory,0,compact?6:8);
      if(terminal||i%4===0){
        a.lathe(dx,y,dz,[[.123,1.164],[.194,1.285],[.131,1.534],[.021,1.65]],glass,6,8);
        a.band(dx,y+1.204,dz,.208,.097,.063,brass,8);
      }
      if(terminal){
        // The pier continues inward to the rock, past the island chord.
        const inner=i===0?d-s.a.r*.44:d+s.b.r*.44;
        const lo=Math.min(inner,d-.53),hi=Math.max(inner,d+.53);
        course(a,p,lo,hi,rib,1.16,y-.66,y-.66,archDrop+1.1,shade,0,true);
        course(a,p,lo-.141,hi+.141,rib,1.51,y-archDrop-.593,y-archDrop-.593,.418,limestone,0,true);
        course(a,p,lo-.072,hi+.072,rib,1.34,y-archDrop-.984,y-archDrop-.984,.193,brass,2,true);
      }else{
        const gap=deck(d)-.51-underside(d);
        course(a,p,d-.211,d+.211,rib,.455,y-.492,y-.492,gap+.244,limestone,0,true);
      }
      if(i<posts){
        const mid=d+extent/posts*.5;
        const plane=(u:number,h:number)=>p(mid+k*u,rail,deck(mid+k*u)+h);
        for(const side of [-1,1]){
          const tip=plane(0,.973),toe=plane(0,.284);
          const corner=plane(side*.398,.611),inner=plane(side*.232,.606);
          // A double-sided enamel lozenge framed by opposing linked kites.
          const heel=plane(0,.398),head=plane(0,.843);
          a.quad(toe,corner,inner,heel,brass,2);
          a.quad(heel,inner,corner,toe,brass,2);
          a.quad(corner,tip,head,inner,brass,2);
          a.quad(inner,head,tip,corner,brass,2);
        }
      }
      if(i%8===0)yield;
    }
  }
}

// A continuous glow follows the wind lane. The two shorter veils under
// the hanging gardens use the same atmospheric pass with faster streaks.
function currentMaterial(journey:THREE.Vector4){
  const fields='varying vec3 vCapitalWorld, vCapitalTint; varying vec2 vCapitalPath; varying float vCapitalKind;';
  const m=shadowed(painterlyAir(),{
    key:'sky-capital-current-v1',
    side:THREE.DoubleSide,
    vertexPars:fields+'attribute vec3 tint; attribute float aBrush;',
    vertex:`
      #include <begin_vertex>
      vCapitalWorld=(modelMatrix*vec4(position,1.)).xyz;
      vCapitalTint=tint; vCapitalPath=uv; vCapitalKind=aBrush;
    `,
    fragmentPars:fields+'uniform vec4 uCapitalJourney;',
    fragment:`
      vec3 site=vCapitalWorld;
      float time=uCapitalJourney.w;
      float u=vCapitalPath.x, v=vCapitalPath.y;
      bool cascade=vCapitalKind>1.5;
      float local=1.-smoothstep(19.,103.,length(site-uCapitalJourney.xyz));
      float phase=v*(cascade?1.21:.29)-time*(cascade?8.:6.);
      float lace=.5+.5*sin(phase*1.53+u*3.47);
      float peak=pow(.5+.5*cos(phase+2.14*lace),4.);
      float edge=1.-smoothstep(.22,1.,abs(2.*u-1.));
      float glow=1.-smoothstep(.015,.129+fwidth(u),abs(u-.41-.078*lace));
      float strength=edge*(.18+.29*lace+.47*peak+.36*glow);
      float coverage;
      if(cascade){
        float fall=clamp(v/vCapitalKind,0.,1.);
        float grain=aNoise(vec2(18.*u,v*.33-time*3.7));
        float stream=.42+.36*smoothstep(.17,.75,grain);
        coverage=strength*stream*(1.-smoothstep(.59,1.,fall));
      }else{
        coverage=strength*(.22+.41*local);
      }
      coverage*=smoothstep(.24,2.,distance(site,cameraPosition));
      vec3 light=cloudSky()*.47+cloudSun()*.21+vec3(.38,.42,.47)+stormLight(site,vec3(0.,1.,0.));
      vec3 col=vCapitalTint*light+vec3(.19,.31,.36)*(peak+.63*glow);
      gl_FragColor=vec4(air(col,site),clamp(coverage,0.,.9));
    `,
  });
  const paint=m.onBeforeCompile;
  m.onBeforeCompile=function(shader,renderer){
    paint.call(this,shader,renderer);
    shader.uniforms.uCapitalJourney={value:journey};
  };
  m.depthWrite=false;
  m.transparent=true;
  m.forceSinglePass=true;
  return m;
}

function spring(art:CourtBuilder,flow:CourtBuilder,p:SkyIsland,t:number,compact:boolean){
  const count=compact?16:24, reach=p.r*.8, mouth=p.y-1.78;
  const at=(d:number,u:number,y:number):Point=>[p.x+d*sin(t)+u*cos(t),y,p.z+d*cos(t)-u*sin(t)];
  // A recessed, blue-tiled spillway built into the lower facing. It never
  // intrudes on the walkable lawn or any of the island-edge openings.
  course(art,at,p.r-1.72,p.r+1.54,0,4.11,mouth,mouth,.55,limestone,0,true);
  course(art,at,p.r-1.39,p.r+1.56,0,3.52,mouth+.059,mouth+.059,.112,jade,3,true);
  for(const k of [-1,1]){
    course(art,at,p.r-.91,p.r+1.68,k*1.89,.48,mouth+.28,mouth+.28,.75,blue,3,true);
    course(art,at,p.r-1.15,p.r+1.741,k*1.89,.52,mouth+.33,mouth+.33,.142,brass,2,true);
  }
  for(let j=0;j<7;j++){
    const v=(j-3)*.46, height=reach*(.63+.35*cos(j*1.75)**2);
    const jet=(s:number,side:number)=>{
      const width=(.342+.065*cos(3.7*j))*(1+.25*s+.56*s*s);
      const speed=1.91+.32*cos(j*1.95);
      const x=p.r+1.36+speed*s+.11*sin(j+s*8)+1.8*s*s;
      return at(x,v*(1+.34*s*s)+side*width+.12*s*sin(j),mouth+.119-height*s*s);
    };
    for(let i=0;i<count;i++){
      const b=i/count,e=(i+1)/count;
      flow.quad(jet(b,-1),jet(b,1),jet(e,1),jet(e,-1),j%3?'#b9edee':'#e2f9fa',
        height,0,height*b*b,1,height*(e*e-b*b));
    }
  }
}

function hoop(a:CourtBuilder,gate:SkyRing,compact:boolean){
  const origin=new THREE.Vector3(gate.x,gate.y,gate.z);
  const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),
    new THREE.Vector3(gate.dx,gate.dy,gate.dz));
  const tmp=new THREE.Vector3();
  const at=(t:number,r:number,h:number):Point=>point(tmp.set(cos(t)*r,sin(t)*r,h).applyQuaternion(q).add(origin));
  const n=compact?36:48, inner=gate.r/cos(Math.PI/n)+.024;
  const path=[[0,-.111],[.067,-.216],[.269,-.202],[.382,-.103],
    [.382,.103],[.269,.202],[.067,.216],[0,.111],[0,-.111]];
  const tones=[gilt,blue,brass,jade,brass,blue,gilt,glass];
  for(let i=0;i<n;i++){
    const s=tau*i/n,e=tau*(i+1)/n;
    for(let k=0;k<tones.length;k++){
      const [r,h]=path[k],[r1,h1]=path[k+1];
      a.quad(at(s,inner+r,h),at(e,inner+r,h),at(e,inner+r1,h1),at(s,inner+r1,h1),
        tones[k],k===7?6:2);
    }
  }
  for(let j=0;j<12;j++){
    const t=j*tau/12,r=inner+.197;
    const long=j%3===0;
    const tip=r+(long?1.267:.704);
    for(const side of [-1,1]){
      const s=t-side*.071,e=t+side*.071;
      const root=at(t,r-.131,side*.202),left=at(s,r+.129,side*.117);
      const right=at(e,r+.129,side*.117),head=at(t,tip,side*.037);
      a.quad(root,left,head,right,long?gilt:brass,2);
      a.quad(at(t,r+.041,side*.219),at(t-side*.036,r+.207,side*.172),
        at(t,tip-.189,side*.103),at(t+side*.036,r+.207,side*.172),long?glass:jade,6);
      const end=t+side*.071;
      a.quad(at(end,r+.129,side*.117),at(t,tip,side*.037),
        at(t,tip,-side*.037),at(end,r+.129,-side*.117),bronze,2);
    }
  }
}

// Parallel transport avoids the half-turn a fixed up vector suffers when
// the final climb levels out. A constant arc-length phase crosses each join.
function ascentPath(count:number){
  const route=[];
  let distance=0;
  let prev=new THREE.Vector3(),tangent=new THREE.Vector3();
  const normal=new THREE.Vector3(0,0,1),turn=new THREE.Quaternion();
  const at=(t:number)=>{
    const p=skyAscend(t);
    return new THREE.Vector3(p.x,p.y,p.z);
  };
  for(let i=0;i<=count;i++){
    const t=i/count,centre=at(t),dir=at(t+.0001).sub(at(t-.0001)).normalize();
    if(i>0){
      normal.applyQuaternion(turn.setFromUnitVectors(tangent,dir));
      distance+=centre.distanceTo(prev);
    }
    normal.addScaledVector(dir,-normal.dot(dir)).normalize();
    route.push({t,centre,distance,X:normal.clone(),Y:dir.clone().cross(normal)});
    tangent=dir;prev=centre;
  }
  return route;
}
function currents(flow:CourtBuilder,path:ReturnType<typeof ascentPath>,start:number,end:number){
  for(let i=start;i<end;i++)for(let j=0;j<3;j++){
    const strand=(k:number,side:number)=>{
      const {centre,X,Y,t,distance}=path[k];
      const a=j*tau/3+distance*.057;
      const s=clamp(Math.min(t*16,(1-t)*18));
      const r=.68+(3.74+.29*cos(distance*.043+j))*s;
      const w=side*(j===1 ? .216 : .456)*(.24+.76*s);
      return point(centre.clone().addScaledVector(X,r*cos(a)-w*sin(a))
        .addScaledVector(Y,r*sin(a)+w*cos(a)));
    };
    const d=path[i].distance;
    flow.quad(strand(i,-1),strand(i,1),strand(i+1,1),strand(i+1,-1),
      j===1?'#fff0b3':'#9efbff',1,0,d,1,path[i+1].distance-d);
  }
}

const deferred=Symbol('assemble sky capital in stages');

/** A world-space destination. Only wind phase and the districts' local
 * effects advance per frame. The ascent and island floors belong to travel. */
export class SkyCapital {
  readonly group=new THREE.Group();
  private readonly stone=windStone();
  private readonly journey=new THREE.Vector4(SKY_LAUNCH.x,SKY_LAUNCH.y,SKY_LAUNCH.z,0);
  private readonly flow=currentMaterial(this.journey);
  private readonly districts:District[]=[];
  private readonly geometry:THREE.BufferGeometry[]=[];
  private meadow?:SkyCapitalMeadow;
  private released=false;

  constructor(compact:boolean,mode?:typeof deferred) {
    this.group.name='sky-capital';
    if(mode!==deferred){
      const steps=this.populate(compact);
      while(!steps.next().done){ /* synchronous construction */ }
    }
  }

  static *assemble(compact:boolean):Generator<void,SkyCapital,void>{
    const city=new SkyCapital(compact,deferred);
    yield* city.populate(compact);
    return city;
  }

  private add(art:CourtBuilder,name:string,fluid=false){
    const mesh=art.mesh(fluid?this.flow:this.stone,name);
    this.geometry.push(mesh.geometry);
    if(fluid){
      mesh.castShadow=false;
      mesh.receiveShadow=false;
      mesh.renderOrder=2;
    }
    mesh.updateMatrix();
    mesh.matrixAutoUpdate=false;
    this.group.add(mesh);
    return mesh;
  }

  private attach(part:District){
    this.districts.push(part);
    this.group.add(part.group);
  }

  private *populate(compact:boolean):Generator<void,void,void>{
    let complete=false;
    try{
      const art=new SkyStone(),mist=new SkyStone();
      const {x,y,z,r}=SKY_LAUNCH;
      art.lathe(x,y,z,[[r,-.028],[r,.036],[.016,.036]],blue,2,40);
      mosaic(art,x,y+.026,z,r-.047,Math.PI/2,40);
      this.add(art,'sky-launch-inlay');
      yield;

      const cuts=compact?270:360, track=ascentPath(cuts);
      for(let k=0;k<3;k++){
        for(let i=0;i<5;i++){
          hoop(art,SKY_RINGS[k*5+i],compact);
          if(i===2)yield;
        }
        this.add(art,'sky-lift-'+k);
        yield;
        currents(mist,track,k*cuts/3,(k+1)*cuts/3);
        this.add(mist,'sky-current-'+k,true);
        yield;
      }

      for(const [i,island] of SKY_ISLANDS.entries()){
        const n=4*Math.ceil((island.r+15)*(compact ? .389 : .486));
        const beds=yield* bedrock(art,island,i,n);
        yield* terrace(art,island,n);
        if(island.id==='garden'||island.id==='jade'||island.id==='capital'){
          const angles=island.id==='garden'?[.611,-.605]:island.id==='capital'?[1.85]:[.53];
          for(const angle of angles)spring(art,mist,island,angle,compact);
          this.add(mist,'sky-spring-'+island.id,true);
          yield;
        }
        roundCliff(this.add(art,'sky-island-'+island.id),n,beds);
        yield;
      }

      for(const s of SKY_BRIDGES){
        yield* span(art,s,compact);
        this.add(art,'sky-bridge-'+s.from+'-'+s.to);
        yield;
      }
      this.attach(yield* assembleSkyCapitalHalls(compact));
      yield;
      const gardens=yield* assembleSkyCapitalGardens(compact);
      this.attach(gardens);
      yield;
      this.meadow=yield* SkyCapitalMeadow.assemble(compact);
      gardens.group.add(this.meadow.mesh);
      complete=true;
    }finally{
      if(!complete)this.dispose();
    }
  }

  update(dt:number,feet:THREE.Vector3,reduced:boolean){
    if(this.released||!this.group.visible)return;
    const phase=this.journey.w+(reduced?0:Math.max(0,dt));
    this.journey.set(feet.x,feet.y,feet.z,phase);
    for(const part of this.districts)part.update?.(dt,feet,reduced);
    this.meadow?.update(dt,feet,reduced);
  }

  dispose(){
    if(this.released)return;
    this.released=true;
    this.group.removeFromParent();
    this.meadow?.dispose();
    for(const part of this.districts)part.dispose();
    this.districts.length=0;
    this.group.clear();
    for(const g of this.geometry)g.dispose();
    this.geometry.length=0;
    this.stone.dispose();
    this.flow.dispose();
  }
}

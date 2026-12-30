import * as THREE from 'three';
import type { ActionEvent, ActionMove, ActionState, Body, Bolt, Cast, Side } from './actionTypes';

const TAU = Math.PI*2;
const MAX_BOLTS = 16;
const clamp = (n:number) => Math.max(0,Math.min(1,n));
const ease = (n:number) => 1-(1-n)*(1-n)*(1-n);
function ink(shade:number, body:number, light:number) {
  return { shade:new THREE.Color(shade), body:new THREE.Color(body),
    light:new THREE.Color(light).multiplyScalar(1.6) };
}
type Ink = ReturnType<typeof ink>;
const elements = {
  风: ink(0x106462,0x47eeb4,0xf6ffbe),
  潮: ink(0x25449f,0x43bbff,0xe2ffff),
  岩: ink(0x9a4632,0xffac4b,0xffefaa),
};
const ward = ink(0x3952a3,0x80eaff,0xfff5ca);
const life = ink(0x167461,0x92ed75,0xf7ffca);
const gold = ink(0xc87023,0xffcf55,0xfffdd3);
const veil = ink(0x624ba2,0xb1a1ff,0xf0fbff);
type Ground = (x:number,z:number)=>number;
type Supported = (x:number,z:number)=>boolean;
type Emitter = (side:Side,out:THREE.Vector3,move:ActionMove)=>boolean;

// Keep the collision metric in the horizontal plane. The same shader works
// across every triangle on a slope, even as a projectile shortens its path.
const DISK=0, ARC=1, LINE=2, DASH=3, SHOT=4, FLYING=5, SUPPORT=6;
const FIELD_STRIDE = 15;
const fieldVertex = `
  attribute vec4 footprint; // local across, forward, reach, half-width
  attribute vec4 timing;    // shape, fraction, sin(half angle), cos(half angle)
  attribute vec4 tint;
  varying vec4 vFoot, vTime, vTint;
  void main() {
    vFoot=footprint; vTime=timing; vTint=tint;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`;
const fieldFragment = `
  varying vec4 vFoot, vTime, vTint;
  void main() {
    float mode=vTime.x, phase=vTime.y, reach=vFoot.z, side=vFoot.w;
    vec2 p=vFoot.xy;
    float r=length(p);
    bool radial=mode<1.5 || mode>5.5;
    bool flying=mode>4.5 && mode<5.5;
    float d;
    if(radial) {
      d=reach-r;
      if(mode>.5 && mode<1.5) d=min(d,p.y*vTime.z-abs(p.x)*vTime.w);
    } else if(mode<3.5) {
      d=min(side-abs(p.x),min(p.y,reach-p.y));
    } else {
      d=side-length(vec2(p.x,p.y-clamp(p.y,0.,reach)));
    }
    float aa=clamp(fwidth(d),.012,.095);
    if(d<0.) discard;
    // Coral is reserved for enemy damage. The moving leading edge and
    // repeated chevrons remain readable without distinguishing hues.
    float danger=vTint.a;
    vec3 hue=mix(vTint.rgb,vec3(1.12,.080,.085),danger);
    vec3 tip=mix(vec3(1.13,1.46,1.4),vec3(1.55,.88,.31),danger);
    float travel=radial?r:clamp(p.y,0.,reach);
    float diff=reach*phase-travel;
    float rim=1.-smoothstep(.068,.081+aa,d);
    float key=1.-smoothstep(.023,.034+aa*.4,d);
    float fill=smoothstep(-aa,aa,diff);
    float needle=1.-smoothstep(.038,.071+aa,abs(diff));
    float mark=0.;
    if(radial) {
      float notch=min(abs(p.x),abs(p.y));
      mark=(1.-smoothstep(.023,.05+aa,notch)) * (1.-smoothstep(.18,.38,d));
      mark=max(mark, .5*(1.-smoothstep(.018,.04+aa,abs(d-.19))));
    } else {
      float chevron=abs(fract((p.y+abs(p.x)*.65)*.72)-.5);
      float arrow=(1.-smoothstep(.034,.05+aa,chevron))*(1.-smoothstep(.42,.7,abs(p.x)/side));
      mark=arrow*(mode>2.5 && mode<3.5 ? .80:.38);
    }
    // A live bolt's narrow wake gives way to a full collision disc at its head.
    float head=flying ? 1.-smoothstep(side-.045,side+aa,r) : 0.;
    if(flying) {
      needle=1.-smoothstep(.028,.065+aa,abs(r-side));
      rim*=.43; fill=0.;
    }
    float glow=max(needle,max(mark,rim));
    float alpha=(flying ? .06:.105)+.052*danger+.102*fill+.18*head;
    alpha=mix(alpha,.91,glow);
    if(mode>5.5) alpha*=.78;
    // A dark outer stroke against snow, a luminous core against grass.
    vec3 colour=mix(hue,tip,.28*rim+.52*needle);
    colour=mix(colour,mix(vec3(.025,.088,.13),vec3(.24,.012,.03),danger),key*.84);
    colour=mix(colour,vTint.rgb,mark*.38);
    gl_FragColor=vec4(colour,alpha*smoothstep(0.,aa*.6,d));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Locked aims and complete projectile paths are stationary in world space.
// Sample once per cast/bolt. On later frames slide the leading edge through
// the cached rows, keeping the collision centre at the simulation position.
class FieldGrid {
  key?:Cast|Bolt;
  rows=1;
  cols=1;
  length=0;
  readonly heights:Float32Array;
  constructor(size:number) {this.heights=new Float32Array(size);}
}

class Fields {
  private readonly data:THREE.InterleavedBuffer;
  private readonly indices:THREE.BufferAttribute;
  private readonly grids:FieldGrid[];
  private readonly resolution:number;
  private readonly step:number;
  private readonly ground?:Ground;
  private readonly supported?:Supported;
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(),new THREE.ShaderMaterial({
    vertexShader:fieldVertex, fragmentShader:fieldFragment,
    depthWrite:false, transparent:true, side:THREE.DoubleSide, forceSinglePass:true,
    polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
  }));
  private vertices=0;
  n=0;

  constructor(compact:boolean,ground?:Ground,supported?:Supported) {
    this.ground=ground;
    this.supported=supported;
    this.resolution=compact?24:32;
    this.step=compact ? .64:.48;
    const row=this.resolution+1, cast=row*row, shot=row*(compact?5:7);
    const max=2*cast+MAX_BOLTS*shot;
    this.grids=Array.from({length:2+MAX_BOLTS},(_,i)=>new FieldGrid(i<2?cast:shot));
    this.data=new THREE.InterleavedBuffer(new Float32Array(max*FIELD_STRIDE),FIELD_STRIDE)
      .setUsage(THREE.DynamicDrawUsage);
    this.indices=new THREE.BufferAttribute(new Uint16Array(max*6),1).setUsage(THREE.DynamicDrawUsage);
    const g=this.mesh.geometry;
    g.setAttribute('position',new THREE.InterleavedBufferAttribute(this.data,3,0));
    g.setAttribute('footprint',new THREE.InterleavedBufferAttribute(this.data,4,3));
    g.setAttribute('timing',new THREE.InterleavedBufferAttribute(this.data,4,7));
    g.setAttribute('tint',new THREE.InterleavedBufferAttribute(this.data,4,11));
    g.setIndex(this.indices);
    this.mesh.name='action-fields';
    this.mesh.renderOrder=4;
  }

  reset() {this.vertices=this.n=0;}

  private tri(a:number,b:number,c:number,step:number) {
    const out=this.data.array;
    const y=out[a*FIELD_STRIDE+1], u=out[b*FIELD_STRIDE+1], v=out[c*FIELD_STRIDE+1];
    // Never stitch an overpass to the bank below it.
    if(Math.max(y,u,v)-Math.min(y,u,v)>step)return;
    const ix=this.indices.array;
    ix[this.n++]=a;ix[this.n++]=b;ix[this.n++]=c;
  }

  add(key:Cast|Bolt,tx:number,tz:number,phase:number,slot:number) {
    const {move:m,side}=key, flying=slot>=2;
    let {x,z}=key;
    const shape=m.shape;
    const length=Math.hypot(tx-x,tz-z);
    const dx=length>=1e-8?(tx-x)/length:0, dz=length>=1e-8?(tz-z)/length:side==='foe'?1:-1;
    // A blocked ray on the field cannot hit, even at zero distance.
    const point=length<1e-8 && shape!=='bolt' && shape!=='guard' && shape!=='heal';
    if(this.ground && length<1e-8 && shape!=='disk' && shape!=='guard' && shape!=='heal')return;
    const type=flying?FLYING:shape==='disk'||point?DISK:shape==='arc'?ARC:shape==='line'?LINE:
      shape==='dash'?DASH:shape==='bolt'?SHOT:SUPPORT;
    const half=(m.angle??Math.PI)*.5, s=Math.sin(half), c=Math.cos(half);
    const palette=shape==='heal'?life:shape==='guard'?ward:elements[m.element];
    const reach=type===DISK?m.radius:type===ARC?m.range:type===SUPPORT ? .94:length;
    const radius=shape==='bolt'?m.radius+.4:m.radius;
    const back=type===ARC?Math.min(0,c*reach):type===DISK||type===SUPPORT?-reach:
      shape==='bolt'?-radius:0;
    const front=shape==='bolt'?reach+radius:reach;
    const width=type===ARC?reach*(c>0?s:1):type===DISK||type===SUPPORT?reach:radius;
    if(!(width>0 && front>back)) return;
    if(type===DISK) {x=tx;z=tz;}
    const grid=this.grids[slot], fresh=grid.key!==key;
    if(fresh) {
      grid.key=key;
      grid.length=front-back;
      if(this.ground || this.supported) {
        const across=flying?(this.resolution===24?4:6):this.resolution;
        // Even subdivisions include the centreline on a narrow bridge.
        grid.cols=Math.min(across,2*Math.ceil(width/this.step));
        grid.rows=Math.min(this.resolution,Math.ceil(grid.length/this.step));
      }
    }
    const {rows,cols,heights}=grid;
    const dv=grid.length/rows, du=2*width/cols;
    const first=Math.max(0,Math.floor((grid.length-(front-back))/dv));
    const maxStep=.14+1.45*Math.hypot(du,dv);
    const offset=side==='foe' ? .061:.048;
    const out=this.data.array;
    for(let j=first;j<=rows;j++) {
      const v=front-(rows-j)*dv;
      for(let k=0;k<=cols;k++) {
        const u=k*du-width, px=x+dx*v-dz*u, pz=z+dz*v+dx*u;
        const cell=j*(cols+1)+k;
        if(fresh)heights[cell]=this.supported && !this.supported(px,pz) ? NaN : this.ground?.(px,pz)??0;
        const y=heights[cell], d=this.vertices++;
        let i=d*FIELD_STRIDE;
        out[i++]=px; out[i++]=(Number.isFinite(y)?y:0)+offset; out[i++]=pz;
        out[i++]=u;out[i++]=v;out[i++]=reach;out[i++]=radius;
        out[i++]=type;out[i++]=phase;out[i++]=s;out[i++]=c;
        out[i++]=palette.body.r;out[i++]=palette.body.g;out[i++]=palette.body.b;
        out[i++]=side==='foe'&&type!==SUPPORT?1:0;
        if(j===first || !k)continue;
        const a=d-cols-2,b=a+1,h=d-1;
        const va=Number.isFinite(heights[cell-cols-2]),vb=Number.isFinite(heights[cell-cols-1]);
        const vh=Number.isFinite(heights[cell-1]),vd=Number.isFinite(y);
        if(vb && vh) {
          if(va)this.tri(a,b,h,maxStep);
          if(vd)this.tri(h,b,d,maxStep);
        } else if(va && vd) {
          if(vb)this.tri(a,b,d,maxStep);
          if(vh)this.tri(a,d,h,maxStep);
        }
      }
    }
  }

  flush() {
    submit(this.mesh,this.data,this.indices,this.vertices,this.n);
  }
}

function upload(buffer:THREE.InterleavedBuffer|THREE.BufferAttribute, size:number) {
  buffer.clearUpdateRanges();
  if(!size)return;
  buffer.addUpdateRange(0,size);
  buffer.needsUpdate=true;
}

// Only published vertices participate in culling. The fight can move an
// arbitrary distance from the entry position, including downhill.
function submit(mesh:THREE.Mesh,data:THREE.InterleavedBuffer,indices:THREE.BufferAttribute,
    count:number,n:number) {
  mesh.visible=n>0;
  mesh.geometry.setDrawRange(0,n);
  upload(data,n?count*data.stride:0);
  upload(indices,n);
  if(!n)return;
  const bounds=mesh.geometry.boundingSphere!, array=data.array;
  let lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity;
  for(let i=0;i<count*data.stride;i+=data.stride) {
    const x=array[i],y=array[i+1],z=array[i+2];
    lx=Math.min(lx,x);ly=Math.min(ly,y);lz=Math.min(lz,z);
    hx=Math.max(hx,x);hy=Math.max(hy,y);hz=Math.max(hz,z);
  }
  bounds.center.set((lx+hx)*.5,(ly+hy)*.5,(lz+hz)*.5);
  bounds.radius=.01+Math.hypot(hx-lx,hy-ly,hz-lz)*.5;
}

// All aerial marks share one indexed colour buffer. Thin strokes have three
// columns, with translucent edges and a narrow, brighter ridge in the middle.
class Facets {
  readonly mesh=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
  }));
  private readonly data:THREE.InterleavedBuffer;
  private readonly indices:THREE.BufferAttribute;
  private readonly max:number;
  private readonly ground?:Ground;
  private readonly supported?:Supported;
  private readonly floors:Float32Array;
  count=0;
  n=0;

  constructor(compact:boolean,ground?:Ground,supported?:Supported) {
    this.ground=ground;
    this.supported=supported;
    this.max=compact?6144:10240;
    this.floors=new Float32Array(this.max);
    this.data=new THREE.InterleavedBuffer(new Float32Array(this.max*7),7).setUsage(THREE.DynamicDrawUsage);
    this.indices=new THREE.BufferAttribute(new Uint16Array(this.max*4),1).setUsage(THREE.DynamicDrawUsage);
    this.mesh.name='action-facets';
    this.mesh.renderOrder=5;
    const g=this.mesh.geometry;
    g.setAttribute('position',new THREE.InterleavedBufferAttribute(this.data,3,0));
    g.setAttribute('color',new THREE.InterleavedBufferAttribute(this.data,4,3));
    g.setIndex(this.indices);
  }

  room(vertices:number) {return this.count+vertices<=this.max;}

  vertex(x:number,y:number,z:number,c:THREE.Color,a:number,absolute=false) {
    const v=this.data.array;
    const floor=this.supported && !this.supported(x,z) ? NaN : this.ground?.(x,z)??0;
    this.floors[this.count]=floor;
    let i=this.count++*7;
    const base=Number.isFinite(floor)?floor:0;
    v[i++]=x;v[i++]=Math.max(base+.045,absolute?y:base+y);v[i++]=z;
    v[i++]=c.r;v[i++]=c.g;v[i++]=c.b;v[i]=clamp(a);
  }

  private cliff(a:number,b:number) {
    const rise=Math.abs(this.floors[a]-this.floors[b])-.2;
    if(rise<=0)return false;
    const v=this.data.array,dx=v[a*7]-v[b*7],dz=v[a*7+2]-v[b*7+2];
    return rise*rise>2.25*(dx*dx+dz*dz);
  }

  tri(a:number,b:number,c:number) {
    if(this.ground || this.supported) {
      const f=this.floors;
      if(!Number.isFinite(f[a]+f[b]+f[c]) || this.cliff(a,b) || this.cliff(a,c) || this.cliff(b,c))return;
    }
    const t=this.indices.array;
    t[this.n++]=a;t[this.n++]=b;t[this.n++]=c;
  }

  stroke(x:number,y:number,z:number,wx:number,wy:number,wz:number,c:Ink,a:number,first:boolean,absolute=false) {
    const i=this.count;
    this.vertex(x-wx,y-wy,z-wz,c.shade,0,absolute);
    this.vertex(x,y,z,c.light,a,absolute);
    this.vertex(x+wx,y+wy,z+wz,c.body,a*.15,absolute);
    if(!first) {
      this.tri(i-3,i,i-2);this.tri(i,i+1,i-2);
      this.tri(i-2,i+1,i-1);this.tri(i-1,i+1,i+2);
    }
  }

  arc(x:number,z:number,r:number,y:number,start:number,sweep:number,width:number,rise:number,
      c:Ink,a:number,n:number,absolute=false) {
    if(!this.room((n+1)*3)) return;
    const loop=Math.abs(sweep)>=TAU-.001;
    for(let i=0;i<=n;i++) {
      const t=i/n,theta=start+sweep*t,s=Math.sin(theta),co=Math.cos(theta);
      const taper=loop?1:Math.sin(t*Math.PI),w=width*taper;
      this.stroke(x+s*r,y+rise*t,z+co*r,s*w,w*.38,co*w,c,a*taper,i===0,absolute);
    }
  }

  // Two faceted pyramids sharing an oblique girdle. Orient to the velocity
  // instead of billboarding, so the tip stays on the projectile in a pan.
  crystal(x:number,y:number,z:number,dx:number,dy:number,dz:number,w:number,c:Ink,a:number,absolute=false) {
    if(!this.room(6))return;
    const h=Math.hypot(dx,dz), length=Math.hypot(h,dy);
    if(length<1e-5)return;
    const sx=h>1e-6?dz/h:1,sz=h>1e-6?-dx/h:0;
    const mx=x+.42*dx,my=y+.42*dy,mz=z+.42*dz;
    const bx=sz*dy*w/length, by=h*w/length, bz=-sx*dy*w/length;
    const i=this.count;
    this.vertex(x,y,z,c.shade,a*.44,absolute);
    this.vertex(x+dx,y+dy,z+dz,c.light,a,absolute);
    this.vertex(mx+sx*w,my,mz+sz*w,c.body,a*.74,absolute);
    this.vertex(mx+bx,my+by,mz+bz,c.light,a,absolute);
    this.vertex(mx-sx*w,my,mz-sz*w,c.body,a*.8,absolute);
    this.vertex(mx-bx,my-by,mz-bz,c.shade,a*.53,absolute);
    for(let j=0;j<4;j++) {
      const b=i+2+j,d=i+2+((j+1)&3);
      this.tri(i,b,d);this.tri(i+1,d,b);
    }
  }

  flush() {
    submit(this.mesh,this.data,this.indices,this.count,this.n);
  }
}

type Kind=ActionEvent['kind']|'release';
class Mark {
  readonly source=new THREE.Vector3();
  kind:Kind='info';
  side:Side='player';
  move?:ActionMove;
  x=0; z=0; tx=0; tz=0;
  age=0; life=0;
}
class Forecast {
  readonly source=new THREE.Vector3();
  move?:ActionMove;
  x=0;z=0;tx=0;tz=0;
  active=-1;
  left=0;
}
class Wake {
  readonly source=new THREE.Vector3();
  bolt?:Bolt;
  x=0;z=0;
  seen=0;
}

export class ActionEffects {
  readonly group=new THREE.Group();
  private readonly fields:Fields;
  private readonly facets:Facets;
  private readonly marks:Mark[];
  private readonly plans=[new Forecast(),new Forecast()];
  private readonly wakes=Array.from({length:MAX_BOLTS},()=>new Wake());
  private readonly compact:boolean;
  private readonly fighterHeight?:(side:Side)=>number;
  private readonly ground?:Ground;
  private readonly emitter?:Emitter;
  private reduced=false;
  private clock=0;
  private serial=0;
  private dead=false;

  constructor(compact:boolean, fighterHeight?:(side:Side)=>number,ground?:Ground,
      supported?:Supported,emitter?:Emitter) {
    this.compact=compact;
    this.fighterHeight=fighterHeight;
    this.ground=ground;
    this.emitter=emitter;
    this.fields=new Fields(compact,ground,supported);
    this.facets=new Facets(compact,ground,supported);
    this.marks=Array.from({length:compact?16:24},()=>new Mark());
    this.group.name='action-effects';
    for(const mesh of [this.fields.mesh,this.facets.mesh]) {
      mesh.visible=false;
      mesh.geometry.boundingSphere=new THREE.Sphere();
      mesh.geometry.setDrawRange(0,0);
      mesh.raycast=()=>{};
      mesh.layers.enable(1);
      this.group.add(mesh);
    }
  }

  private mark(kind:Kind,side:Side,x:number,z:number,life:number,move?:ActionMove) {
    let pick=this.marks[0], oldest=-1;
    for(let i=0;i<this.marks.length;i++) {
      const m=this.marks[i];
      if(m.age>=m.life){pick=m;break;}
      const score=m.age/m.life+(m.kind==='cast' || m.kind==='miss' ? .7:0);
      if(score>oldest){oldest=score;pick=m;}
    }
    pick.kind=kind;pick.side=side;
    pick.x=pick.tx=x;pick.z=pick.tz=z;
    pick.move=move;pick.life=life;pick.age=0;
    return pick;
  }

  event(e:ActionEvent) {
    if(this.dead || e.kind==='info' || !Number.isFinite(e.x+e.z)) return;
    if(e.kind==='perfect') {
      // The perfect window can open before the roll has moved very far.
      // Upgrade that same wake, preserving the original departure point.
      for(let i=0;i<this.marks.length;i++) {
        const m=this.marks[i];
        if(m.kind==='dodge' && m.side===e.side && m.age<m.life) {
          m.kind='perfect';m.age=0;m.life=.59;m.tx=e.x;m.tz=e.z;
          return;
        }
      }
    }
    const long=e.kind==='heal' || e.kind==='swap' || e.kind==='item' || e.kind==='down';
    const duration=long ? .69:e.kind==='cast'||e.kind==='miss' ? .24:
      e.kind==='perfect' ? .59:e.kind==='dodge' ? .42:e.kind==='break' ? .55:.35;
    this.mark(e.kind,e.side,e.x,e.z,duration,e.move);
  }

  private floor(x:number,z:number) {
    const y=this.ground?.(x,z)??0;
    return Number.isFinite(y)?y:0;
  }

  private source(side:Side,body:Body,move:ActionMove,out:THREE.Vector3) {
    if(this.emitter?.(side,out,move) && Number.isFinite(out.x+out.y+out.z))return;
    const h=this.fighterHeight?.(side);
    const chest=h && Number.isFinite(h) && h>0 ? h*.61:.9;
    out.set(body.x,this.floor(body.x,body.z)+chest,body.z);
  }

  private cast(cast:Cast,source:THREE.Vector3) {
    const {move,side,x,z,tx,tz}=cast;
    const phase=move.windup>0?clamp(cast.elapsed/move.windup):1;
    this.fields.add(cast,tx,tz,phase,side==='player'?0:1);
    // The hand or muzzle follows the pose. The warning underneath remains
    // at the original locked aim, even during a running attack.
    const tint=move.shape==='heal'?life:move.shape==='guard'?ward:elements[move.element];
    const angle=Math.atan2(tx-source.x,tz-source.z);
    const size=(move.id==='resonance' ? .185:.119)*(.64+.59*phase);
    this.facets.crystal(source.x,source.y,source.z,Math.sin(angle)*size*2.1,size*.52,
      Math.cos(angle)*size*2.1,size,tint,.68+.31*phase,true);
    if(move.id!=='resonance')return;
    const c=elements[move.element], spin=this.reduced?0:phase*2.2;
    for(let j=0;j<3;j++) {
      const a=spin+j*TAU/3;
      this.facets.arc(x,z,1.38-.42*phase,.12,a,1.55,.09,.25,c,.83,10);
    }
  }

  // Only release a stored footprint when the simulation entered recovery.
  // A stagger, knockout or swap cancels it without an invented impact.
  private follow(body:Body,side:Side,plan:Forecast,dt:number) {
    const cast=body.cast;
    if(cast) {
      plan.move=cast.move;plan.x=cast.x;plan.z=cast.z;plan.tx=cast.tx;plan.tz=cast.tz;
      plan.left=cast.move.windup-cast.elapsed;plan.active=body.active;
      this.source(side,body,cast.move,plan.source);
      this.cast(cast,plan.source);
    } else if(plan.move) {
      const m=plan.move;
      if(plan.active===body.active && body.recovery>0 && body.stun<=0 && plan.left<=dt+.021 &&
          m.shape!=='bolt' && m.shape!=='guard' && m.shape!=='heal' &&
          (!this.ground || m.shape==='disk' || Math.hypot(plan.tx-plan.x,plan.tz-plan.z)>1e-8)) {
        const impact=this.mark('release',side,plan.x,plan.z,m.id==='resonance' ? .63:.34,m);
        impact.tx=plan.tx;impact.tz=plan.tz;
        // A dash has already moved the caster to the far end on this tick.
        if(m.shape==='dash')impact.source.copy(plan.source);
        else this.source(side,body,m,impact.source);
      }
      plan.move=undefined;
    }
  }

  private bolt(b:Bolt,body:Body) {
    if(!(b.remaining>0)) return;
    const speed=Math.hypot(b.vx,b.vz);
    if(!(speed>1e-6)) return;
    const {move,x,z}=b;
    let slot=0;
    for(let i=0;i<MAX_BOLTS;i++) {
      const probe=this.wakes[i];
      if(probe.bolt===b){slot=i;break;}
      if(probe.seen<this.wakes[slot].seen)slot=i;
    }
    this.fields.add(b,x+b.vx*b.remaining,z+b.vz*b.remaining,0,slot+2);
    const w=this.wakes[slot];
    if(w.bolt!==b) {
      w.bolt=b;w.x=x;w.z=z;
      this.source(b.side,body,move,w.source);
    }
    w.seen=this.serial;
    const dx=b.vx/speed,dz=b.vz/speed;
    const n=this.compact?8:13, wind=move.element==='风',stone=move.element==='岩';
    const c=elements[move.element], width=Math.min(.32,move.radius*.36);
    const distance=Math.hypot(x-w.x,z-w.z);
    const limit=this.reduced ? .56:speed*.135;
    const tail=Math.min(limit,.29+distance);
    const link=1-clamp(distance/limit);
    const start=w.source, altitude=start.y-this.floor(start.x,start.z);
    const twist=this.reduced?0:this.clock*9;
    const batch=this.facets;
    // The leading jewel stays above the centre of the hit disc, even on
    // its last frame. Braids stretch with distance actually travelled.
    batch.crystal(x-dx*.39,.83,z-dz*.39,dx*.78,0,dz*.78,width,c,.97);
    for(let j=-1;j<=1;j+=2) {
      if(!batch.room(3*(n+1)))break;
      for(let i=0;i<=n;i++) {
        const t=i/n,angle=twist+t*5.4;
        const spread=j*width*(.32+t*.75);
        const lateral=wind?spread*1.42:stone?spread:spread*Math.sin(angle);
        const h=wind?j*.12*Math.sin(t*Math.PI):stone?j*.08:spread*Math.cos(angle);
        const join=link*t, size=width*((1-t)*.57+join*.23);
        const px=x-dx*tail*t-dz*lateral,pz=z-dz*tail*t+dx*lateral;
        batch.stroke(px+(start.x-px)*join,(.83+h)*(1-join)+altitude*join,pz+(start.z-pz)*join,
          -dz*size,size*.73,dx*size,c,.87*(1-t*t)+join*.48,i===0);
      }
    }
    if(!this.reduced)for(let i=0;i<(this.compact?3:6);i++) {
      const t=(this.clock*2.8+i*.618034)%1,s=width*(1-t)*.26;
      const spread=Math.cos(i*2.57)*width*1.42;
      batch.crystal(x-dx*tail*t+dz*spread,.83+Math.sin(i*4.3)*width,z-dz*tail*t-dx*spread,
        dx*s*3,s*.45,dz*s*3,s,c,.72*(1-t));
    }
  }

  private shield(x:number,z:number,r:number,intensity:number,angle:number) {
    const g=this.facets;
    const sections=this.compact?6:8;
    g.arc(x,z,r,.1,0,TAU,.07,0,ward,intensity*.85,this.compact?20:32);
    // A broken collar of transparent kite-shaped plates leaves the face open.
    for(let j=0;j<sections;j++) {
      if(!g.room(6))break;
      const a=angle+j*TAU/sections,s=Math.sin(a),c=Math.cos(a);
      const px=x+r*s,pz=z+r*c,span=r*.29, top=.85+.14*(j%2);
      const i=g.count;
      g.vertex(px,.16,pz,ward.shade,.27*intensity);
      g.vertex(px+c*span,.58,pz-s*span,ward.body,.13*intensity);
      g.vertex(px-c*span,.58,pz+s*span,ward.body,.13*intensity);
      g.vertex(px-s*.09,top,pz-c*.09,ward.light,.64*intensity);
      g.vertex(px+s*.09,.58,pz+c*.09,ward.body,.41*intensity);
      g.vertex(px-s*.05,top-.13,pz-c*.05,ward.body,.16*intensity);
      g.tri(i,i+1,i+4);g.tri(i,i+4,i+2);g.tri(i+4,i+1,i+5);g.tri(i+4,i+5,i+2);
      g.tri(i+1,i+3,i+5);g.tri(i+2,i+5,i+3);
    }
  }

  private status(body:Body, side:Side, observer:Body) {
    const pet=body.team[body.active];
    if(!pet || pet.hp<=0)return;
    const radius=pet.boss?1.46:1.02;
    const spin=this.reduced?0:this.clock;
    if(pet.shield>0) this.shield(body.x,body.z,radius,.57+.35*clamp(pet.shield*5/pet.max),spin*.31);
    if(body.stun>0) {
      // Sample only while stunned, after the current rig has posed. The
      // fallback clears the 4.6 m projection plus a winged actor's lift.
      const height=this.fighterHeight?.(side) || (pet.boss ? 5.2 : 1.48);
      // On a giant, orbit the stagger indicator around the exposed front
      // of its chest. A marker over its crown is outside a melee camera.
      const span=Math.hypot(observer.x-body.x,observer.z-body.z);
      const near=height>6 && body.hull && span>.01 ? body.hull : 0;
      const face=near ? (near+1.55)/span : 0;
      const cx=body.x+(observer.x-body.x)*face, cz=body.z+(observer.z-body.z)*face;
      const y=this.floor(cx,cz)+(near?3.15:Math.max(1.12,height+.16));
      const r=near ? .68 : Math.min(1.08,.49+.12*height);
      const size=Math.min(.53,.32+.044*height);
      for(let j=0;j<3;j++){
        const a=j*TAU/3+spin*2.1;
        const x=cx+Math.sin(a)*r,z=cz+Math.cos(a)*r;
        // Tilt the long axis into the camera plane. A short transverse
        // facet keeps each star readable even when motion is disabled.
        this.facets.crystal(x,y,z+size*.27,0,size*.82,-size*.54,size*.31,gold,.98,true);
        this.facets.crystal(x-size*.45,y+size*.36,z,size*.9,0,0,size*.15,gold,.94,true);
        this.facets.arc(cx,cz,r,y+.04,a-1.35,.98,.048,.035,gold,.82,this.compact?4:7,true);
      }
    }
    if(body.invincible) this.facets.arc(body.x,body.z,radius,.13,0,TAU,.105,0,veil,.83,24);
  }

  private dash(m:Mark,t:number,a:number,c:Ink) {
    const dx=m.tx-m.x,dz=m.tz-m.z,len=Math.hypot(dx,dz);
    if(len<.001)return;
    const rx=dz/len,rz=-dx/len;
    const n=this.compact?9:16;
    for(let j=-1;j<=1;j+=2) {
      if(!this.facets.room(3*(n+1)))return;
      for(let i=0;i<=n;i++){
        const u=i/n,w=Math.sin(Math.PI*u);
        const roll=u*TAU+t*3.2;
        const spread=j*(this.reduced ? .23:.38+.22*Math.sin(roll));
        this.facets.stroke(m.x+dx*u+rx*spread,.43+(this.reduced?0:j*w*.28*Math.cos(roll)),
          m.z+dz*u+rz*spread,rx*w*.15,w*.08,rz*w*.15,c,w*a,i===0);
      }
    }
  }

  private dodge(m:Mark,t:number,a:number) {
    const perfect=m.kind==='perfect',g=this.facets,c=perfect?gold:veil;
    const dx=m.tx-m.x,dz=m.tz-m.z;
    const dir=Math.atan2(dx,dz);
    const images=this.reduced?1:this.compact?2:3;
    if(!this.reduced)this.dash(m,t,a,c);
    // Short, translucent silhouettes remain on the actual dodge vector.
    for(let i=0;i<images;i++) {
      const u=images===1 ? .3:i/images;
      const x=m.x+u*dx,z=m.z+u*dz,energy=a*(.36+.32*u);
      g.arc(x,z,.58,.09,dir+1,4.25,.105,.1,c,energy,11);
      if(this.reduced)continue;
      for(let side=-1;side<=1;side+=2){
        const sx=side*Math.cos(dir),sz=-side*Math.sin(dir);
        g.crystal(x+sx*.19,.36,z+sz*.19,sx*.48,.67,sz*.48,.24,c,energy*.56);
      }
      g.crystal(x,.18,z,0,1.04,0,.32,c,energy*.43);
    }
    if(perfect) {
      const r=this.reduced?1.08:.55+.92*ease(t);
      g.arc(m.tx,m.tz,r,.18,-dir,TAU,.115,0,gold,a,28);
      for(let i=0;i<4;i++) {
        const theta=i*TAU/4+.34;
        g.crystal(m.tx+r*Math.sin(theta),.13,m.tz+r*Math.cos(theta),0,.68,0,.092,gold,a);
      }
    }
  }

  private particles(x:number,z:number,c:Ink,n:number,t:number,a:number,r:number,heavy:boolean) {
    const count=this.reduced?3:this.compact?Math.ceil(n*.6):n;
    for(let i=0;i<count;i++) {
      const angle=i*2.39996,s=Math.sin(angle),co=Math.cos(angle);
      const speed=.55+((i*31)%17)/31;
      const d=r*(this.reduced ? .7:.36+speed*t);
      const height=this.reduced ? .65:.44+t*(1.8+speed*1.3)-3.12*t*t;
      const extent=(heavy ? .44:.32)*(.9-t*.48);
      this.facets.crystal(x+d*s,height,z+d*co,s*extent,extent*(speed-.27),co*extent,
        (heavy ? .12:.057)*(.92-.45*t),c,a);
    }
  }

  private release(m:Mark,t:number,a:number,c:Ink) {
    const move=m.move!;
    const ultimate=move.id==='resonance';
    const g=this.facets, n=this.compact?20:32;
    const travel=this.reduced ? .7:ease(t);
    const dir=Math.atan2(m.tx-m.x,m.tz-m.z);
    // A short taper joins the actual emitter to the crest. Keep its height
    // relative to the path so a ridge cannot swallow the middle of a strike.
    const src=m.source, disk=move.shape==='disk';
    const span=move.shape==='arc'? .53+.47*travel:1;
    const dx=m.x+(m.tx-m.x)*span-src.x, dz=m.z+(m.tz-m.z)*span-src.z;
    const len=Math.hypot(dx,dz);
    const steps=Math.max(3,Math.min(n,Math.ceil(len/.48)));
    if(t<.56 && g.room(3*(steps+1))) {
      const y=src.y-this.floor(src.x,src.z), end=disk ? .095:.48;
      const glow=(1-t/.56)*(this.reduced ? .65:.94);
      for(let i=0;i<=steps;i++) {
        const u=i/steps, bell=Math.sin(Math.PI*u), w=(ultimate ? .14:.087)*(.55+bell);
        const rise=disk?Math.min(1.35,len*.18):.17;
        g.stroke(src.x+dx*u,y+(end-y)*u+rise*bell,src.z+dz*u,
          Math.cos(dir)*w,w*.42,-Math.sin(dir)*w,c,glow,i===0);
      }
    }
    if(move.shape==='line'||move.shape==='dash') {
      this.dash(m,travel,a,c);
      if(ultimate) {
        // A pair of crossing scythes opens out at the end of the wind rush.
        for(let i=-1;i<=1;i+=2)
          g.arc(m.tx,m.tz,1.1+travel,.16,dir+i*.26,i*2.47,.24,.94,c,a,n);
      }
    } else if(move.shape==='arc') {
      const angle=move.angle??Math.PI;
      const r=move.range*(.53+.47*travel);
      const start=dir-angle*.5;
      g.arc(m.x,m.z,r,.21,start,angle,ultimate ? .42:.26,.45,c,a,n);
      if(ultimate) {
        // The tide breaks into progressively smaller, raised crests.
        for(let j=0;j<3;j++) {
          const h=(1-j*.22)*(this.reduced ? .42:Math.sin(Math.PI*t));
          g.arc(m.x,m.z,r-.39*(j+1),.24+h,start+.21*j,angle-.42*j,.22,.38,c,a*.83,n);
        }
      }
    } else {
      const r=move.radius*(.52+.48*travel);
      g.arc(m.tx,m.tz,r,.08,0,TAU,.16,0,c,a,n);
      if(ultimate) {
        const count=this.compact?7:11;
        for(let j=0;j<count;j++) {
          const theta=j*TAU/count;
          const s=Math.sin(theta),co=Math.cos(theta);
          const height=(.86+.55*(j%2))*(this.reduced ? .51:Math.sin(Math.PI*t));
          g.crystal(m.tx+s*r,.09,m.tz+co*r,.37*s,height+.12,.37*co,.24,c,a*.87);
        }
        g.arc(m.tx,m.tz,r*.75,.12,0,TAU,.17,0,gold,a,n);
      }
    }
  }

  private effect(m:Mark,state:ActionState) {
    const t=m.age/m.life, a=1-t*t;
    const motion=this.reduced ? .52:t;
    const {x,z,kind,side,move}=m;
    const ally=state[side], opposite=side==='player'?state.foe:state.player;
    const angle=Math.atan2(opposite.x-x,opposite.z-z);
    const element=move?.element ?? ally.team[ally.active]?.element ?? '风';
    const c=elements[element],g=this.facets;
    const n=this.compact?15:24;
    switch(kind) {
      case 'release':
        this.release(m,t,a,c);
        break;
      case 'cast':
        g.arc(x,z,1.04-.28*motion,.08,angle-1.3,2.6,.105,.16,c,a,n);
        break;
      case 'crit':
      case 'hit': {
        const heavy=kind==='crit'||move?.id==='resonance';
        const start=angle-1.78+motion*.95;
        g.arc(x,z,.79+.32*motion,.28,start,2.57,heavy ? .235:.164,.99,c,a,n);
        if(heavy) g.arc(x,z,1.08,1.14,start-.32,2.84,.18,-.8,gold,a,n);
        this.particles(x,z,heavy?gold:c,heavy?12:7,t,a,heavy?1.34:.92,heavy);
        break;
      }
      case 'break':
      case 'down':
        g.arc(x,z,.61+1.14*motion,.1,0,TAU,.14,0,gold,a,n);
        this.particles(x,z,kind==='break'?ward:gold,12,t,a,1.23,true);
        break;
      case 'block':
        if(ally.team[ally.active]?.shield>0)
          g.arc(x,z,1.06+.32*motion,.11,0,TAU,.115,0,ward,a,n);
        else this.shield(x,z,.93+.26*motion,a,angle);
        if(move?.shape!=='guard')g.arc(x,z,1.1,.68,angle-.92,1.84,.2,.13,ward,a,n);
        break;
      case 'heal':
      case 'item':
      case 'swap': {
        const tint=kind==='swap'?veil:life;
        g.arc(x,z,.85+.26*motion,.11,0,TAU,.115,0,tint,a,n);
        const count=this.compact||this.reduced?3:5;
        for(let j=0;j<count;j++) {
          const spin=TAU*j/count+motion*.78;
          const px=x+.88*Math.sin(spin),pz=z+.88*Math.cos(spin);
          const y=.32+.92*motion+.14*(j%2);
          g.crystal(px,y-.21,pz,0,.42,0,.068,tint,a);
          if(kind!=='swap')g.crystal(px-.16,y,pz,.32,0,0,.069,tint,a);
        }
        break;
      }
      case 'dodge':
      case 'perfect':
        if(ally.dodge>0) {m.tx=ally.x;m.tz=ally.z;}
        this.dodge(m,t,a);
        break;
      case 'miss':
        g.arc(x,z,.34+.3*motion,.13,angle-.93,1.86,.055,.21,c,a*.47,9);
        break;
    }
  }

  update(state:ActionState,dt:number,reduced:boolean) {
    if(this.dead)return;
    const step=Number.isFinite(dt)?Math.max(0,dt):0;
    this.reduced=reduced;
    this.clock=state.time;
    this.serial++;
    this.fields.reset();
    this.facets.count=this.facets.n=0;
    for(let i=0;i<this.marks.length;i++){
      const m=this.marks[i];
      if(m.age<m.life)m.age+=step;
    }
    if(!state.result) {
      this.follow(state.player,'player',this.plans[0],step);
      this.follow(state.foe,'foe',this.plans[1],step);
      for(let i=0;i<state.bolts.length && i<MAX_BOLTS;i++) {
        const b=state.bolts[i];
        this.bolt(b,state[b.side]);
      }
      this.status(state.player,'player',state.foe);
      this.status(state.foe,'foe',state.player);
    } else {
      // A lethal strike clears both casts on the very same simulation tick.
      // Retain its outgoing crest, but never leave a danger field after play.
      if(state.result==='won' && !state.player.cast)this.follow(state.player,'player',this.plans[0],step);
      if(state.result==='lost' && !state.foe.cast)this.follow(state.foe,'foe',this.plans[1],step);
      this.plans[0].move=this.plans[1].move=undefined;
    }
    for(let i=0;i<MAX_BOLTS;i++)if(this.wakes[i].seen!==this.serial)this.wakes[i].bolt=undefined;
    for(let i=0;i<this.marks.length;i++){
      const m=this.marks[i];
      if(m.age<m.life)this.effect(m,state);
    }
    this.fields.flush();
    this.facets.flush();
    this.group.visible=this.fields.n+this.facets.n>0;
  }

  dispose() {
    if(this.dead)return;
    this.dead=true;
    this.group.removeFromParent();
    this.group.visible=false;
    for(const mesh of [this.fields.mesh,this.facets.mesh]){
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.marks.length=this.wakes.length=this.plans.length=0;
    this.group.clear();
  }
}

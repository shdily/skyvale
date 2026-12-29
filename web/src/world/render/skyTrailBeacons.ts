import * as THREE from 'three';
import { SKY_TRAIL_VISITS, type SkyTrailVisit } from './skyTrailVisits';
import { CourtBuilder } from './painterly/windStone';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';

type Point = readonly [number, number, number];
type Position = { x:number; y:number; z:number };
const lapis = '#23446b', jade = '#258a8b', gilt = '#ffda82', brass = '#cb8846';
const ivory = '#ffefc6', shadow = '#664052', opal = '#72e3ed';
const duration = 1.55;

// An enclosed extrusion. The winding must also hold for the mirrored wing.
type Rib = readonly [x:number, y:number, height:number, halfDepth:number];
function sweep(c:CourtBuilder, path:readonly Rib[], tint:string, finish:number) {
  const point = ([x,y,h,z]:Rib, i:number):Point => [x, i<2 ? y : y+h, i===1||i===2 ? z : -z];
  function edge(a:Rib, b:Rib) {
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      c.quad(point(a,i),point(b,i),point(b,j),point(a,j),i===0 ? shadow : tint,finish);
    }
  }
  const first=path[0], last=path[path.length-1];
  for(let i=1;i<path.length;i++)edge(path[i-1],path[i]);
  c.quad(point(first,0),point(first,1),point(first,2),point(first,3),tint,finish);
  c.quad(point(last,3),point(last,2),point(last,1),point(last,0),tint,finish);
}

// A scalloped brass foot rests in the outer edge of the existing parapet.
// +Z points towards the path. The continuous top rail is at z=.744, y=1.174.
function bracket(c:CourtBuilder, n:number) {
  const z=-.315;
  c.lathe(0,0,z,[[.008,.37],[.124,.68],[.174,.74],[.175,.86],[.125,.94]],brass,1,n);
  c.lathe(0,0,z,[[.14,.88],[.14,1.16],[.185,1.23],[.11,1.46],[.083,3.68],[.17,3.94]],lapis,0,n);
  c.lathe(0,0,z,[[.12,1.41],[.121,1.53],[.093,1.74],[.088,3.35],[.128,3.52]],ivory,0,n);
  for(const h of [1.25,1.49,3.51])c.lathe(0,h,z,[[.113,-.06],[.184,-.029],[.178,.039],[.107,.067]],gilt,1,n);
  // Tapering double struts sit on either side of the jade inset.
  const beam=(a:number,b:number,y:number,h:number,w:number,tone:string)=>{
    const p=(u:number,v:number):Point=>[u*w,y+v*h,a], q=(u:number,v:number):Point=>[u*w,b+v*h,.742];
    for(const k of [-1,1]){
      c.quad(p(k,-k),p(k,k),q(k,k),q(k,-k),tone,1);
      c.quad(p(k,k),p(-k,k),q(-k,k),q(k,k),tone,1);
    }
  };
  beam(z,1.082,1.082,.067,.108,brass);
  beam(z,.52,.9,.05,.078,jade);
  beam(z,1.092,1.9,.044,.061,brass);
}

function lantern(c:CourtBuilder,i:number,n:number) {
  const x=i*.69, y=i ? 3.375 : 3.225, r=i ? .169 : .224;
  // The finish and its pendulum number share an attribute. The cord, cap,
  // bell and tongue all turn about the same hook recessed in the roof.
  const tag=10+(i+1)*4;
  c.lathe(x,0,0,[[.016,y+r*1.27],[.016,3.99]],brass,tag+1,5);
  c.lathe(x,y,0,[[r*.74,r*.9],[r*1.05,r*.94],[r*.93,r*1.13],[r*.38,r*1.6],[.016,r*1.76]],lapis,tag,n);
  c.lathe(x,y,0,[[r*.64,r*.87],[r*1.05,r*.91],[r*1.04,r*1.03],[r*.97,r*1.07]],gilt,tag+1,n);
  c.lathe(x,y,0,[[r*.55,-r*.97],[r*.94,-r*.61],[r,r*.21],[r*.72,r*.97]],opal,tag+2,n);
  c.lathe(x,y,0,[[r*.43,-r*.73],[r*.65,-r*1.18],[r*.99,-r*1.27],
    [r*.95,-r*1.04],[r*.71,-r*.78]],brass,tag+1,n);
  c.lathe(x,y,0,[[.015,-r*.75],[r*.43,-r*.75]],shadow,tag,n);
  c.lathe(x,y,0,[[.008,-r*2.19],[r*.235,-r*1.72],[.014,-r*1.49],[.014,-r*.73]],gilt,tag+1,6);
  // Fitted enamel ribs protect the glass at alternating corners.
  const count=n===8 ? 4 : 3;
  for(let j=0;j<count;j++){
    const t=j*Math.PI*2/count;
    const point=(u:number,v:number,d:number):Point=>[x+Math.sin(t+u)*r*d,y+r*v,Math.cos(t+u)*r*d];
    const levels=[[-.91,.72],[-.61,.985],[.21,1.046],[.91,.805]];
    for(let k=1;k<levels.length;k++){
      const [a,b]=levels[k-1], [d,e]=levels[k];
      c.quad(point(-.047,a,b),point(.047,a,b),point(.047,d,e),point(-.047,d,e),gilt,tag+1);
    }
  }
}

function carving(bridge:boolean,compact:boolean,paint:THREE.Material){
  const c=new CourtBuilder(), sides=compact ? 6 : 8;
  if(bridge)bracket(c,sides);
  // Upturned pennons above the three lamps. The reverse face is finished
  // too, since the same profile is seen head-on, across a bridge and in air.
  const roof:Rib[]=[[0,3.93,.235,.365],[.21,3.85,.199,.33],[.46,3.775,.15,.285],
    [.73,3.795,.115,.264],[.943,3.86,.09,.217],[1.153,4.038,.039,.074]];
  const sections:Rib[]=[...roof.slice(1).reverse().map(([x,y,h,z]):Rib=>[-x,y,h,z]),...roof];
  sweep(c,sections,lapis,0);
  sweep(c,sections.map(([x,y,h,z])=>[x,y+h-.004,.044,z+.014]),jade,0);
  sweep(c,sections.map(([x,y,,z])=>[x,y-.042,.053,z+.019]),gilt,1);
  for(const k of [-1,1]){
    c.lathe(k*1.1,0,0,[[.009,3.957],[.064,4.042],[.008,4.18]],brass,1,6);
    // Gilded scrolls lifted clear of the azure wing, open to the sky.
    const arc:Rib[]=[];
    for(let i=0;i<=7;i++) {
      const t=i*.45,r=.19-.011*i;
      arc.push([.68+Math.cos(t)*r,3.93+Math.sin(t)*r,.037,.045]);
    }
    if(k>0)arc.reverse();
    sweep(c,arc.map(([x,y,h,z])=>[k*x,y,h,z]),gilt,1);
  }
  c.lathe(0,0,0,[[.22,4.122],[.195,4.231],[.117,4.296]],brass,1,sides);
  c.lathe(0,0,0,[[.098,4.259],[.153,4.433],[.015,4.703],[.001,4.716]],opal,2,sides);
  for(let i=-1;i<=1;i++)lantern(c,i,sides);
  const geometry=c.mesh(paint,'sky-wind-lamp').geometry;
  // Bounding volume includes the full wind and strike excursion.
  geometry.boundingSphere!.radius+=.27;
  return geometry;
}

function enamel(clock:THREE.IUniform<THREE.Vector2>) {
  const varyings='varying vec3 vLampWorld,vLampFace,vLampPigment; flat varying vec4 vLampState;';
  const paint=shadowed(painterlyAir(),{
    key:'sky-trail-bells',
    vertexPars:varyings+'attribute vec3 tint; attribute float aBrush; attribute vec4 lampState; uniform vec2 uBellTime;',
    vertex:/* glsl */`
      vec3 transformed=position,face=normal;
      mat4 site=modelMatrix;
      #ifdef USE_INSTANCING
        site=modelMatrix*instanceMatrix;
      #endif
      float kind=aBrush, glow=0.;
      float age=lampState.z;
      if(aBrush>=10.){
        float chime=floor((aBrush-10.)*.25);
        kind=aBrush-10.-4.*chime;
        float beat=age-.108*chime;
        glow=smoothstep(0.,.11,beat)*(1.-smoothstep(.11,1.22,beat));
        float wind=sin(uBellTime.x*2.36+chime*.74+site[3].x*.82);
        float gust=smoothstep(0.,.86,uWind.z*uHighland);
        float angle=.055*wind*uBellTime.y*gust+.187*glow*sin(beat*14.);
        mat2 sway=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
        vec2 hook=vec2((chime-1.)*.69,3.79);
        transformed.xy=hook+sway*(position.xy-hook);
        face.xy=sway*normal.xy;
      }else{
        glow=smoothstep(.18,.4,age)*(1.-smoothstep(.48,1.54,age));
      }
      vLampWorld=(site*vec4(transformed,1.)).xyz;
      vLampFace=mat3(site)*face;
      vLampPigment=tint;
      vLampState=vec4(kind,lampState.x,.30*lampState.y+glow,lampState.w);
    `,
    fragmentPars:varyings+'uniform float uNight;',
    fragment:/* glsl */`
      // A screen-stable threshold lets an approaching shoulder camera see
      // through the ornament gradually without transparent sorting passes.
      if(vLampState.w<1. && fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>=vLampState.w) discard;
      vec3 n=normalize(vLampFace), ray=normalize(cameraPosition-vLampWorld);
      float rim=1.-clamp(dot(n,ray),0.,1.);
      float hammered=aNoise(vLampWorld.xz*16.+vLampWorld.y*4.);
      float sun=sunReach()*smoothstep(-.14,.83,dot(n,uSun));
      vec3 dye=vLampPigment*(.925+.154*hammered);
      float gleam=pow(max(0.,dot(reflect(-ray,n),uSun)),22.);
      float enamel=vLampState.x, warm=vLampState.y, pulse=vLampState.z;
      vec3 reflected=vec3(.06,.11,.18)*rim*rim;
      if(enamel>1.5){
        dye=mix(dye,vec3(1.,.67,.174),warm);
        reflected+=dye*(.53+.52*uNight+warm*.42+pulse*1.63)+(.23+.41*pulse)*rim;
      }else if(enamel>.5){
        reflected+=vec3(1.,.78,.37)*(.49*gleam+.18*rim+.109*pulse);
      }else{
        reflected+=vec3(.53,.87,1.)*.14*gleam;
      }
      vec3 color=lit(dye,sun,.62+.34*n.y)+reflected+dye*(lamps(vLampWorld)+stormLight(vLampWorld,n));
      gl_FragColor=vec4(air(color,vLampWorld),1.);
    `,
  });
  const compile=paint.onBeforeCompile;
  paint.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.uBellTime=clock;
  };
  return paint;
}

// Success releases two tapering threads of light. Their complete swept
// curves are uploaded once, then a single rigid ring rises past the finial.
function echo(compact:boolean) {
  const sections=compact ? 17 : 26;
  const pos:number[]=[],colors:number[]=[],idx:number[]=[];
  for(let side=0;side<2;side++){
    for(let i=0;i<=sections;i++){
      const u=i/sections, a=side*Math.PI+2.56*u, r=.96+.182*Math.sin(u*5.7);
      const x=Math.cos(a)*r,z=Math.sin(a)*r, y=.48*u+.072*Math.sin(u*9);
      const w=.002+.027*Math.sin(Math.PI*u);
      const v=pos.length/3;
      pos.push(x,y-w,z,x,y+w,z);
      const alpha=Math.sin(Math.PI*u);
      colors.push(1,.58,.14,alpha,.42,.92,1,alpha*.53);
      if(i)idx.push(v-2,v-1,v,v,v-1,v+1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  const paint=new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,vertexColors:true,
    side:THREE.DoubleSide,blending:THREE.AdditiveBlending});
  paint.forceSinglePass=true;
  const mesh=new THREE.Mesh(geometry,paint);
  mesh.name='sky-lamp-echo';
  mesh.renderOrder=3;
  mesh.visible=false;
  return mesh;
}

interface Mount {
  site:SkyTrailVisit;
  frame:THREE.Matrix4;
}

function rack(bridge:boolean,compact:boolean,paint:THREE.Material) {
  const lamps:Mount[]=SKY_TRAIL_VISITS.filter(p=>!!p.bridge===bridge).map(site=>({
    site,frame:new THREE.Matrix4().makeRotationY(site.yaw).setPosition(site.anchorX,site.anchorY,site.anchorZ),
  }));
  const shape=carving(bridge,compact,paint);
  const attr=new THREE.InstancedBufferAttribute(new Float32Array(lamps.length*4),4).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute('lampState',attr);
  const mesh=new THREE.InstancedMesh(shape,paint,lamps.length);
  mesh.name=bridge ? 'sky-bridge-bells' : 'sky-island-bells';
  mesh.receiveShadow=true;
  mesh.matrixAutoUpdate=false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const order=new Int32Array(lamps.length);
  for(let i=0;i<lamps.length;i++){
    mesh.setMatrixAt(i,lamps[i].frame);
    attr.setXYZW(i,0,0,-1,1);
    order[i]=i;
  }
  // Keep the original conservative sphere as the rack is compacted.
  mesh.computeBoundingSphere();
  return {lamps,attr,mesh,order};
}

const smooth=THREE.MathUtils.smoothstep;
function visibility(site:SkyTrailVisit,feet:Position,eye:Position|undefined,far:number) {
  const x=site.anchorX-feet.x, y=site.anchorY-feet.y, z=site.anchorZ-feet.z;
  const d=x*x+y*y+z*z;
  if(d>=far*far)return 0;
  if(d>40*40)return 1-smooth(d,(far-24)*(far-24),far*far);
  // Focus the sight line on the face, not the feet. A flying avatar can
  // also pass through the lamp itself. In that case fade it at both ends.
  const vx=eye ? eye.x-feet.x : 0, vy=eye ? eye.y-feet.y-1.31 : 0, vz=eye ? eye.z-feet.z : 0;
  const inverse=1/Math.max(1e-5,vx*vx+vy*vy+vz*vz);
  const t=Math.min(1,Math.max(0,(x*vx+(y+2.38)*vy+z*vz)*inverse));
  const ax=x-t*vx, ay=y+2.38-t*vy, az=z-t*vz;
  let alpha=smooth(ax*ax+ay*ay+az*az,1.47,3.47);
  // A glider can rise into the canopy from below or brush the tip with
  // their trailing feet while the camera and face have already cleared it.
  const crossing=smooth(-y,.15,.62)*(1-smooth(-y,4.73,5.42));
  alpha*=1-crossing*(1-smooth(x*x+z*z,1.56,3.08));
  if(site.bridge){
    const u=Math.min(1,Math.max(0,(x*vx+z*vz)/Math.max(.00001,vx*vx+vz*vz)));
    const dx=x-u*vx,dz=z-u*vz,dy=Math.max(0,Math.abs(y+.78-u*vy)-1.8);
    alpha=Math.min(alpha,smooth(dx*dx+dz*dz+dy*dy,.49,1.53));
  }
  return alpha;
}

export class SkyTrailBeacons {
  readonly group=new THREE.Group();
  private readonly time={value:new THREE.Vector2()};
  private readonly paint=enamel(this.time);
  private readonly racks:ReturnType<typeof rack>[];
  private readonly flare:ReturnType<typeof echo>;
  private readonly range:number;
  private mask=0;
  private struck?:SkyTrailVisit;
  private age=0;
  private released=false;

  constructor(compact:boolean) {
    this.group.name='sky-trail-beacons';
    this.range=compact ? 82 : 111;
    this.racks=[rack(false,compact,this.paint),rack(true,compact,this.paint)];
    this.flare=echo(compact);
    this.group.add(this.racks[0].mesh,this.racks[1].mesh,this.flare);
  }

  /** Completion lives in the caller's bit set. This also permits replay
   * when an already lit bell is sounded for a second time. */
  light(id:string) {
    if(this.released)return;
    for(let i=0;i<SKY_TRAIL_VISITS.length;i++){
      const site=SKY_TRAIL_VISITS[i];
      if(site.id===id){
        this.struck=site;
        this.age=0;
        return;
      }
    }
  }

  update(dt:number,feet:Position,reduced:boolean,mask=0,activeId?:string|null,eye?:Position) {
    if(this.released)return;
    const added=mask&~this.mask;
    this.mask=mask;
    if(reduced || feet.y<560){
      this.struck=undefined;
      this.flare.visible=false;
    }else if(added && !(added&(added-1))){
      for(let i=0;i<SKY_TRAIL_VISITS.length;i++){
        if(SKY_TRAIL_VISITS[i].bit===added)this.light(SKY_TRAIL_VISITS[i].id);
      }
    }
    if(feet.y<560){
      this.racks[0].mesh.visible=this.racks[1].mesh.visible=false;
      return;
    }
    const step=!reduced&&Number.isFinite(dt) ? Math.max(0,Math.min(.12,dt)) : 0;
    this.time.value.x+=step;
    this.time.value.y=reduced ? 0 : 1;
    if(this.struck && (this.age+=step)>=duration)this.struck=undefined;
    let flareOpacity=0;
    for(let k=0;k<this.racks.length;k++){
      const {lamps,mesh,attr,order}=this.racks[k];
      let count=0,changed=false,moved=false;
      for(let i=0;i<lamps.length;i++){
        const {site,frame}=lamps[i];
        const alpha=Math.fround(visibility(site,feet,eye,this.range));
        if(!alpha)continue;
        const lit=mask&site.bit ? 1 : 0;
        const active=site.id===activeId ? 1 : 0;
        const beat=this.struck===site ? Math.fround(this.age) : -1;
        if(beat>=0)flareOpacity=alpha;
        if(order[count]!==i){
          mesh.setMatrixAt(count,frame);
          order[count]=i;
          moved=true;
        }
        if(attr.getX(count)!==lit || attr.getY(count)!==active || attr.getZ(count)!==beat || attr.getW(count)!==alpha){
          attr.setXYZW(count,lit,active,beat,alpha);
          changed=true;
        }
        count++;
      }
      if(changed)attr.needsUpdate=true;
      if(moved)mesh.instanceMatrix.needsUpdate=true;
      mesh.count=count;
      mesh.visible=count>0;
    }
    this.flare.visible=flareOpacity>0;
    if(this.struck && flareOpacity>0){
      const t=this.age/duration,site=this.struck;
      this.flare.position.set(site.anchorX,site.anchorY+2.83+t*1.71,site.anchorZ);
      this.flare.rotation.y=site.yaw-1.57+t*5.52;
      const size=.59+.46*Math.sin(Math.PI*t);
      this.flare.scale.set(size,1,size*.75);
      this.flare.material.opacity=.78*flareOpacity*smooth(t,0,.14)*(1-smooth(t,.44,1));
    }
  }

  dispose() {
    if(this.released)return;
    this.released=true;
    this.group.removeFromParent();
    this.group.clear();
    this.struck=undefined;
    for(const {mesh} of this.racks) {
      mesh.dispose();
      mesh.geometry.dispose();
    }
    this.paint.dispose();
    this.flare.geometry.dispose();
    this.flare.material.dispose();
  }
}

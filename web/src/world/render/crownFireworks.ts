import * as THREE from 'three';
import { CASTLE, highCastleRoof } from './highCastleLayout';
import type { StreetPosition } from './streetCrowd';

// A procession around the two outer wards, then a paired finale framing
// the central dome. Heights are above the royal paving, not sea level.
export const SALUTES=[
  {x:-81,z:-105,h:79,r:25,at:0,style:'peony',tint:'#ff5576'},
  {x:82,z:-108,h:92,r:31,at:1.4,style:'halo',tint:'#56e7f6'},
  {x:111,z:-18,h:108,r:27,at:2.25,style:'willow',tint:'#ffbf46'},
  {x:-106,z:-27,h:101,r:32,at:4.2,style:'halo',tint:'#ffc566'},
  {x:-53,z:-139,h:126,r:32,at:6.1,style:'peony',tint:'#b491ff'},
  {x:58,z:-136,h:120,r:29,at:6.45,style:'peony',tint:'#fe626d'},
  {x:0,z:-156,h:148,r:39,at:7.8,style:'willow',tint:'#ffca59'},
] as const;
const period=10.5;
const spokes=84,tail=9,fuse=34;
const count=(spokes*tail+fuse)*SALUTES.length;

// The launch, falling embers and persistent trails are one immutable
// point buffer. Time is evaluated analytically, without a per-particle
// simulation or CPU upload on each frame. Every shell has a finite life.
const vertexShader=/* glsl */`
  uniform float uClock,uPixels,uEnergy;
  attribute vec4 arc;
  attribute vec4 spark;
  attribute vec3 dye;
  varying vec3 vColor;
  varying float vAlpha;
  void main(){
    float phase=mod(uClock-spark.x+10.5,10.5);
    float age=phase-spark.y;
    float tail=spark.z;
    float life=spark.w;
    bool rocket=life<0.;
    float time=rocket?age:age-1.32;
    float span=rocket?1.32:life;
    if(time<0.||time>span){
      gl_Position=vec4(2.,2.,2.,1.);
      gl_PointSize=1.;
      vAlpha=0.;
      vColor=vec3(0.);
      return;
    }
    float t=time/span;
    vec3 at=position;
    float size=1.;
    if(rocket){
      float rise=t*(1.72-.72*t);
      at.y-=arc.w*(1.-rise);
      at.x+=sin(3.14159*t)*1.85;
      vAlpha=(1.-tail)*smoothstep(0.,.13,t);
      size=mix(2.42,.52,tail);
      vColor=dye*1.68;
    }else{
      float expansion=1.-exp(-1.68*time);
      at+=arc.xyz*expansion;
      at.y-=arc.w*time*time;
      at.x+=1.37*time*time;
      float fizz=.88+.12*sin(39.*time+arc.x*2.4);
      vAlpha=(1.-smoothstep(.51,1.,t))*(1.-.83*tail)*fizz;
      size=mix(1.82,.47,tail)*mix(1.,.73,t);
      vec3 hot=mix(dye,vec3(1.,.77,.48),.64*(1.-smoothstep(.0,.36,t)));
      vColor=hot*mix(2.58,1.43,t);
    }
    vec4 eye=modelViewMatrix*vec4(at,1.);
    gl_Position=projectionMatrix*eye;
    gl_PointSize=clamp(size*uPixels*projectionMatrix[1][1]/max(1.,-eye.z),1.65,34.);
    vAlpha*=uEnergy*smoothstep(3.,15.,-eye.z)*(1.-smoothstep(365.,625.,-eye.z));
  }
`;
const fragmentShader=/* glsl */`
  varying vec3 vColor;
  varying float vAlpha;
  void main(){
    vec2 q=gl_PointCoord*2.-1.;
    float d=dot(q,q);
    float core=1.-smoothstep(0.,.126,d);
    float glow=.45*exp(-4.6*d)*(1.-smoothstep(.72,1.,d));
    gl_FragColor=vec4(vColor,clamp((core+glow)*vAlpha,0.,1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class CrownFireworks {
  private readonly geo=new THREE.BufferGeometry();
  private readonly paint=new THREE.ShaderMaterial({
    vertexShader,fragmentShader,transparent:true,depthWrite:false,depthTest:true,
    blending:THREE.AdditiveBlending,fog:false,
    uniforms:{uClock:{value:2.1},uPixels:{value:540},uEnergy:{value:1}},
  });
  readonly points=new THREE.Points(this.geo,this.paint);
  private readonly assembly=this.populate();
  private elapsed=2.1;
  constructor() {
    this.points.name='云冠王城 · 星羽礼花';
    this.points.position.set(CASTLE.x,CASTLE.y,CASTLE.z);
    this.points.renderOrder=6;
    this.points.onBeforeRender=renderer=>{
      this.paint.uniforms.uPixels.value=renderer.domElement.height*.52;
    };
  }

  private *populate() {
    const pos=new Float32Array(count*3),arc=new Float32Array(count*4);
    const spark=new Float32Array(count*4),dye=new Float32Array(count*3);
    const gold=new THREE.Color('#ffbf53'),core=new THREE.Color('#fff2ba');
    let cursor=0;
    for(const shell of SALUTES) {
      const {x,z,h,r,at,style}=shell;
      const tint=new THREE.Color(shell.tint);
      const sky=highCastleRoof(CASTLE.x+x,CASTLE.z+z,1)-CASTLE.y;
      const rise=h-Math.max(9,sky+1);
      const emit=(u:number,v:number,w:number,pull:number,offset:number,tail:number,life:number,color:THREE.Color)=>{
        pos.set([x,h,z],3*cursor);
        arc.set([u,v,w,pull],4*cursor);
        spark.set([at,offset,tail,life],4*cursor);
        color.toArray(dye,cursor*3);
        cursor++;
      };
      for(let j=0;j<fuse;j++)emit(0,0,0,rise,j*.009,j/fuse,-1,j%4?gold:core);
      for(let i=0;i<spokes;i++) {
        // Fibonacci sphere, a coaxial pair of rings or a drooping willow.
        const inner=i>=64;
        const j=inner?i-64:i;
        const theta=style==='halo'?2*Math.PI*j/(inner?20:64):i*2.399963;
        const up=1-(j+.5)*2/(inner?20:64);
        const swirl=1+.048*Math.sin(i*16.95);
        const size=r*swirl*(inner?.51:1);
        const lateral=Math.sqrt(1-up*up);
        const halo=style==='halo';
        const u=size*Math.cos(theta)*(halo?1:lateral);
        const v=size*(halo?Math.sin(theta):style==='willow'?(.28+.77*up):up);
        const w=size*(halo?.28*Math.sin(theta+.5):Math.sin(theta)*lateral);
        const willow=style==='willow';
        const pull=willow?6.21:3.26;
        const life=(willow?2.39:1.87)+.23*Math.sin(i*2.6);
        for(let j=0;j<tail;j++){
          const t=j/tail;
          const color=inner?(j<3?core:gold):j>5?gold:tint;
          emit(u,v,w,pull,t*(willow?.46:.245),t,life,color);
        }
      }
      yield;
    }
    this.geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    this.geo.setAttribute('arc',new THREE.BufferAttribute(arc,4));
    this.geo.setAttribute('spark',new THREE.BufferAttribute(spark,4));
    this.geo.setAttribute('dye',new THREE.BufferAttribute(dye,3));
    // Enclose both the launch pad and the furthest travelling embers.
    this.geo.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,83,-87),198);
  }
  prepare() {return this.assembly.next().done===true;}
  update(feet:StreetPosition,dt:number,reduced:boolean,night:boolean) {
    const nearby=(feet.x-CASTLE.x)**2+(feet.z-CASTLE.z)**2<485**2;
    this.points.visible=night&&nearby;
    if(!this.points.visible)return;
    while(!this.prepare()){ /* direct load without a stream */ }
    if(!reduced&&dt>0)this.elapsed=(this.elapsed+dt)%period;
    this.paint.uniforms.uClock.value=reduced?8.41:this.elapsed;
    this.paint.uniforms.uEnergy.value=reduced?.42:1;
  }
  dispose() {
    this.assembly.return();
    this.points.removeFromParent();
    this.paint.dispose();this.geo.dispose();
  }
}

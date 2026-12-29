import * as THREE from 'three';
import { SKY_BRIDGES, SKY_PLOTS, SKY_TREES, type SkyIsland } from '../graph/skyCapital';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import { WIND_FIELD } from './painterly/meadowPlacement';

type V = THREE.Vector3;
const tau = Math.PI*2;
const stem = new THREE.Color('#367f58');
const jade = new THREE.Color('#107669');
const lime = new THREE.Color('#b1dd58');
const honey = new THREE.Color('#ffcb38');
const ivory = new THREE.Color('#fff4bc');
const bloom = new THREE.Color('#c280ff');
const lagoon = new THREE.Color('#3eeae5');
const apricot = new THREE.Color('#ff762e');
const tea = new THREE.Color('#f7bb83');
const seaFoam = new THREE.Color('#bde6ca');
const leafLight = new THREE.Color('#80be75');

// A single buffer per island contains folded leaves, the spine of each
// raceme and its bells. Paired strand endpoints share the same wind phase.
export class SkyFlowers {
  private readonly points:number[]=[];
  private readonly tint:number[]=[];
  private readonly shape:number[]=[];
  private readonly corners:number[]=[];
  private readonly axes:number[]=[];
  private readonly indices:number[]=[];
  private readonly bounds=new THREE.Box3();
  private readonly direction=new THREE.Vector3();
  private pad=0;
  private vertex(p:V,c:THREE.Color,x:number,y:number,k:number,sway:number,phase:number,w:number) {
    this.points.push(p.x,p.y,p.z);
    this.bounds.expandByPoint(p);
    this.tint.push(Math.round(c.r*255),Math.round(c.g*255),Math.round(c.b*255));
    this.corners.push(x,y);
    this.shape.push(k,sway,phase,w);
    this.pad=Math.max(this.pad,w*1.67+sway*.68);
  }
  private quad(axis?:V) {
    const i=this.points.length/3;
    this.indices.push(i,i+1,i+2,i,i+2,i+3);
    const x=axis?Math.round(127*axis.x):0,y=axis?Math.round(127*axis.y):127,z=axis?Math.round(127*axis.z):0;
    for(let j=0;j<4;j++)this.axes.push(x,y,z);
  }
  private thread(a:V,b:V,width:number,start:number,end:number,phase:number) {
    this.quad(this.direction.subVectors(b,a).normalize());
    this.vertex(a,stem,-1,0,-1,start,phase,width);
    this.vertex(a,stem,1,0,-1,start,phase,width);
    this.vertex(b,stem,1,1,-1,end,phase,width);
    this.vertex(b,stem,-1,1,-1,end,phase,width);
  }
  private head(p:V,c:THREE.Color,w:number,k:number,sway:number,phase:number) {
    this.quad();
    this.vertex(p,c,-1,-1,k,sway,phase,w);
    this.vertex(p,c,1,-1,k,sway,phase,w);
    this.vertex(p,c,1,1,k,sway,phase,w);
    this.vertex(p,c,-1,1,k,sway,phase,w);
  }
  private leaf(root:V,a:number,len:number,c:THREE.Color,phase:number,wind=0) {
    const dx=Math.cos(a)*len,dz=Math.sin(a)*len,mid=root.clone().add(new THREE.Vector3(dx*.47,len*.64,dz*.47));
    const tip=root.clone().add(new THREE.Vector3(dx,len*(.42+.51*phase),dz));
    this.quad();
    this.vertex(root,jade,0,0,0,wind,phase,0);
    this.vertex(mid.clone().add(new THREE.Vector3(-dz*.195,0,dx*.195)),c,1,0,0,wind+.05,phase,0);
    this.vertex(tip,c,0,1,0,wind+.12,phase,0);
    this.vertex(mid.add(new THREE.Vector3(dz*.195,-.044,-dx*.195)),stem,-1,0,0,wind+.05,phase,0);
  }
  fruit(base:V,low:number,phase:number) {
    const p=base.clone();p.y=Math.max(low+.29,p.y-.31);
    this.thread(base,p,.021,0,.12,phase);
    this.head(p,phase>.34?apricot:honey,.164,3,.12,phase);
    this.leaf(p,phase*tau,.22,lime,phase,.12);
  }
  strand(start:V,drop:number,a:number,dyed:THREE.Color,phase:number,compact:boolean) {
    const count=Math.ceil(drop/(compact?.61:.40));
    let prev=start,wind=0;
    for(let j=1;j<=count;j++){
      const t=j/count, next=.24*t;
      const r=.163*t+.119*Math.sin(t*tau+phase*5);
      const p=start.clone().add(new THREE.Vector3(Math.cos(a)*r,-drop*t,Math.sin(a)*r));
      this.thread(prev,p,.016-.007*t,wind,next,phase);
      this.head(p,j%5===0?ivory:dyed,.209-.109*t,2,next,phase);
      if(j%3===1)this.leaf(p,a+j*2.4,.245,j%2?jade:lime,phase,next);
      prev=p;wind=next;
    }
  }
  // Keep the flight approach, the bridge mouths and every walk to a door
  // clear. Include the reach of the leaves, not just the rooted point.
  *plant(island:SkyIsland,compact:boolean,random:()=>number) {
    const {id,x,y,z,r}=island;
    const turf=id==='tree'||id==='orchard'||id==='garden';
    const trees=SKY_TREES.filter(t=>t.island===id);
    const plots=SKY_PLOTS.filter(p=>p.island===id);
    const lanes=SKY_BRIDGES.filter(b=>b.from===id||b.to===id).map(b=>{
      const sign=b.from===id?1:-1;
      return {ux:b.ux*sign,uz:b.uz*sign,len:r+2,w:b.half+1.2};
    });
    for(const p of plots){
      const len=Math.hypot(p.x-x,p.z-z);
      lanes.push({ux:(p.x-x)/len,uz:(p.z-z)/len,len,w:1.8});
    }
    const clear=(p:V,margin:number)=>{
      const u=p.x-x,v=p.z-z;
      if(Math.hypot(u,v)<Math.min(6.6,r*.25)+margin)return false;
      for(const road of lanes){
        const d=THREE.MathUtils.clamp(u*road.ux+v*road.uz,0,road.len);
        if(Math.hypot(u-d*road.ux,v-d*road.uz)<road.w+margin)return false;
      }
      for(const t of trees)if(Math.hypot(p.x-t.x,p.z-t.z)<t.radius+margin)return false;
      for(const t of plots)if(Math.hypot(p.x-t.x,p.z-t.z)<t.radius+margin)return false;
      return true;
    };
    const dyed=id==='tree'||id==='bells'?lagoon:id==='orchard'?tea:bloom;
    const point=(a:number,d:number,h:number)=>new THREE.Vector3(x+Math.cos(a)*d,y+h,z+Math.sin(a)*d);
    // Loose banks on the turf. On paved islands restrict planting to the
    // verge, leaving a broad apron around the arrival and palace.
    const trials=Math.ceil(turf?r*r*(compact?.365:.697):r*(compact?1.83:3.32));
    const turn=random()*tau;
    for(let j=0;j<trials;j++){
      if((j&31)===0)yield;
      const a=turn+j*2.399963+.127*random();
      const distance=turf?Math.sqrt(random())*(r-1.37):r-1.38-1.76*random();
      const p=point(a,distance,-.03);
      if(!clear(p,.71))continue;
      const patch=Math.sin(.42*p.x+.12*p.z)+.63*Math.sin(.75*p.z-.18*p.x);
      const size=.245+.211*random();
      for(let k=0;k<4;k++){
        const len=size*(.63+.37*random()),phase=random();
        if(!compact||k<3)this.leaf(p,a+k*2.4,len,k%3?leafLight:jade,phase);
      }
      if(patch<-.25||random()<.23)continue;
      for(let k=0;k<2;k++){
        const phase=random(),angle=a+k*2.48;
        const tip=p.clone().add(new THREE.Vector3(Math.cos(angle)*.183,size+.24*phase,Math.sin(angle)*.183));
        this.thread(p,tip,.014,0,.134,phase);
        this.head(tip,phase<.21?ivory:patch>.45?dyed:seaFoam,.074+.038*phase,1,.134,phase);
      }
    }
    // Arch intact vines over the low coping before the free ends descend.
    for(let j=0;j<8;j++){
      yield;
      const a=turn+j*2.399963;
      if(!clear(point(a,r-.79,0),1.28))continue;
      for(let k=-1;k<=1;k++){
        const angle=a+.29*k/r;
        const base=point(angle,r-.81,-.03),lip=point(angle,r-.47,.238),tip=point(angle,r+.54,.157);
        const phase=random();
        this.thread(base,lip,.037,0,0,phase);
        this.thread(lip,tip,.036,0,0,phase);
        this.leaf(lip,angle+.87*k,.418,lime,phase);
        this.strand(tip,(k?1.19:2.37)+random()*(id==='garden'?3.18:1.46),angle,
          k?dyed:lagoon,phase,compact);
      }
    }
  }
  build() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.points,3));
    g.setAttribute('uv',new THREE.Int8BufferAttribute(this.corners,2));
    g.setAttribute('gardenTint',new THREE.Uint8BufferAttribute(this.tint,3,true));
    g.setAttribute('gardenShape',new THREE.Float32BufferAttribute(this.shape,4));
    g.setIndex(this.indices);
    g.setAttribute('normal',new THREE.Int8BufferAttribute(this.axes,3,true));
    g.boundingBox=this.bounds.expandByScalar(this.pad+.025);
    g.boundingSphere=this.bounds.getBoundingSphere(new THREE.Sphere());
    return g;
  }
}

export function skyFlowersMaterial(motion:THREE.IUniform<number>){
  const varyings='varying vec3 vGardenWorld,vPetal; varying vec2 vCup; flat varying float vFloret,vPhase;';
  const material=shadowed(painterlyAir(),{
    key:'sky-capital-flowers',side:THREE.DoubleSide,alphaToCoverage:true,
    vertexPars:WIND_FIELD+varyings+'attribute vec4 gardenShape; attribute vec3 gardenTint; uniform float uGardenMotion;',
    vertex:/* glsl */`
      vec3 transformed=position;
      vFloret=gardenShape.x; vPhase=gardenShape.z; vCup=uv; vPetal=gardenTint;
      float gust=aNoise(windField(position.xz));
      float swing=.28+.23*gust+.11*sin(1.74*uNow+vPhase*6.28+position.y);
      transformed.xz+=uWind.xy*(swing*gardenShape.y*uGardenMotion*uHighland*uWind.z*.5);
      if(vFloret!=0.){
        vec2 offset=vCup*gardenShape.w;
        if(vFloret<0.) {
          vec2 tangent=(mat3(viewMatrix)*normal).xy;
          offset=offset.x*(dot(tangent,tangent)>.0001?normalize(vec2(tangent.y,-tangent.x)):vec2(1.,0.));
        }
        if(vFloret==2.) offset.y*=1.28;
        transformed+=transpose(mat3(viewMatrix))*vec3(offset,0.);
        transformedNormal=vec3(0.,0.,1.);
      }
      vGardenWorld=(modelMatrix*vec4(transformed,1.)).xyz;
    `,
    fragmentPars:varyings+'uniform float uNight,uGardenMotion;',
    fragment:/* glsl */`
      float coverage=1., core=0., light=.73;
      vec3 tint=vPetal;
      if(vFloret>.5){
        float r=length(vCup), a=atan(vCup.y,vCup.x+.0001);
        float lobe=cos(5.*a+vPhase*9.);
        float d=r*(1.32+.287*lobe+.058*sin(3.*a));
        if(vFloret==2.){
          float flute=.65-.28*vCup.y+.049*sin(11.*vCup.x);
          d=max(length(vec2(vCup.x/.49,max(0.,vCup.y-.39)/.54))*
            smoothstep(.25,.62,vCup.y),max(abs(vCup.x)/flute,-vCup.y+.14*cos(10.*vCup.x)));
        }
        if(vFloret>2.5)d=r*1.035;
        float aa=clamp(.65*fwidth(d),.004,.46);
        coverage=1.-smoothstep(1.-aa,1.+aa,d);
        if(coverage<.04)discard;
        core=1.-smoothstep(.09,.39+aa,r);
        light=.84+.18*vCup.y-.17*d;
        if(vFloret>2.5){
          tint+=vec3(.55,.26,.09)*(1.-smoothstep(.08,.30,length(vCup-vec2(-.3,.48))));
          core=0.;
        }else{
          tint*=.93-.09*lobe*smoothstep(.2,.69,r);
          tint=mix(tint,vec3(1.,.65,.26),core);
          tint+=.10*smoothstep(.66,1.,d);
        }
      }
      #include <paint_coverage>
      vec3 n=normalize(vec3(.23*vCup.x,1.,.18*vCup.y));
      tint=mix(tint,vec3(.74,.87,.98),uFrost*(vFloret<.5?.57:.22));
      vec3 c=lit(tint,sunReach()*light,.84)+tint*(lamps(vGardenWorld)+stormLight(vGardenWorld,n));
      if(vFloret>.5&&vFloret<2.5){
        float pulse=1.+uGardenMotion*.13*sin(1.7*uNow+6.28*vPhase);
        float glow=vFloret>1.5?.21+1.59*uNight:.09+.39*uNight;
        c+=glow*pulse*(tint+vec3(.59,.48,.16)*core);
      }
      gl_FragColor=vec4(air(c,vGardenWorld),coverage);
    `,
  });
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.uGardenMotion=motion;
  };
  return material;
}

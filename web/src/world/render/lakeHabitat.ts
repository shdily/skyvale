import * as THREE from 'three';
import { gorgePoolSurface } from '../graph/riverGorges';
import type { HeightAt } from './renderedGround';
import { painterlyAir } from './painterly/air';
import { WATER_LEVEL } from './waterLevel';

type School = readonly [
  x:number,z:number,across:number,along:number,speed:number,length:number,count:number,
];
type Bank = readonly [x:number,z:number,spread:number,floor?:number];
interface Reach {
  name:string;
  schools:readonly School[];
  banks:readonly Bank[];
}

// Schools keep to the open side of the lilies, bridge piles and plunge
// fans. The shallow shelf below the third drop calls for a tighter turn.
const reaches:Reach[] = [
  {
    name:'系风汀',
    schools:[[217.8,-53.1,2.48,1.22,.41,.64,8],[228.8,-53.7,2.77,1.53,-.34,.69,8]],
    banks:[[217.6,-48,2.7],[227.2,-48.8,2.5],[221.6,-56.1,2]],
  },
  {
    name:'镜湖泉眼',
    schools:[[218.1,-108.9,2.46,1.19,.35,.58,7]],
    banks:[[213,-110,2.5],[222.4,-110.5,2.4],[219.6,-105.6,2.8]],
  },
  {
    name:'银叶雨桥',
    schools:[[166.1,73.1,2.62,1.23,-.35,.49,8],[165.3,83.6,2.27,1.15,.38,.52,7]],
    banks:[[157.3,74.4,2.3],[173.1,81.8,2.2],[160.1,84.2,2.6],[172.7,73.2,2.1]],
  },
  {
    name:'飞瀑深潭',
    schools:[[232,183.6,2.46,.94,-.32,.51,6],[233,203.3,4.6,2.27,.25,.81,11]],
    banks:[[227.5,201.6,3],[240.8,206,2.5],[228.3,183.1,1.7],[205,215.2,2,40.45]],
  },
];

const scales = ['#ff9438','#ffede1','#ec4b1e','#ffd567','#57e2cd'].map(hex=>new THREE.Color(hex));
const embers = ['#ffc746','#ffe26e','#a7ffb7','#ffd03e'].map(hex=>new THREE.Color(hex));
const tau=Math.PI*2;

// One metre nose to fork. Tapered peduncle, two tail lobes, pectorals,
// dorsal fin and a dark eye on each cheek share one lit silhouette.
function body(compact:boolean) {
  const xyz:number[]=[],shade:number[]=[],index:number[]=[];
  function point(x:number,y:number,z:number,light:number) {
    xyz.push(x,y,z);
    return shade.push(light)-1;
  }
  function fin(a:number,b:number,c:number) { index.push(a,b,c,c,b,a); }
  const sides=compact?5:8;
  const rings=[[.46,.023,.02],[.354,.082,.087],[.16,.11,.116],
    [-.02,.099,.1],[-.18,.067,.064],[-.302,.032,.029]];
  rings.forEach(([x,h,w],ring)=>{
    for(let i=0;i<sides;i++){
      const a=tau*i/sides,up=Math.sin(a),side=Math.cos(a);
      const p=point(x,h*up,w*side,.68+.31*up+(ring===2?.24:0));
      if(ring===0)continue;
      const next=i===sides-1?p-i:p+1;
      index.push(p-sides,next-sides,p,p,next-sides,next);
    }
  });
  const nose=point(.471,0,0,.65);
  for(let i=0;i<sides;i++)index.push(nose,(i+1)%sides,i);
  const joint=point(-.252,0,0,.67),tip=point(-.411,0,0,.72);
  for(const sign of [-1,1]){
    fin(joint,tip,point(-.529,.124*sign,0,1.32));
    fin(point(.185,-.021,.09*sign,.74),point(.044,0,.092*sign,.7),
      point(-.052,-.036,.204*sign,1.16));
    fin(point(.364,.041,.077*sign,-1),point(.318,.042,.094*sign,-1),
      point(.35,.001,.095*sign,-1));
  }
  fin(point(.116,.086,0,.84),point(-.158,.052,0,.93),point(-.132,.158,0,1.27));
  return {xyz,shade,index};
}

const glow={xyz:[-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],shade:[1,1,1,1],index:[0,1,2,0,2,3]};

// Water resolves with a full-opacity reflection in deep basins and does
// not write depth. Blend the submerged bodies through that surface at a
// view-dependent transmission, retaining solid rock depth and spray above.
const vertexShader=/* glsl */ `
  uniform float uNow, uDusk, uSquall, uFrost;
  attribute vec4 home;
  attribute vec4 orbit;
  attribute vec3 pigment;
  attribute float shade;
  varying vec4 vPaint;
  varying vec2 vLamp;
  void main(){
    float t=uNow, a=orbit.z+orbit.w*t;
    vec2 cs=vec2(cos(a),sin(a));
    vec3 p=home.xyz;
    p.xz+=cs*orbit.xy;
    vec3 eye=cameraPosition-p;
    float distanceM=length(eye);
    float fade=1.-smoothstep(34.,61.,distanceM);
    if(home.w>0.){
      // Turn the long axis onto the analytic tangent. A travelling body
      // wave has little influence at the gills, most at the tail tips.
      vec2 tangent=normalize(vec2(-cs.y,cs.x)*orbit.xy)*sign(orbit.w);
      float wave=sin(t*6.3+orbit.z+position.x*5.);
      float tail=clamp(.30-position.x,0.,1.);
      vec3 local=position;
      local.z+=wave*tail*tail*.179;
      p.xz+=mat2(tangent,vec2(-tangent.y,tangent.x))*local.xz*home.w;
      p.y+=local.y*home.w+.033*sin(2.*a+orbit.z);
      vec4 view=modelViewMatrix*vec4(p,1.);
      float facing=abs(eye.y)/max(.01,distanceM);
      float through=mix(.09,.76,smoothstep(.02,.53,facing));
      float caustic=.92+.17*sin(p.x*4.3+t*1.7+sin(p.z*2.6+t));
      vec3 dye=mix(pigment,pigment.bgr*.12+vec3(.93,.86,.62),.56*smoothstep(.94,1.25,shade));
      vec3 silver=mix(vec3(.018,.146,.154),dye*max(.0,shade)*caustic,.78);
      if(shade<0.)silver=vec3(.006,.021,.033);
      vPaint=vec4(silver*(1.06-.32*uSquall-.19*uDusk),through*fade);
      vLamp=vec2(2.);
      gl_Position=projectionMatrix*view;
    } else {
      p.y+=.26*sin(1.56*a+orbit.z);
      vec4 view=modelViewMatrix*vec4(p,1.);
      float pulse=.42+.58*smoothstep(-.72,.88,sin(1.84*t+orbit.z*2.4));
      float light=(.76+.51*uDusk)*(1.-.56*uSquall)*(1.-.48*uFrost);
      view.xy+=position.xy*(-home.w)*(.84+.32*pulse);
      vPaint=vec4(pigment*(2.9+1.32*pulse),fade*pulse*light);
      vLamp=position.xy;
      gl_Position=projectionMatrix*view;
    }
  }
`;
const fragmentShader=/* glsl */ `
  varying vec4 vPaint;
  varying vec2 vLamp;
  void main(){
    vec4 col=vPaint;
    if(vLamp.x<1.5){
      float r=dot(vLamp,vLamp);
      float halo=max(0.,1.-r);
      float star=1.-smoothstep(.003,.058,r);
      col.rgb+=vec3(1.20,1.15,.78)*star;
      col.a*=.68*star+.32*halo*halo*halo;
    }
    if(col.a<.005)discard;
    gl_FragColor=col;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

class Swarm {
  readonly homes:number[]=[];
  readonly paths:number[]=[];
  readonly dyes:number[]=[];
  readonly box=new THREE.Box3();
  add(x:number,y:number,z:number,size:number,rx:number,rz:number,phase:number,speed:number,ink:THREE.Color){
    this.homes.push(x,y,z,size);
    this.paths.push(rx,rz,phase,speed);
    this.dyes.push(ink.r,ink.g,ink.b);
    const pad=size>0?size*.64:.26-size*1.65;
    this.box.expandByPoint(new THREE.Vector3(x-rx-pad,y-pad,z-rz-pad));
    this.box.expandByPoint(new THREE.Vector3(x+rx+pad,y+pad,z+rz+pad));
  }
  build(figure:typeof glow,paint:THREE.ShaderMaterial,name:string,order:number){
    const g=new THREE.InstancedBufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(figure.xyz,3));
    g.setAttribute('shade',new THREE.Float32BufferAttribute(figure.shade,1));
    g.setIndex(figure.index);
    g.setAttribute('home',new THREE.InstancedBufferAttribute(Float32Array.from(this.homes),4));
    g.setAttribute('orbit',new THREE.InstancedBufferAttribute(Float32Array.from(this.paths),4));
    g.setAttribute('pigment',new THREE.InstancedBufferAttribute(Float32Array.from(this.dyes),3));
    g.instanceCount=this.homes.length/4;
    g.boundingBox=this.box;
    g.boundingSphere=this.box.getBoundingSphere(new THREE.Sphere());
    const mesh=new THREE.Mesh(g,paint);
    mesh.name=name;
    mesh.renderOrder=order;
    return mesh;
  }
}

/** Four local LODs, one shared material. uNow follows the existing reduced-
 * motion clock. No entity ticks, light sources or additional water passes. */
export class LakeHabitat {
  readonly group=new THREE.Group();
  private readonly paint:THREE.ShaderMaterial;
  private readonly batches:THREE.InstancedBufferGeometry[]=[];
  constructor(ground:HeightAt,compact:boolean) {
    this.group.name='银叶水岸';
    const {uNow,uDusk,uSquall,uFrost}=painterlyAir().uniforms;
    this.paint=new THREE.ShaderMaterial({
      name:'lacquer-carp-and-fireflies',uniforms:{uNow,uDusk,uSquall,uFrost},
      transparent:true,depthWrite:false,vertexShader,fragmentShader,
    });
    const carp=body(compact);
    for(const [region,reach] of reaches.entries()){
      const fish=new Swarm(),lamps=new Swarm();
      for(const [school,[x,z,rx,rz,speed,length,count]] of reach.schools.entries()){
        const n=compact?Math.ceil(count*.65):count;
        const water=gorgePoolSurface(x,z)??WATER_LEVEL;
        for(let i=0;i<n;i++){
          const seed=i*2.399+school+region*.93;
          const size=length*(.85+.15*Math.sin(seed));
          const lane=.94+.08*Math.cos(seed+.88);
          fish.add(x,water-.239+.046*Math.cos(seed),z,size,rx*lane,rz*lane,
            tau*i/n+region*.675,speed,scales[(i+school*2+region)%scales.length]);
        }
      }
      for(const [bank,[x,z,r,minY]] of reach.banks.entries()){
        const n=compact?5:9;
        for(let i=0;i<n;i++){
          const phase=i*2.399+bank*3.64+region*.7;
          const radius=r*Math.sqrt((i+.5)/n);
          const px=x+Math.cos(phase)*radius,pz=z+Math.sin(phase)*radius;
          const floor=Math.max(ground(px,pz),gorgePoolSurface(px,pz)??WATER_LEVEL,minY??-Infinity);
          const y=floor+.93+1.92*(i%5)/4;
          lamps.add(px,y,pz,-(.138+.045*Math.cos(phase)),.34+.14*Math.sin(phase),.37+.14*Math.cos(phase),
            phase,.37+.15*Math.cos(phase+.66),embers[(i+bank)%embers.length]);
        }
      }
      const block=new THREE.LOD(),near=new THREE.Group();
      const bounds=fish.box.clone().union(lamps.box);
      bounds.getCenter(block.position);
      near.position.copy(block.position).negate();
      near.add(fish.build(carp,this.paint,reach.name+'·锦鳞',3.1),
        lamps.build(glow,this.paint,reach.name+'·金萤',4.1));
      for(const mesh of near.children)this.batches.push((mesh as THREE.Mesh<THREE.InstancedBufferGeometry>).geometry);
      block.addLevel(near,0);
      block.addLevel(new THREE.Group(),bounds.getBoundingSphere(new THREE.Sphere()).radius+65,.04);
      this.group.add(block);
    }
  }
  dispose() {
    if(!this.batches.length)return;
    for(const geometry of this.batches)geometry.dispose();
    this.batches.length=0;
    this.paint.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}

import * as THREE from 'three';
import { SKY_BRIDGES, SKY_ISLANDS, SKY_PLOTS, SKY_TREES, skyBridgeHeight, type SkyIsland } from '../graph/skyCapital';
import { SKY_TRAIL_VISITS } from './skyTrailVisits';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import { WIND_FIELD } from './painterly/meadowPlacement';

const tau=2*Math.PI, smooth=THREE.MathUtils.smoothstep;
const cool=new THREE.Color('#377d6d'), deep=new THREE.Color('#174f5d');
const sun=new THREE.Color('#a2c96c'), dry=new THREE.Color('#e0c06d'), earthen=new THREE.Color('#c8ad89');
const mist=new THREE.Color('#b2e0bb'), teal=new THREE.Color('#55a989');

export function grassIsland(p:SkyIsland) {
  return p.id==='tree' || p.id==='garden' || p.id==='orchard';
}

// Use the same taper as the island paving. This field paints the surface
// and places the plants together, including the cool band under a crown.
export class IslandSoil {
  private readonly trunks:typeof SKY_TREES[number][];
  private readonly plots:typeof SKY_PLOTS[number][];
  private readonly lanes:{ux:number;uz:number;half:number;len:number}[]=[];
  readonly pigment=new THREE.Color();
  margin=0;
  verge=0;
  shelter=0;
  flowers=0;

  constructor(private readonly island:SkyIsland) {
    const {x,z,id}=island;
    this.trunks=SKY_TREES.filter(t=>t.island===id);
    this.plots=SKY_PLOTS.filter(t=>t.island===id);
    for(const b of SKY_BRIDGES){
      if(b.from!==id && b.to!==id)continue;
      const sign=b.from===id ? 1 : -1;
      this.lanes.push({ux:sign*b.ux,uz:sign*b.uz,half:b.half,len:island.r});
    }
    for(const p of this.plots){
      const d=Math.hypot(p.x-x,p.z-z);
      this.lanes.push({ux:(p.x-x)/d,uz:(p.z-z)/d,half:1.5,len:d});
    }
  }

  sample(x:number,z:number) {
    const island=this.island, dx=x-island.x, dz=z-island.z;
    const d=Math.hypot(dx,dz);
    let room=d-Math.min(6.6,.25*island.r);
    for(const lane of this.lanes){
      const u=Math.max(0,Math.min(lane.len,lane.ux*dx+lane.uz*dz));
      const width=lane.half-Math.max(0,lane.half-2.45)*(1-u/lane.len);
      room=Math.min(room,Math.hypot(dx-u*lane.ux,dz-u*lane.uz)-width);
    }
    for(const p of this.plots)room=Math.min(room,Math.hypot(x-p.x,z-p.z)-p.radius);
    this.verge=Math.min(room,island.r-.70-d);
    let shelter=0,ring=0;
    for(const t of this.trunks){
      const u=x-t.x,v=z-t.z,r=Math.hypot(u,v);
      room=Math.min(room,r-t.radius);
      const shade=1-smooth(r,t.radius,t.crown*1.21);
      shelter=Math.max(shelter,shade);
      // Three curved lines of pale flowers wind out from the exposed
      // buttresses. Spacing expands as the carpet reaches the outer sun.
      const wave=Math.cos(r*1.47-3*Math.atan2(v,u)+.23*Math.sin(.74*v));
      ring=Math.max(ring,shade*smooth(wave,.31,1));
    }
    const ripple=Math.sin(x*.31-z*.42+.64*Math.sin(z*.46));
    const fleck=.42*Math.sin(z*.63+x*.44)+.21*Math.cos(x*1.16-z*.77);
    const crest=smooth(.68*ripple+fleck,-.8,1.08);
    const lip=1-smooth(this.verge+.29*fleck,0,1.65);
    this.margin=Math.min(room,this.verge);
    this.shelter=shelter;
    this.flowers=Math.max(ring,.8*smooth(crest,.52,.94),.51*lip);
    this.pigment.copy(cool).lerp(sun,.19+.69*crest)
      .lerp(island.id==='orchard'?dry:teal,.15+.13*fleck)
      .lerp(deep,.76*shelter).lerp(mist,.32*ring)
      .lerp(earthen,.58*lip);
    return this;
  }
}

function byLamp(x:number,z:number) {
  for(let i=0;i<SKY_TRAIL_VISITS.length;i++){
    const p=SKY_TRAIL_VISITS[i],dx=p.anchorX-x,dz=p.anchorZ-z;
    if(dx*dx+dz*dz<7.84)return true;
  }
  return false;
}

function stream(seed:number){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

const stride=10;
type Bank={x:number;z:number;r:number;data:Float32Array};

// Root xyz, blade length (negative below the cornice), orientation, phase,
// floral form and linear leaf pigment. Packing is only done at build time.
function put(out:number[],random:()=>number,x:number,y:number,z:number,size:number,
  variety:number,pigment:THREE.Color,phase=random()) {
  const angle=random()*tau;
  out.push(x,y,z,size,Math.cos(angle),Math.sin(angle),phase,variety,pigment.r,pigment.g);
}

function* terraceRoots(site:SkyIsland,compact:boolean):Generator<void,Bank,void>{
  const {x,y,z,r}=site, garden=grassIsland(site);
  const output:number[]=[],soil=new IslandSoil(site),random=stream(57731+x*129+z*3257);
  const step=compact?1.39:1.045;
  const form=site.id==='orchard'?2:site.id==='garden'?3:1;
  for(let dz=-r;dz<r;dz+=step){
    yield;
    for(let dx=-r;dx<r;dx+=step){
      const u=x+dx+step*random(),v=z+dz+step*random();
      if(Math.hypot(x-u,z-v)>r-.93 || byLamp(u,v))continue;
      soil.sample(u,v);
      if(!garden && soil.verge>1.89 && soil.shelter<.1)continue;
      if(soil.margin<.32)continue;
      const atRoot=soil.shelter>.35;
      const flower=random()<.04+soil.flowers*.53;
      const seed=flower && random()<(atRoot?.24:.095);
      const s=(.195+.219*random())*(.72+.32*smooth(soil.verge,.29,1.27));
      put(output,random,u,y,v,s,seed?4:flower?form:0,soil.pigment);
      if(!flower || random()>(atRoot?.88:.51))continue;
      // Small, unequal satellite blooms grow around one taller stalk.
      const count=compact?2:3;
      for(let j=0;j<count;j++){
        const a=(j+random()*.53)*tau/count,rad=.129+.175*random();
        const q=u+Math.cos(a)*rad,w=v+Math.sin(a)*rad;
        if(soil.sample(q,w).margin<.29 || byLamp(q,w))continue;
        put(output,random,q,y,w,s*(.48+.37*random()),j===0?1:form,soil.pigment);
      }
    }
  }
  if(site.id==='tree'){
    // A broken helix of wind seeds rises from the root flowers towards the
    // hanging racemes. It remains inside the gap below the lowest branch.
    const tree=SKY_TREES.find(t=>t.id==='greatTree')!;
    const steps=compact?15:25;
    for(let i=0;i<steps;i++){
      const t=(i+.5)/steps;
      const angle=-.72+2.18*t+random()*.27,rad=tree.crown*(.7-.25*t)+.71*random();
      const u=tree.x+rad*Math.cos(angle),v=tree.z+rad*Math.sin(angle);
      if(soil.sample(u,v).margin<.35 || byLamp(u,v))continue;
      put(output,random,u,y,v,.231+.091*random(),5,soil.pigment,t);
    }
  }
  return {x,z,r,data:new Float32Array(output)};
}

function spanRoots(b:typeof SKY_BRIDGES[number],compact:boolean):Bank{
  const data:number[]=[],random=stream(b.a.x*341+b.b.z*731);
  const length=b.end-b.start;
  const posts=Math.ceil(length/3.33);
  for(let i=0;i<posts;i++){
    const fraction=(i+.5)/posts,outer=Math.min(fraction,1-fraction);
    for(const side of [-1,1]){
      // Outside the curb, in the reveals under the handrail. A continuous
      // strip would turn the bridge into a hedge, so let the centre thin.
      if(random()<(outer<.18?.08:.48))continue;
      const d=b.start+length*fraction;
      const count=compact?4:6;
      for(let j=0;j<count;j++){
        const along=d+(random()-.5)*1.64;
        const pendant=j===0;
        const off=side*(b.half+(pendant ? .343+.004*random() : .345+.039*random()));
        const x=b.a.x+b.ux*along-b.uz*off,z=b.a.z+b.uz*along+b.ux*off;
        if(byLamp(x,z))continue;
        // The negative stems begin inside the gilded drip course. The
        // upper ones emerge through the limestone curb above the lip.
        const y=skyBridgeHeight(b,along)+(pendant ? -.495 : .082);
        const h=pendant?-.61-random()*.39:.15+.111*random();
        put(data,random,x,y,z,h,j===1?4:j%2?1:0,teal);
      }
    }
  }
  return {x:(b.a.x+b.b.x)*.5,z:(b.a.z+b.b.z)*.5,r:length*.5+6,data:new Float32Array(data)};
}

function tuft(compact:boolean,roots:THREE.InstancedInterleavedBuffer) {
  const points:number[]=[],uv:number[]=[],index:number[]=[];
  const blades=compact?3:4;
  for(let j=0;j<blades;j++){
    const angle=j*2.39996,dx=Math.cos(angle),dz=Math.sin(angle),height=1-.118*j;
    const start=points.length/3;
    // A narrow heel, folded knee and a drawn-out point. The leaf is
    // never rotated towards the camera.
    const station=(u:number,h:number,w:number,edge:number)=>{
      points.push(dx*u-dz*w,h*height,dz*u+dx*w);
      uv.push(edge,h);
    };
    for(const side of [-1,1])station(0,0,.039*side,side);
    for(const side of [-1,1])station(.214,.56,.096*side,side);
    station(.419,1,0,0);
    index.push(start,start+1,start+2,start+2,start+1,start+3,start+2,start+3,start+4);
  }
  const first=points.length/3;
  // xy are the corner of the petal cup. Its origin follows the first tip.
  for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    points.push(.419,1,0);uv.push(u,v);
  }
  index.push(first,first+1,first+2,first,first+2,first+3);
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(points.map((_,i)=>i%3===1?1:0),3));
  g.setAttribute('root',new THREE.InterleavedBufferAttribute(roots,4,0));
  g.setAttribute('blade',new THREE.InterleavedBufferAttribute(roots,4,4));
  g.setAttribute('soil',new THREE.InterleavedBufferAttribute(roots,2,8));
  g.setAttribute('cup',new THREE.Float32BufferAttribute(new Float32Array(first+4).fill(1,first),1));
  g.setIndex(index);
  g.instanceCount=0;
  g.boundingSphere=new THREE.Sphere();
  return g;
}

function brushes(bounds:THREE.IUniform<THREE.Vector4>,breeze:THREE.IUniform<THREE.Vector2>){
  const channels='varying vec3 vLawnWorld,vLawnColor; varying vec2 vLawnUV; flat varying vec3 vLawn;';
  const material=shadowed(painterlyAir(),{
    key:'upper-isle-wind-seed-v1',side:THREE.DoubleSide,
    vertexPars:WIND_FIELD+channels+`
      uniform vec4 uLawnBounds; uniform vec2 uLawnTime;
      attribute vec4 root,blade; attribute vec2 soil; attribute float cup;
    `,
    vertex:/* glsl */`
      vec3 transformed=root.xyz;
      float age=uLawnTime.x, motion=uLawnTime.y, seed=blade.z;
      float reach=distance(root.xyz,uLawnBounds.xyz);
      float cutoff=uLawnBounds.w+(blade.w>4.5?14.:0.);
      float keep=1.-smoothstep(cutoff-10.,cutoff,reach);
      keep*=smoothstep(.49,1.85,reach)*smoothstep(.8,2.48,distance(cameraPosition,root.xyz));
      float tuftHeight=min(.465,abs(root.w));
      vec2 facing=blade.xy;
      vec2 offset=mat2(facing,vec2(-facing.y,facing.x))*position.xz;
      vec2 field=windField(root.xz);
      float gust=aNoise(field);
      float phase=windPhase(field)*8.1+seed*6.28;
      float strength=clamp(uWind.z*uHighland,0.,1.)*motion;
      float lift=position.y*position.y;
      vec2 lean=uWind.xy*(.19+.58*gust)+vec2(-facing.y,facing.x)*.095*sin(phase);
      transformed.xz+=(offset+lift*lean*strength)*tuftHeight;
      transformed.y+=position.y*root.w*(1.-.22*gust*strength);
      vLawnUV=uv;
      vLawn=vec3(cup*blade.w,keep,seed);
      vec3 dye=vec3(soil,.108+.125*soil.y);
      vec3 rim=mix(vec3(.34,.76,.29),vec3(.86,.92,.48),seed);
      vLawnColor=mix(dye*.80,rim,.61*position.y);
      if(cup>.5){
        if(blade.w<.5) vLawn.y=0.;
        float size=tuftHeight*(.209+.118*seed);
        if(blade.w>3.5){
          float spin=seed*19.3+age*.76;
          transformed.y+=blade.w>4.5 ? 1.16+4.98*seed : .53+1.23*seed;
          transformed.y+=motion*.32*sin(spin);
          transformed.xz+=motion*(uWind.xy*.49*sin(spin*.87)+facing*.21*cos(spin));
          size=(blade.w>4.5?.224:.137)+.058*seed;
          vLawnColor=vec3(.95,1.,.57)*(.91+motion*.086*sin(1.39*spin));
          vLawn.y*=smoothstep(.68,2.53,distance(cameraPosition,transformed));
        }else{
          vLawnColor=blade.w<1.5?vec3(.86,1.,.96):blade.w<2.5?vec3(1.,.57,.26):vec3(.82,.54,.98);
        }
        transformed+=transpose(mat3(viewMatrix))*vec3(uv*size,0.);
      }
      vLawnWorld=transformed;
    `,
    fragmentPars:channels+'uniform float uNight;',
    fragment:/* glsl */`
      float alpha=vLawn.y;
      if(alpha<.014)discard;
      vec2 p=vLawnUV;
      vec3 dye=vLawnColor;
      float emit=0.;
      if(vLawn.x<.5){
        alpha*=smoothstep(0.,.32,p.y)*(1.-smoothstep(.63,1.,abs(p.x)));
        dye*=.84+.19*smoothstep(-.09,.09,p.x);
      }else if(vLawn.x<3.5){
        float r=length(p),sector=atan(p.y,p.x+.0001)*5.+vLawn.z*7.;
        float edge=r*(1.36+.29*cos(sector)+.064*sin(2.*sector));
        float footprint=clamp(fwidth(edge),.047,.36);
        alpha*=1.-smoothstep(1.-footprint,1.+footprint,edge);
        dye=mix(dye,vec3(1.,.57,.18),1.-smoothstep(.11,.32,r));
        emit=.11+.43*uNight;
      }else{
        float r=length(p);
        float knot=length(vec2(p.x*1.43,p.y));
        float tuft=abs(sin(5.*atan(p.y,p.x+.00001)));
        float pappus=(1.-smoothstep(.11,.27,tuft))*(1.-smoothstep(.24,.69,r));
        alpha*=.72*(1.-smoothstep(.06,.264,knot))+.56*pappus+.18*(1.-smoothstep(.12,1.,r));
        emit=1.54+uNight;
      }
      if(alpha<.014)discard;
      dye=mix(dye,vec3(.82,.93,.99),uFrost*.56);
      vec3 litLeaf=lit(dye,.84*sunReach(),.85)+dye*(emit+stormLight(vLawnWorld,vec3(0.,1.,0.)));
      gl_FragColor=vec4(air(litLeaf,vLawnWorld),min(.93,alpha));
    `,
  });
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.uLawnBounds=bounds;
    shader.uniforms.uLawnTime=breeze;
  };
  material.transparent=true;
  material.forceSinglePass=true;
  material.depthWrite=false;
  return material;
}

// Only one transparent draw for the entire archipelago. Keep a guard band
// around the fading field; strolling or orbiting in place never uploads it.
export class SkyCapitalMeadow {
  readonly mesh:THREE.Mesh<THREE.InstancedBufferGeometry,THREE.MeshLambertMaterial>;
  private readonly bounds={value:new THREE.Vector4()};
  private readonly breeze={value:new THREE.Vector2()};
  private readonly centre=new THREE.Vector3(Infinity,Infinity,Infinity);
  private readonly roots:THREE.InstancedInterleavedBuffer;
  private readonly range:number;

  private constructor(compact:boolean,private readonly banks:Bank[]){
    this.range=compact?25:34;
    const capacity=compact?1700:2950;
    this.roots=new THREE.InstancedInterleavedBuffer(new Float32Array(capacity*stride),stride,1);
    this.roots.setUsage(THREE.DynamicDrawUsage);
    this.mesh=new THREE.Mesh(tuft(compact,this.roots),brushes(this.bounds,this.breeze));
    this.mesh.name='sky-meadow-wind';
    this.mesh.receiveShadow=true;
    this.mesh.renderOrder=1;
    this.mesh.matrixAutoUpdate=false;
  }

  static *assemble(compact:boolean):Generator<void,SkyCapitalMeadow,void>{
    const banks:Bank[]=[];
    for(const site of SKY_ISLANDS)banks.push(yield* terraceRoots(site,compact));
    for(const link of SKY_BRIDGES){
      banks.push(spanRoots(link,compact));
      yield;
    }
    return new SkyCapitalMeadow(compact,banks);
  }

  update(dt:number,feet:THREE.Vector3,reduced:boolean){
    if(feet.y<680 || feet.y>855){
      this.mesh.visible=false;
      return;
    }
    const geometry=this.mesh.geometry;
    const timer=this.breeze.value;
    timer.y=reduced?0:1;
    if(!reduced)timer.x+=Math.min(.12,Math.max(0,dt));
    this.bounds.value.set(feet.x,feet.y,feet.z,this.range);
    if(this.centre.distanceToSquared(feet)>16){
      this.centre.copy(feet);
      const reach=this.range+4.1;
      const out=this.roots.array;
      let cursor=0;
      for(let j=0;j<this.banks.length;j++){
        const bank=this.banks[j],data=bank.data;
        if((bank.x-feet.x)**2+(bank.z-feet.z)**2>(reach+14+bank.r)**2)continue;
        for(let i=0;i<data.length;i+=stride){
          const dx=data[i]-feet.x,dy=data[i+1]-feet.y,dz=data[i+2]-feet.z;
          const cutoff=reach+(data[i+7]>4.5?14:0);
          if(dx*dx+dy*dy+dz*dz>cutoff*cutoff || cursor>=out.length)continue;
          for(let k=0;k<stride;k++)out[cursor++]=data[i+k];
        }
      }
      geometry.instanceCount=cursor/stride;
      geometry.boundingSphere!.set(feet,reach+22);
      if(cursor)this.roots.needsUpdate=true;
    }
    this.mesh.visible=geometry.instanceCount>0;
  }

  dispose(){
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.banks.length=0;
  }
}

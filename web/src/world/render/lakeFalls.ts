import * as THREE from 'three';
import type { HeightAt } from './renderedGround';
import { GorgeSurface } from './GorgeSurface';
import { AIR, EVENING, painterlyAir } from './painterly/air';
import { createMossStoneMaterial, createShoreSlab } from './painterly/boulder';
import { floweringBushMaterial } from './painterly/floweringBush';
import { FALL_MOTION_GLSL, WATER_LEVEL } from './waterSurface';
import { createWaterSpray, createWaterSprayMaterial, type SprayVolume } from './waterSpray';

type Point = [number,number,number];
type Rock = {x:number;z:number;radius:number;top:number};
type Pool = {
  x:number; y:number; back:number; lip:number; toe:number; width:number; neck:number;
  bend:number; streams:readonly [number,number][];
};

// The spring opens between the two upstream pines. The ends of the jets
// overlap the next basin, with a clear swimming lane in front of the last lip.
const pools:Pool[]=[
  {x:218.45,y:8.35,back:-125.76,lip:-121.69,toe:-120.28,width:2.06,neck:.39,bend:-.39,
    streams:[[-.94,-.71],[-.61,.18],[.23,.52],[.66,.93]]},
  {x:218.04,y:4.84,back:-121.17,lip:-117.83,toe:-116.55,width:2.69,neck:.87,bend:.34,
    streams:[[-.92,-.47],[-.38,-.21],[-.17,.12],[.27,.78],[.82,.93]]},
  {x:218.36,y:1.86,back:-117.45,lip:-114.14,toe:-112.37,width:3.38,neck:.85,bend:-.43,
    streams:[[-.94,-.76],[-.7,-.36],[-.27,.23],[.31,.72],[.83,.93]]},
];
const {sin,cos,PI,abs}=Math;
const {lerp,smoothstep}=THREE.MathUtils;
const point=(x:number,y:number,z:number):Point=>[x,y,z];

// Shared lip function. Every filament takes off from its actual point on
// the pool. The rim is scalloped across the flow, not a row of straight weirs.
function poolAt(p:Pool,u:number,v:number):Point {
  const phase=p.y*.93;
  const width=p.width*lerp(p.neck,1,smoothstep(v,0,.91))*(1+.05*sin(v*7+phase));
  const x=p.x+p.bend*v+.12*sin(v*PI*2+phase)+width*u;
  const z=lerp(p.back,p.lip,v)+v*v*(.112*sin(u*5.7+phase)-.19*u*u+.073*u);
  return [x,p.y+.068*(1-v),z];
}

class StoneBed {
  readonly xyz:number[]=[];
  readonly index:number[]=[];
  readonly tint:number[]=[];
  readonly kind:number[]=[];
  readonly obstacles:Rock[]=[];
  readonly herbs:Point[]=[];
  private readonly colour=new THREE.Color();

  private vertex(pos:Point,shade:number,light:number,seed:number,moss:number) {
    const i=this.xyz.length/3;
    this.xyz.push(...pos);
    this.colour.setHex(shade).multiplyScalar(light);
    this.tint.push(this.colour.r,this.colour.g,this.colour.b);
    this.kind.push(0,1.16,seed,moss);
    return i;
  }

  shelf(p:Pool,k:number,ground:HeightAt) {
    const start=this.xyz.length/3,cols=22,rows=7,stride=cols+1;
    const seed=k*29+61;
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=(i/cols*2-1)*1.25,v=j/rows;
      const [x,y,z]=poolAt(p,u,v);
      const bank=smoothstep(abs(u),.84,1.22);
      const bed=y-.21+.052*sin(13*u+7*v+k)+.037*cos(25*u-6*v);
      const level=bed+bank*(.48+.12*sin(8*v+3*u));
      const a=this.vertex([x,level,z],bank>.3?0x8c887a:0x38525d,
        .91+.12*sin(6*u+k+9*v),seed,bank*1.25-.74);
      if(i&&j)this.index.push(a-stride-1,a-1,a-stride,a-stride,a-1,a);
    }
    // Carry each fracture around both corners. A narrow recessed seam and
    // a projecting lower stratum catch light underneath the spilling water.
    let rim:number[]=[];
    for(let i=0;i<cols;i++)rim.push(start+i);
    for(let j=0;j<rows;j++)rim.push(start+j*stride+cols);
    for(let i=cols;i>0;i--)rim.push(start+rows*stride+i);
    for(let j=rows;j>0;j--)rim.push(start+j*stride);
    const origin=rim,mid=(p.lip+p.back)*.5;
    const floor=origin.map(i=>ground(this.xyz[3*i],this.xyz[3*i+2])-.68);
    for(const [row,[fraction,ridge,light]] of [[.075,.049,.86],[.31,.013,.63],[.41,-.053,.46],
      [.46,.025,.73],[.83,.06,.53],[1,.082,.39]].entries()){
      const next:number[]=[];
      for(const [i,a] of origin.entries()){
        const x=this.xyz[3*a],y=this.xyz[3*a+1],z=this.xyz[3*a+2];
        const shift=ridge+.033*sin(i*.93+.64*row+k)+.016*cos(i*2.2+k);
        const q=lerp(y,Math.min(y-.75,floor[i]),fraction);
        const pos=point(x+(x-p.x)*shift,q+.052*sin(.54*i+row*.17+k),z+(z-mid)*shift);
        next.push(this.vertex(pos,row===2?0x575d68:0x878282,light*(.9+.18*cos(i*.73)),seed,.24));
      }
      for(let i=0;i<rim.length;i++){
        const j=(i+1)%rim.length;
        this.index.push(rim[i],rim[j],next[i],next[i],rim[j],next[j]);
      }
      rim=next;
    }
    for(const u of [-.63,0,.63]){
      const [x,y,z]=poolAt(p,u,.66);
      this.obstacles.push({x,z,radius:Math.max(.85,.45*p.width),top:y+.26});
    }
  }

  // Fractured blocks share the existing shoreline silhouette and moss
  // shader. Bake them into the same buffer as the bed and its wet ledges.
  block(x:number,y:number,z:number,rx:number,ry:number,rz:number,seed:number,plant=false) {
    const {rock,shades}=createShoreSlab(1,seed);
    const pos=rock.attributes.position,angle=.44*sin(seed*1.34);
    const c=cos(angle),s=sin(angle),base=this.xyz.length/3;
    const colour=[0x898176,0x6e7479,0x838379,0x787a79][seed%4];
    let top=-Infinity;
    for(let i=0;i<pos.count;i++){
      const a=rx*pos.getX(i),b=rz*pos.getZ(i),e=y+ry*pos.getY(i);
      top=Math.max(top,e);
      this.vertex([x+c*a-s*b,e,z+s*a+c*b],colour,shades[i],seed,.35+.22*cos(seed));
    }
    for(const i of rock.index!.array)this.index.push(base+i);
    rock.dispose();
    if(Math.max(rx,rz)>.52)this.obstacles.push({x,z,top,radius:.95*Math.max(rx,rz)});
    if(plant&&seed%3!==1){
      // A point on the actual cap triangle, even on steeply tilted stones.
      const at=(base+pos.count-10)*3,root:Point=[0,0,0];
      for(let i=0;i<3;i++)root[i]=(this.xyz[at+i]+this.xyz[at+15+i]+this.xyz[at+18+i])/3;
      this.herbs.push(root);
    }
  }

  *build(ground:HeightAt) {
    for(const [k,p] of pools.entries()){
      this.shelf(p,k,ground);
      yield;
      for(const sign of [-1,1]){
        for(let i=0;i<5;i++){
          const v=(i+.45+.145*cos(i*3.717+sign+k))/5;
          const [x,y,z]=poolAt(p,sign*(1.16+.13*sin(i*3.68+sign+k)),v);
          const s=k*17+i+(sign>0?6:0)+31;
          const r=.54+.19*cos(s*2.25);
          this.block(x,y+.084,z,r,.48+.19*sin(s),.71+.16*sin(s*.84),s,true);
          if(i%2===0){
            const bx=x+sign*(r+.34),floor=ground(bx,z);
            const h=Math.max(.45,(y-floor)*.55+.38);
            this.block(bx,floor+.57*h,z+.23,r+.22,h,.86,s+96,true);
          }
          if(i%2===1)yield;
        }
      }
      // Stones in the shallows part the current before the lip.
      for(let i=1;i<p.streams.length;i++){
        const u=(p.streams[i-1][1]+p.streams[i][0])*.5;
        const [x,y,z]=poolAt(p,u,.94);
        this.block(x,y-.036,z,.18+.112*abs(u),.21+.107*cos(i+k),.35,171+k*7+i);
      }
      yield;
    }
    // A dark spring mouth sits in the split between two tilted capstones.
    this.block(217.72,8.56,-125.78,.92,1.01,.88,243,true);
    this.block(219.46,8.55,-125.74,.81,.79,.89,227,true);
    this.block(218.43,8.32,-126.04,.81,.62,.58,231);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('tint',new THREE.Float32BufferAttribute(this.tint,3));
    g.setAttribute('kind',new THREE.Float32BufferAttribute(this.kind,4));
    g.setIndex(this.index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function bankPlants(anchors:Point[]) {
  const xyz:number[]=[],normal:number[]=[],colours:number[]=[],flowers:number[]=[],index:number[]=[];
  const vertex=(p:Point,n:Point,colour:number,flower=0)=>{
    const i=xyz.length/3;
    xyz.push(...p);
    const v=new THREE.Vector3(...n).normalize();
    normal.push(v.x,v.y,v.z);
    colours.push(...new THREE.Color(colour).toArray());
    flowers.push(flower);
    return i;
  };
  // The central rib lifts out of the plane of each arching strap leaf.
  for(let i=0;i<9;i++){
    const a=2.39996*i,dx=cos(a),dz=sin(a),h=.34+.18*sin(i*4),r=.22+.17*cos(i*5);
    const shoot=(u:number,y:number,w:number):Point=>[r*u*dx-w*dz,y,r*u*dz+w*dx];
    const n=point(dx,.81,dz);
    const base=vertex(shoot(0,-.074,0),n,0x206651);
    const tip=vertex(shoot(1,h*.84,0),n,0xbad961);
    const left=vertex(shoot(.48,h*.79,-.053),n,0x6ab34c);
    const right=vertex(shoot(.48,h*.79,.053),n,0x52a651);
    const rib=vertex(shoot(.42,h*.96,0),n,0x97c749);
    index.push(base,left,rib,left,tip,rib,tip,right,rib,right,base,rib);
  }
  for(const sign of [-1,1]){
    const x=.117*sign,h=.58+.066*sign,up=point(0,1,.23);
    const stem=vertex([-.009,-.05,0],up,0x206651);
    vertex([.009,-.05,0],up,0x25734c);
    vertex([x-.009,h,0],up,0x92be48);
    vertex([x+.009,h,0],up,0x9fcd4b);
    index.push(stem,stem+1,stem+2,stem+1,stem+3,stem+2);
    const heart=vertex([x,h+.025,0],up,0xffe85d,1);
    for(let j=0;j<5;j++){
      const angle=j*2*PI/5;
      const petal=(a:number,r:number,y:number)=>vertex([x+r*cos(a),h+y,r*sin(a)],up,sign<0?0xffdc60:0xab8bea,1);
      const left=petal(angle-.5,.047,0),tip=petal(angle,.091,.036),right=petal(angle+.5,.047,0);
      index.push(heart,left,tip,heart,tip,right);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  g.setAttribute('blossom',new THREE.Float32BufferAttribute(flowers,1));
  g.setIndex(index);
  g.computeBoundingSphere();
  g.boundingSphere!.radius+=.095;
  const mesh=new THREE.InstancedMesh(g,floweringBushMaterial(true),anchors.length);
  const matrix=new THREE.Matrix4(),tint=new THREE.Color();
  for(const [i,p] of anchors.entries()){
    const r=.85+.28*cos(4.157*i);
    matrix.makeRotationY(2.39996*i).scale(new THREE.Vector3(r,r*(1.06+.18*sin(i)),r));
    mesh.setMatrixAt(i,matrix.setPosition(...p));
    const sunny=.5+.5*sin(3.19*p[0]+.7*p[2]);
    mesh.setColorAt(i,tint.setRGB(.113+.17*sunny,.38+.16*sunny,.208-.146*sunny));
  }
  mesh.computeBoundingSphere();
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.name='spring-bank-irises';
  return mesh;
}

// Pool, ballistic curtains, annular foam and airborne beads share one draw.
// Water stays in the fixed outdoor group so the lake's existing planar mirror
// sees it from the same simulation time as the main camera.
function cascadeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms:{...painterlyAir().uniforms},transparent:true,depthWrite:false,
    side:THREE.DoubleSide,forceSinglePass:true,premultipliedAlpha:true,
    vertexShader:/* glsl */ `
      uniform float uNow,uHighland;
      uniform vec4 uWind;
      attribute vec4 aRill;
      centroid varying vec2 vUV;
      centroid varying vec3 vPlace;
      centroid varying float vOutlet;
      flat varying vec4 vChannel;
      ${FALL_MOTION_GLSL}
      void main(){
        vec3 p=position;
        vUV=uv;
        vChannel=aRill;
        vOutlet=aRill.w;
        float k=aRill.x,seed=aRill.y;
        if(k<.5){
          p.y+=.012*sin(12.*uv.x+seed)*sin(8.*uv.y-2.8*uNow)*sin(3.14159*uv.y);
        }else if(k<1.5){
          vec2 shift=fallingWaterOffset(uv,uv.y,uNow,seed);
          p.xz+=shift*.36+uWind.xy*uWind.z*uHighland*(.032*sin(3.14159*uv.y));
        }else if(k<2.5){
          p.y+=.009*sin(7.*uv.x+21.*uv.y-uNow*3.4);
        }else{
          float age=fract(seed+uNow*aRill.z);
          float reach=aRill.w;
          p.y+=4.*age*(1.-age)*reach;
          p.xz+=age*(vec2(.57*sin(seed*151.),.33+.42*reach)+.105*uWind.xy*uWind.z*uHighland);
          // Tiny camera-facing droplets stay round in an oblique mirror too.
          vec2 size=vec2(.014,.031)*(.53+.81*reach)*sin(3.14159*age);
          p+=transpose(mat3(viewMatrix))*vec3((2.*uv-1.)*size,0.);
        }
        vPlace=(modelMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(vPlace,1.);
      }`,
    fragmentShader:/* glsl */ `
      centroid varying vec2 vUV;
      centroid varying vec3 vPlace;
      centroid varying float vOutlet;
      flat varying vec4 vChannel;
      ${AIR}
      void main(){
        float kind=vChannel.x,seed=vChannel.y;
        float x=vUV.x*2.-1.,v=vUV.y;
        vec3 col;
        float alpha;
        vec3 tangent=cross(dFdx(vPlace),dFdy(vPlace));
        vec3 n=tangent*inversesqrt(max(1.e-14,dot(tangent,tangent)));
        vec3 eye=cameraPosition-vPlace;
        n*=dot(n,eye)<0.?-1.:1.;
        vec3 foam=mix(vec3(.79,.98,.95),vec3(.77,.91,1.),uFrost);
        vec3 lake=mix(vec3(.045,.35,.32),vec3(.036,.218,.289),.58*uSquall+.26*uFrost);
        if(kind<.5){
          // The current bends around moss on the bank. Broken arcs lead
          // from the spring eye and each plunge pool towards the next lip.
          vec2 stream=vec2(x*vChannel.z,v*4.1);
          float drift=aNoise(stream*vec2(1.7,.74)-vec2(0.,uNow*.92));
          float cap=aNoise(stream*vec2(4.3,1.6)-vec2(seed,uNow*2.05)+drift);
          float ripple=.5+.5*cos(29.*v+6.*cap+5.*drift-uNow*5.);
          float course=smoothstep(.57,.92,cap*.6+.4*ripple);
          float head=1.-smoothstep(.03,.63,length(vec2((x+.09)*.84,v-.15)));
          float bank=smoothstep(.71,1.,abs(x)+.08*(drift-.5));
          col=mix(vec3(.022,.169,.212),lake,.23+.77*drift);
          col+=vec3(.052,.115,.112)*ripple;
          col=mix(col,foam,course*(.16+.59*head+.37*bank+.53*smoothstep(.79,1.,v)));
          if(seed>8.){
            // Cold water wells up between the two upstream stones.
            float spring=length(vec2(.34*(x-.08),v-.235))+.026*(drift-.5);
            float ring=.5+.5*cos(spring*83.-4.2*uNow);
            float plume=(1.-smoothstep(.026,.12,spring))*(.4+.53*cap);
            col=mix(col,foam,min(1.,plume+.43*ring*ring*(1.-smoothstep(.065,.27,spring))));
          }
          alpha=(.78+.15*course)*(1.-smoothstep(.88,1.,abs(x)))*smoothstep(0.,.055,v);
          alpha*=mix(1.,vOutlet,smoothstep(.81,1.,v));
        }else if(kind<1.5){
          // Advect filaments in elapsed fall time rather than at a constant
          // world-space speed. Successive crests stretch as they accelerate.
          float t=v*sqrt(2.*(vChannel.w+.095)/9.81)-uNow;
          float run=vUV.x*vChannel.z+seed;
          float fold=aNoise(vec2(1.57*run,1.77*t));
          float flute=aNoise(vec2(6.35*run+.78*fold,t*3.8));
          float vein=run*9.15+.55*flute+.38*fold;
          float thin=abs(fract(vein)-.5);
          float aa=min(.32,fwidth(vein));
          float line=1.-smoothstep(.045,.145+aa,thin);
          float spray=aNoise(vec2(run*9.7,t*10.6));
          float body=.43*fold+.37*flute+.2*spray;
          float white=smoothstep(.37,.75,body+.24*v*v+.09*(1.-smoothstep(.04,.26,v)));
          col=mix(vec3(.026,.22,.263),vec3(.28,.67,.69),body);
          col=mix(col,foam,min(1.,.8*white+.5*line*smoothstep(.28,.68,spray)));
          float edge=1.-smoothstep(.69+.18*flute,.996,abs(x));
          alpha=edge*(.54+.34*white+.1*line)*(.43+.57*smoothstep(.12,.36,body));
        }else if(kind<2.5){
          vec2 q=vec2(x,v*1.69-.22);
          float pulse=aNoise(vec2(x*7.+seed,v*5.-uNow*1.18));
          float d=length(q)+.102*(pulse-.5);
          float arc=d*3.78-uNow*.94-seed;
          float rim=1.-smoothstep(.016,.109+min(.19,fwidth(arc)),abs(fract(arc)-.5));
          float edge=(1.-smoothstep(.61,1.,abs(x)))*(1.-smoothstep(.5,1.,v))*smoothstep(0.,.11,v);
          float churn=(1.-smoothstep(.16,.77,d))*(.44+.59*pulse);
          col=mix(vec3(.39,.76,.78),foam,.56+.43*pulse);
          alpha=edge*min(.87,churn+.52*rim*(.39+.61*pulse));
        }else{
          vec2 q=2.*vUV-1.;
          col=foam;
          alpha=.83*(1.-smoothstep(.19,.99,dot(q,q)));
        }
        if(alpha<.005)discard;
        float sun=smoothstep(-.3,.92,dot(uSun,n));
        vec3 light=lit(col,.27+.58*sun,.86);
        light+=col*stormLight(vPlace,n);
        light+=col*vec3(.085,.125,.15);
        gl_FragColor=vec4(air(light,vPlace)*alpha,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// Keep the shared ellipsoid intersection, boiling layer and torn droplets.
// Only the outdoor plumes see the wind, sky and reflected air column.
function lakeSprayMaterial() {
  const air=painterlyAir().uniforms;
  const spray=createWaterSprayMaterial({
    ...air,uTime:air.uNow,uSun:air.uSunCol,uFog:air.uHaze,uSunDir:air.uSun,
  });
  spray.defines.GORGE_PLUME=1;
  spray.fragmentShader=spray.fragmentShader
    .replace('uniform float uDensity;',/* glsl */ `
      ${EVENING}
      uniform vec3 uSunDir,uSkyCol,uHazeSun;
      uniform float uAirK;`)
    .replace(/vec3 drift\s*=[^;]+;/,/* glsl */ `
      // The rocks shelter the impact mist. Transport in world metres
      // before scaling the noise, so the spray keeps the wind's heading.
      vec3 drift = world;
      drift.xz -= .31*uCloudDrift;
      drift *= vec3(.69,1.05,.72);
      drift.y -= .53*uTime;`)
    .replace(/vec3 mist\s*=[^;]+;\s*float fog\s*=[^;]+;\s*gl_FragColor\s*=[^;]+;/,/* glsl */ `
      float sun = smoothstep(-.3,.92,uSunDir.y);
      float forward = max(0.,dot(normalize(vWorld-cameraPosition),uSunDir));
      float beam = .325+.385*sun+.075*top*forward*forward;
      vec3 droplets = mix(vec3(.32,.55,.654),vec3(.86,.94,.984),top);
      vec3 light = lowSun(uSun)*beam + eveningFill(uSkyCol)*(.97+.15*top);
      light += stormLight(world,vec3(0.,1.,0.));
      // Use the midpoint of the visible chord. The shared function also
      // projects cloud shadows and folds the virtual eye across the lake.
      vec3 mist = sharedAir(droplets*light,world,vec4(0.),uSunDir,uFog,uHazeSun,uAirK,uTime);
      gl_FragColor = vec4(mist,alpha);`);
  return spray;
}

const divisions=(p:Pool,from:number,to:number)=>Math.max(4,Math.ceil(p.width*(to-from)*5));

function* streams() {
  const xyz:number[]=[],uv:number[]=[],rill:number[]=[],index:number[]=[];
  const volumes:SprayVolume[]=[];
  function patch(nx:number,nz:number,kind:number,seed:number,width:number,drop:number,
      at:(u:number,v:number)=>Point,bank?:number[],outlet?:number[]) {
    const stride=nx+1;
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const u=bank?(bank[i]+1)*.5:i/nx,v=j/nz,a=xyz.length/3;
      xyz.push(...at(u,v));
      uv.push(u,v);
      rill.push(kind,seed,width,outlet?outlet[i]:drop);
      if(i&&j)index.push(a-stride-1,a-1,a-stride,a-stride,a-1,a);
    }
  }
  // Match the pool's last row to every jet vertex. The dry gaps in the
  // crest terminate on stone, instead of leaving a horizontal water edge.
  for(const p of pools){
    const bank=[-1],outlet=[0];
    for(const [a,b] of p.streams){
      const n=divisions(p,a,b);
      for(let j=0;j<=n;j++){
        bank.push(lerp(a,b,j/n));
        outlet.push(j===0||j===n?0:1);
      }
    }
    bank.push(1);outlet.push(0);
    patch(bank.length-1,7,0,p.y,p.width,0,(u,v)=>poolAt(p,u*2-1,v),bank,outlet);
  }
  yield;
  for(const [k,p] of pools.entries()){
    const under=pools[k+1],level=under?under.y+.05:WATER_LEVEL;
    const drop=p.y-level;
    for(const [j,[lo,hi]] of p.streams.entries()){
      const seed=k*7+j+1,width=p.width*(hi-lo),mid=(lo+hi)*.5;
      const skew=.135*sin(3.4*seed);
      const range=p.toe-p.lip+.094*cos(seed);
      // Gravity supplies the vertical component. A wider downstream fan
      // and a rippled lip keep each ribbon legible even when seen side on.
      patch(divisions(p,lo,hi),11,1,seed,width,drop,(u,t)=>{
        const q=lerp(lo,hi,u);
        const [x,y,z]=poolAt(p,q,1);
        const fluting=.07*sin(11*u+seed)+.05*cos(5.3*u+2.4*seed);
        return [x+t*(skew+.24*(u-.5)*width),y-(drop+.095)*t*t,
          z+t*range+fluting*sin(t*PI)];
      });
      const lip=poolAt(p,mid,1),x=lip[0]+skew,z=lip[2]+range;
      const run=under?1.47:2.64;
      const foamWidth=.51+.7*width;
      patch(6,6,2,seed,foamWidth,drop,(u,v)=>[
        x+foamWidth*(2*u-1)*(.73+.48*v),level+.055-.021*v,z-.29+run*v,
      ]);
      // Each bead starts at the impact and returns under the same 9.81 m/s².
      for(let i=0;i<9;i++){
        const a=seed*119+i*23;
        const height=.098+.53*(.5+.5*sin(a))**2;
        patch(1,1,3,(a*.61803399)%1,Math.sqrt(9.81/(8*height)),height,()=>
          [x+width*(i/8-.5),level+.041,z+.13*cos(a)]);
      }
      if(j%2)yield;
    }
    for(const side of [-1,1]){
      const [x,,z]=poolAt(p,side*.44,1);
      volumes.push({center:[x,level+.31,z+p.toe-p.lip+.1],
        radii:[p.width*.63,.71+.08*k,.77+.12*k],density:.64});
    }
    yield;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('aRill',new THREE.Float32BufferAttribute(rill,4));
  g.setIndex(index);
  // The static bounds include the whole ballistic arc, droplet size and wind.
  g.computeBoundingSphere();
  g.boundingSphere!.radius+=1.58;
  g.computeBoundingBox();
  g.boundingBox!.expandByScalar(1.58);
  return {g,volumes};
}

const deferred=Symbol('staged lake falls');

/** Static regional mesh, animated by the shared weather clock. No separate
 * tick, reflection pass or resident simulation is needed outside this shore. */
export class LakeFalls {
  readonly group=new THREE.Group();
  readonly surface=new GorgeSurface();
  readonly obstacles:Rock[]=[];

  constructor(ground:HeightAt,mode?:typeof deferred) {
    this.group.name='mirror-lake-falls';
    if(mode===deferred)return;
    const steps=this.populate(ground);
    while(!steps.next().done){ /* Same geometry as streamed startup. */ }
  }

  static *assemble(ground:HeightAt):Generator<void,LakeFalls> {
    return yield* new LakeFalls(ground,deferred).populate(ground);
  }

  private *populate(ground:HeightAt) {
    let complete=false;
    try {
      yield;
      const stones=new StoneBed();
      const geometry=yield* stones.build(ground);
      const bed=new THREE.Mesh(geometry,createMossStoneMaterial());
      bed.name='spring-travertine';
      bed.receiveShadow=bed.castShadow=true;
      this.group.add(bed);
      this.obstacles.push(...stones.obstacles);
      yield* this.surface.addSteps(geometry);
      this.group.add(bankPlants(stones.herbs));
      yield;
      const {g,volumes}=yield* streams();
      const water=new THREE.Mesh(g,cascadeMaterial());
      water.name='spring-water';
      water.renderOrder=3;
      this.group.add(water);
      yield;
      const mist=createWaterSpray(volumes,lakeSprayMaterial());
      mist.name='spring-mist';
      mist.computeBoundingSphere();
      mist.renderOrder=4;
      this.group.add(mist);
      complete=true;
      return this;
    }finally{if(!complete)this.dispose();}
  }

  dispose() {
    for(const node of this.group.children){
      if(!(node instanceof THREE.Mesh))continue;
      if(node instanceof THREE.InstancedMesh)node.dispose();
      node.geometry.dispose();
      node.material.dispose();
    }
    this.group.clear();
    this.group.removeFromParent();
  }
}

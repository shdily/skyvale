import * as THREE from 'three';

const { sin,cos,PI }=Math, tau=2*PI;
const ease=(a:number,b:number,t:number)=>THREE.MathUtils.smoothstep(t,a,b);
const gold=new THREE.Color(0xffb449), champagne=new THREE.Color(0xffedab);
const coral=new THREE.Color(0xff6184), lilac=new THREE.Color(0xb499ff);
const petals=[0xff4376,0xff7694,0xffb6b6,0xffe1b4,0xf02b61,0xea98ee].map(c=>new THREE.Color(c));

function paint(name:string,vertexShader:string,fragment:string,clock:THREE.Vector2,additive=false){
  return new THREE.ShaderMaterial({
    name,transparent:true,depthWrite:false,depthTest:true,fog:false,
    side:THREE.DoubleSide,forceSinglePass:true,
    blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,
    uniforms:{clock:{value:clock}},vertexShader,fragmentShader:/* glsl */`
      uniform vec2 clock;
      ${fragment}
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
}

const surface=/* glsl */`
  varying vec2 st;
  varying float flank;
  void main(){
    st=uv;
    // The eye travels around the pair. Weight the silk towards the edges
    // of the silhouette, keeping the brocade visible through the front.
    vec3 radius=vec3(position.x,0.,position.z-.09);
    float across=abs((modelViewMatrix*vec4(radius,0.)).x)/max(.01,length(radius));
    flank=smoothstep(.42,.86,across);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;

// Two silk strips and the two halves of a gold thread behind the couple.
// A bright selvedge, fine stitch and translucent gauze share the strip.
const thread=/* glsl */`
  varying vec2 st;
  varying float flank;
  void main(){
    float p=clock.x, x=abs(st.x), u=fract(st.y*.5)*2.;
    float fade=1.-smoothstep(.948,1.,p);
    if(st.y>1.5){
      float end=smoothstep(.776,.936,p);
      float tip=1.-smoothstep(0.,.075,abs(u-end));
      float line=1.-smoothstep(.035,.23,x);
      float light=(1.-x)*(1.-x);
      float opacity=smoothstep(-.09,.02,end-u)*smoothstep(.776,.81,p);
      vec3 hue=mix(vec3(1.5,.26,.13),vec3(4.6,2.45,.56),line+tip*.15);
      gl_FragColor=vec4(hue,fade*opacity*min(1.,.46*light+.74*line+.52*tip*light));
    }else{
      float end=1.04*smoothstep(.12,.698,p);
      float cut=1.1*smoothstep(.778,.89,p);
      float alpha=smoothstep(-.024,.046,end-u)*(1.-smoothstep(u,u+.08,cut));
      float edge=1.-smoothstep(.012,.066,abs(x-.66));
      float fold=.5+.5*cos(21.*u-16.*p+st.x*2.5);
      float stitch=1.-smoothstep(.02,.075,abs(x-.42));
      float pearl=smoothstep(.82,1.,cos(130.*u))*stitch;
      float sheen=pow(fold,4.);
      vec3 silk=mix(vec3(.64,.018,.095),vec3(1.,.145,.32),fold);
      silk=mix(silk,vec3(1.18,.56,.165),.72*edge+.25*pearl);
      silk+=vec3(.17,.086,.1)*sheen;
      float gauze=1.-smoothstep(.54,1.,x);
      float w=.21+.046*clock.y+.096*sheen;
      float density=(w*gauze+.185*edge+.16*pearl)*(.57+.43*flank);
      gl_FragColor=vec4(silk,alpha*density);
    }
`;

// Only the front of the scalloped veil is drawn. The costume cut gets a
// ripple of rose organza, with no full-width additive flash in daylight.
const blossom=/* glsl */`
  varying vec2 st;
  varying float flank;
  void main(){
    float v=st.y;
    float fold=.5+.5*cos(75.398224*st.x+3.2*v-4.*clock.y);
    float fluted=pow(fold,3.);
    float lip=.922+.071*fold;
    float rim=1.-smoothstep(.008,.037,abs(v-lip+.04));
    float alpha=smoothstep(0.,.09,v)*(1.-smoothstep(lip-.1,lip,v));
    float core=smoothstep(.72,.744,clock.x)*(1.-smoothstep(.758,.792,clock.x));
    vec3 tint=mix(vec3(.74,.073,.21),vec3(1.,.34,.48),fluted);
    tint+=vec3(.15,.13,.052)*rim;
    float density=(.048+.022*core+.038*fluted+.064*rim)*(.72+.54*flank);
    gl_FragColor=vec4(tint,clock.y*alpha*density);
`;

const petalVertex=/* glsl */`
  attribute vec4 centre,rotation,pigment;
  varying vec4 rose;
  varying vec2 st;
  varying vec3 norm;
  vec3 turn(vec3 v){
    return v+2.*cross(rotation.xyz,cross(rotation.xyz,v)+rotation.w*v);
  }
  void main(){
    st=uv; rose=pigment; norm=normalMatrix*turn(normal);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(centre.xyz+turn(position)*centre.w,1.);
  }
`;

const petalFragment=/* glsl */`
  varying vec4 rose;
  varying vec2 st;
  varying vec3 norm;
  void main(){
    vec3 n=normalize(norm);
    float light=abs(dot(n,vec3(.24,.61,.75)));
    float edge=1.-smoothstep(.015,.085,min(1.-abs(st.x),1.-st.y));
    float vein=1.-smoothstep(0.,.06,abs(st.x));
    vec3 pink=rose.rgb*(.79+.62*light);
    pink+=vec3(.38,.14,.42)*(1.-light);
    pink+=vec3(1.1,.58,.21)*(edge*.55+vein*.2+.28*st.y);
    pink*=mix(vec3(1.),vec3(.79,.62,.76),clock.y);
    gl_FragColor=vec4(pink,rose.w);
`;

const sparkVertex=/* glsl */`
  attribute vec4 centre,pigment;
  varying vec4 ink;
  varying vec2 st;
  void main(){
    st=position.xy;
    ink=pigment;
    vec4 eye=modelViewMatrix*vec4(centre.xyz,1.);
    eye.xy+=st*abs(centre.w);
    if(centre.w<0.)ink.a=-ink.a;
    gl_Position=projectionMatrix*eye;
  }
`;

const sparkFragment=/* glsl */`
  varying vec4 ink;
  varying vec2 st;
  void main(){
    vec2 p=abs(st);
    float r=dot(p,p);
    float halo=max(0.,1.-r);
    float rays=max(0.,1.-10.*min(p.x,p.y)-2.*p.x*p.y);
    float star=1.-smoothstep(.033,.23,p.x+p.y);
    float glow=halo*halo*(.84*halo);
    float alpha=ink.a<0.?glow:glow*.33+star+.73*rays*rays*halo;
    gl_FragColor=vec4(ink.rgb*2.6,min(1.,alpha*abs(ink.a)));
`;

function grid<T extends THREE.BufferGeometry>(g:T,n:number,m:number,
  sample:(u:number,v:number,positions:number[],uv:number[])=>void):T {
  const pos:number[]=[],uv:number[]=[],idx:number[]=[];
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
    const k=j*(n+1)+i;
    sample(i/n,j/m,pos,uv);
    if(i && j)idx.push(k-n-2,k-n-1,k-1,k-1,k-n-1,k);
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  return g;
}

function veil(compact:boolean) {
  return grid(new THREE.BufferGeometry(),compact?48:72,8,(u,v,pos,uv)=>{
    const a=tau*u;
    const radius=.391+.436*(1-ease(.04,.72,v))+.095*ease(.71,1,v)+.021*cos(12*a+3*v);
    pos.push(radius*sin(a),.025+1.613*v,.09+.9*radius*cos(a));
    uv.push(u,v);
  });
}

function flowers(compact:boolean){
  const g=grid(new THREE.InstancedBufferGeometry(),compact?4:6,compact?4:6,(u,v,pos,uv)=>{
    const x=2*u-1, w=.055+(.36+.21*v)*Math.sqrt(sin(PI*v));
    const notch=.095*ease(.6,1,v)*(1-Math.abs(x))**2;
    pos.push(x*w,v-.5-notch,.19*x*x+.57*(v-.58)**2+.12*x*v);
    uv.push(x,v);
  });
  g.computeVertexNormals();
  return g;
}

function dust(){
  return grid(new THREE.InstancedBufferGeometry(),1,1,(u,v,pos,uv)=>{
    pos.push(2*u-1,2*v-1,0);uv.push(u,v);
  });
}

function instances(g:THREE.InstancedBufferGeometry,capacity:number,spin:boolean) {
  const names=spin?['centre','pigment','rotation']:['centre','pigment'];
  const stride=names.length*4;
  const stream=new THREE.InstancedInterleavedBuffer(new Float32Array(capacity*stride),stride);
  stream.setUsage(THREE.DynamicDrawUsage);
  names.forEach((name,i)=>g.setAttribute(name,new THREE.InterleavedBufferAttribute(stream,4,i*4)));
  g.instanceCount=0;
  return stream;
}

// Draw the heart from the bottom point to its cleft. Its plane is beyond
// both heads. Depth testing keeps the hands, crown and faces in front.
function heart(point:THREE.Vector3,u:number,side:number){
  const a=PI*(1-u),s=sin(a);
  return point.set(-.73+.105*sin(2*a),2.38+.069*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a)+2),
    -.4+side*1.49*s*s*s);
}
function threads(n:number) {
  const g=new THREE.BufferGeometry();
  const pos:number[]=[],uv:number[]=[],idx:number[]=[];
  const p=new THREE.Vector3(),before=p.clone(),tangent=p.clone();
  for(let strand=0;strand<4;strand++)for(let i=0;i<=n;i++){
    const u=i/n, k=pos.length/3, side=strand%2?1:-1;
    if(strand>=2){
      heart(p,u,side);
      heart(before,Math.max(0,u-.002),side);
      heart(tangent,Math.min(1,u+.002),side).sub(before);
      const width=.047+.008*sin(9*PI*u),f=width/Math.hypot(tangent.y,tangent.z);
      const y=tangent.z*f,z=-tangent.y*f;
      pos.push(p.x,p.y-y,p.z-z,p.x,p.y+y,p.z+z);
    }else pos.push(0,0,0,0,0,0);
    const t=strand>=2?u+2:u;
    uv.push(-1,t,1,t);
    if(i)idx.push(k-2,k-1,k,k,k-1,k+1);
  }
  const xyz=new THREE.Float32BufferAttribute(pos,3);
  xyz.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position',xyz);
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  return g;
}

function layer<T extends THREE.BufferGeometry>(group:THREE.Group,g:T,material:THREE.ShaderMaterial){
  const mesh=new THREE.Mesh(g,material);
  mesh.name=material.name;
  mesh.renderOrder=8+group.children.length;
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  group.add(mesh);
  return mesh;
}

/** A six-second cue owned by PinkStage. Position and illumination are
 * functions of its ceremony phase so pausing, skipping and replaying cannot
 * move the burst away from the actual costume swap. */
export class PinkMagic {
  readonly group=new THREE.Group();
  private readonly time=new THREE.Vector2();
  private readonly steps:number;
  private readonly count:number;
  private readonly rain:number;
  private readonly flecks:number;
  private readonly seed:Float32Array;
  private readonly gauze:THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
  private readonly silk:THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
  private readonly bloom:THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial>;
  private readonly light:THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial>;
  private readonly roses:THREE.InstancedInterleavedBuffer;
  private readonly grains:THREE.InstancedInterleavedBuffer;
  private readonly point=new THREE.Vector3();
  private readonly angles=new THREE.Euler();
  private readonly rotation=new THREE.Quaternion();
  private closed=false;

  constructor(compact:boolean){
    this.group.name='元旦 · 蔷薇加冕';
    this.group.visible=false;
    this.count=compact?56:92;
    this.flecks=compact?122:208;
    this.rain=compact?14:22;
    this.steps=compact?72:108;
    this.seed=new Float32Array((this.count+this.flecks)*5);
    let state=71713;
    for(let i=0;i<this.seed.length;i++){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      this.seed[i]=state/4294967296;
    }
    const film=paint('蔷薇花幕',surface,blossom,this.time);
    film.side=THREE.FrontSide;
    this.gauze=layer(this.group,veil(compact),film);
    this.silk=layer(this.group,threads(this.steps),paint('双绶金丝',surface,thread,this.time));
    this.bloom=layer(this.group,flowers(compact),paint('玫瑰花雨',petalVertex,petalFragment,this.time));
    this.light=layer(this.group,dust(),paint('星芒金粉',sparkVertex,sparkFragment,this.time,true));
    this.roses=instances(this.bloom.geometry,this.count,true);
    this.grains=instances(this.light.geometry,this.flecks+this.count+2*this.steps,false);
  }

  private glow(q:THREE.Vector3,size:number,color:THREE.Color,power:number){
    if(power<=.001)return;
    const a=this.grains.array;
    let j=this.light.geometry.instanceCount++*8;
    a[j++]=q.x;a[j++]=q.y;a[j++]=q.z;a[j++]=size;
    a[j++]=color.r;a[j++]=color.g;a[j++]=color.b;a[j]=power;
  }

  private weave(p:number,heat:number){
    const n=this.steps,xyz=this.silk.geometry.getAttribute('position') as THREE.BufferAttribute;
    const spin=9.7*ease(.13,.911,p),loosen=ease(.764,.89,p);
    const top=ease(.12,.698,p),cut=ease(.778,.89,p);
    const shine=ease(.17,.44,p)*(1-ease(.778,.874,p));
    if(p<.89){
      for(let i=0;i<=n;i++){
        const u=i/n,s=sin(PI*u);
        const theta=spin+tau*(1.37*u+.03*sin(5*u))+.37;
        const r=.886-.456*u+.047*sin(10*u+spin)+.27*loosen;
        const w=(.066+.031*s+.022*heat)*(.29+.71*Math.sqrt(s));
        const roll=.58*sin(16*u-spin);
        const h=.061+u*1.474+.04*s*sin(10*u+spin);
        const dy=Math.min(h-.012,cos(roll)*w),dr=sin(roll)*w;
        for(let side=0;side<2;side++){
          const x=(side?1:-1)*cos(theta);
          const z=(side?-.89:.89)*sin(theta);
          const j=2*(side*(n+1)+i);
          xyz.setXYZ(j,x*(r-dr),h-dy,.095+z*(r-dr));
          xyz.setXYZ(j+1,x*(r+dr),h+dy,.095+z*(r+dr));
          if(i%6===2 && u<top && u>cut){
            const glint=.55+.45*cos(30*u-21*p+side*PI);
            this.point.set(x*(r+dr*.66),h+dy*.66,.095+z*(r+dr*.66));
            this.glow(this.point,.032+.034*glint,champagne,.61*shine*glint);
          }
        }
      }
      xyz.clearUpdateRanges();
      xyz.addUpdateRange(0,12*(n+1));
      xyz.needsUpdate=true;
    }
    const end=ease(.776,.936,p),fade=ease(.776,.835,p)*(1-ease(.948,1,p));
    if(fade>0)for(const side of [-1,1]){
      // Follow the two drawing tips with tiny facets of the same thread.
      for(let i=1;i<18;i++){
        const t=i/18;
        if(t>end)break;
        const bright=.64+.36*cos(27*t+33*p);
        this.glow(heart(this.point,t,side),i%3?.038:.091,champagne,bright*fade);
      }
      this.glow(heart(this.point,end,side),.126,champagne,.84*fade);
    }
  }

  private scatter(p:number,heat:number,reduced:boolean){
    const stop=reduced?this.rain:this.count+this.flecks, data=this.roses.array;
    const wind=ease(.27,.857,p),open=ease(.725,.903,p);
    const fade=1-ease(.918,1,p);
    for(let i=0;i<stop;i++){
      const k=i*5,a=this.seed[k],b=this.seed[k+1],c=this.seed[k+2],d=this.seed[k+3],e=this.seed[k+4];
      const q=this.point;
      let alpha:number,angle:number;
      if(i<this.rain){
        // The high petals fall behind the couple. Reduced motion keeps
        // just this small shower, without a flash, whirling silk or glints.
        const t=(p-.015-.45*c)/(.56+.27*d);
        if(t<0 || t>1)continue;
        alpha=ease(0,.13,t)*(1-ease(.85,1,t))*fade;
        angle=t*(reduced?1.45:6.1)+a*tau;
        q.set(-.76+.193*sin(angle),3.38-3.27*t*(.74+.26*t),
          -.32+(i%2?1:-1)*(1.03+.72*b+.122*sin(angle)));
      }else{
        const start=.19+.474*d;
        if(p<start)continue;
        const rise=ease(start,.73,p);
        alpha=ease(start,start+.08,p)*(1-ease(.854+.084*c,1,p));
        angle=tau*a+(6.2+1.9*b)*wind;
        const arc=sin(PI*open);
        const r=.645+.31*e+.37*open-.305*b*rise;
        const y=.038+rise*(.062+b*1.35)+arc*.21-open*open*(.21+.76*c);
        // Leave the floor clear even when a long cupped petal tumbles
        // edge-on. Fade the grains through the bottom of the spiral.
        const floor=i<this.count?.12:.038;
        q.set(cos(angle)*r,Math.min(1.528,Math.max(floor,y)),.084+sin(angle)*r*.92);
        alpha*=ease(-.08,.109,y);
      }
      if(alpha<.001)continue;
      // High rain stays behind the couple, including the reduced-motion
      // version. Keep the denser spiral dim across the waist and hands.
      const flank=i<this.rain ? 1 : ease(.16,.62,Math.abs(q.z-.084));
      if(i<this.count){
        const col=petals[i%petals.length];
        const length=(.079+.106*d)*(i<this.rain?.86:1);
        const tumble=reduced?.6*p:p*(7+4*d);
        const rot=this.rotation.setFromEuler(this.angles.set(.83*sin(angle+e*8),angle+.7*cos(tumble),c*tau+tumble));
        let j=this.bloom.geometry.instanceCount++*12;
        data[j++]=q.x;data[j++]=q.y;data[j++]=q.z;data[j++]=length;
        data[j++]=col.r;data[j++]=col.g;data[j++]=col.b;data[j++]=alpha*(reduced?.54:.65+.26*flank);
        data[j++]=rot.x;data[j++]=rot.y;data[j++]=rot.z;data[j]=rot.w;
        this.glow(q,-length*(reduced?1.43:.86),i%3?coral:gold,alpha*(reduced?.087:.028+heat*.015));
      }else{
        const flare=.52+.48*cos(29*p+e*24);
        const radius=(i%6?.021+.024*c:.063+.024*c)*(.8+.34*flare);
        const twinkle=(.18+.29*flare+.092*heat)*(.45+.55*flank);
        this.glow(q,radius,i%9===0?lilac:i%3?gold:champagne,alpha*twinkle);
      }
    }
  }

  update(_dt:number,feet:THREE.Vector3,phase:number,reduced:boolean):void {
    if(this.closed)return;
    const active=phase>=0 && phase<1;
    this.group.visible=active;
    if(!active)return;
    this.group.position.copy(feet);
    const p=phase;
    const heat=reduced?0:ease(.671,.743,p)*(1-ease(.765,.833,p));
    this.time.set(p,heat);
    this.gauze.visible=heat>0;
    this.silk.visible=!reduced && p>=.12;
    this.bloom.geometry.instanceCount=this.light.geometry.instanceCount=0;
    if(this.silk.visible)this.weave(p,heat);
    this.scatter(p,heat,reduced);
    this.bloom.visible=this.bloom.geometry.instanceCount>0;
    this.light.visible=this.light.geometry.instanceCount>0;
    if(this.bloom.visible)this.roses.needsUpdate=true;
    if(this.light.visible)this.grains.needsUpdate=true;
  }

  dispose():void {
    if(this.closed)return;
    this.closed=true;
    this.group.visible=false;
    this.group.removeFromParent();
    for(const mesh of [this.gauze,this.silk,this.bloom,this.light]){
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.group.clear();
  }
}

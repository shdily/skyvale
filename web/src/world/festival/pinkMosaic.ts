import * as THREE from 'three';

type Point=[number,number,number];
const {sin,cos,PI}=Math;
const tau=PI*2;
const honey=0xffb556,bronze=0xb5513b,flame=0xffe6ac,garnet=0x911947;
const orchid=0xf080bb,iris=0x8864df,aqua=0x69dbea,indigo=0x342142;
const around=(r:number,y:number,a:number):Point=>[r*sin(a),y,r*cos(a)];

// Two repeated samples from one small, seamless vein map. Yield between
// strips so preparing the hall cannot block input for an entire texture bake.
function *mineral():Generator<void,THREE.DataTexture> {
  const n=96,bytes=new Uint8ClampedArray(n*n*4);
  let seed=7419;
  for(let y=0;y<n;y++){
    const t=tau*y/n;
    for(let x=0;x<n;x++){
      const s=tau*x/n,i=4*(x+y*n);
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const grain=seed/4294967296;
      const w=sin(s+2*t)+.57*sin(3*s-4*t)+.22*sin(7*t+4*s)+.09*(grain-.5);
      const ridge=sin(3*t+2*s+1.5*w+.21*sin(15*s-8*t));
      bytes[i]=123+46*w+32*ridge;
      bytes[i+1]=255*Math.max(0,1-6*Math.abs(ridge-.18));
      bytes[i+2]=255*Math.max(0,1-4.6*Math.abs(ridge+.24));
      bytes[i+3]=255*grain;
    }
    if(y%12===11)yield;
  }
  const map=new THREE.DataTexture(new Uint8Array(bytes.buffer),n,n);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

// All decoration is in the opaque slab pass. A single lancet stamp and a
// folded eight-petal rosette are reused for windows, dance floor and inlays.
const stoneVertex=/* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  varying vec2 room;
  varying vec3 eye;
  void main(){
    room=position.xz;
    vec4 mvPosition=modelViewMatrix*vec4(position,1.);
    eye=-transpose(mat3(modelViewMatrix))*mvPosition.xyz;
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }
`;

const hues=new Map<number,THREE.Color>();
type Emitter=[Point,number];

// Several instances share each cut. The polished facets use linear vertex
// colours, including values above one for the luminous centres of the lamps.
class Goldwork {
  private points:Float32Array;
  private pigment:Uint8ClampedArray;
  private indices:Uint16Array;
  private v=0;
  private count=0;
  private bound=0;
  readonly bulbs:Emitter[]=[];

  constructor(capacity:number) {
    this.points=new Float32Array(capacity*3);
    this.pigment=new Uint8ClampedArray(capacity*3);
    this.indices=new Uint16Array(capacity*6);
  }

  private put([x,y,z]:Point,dye:number,light:number) {
    const j=this.v*3;
    this.points[j]=x;
    this.points[j+1]=y;
    this.points[j+2]=z;
    this.bound=Math.max(this.bound,x*x+(y-17)*(y-17)+z*z);
    let c=hues.get(dye);
    if(!c)hues.set(dye,c=new THREE.Color(dye));
    this.pigment[j]=c.r*light*128;
    this.pigment[j+1]=c.g*light*128;
    this.pigment[j+2]=c.b*light*128;
    return this.v++;
  }

  private tri(a:number,b:number,c:number) {
    this.indices[this.count++]=a;
    this.indices[this.count++]=b;
    this.indices[this.count++]=c;
  }

  // A profile coursed in alternating enamel and metal. Adjacent facets
  // intentionally have different exposures to make the bevels legible.
  turn(x:number,z:number,n:number,profile:readonly (readonly [number,number,number,number?])[]){
    for(let j=1;j<profile.length;j++){
      const [y,r]=profile[j-1],[h,R,c,k=1]=profile[j];
      for(let i=0;i<n;i++){
        const a=i*tau/n,b=(i+1)*tau/n;
        const t=k*(.73+.18*cos(2*a+.8)+.29*Math.max(0,cos(a*5+.53))**4);
        const u=this.put([x+r*sin(a),y,z+r*cos(a)],c,t*.76);
        const w=this.put([x+R*sin(b),h,z+R*cos(b)],c,t*1.09);
        if(r)this.tri(u,this.put([x+r*sin(b),y,z+r*cos(b)],c,t*.83),w);
        if(R)this.tri(u,w,this.put([x+R*sin(a),h,z+R*cos(a)],c,t));
      }
    }
  }

  thread(a:Point,b:Point,r:number,c=honey,n=3){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    const flat=Math.hypot(dx,dz),inv=1/Math.hypot(flat,dy);
    const tx=flat?dz/flat:1,tz=flat?-dx/flat:0;
    const start=this.v;
    for(let i=0;i<n;i++){
      const f=tau*i/n,u=r*cos(f),v=r*sin(f)*inv;
      const x=tx*u+tz*dy*v,y=flat*v,z=tz*u-tx*dy*v;
      const lum=.77+.32*cos(f+.4);
      this.put([a[0]+x,a[1]+y,a[2]+z],c,lum);
      this.put([b[0]+x,b[1]+y,b[2]+z],c,lum);
      const j=start+2*i,k=start+2*((i+1)%n);
      this.tri(j,k,k+1);
      this.tri(j,k+1,j+1);
    }
  }

  // Double-ended crystal pendant, warm crown over a coloured point.
  pendant([x,y,z]:Point,r:number,length:number,c:number,n=5) {
    const top=this.put([x,y,z],flame,1.64),tip=this.put([x,y-length,z],c,1.49);
    for(let i=0;i<n;i++){
      const f=tau*i/n;
      this.put([x+r*sin(f),y-length*.39,z+r*cos(f)],i%2?flame:c,i%2?.87:1.7);
      const j=top+2+i,k=top+2+(i+1)%n;
      this.tri(top,j,k);
      this.tri(tip,k,j);
    }
  }

  star([x,y,z]:Point,size:number,angle:number,c:number) {
    const a=cos(angle),b=sin(angle),r=size*.32;
    const front=this.put([x+b*r,y,z+a*r],flame,1.84);
    const back=this.put([x-b*r,y,z-a*r],honey,1.33);
    for(let i=0;i<8;i++){
      const f=i*PI/4,s=i%2?size*.29:size;
      this.put([x+a*sin(f)*s,y+cos(f)*s*1.29,z-b*sin(f)*s],i%2?c:flame,i%2?.65:1.28);
      const j=front+2+i,k=front+2+(i+1)%8;
      this.tri(front,j,k);
      this.tri(back,k,j);
    }
  }

  finish() {
    if(this.v*3>this.points.length||this.count>this.indices.length)throw Error('星穹灯饰超过预留顶点');
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(this.points.subarray(0,this.v*3),3));
    g.setAttribute('color',new THREE.BufferAttribute(new Uint8Array(this.pigment.buffer,0,this.v*3),3,true));
    g.setIndex(new THREE.BufferAttribute(this.indices.subarray(0,this.count),1));
    g.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,17,0),Math.sqrt(this.bound)+.01);
    return g;
  }
}

function *chandelier(compact:boolean) {
  const m=new Goldwork(8400),n=compact?16:24;
  // Central suspension, rose-gold cup, cut amethyst, and hanging heart.
  m.turn(0,0,n,[
    [12.19,0,aqua],[13.28,.43,aqua,1.72],[13.71,.54,iris,1.21],[14.04,.24,flame],
    [14.1,.51,bronze],[14.21,.62,honey],[14.36,.41,garnet],[14.42,.67,flame],
    [14.69,1.26,orchid],[14.8,1.32,honey],[14.89,1.35,flame],
    [15.07,.85,bronze],[15.28,.65,garnet],[16.1,.39,iris],[16.41,.61,honey],
  ]);
  yield;
  m.turn(0,0,n,[
    [16.41,.61,honey],[16.5,.71,flame],[16.64,.69,bronze],[17.28,.93,orchid],
    [18.44,.33,aqua,1.38],[18.62,.66,honey],[18.83,.72,flame],
    [19.39,.21,bronze],[19.59,.3,honey],[20.83,.124,indigo],[21.07,.34,honey],
    [21.6,1.04,garnet],[21.72,1.14,honey],[21.87,.91,flame],[22,0,bronze],
  ]);
  m.bulbs.push([[0,13.42,.49],aqua],[[0,17.26,.94],orchid]);
  yield;
  // The continuous circular galleries close the ring between copied arms.
  m.turn(0,0,n*2,[
    [15.93,3.47,bronze],[16,3.63,honey],[16.09,3.67,flame],[16.33,3.59,garnet],
    [16.43,3.74,honey],[16.54,3.67,bronze],[16.54,3.47,flame],[15.93,3.47,indigo],
  ]);
  yield;
  m.turn(0,0,n*2,[
    [18.56,1.91,honey],[18.65,2.05,flame],[18.84,2.07,orchid],
    [18.91,2.12,honey],[18.99,1.94,bronze],[18.56,1.91,indigo],
  ]);
  return m;
}

// One twelfth of the large chandelier, including one complete festoon so
// adjacent copies meet exactly without mirrored scales.
function arm(compact:boolean) {
  const m=new Goldwork(1750),n=compact?6:8,sector=tau/12;
  let prev:Point=[0,21.52,.67],root:Point=[0,16.51,.49];
  for(let j=1;j<=10;j++){
    const t=j*.1;
    const crown:Point=[0,21.52-2.72*t,.67+1.31*t];
    const curl:Point=[0,16.51-.46*t-.93*sin(t*PI),.49+3.13*t];
    m.thread(prev,crown,.037);
    m.thread(root,curl,.069,j%2?bronze:honey,4);
    prev=crown;root=curl;
    if(j%2===1)m.pendant(crown,.072,.18,flame);
  }
  prev=[0,18.82,2.03];
  for(let j=1;j<=8;j++){
    const t=j/8;
    const shoulder:Point=[0,18.82-2.38*t,2.03+1.52*t+.46*sin(PI*t)];
    m.thread(prev,shoulder,.045);
    prev=shoulder;
  }
  const z=4.03;
  m.thread([0,16.12,3.61],[0,16.36,z],.097,bronze,5);
  m.turn(0,z,n,[
    [16.11,0,honey],[16.32,.21,bronze],[16.39,.34,honey],[16.51,.26,garnet],
    [16.57,.29,flame],[16.76,.16,honey],[16.92,.198,flame,1.89],[17.23,0,honey,1.75],
  ]);
  m.bulbs.push([[0,16.95,z],honey]);
  m.star([0,16.21,3.71],.17,0,orchid);
  // Swept tulip lips around each candle. The two arms curve back towards
  // the central support, framing a smaller droplet between them.
  for(const side of [-1,1]){
    let p:Point=[0,16.22,3.91];
    for(let i=1;i<=6;i++){
      const t=i/6;
      const q:Point=[side*(.31*t+.177*sin(t*PI)),16.22+.777*t,3.91+.21*sin(t*PI)];
      m.thread(p,q,.023,honey,4);
      p=q;
    }
    m.pendant(p,.086,.228,orchid);
  }
  m.star(around(2.096,18.77,0),.127,0,garnet);
  m.thread([0,16,3.53],[0,15.73,3.53],.039);
  m.pendant([0,15.73,3.53],.207,1.33,aqua,7);
  let lower=around(3.54,16,0),upper=around(2.02,18.63,0);
  for(let j=1;j<=8;j++){
    const t=j/8,curve=4*t*(1-t);
    const low=around(3.54,16-.69*curve,t*sector);
    const high=around(2.02,18.63-.43*curve,t*sector);
    m.thread(lower,low,.021); m.thread(upper,high,.023);
    m.pendant(low,.064,.132,flame,4);
    if(j%2===1)m.pendant(low,.091,.474,orchid,5);
    if(j===4){
      m.pendant(low,.157,.88,iris,6);
      m.star(high,.224,-sector*.5,honey);
      m.bulbs.push([high,flame]);
    }
    lower=low;upper=high;
  }
  // Inner cascading strands step down to the lowest ring.
  prev=[0,15.98,3.51];
  for(let j=1;j<=6;j++){
    const t=j/6;
    const p:Point=[0,15.98-1.13*t-.64*sin(t*PI),3.51-2.18*t];
    m.thread(prev,p,.022);
    m.pendant(p,.088,.23,flame,4);
    if(j%2===1)m.pendant(p,.118,.76+.38*t,j===3?iris:aqua);
    prev=p;
  }
  return m;
}

const stoneFragment=/* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying vec2 room;
  varying vec3 eye;
  uniform sampler2D mineral;
  uniform float clock,celebration;

  float ink(float d,float w,float px){
    return (1.-smoothstep(max(0.,w-px),w+px,abs(d)))*min(1.,1.65*w/px);
  }
  float jewel(vec2 p){
    vec2 a=abs(p);
    return a.x+a.y+1.58*min(a.x,a.y);
  }
  vec2 petalAxis(vec2 p){
    vec2 h=abs(p);
    vec2 k=vec2(max(h.x,h.y),min(h.x,h.y));
    return k.y>.41421356*k.x?vec2(k.x+k.y,k.x-k.y)*.70710678:k;
  }
  float shine(float q) { return max(0.,1.-q*q); }

  // The two-leaf traceries sit under a circular crown. The pigments bleed
  // together gently through the dark mullions in their floor reflection.
  vec3 lancet(vec2 p) {
    float x=abs(p.x);
    float h=length(vec2(x+.43,max(0.,p.y-.41)))-1.43;
    float aperture=(1.-smoothstep(-.09,.12,h))*smoothstep(-1.14,-.75,p.y);
    float web=smoothstep(.024,.13,abs(x-.48))*smoothstep(.013,.12,x);
    vec3 glass=mix(vec3(.134,.023,.127),vec3(.013,.121,.204),step(.48,x));
    float rose=length(vec2(p.x,p.y-.52));
    glass=mix(glass*(.35+.65*web),vec3(.265,.083,.036),ink(rose-.39,.067,.061));
    glass+=vec3(.24,.067,.046)*shine(rose*3.25);
    return glass*aperture;
  }

  void main(){
    vec2 p=room;
    float x=abs(p.x),z=p.y;
    vec2 dance=vec2(p.x,z+25.);
    float r=length(dance);
    float px=max(.002,.41*length(fwidth(p)));
    float fine=1.-smoothstep(.042,.25,px);
    vec4 stone=texture2D(mineral,vec2(.11*p.x+.021*z,.097*z-.033*p.x));
    vec4 silk=texture2D(mineral,vec2(.31*p.x-.23*z,.36*z+.24*p.x));
    float grain=.74+.32*stone.r+.12*silk.r+.056*silk.a;
    float veins=stone.g+.36*silk.g;
    vec2 q=vec2(p.x+z,p.x-z)*.70710678;
    vec2 cell=fract(q/1.31)-.5,id=floor(q/1.31);
    float checker=mod(id.x+id.y,2.);
    float gap=(.5-max(abs(cell.x),abs(cell.y)))*1.31;
    vec3 colour=mix(vec3(.031,.033,.096),vec3(.098,.077,.168),checker);
    colour+=vec3(.027,.037,.061)*veins;
    colour*=grain-.14*stone.b;
    colour*=1.+(.27*ink(gap-.036,.012,px)-.67*ink(gap,.014,px))*fine;
    // Aisles of dark onyx and alternating citrine lozenges spanning the 58.8m hall.
    float strip=min(abs(x-12.1),abs(x-26.6));
    float borders=max(ink(strip-.27,.032,px),ink(strip-.147,.016,px));
    float stud=abs(strip)+abs(fract(.64*z)-.5)*.86;
    colour=mix(colour,vec3(.102,.022,.069)*grain,ink(strip,.255,px));
    float foil=max(borders,ink(stud,.116,px));
    foil=max(foil,ink(length(.5-abs(cell))-.088,.016,px)*fine*.56);

    // 12 expanded colonnade pillars at x = ±15.4, z = -35..+31.67 (spacing 13.3333m).
    float post=clamp(floor((z+41.6667)/13.3333),0.,5.)*13.3333-35.;
    vec2 pier=vec2(x-15.4,z-post);
    float postD=length(pier);
    float arch=1.-smoothstep(.95,2.05,postD);
    foil=max(foil,ink(postD-2.02,.028,px));
    float aisle=1.-smoothstep(3.4,4.8,abs(x-21.5));
    vec3 spill=vec3(0.);
    if(aisle>0.){
      float station=clamp(8.1818*floor((z+45.)/8.1818)-40.9091,-41.,41.);
      spill=lancet(vec2((z-station+(x-21.5)*.38)*.38,(21.8-x)*.32))*aisle;
    }

    // Ray to the virtual walls in polished marble.
    float gloss=1.-abs(eye.y)*inversesqrt(.001+dot(eye,eye));
    float ripple=.31*(stone.r-.5)+.063*(silk.a-.5);
    vec3 reflected=vec3(0.);
    float run=(29.0+sign(eye.x)*p.x)/max(.01,abs(eye.x));
    float farWall=(44.6+z)/max(.01,eye.z);
    if(run<farWall){
      float h=eye.y*run;
      if(h<20.8){
        float along=z-eye.z*run+ripple;
        float panel=clamp(8.1818*floor((along+45.)/8.1818)-40.9091,-41.,41.);
        reflected=lancet(vec2((along-panel)*.38,(h-10.9)*.15+ripple));
      }
    }else{
      vec2 glass=vec2(p.x-eye.x*farWall,eye.y*farWall-18.31)+ripple;
      float rad=length(glass);
      if(rad<8.8){
        vec2 axis=petalAxis(glass);
        reflected=mix(vec3(.047,.066,.188),vec3(.244,.045,.083),
          shine(length((axis-vec2(5.1,0.))*vec2(.36,.68))));
        reflected+=vec3(.25,.116,.043)*max(ink(rad-8.1,.13,.22),ink(axis.y,.10,.18));
        reflected*=1.-smoothstep(8.0,8.8,rad);
      }
    }
    // Reflected crystal chandeliers (above the Central Throne at z=+1.5 and North Dance at z=-25).
    vec2 lamp=p-eye.xz*((18.0+ripple)/max(.6,eye.y));
    vec2 lThrone=lamp-vec2(0.,1.5),lDance=lamp-vec2(0.,-25.);
    vec2 lMain=dot(lThrone,lThrone)<dot(lDance,lDance)?lThrone:lDance;
    float radius=length(lMain);
    if(radius<5.){
      vec2 c=vec2(max(abs(lMain.x),abs(lMain.y)),min(abs(lMain.x),abs(lMain.y)));
      if(c.y>.267949*c.x)c=vec2(.8660254*c.x+.5*c.y,.5*c.x-.8660254*c.y);
      float candles=shine(length(c-vec2(4.03,0.))*2.);
      reflected+=vec3(.676,.31,.086)*(candles+.36*ink(radius-3.58,.156,.218));
      reflected+=vec3(.096,.124,.27)*shine(radius*.75);
    }else{
      float station=clamp(floor((lamp.y+42.5)/13.5),0.,5.)*13.5-36.;
      reflected+=vec3(.443,.195,.053)*shine(length(vec2(abs(lamp.x)-10.4,lamp.y-station))*.76);
    }
    // Recessed ceremonial fan medallions at the south grand approach, central throne halo, and entrance.
    vec2 panel=vec2(p.x,z-(z>16.?24.:z>-12.?-1.:-40.));
    float centre=length(panel);
    if(centre<4.6){
      vec2 k=petalAxis(panel);
      float petal=length((k-vec2(2.3,0.))*vec2(.35,1.02))-.58;
      colour=mix(colour,vec3(.223,.042,.101)*grain,1.-smoothstep(-px,px,petal));
      foil=max(foil,max(ink(petal,.032,px),ink(centre-4.15,.052,px)));
      foil=max(foil,max(ink(centre-3.95,.018,px),ink(k.x+1.5*k.y-1.45,.04,px)));
    }
    vec3 glow=vec3(0.);
    if(r<7.8){
      // Sixteen interlocked enamel leaves centred on the North Starlight Dance Floor (z = -25).
      vec2 a=petalAxis(dance);
      vec2 b=petalAxis(vec2(.92387953*dance.x+.38268343*dance.y,.92387953*dance.y-.38268343*dance.x));
      vec2 leaf=a.y<=b.y?a:b;
      float mainPetal=length(vec2((a.x-3.55)*.453,a.y+.46))-1.36;
      float sidePetal=length(vec2((b.x-3.74)*.414,b.y+.21))-.953;
      float rose=1.-smoothstep(-px,px,mainPetal);
      float lilac=1.-smoothstep(-px,px,sidePetal);
      float crown=a.x+1.59*a.y-2.24;
      float gem=jewel((leaf-vec2(6.952,0.))*vec2(.84,1.));
      vec3 base=mix(vec3(.053,.054,.145),vec3(.011,.023,.071),smoothstep(5.9,7.42,r));
      base=mix(base,mix(vec3(.146,.06,.212),vec3(.037,.147,.228),r*.147),lilac);
      base=mix(base,mix(vec3(.519,.152,.174),vec3(.237,.028,.096),r*.147),rose);
      base=mix(base,vec3(.181,.103,.198),1.-smoothstep(-px,px,crown));
      base=mix(base,vec3(.516,.187,.141),1.-smoothstep(-px,px,gem-.293));
      float fillet=max(ink(r-7.63,.07,px),ink(r-7.46,.019,px));
      fillet=max(fillet,max(ink(r-6.59,.045,px),ink(r-6.47,.016,px)));
      fillet=max(fillet,max(ink(mainPetal,.035,px),ink(sidePetal,.024,px)));
      fillet=max(fillet,max(ink(mainPetal+.14,.012,px),ink(sidePetal+.103,.011,px))*fine);
      fillet=max(fillet,ink(crown,.04,px));
      fillet=max(fillet,max(ink(gem-.292,.03,px),ink(jewel(dance)-.85,.051,px)));
      float branch=ink(leaf.y,.016,px)*smoothstep(2.45,3.,r)*(1.-smoothstep(4.98,5.35,r));
      float planet=ink(jewel(leaf-vec2(5.11,0.)),.241,px);
      float orbit=ink(gem,.128,px);
      float linework=max(orbit,max(branch,planet));
      fillet=max(fillet,linework);
      float bevel=1.-smoothstep(7.72,7.8,r);
      colour=mix(colour,base*(grain-.17*stone.b)+vec3(.048,.042,.065)*veins,bevel);
      foil=mix(foil,fillet,bevel);
      float pulse=.6+.4*cos(1.94*r-2.27*clock);
      glow=celebration*(vec3(.43,.093,.041)*rose+vec3(.079,.197,.44)*lilac)*(.28+.68*pulse);
      glow+=celebration*vec3(.9,.62,.22)*max(linework,.39*fillet)*(.66+.34*pulse);
    }
    float glint=.5+.5*cos(z*.91+1.13*x+2.33*stone.r+1.16*gloss);
    vec3 gold=mix(vec3(.318,.095,.043),vec3(.99,.519,.159),.1+.78*glint+.12*silk.r);
    colour=mix(colour,gold,foil);
    colour+=spill*(grain+.33);
    colour+=vec3(.31,.125,.042)*shine((postD-1.58)*.32);
    colour+=vec3(.075,.046,.029)*shine((r-3.6)*.25);
    colour*=1.-.74*arch;
    colour*=.41+.59*smoothstep(0.,3.8,min(29.4-x,min(z+45.,45.-z)));
    colour+=reflected*(.185+.73*gloss)*(.67+.39*stone.r);
    colour+=glow;
    gl_FragColor=vec4(colour,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const sideStations=[-36,-25,-13,4,18,32];
const colZ=[-35,-21.6667,-8.3333,5,18.3333,31.6667];
const offset=10.4;

function neighbour(compact:boolean) {
  const m=new Goldwork(2120),n=compact?10:14;
  m.turn(0,0,n,[
    [13.72,0,iris],[14.48,.219,aqua,1.63],[14.72,.17,flame],
    [14.87,.33,bronze],[15.25,.75,orchid],[15.36,.86,honey],
    [15.5,.934,flame],[15.56,.82,garnet],[15.84,.43,iris],
    [16.28,.28,flame,1.85],[16.71,.47,honey],[16.97,.37,bronze],
    [17.24,.12,indigo],[18.15,.072,honey],[18.43,.24,garnet],
    [18.65,.28,flame],[18.83,.18,bronze],[18.97,0,honey],
  ]);
  for(let i=0;i<6;i++){
    const a=i*tau/6;
    const rim=around(.88,15.45,a),elbow=around(.77,16.56,a);
    m.thread(around(.19,18.5,a),elbow,.024);
    m.thread(elbow,rim,.032);
    m.thread(rim,around(1.08,15.76,a),.032);
    const wick=around(1.08,16.17,a);
    m.pendant(wick,.128,.45,flame);
    m.pendant(rim,.129,.86,i%2?iris:aqua);
    m.bulbs.push([around(1.08,15.97,a),i%2?honey:orchid]);
  }
  return m;
}

// Catenaries are modelled as shallow parabolic spans between real anchors.
// Only the star nodes receive an additive corona. No large transparent sheets.
function span(m:Goldwork,a:Point,b:Point,drop:number,count:number,chain=false){
  const yaw=Math.atan2(b[2]-a[2],b[0]-a[0]);
  let previous=a;
  for(let j=1;j<=count;j++){
    const u=j/count;
    const p:Point=[a[0]+(b[0]-a[0])*u,
      a[1]+(b[1]-a[1])*u-4*drop*u*(1-u),a[2]+(b[2]-a[2])*u];
    m.thread(previous,p,chain?.034:.021,chain?bronze:honey);
    previous=p;
    if(j===count)continue;
    if(j%3===0){
      const y=p[1]-(j%2?.58:1.04);
      const star:Point=[p[0],y,p[2]];
      m.thread(p,star,.016);
      m.star(star,j%2?.221:.32,yaw,j%2?iris:orchid);
      m.bulbs.push([star,j%2?flame:honey]);
    }else if(j%2===1)m.pendant(p,.069,.194,flame,4);
  }
}

function *constellations(compact:boolean) {
  const m=new Goldwork(28000),reach=compact?8:11;
  const colY=22.36,crownY=23.52,lanternY=20.42;
  for(const side of [-1,1]){
    // Anchor both grand crystal chandeliers (z = +1.5 above throne, z = -25 above dance floor) to colonnade ribs.
    for(const cz of [1.5,-25]){
      for(const dz of [-10,0,10]){
        span(m,[side*.86,crownY,cz+dz*.06],[side*15.4,colY,cz+dz],1.08,reach,true);
      }
      yield;
    }
    // Side aisle crystal lantern suspensions along all 6 stations.
    for(let idx=0;idx<sideStations.length;idx++){
      const z=sideStations[idx],top:Point=[side*offset,lanternY,z];
      span(m,[side*15.4,colY,colZ[idx]],top,.45,6,true);
      yield;
    }
    // Airy arcade festoons linking all 6 colonnade pillars (x = ±15.4) down the full 90m hall.
    for(let j=0;j<colZ.length-1;j++){
      span(m,[side*15.4,colY,colZ[j]],[side*15.4,colY,colZ[j+1]],3.15,reach);
      yield;
    }
  }
  // Grand cross-nave star garlands spanning high above the 41m carpet & dance floor.
  for(const z of sideStations){
    span(m,[-offset,lanternY,z],[offset,lanternY,z],2.75,compact?10:15);
    yield;
  }
  return m;
}

type Placement={x:number;y?:number;z:number;angle:number};
const staged=Symbol('mosaic');

function glints(lights:Emitter[]) {
  const g=new THREE.BufferGeometry(),n=32;
  const points=new Float32Array(lights.length*3),colours=new Float32Array(points.length);
  lights.forEach(([p,dye],i)=>{
    points.set(p,i*3);
    new THREE.Color(dye).toArray(colours,i*3);
  });
  g.setAttribute('position',new THREE.BufferAttribute(points,3));
  g.setAttribute('color',new THREE.BufferAttribute(colours,3));
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,19,0),54);
  const bytes=new Uint8ClampedArray(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const dx=(x+.5)/n*2-1,dy=(y+.5)/n*2-1;
    const f=Math.max(0,1-Math.sqrt(dx*dx+dy*dy)),i=(x+y*n)*4;
    const spike=Math.max(0,1-15*Math.min(Math.abs(dx),Math.abs(dy)));
    bytes[i]=bytes[i+1]=bytes[i+2]=255;
    bytes[i+3]=255*f*(f*f+spike*.47);
  }
  const map=new THREE.DataTexture(new Uint8Array(bytes.buffer),n,n);
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return new THREE.Points(g,new THREE.PointsMaterial({
    map,size:2.72,vertexColors:true,transparent:true,opacity:.64,
    blending:THREE.AdditiveBlending,depthWrite:false,
  }));
}

export class PinkMosaic {
  readonly group=new THREE.Group();
  private readonly clock={value:0};
  private readonly celebration={value:0};
  private readonly gold=new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,color:new THREE.Color(2,2,2),
  });
  private closed=false;

  constructor(compact:boolean,stage?:typeof staged){
    this.group.name='pink-mosaic';
    if(stage!==staged){
      const building=this.build(compact);
      try {while(!building.next().done){/* Synchronous entry for preloaded rooms. */}}
      catch(error){this.dispose();throw error;}
    }
  }

  static *assemble(compact:boolean):Generator<void,PinkMosaic> {
    const room=new PinkMosaic(compact,staged);
    let done=false;
    try{
      yield* room.build(compact);
      done=true;
      return room;
    }finally{
      if(!done)room.dispose();
    }
  }

  private mount(name:string,piece:Goldwork,lights:Emitter[],placements?:Placement[]) {
    const geometry=piece.finish();
    if(!placements){
      const object=new THREE.Mesh(geometry,this.gold);
      object.name=name;
      this.group.add(object);
      lights.push(...piece.bulbs);
      return;
    }
    const copies=new THREE.InstancedMesh(geometry,this.gold,placements.length);
    const transform=new THREE.Matrix4(),p=new THREE.Vector3();
    copies.name=name;
    placements.forEach(({x,y=0,z,angle},i)=>{
      transform.makeRotationY(angle).setPosition(x,y,z);
      copies.setMatrixAt(i,transform);
      for(const [point,c] of piece.bulbs){
        p.fromArray(point).applyMatrix4(transform);
        lights.push([[p.x,p.y,p.z],c]);
      }
    });
    copies.computeBoundingSphere();
    this.group.add(copies);
  }

  private *build(compact:boolean) {
    const grain=yield* mineral();
    const paving=new THREE.PlaneGeometry(58.8,90).rotateX(-PI/2).translate(0,.009,0);
    paving.computeBoundingSphere();
    const material=new THREE.ShaderMaterial({
      fog:true,vertexShader:stoneVertex,fragmentShader:stoneFragment,
      uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        mineral:{value:grain},clock:this.clock,celebration:this.celebration},
    });
    const floor=new THREE.Mesh(paving,material);
    floor.name='pink-rose-window-inlay';
    // Let opaque furniture and the dancing couple reject hidden floor pixels.
    floor.renderOrder=1;
    this.group.add(floor);
    yield;
    const lights:Emitter[]=[];
    const heart=yield* chandelier(compact);
    const crowns=[{x:0,y:1.8,z:1.5,angle:0},{x:0,y:1.8,z:-25,angle:0}];
    this.mount('pink-crystal-heart',heart,lights,crowns);
    yield;
    this.mount('pink-crown-arms',arm(compact),lights,
      crowns.flatMap(({x,y,z})=>Array.from({length:12},(_,i)=>({x,y,z,angle:tau*i/12}))));
    yield;
    this.mount('pink-aisle-lanterns',neighbour(compact),lights,
      sideStations.flatMap(z=>[-offset,offset].map(x=>({x,y:1.6,z,angle:0}))));
    yield;
    const ceiling=yield* constellations(compact);
    this.mount('pink-constellations',ceiling,lights);
    yield;
    const glow=glints(lights);
    glow.name='pink-crystal-stars';
    this.group.add(glow);
  }

  update(dt:number,reduced:boolean,active:boolean) {
    if(this.closed)return;
    const duration=Number.isFinite(dt)?Math.min(.1,Math.max(0,dt)):0;
    const target=active?1:0;
    if(reduced){
      this.celebration.value=target;
      return;
    }
    if(active||this.celebration.value>0)this.clock.value+=duration;
    const step=duration*1.9;
    this.celebration.value+=THREE.MathUtils.clamp(target-this.celebration.value,-step,step);
  }

  dispose(){
    if(this.closed)return;
    this.closed=true;
    for(const o of this.group.children){
      if(o instanceof THREE.Mesh||o instanceof THREE.Points){
        if(o instanceof THREE.InstancedMesh)o.dispose();
        o.geometry.dispose();
        if(o.material instanceof THREE.ShaderMaterial){
          o.material.uniforms.mineral.value.dispose();
          o.material.dispose();
        }
        if(o.material instanceof THREE.PointsMaterial){
          o.material.map?.dispose();
          o.material.dispose();
        }
      }
    }
    this.gold.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}

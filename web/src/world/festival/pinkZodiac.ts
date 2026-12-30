import * as THREE from 'three';

type Point=[number,number,number];
type Curve=(u:number)=>Point;
const {sin,cos,PI}=Math;
const tau=PI*2;
const frost=0xaff6ff,blue=0x419afc,violet=0xb27aff,ivory=0xfff6d8;
const gold=0xffaf34,pink=0xff598d,apricot=0xffde85,peach=0xff9369;
const west=0,east=1,hearts=2,galaxy=3,moonSeed=4,starSeed=5;

// Signals share one deformation so a pinion, its tip star and the two
// ends of the Milky Way stay joined during the waltz.
const vertexShader=/* glsl */`
  attribute vec4 signal,pigment;
  uniform vec4 wishes;
  uniform vec2 moment;
  varying vec4 colour;
  varying vec2 local;
  varying vec3 detail;
  void main(){
    float channel=signal.x, u=signal.y, kind=signal.z;
    float t=moment.x, dance=moment.y;
    bool seed=channel>3.5;
    float level=channel<.5?wishes.x:channel<1.5?wishes.y:channel<2.5?wishes.z:wishes.w;
    float owned=channel<4.5?wishes.x:wishes.y;
    if(seed)level=1.;
    if(level<=0.){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    vec3 p=position;
    float phase=.91*t+.52*p.x;
    if(seed){
      if(p.y>4.6)p.y+=.072*sin(1.62*t+channel);
    }else{
      float wing=smoothstep(1.51,5.87,abs(p.x))*smoothstep(13.61,17.95,p.y);
      float beat=sin(phase+.36*p.y);
      p.y+=.084*sin(t*.98)+(.17+.11*dance)*beat*wing;
      p.z+=.13*sin(.95*t+.38*p.x)+(.21+.11*dance)*wing*cos(phase);
      if(channel>1.5&&channel<2.5){
        vec2 pivot=vec2(0.,14.86);
        p.xy=pivot+(p.xy-pivot)*(1.+(.034+.034*dance)*sin(t*2.33));
      }
    }
    vec4 eye=modelViewMatrix*vec4(p,1.);
    if(signal.w>0.)eye.xy+=uv*signal.w;
    gl_Position=projectionMatrix*eye;
    // The last wish is written from both wing tips towards the middle.
    float travel=(channel>2.5 && !seed)?1.-clamp(abs(p.x)/5.9,0.,1.):u;
    float trail=fract(travel-t*.155);
    float glint=smoothstep(.77,.99,trail)*(1.-smoothstep(.98,1.,trail));
    float pulse=.90+.10*sin(t*1.57+u*37.);
    colour=pigment;
    colour.rgb*=pulse*(1.+.23*dance+.73*glint);
    colour.a*=smoothstep(0.,.19,level-.75*travel);
    local=uv;
    detail=vec3(kind,channel,owned);
  }
`;

const fragmentShader=/* glsl */`
  varying vec4 colour;
  varying vec2 local;
  varying vec3 detail;
  void main(){
    float kind=detail.x;
    vec3 ink=colour.rgb;
    float opacity=colour.a;
    if(kind<-.5){
      float v=abs(local.y);
      ink*=.56+.78*smoothstep(.39,.94,v);
      opacity*=.73+.27*v;
    }else if(kind<.5){
      // A translucent vane has a luminous quill and a raised, stitched hem.
      float v=abs(local.y);
      float quill=1.-smoothstep(.015,.094,v);
      float edge=smoothstep(.78,.98,v);
      float detailScale=1.-smoothstep(.016,.049,fwidth(local.x));
      float barbs=.5+.5*detailScale*sin(84.*local.x-3.6*v);
      ink=ink*(.7+.29*barbs+.49*edge)+vec3(.62,.44,.25)*quill;
      opacity*=.69+.28*edge+.26*quill;
    }else if(kind<1.5){
      float v=abs(local.y);
      float core=1.-smoothstep(.12,.44,v);
      ink*=.74+1.37*core;
      opacity*=(1.-v)*(.61+.48*core);
    }else{
      vec2 p=abs(local);
      float r=length(p);
      float halo=max(0.,1.-r);
      float rays=1.-smoothstep(.012,.103,min(p.x,p.y)+.055*r);
      float point=1.-smoothstep(.035,.18,p.x+p.y);
      if(kind<2.5){
        ink=ink*2.54+vec3(.85,.69,.68)*point;
        opacity*=min(1.,halo*(.38*halo*halo+rays)+point);
      }else{
        // The gallery markers face the viewer even at the top of the stairs.
        float ring=1.-smoothstep(.012,.045,abs(r-.611));
        float disc=1.-smoothstep(.362,.402,r);
        float crescent=disc*smoothstep(.32,.367,length(local-vec2(.157,.099)));
        float compass=1.-smoothstep(.35,.401,p.x+p.y+4.28*p.x*p.y);
        float emblem=detail.y<4.5?crescent:compass;
        float jewel=smoothstep(.47,.6,r)*rays*halo;
        ink=mix(ink,vec3(1.82,1.05,.28),.74*ring+.32*detail.z);
        ink*=1.3+.87*emblem;
        opacity*=min(1.,emblem+.87*ring+2.4*jewel+.48*halo*halo);
      }
    }
    gl_FragColor=vec4(ink,opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Each strip has a cambered centre row, so overlapping primary feathers
// separate in the gallery views. All batches use their own local depth.
class Strokes {
  private readonly positions:Float32Array;
  private readonly signals:Float32Array;
  private readonly colours:Uint8ClampedArray;
  private readonly coords:Float32Array;
  private readonly indices:Uint16Array;
  private readonly tint=new THREE.Color();
  private count=0;
  private cursor=0;
  private bound=0;

  constructor(capacity:number,private readonly z=-31.5,private readonly y=17.5) {
    this.positions=new Float32Array(capacity*3);
    this.signals=new Float32Array(capacity*4);
    this.colours=new Uint8ClampedArray(capacity*4);
    this.coords=new Float32Array(capacity*2);
    this.indices=new Uint16Array(capacity*4);
  }

  private put(p:Point,channel:number,u:number,kind:number,radius:number,s:number,t:number,alpha:number) {
    const i=this.count++,j=4*i;
    this.positions[3*i]=p[0];
    this.positions[3*i+1]=p[1];
    this.positions[3*i+2]=p[2]+this.z;
    this.bound=Math.max(this.bound,p[0]*p[0]+(p[1]-this.y)**2+p[2]*p[2]);
    this.signals[j]=channel;
    this.signals[j+1]=u;
    this.signals[j+2]=kind;
    this.signals[j+3]=radius;
    this.colours[j]=255*this.tint.r;
    this.colours[j+1]=255*this.tint.g;
    this.colours[j+2]=255*this.tint.b;
    this.colours[j+3]=255*alpha;
    this.coords[2*i]=s;
    this.coords[2*i+1]=t;
  }
  private quad(a:number,b:number,c:number,d:number) {
    const i=this.cursor;
    this.indices[i]=a;this.indices[i+1]=b;this.indices[i+2]=c;
    this.indices[i+3]=a;this.indices[i+4]=c;this.indices[i+5]=d;
    this.cursor+=6;
  }

  gem(channel:number,p:Point,r:number,c:number,u:number,alpha=1,marker=false) {
    this.tint.setHex(c);
    const j=this.count;
    const kind=marker?3:2;
    this.put(p,channel,u,kind,r,-1,-1,alpha);
    this.put(p,channel,u,kind,r,1,-1,alpha);
    this.put(p,channel,u,kind,r,1,1,alpha);
    this.put(p,channel,u,kind,r,-1,1,alpha);
    this.quad(j,j+1,j+2,j+3);
  }

  strip(channel:number,line:Curve,n:number,c:number,width:number|((t:number)=>number),alpha:number,
    style:'thread'|'vane'|'silk'='thread') {
    this.tint.setHex(c);
    const kind=style==='thread'?1:style==='vane'?0:-1;
    let a=line(0),b=a;
    for(let j=0;j<=n;j++){
      const u=j/n,next=j===n?b:line((j+1)/n);
      const dx=next[0]-a[0],dy=next[1]-a[1];
      const w=typeof width==='number'?width:width(u),k=w/Math.max(.00001,Math.hypot(dx,dy));
      const first=this.count;
      const [x,y,z]=b;
      this.put([x-dy*k,y+dx*k,z],channel,u,kind,0,u,-1,alpha);
      this.put([x,y,z+(kind===1?0:.28*w)],channel,u,kind,0,u,0,alpha);
      this.put([x+dy*k,y-dx*k,z],channel,u,kind,0,u,1,alpha);
      if(j){
        this.quad(first-3,first-2,first+1,first);
        this.quad(first-2,first-1,first+2,first+1);
      }
      a=b;b=next;
    }
  }

  finish(name:string,material:THREE.ShaderMaterial) {
    if(3*this.count>this.positions.length||this.cursor>this.indices.length)throw Error('星座顶点超出预留空间');
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(this.positions.subarray(0,3*this.count),3));
    geometry.setAttribute('signal',new THREE.BufferAttribute(this.signals.subarray(0,4*this.count),4));
    geometry.setAttribute('pigment',new THREE.BufferAttribute(this.colours.subarray(0,4*this.count),4,true));
    geometry.setAttribute('uv',new THREE.BufferAttribute(this.coords.subarray(0,2*this.count),2));
    geometry.setIndex(new THREE.BufferAttribute(this.indices.subarray(0,this.cursor),1));
    const centre=new THREE.Vector3(0,this.y,this.z);
    geometry.boundingSphere=new THREE.Sphere(centre,Math.sqrt(this.bound)+1.4);
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;
    return mesh;
  }
}

function cubic(side:number,a:Point,b:Point,c:Point,d:Point):Curve {
  return t=>{
    const r=1-t,j=r*r*r,k=3*r*r*t,l=3*r*t*t,m=t*t*t;
    return [
      side*(a[0]*j+b[0]*k+c[0]*l+d[0]*m),
      a[1]*j+b[1]*k+c[1]*l+d[1]*m,
      a[2]*j+b[2]*k+c[2]*l+d[2]*m,
    ];
  };
}

const wingTip:Point=[5.9,18.29,-.24];

function swan(body:Strokes,light:Strokes,channel:number,compact:boolean) {
  const moon=channel===west,s=moon?-1:1;
  const plume=moon?frost:apricot,base=moon?blue:pink,accent=moon?violet:peach;
  const curve=(a:Point,b:Point,c:Point,d:Point)=>cubic(s,a,b,c,d);
  const n=compact?9:14;
  const star=(x:number,y:number,z:number,r:number,c:number,u:number)=>
    light.gem(channel,[s*x,y,z],r,c,u);

  // Far pinions, behind the shoulder. Each feather has a curved cross
  // section and an illuminated shaft, not a single silhouette.
  function feather(path:Curve,w:number,c:number,phase:number) {
    body.strip(channel,path,n,c,t=>w*sin(PI*t)**.73*(.86+.35*t),.8,'vane');
    light.strip(channel,path,n,plume,t=>.033*(1.21-.76*t),.69);
    light.gem(channel,path(1),.135,c,phase);
  }
  for(let i=0;i<4;i++){
    feather(curve([1.65,13.55,-.36],[2.2,14.9,-.49],[3.5+.21*i,15.85,-.61],
      [3.67+.5*i,17.57-.34*i,-.62]),.31,i%2?accent:base,i*.22);
  }

  const breast=curve([.885,13.48,.04],[1.83,12.91,.14],[3.5,13.25,.06],[5.23,14.22,-.04]);
  body.strip(channel,breast,2*n,base,t=>.723*Math.sqrt(sin(PI*t))*(1.26-.77*t),.91,'silk');
  const keel=curve([.91,13.51,.06],[1.29,12.08,.08],[3.38,12.38,.1],[5.24,14.21,-.04]);
  light.strip(channel,keel,2*n,plume,.082,.94);
  for(let i=0;i<8;i++)light.gem(channel,keel(i/8),.123+.05*(i%3),plume,i/8);

  const tips:Point[]=[wingTip,[5.97,17.59,-.1],[5.9,16.93,.07],[5.8,16.21,.14],
    [5.56,15.57,.22],[5.21,14.97,.31],[4.91,14.37,.38]];
  for(const [i,tip] of tips.entries()){
    feather(curve([1.68,13.56,.12],[2.89,15.89-.294*i,.19],[4.43+.09*i,15.82-.183*i,.05*i],tip),
      .29-.011*i,[plume,accent,base][i%3],.062+.127*i);
  }
  for(let i=0;i<5;i++){
    feather(curve([1.38,13.41,.38],[1.91,14.92-.38*i,.475],[3.25,14.51-.222*i,.59],
      [3.64+.115*i,15.68-.492*i,.471]),.213,i%2?base:plume,.33+.147*i);
  }
  const leading=curve([1.685,13.57,.22],[2.88,16.09,.27],[4.77,16.47,.04],wingTip);
  light.strip(channel,leading,2*n,plume,.091,.98);
  for(let i=0;i<=7;i++)light.gem(channel,leading(i/7),i===7 ? .473 : .175,ivory,i/7);

  // The two S-curves leave a small heart of negative space between the bills.
  const neck=curve([.825,16.593,.24],[1.79,16.76,.17],[1.895,15.763,.16],[.988,14.94,.264]);
  const throat=curve([.988,14.94,.264],[.28,14.307,.345],[1.11,13.125,.43],[2.26,13.434,.38]);
  body.strip(channel,neck,2*n,plume,t=>.172+.044*t,.95,'silk');
  body.strip(channel,throat,2*n,plume,t=>.216+.241*t*t,.95,'silk');
  for(const path of [neck,throat]){
    light.strip(channel,path,n,ivory,.048,.91);
    for(let i=0;i<5;i++)light.gem(channel,path(i/5),i%2 ? .135 : .185,plume,i/5);
  }
  const face:Curve=t=>[s*(.283+.78*t),16.407+.153*t,.304];
  body.strip(channel,face,2*n,plume,t=>.286*Math.sqrt(sin(t*PI)),1,'silk');
  body.strip(channel,t=>[s*(.034+.407*t),16.105+.251*t,.327],6,gold,t=>.013+.117*t,1,'silk');
  body.strip(channel,t=>[s*(.481+.134*t),16.485,.39],7,0x241538,t=>.066*Math.sqrt(sin(PI*t)),1,'silk');
  star(.52,16.508,.414,.057,ivory,.143);
  for(let i=0;i<3;i++){
    const crown=curve([.51,16.689,.215],[.57+.14*i,16.82,.209],[.6+.17*i,16.928,.17],
      [.55+.27*i,17.034+.131*(i%2),.153]);
    light.strip(channel,crown,5,gold,.04,.89);
    light.gem(channel,crown(1),i===1 ? .216 : .127,apricot,.065*i);
  }

  // Falling starlight and the two wakes below the body.
  for(let i=0;i<2;i++){
    const wake=curve([.25,12.617-.19*i,.29],[1.58,12.12-.312*i,.668],
      [3.95,12.073+.15*i,.264],[5.52-.51*i,13.223-.32*i,-.137]);
    light.strip(channel,wake,2*n,i?accent:plume,t=>.079*Math.sqrt(sin(t*PI)),.91);
    for(let j=1;j<=5;j++)light.gem(channel,wake(j/6),.114+.08*(j%2),plume,(j+i)/7);
  }
}

function vows(body:Strokes,light:Strokes,compact:boolean) {
  const n=compact?44:68;
  for(const s of [-1,1]){
    const heart:Curve=u=>{
      const t=tau*u;
      const x=.485*sin(t)**3,y=.043*(13*cos(t)-5*cos(2*t)-2*cos(3*t)-cos(4*t));
      return [x+s*(.211+.171*y),14.91+y-.161*s*x,.382+.206*s*cos(3*t)];
    };
    body.strip(hearts,heart,n,s<0?pink:gold,.053,.99,'silk');
    light.strip(hearts,heart,n,s<0?peach:ivory,.086,.92);
    for(let i=0;i<13;i++)light.gem(hearts,heart(i/13),i%3 ? .101 : .177,ivory,i/13);
    const strand=cubic(s,[.071,14.174,.36],[1.145,13.51,.4],[.058,12.661,.625],[1.77,11.949,.133]);
    light.strip(hearts,strand,21,s<0?pink:gold,t=>.042+.027*sin(PI*t),.95);
    light.gem(hearts,strand(1),.26,apricot,.849);
  }
  light.gem(hearts,[0,14.804,.296],.31,ivory,.62);

  // All three wishes connect the topmost feather on each side. The dust
  // scatters only between the tips so the fastenings never appear to drift.
  const river=(u:number,offset:number):Point=>{
    const lift=sin(PI*u);
    return [wingTip[0]*(2*u-1),wingTip[1]+lift*(1.794+offset+2.8*(1-lift)),
      wingTip[2]+lift*(1.16-.35*lift+.21*sin(u*tau+offset))];
  };
  for(let i=-2;i<=2;i++){
    const lane:Curve=t=>river(t,.205*i*cos(t*tau*1.44+i*.73));
    const c=[pink,violet,ivory,frost,apricot][i+2];
    light.strip(galaxy,lane,n,c,i===0 ? .078 : .053,i===0 ? .978 : .71);
    if(i%2===0)body.strip(galaxy,lane,n,c,t=>.236*sin(PI*t),.24,'vane');
  }
  let state=528119;
  const rnd=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296;
  const hues=[blue,violet,pink,gold,frost,ivory];
  const count=compact?168:278;
  for(let i=0;i<count;i++){
    const u=rnd(),p=river(u,(rnd()-rnd())*.682);
    p[2]+=.47*(rnd()-.5)*sin(PI*u);
    light.gem(galaxy,p,.067+.225*rnd()**3,hues[i%6],u,.72+.28*rnd());
  }
  const centre=river(.5,0);
  light.gem(galaxy,centre,.595,ivory,.5);

  // Hang the final jewel in front of the river, above the sightline through
  // the central drop of the ballroom's z=-11 festoon.
  const pendant:Curve=t=>{
    const a=tau*t;
    return [.905*sin(a)**3,19.164+.0465*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a)),.631+.114*cos(a)];
  };
  light.strip(galaxy,pendant,n,pink,.082,.93);
  for(let i=0;i<16;i++)light.gem(galaxy,pendant(i/16),i%4 ? .108 : .244,apricot,i/16);
  for(const s of [-1,1]){
    const link=cubic(s,centre,[.32,19.94,.57],[.42,19.77,.63],[.587,19.699,.688]);
    light.strip(galaxy,link,8,gold,.043,.97);
  }
  light.gem(galaxy,[0,19.052,.647],.362,frost,.5);
}

function seed(g:Strokes,channel:number) {
  const moon=channel===moonSeed,x=moon?-21.2:21.2,c=moon?frost:apricot;
  g.gem(channel,[x,5.66,0],.538,c,0,1,true);
  const orbit:Curve=t=>[x+.483*cos(tau*t),5.66+.152*sin(tau*t),.38*sin(tau*t)];
  g.strip(channel,orbit,36,c,.027,.92);
  for(let i=0;i<7;i++)g.gem(channel,orbit(i/7),i%2 ? .063 : .11,ivory,i/7);
  g.strip(channel,t=>[x+.373*cos(t*tau),4.555,.373*sin(t*tau)],32,c,.026,.91);
  for(let i=0;i<4;i++)g.gem(channel,[x,4.715+.168*i,0],.091+.01*i,c,i*.25);
}

// The near effects share the celestial silk shader's palette and feather
// detail. Only the waltz and throne views submit these two independent meshes.
const blossomLeft=0,blossomRight=1,ribbon=2,ascent=3,coronet=4;
const celebrationVertex=/* glsl */`
  attribute vec4 signal,pigment;
  uniform vec2 moment;
  uniform vec3 duet;
  varying vec4 colour;
  varying vec2 local;
  varying vec3 detail;
  void main(){
    vec3 p=position;
    float channel=signal.x,u=signal.y;
    bool portrait=channel>3.5;
    float t=portrait?moment.x:duet.x;
    float glint=.5+.5*sin(t*2.73+u*23.+position.x*2.);
    float intensity=1.;
    colour=pigment;
    if(portrait){
      // The feather tips breathe, but the central jewel stays aligned with
      // the centre of the two thrones, behind the two crowns.
      p.y+=.033*sin(t*1.63+abs(p.x))*smoothstep(.62,2.09,abs(p.x));
      colour.rgb*=1.41+.54*glint;
    }else{
      intensity=1.-smoothstep(7.36,8.,t);
      if(channel<1.5){
        // A separate unfolding rosette follows each dancer. Its true
        // horizontal plane sits above the marble and beneath the hems.
        float reach=length(p.xy);
        float opening=smoothstep(.014,1.08,t-.34*reach);
        float lift=.043+.049*glint;
        vec2 bud=p.xy*(.21+.79*opening)*(.961+.039*sin(3.1*t+channel));
        bud.x+=(channel<.5?-.575:.575);
        p.xz=mat2(duet.y,-duet.z,duet.z,duet.y)*bud+vec2(0.,-25.);
        p.y=.025+position.z+lift*opening*reach*reach;
        intensity*=opening;
        colour.rgb*=1.42+.46*glint;
      }else{
        // The waltz camera orbits. Its horizontal axes keep both ribbons
        // on the far side of the couple, including for portrait phones.
        vec2 right=normalize(vec2(modelViewMatrix[0].x,modelViewMatrix[2].x));
        vec2 back=vec2(right.y,-right.x);
        float fit=clamp(1.12*projectionMatrix[1].y/projectionMatrix[0].x,.72,1.);
        if(channel<2.5){
          float a=2.1*t-2.81*p.y+.84*p.x;
          p.y+=.062*sin(a);
          p.xz=right*(p.x+.088*sin(a*.77))*fit+back*(-p.z+.133*cos(a))+vec2(0.,-25.);
          intensity*=smoothstep(.08,.86,t-.18*p.y);
          colour.rgb*=1.37+.76*glint;
        }else{
          // Sparks leave the silk and follow a rising arc to the two
          // feathered constellations. The endpoints stay in hall space.
          float age=fract(.257*t+u);
          float side=sign(position.x);
          vec2 start=right*(side*(2.155+.378*position.y)*fit)+back*1.56+vec2(0.,-25.);
          vec3 origin=vec3(start.x,3.18+.217*position.z,start.y);
          vec3 sky=vec3(side*(1.26+2.46*position.y),12.79+.49*position.z,-31.4);
          p=mix(origin,sky,age);
          p.x+=.73*sin(age*8.+u*19.)*sin(age*3.141593);
          p.y+=.59*sin(age*3.141593);
          intensity*=smoothstep(0.,.052,age)*(1.-smoothstep(.89,1.,age));
          intensity*=smoothstep(.2,1.08,t-3.89*age);
          colour.rgb*=1.13+.57*glint;
        }
      }
    }
    vec4 eye=modelViewMatrix*vec4(p,1.);
    if(signal.w>0.)eye.xy+=uv*signal.w;
    gl_Position=projectionMatrix*eye;
    colour.a*=intensity;
    detail=vec3(signal.z,channel,0.);
    local=uv;
  }
`;

function waltz(compact:boolean,material:THREE.ShaderMaterial) {
  const g=new Strokes(compact?1960:2976,0,0);
  for(const s of [-1,1]){
    const mark=s<0?blossomLeft:blossomRight;
    const dye=s<0?frost:pink;
    for(let row=0;row<2;row++){
      const petals=row?6:9;
      for(let i=0;i<petals;i++){
        const a=i*tau/petals+.33*row;
        const len=row ? .517 : .902;
        const blade:Curve=t=>{
          const r=.103+t*len,angle=a+.29*t;
          return [sin(angle)*r,cos(angle)*r,.012*row+.026*t*t];
        };
        g.strip(mark,blade,compact?5:7,row?apricot:dye,
          t=>(row ? .109 : .168)*Math.sqrt(sin(t*PI))*(.49+.71*t),row ? .87 : .74,'vane');
        if(!row)g.gem(mark,blade(.95),.085,ivory,i/petals);
      }
    }
    const cloth=cubic(s,[1.05,.136,-1.12],[3.95,.57,-1.52],[3.05,3.19,-1.65],[.94,3.68,-1.52]);
    const n=compact?23:32;
    g.strip(ribbon,cloth,n,dye,t=>.204*sin(t*PI)**.64,.427,'vane');
    g.strip(ribbon,t=>{
      const p=cloth(t);
      p[0]+=s*.265*sin(t*PI)*cos(t*9.);
      p[2]+=.196*sin(11*t);
      return p;
    },n,apricot,t=>.018+.022*sin(t*PI),.89);
    const count=compact?13:19;
    for(let i=0;i<count;i++){
      const u=(i+.5)/count,[x,y,z]=cloth(u),f=i%2?1:-1;
      const petal:Curve=t=>[x+s*(f*.256*t+.041*sin(t*PI)),y+.167*t,z+.142*t];
      g.strip(ribbon,petal,compact?4:6,i%3?dye:ivory,t=>.064*Math.sqrt(sin(t*PI)),.736,'vane');
      g.gem(ribbon,petal(.86),i%3 ? .091 : .163,i%2?apricot:ivory,u);
    }
    const sparks=compact?32:56;
    for(let i=0;i<sparks;i++){
      g.gem(ascent,[s,(i*.618)%1,(i*.377)%1],i%4 ? .073 : .16,i%2?dye:apricot,i/sparks);
    }
  }
  const mesh=g.finish('共舞 · 花影和流萤',material);
  // Includes the full path to the constellations after vertex animation.
  mesh.geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,8,-28),18);
  return mesh;
}

function coronation(compact:boolean,material:THREE.ShaderMaterial) {
  // Leave the lower centre open for hair, lifted hands and the prince's
  // circlet. The outer filaments descend beside the couple, never across them.
  const g=new Strokes(compact?1436:2000,2.95,3.2);
  const n=compact?7:11;
  for(const s of [-1,1]){
    const flash=s<0?frost:peach;
    for(let i=0;i<6;i++){
      const feather=cubic(s,[.388,3.561,.123],[1.035,3.71-.046*i,.032],
        [1.194+.156*i,3.567-.026*i,.091],[1.458+.159*i,4.201-.165*i,.063*i-.193]);
      g.strip(coronet,feather,n,i%2?gold:apricot,t=>.083*sin(PI*t)**.76,.97,'vane');
      g.strip(coronet,feather,compact?6:8,ivory,t=>.028-.013*t,.92);
      g.gem(coronet,feather(1),i%2 ? .104 : .158,i%2?apricot:ivory,i/6);
    }
    for(let i=0;i<4;i++){
      const feather=cubic(s,[.507,3.541,.242],[.925,3.562,.184],[1.47,3.541-.027*i,.17],
        [1.528+.116*i,3.76-.104*i,.164]);
      g.strip(coronet,feather,compact?6:8,i%3?apricot:flash,t=>.088*sin(t*PI)**.68,.86,'vane');
    }
    const band=cubic(s,[0,3.508,.187],[.327,3.51,.166],[.664,3.506,.148],[.809,3.97,.111]);
    const point=cubic(s,[0,4.198,.135],[.134,3.782,.173],[.556,3.498,.116],[.809,3.97,.111]);
    g.strip(coronet,band,n,gold,.082,.97,'vane');
    g.strip(coronet,point,n,apricot,.054,.97,'vane');
    g.strip(coronet,band,7,ivory,.027,.819);
    g.gem(coronet,point(1),.176,flash,.19);
    const frame=cubic(s,[1.58,3.529,.032],[2.242,3.131,.19],[2.072,2.425,.327],[1.814,2.025,.295]);
    g.strip(coronet,frame,n+4,apricot,.027,.794);
    g.strip(coronet,t=>{
      const p=frame(t);
      p[0]+=.152*s*sin(PI*t);
      return p;
    },n+4,flash,.017,.696);
    for(let i=1;i<=9;i++)g.gem(coronet,frame(i/9),i===9 ? .169 : .067,ivory,i/9);
  }
  const star:Curve=u=>{
    const a=u*tau,r=Math.round(10*u)%2 ? .158 : .375;
    return [r*sin(a),3.908+r*cos(a),.236];
  };
  g.strip(coronet,star,10,apricot,.056,.99,'silk');
  for(let i=0;i<5;i++)g.gem(coronet,star(i/5),.109,ivory,i/5);
  g.gem(coronet,[0,3.901,.266],.307,apricot,.51);
  return g.finish('双星王座 · 天鹅星冕',material);
}

export class PinkZodiac {
  readonly group=new THREE.Group();
  private readonly wishes=new THREE.Vector4();
  private readonly moment=new THREE.Vector2();
  private readonly silk:THREE.Mesh;
  private readonly glints:THREE.Mesh;
  private readonly material:THREE.ShaderMaterial;
  private readonly glow:THREE.ShaderMaterial;
  private readonly celebration:THREE.ShaderMaterial;
  private readonly flowers:THREE.Mesh;
  private readonly crown:THREE.Mesh;
  private readonly duet=new THREE.Vector3(0,1,0);
  private danceTime=0;
  private firstFrame=true;
  private disposed=false;

  constructor(compact:boolean) {
    this.group.name='星穹 · 双羽银河';
    const uniforms={wishes:{value:this.wishes},moment:{value:this.moment}};
    const options={
      vertexShader,fragmentShader,uniforms,depthWrite:false,transparent:true,
      side:THREE.DoubleSide,forceSinglePass:true,
    } as const;
    this.material=new THREE.ShaderMaterial(options);
    this.glow=new THREE.ShaderMaterial({...options,blending:THREE.AdditiveBlending});
    this.celebration=new THREE.ShaderMaterial({
      ...options,vertexShader:celebrationVertex,
      uniforms:{moment:uniforms.moment,duet:{value:this.duet}},
    });
    const markers=new Strokes(536,-38.5,5.5),body=new Strokes(compact?2304:3456),light=new Strokes(compact?4384:6112);
    seed(markers,moonSeed);
    seed(markers,starSeed);
    swan(body,light,west,compact);
    swan(body,light,east,compact);
    vows(body,light,compact);
    const hints=markers.finish('廊台 · 两颗星种',this.material);
    this.silk=body.finish('双天鹅 · 月白与金粉',this.material);
    this.glints=light.finish('羽尖 · 星河',this.glow);
    this.silk.visible=this.glints.visible=false;
    hints.renderOrder=11;
    this.silk.renderOrder=12;
    this.glints.renderOrder=13;
    this.flowers=waltz(compact,this.celebration);
    this.crown=coronation(compact,this.celebration);
    this.flowers.visible=this.crown.visible=false;
    this.flowers.renderOrder=this.crown.renderOrder=14;
    this.group.add(hints,this.silk,this.glints,this.flowers,this.crown);
  }

  update(dt:number,reduced:boolean,stars:number,dancing:boolean,portrait=false):void {
    if(this.disposed)return;
    const mask=stars&7;
    const instant=this.firstFrame||reduced;
    this.firstFrame=false;
    const elapsed=Number.isFinite(dt)?Math.max(0,dt):0;
    this.silk.visible=this.glints.visible=mask!==0;
    if(!reduced)this.moment.x+=elapsed;
    this.moment.y=dancing?1:0;
    this.flowers.visible=dancing;
    this.crown.visible=portrait&&stars===7;
    if(dancing){
      this.danceTime=Math.min(8,this.danceTime+elapsed);
      // Match PinkStage's partner turn without reading either skeleton.
      const turn=reduced?0:tau*THREE.MathUtils.smoothstep(this.danceTime,1.35,6.7);
      this.duet.set(reduced?3.21:this.danceTime,cos(turn),sin(turn));
    }else this.danceTime=0;
    for(let i=0;i<4;i++){
      const unlocked=i===galaxy?mask===7:!!(mask&(1<<i));
      const step=elapsed*(i===galaxy ? .65 : 1.15);
      this.wishes.setComponent(i,!unlocked?0:instant?1:Math.min(1,this.wishes.getComponent(i)+step));
    }
  }

  dispose():void {
    if(this.disposed)return;
    this.disposed=true;
    this.group.removeFromParent();
    for(const piece of this.group.children)if(piece instanceof THREE.Mesh)piece.geometry.dispose();
    this.material.dispose();
    this.glow.dispose();
    this.celebration.dispose();
    this.group.clear();
  }
}

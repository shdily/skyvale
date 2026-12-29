import * as THREE from 'three';
import { SECRET_SITES, type SecretSite } from '../graph/secretSites';
import { Craft, type Point } from './marketCraft';
import { shadowed } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import { worldUniforms } from './painterly/worldUniforms';

type Kind = SecretSite['kind'];
type Region = SecretSite['region'];
type Ground = (x:number,z:number)=>number;
const TAU=2*Math.PI, HALF=Math.PI*.5;
const brass='#f3a04c',gold='#ffdb79',pearl='#fff6d7',wood='#9c512e',bark='#563444',leaf='#4fb685';
// The three pure channels are palette slots, replaced once during assembly.
const hue='#ff0000',light='#00ff00',ink='#0000ff';
const palettes:Record<Region,readonly [string,string,string]>={
  harbor:['#f66649','#52e8dc','#224567'], falls:['#368bee','#94f6ea','#323772'],
  orchard:['#fe6591','#f5db53','#285648'], dunes:['#ff9d2e','#68dddf','#944839'],
  whale:['#7b79fc','#67ecff','#323069'], shore:['#18b69e','#ff9481','#235165'],
  crown:['#df354f','#ffe064','#492d77'], sky:['#b87cff','#ffcf85','#34408d'],
};

// Surface codes used by the vertex motion and the illuminated enamel.
const FOOT=1, GILT=2, GEM=3, GLOW=4, PENNANT=5, PAW=6, PETAL=7,
  WING=8, BELL=9, FISH=10, RIPPLE=11, SEAL=12, BODY=13;
const both=[-1,1] as const;
const ring=(r:number,a:number,y:number):Point=>[r*Math.sin(a),y,r*Math.cos(a)];

function ornament(kind:Kind,compact:boolean) {
  const c=new Craft(compact);
  const sides=compact?10:16;
  const orb=new THREE.SphereGeometry(1,compact?7:11,compact?5:7);
  const q=new THREE.Quaternion(),e=new THREE.Euler();
  function oval(color:string,x:number,y:number,z:number,w:number,h:number,d:number,code=0,rz=0,ry=0,rx=0) {
    q.setFromEuler(e.set(rx,ry,rz,'YXZ'));
    c.plant(orb,color,code,x,y,z,w,h,d,0,q);
  }
  function turned(color:string,x:number,y:number,z:number,profile:number[][],code=0) {
    const g=new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),sides);
    c.plant(g,color,code,x,y,z,1,1,1);
    g.dispose();
  }
  const base=new THREE.CylinderGeometry(.319,.366,.094,sides);
  c.plant(base,ink,FOOT,0,.047,0,1,1,1);
  base.dispose();
  c.ring(gold,0,.084,0,.327,0,HALF,GILT);
  oval(hue,0,.097,0,.328,.048,.328);
  // Round inlaid pips read as a brass trail around each foot. They fill
  // clockwise as the player completes an interaction and stay gold afterwards.
  for(let i=0;i<12;i++) {
    const [x,y,z]=ring(.305,i*TAU/12,.121);
    c.puff(pearl,x,y,z,.031,.022,.031,SEAL);
  }
  if(kind==='prism') {
    // A double crown in a split meridian. The two belts use different cuts
    // so the sun catches a new facet as the suspended stone turns.
    const top:Point=[0,.952,0],bottom:Point=[0,.242,0];
    for(let i=0;i<6;i++) {
      const a=i*TAU/6,b=a+TAU/6;
      const p=ring(.175,a,.538),r=ring(.175,b,.538);
      const u=ring(.147,a+.24,.707),v=ring(.147,b+.24,.707);
      c.panel(i%2?hue:light,GEM,bottom,r,p);
      c.panel(i%2?light:pearl,GEM,p,r,u);
      c.panel(hue,GEM,r,v,u);
      c.panel(i%2?light:hue,GEM,u,v,top);
    }
    for(const s of both) {
      c.ring(s>0?gold:brass,0,.574,0,.346,s*.61,.04,GILT);
      c.jewel(light,s*.278,.574,.178,.051,.083,.051,GLOW);
    }
    turned(brass,0,0,0,[[.18,.134],[.132,.158],[.079,.185],[.12,.213],[0,.224]],GILT);
    c.puff(gold,0,.922,0,.043,.062,.043,GILT);
  } else if(kind==='beacon') {
    // Hollow gallery with a caged sea lantern, stepped cap and forked silk vane.
    turned(pearl,0,0,0,[[.229,.114],[.233,.157],[.201,.19],[.142,.552],[.176,.617]]);
    turned(hue,0,0,0,[[.197,.243],[.178,.361],[.172,.381]]);
    turned(ink,0,0,0,[[.158,.52],[.214,.561],[.213,.593],[.142,.614],[0,.613]]);
    c.ring(gold,0,.58,0,.214,0,HALF,GILT);
    oval(light,0,.711,0,.117,.149,.117,GLOW);
    for(let i=0;i<6;i++) {
      const a=i*TAU/6;
      c.beam(brass,ring(.153,a,.595),ring(.153,a,.819),.019,GILT);
      const [x,y,z]=ring(.176,a,.411);
      oval(ink,x,y,z,.043,.061,.017,0,0,a);
      const [u,,v]=ring(.19,a,.411);
      c.puff(gold,u,y,v,.019,.038,.019,GLOW);
    }
    turned(hue,0,0,0,[[0,.804],[.211,.804],[.222,.83],[.162,.851],[.058,.946],[0,.959]]);
    c.ring(gold,0,.824,0,.214,0,HALF,GILT);
    c.column(brass,0,.976,0,.017,.175,GILT);
    c.puff(pearl,0,1.074,0,.034,.034,.034,GLOW);
    c.panel(light,PENNANT,[.01,1.042,0],[.236,1.026,.04],[.17,.985,.02],[.01,.963,0]);
    c.panel(hue,PENNANT,[.01,.963,0],[.17,.985,.02],[.248,.934,.032],[.01,.93,0]);
  } else if(kind==='trail') {
    // An enamel paw on a two-sided wooden trail marker. Leave the ground in
    // front free for the companion's digging and treasure reveal.
    c.column(wood,0,.408,0,.086,.577);
    for(const y of [.183,.293]) c.ring(gold,0,y,0,.09,0,HALF,GILT);
    oval(bark,0,.661,0,.316,.302,.1);
    for(const s of both) {
      c.ring(brass,0,.663,s*.045,.278,0,0,GILT);
      oval(ink,0,.662,s*.064,.272,.269,.052);
      oval(hue,0,.599,s*.116,.134,.086,.029,PAW);
      oval(hue,0,.641,s*.115,.081,.077,.031,PAW);
      for(const k of [-1.5,-.5,.5,1.5]) {
        oval(light,k*.101,.804-.032*k*k,s*.113,.044,.065,.023,PAW,-k*.32);
      }
    }
    c.beam(wood,[.217,.197,.08],[.365,.59,.067],.037);
    c.ring(gold,.374,.638,.067,.061,0,0,GILT);
    oval(brass,.223,.221,.084,.084,.128,.036,GILT,-.38);
    c.beam(pearl,[.226,.21,.122],[.261,.298,.117],.017,GILT);
    for(const s of both) oval(leaf,-.198,.199,s*.07,.057,.146,.044,0,s*.51+.5,.31);
  } else if(kind==='garden') {
    turned(ink,0,0,0,[[.167,.119],[.257,.264],[.274,.284],[.246,.317],[0,.32]]);
    c.ring(gold,0,.286,0,.269,0,HALF,GILT);
    for(let i=0;i<8;i++) {
      const a=i*TAU/8;
      const [x,y,z]=ring(.212,a,.406);
      oval(i%2?leaf:'#84d26e',x,y,z,.069,.177,.037,0,0,a,.75);
    }
    for(const s of [0,-1,1]) {
      const y=s===0?.717:s===1?.512:.565,x=.216*s,z=s*.041;
      const r=s===0?.096:.067;
      c.beam(leaf,[0,.261,0],[x,y,z],.031,0);
      const n=compact?5:7;
      for(let i=0;i<n;i++) {
        const a=i*TAU/n+s*.45;
        const [u,,v]=ring(r,a,y);
        oval(s===0?hue:s===1?light:pearl,x+u,y,z+v,r*.59,r*.46,r*.96,PETAL,0,a,-.38);
      }
      oval(gold,x,y+.036,z,r*.71,r*.57,r*.71,GLOW);
    }
    // The four wings hinge independently of the butterfly's body.
    for(const s of both) {
      oval(hue,.098*s,.94,-.024,.105,.019,.079,WING,0,s*.24);
      oval(light,.07*s,.94,.069,.066,.014,.063,WING,0,-s*.29);
      c.puff(pearl,.146*s,.958,-.044,.027,.009,.022,WING);
      c.beam(ink,[.012*s,.944,-.07],[s*.042,1,-.106],.008,BODY);
    }
    oval(ink,0,.94,0,.023,.027,.102,BODY);
  } else if(kind==='chime') {
    for(const s of both) {
      c.beam(wood,[s*.219,.13,0],[s*.304,.864,0],.049,0);
      c.puff(gold,s*.299,.828,0,.049,.053,.049,GILT);
    }
    for(let i=0;i<8;i++) {
      const x=i*.094-.376, arch=(u:number)=>.972-.58*u*u;
      c.beam(hue,[x,arch(x),0],[x+.094,arch(x+.094),0],.051,0);
    }
    c.ring(gold,0,1.049,0,.071,0,0,GILT);
    for(const s of [-1,0,1]) {
      const x=.174*s,y=.549+.117*s*s+.032*s;
      const bell=s===0?BELL:s<0?14:15;
      c.beam(ink,[x,.955,0],[x,y+.122,0],.011,bell);
      turned(s===0?hue:brass,x,y,0,[[.084,-.018],[.087,0],[.068,.039],[.064,.108],[.031,.148],[0,.152]],bell);
      c.ring(gold,x,y-.012,0,.084,0,HALF,bell);
      c.puff(pearl,x,y-.036,0,.026,.035,.026,bell);
      c.panel(light,bell,[x-.009,y-.052,0],[x+.018,y-.051,.008],
        [x+.039,y-.208,.033],[x-.036,y-.221,.017]);
    }
  } else {
    // Glazed lotus basin with an arched koi and a double tail.
    turned(ink,0,0,0,[[.169,.128],[.157,.162],[.211,.21],[.336,.228],[.395,.358],[.37,.394],[0,.362]]);
    c.ring(brass,0,.369,0,.39,0,HALF,GILT);
    oval(light,0,.383,0,.363,.036,.363,GLOW);
    c.ring(pearl,0,.42,0,.175,0,HALF,RIPPLE);
    for(const s of both) {
      oval(leaf,s*.241,.426,s*.096,.095,.018,.073);
      for(let i=0;i<4;i++) {
        const a=i*HALF;
        oval(hue,s*.246+.041*Math.sin(a),.451,s*.107+.04*Math.cos(a),.033,.045,.061,0,0,a,-.52);
      }
      c.puff(gold,s*.246,.474,s*.107,.031,.03,.031,GILT);
    }
    oval(hue,.024,.756,0,.136,.066,.057,FISH, .24);
    oval(pearl,.024,.736,0,.119,.047,.055,FISH,.24);
    for(const s of both) {
      c.puff(ink,.106,.785,s*.044,.017,.017,.013,FISH);
      oval(gold,-.116,.723,.038*s,.096,.025,.033,FISH,.06,s*.44);
      oval(light,.014,.744,.057*s,.052,.013,.029,FISH,-.17,s*.75);
    }
    oval(gold,-.013,.812,0,.058,.028,.016,FISH,.46);
    for(let i=0;i<3;i++) {
      const x=-.208-i*.037;
      c.beam(leaf,[x,.32,-.141],[x-.031,.718+i*.077,-.17],.016,0);
      oval(i%2?light:hue,x-.03,.707+i*.081,-.165,.027,.081,.027,PETAL);
    }
  }
  orb.dispose();
  return c.finish();
}

interface Cues {
  // x = remembered, y = current gesture, z = proximity, w = phase.
  secretCue:{value:THREE.Vector4[]};
  secretClock:{value:THREE.Vector2};
}
const cuesGLSL=`
  uniform vec4 secretCue[`+SECRET_SITES.length+`];
  uniform vec2 secretClock;
`;

function enamel(cues:Cues) {
  const varyings='varying vec3 vLocation,vSurface; varying vec4 vDye,vMotif;';
  const material=shadowed(painterlyAir(),{
    key:'secret-enamel-'+SECRET_SITES.length,
    side:THREE.DoubleSide,
    vertexPars:varyings+cuesGLSL+`
      attribute vec4 pigment;
      attribute vec4 inset;
      mat2 pivotTurn(float a) {float s=sin(a),c=cos(a);return mat2(c,s,-s,c);}
    `,
    vertex:`
      #include <begin_vertex>
      vec4 cue=secretCue[int(inset.w+.5)];
      vec3 start=inset.xyz*.001;
      vec3 p=start;
      vec3 n=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vec3 dye=pigment.rgb;
      float k=floor(pigment.a*255.+.5);
      float motion=secretClock.y;
      float t=secretClock.x+cue.w;
      float ritual=cue.y;
      float glow=0.;
      float breathe=.5+.5*motion*sin(2.16*t);
      if(k==3.) {
        mat2 turn=pivotTurn(.41*motion*t+3.14*ritual);
        p.xz=turn*p.xz; n.xz=turn*n.xz;
        p.y+=.043*(breathe-.5)+.041*ritual;
        glow=.22+.16*breathe;
      } else if(k==4.) {
        glow=.41+.33*breathe+.27*motion*pow(max(0.,cos(t*4.7)),8.);
      } else if(k==5.) {
        p.z+=motion*p.x*(.25+.16*uWind.z)*sin(5.8*t-p.x*13.);
      } else if(k==6.) {
        p.xy=vec2(0.,.68)+(p.xy-vec2(0.,.68))*(1.+.078*ritual);
        p.z+=sign(p.z)*.014*ritual;
        glow=.12+.15*breathe;
      } else if(k==7.) {
        p.xz+=.013*uWind.xy*uWind.z*motion*sin(t*3.2+p.y);
        glow=.07+.15*ritual;
      } else if(k==8.||k==13.) {
        if(k==8.) {
          mat2 flap=pivotTurn(sign(p.x)*(.45+.62*motion*sin(t*9.8)));
          p.xy=flap*(p.xy-vec2(0.,.94))+vec2(0.,.94);
          n.xy=flap*n.xy;
        }
        p+=vec3(.107*sin(t*1.6),.027*cos(3.*t),.081*cos(t*1.6))*motion;
        p.y+=.051*ritual;
        glow=.1+.26*ritual;
      } else if(k==9.||k==14.||k==15.) {
        float side=k==9.?0.:k==14.?-1.:1.;
        vec2 hinge=vec2(side*.174,.955);
        float swing=sin(t*4.4+side*.42)*(.077+.045*uWind.z+.082*ritual);
        mat2 rock=pivotTurn(motion*swing);
        p.xy=rock*(p.xy-hinge)+hinge;n.xy=rock*n.xy;
        glow=.14+.17*breathe;
      } else if(k==10.) {
        float lap=2.52*t;
        mat2 swim=pivotTurn(.77*motion*cos(lap));
        p.xy=swim*(p.xy-vec2(0.,.756))+vec2(0.,.756);
        n.xy=swim*n.xy;
        p.xy+=motion*vec2(-.158*cos(lap),-.118+.248*sin(lap));
        p.y+=.057*ritual;
        glow=.19;
      } else if(k==11.) {
        p.xz*=1.05+.44*sin(t*5.04)*motion;
        glow=.23+.21*breathe;
      } else if(k==12.) {
        float dial=fract(atan(p.x,p.z)/6.2831853+.042);
        float litPip=max(cue.x,smoothstep(dial-.022,dial+.022,ritual));
        dye=mix(dye*.32,vec3(1.,.72,.17),litPip);
        glow=.08+.83*litPip;
      }
      if(k>=2.) {
        dye=mix(dye,vec3(1.,.62,.16),cue.x*(k==2.?.72:.18));
        glow+=.094*cue.z+.45*ritual;
      }
      transformed+=p-start;
      vLocation=(modelMatrix*vec4(transformed,1.)).xyz;
      vSurface=n;
      vDye=vec4(dye,glow);
      vMotif=vec4(k,ritual,cue.x,breathe);
    `,
    fragmentPars:varyings+'uniform float uNight;',
    fragment:`
      vec3 n=normalize(vSurface)*(gl_FrontFacing?1.:-1.);
      vec3 eye=normalize(cameraPosition-vLocation);
      float rim=max(0.,1.-abs(dot(eye,n)));
      float sun=smoothstep(-.11,.58,dot(n,uSun))*sunReach();
      vec3 dye=vDye.rgb;
      float kind=floor(vMotif.x+.5);
      vec3 gleam=vec3(0.);
      if(kind==3.) {
        vec3 r=reflect(-eye,n);
        float split=.5+.5*sin(12.*r.y+4.*r.x+vLocation.y*9.);
        vec3 spectrum=mix(vec3(.86,.32,.64),vec3(.19,.74,1.),split);
        dye=mix(dye,spectrum,.34+.21*rim);
        gleam+=spectrum*(.19+.31*split+.27*vMotif.y)+vec3(.63,.83,1.)*pow(rim,3.);
      }
      if(kind==2.||kind==3.||kind==9.||kind==10.||kind>=14.) {
        float polish=pow(max(0.,dot(reflect(-eye,n),uSun)),16.);
        gleam+=cloudSun()*(.18+.76*sun)*polish;
      }
      dye=mix(dye,vec3(.86,.94,1.),.28*uFrost*smoothstep(.61,.96,n.y));
      vec3 c=lit(dye,sun,.53+.47*n.y)+gleam;
      c+=dye*(vDye.w*(.92+.32*uNight+.15*uSquall)+stormLight(vLocation,n)+lampsOnFace(vLocation,n));
      gl_FragColor=vec4(air(c,vLocation),1.);
    `,
  });
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer);
    Object.assign(shader.uniforms,cues);
  };
  return material;
}

// One point cloud shares the same interaction clock as the enamel. The glow
// is depth-tested so neither hills nor ceilings reveal a hidden site.
function fireflies(cues:Cues) {
  const {uAirK,uNight,uWind,uSquall}=worldUniforms();
  return new THREE.ShaderMaterial({
    uniforms:{...cues,uAirK,uNight,uWind,uSquall},
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:cuesGLSL+`
      uniform float uAirK,uNight,uSquall;
      uniform vec4 uWind;
      attribute vec2 mote;
      attribute vec3 tint;
      varying vec3 shine;
      void main() {
        vec4 cue=secretCue[int(mote.x+.5)];
        float t=secretClock.x+cue.w;
        float phase=mote.y*2.39996;
        float angle=phase+t*(.64+.083*mote.y);
        float radius=.19+.053*mote.y;
        vec3 p=position;
        p.xz+=radius*vec2(sin(angle),cos(angle));
        p.y+=.095*mote.y+(.122*sin(phase+t*2.)+.069*cos(angle))*secretClock.y+.098*cue.y;
        p.xz+=.06*uWind.xy*uWind.z*sin(t+phase)*secretClock.y;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float d=max(.1,length(eye.xyz));
        float pulse=.68+.32*secretClock.y*cos(t*3.23+phase);
        float power=(1.-.59*cue.x+.76*cue.y+.26*cue.z)*pulse;
        shine=mix(tint,vec3(1.,.71,.19),cue.x)*power*(1.13+.33*uNight)
          *exp(-d*uAirK)*(1.-smoothstep(63.,111.,d))*(1.-.21*uSquall);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((131.+71.*cue.y)/d,3.8,27.);
      }`,
    fragmentShader:`
      varying vec3 shine;
      void main() {
        vec2 p=2.*abs(gl_PointCoord-.5);
        float r=dot(p,p);
        if(r>1.)discard;
        float star=pow(max(0.,1.-min(p.x,p.y)*8.5),3.)*(1.-r);
        gl_FragColor=vec4(shine*(exp(-7.*r)+.63*star+.12*(1.-r)),1.);
      }`,
  });
}

interface Display {
  readonly site:SecretSite;
  readonly y:number;
  readonly elements:Uint16Array|Uint32Array;
  shown:boolean;
}

// Geometry stays in metres. Inset coordinates are local millimetres for
// the tiny mechanisms, so a moving wing never subtracts two large positions.
export class SecretWorld {
  readonly group=new THREE.Group();
  private readonly cues:Cues={
    secretCue:{value:SECRET_SITES.map((_,i)=>new THREE.Vector4(0,0,0,i*2.39996%TAU))},
    secretClock:{value:new THREE.Vector2(0,1)},
  };
  private readonly body=new THREE.Mesh(new THREE.BufferGeometry(),enamel(this.cues));
  private readonly sparks=new THREE.Points(new THREE.BufferGeometry(),fireflies(this.cues));
  private readonly marks:Display[]=[];
  private readonly assembly:Generator<void,void>;
  private ready=false;
  private disposed=false;

  constructor(private readonly ground:Ground,private readonly compact:boolean) {
    this.group.name='secret-world';
    this.body.name='secret-landmarks';
    this.sparks.name='secret-fireflies';
    this.body.visible=this.sparks.visible=false;
    this.body.receiveShadow=true;
    this.group.add(this.body,this.sparks);
    this.assembly=this.build();
  }

  /** Retain the iterator across frame budgets. One step sculpts one prototype
   * or seats a single copy on its local floor. update also works without prewarm. */
  step():boolean {
    if(this.disposed || this.ready)return true;
    return this.ready=this.assembly.next().done===true;
  }

  private *build():Generator<void,void> {
    const templates=new Map<Kind,THREE.BufferGeometry>();
    try {
      let vertices=0,count=0;
      for(const site of SECRET_SITES) {
        let shape=templates.get(site.kind);
        if(!shape) {
          shape=ornament(site.kind,this.compact);
          templates.set(site.kind,shape);
          yield;
        }
        vertices+=shape.attributes.position.count;
        count+=shape.index!.count;
      }
      const pointCount=this.compact?3:5;
      const total=SECRET_SITES.length*pointCount;
      const position=new THREE.BufferAttribute(new Float32Array(vertices*3),3);
      const inset=new THREE.BufferAttribute(new Int16Array(vertices*4),4);
      const normal=new THREE.BufferAttribute(new Int8Array(vertices*3),3,true);
      const pigment=new THREE.BufferAttribute(new Uint8Array(vertices*4),4,true);
      const source=vertices<65536?new Uint16Array(count):new Uint32Array(count);
      const points=new THREE.BufferAttribute(new Float32Array(total*3),3);
      const tint=new THREE.BufferAttribute(new Uint8Array(total*3),3,true);
      const mote=new THREE.BufferAttribute(new Uint8Array(total*2),2);
      const box=new THREE.Box3(),tmp=new THREE.Vector3();
      let base=0,cursor=0;
      const {ground}=this;
      for(const [i,site] of SECRET_SITES.entries()) {
        const g=templates.get(site.kind)!;
        const p=g.attributes.position,m=g.attributes.pigment;
        const {x,z}=site,y=site.y??ground(x,z);
        const colors=palettes[site.region].map(color=>new THREE.Color(color));
        // Sample each edge of the skirt at its actual stored XZ. Keep the
        // carousel level above the high edge and bury only its lower lip.
        let top=y;
        for(let j=0;j<p.count;j++) {
          if(m.array[j*4+3]!==FOOT || p.getY(j)>.001)continue;
          const u=Math.fround(x+p.getX(j)),v=Math.fround(z+p.getZ(j));
          const floor=site.y??ground(u,v);
          top=Math.max(top,floor);
          position.setXYZ(base+j,u,floor-.018,v);
        }
        if(!Number.isFinite(top)) throw new Error('Invalid secret floor');
        box.expandByPoint(tmp.set(x,top,z));
        normal.array.set(g.attributes.normal.array,base*3);
        pigment.array.set(m.array,base*4);
        for(let j=0;j<p.count;j++) {
          const u=p.getX(j),h=p.getY(j),v=p.getZ(j);
          const s=j*4,tag=m.array[s+3];
          if(tag!==FOOT || h>.001)position.setXYZ(base+j,x+u,top+h,z+v);
          inset.setXYZW(base+j,Math.round(u*1000),Math.round(h*1000),Math.round(v*1000),i);
          // Only pure primary pigments are placeholders. Keep the local
          // variations in brass, pearlescent glaze and wood unchanged.
          if(m.array[s]+m.array[s+1]+m.array[s+2]===255) {
            const color=m.array[s]===255?colors[0]:m.array[s+1]===255?colors[1]:m.array[s+2]===255?colors[2]:undefined;
            if(color)pigment.setXYZ(base+j,color.r,color.g,color.b);
          }
        }
        const first=cursor;
        for(const index of g.index!.array)source[cursor++]=base+index;
        this.marks.push({site,y,elements:source.subarray(first,cursor),shown:false});
        base+=p.count;
        for(let j=0;j<pointCount;j++) {
          const k=i*pointCount+j;
          const rgb=colors[j%2];
          points.setXYZ(k,x,top+.773,z);
          tint.setXYZ(k,rgb.r,rgb.g,rgb.b);
          mote.setXY(k,i,j);
        }
        yield;
      }
      const body=this.body.geometry,lights=this.sparks.geometry;
      body.setAttribute('position',position);
      body.setAttribute('normal',normal);
      body.setAttribute('pigment',pigment);
      body.setAttribute('inset',inset);
      body.setIndex(new THREE.BufferAttribute(source.slice(),1).setUsage(THREE.DynamicDrawUsage));
      lights.setAttribute('position',points);
      lights.setAttribute('mote',mote);
      lights.setAttribute('tint',tint);
      lights.setIndex(new THREE.BufferAttribute(new Uint16Array(total),1).setUsage(THREE.DynamicDrawUsage));
      for(const g of [body,lights]) {
        g.setDrawRange(0,0);
        g.boundingBox=box.clone().expandByScalar(1.7);
        g.boundingSphere=g.boundingBox.getBoundingSphere(new THREE.Sphere());
      }
    } finally {
      for(const g of templates.values())g.dispose();
    }
  }

  nearby(p:THREE.Vector3):SecretSite|undefined {
    if(!this.ready || this.disposed || !this.group.visible || !Number.isFinite(p.y))return;
    let result:SecretSite|undefined, best=3.1**2;
    for(const mark of this.marks) {
      if(Math.abs(p.y-mark.y)>1.32)continue;
      const s=mark.site,d=(s.x-p.x)**2+(s.z-p.z)**2;
      if(d<=best) {result=s;best=d;}
    }
    return result;
  }

  update(dt:number,p:THREE.Vector3,reduced:boolean,found:readonly string[],active:string|undefined,progress:number):void {
    if(this.disposed || (!this.ready && !this.step() && !this.step()))return;
    const tick=Number.isFinite(dt)?THREE.MathUtils.clamp(dt,0,.12):0;
    const clock=this.cues.secretClock.value;
    clock.y=reduced?0:1;
    if(!reduced)clock.x+=tick;
    const action=Number.isFinite(progress)?THREE.MathUtils.clamp(progress,0,1):0;
    let change=false;
    for(let i=0;i<this.marks.length;i++) {
      const mark=this.marks[i];
      const {site,y}=mark;
      const d2=(site.x-p.x)**2+(site.z-p.z)**2+(p.y-y)**2;
      const reach=(this.compact?86:118)+(mark.shown?6:0);
      const visible=d2<=reach*reach;
      if(mark.shown!==visible)change=true;
      if(visible) {
        const cue=this.cues.secretCue.value[i];
        const ease=reduced||!mark.shown?1:1-Math.exp(-tick*8.5);
        cue.x+=((found.includes(site.id)?1:0)-cue.x)*ease;
        cue.y=active===site.id?.11+.89*action:cue.y*(1-ease);
        cue.z=1-THREE.MathUtils.smoothstep(d2,2.4**2,8.2**2);
      }
      mark.shown=visible;
    }
    if(!change)return;
    // Cull by streaming only the visible index ranges into the two draws.
    // Gestures, weather and discovered state never re-upload the meshes.
    const elements=this.body.geometry.index!, points=this.sparks.geometry.index!;
    const count=this.compact?3:5;
    let faces=0,sparks=0;
    for(let i=0;i<this.marks.length;i++) {
      const mark=this.marks[i];
      if(!mark.shown)continue;
      elements.array.set(mark.elements,faces);
      faces+=mark.elements.length;
      for(let j=0;j<count;j++)points.array[sparks++]=count*i+j;
    }
    this.body.visible=this.sparks.visible=faces>0;
    this.body.geometry.setDrawRange(0,faces);
    this.sparks.geometry.setDrawRange(0,sparks);
    if(faces) {
      elements.clearUpdateRanges();
      elements.addUpdateRange(0,faces);
      elements.needsUpdate=true;
      points.needsUpdate=true;
    }
  }

  dispose():void {
    if(this.disposed)return;
    this.disposed=true;
    this.assembly.return();
    this.group.clear();
    this.marks.length=0;
    this.body.geometry.dispose();
    this.body.material.dispose();
    this.sparks.geometry.dispose();
    this.sparks.material.dispose();
  }
}

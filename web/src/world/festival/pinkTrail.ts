import * as THREE from 'three';
import { Craft, FLAG, LAMP, type Point } from '../render/marketCraft';
import { painterlyAir } from '../render/painterly/air';

const { cos, sin, PI } = Math;
const tau = 2 * PI;
const sides = [-1, 1];
const plum = '#782449', ruby = '#ca2357', rose = '#ff5687', pink = '#ffbaca', cream = '#fff3d8';
const gold = '#ffc158', brass = '#b95a29', jade = '#197e78', leaf = '#54b99a', pearl = '#fff2af';
const GILT = 12, PAPER = 13, RIBBON = 14;

// One indexed draw for each moving ornament. The fourth pigment byte
// distinguishes gold, translucent paper, moving cloth and luminous cores.
// Lit parts get their own highlight only while their clue is current.
function enamel(c: Craft, veil = false) {
  const geometry = c.finish();
  geometry.boundingSphere!.radius += 1;
  const { uSun, uAirK, uHaze } = painterlyAir().uniforms;
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: veil, depthWrite: !veil, forceSinglePass: true,
    uniforms: {
      uSun, uAirK, uHaze, daylight: { value: 1 }, motion: { value: 1 }, clock: { value: 0 },
      light: { value: 0 }, opacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 pigment;
      uniform float daylight, light, motion, clock, uAirK;
      uniform vec3 uSun, uHaze;
      varying vec3 tint;
      void main() {
        vec3 p=position;
        float kind=floor(255.*pigment.a+.5);
        if(kind==${FLAG}.) {
          p.x+=motion*(.15*sin(clock*2.+p.z)+.06*cos(clock*3.1+p.z*2.));
        } else if(kind==${PAPER}.) {
          float phase=clock*.85+floor(p.x)*1.38;
          p+=motion*vec3(.42*sin(phase),.56*cos(phase*1.27),.22*sin(phase*2.));
        } else if(kind==${RIBBON}.) {
          float freeEnd=smoothstep(.25,.73,-p.y)*motion;
          p.z+=freeEnd*.144*sin(6.*p.y+clock*3.5);
          p.x+=freeEnd*.086*cos(5.*p.y+clock*2.7);
        }
        vec3 world=(modelMatrix*vec4(p,1.)).xyz;
        vec3 n=normalize(mat3(modelMatrix)*normal);
        float shine=clamp(dot(n,uSun),0.,1.);
        vec3 paint=pigment.rgb*(.63+.16*n.y+.47*shine)*mix(vec3(.32,.32,.5),vec3(1.),daylight);
        float pulse=light*(1.+motion*.13*sin(2.35*clock+position.y));
        if(kind==${LAMP}.) paint+=pigment.rgb*pulse*2.65;
        if(kind==${GILT}.) paint+=pigment.rgb*(.22+.7*pulse)+vec3(.62,.4,.12)*pow(shine,8.);
        tint=mix(uHaze,paint,exp(-uAirK*distance(world,cameraPosition)));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 tint;
      uniform float opacity;
      void main() {
        gl_FragColor=vec4(tint,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geometry, material);
}

type Ornament = ReturnType<typeof enamel>;

function flower(c: Craft, x:number, y:number, z:number, r:number, a:number, pale = false) {
  for (let j=0;j<5;j++) {
    const b=a+j*tau/5;
    const tip=(u:number,v:number,h:number):Point =>
      [x+r*(u*cos(b)-v*sin(b)),y+r*(u*sin(b)+v*cos(b)),z+r*h];
    const l=tip(.62,-.37,.09), m=tip(.81,0,.28), h=tip(.62,.37,.09), base=tip(.04,0,0);
    c.panel(pale?pink:ruby,0,base,l,tip(.96,-.18,.19),m);
    c.panel(pale?cream:rose,0,base,m,tip(.96,.18,.19),h);
  }
  c.puff(gold,x,y,z+r*.21,r*.29,r*.29,r*.23,GILT);
}

function letter(c: Craft) {
  // Folded envelope with a separate slip, embossed rim and five-petal seal.
  c.box(ruby,0,0,0,.84,.52,.064);
  c.box(cream,-.016,.25,0,.73,.38,.031,0,.074);
  for (const s of sides) {
    const z=.035*s;
    c.panel(pink,0,[-.42,.26,z],[0,-.031,z],[.42,.26,z]);
    for (const d of sides) {
      c.panel(rose,0,[0,-.03,z],[.42*d,.26,z],[.42*d,-.26,z]);
      c.beam(gold,[0,-.03,z],[.42*d,.26,z],.017,GILT);
      c.beam(gold,[.42*d,-.26,z],[.42*d,.26,z],.017,GILT);
    }
    c.panel(ruby,0,[-.42,-.26,z],[0,-.026,z],[.42,-.26,z]);
    c.beam(gold,[-.42,-.26,z],[.42,-.26,z],.016,GILT);
    c.beam(brass,[-.31,.331,s*.016],[.03,.357,s*.016],.013);
    c.beam(rose,[.1,.36,s*.016],[.23,.37,s*.016],.013);
    flower(c,0,-.038,s*.058,.137,.24);
    c.puff(pearl,0,-.038,s*.113,.04,.04,.023,LAMP);
    // A curled flight feather and its overlapping barbs.
    const quill=(t:number,h=0):Point =>
      [s*(.37+.468*t),.009+.16*t+.35*t*t+h,-.026+.078*sin(PI*t)];
    for (let i=0;i<6;i++) {
      const u=i/6,v=(i+1)/6;
      c.beam(gold,quill(u),quill(v),.022,GILT);
      const span=.137*(1-.53*u);
      c.panel(i%2?gold:pearl,GILT,quill(u),quill(v),quill(v-.075,span));
      c.panel(i%2?'#ffae42':gold,GILT,quill(u),quill(v),quill(v+.063,-span*.83));
    }
    // Long tails break into two tips instead of a rectangular fringe.
    const hem=(t:number,d:number):Point=>[s*(.164+.193*t+.075*sin(6*t)+d),-.25-.48*t,.062*sin(5*t)];
    for(let i=0;i<5;i++) {
      const u=i*.2,v=u+.2;
      c.panel(i===3?gold:s===1?ruby:rose,RIBBON,hem(u,-.044),hem(v,-.044),hem(v,.044),hem(u,.044));
    }
  }
}

// Faceted silk lantern, narrow ribs, lacquer caps, beaded tassel.
function lantern(c:Craft,x:number,y:number,z:number,r:number) {
  const n=c.compact?8:12;
  const p=(i:number,h:number,w:number):Point=>[x+r*w*cos(tau*i/n),y+r*h,z+r*w*sin(tau*i/n)];
  for(let i=0;i<n;i++) {
    for(const s of sides) {
      c.panel(i%2?rose:ruby,0,p(i,0,1),p(i+1,0,1),p(i+1,s*.78,.69),p(i,s*.78,.69));
      c.panel(i%2?gold:pearl,LAMP,p(i,s*.78,.69),p(i+1,s*.78,.69),p(i+1,s*.97,.45),p(i,s*.97,.45));
      if(i%2===0)c.beam(gold,p(i,0,1),p(i,s*.78,.69),.039*r,GILT);
    }
  }
  for(const s of sides)c.column(brass,x,y+s*r,z,.5*r,.145*r);
  c.column(gold,x,y-r*1.32,z,.06*r,.55*r,GILT);
  c.puff(pearl,x,y-r*1.59,z,r*.139,r*.18,r*.139,LAMP);
  c.taper(ruby,x,y-r*2.11,z,r*.169,r*.78);
}

function shell(c: Craft) {
  // A floating lotus cradles a fluted fan. Its rib tips trace scallops,
  // and the pearl and handle rise above the pier's raised curb.
  const n=c.compact?14:22, rise=1.36;
  const fan=(i:number,t:number):Point=>{
    const a=(i/n-.5)*2.57, w=1-.16*Math.abs(a), lobe=i%2?.954:1;
    return [.82*t*sin(a)*lobe,rise+.24+1.15*t*cos(a)*lobe,.06-.324*t*w-.137*sin(PI*t)+(i%2?.056:0)*t];
  };
  for(let i=0;i<n;i++) {
    c.panel(i%2?pink:'#ff829b',0,fan(i,0),fan(i,.69),fan(i+1,.69));
    c.panel(i%2?cream:pink,0,fan(i,.69),fan(i,.92),fan(i+1,.92),fan(i+1,.69));
    c.panel(i%2?gold:pearl,GILT,fan(i,.92),fan(i,1),fan(i+1,1),fan(i+1,.92));
    if(i%2===0)c.beam(gold,fan(i,.16),fan(i,.69),.014,GILT);
  }
  const fold=(i:number,r:number,h:number):Point=>[.69*r*sin(i*tau/10),h,.48*r*cos(i*tau/10)];
  for(let i=0;i<10;i++){
    const base=fold(0,0,-.067),l=fold(i-.5,.83,.15),r=fold(i+.5,.83,.15),tip=fold(i,1,.36);
    c.panel(jade,0,base,l,tip);
    c.panel(leaf,0,base,tip,r);
    c.beam(gold,l,tip,.022,GILT);
  }
  // The water is 1.68 m below the boards. Carry the light on two braided
  // reeds so the pearl clears the timber even from the centre of the pier.
  c.puff(cream,0,rise+.65,.133,.372,.377,.336,LAMP);
  c.puff(pearl,-.114,rise+.737,.39,.099,.074,.065,LAMP);
  c.ring(gold,0,rise+.646,.127,.409,0,0,GILT);
  const loop=(i:number):Point=>[.743*cos(i*PI/16),rise+.296+1.69*sin(i*PI/16),-.045];
  for(let i=0;i<16;i++)c.beam(gold,loop(i),loop(i+1),.027,GILT);
  for(const s of sides) {
    const reed=(i:number):Point=>[s*.298*cos(i*PI/6),.096+i*(rise+.164)/12,.098+s*.093*sin(i*PI/6)];
    for(let i=0;i<12;i++)c.beam(i%3?jade:gold,reed(i),reed(i+1),.067);
    c.beam(gold,reed(12),[0,rise+.26,.098],.061,GILT);
    c.beam(gold,reed(12),loop(s===1?0:16),.039,GILT);
    flower(c,s*.565,rise+.371,.065,.156,s*.4,true);
    flower(c,...reed(6),.147,s*.4);
  }
  c.beam(brass,loop(8),[0,rise+1.847,-.045],.025);
  lantern(c,0,rise+1.722,-.045,.129);
}

function knot(c:Craft) {
  // The five-loop knot repeats the wax seal on the opening letter.
  for(let k=0;k<5;k++){
    const a=PI/2+k*tau/5;
    const loop=(i:number):Point=>{
      const t=tau*i/12, u=.43+.314*cos(t),v=.171*sin(t);
      return [u*cos(a)-v*sin(a),u*sin(a)+v*cos(a),.105*sin(2*t+a)];
    };
    for(let i=0;i<12;i++)c.beam(i%4===1?gold:k%2?ruby:rose,loop(i),loop(i+1),.069,GILT);
    c.puff(pearl,...loop(0),.071,.076,.071,LAMP);
  }
  lantern(c,0,0,0,.38);
  for(const s of sides) {
    flower(c,0,.034,s*.407,.267,.33,s===1);
    c.puff(pearl,0,.034,s*.479,.078,.078,.062,LAMP);
    c.beam(gold,[s*.43,-.39,0],[s*.43,-.685,0],.02,GILT);
    c.puff(jade,s*.43,-.72,0,.045,.062,.045);
    c.taper(rose,s*.43,-.905,0,.05,.26);
  }
}

// A lower, shallow swag tied to the existing two eastern pairs of posts.
// Its lowest tassel stays above 3.6 metres. Nothing is planted in the road.
function street(c:Craft) {
  const dyes=[ruby,pink,jade,rose,cream];
  for(const x of [-3.5,-21.5]) {
    const swag=(z:number):Point=>[x+.09*cos(z*.54),4.75+.021*z*z,z];
    for(let i=0;i<18;i++) {
      const z=(i-9)*.7, m=z+.35;
      c.beam(brass,swag(z),swag(z+.7),.036);
      const [a,b]=swag(m);
      if(i%6===2 || i%6===3) {
        c.beam(gold,swag(m),[a,b-.14,m],.017,GILT);
        // The town already has a compact scalloped silk lantern mould.
        c.marketLantern(a,b-.454,m,.651);
      } else {
        c.pennant(dyes[i%dyes.length],swag(z+.026),swag(z+.674),[a+.05,b-.673,m]);
        c.puff(gold,a,b-.081,m,.056,.061,.059,GILT);
      }
    }
    for(const s of sides) {
      const z=s*6.3;
      for(let k=0;k<5;k++){
        const p:Point=[x+.36*cos(k*2.4),1.3+.18*k,z+.34*sin(k*2.4)];
        c.beam(jade,[x,.8,z],p,.044);
        c.puff(leaf,p[0],p[1]-.14,p[2],.133,.249,.149,0,k*.76);
        flower(c,...p,.241,k*.43,k%2===0);
      }
    }
  }
  // A single phase per folded paper floret keeps all five petals attached.
  const count=c.compact?18:34;
  for(let j=0;j<count;j++) {
    const x=5.5-j%28, y=3.33+sin(j*11.7)*.69, z=sin(j*3.74)*5.25;
    const petal=(k:number,r:number,d:number):Point=>[x+r*cos(k*tau/5),y+r*sin(k*tau/5),z+d];
    for(let i=0;i<5;i++) {
      c.panel(dyes[(j+i%2)%5],PAPER,[x,y,z],petal(i,.079,.038),petal(i+.5,.12,.017),petal(i+1,.079,.038));
    }
  }
}

function blossomArch(c:Craft) {
  const n=c.compact?32:48;
  const arc=(i:number,r:number,z:number):Point=>[r*cos(PI*i/n),2.05+r*sin(PI*i/n),z];
  for(const s of sides) {
    const x=2*s;
    c.column(plum,x,.31,0,.323,.62);
    for(const y of [.135,.526,1.876])c.column(gold,x,y,0,.351,.098,GILT);
    c.column(ruby,x,1.307,0,.17,1.594);
    for(const d of sides) {
      c.beam(gold,[x+.143*d,.44,0],[x+.143*d,2.07,0],.075,GILT);
      for(let j=0;j<5;j++){
        const y=.374+j*.367, a=j*2.26, u=x+.179*sin(a);
        c.puff(leaf,u,y,.167*d,.18,.335,.089,0,a);
        flower(c,u,y,d*.276,j===0?.385:.275,a,j%2===1);
      }
    }
  }
  for(let i=0;i<n;i++) {
    const phase=i*tau/n;
    // Sweep a single closed profile around the arch. Adjacent sections
    // share their end coordinates with no hidden caps or box intersections.
    for(const s of sides) {
      const z=.133*s, r=2+s*.162;
      c.panel(ruby,0,arc(i,1.892,z),arc(i,2.108,z),arc(i+1,2.108,z),arc(i+1,1.892,z));
      c.panel(brass,GILT,arc(i,r,-.104),arc(i,r,.104),arc(i+1,r,.104),arc(i+1,r,-.104));
      for(const d of sides) {
        const edge=2+s*.108;
        c.panel(gold,GILT,arc(i,r,.104*d),arc(i,edge,.133*d),arc(i+1,edge,.133*d),arc(i+1,r,.104*d));
      }
      const vine=(j:number,w:number)=>arc(j,2+.182*sin(j*tau*5/n)+w,s*.151);
      c.panel(jade,0,vine(i,-.024),vine(i,.024),vine(i+1,.024),vine(i+1,-.024));
      if(i%2===1) {
        c.puff(leaf,...arc(i,2.209,.131*s),.131,.283,.093,0,.5*phase-1.04);
        flower(c,...arc(i,2+.082*sin(phase*5),.215*s),.195+.091*cos(phase*3)**2,phase,i%4===1);
      }
    }
  }
  for(const s of sides) {
    flower(c,0,4.14,s*.339,.489,.362,true);
    const x=1.426*s;
    c.beam(gold,[x,3.408,0],[x,2.995,0],.022,GILT);
    lantern(c,x,2.764,0,.233);
  }
}

// The vista is a small translucent model suspended in the aperture. Both
// faces have windows so that the approach from either end of the street works.
function vista(c:Craft) {
  const lilac='#bc88ff', dusk='#7b479e';
  for(let i=0;i<24;i++){
    const p=(j:number):Point=>[1.811*cos(PI*j/24),2.05+1.811*sin(PI*j/24),0];
    c.panel(i%2?pink:'#ffc9e0',0,[0,1.07,0],p(i),p(i+1));
  }
  c.panel(rose,0,[-1.811,.122,0],[-1.811,2.05,0],[0,1.07,0],[1.811,.122,0]);
  c.panel(rose,0,[1.811,.122,0],[0,1.07,0],[1.811,2.05,0]);
  for(const d of sides) {
    const z=.084*d;
    c.box(dusk,0,1.864,z,1.592,.387,.044);
    for(let k=-2;k<=2;k++){
      const x=.424*k, h=2.871-Math.abs(k)*.274, r=k===0?.244:.155, b=1.72;
      c.column(dusk,x,(h+b)*.5,z,r,h-b);
      c.column(lilac,x,h,z,r*1.12,.091);
      c.cone(plum,x,h+r*1.27,z,r*1.32,r*2.58);
      c.puff(pearl,x,h+r*2.61,z,.043,.065,.043,LAMP);
      c.box(pearl,x,h-.185,z+d*r,.041,.16,.022,LAMP);
      if(!k)c.panel(rose,LAMP,[x,3.519,z],[x+.276,3.472,z],[x,3.397,z]);
    }
    for(let i=-4;i<=4;i++)c.puff(lilac,.211*i,1.662+.068*cos(i*2),.225*d,.256,.082,.071,GILT);
  }
}

function sigil(c:Craft) {
  for(const r of [1.319,1.727]) {
    const p=(k:number,w:number):Point=>[w*cos(tau*k/48),.067,w*sin(tau*k/48)];
    for(let i=0;i<48;i++)c.panel(i%6?gold:cream,LAMP,p(i,r),p(i+1,r),p(i+1,r+.039),p(i,r+.039));
  }
  for(let j=0;j<12;j++) {
    const p=(k:number,r:number):Point=>[r*cos(tau*k/12),.07,r*sin(tau*k/12)];
    c.panel(rose,GILT,p(j,.283),p(j+.439,.9),p(j,1.261),p(j-.439,.9));
    c.panel(pearl,LAMP,p(j,1.405),p(j+.171,1.531),p(j,1.667),p(j-.171,1.531));
  }
}

// Soft glints and four-point highlights, one depth-tested draw. Harbour
// reflections are kept distinct from the much brighter clue halo.
function glints(index:number,compact:boolean) {
  const positions:number[]=[], kinds:number[]=[];
  const water=index===1?(compact?9:16):0;
  for(let i=0;i<water;i++) {
    positions.push(5.1-i*.98,.328+.12*cos(i*1.3),1.14+.95*sin(i*2.4));
    kinds.push(0);
  }
  const y=[1.77,2.29,1.964][index];
  const n=compact?12:22;
  for(let i=0;i<n;i++) {
    const a=i*2.39996, r=.42+.73*sin(i*7)**2;
    positions.push(r*cos(a),y-.47+2.076*i/n,r*sin(a));
    kinds.push(i%6?1:2);
  }
  positions.push(0,y+1.049,0);
  kinds.push(3);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('kind',new THREE.Float32BufferAttribute(kinds,1));
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius+=.52;
  const material=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms:{clock:{value:0},motion:{value:1},daylight:{value:1}},
    vertexShader: /* glsl */ `
      attribute float kind;
      uniform float clock,motion,daylight;
      varying vec3 tint;
      void main() {
        float t=clock+position.x*12.1+position.z*7.51;
        vec3 p=position+motion*vec3(.086*cos(t),.209*sin(t*1.5),.093*sin(t));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float pulse=.81+motion*.19*cos(t*3.);
        float scale=kind<.5? .48 : (kind<1.5? .79 : (kind<2.5? 1.17 : 2.46));
        tint=(kind>1.5 ? vec3(1.,.33,.45) : vec3(1.,.74,.25))*pulse*scale*(1.+.23*daylight);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(scale*300./max(1.,length(eye.xyz)),4.,scale*29.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 tint;
      void main() {
        vec2 d=abs(gl_PointCoord*2.-1.);
        float r2=dot(d,d);
        if(r2>1.) discard;
        float rays=pow(max(0.,1.-min(d.x,d.y)*9.),3.)*(1.-r2);
        gl_FragColor=vec4(tint*(.67*rays+exp(-26.*r2)+.21*exp(-4.4*r2)),1.);
      }`,
  });
  const points=new THREE.Points(geometry,material);
  return { points,water,total:kinds.length };
}

function batch(compact:boolean, build:(c:Craft)=>void, translucent=false) {
  const c=new Craft(compact);
  build(c);
  return enamel(c,translucent);
}

function scene(index:number,compact:boolean,anchor:THREE.Group) {
  const keepsake=batch(compact,[letter,shell,knot][index]);
  const sparks=glints(index,compact);
  const bunting=index===2?batch(compact,street):undefined;
  anchor.add(keepsake,sparks.points);
  if(bunting)anchor.add(bunting);
  return { keepsake,sparks,bunting };
}

function reveal(compact:boolean,anchor:THREE.Group) {
  const frame=batch(compact,blossomArch);
  const view=batch(compact,vista,true);
  const ring=batch(compact,sigil);
  const opening=new THREE.Group();
  opening.rotation.y=PI/2;
  opening.add(frame,view,ring);
  anchor.add(opening);
  return { opening,frame,view,ring,age:0 };
}

type Site = {
  anchor:THREE.Group;
  display?:ReturnType<typeof scene>;
  time:number;
};

function illuminate(object:Ornament | THREE.Points<THREE.BufferGeometry,THREE.ShaderMaterial>,
                    clock:number,daylight:number,motion:number,light:boolean) {
  const u=object.material.uniforms;
  u.clock.value=clock;
  u.motion.value=motion;
  u.daylight.value=daylight;
  if(u.light)u.light.value=light?1:0;
}

function release(root:THREE.Group) {
  root.traverse(child=>{
    if(child instanceof THREE.Mesh || child instanceof THREE.Points) {
      child.geometry.dispose();
      child.material.dispose();
    }
  });
  root.clear();
}

/** All geometry is local to a world-space anchor. The three sites share no
 * collision, physics or progress state with the rest of the world. */
export class PinkTrail {
  readonly group=new THREE.Group();
  private readonly sites:Site[]=[];
  private finale?:ReturnType<typeof reveal>;

  constructor(points:readonly {x:number;z:number}[],heightAt:(x:number,z:number)=>number,
              private readonly compact:boolean) {
    this.group.name='pink-trail';
    for(const {x,z} of points.slice(0,3)) {
      const anchor=new THREE.Group();
      anchor.position.set(x,heightAt(x,z),z);
      anchor.visible=false;
      this.group.add(anchor);
      this.sites.push({anchor,time:0});
    }
  }

  update(dt:number,feet:THREE.Vector3,step:number,reduced:boolean,night:number):void {
    // A save switch can roll progress back while the player is elsewhere.
    if(step!==3 && this.finale) {
      this.finale.opening.removeFromParent();
      release(this.finale.opening);
      this.finale=undefined;
    }
    const delta=reduced || !Number.isFinite(dt)?0:THREE.MathUtils.clamp(dt,0,.1);
    const motion=reduced?0:1, daylight=1-THREE.MathUtils.clamp(night,0,1);
    for(let i=0;i<this.sites.length;i++) {
      const site=this.sites[i], {anchor}=site;
      const current=step===i, open=i===2 && step===3;
      const reach=(current||open?53:i===2?46:26)+(anchor.visible?4:0);
      const distance=anchor.position.distanceToSquared(feet);
      anchor.visible=distance<reach*reach;
      if(!anchor.visible)continue;

      const {keepsake,sparks,bunting}=site.display??=scene(i,this.compact,anchor);
      site.time+=delta;
      const t=site.time, pulse=motion*sin(t*2.4);
      if(bunting)illuminate(bunting,t,daylight,motion,false);
      keepsake.visible=!open;
      if(!open) {
        illuminate(keepsake,t,daylight,motion,current);
        const lift=i===1?.042:i===2?1.964:1.77;
        keepsake.position.y=lift+pulse*(i===1?.034:.089);
        const yaw=i===1?PI:i===2?PI/2:1.895;
        keepsake.rotation.set(.061*pulse,yaw+motion*.096*cos(t*1.24),
          motion*(i===1?.044:.099)*sin(t*1.78),'YXZ');
      }
      const count=current||open?sparks.total:sparks.water;
      sparks.points.visible=count>0;
      if(count) {
        sparks.points.geometry.setDrawRange(0,count);
        illuminate(sparks.points,t,daylight,motion,current||open);
      }
      if(open) {
        // Do not even construct the hidden architecture until the third
        // keepsake is solved. No extra startup geometry or shader programs.
        const end=this.finale??=reveal(this.compact,anchor);
        end.age=reduced?1:Math.min(1,end.age+delta*1.24);
        const ease=1-(1-end.age)**3;
        end.opening.scale.y=.87+.13*ease;
        end.ring.rotation.y=motion*t*.213;
        end.view.material.uniforms.opacity.value=(.51+.49*ease)*(.16+.29*THREE.MathUtils.smoothstep(distance,1,13));
        illuminate(end.frame,t,daylight,motion,true);
        illuminate(end.view,t,daylight,motion,true);
        illuminate(end.ring,t,daylight,motion,true);
      }
    }
  }

  dispose():void {
    release(this.group);
    this.finale=undefined;
    this.sites.length=0;
  }
}

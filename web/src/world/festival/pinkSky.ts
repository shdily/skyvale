import * as THREE from 'three';

type Point = [number, number, number];
type Daylight = THREE.IUniform<number>;
const { sin, cos, PI } = Math;
const tau = 2 * PI;
const ivory = 0xfff1da, gold = 0xffce77, rose = 0xff628e, ink = 0x293567, azure = 0x69c6fa;
const festival = [0xff5989,0x72c4ff,0xffc459,0xfff1e7,0x599dff,0xd88bf9,0xff88bc];
const sun = new THREE.Vector3(-65,145.6,88.4).normalize();
const moon = new THREE.Vector3(.49,.47,-1).normalize();
const galacticPole = new THREE.Vector3(-.67,.658,.34).normalize();

// Repeatable skies, independent of the event and reward generators.
function sequence(seed: number) {
  return () => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 4294967296;
}

// A small periodic noise tile. Hardware filtering does the interpolation in
// the sky, so no ray marching or per-frame texture uploads are needed.
function clouds() {
  const random = sequence(187), size = 128;
  const pixels = new Uint8Array(size*size);
  for (let i=0;i<pixels.length;i++) pixels[i] = random()*256;
  const map = new THREE.DataTexture(pixels,size,size,THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Bake a ring of overlapping, softly lit billows once. The three weights
// (shadow, body, sunlit cap) are premultiplied so the thin edges filter
// cleanly against sky blue. One texture read per pixel during the day.
function cumulus() {
  const random=sequence(271), width=1024, height=128;
  const pixels=new Uint8ClampedArray(width*height*4);
  function puff(x:number,y:number,rx:number,ry:number,opacity:number,sweep=0) {
    const feather=Math.min(1.9,.15*Math.min(rx,ry));
    const reach=Math.sqrt(1+.5/feather);
    const left=Math.floor(x-rx*reach), right=Math.ceil(x+rx*reach);
    const extent=(ry+Math.abs(sweep))*reach;
    const bottom=Math.max(0,Math.floor(y-extent)), top=Math.min(height,Math.ceil(y+extent));
    for(let j=bottom;j<top;j++) {
      for(let i=left;i<right;i++) {
        const u=(i+.5-x)/rx, v=(j+.5-y-sweep*u)/ry, depth=1-v*v-u*u;
        const t=Math.min(1,.5+feather*depth);
        if(t<=0) continue;
        const a=t*t*(3-2*t)*opacity;
        const light=.66*v+.24*u+.42*Math.sqrt(Math.max(0,depth));
        const body=THREE.MathUtils.smoothstep(light,-.43,.62);
        const cap=THREE.MathUtils.smoothstep(light+.18*v,.42,.98);
        const k=4*(j*width+(i&(width-1)));
        pixels[k]=pixels[k]*(1-a)+255*a*(1-body);
        pixels[k+1]=pixels[k+1]*(1-a)+255*a*(body-cap);
        pixels[k+2]=pixels[k+2]*(1-a)+255*a*cap;
        pixels[k+3]=pixels[k+3]*(1-a)+255*a;
      }
    }
  }
  // Leave gaps along the two main sight lines (90 and 270 degrees).
  // The taller towers frame the procession from the sides.
  const banks=[[12,.65],[41,.06],[68,.93],[105,.35],[127,.59],[167,.22],
    [192,.73],[220,.08],[255,.51],[294,.92],[321,.32],[347,.72]];
  for(const [angle,rise] of banks) {
    const x=angle*width/360, y=19+random()*8+23*rise;
    const w=20+random()*19+10*rise, h=11+random()*7+22*rise;
    // A broad, flat base joins the lobes. Smaller lobes overlap the front
    // of the main tower and pick up reflected light from the horizon.
    puff(x,y,w,.39*h,.82);
    for(let j=-2;j<=2;j++) {
      const s=j*.37, r=(1-s*s)*(.68+.45*random());
      puff(x+w*s,y+.45*h*r,w*(.26+.13*random()),h*(.23+.44*r),.96);
    }
    for(let j=-1;j<=1;j++) {
      puff(x+w*(j*.47+.16*random()),y-.08*h,w*(.23+.16*random()),h*(.22+.17*random()),.56);
    }
    // High strands stay translucent and leave the upper sky for fireworks.
    const strand=x+w*random(), level=70+random()*32, slope=(rise-.5)*7;
    puff(strand,level,28+random()*41,1.8+random()*2.6,.105,slope);
    puff(strand-18,level+3,24+random()*18,1.6,.06,slope*.5);
  }
  const map=new THREE.DataTexture(new Uint8Array(pixels.buffer),width,height);
  map.wrapS=THREE.RepeatWrapping;
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

const domeVertex = /* glsl */ `
  varying vec3 ray;
  varying float longitude;
  void main() {
    ray = position;
    longitude=uv.x;
    gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position,1.)).xyww;
  }
`;

const weather = /* glsl */ `
  uniform sampler2D cloudMap;
  uniform float clock, daylight;
  uniform vec3 sun;
  float vapour(vec2 p) {
    vec2 q=floor(p), t=fract(p);
    return texture2D(cloudMap,(q+t*t*(3.-2.*t)+.5)/128.).r;
  }
`;
const domeFragment = weather + /* glsl */ `
  uniform vec3 luna, pole;
  uniform sampler2D billows;
  varying vec3 ray;
  varying float longitude;
  vec3 clearSky(vec3 d) {
    float h=d.y, alignment=dot(d,sun);
    float facing=.5+.5*alignment;
    vec3 pearl=mix(vec3(1.35,.49,.76),vec3(1.73,.84,.82),facing);
    vec3 rgb=mix(pearl,vec3(.217,.56,1.03),smoothstep(-.012,.254,h));
    rgb=mix(rgb,vec3(.117,.306,.748),smoothstep(.18,.91,h));
    float r2=max(0.,2.-2.*alignment);
    float halo=1./(1.+20.*r2);
    rgb+=vec3(.32,.224,.115)*halo+vec3(.31,.231,.125)*halo*halo;
    rgb=mix(rgb,vec3(4.1,3.27,2.3),1.-smoothstep(.00087,.00118,r2));

    if (h<.65) {
      vec4 cloud=texture2D(billows,vec2(longitude+.00035*clock,.094+1.25*h));
      vec3 shade=mix(vec3(.45,.41,.73),vec3(.83,.62,.92),facing);
      vec3 cap=mix(vec3(2.15,1.95,1.93),vec3(2.64,2.25,1.84),facing);
      vec3 light=shade*cloud.r+vec3(1.34,1.17,1.42)*cloud.g+cap*cloud.b;
      float air=1.-.8*smoothstep(.12,.36,h)*(1.-smoothstep(.055,.30,abs(d.x)));
      rgb+=air*(light-rgb*cloud.a);
    }
    return rgb;
  }

  vec3 nightSky(vec3 d) {
    float h=d.y;
    float east=.5+.5*sin(3.6*d.x+1.8*d.z);
    // Scene-linear pigments. Keep the warm afterglow below the roofline;
    // the fireworks are seen against sapphire in both camera directions.
    vec3 rim=mix(vec3(.49,.083,.147),vec3(.61,.155,.061),east);
    vec3 plum=mix(vec3(.108,.019,.154),vec3(.063,.018,.127),east);
    vec3 blue=mix(vec3(.018,.012,.084),vec3(.009,.014,.092),east);
    vec3 rgb=mix(rim,plum,smoothstep(-.026,.129,h));
    rgb=mix(rgb,blue,smoothstep(.061,.255,h));
    rgb=mix(rgb,vec3(.0038,.0042,.022),smoothstep(.228,.80,h));

    // A stationary great circle shared with the denser, fainter stars.
    // Sheared noise breaks the core into separate strands of violet dust.
    float moonlight=1.-smoothstep(0.,.68,daylight);
    float latitude=dot(d,pole);
    if (moonlight>0. && h>.076 && abs(latitude)<.26) {
      vec2 p=vec2(9.*dot(d,vec3(.74,.61,.28)),19.*latitude);
      float knot=vapour(p*.63);
      float dust=.66*vapour(1.91*p+knot)+.34*vapour(6.4*p-knot);
      float lane=abs(latitude+.092*(knot-.5)+.033*(dust-.5));
      float veil=1.-smoothstep(.015,.192,lane);
      float core=1.-smoothstep(.004,.071,lane);
      float haze=smoothstep(.076,.28,h)*(.21+.79*smoothstep(.24,.8,dust));
      rgb+=moonlight*haze*(vec3(.023,.005,.052)*veil+vec3(.047,.021,.084)*core);
    }
    // Low rolling banks have a narrow peach upper edge. Higher, thinner
    // clouds drift across the star field while the lower hemisphere stays full.
    if (h<.43) {
      vec2 p=d.xz*vec2(13.,11.)/(.67+abs(h))+vec2(.052*clock,10.*h);
      float n=.49*vapour(p)+.29*vapour(2.27*p+7.)+
              .16*vapour(5.3*p-.063*clock)+.06*vapour(11.6*p);
      float crest=.008+.40*(n-.5)+.029*sin(11.*d.x+8.*d.z)-h;
      vec3 cloud=mix(vec3(.019,.013,.066),vec3(.110,.054,.184),n);
      cloud=mix(cloud,vec3(.39,.087,.141),1.-smoothstep(0.,.043,crest));
      rgb=mix(rgb,cloud,smoothstep(-.016,.013,crest));
      float wisp=smoothstep(.611,.756,n)*smoothstep(.026,.106,h)*(1.-smoothstep(.19,.43,h));
      rgb=mix(rgb,vec3(.114,.048,.198),.49*wisp);
    }
    // Pearl moon, luminous limb and an offset band of lunar maria.
    vec3 v=d-luna;
    float r=length(v);
    float limb=abs(r-.047);
    rgb+=moonlight*vec3(1.,.76,.55)*(.051*exp(-limb*19.)+.18*exp(-limb*105.));
    if (moonlight>0. && r<.051) {
      vec2 p=v.xy/.047;
      float fleck=vapour(4.*p+16.)*.65+vapour(9.*p)*.35;
      vec3 face=mix(vec3(1.68,1.46,1.03),vec3(.94,.90,.97),smoothstep(.24,.74,fleck+.19*p.x));
      rgb=mix(rgb,face,moonlight*(1.-smoothstep(.045,.048,r)));
    }
    return rgb;
  }
  void main() {
    vec3 d=normalize(ray), rgb=vec3(0.);
    if (daylight<1.) rgb=nightSky(d);
    if (daylight>0.) rgb=mix(rgb,clearSky(d),daylight);
    gl_FragColor=vec4(rgb,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function stars(compact: boolean, clock: THREE.IUniform<number>, daylight:Daylight) {
  const random=sequence(76), xyz:number[]=[], specs:number[]=[];
  const side=new THREE.Vector3(galacticPole.z,0,-galacticPole.x).normalize();
  const arc=new THREE.Vector3().crossVectors(galacticPole,side);
  const point=new THREE.Vector3();
  const fieldCount=compact?1350:2350;
  for(let i=0;i<fieldCount+(compact?360:620);i++) {
    const dust=i>=fieldCount;
    if(dust) {
      const t=random()*PI;
      point.copy(side).multiplyScalar(cos(t)).addScaledVector(arc,sin(t))
        .addScaledVector(galacticPole,.105*(random()-random())).normalize();
    } else {
      const a=random()*tau, h=.074+.925*random(), l=Math.sqrt(1-h*h);
      point.set(l*sin(a),h,l*cos(a));
    }
    if (point.y<.074 || point.dot(moon)>.998) continue;
    xyz.push(point.x,point.y,point.z);
    specs.push(random()*tau,dust ? .34*random() : random()**5,random());
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('spec',new THREE.Float32BufferAttribute(specs,3));
  const material=new THREE.ShaderMaterial({
    uniforms:{clock,daylight},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:/* glsl */ `
      uniform float clock,daylight;
      attribute vec3 spec;
      varying vec3 tint;
      void main() {
        if (daylight>=.68) {
          gl_Position=vec4(2.,2.,2.,1.);
          gl_PointSize=1.;
          tint=vec3(0.);
          return;
        }
        gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
        gl_PointSize=1.65+spec.y*3.4+step(.935,spec.y)*4.2;
        tint=mix(vec3(.54,.74,1.),vec3(1.,.83,.60),spec.z);
        float pulse=1.+(.095+.27*spec.y)*sin(clock*(.6+spec.z)+spec.x);
        tint*=smoothstep(.074,.26,position.y)*(.36+.81*spec.y)*pulse*(1.-smoothstep(0.,.68,daylight));
      }
    `,
    fragmentShader:/* glsl */ `
      varying vec3 tint;
      void main(){
        vec2 q=abs(gl_PointCoord*2.-1.);
        float core=1.-smoothstep(.055,.63,length(q));
        float flare=(1.-smoothstep(.04,.16,min(q.x,q.y)))*(1.-length(q));
        gl_FragColor=vec4(tint,min(1.,core+.61*max(0.,flare)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const field=new THREE.Points(geometry,material);
  field.frustumCulled=false;
  field.renderOrder=-20;
  return field;
}

// Keep the cloud bank outside the city so the skyline can sink into it
// without washing out the nearer streets, dancers or fireworks.
function cloudBank(map:THREE.DataTexture,clock:THREE.IUniform<number>,daylight:Daylight) {
  const geometry=new THREE.CylinderGeometry(121,121,64,80,1,true);
  geometry.translate(0,-19,12);
  const material=new THREE.ShaderMaterial({
    uniforms:{cloudMap:{value:map},clock,daylight,sun:{value:sun}},side:THREE.BackSide,transparent:true,depthWrite:false,
    vertexShader:/* glsl */ `
      uniform vec3 sun;
      varying vec2 horizon;
      varying float facing;
      void main(){
        horizon=vec2(uv.x,position.y);
        facing=.5+.5*dot(normalize(vec2(position.x,position.z-12.)),sun.xz);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:weather + /* glsl */ `
      varying vec2 horizon;
      varying float facing;
      void main(){
        float y=horizon.y;
        vec4 bank=vec4(0.);
        if (daylight<1.) {
          vec2 p=vec2(128.*horizon.x+.13*clock,.21*y);
          float n=.57*vapour(p)+.26*vapour(2.*p-.11*clock)+.12*vapour(4.*p)+.05*vapour(8.*p);
          float crest=y-15.*n+5.;
          vec3 lit=mix(vec3(.019,.013,.066),vec3(.116,.052,.183),n);
          lit=mix(lit,vec3(.38,.089,.156),smoothstep(-2.9,.31,crest));
          bank=vec4(lit,1.-smoothstep(-.74,.65,crest));
        }
        if (daylight>0.) {
          // A single height per direction keeps the low bank continuous.
          float x=128.*horizon.x+.05*clock;
          float n=.72*vapour(vec2(x,5.3))+.28*vapour(vec2(2.*x,9.4));
          float crest=y-11.*n+3.;
          vec3 shade=mix(vec3(.58,.47,.82),vec3(1.11,.68,.96),.54*n+.46*facing);
          vec3 pearl=mix(vec3(1.81,1.45,1.68),vec3(2.5,2.15,1.87),facing);
          vec3 lit=mix(shade,pearl,smoothstep(-5.,.25,crest));
          float mist=.23*(1.-smoothstep(0.,12.9,y));
          bank=mix(bank,vec4(lit,max(mist,1.-smoothstep(-2.1,1.1,crest))),daylight);
        }
        gl_FragColor=vec4(bank.rgb,bank.a*smoothstep(-51.,-32.,y));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const band=new THREE.Mesh(geometry,material);
  band.renderOrder=-10;
  return band;
}

// Painted surfaces are batched by motion. The tiny roofs and trim keep
// their colour at twilight without one light or material per ornament.
class Paint {
  private readonly xyz:number[]=[];
  private readonly rgb:number[]=[];
  private readonly indices:number[]=[];
  private readonly color=new THREE.Color();
  vertex([x,y,z]:Point,ink:number,gain=1) {
    const c=this.color.setHex(ink);
    this.xyz.push(x,y,z);
    this.rgb.push(c.r*gain,c.g*gain,c.b*gain);
    return this.xyz.length/3-1;
  }
  face(ink:number,a:Point,b:Point,c:Point,d?:Point,gain=1) {
    const i=this.vertex(a,ink,gain);
    this.vertex(b,ink,gain); this.vertex(c,ink,gain);
    this.indices.push(i,i+1,i+2);
    if (d) {
      this.vertex(d,ink,gain);
      this.indices.push(i,i+2,i+3);
    }
  }
  turn(x:number,z:number,n:number,profile:readonly [number,number,number][],depth=1) {
    for(let j=1;j<profile.length;j++) {
      const [y,r]=profile[j-1], [h,R,c]=profile[j];
      const first=this.xyz.length/3;
      for(let i=0;i<n;i++){
        const t=tau*i/n,u=sin(t),v=cos(t),light=.78+.22*cos(t+.6);
        this.vertex([x+r*u,y,z+r*depth*v],c,.87*light);
        this.vertex([x+R*u,h,z+R*depth*v],c,light);
        const a=first+2*i,b=first+2*((i+1)%n);
        if(r)this.indices.push(a,b,b+1);
        if(R)this.indices.push(a,b+1,a+1);
      }
    }
  }
  bead(x:number,y:number,z:number,r:number,h:number,c:number,n=10) {
    this.turn(x,z,n,[[y-h,0,c],[y-.55*h,.87*r,c],[y,r,c],[y+.55*h,.87*r,c],[y+h,0,c]]);
  }
  geometry() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    g.setIndex(this.indices);
    return g;
  }
}

function distantIsles(compact:boolean) {
  const m=new Paint(), random=sequence(980);
  // A complete ring extends behind the player and below the floor.
  const n=compact?96:152;
  for (let i=0;i<n;i++) {
    const t=tau*i/n,r=162+32*random(), h=4+random()**2*21;
    const edge=(offset:number,y:number,R=r):Point=>[sin(t+offset*tau/n)*R,y,12+cos(t+offset*tau/n)*R];
    const c= i%2 ? 0x4c397b : 0x42336c;
    m.face(c,edge(-.66,-40),edge(.66,-40),edge(.66,h),edge(-.66,h));
    m.face(0x935994,edge(-.85,h),edge(.85,h),edge(0,h+3));
    for(let j=1;j<h-1;j+=2.8) if(random()<.56) {
      m.face(0xffdbb6,edge(-.22,j,r-1),edge(-.09,j,r-1),edge(-.09,j+1,r-1),edge(-.22,j+1,r-1));
    }
  }
  const count=compact?13:19;
  for(let i=0;i<count;i++) {
    const a=tau*(i+.27)/count, d=139+random()*33, x=d*sin(a), z=12+d*cos(a);
    if(z<0 && Math.abs(x)<38) continue;
    const y=9+random()*22, r=7+random()*9;
    m.turn(x,z,9,[[y-1.54*r,0,ink],[y-.79*r,.61*r,0x3e3169],[y-.18*r,.92*r,0x504183],
      [y-.11*r,r,0x77509c],[y,r*.96,0x7267af],[y+.03*r,0,0x9782bf]]);
    m.turn(x+r*.72,z+.6*r,6,[[y-1.15*r,0,ink],[y-.83*r,.16*r,0x574681],[y-.8*r,0,0x9171b3]]);
    for(let j=-1;j<=1;j++) {
      const X=x+j*.49*r,Z=z-.22*r*Math.abs(j), w=j ? r*.17 : r*.26;
      const tiers=j?1:2+i%3;
      let base=y;
      for(let k=0;k<tiers;k++){
        const s=w*(1-.11*k);
        m.turn(X,Z,6,[[base,.63*s,ink],[base+s*.49,.63*s,0x766ab0],
          [base+s*.68,.63*s,0xffc69a],[base+s*.71,s,0x685992],
          [base+s*.80,1.09*s,0xeebab6],[base+s*1.23,k+1===tiers?0:.43*s,0x8272b9]]);
        base+=s;
      }
      if(!j)m.turn(X,Z,6,[[base,w*.085,ink],[base+1.2*w,0,gold]]);
    }
  }
  return m.geometry();
}

function swallow() {
  const m=new Paint();
  for(const s of [-1,1]) {
    const shoulder:Point=[s*.09,.17,.09], hip:Point=[s*.09,-.19,.06];
    // A raised spar divides each swept wing into pleated feather panels.
    const elbow:Point=[s*.56,.38,.02], tip:Point=[s*1.08,.52,-.13];
    m.face(ink,shoulder,elbow,tip);
    m.face(gold,shoulder,tip,[s*1.02,.46,-.12]);
    const tips:Point[]=[tip,[s*.83,.12,-.08],[s*.61,-.045,-.07],[s*.38,-.18,-.02],hip];
    for(let j=0;j<4;j++) {
      const a=tips[j], b=tips[j+1], c=[azure,0x5898ed,0x415ba7,rose][j];
      const p:Point=[a[0]*.79,a[1]*.79+.042,a[2]*.8+.045];
      const q:Point=[b[0]*.79,b[1]*.79+.042,b[2]*.8+.045];
      m.face(c,shoulder,p,q);
      m.face(j%2 ? ivory : gold,p,a,b,q);
      m.face(ink,p,[s*.98*a[0],a[1]-.082,a[2]],[a[0],a[1],a[2]+.004]);
    }
    m.face(ink,hip,[s*.43,-.88,-.09],[0,-.42,.015],[0,-.14,.03]);
    m.face(azure,hip,[s*.38,-.78,-.045],[s*.13,-.41,.045]);
    m.face(rose,[s*.18,.26,.092],[s*.58,.39,.038],[s*.31,.245,.084]);
    m.bead(s*.085,.315,.124,.029,.033,ink,7);
    m.bead(s*.085,.329,.146,.011,.012,ivory,6);
  }
  m.turn(0,.08,12,[[-.43,0,ink],[-.15,.11,ivory],[.15,.16,ivory],[.23,.145,rose],
    [.34,.122,ink],[.40,.087,azure],[.44,0,ink]],.68);
  m.face(gold,[-.06,.34,.167],[.06,.34,.167],[0,.475,.22]);
  return m.geometry();
}

function carp() {
  const m=new Paint();
  // Hollow brocade windsock with a round, wired mouth and overlapping scales.
  m.turn(0,0,18,[[-.79,.097,gold],[-.72,.135,gold],[-.32,.262,rose],
    [.08,.327,0xff6844],[.34,.311,ivory],[.58,.272,rose],[.68,.24,0xff8958],
    [.72,.265,ivory],[.79,.255,gold],[.79,.19,gold],[.68,.185,0x991e4a],[.59,0,ink]],.77);
  const radii=[.147,.19,.235,.274,.302,.33];
  for(let j=1;j<radii.length;j++) {
    const h=-.70+.157*j;
    const point=(i:number,y:number,r:number):Point=>{
      const a=(i+(j%2)*.5)*tau/12;
      return [r*sin(a),y,.77*r*cos(a)];
    };
    for(let i=0;i<12;i++) {
      const c=(i+2*j)%4===1 ? ivory : j%2 ? 0xff9862 : 0xe83255;
      const p=point(i,h,radii[j]+.02), q=point(i+1,h,radii[j]+.02);
      const a=point(i+.5,h-.141,radii[j-1]+.027);
      m.face(c,p,q,a);
      m.face(gold,p,a,point(i+.5,h-.177,radii[j-1]+.024));
    }
  }
  for(const s of [-1,1]){
    m.bead(s*.169,.447,.189,.092,.105,ivory);
    m.bead(s*.171,.453,.249,.071,.075,ink);
    m.bead(s*.145,.479,.304,.023,.023,ivory,7);
    const gill:Point=[s*.254,.238,.06], fin:Point=[s*.555,-.24,-.04];
    m.face(0xe83b55,gill,[s*.51,.049,.018],fin,[s*.21,-.08,.025]);
    m.face(gold,gill,fin,[s*.38,-.032,.042]);
    const end:Point=[s*.39,-1.17,.026];
    m.face(rose,[s*.102,-.71,0],end,[0,-1.02,.02],[0,-.724,0]);
    m.face(gold,[s*.073,-.72,.012],end,[s*.184,-1.063,.035]);
    m.face(ivory,[s*.096,-.768,.024],[s*.231,-1.052,.044],[s*.119,-.99,.049]);
  }
  return m.geometry();
}

function paperLight() {
  const m=new Paint();
  m.turn(0,0,10,[[-.52,.135,ink],[-.49,.234,gold],[-.45,.232,0xb34739],[-.32,.308,0xff9447],
    [.01,.392,0xffed93],[.37,.402,0xff7738],[.48,.34,0xff5834],[.54,.257,gold],[.56,0,0xd84143]]);
  m.bead(0,-.453,0,.14,.144,0xfff2a6,8);
  for(let i=0;i<6;i++){
    const a=tau*i/6;
    const p=(t:number,r:number,y:number):Point=>[sin(t)*r,y,cos(t)*r];
    m.face(0xffd277,p(a,.242,-.46),p(a+.048,.242,-.46),p(a+.048,.408,.33),p(a,.408,.33));
  }
  return m.geometry();
}

function balloon(count:number,compact:boolean,daylight:Daylight) {
  const profile=[[0,-.671],[.048,-.668],[.023,-.61],[.044,-.582],[.068,-.538],[.198,-.421],
    [.318,-.28],[.411,-.12],[.46,.044],[.457,.19],[.413,.326],[.343,.43],
    [.24,.511],[.146,.55],[.072,.566],[0,.57]];
  const shell=new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),compact?14:20);
  // A single front surface gives a clear lacquer rim and coloured transmission
  // without a second refraction pass or an opaque depth shell around each knot.
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{daylight},
    vertexShader:/* glsl */ `
      uniform float daylight;
      varying vec3 n,eye,tint;
      void main(){
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        n=normalMatrix*mat3(instanceMatrix)*normal;
        tint=mix(instanceColor,vec3(1.,.915,.936),.085*daylight);
        eye=-p.xyz;
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:/* glsl */ `
      varying vec3 n,eye,tint;
      void main(){
        vec3 N=normalize(n), V=normalize(eye);
        float facing=clamp(dot(N,V),0.,1.);
        float rim=(1.-facing)*(1.-facing);
        vec3 R=reflect(-V,N);
        float lamp=pow(max(0.,dot(R,normalize(vec3(-.58,.74,.37)))),24.);
        float glint=pow(max(0.,dot(R,normalize(vec3(.48,.59,.64)))),110.);
        float bounce=smoothstep(.19,.92,-N.y);
        vec3 c=tint*(.86+.39*N.y+.16*R.x+.45*rim);
        // A thin warm silhouette and two reflected lamps on dyed silk.
        float gilt=1.-smoothstep(.105,.34,facing);
        c+=vec3(1.,.52,.19)*(.105*bounce)+vec3(.042,.026,.105)*rim;
        c=mix(c,vec3(1.48,1.01,.42),gilt*(.8+.16*N.y));
        c+=vec3(1.57,1.24,.91)*lamp+vec3(.97,1.,1.28)*glint;
        gl_FragColor=vec4(c,min(.99,.87+.12*rim+.19*lamp+.18*glint));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new THREE.InstancedMesh(shell,material,count);
  mesh.renderOrder=4;
  return mesh;
}

// One strip topology for gold kite lines, flying silk and balloon tethers.
// Only endpoints and wind parameters cross the CPU/GPU boundary. The bow
// is zero at both attachments, including when a bouquet leaves its reel.
class Streamers {
  readonly mesh:THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial>;
  private readonly data:THREE.InstancedInterleavedBuffer;
  private readonly color=new THREE.Color();
  private count=0;

  constructor(limit:number,compact:boolean,clock:THREE.IUniform<number>,daylight:Daylight){
    const geometry=new THREE.InstancedBufferGeometry();
    const sheet=new THREE.PlaneGeometry(2,1,1,compact?16:24);
    geometry.setIndex(sheet.index);
    geometry.setAttribute('position',sheet.attributes.position);
    geometry.setAttribute('uv',sheet.attributes.uv);
    this.data=new THREE.InstancedInterleavedBuffer(new Float32Array(limit*14),14,1);
    this.data.setUsage(THREE.DynamicDrawUsage);
    for(const [name,offset,size] of [['startAt',0,4],['endAt',4,4],['bend',8,3],['dye',11,3]] as const) {
      geometry.setAttribute(name,new THREE.InterleavedBufferAttribute(this.data,size,offset));
    }
    const material=new THREE.ShaderMaterial({
      side:THREE.DoubleSide,uniforms:{clock,daylight},
      vertexShader:/* glsl */ `
        uniform float clock,daylight;
        attribute vec4 startAt,endAt;
        attribute vec3 bend,dye;
        varying vec3 silk;
        varying float edge;
        void main(){
          float t=uv.y;
          float pulse=clock*2.43+bend.z-9.*t;
          vec3 wind=vec3(bend.x*(.48+.52*sin(pulse)), -bend.y, bend.x*.64*cos(pulse*.87));
          vec3 p=mix(startAt.xyz,endAt.xyz,t)+wind*(4.*t*(1.-t));
          vec3 path=endAt.xyz-startAt.xyz+wind*(4.-8.*t);
          vec4 view=modelViewMatrix*vec4(p,1.);
          vec2 along=(modelViewMatrix*vec4(path,0.)).xy;
          vec2 across=normalize(vec2(-along.y,along.x)+vec2(.00001,0.));
          float width=mix(startAt.w,endAt.w,t);
          float twist=cos(.71*pulse+3.*t);
          view.xy+=across*position.x*max(width*(.51+.49*abs(twist)),-.00030*view.z);
          gl_Position=projectionMatrix*view;
          edge=position.x;
          float cloth=smoothstep(.016,.046,startAt.w);
          vec3 pigment=mix(dye,vec3(1.,.886,.913),daylight*.12*cloth);
          silk=pigment*(.83+.29*twist+.15*position.x+(.49-.21*daylight)*cloth);
        }
      `,
      fragmentShader:/* glsl */ `
        varying vec3 silk;
        varying float edge;
        void main(){
          gl_FragColor=vec4(mix(silk,vec3(1.65,1.02,.39),.83*smoothstep(.65,.94,abs(edge))),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.mesh=new THREE.Mesh(geometry,material);
    this.mesh.frustumCulled=false;
  }

  line(a:THREE.Vector3,b:THREE.Vector3,color:number,r:number,end:number,wind:number,sag:number,phase:number) {
    const p=this.data.array,i=14*this.count++,c=this.color.setHex(color);
    p[i]=a.x; p[i+1]=a.y; p[i+2]=a.z; p[i+3]=r;
    p[i+4]=b.x; p[i+5]=b.y; p[i+6]=b.z; p[i+7]=end;
    p[i+8]=wind; p[i+9]=sag; p[i+10]=phase;
    p[i+11]=c.r; p[i+12]=c.g; p[i+13]=c.b;
  }
  commit(){
    this.mesh.geometry.instanceCount=this.count;
    this.data.needsUpdate=true;
    this.count=0;
  }
}

function glow(lanterns:THREE.InstancedMesh,daylight:Daylight) {
  const mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(2.8,2.8),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{daylight},
    vertexShader:/* glsl */ `
      uniform float daylight;
      varying vec2 coords;
      void main(){
        if (daylight>=.94) {
          gl_Position=vec4(2.,2.,2.,1.);
          coords=vec2(0.);
          return;
        }
        vec4 p=modelViewMatrix*instanceMatrix[3];
        p.xy+=position.xy*length(instanceMatrix[0].xyz);
        coords=uv-.5;
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:/* glsl */ `
      uniform float daylight;
      varying vec2 coords;
      void main(){
        float r=dot(coords,coords);
        gl_FragColor=vec4(1.,.34,.067,.42*exp(-25.*r)*(1.-smoothstep(.03,.94,daylight)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }),lanterns.count);
  mesh.instanceMatrix=lanterns.instanceMatrix;
  mesh.renderOrder=3;
  return mesh;
}

function paint(gain=1) {
  return new THREE.MeshBasicMaterial({
    color:new THREE.Color().setScalar(gain),vertexColors:true,fog:false,side:THREE.DoubleSide,
  });
}

// The ends of the open central street remain unobstructed. The close pair
// bracket the approach from the south, with smaller pairs above the roofs.
const flights=[
  [-9,9.6,62,1.74],[10,10.4,60,1.68],[-14,14.7,21,1.98],[11.4,10.3,4,1.45],
  [-16,17,-7,2.13],[21,21,-32,2.36],[-34,31,32,2.75],[38,26,76,2.36],
  [26,24,15,2.42],[-27,29,-43,2.62],[44,34,-12,2.69],[-22,21,72,2.1],
] as const;
const bouquets=[
  [-8.4,-28],[8.4,-28],[-8.7,-17],[8.7,-17],[-10.2,-5],[10.2,-5],
  [-7.7,69],[7.7,69],[-11.2,37],[11.2,37],[-13.65,12],[13.65,12],
] as const;

type Envelope={
  at:THREE.Vector3;
  color:THREE.Color;
  radius:number;
  tilt:number;
  distance:number;
};

function reel(m:Paint,x:number,z:number) {
  m.turn(x,z,7,[[.02,.18,ink],[.14,.18,ink],[.17,.12,gold],[.39,.065,rose],
    [1.38,.047,0xa23d64],[1.43,.115,gold],[1.52,.065,ink],[1.56,0,gold]]);
  m.bead(x,1.56,z,.104,.138,gold,8);
}

export class PinkSky {
  readonly group=new THREE.Group();
  private readonly clock={value:0};
  private readonly daylight:Daylight={value:1};
  private readonly skyline=paint();
  private readonly cloudMap=clouds();
  private readonly billows=cumulus();
  private readonly birds:THREE.InstancedMesh;
  private readonly fish:THREE.InstancedMesh;
  private readonly balloons:THREE.InstancedMesh;
  private readonly lanterns:THREE.InstancedMesh;
  private readonly ribbons:Streamers;
  private readonly lights:{x:number;y:number;z:number;phase:number;radius:number}[]=[];
  private readonly envelopes:Envelope[]=[];
  private readonly order:Envelope[]=[];
  private readonly matrix=new THREE.Object3D();
  private readonly start=new THREE.Vector3();
  private readonly end=new THREE.Vector3();
  private readonly knot=new THREE.Vector3();
  private readonly bunchSize:number;
  private elapsed=-1;
  private closed=false;

  constructor(compact:boolean) {
    this.group.name='pink-sky';
    const dome=new THREE.Mesh(new THREE.SphereGeometry(1,32,18),new THREE.ShaderMaterial({
      uniforms:{clock:this.clock,daylight:this.daylight,cloudMap:{value:this.cloudMap},billows:{value:this.billows},
        luna:{value:moon},pole:{value:galacticPole},sun:{value:sun}},
      vertexShader:domeVertex,fragmentShader:domeFragment,side:THREE.BackSide,depthWrite:false,
    }));
    dome.frustumCulled=false;
    dome.renderOrder=1000;
    const kites=compact?8:flights.length;
    this.birds=new THREE.InstancedMesh(swallow(),paint(1.42),kites/2);
    this.fish=new THREE.InstancedMesh(carp(),paint(1.31),kites/2);
    this.bunchSize=compact?5:7;
    const count=bouquets.length*this.bunchSize;
    this.balloons=balloon(count,compact,this.daylight);
    for(let i=0;i<count;i++){
      const obj={at:new THREE.Vector3(),color:new THREE.Color(festival[(i*3+1)%festival.length]),
        radius:.73+.12*sin(i*14.7),tilt:0,distance:0};
      this.envelopes.push(obj);
      this.order.push(obj);
    }
    this.ribbons=new Streamers(kites*3+count+bouquets.length*3,compact,this.clock,this.daylight);
    const fixtures=new Paint();
    for(let i=0;i<kites;i++) reel(fixtures,flights[i][0],flights[i][2]+3.7);
    for(const [x,z] of bouquets) reel(fixtures,x,z);
    const random=sequence(837);
    for(let i=0;i<(compact?44:76);i++){
      const low=i%3===0, sign=i%2===0?1:-1;
      const z=low?random()*87-16:random()*149-62;
      this.lights.push({
        x:sign*(low?8+random()*9:18+random()*53),
        y:low?5+random()*6:14+random()**1.5*41,
        z:Math.abs(z-52)<7 ? z-15 : z,
        radius:(low ? .57 : .75)+random()*.5, phase:random()*tau,
      });
    }
    this.lanterns=new THREE.InstancedMesh(paperLight(),paint(),this.lights.length);
    const bloom=glow(this.lanterns,this.daylight);
    this.group.add(dome,stars(compact,this.clock,this.daylight),cloudBank(this.cloudMap,this.clock,this.daylight),
      new THREE.Mesh(distantIsles(compact),this.skyline),
      new THREE.Mesh(fixtures.geometry(),paint()),this.birds,this.fish,this.balloons,
      this.lanterns,bloom,this.ribbons.mesh);
    for(const mesh of [this.birds,this.fish,this.balloons,this.lanterns,bloom]) {
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    this.setDaylight(1);
    this.update(0,this.group.position,false);
    this.balloons.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  }

  // The city controls the transition. Neither a release nor reduced motion
  // changes the player's choice of day or night.
  setDaylight(amount:number):void {
    if (this.closed || !Number.isFinite(amount)) return;
    const day=THREE.MathUtils.clamp(amount,0,1);
    this.daylight.value=day;
    // Lift the distant violet silhouettes into lavender via the existing
    // diffuse uniform. The lower edge fades into the pearl mist.
    this.skyline.color.setRGB(1+2*day,1+2.45*day,1+1.04*day);
  }

  private flyKites(time:number) {
    const {matrix:rig,start,end,ribbons}=this;
    for(let i=0;i<this.birds.count+this.fish.count;i++) {
      const [x,y,z,size]=flights[i], side=Math.sign(x), phase=1.83*i;
      const gust=time*(.71+.03*(i%4))+phase;
      const fish=i%4===1 || i%4===2;
      rig.position.set(x+side*(.86+.99*sin(gust)),y+.65*sin(.8*gust)+.13*cos(gust*2.4),z+.94*cos(gust));
      rig.rotation.set(-.24+.13*sin(gust*1.29),-.33*side+.37*sin(gust*.71),
        (fish ? -.66*side : 0)+.22*sin(1.12*gust),'YXZ');
      rig.scale.setScalar(size);
      rig.updateMatrix();
      (fish ? this.fish : this.birds).setMatrixAt(i>>1,rig.matrix);
      start.set(x,1.56,z+3.7);
      end.set(0,.04,fish ? .23 : .19).applyMatrix4(rig.matrix);
      ribbons.line(start,end,ivory,.011,.008,.12*side,.56,phase);
      for(let s=-1;s<=1;s+=2) {
        if(fish) start.set(s*.39,-1.17,.026);
        else start.set(s*.43,-.88,-.09);
        start.applyMatrix4(rig.matrix);
        end.copy(start);
        end.x+=side*size*(.98+.64*sin(gust-1.1+s*.43));
        end.y-=size*(2.33+.27*s+.21*sin(gust+.3));
        end.z+=size*(.72+.39*cos(gust+s));
        ribbons.line(start,end,fish ? (s<0?rose:gold) : (s<0?azure:rose),size*.074,size*.024,.41*size*side,.21,phase+.58*s);
      }
    }
    this.birds.instanceMatrix.needsUpdate=this.fish.instanceMatrix.needsUpdate=true;
  }

  private flyLights(time:number) {
    const rig=this.matrix;
    for(let i=0;i<this.lights.length;i++) {
      const light=this.lights[i], wind=time*.51+light.phase;
      // Loft the high lanterns slowly into the sky. Low lanterns in the
      // procession stay near the balconies, clear of the street below.
      const arch=i%3===0 ? 0 : 6*(1-cos(time*.089+light.phase));
      rig.position.set(light.x+1.12*sin(wind), light.y+arch+.56*cos(.73*wind), light.z+.94*cos(wind));
      rig.rotation.set(.16*sin(wind),.27*wind,.19*cos(1.2*wind));
      rig.scale.setScalar(light.radius*(1+.024*sin(wind*4.1)));
      rig.updateMatrix();
      this.lanterns.setMatrixAt(i,rig.matrix);
    }
    this.lanterns.instanceMatrix.needsUpdate=true;
  }

  private floatBalloons(time:number,feet:THREE.Vector3) {
    const {matrix:rig,start,end,knot,ribbons,bunchSize}=this;
    for(let b=0;b<bouquets.length;b++) {
      const [x,z]=bouquets[b], side=Math.sign(x), phase=b*2.39;
      // Release the six bouquets beside the palace in waves. The free
      // knots fan away from the centre of the coronation fireworks.
      const t=b<6 ? Math.max(0,this.elapsed-b*.18) : 0;
      const lift=3.6*(t+.62*Math.expm1(-t/.62));
      // Never pay out more trailing silk than the knot has climbed.
      const unfurl=Math.min(THREE.MathUtils.smoothstep(t,0,1.9),lift/5.3);
      const wind=time*.94+phase;
      knot.set(x+side*(.32+.21*sin(wind)+lift*.41),2.21+lift+.11*sin(.81*wind),z+.24*cos(wind)-lift*.24);
      if (!t) ribbons.line(start.set(x,1.56,z),knot,gold,.015,.016,.04,.06,phase);
      for(let i=0;i<bunchSize;i++) {
        const obj=this.envelopes[b*bunchSize+i], a=phase+i*tau/(bunchSize-1)+.17*sin(wind);
        const spread=i ? .84+.12*(i%2)+unfurl*.086*lift : 0;
        const lean=.12*sin(wind+.43*i);
        obj.at.set(knot.x+spread*sin(a)+lean+.13*side,
          knot.y+(i?1.42+.39*(i%2):2.50)+.12*cos(i+wind)+lift*.05*cos(phase+i),
          knot.z+spread*cos(a)+.08*cos(wind+i));
        obj.tilt=-.21*sin(a)-lean;
        obj.distance=feet.distanceToSquared(obj.at);
        const neck=.661*obj.radius;
        end.set(obj.at.x+neck*sin(obj.tilt),obj.at.y-neck*cos(obj.tilt),obj.at.z);
        ribbons.line(knot,end,ivory,.009,.006,.07,.04,a);
      }
      for(let s=-1;s<=1;s+=2) {
        end.set(knot.x+side*(.46+.21*sin(wind+s)+unfurl*(2+sin(wind))),
          knot.y-.83-.17*s-unfurl*(4.42+.59*s+.21*sin(wind)),knot.z+.18*s+.44*unfurl*cos(wind));
        const dye=s<0 ? (side<0?rose:azure) : (side<0?ivory:gold);
        ribbons.line(knot,end,dye,.049+.053*unfurl,.027,side*(.13+.51*unfurl),.06,phase+s*.51);
      }
    }
    // Previous order is almost sorted. Preserve back-to-front transmission
    // through the balloons without allocating per-frame sort records.
    const {order,balloons}=this;
    for(let i=1;i<order.length;i++){
      const obj=order[i];
      let j=i;
      while(j>0 && order[j-1].distance<obj.distance) { order[j]=order[j-1]; j--; }
      order[j]=obj;
    }
    for(let i=0;i<order.length;i++) {
      const obj=order[i];
      rig.position.copy(obj.at);
      rig.rotation.set(0,0,obj.tilt);
      rig.scale.setScalar(obj.radius);
      rig.updateMatrix();
      balloons.setMatrixAt(i,rig.matrix);
      balloons.setColorAt(i,obj.color);
    }
    balloons.instanceMatrix.needsUpdate=true;
    balloons.instanceColor!.needsUpdate=true;
  }

  release():void {
    if (!this.closed && this.elapsed<0) this.elapsed=0;
  }

  update(dt:number,feet:THREE.Vector3,reduced:boolean):void {
    if (this.closed) return;
    if (!reduced) this.clock.value+=dt;
    if (this.elapsed>=0) this.elapsed=Math.min(40,this.elapsed+dt*(reduced ? .65 : 1));
    this.flyKites(this.clock.value);
    this.flyLights(this.clock.value);
    this.floatBalloons(this.clock.value,feet);
    this.ribbons.commit();
  }

  dispose():void {
    if (this.closed) return;
    this.closed=true;
    this.group.removeFromParent();
    for(const child of this.group.children) {
      if (child instanceof THREE.InstancedMesh) child.dispose();
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        child.geometry.dispose();
        child.material.dispose();
      }
    }
    this.cloudMap.dispose();
    this.billows.dispose();
    this.group.clear();
  }
}

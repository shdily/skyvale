import * as THREE from 'three';

export type FireworkKind = 'rose' | 'star' | 'heart' | 'willow' | 'butterfly' | 'peony'
  | 'saturn' | 'promise' | 'cascade' | 'bunny' | 'crown' | 'rainbow';

// Heights are relative to the mortar, not the sea. Camera, echo and shell
// all use the same fixed apex and flight time, including rapid salvos.
export const fireHeight:Record<FireworkKind,number>={
  rose:27,star:28,heart:27,willow:29,butterfly:28,peony:45,saturn:52,
  promise:29,cascade:63,bunny:28,crown:47,rainbow:57,
};
export const fireRise=(kind:FireworkKind)=>1.39+(fireHeight[kind]>=45?(fireHeight[kind]-28)*.019:0);

const TAU = Math.PI * 2;
const STRIDE = 16;
// The outer stars of the high waterfall leave the burst at up to 55 m/s.
const LINK_SPEED = 64;
const ivory = new THREE.Color(0xfff0af), honey = new THREE.Color(0xffb334);
const amber = new THREE.Color(0xff761b), copper = new THREE.Color(0xff460e);
const ice = new THREE.Color(0x6cdeff), violet = new THREE.Color(0x8551ff);
const blue = new THREE.Color(0x3275ff), ruby = new THREE.Color(0xff1027);
const pink = new THREE.Color(0xff237a), blush = new THREE.Color(0xff91b4);
const roseGold = new THREE.Color(0xff734d);

// The parametric heart slows to a stop at its cusp. Distribute charges by
// arc length instead, then mirror one lobe for an exact notch and point.
const heartY = (a:number) => (13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a)+2)/14;
function heartAngles(count:number) {
  const samples=128, arc=new Float32Array(samples+1);
  let x=0,y=heartY(0);
  for(let i=1;i<=samples;i++){
    const a=Math.PI*i/samples, nx=Math.sin(a)**3, ny=heartY(a);
    arc[i]=arc[i-1]+Math.hypot(nx-x,ny-y);
    x=nx; y=ny;
  }
  const angles=new Float64Array(count+1);
  angles[count/2]=Math.PI;
  for(let i=1,j=1;i<count/2;i++){
    const d=arc[samples]*2*i/count;
    while(arc[j]<d)j++;
    const a=Math.PI*(j-1+(d-arc[j-1])/(arc[j]-arc[j-1]))/samples;
    angles[i]=a;
    angles[count-i]=TAU-a;
  }
  return angles;
}

const jade=new THREE.Color(0x12ffd6), lemon=new THREE.Color(0xd6ff45);
const spectrum=[ruby,amber,honey,lemon,jade,ice,blue,violet,pink];
const twinAngles=[heartAngles(48),heartAngles(72)];
type Star=[x:number,y:number,z:number,dye:THREE.Color,size?:number];
type Trace=(count:number,at:(u:number,i:number)=>Star,opts:{
  // Positive joins are closed, negative ones are open and zero is free flight.
  join:number;delay:number;trail:number;life?:number;pull?:number;drag?:number;
})=>void;

// All coordinates below are initial velocities in shell radii. The stars
// in one strand share drag, gravity and ignition, so their seams stay shut.
// The returned five indices select the hosts for the secondary break.
function drawPattern(kind:FireworkKind,n:number,angle:number,trace:Trace):number[] {
  switch(kind){
    case 'butterfly': {
      // The two forewings lead. Lower wings, feelers and the slender body
      // follow in separate breaks, with the hinge along the gold spine.
      for(const side of [-1,1])for(const fore of [true,false]){
        trace(.2*n,(u,i)=>{
          const a=u*TAU,t=(1-Math.cos(a))*.5,v=Math.sin(a);
          if(fore)return [side*(.061+.91*t-.134*v),.078+.78*t+.435*v+.079*Math.sin(2*a),
            .12*t,i%5===0?ivory:t>.72?pink:violet];
          return [side*(.071+.72*t+.159*v),.012-.798*t+.223*v,
            -.14*t,i%5===0?honey:t>.48?jade:ice];
        },{join:.6,delay:fore?0:.08,trail:fore?.33:.26});
      }
      for(const side of [-1,1])trace(.06*n,u=>[side*(.032+.289*u*u),.355+.307*u,
        .05,ivory,u===1?1.15:.53],{join:-.71,delay:.124,trail:.15});
      trace(.08*n,u=>[0,.36-.945*u,.12,honey,.81],{join:-.74,delay:.09,trail:.24});
      return [.1,.3,.5,.7,.94];
    }
    case 'peony': {
      // Four sparks per lobe even on the phone. The inside curls out of
      // phase with the outer whorl rather than tracing a smaller copy.
      for(let tier=0;tier<3;tier++){
        const lobes=[12,8,5][tier];
        trace(lobes*.04*n,(u,i)=>{
          const a=u*TAU,petal=Math.cos(lobes*a),t=a+angle+tier*.37;
          const r=(.892+.119*petal)*(1-.276*tier);
          const tint=tier===2?i%2?honey:ivory:tier===1?i%3?blush:roseGold:petal>.5?ivory:i%2?ruby:pink;
          return [r*Math.sin(t),r*Math.cos(t),.16*Math.sin(lobes*a)+.075*tier,tint];
        },{join:.32,delay:tier*.134,trail:.61-.09*tier,life:1.95-.097*tier});
      }
      return [0,.08,.2,.28,.4];
    }
    case 'saturn': {
      // A tilted, foreshortened orbital ring encloses a slower sphere.
      // The ring's two ends cast off ice stars well beyond the globe.
      trace(.52*n,u=>{
        const a=u*TAU,x=1.11*Math.cos(a),y=.219*Math.sin(a);
        return [.929*x-.37*y,.37*x+.929*y,.392*Math.sin(a),y>0?ice:jade,.84];
      },{join:.72,delay:.021,trail:.19,life:2.02});
      trace(.3*n,(u,i)=>[.542*Math.sin(u*TAU),.542*Math.cos(u*TAU),0,i%4?honey:ivory],
        {join:.61,delay:0,trail:.39});
      trace(.18*n,u=>[.47*Math.sin(u*TAU),.47*Math.cos(u*TAU),.19*Math.cos(u*TAU),u<.5?amber:roseGold,.74],
        {join:0,delay:.137,trail:.52});
      return [0,.129,.26,.39,.534];
    }
    case 'promise': {
      const angles=twinAngles[Number(n>100)];
      for(const s of [-1,1])trace(.48*n,(_,i)=>{
        const a=angles[i],x=.612*Math.sin(a)**3,y=.648*heartY(a);
        return [s*.474+x+.13*s*y,y+.087*s-.13*s*x,.15*s,s<0?ruby:ice,.92];
      },{join:.72,delay:s<0?0:.125,trail:.242,life:1.94});
      trace(.04*n,u=>[.156*Math.cos(u*TAU),.18*Math.sin(u*TAU),.18,ivory,1.12],
        {join:0,delay:.33,trail:.38});
      return [.12,.36,.6,.84,.96];
    }
    case 'cascade': {
      // Stagger five golden stars along an arch. Fan the silver rain across
      // the gaps and let the long tails hang beneath the slower canopy.
      for(let j=0;j<5;j++){
        const span=Math.abs(j-2),x=.8*(j-2),y=.65-.122*span-.035*span*span,delay=span*.046;
        trace(.08*n,(u,i)=>{
          const r=i%2?.127:.327-.039*span;
          return [x+r*Math.sin(TAU*u),y+r*Math.cos(TAU*u),0,i%2?honey:ivory,1.24];
        },{join:.87,delay,trail:.36,life:2.07,pull:9.6,drag:1.22});
        trace(.12*n,(u,i)=>[x+.8*(u-.5+.5/(.12*n)),y*.7-.70*(i%5)/4,.103*Math.sin(3*TAU*u),
          i%5===0?violet:i%3===0?ice:i%2?ivory:honey,1.14],
          {join:0,delay:delay+.03,trail:1.16,life:2.22,pull:31.5,drag:1.2});
      }
      return [0,.2,.4,.6,.8];
    }
    case 'bunny': {
      // The two ears meet the round cheek at both ends. Separate open
      // strokes for the eyes and mouth leave a clear, smiling expression.
      trace(.44*n,(u,i)=>[.753*Math.sin(TAU*u),-.274+.664*Math.cos(TAU*u),0,i%6?ivory:blush],
        {join:.745,delay:0,trail:.19,life:1.99});
      for(const s of [-1,1])trace(.16*n,u=>{
        const a=Math.PI*u,base=.333+.187*Math.cos(a);
        const y=-.274+.664*Math.sqrt(1-(base/.753)**2);
        return [s*(base+.136*Math.sin(a)),y+.834*Math.sin(a),.018,u<.5?blush:ivory,.82];
      },{join:-.74,delay:0,trail:.224,life:1.99});
      for(const s of [-1,1])trace(.06*n,u=>[s*(.176+.215*u),-.219+.109*Math.sin(Math.PI*u),.096,ice,.83],
        {join:-.84,delay:.16,trail:.113});
      trace(.12*n,u=>[(u-.5)*.559,-.425-.131*Math.abs(Math.sin(2*Math.PI*u)),.121,pink,.81],
        {join:-.84,delay:.224,trail:.12});
      return [.016,.115,.329,.51,.675];
    }
    case 'crown': {
      const points=[[-.837,-.493],[-1,.621],[-.536,-.013],[-.491,.72],[-.221,.142],
        [0,1.026],[.221,.142],[.491,.72],[.536,-.013],[1,.621],[.837,-.493]];
      const corners=points.map((_,i)=>Math.round((.5*n-1)*i/10));
      trace(.5*n,(u,i)=>{
        let k=Math.min(9,Math.floor(u*10));
        if(i===corners[k+1] && k<9)k++;
        const p=points[k],q=points[k+1],t=(i-corners[k])/(corners[k+1]-corners[k]);
        return [p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t-.052*Math.sin(t*Math.PI),
          .04,t===0 && k%2?ivory:honey,.96];
      },{join:-.74,delay:0,trail:.363});
      trace(.3*n,u=>[.864*Math.sin(TAU*u),-.531+.154*Math.cos(TAU*u),.127*Math.cos(TAU*u),amber],
        {join:.76,delay:0,trail:.28});
      for(let i=0;i<5;i++)trace(.04*n,u=>[.335*(i-2)+.083*Math.sin(TAU*u),-.52+.107*Math.cos(TAU*u),
        .211,i%2?violet:ice,1.15],{join:.63,delay:.184,trail:.121});
      return [.05,.15,.25,.35,.45];
    }
    case 'rainbow': {
      // Five curved Catherine-wheel arms ignite in sequence. White pearls
      // between the arms release a second, faster spray on the outside.
      for(let i=0;i<5;i++)trace(.16*n,(u,j)=>{
        const a=i*TAU/5+angle+2.564*u,r=.133+.926*u;
        return [r*Math.sin(a),r*Math.cos(a),.164*Math.cos(3*a),
          spectrum[(Math.floor(u*8)+i*2)%spectrum.length],j%4===0?1.18:.88];
      },{join:-.624,delay:i*.046,trail:.43,life:1.97});
      trace(.2*n,u=>[1.054*Math.sin(TAU*u),1.054*Math.cos(TAU*u),0,ivory,.67],
        {join:0,delay:.21,trail:.34,life:1.73});
      return [.15,.31,.47,.63,.79];
    }
    default:return [];
  }
}

// Linear drag with constant gravity. Use the same closed form as the vertex
// shader to aim the shell and to detach the little gold stars from its tips.
const travel = (drag:number, t:number) => -Math.expm1(-drag*t)/drag;
const ease = (x:number) => {
  const t = Math.min(1,Math.max(0,x));
  return t*t*(3-2*t);
};

// The head, its curved tail and the fine spray between adjacent stars share
// one instance. All three use the same drag law. No particle history, mesh
// rebuilds, glow texture or per-frame attribute uploads are needed.
const vertexShader = /* glsl */`
  uniform vec4 launchPad[CAPACITY]; // local xyz, elapsed seconds
  uniform vec4 burstAt[CAPACITY];   // displacement xyz, time to burst
  uniform float pixels, quiet, gain, daylight;
  uniform vec4 choreography[CAPACITY];
  uniform float shellClock[CAPACITY];
  attribute vec4 emitter;          // initial xyz, trail duration
  attribute vec4 throwArc;         // initial velocity xyz, drag
  attribute vec4 timing;           // ignition relative to burst, life, gravity, radius
  attribute vec4 enamel;           // linear colour, 0 rocket / 1 flower / 2 gold / 3 flare
  attribute vec4 neighbour;        // next star's normalised velocity, fringe strength
  varying vec3 vUV;
  varying vec4 vGlow;
  varying vec3 vSpark;

  void main() {
    int slot=gl_InstanceID / ROWS;
    vec4 pad=launchPad[slot], bloom=burstAt[slot];
    float age=pad.w-bloom.w-timing.x;
    bool rising=enamel.w<.5;
    bool falling=timing.z>25.;
    bool flash=enamel.w>2.5;
    bool fringe=position.z>1.5;
    bool trail=position.z<.5;
    float tail=trail?position.y:0.;
    float lag=emitter.w;
    vUV=position;
    vGlow=vec4(0.);
    vSpark=vec3(0.);
    if(age<0. || age>timing.y+(trail?lag:0.) || (trail && lag==0.) || (fringe && neighbour.w==0.)){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    float t=clamp(age-lag*tail,0.,timing.y);
    float f=t/timing.y;
    float drag=throwArc.w;
    float decay=exp(-drag*t);
    float along=(1.-decay)/drag;
    vec3 p=emitter.xyz+throwArc.xyz*along;
    vec3 velocity=throwArc.xyz*decay;
    if(fringe){
      velocity=neighbour.xyz*${LINK_SPEED}.-throwArc.xyz;
      p+=velocity*along*position.y;
    }
    vec3 eye=(modelViewMatrix*vec4(pad.xyz+(rising?vec3(0.):bloom.xyz),1.)).xyz;
    // The shell plane tilts towards a viewer looking steeply upwards.
    // Gravity still points down in the world, never down the screen.
    mat3 axes=mat3(modelViewMatrix);
    vec3 down=axes[1];
    if(!rising){
      vec4 mode=choreography[slot];
      // Narrow screens keep both outer lobes, including triple salvos.
      float aspect=projectionMatrix[1][1]/projectionMatrix[0][0];
      float spread=min(1.,aspect/.49)*mix(mode.w,1.,smoothstep(.47,.62,aspect));
      // The broad waterfall has a second, lower silhouette. Fit its fan to
      // the nearest frame edge, preserving the full gravity-driven drop.
      if(mode.w==0.){
        float margin=-.94*eye.z/projectionMatrix[0][0]-abs(eye.x);
        spread=clamp(margin/(aspect<.85?53.:61.),.24,1.);
      }
      p*=spread;
      velocity*=spread;
      vec3 up=normalize(down);
      vec3 side=cross(up,-eye);
      side=dot(side,side)<.0001?normalize(axes[0]):normalize(side);
      vec3 sky=cross(-eye,side);
      if(dot(sky,sky)>.0001)up=normalize(mix(up,normalize(sky),mode.x));
      axes=mat3(side,up,cross(side,up))*length(down);
      // The arms spin in their own shell plane. Both wings rotate about
      // the body axis. Apply the same motion to each delayed tail sample.
      if(mode.y!=0. || mode.z!=0.){
        float elapsed=max(0.,shellClock[slot]-(age-t)*(1.-quiet));
        float speed=mode.y*(1.-quiet);
        float tilt=elapsed*mode.y;
        if(mode.z!=0.){
          float hand=sign(p.x)*mode.z;
          tilt=hand*.48*sin(6.7*elapsed);
          speed=hand*3.216*cos(6.7*elapsed)*(1.-quiet);
          p.yz=p.zy;
          velocity.yz=velocity.zy;
        }
        mat2 turn=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt));
        p.xy=turn*p.xy;
        velocity.xy=turn*velocity.xy;
        if(!fringe)velocity.xy+=speed*vec2(-p.y,p.x);
        if(mode.z!=0.){
          p.yz=p.zy;
          velocity.yz=velocity.zy;
        }
      }
    }
    eye+=axes*p-down*(timing.z*(t-along)/drag);
    float depth=max(.1,-eye.z);
    float metresPerPixel=depth/(pixels*projectionMatrix[1][1]);
    float size=timing.w*length(axes[1])*(1.13+.21*daylight)/metresPerPixel;
    float seed=fract(float(gl_InstanceID-slot*ROWS)*.618034+throwArc.z*.135);
    float shimmer=sin(t*(10.+11.*seed)+seed*35.);
    float glitter=mix(1.+.18*shimmer,.82,quiet);
    if(trail || fringe){
      vec3 v=axes*velocity;
      if(!fringe)v-=down*(timing.z*along);
      vec2 tangent=v.xy*depth+eye.xy*v.z;
      vec2 normal=vec2(-tangent.y,tangent.x)*inversesqrt(max(.00001,dot(tangent,tangent)));
      float radius=clamp(size*(fringe?.31:.29),1.55,6.4);
      if(falling || rising)radius=clamp(size*(falling?.49:.42),2.55,8.5);
      eye.xy+=normal*position.x*metresPerPixel*radius*(1.-.45*tail);
    }else{
      float radius=clamp(size*(1.-.195*f),4.2,25.);
      if(flash){
        vUV.z=3.;
        radius=clamp(size*(.52+.7*smoothstep(0.,.63,f)),24.,145.);
      }
      eye.xy+=position.xy*radius*metresPerPixel;
    }
    gl_Position=projectionMatrix*vec4(eye,1.);
    // Ignite the white centre first. The long tail cools to the colour of
    // its shell and detaches into gold flecks during the fall.
    float burn=smoothstep(0.,mix(rising?.045:.09,.32,quiet),t);
    burn*=1.-smoothstep(rising?.94:falling?.79:.68,1.,f);
    float light=burn*glitter;
    if(trail)light*=(rising?1.15:falling?1.11:.97)*(1.-tail)*(1.+.4*tail);
    if(fringe)light*=1.24*neighbour.w*smoothstep(.13,.39,t)*(1.-smoothstep(.61,.93,f));
    if(flash){
      light=smoothstep(0.,mix(.055,.38,quiet),t)*(1.-smoothstep(.23,1.,f));
      light*=(.19+.81*(1.-smoothstep(.06,.42,t)))*(1.-.94*quiet);
    }
    float ember=tail*(.13+.36*smoothstep(.3,.98,f));
    vec3 hue=mix(enamel.rgb,vec3(1.,.31,.026),ember);
    if(rising)hue=mix(vec3(1.,.42,.019),vec3(1.,.013,.163),tail);
    // On sunlit clouds even ivory needs a coloured edge. Remove the
    // neutral component of the dye but leave the hot core for the pixel shader.
    vec3 dye=hue-.95*min(hue.r,min(hue.g,hue.b));
    dye/=max(.01,max(dye.r,max(dye.g,dye.b)));
    if(hue.r>.85)dye.g*=.43;
    if(hue.b>.9 && hue.g>.4)dye=mix(dye,vec3(.023,.195,1.),.74);
    hue=mix(hue,dye,daylight);
    vGlow=vec4(hue,light*gain*smoothstep(1.,5.,depth));
    vSpark=vec3(seed*13.+t*(7.+seed*8.),1.-quiet,float(falling));
  }
`;

const fragmentShader = /* glsl */`
  uniform float daylight;
  varying vec3 vUV;
  varying vec4 vGlow;
  varying vec3 vSpark;
  void main(){
    vec2 q=abs(vUV.xy);
    vec3 hue=vGlow.rgb;
    float ink,cover,hot;
    if(vUV.z<.5 || (vUV.z>1.5 && vUV.z<2.5)){
      float wax=max(0.,1.-q.x);
      float grain=abs(fract(vSpark.x+q.y*3.1)-.5);
      float glint=(1.-smoothstep(.01,.125,grain))*vSpark.y;
      cover=1.-smoothstep(.31,1.,q.x);
      hot=(1.-smoothstep(.015,.24,q.x))*(.14+.33*glint);
      ink=wax*(.39+.61*wax)+glint*wax*.5;
      // Two glinting side filaments in the existing comet ribbon.
      if(vSpark.z>.5){
        float strand=1.-smoothstep(.026,.172,abs(q.x-.61));
        ink=max(ink*.84,strand*(.59+.4*glint));
        cover=max(cover*.82,strand);
        hot+=strand*.12;
      }
      hue=mix(hue,vec3(1.,.83,.38),glint*wax*.34)*3.04;
    }else{
      float r=dot(q,q);
      float halo=max(0.,1.-r);
      cover=1.-smoothstep(.12,.88,r);
      float crossRay=max(0.,1.-16.*min(q.x,q.y));
      float diagonal=max(0.,1.-17.*abs(q.x-q.y));
      float core=1.-smoothstep(.004,.09,r);
      float rays=crossRay*crossRay+.32*diagonal*diagonal;
      if(vUV.z>2.5){
        // A short hot ignition inside a much wider coloured afterglow.
        core=1.-smoothstep(.002,.032,r);
        cover=.18*halo*halo;
        ink=core+.28*halo*halo*halo+.56*rays*halo*halo;
      }else{
        ink=core+.43*halo*halo*halo+.57*rays*halo;
      }
      hot=core;
      hue=mix(hue,vec3(1.,.93,.72),core*.79)*(3.03+core*3.35);
    }
    // Use the same coverage for daylight emission and sky occlusion.
    // Otherwise the dim edge absorbs more cloud light than it returns.
    // Night stays additive, even for overlapping showers.
    float paint=min(1.,vGlow.a*1.8)*cover;
    float opacity=mix(min(1.,ink*vGlow.a),paint,daylight);
    vec3 sun=mix(vGlow.rgb*3.44,vec3(9.5,8.,6.1),hot);
    gl_FragColor=vec4(mix(hue,sun,daylight),daylight*paint);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb*=opacity;
  }
`;

function ribbon(segments:number, stream:THREE.InstancedInterleavedBuffer) {
  const geometry=new THREE.InstancedBufferGeometry();
  const position:number[]=[], index:number[]=[];
  for(let i=0;i<=segments;i++){
    position.push(-1,i/segments,0, 1,i/segments,0);
    const j=i*2;
    if(i)index.push(j-2,j-1,j, j,j-1,j+1);
  }
  for(const layer of [1,2]){
    const j=position.length/3, y=layer===1?-1:0;
    position.push(-1,y,layer, 1,y,layer, -1,1,layer, 1,1,layer);
    index.push(j,j+1,j+2, j+2,j+1,j+3);
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setIndex(index);
  for(const [i,name] of ['emitter','throwArc','timing','enamel'].entries())
    geometry.setAttribute(name,new THREE.InterleavedBufferAttribute(stream,4,i*4));
  geometry.instanceCount=0;
  geometry.boundingSphere=new THREE.Sphere();
  return geometry;
}

export class PinkFireworks {
  readonly group=new THREE.Group();
  private readonly geometry:THREE.InstancedBufferGeometry;
  private readonly material:THREE.ShaderMaterial;
  private readonly mesh:THREE.Mesh;
  private readonly stream:THREE.InstancedInterleavedBuffer;
  private readonly links:THREE.InstancedBufferAttribute;
  private readonly heart:Float64Array;
  private readonly pads:THREE.Vector4[];
  private readonly blooms:THREE.Vector4[];
  private readonly modes:THREE.Vector4[];
  private readonly shellClock:Float32Array;
  private readonly end:Float32Array;
  private readonly extent=new THREE.Sphere();
  private readonly threads:number;
  private readonly rows:number;
  private active=0;
  private serial=0;
  private pulse=0;
  private disposed=false;

  constructor(compact:boolean) {
    const limit=compact?6:10;
    this.threads=compact?100:150;
    // Five secondary bouquets, a rising comet, six fuse sparks and a bloom.
    this.rows=this.threads+(compact?25:40)+8;
    this.pads=Array.from({length:limit},()=>new THREE.Vector4());
    this.blooms=Array.from({length:limit},()=>new THREE.Vector4());
    this.modes=Array.from({length:limit},()=>new THREE.Vector4());
    this.shellClock=new Float32Array(limit);
    this.end=new Float32Array(limit);
    this.stream=new THREE.InstancedInterleavedBuffer(new Float32Array(limit*this.rows*STRIDE),STRIDE);
    this.stream.setUsage(THREE.DynamicDrawUsage);
    this.heart=heartAngles(this.threads*.76);
    this.links=new THREE.InstancedBufferAttribute(new Int16Array(limit*this.rows*4),4,true);
    this.links.setUsage(THREE.DynamicDrawUsage);
    this.geometry=ribbon(compact?4:7,this.stream);
    this.geometry.setAttribute('neighbour',this.links);
    this.material=new THREE.ShaderMaterial({
      name:'PinkFireworks',transparent:true,depthTest:true,depthWrite:false,fog:false,
      side:THREE.DoubleSide,forceSinglePass:true,blending:THREE.CustomBlending,
      blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,
      defines:{CAPACITY:limit,ROWS:this.rows},
      uniforms:{launchPad:{value:this.pads},burstAt:{value:this.blooms},choreography:{value:this.modes},
        shellClock:{value:this.shellClock},pixels:{value:360},quiet:{value:0},gain:{value:1},daylight:{value:0}},
      vertexShader,fragmentShader,
    });
    this.mesh=new THREE.Mesh(this.geometry,this.material);
    this.group.name='元旦 · 玫瑰花火';
    this.mesh.name='花火与金砂';
    this.mesh.visible=false;
    this.mesh.renderOrder=7;
    this.mesh.raycast=()=>{};
    this.mesh.onBeforeRender=renderer=>{
      this.material.uniforms.pixels.value=.5*(renderer.getRenderTarget()?.height ?? renderer.domElement.height);
    };
    this.group.add(this.mesh);
  }

  setDaylight(amount:number):void {
    if(!this.disposed)this.material.uniforms.daylight.value=Number.isFinite(amount)?THREE.MathUtils.clamp(amount,0,1):0;
  }

  launch(kind:FireworkKind,x:number,y:number,z:number):boolean {
    if(this.disposed || this.active>=this.pads.length || !Number.isFinite(x+y+z))return false;
    if(typeof kind!=='string' || !Object.hasOwn(fireHeight,kind))return false;
    const slot=this.active++, serial=++this.serial;
    let state=Math.imul(serial,0x9e3779b1)>>>0;
    const rnd=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const rise=fireRise(kind),height=fireHeight[kind],high=height>=45;
    const magnify=high?1.34:1;
    const spin=kind==='rainbow'?1.17:kind==='saturn'?-.146:kind==='peony'?.156:0;
    this.modes[slot].set(high?.91:kind==='butterfly'||kind==='promise'||kind==='bunny'?.73:0,
      spin,Number(kind==='butterfly'),kind==='cascade'?0:kind==='willow'?.778:kind==='promise'?.832:1);
    this.shellClock[slot]=0;
    let dx=3*rnd()-1.5, dz=3*rnd()-1.5;
    // Fan a rapid salvo from one mortar without moving its ground origin.
    let siblings=0;
    for(let i=0;i<slot;i++){
      const other=this.pads[i];
      if(other.w<.65 && Math.hypot(other.x-x,other.z-z)<1.5)siblings++;
    }
    if(siblings){
      dx+=(siblings%2?1:-1)*(6.5+1.4*rnd());
      dz+=siblings<3?2.4:-3.8;
    }
    this.pads[slot].set(x,y,z,0);
    this.blooms[slot].set(dx,height,dz,rise);
    this.links.array.fill(0,slot*this.rows*4,(slot+1)*this.rows*4);
    const data=this.stream.array;
    let cursor=slot*this.rows*STRIDE, end=0;
    const emit=(ox:number,oy:number,oz:number,tail:number,
      vx:number,vy:number,vz:number,k:number,delay:number,life:number,g:number,size:number,
      dye:THREE.Color,role:number)=>{
      data[cursor++]=ox; data[cursor++]=oy; data[cursor++]=oz; data[cursor++]=tail;
      data[cursor++]=vx; data[cursor++]=vy; data[cursor++]=vz; data[cursor++]=k;
      data[cursor++]=delay; data[cursor++]=life; data[cursor++]=g; data[cursor++]=size;
      data[cursor++]=dye.r; data[cursor++]=dye.g; data[cursor++]=dye.b; data[cursor++]=role;
      end=Math.max(end,delay+life+tail);
    };
    const k=.58, g=9.81, advance=travel(k,rise);
    const vx=dx/advance, vy=(height+g*(rise-advance)/k)/advance, vz=dz/advance;
    // A white-hot lifting charge draws one continuous line. Its cast-off
    // grains inherit a little of the speed at the point where they split.
    emit(0,0,0,.84,vx,vy,vz,k,-rise,rise,g,1.17,ivory,0);
    for(let i=0;i<6;i++){
      const t=rise*(i+.38+.28*rnd())/6.8, d=travel(k,t);
      const speed=vy*Math.exp(-k*t)-g*d;
      emit(vx*d,vy*d-g*(t-d)/k,vz*d,.32,4*rnd()-2,speed*.21+2*rnd(),4*rnd()-2,
        1.4,t-rise,.55+.18*rnd(),g,.32+.13*rnd(),i%2?honey:amber,0);
    }
    const core=kind==='star'||kind==='saturn'||kind==='cascade'?ice:kind==='heart'||kind==='promise'?pink:
      kind==='rose'||kind==='peony'?roseGold:kind==='butterfly'||kind==='rainbow'?violet:honey;
    emit(0,0,0,0,0,0,0,1,0,.94,0,7.2*magnify,core,3);

    const n=this.threads, scale=high?27.16+rnd()*1.04:20.6+rnd()*1.62;
    const rim=kind==='star'?n*.8:kind==='heart'?n*.76:kind==='rose'?n*.6:0;
    const angle=TAU*rnd();
    // Only connect stars that ignite together on a shaped outer shell.
    // Storing a signed 16-bit neighbour avoids another draw or a full
    // duplicate of the ballistic attributes. The willow stays free-falling.
    const link=(i:number,j:number,strength=kind==='heart'?.68:.48)=>{
      const b=j*STRIDE+4;
      this.links.setXYZW(i,data[b]/LINK_SPEED,data[b+1]/LINK_SPEED,data[b+2]/LINK_SPEED,
        strength*(.75+.25*rnd()));
    };
    // Detach every delayed bouquet from the host's exact position and
    // velocity. This works for both the free shells and the linked strokes.
    const shower=(i:number)=>{
      const b=i*STRIDE,drag=data[b+7],pull=data[b+10];
      const t=.68+.32*rnd(),d=travel(drag,t),fade=Math.exp(-drag*t);
      const vx=data[b+4],vy=data[b+5],vz=data[b+6];
      const px=vx*d,py=vy*d-pull*(t-d)/drag,pz=vz*d;
      const count=(this.rows-n-8)/5;
      for(let j=0;j<count;j++){
        const theta=TAU*(j+rnd()*.49)/count+angle;
        const rain=kind==='cascade';
        const spread=(rain?8.5:kind==='willow'||kind==='bunny'?3.6:6.2)*(.62+.52*rnd())*magnify;
        emit(px,py,pz,(rain?.72:.31)+.17*rnd(),
          vx*fade+spread*Math.cos(theta),vy*fade-pull*d+spread*Math.sin(theta),
          vz*fade+spread*(rnd()-.5),1.18,data[b+8]+t,(rain?1.07:.69)+.31*rnd(),rain?30:9.81,
          ((rain?.67:.36)+.21*rnd())*magnify,j%3?ivory:kind==='star'||rain?ice:honey,2);
      }
    };
    const first=cursor/STRIDE;
    const hosts=drawPattern(kind,n,angle,(count,at,options)=>{
      const {join,delay,trail,life=1.809,pull=7.18,drag=1.38}=options;
      const start=cursor/STRIDE,total=Math.round(count);
      for(let j=0;j<total;j++){
        const [sx,sy,sz,dye,size=1]=at(j/(join<0?total-1:total),j);
        const radius=size*(.728+.157*rnd())*magnify;
        emit(0,0,0,trail*(.89+.22*rnd()),sx*scale,sy*scale,sz*scale,
          drag,delay,life+.115*rnd(),pull,radius,dye,1);
        if(join && j)link(start+j-1,start+j,Math.abs(join));
      }
      if(join>0)link(start+total-1,start,join);
    });
    for(const ratio of hosts)shower(first+Math.floor(ratio*n));
    let previous=first;
    if(!hosts.length)for(let i=0;i<n;i++){
      const u=i/n, outer=i<rim;
      let a=TAU*u,r=1,speed=scale,drag=1.38,pull=7.2;
      let width=.69+.21*rnd(),tail=.37+.21*rnd(),life=1.72+.29*rnd();
      let sx:number, sy:number, sz=(rnd()-.5)*.038;
      let dye:THREE.Color;
      let delay=outer?0:.08+rnd()*.09;
      let crackle=false;
      if(kind==='star'){
        // A blue-violet canopy, five silver tips and a hot gold inner star.
        const step=(i-(outer?0:rim))*10/(outer?rim:n-rim);
        const edge=Math.floor(step), f=step-edge;
        a=edge*TAU/10;
        const from=edge%2?.42:1,to=edge%2?1:.42;
        sx=from*(1-f)*Math.sin(a)+to*f*Math.sin(a+TAU/10);
        sy=(from*(1-f)*Math.cos(a)+to*f*Math.cos(a+TAU/10))*1.18;
        if(!outer){speed*=.55;sz+=.21;life=1.64;}
        dye=outer?(i%4===0?ice:edge%2?blue:violet):i%3?honey:ivory;
        crackle=outer && f===0 && !(edge%2);
        if(crackle){width=1.21;tail=.68;life=1.85;dye=ivory;}
      } else if(kind==='heart'){
        // A continuous scarlet heart over a second staggered gold charge.
        const t=outer?i/rim:(i-rim)/(n-rim);
        a=outer?this.heart[i]:TAU*t;
        sx=Math.sin(a)**3;
        sy=heartY(a);
        if(!outer){speed*=.62;sz+=.18;life=1.58+.24*rnd();width*=.75;}
        dye=outer?(i%5===0?pink:i%7===0?roseGold:ruby):i%3?honey:ivory;
        crackle=i%(n*.2)===Math.floor(n*.09);
      } else if(kind==='rose'){
        // Overlapping curled petals, an offset second tier and gold stamens.
        const tier=outer?0:u<.9?1:2;
        a=tier===0?a/.6:tier===1?TAU*(u-.6)/.3:TAU*(u-.9)*15;
        const petal=Math.cos(5*a+tier*Math.PI);
        r=tier===2?.16+2.25*(u-.9):(.74+.26*petal)*(tier?.64:1);
        a+=.11*Math.sin(5*a)+.14*Math.sin(angle);
        sx=r*Math.sin(a);sy=1.16*r*Math.cos(a);
        sz+=.14*tier+.12*petal;
        dye=tier===2?ivory:tier===1?(i%2?blush:honey):petal<-.45?ruby:i%3?pink:roseGold;
        if(tier===2){delay+=.16;tail=.32;width*=.66;}
        crackle=outer && i%(rim/5)===0;
      } else {
        // Stagger the two crowns. Gravity bends their long, warm trails
        // until the last pale-gold sparks hang below the orange canopy.
        const high=u<.6;
        a=angle+Math.floor(i/2)*2.399963+(i%2)*.045;
        r=high?.59+.25*rnd():.89+.22*rnd();
        sx=r*Math.cos(a);sz=r*Math.sin(a);sy=high?.81+.175*rnd():.47+.22*rnd();
        delay=.035*rnd()+(high?0:.1);
        drag=1.29;pull=17.8;tail=.86+.19*rnd();life=2.28+.47*rnd();
        dye=i%2?i%5?honey:ivory:i%4?copper:amber;
        width*=.78;
        crackle=i%(n*.2)===0;
      }
      const index=cursor/STRIDE;
      emit(0,0,0,tail,sx*speed,sy*speed,sz*speed,drag,delay,life,pull,width,dye,1);
      if(outer){
        if(i)link(previous,index);
        if(i===rim-1)link(index,first);
        previous=index;
      }
      if(crackle)shower(index);
    }
    this.end[slot]=rise+end;
    this.stream.needsUpdate=this.links.needsUpdate=true;
    this.sync();
    return true;
  }

  private sync() {
    this.mesh.visible=this.active>0;
    this.geometry.instanceCount=this.active*this.rows;
    const bounds=this.geometry.boundingSphere!;
    bounds.makeEmpty();
    for(let i=0;i<this.active;i++){
      const p=this.pads[i],b=this.blooms[i];
      this.extent.center.set(p.x+b.x,p.y+b.y*.58,p.z+b.z);
      this.extent.radius=b.y>=60?69:b.y>=45?b.y*.46+31:40;
      bounds.union(this.extent);
    }
    this.material.uniforms.gain.value=1/Math.sqrt(1+.22*Math.max(0,this.active-1));
  }

  update(dt:number,reduced:boolean):void {
    if(!this.active || this.disposed)return;
    const step=Number.isFinite(dt)?Math.max(0,dt):0;
    const previous=this.active;
    let pulse=0;
    for(let i=this.active-1;i>=0;i--){
      const pad=this.pads[i];
      pad.w+=step;
      if(pad.w>=this.end[i]){
        const last=--this.active;
        if(i!==last){
          const stride=this.rows*STRIDE;
          this.stream.array.copyWithin(i*stride,last*stride,(last+1)*stride);
          this.links.array.copyWithin(i*this.rows*4,last*this.rows*4,(last+1)*this.rows*4);
          this.stream.needsUpdate=this.links.needsUpdate=true;
          pad.copy(this.pads[last]);
          this.blooms[i].copy(this.blooms[last]);
          this.modes[i].copy(this.modes[last]);
          this.shellClock[i]=this.shellClock[last];
          this.end[i]=this.end[last];
        }
        continue;
      }
      const t=pad.w-this.blooms[i].w;
      // Stop rotation at the current frame on an accessibility change.
      // The ballistic clock continues to extinguish and recycle the shell.
      if(!reduced && t>0)this.shellClock[i]+=Math.min(step,t);
      const first=ease(t/(reduced?.36:.105))*(1-ease((t-.1)/(reduced?1.1:.63)));
      const gold=ease((t-.71)/.27)*(1-ease((t-1)/.58));
      pulse+=reduced?.13*first:.82*first+.21*gold;
    }
    this.pulse=Math.min(reduced?.17:1,pulse);
    this.material.uniforms.quiet.value=reduced?1:0;
    if(previous!==this.active)this.sync();
  }

  get lightPulse():number { return this.pulse; }

  get available(){return this.disposed?0:this.pads.length-this.active;}

  // A visit to the hall suspends the outdoor clock. Don't revive an old
  // shell (or its flash) several minutes later when returning to the court.
  clear():void {
    if(this.disposed)return;
    this.active=this.pulse=0;
    this.sync();
  }

  dispose():void {
    if(this.disposed)return;
    this.clear();
    this.disposed=true;
    this.group.removeFromParent();
    this.group.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}

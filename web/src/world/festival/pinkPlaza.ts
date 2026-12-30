import * as THREE from 'three';

type Point = [number, number, number];
const tau = 2 * Math.PI;
const {sin,cos} = Math;
const brass = 0xd46e45, gold = 0xffc372, ivory = 0xf4c6bf, plum = 0x341a45;
const ruby = 0xa92458, blush = 0xf07794, opal = 0x54cfdd, gleam = 0xffdc85;
const ring = (x:number,y:number,z:number,r:number,a:number):Point => [x+r*sin(a),y,z+r*cos(a)];
const tint = new Map<number,THREE.Color>();
// Ground footprints are mirrored in pinkTravel. Leave both transverse
// passages open, including the western garden's oblique camera sightline.
const avenue=33.5,wall=60.25;
const groveRows=[-12,0,24,36,64,78,92];
const wallRows=[-20,-6,9,26,41];
const lampRows=[-21,-6,3.8,20,30,41.5,69,84,99];
// The royal arch spans the firework viewing terrace. Raise both supports
// so the nearest scallop stays above the high shells in either orientation.
const postHeight=(z:number)=>z===lampRows[0]?16.46:z<50?11.55:6.69;

function gardener(seed:number) {
  return () => {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  };
}

// Opaque ornaments share one palette. Paint direct light and pocket shadows
// into the faces so that none of the small lanterns needs a real point light.
type Step<T=void>=Generator<void,T>;
const circleSamples=new Map<number,Float64Array>();

// All lathed courses share the same angles, shading and fluting.
function circle(n:number) {
  let samples=circleSamples.get(n);
  if(!samples){
    samples=new Float64Array(n*3);
    for(let i=0;i<n;i++){
      const a=tau*i/n;
      samples[i*3]=sin(a);
      samples[i*3+1]=cos(a);
      samples[i*3+2]=.73+.2*cos(a+.64)+.21*Math.max(0,cos(3*a+.25))**6;
    }
    circleSamples.set(n,samples);
  }
  return samples;
}

// Write into the final upload buffers. The largest packet has fewer than
// 25k vertices. Only its populated prefix is submitted to the renderer.
class Paint {
  private readonly xyz:Float32Array;
  private readonly ink:Uint8ClampedArray;
  private readonly indices:Uint16Array;
  private count=0;
  vertices=0;
  private wallX=0;
  private wallZ=0;

  constructor(vertices:number,faces:number){
    this.xyz=new Float32Array(vertices*3);
    this.ink=new Uint8ClampedArray(vertices*3);
    this.indices=new Uint16Array(faces*3);
  }

  espalier(x:number,z:number) {
    this.wallX=x;
    this.wallZ=z;
  }

  protected put(x:number,y:number,z:number,c:number,k:number) {
    let colour=tint.get(c);
    if(!colour)tint.set(c,colour=new THREE.Color(c));
    if(this.wallX){
      // Train the wall trees before rounding the coordinates to Float32.
      const inward=Math.max(0,y-1.35)*.23*Math.sign(this.wallX);
      x=this.wallX+(x-this.wallX)*.54-inward;
      y*=.67;
      z=this.wallZ+(z-this.wallZ)*.54;
    }
    const i=this.vertices*3;
    this.xyz[i]=x;this.xyz[i+1]=y;this.xyz[i+2]=z;
    const brightness=255*k;
    this.ink[i]=Math.round(brightness*colour.r);
    this.ink[i+1]=Math.round(brightness*colour.g);
    this.ink[i+2]=Math.round(brightness*colour.b);
    return this.vertices++;
  }
  vertex(p:Point,c:number,k=1) {
    return this.put(p[0],p[1],p[2],c,k);
  }
  tri(a:number,b:number,c:number) {
    this.indices[this.count++]=a;
    this.indices[this.count++]=b;
    this.indices[this.count++]=c;
  }
  face(c:number,a:Point,b:Point,d:Point,e?:Point,k=1) {
    const i=this.vertex(a,c,k);
    this.vertex(b,c,k);this.vertex(d,c,k);
    this.tri(i,i+1,i+2);
    if(e){this.vertex(e,c,k);this.tri(i,i+2,i+3);}
  }
  // One open revolved strip per profile, with per-course colours and a
  // narrow specular glint running down the fluted metal.
  turn(x:number,z:number,n:number,edges:readonly (readonly [number,number,number])[]) {
    const directions=circle(n);
    for(let j=1;j<edges.length;j++){
      const [y,r]=edges[j-1],[h,R,c]=edges[j];
      const first=this.vertices,lip=h===y;
      for(let i=0;i<n;i++){
        const dx=directions[i*3],dz=directions[i*3+1],l=lip?1:directions[i*3+2];
        this.put(x+r*dx,y,z+r*dz,c,l*(lip?1:.81));
        this.put(x+R*dx,h,z+R*dz,c,l);
        const a0=first+i*2,b0=first+((i+1)%n)*2;
        if(r>0)this.tri(a0,b0,b0+1);
        if(R>0)this.tri(a0,b0+1,a0+1);
      }
    }
  }
  // Tapered rods have an orthonormal cross section even on vertical branches.
  rod(a:Point,b:Point,r:number,c:number,end=r,n=5) {
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],flat=Math.hypot(dx,dz);
    const inv=1/Math.hypot(flat,dy);
    const ux=flat?dz/flat:1,uz=flat?-dx/flat:0;
    const vx=dy*uz*inv,vy=flat*inv,vz=-dy*ux*inv,first=this.vertices;
    const directions=circle(n);
    for(let i=0;i<n;i++){
      const u=directions[i*3+1],v=directions[i*3],x=u*ux+v*vx,y=v*vy,z=u*uz+v*vz;
      const l=.76+.23*(.74*z-.47*x+.4*y);
      this.put(a[0]+r*x,a[1]+r*y,a[2]+r*z,c,l*.83);
      this.put(b[0]+end*x,b[1]+end*y,b[2]+end*z,c,l);
      const j=first+2*i,k=first+2*((i+1)%n);
      this.tri(j,k,k+1);
      if(end)this.tri(j,k+1,j+1);
    }
  }
  gem([x,y,z]:Point,r:number,h:number,c:number,n=6) {
    this.turn(x,z,n,[[y-h,0,c],[y,r,c],[y+h,0,c]]);
  }
  *build(lamps?:Float32Array):Step<THREE.BufferGeometry> {
    const n=this.vertices*3;
    if(n>this.xyz.length||this.count>this.indices.length||this.vertices>65535){
      throw new RangeError('PinkPlaza geometry capacity exceeded');
    }
    const xyz=this.xyz.subarray(0,n);
    let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
    // Match BufferGeometry.computeBoundingSphere, using the same rounded
    // positions for bounds and orchard lighting. Keep both scans interruptible.
    for(let start=0;start<n;start+=3072){
      const end=Math.min(start+3072,n);
      for(let i=start;i<end;i+=3){
        const x=xyz[i],y=xyz[i+1],z=xyz[i+2];
        x0=Math.min(x0,x);y0=Math.min(y0,y);z0=Math.min(z0,z);
        x1=Math.max(x1,x);y1=Math.max(y1,y);z1=Math.max(z1,z);
      }
      if(lamps)orchardLight(xyz,this.ink,lamps,start,end);
      yield;
    }
    const x=(x0+x1)*.5,y=(y0+y1)*.5,z=(z0+z1)*.5;
    let radius2=0;
    for(let i=0;i<n;i+=3){
      const dx=xyz[i]-x,dy=xyz[i+1]-y,dz=xyz[i+2]-z;
      radius2=Math.max(radius2,dx*dx+dy*dy+dz*dz);
      if((i+3)%6144===0)yield;
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(xyz,3));
    g.setAttribute('color',new THREE.BufferAttribute(new Uint8Array(this.ink.buffer,0,n),3,true));
    g.setIndex(new THREE.BufferAttribute(this.indices.subarray(0,this.count),1));
    g.boundingSphere=new THREE.Sphere(new THREE.Vector3(x,y,z),Math.sqrt(radius2));
    return g;
  }
}

function filteredTexture(pixels:Uint8Array,w:number,h:number) {
  const t=new THREE.DataTexture(pixels,w,h);
  t.magFilter=THREE.LinearFilter;
  t.minFilter=THREE.LinearMipmapLinearFilter;
  t.generateMipmaps=true;
  t.needsUpdate=true;
  return t;
}

// Seamless cloudy stone, calcite, dark inclusions and polishing grain. Build
// once per visit, keeping the octave work out of the full-screen fragment loop.
function *marble():Step<Uint8Array> {
  const n=128,random=gardener(3428),pixels=new Uint8Array(n*n*4);
  const cloud=new Float32Array(n*n),lattice=new Float32Array(n*n);
  const offset=new Uint8Array(n),next=new Uint8Array(n),blend=new Float64Array(n);
  for(let cells=4;cells<=n;cells*=2){
    const step=n/cells,weight=.62*(4/cells)**.83;
    for(let i=0;i<cells*cells;i++){
      lattice[i]=random()-.5;
      if(i%2048===2047)yield;
    }
    // The same 128 cubic weights serve every row and column of this octave.
    for(let i=0;i<n;i++){
      const f=i%step/step;
      offset[i]=Math.floor(i/step);next[i]=(offset[i]+1)%cells;
      blend[i]=f*f*(3-2*f);
    }
    for(let y=0;y<n;y++){
      const a=offset[y]*cells,b=next[y]*cells,t=blend[y],row=y*n;
      for(let x=0;x<n;x++){
        const u=offset[x],v=next[x],s=blend[x];
        cloud[row+x]+=weight*((1-t)*((1-s)*lattice[a+u]+s*lattice[a+v])
          +t*((1-s)*lattice[b+u]+s*lattice[b+v]));
      }
      if(y%12===11)yield;
    }
    yield;
  }
  for(let i=0;i<cloud.length;i++){
    const vein=cloud[i]+.18*cloud[(i+n*47+41)%cloud.length];
    const neck=Math.abs(vein+.06);
    pixels[4*i]=255*Math.min(1,Math.max(0,.5+cloud[i]));
    pixels[4*i+1]=255*Math.max(0,1-neck*25)**2;
    pixels[4*i+2]=255*Math.max(0,1-Math.abs(vein-.069)*17);
    pixels[4*i+3]=255*random();
    if(i%1024===1023)yield;
  }
  return pixels;
}

// Static local lighting in a half-metre grid aligned to the actual grounds.
// R = ambient visibility, G = amber spill, B = blue bounce, A = bright
// sources mirrored in the paving. Moving visitors have separate foot shadows.
function *lamplight():Step<Uint8Array> {
  const w=256,h=288,data=new Uint8ClampedArray(w*h*4),horizontal=new Float64Array(w);
  const ambient=new Uint32Array(Uint8Array.of(255,0,0,0).buffer)[0];
  new Uint32Array(data.buffer).fill(ambient);
  let work=0;

  // Compute each horizontal falloff once per pool. Charge even empty
  // corners to the work budget so a broad gate shadow never blocks input.
  function *stamp(x:number,z:number,rx:number,rz:number,shade:number,warm=0,blue=0,
    source=0,core=0,box=false):Step {
    const x0=Math.max(0,Math.floor((x-rx+64)*2)),x1=Math.min(w,Math.ceil((x+rx+64)*2));
    const z0=Math.max(0,Math.floor((z-rz+40)*2)),z1=Math.min(h,Math.ceil((z+rz+40)*2));
    for(let i=x0;i<x1;i++){
      const u=(i*.5-63.75-x)/rx;
      horizontal[i]=u*u;
    }
    for(let j=z0;j<z1;j++){
      const v=(j*.5-39.75-z)/rz,vertical=v*v;
      for(let i=x0;i<x1;i++){
        const d=box?Math.max(horizontal[i],vertical):horizontal[i]+vertical;
        if(d>=1)continue;
        const f=Math.min(1,(1-d)/(1-core)),s=f*f*(3-2*f),k=(j*w+i)*4;
        if(shade)data[k]*=1-s*shade;
        if(warm)data[k+1]+=255*s*warm;
        if(blue)data[k+2]+=255*s*blue;
        if(source)data[k+3]+=255*s*source;
      }
      work+=x1-x0;
      if(work>=1536){work=0;yield;}
    }
  }
  for(const side of [-1,1]){
    // The gate casts a deep, wide shadow, cut by pools from its windows.
    yield* stamp(side*35,52,26,8,.63,0,0,0,.48,true);
    yield* stamp(side*35+3,45,26,9,.42,0,0,0,.33,true);
    for(const x of [10.75,17.5,25,32.5,40,47.5,55]){
      for(const z of [47,57]){
        yield* stamp(side*x,z,4.45,6.4,0,.46);
        yield* stamp(side*x,z,1.46,1.1,0,.19,0,.89);
      }
    }
    yield* stamp(side*11,72.5,3.6,12,.64,0,0,0,.52,true);
    for(const z of [63,73,83,93]){
      yield* stamp(side*16,z,1.48,1.48,.75,0,0,.84);
      yield* stamp(side*16,z,6.4,6.4,0,.58);
    }
    for(const z of [-12,3,18,33]){
      yield* stamp(side*28,z,1.75,1.75,.77,0,0,.71);
      yield* stamp(side*28,z,4.68,4.68,0,.5);
    }
    for(const z of [-15,0,15,30]){
      // Roof shadow falls away from the key light. Contact darkens the
      // narrower counter footprint even within the warm pool.
      yield* stamp(22*side+1.76,z-2.35,4.6,5.6,.57,0,0,0,.31,true);
      yield* stamp(22*side,z,3.77,4.58,.81,0,0,0,.48,true);
      yield* stamp(17*side,z,6.3,5.4,0,.57);
      for(const edge of [-1,1]){
        yield* stamp(18.24*side,z+edge*2.58,3.1,2.18,0,.48);
        yield* stamp(19.45*side,z+edge*2.58,1,1,0,.19,0,1);
        yield* stamp(22*side,z+edge*3.55,1.4,.95,0,.21,0,.76);
      }
    }
    for(const z of lampRows){
      yield* stamp(avenue*side,z,6.8,6.8,0,.73);
      yield* stamp(avenue*side,z,1.44,1.44,.85,0,0,1);
    }
    for(const z of groveRows){
      const x=avenue*side;
      yield* stamp(x,z,3.85,3.85,.84,0,0,0,.54);
      yield* stamp(x+3,z-4,6,5.7,.53);
      for(let j=0;j<7;j++){
        const a=j*2.4;
        yield* stamp(x+3+sin(a)*3.7,z-4+cos(a)*3.7,2.5,2.2,.39);
      }
    }
    for(const z of wallRows){
      yield* stamp(wall*side,z,2.47,2.47,.8,0,0,0,.32);
      yield* stamp(wall*side+1.5,z-2,3.7,3.7,.52);
    }
    for(const x of [5,11,17,23,29,35,41,47,53]){
      yield* stamp(side*x,-27.8,3.7,4.92,0,.66);
      yield* stamp(side*x,-27.8,1.29,1.2,0,0,0,.98);
    }
  }
  // The two garden entries have a different light temperature. A cool
  // bounce along the water's edge, amber fan lights at the post office.
  yield* stamp(-47,12,15,21,0,0,.68,0,.43,true);
  yield* stamp(-47,12,10.6,15.4,.69,0,0,0,.66,true);
  yield* stamp(48.6,14,5.3,7.2,.82,0,0,0,.43,true);
  yield* stamp(43,14,6.7,7.3,0,.65);
  yield* stamp(38.2,14,.98,.98,.78);
  yield* stamp(48,-7,8.7,8.7,0,.6);
  yield* stamp(48,-7,6.34,6.34,.8,0,0,0,.49);
  yield* stamp(49,29,6.6,7.8,0,.42);
  yield* stamp(49,29,1.74,3.2,.79);
  for(const z of [10,18])yield* stamp(45,z,1.3,1.6,0,.3,0,.83);
  for(const [x,z] of [[10,19],[-10,11]]){
    yield* stamp(x,z,4.65,4.65,0,.62);
    yield* stamp(x,z,2.8,2.8,.78,0,0,0,.38);
    yield* stamp(x,z,1.54,1.2,0,0,0,.58);
  }
  for(const z of lampRows){
    if(z>50)break;
    yield* stamp(0,z,35,4.9,0,.14);
    yield* stamp(0,z-5.4,33,2.1,.14);
  }
  yield* stamp(0,52,8.2,6.1,.4);
  yield* stamp(0,76,11,14,0,0,.59);
  yield* stamp(0,29,7.7,8.9,0,0,.34);
  yield* stamp(0,-22,6.9,6.9,0,.25,.13);
  yield* stamp(0,0,8.41,8.41,0,0,.98);
  yield* stamp(0,0,1.3,1.3,0,0,0,1);
  yield* stamp(1.14,-1.6,4.89,4.65,.55);
  return new Uint8Array(data.buffer);
}

// The whole walkable surface stays exactly at y=0. Etch into a continuous
// slab instead of layering coplanar decals at the gate and the shop doors.
function *promenade(daylight:THREE.IUniform<number>):Step<THREE.Mesh> {
  // No texture acquires an owner until both cancellable pixel passes finish.
  const grain=yield* marble();
  const shade=yield* lamplight();
  yield;
  const mineral=filteredTexture(grain,128,128);
  mineral.wrapS=mineral.wrapT=THREE.RepeatWrapping;
  const paving=new THREE.PlaneGeometry(150,183).rotateX(-Math.PI/2).translate(0,0,13.5);
  for(let i=0;i<4;i++)paving.attributes.position.setY(i,0);
  paving.computeBoundingSphere();
  const stone=new THREE.ShaderMaterial({
    fog:true,uniforms:{
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      marble:{value:mineral},illumination:{value:filteredTexture(shade,256,288)},daylight,
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 garden;
      void main(){
        garden=position.xz;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      varying vec2 garden;
      uniform sampler2D marble,illumination;
      uniform float daylight;
      float noiseAt(vec2 p) {
        vec3 a=fract(p.xyx*vec3(.1031,.1137,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float line(float d,float w,float px){
        return (1.-smoothstep(max(0.,w-px),w+px,abs(d)))*min(1.,1.65*w/px);
      }
      void main(){
        vec2 p=garden;
        float x=abs(p.x),z=p.y,px=max(.002,.42*length(fwidth(p)));
        float fine=1.-smoothstep(.035,.19,px);
        float crossZ=abs(z-15.*clamp(floor(z/15.+.5),-1.,2.));
        float court=length(p);
        float lane=min(min(x-6.4,court-9.1),max(x-23.,crossZ-2.25));
        // Through the gap between stalls, then north along the flower beds.
        float turn=max(abs(x-30.42)-1.55,abs(z-10.65)-5.02);
        float branch=max(x-31.97,abs(z-7.2)-1.57);
        float landing=max(max(28.87-x,x-(p.x>0.?45.:38.)),abs(z-14.)-1.67);
        lane=min(lane,min(branch,min(turn,landing)));
        float path=1.-smoothstep(-px,px,lane);
        vec2 q=mix(p,vec2(p.x-p.y,p.x+p.y)*.70710678,step(lane,-.61));
        vec2 tile=vec2(1.54+.26*noiseAt(vec2(floor(q.y/1.26),.27)),1.26);
        vec2 unit=q/tile;
        unit.x+=.5*mod(floor(unit.y),2.);
        vec2 id=floor(unit),uv=fract(unit)-.5;
        vec2 edge=(.5-abs(uv))*tile;
        float d=min(edge.x,edge.y);
        float seed=mix(.5,noiseAt(id),1.-smoothstep(.081,.5,px));
        // Layer two orientations of the stone. Sample in continuous world
        // coordinates so the mip level stays stable at slab boundaries.
        vec4 cloud=texture2D(marble,vec2(.071*p.x+.027*z,.137*z-.039*p.x));
        vec4 silk=texture2D(marble,vec2(.354*p.x+.207*z,.413*z-.291*p.x));
        vec2 mapScale=vec2(1./128.,1./144.);
        vec2 grid=(p+vec2(64.,40.))*mapScale;
        vec4 light=texture2D(illumination,grid);
        // Where the reflected view ray crosses the mean lantern height.
        // A little radial smearing suggests a polish broken by the grain.
        vec2 eye=p-cameraPosition.xz;
        float slope=1./max(1.15,cameraPosition.y);
        float rough=(cloud.r-.5)*.19+(silk.r-.5)*.13+(seed-.5)*.047;
        vec2 glint=eye*((3.15+rough)*slope)+.19*(silk.ra-.5);
        float source=texture2D(illumination,grid+glint*mapScale).a;
        float rim=1.-inversesqrt(1.+dot(eye,eye)*slope*slope);
        float glimmer=source*(.28+.72*rim)*(.49+.33*silk.r+.25*cloud.r+.12*seed);
        // In sunlight the lamps still catch in the polish, but the sky
        // dominates the reflection. Keep the same texture coordinates.
        glimmer*=1.-.91*daylight;
        light.g*=1.-.90*daylight;
        light.b*=1.-.64*daylight;

        vec3 pearl=mix(vec3(.021,.026,.079),vec3(.078,.071,.159),seed);
        vec3 c=mix(pearl,mix(vec3(.075,.083,.176),vec3(.184,.166,.295),seed),path);
        vec3 shell=mix(vec3(.498,.306,.394),vec3(.835,.557,.64),seed);
        vec3 nacre=mix(vec3(.775,.5,.556),vec3(1.23,.965,.962),seed);
        c=mix(c,mix(shell,nacre,path),daylight);
        float vein=cloud.g+.37*silk.g;
        float polish=.65+.52*cloud.r+.15*silk.r+.081*silk.a;
        c*=polish-.21*cloud.b-.09*silk.b;
        c+=mix(vec3(.068,.086,.116),vec3(.184,.179,.201),daylight)*vein;
        // A recessed joint and a directional bevel, not an even outline.
        float sunward=step(0.,edge.x<edge.y?-uv.x:uv.y);
        float joint=line(d,.012,px)*fine;
        float bevel=line(d-.026,.014,px)*fine;
        c*=1.-(.68-.115*daylight)*joint+mix(-.28,.32,sunward)*bevel;
        float flash=.5+.5*cos(.82*z+.66*x+2.9*cloud.r+1.6*rim);
        vec3 copper=mix(vec3(.345,.093,.046),vec3(.482,.145,.098),daylight);
        vec3 gold=mix(vec3(.98,.47,.147),vec3(1.31,.688,.395),daylight);
        vec3 metal=mix(copper,gold,flash*.83+.17*silk.r);
        metal+=vec3(.39,.24,.095)*(glimmer+vein*.32);
        float band=line(lane+.29,.31,px);
        c=mix(c,mix(vec3(.214,.041,.111),vec3(.601,.213,.314),daylight)*polish,band);
        float foil=max(line(lane+.035,.049,px),line(lane+.54,.034,px));
        float stud=abs(lane+.28)+abs(fract((x+z)*.72)-.5);
        float filigree=max(foil,line(stud,.145,px)*fine);
        // Articulated eightfold rose windows on the long aisle. Fold the
        // octant algebraically to keep the far inlay smooth at grazing angles.
        float crestZ=z>46.?76.:z>15.?29.:z< -13.?-22.:0.;
        vec2 h=abs(vec2(p.x,z-crestZ));
        float extent=crestZ==0.?8.36:4.05;
        float r=length(h);
        if(r<extent+.28){
          vec2 k=vec2(max(h.x,h.y),min(h.x,h.y));
          if(k.y>.41421356*k.x)k=vec2(k.x+k.y,k.x-k.y)*.70710678;
          float petal=length((k-vec2(.55*extent,0.))*vec2(.64,1.36))-.208*extent;
          float star=k.x+1.3*k.y-.755*extent;
          float edgeRose=min(abs(petal),abs(star));
          vec3 enamel=mix(mix(vec3(.167,.046,.123),vec3(.526,.137,.238),daylight),
            mix(vec3(.494,.14,.211),vec3(1.01,.462,.566),daylight),clamp(k.x/extent,0.,1.));
          c=mix(c,enamel*polish,.82*(1.-smoothstep(-px,px,petal)));
          vec3 iris=mix(mix(vec3(.076,.067,.188),vec3(.663,.43,.637),daylight),
            mix(vec3(.291,.162,.253),vec3(1.13,.833,.774),daylight),clamp(1.8*k.y/extent+.43*cloud.r,0.,1.));
          c=mix(c,iris*polish,.88*(1.-smoothstep(-px,px,star)));
          c*=1.-.36*line(edgeRose,.078,px);
          float floral=max(line(edgeRose,.038,px),line(r-extent,.056,px));
          floral=max(floral,line(r-extent*.924,.029,px));
          float bead=abs(k.x-extent*.961)+abs(k.y);
          floral=max(floral,line(bead,.027*extent,px));
          filigree=max(filigree,floral);
        }
        c=mix(c,metal,filigree);
        float night=1.-.40*smoothstep(37.,66.,x)-.24*smoothstep(54.,87.,abs(z-24.));
        c*=night*(.76+.21*path+.075*cos(x*.22+z*.12)+daylight*(.105-.084*path));
        c+=vec3(.023,.131,.185)*light.b*polish;
        c.b*=1.-.34*light.g;
        // The shadow map is baked into the red channel. Cool only the
        // sheltered stone; sun-facing joints and pink inlays retain colour.
        c*=vec3(.23+.77*light.r)+daylight*(1.-light.r)*vec3(.032,.167,.385);
        c+=vec3(.44,.156,.038)*light.g*(.49+.46*polish+.19*path)*(.58+.42*light.r);
        c+=mix(vec3(.017,.024,.062),vec3(.071,.108,.158),daylight)*rim*polish;
        c+=vec3(.83,.366,.092)*glimmer*(.39+.56*filigree+.16*path)*(1.-.92*joint);
        float footing=smoothstep(3.66,4.58,court);
        c*=vec3(.26+.74*footing)+daylight*(1.-footing)*vec3(.019,.14,.331);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  return new THREE.Mesh(paving,stone);
}

// A small hand-drawn cluster of five-petalled blossoms. These cards break up
// the silhouettes of the solid crowns, without a transparent sorting pass.
function *blossomStamp():Step<THREE.DataTexture> {
  const n=128,data=new Uint8Array(n*n*4);
  const florets=[
    [21,46,19],[32,86,21],[87,103,20],[93,30,23],[104,67,21],
    [58,24,19],[60,90,24],[34,62,23],[75,57,27],
  ];
  for(let i=0;i<florets.length;i++) {
    const [u,v,r]=florets[i];
    for(let y=v-r;y<=v+r;y++)for(let x=u-r;x<=u+r;x++) {
      const dx=x-u,dy=y-v,l=Math.sqrt(dx*dx+dy*dy)/r;
      if(l>1)continue;
      const petal=cos(5*Math.atan2(dy,dx)+i);
      const w=.8+.19*petal-.07*Math.max(0,petal)**12;
      if(l>w)continue;
      const k=Math.min(1,.28+.8*l+.12*petal),p=4*(y*n+x);
      data[p]=255;
      data[p+1]=l<.16?203:66+184*k;
      data[p+2]=l<.16?99:113+138*k;
      data[p+3]=255;
    }
    yield;
  }
  const map=filteredTexture(data,n,n);
  map.colorSpace=THREE.SRGBColorSpace;
  return map;
}

class Blossoms extends Paint {
  private readonly uv:Float32Array;
  constructor(maxCards:number) {
    super(maxCards*4,maxCards*2);
    this.uv=new Float32Array(maxCards*8);
  }
  spray([x,y,z]:Point,r:number,a:number,pitch:number,c:number) {
    const u=r*cos(a),v=-r*sin(a),rise=r*cos(pitch),dx=r*sin(a)*sin(pitch),dz=r*cos(a)*sin(pitch);
    const i=this.put(x-u-dx,y-rise,z-v-dz,c,1);
    this.put(x+u-dx,y-rise,z+v-dz,c,1);
    this.put(x+u+dx,y+rise,z+v+dz,c,1);
    this.put(x-u+dx,y+rise,z-v+dz,c,1);
    this.tri(i,i+1,i+2);this.tri(i,i+2,i+3);
    const t=i*2;
    this.uv[t+2]=this.uv[t+4]=this.uv[t+5]=this.uv[t+7]=1;
  }
  override *build(lamps?:Float32Array):Step<THREE.BufferGeometry> {
    const g=yield* super.build(lamps);
    g.setAttribute('uv',new THREE.BufferAttribute(this.uv.subarray(0,this.vertices*2),2));
    return g;
  }
}

// Fade the sheltered underside into blue-violet. Only outer branches near a
// lamppost pick up its honey-coloured light, on both the crown and its cards.
// Preselect the nearest lantern at each quarter metre along the avenues.
// Keep the final falloff continuous at full vertex precision.
function nearestLamps(){
  const near=new Float32Array(4*183);
  for(let i=0;i<near.length;i++){
    const z=i*.25-78;
    let lamp=lampRows[0];
    for(const q of lampRows)if(Math.abs(z-q)<Math.abs(z-lamp))lamp=q;
    near[i]=lamp;
  }
  return near;
}

function orchardLight(xyz:Float32Array,ink:Uint8ClampedArray,lamps:Float32Array,start:number,end:number) {
  for(let i=start;i<end;i+=3){
    const x=Math.abs(xyz[i]),y=xyz[i+1],z=xyz[i+2];
    const dx=x-avenue,dy=y-4.27,dz=z-lamps[Math.round((z+78)*4)];
    const incident=Math.max(0,1-(dx*dx+dy*dy+dz*dz)/99),amber=incident*incident;
    const sky=Math.min(1,y*.088);
    ink[i]=ink[i]*(.21+.44*sky+.94*amber)+26*amber;
    ink[i+1]=ink[i+1]*(.23+.39*sky+.68*amber)+11*amber;
    ink[i+2]=ink[i+2]*(.5+.43*sky-.21*amber)+3*sky;
  }
}

function *cherryTree(wood:Paint,bloom:Blossoms,x:number,z:number,compact:boolean,seed:number,small=false) {
  const random=gardener(seed),h=7+random()*2.3,n=small?6:compact?7:10;
  if(small){wood.espalier(x,z);bloom.espalier(x,z);}
  const lift:Point=[x+.7*random()-.35,h*.29,z+.5*random()-.25];
  const crotch:Point=[x+.7*random()-.35,h*.58,z+.7*random()-.35];
  // A low stepped planter with a verdigris sill, fresh spring shoots and buds.
  wood.turn(x,z,small?12:20,[[0,3,plum],[.16,3,plum],[.24,2.84,brass],[.54,2.78,ruby],
    [.61,2.92,gold],[.69,2.92,ivory],[.69,2.68,ivory],[.61,2.62,brass],[.61,0,0x254547]]);
  yield;
  const buds=small?14:34;
  for(let i=0;i<buds;i++){
    const a=i*tau/buds,w=.26+.24*random(),r=1.52+.93*random();
    const base=ring(x,.605,z,r,a);
    for(let j=-1;j<=1;j++){
      const p=a+.11*j;
      wood.face(j===0?0x519488:i%2?0x387566:0x295660,base,
        ring(x,.72+w*.46,z,r+.21,p-.09),ring(x,.8+w,z,r+.46,p),
        ring(x,.75+w*.49,z,r+.2,p+.09));
    }
    bloom.spray(ring(x,.95+w*.48,z,r+.11,a),.24+random()*.24,a,-.49,i%2?0xffc4d2:ivory);
  }
  yield;
  wood.rod([x,.59,z],lift,.6,0x673949,.41,9);
  wood.rod(lift,crotch,.45,0x75404c,.3,8);
  const limbs=small?5:7;
  for(let i=0;i<limbs;i++){
    if(i===3)yield;
    const a=i*2.4+.23*random(),base=i%2===0?crotch:lift;
    const crown=i===limbs-1;
    const r=crown?.36:2.25+random()*.69,top=h+(crown?1.16:i%2===0?.1:-1.16)+.74*random();
    const center=ring(x,top,z,r,a),joint=ring(x,base[1]+(top-base[1])*.44,z,r*.73,a-.21);
    wood.rod(base,joint,.21,0x834959,.15);
    wood.rod(joint,center,.171,0x773a55,.09);
    wood.rod(joint,ring(x,top-.24,z,r+.6,a+.44),.101,0x743348,.041,4);
    const [cx,cy,cz]=center,span=1.84+.53*random(),thick=span*(.62+.18*random());
    const mid=i%2?0xe86c93:0xeb75ad;
    const tiers=[[0,-.96,0x521b4c],[.83,-.65,0xad3569],[1,.01,mid],[.79,.65,0xffaac8],[0,1,0xffd1e2]];
    const first=wood.vertices;
    for(let t=0;t<tiers.length;t++){
      const [scale,rise,c]=tiers[t];
      for(let j=0;j<n;j++){
        const angle=tau*(j+.41*(t%2))/n;
        const y=cy+thick*(rise+(scale?.32*(random()-.5):0));
        wood.vertex(ring(cx,y,cz,span*scale*(.89+.21*random()),angle),c,.81+.23*random());
        if(!t)continue;
        const last=first+(t-1)*n,p=last+j,q=last+(j+1)%n;
        if(t>1)wood.tri(p,q,p+n);
        if(t<4)wood.tri(q,q+n,p+n);
      }
    }
    // Wrap sprays tangentially around the outer rim and canopy, including
    // a few overhanging clusters below the flower mass.
    const count=small?8:compact?12:21;
    for(let j=0;j<count;j++){
      const w=(j+.41*random())/count,az=j*2.4;
      const y=(w-.5)*1.67,R=span*Math.sqrt(1-y*y)*(.98+.15*random());
      bloom.spray(ring(cx,cy+y*thick,cz,R,az),.59+.38*random(),az,-y+.26*(random()-.5),
        w<.25?0xff829e:w<.68?0xffb7cb:0xffdfe5);
    }
  }
  if(small){wood.espalier(0,0);bloom.espalier(0,0);}
}

function *scatterPetals(p:Paint,side:number,compact:boolean) {
  const random=gardener(side+529);
  for(let i=0;i<(compact?62:104);i++) {
    if(i%16===0)yield;
    const cx=side*(i%3===0?3.9+random()*2.55:8.8+random()*24),cz=-29+random()*127;
    if(Math.hypot(cx,cz)<5)continue;
    for(let j=0;j<7;j++){
      const a=tau*random(),x=cx+.74*(random()-.5),z=cz+2.24*(random()-.5);
      const b=.04+.062*random(),y=.006+.004*random();
      p.face(j%2?0xca7997:j%3?0xa3467a:0xdb948b,ring(x,y,z,b,a),ring(x,y,z,b*.51,a+1.57),
        ring(x,y+.017,z,b*.85,a+3.14),ring(x,y,z,b*.51,a-1.57));
    }
  }
}

function lantern(b:Paint,bulbs:Point[],x:number,z:number,h:number) {
  const accent=x<0?0xd34d76:0xe36e78;
  b.turn(x,z,8,[
    [0,.69,plum],[.19,.69,plum],[.29,.56,gold],[.51,.47,ruby],
    [.58,.54,brass],[.7,.38,gold],[.83,.21,plum],[2.99,.15,0x76334a],
    [3.1,.29,gold],[3.21,.23,ruby],[3.39,.61,brass],[3.49,.66,gold],
    [3.58,.44,plum],[3.76,.49,0xff7a36],[4.16,.56,0xffb949],[4.52,.49,gleam],[4.75,.43,0xff9a46],
    [4.87,.73,brass],[4.96,.79,gold],[5.08,.51,plum],[5.44,.18,accent],
    [5.5,.22,gold],[5.8,.11,brass],[h-.11,.078,0x8c4d4f],[h,.17,gold],
  ]);
  b.gem([x,h+.12,z],.21,.46,gleam);
  bulbs.push([x,h+.16,z],[x-.55*Math.sign(x),4.27,z]);
  for(let j=0;j<6;j++) {
    const a=tau*j/6;
    const waist=ring(x,4.16,z,.58,a);
    b.rod(ring(x,3.51,z,.46,a),waist,.034,brass,.029,4);
    b.rod(waist,ring(x,4.85,z,.46,a),.029,gold,.039,4);
    b.rod(ring(x,5.39,z,.21,a),ring(x,4.96,z,.78,a),.034,gold,.046,4);
    if(j%2)continue;
    const tassel=ring(x,4.49,z,.74,a);
    b.rod(ring(x,4.93,z,.74,a),tassel,.018,gold,.015,3);
    b.gem(tassel,.084,.157,accent,4);
    b.rod(tassel,ring(x,4.03,z,.74,a),.028,accent,.063,4);
  }
}

// Woven swags between lamp posts. The centre is kept higher than the
// fountain crown. The approach *outside* the gate has no cross-aisle banner.
function *garland(b:Paint,bulbs:Point[],station:number,h:number,index:number) {
  const shades=[0xe13b6b,0xf28b6c,0x269899,0xe06490,0x971752,0xda893e];
  const strand=(u:number):Point=>[avenue*(2*u-1),h-2.46*(1-(2*u-1)**2),station+.55*sin(u*tau)];
  let prev=strand(0),prevHem=prev;
  for(let j=1;j<=36;j++){
    if(j%9===0)yield;
    const u=j/36,next=strand(u),[x,y,z]=next;
    b.rod(prev,next,.025,gold,.025,3);
    const hem:Point=j%12===0?next:[x,y-.58*Math.abs(sin(3*Math.PI*u)),z-.17*sin(u*tau)];
    const cloth=j<=12||j>24?ruby:blush;
    if(j%12===1)b.face(cloth,prev,hem,next);
    else if(j%12===0)b.face(cloth,prev,prevHem,next);
    else b.face(cloth,prev,prevHem,hem,next);
    if(j%12!==1&&j%12!==0)b.rod(prevHem,hem,.039,brass,.039,3);
    prev=next;prevHem=hem;
    if(j===36)continue;
    const c=shades[(j+index)%shades.length];
    // Globes and folded pointed standards, trimmed with a rose-gold hem.
    const drop=.79+.28*sin(j*1.44);
    b.rod(next,[x,y-drop,z],.018,gold,.012,3);
    b.gem([x,y-drop,z],.158,.228,j%2?gleam:0xff8954,6);
    bulbs.push([x,y-drop,z]);
    if(Math.abs(x)<4.3)continue;
    const [cx,cy,cz]=strand((j-.5)/36);
    const w=.515,v=cy-.29,l=.84+.41*(j%3===1?1:0);
    const left:Point=[cx-w,v-l*.7,cz+.067],right:Point=[cx+w,v-l*.7,cz+.067];
    const tip:Point=[cx,v-l,cz+.097];
    // The fold catches the light from the adjacent pendant. Darken the
    // gathered top and leave an embroidered diamond on every third flag.
    const first=b.vertices;
    b.vertex([cx-w,v,cz],c,.68); b.vertex([cx,v,cz],c,.45); b.vertex([cx+w,v,cz],c,.74);
    b.vertex(left,c,1.16); b.vertex([cx,v-l*.7,cz+.12],c,.71); b.vertex(right,c,1.43);
    b.vertex(tip,c,.9);
    b.tri(first,first+1,first+4); b.tri(first,first+4,first+3);
    b.tri(first+1,first+2,first+5); b.tri(first+1,first+5,first+4);
    b.tri(first+3,first+4,first+6); b.tri(first+6,first+4,first+5);
    b.face(gold,left,tip,[cx,v-l-.081,cz+.097],[cx-w,v-l*.7-.081,cz+.067]);
    b.face(gold,right,tip,[cx,v-l-.081,cz+.097],[cx+w,v-l*.7-.081,cz+.067]);
    if(j%3===1)b.gem([cx,v-.42,cz+.065],.129,.275,gold,4);
  }
}

function boundary(b:Paint) {
  const rim:Point[]=[[-75,0,105],[75,0,105],[75,0,-78],[-75,0,-78]];
  for(let i=0;i<4;i++){
    const a=rim[i],d=rim[(i+1)%4];
    let y=0;
    for(const [t,c] of [[-.21,brass],[-.59,plum],[-.69,gold],[-5.8,0x492547]]){
      b.face(c,[a[0],y,a[2]],[d[0],y,d[2]],[d[0],t,d[2]],[a[0],t,a[2]]);
      y=t;
    }
  }
}

const jetHeight=(t:number)=>2.42+3.14*t-4.80*t*t;
const jetRadius=(t:number)=>1.03+1.69*t;

function *fountain(p:Paint,compact:boolean) {
  const n=compact?48:80;
  p.turn(0,0,n,[
    [0,3.75,plum],[.111,3.75,plum],[.164,3.69,brass],[.185,3.61,gold],
    [.185,3.48,ivory],[.267,3.42,blush],[.32,3.42,brass],[.38,3.49,gold],
    [.64,3.55,ruby],[.72,3.61,brass],[.81,3.63,gold],[.9,3.54,ivory],
    [.91,3.32,ivory],[.86,3.24,brass],[.755,3.2,0x12364f],
    [.764,3.14,0x177594],[.772,2.99,0x33b1b3],[.758,2.28,0x136b8a],
    [.77,1.81,0x135977],[.755,1.1,0x183869],[.77,.8,0x277a90],[.77,0,0x123057],
  ]);
  yield;
  // Gold and garnet guilloche, alternately set with tiny aquamarines.
  for(let i=0;i<48;i++){
    const a=i*tau/48;
    const l=ring(0,.53,0,3.539,a-.054),r=ring(0,.53,0,3.539,a+.054);
    p.face(gold,ring(0,.39,0,3.507,a),l,ring(0,.67,0,3.58,a),r);
    if(i%2===0)p.gem(ring(0,.531,0,3.551,a),.075,.1,i%4?opal:blush,5);
  }
  yield;
  p.turn(0,0,n/2,[
    [.74,1.06,plum],[.84,.99,brass],[.91,.93,gold],[1.07,.77,ivory],
    [1.14,.83,brass],[1.22,.69,gold],[1.52,.51,ruby],[1.74,.46,plum],
    [1.87,.67,brass],[1.93,.71,gold],[2.07,.94,ivory],[2.32,1.22,blush],
    [2.43,1.25,gold],[2.49,1.17,ivory],[2.47,1.11,brass],[2.43,1.04,opal],
    [2.439,.55,0x27809b],[2.43,.3,0x14667c],[2.69,.23,opal],[3.33,.12,0x62e2d4],[3.52,0,gleam],
  ]);
  yield;
  for(let i=0;i<16;i++){
    const a=i*tau/16,tall=i%2===0;
    const foot=ring(0,1.85,0,.65,a),shoulder=ring(0,2.16,0,1.19,a);
    const tip=ring(0,tall?2.74:2.53,0,tall?1.38:1.46,a);
    for(const k of [-1,1]){
      const lip=ring(0,2.28,0,1.265,a+.187*k);
      p.face(tall?blush:ruby,foot,shoulder,lip,undefined,k<0?.83:1);
      p.face(tall?ivory:0xffafaf,shoulder,lip,tip,undefined,k<0?.88:1);
      p.rod(lip,tip,.025,brass,.014,4);
    }
    p.rod(foot,shoulder,.024,gold,.02,4);
    p.rod(shoulder,tip,.02,gold,.011,4);
    if(tall)p.gem(tip,.068,.087,gleam);
  }
  for(let i=0;i<8;i++) {
    if(i%2===0)yield;
    const a=tau*(i+.5)/8,segments=compact?14:21,width=compact?6:8;
    const first=p.vertices;
    // Continuous water tubes follow the parabolic centreline. Orthogonal
    // sections avoid cracks in a stream as it turns over its peak.
    for(let j=0;j<=segments;j++){
      const t=j/segments,dy=3.14-9.6*t,s=1/Math.hypot(1.69,dy);
      const r=jetRadius(t),y=jetHeight(t),d=.065-.026*t+.013*sin(t*Math.PI);
      for(let k=0;k<width;k++){
        const angle=k*tau/width,u=d*cos(angle),v=d*sin(angle);
        const rad=r+v*dy*s;
        const cast=k===0?0xffc77c:k===width-1?0xacf6ec:k===1?0x2997ac:
          k<width*.6?0x125081:opal;
        p.vertex([sin(a)*rad+u*cos(a),y-1.69*v*s,cos(a)*rad-u*sin(a)],
          cast,.82+.17*cos(15*t+a)+.14*sin(27*t));
        if(j===0)continue;
        const f=first+(j-1)*width+k,g=first+(j-1)*width+(k+1)%width;
        p.tri(f,g,g+width);p.tri(f,g+width,f+width);
      }
    }
    const [x,,z]=ring(0,0,0,jetRadius(1),a);
    p.turn(x,z,16,[[.785,.16,opal],[.82,.116,0x86f6e8],[.878,0,opal]]);
    for(const wave of [.221,.431]){
      p.turn(x,z,20,[[.782,wave-.014,opal],[.785,wave,0x53cfde]]);
    }
    // Broken amber and blue starlight reflected in the lower basin.
    for(let j=0;j<8;j++){
      const r=1.23+.219*j,phi=a+.077*sin(j*2.76+i),w=.043+.027*cos(j+2*a);
      p.face(j%3?0x56bbb9:0xe8a672,ring(0,.781,0,r,phi-w),
        ring(0,.781,0,r+.024,phi),ring(0,.781,0,r,phi+w),ring(0,.781,0,r-.029,phi));
    }
  }
}

function *wishingStar():Step<THREE.BufferGeometry> {
  const star=new Paint(1400,1100);
  const point=(i:number,k:number,depth:number):Point=>{
    const r=(i%2?.325:i%4?.693:1.046)*k,a=i*tau/16;
    return [r*sin(a),r*cos(a),depth];
  };
  for(const sign of [-1,1]){
    for(let i=0;i<16;i++){
      const a=point(i,1,0),b=point(i+1,1,0),u=point(i,.83,sign*.088),v=point(i+1,.83,sign*.088);
      star.face(i%2?brass:gold,a,b,v,u);
      star.face(i%2?0xffad64:gleam,u,v,[0,0,sign*.372]);
    }
    star.gem([0,0,sign*.366],.177,.246,0xfaffef,8);
  }
  // Tilt the two jewelled armillary loops in opposite directions.
  for(const d of [-1,1]){
    yield;
    const pt=(a:number):Point=>[1.14*sin(a),.89*cos(a)+d*.41*sin(a),d*.6*cos(a)];
    for(let i=0;i<48;i++){
      const a=tau*i/48;
      star.rod(pt(a),pt(a+tau/48),.017,gold,.017,4);
      if(i%8===0)star.gem(pt(a),.066,.095,d>0?opal:gleam);
    }
  }
  return yield* star.build();
}

function *glowMap(spark:boolean):Step<THREE.DataTexture> {
  const n=64,data=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++){
    const v=(y+.5)/n*2-1;
    for(let x=0;x<n;x++){
      const u=(x+.5)/n*2-1;
      const r=Math.sqrt(u*u+v*v),f=Math.max(0,1-r);
      const rays=Math.max(0,1-12*Math.min(Math.abs(u),Math.abs(v)));
      const i=4*(n*y+x);
      data[i]=255;data[i+1]=255;data[i+2]=255;
      data[i+3]=Math.round(255*(spark?Math.min(1,1.8*f*f*f+rays*f):f*f*f));
    }
    if(y%16===15)yield;
  }
  const map=new THREE.DataTexture(data,n,n);
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

function *motes(positions:THREE.BufferAttribute,spark:boolean):Step<THREE.Points> {
  const map=yield* glowMap(spark);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',positions);
  const colours=new Float32Array(positions.count*3);
  const palette=spark?[0x74e5ff,0x86efd6,0xffae52]:[0xff9748,0xffac55,0xff7073];
  const tones=palette.map(c=>new THREE.Color(c));
  for(let i=0;i<positions.count;i++)tones[i%3].toArray(colours,i*3);
  g.setAttribute('color',new THREE.BufferAttribute(colours,3));
  if(spark)g.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,2.9,0),4.7);
  else g.computeBoundingSphere();
  const material=new THREE.PointsMaterial({
    map,size:spark?.49:4.48,vertexColors:true,
    opacity:spark?.89:.83,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  });
  return new THREE.Points(g,material);
}

const staged=Symbol('pink-plaza');

export class PinkPlaza {
  readonly group=new THREE.Group();
  private readonly materials=new Set<THREE.Material>();
  private readonly daylight={value:1};
  private halos?:THREE.PointsMaterial;
  private star!:THREE.Mesh;
  private spray!:THREE.BufferAttribute;
  private time=0;
  private disposed=false;

  constructor(compact:boolean,stage?:typeof staged) {
    this.group.name='pink-plaza';
    if(stage!==staged){
      const steps=this.build(compact);
      try{while(!steps.next().done){/* Synchronous preload. */}}
      catch(error){this.dispose();throw error;}
    }
  }

  static *assemble(compact:boolean):Step<PinkPlaza> {
    const plaza=new PinkPlaza(compact,staged);
    let complete=false;
    try{
      yield* plaza.build(compact);
      complete=true;
      return plaza;
    }finally{
      if(!complete)plaza.dispose();
    }
  }

  private *build(compact:boolean):Step {
    const add=(name:string,object:THREE.Mesh|THREE.Points)=>{
      object.name='pink-'+name;
      if(Array.isArray(object.material))object.material.forEach(m=>this.materials.add(m));
      else this.materials.add(object.material);
      this.group.add(object);
    };
    add('promenade',yield* promenade(this.daylight));
    yield;
    const map=yield* blossomStamp();
    const enamel=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,vertexColors:true});
    const florets=new THREE.MeshBasicMaterial({map,alphaTest:.32,side:THREE.DoubleSide,vertexColors:true});
    // A cancelled build may own these before either row has been mounted.
    this.materials.add(enamel);
    this.materials.add(florets);
    yield;
    const ornaments=new Paint(25000,20000),bulbs:Point[]=[];
    const cards=2*(compact?62:104)*7;
    const petals=new Paint(cards*4,cards*2),lamps=nearestLamps();
    boundary(ornaments);
    yield;
    for(const side of [-1,1]){
      const wood=new Paint(compact?12000:12800,compact?10400:11300);
      const bloom=new Blossoms(compact?1100:1540);
      for(const [i,z] of groveRows.entries()){
        yield* cherryTree(wood,bloom,side*avenue,z,compact,10304+347*i+side*104);
        yield;
      }
      for(const [i,z] of wallRows.entries()){
        yield* cherryTree(wood,bloom,side*wall,z,compact,15940+293*i+side*734,true);
        yield;
      }
      for(const z of lampRows){
        lantern(ornaments,bulbs,avenue*side,z,postHeight(z));
        yield;
      }
      for(const z of [-15,0,15,30]){
        // Positions of the twin hanging paper lanterns under each awning.
        bulbs.push([side*19.25,2.54,z-2.578],[side*19.25,2.54,z+2.578]);
      }
      const row=side<0?'west':'east';
      add(row+'-cherries',new THREE.Mesh(yield* wood.build(lamps),enamel));
      yield;
      add(row+'-blossoms',new THREE.Mesh(yield* bloom.build(lamps),florets));
      yield* scatterPetals(petals,side,compact);
      yield;
    }
    for(const [j,z] of lampRows.entries()){
      if(z<50)yield* garland(ornaments,bulbs,z,postHeight(z),j);
    }
    add('lantern-walk',new THREE.Mesh(yield* ornaments.build(),enamel));
    yield;
    add('petal-trail',new THREE.Mesh(yield* petals.build(),enamel));
    yield;
    const basin=new Paint(compact?6800:9400,compact?6500:9800);
    yield* fountain(basin,compact);
    add('lotus-fountain',new THREE.Mesh(yield* basin.build(),enamel));
    yield;
    this.star=new THREE.Mesh(yield* wishingStar(),enamel);
    add('wishing-star',this.star);
    yield;
    bulbs.push([0,4.49,.45],[0,4.49,-.45]);
    const halos=new Float32Array(bulbs.length*3);
    for(let i=0;i<bulbs.length;i++)halos.set(bulbs[i],i*3);
    const lanterns=yield* motes(new THREE.BufferAttribute(halos,3),false);
    add('lantern-halos',lanterns);
    if(lanterns.material instanceof THREE.PointsMaterial){
      this.halos=lanterns.material;
      this.setDaylight(1);
    }
    yield;
    this.spray=new THREE.BufferAttribute(new Float32Array((compact?104:168)*3),3)
      .setUsage(THREE.DynamicDrawUsage);
    this.animate();
    add('fountain-spray',yield* motes(this.spray,true));
  }

  private animate(){
    this.star.position.y=4.49+.087*sin(this.time*1.5);
    this.star.rotation.set(.106*cos(this.time*.72),.55*sin(this.time*.65),.09*cos(this.time*.44));
    // A moving chain of beads follows each stream; the other particles
    // rebound at its exact landing point before settling back into the pool.
    for(let i=0;i<this.spray.count;i++){
      const a=tau*(i%8+.5)/8;
      const phase=i*.61803398875,k=i%3;
      const t=(phase+this.time*(k===0?.87:k===1?1.36:.34))%1;
      if(k===0) {
        const r=jetRadius(t)+.054*sin(i*32);
        this.spray.setXYZ(i,r*sin(a),jetHeight(t)+.041,r*cos(a));
      } else if(k===1) {
        const d=i*2.397,l=.43*t;
        this.spray.setXYZ(i,jetRadius(1)*sin(a)+l*sin(d),.77+(1.36+.76*cos(i))*t*(1-t),
          jetRadius(1)*cos(a)+l*cos(d));
      } else {
        const theta=i*2.4+this.time*.43,r=1.4+.39*cos(i+3*t);
        this.spray.setXYZ(i,r*sin(theta),.68+4.5*t,r*cos(theta));
      }
    }
    this.spray.needsUpdate=true;
  }

  setDaylight(amount:number) {
    if(this.disposed||!Number.isFinite(amount))return;
    const day=THREE.MathUtils.clamp(amount,0,1);
    this.daylight.value=day;
    if(this.halos)this.halos.opacity=.83*(1-.88*day);
  }

  update(dt:number,reduced:boolean) {
    if(this.disposed||reduced||!Number.isFinite(dt)||dt<=0)return;
    this.time+=Math.min(.1,dt);
    this.animate();
  }

  dispose() {
    if(this.disposed)return;
    this.disposed=true;
    for(const part of this.group.children){
      if(part instanceof THREE.Mesh||part instanceof THREE.Points)part.geometry.dispose();
    }
    for(const m of this.materials){
      if(m instanceof THREE.MeshBasicMaterial||m instanceof THREE.PointsMaterial)m.map?.dispose();
      if(m instanceof THREE.ShaderMaterial){
        m.uniforms.marble.value.dispose();
        m.uniforms.illumination.value.dispose();
      }
      m.dispose();
    }
    this.materials.clear();
    this.group.removeFromParent();
    this.group.clear();
  }
}

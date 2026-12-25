import * as THREE from 'three';
import { createCutStone } from './painterly/cutStone';
import { dawnBraziers } from './dawnBraziers';
import type { Brazier } from './painterly/brazierFire';

/** Share the same six wall sockets with the flames, voussoirs, paving
 * and tunnel rock. No additional Three point-light variants are needed. */
export function illuminatePassage(material:THREE.Material, sockets:THREE.Vector3[], basalt=false){
  const compile=material.onBeforeCompile;
  const key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'-dawn-lamps-'+sockets.length;
  material.onBeforeCompile=function(shader,r){
    compile.call(this,shader,r);
    if(sockets.length)shader.uniforms.dawnLamp={value:sockets};
    const ink=basalt?'col':'cStone';
    const surface=basalt?'face':'n';
    const output='gl_FragColor = vec4(air('+ink+', vWorld), 1.0);';
    if(sockets.length)shader.fragmentShader=shader.fragmentShader
      .replace('void main()',`uniform vec3 dawnLamp[${sockets.length}];\nvoid main()`);
    const lamps=sockets.length?`
        if(vWorld.z>23.){
          vec3 spill=vec3(0.);
          for(int i=0;i<${sockets.length};i++){
            vec3 d=dawnLamp[i]-vWorld;
            float r2=dot(d,d);
            float reach=(1.-smoothstep(12.,43.,r2))/(1.+.34*r2);
            float incidence=max(dot(${surface},d)*inversesqrt(.015+r2),0.);
            spill+=vec3(1.,.35,.066)*(.22+.78*incidence)*reach;
          }
          ${ink}+=spill*(.21+.82*${ink});
        }`:'';
    shader.fragmentShader=shader.fragmentShader.replace(output,`
        ${lamps}
        if(vWorld.z<3.) {
          vec3 p=vec3(abs(vWorld.x),vWorld.yz);
          vec3 normalGate=vec3(sign(vWorld.x)*${surface}.x,${surface}.yz);
          if(abs(p.z+4.6)<4.4){
            // Pools coincide with the blue lantern, pendant and keystone.
            vec3 ray=vec3(4.45,2.04,-3.75)-p;
            float d=dot(ray,ray);
            float spill=(.19+.81*max(0.,dot(ray,normalGate)*inversesqrt(d+.02)))/(1.+.84*d);
            ray=vec3(5.05,4.26,-4.35)-p;
            d=dot(ray,ray);
            spill+=(.22+.78*max(0.,dot(ray,normalGate)*inversesqrt(d+.02)))/(1.+1.4*d);
            ray=vec3(0.,13.96,-3.58)-p;
            spill+=.24/(1.+1.55*dot(ray,ray));
            ${ink}+=vec3(.027,.33,.39)*spill*(1.-smoothstep(2.8,4.4,abs(p.z+4.6)));
          }
          // The opening lights the same two ellipses that the shafts
          // strike. Floor and inclined rock get different incident light.
          vec2 delta=(vWorld.xz-vec2(-1.,-25.))*.116;
          vec2 back=(vWorld.xz-vec2(0.,-45.))*.138;
          float facing=clamp(.23+.77*${surface}.y,.0,1.);
          ${ink}+=(vec3(.18,.126,.056)*(1.-smoothstep(.06,1.,dot(delta,delta)))
                 +vec3(.037,.177,.186)*(1.-smoothstep(.06,1.,dot(back,back))))*facing;
          ${basalt?`
            float wet=(1.-smoothstep(-3.4,-.64,p.y))*smoothstep(-4.6,-2.8,p.z);
            float ledge=clamp(.24+.71*normalGate.y+.18*normalGate.z,0.,1.);
            float flank=1.-smoothstep(4.,13.,abs(p.z+.61));
            float crown=smoothstep(20.,42.,p.y);
            col*=1.-.34*wet;
            col+=vec3(.013,.11,.126)*wet*(.36+.64*normalGate.z*normalGate.z);
            col+=(vec3(.083,.102,.135)*flank+vec3(.071,.12,.135)*crown)*ledge;
          `:''}
        }
        ${output}`);
  };
}

type Point = [number, number, number];
type Section = [number, number]; // height, length along the bridge
type Floor = (z: number) => number;

/** A single draw of dimensioned masonry. Each face has its own metre axes for
 * the joint brush. The top bevel follows the four actual corners of each stone. */
export class CrossingStone {
  private pos: number[] = [];
  private uv: number[] = [];
  private cut: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private color = new THREE.Color();
  private seed = 0;

  constructor(private floor: Floor) {}

  private begin(color: string) {
    this.color.set(color);
    this.seed = (this.seed + 0.61803398875) % 1;
  }

  private face(a: Point, b: Point, c: Point, d: Point) {
    const offset = this.pos.length / 3;
    const length = (p: Point, q: Point) => Math.hypot(p[0]-q[0], p[1]-q[1], p[2]-q[2]);
    const w = (length(a,b) + length(c,d)) * 0.5;
    const h = (length(a,d) + length(b,c)) * 0.5;
    for (const p of [a,b,c,d]) {
      this.pos.push(...p);
      this.cut.push(w,h,this.seed);
      this.colors.push(this.color.r,this.color.g,this.color.b);
    }
    this.uv.push(0,0, 1,0, 1,1, 0,1);
    this.indices.push(offset,offset+1,offset+2,offset,offset+2,offset+3);
  }

  private sides(base: Point[], top: Point[]) {
    for (let i=0; i<4; i++) {
      const j = (i+1)%4;
      this.face(base[i],base[j],top[j],top[i]);
    }
  }

  block(x: number, width: number, from: number, to: number, bottom: number, top: number,
    tint: string, bevel = 0, slope = true) {
    const ring = (h: number, inset: number): Point[] => {
      const l = x-width/2+inset, r = x+width/2-inset;
      const z0 = from+inset, z1 = to-inset;
      const y0 = h + (slope ? this.floor(z0) : 0), y1 = h + (slope ? this.floor(z1) : 0);
      return [[l,y0,z0],[l,y1,z1],[r,y1,z1],[r,y0,z0]];
    };
    this.begin(tint);
    const foot = ring(bottom,0);
    const rim = ring(top-bevel,0);
    const cap = bevel ? ring(top,bevel) : rim;
    this.sides(foot,rim);
    if (bevel) this.sides(rim,cap);
    this.face(cap[0],cap[1],cap[2],cap[3]);
    this.face(foot[3],foot[2],foot[1],foot[0]);
  }

  // Extrude a masonry section across the full width of the barrel vault.
  vault(profile: Section[], halfWidth: number, tint: string) {
    this.begin(tint);
    const end = (x: number) => profile.map(([y,z]): Point => [x,y,z]);
    const l = end(-halfWidth), r = end(halfWidth);
    this.face(l[3],l[2],l[1],l[0]);
    this.face(r[0],r[1],r[2],r[3]);
    this.sides(l,r);
  }

  build(lowSpec: boolean, fires: Brazier[]) {
    // The compact rig has no point lights. Carry warmth on the stone vertices
    // there, using exactly the same sockets as the full rig.
    if (lowSpec) {
      for (let i=0; i<this.pos.length; i+=3) {
        for (const fire of fires) {
          const d = Math.hypot(this.pos[i]-fire.x, this.pos[i+1]-fire.y-0.34, this.pos[i+2]-fire.z);
          const warm = 1 - THREE.MathUtils.smoothstep(d,0.2,6.2);
          this.colors[i] *= 1 + 1.55 * warm;
          this.colors[i+1] *= 1 + 0.38 * warm;
          this.colors[i+2] *= 1 - 0.16 * warm;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    geo.setAttribute('cutSize',new THREE.Float32BufferAttribute(this.cut,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    const mat = createCutStone('#ffffff','arch');
    mat.vertexColors = true;
    // Window light dies away inside the passage. The near fire illuminates
    // the inward parapet face and a broken streak on the damp flagstones.
    const compile=mat.onBeforeCompile;
    mat.customProgramCacheKey=()=> 'dawn-ashlar';
    mat.onBeforeCompile=(shader,renderer)=>{
      compile.call(mat,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('gl_FragColor = vec4(air(cStone',`
        vec2 q=vWorld.xz;
        vec2 side=vec2(abs(q.x),q.y);
        float span=clamp(floor((q.y+2.)/8.),0.,2.);
        float fireZ=span*8.+2.;
        float bed=span==1.?1.15:.575;
        vec3 ray=vec3(sign(q.x)*5.68,bed+2.51,fireZ)-vWorld;
        float dist2=dot(ray,ray);
        float heat=(1.-smoothstep(6.,39.,dist2))/(1.+.28*dist2);
        vec3 L=normalize(ray);
        vec3 V=normalize(cameraPosition-vWorld);
        float wet=aNoise(q*vec2(3.1,1.6))*.38+aNoise(q*.87)*.62;
        vec3 amber=vec3(1.,.396,.082);
        vec3 mineral=vec3(.047,.58,.84);
        float spec=pow(max(dot(reflect(-L,n),V),0.),14.);
        float foot=1.-smoothstep(.18,1.13,5.32-side.x);
        float bridge=smoothstep(-3.,-1.,q.y)*(1.-smoothstep(21.,23.,q.y));
        float tread=bridge*max(n.y,0.)*(1.-smoothstep(5.15,5.23,side.x));
        float grit=smoothstep(.28,.71,wet);
        cStone*=1.-.32*foot*tread-.09*grit;
        cStone+=amber*heat*(pigment*(.54+1.7*max(dot(L,n),0.))+.47*spec*grit);
        // Cool reflection on the spring line of the vault, fading into river silt.
        float submerged=1.-smoothstep(-3.6,-1.65,vWorld.y+.3*wet);
        cStone=mix(cStone,cStone*vec3(.37,.62,.61),submerged);
        cStone+=mineral*(.019+.105*wet)*(1.-smoothstep(-2.,.6,vWorld.y))*(1.-submerged);
        float rim=abs(side.x-3.54);
        float seam=min(abs(rim-.13),abs(rim-.207));
        float px=min(.08,fwidth(seam));
        float stroke=1.-smoothstep(.006,.027+px,seam);
        float knot=abs(fract((q.y-.5)*.5)-.5)*2.;
        float chip=1.-smoothstep(.084,.12+px,rim+.79*knot);
        cStone=mix(cStone,vec3(.028,.074,.095),tread*.84*(1.-smoothstep(.19,.24+px,rim)));
        cStone+=tread*(amber*stroke*(.34+.24*grit)+mineral*chip*.71);
        // Lead from the channel to the three pads without colouring the pads.
        float hall=1.-smoothstep(-4.,-2.,q.y);
        cStone*=1.-.23*hall;
        float rune=abs(length(q-vec2(0.,-18.5))-8.4);
        float trace=min(abs(rune-.19),rune);
        float orbit=1.-smoothstep(.025,.06+min(.12,fwidth(trace)),trace);
        cStone+=max(n.y,0.)*orbit*vec3(.24,.117,.038);
        gl_FragColor = vec4(air(cStone`);
    };
    const mesh = new THREE.Mesh(geo,mat);
    mesh.name = 'dawn-vaults-and-flagstones';
    return mesh;
  }
}

export function addDawnCrossing(group: THREE.Group, floor: Floor, lowSpec: boolean) {
  const stone = new CrossingStone(floor);
  const fires: Brazier[] = [];
  // Three low elliptical spans. The wedge shoulders also define the bottom
  // of each spandrel, so neither the rise nor the sloping deck leaves a gap.
  const spring = -2.65, count = 13;
  for (const center of [2,10,18]) {
    const rise = floor(center) - 0.53 - spring;
    for (let i=0; i<count; i++) {
      const key = i === 6;
      const section = (j: number, outer: boolean): Section => {
        const a = (j/count - 0.5) * Math.PI;
        return [spring + Math.cos(a) * (rise - (outer ? 0 : 0.52)),
          center + Math.sin(a) * (outer ? 3.54 : 3.04)];
      };
      const start = section(i,true), end = section(i+1,true);
      stone.vault([section(i,false),start,end,section(i+1,false)],key ? 5.61 : 5.52,
        key ? '#b4a282' : '#7f8a8c');
      stone.vault([start,[floor(start[1])-0.26,start[1]],[floor(end[1])-0.26,end[1]],end],5.35,'#485766');
    }
  }
  for (const z of [-2,6,14,22]) {
    stone.block(0,11.15,z-0.81,z+0.81,-5.8,spring-0.28,'#495363',0,false);
    stone.block(0,11.48,z-0.98,z+0.98,spring-0.31,spring,'#76828a',0.05,false);
    stone.block(0,10.82,z-0.46,z+0.46,spring,floor(z)-0.17,'#52616a',0,false);
  }
  // All joints stop at a dark bedding course. No horizontal slab intersects
  // the curved flags, including at the two walkable abutments.
  for (let i=0; i<24; i++) {
    const z = i-2;
    stone.block(0,11.46,z,z+1,-0.42,-0.019,'#394659');
    const cuts = i%2 ? [-5.11,-3.4,-1.72,0,1.72,3.4,5.11] : [-5.11,-4.24,-2.54,-0.82,0.82,2.54,4.24,5.11];
    for (let j=1; j<cuts.length; j++) {
      const x = (cuts[j-1]+cuts[j])/2;
      const tint = Math.abs(x) > 4 ? '#687681' : ['#929693','#858f91','#939994'][(j+i)%3];
      stone.block(x,cuts[j]-cuts[j-1]-0.012,z+0.007,z+0.993,-0.18,0.012,tint,0.021);
    }
    for (const side of [-1,1]) {
      stone.block(side*5.49,0.6,z,z+1,-0.16,0.22,'#546270',0.025);
      stone.block(side*5.49,0.48,z+0.004,z+0.996,0.2,0.77,'#77858a',0.016);
      if (i%2 === 0) stone.block(side*5.49,0.65,z+0.01,z+1.99,0.74,0.95,'#a0a29a',0.042);
    }
  }

  // Stepped foot, shaft, dark neck and cap. The three pairs line up over
  // the bridge's span centres and share a turned, rolled-lip bronze bowl.
  // A split nose shelters the pier. Its footing continues below the current.
  for (const z of [6,14]) for(const s of [-1,1]){
    for(let course=0;course<5;course++){
      const span=course===4?1.1:1.;
      const top=-3.66+(course+1)*.46;
      stone.block(s*5.59,.92*span,z-.83*span,z+.83*span,top-.46,top,
        course===4?'#a39173':'#667988',.026,false);
      stone.block(s*6.11,.42*span,z-.46*span,z+.46*span,top-.46,top,'#667988',.03,false);
    }
  }
  for (const z of [2,10,18]) {
    for (const side of [-1,1]) {
      const x = side*5.68, y = floor(z);
      stone.block(x,1.06,z-0.60,z+0.60,y-0.2,y+0.35,'#445364',0.045,false);
      stone.block(x,0.87,z-0.46,z+0.46,y+0.32,y+1.53,'#79838a',0.035,false);
      stone.block(x,0.94,z-0.49,z+0.49,y+1.5,y+1.65,'#465263',0,false);
      stone.block(x,1.07,z-0.55,z+0.55,y+1.64,y+1.88,'#a1a49a',0.055,false);
      fires.push({ x, y:y+2.14, z, width:0.68, height:1.12, cup:true });
      if (!lowSpec) {
        const lamp = new THREE.PointLight('#ff933b',19,7.7,1.45);
        lamp.position.set(x,y+2.48,z);
        group.add(lamp);
      }
    }
  }

  group.add(dawnBraziers(fires,lowSpec),stone.build(lowSpec,fires));
  return fires;
}

/** Continuous fault beds exposed between the columnar basalt buttresses.
 * Low faces stay behind the walkable floor. Only the high ledges overhang. */
export function addDawnShelves(group: THREE.Group, rock: THREE.Material, lowSpec: boolean) {
  const points: number[] = [];
  const divisions = lowSpec ? 26 : 44;
  const beds = [-5,3.8,7.2,9.4,14.8,16.3,22.2,27.4,35];
  const section = (i: number): Point[] => {
    const a = Math.PI * (i/divisions - 0.07);
    const x = Math.cos(a), z = -Math.sin(a);
    const wallX=Math.sign(x)*Math.abs(x)**.32,wallZ=z<0?-(Math.abs(z)**.3):z;
    const dip = 1.25*Math.sin(2*a+0.7) + 0.27*Math.cos(8*a);
    const fault = 0.8*Math.sin(17*a) + 0.46*Math.cos(39*a);
    const outline: Point[] = [];
    for (const [layer, height] of beds.entries()) {
      const y = height + dip + 0.17 * Math.sin(i + layer);
      const retreat = layer < 2 ? 2.68 : 0;
      const setback = retreat + fault + 0.86*Math.sin(layer*2.3+i*0.62);
      const ledge = 0.65 + 0.65 * Math.cos(layer*1.6 + i*0.4);
      const point = (dy: number, recess: number): Point =>
        [wallX*(24+setback+recess),y+dy,-18+wallZ*(46+setback+recess)];
      outline.push(point(-0.38,0.34),point(-0.14,-ledge),point(0.08,-ledge),point(0.24,0.74));
    }
    return outline;
  };
  let left = section(0);
  for (let i=1; i<=divisions; i++) {
    const right = section(i);
    for (let j=1; j<left.length; j++) {
      points.push(...left[j-1],...left[j],...right[j], ...left[j-1],...right[j],...right[j-1]);
    }
    left = right;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.computeVertexNormals();
  const shelves = new THREE.Mesh(geo,rock);
  shelves.name = 'dawn-bedded-wall';
  group.add(shelves);
}

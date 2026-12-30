import * as THREE from 'three';

export type P = readonly [number, number, number];
export type Palette = { velvet: number; silk: number; trim: number; jewel: number };
export const gold = 0xe7a347, honey = 0xffda81, cream = 0xffebd1, rose = 0xe65378;
export const plum = 0x67243d, wood = 0x93435a, jade = 0x20887e, leaf = 0x53ba95;
export const tau = Math.PI * 2;
type Ring = readonly [radius: number, elevation: number, color?: number];

// Keep the hot loops independent of the loader's suspend/resume state.
function sumFaces(pos:Float32Array,index:Uint32Array,normal:Float32Array,start:number,last:number) {
  for(let i=start;i<last;i+=3){
    const a=3*index[i],b=3*index[i+1],c=3*index[i+2];
    const ux=pos[c]-pos[b],uy=pos[c+1]-pos[b+1],uz=pos[c+2]-pos[b+2];
    const vx=pos[a]-pos[b],vy=pos[a+1]-pos[b+1],vz=pos[a+2]-pos[b+2];
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
    normal[a]+=x; normal[a+1]+=y; normal[a+2]+=z;
    normal[b]+=x; normal[b+1]+=y; normal[b+2]+=z;
    normal[c]+=x; normal[c+1]+=y; normal[c+2]+=z;
  }
}

function unitNormals(pos:Float32Array,normal:Float32Array,box:THREE.Box3,start:number,last:number) {
  const {min,max}=box;
  for(let i=start;i<last;i+=3){
    const x=normal[i],y=normal[i+1],z=normal[i+2];
    const scale=1/(Math.sqrt(x*x+y*y+z*z)||1);
    normal[i]=x*scale; normal[i+1]=y*scale; normal[i+2]=z*scale;
    min.x=Math.min(min.x,pos[i]); max.x=Math.max(max.x,pos[i]);
    min.y=Math.min(min.y,pos[i+1]); max.y=Math.max(max.y,pos[i+1]);
    min.z=Math.min(min.z,pos[i+2]); max.z=Math.max(max.z,pos[i+2]);
  }
}

function outerRadiusSq(pos:Float32Array,origin:THREE.Vector3,start:number,last:number) {
  let r=0;
  for(let i=start;i<last;i+=3){
    const x=pos[i]-origin.x,y=pos[i+1]-origin.y,z=pos[i+2]-origin.z;
    r=Math.max(r,x*x+y*y+z*z);
  }
  return r;
}

// Coordinates are in the shopkeeper's frame. The open side faces +Z.
// Each stall owns two indexed surfaces, including all the smallest wares.
export class Surface {
  private xyz: Float32Array;
  private rgb: Uint8Array;
  private ids: Uint32Array;
  private vertices = 0;
  private cursor = 0;
  private readonly inks = new Map<number, THREE.Color>();
  private readonly circles = new Map<number, Float64Array>();

  constructor(capacity: number, private readonly warm=false) {
    this.xyz=new Float32Array(3*capacity);
    this.rgb=new Uint8Array(3*capacity);
    this.ids=new Uint32Array(6*capacity);
  }

  private triangle(a: number,b: number,c: number) {
    if (this.cursor===this.ids.length) {
      const next=new Uint32Array(2*this.cursor);
      next.set(this.ids);
      this.ids=next;
    }
    this.ids[this.cursor++]=a;
    this.ids[this.cursor++]=b;
    this.ids[this.cursor++]=c;
  }

  // Unit vectors live only as long as this staging buffer. Float64 retains
  // the same rounding as evaluating the profile at each individual ring.
  private circle(n:number) {
    let ring=this.circles.get(n);
    if(!ring){
      ring=new Float64Array(2*n);
      for(let i=0;i<n;i++){
        const a=tau*i/n;
        ring[i*2]=Math.sin(a);
        ring[i*2+1]=Math.cos(a);
      }
      this.circles.set(n,ring);
    }
    return ring;
  }

  private dot(p: P, ink: number) {
    let color = this.inks.get(ink);
    if (!color) {
      color = new THREE.Color(ink);
      this.inks.set(ink, color);
    }
    const i=3*this.vertices;
    if (i===this.xyz.length){
      const xyz=new Float32Array(2*i),rgb=new Uint8Array(2*i);
      xyz.set(this.xyz); rgb.set(this.rgb);
      this.xyz=xyz; this.rgb=rgb;
    }
    this.xyz[i]=p[0]; this.xyz[i+1]=p[1]; this.xyz[i+2]=p[2];
    // The twin eave lanterns and silk screens tint the timber and goods.
    // Bake their soft falloff once. The unlit paper keeps its own colours.
    if(this.warm){
      const x=Math.abs(p[0]), y=p[1], z=p[2];
      const pool=1/(1+.73*(x-2.57)**2+.47*(y-2.54)**2+.62*(z-2.55)**2);
      const counter=1/(1+1.9*(y-1.62)**2+1.36*(z-2.63)**2);
      const window=1/(1+(y-1.95)**2+(z+2.16)**2);
      const amber=.32*pool+.29*counter+.31*window;
      this.rgb[i]=Math.min(255,Math.round(255*(color.r*(.56+amber)+.034*amber)));
      this.rgb[i+1]=Math.min(255,Math.round(255*(color.g*(.53+.82*amber)+.012*amber)));
      this.rgb[i+2]=Math.min(255,Math.round(255*color.b*(.57+.57*amber)));
    }else{
      this.rgb[i]=Math.round(255*color.r);
      this.rgb[i+1]=Math.round(255*color.g);
      this.rgb[i+2]=Math.round(255*color.b);
    }
    return this.vertices++;
  }

  face(color: number, a: P, b: P, c: P, d?: P) {
    const i = this.dot(a,color);
    this.dot(b,color); this.dot(c,color);
    this.triangle(i,i+1,i+2);
    if (d) {
      this.dot(d,color);
      this.triangle(i,i+2,i+3);
    }
  }

  sheet(ink: number, nu: number, nv: number, at: (u: number, v: number) => P) {
    const first = this.vertices;
    for (let j=0;j<=nv;j++) for (let i=0;i<=nu;i++) {
      this.dot(at(i/nu,j/nv),ink);
      if (i===nu || j===nv) continue;
      const a = first+j*(nu+1)+i, b = a+nu+1;
      this.triangle(a,a+1,b);
      this.triangle(b,a+1,b+1);
    }
  }

  // A mounted panel can omit the face entirely buried in the host timber.
  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, buried?: 'front'|'back') {
    const l=x-w/2, r=x+w/2, t=y+h/2, b=y-h/2, f=z+d/2, k=z-d/2;
    const a:P=[l,b,f], e:P=[r,b,f], i:P=[r,t,f], o:P=[l,t,f];
    const A:P=[l,b,k], E:P=[r,b,k], I:P=[r,t,k], O:P=[l,t,k];
    if (buried!=='front') this.face(color,a,e,i,o);
    if (buried!=='back') this.face(color,E,A,O,I);
    this.face(color,e,E,I,i); this.face(color,A,a,o,O);
    this.face(color,o,i,I,O); this.face(color,A,E,e,a);
  }

  // A single pole closes a spun surface. Repeated profile stations mark
  // a deliberate crease between the foot, wall, rim or cap.
  turn(color: number, x: number, y: number, z: number, profile: readonly Ring[], n=12, squash=1) {
    const ring=this.circle(n);
    let last=0;
    for (let j=0;j<profile.length;j++) {
      const [r,h,tint=color] = profile[j];
      const start=this.vertices;
      if (!r) this.dot([x,y+h,z],tint);
      else for (let k=0;k<n;k++) {
        this.dot([x+r*ring[k*2],y+h,z+r*squash*ring[k*2+1]],tint);
      }
      if (j) {
        const [prev,oldH]=profile[j-1];
        if (r!==prev || h!==oldH) for (let k=0;k<n;k++) {
          const next=(k+1)%n;
          if (prev) this.triangle(last+k,last+next,r?start+k:start);
          if (r) this.triangle(start+k,prev?last+next:last,start+next);
        }
      }
      last=start;
    }
  }

  pearl(color: number, x: number, y: number, z: number, r: number, h=r, d=r, n=10, rows=6) {
    const rings: Ring[]=[[0,-h]];
    for(let i=1;i<rows;i++){
      const t=Math.PI*(i/rows-.5);
      rings.push([r*Math.cos(t),h*Math.sin(t)]);
    }
    rings.push([0,h]);
    this.turn(color,x,y,z,rings,n,d/r);
  }

  // Tiny enamel pendants have a pointed tip and six catches of light.
  bead(color: number, x: number, y: number, z: number, r: number, h=r*1.45) {
    this.turn(color,x,y,z,[[0,-h,gold],[r,.17*h],[0,h,0xfff6da]],6);
  }

  // Sweep a circular cross section, transporting the radial vector across
  // bends so that cords, handles and curls keep a continuous highlight.
  cord(color: number, line: readonly P[], radius: number, n=6, loop=false) {
    const first=this.vertices, count=line.length,ring=this.circle(n);
    const tangent=new THREE.Vector3(),axis=new THREE.Vector3(),side=new THREE.Vector3();
    for (let j=0;j<count;j++) {
      const a=line[j===0 ? loop?count-1:0 : j-1], b=line[j===count-1 ? loop?0:j : j+1];
      tangent.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
      if (!j) {
        if (Math.abs(tangent.z)<.85) axis.set(0,0,1);
        else axis.set(0,1,0);
      }
      axis.addScaledVector(tangent,-axis.dot(tangent)).normalize();
      side.crossVectors(tangent,axis);
      const [x,y,z]=line[j];
      for(let i=0;i<n;i++){
        const u=ring[i*2+1]*radius,v=ring[i*2]*radius;
        this.dot([x+axis.x*u+side.x*v,y+axis.y*u+side.y*v,z+axis.z*u+side.z*v],color);
        if (!loop && j===count-1) continue;
        const q=(i+1)%n, base=first+j*n, next=first+((j+1)%count)*n;
        this.triangle(base+i,base+q,next+i);
        this.triangle(next+i,base+q,next+q);
      }
    }
  }

  // Detach only the used range, then reuse the staging buffers for the
  // next counter. No retained scene references or cross-market cache.
  private detach() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(this.xyz.slice(0,this.vertices*3),3));
    g.setAttribute('color',new THREE.BufferAttribute(this.rgb.slice(0,this.vertices*3),3,true));
    const index=this.vertices<65536?new Uint16Array(this.ids.subarray(0,this.cursor)):this.ids.slice(0,this.cursor);
    g.setIndex(new THREE.BufferAttribute(index,1));
    this.vertices=this.cursor=0;
    return g;
  }

  finish() {
    const g=this.detach();
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  // Split even a single booth into bounded units. The indexed normal sum
  // uses Three's triangle order and float32 rounding at each contribution.
  // No BufferGeometry exists until the caller can immediately take ownership.
  *finishSteps(center?:THREE.Vector3):Generator<void,THREE.BufferGeometry> {
    const pos=this.xyz,index=this.ids,end=3*this.vertices;
    const normal=new Float32Array(end);
    const bounds=new THREE.Box3();
    for(let start=0;start<this.cursor;start+=3072){
      sumFaces(pos,index,normal,start,Math.min(start+3072,this.cursor));
      yield;
    }
    for(let start=0;start<end;start+=4608){
      unitNormals(pos,normal,bounds,start,Math.min(start+4608,end));
      yield;
    }
    const origin=center??bounds.getCenter(new THREE.Vector3());
    let radiusSq=0;
    for(let start=0;start<end;start+=9216){
      radiusSq=Math.max(radiusSq,outerRadiusSq(pos,origin,start,Math.min(start+9216,end)));
      yield;
    }
    const g=this.detach();
    g.setAttribute('normal',new THREE.BufferAttribute(normal,3));
    g.boundingBox=bounds;
    g.boundingSphere=new THREE.Sphere(origin,Math.sqrt(radiusSq));
    return g;
  }
}

export function loop(n: number, at: (a: number)=>P) {
  return Array.from({length:n},(_,i)=>at(i*tau/n));
}

export function bloom(m: Surface, x: number, y: number, z: number, r: number, color: number, petals=6) {
  for(let j=0;j<petals;j++){
    const a=tau*j/petals,cos=Math.cos(a),sin=Math.sin(a);
    m.sheet(color,2,3,(u,v)=>{
      const width=(u-.5)*(.21+.71*Math.sin(v*Math.PI*.86));
      const length=.09+.94*v-.46*(u-.5)**2*v;
      const fold=.15+.27*Math.sin(v*Math.PI*.7)+.24*width*width-.16*v*v;
      return [x+r*(cos*length-sin*width),y+r*(sin*length+cos*width),z+r*fold];
    });
  }
  m.pearl(honey,x,y,z+.27*r,.245*r,.245*r,.20*r,8,4);
}


// Thin paper petals keep the lantern showing through the cuts. Each petal
// is folded around an unpainted centre rather than drawn as a solid disk.
function paperBloom(lit: Surface, x:number,y:number,z:number,r:number, ink:number, petals=5) {
  for(let i=0;i<petals;i++){
    const a=tau*i/petals, c=Math.cos(a), s=Math.sin(a);
    const p=(u:number,v:number):P=>[x+r*(u*c-v*s),y+r*(u*s+v*c),z];
    for(const side of [-1,1]){
      lit.face(ink,p(.116,0),p(.553,.343*side),p(.626,.189*side),p(.313,0));
      lit.face(ink,p(.553,.343*side),p(1,0),p(.823,0),p(.626,.189*side));
    }
  }
  lit.face(ink,[x-.157*r,y,z],[x,y-.157*r,z],[x+.157*r,y,z],[x,y+.157*r,z]);
}

function branch(m:Surface,lit:Surface,x:number,s:number) {
  const p=(u:number,v:number,d=-2.16):P=>[x+s*u,v,d];
  m.cord(wood,[p(.68,1.209),p(.418,1.476),p(.333,1.914),p(-.025,2.106),p(-.354,2.527)],.041,5);
  for(const [u,v,a,b] of [[.332,1.819,.69,2.25],[.041,2.087,-.638,2.065],[-.205,2.349,.261,2.65]]){
    m.cord(wood,[p(u,v),p(a,b)],.025,5);
    for(const t of [.37,.71,1]){
      const X=x+s*(u+t*(a-u)),Y=v+t*(b-v);
      const r=.079+t*.082;
      m.face(leaf,[X,Y,-2.147],[X-.047,Y+.086,-2.126],[X-.207,Y+.124,-2.124],[X-.153,Y+.034,-2.142]);
      paperBloom(lit,X,Y,-2.111,r,t>.9?0xb71f43:0xde4c5e);
    }
  }
}

// An individual craft silhouette at each rear window. Only one shelf
// crosses the screen, leaving space for the details to read from outside.
export function shopWindow(m: Surface,lit: Surface,p: Palette,kind:number,x:number) {
  const s=Math.sign(x),z=-2.237;
  m.box(plum,x,2.059,-2.343,2.452,2.026,.081,'back');
  const arc=(t:number,r:number,d=z):P=>[x+r*Math.cos(Math.PI*t),1.94+.873*r*Math.sin(Math.PI*t),d];
  lit.face(0xffbc77,[x-1.068,1.143,z],[x+1.068,1.143,z],[x+1.068,1.94,z],[x-1.068,1.94,z]);
  for(let j=0;j<16;j++){
    const a=j/16,b=(j+1)/16;
    lit.face(j%2?0xffce8a:0xffd798,[x,1.94,z],arc(a,1.068),arc(b,1.068));
    lit.face(gold,arc(a,1.068),arc(a,1.11),arc(b,1.11),arc(b,1.068));
    lit.face(0x982938,arc(a,.932,z+.006),arc(a,1.044,z+.006),arc(b,1.044,z+.006),arc(b,.932,z+.006));
    if(j%2===0)lit.face(honey,arc(a+.011,.989,z+.012),arc(a+.032,.959,z+.012),arc(a+.051,.989,z+.012),arc(a+.032,1.022));
  }
  for(const side of [-1,1])m.box(gold,x+side*1.08,1.539,-2.217,.061,.813,.079);
  m.box(wood,x,1.068,-2.092,2.447,.163,.587);
  m.box(gold,x,1.073,-1.796,2.445,.064,.039,'back');
  const base=1.15;
  if(kind===0){
    branch(m,lit,x,s);
    m.turn(p.jewel,x+.49*s,base,-1.997,[[.153,0],[.256,.22],[.213,.37],[.142,.429],[.188,.499,gold],[0,.502,plum]],12,.76);
    for(let k=-1;k<=1;k++){
      const X=x+s*(.474+k*.196), y=1.898-.183*Math.abs(k);
      m.cord(leaf,[[x+s*.49,1.62,-2],[X,y,-1.917]],.016,5);
      bloom(m,X,y,-1.905,.153,k?0xfa4770:p.silk);
    }
  }else if(kind===1){
    // A framing pair of sugar swallows above the copper pans.
    swallow(lit,x,2.09,-2.152,.79*s,0xa33728);
    m.turn(0xc06831,x,base,-1.986,[[.398,0],[.611,.205,honey],[.624,.272,gold],[.523,.272],[0,.268,0xff9834]],12,.346);
  }else if(kind===2){
    m.box(wood,x,2.5,-2.143,1.991,.078,.107);
    for(let i=-2;i<=2;i++){
      const X=x+i*.349, length=1.246-.073*(i+2);
      const f=(u:number,v:number,d=0):P=>[X+.302*(u-.5),2.532-v*length,-2.032+.063*Math.cos(u*tau)+.05*Math.sin(tau*v)+d];
      m.sheet([rose,p.jewel,leaf,cream,0x844183][i+2],4,4,f);
      for(const j of [.109,.795,.91])m.sheet(gold,4,1,(u,v)=>f(u,j+v*.033,.006));
    }
  }else if(kind===3||kind===5){
    for(let j=-1;j<=1;j++){
      const X=x+.57*j,r=j?.206:.266,h=j?.47:.761;
      if(kind===3){
        m.turn(j?jade:rose,X,base,-1.986,[[.61*r,0],[r,.12],[r,.64*h],[.72*r,.73*h,cream],[.717*r,.89*h],[r*.68,h,gold],[0,h]],10,.8);
        m.pearl(honey,X,base+h+.023,-1.986,.073,.062,.073,6,4);
        paperBloom(lit,X,base+.344*h,-1.758,.111,0xffeda8,4);
      }else{
        m.turn(gold,X,base,-1.986,[[r,0],[r*.23,.048],[r*.22,.387*h],[r*1.173,.48*h],[r*1.173,.48*h],[0,.512*h]],10,.698);
        m.turn(j?rose:p.jewel,X,base+.507*h,-1.986,[[r*.914,0],[r,.055],[r,.215],[r*1.025,.229,cream],[r,.273,cream],[0,.277,cream]],10,.74);
        m.pearl(rose,X,base+.507*h+.317,-1.986,.084,.068,.079,7,4);
      }
      paperBloom(lit,X,2.414-.109*Math.abs(j),-2.195,j?.16:.214,0xaa3040,6);
    }
  }else if(kind===4){
    for(const i of [-1,0,1]){
      const X=x+.541*i,y=i===0?1.724:2.027,h=i?.293:.357;
      m.cord(gold,[[X,y,-2.017],[X,3.063,-2.017]],.016,5);
      lit.turn(0xff642f,X,y,-2.017,[[0,-h],[.173,-h*.786],[.232,0,0xffc465],[.173,h*.786],[0,h]],10);
      paperBloom(lit,X,y,-1.774,.154,0xab143c,6);
      lit.bead(0xd33a46,X,y-h-.059,-2.017,.045,.116);
    }
  }else if(kind===6){
    const at=(i:number,r:number):P=>[x+r*Math.cos(.124+i*.181),1.347+r*Math.sin(.124+i*.181),-2.056+.061*(i%2)];
    for(let j=0;j<16;j++){
      m.face(j%2?p.jewel:p.velvet,at(j,.164),at(j,.933),at(j+1,.933),at(j+1,.164));
      m.face(gold,at(j,.933),at(j,1.059),at(j+1,1.059),at(j+1,.933));
      if(j%2===0)m.cord(honey,[at(j,.084),at(j,1.068)],.017,4);
    }
    m.box(wood,x,1.218,-2.028,1.274,.136,.275);
    bloom(m,x,1.408,-1.939,.219,p.silk,7);
  }else{
    for(const i of [-1,0,1]){
      const X=x+.594*i,y=i?1.881:2.123;
      m.box(rose,X,y,-2.114,.495,.893,.053);
      for(const t of [-1,1])m.box(gold,X,y+t*.433,-2.097,.536,.073,.081);
      paperBloom(lit,X,y,-2.073,.219,cream,6);
      lit.bead(honey,X,y-.526,-2.107,.049,.092);
    }
  }
}

// A poured outline with curved flight feathers and an unmistakable forked
// tail. A second fine pass on the near side catches the light in the sugar.
function swallow(lit: Surface,x:number,y:number,z:number,scale:number,ink:number) {
  const point=(u:number,v:number,d:number):P=>[x+(u-182)*scale/185,y+(148-v)*Math.abs(scale)/185,z+d];
  const stroke=(path:number[][],w:number,color:number,d=0)=>{
    for(let j=1;j<path.length;j++){
      const [a,b]=path[j-1], [u,v]=path[j], len=Math.hypot(u-a,v-b);
      const dx=(b-v)*w/len,dy=(u-a)*w/len;
      lit.face(color,point(a-dx,b-dy,d),point(u-dx,v-dy,d),point(u+dx,v+dy,d),point(a+dx,b+dy,d));
    }
    const last=path[path.length-1];
    for(const [a,b] of path[0][0]===last[0]&&path[0][1]===last[1]?path.slice(1):path){
      lit.face(color,point(a-w,b,d),point(a,b-w,d),point(a+w,b,d),point(a,b+w,d));
    }
  };
  const wing=[[47,244],[84,214],[112,181],[127,157],[91,145],[67,130],[49,113],[93,125],[137,123],[168,116],
    [138,86],[112,40],[141,55],[181,66],[199,75],[217,92],[245,82],[259,79],[277,82],[287,91],[295,104],[316,113],
    [294,119],[284,139],[259,158],[221,174],[241,201],[260,255],[227,229],[193,219],[161,204],[143,186],[91,224],[47,244]];
  stroke(wing,5.8,ink);
  stroke([[126,157],[171,143],[218,107],[250,95],[276,98]],3.5,ink);
  stroke([[144,185],[189,189],[221,174]],3.5,ink);
  for(const i of [0,1]){
    stroke([[132+i*17,65+i*21],[175+i*4,91+i*11],[208-i*19,95+i*12]],2.93,ink);
    stroke([[164+i*27,190],[199+i*13,207-i*11],[231-i*5,217-i*18]],2.93,ink);
  }
  if(scale>0)stroke(wing,2.14,0xffed9f,.006);
  const [u,v]=point(275,103,.012);
  lit.bead(0x872137,u,v,z+.012,.029,.03);
}

// Ribbed silk is lit from within. The flame fades into vermilion at the
// two brass cups, with plum paper cut-outs and a flared fringe below.
export function festivalLamp(m: Surface, lit: Surface, x: number, y: number, z: number, r: number, tint: number) {
  lit.turn(tint,x,y,z,[
    [0,-.94*r,0xb62741],[.496*r,-.891*r,0xde2339],[.821*r,-.672*r,0xff4932],
    [.976*r,-.339*r,0xff8a34],[r,0,0xffdc85],[.991*r,.234*r,0xffe6aa],
    [.881*r,.523*r],[.68*r,.751*r,0xff463b],[.423*r,.939*r,0xb91e45],[0,.962*r],
  ],16);
  for(let k=0;k<8;k++){
    const a=tau*(k+.5)/8;
    m.sheet(0xc83935,1,7,(u,v)=>{
      const t=(v-.5)*2.33,radius=1.044*r*Math.cos(t*.884);
      return [x+radius*Math.sin(a+(u-.5)*.053),y+r*.966*Math.sin(t),z+radius*Math.cos(a+(u-.5)*.053)];
    });
  }
  paperBloom(lit,x,y,z+r*1.018,.397*r,0xca2035,6);
  for(const s of [-1,1]){
    m.turn(gold,x,y+s*.929*r,z,[[.47*r,-.068*r],[.424*r,.043*r,honey],[.358*r,.13*r],[0,.13*r]],12);
  }
  lit.bead(honey,x,y-1.132*r,z,.115*r,.19*r);
  for(let j=0;j<7;j++){
    const offset=(j-3)*.067;
    const p=(t:number,h:number):P=>[x+r*(offset+t)*(h<1.5?.454:1),y-r*h,z+.103*r*Math.cos(.77*j)];
    lit.face(j%2?0xff813d:0xcf2634,p(-.035,1.27),p(.035,1.27),p(.035,1.804-.023*(j%3)),p(-.035,1.811-.023*(j%3)));
  }
}

function stand(m: Surface, x: number, y: number, radius: number) {
  m.turn(gold,x,y,2.62,[[radius*.77,0],[radius*.87,.051],[radius*.89,.08,honey],[radius,.142],[radius,.171],[0,.171,plum]],16,.29/radius);
}

// Small wares are kept to either side of the seller. The central opening
// also leaves room for the seller's hands to reach over the worktop.
// Overlapping cups open out from a rolled heart. The darker core and
// a curled lip on each petal keep the silhouette readable in blue light.
const roseDyes=[
  [0xff7792,0xec294a,0x9c193b],
  [0xffefd4,0xffc698,0xe56867],
  [0xffbdd3,0xff6c9a,0xcb2963],
  [0xffbe80,0xfe6c53,0xca1945],
];
function gardenRose(m:Surface,x:number,y:number,z:number,r:number,dye:number){
  for(const [layer,n] of [6,5,3].entries()){
    const size=[1,.67,.39][layer];
    for(let j=0;j<n;j++){
      const a=tau*(j/n+layer*.126+dye*.054);
      m.sheet(roseDyes[dye][layer],3,2,(u,v)=>{
        const k=2*u-1,t=a+k*3.8/n+.14*v;
        const reach=size*(.24+.79*v)*(1-.226*k*k);
        const rise=.08+.171*layer+size*(.53*Math.sin(2.49*v)-.137*k*k+.066*k);
        return [x+r*reach*Math.cos(t),y+r*(.87*reach*Math.sin(t)+.37*rise),
          z+r*(rise-.287*reach*Math.sin(t))];
      });
    }
  }
  m.bead(honey,x,y+.171*r,z+r*.571,.118*r,.164*r);
}

function foliage(m: Surface,x:number,y:number,z:number,s:number){
  for(let j=0;j<14;j++){
    const a=tau*j/14, c=Math.cos(a),d=Math.sin(a);
    const length=.492+.041*Math.sin(j*1.67);
    const tip:P=[x+c*length,y+(.71*d+.19)*length,z+.052*Math.cos(j*1.91)];
    const root:P=[x+c*.166,y+d*.135,z-.029];
    for(const side of [-1,1]){
      const edge:P=[x+c*.369-d*.095*side,y+d*.22+c*.083*side+.062,z-.042];
      m.face(side*s>0?leaf:jade,root,edge,tip);
    }
  }
}

function* fortunes(m: Surface, lit:Surface,palette: Palette) {
  for(const s of [-1,1]){
    // Slender willow handle and staggered woven rushes, capped in brass.
    const x=s*1.469;
    const handle=Array.from({length:19},(_,j):P=>[
      x+.431*Math.cos(j*Math.PI/18),1.326+.544*Math.sin(j*Math.PI/18),2.501]);
    m.cord(0xc28342,handle,.036,7);
    m.cord(honey,handle.map(([u,v,d])=>[u,v,d+.033]),.011,4);
    m.turn(0xb27144,x,1.04,2.608,[[.336,0],[.338,.047,gold],[.414,.282],[.446,.295,gold],[.445,.329,honey],[0,.329,jade]],20,.628);
    for(let j=0;j<18;j++)for(let k=0;k<3;k++){
      const at=(a:number,h:number):P=>{
        const t=tau*(j+a+.48*k)/18,r=.352+.028*(k+h);
        return [x+r*Math.sin(t),1.099+.072*(k+h),2.608+.631*r*Math.cos(t)];
      };
      m.face((j+k)%2?0xffd37d:0xd89851,at(.025,.033),at(.95,.033),at(.95,.895),at(.025,.895));
    }
    foliage(m,x,1.481,2.642,s);
    for(const [i,[dx,dy,d,r]] of [[-.274,1.441,2.697,.168],[.263,1.449,2.678,.176],
      [-.139,1.63,2.59,.164],[.141,1.607,2.625,.154],[0,1.466,2.752,.184]].entries()){
      gardenRose(m,x+dx*s,dy,d,r,(i+(s>0?2:0))%4);
    }

    yield;
    // Full bouquets wrapped in folded paper, tied around the vase neck.
    const u=s*2.642;
    m.turn(palette.jewel,u,1.04,2.587,[[.211,0,gold],[.248,.042],[.242,.154],[.162,.27],[.172,.332,honey],[0,.334]],14);
    for(let i=0;i<14;i++){
      const fold=(k:number,h:number):P=>{
        const t=tau*(k+.497*h)/14, top=k%2?.545:.437;
        const r=.114+(top-.114)*h;
        return [u+r*Math.sin(t),1.292+h*(.377+.087*(k%2)-.108*Math.cos(t)),2.589+r*.595*Math.cos(t)];
      };
      m.face(i%2?0xffcdc7:cream,fold(i,0),fold(i+1,0),fold(i+1,.918),fold(i,.918));
      m.face(gold,fold(i,.918),fold(i+1,.918),fold(i+1,1),fold(i,1));
    }
    foliage(m,u,1.676,2.704,s);
    for(const [i,[dx,y,d,r]] of [[-.302,1.737,2.695,.163],[.267,1.715,2.725,.191],
      [-.152,1.87,2.617,.174],[.126,1.867,2.655,.163],[0,1.679,2.793,.182]].entries()){
      gardenRose(m,u+dx*s,y,d,r,(i+(s>0?0:1))%4);
    }
    // Lacquered fortune slips. Their gold edging sits clear of the vase.
    for(const q of [-1,1]){
      const tag=(a:number,b:number,d=0):P=>[u+a+q*(.085+.256*b),1.463-b+.09*q*a,2.89+d];
      m.face(gold,tag(-.092,0),tag(.092,0),tag(.092,.293),tag(-.092,.293));
      m.face(q>0?rose:plum,tag(-.077,.013,.006),tag(.077,.013,.006),tag(.077,.28,.006),tag(-.077,.28,.006));
      lit.bead(honey,...tag(0,.056,.014),.021,.025);
      for(const b of [.119,.166,.214]){
        lit.face(cream,tag(-.044,b,.012),tag(.043,b-.013,.012),tag(.039,b+.012,.012),tag(-.037,b+.023,.012));
      }
    }
    m.cord(rose,[[u-.144,1.421,2.726],[u,1.473,2.89],[u+.144,1.421,2.726]],.027,5);
    lit.bead(honey,u,1.463,2.913,.053);
    yield;
  }
}

function* sugar(m: Surface,lit: Surface) {
  m.box(plum,-2.04,1.114,2.64,2.02,.148,.4);
  m.box(honey,-2.04,1.175,2.64,2.08,.034,.441);
  m.cord(cream,[[-2.04,1.186,2.651],[-2.04,1.795,2.651]],.024,7);
  swallow(lit,-2.04,1.735,2.677,.915,0xee651b);
  for(const s of [-1,1]){
    const x=-2.04+.777*s, y=1.478+(s>0?.125:0);
    m.cord(honey,[[x,1.18,2.64],[x,y,2.64]],.013);
    paperBloom(lit,x,y,2.671,.167,0xff9a28);
    lit.bead(0xffe487,x,y,2.674,.047,.053);
  }
  for(let j=0;j<2;j++){
    yield;
    const x=1.48+j*1.14;
    stand(m,x,1.04,.49);
    if(!j){
      m.turn(0xc57532,x,1.21,2.62,[[.187,0],[.276,.12],[.293,.20,honey],[.242,.20],[.206,.151],[0,.151,0xff9337]],16);
      // A brass ladle trailing a fine strand of caramel into the pan.
      m.cord(wood,[[x+.104,1.593,2.613],[x+.451,1.832,2.658]],.032);
      m.turn(gold,x,1.533,2.612,[[0,0],[.078,.019],[.122,.077],[.127,.106,honey],[0,.103,0xd6671b]],12);
      lit.sheet(0xffb544,1,6,(u,v)=>[x-.115+.061*v+.013*(u-.5),1.634-.276*v,2.615+.033*Math.sin(Math.PI*v)]);
    }else for(let s=-1;s<2;s++){
      const d=2.61+.076*s;
      m.cord(honey,[[x+s*.14,1.196,d],[x+s*.23,1.924,d]],.014);
      for(let j=0;j<4;j++){
        const X=x+s*(.163+.019*j),Y=1.366+.145*j;
        m.pearl(j===1?0xf7b84b:0xe42f50,X,Y,d,.082,.079,.082,8,5);
        lit.bead(0xffefbc,X-.026,Y+.033,d+.067,.013,.017);
      }
    }
  }
}

function* weaving(m: Surface,lit: Surface,p: Palette) {
  // A miniature working loom with two crossing shuttles and a stepped warp.
  for(const u of [-2.91,-1.16]){
    m.box(wood,u,1.55,2.6,.105,1.02,.11);
    m.box(gold,u,1.102,2.6,.241,.124,.48);
    m.pearl(honey,u,2.078,2.6,.089);
  }
  const dye=[rose,0xffb0c2,honey,cream,jade,leaf,0x94cde3,p.jewel];
  for(const y of [1.235,1.993]) m.box(gold,-2.035,y,2.6,1.951,.076,.089);
  for(let j=0;j<20;j++){
    const x=-2.827+j*.079;
    const h=1.48+.146*Math.abs((j%10)-4.5)/4.5;
    m.face(dye[j%8],[x,1.23,2.66],[x+.079,1.23,2.66],[x+.079,h,2.66],[x,h,2.66]);
    m.face(cream,[x+.033,h,2.661],[x+.047,h,2.661],[x+.047,2,2.617],[x+.033,2,2.617]);
    const high=(i:number)=>1.298+.137*Math.abs((i%10)-5)/5;
    for(const y of [0,.063]){
      const a=high(j)+y,b=high(j+1)+y;
      m.face(y?honey:plum,[x,a,2.669],[x+.079,b,2.669],[x+.079,b+.035,2.669],[x,a+.035,2.669]);
    }
  }
  for(const side of [-1,1]){
    const u=-2.04+side*.37;
    const at=(a:number,b:number,d:number):P=>[u+a,1.746-side*.246*a+b,d];
    m.face(wood,at(-.396,0,2.675),at(0,-.103,2.675),at(.396,0,2.675),at(0,.103,2.675));
    m.face(honey,at(-.297,0,2.681),at(0,-.076,2.681),at(.297,0,2.681),at(0,.076,2.681));
    for(let k=-3;k<=3;k++){
      const x=k*.038;
      m.face(side<0?rose:jade,at(x-.016,-.063,2.686),at(x+.016,-.063,2.686),at(x+.009,.067,2.686),at(x-.023,.067,2.686));
    }
    lit.bead(honey,u,1.396,2.704,.036,.061);
  }
  for(const j of [0,1,2,3,4]){
    if(j%2===0)yield;
    const x=1.22+.387*j, h=j%2?.44:.64;
    m.turn(dye[j+1],x,1.04,2.63,[
      [.183,0,gold],[.183,.052,honey],[.137,.066],[.16,h*.35],[.159,h*.74],[.131,h-.057],
      [.184,h-.041,gold],[.184,h,honey],[.058,h+.017,wood],[0,h+.017,plum],
    ],12);
    m.cord(cream,Array.from({length:15},(_,i)=>[x+.161*Math.sin(i*.69),1.04+h*(.28+.027*i),2.63+.161*Math.cos(i*.69)]),.009,4);
  }
}

function* tea(m: Surface,lit: Surface,p: Palette) {
  for(const s of [-1,1]){
    const x=s*2.39, y=1.21,glaze=s<0?p.jewel:p.velvet;
    stand(m,x,1.04,.61);
    m.turn(glaze,x,y,2.62,[
      [.159,0,gold],[.218,.048],[.283,.154],[.286,.283],[.244,.38],[.173,.45,gold],[.184,.471,honey],
      [.143,.507],[.091,.544],[0,.55],
    ],16,.89);
    m.cord(glaze,[[x+s*.174,y+.13,2.62],[x+s*.347,y+.199,2.62],[x+s*.451,y+.39,2.62],[x+s*.587,y+.47,2.62]],.067,9);
    m.cord(honey,[[x+s*.566,y+.455,2.62],[x+s*.595,y+.477,2.62]],.078,9);
    m.cord(gold,Array.from({length:13},(_,j)=>[x+.332*Math.cos(j*Math.PI/12),y+.29+.429*Math.sin(j*Math.PI/12),2.62]),.033,7);
    m.pearl(honey,x,y+.58,2.62,.063);
    bloom(m,x,y+.213,2.866,.114,s<0?rose:cream,5);
    for(let j=0;j<2;j++){
      const u=s*(1.21+j*.347);
      m.turn(j?rose:cream,u,1.04,2.653,[[.1,0],[.124,.045],[.152,.219],[.152,.252,gold],[.131,.251],[.13,.212,wood],[0,.212,0x602622]],12);
      m.pearl(0xffdf9b,u-.019,1.261,2.647,.061,.026,.04,8,4);
      m.cord(gold,Array.from({length:8},(_,i)=>[u+s*(.114+.088*Math.sin(Math.PI*i/7)),1.166+.078*Math.cos(Math.PI*i/7),2.733]),.014,5);
      // Fine coils of steam and gilded plum-blossom porcelain.
      lit.sheet(0xffe5b2,1,10,(a,b)=>[u+.043*Math.sin(7*b+j)+(.016-.012*b)*(a-.5),1.303+b*(.322+.122*j),2.642+.041*b]);
      paperBloom(lit,u,1.168,2.802,.072,j?0xffdd86:0xc32f44);
    }
    yield;
  }
}

function* lanterns(m: Surface,lit: Surface,p: Palette) {
  for(const side of [-1,1]) for(let i=0;i<3;i++){
    const x=side*(1.34+i*.69), z=2.624, height=i===1?.835:.636, r=i===1?.269:.202;
    const frame=i===1?p.velvet:p.jewel;
    m.turn(frame,x,1.04,z,[[r*.79,0],[r,.052],[r,.116,gold],[r*.816,.15],[0,.15]],8);
    lit.turn(i===1?0xffd7b8:0xfff0bf,x,1.04,z,[[r*.79,.14,0xff6538],[r,.3],[r*.84,height-.15,i===1?0xff773e:0xffb65c]],8);
    for(const j of [-1,1]){
      const a=j*Math.PI/4;
      m.cord(0x9d3239,[[x+r*.79*Math.sin(a),1.18,z+r*.79*Math.cos(a)],[x+r*Math.sin(a),1.34,z+r*Math.cos(a)],
        [x+r*.84*Math.sin(a),.89+height,z+r*.84*Math.cos(a)]],.013,4);
    }
    paperBloom(lit,x,1.04+height*.5,z+r+.026,r*.48,0xc82240,i===1?6:5);
    for(let j=0;j<4;j++){
      const a=j*Math.PI/2,dx=Math.sin(a)*r,dz=Math.cos(a)*r;
      m.cord(gold,[[x+dx*.8,1.18,z+dz*.8],[x+dx,1.34,z+dz],[x+dx*.84,.89+height,z+dz*.84]],.02,5);
    }
    m.turn(frame,x,1.04+height,z,[[0,-.16],[r*1.14,-.159,honey],[r*1.14,-.159,honey],[r,-.112],[r*.668,-.092],[r*.32,0,gold],[0,.016]],8);
    m.pearl(honey,x,1.08+height,z,.046,.062,.046,8,4);
    if(i===2)yield;
  }
}

function* confections(m: Surface, p: Palette) {
  const layers=[0xfc98bd,leaf,0xf2ac53,0xb685d6,rose];
  for(const s of [-1,1]){
    const x=s*2.41;
    stand(m,x,1.04,.72);
    for(let tier=0;tier<3;tier++){
      const radius=.275-tier*.059;
      const base=1.21+.185*tier;
      m.turn(layers[tier+(s>0?1:0)],x,base,2.62,[
        [radius-.022,0],[radius,.036],[radius,.123],[radius+.009,.136,cream],[radius,.174,cream],[radius-.035,.19,cream],[0,.19,cream],
      ],16);
      m.sheet(cream,32,1,(u,v)=>{
        const radiusWithIcing=radius+.003+.009*v;
        const drip=(1-Math.cos(8*tau*u))*.5*(.061+.027*Math.cos(3*tau*u));
        return [x+radiusWithIcing*Math.sin(tau*u),base+.131+.009*v-(1-v)*drip,2.62+radiusWithIcing*Math.cos(tau*u)];
      });
    }
    for(let j=0;j<3;j++){
      const X=x-.087+j*.087,Y=1.803+.032*(j%2);
      m.pearl(0xed3349,X,Y,2.61,.058,.074,.054,9,5);
      for(const k of [-1,1]){
        m.face(leaf,[X-.023,Y+.058,2.634],[X+.023,Y+.058,2.634],[X+.066*k,Y+.098,2.618]);
        m.bead(honey,X+.022*k,Y+.025*k,2.662,.008,.014);
      }
    }
    for(let j=0;j<2;j++){
      const u=s*(1.19+j*.376);
      m.turn(p.trim,u,1.04,2.62,[[.162,0],[.18,.047],[0,.047]],10);
      for(let i=0;i<3+j;i++){
        m.turn(layers[i+j],u+.012*(i%2),1.087+.116*i,2.625,[
          [.12,0],[.15,.028],[.154,.049],[.14,.054,cream],[.14,.078,cream],[.152,.08],[.145,.104],[.116,.122],[0,.122],
        ],10);
      }
    }
    yield;
  }
}

function* ornaments(m: Surface,lit: Surface,p: Palette) {
  for(const s of [-1,1]){
    const x=s*2.08;
    m.box(p.velvet,x,1.147,2.62,2.03,.214,.51);
    m.box(gold,x,1.228,2.62,2.061,.042,.531);
    for(let i=-2;i<=2;i++){
      const u=x+.34*i, v=1.854-.093*Math.abs(i);
      m.cord(gold,[[u-.084*s,1.246,2.62],[u,v,2.62]],.025);
      const hue=[0xfa8cb5,cream,p.jewel,honey,0xf48c79][i+2];
      if(i===0||i===2)gardenRose(m,u,v,2.633,.187,i===0?2:0);
      else bloom(m,u,v,2.61,.196,hue,i%2?5:7);
      for(let j=0;j<2;j++){
        const dx=u+.092*s*(j+1),h=v-.289+.093*j;
        m.cord(honey,[[u+.072*s,v,2.683],[dx,v-.093,2.683],[dx,h,2.683]],.009,4);
        lit.bead(cream,dx,(h+v-.093)*.5,2.683,.016,.021);
        lit.pearl(j?honey:0xa5ffef,dx,h,2.683,.032,.049,.032,7,4);
      }
    }
    yield;
  }
}

function* gifts(m: Surface,lit: Surface,p: Palette) {
  for(const s of [-1,1])for(const [i,[u,v,w,h]] of [[1.38,0,.631,.466],[2.09,0,.728,.437],[2.738,0,.522,.351],[2.04,.445,.495,.348],[2.726,.359,.353,.332]].entries()){
    const tint=[p.velvet,p.jewel,rose,0xffaca6,leaf][i],x=s*u,y=1.04+v;
    m.box(tint,x,y+h*.47,2.615,w,h*.94,.436);
    m.box(tint,x,y+h-.041,2.615,w+.044,.082,.467);
    m.box(honey,x,y+h*.501,2.852,w*.134,h,.013);
    m.box(honey,x,y+h+.004,2.615,w*.14,.008,.467);
    const tag=(a:number,b:number,d:number):P=>[x+w*a,y+h*(.5+b),d];
    m.face(gold,tag(-.149,0,2.868),tag(0,-.284,2.868),tag(.149,0,2.868),tag(0,.284,2.868));
    m.face(plum,tag(-.119,0,2.874),tag(0,-.238,2.874),tag(.119,0,2.874),tag(0,.238,2.874));
    paperBloom(lit,x,y+h*.5,2.883,Math.min(w,h)*.146,0xffdd7d,4);
    if(i===1||i===2)continue;
    for(const side of [-1,1]){
      m.sheet(side===1?honey:gold,10,1,(a,b)=>[
        x+side*w*.149*(1-Math.cos(tau*a)),y+h+.048+w*.082*Math.sin(tau*a),2.615+(b-.5)*.138,
      ]);
      m.sheet(side>0?p.silk:rose,6,1,(a,b)=>[
        x+side*w*(.309*a+.065*(b-.5)),y+h+.041+.041*Math.sin(a*Math.PI)-.123*a**4,2.626+.244*(1-(1-a)**2),
      ]);
    }
    m.pearl(gold,x,y+h+.069,2.62,.062,.056,.069,8,4);
    if(i===4)yield;
  }
}

export function* stockWares(m: Surface, lit: Surface, p: Palette, index: number) {
  switch(index){
    case 0: yield* fortunes(m,lit,p); break;
    case 1: yield* sugar(m,lit); break;
    case 2: yield* weaving(m,lit,p); break;
    case 3: yield* tea(m,lit,p); break;
    case 4: yield* lanterns(m,lit,p); break;
    case 5: yield* confections(m,p); break;
    case 6: yield* ornaments(m,lit,p); break;
    case 7: yield* gifts(m,lit,p); break;
  }
}

export function wares(m: Surface, lit: Surface, p: Palette, index: number) {
  const items=stockWares(m,lit,p,index);
  while(!items.next().done){ /* synchronous callers */ }
}

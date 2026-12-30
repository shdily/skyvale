import * as THREE from 'three';

type P=[number,number,number];
type Course=[number,number,number];
const {PI,sin,cos,abs,pow,max}=Math, tau=PI*2;
const wine=0x71102c, garnet=0xab1635, berry=0xce284c, silk=0xdd3d63;
const enamel=0x271b50, dusk=0x46315f;
const ivory=0xffe7bd, pearl=0xfff2d8, blush=0xd89484;
const copper=0xad4d1e, brass=0xe68d28, gold=0xffc652, foil=0xffe691;
const sapphire=0x3265ec, amethyst=0x9553fa, sky=0x6be6ff, lilac=0xffacf2;
const wax=0xffd18f, flame=0xffcc52, core=0xfff8c7;
const middle=(x:number,y:number,z:number,a:number,r:number):P=>[x+sin(a)*r,y,z+cos(a)*r];
const signPow=(u:number,p:number)=>Math.sign(u)*pow(abs(u),p);

// Keep the velvet, porcelain, polished gold and cut stones on the same
// opaque pass. Only the candle flames and tiny reflections are emissive.
function finish(){
  const m=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  m.name='双冠 · 天鹅绒与掐丝珐琅';
  m.customProgramCacheKey=()=> 'pink-throne-v1';
  m.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader
      .replace('#include <common>','#include <common>\nattribute float finish;\nvarying vec4 royal;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nroyal=vec4(position,finish);');
    s.fragmentShader=s.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec4 royal;')
      .replace('#include <emissivemap_fragment>',/* glsl */`
        #include <emissivemap_fragment>
        {
          vec3 p=royal.xyz;
          float kind=royal.w;
          vec3 eye=normalize(vViewPosition);
          float rim=1.-max(0.,dot(eye,normal));
          float glint=max(0.,dot(normal,vec3(-.36,.51,.779)));
          vec3 tint=diffuseColor.rgb;
          if(kind>3.5){
            totalEmissiveRadiance+=tint*3.4;
          }else if(kind>2.5){
            totalEmissiveRadiance+=tint*(.53+rim)+vec3(.75,.86,1.)*pow(glint,23.)*1.5;
          }else if(kind>1.5){
            // Small lozenges follow the fabric down the upholstered backs,
            // then lie flat on the stair runner. Fade before they alias.
            vec2 q=vec2(p.x,p.y+.68*p.z)*13.4;
            float fineness=1.-smoothstep(.34,1.32,length(fwidth(q)));
            float damask=cos(q.x)*cos(q.y);
            vec2 jewel=abs(fract(q/6.283185+.5)-.5);
            float thread=1.-smoothstep(.009,.05,abs(jewel.x+jewel.y-.36));
            diffuseColor.rgb*=.89+.16*damask*fineness;
            totalEmissiveRadiance+=vec3(.145,.026,.016)*thread*fineness
              +vec3(.23,.073,.15)*rim*rim+tint*.087;
          }else if(kind>.5){
            float gleam=pow(glint,32.);
            float reflection=.5+.5*sin(16.*normal.y+4.*normal.x);
            totalEmissiveRadiance+=tint*(.17+.29*reflection+.36*rim)
              +vec3(1.54,1.12,.58)*gleam;
          }
        }`);
  };
  return m;
}

const swatches=new Map<number,{col:THREE.Color;kind:number}>();
const metal=new Set([brass,copper,gold,foil]);
const fabric=new Set([wine,garnet,berry,silk]);
const jewel=new Set([amethyst,lilac,sapphire,sky]);

// Area-weighted normals for tightly packed triangles. Accumulate in one
// pass over the typed arrays and obtain the bounds while normalising them.
function finishGeometry(g:THREE.BufferGeometry,p:Float32Array,idx:number[]){
  const n=new Float32Array(p.length);
  const box=new THREE.Box3(),vertex=new THREE.Vector3();
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    const ax=p[c]-p[b],ay=p[c+1]-p[b+1],az=p[c+2]-p[b+2];
    const bx=p[a]-p[b],by=p[a+1]-p[b+1],bz=p[a+2]-p[b+2];
    const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
    for(let j=i;j<i+3;j++){
      const k=idx[j]*3;n[k]+=nx;n[k+1]+=ny;n[k+2]+=nz;
    }
  }
  for(let i=0;i<n.length;i+=3){
    box.expandByPoint(vertex.fromArray(p,i));
    const x=n[i],y=n[i+1],z=n[i+2];
    const inv=1/(Math.sqrt(x*x+y*y+z*z)||1);
    n[i]=x*inv;n[i+1]=y*inv;n[i+2]=z*inv;
  }
  g.setAttribute('normal',new THREE.BufferAttribute(n,3));
  g.boundingBox=box;
  g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
}

/** Indexed strips share their longitudinal edges. A new strip at each
 * moulding keeps its sharp bevel, rather than smoothing over the gilt lip. */
class Inlay {
  // Build directly into the final float layout. Capacity defaults to 12,000
  // vertices and scales up for the grand processional carpet.
  private readonly xyz:Float32Array;
  private readonly pigment:Float32Array;
  private readonly types:Uint8Array;
  private count=0;
  private indices:number[]=[];

  constructor(capacity=12000){
    this.xyz=new Float32Array(capacity*3);
    this.pigment=new Float32Array(capacity*3);
    this.types=new Uint8Array(capacity);
  }

  vertex(q:P,c:number,l=1){
    let tint=swatches.get(c);
    if(!tint){
      const kind=metal.has(c)?1:fabric.has(c)?2:jewel.has(c)?3:c===flame||c===core?4:0;
      swatches.set(c,tint={col:new THREE.Color(c),kind});
    }
    const k=this.count++,i=k*3;
    this.xyz[i]=q[0];this.xyz[i+1]=q[1];this.xyz[i+2]=q[2];
    this.pigment[i]=tint.col.r*l;this.pigment[i+1]=tint.col.g*l;this.pigment[i+2]=tint.col.b*l;
    this.types[k]=tint.kind;
    return k;
  }

  tri(a:P,b:P,c:P,hue:number,l=1){
    const k=this.vertex(a,hue,l);
    this.vertex(b,hue,l);this.vertex(c,hue,l);
    this.indices.push(k,k+1,k+2);
  }

  sheet(n:number,m:number,c:number,at:(u:number,v:number)=>P,
    light?:(u:number,v:number)=>number){
    const base=this.count;
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      const u=i/n,v=j/m;
      const k=this.vertex(at(u,v),c,light?.(u,v));
      if(i&&j)this.indices.push(k-n-2,k-n-1,k-1,k-1,k-n-1,k);
    }
    return base;
  }

  // A fluted lathe with optional elliptical and superelliptical sections.
  turn(x:number,z:number,n:number,rings:Course[],depth=1,round=1){
    for(let i=1;i<rings.length;i++){
      const [y,r]=rings[i-1],[h,R,c]=rings[i];
      const first=this.count;
      for(let j=0;j<n;j++){
        const a=j*tau/n,u=signPow(sin(a),round),v=signPow(cos(a),round)*depth;
        const light=.87+.17*cos(a+.47)+.12*max(0,cos(3*a+.5))**5;
        this.vertex([x+u*r,y,z+v*r],c,.86*light);
        this.vertex([x+u*R,h,z+v*R],c,light);
        const k=first+j*2,l=first+(j+1)%n*2;
        if(r)this.indices.push(k,l,k+1);
        if(R)this.indices.push(k+1,l,l+1);
      }
    }
  }

  // A continuous round wire. Parallel transport around the bends keeps
  // the highlight stable even across a vertical scroll or a pendant.
  cord(n:number,r:number,c:number,at:(t:number)=>P,sides=5){
    const points:P[]=Array.from({length:n+1},(_,i)=>at(i/n));
    const tangent=new THREE.Vector3(),u=new THREE.Vector3(),v=new THREE.Vector3();
    const start=this.count;
    for(let i=0;i<=n;i++){
      const p=points[i],a=points[max(i-1,0)],b=points[Math.min(n,i+1)];
      tangent.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
      if(!i)u.set(0,abs(tangent.z)>.88?1:0,abs(tangent.z)>.88?0:1);
      u.addScaledVector(tangent,-tangent.dot(u)).normalize();
      v.crossVectors(tangent,u);
      for(let j=0;j<sides;j++){
        const a=tau*j/sides,du=r*cos(a),dv=r*sin(a);
        this.vertex([p[0]+du*u.x+dv*v.x,p[1]+du*u.y+dv*v.y,p[2]+du*u.z+dv*v.z],c,.94+.14*cos(a));
        const k=start+i*sides+j,l=start+i*sides+(j+1)%sides;
        if(i)this.indices.push(k-sides,l-sides,k,k,l-sides,l);
      }
    }
  }

  stud(x:number,y:number,z:number,w:number,h:number,c:number){
    const a:P=[x,y,z+w*.62],t:P=[x,y+h,z],l:P=[x-w,y,z],r:P=[x+w,y,z],d:P=[x,y-h,z];
    this.tri(t,l,a,c,1.26);this.tri(l,d,a,c,.84);this.tri(d,r,a,c,.68);this.tri(r,t,a,c,1);
  }

  // A gold bezel, alternating facets and a flat table facing the aisle.
  stone(x:number,y:number,z:number,w:number,h:number,c:number,n=6){
    const body=(j:number,r:number,d:number):P=>[x+r*w*sin(j*tau/n),y+r*h*cos(j*tau/n),z+d*w];
    for(let i=0;i<n;i++){
      const a=body(i,1,0),b=body(i+1,1,0),d=body(i,.76,.19),e=body(i+1,.76,.19);
      const t=body(i+.5,.36,.54),s=body(i-.5,.36,.54);
      this.tri(a,d,b,gold);this.tri(d,e,b,i%2?foil:brass);
      this.tri(d,t,e,c,i%2?.73:1.3);
      this.tri(d,s,t,c,i%2?1.42:.92);this.tri(s,[x,y,z+.54*w],t,c);
    }
  }

  finish(group:THREE.Group,name:string,material:THREE.Material){
    const g=new THREE.BufferGeometry();
    if(this.count>this.types.length)throw new Error('Throne section exceeds its vertex budget');
    const points=this.xyz.slice(0,this.count*3);
    g.setAttribute('position',new THREE.BufferAttribute(points,3));
    g.setAttribute('color',new THREE.BufferAttribute(this.pigment.slice(0,points.length),3));
    g.setAttribute('finish',new THREE.BufferAttribute(this.types.slice(0,this.count),1));
    g.setIndex(this.indices);
    finishGeometry(g,points,this.indices);
    const mesh=new THREE.Mesh(g,material);
    mesh.name=name;
    mesh.matrixAutoUpdate=false;
    group.add(mesh);
  }
}

// Shift the grand royal throne sanctuary into the geometric heart of the 90m palace
// (twin thrones at z = -1.29, front steps at z = +2.78, rear marble apron at z = -4.31).
export const THRONE_CENTER_SHIFT=25;
export const THRONE_CHAIR_X=-1.47;
export const THRONE_CHAIR_Z=-26.29+THRONE_CENTER_SHIFT; // -1.29m (exact palace center!)

const front=(step:number,x:number)=>-22.22-.51*step-.22*pow(x/4.65,2)-.16*pow(x/4.65,8);
const deck=.96;

// Broad bowed steps with cut marble nosings, a sculpted 360-degree rear marble
// apron for the central sanctuary island, and a wider royal velvet runner.
function dais(b:Inlay,compact:boolean) {
  for(let s=0;s<4;s++){
    const w=4.76-.212*s, y=.01+(s+1)*.2375, z=(x:number)=>front(s,x);
    const surface=(x:number,v:number)=>z(x)+(s===3?-29.31-z(x):-.54)*v;
    const count=compact?14:22;
    b.sheet(count,s===3?8:1,ivory,(u,v)=>{
      const k=2*u-1,x=k*w;
      const extra=s===3?.76*THREE.MathUtils.smoothstep(v,.13,.69):0;
      return [x+extra*k,y,surface(x,v)];
    },(_,v)=>1-v*(s===3?.37:.28));
    for(const side of [-1,1]){
      b.sheet(s===3?8:1,1,blush,(u,v)=>[side*(w+(s===3?.76*THREE.MathUtils.smoothstep(u,.13,.69):0)),
        y-(y-.012)*v,surface(w,u)]);
    }
    let h=y-.2375;
    for(const [a,c] of [[.035,dusk],[.147,blush],[.178,copper],[.211,gold],[.2375,pearl]]){
      const low=h;
      h=y-.2375+a;
      b.sheet(count,1,c,(u,v)=>{
        const x=(2*u-1)*w;
        return [x,low+v*(h-low),z(x)+(c===gold?.009:0)];
      },(_,v)=>.65+.36*v);
    }
    for(const [x0,x1,c] of [[-1.88,1.88,garnet],[-1.86,-1.76,gold],[1.76,1.86,gold],
      [-1.68,-1.655,foil],[1.655,1.68,foil]]){
      const off=c===garnet?.012:.019,n=c===garnet?10:1;
      b.sheet(n,1,c,(u,v)=>{
        const x=x0+u*(x1-x0);
        return [x,y+off,surface(x,v)+off*(1-v)];
      });
      b.sheet(n,1,c,(u,v)=>{
        const x=x0+u*(x1-x0);
        return [x,y+off-.2375*v,z(x)+off];
      },(_,v)=>1-.35*v);
    }
    for(let i=-5;i<=5;i++){
      const x=i*.295;
      b.stud(x,y-.105,z(x)+.018,.048,.069,i%2?gold:foil);
    }
  }
  // Finish the freestanding rear marble & gilt apron at z = -29.31 (world -4.31)
  // so walking 360° around the central throne island reveals carved royal masonry.
  const rearW=4.76-.212*3+.76;
  let rh=.01;
  for(const [band,c] of [[.12,dusk],[.46,blush],[.58,copper],[.72,ivory],[.84,gold],[.95,pearl]]){
    const low=rh;
    rh=.01+band;
    b.sheet(compact?10:16,1,c,(u,v)=>[(2*u-1)*rearW,low+v*(rh-low),-29.31-(c===gold?.014:0)],
      (_,v)=>.68+.32*v);
  }
  // Gold diamond medallions along the rear marble face.
  for(let i=-4;i<=4;i++){
    b.stud(i*1.05,.52,-29.33,.095,.14,i%2?foil:gold);
  }
  let state=5304;
  const rand=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
  for(let i=0;i<(compact?62:114);i++){
    const s=i%4,x=(i%2?1:-1)*(.2+rand()*3.52);
    const z=front(s,x)-.103-rand()*(s===3?1.28:.307);
    const h=.01+(s+1)*.2375+(abs(x)<1.92?.024:.004);
    const a=rand()*tau,r=.032+rand()*.046;
    const col=[wine,berry,silk,garnet,blush][i%5];
    const centre:P=[x,h,z];
    for(let j=0;j<5;j++){
      const point=(t:number):P=>[x+r*(cos(a)*.61*sin(t)+sin(a)*cos(t)),h+.004+.019*sin(t)**2,
        z+r*(sin(a)*.61*sin(t)-cos(a)*cos(t))];
      b.tri(centre,point(j*tau/5),point((j+1)*tau/5),col,.84+.22*cos(j));
    }
  }
}

// Grand 41.3-metre processional crimson-velvet & gold-brocade red carpet
// running unbroken from the gilded entrance doors straight up to the central
// throne steps, plus the matching north court runner behind the throne.
function carpet(b:Inlay,compact:boolean){
  const strip=(z0:number,z1:number,halfW:number,segs:number)=>{
    const y=.022,edgeY=.011;
    // Soft plush bevelled wine-velvet outer edges.
    for(const s of [-1,1]){
      b.sheet(1,segs,wine,(u,v)=>{
        const x=s*(halfW+.24*(1-u));
        return [x,edgeY+(y-edgeY)*u,z0+(z1-z0)*v];
      },u=>.68+.32*u);
    }
    // Wide royal crimson garnet velvet damask runner + double gold brocade borders.
    const bands:[number,number,number,number][]=[
      [-halfW,halfW,garnet,0],
      [-halfW+.03,-halfW+.18,gold,.005],
      [halfW-.18,halfW-.03,gold,.005],
      [-halfW+.25,-halfW+.30,foil,.007],
      [halfW-.30,halfW-.25,foil,.007],
      [-halfW+.46,-halfW+.50,brass,.006],
      [halfW-.50,halfW-.46,brass,.006],
    ];
    for(const [x0,x1,col,lift] of bands){
      b.sheet(col===garnet?6:1,segs,col,(u,v)=>[x0+(x1-x0)*u,y+lift,z0+(z1-z0)*v]);
    }
    // End transverse gold fringe hem at both ends of the runner.
    for(const zEnd of [z0,z1]){
      const dir=zEnd===z0?1:-1;
      b.sheet(6,1,gold,(u,v)=>[-halfW+2*halfW*u,y+.006,zEnd+dir*.14*v]);
      b.sheet(6,1,foil,(u,v)=>[-halfW+2*halfW*u,y+.007,zEnd+dir*(.20+.05*v)]);
    }
    // Repeating gold diamond embroidery studs along both carpet borders.
    const step=compact?2.4:1.6;
    const count=Math.floor(abs(z1-z0)/step);
    for(let i=1;i<count;i++){
      const z=z0+(z1-z0)*(i/count);
      for(const s of [-1,1]){
        b.stud(s*(halfW-.375),y+.012,z,.062,.014,i%2?foil:gold);
      }
      if(i%3===0){
        b.stud(0,y+.010,z,.095,.012,gold);
      }
    }
  };
  // Local coordinates (before THRONE_CENTER_SHIFT = +25):
  // South grand carpet: world z = +2.72 .. +44.0 => local z = -22.28 .. +19.0 (41.3m unbroken!)
  strip(-22.28,19.0,1.98,compact?28:46);
  // North royal runner from behind the central throne dais (world -4.35 -> -16.8) to dance mosaic
  // and from the north side of the dance mosaic (world -33.2 -> -43.8) to the north rose apse.
  strip(-41.8,-29.35,1.52,compact?10:16);
  strip(-68.8,-58.2,1.52,compact?8:14);

  // Scatter delicate crimson, rose, and blush silk petals along the full 41m carpet.
  let state=9187;
  const rand=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
  const petals=compact?140:260;
  for(let i=0;i<petals;i++){
    const north=i>=petals*.82;
    const z=north?(-41.4+rand()*11.6):(-21.9+rand()*40.4);
    const side=i%2?1:-1;
    // Concentrate petals gracefully near the gold borders with some drifting across center.
    const band=rand()<.72?(1.12+rand()*.88):(rand()*1.12);
    const x=side*band*(north?.78:1);
    const h=.031+rand()*.005;
    const a=rand()*tau,r=.045+rand()*.062;
    const col=[wine,berry,silk,garnet,blush,ivory][i%6];
    const c:P=[x,h,z];
    for(let j=0;j<5;j++){
      const pt=(t:number):P=>[x+r*(cos(a)*.65*sin(t)+sin(a)*cos(t)),h+.004+.014*sin(t)**2,
        z+r*(sin(a)*.65*sin(t)-cos(a)*cos(t))];
      b.tri(c,pt(j*tau/5),pt((j+1)*tau/5),col,.86+.18*cos(j));
    }
  }
}

function rosette(b:Inlay,x:number,y:number,z:number,r:number){
  for(let j=0;j<3;j++){
    const n=7-j*2;
    for(let i=0;i<n;i++){
      const a=i*tau/n+j*1.52;
      b.sheet(3,2,[garnet,berry,silk][j],(u,v)=>{
        const t=a+(u-.5)*(1.31+.38*j)*(.65+.35*v);
        const R=r*(.21+.76*v-.16*(2*u-1)**2)*(1-.29*j);
        return [x+R*sin(t),y+R*cos(t),z+r*(.13*j+.38*v+.21*u-.17*(u-.5)**2)];
      },(u,v)=>.59+.63*v+.11*u);
    }
  }
  b.stone(x,y,z+.85*r,.18*r,.18*r,gold,5);
}

// Each flank is a single gathered velvet sheet. Its ivory lining reappears
// where the cloth doubles back. Both cords meet at a cabochon clasp.
function curtains(b:Inlay,side:number,compact:boolean) {
  const n=compact?24:32,m=compact?8:12;
  const hang=(u:number,v:number,d=0):P=>{
    const gather=Math.exp(-((v-.355)**2)*65);
    const width=1.64+v*1.9-gather*1.95;
    const x=4.69-.102*v-width*u;
    const wave=sin((5.5*u+.13*sin(PI*v))*tau);
    const z=-28.37+(.25-.11*gather)*wave+.08*cos(u*9*tau)+.57*gather-.27*v;
    const floor=deck+.027+.08*cos(7*PI*u)**2;
    const high=6.37+1.53*u+.29*u*u;
    return [x*side,floor*(1-v)+v*high,z+d];
  };
  b.sheet(n,m,wine,hang,(u,v)=>1.02+.49*cos(11*PI*u+.82*sin(PI*v))+.22*v);
  for(const [s,t,c] of [[.913,.984,ivory],[.893,.916,brass],[.981,1,gold],[.067,.076,gold]]){
    b.sheet(c===ivory?3:1,m,c,(u,v)=>hang(s+u*(t-s),v,.069));
  }
  b.sheet(n,2,brass,(u,v)=>hang(u,.011+.016*v,.028));
  const tie=hang(.5,.355);
  for(const h of [-1,1]){
    b.cord(12,.034,gold,u=>[tie[0]+(u-.5)*.68,tie[1]+.085*h-.11*sin(PI*u),-27.57+.27*sin(PI*u)]);
    b.cord(9,.023,foil,u=>[tie[0]+h*(.073+.075*sin(3.2*u)),tie[1]-.13-u*(.56+.11*h),-27.41+.068*cos(4*u)]);
    const y=tie[1]-.69-.11*h;
    b.turn(tie[0]+h*.072,-27.45,8,[[y-.26,.09,brass],[y-.066,.041,gold],[y,.073,brass],[y+.056,0,foil]]);
  }
  b.stone(tie[0],tie[1]-.107,-27.285,.224,.241,side<0?amethyst:sapphire,8);

  // The canopy swag shares its anchors with the tall arch, but each
  // gathered course has a different sag and a different forward projection.
  const swag=(u:number,v:number,d=0):P=>{
    const span=sin(PI*u);
    return [side*(.02+4.79*u),8.8-2.48*u-(1.31+1.29*(1-v))*span-.19*(1-v),
      -28.2+.46*span+.123*sin(8*PI*v+.53*u)+d];
  };
  b.sheet(n,compact?10:14,garnet,swag,(_,v)=>.95+.35*cos(8*PI*v));
  b.sheet(n,2,ivory,(u,v)=>swag(u,.088+.112*v,.042));
  for(const v of [.012,.087,.209])b.sheet(n,1,v===.012?gold:foil,(u,t)=>swag(u,v+.016*t,.084));
  for(let i=1;i<10;i++){
    const u=i/10,p=swag(u,0,.052),h=i%3===0?.31:.125;
    b.cord(1,.012,gold,t=>[p[0],p[1]-h*t,p[2]],4);
    b.stone(p[0],p[1]-h,p[2],h*.244,h*.41,i%3?pearl:amethyst,4);
  }
}

function chair(b:Inlay,side:number,compact:boolean){
  const x=side*1.47,z=-26.29, colour=side<0?garnet:berry, stone=side<0?sapphire:amethyst;
  const n=compact?12:20;
  // Pillow-top seat tuned for natural adult royal seating (seat top y=2.024, depth=0.69),
  // a gilded rail, and an ergonomic velvet footstool (top y=1.40 at z+0.84) supporting boots cleanly.
  b.turn(x,z,n,[[1.47,.77,enamel],[1.51,.90,copper],[1.56,.91,gold],[1.68,.88,wine],
    [1.708,.93,foil],[1.76,.87,brass],[1.82,.86,colour],[1.856,.87,gold],
    [1.956,.80,colour],[2.01,.65,colour],[2.024,0,colour]],.72,.42);
  b.turn(x,z+.84,n,[[.965,.60,dusk],[1.04,.67,brass],[1.14,.62,gold],
    [1.27,.68,wine],[1.32,.69,foil],[1.375,.62,colour],[1.40,0,colour]],.54,.46);
  const crown=(u:number)=>4.06-.47*u*u+(side<0?.24*(1-abs(u)):.15*cos(PI*2*u));
  const panel=(u:number,v:number,depth=0):P=>{
    const h=crown(u),r=.70+.115*sin(PI*v);
    return [x+u*r,1.68+v*(h-1.68),z-.53+.11*u*u+.055*sin(PI*v)+depth];
  };
  // Diamond buttoning has actual dimples. Seams recede into the padding
  // under each tiny stud and the perimeter rolls into the carved frame.
  const slices=compact?12:18;
  b.sheet(slices,slices,colour,(u,v)=>{
    const d=(cos(6*PI*u)*cos(6*PI*v)+1)*.034;
    return panel(2*u-1,v,.14-d);
  },(u,v)=>1.13-.36*cos(6*PI*u)*cos(6*PI*v));
  for(let j=1;j<6;j++)for(let i=1;i<6;i++){
    if((i+j)%2)continue;
    const p=panel(i/3-1,j/6,.09);
    b.stud(...p,.034,.037,foil);
  }
  for(const d of [-1,1]){
    const a=x+d*.825;
    // Forward balusters carry the arm rail. The slender rear posts
    // terminate in two faceted drops, above the top edge of the velvet.
    b.turn(a,z+.505,compact?8:10,[[deck,.162,dusk],[1.03,.188,brass],[1.076,.174,foil],
      [1.195,.100,copper],[1.34,.122,ivory],[1.448,.074,brass],[1.57,.126,gold],[1.95,.086,ivory],
      [2.064,.140,gold],[2.17,.094,copper],[2.24,.128,gold],[2.37,.100,brass],[2.43,0,foil]]);
    b.turn(a,z-.455,8,[[deck,.155,dusk],[1.17,.086,gold],[1.6,.104,copper],[3.55,.102,brass],
      [3.64,.150,gold],[3.691,.122,foil],[3.846,.042,copper],[3.908,.122,stone],[4.113,0,sky]]);
    b.stone(a,2.243,z+.625,.084,.118,stone);
    b.cord(8,.108,colour,t=>[a,2.295+.2*t+.22*t*t-.077*sin(tau*t),z+.50-.95*t],8);
    b.cord(10,.044,gold,t=>[a+.074*d,2.246+.2*t+.22*t*t-.077*sin(tau*t),z+.52-.95*t]);
    b.cord(12,.110,brass,t=>panel(d,t,.035),6);
    b.cord(12,.030,foil,t=>panel(d*.883,t,.153));
    b.cord(16,.030,gold,t=>[x+d*(.67-.43*t+.086*sin(tau*t)),crown(d*(1-t))-.019+.32*sin(PI*t),z-.365]);
  }
  b.cord(n,.120,brass,t=>panel(2*t-1,1,.031),7);
  b.cord(n,.036,foil,t=>panel(2*t-1,.943,.14));
  b.stone(x,4.047,z-.33,.23,.305,stone,8);
  rosette(b,x,4.386,z-.345,.242);
  b.stone(x,1.627,z+.652,.132,.104,stone);
  for(const d of [-1,1]){
    b.cord(11,.021,gold,t=>[x+d*(.145+.48*t),1.617+.046*sin(tau*t),z+.664-.064*t*t],4);
  }
}

// Each canopy is a three-dimensional open coronet with sprung gold ribs,
// alternating tall and low points, a velvet cap and hanging pearls.
function coronet(b:Inlay,side:number,compact:boolean){
  const x=1.47*side,z=-26.53,n=compact?20:30,c=side<0?sapphire:amethyst;
  b.turn(x,z,n,[[5.114,0,wine],[5.013,1.134,wine],[5.087,1.225,copper],[5.168,1.25,foil],
    [5.214,1.194,brass],[5.439,1.201,enamel],[5.502,1.272,gold],[5.55,1.232,foil]]);
  const cap=(a:number,t:number,r=0):P=>{
    const y=5.34+.982*sin(t*PI/2);
    return middle(x,y,z,a,(1.071+.053*cos(6*a))*cos(t*PI/2)+r);
  };
  b.sheet(n,5,side<0?wine:garnet,(u,v)=>cap(tau*u,.997*v));
  for(let i=0;i<6;i++)b.cord(8,.048,foil,t=>cap(tau*i/6,t,.068));
  b.turn(x,z,8,[[6.25,.13,brass],[6.35,.186,gold],[6.44,.092,brass],[6.54,.167,c],[6.807,0,sky]]);
  for(let i=0;i<10;i++){
    const a=i*tau/10, tall=!(i%2), h=tall?.757:.469;
    b.sheet(6,2,tall?gold:brass,(u,v)=>{
      const y=5.524+h*v*(.103+.897*(1-abs(2*u-1))**2);
      return middle(x,y,z,a+(u-.5)*tau/10,1.205+.36*(y-5.524));
    },(u,v)=>.79+.27*v+.38*(1-abs(2*u-1)));
    const tip=middle(x,5.525+h,z,a,1.205+.36*h);
    b.turn(tip[0],tip[2],6,[[tip[1]-.105,.043,brass],[tip[1],.094,tall?c:pearl],[tip[1]+.138,0,tall?sky:foil]]);
    const jewel=middle(x,5.327,z,a,1.202);
    b.turn(jewel[0],jewel[2],6,[[5.216,0,gold],[5.325,.119,tall?c:ivory],[5.433,0,tall?sky:pearl]]);
    if(cos(a)>-.1){
      const p=middle(x,5.076,z,a,1.137),l=tall?.28:.16;
      b.cord(1,.016,foil,t=>[p[0],p[1]-t*l,p[2]],4);
      b.turn(p[0],p[2],6,[[p[1]-l-.103,0,pearl],[p[1]-l,.086,ivory],[p[1]-l+.073,0,gold]]);
    }
  }
}

function gallery(b:Inlay,compact:boolean){
  for(const side of [-1,1]){
    curtains(b,side,compact);
    const x=side*2.89,z=-27.37;
    b.turn(x,z,compact?10:14,[[deck,.314,dusk],[1.06,.327,gold],[1.22,.246,ivory],[1.27,.263,brass],
      [1.38,.178,gold],[4.42,.142,ivory],[4.54,.196,gold],[4.632,.24,ivory],
      [4.765,.254,brass],[4.893,.29,gold],[5.025,.348,pearl],[5.181,.355,brass]]);
    for(let j=0;j<3;j++)b.cord(compact?15:21,.019,gold,t=>middle(x,1.368+3.06*t,z,tau*(j/3+t*1.36),.173-.033*t),4);
    // The outriggers reach the rear of the crowns and support the cap.
    b.cord(7,.134,brass,t=>[x-side*.85*t,4.915+.217*sin(PI*.68*t),z+.523*t],6);
    b.cord(18,.052,gold,t=>[x-side*.721*t,4.311+.73*sin(.5*PI*t),z+.519*t],5);
    rosette(b,x,4.817,z+.282,.28);
  }
  // The paired scrolls meet at a rose, clear of the clerestory above.
  for(const side of [-1,1]){
    b.cord(19,.064,gold,t=>[side*(.58*sin(tau*t)+1.03*t),7.02+1.49*t-.26*sin(tau*t),-28.11]);
    b.cord(17,.033,foil,t=>[side*(.093+.87*t+.374*sin(PI*t)),7.05+.868*t+.564*sin(PI*t),-28.06]);
  }
  // Pierced medallion supporting the twelve stones around the rosette.
  const loops=compact?36:48;
  b.sheet(loops,1,enamel,(u,v)=>{
    const r=.609+.223*v+.039*cos(12*tau*u);
    return [r*sin(tau*u),8.02+.967*r*cos(tau*u),-28.074];
  });
  b.cord(loops,.045,gold,t=>[.824*sin(tau*t),8.02+.792*cos(tau*t),-28.05],5);
  b.cord(loops,.027,foil,t=>[.624*sin(tau*t),8.02+.611*cos(tau*t),-28.038],4);
  b.stone(0,7.04,-28.07,.287,.372,amethyst,8);
  rosette(b,0,8.02,-28.03,.764);
  for(let j=0;j<12;j++){
    const a=j*PI/6;
    b.stone(.824*sin(a),8.02+.792*cos(a),-28.03,.069,.086,j%2?foil:pearl,5);
  }
}

function lamp(b:Inlay,lights:P[],x:number,y:number,z:number,high:boolean){
  const top=y+(high?1.233:.359);
  b.turn(x,z,8,[[y,.24,copper],[y+.045,.245,gold],[y+.106,.188,foil],[y+.15,.1,brass],
    [top-.139,.052,gold],[top-.096,.124,ivory],[top,.063,brass]]);
  const arms=high?2:0;
  for(let i=-arms;i<=arms;i++){
    const side=Math.sign(i),a=abs(i),u=x+i*.284,h=top+(high?.328-.143*a:0);
    if(i)b.cord(8,.033,gold,t=>[x+side*.284*a*(1-cos(t*PI))*.5,
      top-.283+(h-top+.283)*t-.098*sin(t*PI),z],5);
    else if(high)b.cord(1,.046,brass,t=>[x,top-.034+.386*t,z],6);
    const end=h+.28+.083*cos(i*2.36+x);
    b.turn(u,z,7,[[h-.016,.034,brass],[h+.048,.127,gold],[h+.071,.128,foil],
      [h+.078,.069,copper],[end,.067,wax],[end+.014,0,core]]);
    b.turn(u,z,6,[[end,.016,flame],[end+.06,.051,core],[end+.112,.034,flame],[end+.187,0,flame]]);
    lights.push([u,end+.081,z+.065]);
  }
}

function halos(lights:P[]){
  const positions:number[]=[],uv:number[]=[],index:number[]=[];
  for(const [x,y,z] of lights){
    const k=positions.length/3;
    for(const j of [-1,1])for(const i of [-1,1]){
      positions.push(x+i*.274,y+j*.387,z);
      uv.push(i,j);
    }
    index.push(k,k+1,k+2,k+2,k+1,k+3);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const material=new THREE.ShaderMaterial({
    name:'金盏余晖',transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:/* glsl */`
      varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:/* glsl */`
      varying vec2 st;
      void main(){
        float r=dot(st,st);
        float halo=max(0.,1.-r);
        float glimmer=max(0.,1.-16.*min(abs(st.x),abs(st.y)));
        gl_FragColor=vec4(1.6,.53,.066,(.33*halo+.29*glimmer)*halo*halo*halo);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='烛光';
  mesh.matrixAutoUpdate=false;
  return mesh;
}

export function createPinkThrone(compact:boolean):THREE.Group{
  const hall=new THREE.Group();
  hall.name='蔷薇双冠 · 御座';
  hall.position.z=THRONE_CENTER_SHIFT;
  const m=finish(),back=new Inlay(13500),seats=new Inlay(13500),floor=new Inlay(16000),runner=new Inlay(18000),lights:P[]=[];
  gallery(back,compact);
  dais(floor,compact);
  carpet(runner,compact);
  for(const side of [-1,1]){
    chair(seats,side,compact);
    coronet(seats,side,compact);
    lamp(floor,lights,side*3.38,deck,-24.68,true);
    lamp(floor,lights,side*3.85,deck,-28.65,true);
    lamp(floor,lights,side*2.65,.485,-23.06,false);
    lamp(floor,lights,side*2.25,.2475,-22.548,false);
  }
  back.finish(hall,'垂幔与悬花',m);
  seats.finish(hall,'宝石双冠与王座',m);
  floor.finish(hall,'珐琅烛台与锦毯',m);
  runner.finish(hall,'星殿长阶 · 御道红毯',m);
  hall.add(halos(lights));
  return hall;
}

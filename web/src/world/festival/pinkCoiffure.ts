import * as THREE from 'three';
import { Surface, type P } from './pinkStalls';

const {sin,cos,PI,abs,max,min}=Math;
const {clamp,smoothstep}=THREE.MathUtils;
const tau=PI*2;
const vec=()=>new THREE.Vector3();
const staged=Symbol('combing');
const sides=[-1,1] as const;
type Curve=(t:number)=>P;

// Crown radii below the band. The widest part is above the ears, with
// a longer, gentler taper behind them and a cropped neckline.
function profile(drop:number,front:number){
  const rise=1-clamp(drop/.49,0,1),back=smoothstep(-front,-.22,.86);
  const nape=smoothstep(-front,.245,.922);
  return .967-.12*rise*rise+.018*back+.052*back*rise**3
    -(.337-.054*back)*smoothstep(drop,.49,1.35)
    +.214*nape*smoothstep(drop,.63,1.235)-.127*nape*smoothstep(drop,1.18,1.552);
}

function arc(a:P,b:P,c:P,d:P):Curve {
  return t=>{
    const m=1-t,k=m*m*m,l=3*t*m*m,s=3*t*t*m,q=t*t*t;
    return [a[0]*k+b[0]*l+c[0]*s+d[0]*q,a[1]*k+b[1]*l+c[1]*s+d[1]*q,a[2]*k+b[2]*l+c[2]*s+d[2]*q];
  };
}

// A comb of fine and broad strands. The transverse coordinate follows
// every bend in the locks. Mip filtering softens the strands at a distance.
function fibres() {
  const pixels=new Uint8Array(256*4);
  for(let i=0;i<256;i++){
    const a=tau*i/256;
    const broad=cos(3*a+.79*sin(a)),fine=cos(13*a+1.33*sin(4*a));
    const v=clamp(.69+.122*broad+.124*fine+.128*cos(29*a)+.074*cos(56*a)
      +.112*cos(7*a+.9*cos(2*a)),.3,1);
    const j=i*4;
    pixels[j]=pixels[j+1]=pixels[j+2]=Math.round(255*v);
    pixels[j+3]=255;
  }
  const map=new THREE.DataTexture(pixels,256,1);
  map.name='梳痕';
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.wrapS=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

// Sweep a flattened, tapering lock. Colour follows the fibre, with a
// narrow highlight across each bend and a darker seam between layers.
class Locks {
  private readonly xyz:number[]=[];
  private readonly normals:number[]=[];
  private readonly colours:number[]=[];
  private readonly uv:number[]=[];
  private readonly faces:number[]=[];
  private readonly tangent=vec();
  private readonly width=vec();
  private readonly normal=vec();
  private readonly point=vec();
  private readonly scratch=vec();
  private readonly base:THREE.Color;
  private readonly light:THREE.Color;
  private offset=0;

  private capStart=Infinity;

  constructor(private readonly compact:boolean,private readonly princess:boolean) {
    this.base=new THREE.Color(princess?0x9f5232:0x653e2c);
    this.light=new THREE.Color(princess?0xffd9ac:0xf4b174);
  }

  lock(path:Curve,width:number,depth:number,steps:number,tone=1,plait=false) {
    const {tangent,normal,point,scratch,xyz,normals,colours,faces,base,light}=this;
    const axis=this.width,segments=this.compact?Math.ceil(steps*.72):steps;
    const count=this.compact?5:width<.055?5:plait?6:7;
    const phase=this.offset++*2.399963;
    for(let j=0;j<=segments;j++){
      const t=j/segments;
      point.fromArray(path(t));
      tangent.fromArray(path(min(1,t+.001))).sub(scratch.fromArray(path(max(0,t-.001)))).normalize();
      if(!j){
        normal.set(point.x,.06,point.z).normalize();
        if(abs(normal.dot(tangent))>.96)normal.set(0,1,0);
        if(abs(normal.dot(tangent))>.96)normal.set(1,0,0);
      }
      axis.crossVectors(tangent,normal).normalize();
      normal.crossVectors(axis,tangent).normalize();
      const taper=plait?.51+.49*sin(PI*t)**.42:
        .016+(.61+.39*sin(PI*t))*(1-smoothstep(t,.55,1));
      const w=width*taper,d=depth*taper;
      const sheen=.39+.61*cos(8.7*t+phase*.24)**8;
      const centre=this.princess?0:Math.hypot(.948*point.x+.029,1.018*point.z-.024);
      const flow=this.princess?0:.029*sin(PI*t)-.014+.009*cos(phase+5*t);
      const start=xyz.length/3;
      for(let i=0;i<count;i++){
        const a=tau*i/count,ca=cos(a),sa=sin(a);
        scratch.copy(point).addScaledVector(normal,d*ca).addScaledVector(axis,w*sa);
        // Tuck the roots under the band. Keep the free temple strands
        // outside the brow even on the narrowest court portrait.
        if(scratch.y>-.1)scratch.y=-.045-.055/(1+(scratch.y+.1)/.055);
        if(scratch.z>-.32&&scratch.y<-.68){
          const out=.95*max(0,.815-abs(scratch.x))*smoothstep(-scratch.y,.68,.92)*smoothstep(scratch.z,-.32,-.12);
          scratch.x+=scratch.x<0?-out:out;
        }
        if(!this.princess){
          // Lay each lock along the curved scalp. Preserve its own
          // cross-section so the guard hair never buries the outer ridges.
          const x=.948*scratch.x+.029,z=1.018*scratch.z-.024,r=Math.sqrt(x*x+z*z);
          const drop=.086-.635*scratch.y;
          const scale=(profile(drop,z/r)+flow+.74*(r-centre))/r;
          scratch.x=(x*scale-.029)/.948;
          scratch.z=(z*scale+.024)/1.018;
        }
        xyz.push(scratch.x,scratch.y,scratch.z);
        this.uv.push(phase+.032*sin(t*3.8+phase)+width*(sa*2.82+ca*.37),.5);
        scratch.copy(normal).multiplyScalar(ca/d).addScaledVector(axis,sa/w).normalize();
        normals.push(scratch.x,scratch.y,scratch.z);
        const line=max(0,cos(a-.41*sin(phase+2*t)));
        const shine=(this.princess?.258:.181)*sheen*line**8+.019*line;
        const gain=1.39*(.72+.29*ca+.085*cos(3*a+phase))*tone*(.82+.33*t);
        colours.push(base.r*gain+light.r*shine,base.g*gain+light.g*shine,base.b*gain+light.b*shine);
        if(j<segments){
          const k=start+i,l=start+(i+1)%count;
          faces.push(k,l,k+count,l,l+count,k+count);
        }
      }
    }
  }

  // The court circlet replaces a pair of goggles modelled as one piece
  // with the hair. Continue the hairline around the brow and under the
  // circlet, turning the lower edge inwards to meet the original forehead.
  // This lining uses the circlet frame, independently of the fringe.
  *lining(){
    const n=this.compact?26:44,rows=this.compact?11:17,band=this.compact?4:6;
    const start=this.capStart=this.xyz.length/3;
    for(let j=0;j<=rows;j++){
      const t=min(1,j/band),d=max(0,(j-band)/(rows-band)),u=.39*t+.61*d;
      const dome=(cos(t*1.184)-cos(1.184))/(1-cos(1.184));
      const radial=sin(t*1.184)/sin(1.184);
      for(let i=0;i<n;i++){
        const a=tau*i/n,front=cos(a),side=sin(a);
        const brow=smoothstep(front,-.21,.63);
        const layers=.976+.22*smoothstep(-front,.02,.93)+.071*sin(5*a+.3)+.049*cos(9*a);
        const fall=layers*(1-brow)+brow*(.531+.026*cos(4*a+.43)+.015*sin(7*a));
        const tuck=smoothstep(d,.86+.04*brow,1);
        const wave=sin(13*a+2.3*u)+.49*cos(19*a-2.8*u);
        const drop=fall*d,y=.433*dome-drop-.019*tuck*brow;
        // Four swept sections support the circlet without turning the
        // whole upper contour into a vertical rim.
        const seat=sin(2*a)**4*(1-smoothstep(abs(y),0,.315));
        const body=profile(drop,front)-(.132+.15*brow)*tuck+.008*wave;
        const r=(body+seat*(.961-.023*side-body))*radial;
        this.xyz.push(side*r+.023*radial-.056*dome,y,front*r);
        this.scratch.set(side*radial,1.43*dome+.432-.834*drop-.34*tuck,front*radial).normalize();
        this.normals.push(this.scratch.x,this.scratch.y,this.scratch.z);
        const tone=1.02+.148*wave*radial+.221*dome+.172*smoothstep(d,.52,.92);
        const glow=.056*max(0,cos(a*9+3.6*u))**4*radial;
        const {base,light}=this;
        this.colours.push(base.r*tone+light.r*glow,base.g*tone+light.g*glow,base.b*tone+light.b*glow);
        this.uv.push((1.42*sin(a+.41*u)+.32*sin(3*a-.63*u))*radial,.5);
        if(j<rows){
          const k=start+j*n+i,l=start+j*n+(i+1)%n;
          if(j)this.faces.push(k,l,k+n);
          this.faces.push(l,l+n,k+n);
        }
      }
      if(j%3===2)yield;
    }
  }

  finish() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normals,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colours,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.userData.liningStart=this.capStart;
    g.setIndex(this.faces);
    return g;
  }
}

function* comb(compact:boolean,long:boolean) {
  const hair=new Locks(compact,long),part=long?-.16:.27;
  // Unequal sections on either side of the part sweep across the forehead.
  for(const s of sides){
    const count=long?3:s<0?5:3;
    for(let i=0;i<count;i++){
      const f=i/(count-1),x=s*(long?.95-.42*f:.934-.57*f);
      const drop=long?.89-.38*f:.757-.142*f+.036*sin(2.39*i+s);
      const path=long?arc([part+s*.075*i,-.16,.56],[part+s*.24,-.135,.93+f*.08],
        [x*.89,-drop*.73,1.003+f*.029],[x,-drop,.408+.49*f]):
        arc([part+s*.052*i,-.113,.797],[part+s*.27,-.077,1.05],
          [x*.86,-drop*.8,1.087+.031*f],[x,-drop,.514+.459*f]);
      hair.lock(path,long?.148:.128,long?.086:.078,15,.87+.21*f);
      yield;
    }
    // A fine lock follows the temple, with a second soft wisp below it.
    for(let i=0;i<2;i++){
      const path=long?arc([s*.54,-.234,.526],[s*.938,-.56,.73],
        [s*(.976+.064*i),-1.071,.26],[s*(.817+.097*i),-1.714+.13*i,.531-.22*i]):
        arc([s*.61,-.224,.709],[s*.901,-.54,.583],
          [s*(1.021+.046*i),-1.071,.193],[s*(.813+.079*i),-1.541+.268*i,.204-.224*i]);
      hair.lock(path,i?.049:long?.082:.061,.049,15,1.24);
    }
    yield;
    for(let i=0;i<4;i++){
      const f=i/3;
      const path=long?arc([s*(.61+.097*f),-.151-.43*f,.308],[s*.973,-.334-.59*f,.52],
        [s*(1.105+.072*f),-.62-.39*f,-.077],[s*(.832+.065*f),-.816-.58*f,-.485-.29*f]):
        arc([s*(.793+.03*f),-.126-.48*f,.39],[s*.99,-.324-.635*f,.476-.373*f],
          [s*(1.04+.061*f),-.651-.594*f,-.103],[s*(.83+.04*f),-.936-.681*f,-.381-.255*f]);
      hair.lock(path,long?.177:.156,long?.087:.073,14,1.08-.23*f);
      yield;
    }
    if(long){
      // Braid from above the ear to the nape. The three strands take
      // turns crossing above and below one another, never a flat decal.
      for(let k=0;k<3;k++){
        hair.lock(t=>{
          const a=t*1.36+.13,phase=t*5.4*PI+k*tau/3;
          const r=1.025+.052*sin(phase);
          return [s*r*cos(a),-.59-.643*t+.093*cos(phase),.27-r*sin(a)*1.32];
        },.065,.064,33,1.05+.12*k,true);
        yield;
      }
      for(let k=0;k<2;k++){
        hair.lock(t=>{
          const a=t*8.3+k*PI,sweep=sin(t*PI);
          return [s*(.93+.114*cos(a)*sweep+.072*t),-.616-t*(1.51+.25*k),
            .069+.39*sin(a)*sweep-.534*t*t];
        },k?.077:.121,.084,24,1.18-.21*k);
        yield;
      }
    }else{
      // A narrow sweep behind each ear blends the cropped sides into
      // the darker nape, without building up more volume at the temples.
      for(let k=0;k<2;k++){
        hair.lock(arc([s*(.88-.15*k),-.234,-.252-.218*k],[s*(1.027-.127*k),-.64,-.397-.221*k],
          [s*(1.042-.181*k),-1.081,-.522-.259*k],[s*(.865-.261*k),-1.724-.136*k,-.42-.273*k]),
          .108,.061,13,1.017-.13*k);
        yield;
      }
    }
  }
  for(let i=-5;i<=5;i++){
    const r=i/5,j=abs(r),phase=i*1.53;
    if(long){
      hair.lock(t=>{
        const curl=sin(PI*t),wave=sin(t*9+phase);
        return [r*(.56+.429*curl+.077*t)+.098*wave*curl,
          -.215-t*(2.77-.54*j*j+.082*cos(phase)),
          -.49-.59*sin(t*PI*.735)+.29*j*j+.084*wave*curl-.19*t*t];
      },.226,.149,24,.78+.132*cos(phase));
    }else{
      hair.lock(arc([r*.56,-.13,-.691],[r*.79+.103,-.36,-1.027+.31*j*j],
        [r*1.04-.038,-1.19,-1.217+.63*j*j],[r*.93+.089*cos(phase),-2.127+.532*j-.204*cos(phase+.4),-.796+.387*j]),
        .213,.118,16,.975+.154*sin(phase));
    }
    yield;
  }
  if(long){
    for(let i=-3;i<=3;i++){
      const f=i/3;
      hair.lock(t=>[f*(.575+.374*sin(PI*t))+.129*sin(t*9+2*f)*t,
        -.465-(2.114-.31*f*f+.16*cos(3*i))*t,
        -.865-.271*sin(PI*t)+.238*f*f+.057*cos(3*i+10*t)-.343*t*t],
        .146,.114,23,1.11+.105*cos(3*i));
      yield;
    }
    for(let i=0;i<3;i++){
      hair.lock(t=>{
        const a=t*7.25*PI+i*tau/3;
        return [.116*cos(a)*(1-.36*t)+.1*sin(5*t),-1.057-1.59*t,-1.118-.064*sin(a)-.146*t];
      },.081,.074,42,1.05+i*.175,true);
      yield;
    }
  }else yield* hair.lining();
  return hair.finish();
}

const ivory=0xfff6e9,gold=0xf7c28a,blush=0xff98ac;
function rose(s:Surface,x:number,y:number,z:number,r:number,side:number,compact:boolean) {
  const point=(u:number,v:number,d:number):P=>[x+r*(u*.661+d*.75*side),y+r*v,z+r*(d*.661-u*.75*side)];
  for(let k=0;k<2;k++){
    const n=k?5:4;
    for(let i=0;i<n;i++){
      const a=i*tau/n+.713*k;
      s.sheet(k?i%2?blush:0xffcad1:i%2?0xe94968:0xff748e,compact?3:4,3,(u,v)=>{
        const w=(u-.5)*(.34+sin(PI*v*.79)),l=.096+(.658+.305*k)*v-.578*(u-.51)**2*v;
        const d=.327-.21*k+.34*sin(2.31*v)+.41*w*w-.174*v*v;
        return point(l*cos(a)-w*sin(a),l*sin(a)+w*cos(a),d);
      });
    }
  }
  s.pearl(gold,...point(0,0,.592),r*.164,r*.183,r*.163,6,4);
}

function* ornaments(compact:boolean) {
  const s=new Surface(2360);
  for(const side of sides){
    const x=side*1.035,y=side>0?-.618:-.69;
    rose(s,x,y,.254,side>0?.236:.178,side,compact);
    if(side>0)rose(s,1.036,-.795,.038,.145,1,compact);
    yield;
    const radius=compact?5:6;
    for(let i=0;i<2;i++){
      const dx=x+side*(.066+i*.035),z=.267+i*.114;
      const end=y-(i?.525:.732);
      s.cord(gold,[[x,y,.261],[dx,y-.19,z],[dx,end,z]],.011,5);
      for(let j=0;j<3;j++)s.pearl(ivory,dx,end+.088+j*.105,z,.026,.031,.026,radius,3);
      s.bead(gold,dx,end+.031,z,.032,.055);
      s.pearl(i?blush:ivory,dx,end-.059,z,.046,.077,.043,radius,4);
    }
    for(let i=0;i<6;i++){
      const t=(i+.5)/6,a=1.17*t;
      const r=i%2?.032:.043;
      s.pearl(i%2?gold:ivory,side*1.104*cos(a),-.748-.48*t,.086-1.34*sin(a),r,r,r,5,3);
    }
    yield;
  }
  return yield* s.finishSteps();
}

interface Fit {
  height:number;
  radius:number;
  lift:number;
  depth:number;
  back:number;
  fringe:number;
  center:number;
  brow:number;
}

// Read the original bind points, so a blink or a bowed head cannot move
// the fringe. Distances are in actor metres, before the ceremony's scaling.
function measure(root:THREE.Object3D,head:THREE.Object3D,crown:THREE.Object3D,long:boolean):Fit {
  const unit=root.getWorldScale(vec()).y;
  const scale=head.getWorldScale(vec()).divideScalar(unit);
  const origin=head.getWorldPosition(vec()),inverse=head.matrixWorld.clone().invert();
  const band=crown.getWorldPosition(vec()).applyMatrix4(inverse).multiply(scale);
  const cap=crown.getWorldScale(vec()).divideScalar(unit);
  const height=(origin.y-root.getWorldPosition(vec()).y)/unit+band.y+.45*cap.y;
  const p=vec(),matrix=new THREE.Matrix4(),bone=head instanceof THREE.Bone;
  // A few hand-modelled avatars have a broad, round head. Keep the
  // extra width at the temples, without widening the loose ends below.
  const broad=!bone&&band.y>.245*height;
  const sideLimit=(broad?.304:.18)*height;
  const depthLimit=(broad?.216:bone?.135:.141)*height;
  let eye=0,wide=0,temple=0,front=0,back=0;
  let left=Infinity,right=-Infinity,lash=0;
  function sample(mesh:THREE.Mesh,eyePart:boolean,mask?:boolean[]){
    const {position,skinIndex,skinWeight,_sv_face:face}=mesh.geometry.attributes;
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(matrix).multiply(scale);
      if(p.y<0||p.y>band.y||abs(p.x)>sideLimit)continue;
      let lid=eyePart;
      if(mask)for(let k=0;k<4&&!lid;k++){
        if(mask[skinIndex.getComponent(i,k)]&&skinWeight.getComponent(i,k)>.01)lid=true;
      }
      if(lid){eye=max(eye,p.y);wide=max(wide,abs(p.x));}
      // The portrait coordinates describe the visible lash and eyelid.
      // The skin weights also extend below the eye into the cheeks.
      if(face&&face.getZ(i)>.3&&face.getW(i)>.08){
        left=min(left,p.x);right=max(right,p.x);lash=max(lash,p.y);
      }
      if(!bone&&p.y>band.y*.56&&p.y<band.y*.95&&p.z>-.025*height)temple=max(temple,abs(p.x));
      if(abs(p.x)>.77*band.y||p.y<band.y*.64||abs(p.z)>depthLimit)continue;
      front=max(front,p.z);
      back=min(back,p.z);
    }
  }
  if(bone){
    root.traverse(node=>{
      if(!(node instanceof THREE.SkinnedMesh))return;
      const {bones,boneInverses}=node.skeleton;
      const i=bones.indexOf(head);
      if(i===-1)return;
      matrix.multiplyMatrices(boneInverses[i],node.bindMatrix);
      sample(node,false,bones.map(b=>b.name.startsWith('eyelid_')));
    });
  }else{
    head.updateWorldMatrix(true,true);
    head.traverse(node=>{
      if(!(node instanceof THREE.Mesh))return;
      matrix.multiplyMatrices(inverse,node.matrixWorld);
      sample(node,node.parent?.name==='eyes');
    });
  }
  const radius=max(.91*cap.x,wide*(bone?1.38:1.91),min(.97*temple,wide*(broad?2.32:2.21)));
  if(!eye)eye=band.y*.59;
  const top=band.y-.086*cap.y;
  const brow=lash?clamp((right+left)*.5,-.022*height,.022*height):0;
  const lift=max(.012*height,top-eye);
  const fringe=lash?clamp((top-lash-.016*height)/.72,.018*height,lift):lift;
  if(!long){
    const depth=bone?1.018*cap.z:.506*(front-back);
    const center=lash?brow:.81*band.x;
    const fall=bone?min(fringe,.747*cap.y):lift;
    return {height,center,brow:center,radius:bone?.948*cap.x:.838*radius,
      lift:fall,fringe:fall,depth,back:bone?band.z-.024*cap.z-depth:back};
  }
  front=max(front*(broad?1.069:1.024),band.z+.72*cap.z);
  back=min(back,band.z-.91*cap.z);
  return {height,radius,lift,fringe,brow,center:0,depth:(front-back)*.5,back};
}

// The new skin follows the head at the roots and the torso at the loose
// ends. It never writes to a traveller's skeleton or vertex data.
class Hair {
  readonly group=new THREE.Group();
  private readonly root=new THREE.Bone();
  private readonly tips=new THREE.Bone();
  private readonly fringe=new THREE.Bone();
  private readonly skeleton=new THREE.Skeleton([this.root,this.tips,this.fringe],
    [new THREE.Matrix4(),new THREE.Matrix4(),new THREE.Matrix4()]);
  private readonly actorSpace=new THREE.Matrix4();
  private readonly chest=new THREE.Matrix4();
  private readonly local=new THREE.Matrix4();
  private readonly inverse=new THREE.Matrix4();
  private readonly scale=vec();
  private readonly origin=vec();
  private readonly offset=vec();
  private readonly prior=vec();
  private readonly axis=vec();
  private readonly heads:THREE.Object3D[]=[];
  private actor?:THREE.Object3D;
  private fit?:Fit;
  private fitScale=0;
  private sway=0;
  private drift=0;
  private clock=0;
  private first=true;

  constructor(readonly long:boolean,private readonly grain:THREE.DataTexture) {
    this.group.name=long?'栗棠 · 珍珠盘辫':'栗棕 · 侧分短发';
    this.root.matrixAutoUpdate=this.tips.matrixAutoUpdate=this.fringe.matrixAutoUpdate=false;
    this.group.add(this.root,this.tips,this.fringe);
  }

  add(shape:THREE.BufferGeometry,jewels=false) {
    const a=shape.attributes.position,indices=new Uint8Array(a.count*4),weights=new Float32Array(a.count*4);
    const liningStart=shape.userData.liningStart??a.count;
    for(let i=0;i<a.count;i++){
      // Keep the two wisps in front of the ears on the head joint.
      const w=this.long&&!jewels?smoothstep(-a.getY(i),1.01,2.26)*(1-smoothstep(a.getZ(i),0,.24)):
        Number(i>=liningStart);
      const brow=this.long&&!jewels?(1-w)*smoothstep(a.getZ(i),.089,.58):0;
      indices[4*i+1]=1;
      indices[4*i+2]=2;
      weights[4*i]=1-w-brow;
      weights[4*i+1]=w;
      weights[4*i+2]=brow;
    }
    shape.setAttribute('skinIndex',new THREE.BufferAttribute(indices,4));
    shape.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
    const paint=new THREE.MeshPhongMaterial({vertexColors:true,side:THREE.DoubleSide,map:jewels?null:this.grain,
      specular:jewels?0xffebc6:this.long?0x956c56:0x98633e,
      shininess:jewels?43:this.long?36:44,emissive:jewels?0x241619:this.long?0x100505:0x120701});
    const mesh=new THREE.SkinnedMesh(shape,paint);
    mesh.name=jewels?'蔷薇步摇':this.group.name;
    mesh.bind(this.skeleton,new THREE.Matrix4());
    mesh.frustumCulled=false;
    mesh.receiveShadow=true;
    this.group.add(mesh);
  }

  private select(actor:THREE.Object3D) {
    if(this.actor!==actor||!this.heads.length){
      this.heads.length=0;
      this.fit=undefined;
      this.first=true;
      this.actor=actor;
      actor.traverse(node=>{if(node.name==='head')this.heads.push(node);});
    }
    for(const head of this.heads){
      let node:THREE.Object3D|null=head;
      while(node&&node.visible&&node!==actor)node=node.parent;
      if(node===actor)return head;
    }
  }

  update(dt:number,reduced:boolean,actor?:THREE.Object3D,crown?:THREE.Object3D) {
    const head=actor?.visible&&crown?.visible?this.select(actor):undefined;
    this.group.visible=!!head;
    if(!actor||!head||!crown){this.first=true;return;}
    head.updateWorldMatrix(true,false);
    crown.updateWorldMatrix(true,false);
    this.group.updateWorldMatrix(true,false);
    const s=this.scale.setFromMatrixScale(actor.matrixWorld).y;
    const headScaleRel=head.getWorldScale(this.axis).y/Math.max(1e-4,s);
    if(!this.fit || Math.abs(headScaleRel-this.fitScale)>0.01*Math.max(0.1,this.fitScale)){
      this.fit=measure(actor,head,crown,this.long);
      this.fitScale=headScaleRel;
    }
    const {radius,lift,depth,back,center,brow,fringe}=this.fit;
    this.inverse.copy(this.group.matrixWorld).invert();
    this.actorSpace.multiplyMatrices(this.inverse,actor.matrixWorld);
    this.origin.setFromMatrixPosition(head.matrixWorld).applyMatrix4(this.local.copy(actor.matrixWorld).invert());
    this.offset.setFromMatrixPosition(crown.matrixWorld).applyMatrix4(this.local.copy(head.matrixWorld).invert());
    head.getWorldScale(this.scale).divideScalar(s);
    const band=crown.getWorldScale(this.axis).y/s;
    const seat=this.offset.y-.086*band/this.scale.y;
    this.local.makeScale(radius/this.scale.x,lift/this.scale.y,depth/this.scale.z)
      .setPosition(center/this.scale.x,seat,(back+depth)/this.scale.z);
    this.root.matrix.multiplyMatrices(this.inverse,head.matrixWorld).multiply(this.local);
    this.root.matrixWorldNeedsUpdate=true;
    if(this.long){
      this.local.makeScale(radius/this.scale.x,fringe/this.scale.y,depth/this.scale.z)
        .setPosition(brow/this.scale.x,seat,(back+depth)/this.scale.z);
      this.fringe.matrix.multiplyMatrices(this.inverse,head.matrixWorld).multiply(this.local);
      this.fringe.matrixWorldNeedsUpdate=true;
      const pos=this.offset.setFromMatrixPosition(actor.matrixWorld);
      const delta=this.scale.subVectors(pos,this.prior);
      if(reduced||this.first||delta.lengthSq()>4){
        this.sway=this.drift=this.clock=0;
      }else if(dt>0){
        const sideways=delta.dot(this.axis.setFromMatrixColumn(actor.matrixWorld,0).normalize())/dt;
        this.clock+=dt*2.5;
        this.sway=THREE.MathUtils.damp(this.sway,clamp(-.039*sideways,-.18,.18),7,dt);
        this.drift=THREE.MathUtils.damp(this.drift,min(.027,.005*delta.length()/dt),6,dt);
      }
      this.prior.copy(pos);
      this.first=false;
      const sway=this.sway+.044*sin(this.clock);
      // Anchor long trailing locks to the scaled adult crown height & head width
      // so the back hair flows naturally over adult shoulders without ballooning.
      const upper=head.parent?.name==='chest'?head.parent:actor;
      this.chest.extractRotation(this.local.copy(actor.matrixWorld).invert().multiply(upper.matrixWorld))
        .setPosition(this.origin);
      const seatActorY=seat*this.scale.y;
      const tipSpan=max(lift*1.62,radius*1.12);
      this.offset.set(radius*.55*sway,seatActorY,-depth*(.42+this.drift*4.5));
      this.local.makeRotationY(sway).scale(this.scale.set(radius*1.04,tipSpan,depth*1.14)).setPosition(this.offset);
      this.tips.matrix.multiplyMatrices(this.actorSpace,this.chest).multiply(this.local);
    }else{
      this.tips.matrix.multiplyMatrices(this.inverse,crown.matrixWorld);
    }
    this.tips.matrixWorldNeedsUpdate=true;
    this.group.updateMatrixWorld(true);
  }

  dispose() {
    for(const node of this.group.children){
      if(node instanceof THREE.SkinnedMesh){node.geometry.dispose();node.material.dispose();}
    }
    this.skeleton.dispose();
    this.group.clear();
    this.actor=this.fit=undefined;
    this.heads.length=0;
  }
}

export class PinkCoiffure {
  readonly group=new THREE.Group();
  private readonly grain=fibres();
  private readonly princess=new Hair(true,this.grain);
  private readonly prince=new Hair(false,this.grain);
  private hall?:THREE.Object3D;
  private crown?:THREE.Object3D;
  private circlet?:THREE.Object3D;
  private closed=false;

  constructor(compact:boolean,mode?:typeof staged){
    this.group.name='花朝 · 宫廷发饰';
    this.group.add(this.princess.group,this.prince.group);
    if(mode!==staged){
      const steps=this.build(compact);
      while(!steps.next().done){ /* Synchronous pre-warm. */ }
    }
  }

  static *assemble(compact:boolean):Generator<void,PinkCoiffure> {
    const styles=new PinkCoiffure(compact,staged);
    yield* styles.build(compact);
    return styles;
  }

  private *build(compact:boolean) {
    let ready=false;
    try {
      this.prince.add(yield* comb(compact,false));
      yield;
      this.princess.add(yield* comb(compact,true));
      yield;
      this.princess.add(yield* ornaments(compact),true);
      ready=true;
    }finally{
      if(!ready)this.dispose();
    }
  }

  update(dt:number,reduced:boolean,hero:THREE.Group,prince:THREE.Group,worn:boolean) {
    if(this.closed)return;
    if(prince.parent&&this.hall!==prince.parent){
      this.hall=prince.parent;
      this.crown=this.hall.getObjectByName('pink-shell-crown');
      this.circlet=this.hall.getObjectByName('pink-prince-circlet');
    }
    const step=Number.isFinite(dt)?clamp(dt,0,.12):0;
    const actor=worn&&hero.visible?hero.children.find(n=>n.name==='adventurer_asset'&&n.visible):undefined;
    this.princess.update(step,reduced,actor,this.crown);
    this.prince.update(step,reduced,prince,this.circlet);
  }

  dispose(){
    if(this.closed)return;
    this.closed=true;
    this.prince.dispose();
    this.princess.dispose();
    this.grain.dispose();
    this.hall=this.crown=this.circlet=undefined;
    this.group.clear();
    this.group.removeFromParent();
  }
}

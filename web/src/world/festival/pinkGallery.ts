import * as THREE from 'three';
import { Surface, type P } from './pinkStalls';

// Build one wing in room metres, then mirror the finished meshes. Keeping
// the stair nosings, the brocade and the marble in a single surface avoids
// hovering decals and coplanar layers at the change of floor.
type Work = { relief: Surface; glass: Surface; compact: boolean };
const tau=Math.PI*2;
const sides=[-1,1];
const marble=0xf9d9dc, cream=0xffedde, ash=0xc795b3, lilac=0x997aa4;
const wine=0x762047, lacquer=0x451e43, rose=0xb02b57, petal=0xe4527b;
const copper=0xb3635d, gild=0xf0a56f, honey=0xffcf87, glint=0xffefc2;
const sapphire=0x493d82, dusk=0x632852;
const landing=4.5, carpet=1.936;
const gaps=[13,13.625,13.681,13.768,14.011,16-carpet,16+carpet,17.989,18.232,18.319,18.375,19];
const tread=[cream,gild,wine,rose,honey,petal,honey,rose,wine,gild,cream];
const face=[ash,copper,lacquer,wine,gild,rose,gild,wine,lacquer,copper,ash];
const lip=[marble,honey,copper,honey,glint,0xf77e96,glint,honey,copper,honey,marble];

// Four triangular corner pieces share their exact boundary with the inlay.
function lozenge(m:Surface, a:P,b:P,c:P,d:P,base:number,stone:number,flash:number) {
  const mid=(p:P,q:P):P=>[(p[0]+q[0])*.5,(p[1]+q[1])*.5,(p[2]+q[2])*.5];
  const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),da=mid(d,a);
  m.face(base,a,ab,da); m.face(base,b,bc,ab);
  m.face(base,c,cd,bc); m.face(base,d,da,cd);
  m.face(stone,ab,bc,cd); m.face(flash,ab,cd,da);
}

function stair(m:Surface) {
  for(let step=0;step<30;step++){
    const front=-7-step/3,back=-7-(step+1)/3,low=.15*step,high=.15*(step+1);
    const bevel=front-.019;
    for(let i=0;i<tread.length;i++){
      const a=gaps[i],b=gaps[i+1];
      m.face(face[i],[a,low,front],[b,low,front],[b,high-.019,front],[a,high-.019,front]);
      m.face(lip[i],[a,high-.019,front],[b,high-.019,front],[b,high,bevel],[a,high,bevel]);
      const p:P=[a,high,bevel],q:P=[b,high,bevel],r:P=[b,high,back],s:P=[a,high,back];
      if(i===3||i===7)lozenge(m,p,q,r,s,wine,step%2?honey:petal,step%2?gild:0xff91a5);
      else m.face(tread[i],p,q,r,s);
    }
    for(const sign of sides){
      // A gold nosing returns around the stone. The stringer is solid all
      // the way down to the stage floor, including the very first riser.
      const x=16+sign*3;
      const a:P=[x,low,front],b:P=[x,high-.019,front],c:P=[x,high,bevel],d:P=[x,high,back];
      m.face(marble,a,b,c); m.face(cream,a,c,d);
      if(!step)m.face(gild,a,d,[x,0,back]);
      else{
        const p:P=[x,low*.72,front],q:P=[x,high*.72,back];
        const X=x-sign*Math.min(.126,(step-1)*.063),Y=x-sign*Math.min(.126,step*.063);
        const r:P=[X,low*.72-.052,front],s:P=[Y,high*.72-.052,back];
        m.face(ash,p,a,d,q); m.face(honey,r,p,q,s);
        m.face(0xa1719b,[X,0,front],r,s,[Y,0,back]);
        if(step===29)m.face(lilac,[Y,0,back],s,q,[x,0,back]);
      }
    }
  }
}

// A compass rose sewn directly into the runner. The petals, pearl edge
// and corner pieces share vertices in space with the surrounding field.
function star(m:Surface) {
  const n=48;
  const radial=(i:number)=>{
    const angle=tau*i/n,u=Math.cos(angle),v=Math.sin(angle);
    const at=(r:number):P=>[16+u*r,landing,-23.5-v*r];
    const r=.78+.658*(.5+.5*Math.cos(angle*8))**.65;
    return [at(.263),at(r*.73),at(r),at(r+.056),at(1.546),at(1.627),at(1.699),
      at(carpet/Math.max(Math.abs(u),Math.abs(v)))];
  };
  let prev=radial(0);
  for(let i=1;i<=n;i++){
    const cur=radial(i);
    m.face(i%2?honey:glint,[16,landing,-23.5],prev[0],cur[0]);
    const tints=[(i-1)%6<3?rose:wine,(i-1)%6<3?marble:0xffab9e,gild,
      dusk,i%3?copper:glint,honey,petal];
    for(let j=0;j<tints.length;j++)m.face(tints[j],prev[j],prev[j+1],cur[j+1],cur[j]);
    prev=cur;
  }
}

function terrace(m:Surface) {
  const tile=(a:number,b:number,z:number,w:number,c:number)=>
    m.face(c,[a,landing,z],[b,landing,z],[b,landing,w],[a,landing,w]);
  // Continue both woven selvedges across the landing without a height
  // offset. A porcelain border remains clear for the two viewing points.
  for(let i=0;i<tread.length;i++){
    const a=gaps[i],b=gaps[i+1];
    if(i===5){
      tile(a,b,-17,-23.5+carpet,petal);
      tile(a,b,-23.5-carpet,-30,petal);
      star(m);
    }else if(i===3||i===7){
      for(let j=0;j<26;j++){
        const z=-17-j*.5;
        lozenge(m,[a,landing,z],[b,landing,z],[b,landing,z-.5],[a,landing,z-.5],wine,
          j%2?honey:petal,j%2?gild:0xff91a5);
      }
    }else if(i!==0&&i!==10)tile(a,b,-17,-30,tread[i]);
  }
  for(const [a,b] of [[12,13.625],[18.375,21]]){
    for(let i=0;i<2;i++)for(let j=0;j<10;j++){
      const x=a+(b-a)*i*.5,z=-17-1.3*j;
      tile(x,x+(b-a)*.5,z,z-1.3,(i+j)%2?marble:0xffe8de);
    }
  }
  // Recessed stone panels under the platform. Its outer and rear edges
  // close into the existing ballroom walls at x=21 and z=-30.
  m.face(ash,[12.18,0,-17.18],[12.18,0,-30],[12.18,4.5,-30],[12.18,4.5,-17.18]);
  for(const [a,b] of [[12.18,13],[19,21]]){
    m.face(ash,[a,0,-17.18],[b,0,-17.18],[b,4.5,-17.18],[a,4.5,-17.18]);
  }
  // Return the exposed stringer for the last 18 cm to the recessed face.
  for(const x of [13,19]){
    m.face(lilac,[x,0,-17],[x,4.5,-17],[x,4.5,-17.18],[x,0,-17.18]);
  }
  const edge=(y:number,d:number):P[]=>[
    [12.18-d,y,-30],[12.18-d,y,-17.18+d],[13,y,-17.18+d],[19,y,-17.18+d],[21,y,-17.18+d],
  ];
  const profile=[
    [0,.18,lilac],[.249,.18,lilac],[.295,.17,gild],[.407,.123,marble],[.442,0,ash],
    [3.833,0,ash],[3.886,.089,copper],[3.998,.089,gild],[4.166,.118,wine],
    [4.212,.146,honey],[4.408,.156,marble],[4.5,.18,gild],
  ];
  let prev=edge(0,.18);
  for(let i=1;i<profile.length;i++){
    const [y,depth,ink]=profile[i],cur=edge(y,depth);
    if(i!==5)for(const j of [0,1,3])m.face(ink,prev[j],prev[j+1],cur[j+1],cur[j]);
    prev=cur;
  }
}

type Panel=(a:number,y:number,d:number)=>P;

function rosette(w:Work,p:Panel,h:number,r:number,small=false) {
  const {glass,relief:m}=w,n=small?(w.compact?16:24):(w.compact?24:32);
  const at=(i:number,l:number,d=.062)=>p(Math.cos(tau*i/n)*l*r,h+Math.sin(tau*i/n)*l*r,d);
  for(let i=0;i<n;i++){
    const l=i%(n/8),q=n/8;
    const radius=(j:number)=>.431+.413*Math.sin(Math.PI*j/q);
    const a=radius(l),b=radius(l+1);
    const tint=[0x9885d4,0xfa92bf,0x87bffa,0xd4a3e7][Math.floor(i/q)%4];
    glass.face(l===0?glint:honey,p(0,h,.062),at(i,.186),at(i+1,.186));
    glass.face(l===0?0x8a69ad:tint,at(i,.186),at(i,a),at(i+1,b),at(i+1,.186));
    m.face(honey,at(i,a),at(i,a+.061),at(i+1,b+.061),at(i+1,b));
    glass.face(sapphire,at(i,a+.061),at(i,.926),at(i+1,.926),at(i+1,b+.061));
    m.face(i%2?honey:gild,at(i,.926),at(i,1,.084),at(i+1,1,.084),at(i+1,.926));
    m.face(copper,at(i,1,.084),at(i,1,0),at(i+1,1,0),at(i+1,1,.084));
  }
}

function wall(w:Work) {
  const {relief:m,glass}=w;
  // Recessed stringers with progressively larger star windows. Even the
  // raised ribs at the front stay within the 6 m footprint of the stair.
  for(const s of sides){
    const x=16+s*2.874;
    for(const run of [2.36,5.12,8.29]){
      const p:Panel=(u,y,d)=>[x+s*d,y,-7-run-u];
      const rise=.324*run-.052;
      rosette(w,p,rise*.467,rise*.37,true);
      for(const k of sides){
        const t=run+1.222*k,height=.324*t-.052;
        const at=(u:number,y:number,d:number):P=>[x+s*d,y,-7-t-u];
        m.face(gild,at(-.053,.01,.013),at(.053,.01,.013),at(.053,height,.013),at(-.053,height,.013));
        m.face(cream,at(0,.083,.037),at(-.082,.15,.015),at(0,height-.025,.037),at(.082,.15,.015));
      }
    }
  }
  const width=12.82/4;
  for(let j=0;j<4;j++){
    const centre=-17.18-width*(j+.5);
    const p:Panel=(a,y,d)=>[12.18-d,y,centre-a];
    // Fanlight reliefs, with chased gold ribs and cut enamel below.
    const arc=(t:number,r:number,d:number)=>p(r*Math.cos(t*Math.PI),2.249+r*Math.sin(t*Math.PI),d);
    for(let i=0;i<16;i++){
      const a=i/16,b=(i+1)/16;
      m.face(lacquer,p(0,2.249,.017),arc(a,1.257,.017),arc(b,1.257,.017));
      m.face(i%2?gild:honey,arc(a,1.257,.017),arc(a,1.323,.113),arc(b,1.323,.113),arc(b,1.257,.017));
      m.face(marble,arc(a,1.323,.113),arc(a,1.43,.041),arc(b,1.43,.041),arc(b,1.323,.113));
    }
    m.face(lacquer,p(-1.257,.559,.017),p(1.257,.559,.017),p(1.257,2.249,.017),p(-1.257,2.249,.017));
    for(const s of sides){
      m.face(gild,p(s*1.257,.559,.017),p(s*1.323,.559,.113),p(s*1.323,2.249,.113),p(s*1.257,2.249,.017));
      m.face(marble,p(s*1.323,.559,.113),p(s*1.43,.559,.041),p(s*1.43,2.249,.041),p(s*1.323,2.249,.113));
    }
    for(let i=-2;i<=2;i++){
      const x=i*.455,h=.565+.112*i*i;
      lozenge(glass,p(x-.224,.679,.032),p(x+.224,.679,.032),p(x+.224,.679+h,.032),p(x-.224,.679+h,.032),
        0x4c3564,j%2?0xea7f99:0x8293dc,0xb978b3);
    }
    rosette(w,p,2.31,1.13);
  }
  for(let j=0;j<5;j++){
    const z=-17.345-j*3.1225;
    m.turn(marble,12.167,.383,z,[
      [.147,0,gild],[.15,.19],[.085,.28,honey],[.09,.37],[.084,3.016],[.112,3.121,gild],[.143,3.216],[.148,3.52,copper],
    ],w.compact?6:8);
  }
  for(const [x,width] of [[12.59,.696],[20,1.765]]){
    const p:Panel=(a,y,d)=>[x+a,y,-17.18+d];
    const span=width*.5;
    m.face(wine,p(-span,.563,.014),p(span,.563,.014),p(span,3.715,.014),p(-span,3.715,.014));
    for(const t of sides){
      const u=t*span;
      m.face(gild,p(u,.563,.018),p(u-t*.052,.563,.042),p(u-t*.052,3.715,.042),p(u,3.715,.018));
    }
    rosette(w,p,2.563,width*.398);
    m.face(honey,p(0,.685,.042),p(-span*.624,1.466,.042),p(0,1.783,.042),p(span*.624,1.466,.042));
    m.face(rose,p(0,.867,.049),p(-span*.48,1.487,.049),p(0,1.647,.049),p(span*.48,1.487,.049));
  }
}

// Clusters of rose quartz are cut into facets with different tints on the
// crown and pavilion. The sockets sit in the turned brass post caps.
function quartz(glass:Surface,x:number,y:number,z:number,r:number,h:number) {
  const cut=(k:number,v:number,radius:number):P=>[
    x+radius*r*Math.cos(k*tau/6),y+h*v,z+radius*r*Math.sin(k*tau/6),
  ];
  for(let i=0;i<6;i++){
    const a=cut(i,.418,1),b=cut(i+1,.418,1);
    const c=cut(i+.5,.781,.739),d=cut(i+1.5,.781,.739);
    glass.face(i%2?0xb92368:0xe54178,[x,y,z],a,b);
    glass.face(i%2?0xff95ac:0xe95f92,a,c,b);
    glass.face(i%3?0xfda5c2:0xffedd9,c,d,b);
    glass.face(i%2?0xffead8:0xffbfd1,c,[x,y+h,z],d);
  }
}

function post(w:Work,base:P,candle:boolean){
  const {relief:m,glass}=w,[x,y,z]=base,n=w.compact?6:8;
  m.turn(copper,x,y,z,[
    [.14,0],[.141,.081,gild],[.09,.137,honey],[.101,.196,rose],[.06,.255,honey],
    [.047,.866],[.081,.947,gild],[.075,1.037,rose],[.121,1.095,gild],[.116,1.148,honey],[0,1.148],
  ],n);
  if(!candle){
    quartz(glass,x,y+1.134,z,.096,.216);
    return;
  }
  quartz(glass,x,y+1.129,z,.134,.274);
  m.turn(gild,x,y+1.33,z,[
    [.072,0,copper],[.144,.059],[.151,.089,honey],[.083,.112],[0,.112],
  ],n);
  for(let i=0;i<6;i++){
    const at=(j:number,r:number,h:number):P=>[
      x+r*Math.cos(tau*j/6),y+h,z+r*Math.sin(tau*j/6),
    ];
    m.face(i%2?copper:gild,at(i,.113,1.386),at(i-.493,.149,1.434),at(i,.117,1.548),at(i+.493,.149,1.434));
  }
  m.turn(glint,x,y+1.438,z,[[.066,0],[.062,.167,cream],[.056,.183],[0,.179]],n);
  glass.turn(0xffc258,x,y+1.613,z,[[0,0],[.044,.038,glint],[.047,.08],[.022,.127],[0,.197,0xff8431]],n);
}

function rail(w:Work,a:P,b:P) {
  const {relief:m,glass}=w;
  const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz);
  // Keep the horizontal gallery rail below the sight line from a short
  // traveller to the dancers. The inclined grip stays at its full height.
  const scale=a[1]===landing&&b[1]===landing ? .86 : 1;
  const at:Panel=(u,h,d)=>[a[0]+dx*u+d*dz/length,
    a[1]+(b[1]-a[1])*u+.242+(h-.242)*scale,a[2]+dz*u-d*dx/length];
  const rod=(h:number,r:number,c:number,n:number)=>m.cord(c,[at(0,h,0),at(1,h,0)],r,n);
  rod(1.06,.071,wine,w.compact?6:8);
  rod(.987,.037,honey,6);
  rod(.242,.037,gild,6);
  if(length>1){
    for(const s of sides){
      const curl=[[.458,.255],[.381,.326],[.298,.554],[.236,.781],[.164,.906],[.098,.879],
        [.069,.769],[.093,.653],[.149,.635],[.174,.692]];
      const points:P[]=[];
      for(const [t,h] of curl)points.push(at(.5+s*t,h,0));
      m.cord(gild,points,.026,w.compact?4:5);
      glass.bead(0xffbe81,...points[points.length-1],.044,.064);
    }
  }
  const span=Math.min(.201,.285/length);
  // An open diamond, with a creased gilt edge on both sides of the rail.
  for(const s of sides){
    const start=at(.5,.229,0),middle=at(.5+s*span,.604,0),end=at(.5,.98,0);
    for(const d of sides){
      const inner=at(.5+s*span*.837,.604,d*.024);
      m.face(d>0?honey:copper,start,middle,inner,at(.5,.317,d*.024));
      m.face(d>0?copper:honey,middle,end,at(.5,.895,d*.024),inner);
    }
  }
  m.cord(gild,[at(.5,.951,0),at(.5,.754,0)],.013,4);
  quartz(glass,...at(.5,.469,0),.086,.292);
}

// The hanging stems stay on the carved outside face. Nothing projects
// into the walking strip above them or through the nearest column.
function festoon(w:Work,z:number,length:number,index:number) {
  const {relief:m,glass}=w;
  const stem=(u:number):P=>[12.032,4.266-.616*Math.sin(Math.PI*u),z-length*u];
  m.cord(0x397e75,Array.from({length:11},(_,j)=>stem(j/10)),.014,4);
  const count=w.compact?7:11;
  for(let i=1;i<count;i++){
    const [,y,d]=stem(i/count),s=(i+index)%2?1:-1;
    const tip:P=[12.017,y-.134-.115*(i%3===0?1:0),d+s*.172];
    const root:P=[12.032,y,d],mid:P=[12.007,y-.061,d+s*.09];
    m.face(0x328b83,root,[12.032,y-.103,d+s*.042],mid);
    m.face(0x3e8876,tip,mid,[12.032,y-.103,d+s*.042]);
    m.face(0x85d7a8,root,mid,[12.042,y-.034,d+s*.123]);
    m.face(0x70bf95,tip,[12.042,y-.034,d+s*.123],mid);
    if(i%3===1)glass.bead(i%2?0xffb880:0xfa699b,12.049,y-.079,d,.039,.068);
  }
}

function balustrade(w:Work){
  for(const x of [13.17,18.83]){
    let prev:P|undefined;
    for(const i of [0,6,12,18,24,29]){
      const p:P=[x,.15*(i+1),-7-(i+.5)/3];
      post(w,p,i===0||i===29);
      if(prev)rail(w,prev,p);
      prev=p;
    }
  }
  const corner:P=[12.17,landing,-17.17];
  const span=12.25/6;
  let prev=corner;
  post(w,corner,true);
  for(let i=1;i<=6;i++){
    const p:P=[12.17,landing,-17.17-span*i];
    post(w,p,i===6);
    rail(w,prev,p);
    festoon(w,prev[2],span,i);
    prev=p;
  }
  const left:P=[12.85,landing,-17.17],right:P=[19.15,landing,-17.17],end:P=[20.42,landing,-17.17];
  post(w,left,false);
  post(w,right,false);
  post(w,end,false);
  rail(w,corner,left);
  rail(w,right,end);
}

/** No lights or frame callbacks. Both wings share one pair of buffers,
 * one pair of materials, and have independent frustum bounds. */
export function createPinkGallery(compact:boolean):THREE.Group{
  const group=new THREE.Group();
  group.name='pink-starlight-gallery';
  const work:Work={
    relief:new Surface(compact?18_432:20_480),
    glass:new Surface(compact?6_656:7_680),
    compact,
  };
  stair(work.relief);
  terrace(work.relief);
  wall(work);
  balustrade(work);
  const carved=work.relief.finish(),jewels=work.glass.finish();
  const porcelain=new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.458,metalness:.139,emissive:0x200e19,
  });
  porcelain.color.setRGB(1.57,1.5,1.5);
  porcelain.name='玫瑰金 · 缎毯与贝母';
  const enamel=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false});
  enamel.name='星砂珐琅 · 烛火与粉晶';
  // Position both gallery wings flush against the expanded 58.8m x 90m North Choir walls
  // (outer edge x=±29.40, inner balustrade x=±18.88, rear wall z=-45, stairs z=-22..-32).
  const galleryShiftX=4.86,galleryScaleX=(29.4-galleryShiftX)/21,galleryShiftZ=-15;
  for(const side of sides){
    const wing=new THREE.Mesh(carved,porcelain),light=new THREE.Mesh(jewels,enamel);
    wing.name=side<0?'星穹舞厅 · 西廊':'星穹舞厅 · 东廊';
    light.name=wing.name+' · 流光';
    wing.position.set(side*galleryShiftX,0,galleryShiftZ);
    wing.scale.set(side*galleryScaleX,1,1);
    wing.receiveShadow=true;
    wing.add(light);
    group.add(wing);
  }
  return group;
}

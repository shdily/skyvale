import { cream, glass, hide, ink, pair, silk, type FieldRig, type Point } from './roamingRig';

export type Coat = { top:string; bib:string; shade:string; nose:string; iris:string };

/** Horizontally lofted barrel with a narrow belly and a high shoulder. Limb
 * pivots stay on the root so that a breath does not slide the planted feet. */
export function barrel(m:FieldRig,coat:Coat,y:number,r:number,w:number,long:number,pace:number) {
  const chest=m.part('chest',0,[0,y,0],(b,t,a)=>{
    b.scale.y=1+.025*Math.sin(pace*t);
    b.rotation.x=-.026*a+.013*Math.cos(t*pace*.5);
    b.rotation.z=.017*Math.sin(t*pace*.7);
  });
  m.loft(chest,coat.bib,[
    [0,y-r,.03,0],[0,y-.72*r,.035,w*.7,long*.73],
    [0,y-.31*r,.018,w*.94,long*.94,coat.top],
    [0,y+.25*r,-.015,w,long,coat.top],
    [0,y+.72*r,-.025,w*.76,long*.77,coat.top],
    [0,y+r,-.03,0,0,coat.top],
  ]);
  return chest;
}

export function glance(m:FieldRig,chest:number,pivot:Point,nod=.24,frequency=2) {
  return m.part('head',chest,pivot,(b,t,a)=>{
    const look=Math.sin(t*frequency*.61)*Math.sin(t*.74);
    b.rotation.set(.045*Math.sin(t*frequency)-.115*a,nod*look*(1-.8*a),
      .054*Math.sin(t*frequency*.72)+a*.042,'YXZ');
  });
}

export function foot(m:FieldRig,j:number,x:number,z:number,r:number,long:number,
  shade:string,sole:string,hoof=false) {
  const h=r*(hoof?1.24:.8);
  m.loft(j,sole,[[x,0,z,0],[x,0,z,.79*r,.72*long],
    [x,h*.31,z+.01,r,long],[x,h*.94,z-.14*long,.83*r,long*.77,shade],
    [x,h*1.45,z-.2*long,0]],hide,m.compact?7:11);
  if(hoof) {
    for(const side of pair)m.oval(j,sole,[x+r*.37*side,h*.3,z+long*.65],
      [r*.45,h*.28,long*.46],[0,.09*side,0]);
  } else {
    for(let i=-1;i<=1;i++) m.oval(j,shade,[x+i*r*.54,h*.43,z+long*(i?.62:.77)],
      [.37*r,h*.41,.42*long]);
  }
}

/** Forelegs bend towards the barrel. Hind knees point forwards and the
 * rear hocks turn back before the metatarsals meet the foot. */
export function stride(m:FieldRig,c:Coat,hip:number,stance:number,dx:number,r:number,
  gait:number,kind:'hoof'|'paw'|'snow'|'bear'='paw') {
  const ungulate=kind==='hoof', bear=kind==='bear';
  for(const side of pair)for(const end of pair) {
    const rear=end<0, x=side*dx, z=end*stance;
    const offset=(rear!== (side<0)?Math.PI:0)+(rear?.34:0);
    const phase=(t:number,a:number)=>Math.max(0,Math.sin(t*gait+offset))*(1-a);
    const thigh=m.joint(0,[x,hip,z],(b,t,a)=>{
      b.rotation.x=(bear?.105:.17)*Math.cos(t*gait+offset)*(1-a);
      b.position.y=hip+phase(t,a)*hip*.061;
    });
    const kneeZ=z+(rear?.147:-.078)*hip, ankleZ=z-(rear?.106:.025)*hip;
    const knee=hip*.53;
    const shin=m.joint(thigh,[x,knee,kneeZ],(b,t,a)=>{
      b.rotation.x=(rear?-.19:.25)*phase(t,a);
    });
    m.tube(thigh,c.top,[[x,hip*1.25,z,0],[x,hip*1.07,z,r*(rear?1.43:1.17)],
      [x,hip*.81,z,r*(rear?1.29:1.06)],[x,knee,kneeZ,r*.78],
      [x,hip*.37,kneeZ,0]],hide,m.compact?7:12);
    const wrist=r*(ungulate?.52:.96);
    m.tube(shin,c.top,[[x,knee+r*.83,kneeZ,0],[x,knee,kneeZ,.8*r],
      [x,hip*.32,ankleZ,wrist*.87,wrist*.87,c.shade],
      [x,r*.72,z,wrist,wrist,ungulate?c.shade:c.bib],[x,r*.35,z,0]]);
    const width=r*(ungulate?.71:kind==='snow'?1.52:1.19);
    foot(m,shin,x,z+width*.25,width,width*(bear?1.48:1.29),ungulate?c.shade:c.bib,c.nose,ungulate);
  }
}

/** Tapered cheeks, a separate snout and folded mouth sit in front of the
 * rotating skull. Length controls the profile of the nose bridge. */
export function muzzle(m:FieldRig,j:number,c:Coat,y:number,z:number,w:number,long:number) {
  m.tube(j,c.bib,[[0,y+.04,z-.11,0],[0,y+.014,z-.044,w*.83,w],
    [0,y,z+.38*long,w*.64,w*.87],[0,y+.013,z+long*.93,w*.47,w*.52],
    [0,y+.028,z+long*1.06,0]],hide,m.compact?9:14);
  m.oval(j,c.nose,[0,y+.057,z+long],[.47*w,.26*w,.34*w],undefined,glass);
  m.oval(j,cream,[-.16*w,y+.057+.135*w,z+long+.26*w],[.085*w,.041*w,.072*w]);
  m.smile(j,y-.13*w,z+long*.984,.32*w);
}

export function ears(m:FieldRig,j:number,c:Coat,x:number,y:number,z:number,
  rise:number,splay:number,inside:string,tuft=false) {
  for(const s of pair) {
    const pivot:Point=[s*x,y,z];
    const ear=m.part('ear',j,pivot,(b,t,a)=>{
      const flick=Math.max(0,Math.sin(2.42*t+s*1.8))**13;
      b.rotation.set(.14*flick,.17*s*flick,s*(a*.17-.13*flick));
    });
    const mid:Point=[s*(x+splay*.42),y+rise*.42,z];
    const tip:Point=[s*(x+splay),y+rise,z-.029];
    m.leaf(ear,c.top,[s*x,y-.117,z],mid,tip,.104,.062,c.shade);
    m.leaf(ear,inside,[s*x,y-.016,z+.045],[mid[0],mid[1],z+.062],
      [s*(x+splay*.81),y+rise*.83,z+.012],.057,.018,inside,silk);
    if(tuft)for(let i=0;i<3;i++)m.tube(ear,ink,[[tip[0]-s*.03,tip[1]-.089,z,0],
      [tip[0]+s*(i-1)*.014,tip[1]-.008,z-.02,.017],
      [tip[0]+s*(.046+i*.016),tip[1]+.104+.047*(i%2),z-.055-i*.009,0]],silk,5);
  }
}

export function whiskers(m:FieldRig,j:number,y:number,z:number,length:number) {
  for(const s of pair)for(let i=-1;i<=1;i++)m.tube(j,cream,[[s*.086,y,z,0],
    [s*.131,y+i*.019,z+.013,.0065],[s*length,y+i*.072,z-.077,0]],silk,4);
}

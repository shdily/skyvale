import * as THREE from 'three';
import { lowerClouds } from './WindSkyline';
import {
  PLATFORMS, SPANS, GALLERIES, WATCHES, INSTRUMENTS, PLATES, deckHeight, windSealLit,
  type Platform, type SkySpan, type WindStation,
} from '../graph/windReach';
import { MasonryBatch, createPieceMaterial } from './painterly/masonry';
import { CourtBuilder, windStone } from './painterly/windStone';

const brass='#eeba60', light='#fff2d0', stone='#d5d3bd', clay='#967361';
const blue='#254679', jade='#218782', shale='#615d7b', rose='#c84052';
const pi=Math.PI;
type Tower = (typeof WATCHES)[number];
type Disk = (typeof PLATFORMS)[Platform];

function crossing(s:SkySpan,tiles:MasonryBatch) {
  const yaw=Math.atan2(s.ux,s.uz);
  const box=(d:number,side:number,above:number,w:number,h:number,length:number,
    color:string,grade=s.slope,angle=0)=>{
    const co=Math.hypot(1,grade);
    tiles.box(s.a.x+s.ux*d+s.uz*side,deckHeight(s,d)+above-h*co/2,
      s.a.z+s.uz*d-s.ux*side,w,h,length*co,yaw,color,false,-Math.atan(grade),angle);
  };
  const length=s.end-s.start, mid=s.start+length/2;
  const count=Math.ceil(length/1.38), step=length/count;
  const width=s.half*2;
  const onSlope=(d:number,side:number,above:number,w:number,h:number,len:number,color:string)=>{
    const co=Math.hypot(1,s.slope);
    tiles.inlay(s.a.x+s.ux*d+s.uz*side,deckHeight(s,d)+above-h*co/2,
      s.a.z+s.uz*d-s.ux*side,w,h,len*co,yaw,color,-Math.atan(s.slope));
  };
  // Each end returns over a level stone, hiding the corners of the circular sill.
  for(const d of [s.start-.8,s.end+.8])box(d,0,-.012,width,.55,1.62,clay,0);
  // The mortar bed stops 34 mm below the walking plane, so narrow
  // joints catch shade without leaving deep gaps between the pavers.
  box(mid,0,-.034,width-.14,.56,length+.18,clay);
  const span=width-1.06;
  const columns=width>6?5:3;
  const joint=span/columns;
  const chalk=['#f0e3cc','#e0d2bd','#eae0c9','#f2e4ce','#ddd2c4'];
  for(let i=0;i<count;i++){
    const d=s.start+(i+.5)*step;
    for(let j=0;j<columns+(i%2);j++){
      const start=Math.max(0,(j-.5*(i%2))*joint),end=Math.min(span,(j+1-.5*(i%2))*joint);
      box(d,(start+end-span)/2,0,end-start-.019,.22,step-.014,chalk[(i*3+j*2)%chalk.length]);
    }
    if(i%3===1) {
      // A pair of brass feathers points toward the next landing.
      for(let sign of [-1,1]){
        for(let k=0;k<4;k++)onSlope(d+.126-k*.096,sign*(.061+k*.082),.012,.154,.025,.111,k<2?brass:jade);
      }
    }
  }
  for(const sign of [-1,1]){
    const edge=sign*(s.half-.73);
    onSlope(mid,edge,.008,.32,.03,length,blue);
    for(const shift of [-.152,.152])onSlope(mid,edge+shift,.014,.041,.03,length,brass);
    for(let k=0;k<count;k++)onSlope(s.start+(k+.5)*step,edge,.016,.144,.032,.216,brass);
    // Two segmented compression ribs sit below each crossing.
    const rise=Math.min(4,length*.224);
    const underside=(t:number)=>-.81-rise*(1-4*t*(1-t));
    const nRibs=15;
    for(let k=0;k<nRibs;k++){
      const a=underside(k/nRibs),b=underside((k+1)/nRibs);
      const grade=s.slope+(b-a)*nRibs/length;
      const d=s.start+length*(k+.5)/nRibs;
      const side=sign*(s.half-.47);
      box(d,side,(a+b)*.5,.67,.58,length/nRibs+.09,k===7?brass:stone,grade);
      if(k%2===0) box(d,side,-.52,.45,Math.max(.12,-.36-(a+b)*.5),.41,clay,0);
    }
    box(mid,sign*(s.half-.27),.16,.53,.51,length+.24,stone);
    box(mid,sign*(s.half-.16),-.56,.42,.32,length+.32,blue);
    box(mid,sign*(s.half-.16),-.92,.26,.15,length+.32,brass);
    const side=sign*(s.half-.21);
    for(const height of [.56,1.06])box(mid,side,height,.15,.12,length,blue);
    box(mid,side,1.12,.20,.085,length,brass);
    const n=Math.ceil(length/3.3);
    for(let j=0;j<=n;j++){
      const d=s.start+length*j/n;
      box(d,side,1.22,.43,1.48,.43,stone,0);
      box(d,side,1.31,.56,.14,.56,brass,0);
      if(!(j%2)){
        box(d,side,1.88,.28,.58,.28,'#98dfed',0);
        box(d,side,1.99,.44,.11,.44,blue,0);
      }
      box(d,side,-.23,.95,.72,.39,'#a78f78',0,sign*.39);
    }
  }
}

function island(p:Disk,key:Platform,art:CourtBuilder){
  const {x,y,z,r}=p;
  const n=r>10?48:32;
  if(key!=='pass'){
    const root=-r*1.34;
    art.lathe(x,y,z,[[.03,root],[r*.31,root*.72],[r*.42,root*.43],[r*.6,-r*.43],
      [r*.73,-r*.28],[r*.94,-r*.225],[r*.94,-1.6]],shale,4,24,.1,.112);
    for(let i=0;i<12;i++){
      const a=i*pi/6,d=r*.67,h=r*(.38+.32*Math.cos(i*1.8)**2);
      art.lathe(x+d*Math.sin(a),y,z+d*Math.cos(a),
        [[.01,-h-1.1],[r*.17,-.5*h],[r*.205,-1.3]],i%3===1?'#426078':'#79697d',4,7,a,.14);
    }
    art.band(x,y-2.03,z,r*.965,.84,.33,blue,n);
    art.band(x,y-1.77,z,r*.99,.86,.16,brass,n);
  }
  art.lathe(x,y,z,[[r-.55,-1.7],[r,-1.36],[r,-.14],[r-.16,-.12]],stone,0,n);
  art.band(x,y-.55,z,r+.07,.26,.18,brass,n);
  art.lathe(x,y,z,[[r,-.23],[r,0],[.001,0]],key==='center'?'#cfddda':'#e9dabe',1,n);
  for(const ring of [r*.41,r*.47,r-.96,r-.62]){
    art.band(x,y-.01,z,ring,.116,.031,brass,n);
  }
  art.band(x,y-.01,z,r-.66,.23,.025,jade,n);
  art.band(x,y-.01,z,r*.47-.09,r*.06-.09,.026,blue,n);
  const tip=(a:number,d:number):[number,number,number]=>[x+d*Math.sin(a),y+.027,z+d*Math.cos(a)];
  for(let i=0;i<12;i++){
    const a=i*pi/6;
    art.quad(tip(a,.08),tip(a-.24,r*.136),tip(a,r*(i%3===0 ? .39 : .32)),tip(a+.24,r*.136),i%3===0?brass:jade,2);
  }
}

type Knot = [number,number,number];
/** Stitched, double-faced pennant, fixed along the full bronze spar. */
function pennant(t:Tower,art:CourtBuilder,tiles:MasonryBatch,side:number) {
  const {x,y,z,radius:r,height:h}=t;
  const width=1.33+.49*r, length=2.1+h*.139;
  const rail=y+h*.482, root=r*.79;
  const end=x+side*(root+width);
  tiles.box(x+side*(root+width*.5),rail,z,width+.61,.115,.14,0,brass);
  tiles.box(end-side*width*.58,rail-.38,z,Math.hypot(width*.73,.83),.12,.13,
    0,brass,false,0,side*Math.atan2(.83,width*.73));
  art.lathe(end+side*.26,rail,z,[[.035,-.21],[.145,0],[.035,.22]],brass,2,8);
  const make=(u:number,v:number):Knot=>[
    x+side*(root+.17+(width-.15)*u)+v*.14,
    rail-.033-length*v+Math.pow(v,7)*(.26+.22*Math.cos(2*pi*u)),
    z+v*(.28+.135*Math.sin(10*u+v*5))
  ];
  const fleck=side===1?'#247d9d':'#ab3651';
  for(let j=0;j<7;j++)for(let i=0;i<4;i++){
    const u=i/4,v=j/7;
    const a=make(u,v),b=make(u+.25,v),c=make(u+.25,v+1/7),d=make(u,v+1/7);
    art.quad(a,b,c,d,fleck,8,u,v,.25,1/7);
    art.quad(b,a,d,c,fleck,8,u+.25,v,-.25,1/7);
  }
}

/** A vine emerges from a planter over the curb. Leaf pairs turn through
 * the sun and trail below the cornice. Keep all bridge mouths clear. */
function cliffGarden(x:number,y:number,z:number,a:number,seed:number,art:CourtBuilder){
  const s=Math.sin(a),c=Math.cos(a);
  const at=(u:number,h:number,d:number):Knot=>[x+c*u+s*d,y+h,z+c*d-s*u];
  const accent=seed%3===0?'#ffb396':seed%3===1?'#ecc1ff':'#ffe4a1';
  const leaf=(center:Knot,angle:number,tilt:number,w:number,h:number,ink:string)=>{
    const [cx,cy,cz]=center;
    const sx=Math.sin(angle),sz=Math.cos(angle),step=h*Math.cos(tilt),lift=h*Math.sin(tilt);
    const edge=(along:number,wing:number):Knot=>[
      cx+along*step*sx+wing*w*sz,cy+along*lift+Math.abs(wing)*h*.08,
      cz+along*step*sz-wing*w*sx
    ];
    const b=edge(.42,1),tip=edge(1,0),d=edge(.42,-1);
    art.quad(center,b,tip,d,ink,9);
    art.quad(center,d,tip,b,ink,9);
  };
  const count=7+(seed%4);
  for(let j=0;j<count;j++) {
    const t=j/(count-1);
    const pos=at(.13*Math.sin(j*.92+seed),.59-t*(1.46+.16*(seed%8)),.12+.46*Math.min(1,t*4));
    for(const sign of [-1,1]){
      leaf(pos,a+sign*(.57+t*.42),.55-t*1.22,.14-.048*t,.51-.21*t,
        (j+seed)%2?'#47b795':'#278c82');
    }
    if(j===1||j===3 || (j===6&&seed%2===1)) {
      const side=j===3?-1:1;
      const heart=at(.176*side,pos[1]-y+.18,.31+.47*Math.min(1,t*4));
      for(let i=0;i<5;i++)leaf(heart,2*pi*i/5+seed,.33,.113,.211,i===1?'#fff1ce':accent);
      art.lathe(heart[0],heart[1],heart[2],[[.045,-.028],[.08,.052],[.022,.12]],'#ffba44',2,5);
    }
  }
  // Fan foliage faces the person inside the court as well.
  for(let i=0;i<6;i++)leaf(at(0,.46,.06),a+i*2*pi/6,.64+.38*Math.sin(i+seed),.15,.55,i%2?'#96ca79':'#40a483');
  art.lathe(x,y,z,[[.23,.29],[.355,.67],[.37,.76],[.23,.74],[.01,.66]],'#28678b',3,9,a);
  art.band(x,y+.65,z,.374,.096,.075,brass,9);
}

function edgeStones(key:Platform,tiles:MasonryBatch,art:CourtBuilder) {
  if(key==='pass')return;
  const p=PLATFORMS[key], count=Math.ceil(p.r*2.9);
  const paths=SPANS.filter(s=>s.from===key||s.to===key);
  const arc=pi*2/count;
  for(let k=0;k<count;k++){
    const a=arc*k,dx=Math.sin(a),dz=Math.cos(a);
    // Open only a portal wide enough for the adjoining walkway and two posts.
    if(paths.some(s=>(s.from===key?1:-1)*(dx*s.ux+dz*s.uz)>0 &&
       Math.abs(dx*s.uz-dz*s.ux)*p.r<s.half+1.04))continue;
    const x=p.x+dx*(p.r-.19),z=p.z+dz*(p.r-.19),w=2*p.r*Math.tan(arc/2);
    tiles.box(x,p.y+.14,z,w,.37,.42,a,stone);
    tiles.box(x,p.y+.356,z,w,.077,.46,a,brass);
    if(k%4===1)cliffGarden(x,p.y,z,a,k+Math.round(p.r),art);
    if(!(k%2)) {
      tiles.box(x,p.y+.58,z,.36,.85,.36,a,blue);
      tiles.box(x,p.y+1.02,z,.48,.15,.48,a,brass);
    }
  }
}

function spire(t:Tower,art:CourtBuilder,tiles:MasonryBatch){
  const {x,y,z,radius:r,height:h}=t;
  pennant(t,art,tiles,x<PLATFORMS.center.x?-1:1);
  art.lathe(x,y,z,[[r,0],[r,.38],[r*.84,.62],[r*.73,h*.49],[r*.93,h*.5],
    [r*.97,h*.62],[r*.92,h*.64]],light,0,16);
  for(const band of [.035,.46,.51,.62])art.band(x,y+h*band,z,
    r*(band===.46?.83:1.03),.31,.18,brass,16);
  for(let k=0;k<8;k++){
    const a=k*pi/4,dx=Math.sin(a),dz=Math.cos(a);
    const depth=r*.767;
    tiles.box(x+dx*depth,y+h*.277,z+dz*depth,r*.21,h*.34,.16,a,blue);
    tiles.pane(x+dx*r*.958,y+h*.567,z+dz*r*.958,r*.42,h*.069,.11,a,'#48cad2');
  }
  const roof=y+.64*h;
  art.lathe(x,roof,z,[[.84*r,-.18],[1.31*r,0],[1.13*r,.33],[r*.53,h*.088],
    [r*.22,h*.18],[.09,h*.31]],blue,3,16);
  art.band(x,roof-.08,z,1.32*r,.27,.155,brass,16);
  art.lathe(x,roof,z,[[.05,h*.245],[.31,h*.272],[.21,h*.32],[.025,h*.36]],brass,2,8);
}

function gallery(key:WindStation,columns:(typeof GALLERIES)[number]['columns'],art:CourtBuilder,tiles:MasonryBatch){
  const p=PLATFORMS[key],ring=key==='north'?8.9:7.45;
  const crest=p.y+columns[0].height;
  for(const {x,y,z,radius:r,height:h,angle:a} of columns){
    art.lathe(x,y,z,[[r,0],[r,.4],[r*.77,.68],[r*.72,1.08],[r*.64,1.26],
      [r*.51,h-1.13],[r*.84,h-.72],[r,h-.44],[r,h]],light,0,12,a);
    for(const level of [.32,1.04,h-1.04,h-.46]){
      art.band(x,y+level,z,(level===.32||level>h-.5?r:r*.8)+.07,.21,.132,brass,12);
    }
    for(let f=0;f<6;f++){
      const yaw=a+f*pi/3;
      tiles.box(x+r*.58*Math.sin(yaw),y+h*.51,z+r*.58*Math.cos(yaw),.12,h-2.6,.14,yaw,jade);
    }
  }
  // Eight ribs bear the projecting glazed eaves. The central oculus remains open.
  art.band(p.x,crest-.21,p.z,ring+1.1,2.1,.72,light,32,0);
  art.band(p.x,crest+.27,p.z,ring+1.28,2.45,.26,brass,32);
  const roof=key==='west'?rose:jade;
  art.lathe(p.x,crest,p.z,[[ring-.6,.43],[ring+1.78,.52],[ring+1.85,.72],[ring+.53,1.01],
    [ring-.85,1.82],[ring*.46,3.56],[ring*.38,4.22]],roof,3,32);
  art.band(p.x,crest+4,p.z,ring*.4,.39,.38,brass,32);
  for(let i=0;i<8;i++){
    const a=i*pi/4,c=Math.cos(pi/8)*ring;
    const sx=p.x+Math.sin(a)*c,sz=p.z+Math.cos(a)*c;
    const radius=ring*Math.sin(pi/8)-.12;
    for(let j=0;j<13;j++){
      const angle=(j+.5)*pi/13;
      const d=radius*Math.cos(angle);
      tiles.box(sx+d*Math.cos(a),crest-radius+radius*Math.sin(angle)-.28,sz-d*Math.sin(a),
        2*radius*Math.sin(pi/26)+.035,j===6 ? .71 : .52,.84,a,j===6?brass:stone,false,0,angle-pi/2);
    }
  }
  if(key==='north'){
    for(const dial of PLATES){
      const {x,z}=dial;
      art.lathe(x,p.y+.055,z,[[1.53,-.16],[1.53,0],[.001,0]],blue,2,24);
      art.band(x,p.y+.043,z,1.54,.12,.041,brass);
    }
  }
  // The bearing is fixed to the paving. The moving glass above it is a separate draw.
  const t=INSTRUMENTS.find(i=>i.key===key)!;
  art.lathe(t.x,p.y,t.z,[[.95,0],[.95,.27],[.71,.38],[.61,.96],[.83,1.17],[.81,1.33],[.01,1.33]],blue,0,12);
  art.band(t.x,p.y+1.33,t.z,.87,.38,.12,brass,12);
}

type WindPlate = (typeof PLATES)[number];
const sealGlass = {
  sun: new THREE.Color('#ffbf46').multiplyScalar(2.35),
  moon: new THREE.Color('#54f7e4').multiplyScalar(2.15),
  star: new THREE.Color('#fff4bb').multiplyScalar(2.55),
};
const sleepingGlass = new THREE.Color('#a5c6dc');

// Append all three emblems to the existing northern court. The last vertex
// ranges can be relit independently without adding materials or draw calls.
function sealInlay(art: CourtBuilder, { x, z, sigil }: WindPlate) {
  const y = PLATFORMS.north.y + .077;
  let count = 0;
  const glass = (a: Knot, b: Knot, c: Knot, d: Knot) => {
    art.quad(a, b, c, d, '#a5c6dc', 6);
    count += 4;
  };
  const at = (a: number, r: number): Knot => [x + r * Math.sin(a), y, z + r * Math.cos(a)];
  if (sigil === 'moon') {
    // Two arcs taper together without collapsed faces at the tips.
    const edge = (t: number, width: number): Knot =>
      [x + .38 - width * Math.cos(t), y, z + 1.06 * Math.sin(t)];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24 - .5) * (pi - .04), b = ((i + 1) / 24 - .5) * (pi - .04);
      glass(edge(a, 1.19), edge(b, 1.19), edge(b, .45), edge(a, .45));
    }
  } else if (sigil === 'sun') {
    for (let i = 0; i < 24; i++) {
      const a = i * pi / 12, b = (i + 1) * pi / 12;
      glass(at(a, .49), at(b, .49), at(b, .009), at(a, .009));
    }
    for (let i = 0; i < 10; i++) {
      const a = i * pi / 5;
      glass(at(a, .58), at(a - .17, .76), at(a, 1.12), at(a + .17, .76));
    }
  } else {
    const center: Knot = [x, y, z];
    for (let i = 0; i < 8; i++) {
      const a = i * pi / 4;
      glass(center, at(a - pi / 8, .34), at(a, i % 2 ? .76 : 1.21), at(a + pi / 8, .34));
    }
  }
  return count;
}

function signal(color:string,mat:THREE.Material,name:string){
  const b=new CourtBuilder();
  b.lathe(0,0,0,[[.001,-.93],[.48,-.21],[.55,.21],[.001,1.08]],color,6,7);
  b.band(0,-.12,0,.62,.12,.14,brass,24);
  // Meridian through the spindle.
  for(let i=0;i<32;i++){
    const a=i*pi/16,c=a+pi/16;
    const point=(t:number,r:number):[number,number,number]=>[r*Math.cos(t),r*Math.sin(t),0];
    b.quad(point(a,1.18),point(c,1.18),point(c,1.1),point(a,1.1),brass,2);
    b.quad(point(c,1.18),point(a,1.18),point(a,1.1),point(c,1.1),brass,2);
  }
  return b.mesh(mat,name);
}

function rotor(color:string,mat:THREE.Material){
  const blades=new CourtBuilder();
  for(let i=0;i<5;i++) {
    const turn=i*pi*.4;
    const point=(r:number,f:number):[number,number,number]=>{
      const a=turn+f*(.14+r*.009)+r*.022;
      return [Math.cos(a)*r,Math.sin(a)*r,.14*f-.074*r];
    };
    for(let j=0;j<6;j++){
      const d=.34+j*.79;
      const a=point(d,-1),b=point(d+.79,-1),c=point(d+.79,.44),e=point(d,.44);
      const tint=j===4?color:light;
      blades.quad(a,b,c,e,tint,5,d,0,.79,1);
      blades.quad(e,c,b,a,tint,5,d,1,.79,-1);
      blades.quad(point(d,-1.09),point(d+.79,-1.09),b,a,brass,2);
    }
  }
  return blades.mesh(mat,'windward-vanes');
}

export class WindCity {
  readonly group=new THREE.Group();
  private readonly stone=windStone();
  private readonly clouds=lowerClouds();
  private readonly blocks=createPieceMaterial();
  private readonly rotors:THREE.Mesh[]=[];
  private readonly crystals:THREE.Mesh[]=[];
  private seals?: { tint: THREE.BufferAttribute; counts: number[]; start: number };
  private elapsed=0;
  private phase=0;

  constructor(){
    this.group.name='windward-cloud-city';
    this.group.add(this.clouds);
    // Partition by island. No per-stone scene nodes or repeated draw calls for a drum.
    for(const key of Object.keys(PLATFORMS) as Platform[]){
      const p=PLATFORMS[key],art=new CourtBuilder(),tiles=new MasonryBatch('cut');
      island(p,key,art);
      edgeStones(key,tiles,art);
      for(const s of SPANS) if(s.from===key)crossing(s,tiles);
      for(const t of WATCHES)if(t.y===p.y)spire(t,art,tiles);
      for(const g of GALLERIES)if(g.key===key)gallery(g.key,g.columns,art,tiles);
      if(key==='center'){
        for(const sign of [-1,1]){
          const vane=rotor(sign===1?jade:rose,this.stone);
          vane.position.set(p.x+sign*10.7,p.y+12.9,p.z-7.15);
          vane.rotation.z=sign*.22;
          this.rotors.push(vane);
          this.group.add(vane);
          tiles.box(vane.position.x,vane.position.y,p.z-8.28,.48,.48,3.35,0,brass);
        }
      }
      const counts = key === 'north' ? PLATES.map(plate => sealInlay(art, plate)) : null;
      const mesh=art.mesh(this.stone,'cloud-'+key);
      if (counts) {
        const tint = mesh.geometry.getAttribute('tint') as THREE.BufferAttribute;
        this.seals = { tint, counts, start: tint.count - counts.reduce((sum, n) => sum + n, 0) };
      }
      this.group.add(mesh);
      tiles.build(this.group,this.blocks,true);
    }
    for(const node of INSTRUMENTS){
      const item=signal(node.key==='west'?'#ffc674':node.key==='east'?'#52efe1':'#84c6ff',this.stone,'wind-'+node.key);
      item.position.set(node.x,node.y+2.7,node.z);
      this.group.add(item);
      this.crystals.push(item);
    }
  }

  setSignals(value: number) {
    if (value === this.phase) return;
    this.phase = value;
    if (!this.seals) return;
    const { tint, counts, start } = this.seals;
    let cursor = start;
    for (let index = 0; index < PLATES.length; index++) {
      const { sigil } = PLATES[index];
      const color = windSealLit(value, sigil) ? sealGlass[sigil] : sleepingGlass;
      const end = cursor + counts[index];
      for (; cursor < end; cursor++) tint.setXYZ(cursor, color.r, color.g, color.b);
    }
    tint.clearUpdateRanges();
    tint.addUpdateRange(3 * start, 3 * (cursor - start));
    tint.needsUpdate = true;
  }

  update(dt:number,reduceMotion:boolean){
    if(!this.group.visible)return;
    if(!reduceMotion)this.elapsed+=dt;
    const t=this.elapsed;
    this.rotors.forEach((m,i)=>m.rotation.z=(i?1:-1)*(.22+t*.45));
    this.crystals.forEach((item,i)=>{
      const lit=(this.phase&(1<<i))!==0;
      item.rotation.y=t*(lit?1.45:.42);
      item.position.y=INSTRUMENTS[i].y+(lit?3.18:2.69)+.135*Math.sin(2*t+i);
      item.scale.setScalar(lit?1.12:.87);
    });
  }

  dispose(){
    this.group.traverse(o=>{
      if(o instanceof THREE.InstancedMesh)o.dispose();
      if(o instanceof THREE.Mesh)o.geometry.dispose();
    });
    this.clouds.material.dispose();
    this.stone.dispose();
    this.blocks.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
